package model

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrAgentRunLeaseInvalid  = errors.New("invalid agent run lease")
	ErrAgentRunLeaseState    = errors.New("agent run lease state does not permit operation")
	ErrAgentRunLeaseConflict = errors.New("agent run lease changed")
	ErrAgentRunLeaseNotFound = gorm.ErrRecordNotFound
)

// agentRunLeaseTiming accounts for the entire current execution segment. A
// crashed worker's expired interval is conservatively still active time.
func agentRunLeaseTiming(run *AgentRun, now, leaseMS int64) (int64, int64, bool) {
	if now < 1 || now > agenttypes.MaxSafeInteger-300000 || leaseMS < 1 || leaseMS > 300000 ||
		run.DeadlineAt <= now || run.DeadlineAt > agenttypes.MaxSafeInteger || run.ExecutionBudgetMS < 1 || run.ExecutionBudgetMS > 300000 ||
		run.ActiveElapsedMS < 0 || run.ActiveElapsedMS >= run.ExecutionBudgetMS {
		return 0, 0, false
	}
	// Never erase already-observed execution time after a wall-clock rollback.
	if run.HeartbeatAt != nil && (*run.HeartbeatAt < 1 || *run.HeartbeatAt > now ||
		run.ActiveStartedAt != nil && *run.HeartbeatAt < *run.ActiveStartedAt) {
		return 0, 0, false
	}
	elapsed := run.ActiveElapsedMS
	if run.ActiveStartedAt != nil {
		if *run.ActiveStartedAt < 1 || *run.ActiveStartedAt > now || now-*run.ActiveStartedAt >= run.ExecutionBudgetMS-elapsed {
			return 0, 0, false
		}
		elapsed += now - *run.ActiveStartedAt
	}
	expires := min(now+leaseMS, run.DeadlineAt, now+run.ExecutionBudgetMS-elapsed)
	return elapsed, expires, expires > now
}

// An empty counter alone cannot prove that no execution intent was committed.
// Child facts are checked under the same Run lock used by Journal and Ledger.
func agentRunLeaseHasNoActions(tx *gorm.DB, run *AgentRun) (bool, error) {
	if run.StepCount != 0 || run.ModelCallCount != 0 || run.ToolCallCount != 0 || run.BudgetReservedQuota != 0 || run.BudgetConsumedQuota != 0 ||
		run.RequiresReconcile != 0 || run.UsageState != "pending" || run.ResultJSON != nil || run.ErrorCode != nil || run.ErrorMessage != nil || run.FinishedAt != nil {
		return false, nil
	}
	for _, entity := range []any{&AgentRunStep{}, &AgentGatewayCall{}, &AgentBudgetReservation{}, &AgentUsageItem{}} {
		var row struct{ ID int64 }
		err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(entity).Select("id").Where("run_id = ?", run.ID).Take(&row).Error
		if err == nil {
			return false, nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return false, err
		}
	}
	return true, nil
}

// Both claim and release lock Workspace before Run. Counting every running or
// cancelling row retains a slot for expired work with an uncertain outcome.
func lockAgentRunLeaseWorkspace(tx *gorm.DB, scope agenttypes.AgentRunJournalScope) (*AgentWorkspace, int64, error) {
	var workspace AgentWorkspace
	err := lockForUpdate(tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})).
		Select("id", "team_id", "status", "archived_at", "max_active_runs", "active_run_count").
		Where("id = ? AND team_id = ?", scope.WorkspaceID, scope.TeamID).Take(&workspace).Error
	if err != nil {
		return nil, 0, err
	}
	var active int64
	err = tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("team_id = ? AND workspace_id = ? AND status IN ?", scope.TeamID, scope.WorkspaceID, []string{AgentRunStatusRunning, AgentRunStatusCancelling}).Count(&active).Error
	return &workspace, active, err
}

