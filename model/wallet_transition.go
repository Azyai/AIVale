package model

import (
	"errors"
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var ErrSubscriptionsRetired = errors.New("订阅与套餐已停用，请使用个人钱包按量付费")

// WalletTransitionReceipt is the immutable opening balance reconciliation for
// one legacy funding source. Amount is signed quota, never a payment currency.
// A review receipt preserves an entitlement that cannot safely be valued.
type WalletTransitionReceipt struct {
	ID              int64  `json:"id" gorm:"primaryKey"`
	SourceType      string `json:"source_type" gorm:"type:varchar(32);not null;uniqueIndex:idx_wallet_transition_source,priority:1"`
	SourceID        int64  `json:"source_id" gorm:"not null;uniqueIndex:idx_wallet_transition_source,priority:2"`
	UserID          int    `json:"user_id" gorm:"not null;index"`
	RecipientUserID int    `json:"recipient_user_id" gorm:"not null;default:0"`
	ResolvedBy      int    `json:"resolved_by" gorm:"not null;default:0"`
	ResolvedAt      int64  `json:"resolved_at" gorm:"type:bigint;not null;default:0"`
	Amount          int64  `json:"amount" gorm:"type:bigint;not null"`
	Status          string `json:"status" gorm:"type:varchar(24);not null"`
	Reason          string `json:"reason" gorm:"type:varchar(255);not null"`
	CreatedAt       int64  `json:"created_at" gorm:"type:bigint;not null"`
}

// applyWalletTransitionDeltaTx is shared by conversion and late settlement.
// SQL conditions protect the monetary boundary even when SQLite skips row locks.
func applyWalletTransitionDeltaTx(tx *gorm.DB, userID int, delta int64) error {
	if delta < -common.MaxWalletQuota || delta > common.MaxWalletQuota {
		return ErrWalletQuotaLimitExceeded
	}
	var user User
	if err := lockForUpdate(tx).Select("id", "quota").Where("id = ?", userID).Take(&user).Error; err != nil {
		return err
	}
	if delta == 0 {
		return nil
	}
	if int64(user.Quota) > int64(common.MaxWalletQuota)-max(delta, 0) || int64(user.Quota) < -int64(common.MaxWalletQuota)-min(delta, 0) {
		return ErrWalletQuotaLimitExceeded
	}
	result := tx.Model(&User{}).Where("id = ? AND quota = ?", userID, user.Quota).Update("quota", gorm.Expr("quota + ?", delta))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errors.New("wallet changed during legacy balance reconciliation")
	}
	return nil
}

