package model

import (
	"bytes"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// A binding must exactly match an entry already committed by this transaction's
// new-version assembly. Direct insertion cannot add capabilities to a version
// whose frozen config did not name them.
func (binding *AgentToolBinding) BeforeCreate(tx *gorm.DB) error {
	if binding.ID != 0 || binding.TeamID <= 0 || binding.WorkspaceID <= 0 || binding.AgentVersionID <= 0 ||
		binding.MCPToolID <= 0 || !agentDigestValid(binding.SchemaHash) || binding.ApprovalPolicy != "always" || binding.ArgumentPolicyJSON != `{}` ||
		binding.MaxCalls < 1 || binding.MaxCalls > 64 || binding.TimeoutSeconds < 1 || binding.TimeoutSeconds > 60 {
		return ErrAgentMCPInvalid
	}
	var version AgentVersion
	if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", binding.AgentVersionID, binding.TeamID, binding.WorkspaceID).Take(&version).Error; err != nil {
		return err
	}
	var tool AgentMCPTool
	if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", binding.MCPToolID, binding.TeamID, binding.WorkspaceID).Take(&tool).Error; err != nil {
		return err
	}
	var connection AgentMCPConnection
	if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", tool.ConnectionID, binding.TeamID, binding.WorkspaceID).Take(&connection).Error; err != nil {
		return err
	}
	if tool.SchemaHash != binding.SchemaHash {
		return ErrAgentMCPSchema
	}
	fields, err := common.UnmarshalJSONObjectStrict([]byte(version.ConfigJSON))
	if err != nil {
		return ErrAgentMCPInvalid
	}
	var entries []struct {
		ToolID         string            `json:"mcp_tool_id"`
		SchemaHash     string            `json:"schema_hash"`
		Snapshot       common.RawMessage `json:"tool_snapshot"`
		ApprovalPolicy string            `json:"approval_policy"`
		ArgumentPolicy common.RawMessage `json:"argument_policy"`
		MaxCalls       int32             `json:"max_calls"`
		TimeoutSeconds int32             `json:"timeout_seconds"`
	}
	if common.Unmarshal(fields["tool_bindings"], &entries) != nil || len(entries) > 32 {
		return ErrAgentMCPInvalid
	}
	for _, entry := range entries {
		if entry.ToolID != strconv.FormatInt(binding.MCPToolID, 10) {
			continue
		}
		canonical, err := canonicalAgentDefinitionObject(string(entry.Snapshot), false)
		if err != nil || entry.SchemaHash != binding.SchemaHash || canonical != binding.ToolSnapshotJSON || entry.ApprovalPolicy != binding.ApprovalPolicy ||
			!bytes.Equal(entry.ArgumentPolicy, []byte(binding.ArgumentPolicyJSON)) || entry.MaxCalls != binding.MaxCalls || entry.TimeoutSeconds != binding.TimeoutSeconds {
			return ErrAgentMCPInvalid
		}
		binding.CreatedAt = time.Now().UnixMilli()
		return nil
	}
	return ErrAgentMCPInvalid
}

func prepareAgentMCPBindings(tx *gorm.DB, version *AgentVersion, selections []agenttypes.MCPToolSelection) ([]*AgentToolBinding, error) {
	if len(selections) == 0 {
		return nil, nil
	}
	if version.ID != 0 || len(selections) > 32 {
		return nil, ErrAgentMCPInvalid
	}
	facts := &AgentWorkspaceWriteFacts{TeamID: version.TeamID, UserID: version.CreatedBy}
	var workspace AgentWorkspace
	if err := tx.Where("id = ? AND team_id = ? AND archived_at IS NULL AND status = ?", version.WorkspaceID, version.TeamID, AgentWorkspaceStatusActive).Take(&workspace).Error; err != nil {
		return nil, err
	}
	facts.Workspace = &workspace
	fields, err := common.UnmarshalJSONObjectStrict([]byte(version.ConfigJSON))
	if err != nil {
		return nil, ErrAgentMCPInvalid
	}
	var previous []common.RawMessage
	if common.Unmarshal(fields["tool_bindings"], &previous) != nil || previous == nil || len(previous) != 0 {
		return nil, ErrAgentMCPInvalid
	}
	bindings := make([]*AgentToolBinding, 0, len(selections))
	configBindings := make([]map[string]any, 0, len(selections))
	seen := map[int64]bool{}
	for _, selection := range selections {
		if selection.ToolID <= 0 || seen[selection.ToolID] || selection.MaxCalls < 1 || selection.MaxCalls > 64 || selection.TimeoutSeconds < 1 || selection.TimeoutSeconds > 60 {
			return nil, ErrAgentMCPInvalid
		}
		seen[selection.ToolID] = true
		tool, connection, err := resolveAgentMCPTool(tx, facts, selection.ToolID, selection.SchemaHash)
		if err != nil {
			return nil, err
		}
		qualified := AgentMCPQualifiedToolName(connection.ID, tool.ID)
		snapshot, err := common.Marshal(map[string]any{"schema_version": 1, "connection_id": strconv.FormatInt(connection.ID, 10), "tool_id": strconv.FormatInt(tool.ID, 10),
			"name": qualified, "original_name": tool.ToolName, "title": tool.Title, "description": tool.Description, "input_schema": common.RawMessage(tool.InputSchemaJSON),
			"output_schema": common.RawMessage(tool.OutputSchemaJSON), "annotations": common.RawMessage(tool.AnnotationsJSON)})
		if err != nil {
			return nil, err
		}
		canonicalSnapshot, err := canonicalAgentDefinitionObject(string(snapshot), false)
		if err != nil {
			return nil, err
		}
		binding := &AgentToolBinding{CreatedAt: time.Now().UnixMilli(), TeamID: version.TeamID, WorkspaceID: version.WorkspaceID, MCPToolID: tool.ID,
			SchemaHash: tool.SchemaHash, ToolSnapshotJSON: canonicalSnapshot, ApprovalPolicy: "always", ArgumentPolicyJSON: `{}`, MaxCalls: selection.MaxCalls, TimeoutSeconds: selection.TimeoutSeconds}
		bindings = append(bindings, binding)
		configBindings = append(configBindings, map[string]any{"mcp_tool_id": strconv.FormatInt(tool.ID, 10), "schema_hash": tool.SchemaHash,
			"tool_snapshot": common.RawMessage(snapshot), "approval_policy": "always", "argument_policy": map[string]any{}, "max_calls": selection.MaxCalls, "timeout_seconds": selection.TimeoutSeconds})
	}
	encoded, err := common.Marshal(configBindings)
	if err != nil {
		return nil, err
	}
	fields["tool_bindings"] = encoded
	config, err := common.Marshal(fields)
	if err != nil || len(config) > 60*1024 {
		return nil, ErrAgentMCPInvalid
	}
	version.ConfigJSON, version.ConfigHash = string(config), ""
	return bindings, nil
}

