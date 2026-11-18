package agentresource

import (
	"errors"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type Page struct {
	Items  []agentresources.Resource `json:"items"`
	Total  int64                     `json:"total"`
	Limit  int                       `json:"limit"`
	Offset int                       `json:"offset"`
}

func List(db *gorm.DB, identity *model.AuthSessionIdentity, filter model.AgentResourceFilter) (Page, error) {
	page := Page{Items: []agentresources.Resource{}, Limit: filter.Limit, Offset: filter.Offset}
	if identity != nil {
		if err := model.CheckAgentResourceSession(db, *identity); err != nil {
			return page, resourceError(err)
		}
	}
	official := []agentresources.Resource{}
	if filter.Scope != "mine" && filter.Origin != "community" {
		for _, item := range agentresources.All() {
			if filter.Kind != "" && item.Kind != filter.Kind {
				continue
			}
			if filter.Query != "" && !strings.Contains(strings.ToLower(item.Name+"\n"+item.Description), strings.ToLower(filter.Query)) {
				continue
			}
			official = append(official, item)
		}
	}
	for index := filter.Offset; index < len(official) && len(page.Items) < filter.Limit; index++ {
		page.Items = append(page.Items, official[index])
	}
	page.Total = int64(len(official))
	if filter.Origin != "official" {
		personalFilter := filter
		personalFilter.Offset = max(0, filter.Offset-len(official))
		personalFilter.Limit = max(1, filter.Limit-len(page.Items))
		rows, total, err := model.ListAgentResources(db, identity, personalFilter)
		if err != nil {
			return page, resourceError(err)
		}
		page.Total += total
		var viewerID int64
		if identity != nil {
			viewerID = int64(identity.UserID)
		}
		for _, row := range rows {
			if len(page.Items) >= filter.Limit {
				break
			}
			page.Items = append(page.Items, model.AgentResourceView(row, viewerID))
		}
	}
	return page, nil
}

func Detail(db *gorm.DB, identity *model.AuthSessionIdentity, id string) (agentresources.Resource, error) {
	var userID int64
	if identity != nil {
		if err := model.CheckAgentResourceSession(db, *identity); err != nil {
			return agentresources.Resource{}, resourceError(err)
		}
		userID = int64(identity.UserID)
	}
	resource, err := model.ReadAgentResource(db, userID, id, "")
	return resource, resourceError(err)
}

func Save(db *gorm.DB, identity model.AuthSessionIdentity, id string, input model.AgentResource, revision int64) (agentresources.Resource, error) {
	var numericID int64
	if id != "" {
		current, err := Detail(db, &identity, id)
		if err != nil {
			return agentresources.Resource{}, err
		}
		if !current.IsOwner {
			return agentresources.Resource{}, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		input.Kind = current.Kind
		numericID, err = model.AgentResourceID(id)
		if err != nil {
			return agentresources.Resource{}, err
		}
	}
	if err := Validate(&input); err != nil {
		return agentresources.Resource{}, err
	}
	row, err := model.SaveAgentResource(db, identity, numericID, input, revision, false)
	if err != nil {
		return agentresources.Resource{}, resourceError(err)
	}
	return model.AgentResourceView(*row, int64(identity.UserID)), nil
}

func Delete(db *gorm.DB, identity model.AuthSessionIdentity, id string, revision int64) error {
	numericID, err := model.AgentResourceID(id)
	if err != nil {
		return err
	}
	_, err = model.SaveAgentResource(db, identity, numericID, model.AgentResource{}, revision, true)
	return resourceError(err)
}

// Validate admits only inert instructions, bounded pipelines of existing pure
// tools, or credential-free MCP connection templates. It never invokes uploads.
func Validate(input *model.AgentResource) error {
	if input.Kind != "skill" && input.Kind != "tool" && input.Kind != "mcp" {
		return agenttypes.NewInvalidArgument("kind", "Choose a supported resource type")
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" || len(input.Name) > 256 || utf8.RuneCountInString(input.Name) > 128 || !utf8.ValidString(input.Name) {
		return agenttypes.NewInvalidArgument("name", "Name must contain between 1 and 128 characters within 256 bytes")
	}
	for _, character := range input.Name {
		if unicode.IsControl(character) {
			return agenttypes.NewInvalidArgument("name", "Name cannot contain control characters")
		}
	}
	if len(input.Description) > 2000 || !utf8.ValidString(input.Description) || strings.ContainsRune(input.Description, 0) {
		return agenttypes.NewInvalidArgument("description", "Description must be valid text within 2000 bytes")
	}
	if input.Visibility != "public" && input.Visibility != "private" {
		return agenttypes.NewInvalidArgument("visibility", "Choose public or private visibility")
	}
	if strings.TrimSpace(input.Content) == "" || len(input.Content) > agentresources.MaxText || !utf8.ValidString(input.Content) || strings.ContainsRune(input.Content, 0) {
		return agenttypes.NewInvalidArgument("content", "Resource content must be valid text within 32768 bytes")
	}
	input.Instruction = ""
	if input.Kind == "skill" {
		instruction := strings.ReplaceAll(input.Content, "\r\n", "\n")
		if after, ok := strings.CutPrefix(instruction, "---\n"); ok {
			_, body, found := strings.Cut(after, "\n---\n")
			if !found {
				return agenttypes.NewInvalidArgument("content", "Skill front matter must have a closing delimiter and instructions")
			}
			instruction = body
		}
		input.Instruction = strings.TrimSpace(instruction)
		if input.Instruction == "" {
			return agenttypes.NewInvalidArgument("content", "Skill must contain instructions")
		}
		return nil
	}
	fields, err := common.UnmarshalJSONObjectStrict([]byte(input.Content))
	if err != nil {
		return agenttypes.NewInvalidArgument("content", "Resource content must be a JSON object with unique fields")
	}
	if input.Kind == "tool" {
		var steps []string
		if len(fields) != 1 || common.Unmarshal(fields["steps"], &steps) != nil || len(steps) < 1 || len(steps) > 8 {
			return agenttypes.NewInvalidArgument("content", "Tool content must contain one steps array with 1 to 8 built-in tool IDs")
		}
		for _, id := range steps {
			resource, ok := agentresources.Lookup(id)
			if !ok || resource.Kind != "tool" {
				return agenttypes.NewInvalidArgument("content", "Tool steps must reference existing built-in tools")
			}
		}
		canonical, _ := common.Marshal(struct {
			Steps []string `json:"steps"`
		}{steps})
		input.Content = string(canonical)
		return nil
	}
	var transport, endpoint string
	if len(fields) != 2 || common.Unmarshal(fields["transport"], &transport) != nil || common.Unmarshal(fields["url"], &endpoint) != nil || transport != "streamable_http" {
		return agenttypes.NewInvalidArgument("content", "MCP content must contain streamable_http transport and a URL")
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || len(endpoint) > 2048 || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" || parsed.Opaque != "" {
		return agenttypes.NewInvalidArgument("content", "MCP URL must use HTTPS without credentials, query parameters or fragments")
	}
	canonical, _ := common.Marshal(struct {
		Transport string `json:"transport"`
		URL       string `json:"url"`
	}{transport, endpoint})
	input.Content = string(canonical)
	return nil
}

func resourceError(err error) error {
	if errors.Is(err, model.ErrUserSessionInactive) {
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	return err
}
