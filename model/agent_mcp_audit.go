package model

import (
	"crypto/rand"
	"encoding/hex"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

func RecordAgentMCPAudit(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, row *AgentMCPConnection, operation string, previous int64, requestID string) error {
	if !agentDraftWriteScopeValid(tx, facts) || row == nil || row.TeamID != facts.TeamID || row.WorkspaceID != facts.Workspace.ID {
		return ErrAgentMCPInvalid
	}
	var entropy [32]byte
	if _, err := rand.Read(entropy[:]); err != nil {
		return err
	}
	eventID := hex.EncodeToString(entropy[:])
	encoded, err := common.Marshal(WorkspaceAuditPayload{SchemaVersion: 12, EventID: eventID, ActorID: strconv.FormatInt(facts.UserID, 10), ActorRole: facts.ActorRole,
		TeamID: strconv.FormatInt(facts.TeamID, 10), WorkspaceID: strconv.FormatInt(facts.Workspace.ID, 10), ConnectionID: strconv.FormatInt(row.ID, 10),
		Operation: operation, PreviousRevision: previous, Revision: row.Revision, RequestID: requestID, Timestamp: time.Now().UnixMilli(), ChangedFields: []string{}})
	if err != nil {
		return err
	}
	return tx.Create(&AgentOutbox{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, EventKey: eventID, Kind: AgentOutboxKindMCPAudit, AggregateType: "mcp_connection", AggregateID: row.ID, PayloadJSON: string(encoded), Status: "pending"}).Error
}
