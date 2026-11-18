package model

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/santhosh-tekuri/jsonschema/v6"
	"gorm.io/gorm"
)

// AgentMCPCall is an append-only admission receipt with a single fenced result.
// No raw arguments, endpoint, authentication data or remote diagnostics belong here.
type AgentMCPCall struct {
	ID           int64   `json:"-" gorm:"primaryKey;index:idx_ag_mcp_calls_connection_id,priority:2"`
	TeamID       int64   `json:"-" gorm:"type:bigint;not null"`
	WorkspaceID  int64   `json:"-" gorm:"type:bigint;not null;uniqueIndex:ux_ag_mcp_calls_workspace_key,priority:1"`
	CreatedBy    int64   `json:"-" gorm:"type:bigint;not null"`
	ConnectionID int64   `json:"-" gorm:"type:bigint;not null;index:idx_ag_mcp_calls_connection_id,priority:1"`
	ToolID       int64   `json:"-" gorm:"type:bigint;not null"`
	ToolName     string  `json:"-" gorm:"type:varchar(256);not null"`
	SchemaHash   string  `json:"-" gorm:"type:char(64);not null"`
	KeyHash      string  `json:"-" gorm:"type:char(64);not null;uniqueIndex:ux_ag_mcp_calls_workspace_key,priority:2"`
	RequestHash  string  `json:"-" gorm:"type:char(64);not null"`
	Fence        string  `json:"-" gorm:"type:char(64);not null"`
	Status       string  `json:"-" gorm:"type:varchar(16);not null"`
	CreatedAt    int64   `json:"-" gorm:"type:bigint;not null;autoCreateTime:false"`
	DeadlineAt   int64   `json:"-" gorm:"type:bigint;not null"`
	DispatchedAt *int64  `json:"-" gorm:"type:bigint"`
	FinishedAt   *int64  `json:"-" gorm:"type:bigint"`
	ErrorCode    *string `json:"-" gorm:"type:varchar(64)"`
	ResultJSON   string  `json:"-" gorm:"type:text;not null"`
}

func (AgentMCPCall) TableName() string { return "ag_mcp_calls" }

