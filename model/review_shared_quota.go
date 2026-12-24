package model

import (
	"context"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Ordinary requests on an enrolled Key still have their own billing rules.
// Their receipt owns the wallet and token reservation until final settlement.
// A reserved row without a final action is indeterminate after a crash.
type ReviewSharedCharge struct {
	ChargeID       string `gorm:"size:32;primaryKey"`
	Generation     int64  `gorm:"not null;default:0"`
	SourceRequest  string `gorm:"size:128;index;not null"`
	UserID         int    `gorm:"index;not null"`
	TokenID        int    `gorm:"index;not null"`
	TokenUnlimited bool   `gorm:"not null"`
	TeamID         int    `gorm:"not null"`
	HeldQuota      int    `gorm:"not null"`
	Status         string `gorm:"size:16;index;not null"`
	FinalAction    string `gorm:"size:12;not null"`
	FinalQuota     int    `gorm:"not null"`
	TokenDebt      int    `gorm:"not null"` // Incremental overdraft already included in the debit.
	TaskRowID      int64  `gorm:"index;not null"`
	OperatorID     int
	DecisionID     *string `gorm:"size:36;uniqueIndex"`
	DebitClaim     *string `gorm:"size:64;uniqueIndex" json:"-"`
	EvidenceRef    string  `gorm:"size:64"`
	DecisionAt     int64
	CreatedAt      int64
	UpdatedAt      int64
}

var (
	ErrSharedWalletLimit = errors.New("personal wallet reservation denied")
	ErrSharedTokenLimit  = errors.New("token reservation denied")
	errSharedConflict    = errors.New("shared charge requires reconciliation")
)

// ApplySharedPostCharge pairs the legacy one-shot wallet and token postings.
// The original caller remains responsible for its own task/refund identity.
func ApplySharedPostCharge(userID, tokenID, teamID int, unlimited bool, delta int) error {
	r := ReviewSharedCharge{UserID: userID, TokenID: tokenID, TeamID: teamID, TokenUnlimited: unlimited}
	err := DB.Transaction(func(tx *gorm.DB) error { return r.applyDeltaTx(tx, delta, false) })
	if err == nil {
		_ = invalidateUserCache(userID)
	}
	return err
}

// Lock in the same wallet -> token order as protected video reservations.
// New work must be fully covered. Usage known only after delivery retains
// the existing debt semantics and records only the newly incurred shortfall.
func (r *ReviewSharedCharge) applyDeltaTx(tx *gorm.DB, delta int, reserve bool) error {
	if delta < -common.MaxQuota || delta > common.MaxQuota || reserve && delta < 0 {
		return errSharedConflict
	}
	enrolled, err := ReviewTokenQuotaTx(tx, r.TokenID)
	if err != nil {
		return err
	}
	if !enrolled {
		return errSharedConflict
	}
	var user User
	if err := lockForUpdate(tx).Select("id", "status", "quota").Where("id = ?", r.UserID).Take(&user).Error; err != nil {
		return err
	}
	if reserve && (user.Status != common.UserStatusEnabled || user.Quota < delta) {
		return ErrSharedWalletLimit
	}
	now := time.Now().Unix()
	var token Token
	if err := lockForUpdate(tx.Unscoped()).Select("id", "team_id", "status", "expired_time", "deleted_at",
		"unlimited_quota", "remain_quota", "used_quota").
		Where("id = ? AND user_id = ?", r.TokenID, r.UserID).Take(&token).Error; err != nil {
		return err
	}
	if token.UnlimitedQuota != r.TokenUnlimited || token.TeamId != r.TeamID {
		return ErrSharedTokenLimit
	}
	if reserve && (token.DeletedAt.Valid || token.Status != common.TokenStatusEnabled ||
		token.ExpiredTime != -1 && token.ExpiredTime < now || !token.UnlimitedQuota && token.RemainQuota < delta) {
		return ErrSharedTokenLimit
	}
	if user.Quota < -common.MaxWalletQuota+max(delta, 0) || user.Quota > common.MaxWalletQuota+min(delta, 0) ||
		token.RemainQuota < -common.MaxWalletQuota+max(delta, 0) || token.RemainQuota > common.MaxWalletQuota+min(delta, 0) ||
		token.UsedQuota < -min(delta, 0) || token.UsedQuota > common.MaxWalletQuota-max(delta, 0) {
		return errSharedConflict
	}
	if delta == 0 {
		return nil
	}
	if err := reviewChanged(tx.Model(&User{}).Where("id = ? AND quota = ?", r.UserID, user.Quota).
		Update("quota", gorm.Expr("quota - ?", delta)), errSharedConflict); err != nil {
		return err
	}
	if !token.UnlimitedQuota && delta > 0 {
		r.TokenDebt = max(0, delta-max(token.RemainQuota, 0))
	}
	updates := map[string]any{
		"remain_quota":  gorm.Expr("remain_quota - ?", delta),
		"used_quota":    gorm.Expr("used_quota + ?", delta),
		"accessed_time": now,
	}
	if delta < 0 && !token.DeletedAt.Valid && token.Status == common.TokenStatusExhausted &&
		!token.UnlimitedQuota && token.RemainQuota > delta && (token.ExpiredTime == -1 || token.ExpiredTime >= now) {
		updates["status"] = common.TokenStatusEnabled
	}
	return reviewChanged(tx.Unscoped().Model(&Token{}).
		Where("id = ? AND user_id = ? AND remain_quota = ? AND used_quota = ?", r.TokenID, r.UserID, token.RemainQuota, token.UsedQuota).
		Updates(updates), errSharedConflict)
}

// A failed database acknowledgment never permits a second reservation.
// Only this invocation can release a charge that failed before dispatch.
func BeginReviewSharedCharge(r *ReviewSharedCharge) error {
	if r == nil || r.UserID <= 0 || r.TokenID <= 0 || r.HeldQuota < 0 || r.HeldQuota > common.MaxQuota ||
		r.ChargeID != "" || r.FinalAction != "" || r.Status != "" || r.SourceRequest == "" || len(r.SourceRequest) > 128 {
		return errSharedConflict
	}
	r.ChargeID, r.Status = common.GetUUID(), "reserved"
	if reviewScope != nil {
		r.Generation = reviewScope.policy.Generation
	}
	inserted := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := r.applyDeltaTx(tx, r.HeldQuota, true); err != nil {
			return err
		}
		if err := tx.Create(r).Error; err != nil {
			return err
		}
		inserted = true
		return nil
	})
	if err != nil {
		if inserted {
			if releaseErr := r.Finalize(0, true); releaseErr != nil {
				common.SysError("shared reservation needs inspection: " + r.ChargeID)
			}
		}
		return err
	}
	_ = invalidateUserCache(r.UserID)
	return nil
}

