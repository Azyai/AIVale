package model

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// A dispatch receipt is deliberately separate from Task. Until a verified
// reply arrives there is no provider task to poll, time out or refund.
// Nullable unique indexes let closed rows release the active request slot
// and allow any number of rows without a manual decision.
type TaskSubmitReview struct {
	ID             int64   `json:"id" gorm:"primaryKey;autoIncrement"`
	ReviewID       string  `json:"review_id" gorm:"size:64;uniqueIndex;not null"`
	OpenDigest     *string `json:"-" gorm:"size:64;uniqueIndex"`
	SourceRequest  string  `json:"source_request" gorm:"size:128;not null"`
	UserID         int     `json:"user_id" gorm:"index;not null"`
	SiteID         int     `json:"site_id" gorm:"not null"`
	TokenID        int     `json:"token_id" gorm:"index;not null"`
	TokenUnlimited bool    `json:"token_unlimited" gorm:"not null"`
	ChannelID      int     `json:"channel_id" gorm:"index;not null"`
	PluginKey      string  `json:"plugin_key" gorm:"size:30;not null"`
	PluginVersion  string  `json:"plugin_version" gorm:"size:64;not null"`
	ModelName      string  `json:"model" gorm:"size:191;not null"`
	GroupName      string  `json:"group" gorm:"size:64;not null"`
	GroupRatio     float64 `json:"group_ratio" gorm:"not null"`
	QuotaPerUnit   float64 `json:"quota_per_unit" gorm:"not null"`
	ExprHash       string  `json:"expr_hash" gorm:"size:128;not null"`
	Seconds        int     `json:"seconds" gorm:"not null"`
	Resolution     string  `json:"resolution" gorm:"size:16;not null"`
	Quota          int     `json:"quota" gorm:"not null"` // Immutable reservation, in quota units.
	Status         string  `json:"status" gorm:"size:16;index;not null"`
	Reason         string  `json:"reason" gorm:"size:48"` // Internal classification, never a response body.
	HTTPStatus     int     `json:"http_status"`
	ProviderID     string  `json:"provider_id,omitempty" gorm:"size:191"`
	ProviderClaim  *string `json:"-" gorm:"size:64;uniqueIndex"`
	ChargeClaim    *string `json:"-" gorm:"size:64;uniqueIndex"`
	TaskRowID      int64   `json:"task_row_id,omitempty" gorm:"not null;default:0"`
	// A definite rejection and a local persistence fault can coexist.
	ReleaseOnly    bool    `json:"release_only" gorm:"not null;default:false"`
	CreatedAt      int64   `json:"created_at"`
	ReviewAfter    int64   `json:"review_after"`
	ClosedAt       int64   `json:"closed_at"`
	ReviewerID     int     `json:"reviewer_id,omitempty"`
	DecisionID     *string `json:"request_id,omitempty" gorm:"size:36;uniqueIndex"`
	EvidenceRef    string  `json:"evidence_ref,omitempty" gorm:"size:64"`
	// Each missing projection is one -Quota adjustment or one +1 request
	// for an immediate failure. Repair never initiates a second transfer.
	UserUsageDue    bool    `json:"user_usage_due" gorm:"not null;default:false"`
	ChannelUsageDue bool    `json:"channel_usage_due" gorm:"not null;default:false"`
	RequestCountDue bool    `json:"request_count_due" gorm:"not null;default:false"`
	UsageRepairID   *string `json:"usage_repair_id,omitempty" gorm:"size:36;uniqueIndex"`
	UsageRepairedBy int     `json:"usage_repaired_by,omitempty"`
	UsageEvidence   string  `json:"usage_evidence,omitempty" gorm:"size:64"`
	UsageRepairedAt int64   `json:"usage_repaired_at,omitempty"`
}

