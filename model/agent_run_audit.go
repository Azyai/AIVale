package model

import (
	"crypto/rand"
	"encoding/hex"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// RecordAgentRunMetadataAudit 与Run元数据及幂等收据同事务保存脱敏引用。
// 此事实不包含输入、metadata、授权摘要或资金凭据，也不派发运行通知。
func RecordAgentRunMetadataAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, runID, agentID, versionID int64, requestID string) error {
	return recordAgentRunCreationAudit(tx, facts, runID, agentID, versionID, nil, requestID, "run.metadata.create", AgentOutboxKindRunMetadataAudit, agentRunMetadataAuditSchemaVersion)
}

// RecordAgentRunAdmissionAudit contains only non-secret resource references.
// It commits with the execution snapshot, queued event and 202 receipt.
func RecordAgentRunAdmissionAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, run *AgentRun, requestID string) error {
	if run == nil || !AgentRunExecutionSnapshotValid(run) {
		return ErrAgentRunInvalid
	}
	operation := "run.admit"
	if run.Mode == "debug" {
		operation = "run.debug"
	}
	return recordAgentRunCreationAudit(tx, facts, run.ID, run.AgentID, run.AgentVersionID, run.CallerTokenID, requestID, operation, AgentOutboxKindRunAdmissionAudit, agentRunAdmissionAuditSchemaVersion)
}

// RecordAgentRunCancellationAudit records only the first durable cancellation
// intent. Raw reasons, model content and authentication material are excluded.
func RecordAgentRunCancellationAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, previous *AgentRun, result agenttypes.RunCancellationResult, reasonHash, requestID string, public bool) error {
	if !result.Changed {
		return nil
	}
	if tx == nil || tx.Statement == nil || facts == nil || facts.UserID <= 0 || facts.TeamID <= 0 || facts.Workspace == nil ||
		facts.Workspace.TeamID != facts.TeamID || facts.Workspace.ArchivedAt != nil ||
		facts.Workspace.Status != AgentWorkspaceStatusActive && facts.Workspace.Status != AgentWorkspaceStatusSuspended ||
		previous == nil || previous.ID != result.RunID || previous.TeamID != facts.TeamID || previous.WorkspaceID != facts.Workspace.ID ||
		previous.Revision < 1 || previous.Revision >= agenttypes.MaxSafeInteger || !agentDigestValid(reasonHash) {
		return ErrAgentRunInvalid
	}
	if _, transactional := tx.Statement.ConnPool.(gorm.TxCommitter); !transactional {
		return ErrAgentRunInvalid
	}
	var current AgentRun
	if err := tx.Select("id", "revision", "status", "updated_at", "cancel_requested_at").Where("id = ? AND team_id = ? AND workspace_id = ?", previous.ID, facts.TeamID, facts.Workspace.ID).Take(&current).Error; err != nil {
		return err
	}
	if current.Revision <= previous.Revision || current.Revision > agenttypes.MaxSafeInteger || current.Status != result.Status || current.UpdatedAt != result.UpdatedAt ||
		(current.CancelRequestedAt == nil) != (result.CancelRequestedAt == nil) ||
		current.CancelRequestedAt != nil && *current.CancelRequestedAt != *result.CancelRequestedAt {
		return ErrAgentRunInvalid
	}
	changedFields := []string{"status"}
	if current.CancelRequestedAt != nil {
		changedFields = append(changedFields, "cancel_requested_at")
	}
	var entropy [32]byte
	if _, err := rand.Read(entropy[:]); err != nil {
		return err
	}
	eventID := hex.EncodeToString(entropy[:])
	payload := WorkspaceAuditPayload{
		SchemaVersion: agentRunCancellationAuditSchemaVersion, EventID: eventID,
		ActorID: strconv.FormatInt(facts.UserID, 10), ActorRole: facts.ActorRole,
		TeamID: strconv.FormatInt(facts.TeamID, 10), WorkspaceID: strconv.FormatInt(facts.Workspace.ID, 10),
		RunID: strconv.FormatInt(previous.ID, 10), AgentID: strconv.FormatInt(previous.AgentID, 10), VersionID: strconv.FormatInt(previous.AgentVersionID, 10),
		Operation: "run.cancel", PreviousRevision: previous.Revision, Revision: current.Revision,
		ReasonHash: reasonHash, RequestID: requestID, Timestamp: time.Now().UnixMilli(), ChangedFields: changedFields,
	}
	if public {
		if previous.CallerTokenID == nil || *previous.CallerTokenID <= 0 {
			return ErrAgentRunInvalid
		}
		payload.TokenID = strconv.FormatInt(*previous.CallerTokenID, 10)
	}
	encoded, err := common.Marshal(payload)
	if err != nil {
		return err
	}
	return tx.Session(&gorm.Session{Logger: logger.Discard}).Create(&AgentOutbox{
		TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, EventKey: eventID,
		Kind: AgentOutboxKindRunCancellationAudit, AggregateType: "run", AggregateID: previous.ID,
		PayloadJSON: string(encoded), Status: "pending",
	}).Error
}

func recordAgentRunCreationAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, runID, agentID, versionID int64, callerTokenID *int64, requestID, operation, kind string, schema int) error {
	if !agentDraftWriteScopeValid(tx, facts) || runID <= 0 || agentID <= 0 || versionID <= 0 {
		return ErrAgentDefinitionInvalid
	}
	var entropy [32]byte
	if _, err := rand.Read(entropy[:]); err != nil {
		return err
	}
	eventID := hex.EncodeToString(entropy[:])
	payload := WorkspaceAuditPayload{
		SchemaVersion:    schema,
		EventID:          eventID,
		ActorID:          strconv.FormatInt(facts.UserID, 10),
		ActorRole:        facts.ActorRole,
		TeamID:           strconv.FormatInt(facts.TeamID, 10),
		WorkspaceID:      strconv.FormatInt(facts.Workspace.ID, 10),
		RunID:            strconv.FormatInt(runID, 10),
		AgentID:          strconv.FormatInt(agentID, 10),
		VersionID:        strconv.FormatInt(versionID, 10),
		Operation:        operation,
		PreviousRevision: 0, Revision: 1, RequestID: requestID,
		Timestamp: time.Now().UnixMilli(), ChangedFields: []string{},
	}
	if callerTokenID != nil {
		payload.TokenID = strconv.FormatInt(*callerTokenID, 10)
	}
	encoded, err := common.Marshal(payload)
	if err != nil {
		return err
	}
	return tx.Session(&gorm.Session{Logger: logger.Discard}).Create(&AgentOutbox{
		TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, EventKey: eventID,
		Kind: kind, AggregateType: "run", AggregateID: runID,
		PayloadJSON: string(encoded), Status: "pending",
	}).Error
}
