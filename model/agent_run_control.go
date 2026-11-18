package model

import (
	"context"
	"errors"
	"time"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrAgentRunControlInvalid  = errors.New("invalid agent run control command")
	ErrAgentRunControlState    = errors.New("agent run control state does not permit operation")
	ErrAgentRunControlConflict = errors.New("agent run control changed")
)

// RequestAgentRunCancellation joins the caller's currently authorized short
// transaction. It blocks new actions, never revokes an in-flight receipt fence,
// and never edits a charge, reservation or funding source.
func RequestAgentRunCancellation(tx *gorm.DB, scope agenttypes.AgentRunJournalScope, reasonHash string) (agenttypes.RunCancellationResult, error) {
	var empty agenttypes.RunCancellationResult
	if tx == nil || tx.Statement == nil || tx.Error != nil || scope.TeamID < 0 || scope.WorkspaceID < 1 || scope.RunID < 1 || !agentDigestValid(reasonHash) {
		return empty, ErrAgentRunControlInvalid
	}
	workspace, _, err := lockAgentRunLeaseWorkspace(tx, scope)
	if err != nil {
		return empty, err
	}
	run, err := lockAgentRunJournal(tx, scope)
	if err != nil {
		return empty, err
	}
	if IsAgentRunTerminal(run.Status) || run.Status == AgentRunStatusCancelling && run.CancelRequestedAt != nil {
		return agenttypes.RunCancellationResult{RunID: run.ID, Status: run.Status, UpdatedAt: run.UpdatedAt, CancelRequestedAt: run.CancelRequestedAt}, nil
	}
	if run.Status != AgentRunStatusQueued && run.Status != AgentRunStatusRunning || run.LastEventSeq < 1 ||
		run.Revision > agenttypes.MaxSafeInteger-2 || run.LastEventSeq >= agenttypes.MaxSafeInteger || run.CancelRequestedAt != nil {
		return empty, ErrAgentRunControlState
	}
	now := time.Now().UnixMilli()
	if run.Status == AgentRunStatusQueued {
		if err := finishQueuedAgentRunControl(tx, workspace, run, now, true); err != nil {
			return empty, err
		}
	} else {
		if run.LeaseOwner == nil || run.LeaseExpiresAt == nil || run.ActiveStartedAt == nil || run.LeaseEpoch < 1 {
			return empty, ErrAgentRunControlState
		}
		oldStatus := run.Status
		run.Status = AgentRunStatusCancelling
		if err := appendAgentTextExecutionEvent(tx, run, nil, "run.cancelling", ""); err != nil {
			return empty, err
		}
		changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
			Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND status = ? AND lease_epoch = ? AND cancel_requested_at IS NULL",
				run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, oldStatus, run.LeaseEpoch).
			Updates(map[string]any{"status": AgentRunStatusCancelling, "cancel_requested_at": now, "revision": run.Revision + 1, "updated_at": now})
		if changed.Error != nil {
			return empty, changed.Error
		}
		if changed.RowsAffected != 1 {
			return empty, ErrAgentRunControlConflict
		}
		run.CancelRequestedAt, run.UpdatedAt = &now, now
	}
	return agenttypes.RunCancellationResult{RunID: run.ID, Status: run.Status, UpdatedAt: run.UpdatedAt, CancelRequestedAt: run.CancelRequestedAt, Changed: true}, nil
}

// A queued Run can end without a worker only when SQL proves no action exists.
// The original queue deadline applies only before the first claim; requeues do
// not reset either wall-clock or accumulated execution limits.
func finishQueuedAgentRunControl(tx *gorm.DB, workspace *AgentWorkspace, run *AgentRun, now int64, cancelRequested bool) error {
	if run.Status != AgentRunStatusQueued || run.LeaseOwner != nil || run.LeaseExpiresAt != nil || run.ActiveStartedAt != nil ||
		run.Revision > agenttypes.MaxSafeInteger-2 || run.LastEventSeq < 1 || run.LastEventSeq >= agenttypes.MaxSafeInteger {
		return ErrAgentRunControlState
	}
	idle, err := agentRunLeaseHasNoActions(tx, run)
	if err != nil {
		return err
	}
	if !idle {
		return ErrAgentRunControlState
	}
	exhausted := run.DeadlineAt <= now || run.StartedAt == nil && run.QueueDeadlineAt <= now || run.ActiveElapsedMS >= run.ExecutionBudgetMS
	if !cancelRequested && !exhausted {
		return nil
	}
	status := AgentRunStatusCancelled
	var errorCode *string
	var requested *int64
	if exhausted {
		status = AgentRunStatusTimedOut
		code := string(agenttypes.StepTimeout)
		errorCode = &code
	} else {
		requested = &now
	}
	run.Status, run.ErrorCode = status, errorCode
	if err := appendAgentTextExecutionEvent(tx, run, nil, "run."+status, ""); err != nil {
		return err
	}
	changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND status = ? AND lease_epoch = ? AND lease_owner IS NULL AND lease_expires_at IS NULL AND active_started_at IS NULL AND cancel_requested_at IS NULL",
			run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, AgentRunStatusQueued, run.LeaseEpoch).
		Updates(map[string]any{"status": status, "cancel_requested_at": requested, "error_code": errorCode, "usage_state": "final", "finished_at": now, "revision": run.Revision + 1, "updated_at": now})
	if changed.Error != nil {
		return changed.Error
	}
	if changed.RowsAffected != 1 {
		return ErrAgentRunControlConflict
	}
	run.CancelRequestedAt, run.UpdatedAt = requested, now
	var active int64
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("team_id = ? AND workspace_id = ? AND status IN ?", run.TeamID, run.WorkspaceID, []string{AgentRunStatusRunning, AgentRunStatusCancelling}).Count(&active).Error; err != nil {
		return err
	}
	return writeAgentRunLeaseSlotCount(tx, workspace, active)
}

