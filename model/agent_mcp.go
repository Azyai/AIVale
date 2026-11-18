package model

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/google/jsonschema-go/jsonschema"
	"gorm.io/gorm"
)

var (
	ErrAgentMCPInvalid     = errors.New("invalid MCP catalog input")
	ErrAgentMCPRevision    = errors.New("MCP catalog revision conflict")
	ErrAgentMCPSchema      = errors.New("MCP tool schema changed")
	ErrAgentMCPUnavailable = errors.New("MCP tool unavailable")
)

// Persistence records are never serialized into an HTTP response.
type AgentMCPConnection struct {
	ID                int64   `json:"-" gorm:"primaryKey;index:idx_ag_mcp_connections_workspace_status_id,priority:3"`
	CreatedAt         int64   `json:"-" gorm:"type:bigint;not null;autoCreateTime:false"`
	UpdatedAt         int64   `json:"-" gorm:"type:bigint;not null;autoUpdateTime:false"`
	Revision          int64   `json:"-" gorm:"type:bigint;not null"`
	TeamID            int64   `json:"-" gorm:"type:bigint;not null"`
	WorkspaceID       int64   `json:"-" gorm:"type:bigint;not null;index:idx_ag_mcp_connections_workspace_status_id,priority:1"`
	CreatedBy         int64   `json:"-" gorm:"type:bigint;not null"`
	UpdatedBy         *int64  `json:"-" gorm:"type:bigint"`
	ArchivedAt        *int64  `json:"-" gorm:"type:bigint"`
	Name              string  `json:"-" gorm:"type:varchar(128);not null"`
	Transport         string  `json:"-" gorm:"type:varchar(24);not null"`
	EndpointURL       *string `json:"-" gorm:"type:varchar(2048)"`
	RuntimeConfigJSON string  `json:"-" gorm:"type:text;not null"`
	CredentialID      *int64  `json:"-" gorm:"type:bigint;index:idx_ag_mcp_connections_credential"`
	Status            string  `json:"-" gorm:"type:varchar(16);not null;index:idx_ag_mcp_connections_workspace_status_id,priority:2"`
	AuthMode          string  `json:"-" gorm:"type:varchar(16);not null"`
	ProtocolVersion   *string `json:"-" gorm:"type:varchar(32)"`
	DiscoveryRevision int64   `json:"-" gorm:"type:bigint;not null"`
	PolicyEpoch       int64   `json:"-" gorm:"type:bigint;not null"`
	LastCheckedAt     *int64  `json:"-" gorm:"type:bigint"`
	LastErrorCode     *string `json:"-" gorm:"type:varchar(64)"`
	ToolPolicyJSON    string  `json:"-" gorm:"type:text;not null"`
}

func (AgentMCPConnection) TableName() string { return "ag_mcp_connections" }

type AgentMCPTool struct {
	ID                int64   `json:"-" gorm:"primaryKey;index:idx_ag_mcp_tools_connection_present_enabled_id,priority:4"`
	CreatedAt         int64   `json:"-" gorm:"type:bigint;not null;autoCreateTime:false"`
	UpdatedAt         int64   `json:"-" gorm:"type:bigint;not null;autoUpdateTime:false"`
	Revision          int64   `json:"-" gorm:"type:bigint;not null"`
	TeamID            int64   `json:"-" gorm:"type:bigint;not null"`
	WorkspaceID       int64   `json:"-" gorm:"type:bigint;not null"`
	ConnectionID      int64   `json:"-" gorm:"type:bigint;not null;uniqueIndex:ux_ag_mcp_tools_connection_name_hash,priority:1;index:idx_ag_mcp_tools_connection_present_enabled_id,priority:1"`
	ToolName          string  `json:"-" gorm:"type:varchar(256);not null"`
	ToolNameHash      string  `json:"-" gorm:"type:char(64);not null;uniqueIndex:ux_ag_mcp_tools_connection_name_hash,priority:2"`
	Title             *string `json:"-" gorm:"type:varchar(256)"`
	Description       string  `json:"-" gorm:"type:text;not null"`
	InputSchemaJSON   string  `json:"-" gorm:"type:text;not null"`
	OutputSchemaJSON  string  `json:"-" gorm:"type:text;not null"`
	SchemaHash        string  `json:"-" gorm:"type:char(64);not null"`
	AnnotationsJSON   string  `json:"-" gorm:"type:text;not null"`
	RiskLevel         string  `json:"-" gorm:"type:varchar(16);not null"`
	ApprovalPolicy    string  `json:"-" gorm:"type:varchar(24);not null"`
	Enabled           int32   `json:"-" gorm:"type:int;not null;index:idx_ag_mcp_tools_connection_present_enabled_id,priority:3"`
	Present           int32   `json:"-" gorm:"type:int;not null;index:idx_ag_mcp_tools_connection_present_enabled_id,priority:2"`
	DiscoveryRevision int64   `json:"-" gorm:"type:bigint;not null"`
}

