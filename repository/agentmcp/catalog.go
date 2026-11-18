package agentmcp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	"github.com/QuantumNous/new-api/service/agentmcp/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type Repository struct {
	db       *gorm.DB
	identity model.AuthSessionIdentity
}

func New(db *gorm.DB, identity model.AuthSessionIdentity) *Repository {
	return &Repository{db: db, identity: identity}
}

type catalogTransaction struct {
	db        *gorm.DB
	facts     *model.AgentWorkspaceWriteFacts
	requestID string
	failure   error
	audited   bool
	readOnly  bool
}

var _ application.CatalogRepository = (*Repository)(nil)
var _ application.CatalogTransaction = (*catalogTransaction)(nil)

func (repo *Repository) WithWorkspace(ctx context.Context, workspaceID int64, requestID string, apply func(application.CatalogTransaction) error) error {
	return repo.withWorkspace(ctx, workspaceID, requestID, false, apply)
}

func (repo *Repository) WithWorkspaceRead(ctx context.Context, workspaceID int64, apply func(application.CatalogTransaction) error) error {
	return repo.withWorkspace(ctx, workspaceID, "", true, apply)
}

func (repo *Repository) withWorkspace(ctx context.Context, workspaceID int64, requestID string, readOnly bool, apply func(application.CatalogTransaction) error) error {
	if repo == nil || repo.db == nil || ctx == nil || apply == nil || workspaceID <= 0 {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	db := repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	audited := false
	err := model.WithAgentWorkspaceWriteFacts(db, repo.identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		audited = false
		authorize := agent.AuthorizeLockedMCP
		if readOnly {
			authorize = agent.AuthorizeLockedMCPRead
		}
		if err := authorize(facts); err != nil {
			return err
		}
		workspace := &catalogTransaction{db: tx, facts: facts, requestID: requestID, readOnly: readOnly}
		if err := apply(workspace); err != nil {
			return err
		}
		audited = workspace.audited
		return workspace.failure // ignored operation errors must still roll back.
	})
	if err != nil {
		var controlled *agenttypes.Error
		switch {
		case errors.As(err, &controlled):
			return controlled
		case errors.Is(err, model.ErrUserSessionInactive):
			return agenttypes.NewError(agenttypes.AuthRequired, nil)
		case errors.Is(err, gorm.ErrRecordNotFound):
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		case errors.Is(err, model.ErrAgentMCPInvalid):
			return agenttypes.NewError(agenttypes.InvalidArgument, nil)
		case errors.Is(err, model.ErrAgentMCPRevision):
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		case errors.Is(err, model.ErrAgentMCPSchema):
			return agenttypes.NewError(agenttypes.ToolSchemaChanged, nil)
		case errors.Is(err, model.ErrAgentMCPUnavailable):
			return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
		default:
			return agenttypes.NewError(agenttypes.InternalError, nil)
		}
	}
	if audited && model.LOG_DB != nil {
		projection, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if _, err := model.ProjectWorkspaceAudit(projection, db, model.LOG_DB, 20); err != nil {
			common.SysError("MCP catalog audit projection pending")
		}
	}
	return nil
}

func (tx *catalogTransaction) guard(err error) error {
	if err != nil && tx.failure == nil {
		tx.failure = err
	}
	return err
}

func connectionMetadata(row *model.AgentMCPConnection) agenttypes.MCPConnection {
	if row == nil {
		return agenttypes.MCPConnection{}
	}
	endpoint := ""
	if row.EndpointURL != nil {
		endpoint = *row.EndpointURL
	}
	return agenttypes.MCPConnection{ID: row.ID, Revision: row.Revision, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, Status: row.Status, DiscoveryRevision: row.DiscoveryRevision, PolicyEpoch: row.PolicyEpoch,
		ProtocolVersion: row.ProtocolVersion, LastCheckedAt: row.LastCheckedAt, LastErrorCode: row.LastErrorCode, MCPConnectionConfig: agenttypes.MCPConnectionConfig{Name: row.Name, EndpointURL: endpoint, AuthMode: row.AuthMode, CredentialID: row.CredentialID}}
}