var (
	ErrTaskReviewInvalid   = errors.New("invalid task review")
	ErrTaskReviewConflict  = errors.New("task review state conflict")
	ErrTaskReviewForbidden = errors.New("task review forbidden")
	ErrTaskReviewFunds     = errors.New("wallet or token reservation denied")
	ErrTaskReviewScope     = errors.New("personal token is not enrolled for Wan submission review")
	ErrTaskReviewClaim     = errors.New("upstream task or charge already claimed")
	reviewIDPattern        = regexp.MustCompile(`^task_[A-Za-z0-9]{32}$`)
	reviewDecisionPattern  = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	reviewEvidencePattern  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{5,63}$`)
	reviewProviderPattern  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._~-]{0,190}$`)
)

func reviewChanged(result *gorm.DB, conflict error) error {
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return conflict
	}
	return nil
}

// All three writes commit before the first network operation. No async
// BillingSession or queued token update owns this reservation.
func BeginTaskSubmitReview(ctx context.Context, r *TaskSubmitReview) error {
	if r == nil || !reviewIDPattern.MatchString(r.ReviewID) || r.OpenDigest == nil || len(*r.OpenDigest) != 64 ||
		r.ID != 0 || r.Quota <= 0 || r.Quota > common.MaxQuota || r.UserID <= 0 || r.TokenID <= 0 ||
		r.ChannelID <= 0 || r.SourceRequest == "" || r.DecisionID != nil {
		return ErrTaskReviewInvalid
	}
	if r.PluginKey != "vstecs-wan3" || r.PluginVersion != "1.0.2" {
		return ErrTaskReviewScope
	}
	r.Status, r.Reason = "reserved", "not_sent"
	r.CreatedAt = time.Now().Unix()
	r.ReviewAfter = r.CreatedAt + int64((10 * time.Minute) / time.Second)
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := requireReviewTokenTx(tx, r.TokenID); err != nil {
			return err
		}
		wallet := tx.Model(&User{}).Where("id = ? AND site_id = ? AND status = ? AND quota BETWEEN ? AND ?",
			r.UserID, r.SiteID, common.UserStatusEnabled, r.Quota, common.MaxWalletQuota)
		if err := reviewChanged(wallet.Update("quota", gorm.Expr("quota - ?", r.Quota)), ErrTaskReviewFunds); err != nil {
			return err
		}
		token := tx.Model(&Token{}).Where("id = ? AND user_id = ? AND team_id = 0 AND status = ? AND unlimited_quota = ?",
			r.TokenID, r.UserID, common.TokenStatusEnabled, r.TokenUnlimited).
			Where("(expired_time = -1 OR expired_time >= ?)", time.Now().Unix()).
			Where("used_quota BETWEEN 0 AND ? AND remain_quota BETWEEN ? AND ?",
				common.MaxWalletQuota-r.Quota, -common.MaxWalletQuota+r.Quota, common.MaxWalletQuota)
		if !r.TokenUnlimited {
			token = token.Where("remain_quota >= ?", r.Quota)
		}
		if err := reviewChanged(token.Updates(map[string]any{
			"remain_quota":  gorm.Expr("remain_quota - ?", r.Quota),
			"used_quota":    gorm.Expr("used_quota + ?", r.Quota),
			"accessed_time": time.Now().Unix(),
		}), ErrTaskReviewFunds); err != nil {
			return err
		}
		// Serialize enrollment of a new hold with single and bulk deletion.
		var ch Channel
		if err := lockForUpdate(tx).Select("id").Where("id = ? AND status = ?", r.ChannelID, common.ChannelStatusEnabled).
			Take(&ch).Error; err != nil {
			return err
		}
		return tx.Create(r).Error
	})
	if err == nil {
		_ = invalidateUserCache(r.UserID)
	}
	return err
}