func (AgentMCPTool) TableName() string { return "ag_mcp_tools" }

type AgentToolBinding struct {
	ID                 int64  `json:"-" gorm:"primaryKey"`
	CreatedAt          int64  `json:"-" gorm:"type:bigint;not null;autoCreateTime:false"`
	TeamID             int64  `json:"-" gorm:"type:bigint;not null"`
	WorkspaceID        int64  `json:"-" gorm:"type:bigint;not null"`
	AgentVersionID     int64  `json:"-" gorm:"type:bigint;not null;uniqueIndex:ux_ag_tool_bindings_version_tool,priority:1"`
	MCPToolID          int64  `json:"-" gorm:"type:bigint;not null;uniqueIndex:ux_ag_tool_bindings_version_tool,priority:2"`
	SchemaHash         string `json:"-" gorm:"type:char(64);not null"`
	ToolSnapshotJSON   string `json:"-" gorm:"type:text;not null"`
	ApprovalPolicy     string `json:"-" gorm:"type:varchar(24);not null"`
	ArgumentPolicyJSON string `json:"-" gorm:"type:text;not null"`
	MaxCalls           int32  `json:"-" gorm:"type:int;not null"`
	TimeoutSeconds     int32  `json:"-" gorm:"type:int;not null"`
}

func (AgentToolBinding) TableName() string            { return "ag_agent_tool_bindings" }
func (*AgentToolBinding) BeforeUpdate(*gorm.DB) error { return ErrAgentVersionImmutable }
func (*AgentToolBinding) BeforeDelete(*gorm.DB) error { return ErrAgentVersionImmutable }

