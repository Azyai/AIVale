package model

import (
	"context"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// All financial transitions take the receipt lock first. A public task ID
// alone (or a matching model name on a legacy task) is never sufficient.
func lockReviewedTask(tx *gorm.DB, r *TaskSubmitReview) (*Task, error) {
	return lockBoundReviewTask(tx, r, r.Quota)
}

// Active transitions expect the original charge. Recovery of an already
// refunded task must verify that the task charge was reduced to zero.
func lockBoundReviewTask(tx *gorm.DB, r *TaskSubmitReview, expectedQuota int) (*Task, error) {
	var t Task
	if err := lockForUpdate(tx).Omit("data", "fail_reason").Where("id = ?", r.TaskRowID).Take(&t).Error; err != nil {
		return nil, err
	}
	if r.TaskRowID <= 0 || t.TaskID != r.ReviewID || t.PrivateData.SubmitReviewID != r.ReviewID ||
		t.UserId != r.UserID || t.ChannelId != r.ChannelID || t.PrivateData.TokenId != r.TokenID ||
		t.PrivateData.BillingSource != "wallet" || t.PrivateData.UpstreamTaskID != r.ProviderID || r.ProviderID == "" ||
		string(t.Platform) != r.PluginKey || r.PluginKey != "vstecs-wan3" || t.Properties.OriginModelName != r.ModelName ||
		t.Quota != expectedQuota || r.Quota <= 0 || r.Quota > common.MaxQuota || r.ProviderID == r.ReviewID {
		return nil, ErrTaskReviewConflict
	}
	return &t, nil
}

// Persist a poll result without going through legacy settlement. This
// plugin freezes its facts at submission and supplies no completion usage.
// A definitive failure first creates a durable, release-only work item.
// If the next transaction fails, the operator can still finish the refund.
func RecordReviewedPoll(ctx context.Context, snapshot *Task, next TaskStatus, progress, resultURL, reason string) error {
	var r TaskSubmitReview
	if snapshot == nil || snapshot.ID <= 0 || snapshot.PrivateData.SubmitReviewID == "" {
		return ErrTaskReviewInvalid
	}
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("review_id = ?", snapshot.PrivateData.SubmitReviewID).Take(&r).Error; err != nil {
			return err
		}
		if r.Status != "accepted" || r.TaskRowID != snapshot.ID || r.DecisionID != nil {
			return ErrTaskReviewConflict
		}
		task, err := lockReviewedTask(tx, &r)
		if err != nil {
			return err
		}
		if task.Status != snapshot.Status || task.Progress != snapshot.Progress {
			return ErrTaskReviewConflict
		}
		switch task.Status {
		case TaskStatusNotStart, TaskStatusSubmitted, TaskStatusQueued, TaskStatusInProgress:
		default:
			return ErrTaskReviewConflict
		}
		now := time.Now().Unix()
		changes := map[string]any{}
		receipt := map[string]any{}
		switch next {
		case TaskStatusQueued, TaskStatusInProgress:
			if task.Status == TaskStatusInProgress && next == TaskStatusQueued {
				return nil
			}
			// The host excludes "100%" from both polling and timeout sweeps.
			if progress == "" || progress == "100%" {
				progress = task.Progress
			}
			if task.Status == next && task.Progress == progress {
				return nil
			}
			changes["status"], changes["progress"] = next, progress
			if next == TaskStatusInProgress && task.StartTime == 0 {
				changes["start_time"] = now
			}
		case TaskStatusSuccess:
			if resultURL == "" {
				return ErrTaskReviewInvalid
			}
			task.PrivateData.ResultURL = resultURL
			task.SetData(map[string]any{"metadata": map[string]string{"url": resultURL}})
			changes["status"], changes["progress"], changes["finish_time"] = next, "100%", now
			changes["private_data"], changes["data"] = task.PrivateData, task.Data
			if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
				changes["data"] = string(task.Data)
			}
			receipt["open_digest"] = nil
			receipt["status"], receipt["reason"], receipt["closed_at"] = "completed", "provider_completed", now
		case TaskStatusReview, TaskStatusFailure:
			changes["status"] = TaskStatusReview
			receipt["status"], receipt["reason"], receipt["review_after"] = "pending", reason, now
			if next == TaskStatusFailure {
				receipt["reason"], receipt["release_only"] = "provider_failed", true
			}
		default:
			return ErrTaskReviewInvalid
		}
		if err := reviewChanged(tx.Model(&Task{}).Where("id = ? AND status = ? AND quota = ?", task.ID, task.Status, r.Quota).
			Updates(changes), ErrTaskReviewConflict); err != nil {
			return err
		}
		if len(receipt) == 0 {
			return nil
		}
		return reviewChanged(tx.Model(&TaskSubmitReview{}).Where("id = ? AND status = ?", r.ID, "accepted").
			Updates(receipt), ErrTaskReviewConflict)
	})
	if err != nil || next != TaskStatusFailure {
		return err
	}
	// Both the automatic and manual path use the same exclusive transition.
	err = DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		won := tx.Model(&TaskSubmitReview{}).
			Where("id = ? AND status = ? AND release_only = ? AND reason = ? AND decision_id IS NULL",
				r.ID, "pending", true, "provider_failed").
			Updates(map[string]any{"status": "failed", "open_digest": nil, "closed_at": time.Now().Unix()})
		if err := reviewChanged(won, ErrTaskReviewConflict); err != nil {
			return err
		}
		r.Status = "failed"
		return resolvePolledTaskTx(tx, &r, true, true)
	})
	if err == nil {
		_ = invalidateUserCache(r.UserID)
		logReviewedTaskRefund(&r)
	}
	return err
}