// Only the owner of a newly reserved row may ever cross this boundary.
// A crashed request still in reserved can only be released, never settled.
func ArmTaskSubmission(ctx context.Context, r *TaskSubmitReview) error {
	if reviewScope == nil || !reviewScope.enabled {
		return ErrTaskReviewScope
	}
	policy := DB.Model(&ReviewTokenPolicy{}).Select("1").Where("id = 1 AND generation = ? AND config_hash = ?",
		reviewScope.policy.Generation, reviewScope.policy.ConfigHash)
	return reviewChanged(DB.WithContext(ctx).Model(&TaskSubmitReview{}).
		Where("EXISTS (?)", policy).
		Where("id = ? AND review_id = ? AND status = ? AND release_only = ? AND review_after > ?",
			r.ID, r.ReviewID, "reserved", false, time.Now().Unix()).
		Updates(map[string]any{"status": "dispatching", "reason": "dispatch_boundary"}), ErrTaskReviewConflict)
}

// Preserve a validated raw receipt before plugin code runs. This is only
// an observation, not acceptance, a claim, a delivery or an automatic refund.
func RecordTaskSubmitObservation(ctx context.Context, r *TaskSubmitReview, failed bool) error {
	if r == nil || r.ID <= 0 || r.HTTPStatus/100 != 2 || !reviewProviderPattern.MatchString(r.ProviderID) {
		return ErrTaskReviewInvalid
	}
	reason := "receipt_observed"
	if failed {
		reason = "raw_failure"
	}
	return reviewChanged(DB.WithContext(ctx).Model(&TaskSubmitReview{}).
		Where("id = ? AND review_id = ? AND status = ? AND reason = ?", r.ID, r.ReviewID, "dispatching", "dispatch_boundary").
		Updates(map[string]any{"provider_id": r.ProviderID, "http_status": r.HTTPStatus,
			"reason": reason, "release_only": failed}), ErrTaskReviewConflict)
}

// Used after an insert conflict or an indeterminate commit. Never start a
// second dispatch from an existing reservation.
func FindOpenTaskSubmitReview(ctx context.Context, r *TaskSubmitReview) (*TaskSubmitReview, error) {
	if r == nil || r.OpenDigest == nil {
		return nil, ErrTaskReviewInvalid
	}
	var existing TaskSubmitReview
	err := DB.WithContext(ctx).Where("open_digest = ? AND user_id = ? AND token_id = ? AND plugin_key = ?",
		*r.OpenDigest, r.UserID, r.TokenID, r.PluginKey).Take(&existing).Error
	return &existing, err
}

func MarkTaskSubmitPending(ctx context.Context, r *TaskSubmitReview) error {
	states := []string{"dispatching"}
	if r.Reason == "not_sent" {
		states = append(states, "reserved")
	}
	changes := map[string]any{
		"status": "pending", "reason": r.Reason, "http_status": r.HTTPStatus,
		"provider_id": r.ProviderID, "review_after": time.Now().Unix(),
	}
	if r.Reason == "not_sent" || r.Reason == "provider_failed" || r.Reason == "raw_failure" {
		changes["release_only"] = true
	}
	return reviewChanged(DB.WithContext(ctx).Model(&TaskSubmitReview{}).
		Where("id = ? AND review_id = ? AND status IN ?", r.ID, r.ReviewID, states).
		Where("(provider_id = ? OR provider_id = ? OR provider_id IS NULL)", "", r.ProviderID).
		Updates(changes), ErrTaskReviewConflict)
}

