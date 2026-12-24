package model

import (
	"errors"

	"gorm.io/gorm"
)

var errReviewInUse = errors.New("存在未核销的资金凭证或待修复用量，请先完成对账")

// Lock the resource before checking its dependents. New reservations lock
// these same rows before inserting receipts. Use a locking read for the
// dependents too: an earlier MySQL consistent read may predate a new hold.
func rejectActiveReviewTx(tx *gorm.DB, ids []int, user bool) error {
	q := lockForUpdate(tx).Model(&TaskSubmitReview{}).Select("id")
	if user {
		q = q.Where("user_id IN ?", ids)
	} else {
		q = q.Where("channel_id IN ?", ids)
	}
	var hold TaskSubmitReview
	err := q.Where("(status IN ? OR (status = ? AND task_row_id > 0) OR user_usage_due = ? OR channel_usage_due = ? OR request_count_due = ?)",
		[]string{"reserved", "dispatching", "pending"}, "accepted", true, true, true).
		Limit(1).Find(&hold).Error
	if err != nil {
		return err
	}
	if hold.ID != 0 {
		return errReviewInUse
	}
	// An ordinary submission can already have handed its reservation to
	// the poller. Such receipts are settled but still own a live task.
	var task Task
	live := lockForUpdate(tx).Model(&Task{}).Select("tasks.id").
		Joins("JOIN review_shared_charges AS c ON c.task_row_id = tasks.id").
		Where("tasks.status NOT IN ?", inactiveTaskStatuses)
	if user {
		live = live.Where("tasks.user_id IN ?", ids)
	} else {
		live = live.Where("tasks.channel_id IN ?", ids)
	}
	if err := live.Limit(1).Find(&task).Error; err != nil {
		return err
	}
	if task.ID != 0 {
		return errReviewInUse
	}
	return nil
}

func checkReviewUserDeletionTx(tx *gorm.DB, id int) error {
	if reviewScope == nil {
		return nil
	}
	var user User
	if err := lockForUpdate(tx.Unscoped()).Select("id").Where("id = ?", id).Take(&user).Error; err != nil {
		return err
	}
	if err := rejectActiveReviewTx(tx, []int{id}, true); err != nil {
		return err
	}
	var charge ReviewSharedCharge
	if err := lockForUpdate(tx).Select("charge_id").Where("user_id = ? AND status = ?", id, "reserved").
		Limit(1).Find(&charge).Error; err != nil {
		return err
	}
	if charge.ChargeID != "" {
		return errReviewInUse
	}
	return nil
}

func checkReviewChannelDeletionTx(tx *gorm.DB, ids []int) error {
	if reviewScope == nil || len(ids) == 0 {
		return nil
	}
	var rows []Channel
	if err := lockForUpdate(tx).Select("id").Where("id IN ?", ids).Order("id").Find(&rows).Error; err != nil {
		return err
	}
	return rejectActiveReviewTx(tx, ids, false)
}

// Delete only the rows we locked, never a newly matching row that escaped
// the receipt check. Keep the existing status-delete API's count semantics.
func deleteReviewChannelsByStatus(statuses []int64) (int64, error) {
	var count int64
	err := DB.Transaction(func(tx *gorm.DB) error {
		for {
			var ids []int
			if err := lockForUpdate(tx).Model(&Channel{}).Where("status IN ?", statuses).
				Order("id").Limit(200).Pluck("id", &ids).Error; err != nil {
				return err
			}
			if len(ids) == 0 {
				return nil
			}
			if reviewScope != nil {
				if err := rejectActiveReviewTx(tx, ids, false); err != nil {
					return err
				}
			}
			res := tx.Where("id IN ? AND status IN ?", ids, statuses).Delete(&Channel{})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != int64(len(ids)) {
				return ErrTaskReviewConflict
			}
			count += res.RowsAffected
		}
	})
	if err != nil {
		return 0, err
	}
	return count, nil
}