// Accepted tasks were counted at submit time. Settle never counts again.
// A credit reverses usage but retains the request count, as for legacy tasks.
func resolvePolledTaskTx(tx *gorm.DB, r *TaskSubmitReview, release, failed bool) error {
	t, err := lockReviewedTask(tx, r)
	if err != nil {
		return err
	}
	if t.Status != TaskStatusReview {
		return ErrTaskReviewConflict
	}
	changes := map[string]any{"status": TaskStatusSettled, "finish_time": time.Now().Unix()}
	if release {
		changes["status"], changes["quota"] = TaskStatusReleased, 0
		if failed {
			changes["status"], changes["progress"] = TaskStatusFailure, "100%"
			changes["fail_reason"] = "Video generation failed"
		}
		if err := releaseReviewTx(tx, r); err != nil {
			return err
		}
		if err := reverseReviewUsageTx(tx, r); err != nil {
			return err
		}
	}
	return reviewChanged(tx.Model(&Task{}).Where("id = ? AND status = ? AND quota = ?", t.ID, TaskStatusReview, r.Quota).
		Updates(changes), ErrTaskReviewConflict)
}

// These counters include legacy in-memory batches. A missing counter or
// insufficient aggregate cannot invalidate the debit receipt. An actual DB
// error still rolls the transaction back (notably on PostgreSQL).
func subtractReviewUsageTx(tx *gorm.DB, r *TaskSubmitReview, user bool) (bool, error) {
	var q *gorm.DB
	if user {
		q = tx.Model(&User{}).Where("id = ? AND site_id = ?", r.UserID, r.SiteID)
	} else {
		q = tx.Model(&Channel{}).Where("id = ?", r.ChannelID)
	}
	res := q.Where("used_quota >= ?", r.Quota).Update("used_quota", gorm.Expr("used_quota - ?", r.Quota))
	return res.RowsAffected == 1, res.Error
}

func reverseReviewUsageTx(tx *gorm.DB, r *TaskSubmitReview) error {
	userOK, err := subtractReviewUsageTx(tx, r, true)
	if err != nil {
		return err
	}
	channelOK, err := subtractReviewUsageTx(tx, r, false)
	if err != nil {
		return err
	}
	if userOK && channelOK {
		return nil
	}
	r.UserUsageDue, r.ChannelUsageDue = !userOK, !channelOK
	return reviewChanged(tx.Model(&TaskSubmitReview{}).Where("id = ? AND status = ? AND usage_repair_id IS NULL", r.ID, r.Status).
		Updates(map[string]any{"user_usage_due": !userOK, "channel_usage_due": !channelOK}), ErrTaskReviewConflict)
}

// Caller already holds the receipt and has verified the root session and
// original amount. Only replay missing aggregate deltas after reconciliation.
// Never run a second credit or change the funds decision.
func repairReviewUsageTx(tx *gorm.DB, r *TaskSubmitReview, actor int, requestID, evidence string) (bool, error) {
	if r.UsageRepairID != nil {
		if *r.UsageRepairID == requestID && r.UsageEvidence == evidence && r.UsageRepairedBy == actor {
			return true, nil
		}
		return false, ErrTaskReviewConflict
	}
	if r.TaskRowID <= 0 || (r.Status != "released" && r.Status != "failed") ||
		(!r.UserUsageDue && !r.ChannelUsageDue && !r.RequestCountDue) || (r.DecisionID != nil && *r.DecisionID == requestID) {
		return false, ErrTaskReviewConflict
	}
	if r.RequestCountDue {
		user := tx.Model(&User{}).Where("id = ? AND site_id = ? AND request_count < ?", r.UserID, r.SiteID, common.MaxQuota)
		if err := reviewChanged(user.Update("request_count", gorm.Expr("request_count + 1")), ErrTaskReviewConflict); err != nil {
			return false, err
		}
	}
	for _, user := range []bool{true, false} {
		if (user && !r.UserUsageDue) || (!user && !r.ChannelUsageDue) {
			continue
		}
		ok, err := subtractReviewUsageTx(tx, r, user)
		if err != nil {
			return false, err
		}
		if !ok {
			return false, ErrTaskReviewConflict
		}
	}
	now := time.Now().Unix()
	res := tx.Model(&TaskSubmitReview{}).Where("id = ? AND status = ? AND usage_repair_id IS NULL", r.ID, r.Status).
		Where("user_usage_due = ? AND channel_usage_due = ? AND request_count_due = ?", r.UserUsageDue, r.ChannelUsageDue, r.RequestCountDue).
		Updates(map[string]any{
			"user_usage_due": false, "channel_usage_due": false, "request_count_due": false, "usage_repair_id": requestID,
			"usage_repaired_by": actor, "usage_evidence": evidence, "usage_repaired_at": now,
		})
	if err := reviewChanged(res, ErrTaskReviewConflict); err != nil {
		return false, err
	}
	r.UserUsageDue, r.ChannelUsageDue, r.RequestCountDue = false, false, false
	r.UsageRepairID, r.UsageRepairedBy, r.UsageEvidence, r.UsageRepairedAt = &requestID, actor, evidence, now
	return false, nil
}

func logReviewedTaskRefund(r *TaskSubmitReview) {
	other := NewLogOther()
	other.SetPublic("task_id", r.ReviewID)
	RecordTaskBillingLog(RecordTaskBillingLogParams{
		UserId: r.UserID, TokenId: r.TokenID, LogType: LogTypeRefund, Quota: r.Quota, Other: other,
		ChannelId: r.ChannelID, ModelName: r.ModelName, Group: r.GroupName, Content: "Reviewed video task refunded",
	})
}