func agentMCPText(value string, maxBytes, maxRunes int, empty bool) bool {
	return utf8.ValidString(value) && len(value) <= maxBytes && utf8.RuneCountInString(value) <= maxRunes &&
		(empty || strings.TrimSpace(value) != "") && !strings.ContainsFunc(value, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' })
}

// CanonicalAgentMCPObject keeps numbers exact, rejects duplicate keys at every
// depth and limits traversal. It never dereferences a URI or runs expressions.
func CanonicalAgentMCPObject(value string) (string, error) {
	if len(value) < 2 || len(value) > 16*1024 {
		return "", ErrAgentMCPInvalid
	}
	if _, err := common.UnmarshalJSONObjectStrict([]byte(value)); err != nil {
		return "", ErrAgentMCPInvalid
	}
	remaining := 1024
	canonical, err := canonicalAgentMCPValue([]byte(value), 0, &remaining)
	return string(canonical), err
}

func canonicalAgentMCPValue(raw []byte, depth int, remaining *int) ([]byte, error) {
	if depth > 16 || *remaining <= 0 {
		return nil, ErrAgentMCPInvalid
	}
	*remaining--
	raw = bytes.TrimSpace(raw)
	switch raw[0] {
	case '{':
		fields, err := common.UnmarshalJSONObjectStrict(raw)
		if err != nil {
			return nil, ErrAgentMCPInvalid
		}
		for key, child := range fields {
			fields[key], err = canonicalAgentMCPValue(child, depth+1, remaining)
			if err != nil {
				return nil, err
			}
		}
		return common.Marshal(fields)
	case '[':
		var items []common.RawMessage
		if common.Unmarshal(raw, &items) != nil {
			return nil, ErrAgentMCPInvalid
		}
		for i := range items {
			var err error
			items[i], err = canonicalAgentMCPValue(items[i], depth+1, remaining)
			if err != nil {
				return nil, err
			}
		}
		return common.Marshal(items)
	case '"':
		var text string
		if common.Unmarshal(raw, &text) != nil {
			return nil, ErrAgentMCPInvalid
		}
		return common.Marshal(text)
	default:
		return raw, nil // strict parsing of the complete object already validated scalars.
	}
}

func agentMCPConfigValid(value agenttypes.MCPConnectionConfig) bool {
	if !agentMCPText(value.Name, 512, 128, false) || strings.ContainsAny(value.Name, "\n\t") ||
		len(value.EndpointURL) > 2048 || !utf8.ValidString(value.EndpointURL) ||
		!slices.Contains([]string{"none", "api_key", "bearer"}, value.AuthMode) ||
		(value.AuthMode == "none") != (value.CredentialID == nil) || value.CredentialID != nil && *value.CredentialID <= 0 {
		return false
	}
	u, err := url.Parse(value.EndpointURL)
	return err == nil && slices.Contains([]string{"http", "https"}, u.Scheme) && u.Hostname() != "" &&
		u.User == nil && u.RawQuery == "" && !u.ForceQuery && u.Fragment == "" && u.Opaque == "" && u.String() == value.EndpointURL
}

// This is structural storage validation only. P04-T03 must authorize the actual
// resolved/dialled network target before any connector may perform discovery.
func CreateAgentMCPConnection(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, value agenttypes.MCPConnectionConfig) (*AgentMCPConnection, error) {
	if !agentDraftWriteScopeValid(tx, facts) || !agentMCPConfigValid(value) {
		return nil, ErrAgentMCPInvalid
	}
	row := &AgentMCPConnection{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, CreatedBy: facts.UserID,
		Name: value.Name, EndpointURL: &value.EndpointURL, Transport: "http", AuthMode: value.AuthMode, CredentialID: value.CredentialID,
		Status: "disabled", RuntimeConfigJSON: `{"schema_version":1}`, ToolPolicyJSON: `{"approval_policy":"always"}`, Revision: 1, PolicyEpoch: 1,
		CreatedAt: time.Now().UnixMilli(), UpdatedAt: time.Now().UnixMilli()}
	if _, err := checkAgentMCPCredential(tx, facts, row); err != nil {
		return nil, err
	}
	return row, tx.Create(row).Error
}

func LockAgentMCPConnection(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id int64) (*AgentMCPConnection, error) {
	if !agentDraftWriteScopeValid(tx, facts) || id <= 0 {
		return nil, ErrAgentMCPInvalid
	}
	var row AgentMCPConnection
	err := lockForUpdate(tx).Where("id = ? AND team_id = ? AND workspace_id = ? AND archived_at IS NULL", id, facts.TeamID, facts.Workspace.ID).Take(&row).Error
	return &row, err
}

func checkAgentMCPCredential(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connection *AgentMCPConnection) (int64, error) {
	if connection.AuthMode == "none" && connection.CredentialID == nil {
		return 0, nil
	}
	if connection.CredentialID == nil || connection.EndpointURL == nil {
		return 0, ErrAgentMCPUnavailable
	}
	var row AgentCredential
	err := lockForUpdate(tx).Select(AgentCredentialMetadataColumns).Where("id = ? AND team_id = ? AND workspace_id = ? AND archived_at IS NULL", *connection.CredentialID, facts.TeamID, facts.Workspace.ID).Take(&row).Error
	if err != nil {
		return 0, err
	}
	var hosts []string
	u, err := url.Parse(*connection.EndpointURL)
	if err != nil || common.UnmarshalJsonStr(row.AllowedHostsJSON, &hosts) != nil || row.Status != "active" ||
		row.Kind != connection.AuthMode || row.SecretVersion < 1 || row.ExpiresAt != nil && *row.ExpiresAt <= time.Now().UnixMilli() ||
		!slices.Contains(hosts, strings.ToLower(u.Hostname())) {
		return 0, ErrAgentMCPUnavailable
	}
	return row.SecretVersion, nil
}

func UpdateAgentMCPConnection(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id, revision int64, value agenttypes.MCPConnectionConfig) (*AgentMCPConnection, error) {
	row, err := LockAgentMCPConnection(tx, facts, id)
	if err != nil {
		return nil, err
	}
	if row.Revision != revision {
		return nil, ErrAgentMCPRevision
	}
	if !agentMCPConfigValid(value) || row.Status == "archived" || revision >= agentDefinitionMaxInteger || row.PolicyEpoch >= agentDefinitionMaxInteger {
		return nil, ErrAgentMCPInvalid
	}
	row.Name, row.EndpointURL, row.AuthMode, row.CredentialID = value.Name, &value.EndpointURL, value.AuthMode, value.CredentialID
	if _, err := checkAgentMCPCredential(tx, facts, row); err != nil {
		return nil, err
	}
	// Even a metadata edit invalidates an in-flight discovery. Never reset the
	// monotone discovery counter or delete the old catalog/binding evidence.
	changes := map[string]any{"name": row.Name, "endpoint_url": row.EndpointURL, "auth_mode": row.AuthMode, "credential_id": row.CredentialID,
		"status": "disabled", "protocol_version": nil, "runtime_config_json": `{"schema_version":1}`, "last_checked_at": nil, "last_error_code": nil, "policy_epoch": row.PolicyEpoch + 1}
	if err := saveAgentMCPConnection(tx, facts, row, revision, changes); err != nil {
		return nil, err
	}
	// A new endpoint/auth subject must not inherit the old server's approvals,
	// even when it happens to advertise an identical tool schema.
	if err := tx.Model(&AgentMCPTool{}).Where("connection_id = ? AND team_id = ? AND workspace_id = ?", row.ID, facts.TeamID, facts.Workspace.ID).
		Updates(map[string]any{"present": 0, "enabled": 0, "risk_level": "unknown", "approval_policy": "always", "updated_at": time.Now().UnixMilli(), "revision": gorm.Expr("revision + ?", 1)}).Error; err != nil {
		return nil, err
	}
	return LockAgentMCPConnection(tx, facts, id)
}

func saveAgentMCPConnection(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentMCPConnection, previous int64, changes map[string]any) error {
	if previous < 1 || previous >= agentDefinitionMaxInteger {
		return ErrAgentMCPInvalid
	}
	changes["revision"], changes["updated_at"], changes["updated_by"] = previous+1, max(time.Now().UnixMilli(), row.UpdatedAt), facts.UserID
	result := tx.Model(&AgentMCPConnection{}).Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND archived_at IS NULL", row.ID, facts.TeamID, facts.Workspace.ID, previous).Updates(changes)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrAgentMCPRevision
	}
	return nil
}

