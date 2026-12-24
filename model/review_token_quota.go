package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var (
	ErrReviewTokenChanged = errors.New("令牌额度或状态已变更，请刷新后重试")
	errReviewTokenHeld    = errors.New("令牌存在待核对或进行中的扣款，暂不能变更额度、限额模式或团队归属")
)

// Ordinary models on an enrolled Key still use their own billing sessions.
// Only the token balance moves to synchronous SQL. In particular, an earlier
// unlimited snapshot cannot authorize spending after the Key becomes limited.
func reserveReviewTokenQuota(id, quota int, unlimited bool) (bool, error) {
	if id <= 0 || quota <= 0 || quota > common.MaxQuota {
		return false, ErrTaskReviewInvalid
	}
	now := common.GetTimestamp()
	q := DB.Model(&Token{}).Where("id = ? AND status = ? AND unlimited_quota = ?", id, common.TokenStatusEnabled, unlimited).
		Where("(expired_time = -1 OR expired_time >= ?)", now).
		Where("remain_quota BETWEEN ? AND ? AND used_quota BETWEEN 0 AND ?",
			-common.MaxWalletQuota+quota, common.MaxWalletQuota, common.MaxWalletQuota-quota)
	if !unlimited {
		q = q.Where("remain_quota >= ?", quota)
	}
	result := q.Updates(map[string]any{
		"remain_quota":  gorm.Expr("remain_quota - ?", quota),
		"used_quota":    gorm.Expr("used_quota + ?", quota),
		"accessed_time": now,
	})
	return result.RowsAffected == 1, result.Error
}

// Settle or refund ordinary traffic without queuing a token batch. A late
// metered adjustment can create debt, just as on the original settlement path.
// Guarded refunds themselves are applied inside the review transaction.
func adjustReviewTokenQuota(id, delta int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		return adjustReviewTokenQuotaTx(tx, id, delta)
	})
}

// The caller owns the transaction, including any original wallet adjustment.
// Keep the historical token ledger on soft delete. Only a live enabled owner
// can use the restored funds and a deleted Key never regains its status.
func adjustReviewTokenQuotaTx(tx *gorm.DB, id, delta int) error {
	if delta == 0 {
		return nil
	}
	if id <= 0 || delta < -common.MaxQuota || delta > common.MaxQuota {
		return ErrTaskReviewInvalid
	}
	q := tx.Unscoped().Model(&Token{}).Where("id = ?", id)
	if delta > 0 {
		q = q.Where("remain_quota <= ? AND used_quota >= ?", common.MaxWalletQuota-delta, delta)
	} else {
		q = q.Where("remain_quota >= ? AND used_quota <= ?", -common.MaxWalletQuota-delta, common.MaxWalletQuota+delta)
	}
	now := common.GetTimestamp()
	result := q.Updates(map[string]any{
		"remain_quota":  gorm.Expr("remain_quota + ?", delta),
		"used_quota":    gorm.Expr("used_quota - ?", delta),
		"accessed_time": now,
	})
	if err := reviewChanged(result, ErrReviewTokenChanged); err != nil {
		return err
	}
	if delta < 0 {
		return nil
	}
	// A legacy exhaustion status can survive enrollment. A refund must
	// never re-enable a disabled, expired or deleted Key.
	return tx.Model(&Token{}).Where("id = ? AND status = ? AND unlimited_quota = ? AND remain_quota > 0",
		id, common.TokenStatusExhausted, false).
		Where("(expired_time = -1 OR expired_time >= ?)", now).
		Update("status", common.TokenStatusEnabled).Error
}