func writeAgentRunLeaseSlotCount(tx *gorm.DB, workspace *AgentWorkspace, active int64) error {
	if active < 0 || active > math.MaxInt32 {
		return ErrAgentRunLeaseState
	}
	if int64(workspace.ActiveRunCount) == active {
		return nil
	}
	// This is a rebuildable execution projection, not a user configuration edit.
	changed := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentWorkspace{}).
		Where("id = ? AND team_id = ? AND active_run_count = ?", workspace.ID, workspace.TeamID, workspace.ActiveRunCount).
		Update("active_run_count", active)
	if changed.Error != nil {
		return changed.Error
	}
	if changed.RowsAffected != 1 {
		return ErrAgentRunLeaseConflict
	}
	return nil
}

func appendAgentRunLeaseEvent(tx *gorm.DB, run *AgentRun, eventType string) error {
	digest := sha256.Sum256([]byte("agent-run-lease\x00" + strconv.FormatInt(run.TeamID, 10) + "\x00" + strconv.FormatInt(run.WorkspaceID, 10) + "\x00" + strconv.FormatInt(run.ID, 10) + "\x00" + strconv.FormatInt(run.LeaseEpoch, 10) + "\x00" + eventType))
	status := AgentRunStatusRunning
	if eventType == "run.queued" {
		status = AgentRunStatusQueued
	}
	payload, err := common.Marshal(map[string]any{"schema_version": 1, "run_id": strconv.FormatInt(run.ID, 10), "status": status})
	if err != nil {
		return err
	}
	// run_ready retains its initial-event contract. Requeues also remain visible
	// to SQL polling if this at-least-once event notification has not arrived.
	result, err := appendAgentRunJournal(tx, run, hex.EncodeToString(digest[:]), eventType, nil, string(payload), AgentOutboxKindRunEvent, false)
	if err == nil {
		run.Revision, run.LastEventSeq = result.RunRevision, result.EventSeq
	}
	return err
}