// The only credit path for uncertain submissions. Keep the original account
// and token identities, including a soft-deleted token's historical balance.
func releaseReviewTx(tx *gorm.DB, r *TaskSubmitReview) error {
	if r.Quota <= 0 || r.Quota > common.MaxQuota {
		return ErrTaskReviewInvalid
	}
	wallet := tx.Model(&User{}).Where("id = ? AND site_id = ? AND quota <= ?", r.UserID, r.SiteID, common.MaxWalletQuota-r.Quota)
	if err := reviewChanged(wallet.Update("quota", gorm.Expr("quota + ?", r.Quota)), ErrTaskReviewConflict); err != nil {
		return err
	}
	var original Token
	err := lockForUpdate(tx.Unscoped()).Select("id", "status", "expired_time", "remain_quota", "unlimited_quota", "deleted_at").
		Where("id = ? AND user_id = ?", r.TokenID, r.UserID).Take(&original).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrTaskReviewConflict
	}
	if err != nil {
		return err
	}
	enrolled, err := ReviewTokenQuotaTx(tx, r.TokenID)
	if err != nil {
		return err
	}
	if original.UnlimitedQuota != r.TokenUnlimited || !enrolled {
		return ErrTaskReviewConflict
	}
	updates := map[string]any{
		"remain_quota": gorm.Expr("remain_quota + ?", r.Quota),
		"used_quota":   gorm.Expr("used_quota - ?", r.Quota),
	}
	if !original.DeletedAt.Valid && !r.TokenUnlimited && original.Status == common.TokenStatusExhausted &&
		(original.ExpiredTime == -1 || original.ExpiredTime >= time.Now().Unix()) && original.RemainQuota > -r.Quota {
		updates["status"] = common.TokenStatusEnabled
	}
	token := tx.Unscoped().Model(&Token{}).Where("id = ? AND user_id = ? AND remain_quota <= ? AND used_quota >= ?",
		r.TokenID, r.UserID, common.MaxWalletQuota-r.Quota, r.Quota).
		Where("status = ? AND remain_quota = ? AND unlimited_quota = ?", original.Status, original.RemainQuota, r.TokenUnlimited)
	return reviewChanged(token.Updates(updates), ErrTaskReviewConflict)
}

func accountReviewUsageTx(tx *gorm.DB, r *TaskSubmitReview) error {
	user := tx.Model(&User{}).Where("id = ? AND site_id = ? AND used_quota <= ? AND request_count < ?",
		r.UserID, r.SiteID, common.MaxWalletQuota-r.Quota, common.MaxQuota)
	if err := reviewChanged(user.Updates(map[string]any{
		"used_quota": gorm.Expr("used_quota + ?", r.Quota), "request_count": gorm.Expr("request_count + 1"),
	}), ErrTaskReviewConflict); err != nil {
		return err
	}
	return reviewChanged(tx.Model(&Channel{}).Where("id = ? AND used_quota <= ?", r.ChannelID, common.MaxWalletQuota-r.Quota).
		Update("used_quota", gorm.Expr("used_quota + ?", r.Quota)), ErrTaskReviewConflict)
}

func reviewClaim(r *TaskSubmitReview, externalID string) string {
	sum := sha256.Sum256([]byte(r.PluginKey + "/" + strconv.Itoa(r.ChannelID) + "/" + externalID))
	return hex.EncodeToString(sum[:])
}

// The unique index arbitrates concurrent decisions. Also detect receipts
// closed on a previous schema before provider_claim was introduced.
func reviewProviderClaimTx(tx *gorm.DB, r *TaskSubmitReview, id string) (*string, error) {
	if !reviewProviderPattern.MatchString(id) || id == "0" || id == r.ReviewID ||
		strings.EqualFold(id, "null") || strings.EqualFold(id, "undefined") {
		return nil, ErrTaskReviewInvalid
	}
	digest := reviewClaim(r, id)
	if r.ProviderClaim != nil && *r.ProviderClaim != digest {
		return nil, ErrTaskReviewConflict
	}
	var count int64
	err := tx.Model(&TaskSubmitReview{}).Where("id <> ? AND plugin_key = ? AND channel_id = ?", r.ID, r.PluginKey, r.ChannelID).
		Where("(provider_claim = ? OR (provider_claim IS NULL AND provider_id = ? AND status IN ?))",
			digest, id, []string{"accepted", "completed", "settled", "failed"}).Count(&count).Error
	if err != nil {
		return nil, err
	}
	if count != 0 {
		return nil, ErrTaskReviewClaim
	}
	return &digest, nil
}

