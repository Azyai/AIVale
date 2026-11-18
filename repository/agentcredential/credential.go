package agentcredential

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	"github.com/QuantumNous/new-api/service/agentcredential/application"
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

type workspaceTransaction struct {
	db                  *gorm.DB
	facts               *model.AgentWorkspaceWriteFacts
	pending, needsAudit map[int64]bool
	audited             bool
}

func (repo *Repository) WithWorkspace(ctx context.Context, workspaceID int64, allowSuspended bool, apply func(application.Transaction) error) error {
	if repo == nil || repo.db == nil || ctx == nil || workspaceID <= 0 || apply == nil {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	db := repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	project := false
	err := model.WithAgentWorkspaceWriteFacts(db, repo.identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		project = false
		if err := agent.AuthorizeLockedCredentials(facts, allowSuspended); err != nil {
			return err
		}
		workspace := &workspaceTransaction{db: tx, facts: facts, pending: map[int64]bool{}, needsAudit: map[int64]bool{}}
		if err := apply(workspace); err != nil {
			return err
		}
		if len(workspace.pending) != 0 || len(workspace.needsAudit) != 0 {
			return agenttypes.NewError(agenttypes.InternalError, nil)
		}
		project = workspace.audited
		return nil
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
		case errors.Is(err, model.ErrAgentCredentialRevision):
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		default:
			return agenttypes.NewError(agenttypes.InternalError, nil)
		}
	}
	if project && model.LOG_DB != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if _, err := model.ProjectWorkspaceAudit(ctx, db, model.LOG_DB, 20); err != nil {
			common.SysError("Credential audit projection pending")
		}
	}
	return nil
}

func metadata(row *model.AgentCredential) (application.Metadata, error) {
	var hosts []string
	if common.UnmarshalJsonStr(row.AllowedHostsJSON, &hosts) != nil || hosts == nil || row.ID <= 0 || row.Revision < 1 ||
		row.Revision > agenttypes.MaxSafeInteger || row.SecretVersion < 1 || row.SecretVersion > agenttypes.MaxSafeInteger ||
		row.CreatedAt < 1 || row.CreatedAt > agenttypes.MaxSafeInteger || row.UpdatedAt < row.CreatedAt || row.UpdatedAt > agenttypes.MaxSafeInteger {
		return application.Metadata{}, model.ErrAgentCredentialInvalid
	}
	canonical, err := application.CanonicalHosts(hosts)
	if err != nil || !slices.Equal(canonical, hosts) || !application.NameValid(row.Name) || !application.KindValid(row.Kind) ||
		!slices.Contains([]string{"active", "revoked"}, row.Status) || row.DisplayHint != "********" {
		return application.Metadata{}, model.ErrAgentCredentialInvalid
	}
	for _, value := range []*int64{row.ExpiresAt, row.LastUsedAt} {
		if value != nil && (*value < 1 || *value > agenttypes.MaxSafeInteger) {
			return application.Metadata{}, model.ErrAgentCredentialInvalid
		}
	}
	status := row.Status
	if status == "active" && row.ExpiresAt != nil && *row.ExpiresAt <= time.Now().UnixMilli() {
		status = "expired"
	}
	return application.Metadata{ID: row.ID, Name: row.Name, Kind: row.Kind, Status: status, Revision: row.Revision, SecretVersion: row.SecretVersion,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, DisplayHint: row.DisplayHint, AllowedHosts: hosts, ExpiresAt: row.ExpiresAt, LastUsedAt: row.LastUsedAt}, nil
}

func (tx *workspaceTransaction) List(query application.Query) ([]application.Metadata, int64, error) {
	rows, total, err := model.ListAgentCredentials(tx.db, tx.facts, query.Kind, query.Status, query.Page, query.PageSize)
	if err != nil {
		return nil, 0, err
	}
	if total < 0 || total > agenttypes.MaxSafeInteger {
		return nil, 0, model.ErrAgentCredentialInvalid
	}
	items := make([]application.Metadata, 0, len(rows))
	for i := range rows {
		value, err := metadata(&rows[i])
		if err != nil {
			return nil, 0, err
		}
		items = append(items, value)
	}
	return items, total, nil
}

func (tx *workspaceTransaction) Lock(id int64) (application.Record, error) {
	row, err := model.LockAgentCredential(tx.db, tx.facts, id)
	if err != nil {
		return application.Record{}, err
	}
	value, err := metadata(row)
	return application.Record{Metadata: value, TeamID: row.TeamID, WorkspaceID: row.WorkspaceID, EncryptedPayload: row.EncryptedPayload, EncryptionKeyID: row.EncryptionKeyID}, err
}

func (tx *workspaceTransaction) Insert(value application.Metadata) (application.Record, error) {
	hosts, err := common.Marshal(value.AllowedHosts)
	if err != nil {
		return application.Record{}, err
	}
	row := &model.AgentCredential{Name: value.Name, Kind: value.Kind, AllowedHostsJSON: string(hosts), ExpiresAt: value.ExpiresAt}
	if err := model.InsertAgentCredentialReference(tx.db, tx.facts, row); err != nil {
		return application.Record{}, err
	}
	tx.pending[row.ID] = true
	return tx.Lock(row.ID)
}