// ClaimAgentRun acquires only already-admitted, journaled executions. It never
// promotes metadata_only records, authenticates a worker or calls a model.
func ClaimAgentRun(ctx context.Context, db *gorm.DB, owner string, leaseMS int64) (*agenttypes.AgentRunLease, error) {
	if ctx == nil || db == nil || db.Statement == nil || db.Config == nil || db.Statement.ConnPool == nil || db.Error != nil ||
		!agenttypes.RunLeaseOwnerValid(owner) || leaseMS < 1 || leaseMS > 300000 {
		return nil, ErrAgentRunLeaseInvalid
	}
	db = db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	var afterID, afterAvailable int64
	var afterPriority int32
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		now := time.Now().UnixMilli()
		var candidates []AgentRun
		// LIKE is only a portable prefilter. Every locked candidate still passes
		// the complete execution snapshot check; malformed rows cannot grant work.
		query := db.Select("id", "team_id", "workspace_id", "priority", "available_at").Where("auth_snapshot_json LIKE ? AND cancel_requested_at IS NULL AND deadline_at > ? AND last_event_seq > 0 AND ((status = ? AND available_at <= ?) OR (status = ? AND lease_expires_at <= ?))",
			`%"execution"%`, now, AgentRunStatusQueued, now, AgentRunStatusRunning, now)
		if afterID != 0 {
			query = query.Where("(priority < ? OR (priority = ? AND available_at > ?) OR (priority = ? AND available_at = ? AND id > ?))", afterPriority, afterPriority, afterAvailable, afterPriority, afterAvailable, afterID)
		}
		err := query.Order("priority DESC").Order("available_at ASC").Order("id ASC").Limit(100).Find(&candidates).Error
		if err != nil {
			return nil, err
		}
		if len(candidates) == 0 {
			return nil, ErrAgentRunLeaseNotFound
		}
		for _, candidate := range candidates {
			afterID, afterPriority, afterAvailable = candidate.ID, candidate.Priority, candidate.AvailableAt
			var lease *agenttypes.AgentRunLease
			err = WithAgentRunJournal(db, func(tx *gorm.DB) error {
				lease = nil
				scope := agenttypes.AgentRunJournalScope{TeamID: candidate.TeamID, WorkspaceID: candidate.WorkspaceID, RunID: candidate.ID}
				workspace, active, err := lockAgentRunLeaseWorkspace(tx, scope)
				if err != nil {
					return err
				}
				if workspace.Status != AgentWorkspaceStatusActive || workspace.ArchivedAt != nil || workspace.MaxActiveRuns < 1 || active < 0 || active > math.MaxInt32 {
					return ErrAgentRunLeaseState
				}
				run, err := lockAgentRunJournal(tx, scope)
				if err != nil {
					return err
				}
				now := time.Now().UnixMilli()
				elapsed, expires, validTime := agentRunLeaseTiming(run, now, leaseMS)
				if !validTime || run.CancelRequestedAt != nil || run.Revision > agenttypes.MaxSafeInteger-2 || run.LastEventSeq < 1 || run.LastEventSeq >= agenttypes.MaxSafeInteger ||
					run.LeaseEpoch < 0 || run.LeaseEpoch >= agenttypes.MaxSafeInteger || run.Attempt < 0 || run.Attempt == math.MaxInt32 {
					return ErrAgentRunLeaseState
				}
				var queuedEvent AgentRunEvent
				if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Select("id").Where("run_id = ? AND team_id = ? AND workspace_id = ? AND seq = 1 AND "+agentWorkspaceExactColumn(tx, "event_type")+" = ? AND step_id IS NULL AND payload_schema_version = 1 AND "+agentWorkspaceExactColumn(tx, "visibility")+" = ?", run.ID, run.TeamID, run.WorkspaceID, "run.queued", AgentRunEventVisibilityUser).Take(&queuedEvent).Error; err != nil {
					return err
				}
				switch run.Status {
				case AgentRunStatusQueued:
					if run.AvailableAt < 1 || run.AvailableAt > now || run.LeaseOwner != nil || run.LeaseExpiresAt != nil || run.ActiveStartedAt != nil || run.HeartbeatAt != nil || active >= int64(workspace.MaxActiveRuns) ||
						run.StartedAt == nil && (run.QueueDeadlineAt <= now || run.LeaseEpoch != 0 || run.Attempt != 0 || run.ActiveElapsedMS != 0) ||
						run.StartedAt != nil && (*run.StartedAt < 1 || *run.StartedAt > now || run.LeaseEpoch < 1 || run.Attempt < 1) {
						return ErrAgentRunLeaseState
					}
					active++
				case AgentRunStatusRunning:
					if run.LeaseOwner == nil || !agenttypes.RunLeaseOwnerValid(*run.LeaseOwner) || run.LeaseExpiresAt == nil || *run.LeaseExpiresAt < 1 || *run.LeaseExpiresAt > now ||
						run.ActiveStartedAt == nil || run.StartedAt == nil || *run.StartedAt < 1 || *run.StartedAt > now || run.LeaseEpoch < 1 || run.Attempt < 1 || active < 1 || active > int64(workspace.MaxActiveRuns) {
						return ErrAgentRunLeaseState
					}
				default:
					return ErrAgentRunLeaseState
				}
				idle, err := agentRunLeaseHasNoActions(tx, run)
				if err != nil {
					return err
				}
				if !idle {
					return ErrAgentRunLeaseState
				}
				now = time.Now().UnixMilli()
				elapsed, expires, validTime = agentRunLeaseTiming(run, now, leaseMS)
				if !validTime {
					return ErrAgentRunLeaseState
				}
				query := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
					Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND status = ? AND lease_epoch = ? AND cancel_requested_at IS NULL AND deadline_at > ?", run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, run.Status, run.LeaseEpoch, time.Now().UnixMilli())
				if run.Status == AgentRunStatusRunning {
					query = query.Where(agentWorkspaceExactColumn(tx, "lease_owner")+" = ? AND lease_expires_at = ?", *run.LeaseOwner, *run.LeaseExpiresAt)
				} else {
					query = query.Where("lease_owner IS NULL AND lease_expires_at IS NULL AND active_started_at IS NULL")
				}
				updates := map[string]any{"status": AgentRunStatusRunning, "lease_owner": owner, "lease_epoch": run.LeaseEpoch + 1, "lease_expires_at": expires,
					"active_elapsed_ms": elapsed, "active_started_at": now, "heartbeat_at": now, "attempt": run.Attempt + 1, "revision": run.Revision + 1, "updated_at": now}
				if run.StartedAt == nil {
					updates["started_at"] = now
				}
				changed := query.Updates(updates)
				if changed.Error != nil {
					return changed.Error
				}
				if changed.RowsAffected != 1 {
					return ErrAgentRunLeaseConflict
				}
				run.Status, run.LeaseOwner, run.LeaseExpiresAt = AgentRunStatusRunning, &owner, &expires
				run.LeaseEpoch++
				run.Revision++
				if err := appendAgentRunLeaseEvent(tx, run, "run.started"); err != nil {
					return err
				}
				if err := writeAgentRunLeaseSlotCount(tx, workspace, active); err != nil {
					return err
				}
				lease = &agenttypes.AgentRunLease{Fence: agenttypes.AgentRunJournalFence{Scope: scope, LeaseOwner: owner, LeaseEpoch: run.LeaseEpoch}, ExpiresAt: expires, DeadlineAt: run.DeadlineAt}
				return nil
			})
			if err == nil {
				return lease, nil
			}
			if !errors.Is(err, ErrAgentRunLeaseState) && !errors.Is(err, gorm.ErrRecordNotFound) && !errors.Is(err, ErrAgentRunLeaseConflict) && !errors.Is(err, ErrAgentRunJournalState) {
				return nil, err
			}
		}
	}
}

