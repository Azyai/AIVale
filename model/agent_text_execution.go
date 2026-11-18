package model

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrAgentTextExecutionInvalid  = errors.New("invalid text execution command")
	ErrAgentTextExecutionState    = errors.New("text execution state does not permit operation")
	ErrAgentTextExecutionConflict = errors.New("text execution result conflicts")
	ErrAgentTextExecutionPending  = errors.New("text model call is still being finalized")
)

// StartAgentTextExecution joins a short caller-owned transaction. Creating the
// Step before the shared broker authorization check is intentional: that check
// requires a durable Step, and denial rolls its creation and event back.
func StartAgentTextExecution(tx *gorm.DB, lease agenttypes.AgentRunLease) (agenttypes.TextExecutionTask, error) {
	var empty agenttypes.TextExecutionTask
	if tx == nil || tx.Statement == nil || tx.Error != nil || !agentRunLeaseValid(lease) {
		return empty, ErrAgentTextExecutionInvalid
	}
	if _, _, err := lockAgentRunLeaseWorkspace(tx, lease.Fence.Scope); err != nil {
		return empty, err
	}
	run, err := lockAgentRunJournal(tx, lease.Fence.Scope)
	if err != nil {
		return empty, err
	}
	now := time.Now().UnixMilli()
	if !agentRunJournalFenceValid(run, lease.Fence, now) || run.DeadlineAt != lease.DeadlineAt ||
		run.ModelCallCount != 0 || run.ToolCallCount != 0 || run.BudgetConsumedQuota != 0 || run.BudgetReservedQuota != 0 ||
		run.RequiresReconcile != 0 || run.UsageState != "pending" || run.ResultJSON != nil || run.ErrorCode != nil || run.FinishedAt != nil || run.StepCount < 0 || run.StepCount > 1 {
		return empty, ErrAgentTextExecutionState
	}
	var version AgentVersion
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Select("id", "config_json", "config_hash").
		Where("id = ? AND team_id = ? AND workspace_id = ? AND agent_id = ?", run.AgentVersionID, run.TeamID, run.WorkspaceID, run.AgentID).Take(&version).Error; err != nil {
		return empty, err
	}
	var config agenttypes.AgentConfig
	if common.UnmarshalJsonStr(version.ConfigJSON, &config) != nil || len(run.InputJSON) > 60*1024 {
		return empty, ErrAgentTextExecutionInvalid
	}
	if _, err := common.UnmarshalJSONObjectStrict([]byte(run.InputJSON)); err != nil {
		return empty, ErrAgentTextExecutionInvalid
	}
	target, err := common.Marshal(map[string]any{"schema_version": 1, "agent_version_id": strconv.FormatInt(run.AgentVersionID, 10), "config_hash": version.ConfigHash, "model": config.ModelPolicy.Model})
	if err != nil {
		return empty, err
	}
	intent := agenttypes.AgentRunPendingStepIntent{StepKey: "model-1", Kind: AgentRunStepKindModel, TargetRefJSON: string(target), SideEffectPolicy: AgentRunStepSideEffectUnknown, RetryPolicyJSON: `{"schema_version":1,"max_attempts":1}`}
	created, err := EnsureAgentRunPendingStep(tx, lease.Fence, intent, agentTextExecutionEventKey(run, "step.created"))
	if err != nil {
		return empty, err
	}
	facts, err := ReadAgentModelBrokerFacts(tx, agenttypes.ModelBrokerRef{RunID: run.ID, StepID: created.StepID, LeaseOwner: lease.Fence.LeaseOwner, LeaseEpoch: lease.Fence.LeaseEpoch})
	if err != nil {
		return empty, err
	}
	if facts.StepCount != 1 || facts.ActiveStartedAt < 1 || facts.ActiveElapsedMS >= facts.RunLimits.ExecutionBudgetMS {
		return empty, ErrAgentTextExecutionState
	}
	deadline := min(facts.DeadlineAt, facts.ActiveStartedAt+facts.RunLimits.ExecutionBudgetMS-facts.ActiveElapsedMS)
	if deadline <= time.Now().UnixMilli() {
		return empty, ErrAgentTextExecutionState
	}
	return agenttypes.TextExecutionTask{StepID: created.StepID, ConfigJSON: facts.ConfigJSON, ConfigHash: facts.ConfigHash, InputJSON: run.InputJSON, DeadlineAt: deadline, Limits: facts.RunLimits}, nil
}