func (tx *workspaceTransaction) Save(record application.Record, previousRevision, previousSecretVersion int64) error {
	hosts, err := common.Marshal(record.Metadata.AllowedHosts)
	if err != nil {
		return err
	}
	value := record.Metadata
	status := value.Status
	if status == "expired" {
		status = "active"
	}
	row := &model.AgentCredential{ID: value.ID, TeamID: record.TeamID, WorkspaceID: record.WorkspaceID, Name: value.Name, Kind: value.Kind, Status: status,
		EncryptedPayload: record.EncryptedPayload, EncryptionKeyID: record.EncryptionKeyID, SecretVersion: value.SecretVersion,
		Revision: value.Revision, UpdatedAt: value.UpdatedAt, AllowedHostsJSON: string(hosts), LastUsedAt: value.LastUsedAt}
	if err := model.SaveAgentCredential(tx.db, tx.facts, row, previousRevision, previousSecretVersion); err != nil {
		return err
	}
	delete(tx.pending, value.ID)
	tx.needsAudit[value.ID] = true
	return nil
}

func (tx *workspaceTransaction) Audit(record application.Record, operation string, previousRevision int64, reasonHash, requestID string) error {
	if !tx.needsAudit[record.Metadata.ID] {
		return model.ErrAgentCredentialInvalid
	}
	row := &model.AgentCredential{ID: record.Metadata.ID, Revision: record.Metadata.Revision, SecretVersion: record.Metadata.SecretVersion}
	if err := model.RecordAgentCredentialAudit(tx.db, tx.facts, row, operation, previousRevision, reasonHash, requestID); err != nil {
		return err
	}
	delete(tx.needsAudit, record.Metadata.ID)
	tx.audited = true
	return nil
}

func (tx *workspaceTransaction) receiptScope() (string, error) {
	data, err := common.Marshal([]any{"credential.create", "POST", tx.facts.UserID, tx.facts.TeamID, tx.facts.Workspace.ID})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), err
}

type creationReceipt struct {
	DigestKeyID   string `json:"digest_key_id"`
	Revision      int64  `json:"revision"`
	SecretVersion int64  `json:"secret_version"`
}

func (tx *workspaceTransaction) FindReceipt(keyHash string) (*application.Receipt, error) {
	scope, err := tx.receiptScope()
	if err != nil {
		return nil, err
	}
	row, err := model.GetAgentIdempotencyKey(tx.db, tx.facts.TeamID, scope, keyHash)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if row.Operation != "credential.create" || row.WorkspaceID != tx.facts.Workspace.ID || row.State != "completed" ||
		row.ResourceType == nil || *row.ResourceType != "credential" || row.ResourceID == nil || *row.ResourceID <= 0 ||
		row.ResponseStatus == nil || *row.ResponseStatus != http.StatusCreated || row.ResponseJSON == nil || row.ExpiresAt < 1 || row.ExpiresAt > agenttypes.MaxSafeInteger {
		return nil, model.ErrAgentCredentialInvalid
	}
	var receipt creationReceipt
	fields, err := common.UnmarshalJSONObjectStrict([]byte(*row.ResponseJSON))
	if err != nil || len(fields) != 3 || common.UnmarshalJsonStr(*row.ResponseJSON, &receipt) != nil ||
		receipt.DigestKeyID == "" || receipt.Revision != 1 || receipt.SecretVersion != 1 {
		return nil, model.ErrAgentCredentialInvalid
	}
	return &application.Receipt{Record: application.Metadata{ID: *row.ResourceID, Revision: receipt.Revision, SecretVersion: receipt.SecretVersion},
		DigestKeyID: receipt.DigestKeyID, RequestHash: row.RequestHash, ExpiresAt: row.ExpiresAt}, nil
}

func (tx *workspaceTransaction) SaveReceipt(keyHash string, receipt application.Receipt) (int64, error) {
	scope, err := tx.receiptScope()
	if err != nil {
		return 0, err
	}
	encoded, err := common.Marshal(creationReceipt{DigestKeyID: receipt.DigestKeyID, Revision: 1, SecretVersion: 1})
	if err != nil {
		return 0, err
	}
	response, resourceType, status := string(encoded), "credential", int32(http.StatusCreated)
	row := model.AgentIdempotencyKey{TeamID: tx.facts.TeamID, WorkspaceID: tx.facts.Workspace.ID, ScopeHash: scope, KeyHash: keyHash, RequestHash: receipt.RequestHash,
		Operation: "credential.create", State: "completed", ResourceType: &resourceType, ResourceID: &receipt.Record.ID, ResponseStatus: &status, ResponseJSON: &response}
	if err := tx.db.Create(&row).Error; err != nil {
		return 0, err
	}
	return row.ExpiresAt, nil
}

var _ application.Repository = (*Repository)(nil)
var _ application.Transaction = (*workspaceTransaction)(nil)

// Read exact same-workspace references under the workspace lock shared by
// connection writes and revocation. Never infer an empty revocation impact.
func (tx *workspaceTransaction) ConnectionReferences(credentialID int64) ([]string, error) {
	if _, err := model.LockAgentCredential(tx.db, tx.facts, credentialID); err != nil {
		return nil, err
	}
	if tx.db.Migrator().HasTable("ag_mcp_connections") {
		references, err := model.AgentMCPCredentialReferences(tx.db, tx.facts, credentialID)
		if err != nil {
			return nil, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
		}
		return references, nil
	}
	return []string{}, nil
}
