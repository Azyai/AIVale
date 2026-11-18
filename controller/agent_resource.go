package controller

import (
	"bytes"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	"github.com/QuantumNous/new-api/service/agentresource"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Preview is a bounded pure operation under the existing management session.
// It has no provider, credential, filesystem or database mutation capability.
func PreviewAgentResource(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	fields, err := agentapi.ReadJSONObject(c, "tool_id", "input")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var id, input string
	if bytes.Equal(bytes.TrimSpace(fields["tool_id"]), []byte("null")) || bytes.Equal(bytes.TrimSpace(fields["input"]), []byte("null")) || common.Unmarshal(fields["tool_id"], &id) != nil || common.Unmarshal(fields["input"], &input) != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("input", "Expected a tool and text input"))
		return
	}
	resource, err := agentresource.Detail(model.DB.WithContext(c.Request.Context()), &identity, id)
	if err != nil {
		if agenttypes.NormalizeError(err).Code() == agenttypes.ResourceNotFound {
			err = agenttypes.NewInvalidArgument("tool_id", "Choose an available text tool")
		}
		agentapi.WriteError(c, err)
		return
	}
	if resource.Kind != "tool" {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("tool_id", "Choose a text tool"))
		return
	}
	steps := []string{id}
	if resource.Origin == "community" {
		steps = resource.ToolSteps
	}
	output := input
	for _, step := range steps {
		output, err = agentresources.ExecuteTool(step, output)
		if err != nil {
			break
		}
	}
	if err != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("input", "Tool input is invalid or exceeds supported limits"))
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", map[string]string{"output": output})
}

func ListPublicAgentResources(c *gin.Context) { listAgentResources(c, nil) }
func ListAgentResources(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	listAgentResources(c, &identity)
}

func listAgentResources(c *gin.Context, identity *model.AuthSessionIdentity) {
	c.Header("Cache-Control", "no-store")
	filter := model.AgentResourceFilter{Scope: "available", Limit: 100}
	query, parseErr := url.ParseQuery(c.Request.URL.RawQuery)
	if parseErr != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Query parameters must be correctly encoded"))
		return
	}
	var err error
	for name, values := range query {
		if len(values) != 1 {
			err = agenttypes.NewInvalidArgument("query", "Query fields must not repeat")
			break
		}
		value := values[0]
		switch name {
		case "scope":
			if identity == nil || value != "available" && value != "mine" {
				err = agenttypes.NewInvalidArgument("scope", "Choose available or mine for an authenticated catalog")
			} else {
				filter.Scope = value
			}
		case "kind":
			if value != "skill" && value != "tool" && value != "mcp" {
				err = agenttypes.NewInvalidArgument("kind", "Choose a supported resource type")
			} else {
				filter.Kind = value
			}
		case "origin":
			if value != "official" && value != "community" {
				err = agenttypes.NewInvalidArgument("origin", "Choose official or community resources")
			} else {
				filter.Origin = value
			}
		case "q":
			if len(value) > 100 || !utf8.ValidString(value) || strings.ContainsRune(value, 0) {
				err = agenttypes.NewInvalidArgument("q", "Search text must fit within 100 UTF-8 bytes")
			} else {
				filter.Query = value
			}
		case "limit", "offset":
			number, parseErr := strconv.Atoi(value)
			if parseErr != nil || strconv.Itoa(number) != value || name == "limit" && (number < 1 || number > 100) || name == "offset" && (number < 0 || number > 100000) {
				err = agenttypes.NewInvalidArgument(name, "Pagination is outside the supported range")
			} else if name == "limit" {
				filter.Limit = number
			} else {
				filter.Offset = number
			}
		case "workspace_id":
			number, parseErr := strconv.ParseInt(value, 10, 64)
			if identity == nil || parseErr != nil || number <= 0 || strconv.FormatInt(number, 10) != value {
				err = agenttypes.NewInvalidArgument(name, "Workspace ID must be a positive decimal identifier")
			} else {
				filter.WorkspaceID = number
			}
		default:
			err = agenttypes.NewInvalidArgument("query", "Unknown query field")
		}
		if err != nil {
			break
		}
	}
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	page, err := agentresource.List(model.DB.WithContext(c.Request.Context()), identity, filter)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", page)
}

func GetPublicAgentResource(c *gin.Context) { getAgentResource(c, nil) }
func GetAgentResource(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	getAgentResource(c, &identity)
}
func getAgentResource(c *gin.Context, identity *model.AuthSessionIdentity) {
	c.Header("Cache-Control", "no-store")
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	resource, err := agentresource.Detail(model.DB.WithContext(c.Request.Context()), identity, c.Param("resource_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", resource)
}

func WriteAgentResource(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	fieldsAllowed := []string{"name", "description", "content", "visibility", "expected_revision"}
	if c.Request.Method == http.MethodPost {
		fieldsAllowed = []string{"kind", "name", "description", "content", "visibility"}
	}
	if c.Request.Method == http.MethodDelete {
		fieldsAllowed = []string{"expected_revision"}
	}
	fields, err := agentapi.ReadJSONObject(c, fieldsAllowed...)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var revision int64
	if c.Request.Method != http.MethodPost {
		revision, err = agentapi.ParseJSONRevision(bytes.TrimSpace(fields["expected_revision"]))
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	if c.Request.Method == http.MethodDelete {
		if err = agentresource.Delete(model.DB.WithContext(c.Request.Context()), identity, c.Param("resource_id"), revision); err != nil {
			agentapi.WriteError(c, err)
			return
		}
		agentapi.WriteSuccess(c, http.StatusOK, "OK", map[string]any{"id": c.Param("resource_id"), "deleted": true})
		return
	}
	input := model.AgentResource{Visibility: "private"}
	stringsByName := map[string]*string{"kind": &input.Kind, "name": &input.Name, "description": &input.Description, "content": &input.Content, "visibility": &input.Visibility}
	for name, target := range stringsByName {
		raw, present := fields[name]
		if name == "kind" && c.Request.Method != http.MethodPost || name == "visibility" && c.Request.Method == http.MethodPost && !present {
			continue
		}
		if !present || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) || common.Unmarshal(raw, target) != nil {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument(name, "Expected a text field"))
			return
		}
	}
	resource, err := agentresource.Save(model.DB.WithContext(c.Request.Context()), identity, c.Param("resource_id"), input, revision)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	status := http.StatusOK
	if c.Request.Method == http.MethodPost {
		status = http.StatusCreated
	}
	agentapi.WriteSuccess(c, status, "OK", resource)
}