func SetAgentMCPConnectionEnabled(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id, revision int64, enabled bool) (*AgentMCPConnection, error) {
	row, err := LockAgentMCPConnection(tx, facts, id)
	if err != nil {
		return nil, err
	}
	if row.Revision != revision {
		return nil, ErrAgentMCPRevision
	}
	if row.Status == "archived" || row.PolicyEpoch >= agentDefinitionMaxInteger {
		return nil, ErrAgentMCPInvalid
	}
	status := "disabled"
	if enabled {
		if err := validateAgentMCPDiscovery(tx, facts, row); err != nil {
			return nil, err
		}
		status = "active"
	}
	if err := saveAgentMCPConnection(tx, facts, row, revision, map[string]any{"status": status, "policy_epoch": row.PolicyEpoch + 1}); err != nil {
		return nil, err
	}
	return LockAgentMCPConnection(tx, facts, id)
}

func validateAgentMCPDiscovery(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentMCPConnection) error {
	if row.Status == "error" || row.LastErrorCode != nil {
		return ErrAgentMCPUnavailable
	}
	secretVersion, err := checkAgentMCPCredential(tx, facts, row)
	if err != nil {
		return err
	}
	var config struct {
		CredentialSecretVersion int64 `json:"credential_secret_version"`
	}
	if row.ProtocolVersion == nil || row.DiscoveryRevision < 1 || common.UnmarshalJsonStr(row.RuntimeConfigJSON, &config) != nil || config.CredentialSecretVersion != secretVersion {
		return ErrAgentMCPUnavailable
	}
	return nil
}

func AgentMCPCredentialVersion(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id int64) (int64, error) {
	row, err := LockAgentMCPConnection(tx, facts, id)
	if err != nil {
		return 0, err
	}
	return checkAgentMCPCredential(tx, facts, row)
}