func agentRunLeaseValid(lease agenttypes.AgentRunLease) bool {
	return lease.Fence.Scope.TeamID >= 0 && lease.Fence.Scope.WorkspaceID > 0 && lease.Fence.Scope.RunID > 0 &&
		agenttypes.RunLeaseOwnerValid(lease.Fence.LeaseOwner) && lease.Fence.LeaseEpoch > 0 && lease.Fence.LeaseEpoch <= agenttypes.MaxSafeInteger &&
		lease.ExpiresAt > 0 && lease.ExpiresAt <= agenttypes.MaxSafeInteger && lease.DeadlineAt >= lease.ExpiresAt && lease.DeadlineAt <= agenttypes.MaxSafeInteger
}

// ReadAgentRunControl observes a persistent stop signal for the current fence.
// It neither renews ownership nor permits an expired worker to resume work.
func ReadAgentRunControl(ctx context.Context, db *gorm.DB, lease agenttypes.AgentRunLease) (agenttypes.AgentRunControl, error) {
	var empty agenttypes.AgentRunControl
	if ctx == nil || db == nil || db.Statement == nil || db.Statement.ConnPool == nil || db.Error != nil || !agentRunLeaseValid(lease) {
		return empty, ErrAgentRunLeaseInvalid
	}
	var run AgentRun
	err := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).Where("id = ? AND team_id = ? AND workspace_id = ?", lease.Fence.Scope.RunID, lease.Fence.Scope.TeamID, lease.Fence.Scope.WorkspaceID).Take(&run).Error
	if err != nil {
		return empty, err
	}
	now := time.Now().UnixMilli()
	if !AgentRunExecutionSnapshotValid(&run) || run.LeaseEpoch != lease.Fence.LeaseEpoch || run.LeaseOwner == nil || *run.LeaseOwner != lease.Fence.LeaseOwner ||
		run.LeaseExpiresAt == nil || *run.LeaseExpiresAt <= now || run.DeadlineAt != lease.DeadlineAt || run.LastEventSeq < 1 ||
		run.Status != AgentRunStatusRunning && run.Status != AgentRunStatusCancelling || run.ActiveStartedAt == nil || *run.ActiveStartedAt < 1 || *run.ActiveStartedAt > now ||
		run.ExecutionBudgetMS < 1 || run.ExecutionBudgetMS > 300000 || run.ActiveElapsedMS < 0 || run.ActiveElapsedMS >= run.ExecutionBudgetMS ||
		*run.ActiveStartedAt > agenttypes.MaxSafeInteger-run.ExecutionBudgetMS || run.HeartbeatAt != nil && (*run.HeartbeatAt < *run.ActiveStartedAt || *run.HeartbeatAt > now) ||
		run.Status == AgentRunStatusCancelling && run.CancelRequestedAt == nil || run.CancelRequestedAt != nil && (*run.CancelRequestedAt < 1 || *run.CancelRequestedAt > now) {
		return empty, ErrAgentRunLeaseState
	}
	return agenttypes.AgentRunControl{CancelRequested: run.CancelRequestedAt != nil, ExecutionDeadlineAt: min(run.DeadlineAt, *run.ActiveStartedAt+run.ExecutionBudgetMS-run.ActiveElapsedMS)}, nil
}