// MigrateUsageWallets preserves historical tables and converts finite unused
// entitlement only when no additional reset cycle remains. Reset schedules
// were not frozen at purchase, so remaining cycles require explicit valuation.
// Run with the old application stopped so legacy cache-only debits are drained.
func MigrateUsageWallets() error {
	var ids []int
	if err := DB.Model(&UserSubscription{}).Where("status = ?", "active").Order("id").Pluck("id", &ids).Error; err != nil {
		return err
	}
	for _, id := range ids {
		if err := DB.Transaction(func(tx *gorm.DB) error {
			var sub UserSubscription
			if err := lockForUpdate(tx).Where("id = ?", id).Take(&sub).Error; err != nil {
				return err
			}
			if sub.Status != "active" {
				return nil
			}
			now := common.GetTimestamp()
			receipt := WalletTransitionReceipt{SourceType: "subscription", SourceID: int64(sub.Id), UserID: sub.UserId, Status: "converted", CreatedAt: now}
			if sub.AmountTotal == 0 && sub.EndTime > now {
				receipt.Status, receipt.Reason = "review", "unlimited entitlement requires manual reconciliation"
			} else if sub.AmountTotal < 0 || sub.AmountUsed < 0 || sub.AmountTotal > common.MaxWalletQuota {
				receipt.Status, receipt.Reason = "review", "invalid legacy entitlement requires manual reconciliation"
			} else if sub.EndTime > now {
				receipt.Amount = max(sub.AmountTotal-sub.AmountUsed, 0)
				if sub.NextResetTime > 0 && sub.NextResetTime < sub.EndTime {
					// NextResetTime can be overdue if the old worker was stopped.
					// It still proves an unfulfilled reset within the paid term.
					// Amount is only the current balance reference, not the total
					// remaining entitlement, and is not credited before review.
					receipt.Status, receipt.Reason = "review", "remaining reset-cycle entitlement requires manual reconciliation"
				}
			}
			if receipt.Status == "converted" {
				if err := applyWalletTransitionDeltaTx(tx, sub.UserId, receipt.Amount); err != nil {
					if !errors.Is(err, gorm.ErrRecordNotFound) && !errors.Is(err, ErrWalletQuotaLimitExceeded) {
						return err
					}
					receipt.Status, receipt.Reason = "review", "recipient missing or wallet capacity exceeded"
				}
			}
			if err := tx.Create(&receipt).Error; err != nil {
				return err
			}
			updates := map[string]any{"status": "wallet_" + receipt.Status, "updated_at": now}
			if receipt.Status == "converted" {
				updates["next_reset_time"] = 0
			}
			return tx.Model(&sub).Updates(updates).Error
		}); err != nil {
			return fmt.Errorf("reconcile subscription %d: %w", id, err)
		}
	}
	var teams []Team
	if err := DB.Order("id").Find(&teams).Error; err != nil {
		return err
	}
	for _, candidate := range teams {
		if err := DB.Transaction(func(tx *gorm.DB) error {
			var team Team
			if err := lockForUpdate(tx).Where("id = ?", candidate.Id).Take(&team).Error; err != nil {
				return err
			}
			var count int64
			if err := tx.Model(&WalletTransitionReceipt{}).Where("source_type = ? AND source_id = ?", "team_wallet", team.Id).Count(&count).Error; err != nil {
				return err
			}
			if count > 0 {
				return nil
			}
			receipt := WalletTransitionReceipt{SourceType: "team_wallet", SourceID: int64(team.Id), UserID: team.OwnerUserId, Amount: team.Quota, Status: "converted", CreatedAt: common.GetTimestamp()}
			if err := applyWalletTransitionDeltaTx(tx, team.OwnerUserId, team.Quota); err != nil {
				if !errors.Is(err, gorm.ErrRecordNotFound) && !errors.Is(err, ErrWalletQuotaLimitExceeded) {
					return err
				}
				receipt.Status, receipt.Reason = "review", "recipient missing or wallet capacity exceeded"
			}
			if err := tx.Create(&receipt).Error; err != nil {
				return err
			}
			if receipt.Status == "review" {
				return nil
			}
			return tx.Model(&team).Update("quota", 0).Error
		}); err != nil {
			return fmt.Errorf("reconcile team wallet %d: %w", candidate.Id, err)
		}
	}
	var tasks []Task
	if err := DB.Where("quota > ? AND status <> ?", 0, TaskStatusSuccess).Select("id", "user_id", "quota", "private_data").Find(&tasks).Error; err != nil {
		return err
	}
	for _, task := range tasks {
		if task.PrivateData.BillingSource != "team_wallet" || task.PrivateData.FundingTeamID > 0 {
			continue
		}
		if err := DB.Transaction(func(tx *gorm.DB) error {
			var current Task
			if err := lockForUpdate(tx).Where("id = ?", task.ID).Take(&current).Error; err != nil {
				return err
			}
			if current.Quota <= 0 || current.PrivateData.BillingSource != "team_wallet" || current.PrivateData.FundingTeamID > 0 {
				return nil
			}
			var count int64
			if err := tx.Model(&WalletTransitionReceipt{}).Where("source_type = ? AND source_id = ?", "task_funding", current.ID).Count(&count).Error; err != nil {
				return err
			}
			if count > 0 {
				return nil
			}
			return tx.Create(&WalletTransitionReceipt{SourceType: "task_funding", SourceID: current.ID, UserID: current.UserId, Status: "review", Reason: "historical task has no immutable payer; verify original payer before refund", CreatedAt: common.GetTimestamp()}).Error
		}); err != nil {
			return err
		}
	}
	return nil
}

// postConsumeSubscriptionDeltaTx routes old in-flight charges/refunds to the
// wallet after conversion, in the same transaction as the historical usage.
func postConsumeSubscriptionDeltaTx(tx *gorm.DB, subscriptionID int, delta int64) error {
	if delta < -common.MaxWalletQuota || delta > common.MaxWalletQuota {
		return ErrWalletQuotaLimitExceeded
	}
	var sub UserSubscription
	if err := lockForUpdate(tx).Where("id = ?", subscriptionID).Take(&sub).Error; err != nil {
		return err
	}
	if sub.AmountUsed < 0 || sub.AmountUsed > common.MaxWalletQuota || delta > common.MaxWalletQuota-sub.AmountUsed {
		return ErrWalletQuotaLimitExceeded
	}
	newUsed := max(sub.AmountUsed+delta, 0)
	if sub.Status == "wallet_converted" {
		// Never refund more than the legacy source actually reserved.
		if err := applyWalletTransitionDeltaTx(tx, sub.UserId, sub.AmountUsed-newUsed); err != nil {
			return err
		}
	} else if sub.AmountTotal > 0 && newUsed > sub.AmountTotal {
		return errors.New("subscription used exceeds total")
	}
	return tx.Model(&sub).Update("amount_used", newUsed).Error
}