// RecordAgentMCPCheck only records a fenced observation. A handshake never
// replaces the complete catalog or grants execution permission.
func RecordAgentMCPCheck(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, snapshot agenttypes.MCPDiscoverySnapshot, code string) (*AgentMCPConnection, error) {
	row, err := LockAgentMCPConnection(tx, facts, snapshot.ConnectionID)
	if err != nil {
		return nil, err
	}
	if row.Revision != snapshot.ExpectedRevision || row.PolicyEpoch != snapshot.PolicyEpoch {
		return nil, ErrAgentMCPRevision
	}
	version, err := checkAgentMCPCredential(tx, facts, row)
	if err != nil {
		return nil, err
	}
	if version != snapshot.CredentialSecretVersion {
		return nil, ErrAgentMCPRevision
	}
	changes := map[string]any{"last_checked_at": time.Now().UnixMilli()}
	if code != "" {
		if !slices.Contains([]string{string(agenttypes.MCPAuthenticationFailed), string(agenttypes.MCPProtocolUnsupported), string(agenttypes.MCPDiscoveryInvalid), string(agenttypes.MCPEgressBlocked), string(agenttypes.ToolUpstreamError), string(agenttypes.StepTimeout)}, code) || row.PolicyEpoch >= agentDefinitionMaxInteger {
			return nil, ErrAgentMCPInvalid
		}
		changes["status"], changes["last_error_code"], changes["policy_epoch"] = "error", code, row.PolicyEpoch+1
	}
	if err := saveAgentMCPConnection(tx, facts, row, snapshot.ExpectedRevision, changes); err != nil {
		return nil, err
	}
	return LockAgentMCPConnection(tx, facts, row.ID)
}

func normalizeAgentMCPTool(value agenttypes.MCPToolContract) (*AgentMCPTool, error) {
	if !agentMCPText(value.Name, 1024, 256, false) || strings.ContainsFunc(value.Name, unicode.IsSpace) ||
		!agentMCPText(value.Description, 8192, 8192, true) || value.Title != nil && !agentMCPText(*value.Title, 1024, 256, true) {
		return nil, ErrAgentMCPInvalid
	}
	input, err := CanonicalAgentMCPObject(value.InputSchema)
	if err != nil {
		return nil, err
	}
	output, err := CanonicalAgentMCPObject(value.OutputSchema)
	if err != nil {
		return nil, err
	}
	for index, raw := range []string{input, output} {
		var schema jsonschema.Schema
		if common.UnmarshalJsonStr(raw, &schema) != nil || index == 0 && schema.Type != "object" {
			return nil, ErrAgentMCPInvalid
		}
		// Explicit deny-loader: local schema checking must never cause an SSRF.
		if _, err := schema.Resolve(&jsonschema.ResolveOptions{Loader: rejectAgentMCPSchemaReference}); err != nil {
			return nil, ErrAgentMCPInvalid
		}
	}
	annotations, err := CanonicalAgentMCPObject(value.Annotations)
	if err != nil {
		return nil, err
	}
	contract, err := common.Marshal(map[string]any{"name": value.Name, "title": value.Title, "description": value.Description, "input_schema": common.RawMessage(input), "output_schema": common.RawMessage(output), "annotations": common.RawMessage(annotations)})
	if err != nil {
		return nil, err
	}
	nameHash, contractHash := sha256.Sum256([]byte(value.Name)), sha256.Sum256(contract)
	return &AgentMCPTool{ToolName: value.Name, ToolNameHash: hex.EncodeToString(nameHash[:]), Title: value.Title, Description: value.Description,
		InputSchemaJSON: input, OutputSchemaJSON: output, AnnotationsJSON: annotations, SchemaHash: hex.EncodeToString(contractHash[:]), RiskLevel: "unknown", ApprovalPolicy: "always", Present: 1, Revision: 1}, nil
}

func rejectAgentMCPSchemaReference(*url.URL) (*jsonschema.Schema, error) {
	return nil, ErrAgentMCPInvalid
}

