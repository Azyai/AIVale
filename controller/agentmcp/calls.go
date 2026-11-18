package agentmcp

import (
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentmcp/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type callDTO struct {
	ID           string                    `json:"id"`
	ConnectionID string                    `json:"connection_id"`
	ToolID       string                    `json:"tool_id"`
	ToolName     string                    `json:"tool_name"`
	SchemaHash   string                    `json:"schema_hash"`
	Status       string                    `json:"status"`
	ErrorCode    *string                   `json:"error_code"`
	Result       *agenttypes.MCPCallResult `json:"result"`
	CreatedAt    int64                     `json:"created_at"`
	FinishedAt   *int64                    `json:"finished_at"`
	DurationMS   *int64                    `json:"duration_ms"`
}

func callData(row agenttypes.MCPCall) callDTO {
	return callDTO{ID: strconv.FormatInt(row.ID, 10), ConnectionID: strconv.FormatInt(row.ConnectionID, 10), ToolID: strconv.FormatInt(row.ToolID, 10),
		ToolName: row.ToolName, SchemaHash: row.SchemaHash, Status: row.Status, ErrorCode: row.ErrorCode, Result: row.Result, CreatedAt: row.CreatedAt, FinishedAt: row.FinishedAt, DurationMS: row.DurationMS}
}

func (handler Handlers) ToolPolicy(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	toolID, err := agentapi.ParseID(c.Param("tool_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1024)
	fields, err := agentapi.ReadJSONObject(c, "expected_revision", "enabled", "risk_level")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	revision, err := agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var enabled bool
	var risk string
	if common.GetJsonType(fields["enabled"]) != "boolean" || common.Unmarshal(fields["enabled"], &enabled) != nil || common.Unmarshal(fields["risk_level"], &risk) != nil || (risk != "read_only" && risk != "unknown") {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("risk_level", "Explicitly review tool risk before enabling it"))
		return
	}
	var result agenttypes.MCPTool
	err = service.Write(c.Request.Context(), workspaceID, agentapi.RequestID(c), func(tx application.CatalogTransaction) error {
		var err error
		result, err = tx.SetToolPolicy(connectionID, toolID, revision, enabled, risk)
		return err
	})
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", toolData(result))
}

func (handler Handlers) Call(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	toolID, err := agentapi.ParseID(c.Param("tool_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 20*1024)
	fields, err := agentapi.ReadJSONObject(c, "connection_revision", "expected_revision", "schema_hash", "arguments", "confirmed")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	input := agenttypes.MCPCallRequest{Arguments: fields["arguments"]}
	input.ExpectedRevision, err = agentapi.ParseJSONRevision(fields["expected_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	input.ConnectionRevision, err = agentapi.ParseJSONRevision(fields["connection_revision"])
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if common.Unmarshal(fields["schema_hash"], &input.SchemaHash) != nil || common.GetJsonType(fields["confirmed"]) != "boolean" || common.Unmarshal(fields["confirmed"], &input.Confirmed) != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("confirmed", "An explicit confirmation is required"))
		return
	}
	key, err := agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := service.Call(c.Request.Context(), workspaceID, connectionID, toolID, input, key, agentapi.RequestID(c))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", callData(result))
}

func (handler Handlers) Calls(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	after, limit, err := readPage(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	rows, err := service.Calls(c.Request.Context(), workspaceID, connectionID, after, limit)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	items := make([]callDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, callData(row))
	}
	var next *string
	if len(items) == limit {
		next = &items[len(items)-1].ID
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", struct {
		Items       []callDTO `json:"items"`
		NextAfterID *string   `json:"next_after_id"`
	}{items, next})
}

func (handler Handlers) CallDetail(c *gin.Context) {
	service, workspaceID, connectionID, err := handler.scope(c, true)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	callID, err := agentapi.ParseID(c.Param("call_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.Request.URL.RawQuery != "" || c.Request.URL.ForceQuery {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("query", "This operation does not accept query parameters"))
		return
	}
	result, err := service.CallDetail(c.Request.Context(), workspaceID, connectionID, callID)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusOK, "OK", callData(result))
}