func resolveAgentMCPTool(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, toolID int64, schemaHash string) (*AgentMCPTool, *AgentMCPConnection, error) {
	var row AgentMCPTool
	if !agentDraftWriteScopeValid(tx, facts) || toolID <= 0 || !agentDigestValid(schemaHash) {
		return nil, nil, ErrAgentMCPInvalid
	}
	if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", toolID, facts.TeamID, facts.Workspace.ID).Take(&row).Error; err != nil {
		return nil, nil, err
	}
	connection, err := LockAgentMCPConnection(tx, facts, row.ConnectionID)
	if err != nil {
		return nil, nil, err
	}
	if row.SchemaHash != schemaHash {
		return nil, nil, ErrAgentMCPSchema
	}
	if connection.Status != "active" || row.Enabled != 1 || row.Present != 1 || row.RiskLevel != "read_only" || row.ApprovalPolicy != "always" {
		return nil, nil, ErrAgentMCPUnavailable
	}
	if err := validateAgentMCPDiscovery(tx, facts, connection); err != nil {
		return nil, nil, err
	}
	return &row, connection, nil
}

func ReadAgentMCPBindings(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, versionID int64, validateCurrent bool) ([]agenttypes.MCPToolBinding, error) {
	if !agentDraftWriteScopeValid(tx, facts) || versionID <= 0 {
		return nil, ErrAgentMCPInvalid
	}
	var version AgentVersion
	query := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", versionID, facts.TeamID, facts.Workspace.ID)
	if validateCurrent {
		query = query.Where("revoked_at IS NULL")
	}
	if err := query.Take(&version).Error; err != nil {
		return nil, err
	}
	var definition AgentDefinition
	if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ? AND archived_at IS NULL", version.AgentID, facts.TeamID, facts.Workspace.ID).Take(&definition).Error; err != nil {
		return nil, err
	}
	rows := []AgentToolBinding{}
	if err := tx.Where("agent_version_id = ? AND team_id = ? AND workspace_id = ?", versionID, facts.TeamID, facts.Workspace.ID).Order("id ASC").Limit(33).Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) > 32 {
		return nil, ErrAgentMCPInvalid
	}
	result := make([]agenttypes.MCPToolBinding, 0, len(rows))
	for _, row := range rows {
		var tool AgentMCPTool
		if err := tx.Where("id = ? AND team_id = ? AND workspace_id = ?", row.MCPToolID, facts.TeamID, facts.Workspace.ID).Take(&tool).Error; err != nil {
			return nil, err
		}
		if validateCurrent {
			if definition.Status != AgentDefinitionStatusActive {
				return nil, ErrAgentMCPUnavailable
			}
			if _, _, err := resolveAgentMCPTool(tx, facts, row.MCPToolID, row.SchemaHash); err != nil {
				return nil, err
			}
		}
		result = append(result, agenttypes.MCPToolBinding{ID: row.ID, VersionID: row.AgentVersionID, ToolID: row.MCPToolID, ConnectionID: tool.ConnectionID,
			QualifiedName: AgentMCPQualifiedToolName(tool.ConnectionID, tool.ID), SchemaHash: row.SchemaHash, ToolSnapshot: row.ToolSnapshotJSON, ApprovalPolicy: row.ApprovalPolicy,
			ArgumentPolicy: row.ArgumentPolicyJSON, MaxCalls: row.MaxCalls, TimeoutSeconds: row.TimeoutSeconds})
	}
	return result, nil
}