func SyncAgentMCPCatalog(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, snapshot agenttypes.MCPDiscoverySnapshot) (*AgentMCPConnection, error) {
	connection, err := LockAgentMCPConnection(tx, facts, snapshot.ConnectionID)
	if err != nil {
		return nil, err
	}
	if connection.Revision != snapshot.ExpectedRevision || connection.PolicyEpoch != snapshot.PolicyEpoch {
		return nil, ErrAgentMCPRevision
	}
	if connection.Status == "archived" || connection.DiscoveryRevision >= agentDefinitionMaxInteger || len(snapshot.Tools) > 128 ||
		!agentMCPText(snapshot.ProtocolVersion, 32, 32, false) || strings.ContainsFunc(snapshot.ProtocolVersion, unicode.IsSpace) {
		return nil, ErrAgentMCPInvalid
	}
	secretVersion, err := checkAgentMCPCredential(tx, facts, connection)
	if err != nil {
		return nil, err
	}
	if secretVersion != snapshot.CredentialSecretVersion {
		return nil, ErrAgentMCPRevision
	}
	capabilities, err := CanonicalAgentMCPObject(snapshot.Capabilities)
	if err != nil {
		return nil, err
	}
	rows := make([]*AgentMCPTool, 0, len(snapshot.Tools))
	seen := map[string]bool{}
	var existing []string
	if err := tx.Model(&AgentMCPTool{}).Where("connection_id = ? AND team_id = ? AND workspace_id = ?", connection.ID, facts.TeamID, facts.Workspace.ID).Limit(1025).Pluck("tool_name_hash", &existing).Error; err != nil {
		return nil, err
	}
	if len(existing) > 1024 {
		return nil, ErrAgentMCPInvalid
	}
	stored := len(existing)
	for _, value := range snapshot.Tools {
		row, err := normalizeAgentMCPTool(value)
		if err != nil {
			return nil, err
		}
		if seen[row.ToolNameHash] {
			return nil, ErrAgentMCPInvalid
		}
		seen[row.ToolNameHash] = true
		if !slices.Contains(existing, row.ToolNameHash) {
			stored++
		}
		if stored > 1024 {
			return nil, ErrAgentMCPInvalid
		}
		rows = append(rows, row)
	}
	now, next := time.Now().UnixMilli(), connection.DiscoveryRevision+1
	// All validation precedes mutation. The caller must roll back the transaction
	// on any error, including a conflict while replacing the complete snapshot.
	for _, row := range rows {
		var old AgentMCPTool
		err := lockForUpdate(tx).Where("connection_id = ? AND tool_name_hash = ? AND team_id = ? AND workspace_id = ?", connection.ID, row.ToolNameHash, facts.TeamID, facts.Workspace.ID).Take(&old).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			row.TeamID, row.WorkspaceID, row.ConnectionID = facts.TeamID, facts.Workspace.ID, connection.ID
			row.CreatedAt, row.UpdatedAt, row.DiscoveryRevision = now, now, next
			if err := tx.Create(row).Error; err != nil {
				return nil, err
			}
			continue
		}
		if err != nil {
			return nil, err
		}
		if old.ToolName != row.ToolName {
			return nil, ErrAgentMCPInvalid
		}
		if old.Revision >= agentDefinitionMaxInteger {
			return nil, ErrAgentMCPInvalid
		}
		changes := map[string]any{"title": row.Title, "description": row.Description, "input_schema_json": row.InputSchemaJSON, "output_schema_json": row.OutputSchemaJSON,
			"annotations_json": row.AnnotationsJSON, "schema_hash": row.SchemaHash, "present": 1, "discovery_revision": next, "revision": old.Revision + 1, "updated_at": now}
		if old.SchemaHash != row.SchemaHash || old.Present != 1 {
			changes["enabled"], changes["risk_level"], changes["approval_policy"] = 0, "unknown", "always"
		}
		if err := tx.Model(&AgentMCPTool{}).Where("id = ? AND team_id = ? AND workspace_id = ?", old.ID, facts.TeamID, facts.Workspace.ID).Updates(changes).Error; err != nil {
			return nil, err
		}
	}
	// Missing records remain as historical references. Invalidate approval too;
	// a later reappearance cannot silently reactivate a previously removed tool.
	missing := tx.Model(&AgentMCPTool{}).Where("connection_id = ? AND team_id = ? AND workspace_id = ? AND discovery_revision <> ? AND present = ?", connection.ID, facts.TeamID, facts.Workspace.ID, next, 1)
	if err := missing.Updates(map[string]any{"present": 0, "enabled": 0, "risk_level": "unknown", "approval_policy": "always", "updated_at": now, "revision": gorm.Expr("revision + ?", 1)}).Error; err != nil {
		return nil, err
	}
	config, err := common.Marshal(map[string]any{"schema_version": 1, "capabilities": common.RawMessage(capabilities), "credential_secret_version": secretVersion})
	if err != nil {
		return nil, err
	}
	status := connection.Status
	if status == "error" {
		status = "disabled"
	}
	if err := saveAgentMCPConnection(tx, facts, connection, snapshot.ExpectedRevision, map[string]any{"status": status, "protocol_version": snapshot.ProtocolVersion, "discovery_revision": next, "last_checked_at": now, "last_error_code": nil, "runtime_config_json": string(config)}); err != nil {
		return nil, err
	}
	return LockAgentMCPConnection(tx, facts, connection.ID)
}