func toolMetadata(row *model.AgentMCPTool) agenttypes.MCPTool {
	if row == nil {
		return agenttypes.MCPTool{}
	}
	return agenttypes.MCPTool{ID: row.ID, ConnectionID: row.ConnectionID, Revision: row.Revision, DiscoveryRevision: row.DiscoveryRevision, QualifiedName: model.AgentMCPQualifiedToolName(row.ConnectionID, row.ID),
		SchemaHash: row.SchemaHash, RiskLevel: row.RiskLevel, ApprovalPolicy: row.ApprovalPolicy, Enabled: row.Enabled == 1, Present: row.Present == 1,
		MCPToolContract: agenttypes.MCPToolContract{Name: row.ToolName, Title: row.Title, Description: row.Description, InputSchema: row.InputSchemaJSON, OutputSchema: row.OutputSchemaJSON, Annotations: row.AnnotationsJSON}}
}

func (tx *catalogTransaction) mutation(row *model.AgentMCPConnection, previous int64, operation string, err error) (agenttypes.MCPConnection, error) {
	if tx.readOnly {
		return agenttypes.MCPConnection{}, tx.guard(agenttypes.NewError(agenttypes.PermissionDenied, nil))
	}
	if err != nil {
		return agenttypes.MCPConnection{}, tx.guard(err)
	}
	if err := model.RecordAgentMCPAudit(tx.db, tx.facts, row, operation, previous, tx.requestID); err != nil {
		return agenttypes.MCPConnection{}, tx.guard(err)
	}
	tx.audited = true
	return connectionMetadata(row), nil
}

func (tx *catalogTransaction) Connections(after int64, limit int) ([]agenttypes.MCPConnection, error) {
	rows, err := model.ListAgentMCPConnections(tx.db, tx.facts, after, limit)
	if err != nil {
		return nil, tx.guard(err)
	}
	result := make([]agenttypes.MCPConnection, 0, len(rows))
	for i := range rows {
		result = append(result, connectionMetadata(&rows[i]))
	}
	return result, nil
}

func (tx *catalogTransaction) Connection(id int64) (agenttypes.MCPConnection, error) {
	row, err := model.LockAgentMCPConnection(tx.db, tx.facts, id)
	return connectionMetadata(row), tx.guard(err)
}

func (tx *catalogTransaction) Create(config agenttypes.MCPConnectionConfig) (agenttypes.MCPConnection, error) {
	row, err := model.CreateAgentMCPConnection(tx.db, tx.facts, config)
	return tx.mutation(row, 0, "mcp.create", err)
}

func (tx *catalogTransaction) Update(id, revision int64, config agenttypes.MCPConnectionConfig) (agenttypes.MCPConnection, error) {
	row, err := model.UpdateAgentMCPConnection(tx.db, tx.facts, id, revision, config)
	return tx.mutation(row, revision, "mcp.update", err)
}

func (tx *catalogTransaction) SetEnabled(id, revision int64, enabled bool) (agenttypes.MCPConnection, error) {
	row, err := model.SetAgentMCPConnectionEnabled(tx.db, tx.facts, id, revision, enabled)
	operation := "mcp.disable"
	if enabled {
		operation = "mcp.enable"
	}
	return tx.mutation(row, revision, operation, err)
}

func (tx *catalogTransaction) Sync(snapshot agenttypes.MCPDiscoverySnapshot) (agenttypes.MCPConnection, error) {
	row, err := model.SyncAgentMCPCatalog(tx.db, tx.facts, snapshot)
	return tx.mutation(row, snapshot.ExpectedRevision, "mcp.discover", err)
}

func (tx *catalogTransaction) Tools(connectionID int64) ([]agenttypes.MCPTool, error) {
	rows, err := model.ListAgentMCPTools(tx.db, tx.facts, connectionID)
	if err != nil {
		return nil, tx.guard(err)
	}
	result := make([]agenttypes.MCPTool, 0, len(rows))
	for i := range rows {
		result = append(result, toolMetadata(&rows[i]))
	}
	return result, nil
}

