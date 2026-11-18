package model

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrAgentCredentialInvalid  = errors.New("invalid credential record")
	ErrAgentCredentialRevision = errors.New("credential revision conflict")
)

// AgentCredential stores recoverable encrypted secrets only in the primary DB.
// Every field is private to persistence; API adapters use explicit metadata DTOs.
type AgentCredential struct {
	ID               int64  `json:"-" gorm:"primaryKey;index:idx_ag_credentials_workspace_status_id,priority:3"`
	CreatedAt        int64  `json:"-" gorm:"type:bigint;not null;autoCreateTime:false"`
	UpdatedAt        int64  `json:"-" gorm:"type:bigint;not null;autoUpdateTime:false"`
	Revision         int64  `json:"-" gorm:"type:bigint;not null"`
	TeamID           int64  `json:"-" gorm:"type:bigint;not null"`
	WorkspaceID      int64  `json:"-" gorm:"type:bigint;not null;index:idx_ag_credentials_workspace_status_id,priority:1"`
	CreatedBy        int64  `json:"-" gorm:"type:bigint;not null"`
	UpdatedBy        *int64 `json:"-" gorm:"type:bigint"`
	ArchivedAt       *int64 `json:"-" gorm:"type:bigint"`
	Name             string `json:"-" gorm:"type:varchar(128);not null"`
	Kind             string `json:"-" gorm:"type:varchar(24);not null"`
	Status           string `json:"-" gorm:"type:varchar(16);not null;index:idx_ag_credentials_workspace_status_id,priority:2"`
	EncryptedPayload string `json:"-" gorm:"type:text;not null"`
	EncryptionKeyID  string `json:"-" gorm:"type:varchar(64);not null"`
	SecretVersion    int64  `json:"-" gorm:"type:bigint;not null"`
	DisplayHint      string `json:"-" gorm:"type:varchar(64);not null"`
	MetadataJSON     string `json:"-" gorm:"type:text;not null"`
	AllowedHostsJSON string `json:"-" gorm:"type:text;not null"`
	ExpiresAt        *int64 `json:"-" gorm:"type:bigint"`
	LastUsedAt       *int64 `json:"-" gorm:"type:bigint"`
}

func (AgentCredential) TableName() string { return "ag_credentials" }

const AgentCredentialMetadataColumns = "id,created_at,updated_at,revision,team_id,workspace_id,name,kind,status,secret_version,display_hint,allowed_hosts_json,expires_at,last_used_at"

func credentialFactsValid(facts *AgentWorkspaceWriteFacts) bool {
	return facts != nil && facts.UserID > 0 && facts.TeamID > 0 && facts.Workspace != nil && facts.Workspace.ID > 0 && facts.Workspace.TeamID == facts.TeamID && facts.Workspace.ArchivedAt == nil
}

// InsertAgentCredentialReference allocates the GORM ID inside the caller's
// transaction. The repository forbids commit until the bound AEAD is saved.
func InsertAgentCredentialReference(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentCredential) error {
	if tx == nil || !credentialFactsValid(facts) || row == nil || row.ID != 0 || row.Name == "" ||
		!slices.Contains([]string{"api_key", "bearer", "oauth", "webhook_hmac"}, row.Kind) {
		return ErrAgentCredentialInvalid
	}
	now := time.Now().UnixMilli()
	row.TeamID, row.WorkspaceID, row.CreatedBy = facts.TeamID, facts.Workspace.ID, facts.UserID
	row.CreatedAt, row.UpdatedAt, row.Revision, row.SecretVersion = now, now, 1, 1
	row.Status, row.DisplayHint, row.MetadataJSON = "active", "********", `{"schema_version":1}`
	row.EncryptedPayload, row.EncryptionKeyID = "pending", "pending"
	return tx.Session(&gorm.Session{Logger: logger.Discard}).Create(row).Error
}

func LockAgentCredential(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id int64) (*AgentCredential, error) {
	if tx == nil || !credentialFactsValid(facts) || id <= 0 {
		return nil, ErrAgentCredentialInvalid
	}
	var row AgentCredential
	err := lockForUpdate(tx).Where("id = ? AND team_id = ? AND workspace_id = ? AND archived_at IS NULL", id, facts.TeamID, facts.Workspace.ID).Take(&row).Error
	return &row, err
}