// Text output is the only content accepted by this storage producer. No raw
// provider object, reasoning field or caller-selected metadata is persisted.
func canonicalAgentTextExecutionResult(raw string) (string, error) {
	if len(raw) == 0 || len(raw) > 60*1024 {
		return "", ErrAgentTextExecutionInvalid
	}
	object, err := common.UnmarshalJSONObjectStrict([]byte(raw))
	var text string
	if err != nil || len(object) != 1 || object["text"] == nil || common.Unmarshal(object["text"], &text) != nil ||
		!utf8.ValidString(text) || strings.ContainsRune(text, 0) || strings.TrimSpace(string(object["text"])) == "null" {
		return "", ErrAgentTextExecutionInvalid
	}
	canonical, err := common.Marshal(map[string]string{"text": text})
	if err != nil || len(canonical) > 60*1024 {
		return "", ErrAgentTextExecutionInvalid
	}
	return string(canonical), nil
}

func agentTextExecutionEventKey(run *AgentRun, eventType string) string {
	digest := sha256.Sum256([]byte("agent-text-execution\x00" + strconv.FormatInt(run.TeamID, 10) + "\x00" + strconv.FormatInt(run.WorkspaceID, 10) + "\x00" + strconv.FormatInt(run.ID, 10) + "\x00" + strconv.FormatInt(run.LeaseEpoch, 10) + "\x00" + eventType))
	return hex.EncodeToString(digest[:])
}

// appendAgentTextExecutionEvent is usable only while its caller holds the Run
// lock. The final terminal CAS rechecks the fence after all events are written;
// failure rolls this entire transaction, including outbox entries, back.
func appendAgentTextExecutionEvent(tx *gorm.DB, run *AgentRun, stepID *int64, eventType, resultHash string) error {
	if run.Revision >= agenttypes.MaxSafeInteger || run.LastEventSeq >= agenttypes.MaxSafeInteger {
		return ErrAgentTextExecutionState
	}
	payload := map[string]any{"schema_version": 1, "run_id": strconv.FormatInt(run.ID, 10), "status": run.Status, "lease_epoch": run.LeaseEpoch}
	if stepID != nil {
		payload["step_id"] = strconv.FormatInt(*stepID, 10)
	}
	if resultHash != "" {
		payload["result_sha256"] = resultHash
	}
	if run.ErrorCode != nil {
		payload["error_code"] = *run.ErrorCode
	}
	encoded, err := common.Marshal(payload)
	if err != nil {
		return err
	}
	event := AgentRunEvent{TeamID: run.TeamID, WorkspaceID: run.WorkspaceID, RunID: run.ID, Seq: run.LastEventSeq + 1, EventKey: agentTextExecutionEventKey(run, eventType), StepID: stepID,
		EventType: eventType, PayloadJSON: string(encoded), PayloadSchemaVersion: 1, Visibility: AgentRunEventVisibilityUser}
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Create(&event).Error; err != nil {
		return err
	}
	changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND lease_epoch = ?", run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, run.LeaseEpoch).
		Updates(map[string]any{"revision": run.Revision + 1, "last_event_seq": event.Seq, "updated_at": time.Now().UnixMilli()})
	if changed.Error != nil {
		return changed.Error
	}
	if changed.RowsAffected != 1 {
		return ErrAgentTextExecutionConflict
	}
	if _, err := EnqueueAgentRunNotification(tx, &event, AgentOutboxKindRunEvent); err != nil {
		return err
	}
	run.Revision++
	run.LastEventSeq = event.Seq
	return nil
}