// Publish the real task and its billing ownership atomically.
// Only a confirmed cancellation before Client.Do may close without a task.
func FinishTaskSubmitReview(ctx context.Context, r *TaskSubmitReview, task *Task, rejected bool) error {
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var current TaskSubmitReview
		if err := lockForUpdate(tx).Where("id = ? AND review_id = ?", r.ID, r.ReviewID).Take(&current).Error; err != nil {
			return err
		}
		expected := "dispatching"
		if rejected {
			// The release-only fact was committed before this transaction.
			expected = "pending"
			if !current.ReleaseOnly || current.Reason != r.Reason {
				return ErrTaskReviewConflict
			}
		}
		if current.Status != expected || current.Quota != r.Quota || current.Quota <= 0 || current.TaskRowID != 0 ||
			current.ProviderID != r.ProviderID || (!rejected && (current.ReleaseOnly || current.Reason != "receipt_observed")) {
			return ErrTaskReviewConflict
		}
		status := "accepted"
		if rejected {
			status = "failed"
			if task == nil {
				if r.Reason != "not_sent" || r.ProviderID != "" || r.HTTPStatus != 0 {
					return ErrTaskReviewConflict
				}
				status = "not_sent"
			}
			if err := releaseReviewTx(tx, &current); err != nil {
				return err
			}
			if task != nil {
				// Count a confirmed upstream failure once, with zero net usage.
				user := tx.Model(&User{}).Where("id = ? AND site_id = ? AND request_count < ?",
					current.UserID, current.SiteID, common.MaxQuota)
				count := user.Update("request_count", gorm.Expr("request_count + 1"))
				if count.Error != nil {
					return count.Error
				}
				current.RequestCountDue = count.RowsAffected != 1
			}
		} else {
			if task == nil || task.Quota != current.Quota {
				return ErrTaskReviewConflict
			}
			if err := accountReviewUsageTx(tx, &current); err != nil {
				return err
			}
		}
		var taskRowID, closedAt int64
		var claim *string
		if task != nil {
			if task.TaskID != current.ReviewID || task.ChannelId != current.ChannelID || task.UserId != current.UserID ||
				task.PrivateData.TokenId != current.TokenID || string(task.Platform) != current.PluginKey ||
				task.PrivateData.BillingSource != "wallet" || task.Properties.OriginModelName != current.ModelName ||
				len(task.PrivateData.ReviewBinding) != 64 ||
				task.PrivateData.UpstreamTaskID != r.ProviderID || r.ProviderID == "" || r.ProviderID == current.ReviewID ||
				(task.Status == TaskStatusFailure) != rejected || (rejected && task.Quota != 0) {
				return ErrTaskReviewConflict
			}
			// Different prompts can still receive the same provider id. A
			// collision rolls the entire publication back for human review.
			var claimErr error
			claim, claimErr = reviewProviderClaimTx(tx, &current, r.ProviderID)
			if claimErr != nil {
				return claimErr
			}
			task.PrivateData.SubmitReviewID = current.ReviewID
			insert := tx
			if task.PrivateData.ResultDiscarded {
				insert = tx.Omit("data")
			}
			if err := insert.Create(task).Error; err != nil {
				return err
			}
			taskRowID = task.ID
			if task.Status == TaskStatusSuccess {
				status = "completed"
			}
		}
		if status != "accepted" {
			closedAt = time.Now().Unix()
			current.OpenDigest = nil
		}
		return reviewChanged(tx.Model(&TaskSubmitReview{}).Where("id = ? AND status = ?", current.ID, expected).
			Updates(map[string]any{
				"status": status, "open_digest": current.OpenDigest, "closed_at": closedAt, "task_row_id": taskRowID,
				"provider_claim": claim, "request_count_due": current.RequestCountDue,
				"http_status": r.HTTPStatus, "provider_id": r.ProviderID, "reason": r.Reason,
			}), ErrTaskReviewConflict)
	})
	if err == nil {
		_ = invalidateUserCache(r.UserID)
	}
	return err
}