func (tx *catalogTransaction) SetToolPolicy(connectionID, toolID, revision int64, enabled bool, risk string) (agenttypes.MCPTool, error) {
	connection, err := model.LockAgentMCPConnection(tx.db, tx.facts, connectionID)
	if err != nil {
		return agenttypes.MCPTool{}, tx.guard(err)
	}
	row, err := model.SetAgentMCPToolPolicy(tx.db, tx.facts, connectionID, toolID, revision, enabled, risk)
	if err != nil {
		return agenttypes.MCPTool{}, tx.guard(err)
	}
	current, err := model.LockAgentMCPConnection(tx.db, tx.facts, connectionID)
	if _, err := tx.mutation(current, connection.Revision, "mcp.tool_policy", err); err != nil {
		return agenttypes.MCPTool{}, err
	}
	return toolMetadata(row), nil
}

func (tx *catalogTransaction) Bindings(versionID int64, validateCurrent bool) ([]agenttypes.MCPToolBinding, error) {
	rows, err := model.ReadAgentMCPBindings(tx.db, tx.facts, versionID, validateCurrent)
	return rows, tx.guard(err)
}

func (tx *catalogTransaction) CredentialVersion(connectionID int64) (int64, error) {
	version, err := model.AgentMCPCredentialVersion(tx.db, tx.facts, connectionID)
	return version, tx.guard(err)
}

func (tx *catalogTransaction) Check(snapshot agenttypes.MCPDiscoverySnapshot, code string) (agenttypes.MCPConnection, error) {
	row, err := model.RecordAgentMCPCheck(tx.db, tx.facts, snapshot, code)
	operation := "mcp.test"
	if code != "" {
		operation = "mcp.discovery_failed"
	}
	return tx.mutation(row, snapshot.ExpectedRevision, operation, err)
}

func (tx *catalogTransaction) receiptScope(operation string) string {
	data, _ := common.Marshal([]any{operation, "POST", tx.facts.UserID, tx.facts.TeamID, tx.facts.Workspace.ID})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func (tx *catalogTransaction) Receipt(operation, keyHash string) (*agenttypes.MCPReceipt, error) {
	if tx.readOnly || (operation != "mcp.create" && operation != "mcp.discover") {
		return nil, tx.guard(agenttypes.NewError(agenttypes.PermissionDenied, nil))
	}
	row, err := model.GetAgentIdempotencyKey(tx.db, tx.facts.TeamID, tx.receiptScope(operation), keyHash)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, tx.guard(err)
	}
	if row.Operation != operation || row.WorkspaceID != tx.facts.Workspace.ID || row.State != "completed" || row.ResourceType == nil || *row.ResourceType != "mcp_connection" || row.ResourceID == nil || row.ResponseJSON == nil || row.ExpiresAt <= time.Now().UnixMilli() {
		return nil, tx.guard(agenttypes.NewError(agenttypes.InvalidState, nil))
	}
	return &agenttypes.MCPReceipt{ResourceID: *row.ResourceID, Response: *row.ResponseJSON, RequestHash: row.RequestHash, ExpiresAt: row.ExpiresAt}, nil
}

func (tx *catalogTransaction) SaveReceipt(operation, keyHash string, receipt agenttypes.MCPReceipt) error {
	if tx.readOnly || (operation != "mcp.create" && operation != "mcp.discover") {
		return tx.guard(agenttypes.NewError(agenttypes.PermissionDenied, nil))
	}
	status, resource := int32(200), "mcp_connection"
	if operation == "mcp.create" {
		status = 201
	}
	row := model.AgentIdempotencyKey{TeamID: tx.facts.TeamID, WorkspaceID: tx.facts.Workspace.ID, ScopeHash: tx.receiptScope(operation), KeyHash: keyHash, RequestHash: receipt.RequestHash,
		Operation: operation, State: "completed", ResourceType: &resource, ResourceID: &receipt.ResourceID, ResponseStatus: &status, ResponseJSON: &receipt.Response}
	return tx.guard(tx.db.Create(&row).Error)
}