func (r *ReviewSharedCharge) reserveTx(tx *gorm.DB, target int) error {
	var current ReviewSharedCharge
	if err := lockForUpdate(tx).Where("charge_id = ? AND user_id = ? AND token_id = ?",
		r.ChargeID, r.UserID, r.TokenID).Take(&current).Error; err != nil {
		return err
	}
	if current.Status != "reserved" || current.FinalAction != "" || target < current.HeldQuota || target > common.MaxQuota {
		return errSharedConflict
	}
	if target == current.HeldQuota {
		return nil
	}
	if err := current.applyDeltaTx(tx, target-current.HeldQuota, true); err != nil {
		return err
	}
	return reviewChanged(tx.Model(&current).Where("status = ? AND final_action = ? AND held_quota = ?", "reserved", "", current.HeldQuota).
		Update("held_quota", target), errSharedConflict)
}

func (r *ReviewSharedCharge) ReserveTo(target int) error {
	if err := DB.Transaction(func(tx *gorm.DB) error { return r.reserveTx(tx, target) }); err != nil {
		return err
	}
	r.HeldQuota = target
	_ = invalidateUserCache(r.UserID)
	return nil
}

// The outcome is durable before the movement. A restart can replay this
// exact action, but must never guess an outcome for an interrupted request.
func (r *ReviewSharedCharge) Finalize(actual int, refund bool) error {
	if actual < 0 || actual > common.MaxQuota || refund && actual != 0 ||
		reviewScope == nil || r.Generation <= 0 || r.Generation != reviewScope.policy.Generation {
		return errSharedConflict
	}
	action := "settle"
	if refund {
		action = "refund"
	}
	active := DB.Model(&ReviewTokenPolicy{}).Select("1").Where("id = 1 AND generation = ?", r.Generation)
	err := DB.Model(&ReviewSharedCharge{}).Where("EXISTS (?)", active).
		Where("charge_id = ? AND user_id = ? AND token_id = ? AND status = ? AND final_action = ?",
			r.ChargeID, r.UserID, r.TokenID, "reserved", "").
		Updates(map[string]any{"final_action": action, "final_quota": actual}).Error
	if err != nil {
		return err
	}
	return r.applyDecision(action, actual)
}