func ListTaskSubmitReviews(ctx context.Context, after int64, limit int, status, reviewID string) ([]TaskSubmitReview, error) {
	if after < 0 || limit < 1 || limit > 100 {
		return nil, ErrTaskReviewInvalid
	}
	q := DB.WithContext(ctx).Where("id > ?", after)
	if reviewID != "" {
		if !reviewIDPattern.MatchString(reviewID) {
			return nil, ErrTaskReviewInvalid
		}
		q = q.Where("review_id = ?", reviewID)
	} else if status == "" {
		status = "pending"
	}
	switch status {
	case "usage_due":
		q = q.Where("(user_usage_due = ? OR channel_usage_due = ? OR request_count_due = ?)", true, true, true)
	case "pending":
		q = q.Where("(status = ? OR (status IN ? AND review_after <= ?))", "pending", []string{"reserved", "dispatching"}, time.Now().Unix())
	case "reserved", "dispatching", "not_sent", "accepted", "completed", "failed", "settled", "released":
		q = q.Where("status = ?", status)
	case "":
	default:
		return nil, ErrTaskReviewInvalid
	}
	var rows []TaskSubmitReview
	err := q.Order("id ASC").Limit(limit).Find(&rows).Error
	return rows, err
}

func authorizeReviewTx(tx *gorm.DB, actor AuthSessionIdentity) error {
	if actor.SiteID != 0 || actor.UserID <= 0 || actor.SessionID == "" ||
		strings.HasPrefix(actor.SessionID, AccessTokenSessionPrefix) || ValidateAuthSessionWithTx(tx, actor) != nil {
		return ErrTaskReviewForbidden
	}
	var operator User
	if err := lockForUpdate(tx).Select("id", "role").First(&operator, actor.UserID).Error; err != nil || operator.Role != common.RoleRootUser {
		return ErrTaskReviewForbidden
	}
	return nil
}