func SaveAgentCredential(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentCredential, expectedRevision, expectedSecretVersion int64) error {
	if tx == nil || !credentialFactsValid(facts) || row == nil || row.ID <= 0 || row.TeamID != facts.TeamID || row.WorkspaceID != facts.Workspace.ID ||
		row.Revision < 1 || row.Revision > 9007199254740991 || row.SecretVersion < 1 || row.SecretVersion > 9007199254740991 ||
		!strings.HasPrefix(row.EncryptedPayload, "v1.") || len(row.EncryptedPayload) > 16*1024 || len(row.EncryptionKeyID) < 1 || len(row.EncryptionKeyID) > 64 ||
		!slices.Contains([]string{"active", "revoked"}, row.Status) {
		return ErrAgentCredentialInvalid
	}
	changed := tx.Session(&gorm.Session{SkipHooks: true, Logger: logger.Discard}).Model(&AgentCredential{}).
		Where("id = ? AND team_id = ? AND workspace_id = ? AND archived_at IS NULL AND revision = ? AND secret_version = ?", row.ID, facts.TeamID, facts.Workspace.ID, expectedRevision, expectedSecretVersion).
		Updates(map[string]any{"name": row.Name, "status": row.Status, "encrypted_payload": row.EncryptedPayload, "encryption_key_id": row.EncryptionKeyID,
			"revision": row.Revision, "secret_version": row.SecretVersion, "allowed_hosts_json": row.AllowedHostsJSON, "updated_at": row.UpdatedAt, "updated_by": facts.UserID, "last_used_at": row.LastUsedAt})
	if changed.Error != nil {
		return changed.Error
	}
	if changed.RowsAffected != 1 {
		return ErrAgentCredentialRevision
	}
	return nil
}

func ListAgentCredentials(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, kind, status string, page, size int) ([]AgentCredential, int64, error) {
	if tx == nil || !credentialFactsValid(facts) || page < 1 || page > 1000000 || size < 1 || size > 100 {
		return nil, 0, ErrAgentCredentialInvalid
	}
	query := tx.Model(&AgentCredential{}).Where("team_id = ? AND workspace_id = ? AND archived_at IS NULL", facts.TeamID, facts.Workspace.ID)
	if kind != "" {
		query = query.Where(agentWorkspaceExactColumn(tx, "kind")+" = ?", kind)
	}
	now := time.Now().UnixMilli()
	switch status {
	case "active":
		query = query.Where(agentWorkspaceExactColumn(tx, "status")+" = ? AND (expires_at IS NULL OR expires_at > ?)", "active", now)
	case "expired":
		query = query.Where(agentWorkspaceExactColumn(tx, "status")+" = ? AND expires_at <= ?", "active", now)
	case "revoked":
		query = query.Where(agentWorkspaceExactColumn(tx, "status")+" = ?", "revoked")
	case "":
	default:
		return nil, 0, ErrAgentCredentialInvalid
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := []AgentCredential{}
	if int64(page-1)*int64(size) >= total {
		return rows, total, nil
	}
	err := query.Select(AgentCredentialMetadataColumns).Order("id DESC").Offset((page - 1) * size).Limit(size).Find(&rows).Error
	return rows, total, err
}

func RecordAgentCredentialAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentCredential, operation string, previous int64, reasonHash, requestID string) error {
	if !credentialFactsValid(facts) || row == nil || row.ID <= 0 {
		return ErrAgentCredentialInvalid
	}
	var entropy [32]byte
	if _, err := rand.Read(entropy[:]); err != nil {
		return err
	}
	eventID := hex.EncodeToString(entropy[:])
	encoded, err := common.Marshal(WorkspaceAuditPayload{
		SchemaVersion: 11, EventID: eventID, ActorID: strconv.FormatInt(facts.UserID, 10), ActorRole: facts.ActorRole,
		TeamID: strconv.FormatInt(facts.TeamID, 10), WorkspaceID: strconv.FormatInt(facts.Workspace.ID, 10),
		CredentialID: strconv.FormatInt(row.ID, 10), SecretVersion: row.SecretVersion, Operation: operation,
		PreviousRevision: previous, Revision: row.Revision, ReasonHash: reasonHash, RequestID: requestID, Timestamp: time.Now().UnixMilli(), ChangedFields: []string{},
	})
	if err != nil {
		return err
	}
	return tx.Session(&gorm.Session{Logger: logger.Discard}).Create(&AgentOutbox{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, EventKey: eventID,
		Kind: AgentOutboxKindCredentialAudit, AggregateType: "credential", AggregateID: row.ID, PayloadJSON: string(encoded), Status: "pending"}).Error
}
