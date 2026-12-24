package controller

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var (
	taskSubmitReviewID       = regexp.MustCompile(`^task_[A-Za-z0-9]{32}$`)
	taskSubmitReviewRequest  = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	taskSubmitReviewEvidence = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{5,63}$`)
)

func taskSubmitReviewOperator(c *gin.Context) (model.AuthSessionIdentity, bool) {
	actor, ok := middleware.GetSessionAuthIdentity(c)
	_, pat := model.ParseAccessTokenSessionID(actor.SessionID)
	return actor, ok && !pat && !c.GetBool("use_access_token") && actor.UserID == c.GetInt("id") &&
		actor.SiteID == 0 && middleware.GetRequestSiteID(c) == 0 && c.GetInt("role") == common.RoleRootUser
}

func writeTaskSubmitReviewError(c *gin.Context, err error) {
	status, code, message := http.StatusInternalServerError, "TASK_REVIEW_ERROR", "Unable to confirm the review state. Check the review before retrying."
	switch {
	case errors.Is(err, model.ErrTaskReviewInvalid):
		status, code, message = http.StatusBadRequest, "TASK_REVIEW_INVALID", "Invalid review request"
	case errors.Is(err, model.ErrTaskReviewForbidden), errors.Is(err, model.ErrUserSessionInactive):
		status, code, message = http.StatusForbidden, "TASK_REVIEW_FORBIDDEN", "A platform operator session is required"
	case errors.Is(err, gorm.ErrRecordNotFound):
		status, code, message = http.StatusNotFound, "TASK_REVIEW_NOT_FOUND", "Review not found"
	case errors.Is(err, model.ErrTaskReviewClaim):
		status, code, message = http.StatusConflict, "TASK_REVIEW_CLAIMED", "The upstream task or debit already belongs to another receipt"
	case errors.Is(err, model.ErrTaskReviewConflict):
		status, code, message = http.StatusConflict, "TASK_REVIEW_CONFLICT", "Review state, amount or request ID conflicts with the stored record"
	}
	// RootAuth audits unsuccessful writes. Reads require an explicit event.
	if c.Request.Method == http.MethodGet {
		info := &model.AuditRequestInfo{Method: http.MethodGet, Route: c.FullPath(), Path: c.FullPath(), Status: status, Success: false}
		event := "task.submit_review.list"
		if c.FullPath() == "/api/task/submit-reviews/shared" {
			event = "task.shared_review.list"
		}
		model.RecordOperationAuditLog(c.GetInt("id"), c.GetInt("role"), message, c.ClientIP(),
			event, map[string]any{"code": code}, auditOperatorInfo(c), info, c)
	}
	c.JSON(status, gin.H{"success": false, "code": code, "message": message})
}

func ListTaskSubmitReviews(c *gin.Context) {
	if _, ok := taskSubmitReviewOperator(c); !ok {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewForbidden)
		return
	}
	if c.Request.ContentLength != 0 || len(c.Request.URL.RawQuery) > 512 {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	query, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	for key, values := range query {
		if len(values) != 1 || values[0] == "" || (key != "after" && key != "limit" && key != "status" && key != "review_id") {
			writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
			return
		}
	}
	var after int64
	if raw := query.Get("after"); raw != "" {
		after, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || after < 0 || strconv.FormatInt(after, 10) != raw {
			writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
			return
		}
	}
	limit := 50
	if raw := query.Get("limit"); raw != "" {
		limit, err = strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > 100 || strconv.Itoa(limit) != raw {
			writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
			return
		}
	}
	reviewID := query.Get("review_id")
	if reviewID != "" && !taskSubmitReviewID.MatchString(reviewID) {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	status := query.Get("status")
	switch status {
	case "":
		// An exact lookup must also find the durable outcome after a lost reply.
		if reviewID == "" {
			status = "pending"
		}
	case "reserved", "dispatching", "pending", "not_sent", "accepted", "completed", "failed", "settled", "released", "usage_due":
	default:
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	items, err := model.ListTaskSubmitReviews(c.Request.Context(), after, limit, status, reviewID)
	if err != nil {
		writeTaskSubmitReviewError(c, err)
		return
	}
	if items == nil {
		items = []model.TaskSubmitReview{}
	}
	data := gin.H{"items": items}
	if len(items) == limit {
		data["next_after"] = strconv.FormatInt(items[len(items)-1].ID, 10)
	}
	recordManageAudit(c, "task.submit_review.list", map[string]any{
		"review_id": reviewID, "status": status, "after": after, "count": len(items),
	})
	common.ApiSuccess(c, data)
}

func ListSharedReviews(c *gin.Context) {
	if _, ok := taskSubmitReviewOperator(c); !ok {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewForbidden)
		return
	}
	q, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || len(c.Request.URL.RawQuery) > 256 || c.Request.ContentLength != 0 {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	for name, values := range q {
		if (name != "charge_id" && name != "after") || len(values) != 1 || values[0] == "" {
			writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
			return
		}
	}
	rows, err := model.ListSharedReviews(c.Request.Context(), q.Get("charge_id"), q.Get("after"))
	if err != nil {
		writeTaskSubmitReviewError(c, err)
		return
	}
	data := gin.H{"items": rows}
	if len(rows) == 50 {
		data["next_after"] = rows[len(rows)-1].ChargeID
	}
	recordManageAudit(c, "task.shared_review.list", map[string]any{"charge_id": q.Get("charge_id"), "count": len(rows)})
	common.ApiSuccess(c, data)
}

func ResolveTaskSubmitReview(c *gin.Context) { resolveReview(c, false) }
func ResolveSharedReview(c *gin.Context)     { resolveReview(c, true) }

func resolveReview(c *gin.Context, shared bool) {
	actor, ok := taskSubmitReviewOperator(c)
	if !ok {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewForbidden)
		return
	}
	if site := c.GetHeader("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewForbidden)
		return
	}
	mediaType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil || mediaType != "application/json" || len(c.Request.Header.Values("Content-Type")) != 1 || c.Request.URL.RawQuery != "" {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 2048))
	if err != nil {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	// Parse exact field names. A client may confirm the whole held quota only.
	fields, err := common.UnmarshalJSONObjectStrict(body)
	var reviewID, decision, requestID, evidenceRef, chargeRef, providerID string
	var expectedQuota int
	idField := "review_id"
	if shared {
		idField = "charge_id"
	}
	if err != nil ||
		common.Unmarshal(fields[idField], &reviewID) != nil || (!shared && !taskSubmitReviewID.MatchString(reviewID)) ||
		common.Unmarshal(fields["decision"], &decision) != nil || (decision != "settle" && decision != "release" && decision != "repair_usage") ||
		common.Unmarshal(fields["request_id"], &requestID) != nil || !taskSubmitReviewRequest.MatchString(requestID) ||
		common.Unmarshal(fields["evidence_ref"], &evidenceRef) != nil || !taskSubmitReviewEvidence.MatchString(evidenceRef) ||
		common.Unmarshal(fields["expected_quota"], &expectedQuota) != nil || string(fields["expected_quota"]) != strconv.Itoa(expectedQuota) ||
		expectedQuota < 0 || (!shared && expectedQuota == 0) || expectedQuota > common.MaxQuota {
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	for name, field := range fields {
		switch name {
		case idField, "decision", "request_id", "evidence_ref", "expected_quota":
			continue
		case "charge_ref":
			if decision == "settle" && common.Unmarshal(field, &chargeRef) == nil && taskSubmitReviewEvidence.MatchString(chargeRef) {
				continue
			}
		case "provider_id":
			if !shared && decision == "settle" && common.Unmarshal(field, &providerID) == nil && providerID != "" {
				continue
			}
		}
		writeTaskSubmitReviewError(c, model.ErrTaskReviewInvalid)
		return
	}
	if shared {
		replayed, err := model.ResolveSharedReview(c.Request.Context(), actor, reviewID, decision, requestID, evidenceRef, chargeRef, expectedQuota)
		if err != nil {
			writeTaskSubmitReviewError(c, err)
			return
		}
		recordManageAudit(c, "task.shared_review.resolve", map[string]any{
			"charge_id": reviewID, "quota": expectedQuota, "replayed": replayed, "decision": decision,
		})
		common.ApiSuccess(c, gin.H{"charge_id": reviewID, "decision": decision, "replayed": replayed})
		return
	}
	review, replayed, err := model.ResolveTaskSubmitReview(c.Request.Context(), actor, reviewID, decision, requestID, evidenceRef, expectedQuota, chargeRef, providerID)
	if err != nil {
		writeTaskSubmitReviewError(c, err)
		return
	}
	recordManageAuditFor(c, review.UserID, "task.submit_review.resolve", map[string]any{
		"review_id": review.ReviewID, "channel_id": review.ChannelID, "status": review.Status,
		"quota": review.Quota, "replayed": replayed, "decision": decision,
	})
	common.ApiSuccess(c, gin.H{"review": review, "replayed": replayed})
}