// Settle retains the original debit. There is no client-controlled amount,
// re-pricing, second charge or fabricated delivery. The row is the durable
// audit receipt even when the optional logging database is unavailable.
func ResolveTaskSubmitReview(ctx context.Context, actor AuthSessionIdentity, reviewID, decision, requestID, evidenceRef string, expectedQuota int, chargeRef, providerID string) (*TaskSubmitReview, bool, error) {
	if actor.SiteID != 0 || actor.UserID <= 0 || actor.SessionID == "" || strings.HasPrefix(actor.SessionID, AccessTokenSessionPrefix) {
		return nil, false, ErrTaskReviewForbidden
	}
	if !reviewIDPattern.MatchString(reviewID) || !reviewDecisionPattern.MatchString(requestID) ||
		!reviewEvidencePattern.MatchString(evidenceRef) || expectedQuota <= 0 || expectedQuota > common.MaxQuota ||
		(decision != "settle" && decision != "release" && decision != "repair_usage") ||
		(decision != "settle" && (chargeRef != "" || providerID != "")) ||
		(chargeRef != "" && !reviewEvidencePattern.MatchString(chargeRef)) {
		return nil, false, ErrTaskReviewInvalid
	}
	target := "settled"
	if decision == "release" {
		target = "released"
	}
	var r TaskSubmitReview
	replay := false
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Take the receipt before any user locks, as in FinishTaskSubmitReview.
		if err := lockForUpdate(tx).Where("review_id = ?", reviewID).Take(&r).Error; err != nil {
			return err
		}
		if err := authorizeReviewTx(tx, actor); err != nil {
			return err
		}
		if r.ReviewID != reviewID || r.Quota != expectedQuota {
			return ErrTaskReviewConflict
		}
		if decision == "repair_usage" {
			var err error
			replay, err = repairReviewUsageTx(tx, &r, actor.UserID, requestID, evidenceRef)
			return err
		}
		if providerID != "" && r.ProviderID != "" && r.ProviderID != providerID {
			return ErrTaskReviewConflict
		}
		if r.DecisionID != nil {
			if r.Status != target || r.ReviewerID != actor.UserID || *r.DecisionID != requestID || r.EvidenceRef != evidenceRef ||
				(providerID != "" && providerID != r.ProviderID) || (r.ChargeClaim == nil) != (chargeRef == "") ||
				(r.ChargeClaim != nil && *r.ChargeClaim != reviewClaim(&r, chargeRef)) {
				return ErrTaskReviewConflict
			}
			replay = true
			return nil
		}
		now := time.Now().Unix()
		stale := (r.Status == "dispatching" || r.Status == "reserved") && r.ReviewAfter <= now
		if r.Status != "pending" && !stale {
			return ErrTaskReviewConflict
		}
		if decision == "settle" && (r.ReleaseOnly || r.Status == "reserved" || r.Reason == "not_sent" || r.Reason == "provider_failed") {
			return ErrTaskReviewConflict
		}
		if decision == "settle" {
			// The ticket is not evidence of payment on its own. Require a
			// separately attested, stable upstream debit reference. Never fill
			// a missing provider task ID with that reference or the local ID.
			if chargeRef == "" || chargeRef == evidenceRef || chargeRef == reviewID || chargeRef == requestID {
				return ErrTaskReviewInvalid
			}
			if r.ProviderID == "" {
				r.ProviderID = providerID
			}
			if r.ProviderID != "" {
				claim, err := reviewProviderClaimTx(tx, &r, r.ProviderID)
				if err != nil {
					return err
				}
				r.ProviderClaim = claim
			}
			debit := reviewClaim(&r, chargeRef)
			var claimed int64
			if err := tx.Model(&TaskSubmitReview{}).Where("charge_claim = ?", debit).Count(&claimed).Error; err != nil {
				return err
			}
			if claimed != 0 {
				return ErrTaskReviewClaim
			}
			r.ChargeClaim = &debit
		}
		var used int64
		if err := tx.Model(&TaskSubmitReview{}).Where("decision_id = ?", requestID).Count(&used).Error; err != nil {
			return err
		}
		if used != 0 {
			return ErrTaskReviewConflict
		}
		if err := reviewChanged(tx.Model(&TaskSubmitReview{}).
			Where("id = ? AND status = ? AND decision_id IS NULL AND quota = ?", r.ID, r.Status, r.Quota).
			Updates(map[string]any{
				"status": target, "open_digest": nil, "closed_at": now,
				"provider_id": r.ProviderID, "provider_claim": r.ProviderClaim, "charge_claim": r.ChargeClaim,
				"reviewer_id": actor.UserID, "decision_id": requestID, "evidence_ref": evidenceRef,
			}), ErrTaskReviewConflict); err != nil {
			return err
		}
		r.Status, r.OpenDigest, r.ClosedAt = target, nil, now
		r.ReviewerID, r.DecisionID, r.EvidenceRef = actor.UserID, &requestID, evidenceRef
		if r.TaskRowID > 0 {
			return resolvePolledTaskTx(tx, &r, decision == "release", false)
		}
		if decision == "release" {
			return releaseReviewTx(tx, &r)
		}
		return accountReviewUsageTx(tx, &r)
	})
	if err != nil {
		if AgentUniqueConstraint(err) || errors.Is(err, gorm.ErrDuplicatedKey) {
			return nil, false, ErrTaskReviewConflict
		}
		return nil, false, err
	}
	if !replay {
		_ = invalidateUserCache(r.UserID)
		if r.TaskRowID > 0 && decision == "release" {
			logReviewedTaskRefund(&r)
		} else if r.TaskRowID == 0 && decision == "settle" {
			other := NewLogOther()
			other.SetPublic("review_id", r.ReviewID)
			RecordTaskBillingLog(RecordTaskBillingLogParams{
				UserId: r.UserID, TokenId: r.TokenID, LogType: LogTypeConsume, Quota: r.Quota, Other: other,
				ChannelId: r.ChannelID, ModelName: r.ModelName, Group: r.GroupName, Content: "Task submission manually settled",
			})
		}
	}
	return &r, replay, nil
}