func ListAgentMCPConnections(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, after int64, limit int) ([]AgentMCPConnection, error) {
	if !agentDraftWriteScopeValid(tx, facts) || after < 0 || limit < 1 || limit > 100 {
		return nil, ErrAgentMCPInvalid
	}
	rows := []AgentMCPConnection{}
	err := tx.Where("team_id = ? AND workspace_id = ? AND id > ? AND archived_at IS NULL", facts.TeamID, facts.Workspace.ID, after).Order("id ASC").Limit(limit).Find(&rows).Error
	return rows, err
}

func ListAgentMCPTools(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connectionID int64) ([]AgentMCPTool, error) {
	if _, err := LockAgentMCPConnection(tx, facts, connectionID); err != nil {
		return nil, err
	}
	rows := []AgentMCPTool{}
	err := tx.Where("team_id = ? AND workspace_id = ? AND connection_id = ?", facts.TeamID, facts.Workspace.ID, connectionID).Order("id ASC").Limit(1025).Find(&rows).Error
	if len(rows) > 1024 {
		return nil, ErrAgentMCPInvalid
	}
	return rows, err
}

func AgentMCPQualifiedToolName(connectionID, toolID int64) string {
	return "mcp_" + strconv.FormatInt(connectionID, 10) + "_" + strconv.FormatInt(toolID, 10)
}

func SetAgentMCPToolPolicy(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, connectionID, toolID, revision int64, enabled bool, risk string) (*AgentMCPTool, error) {
	connection, err := LockAgentMCPConnection(tx, facts, connectionID)
	if err != nil {
		return nil, err
	}
	var row AgentMCPTool
	if err := lockForUpdate(tx).Where("id = ? AND connection_id = ? AND team_id = ? AND workspace_id = ?", toolID, connectionID, facts.TeamID, facts.Workspace.ID).Take(&row).Error; err != nil {
		return nil, err
	}
	if row.Revision != revision {
		return nil, ErrAgentMCPRevision
	}
	if revision < 1 || revision >= agentDefinitionMaxInteger || connection.PolicyEpoch >= agentDefinitionMaxInteger || !slices.Contains([]string{"unknown", "read_only", "write", "destructive"}, risk) || enabled && (risk != "read_only" || row.Present != 1) {
		return nil, ErrAgentMCPInvalid
	}
	if enabled {
		if err := validateAgentMCPDiscovery(tx, facts, connection); err != nil {
			return nil, err
		}
	}
	flag := int32(0)
	if enabled {
		flag = 1
	}
	result := tx.Model(&AgentMCPTool{}).Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ?", row.ID, facts.TeamID, facts.Workspace.ID, revision).
		Updates(map[string]any{"enabled": flag, "risk_level": risk, "approval_policy": "always", "revision": revision + 1, "updated_at": time.Now().UnixMilli()})
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected != 1 {
		return nil, ErrAgentMCPRevision
	}
	if err := saveAgentMCPConnection(tx, facts, connection, connection.Revision, map[string]any{"policy_epoch": connection.PolicyEpoch + 1}); err != nil {
		return nil, err
	}
	row.Enabled, row.RiskLevel, row.Revision, row.ApprovalPolicy = flag, risk, revision+1, "always"
	return &row, nil
}

// AgentMCPCredentialReferences is used by the credential revocation transaction.
// It never selects endpoints, header values or encrypted payloads.
func AgentMCPCredentialReferences(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, credentialID int64) ([]string, error) {
	if !credentialFactsValid(facts) || credentialID <= 0 {
		return nil, ErrAgentMCPInvalid
	}
	var ids []int64
	if err := tx.Model(&AgentMCPConnection{}).Where("team_id = ? AND workspace_id = ? AND credential_id = ? AND archived_at IS NULL", facts.TeamID, facts.Workspace.ID, credentialID).Order("id ASC").Pluck("id", &ids).Error; err != nil {
		return nil, err
	}
	result := make([]string, 0, len(ids))
	for _, id := range ids {
		result = append(result, strconv.FormatInt(id, 10))
	}
	return result, nil
}
