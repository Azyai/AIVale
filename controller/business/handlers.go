package business

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	app "github.com/QuantumNous/new-api/service/business/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type Handlers struct {
	factory func(model.AuthSessionIdentity) *app.Service
}

func New(factory func(model.AuthSessionIdentity) *app.Service) *Handlers {
	return &Handlers{factory: factory}
}

func (h *Handlers) Endpoint(c *gin.Context) {
	defer agentapi.Recover(c)
	identity, ok := middleware.GetAgentWorkspaceReadIdentity(c)
	if !ok {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	service := h.factory(identity)
	taskID := int64(0)
	if c.Param("task_id") != "" {
		taskID, err = agentapi.ParseID(c.Param("task_id"))
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	if c.Request.Method == http.MethodGet {
		if taskID > 0 {
			if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
				agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Task detail does not accept query parameters"))
				return
			}
			result, err := service.Detail(c.Request.Context(), workspaceID, taskID)
			if err != nil {
				agentapi.WriteError(c, err)
				return
			}
			agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
			return
		}
		filter, err := readFilter(c)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
		result, err := service.List(c.Request.Context(), workspaceID, filter)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
		agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
		return
	}
	operation := c.Param("operation")
	if taskID == 0 {
		operation = "create"
	} else if c.Request.Method == http.MethodPatch {
		operation = "edit"
	}
	allowed := []string{"expected_revision"}
	switch operation {
	case "create":
		allowed = []string{"kind", "title", "description", "acceptance_criteria", "reward_note", "deadline_at", "application_deadline_at"}
	case "edit":
		allowed = append(allowed, "title", "description", "acceptance_criteria", "reward_note", "deadline_at", "application_deadline_at")
	case "publish", "withdraw", "start", "accept":
	case "apply":
		allowed = append(allowed, "note")
	case "assign":
		allowed = append(allowed, "application_id")
	case "deliver":
		allowed = append(allowed, "content", "run_id")
	case "reject", "cancel":
		allowed = append(allowed, "reason")
	default:
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.ResourceNotFound, nil))
		return
	}
	fields, err := agentapi.ReadJSONObject(c, allowed...)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	command := app.Command{WorkspaceID: workspaceID, TaskID: taskID, Operation: operation, RequestID: agentapi.RequestID(c)}
	if operation != "create" {
		command.ExpectedRevision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	// The object reader rejects unknown keys, duplicates and null before typed decoding.
	encoded, err := common.Marshal(fields)
	if err == nil {
		err = common.Unmarshal(encoded, &command)
	}
	if err != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("body", "Request fields must have their documented JSON types"))
		return
	}
	for _, field := range []string{"application_id", "run_id"} {
		if raw, present := fields[field]; present {
			var value string
			if common.Unmarshal(raw, &value) != nil {
				agentapi.WriteError(c, agenttypes.NewInvalidArgument(field, "An ID must be a positive decimal string"))
				return
			}
			if _, err = agentapi.ParseID(value); err != nil {
				agentapi.WriteError(c, agenttypes.NewInvalidArgument(field, "An ID must be a positive decimal string"))
				return
			}
		}
	}
	command.Key, err = agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := service.Write(c.Request.Context(), command)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	status := http.StatusOK
	if operation == "create" {
		status = http.StatusCreated
	}
	agentapi.WriteSuccess(c, status, "OK", result)
}

func readFilter(c *gin.Context) (app.Filter, error) {
	filter := app.Filter{Mine: "all"}
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil {
		return filter, agenttypes.NewInvalidArgument("query", "Query encoding is invalid")
	}
	if _, exists := values["sort"]; exists {
		return filter, agenttypes.NewInvalidArgument("sort", "Task lists use creation time descending")
	}
	for _, key := range []string{"q", "status", "kind", "mine"} {
		entries, exists := values[key]
		if !exists {
			continue
		}
		if len(entries) != 1 {
			return filter, agenttypes.NewInvalidArgument(key, "A filter must have one value")
		}
		value := entries[0]
		switch key {
		case "q":
			filter.Q = strings.TrimSpace(value)
			if !utf8.ValidString(filter.Q) || len(filter.Q) > 512 || utf8.RuneCountInString(filter.Q) > 128 {
				return filter, agenttypes.NewInvalidArgument("q", "Search is limited to 128 characters")
			}
		case "status":
			if !slices.Contains([]string{"", "draft", "open", "assigned", "in_progress", "submitted", "accepted", "cancelled"}, value) {
				return filter, agenttypes.NewInvalidArgument(key, "The status filter is unsupported")
			}
			filter.Status = value
		case "kind":
			if !slices.Contains([]string{"", "task", "bounty"}, value) {
				return filter, agenttypes.NewInvalidArgument(key, "The kind filter is unsupported")
			}
			filter.Kind = value
		case "mine":
			if !slices.Contains([]string{"all", "created", "assigned", "applied"}, value) {
				return filter, agenttypes.NewInvalidArgument(key, "The ownership filter is unsupported")
			}
			filter.Mine = value
		}
		delete(values, key)
	}
	page, err := agentapi.ParsePageQuery(values)
	if err != nil {
		return filter, err
	}
	filter.Page, filter.PageSize = int(page.Page()), page.PageSize()
	return filter, nil
}