func (r *ReviewSharedCharge) applyDecision(action string, actual int) error {
	err := DB.Transaction(func(tx *gorm.DB) error {
		var current ReviewSharedCharge
		if err := lockForUpdate(tx).Where("charge_id = ? AND user_id = ? AND token_id = ?",
			r.ChargeID, r.UserID, r.TokenID).Take(&current).Error; err != nil {
			return err
		}
		if current.FinalAction != action || current.FinalQuota != actual {
			return errSharedConflict
		}
		return current.finishTx(tx)
	})
	if err == nil {
		_ = invalidateUserCache(r.UserID)
	}
	return err
}

func (r *ReviewSharedCharge) finishTx(tx *gorm.DB) error {
	if r.HeldQuota < 0 || r.HeldQuota > common.MaxQuota || r.FinalQuota < 0 || r.FinalQuota > common.MaxQuota {
		return errSharedConflict
	}
	target := "settled"
	if r.FinalAction == "refund" && r.FinalQuota == 0 {
		target = "refunded"
	} else if r.FinalAction != "settle" {
		return errSharedConflict
	}
	if r.Status == target {
		return nil
	}
	if r.Status != "reserved" {
		return errSharedConflict
	}
	if delta := r.FinalQuota - r.HeldQuota; delta != 0 {
		if err := r.applyDeltaTx(tx, delta, false); err != nil {
			return err
		}
	}
	return reviewChanged(tx.Model(&ReviewSharedCharge{}).
		Where("charge_id = ? AND status = ? AND held_quota = ?", r.ChargeID, "reserved", r.HeldQuota).
		Updates(map[string]any{
			"status": target, "final_action": r.FinalAction, "final_quota": r.FinalQuota,
			"token_debt": r.TokenDebt, "task_row_id": r.TaskRowID,
		}), errSharedConflict)
}

// A legacy async task becomes pollable in the exact transaction in which
// the session relinquishes billing ownership. Later polling owns any refund.
func (r *ReviewSharedCharge) PublishTask(ctx context.Context, task *Task, omit ...string) error {
	if task == nil || task.ID != 0 || task.UserId != r.UserID || task.PrivateData.TokenId != r.TokenID ||
		task.PrivateData.BillingSource != "wallet" || task.PrivateData.SubmitReviewID != "" {
		return errSharedConflict
	}
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var current ReviewSharedCharge
		if err := lockForUpdate(tx).Where("charge_id = ? AND user_id = ? AND token_id = ?",
			r.ChargeID, r.UserID, r.TokenID).Take(&current).Error; err != nil {
			return err
		}
		if current.Status != "reserved" || current.FinalAction != "" {
			return errSharedConflict
		}
		// Even a zero adjustment must serialize the transition from a
		// reserved charge to an active task with account deletion and edits.
		if err := current.applyDeltaTx(tx, 0, false); err != nil {
			return err
		}
		// Coordinate with channel deletion. A successful submit whose
		// channel disappeared must retain the reservation for inspection.
		var channel Channel
		if err := lockForUpdate(tx).Select("id").Where("id = ?", task.ChannelId).Take(&channel).Error; err != nil {
			return err
		}
		task.PrivateData.SharedChargeID = current.ChargeID
		if task.Status != TaskStatusSuccess && task.Status != TaskStatusFailure && task.Progress == "100%" {
			task.Progress = ""
		}
		if err := tx.Omit(omit...).Create(task).Error; err != nil {
			return err
		}
		current.FinalAction, current.FinalQuota, current.TaskRowID = "settle", task.Quota, task.ID
		return current.finishTx(tx)
	})
	if err != nil && task.ID > 0 {
		// The transaction may have committed even though COMMIT returned
		// an error. Do not rely on the in-memory auto-generated task ID.
		var stored ReviewSharedCharge
		if readErr := DB.Where("charge_id = ? AND user_id = ? AND token_id = ?", r.ChargeID, r.UserID, r.TokenID).
			Take(&stored).Error; readErr == nil && stored.TaskRowID == task.ID &&
			stored.Status == "settled" && stored.FinalAction == "settle" && stored.FinalQuota == task.Quota {
			err = nil
		}
	}
	if err == nil {
		_ = invalidateUserCache(r.UserID)
	}
	return err
}