func ValidateAgentMCPArguments(schemaJSON, arguments string) error {
	// Preserve numeric lexemes in both the schema and instance. Converting to
	// float64 would silently round integer bounds above 2^53.
	var schema any
	if common.DecodeJSONNumbers(strings.NewReader(schemaJSON), &schema) != nil || !agentMCPNumbersBounded(schema) {
		return ErrAgentMCPInvalid
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	// Only the supplied document and embedded standard metaschemas are allowed;
	// neither network nor filesystem references may load external resources.
	compiler.UseLoader(nil)
	const schemaURL = "https://aivale.invalid/mcp-tool.schema.json"
	if compiler.AddResource(schemaURL, schema) != nil {
		return ErrAgentMCPInvalid
	}
	resolved, err := compiler.Compile(schemaURL)
	if err != nil {
		return ErrAgentMCPInvalid
	}
	var value any
	if common.DecodeJSONNumbers(strings.NewReader(arguments), &value) != nil || !agentMCPNumbersBounded(value) || resolved.Validate(value) != nil {
		return agenttypes.NewInvalidArgument("arguments", "Arguments do not match the approved tool schema")
	}
	return nil
}

// The validator uses rational arithmetic. Bound its numeric input before
// compilation or validation, including enum/const and uniqueItems hashing.
// No conversion to floating point is performed, so accepted integers stay exact.
func agentMCPNumbersBounded(value any) bool {
	switch value := value.(type) {
	case json.Number:
		text := value.String()
		if len(text) > 256 {
			return false
		}
		if index := strings.IndexAny(text, "eE"); index >= 0 {
			exponent, err := strconv.Atoi(text[index+1:])
			return err == nil && exponent >= -1000 && exponent <= 1000
		}
	case map[string]any:
		for _, child := range value {
			if !agentMCPNumbersBounded(child) {
				return false
			}
		}
	case []any:
		for _, child := range value {
			if !agentMCPNumbersBounded(child) {
				return false
			}
		}
	}
	return true
}

func ReadAgentMCPCall(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connectionID, id int64) (*AgentMCPCall, error) {
	if !agentDraftWriteScopeValid(tx, facts) {
		return nil, ErrAgentMCPInvalid
	}
	var row AgentMCPCall
	err := lockForUpdate(tx).Where("id = ? AND connection_id = ? AND workspace_id = ? AND team_id = ?", id, connectionID, facts.Workspace.ID, facts.TeamID).Take(&row).Error
	return &row, err
}

func AdmitAgentMCPCall(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connectionID, toolID int64, input agenttypes.MCPCallRequest, keyHash, requestHash string) (*AgentMCPCall, *AgentMCPConnection, *AgentMCPTool, bool, error) {
	connection, err := LockAgentMCPConnection(tx, facts, connectionID)
	if err != nil {
		return nil, nil, nil, false, err
	}
	var old AgentMCPCall
	err = lockForUpdate(tx).Where("workspace_id = ? AND team_id = ? AND key_hash = ?", facts.Workspace.ID, facts.TeamID, keyHash).Take(&old).Error
	if err == nil {
		if old.RequestHash != requestHash || old.CreatedBy != facts.UserID {
			return nil, nil, nil, false, agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
		}
		return &old, connection, nil, true, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, nil, false, err
	}
	var active int64
	if err := tx.Model(&AgentMCPCall{}).Where("workspace_id = ? AND team_id = ? AND status = ? AND deadline_at > ?", facts.Workspace.ID, facts.TeamID, "running", time.Now().UnixMilli()).Count(&active).Error; err != nil {
		return nil, nil, nil, false, err
	}
	if active >= 4 {
		return nil, nil, nil, false, agenttypes.NewError(agenttypes.ConcurrencyLimit, nil)
	}
	tool, err := ValidateAgentMCPCallTarget(tx, facts, connection, toolID, input.ConnectionRevision, input.ExpectedRevision, input.SchemaHash)
	if err != nil {
		return nil, nil, nil, false, err
	}
	if err := ValidateAgentMCPArguments(tool.InputSchemaJSON, string(input.Arguments)); err != nil {
		return nil, nil, nil, false, err
	}
	var fence [32]byte
	if _, err := rand.Read(fence[:]); err != nil {
		return nil, nil, nil, false, err
	}
	now := time.Now().UnixMilli()
	row := &AgentMCPCall{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, CreatedBy: facts.UserID, ConnectionID: connectionID, ToolID: toolID,
		ToolName: tool.ToolName, SchemaHash: tool.SchemaHash, KeyHash: keyHash, RequestHash: requestHash, Fence: hex.EncodeToString(fence[:]),
		Status: "running", CreatedAt: now, DeadlineAt: now + 30_000, ResultJSON: ""}
	if err := tx.Create(row).Error; err != nil {
		return nil, nil, nil, false, err
	}
	return row, connection, tool, false, nil
}

func ValidateAgentMCPCallTarget(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connection *AgentMCPConnection, toolID, connectionRevision, toolRevision int64, schemaHash string) (*AgentMCPTool, error) {
	if connection.Revision != connectionRevision {
		return nil, ErrAgentMCPRevision
	}
	if connection.Status != "active" {
		return nil, ErrAgentMCPUnavailable
	}
	if err := validateAgentMCPDiscovery(tx, facts, connection); err != nil {
		return nil, err
	}
	var tool AgentMCPTool
	if err := lockForUpdate(tx).Where("id = ? AND connection_id = ? AND workspace_id = ? AND team_id = ?", toolID, connection.ID, facts.Workspace.ID, facts.TeamID).Take(&tool).Error; err != nil {
		return nil, err
	}
	if tool.Revision != toolRevision || tool.SchemaHash != schemaHash {
		return nil, ErrAgentMCPSchema
	}
	if tool.Present != 1 || tool.Enabled != 1 || tool.RiskLevel != "read_only" || tool.ApprovalPolicy != "always" {
		return nil, ErrAgentMCPUnavailable
	}
	return &tool, nil
}

// ProjectAgentMCPCall reports expired receipts conservatively without a GET
// performing writes. The persisted deadline also fences every late completion.
func ProjectAgentMCPCall(row *AgentMCPCall) (agenttypes.MCPCall, error) {
	result := agenttypes.MCPCall{ID: row.ID, ConnectionID: row.ConnectionID, ToolID: row.ToolID, ToolName: row.ToolName, SchemaHash: row.SchemaHash, Status: row.Status, ErrorCode: row.ErrorCode, CreatedAt: row.CreatedAt, FinishedAt: row.FinishedAt}
	if row.Status == "running" && row.DeadlineAt <= time.Now().UnixMilli() {
		code := string(agenttypes.CallOutcomeUnknown)
		result.Status, result.ErrorCode, result.FinishedAt = "unknown", &code, &row.DeadlineAt
		if row.DispatchedAt == nil {
			code = string(agenttypes.StepTimeout)
			result.Status = "failed"
		}
	}
	if result.FinishedAt != nil {
		duration := max(int64(0), *result.FinishedAt-row.CreatedAt)
		result.DurationMS = &duration
	}
	if result.Status == "succeeded" {
		var content agenttypes.MCPCallResult
		if common.UnmarshalJsonStr(row.ResultJSON, &content) != nil {
			return result, ErrAgentMCPInvalid
		}
		result.Result = &content
	}
	return result, nil
}