// FinishAgentTextExecution records execution facts, never financial effects.
// Only expiry caused by an actually exhausted deadline/execution budget grants
// this narrow failure-only cleanup path; an earlier lost lease remains denied.
func FinishAgentTextExecution(tx *gorm.DB, command agenttypes.TextExecutionFinish) (agenttypes.TextExecutionResult, error) {
	var empty agenttypes.TextExecutionResult
	if tx == nil || tx.Statement == nil || tx.Error != nil || !agentRunLeaseValid(command.Lease) || command.StepID < 0 || (command.ResultJSON == nil) == (command.FailureCode == "") ||
		command.FailureCode != "" && agenttypes.NewError(command.FailureCode, nil).Code() != command.FailureCode {
		return empty, ErrAgentTextExecutionInvalid
	}
	var resultJSON *string
	if command.ResultJSON != nil {
		canonical, err := canonicalAgentTextExecutionResult(*command.ResultJSON)
		if err != nil || command.StepID == 0 {
			return empty, ErrAgentTextExecutionInvalid
		}
		resultJSON = &canonical
	}
	workspace, _, err := lockAgentRunLeaseWorkspace(tx, command.Lease.Fence.Scope)
	if err != nil {
		return empty, err
	}
	run, err := lockAgentRunJournal(tx, command.Lease.Fence.Scope)
	if err != nil {
		return empty, err
	}
	fundingTeamID, err := AgentRunFundingTeamID(run)
	if err != nil {
		return empty, err
	}
	if run.LeaseEpoch != command.Lease.Fence.LeaseEpoch || run.DeadlineAt != command.Lease.DeadlineAt {
		return empty, ErrAgentTextExecutionState
	}
	if run.Revision > agenttypes.MaxSafeInteger-3 || run.LastEventSeq > agenttypes.MaxSafeInteger-2 {
		return empty, ErrAgentTextExecutionState
	}
	if IsAgentRunTerminal(run.Status) {
		if run.FinishedAt == nil || *run.FinishedAt < 1 || run.LeaseOwner != nil || run.LeaseExpiresAt != nil || run.ActiveStartedAt != nil {
			return empty, ErrAgentTextExecutionState
		}
		if command.StepID != 0 {
			var step AgentRunStep
			if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Select("id", "step_key", "kind", "attempt").
				Where("id = ? AND run_id = ? AND team_id = ? AND workspace_id = ? AND lease_epoch = ?", command.StepID, run.ID, run.TeamID, run.WorkspaceID, run.LeaseEpoch).Take(&step).Error; err != nil {
				return empty, err
			}
			if step.StepKey != "model-1" || step.Kind != AgentRunStepKindModel || step.Attempt != 1 {
				return empty, ErrAgentTextExecutionState
			}
		}
		if run.Status == AgentRunStatusSucceeded && resultJSON != nil && !agentJournalPointerEqual(run.ResultJSON, resultJSON) {
			return empty, ErrAgentTextExecutionConflict
		}
		terminal, err := AgentTextExecutionTerminal(tx, command.Lease)
		if err != nil {
			return empty, err
		}
		if !terminal {
			// The broker already made an unknown Run terminal. Add only the
			// execution lifecycle notification, preserving every billing fact.
			if run.Status != AgentRunStatusFailed || run.ErrorCode == nil || *run.ErrorCode != string(agenttypes.CallOutcomeUnknown) || run.RequiresReconcile != 1 || run.UsageState != "reconciliation_required" {
				return empty, ErrAgentTextExecutionState
			}
			var call AgentGatewayCall
			if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Where("run_id = ? AND team_id = ? AND workspace_id = ? AND lease_epoch = ? AND "+agentWorkspaceExactColumn(tx, "state")+" = ?", run.ID, run.TeamID, run.WorkspaceID, run.LeaseEpoch, AgentGatewayCallStateOutcomeUnknown).Take(&call).Error; err != nil {
				return empty, err
			}
			var step AgentRunStep
			if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Where("id = ? AND run_id = ? AND team_id = ? AND workspace_id = ? AND lease_epoch = ? AND "+agentWorkspaceExactColumn(tx, "status")+" = ?", call.StepID, run.ID, run.TeamID, run.WorkspaceID, run.LeaseEpoch, AgentRunStepStatusOutcomeUnknown).Take(&step).Error; err != nil {
				return empty, err
			}
			if call.FundingTokenID != run.FundingTokenID || step.LogicalCallID == nil || *step.LogicalCallID != call.LogicalCallID || command.StepID != 0 && command.StepID != step.ID {
				return empty, ErrAgentTextExecutionState
			}
			if err := appendAgentTextExecutionEvent(tx, run, nil, "run.failed", ""); err != nil {
				return empty, err
			}
		}
		var active int64
		if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentRun{}).
			Where("team_id = ? AND workspace_id = ? AND status IN ?", run.TeamID, run.WorkspaceID, []string{AgentRunStatusRunning, AgentRunStatusCancelling}).Count(&active).Error; err != nil {
			return empty, err
		}
		if err := writeAgentRunLeaseSlotCount(tx, workspace, active); err != nil {
			return empty, err
		}
		return agenttypes.TextExecutionResult{Status: run.Status, Replayed: true}, nil
	}
	now := time.Now().UnixMilli()
	if run.Status != AgentRunStatusRunning && run.Status != AgentRunStatusCancelling || run.LeaseOwner == nil || *run.LeaseOwner != command.Lease.Fence.LeaseOwner ||
		run.LeaseExpiresAt == nil || run.ActiveStartedAt == nil || *run.ActiveStartedAt < 1 || *run.ActiveStartedAt > now || run.ActiveElapsedMS < 0 || run.ExecutionBudgetMS < 1 ||
		run.ActiveElapsedMS > agenttypes.MaxSafeInteger || now-*run.ActiveStartedAt > agenttypes.MaxSafeInteger-run.ActiveElapsedMS || run.HeartbeatAt != nil && *run.HeartbeatAt > now {
		return empty, ErrAgentTextExecutionState
	}
	elapsed := run.ActiveElapsedMS + now - *run.ActiveStartedAt
	exhausted := run.DeadlineAt <= now || elapsed >= run.ExecutionBudgetMS
	cleanupOnly := *run.LeaseExpiresAt <= now
	if cleanupOnly && !exhausted && (run.CancelRequestedAt == nil || now-*run.CancelRequestedAt < 8000) && now-*run.LeaseExpiresAt < 8000 {
		return empty, ErrAgentTextExecutionState
	}
	if cleanupOnly {
		// The same durable fence may only record conservative stop facts after
		// its receipt window. It cannot publish output or revive execution.
		resultJSON = nil
		if command.FailureCode == "" {
			command.FailureCode = agenttypes.DependencyUnavailable
		}
	}
	var steps []AgentRunStep
	if err := lockForUpdate(tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})).Where("run_id = ?", run.ID).Limit(2).Find(&steps).Error; err != nil {
		return empty, err
	}
	if len(steps) > 1 || run.StepCount != int32(len(steps)) {
		return empty, ErrAgentTextExecutionState
	}
	var step *AgentRunStep
	if len(steps) == 1 {
		step = &steps[0]
		if step.TeamID != run.TeamID || step.WorkspaceID != run.WorkspaceID || step.LeaseEpoch != run.LeaseEpoch || step.StepKey != "model-1" || step.Kind != AgentRunStepKindModel || step.Attempt != 1 ||
			command.StepID != 0 && step.ID != command.StepID {
			return empty, ErrAgentTextExecutionState
		}
	} else if command.StepID != 0 {
		return empty, ErrAgentTextExecutionState
	}
	var calls []AgentGatewayCall
	if err := lockForUpdate(tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})).Where("run_id = ?", run.ID).Limit(2).Find(&calls).Error; err != nil {
		return empty, err
	}
	var reservations []AgentBudgetReservation
	if err := lockForUpdate(tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})).Where("run_id = ?", run.ID).Limit(2).Find(&reservations).Error; err != nil {
		return empty, err
	}
	var usages []AgentUsageItem
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Where("run_id = ?", run.ID).Limit(2).Find(&usages).Error; err != nil {
		return empty, err
	}
	if len(calls) > 1 || len(reservations) != len(calls) || len(usages) > 1 || run.ToolCallCount != 0 || run.ModelCallCount != int32(len(calls)) {
		return empty, ErrAgentTextExecutionState
	}
	unknown, settled := false, false
	if len(calls) == 1 {
		call, reservation := &calls[0], &reservations[0]
		if step == nil || call.TeamID != run.TeamID || call.WorkspaceID != run.WorkspaceID || call.StepID != step.ID || call.FundingTokenID != run.FundingTokenID || call.LeaseEpoch != run.LeaseEpoch || call.Attempt != 1 ||
			step.LogicalCallID == nil || *step.LogicalCallID != call.LogicalCallID || reservation.TeamID != run.TeamID || reservation.WorkspaceID != run.WorkspaceID || reservation.StepID != step.ID ||
			reservation.LogicalCallID != call.LogicalCallID || reservation.Attempt != 1 || reservation.CostKind != AgentBudgetReservationCostKindModel {
			return empty, ErrAgentTextExecutionState
		}
		switch call.State {
		case AgentGatewayCallStatePrepared:
			if !agentLedgerPreparedUnobserved(call) || reservation.Status != AgentBudgetReservationStatusReserved || step.Status != AgentRunStepStatusPending || len(usages) != 0 {
				return empty, ErrAgentTextExecutionState
			}
			if *run.LeaseExpiresAt > now {
				identity := agenttypes.ModelCallIdentity{SiteID: run.SiteID, PersonalFunding: run.TeamID > 0 && fundingTeamID == 0, TeamID: run.TeamID, WorkspaceID: run.WorkspaceID, RunID: run.ID, StepID: step.ID, AgentID: run.AgentID, AgentVersionID: run.AgentVersionID,
					WalletFunding: AgentRunUsesAccountWallet(run), ExecutionUserID: run.CreatedBy, FundingTokenID: run.FundingTokenID, CallerTokenID: run.CallerTokenID, LogicalCallID: call.LogicalCallID, GatewayRequestID: call.GatewayRequestID, Attempt: 1, LeaseEpoch: run.LeaseEpoch, RequestHash: call.RequestHash}
				if _, err := ReleaseAgentModelCallUnissued(tx, agenttypes.ModelCallLedgerCommand{Identity: identity, LeaseOwner: command.Lease.Fence.LeaseOwner, EventKey: agentTextExecutionEventKey(run, "model_call.released")}); err != nil {
					return empty, err
				}
				run, err = lockAgentRunJournal(tx, command.Lease.Fence.Scope)
				if err != nil {
					return empty, err
				}
				step.Status = AgentRunStepStatusFailed
			} else {
				// An expired cleanup never guesses a safe release/refund. This
				// is unresolved local reservation cleanup, not evidence that
				// the prepared request was sent or the provider charged it.
				unknown = true
			}
		case AgentGatewayCallStateDispatched:
			cutoff := min(run.DeadlineAt, *run.ActiveStartedAt+run.ExecutionBudgetMS-run.ActiveElapsedMS)
			cutoff = min(cutoff, *run.LeaseExpiresAt)
			// A disconnected RPC can leave the broker in its independent
			// five-second receipt transaction. Wait for that original attempt,
			// then retain its unknown charge; never resend it.
			// Cancellation is observed by bounded polling before its RPC starts
			// the broker's five-second cleanup. Its eight-second window includes
			// that observation/transport margin without cutting off paid receipts.
			cancelWindowElapsed := run.CancelRequestedAt != nil && now >= *run.CancelRequestedAt && now-*run.CancelRequestedAt >= 8000
			if !cancelWindowElapsed && (cutoff > now || now-cutoff < 5000) {
				return empty, ErrAgentTextExecutionPending
			}
			unknown = true
		case AgentGatewayCallStateOutcomeUnknown:
			unknown = true
		case AgentGatewayCallStateRejected:
			unissued := *call
			unissued.State = AgentGatewayCallStatePrepared
			if !agentLedgerPreparedUnobserved(&unissued) ||
				reservation.Status != AgentBudgetReservationStatusReleased || reservation.ReleasedAt == nil || step.Status != AgentRunStepStatusFailed || len(usages) != 0 {
				return empty, ErrAgentTextExecutionState
			}
		case AgentGatewayCallStateSettled:
			sourceDigest := sha256.Sum256([]byte("agent-model-gateway-settled\x00" + call.GatewayRequestID + "\x00" + call.LogicalCallID + "\x001"))
			if call.ActualQuota == nil || *call.ActualQuota < 0 || *call.ActualQuota > common.MaxQuota || call.FundingState != AgentGatewayCallCommitStateApplied || !agentAccountTokenSettlementConfirmed(AgentRunUsesAccountWallet(run), call.TokenState) ||
				call.FundingSource == nil || !AgentRunFundingSourceMatches(fundingTeamID, *call.FundingSource) || call.ReconcileStatus != AgentGatewayCallReconcileConfirmed || call.SettledAt == nil || call.RespondedAt == nil || call.UsageJSON == nil || call.PricingSnapshotJSON == nil ||
				reservation.Status != AgentBudgetReservationStatusSettled || reservation.SettledQuota == nil || *reservation.SettledQuota != *call.ActualQuota || reservation.SettledAt == nil || reservation.ReleasedAt != nil || step.Status != AgentRunStepStatusSucceeded || step.FinishedAt == nil ||
				len(usages) != 1 || usages[0].TeamID != run.TeamID || usages[0].WorkspaceID != run.WorkspaceID || usages[0].StepID != step.ID || usages[0].GatewayCallID == nil || *usages[0].GatewayCallID != call.ID ||
				usages[0].LogicalCallID != call.LogicalCallID || usages[0].Quota != *call.ActualQuota || usages[0].SourceKind != AgentUsageItemSourceKindModel || usages[0].ItemKind != AgentUsageItemKindCharge ||
				usages[0].SourceEventKey != hex.EncodeToString(sourceDigest[:]) || usages[0].QuantityJSON != *call.UsageJSON || usages[0].PriceSnapshotJSON != *call.PricingSnapshotJSON || usages[0].OccurredAt != *call.RespondedAt || usages[0].RelatedItemID != nil ||
				run.BudgetReservedQuota != 0 || run.BudgetConsumedQuota != *call.ActualQuota {
				return empty, ErrAgentTextExecutionState
			}
			settled = true
		default:
			return empty, ErrAgentTextExecutionState
		}
	} else if len(usages) != 0 || run.BudgetReservedQuota != 0 || run.BudgetConsumedQuota != 0 || step != nil && (step.LogicalCallID != nil || step.Status != AgentRunStepStatusPending) {
		return empty, ErrAgentTextExecutionState
	}
	status, errorCode := AgentRunStatusFailed, string(command.FailureCode)
	reconcile := unknown || run.RequiresReconcile != 0 || run.UsageState == "reconciliation_required"
	// A worker error cannot invent an unknown charge. Those classifications
	// come from the durable call; a local panic/delivery failure has no such
	// authority when the call is absent, safely rejected or already settled.
	if !reconcile && (command.FailureCode == agenttypes.CallOutcomeUnknown || command.FailureCode == agenttypes.ReconciliationPending) {
		errorCode = string(agenttypes.DependencyUnavailable)
	}
	if unknown {
		status, errorCode, resultJSON = AgentRunStatusFailed, string(agenttypes.CallOutcomeUnknown), nil
	} else if reconcile {
		status, errorCode, resultJSON = AgentRunStatusFailed, string(agenttypes.ReconciliationPending), nil
	} else if exhausted {
		status, errorCode, resultJSON = AgentRunStatusTimedOut, string(agenttypes.StepTimeout), nil
	} else if run.CancelRequestedAt != nil || run.Status == AgentRunStatusCancelling {
		status, errorCode, resultJSON = AgentRunStatusCancelled, "", nil
	} else if resultJSON != nil {
		if !settled || run.RequiresReconcile != 0 || run.UsageState != "final" || run.ErrorCode != nil || step == nil {
			return empty, ErrAgentTextExecutionState
		}
		status, errorCode = AgentRunStatusSucceeded, ""
	}
	if unknown {
		// Keep known funding/Token/usage/pricing fields intact. Only unresolved
		// state changes here, after the actual hard deadline prevents new work.
		call, reservation := &calls[0], &reservations[0]
		if call.Revision < 1 || call.Revision >= agenttypes.MaxSafeInteger || reservation.Revision < 1 || reservation.Revision >= agenttypes.MaxSafeInteger {
			return empty, ErrAgentTextExecutionState
		}
		if call.State == AgentGatewayCallStateDispatched || call.State == AgentGatewayCallStatePrepared {
			updates := map[string]any{"state": AgentGatewayCallStateOutcomeUnknown, "reconcile_status": AgentGatewayCallReconcileManualRequired, "revision": call.Revision + 1, "updated_at": now}
			if call.FundingState == AgentGatewayCallCommitStatePending {
				updates["funding_state"] = AgentGatewayCallCommitStateUnknown
			}
			if call.TokenState == AgentGatewayCallCommitStatePending {
				updates["token_state"] = AgentGatewayCallCommitStateUnknown
			}
			changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentGatewayCall{}).
				Where("id = ? AND run_id = ? AND revision = ? AND "+agentWorkspaceExactColumn(tx, "state")+" = ?", call.ID, run.ID, call.Revision, call.State).Updates(updates)
			if changed.Error != nil {
				return empty, changed.Error
			}
			if changed.RowsAffected != 1 {
				return empty, ErrAgentTextExecutionConflict
			}
		}
		if reservation.Status == AgentBudgetReservationStatusReserved {
			changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentBudgetReservation{}).
				Where("id = ? AND run_id = ? AND revision = ? AND "+agentWorkspaceExactColumn(tx, "status")+" = ?", reservation.ID, run.ID, reservation.Revision, reservation.Status).
				Updates(map[string]any{"status": AgentBudgetReservationStatusOutcomeUnknown, "revision": reservation.Revision + 1, "updated_at": now})
			if changed.Error != nil {
				return empty, changed.Error
			}
			if changed.RowsAffected != 1 {
				return empty, ErrAgentTextExecutionConflict
			}
		}
	}
	var stepID *int64
	if step != nil {
		stepID = &step.ID
		updates := map[string]any{}
		if resultJSON != nil {
			updates["output_json"] = *resultJSON
		} else if step.Status == AgentRunStepStatusPending || step.Status == AgentRunStepStatusRunning {
			updates["status"], updates["finished_at"] = AgentRunStepStatusFailed, now
			if unknown {
				updates["status"] = AgentRunStepStatusOutcomeUnknown
			}
			if errorCode != "" {
				updates["error_code"] = errorCode
			}
		}
		if len(updates) != 0 {
			if err := updateAgentLedgerStep(tx, step, updates); err != nil {
				return empty, err
			}
		}
	}
	oldStatus := run.Status
	run.Status = status
	var errorPointer *string
	if errorCode != "" {
		errorPointer = &errorCode
	}
	run.ErrorCode = errorPointer
	if resultJSON != nil {
		digest := sha256.Sum256([]byte(*resultJSON))
		if err := appendAgentTextExecutionEvent(tx, run, stepID, "output.completed", hex.EncodeToString(digest[:])); err != nil {
			return empty, err
		}
	}
	if err := appendAgentTextExecutionEvent(tx, run, stepID, "run."+status, ""); err != nil {
		return empty, err
	}
	now = time.Now().UnixMilli()
	updates := map[string]any{"status": status, "result_json": resultJSON, "error_code": errorPointer, "error_message": nil, "finished_at": now,
		"active_elapsed_ms": run.ActiveElapsedMS + now - *run.ActiveStartedAt, "active_started_at": nil, "lease_owner": nil, "lease_expires_at": nil, "heartbeat_at": nil,
		"revision": run.Revision + 1, "updated_at": now}
	if reconcile {
		updates["requires_reconcile"], updates["usage_state"] = 1, "reconciliation_required"
	} else if len(calls) == 0 || len(calls) == 1 && !settled {
		updates["usage_state"] = "final"
	}
	query := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND "+agentWorkspaceExactColumn(tx, "status")+" = ? AND lease_epoch = ? AND "+agentWorkspaceExactColumn(tx, "lease_owner")+" = ?",
			run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, oldStatus, run.LeaseEpoch, command.Lease.Fence.LeaseOwner)
	if !exhausted && !cleanupOnly {
		query = query.Where("lease_expires_at > ?", now)
	}
	if status == AgentRunStatusSucceeded {
		query = query.Where("deadline_at > ? AND cancel_requested_at IS NULL AND active_elapsed_ms < execution_budget_ms AND ? - active_started_at < execution_budget_ms - active_elapsed_ms", now, now)
	}
	changed := query.Updates(updates)
	if changed.Error != nil {
		return empty, changed.Error
	}
	if changed.RowsAffected != 1 {
		checkTime := time.Now().UnixMilli()
		if status == AgentRunStatusSucceeded && (run.DeadlineAt <= checkTime || run.ActiveElapsedMS+checkTime-*run.ActiveStartedAt >= run.ExecutionBudgetMS) {
			// Roll back the unpublished result and let the bounded cleanup
			// retry enter the dedicated failure-only deadline transaction.
			return empty, ErrAgentTextExecutionPending
		}
		return empty, ErrAgentTextExecutionConflict
	}
	var active int64
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("team_id = ? AND workspace_id = ? AND status IN ?", run.TeamID, run.WorkspaceID, []string{AgentRunStatusRunning, AgentRunStatusCancelling}).Count(&active).Error; err != nil {
		return empty, err
	}
	if err := writeAgentRunLeaseSlotCount(tx, workspace, active); err != nil {
		return empty, err
	}
	return agenttypes.TextExecutionResult{Status: status}, nil
}

