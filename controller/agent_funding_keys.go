package controller

import (
	"net/http"
	"net/url"

	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agent"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

func ListAgentFundingKeys(c *gin.Context) {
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
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || len(values["q"]) > 1 {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "Invalid key directory query"))
		return
	}
	query := values.Get("q")
	delete(values, "q")
	if purpose, provided := values["purpose"]; provided && (len(purpose) != 1 || purpose[0] != "relay") {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("purpose", "Purpose must be relay when provided"))
		return
	}
	purpose := values.Get("purpose")
	delete(values, "purpose")
	page, err := agentapi.ParsePageQuery(values)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := agent.ListFundingKeys(c.Request.Context(), model.DB, identity, workspaceID, page, query, purpose)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", result)
}