func agentRunLeaseUpdate(tx *gorm.DB, run *AgentRun, lease agenttypes.AgentRunLease, now int64, updates map[string]any) error {
	if _, _, valid := agentRunLeaseTiming(run, now, 1); !valid || run.ActiveStartedAt == nil {
		return ErrAgentRunLeaseState
	}
	if expires, renewing := updates["lease_expires_at"].(int64); renewing && expires <= now {
		return ErrAgentRunLeaseState
	}
	changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
		Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND status = ? AND lease_epoch = ? AND "+agentWorkspaceExactColumn(tx, "lease_owner")+" = ? AND lease_expires_at > ? AND deadline_at > ? AND cancel_requested_at IS NULL AND active_started_at = ? AND active_elapsed_ms = ? AND execution_budget_ms = ?",
			run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, AgentRunStatusRunning, lease.Fence.LeaseEpoch, lease.Fence.LeaseOwner, now, now, *run.ActiveStartedAt, run.ActiveElapsedMS, run.ExecutionBudgetMS).Updates(updates)
	if changed.Error != nil {
		return changed.Error
	}
	if changed.RowsAffected != 1 {
		return ErrAgentRunLeaseConflict
	}
	return nil
}

func RenewAgentRunLease(ctx context.Context, db *gorm.DB, lease agenttypes.AgentRunLease, leaseMS int64) (*agenttypes.AgentRunLease, error) {
	if ctx == nil || db == nil || db.Statement == nil || db.Config == nil || db.Statement.ConnPool == nil || db.Error != nil ||
		!agentRunLeaseValid(lease) || leaseMS < 1 || leaseMS > 300000 {
		return nil, ErrAgentRunLeaseInvalid
	}
	var renewed *agenttypes.AgentRunLease
	err := WithAgentRunJournal(db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), func(tx *gorm.DB) error {
		renewed = nil
		run, err := lockAgentRunJournal(tx, lease.Fence.Scope)
		if err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		_, expires, valid := agentRunLeaseTiming(run, now, leaseMS)
		if !valid || run.ActiveStartedAt == nil || run.DeadlineAt != lease.DeadlineAt || run.Revision >= agenttypes.MaxSafeInteger ||
			run.LastEventSeq < 1 || run.LeaseEpoch != lease.Fence.LeaseEpoch || run.LeaseOwner == nil || *run.LeaseOwner != lease.Fence.LeaseOwner || run.LeaseExpiresAt == nil || *run.LeaseExpiresAt <= now ||
			run.Status != AgentRunStatusRunning && run.Status != AgentRunStatusCancelling ||
			run.Status == AgentRunStatusRunning && run.CancelRequestedAt != nil || run.Status == AgentRunStatusCancelling && (run.CancelRequestedAt == nil || *run.CancelRequestedAt < 1 || *run.CancelRequestedAt > now) {
			return ErrAgentRunLeaseState
		}
		// Cancelling preserves ownership only for the executor's bounded receipt
		// cleanup. The original execution/total deadlines still cap renewal; all
		// new-step and model dispatch fences continue to reject cancellation.
		checkTime := time.Now().UnixMilli()
		query := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentRun{}).
			Where("id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND last_event_seq = ? AND status = ? AND lease_epoch = ? AND "+agentWorkspaceExactColumn(tx, "lease_owner")+" = ? AND lease_expires_at > ? AND deadline_at > ? AND active_started_at = ? AND active_elapsed_ms = ? AND execution_budget_ms = ? AND ? - active_started_at < execution_budget_ms - active_elapsed_ms",
				run.ID, run.TeamID, run.WorkspaceID, run.Revision, run.LastEventSeq, run.Status, lease.Fence.LeaseEpoch, lease.Fence.LeaseOwner, checkTime, checkTime, *run.ActiveStartedAt, run.ActiveElapsedMS, run.ExecutionBudgetMS, checkTime)
		if run.CancelRequestedAt == nil {
			query = query.Where("cancel_requested_at IS NULL")
		} else {
			query = query.Where("cancel_requested_at = ?", *run.CancelRequestedAt)
		}
		if expires <= checkTime {
			return ErrAgentRunLeaseState
		}
		changed := query.Updates(map[string]any{"lease_expires_at": expires, "heartbeat_at": now, "revision": run.Revision + 1, "updated_at": now})
		if changed.Error != nil {
			return changed.Error
		}
		if changed.RowsAffected != 1 {
			return ErrAgentRunLeaseConflict
		}
		renewed = &agenttypes.AgentRunLease{Fence: lease.Fence, ExpiresAt: expires, DeadlineAt: run.DeadlineAt}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return renewed, nil
}

