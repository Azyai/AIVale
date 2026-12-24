package model

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var sharedReviewID = regexp.MustCompile(`^[0-9a-f]{32}$`)

// Only unresolved ordinary reservations and their manually resolved outcomes
// belong here. A published task is owned exclusively by its task poller.
type SharedReviewView struct {
	ChargeID      string  `json:"charge_id"`
	Generation    int64   `json:"generation"`
	SourceRequest string  `json:"source_request"`
	UserID        int     `json:"user_id"`
	TokenID       int     `json:"token_id"`
	HeldQuota     int     `json:"held_quota"`
	Status        string  `json:"status"`
	FinalAction   string  `json:"final_action"`
	FinalQuota    int     `json:"final_quota"`
	CreatedAt     int64   `json:"created_at"`
	DecisionID    *string `json:"request_id,omitempty"`
	OperatorID    int     `json:"operator_id,omitempty"`
	EvidenceRef   string  `json:"evidence_ref,omitempty"`
	DecisionAt    int64   `json:"decision_at,omitempty"`
}

func ListSharedReviews(ctx context.Context, exact, after string) ([]SharedReviewView, error) {
	if exact != "" && (!sharedReviewID.MatchString(exact) || after != "") ||
		after != "" && !sharedReviewID.MatchString(after) {
		return nil, ErrTaskReviewInvalid
	}
	rows := make([]SharedReviewView, 0)
	q := DB.WithContext(ctx).Model(&ReviewSharedCharge{}).Where("task_row_id = 0")
	if exact != "" {
		q = q.Where("charge_id = ? AND (status = ? OR decision_id IS NOT NULL)", exact, "reserved")
	} else {
		q = q.Where("status = ? AND charge_id > ?", "reserved", after)
	}
	err := q.Order("charge_id ASC").Limit(50).Find(&rows).Error
	return rows, err
}

// A silent stream can be a live stream. Never infer abandonment from elapsed
// time. Only a drained, superseded generation with NO decision and NO task
// may be reconciled. A recorded intent can only be replayed by recovery.
func ResolveSharedReview(ctx context.Context, actor AuthSessionIdentity, id, decision, requestID, evidence, debit string, expected int) (bool, error) {
	if !sharedReviewID.MatchString(id) || !reviewDecisionPattern.MatchString(requestID) ||
		!reviewEvidencePattern.MatchString(evidence) || expected < 0 || expected > common.MaxQuota ||
		(decision != "release" && decision != "settle") || (decision == "release" && debit != "") ||
		(decision == "settle" && (expected == 0 || !reviewEvidencePattern.MatchString(debit) ||
			debit == evidence || debit == id || debit == requestID)) {
		return false, ErrTaskReviewInvalid
	}
	var row ReviewSharedCharge
	var claim *string
	action, final := "refund", 0
	if decision == "settle" {
		sum := sha256.Sum256([]byte(debit))
		h := hex.EncodeToString(sum[:])
		claim = &h
		action, final = "settle", expected
	}
	replay := false
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("charge_id = ? AND task_row_id = 0", id).Take(&row).Error; err != nil {
			return err
		}
		if err := authorizeReviewTx(tx, actor); err != nil {
			return err
		}
		if row.ChargeID != id || row.HeldQuota != expected {
			return ErrTaskReviewConflict
		}
		if row.DecisionID != nil {
			if *row.DecisionID != requestID || row.OperatorID != actor.UserID || row.EvidenceRef != evidence ||
				row.FinalAction != action || row.FinalQuota != final || (row.DebitClaim == nil) != (claim == nil) ||
				(claim != nil && *row.DebitClaim != *claim) {
				return ErrTaskReviewConflict
			}
			replay = true
			return nil
		}
		if reviewScope == nil || row.Generation <= 0 || row.Generation >= reviewScope.policy.Generation ||
			row.Status != "reserved" || row.FinalAction != "" {
			return ErrTaskReviewConflict
		}
		enrolled, err := ReviewTokenQuotaTx(tx, row.TokenID)
		if err != nil {
			return err
		}
		if !enrolled {
			return ErrTaskReviewConflict
		}
		res := tx.Model(&ReviewSharedCharge{}).
			Where("charge_id = ? AND status = ? AND final_action = ? AND decision_id IS NULL AND task_row_id = 0", id, "reserved", "").
			Updates(map[string]any{"operator_id": actor.UserID, "decision_id": requestID, "decision_at": time.Now().Unix(),
				"evidence_ref": evidence, "debit_claim": claim})
		if err := reviewChanged(res, ErrTaskReviewConflict); err != nil {
			return err
		}
		row.FinalAction, row.FinalQuota = action, final
		return row.finishTx(tx)
	})
	if err != nil {
		if AgentUniqueConstraint(err) || err == gorm.ErrDuplicatedKey || err == errSharedConflict {
			return false, ErrTaskReviewConflict
		}
		return false, err
	}
	if !replay {
		_ = invalidateUserCache(row.UserID)
	}
	return replay, nil
}
