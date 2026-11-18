package controller

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agent"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

func AgentStudioCatalog(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	q := agent.StudioCatalogQuery{Page: 1, PageSize: 20}
	if err == nil {
		for key, entries := range values {
			if len(entries) != 1 {
				err = agenttypes.NewInvalidArgument("query", "Duplicate query field")
				break
			}
			switch key {
			case "page":
				q.Page, err = strconv.Atoi(entries[0])
			case "page_size":
				q.PageSize, err = strconv.Atoi(entries[0])
			case "kind":
				q.Kind = entries[0]
			case "q":
				q.Search = entries[0]
			case "workspace_id":
				q.WorkspaceID, err = agentapi.ParseID(entries[0])
			default:
				err = agenttypes.NewInvalidArgument("query", "Unknown query field")
			}
			if err != nil {
				break
			}
		}
	}
	if err != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Invalid catalog filters"))
		return
	}
	var result any
	if c.FullPath() == "/api/agent-platform/workflow-catalog" {
		result, err = agent.ListStudioWorkflows(c.Request.Context(), model.DB, identity, q)
	} else {
		result, err = agent.ListStudioWorkspaces(c.Request.Context(), model.DB, identity, q)
	}
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}

func SearchAgentWorkspaceMembers(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || len(values) > 1 || len(values["q"]) != 1 {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("q", "A single username filter is required"))
		return
	}
	result, err := agent.SearchWorkspaceMemberCandidates(c.Request.Context(), model.DB, identity, workspaceID, values.Get("q"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}
