package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/repository/agentknowledge"
	"github.com/QuantumNous/new-api/service/agentknowledge/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

func AgentKnowledgeDerive(c *gin.Context) {
	identity, ok := agentPersonalWorkspaceIdentity(c)
	if !ok {
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	ids := make([]int64, 3)
	for index, name := range []string{"workspace_id", "knowledge_base_id", "document_id"} {
		id, err := agentapi.ParseID(c.Param(name))
		if err != nil {
			agentapi.WriteError(c, err)
			return
		}
		ids[index] = id
	}
	fields, err := agentapi.ReadJSONObject(c, "run_id", "source_revision", "split_mode", "chunk_size", "chunk_overlap", "child_chunk_size")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var run string
	if common.Unmarshal(fields["run_id"], &run) != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("run_id", "Choose a refinement run"))
		return
	}
	runID, err := agentapi.ParseID(run)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	revision, err := agentapi.ParseJSONRevision(fields["source_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	options := application.DefaultOptions()
	wire, _ := common.Marshal(fields)
	if common.Unmarshal(wire, &options) != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("body", "Invalid splitting options"))
		return
	}
	if err := application.ValidateOptions(options); err != nil {
		agentapi.WriteError(c, err)
		return
	}
	key, err := agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := agentknowledge.New(model.DB, identity).Derive(c.Request.Context(), ids[0], ids[1], ids[2], revision, runID, options, key)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusCreated, "OK", result)
}