// AgentTextExecutionTerminal is a read-only completion observation used to
// distinguish a committed executor result from a renewal racing that commit.
// It does not grant permission to resume or write with an expired lease.
func AgentTextExecutionTerminal(db *gorm.DB, lease agenttypes.AgentRunLease) (bool, error) {
	if db == nil || !agentRunLeaseValid(lease) {
		return false, ErrAgentTextExecutionInvalid
	}
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	var run AgentRun
	err := db.Where("id = ? AND team_id = ? AND workspace_id = ? AND lease_epoch = ?", lease.Fence.Scope.RunID, lease.Fence.Scope.TeamID, lease.Fence.Scope.WorkspaceID, lease.Fence.LeaseEpoch).Take(&run).Error
	if err != nil {
		return false, err
	}
	if !AgentRunExecutionSnapshotValid(&run) || run.DeadlineAt != lease.DeadlineAt || !IsAgentRunTerminal(run.Status) || run.FinishedAt == nil || *run.FinishedAt < 1 || run.LeaseOwner != nil || run.LeaseExpiresAt != nil || run.ActiveStartedAt != nil {
		return false, nil
	}
	var event AgentRunEvent
	err = db.Where("run_id = ? AND team_id = ? AND workspace_id = ? AND event_key = ?", run.ID, run.TeamID, run.WorkspaceID, agentTextExecutionEventKey(&run, "run."+run.Status)).Take(&event).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var payload struct {
		SchemaVersion int    `json:"schema_version"`
		RunID         string `json:"run_id"`
		Status        string `json:"status"`
		LeaseEpoch    int64  `json:"lease_epoch"`
	}
	if event.EventType != "run."+run.Status || event.PayloadSchemaVersion != 1 || event.Visibility != AgentRunEventVisibilityUser || event.Seq < 1 || event.Seq > run.LastEventSeq ||
		common.UnmarshalJsonStr(event.PayloadJSON, &payload) != nil || payload.SchemaVersion != 1 || payload.RunID != strconv.FormatInt(run.ID, 10) || payload.Status != run.Status || payload.LeaseEpoch != run.LeaseEpoch {
		return false, ErrAgentTextExecutionState
	}
	return true, nil
}