// ReleaseAgentRunLease is for an executor which has already exited. It only
// requeues work proven to have no actions and never releases billing facts.
func ReleaseAgentRunLease(ctx context.Context, db *gorm.DB, lease agenttypes.AgentRunLease) error {
	if ctx == nil || db == nil || db.Statement == nil || db.Config == nil || db.Statement.ConnPool == nil || db.Error != nil || !agentRunLeaseValid(lease) {
		return ErrAgentRunLeaseInvalid
	}
	return WithAgentRunJournal(db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), func(tx *gorm.DB) error {
		workspace, active, err := lockAgentRunLeaseWorkspace(tx, lease.Fence.Scope)
		if err != nil {
			return err
		}
		run, err := lockAgentRunJournal(tx, lease.Fence.Scope)
		if err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		elapsed, _, valid := agentRunLeaseTiming(run, now, 1)
		if !valid || !agentRunJournalFenceValid(run, lease.Fence, now) || run.ActiveStartedAt == nil || run.DeadlineAt != lease.DeadlineAt ||
			run.Revision > agenttypes.MaxSafeInteger-2 || run.LastEventSeq >= agenttypes.MaxSafeInteger || active < 1 {
			return ErrAgentRunLeaseState
		}
		idle, err := agentRunLeaseHasNoActions(tx, run)
		if err != nil {
			return err
		}
		if !idle {
			return ErrAgentRunLeaseState
		}
		// Append under the still-live fence before clearing it; the final state
		// CAS rechecks that fence and rolls the event/outbox back on expiry.
		if err := appendAgentRunLeaseEvent(tx, run, "run.queued"); err != nil {
			return err
		}
		now = time.Now().UnixMilli()
		elapsed, _, valid = agentRunLeaseTiming(run, now, 1)
		if !valid {
			return ErrAgentRunLeaseState
		}
		if err := agentRunLeaseUpdate(tx, run, lease, now, map[string]any{"status": AgentRunStatusQueued, "available_at": now,
			"lease_owner": nil, "lease_expires_at": nil, "heartbeat_at": nil, "active_started_at": nil, "active_elapsed_ms": elapsed, "revision": run.Revision + 1, "updated_at": now}); err != nil {
			return err
		}
		return writeAgentRunLeaseSlotCount(tx, workspace, active-1)
	})
}
