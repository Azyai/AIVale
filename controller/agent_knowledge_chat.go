package controller

import (
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/repository/agentknowledge"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

// AuthorizeKnowledgeChat rechecks the same current editor permission used for
// source retrieval, including the knowledge base's workspace scope. Messages
// contain caller-provided, untrusted context; no Agent or published Run is needed.
func AuthorizeKnowledgeChat(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery ||
		(len(c.Request.Header.Values("Content-Encoding")) > 1) ||
		(c.GetHeader("Content-Encoding") != "" && !strings.EqualFold(c.GetHeader("Content-Encoding"), "identity")) {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("request", "Query parameters and compressed requests are not supported"))
		return
	}
	if c.ContentType() != "application/json" {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("content_type", "Content type must be application/json"))
		return
	}
	workspaceID, err := agentapi.ParseID(c.Param("workspace_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	baseID, err := agentapi.ParseID(c.Param("knowledge_base_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if err := agentknowledge.New(model.DB, identity).AuthorizeContent(c.Request.Context(), workspaceID, baseID); err != nil {
		agentapi.WriteError(c, err)
		return
	}
	// Match the bounded knowledge conversation input; normal relay validation
	// still checks messages, model and generation limits before pre-consumption.
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 32<<10)
	c.Next()
}