// AdjustLegacyTeamFunding preserves the original payer for an in-flight task.
// The conversion receipt fixes that payer even if Team ownership later changes.
func AdjustLegacyTeamFunding(teamID int, delta int) error {
	if delta == 0 {
		return nil
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var receipt WalletTransitionReceipt
		err := tx.Where("source_type = ? AND source_id = ? AND status = ?", "team_wallet", teamID, "converted").Take(&receipt).Error
		if err == nil {
			return applyWalletTransitionDeltaTx(tx, receipt.UserID, -int64(delta))
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		return errors.New("legacy team wallet has not been reconciled")
	})
}

// SettleTaskWallet atomically advances the durable task charge and its original
// funding account. Replayed workers cannot refund or settle the same delta twice.
func SettleTaskWallet(task *Task, actualQuota int) (bool, error) {
	if task == nil || task.ID <= 0 || actualQuota < 0 || actualQuota > common.MaxQuota {
		return false, errors.New("invalid task settlement")
	}
	applied := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var current Task
		if err := lockForUpdate(tx).Where("id = ?", task.ID).Take(&current).Error; err != nil {
			return err
		}
		if current.PrivateData.SubmitReviewID != "" || current.PrivateData.SharedChargeID != "" || task.PrivateData.SharedChargeID != "" {
			return ErrTaskReviewConflict
		}
		if current.Quota != task.Quota {
			if current.Quota == actualQuota {
				return nil
			}
			return errors.New("task charge changed; reconciliation required")
		}
		delta := actualQuota - current.Quota
		if delta == 0 {
			return nil
		}
		switch current.PrivateData.BillingSource {
		case "", "wallet":
			if err := applyWalletTransitionDeltaTx(tx, current.UserId, -int64(delta)); err != nil {
				return err
			}
		case "legacy_wallet":
			if current.PrivateData.FundingUserID <= 0 {
				return errors.New("missing verified legacy wallet payer")
			}
			if err := applyWalletTransitionDeltaTx(tx, current.PrivateData.FundingUserID, -int64(delta)); err != nil {
				return err
			}
		case "subscription":
			if current.PrivateData.SubscriptionId <= 0 {
				return errors.New("missing historical subscription payer")
			}
			if err := postConsumeSubscriptionDeltaTx(tx, current.PrivateData.SubscriptionId, int64(delta)); err != nil {
				return err
			}
		case "team_wallet":
			teamID := current.PrivateData.FundingTeamID
			if teamID <= 0 {
				// A Token can be reassigned to another Team. Its current TeamId
				// is not evidence of the original payer of a historical task.
				return errors.New("missing immutable historical team payer; manual reconciliation required")
			}
			var receipt WalletTransitionReceipt
			if err := tx.Where("source_type = ? AND source_id = ? AND status = ?", "team_wallet", teamID, "converted").Take(&receipt).Error; err != nil {
				return err
			}
			if err := applyWalletTransitionDeltaTx(tx, receipt.UserID, -int64(delta)); err != nil {
				return err
			}
		default:
			return errors.New("unsupported task funding source")
		}
		result := tx.Model(&Task{}).Where("id = ? AND quota = ?", task.ID, current.Quota).Update("quota", actualQuota)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return errors.New("task settlement conflict")
		}
		applied = true
		return nil
	})
	if err == nil {
		task.Quota = actualQuota
	}
	return applied && err == nil, err
}

// completeRetiredSubscriptionOrder preserves a verified legacy payment for
// explicit reconciliation. Neither current plans nor provider-currency Money
// provide an immutable quota valuation for these historical orders.
func completeRetiredSubscriptionOrder(tradeNo, payload, provider, paymentMethod string) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var order SubscriptionOrder
		if err := lockForUpdate(tx).Where("trade_no = ?", tradeNo).Take(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrSubscriptionOrderNotFound
			}
			return err
		}
		if provider != "" && order.PaymentProvider != provider {
			return ErrPaymentMethodMismatch
		}
		if order.Status == common.TopUpStatusSuccess {
			return nil
		}
		if order.Status != common.TopUpStatusPending {
			return ErrSubscriptionOrderStatusInvalid
		}
		// Legacy orders did not freeze purchased quota or payment currency.
		// Current plan settings cannot establish what was actually purchased.
		receipt := WalletTransitionReceipt{SourceType: "subscription_order", SourceID: int64(order.Id), UserID: order.UserId, Status: "review", Reason: "paid legacy order has no immutable quota snapshot", CreatedAt: common.GetTimestamp()}
		if err := tx.Create(&receipt).Error; err != nil {
			return err
		}
		if paymentMethod != "" {
			order.PaymentMethod = paymentMethod
		}
		if err := upsertSubscriptionTopUpTx(tx, &order); err != nil {
			return err
		}
		order.Status, order.CompleteTime, order.ProviderPayload = common.TopUpStatusSuccess, common.GetTimestamp(), payload
		return tx.Save(&order).Error
	})
}