// UpdateReviewToken saves only the requested settings. The form's original
// quota distinguishes a metadata edit from an intentional balance replacement.
func (token *Token) UpdateReviewToken(previous Token, statusOnly bool, expectedRemain *int) error {
	if token.Id != previous.Id || token.UserId <= 0 || token.UserId != previous.UserId {
		return ErrReviewTokenChanged
	}
	// Unlimited forms post zero even when the accounting balance is
	// negative. Never copy an unbounded client amount in unlimited mode.
	if token.UnlimitedQuota || !previous.UnlimitedQuota && expectedRemain != nil && token.RemainQuota == *expectedRemain {
		token.RemainQuota = previous.RemainQuota
	}
	changeQuota := !statusOnly && (previous.RemainQuota != token.RemainQuota || previous.UnlimitedQuota != token.UnlimitedQuota)
	changeTeam := !statusOnly && previous.TeamId != token.TeamId
	if changeQuota && (expectedRemain == nil || *expectedRemain != previous.RemainQuota ||
		!token.UnlimitedQuota && (token.RemainQuota < 0 || token.RemainQuota > common.MaxWalletQuota)) {
		return ErrReviewTokenChanged
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var current Token
		err := lockForUpdate(tx).Select("id", "status", "expired_time", "remain_quota", "used_quota", "unlimited_quota", "team_id").
			Where("id = ? AND user_id = ?", token.Id, token.UserId).Take(&current).Error
		if err != nil {
			return err
		}
		// Acquire the Token lock before the first snapshot read. On MySQL
		// the hold check must see a reservation just committed by a waiter.
		enrolled, err := ReviewTokenQuotaTx(tx, token.Id)
		if err != nil {
			return err
		}
		if !enrolled {
			return ErrReviewTokenChanged
		}
		if current.Status != previous.Status || current.TeamId != previous.TeamId || current.UnlimitedQuota != previous.UnlimitedQuota {
			return ErrReviewTokenChanged
		}
		if changeQuota || changeTeam {
			if current.RemainQuota != previous.RemainQuota || current.UsedQuota != previous.UsedQuota {
				return ErrReviewTokenChanged
			}
			// Enrollment serializes new reservations on this token row. Read
			// the committed holds without locking a receipt after the token.
			var active int64
			if err := tx.Model(&TaskSubmitReview{}).
				Where("token_id = ? AND (status IN ? OR (status = ? AND task_row_id > 0))",
					token.Id, []string{"reserved", "dispatching", "pending"}, "accepted").
				Count(&active).Error; err != nil {
				return err
			}
			if active > 0 {
				return errReviewTokenHeld
			}
			inFlight := tx.Model(&Task{}).Select("1").Where("tasks.id = review_shared_charges.task_row_id").
				Where("tasks.status NOT IN ?", inactiveTaskStatuses)
			if err := tx.Model(&ReviewSharedCharge{}).
				Where("token_id = ? AND (status = ? OR (task_row_id > 0 AND EXISTS (?)))", token.Id, "reserved", inFlight).
				Count(&active).Error; err != nil {
				return err
			}
			if active > 0 {
				return errReviewTokenHeld
			}
		}
		if !changeQuota {
			token.RemainQuota = current.RemainQuota
		}
		token.UsedQuota = current.UsedQuota
		fields := []string{"status"}
		if statusOnly {
			if token.Status == common.TokenStatusEnabled && (current.ExpiredTime != -1 && current.ExpiredTime < common.GetTimestamp() ||
				!current.UnlimitedQuota && current.RemainQuota <= 0) {
				return ErrReviewTokenChanged
			}
		} else {
			fields = []string{"name", "expired_time", "model_limits_enabled", "model_limits",
				"allow_ips", "group", "cross_group_retry", "auto_groups"}
			if changeQuota {
				fields = append(fields, "remain_quota", "unlimited_quota")
			}
			if changeTeam {
				fields = append(fields, "team_id")
			}
		}
		// The locked row is known to exist. Identical metadata can validly
		// affect zero rows on MySQL.
		return tx.Model(&Token{}).Where("id = ? AND user_id = ?", token.Id, token.UserId).
			Select(fields).Updates(token).Error
	})
}
