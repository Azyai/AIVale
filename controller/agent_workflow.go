package controller

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentworkflow"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

// Management middleware and explicit Bearer identity apply to all endpoints.
func AgentWorkflowEndpoint(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var id, runID int64
	if raw := c.Param("workflow_id"); raw != "" {
		id, err = agentapi.ParseID(raw)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	if raw := c.Param("workflow_run_id"); raw != "" {
		runID, err = agentapi.ParseID(raw)
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
	}
	ctx := c.Request.Context()
	var result any
	if c.Request.Method == http.MethodGet {
		pagedRuns := c.FullPath() == "/api/agent-platform/workspaces/:workspace_id/workflow-runs" && c.Request.URL.RawQuery != ""
		if pagedRuns {
			var query agentworkflow.BusinessRunQuery
			query, err = agentWorkflowBusinessQuery(c.Request.URL.RawQuery)
			if err == nil {
				result, err = agentworkflow.BusinessRuns(ctx, model.DB, identity, workspaceID, query)
			}
			if err != nil {
				agentapi.WriteError(c, err)
				return
			}
			agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
			return
		}
		if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
			return
		}
		switch {
		case runID > 0:
			result, err = agentworkflow.Run(ctx, model.DB, identity, workspaceID, runID)
		case c.FullPath() == "/api/agent-platform/workspaces/:workspace_id/workflow-runs":
			result, err = agentworkflow.Runs(ctx, model.DB, identity, workspaceID)
		case id > 0:
			result, err = agentworkflow.Get(ctx, model.DB, identity, workspaceID, id)
		default:
			result, err = agentworkflow.List(ctx, model.DB, identity, workspaceID)
		}
	} else {
		switch c.Param("operation") {
		case "review":
			if runID == 0 {
				err = agenttypes.NewError(agenttypes.ResourceNotFound, nil)
				break
			}
			fields, e := agentapi.ReadJSONObject(c, "node_id", "content_hash", "decision")
			if e != nil {
				err = e
				break
			}
			var input agentworkflow.ReviewInput
			wire, _ := common.Marshal(fields)
			if common.Unmarshal(wire, &input) != nil {
				err = agenttypes.NewInvalidArgument("body", "Invalid review decision")
				break
			}
			result, err = agentworkflow.Review(ctx, model.DB, identity, workspaceID, runID, input)
		case "publish":
			fields, e := agentapi.ReadJSONObject(c, "expected_revision")
			if e != nil {
				err = e
				break
			}
			revision, e := agentapi.ParseJSONRevision(fields["expected_revision"])
			if e != nil {
				err = e
				break
			}
			result, err = agentworkflow.Publish(ctx, model.DB, identity, workspaceID, id, revision)
		case "run":
			fields, e := agentapi.ReadJSONObject(c, "version_id", "funding_token_id", "input")
			if e != nil {
				err = e
				break
			}
			var input agentworkflow.StartInput
			wire, _ := common.Marshal(fields)
			if common.Unmarshal(wire, &input) != nil {
				err = agenttypes.NewInvalidArgument("body", "Invalid workflow input")
				break
			}
			key, e := agentapi.ReadIdempotencyKey(c)
			if e != nil {
				err = e
				break
			}
			var rid string
			rid, err = agentworkflow.Start(ctx, model.DB, identity, workspaceID, id, input, key)
			result = map[string]string{"id": rid}
		case "cancel":
			if _, e := agentapi.ReadJSONObject(c); e != nil {
				err = e
				break
			}
			err = agentworkflow.Cancel(ctx, model.DB, identity, workspaceID, runID)
			result = map[string]string{"status": "accepted"}
		case "":
			fields, e := agentapi.ReadJSONObject(c, "name", "description", "expected_revision", "graph")
			if e != nil {
				err = e
				break
			}
			var input agentworkflow.SaveInput
			wire, _ := common.Marshal(fields)
			if common.Unmarshal(wire, &input) != nil {
				err = agenttypes.NewInvalidArgument("body", "Invalid workflow draft")
				break
			}
			key := ""
			if id == 0 {
				key, e = agentapi.ReadIdempotencyKey(c)
				if e != nil {
					err = e
					break
				}
			}
			result, err = agentworkflow.Save(ctx, model.DB, identity, workspaceID, id, input, key)
		default:
			err = agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
	}
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}

func agentWorkflowBusinessQuery(raw string) (agentworkflow.BusinessRunQuery, error) {
	query := agentworkflow.BusinessRunQuery{Page: 1, PageSize: 20}
	values, err := url.ParseQuery(raw)
	if err != nil {
		return query, agenttypes.NewInvalidArgument("query", "Invalid query")
	}
	for key, entries := range values {
		if len(entries) != 1 {
			return query, agenttypes.NewInvalidArgument("query", "Duplicate query field")
		}
		value := entries[0]
		switch key {
		case "page", "page_size":
			parsed, e := strconv.Atoi(value)
			if e != nil || strconv.Itoa(parsed) != value || parsed < 1 || (key == "page_size" && parsed > 100) || parsed > 1000000 {
				return query, agenttypes.NewInvalidArgument("query", "Invalid pagination")
			}
			if key == "page" {
				query.Page = parsed
			} else {
				query.PageSize = parsed
			}
		case "review_pending":
			if value != "true" && value != "false" {
				return query, agenttypes.NewInvalidArgument("query", "Invalid review filter")
			}
			query.ReviewPending = value == "true"
		default:
			return query, agenttypes.NewInvalidArgument("query", "Unknown query field")
		}
	}
	return query, nil
}