// ResolveWalletTransition records the platform operator's explicit valuation.
// The existing recipient is fixed; orphaned accounts remain under review rather
// than silently handing their historical funds to a different person.
func ResolveWalletTransition(actorID int, receiptID int64, amount int64, recipientIDs ...int) error {
	if amount < 0 || amount > common.MaxWalletQuota {
		return ErrWalletQuotaLimitExceeded
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var actor User
		if err := tx.Select("id", "role", "status").Where("id = ?", actorID).Take(&actor).Error; err != nil {
			return err
		}
		if actor.Role != common.RoleRootUser || actor.Status != common.UserStatusEnabled {
			return errors.New("only the platform operator can reconcile legacy balances")
		}
		var receipt WalletTransitionReceipt
		if err := tx.Where("id = ?", receiptID).Take(&receipt).Error; err != nil {
			return err
		}
		// Match migration and late-settlement locking: original source first,
		// then receipt, then wallet. This avoids source/wallet lock inversion.
		switch receipt.SourceType {
		case "subscription":
			var sub UserSubscription
			if err := lockForUpdate(tx).Select("id").Where("id = ?", receipt.SourceID).Take(&sub).Error; err != nil {
				return err
			}
		case "team_wallet":
			var team Team
			if err := lockForUpdate(tx).Select("id").Where("id = ?", receipt.SourceID).Take(&team).Error; err != nil {
				return err
			}
		case "subscription_order":
			var order SubscriptionOrder
			if err := lockForUpdate(tx).Select("id").Where("id = ?", receipt.SourceID).Take(&order).Error; err != nil {
				return err
			}
		case "task_funding":
			var task Task
			if err := lockForUpdate(tx).Select("id").Where("id = ?", receipt.SourceID).Take(&task).Error; err != nil {
				return err
			}
		default:
			return errors.New("unknown legacy funding source")
		}
		if err := lockForUpdate(tx).Where("id = ?", receiptID).Take(&receipt).Error; err != nil {
			return err
		}
		recipientID := receipt.UserID
		if receipt.SourceType == "task_funding" {
			if len(recipientIDs) != 1 || recipientIDs[0] <= 0 {
				return errors.New("original task payer must be explicitly verified")
			}
			recipientID = recipientIDs[0]
		} else if len(recipientIDs) > 0 && recipientIDs[0] != 0 && recipientIDs[0] != recipientID {
			return errors.New("historical recipient cannot be changed")
		}
		if receipt.Status == "converted" {
			if receipt.Amount == amount && (receipt.RecipientUserID == 0 || receipt.RecipientUserID == recipientID) {
				return nil
			}
			return errors.New("legacy balance has already been reconciled")
		}
		if receipt.Status != "review" {
			return errors.New("invalid reconciliation status")
		}
		if err := applyWalletTransitionDeltaTx(tx, recipientID, amount); err != nil {
			return err
		}
		switch receipt.SourceType {
		case "subscription":
			if err := tx.Model(&UserSubscription{}).Where("id = ? AND status = ?", receipt.SourceID, "wallet_review").Updates(map[string]any{"status": "wallet_converted", "next_reset_time": 0, "updated_at": common.GetTimestamp()}).Error; err != nil {
				return err
			}
		case "team_wallet":
			if err := tx.Model(&Team{}).Where("id = ?", receipt.SourceID).Update("quota", 0).Error; err != nil {
				return err
			}
		case "subscription_order":
		case "task_funding":
			var task Task
			if err := tx.Where("id = ?", receipt.SourceID).Take(&task).Error; err != nil {
				return err
			}
			if task.Status != TaskStatusSuccess && task.Status != TaskStatusFailure {
				return errors.New("历史任务尚未结束，请等待任务结束后核算原付款人及应退额度")
			}
			if task.PrivateData.BillingSource != "team_wallet" || task.PrivateData.FundingTeamID > 0 || int64(task.Quota) < amount {
				return errors.New("historical task changed or refund exceeds reserved quota")
			}
			task.PrivateData.BillingSource, task.PrivateData.FundingUserID = "legacy_wallet", recipientID
			if err := tx.Model(&task).Updates(map[string]any{"quota": int64(task.Quota) - amount, "private_data": task.PrivateData}).Error; err != nil {
				return err
			}
		default:
			return errors.New("unknown legacy funding source")
		}
		return tx.Model(&receipt).Updates(map[string]any{"amount": amount, "status": "converted", "recipient_user_id": recipientID, "resolved_by": actorID, "resolved_at": common.GetTimestamp()}).Error
	})
}