// FinishSharedTask atomically commits the terminal status and the adjustment
// to the charge transferred at publication. No hook runs under SQL locks.
// A lost commit reply leaves either a pollable task or a fully billed one.
func FinishSharedTask(task *Task, from TaskStatus, actual int) (bool, error) {
	if task == nil || task.ID <= 0 || task.PrivateData.SharedChargeID == "" ||
		task.PrivateData.SubmitReviewID != "" || task.PrivateData.BillingSource != "wallet" ||
		(task.Status != TaskStatusSuccess && task.Status != TaskStatusFailure) ||
		actual < 0 || actual > common.MaxQuota {
		return false, errSharedConflict
	}
	applied := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var prior Task
		if err := lockForUpdate(tx).Where("id = ?", task.ID).Take(&prior).Error; err != nil {
			return err
		}
		if prior.Status != from || prior.Status == TaskStatusSuccess || prior.Status == TaskStatusFailure ||
			prior.Status == TaskStatusSettled || prior.Status == TaskStatusReleased || prior.Status == TaskStatusReview {
			return nil
		}
		if prior.TaskID != task.TaskID || prior.UserId != task.UserId || prior.ChannelId != task.ChannelId ||
			prior.Quota != task.Quota || prior.PrivateData.SharedChargeID != task.PrivateData.SharedChargeID ||
			prior.PrivateData.BillingSource != "wallet" || prior.PrivateData.TokenId != task.PrivateData.TokenId ||
			prior.PrivateData.SubmitReviewID != "" || prior.GetUpstreamTaskID() != task.GetUpstreamTaskID() {
			return errSharedConflict
		}
		var charge ReviewSharedCharge
		if err := lockForUpdate(tx).Where("charge_id = ? AND task_row_id = ? AND token_id = ? AND user_id = ?",
			prior.PrivateData.SharedChargeID, prior.ID, prior.PrivateData.TokenId, prior.UserId).
			Where("status = ? AND final_action = ? AND final_quota = ?", "settled", "settle", prior.Quota).
			Take(&charge).Error; err != nil {
			return err
		}
		if prior.Quota < 0 || prior.Quota > common.MaxQuota {
			return errSharedConflict
		}
		if err := charge.applyDeltaTx(tx, actual-prior.Quota, false); err != nil {
			return err
		}
		if actual > prior.Quota && charge.TokenDebt > 0 {
			if err := tx.Model(&charge).Update("token_debt", gorm.Expr("token_debt + ?", charge.TokenDebt)).Error; err != nil {
				return err
			}
		}
		next := *task
		next.Quota = actual
		if err := reviewChanged(tx.Model(&next).Where("status = ? AND quota = ?", from, prior.Quota).
			Select("*").Updates(&next), errSharedConflict); err != nil {
			return err
		}
		applied = true
		return nil
	})
	if err == nil && applied {
		task.Quota = actual
		_ = invalidateUserCache(task.UserId)
	}
	return applied && err == nil, err
}

func RecoverReviewSharedCharges() error {
	var failures error
	var cursor string
	for {
		var rows []ReviewSharedCharge
		if err := DB.Where("status = ? AND final_action IN ? AND charge_id > ?", "reserved", []string{"settle", "refund"}, cursor).
			Order("charge_id").Limit(100).Find(&rows).Error; err != nil {
			return err
		}
		for i := range rows {
			row := &rows[i]
			if err := row.applyDecision(row.FinalAction, row.FinalQuota); err != nil {
				common.SysError("shared charge decision needs inspection: " + row.ChargeID)
				failures = err
			}
			cursor = row.ChargeID
		}
		if len(rows) < 100 {
			return failures
		}
	}
}