// SweepAgentRunControls is bounded SQL recovery, independent of new-work
// switches. It waits beyond the broker's receipt window before failure-only
// cleanup. It never starts an executor or sends a provider request.
func SweepAgentRunControls(ctx context.Context, db *gorm.DB, limit int) error {
	_, err := SweepAgentRunControlBatch(ctx, db, limit, 0)
	return err
}

// SweepAgentRunControlBatch returns a process-local keyset cursor. Advancing
// past malformed candidates prevents them from starving other workspaces; a
// complete pass resets to zero so newly due lower IDs are observed next time.
func SweepAgentRunControlBatch(ctx context.Context, db *gorm.DB, limit int, afterID int64) (int64, error) {
	if ctx == nil || db == nil || db.Statement == nil || db.Statement.ConnPool == nil || db.Error != nil || limit < 1 || limit > 100 || afterID < 0 {
		return 0, ErrAgentRunControlInvalid
	}
	db = db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	now := time.Now().UnixMilli()
	var candidates []AgentRun
	err := db.Select("id", "team_id", "workspace_id").
		Where("id > ?", afterID).
		Where("auth_snapshot_json LIKE ? AND last_event_seq > 0", `%"execution"%`).
		Where("(status = ? AND (deadline_at <= ? OR (started_at IS NULL AND queue_deadline_at <= ?) OR active_elapsed_ms >= execution_budget_ms)) OR (status IN ? AND (cancel_requested_at <= ? OR deadline_at <= ? OR active_started_at + execution_budget_ms - active_elapsed_ms <= ? OR lease_expires_at <= ?))",
			AgentRunStatusQueued, now, now, []string{AgentRunStatusRunning, AgentRunStatusCancelling}, now-8000, now-8000, now-8000, now-8000).
		Order("id ASC").Limit(limit).Find(&candidates).Error
	if err != nil {
		return 0, err
	}
	for _, candidate := range candidates {
		err = WithAgentRunJournal(db, func(tx *gorm.DB) error {
			scope := agenttypes.AgentRunJournalScope{TeamID: candidate.TeamID, WorkspaceID: candidate.WorkspaceID, RunID: candidate.ID}
			workspace, _, err := lockAgentRunLeaseWorkspace(tx, scope)
			if err != nil {
				return err
			}
			run, err := lockAgentRunJournal(tx, scope)
			if err != nil {
				return err
			}
			now := time.Now().UnixMilli()
			if IsAgentRunTerminal(run.Status) {
				return nil
			}
			if run.Status == AgentRunStatusQueued {
				return finishQueuedAgentRunControl(tx, workspace, run, now, false)
			}
			if run.LeaseOwner == nil || run.LeaseExpiresAt == nil || run.ActiveStartedAt == nil ||
				(run.CancelRequestedAt == nil || *run.CancelRequestedAt > now-8000) && run.DeadlineAt > now-8000 &&
					*run.ActiveStartedAt+run.ExecutionBudgetMS-run.ActiveElapsedMS > now-8000 && *run.LeaseExpiresAt > now-8000 {
				return nil
			}
			lease := agenttypes.AgentRunLease{Fence: agenttypes.AgentRunJournalFence{Scope: scope, LeaseOwner: *run.LeaseOwner, LeaseEpoch: run.LeaseEpoch}, ExpiresAt: *run.LeaseExpiresAt, DeadlineAt: run.DeadlineAt}
			_, err = FinishAgentTextExecution(tx, agenttypes.TextExecutionFinish{Lease: lease, FailureCode: agenttypes.DependencyUnavailable})
			return err
		})
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) && !errors.Is(err, ErrAgentRunControlState) && !errors.Is(err, ErrAgentRunControlConflict) &&
			!errors.Is(err, ErrAgentRunJournalState) && !errors.Is(err, ErrAgentTextExecutionState) && !errors.Is(err, ErrAgentTextExecutionPending) && !errors.Is(err, ErrAgentTextExecutionConflict) {
			return 0, err
		}
	}
	if len(candidates) < limit {
		return 0, nil
	}
	return candidates[len(candidates)-1].ID, nil
}
