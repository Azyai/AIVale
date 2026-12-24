package controller

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

func finishGuardedSubmission(c *gin.Context, g *service.TaskSubmitGuard, task *model.Task) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 10*time.Second)
	defer cancel()
	if g.Rejection {
		// Persist the release restriction independently. A failed financial
		// transaction must leave an actionable, release-only receipt.
		if err := model.MarkTaskSubmitPending(ctx, &g.Receipt); err != nil {
			return err
		}
		g.Receipt.ReleaseOnly = true
	}
	return model.FinishTaskSubmitReview(ctx, &g.Receipt, task, g.Rejection)
}

func guardedSubmitError(status int, code, message string) *dto.TaskError {
	failure := service.TaskErrorWrapperLocal(errors.New(message), code, status)
	failure.NoRetry = true
	return failure
}

func pendingTaskSubmission(c *gin.Context, g *service.TaskSubmitGuard) *dto.TaskError {
	if !g.Existing && !g.Receipt.ReleaseOnly {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 10*time.Second)
		defer cancel()
		if err := model.MarkTaskSubmitPending(ctx, &g.Receipt); err != nil && !errors.Is(err, model.ErrTaskReviewConflict) {
			// A failed COMMIT acknowledgement can also mean that the task
			// is already durable. Never issue a credit or another POST here.
			common.SysError("task submission needs receipt lookup: " + g.Receipt.ReviewID)
		}
	}
	return guardedSubmitError(http.StatusAccepted, "task_submission_pending_review",
		"Submission pending review. Do not resubmit. Contact the operator with reference "+g.Receipt.ReviewID)
}

// A commit error or a duplicate POST is not evidence that a review is
// pending. Recover the persisted state without replaying billing or hooks.
func respondGuardedSubmission(c *gin.Context, g *service.TaskSubmitGuard, pending *dto.TaskError) {
	c.Header("Cache-Control", "no-store")
	r := &g.Receipt
	if r.UserID != c.GetInt("id") || r.TokenID != c.GetInt("token_id") || r.SiteID != c.GetInt("site_id") {
		c.JSON(http.StatusForbidden, gin.H{"code": "task_review_forbidden", "retryable": false})
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 3*time.Second)
	defer cancel()
	status, task, err := model.ReadTaskSubmitOutcome(ctx, r)
	if err != nil {
		common.SysError("unable to confirm video submission state: " + r.ReviewID)
	} else {
		switch status {
		case "accepted", "completed", "failed":
			c.JSON(http.StatusOK, task.ToOpenAIVideo())
			return
		case "not_sent":
			c.JSON(http.StatusBadRequest, gin.H{
				"code": "task_not_dispatched", "status": status, "review_id": r.ReviewID, "retryable": false,
				"message": "No submission sent. Reservation released.",
			})
			return
		case "settled", "released":
			// A manual financial decision never confirms video delivery.
			c.JSON(http.StatusConflict, gin.H{
				"code": "task_review_" + status, "status": status, "review_id": r.ReviewID, "retryable": false,
				"message": "Reservation " + status + ". Video delivery unconfirmed. Do not resubmit. Reference " + r.ReviewID,
			})
			return
		}
	}
	c.JSON(http.StatusAccepted, gin.H{
		"status": "pending_review", "review_id": r.ReviewID, "retryable": false,
		"code": pending.Code, "message": pending.Message,
	})
}

func interruptedTaskSubmission(c *gin.Context, g *service.TaskSubmitGuard) *dto.TaskError {
	if g.Existing {
		return pendingTaskSubmission(c, g)
	}
	if !g.Reserved {
		switch {
		case errors.Is(g.ReserveErr, model.ErrTaskReviewFunds):
			return guardedSubmitError(http.StatusForbidden, "task_reservation_denied", "Wallet or token reservation denied. No submission sent.")
		case errors.Is(g.ReserveErr, model.ErrTaskReviewScope):
			return guardedSubmitError(http.StatusForbidden, "task_review_key_not_enrolled", "The selected personal Key is not enrolled for this model. No submission sent.")
		case g.ReserveErr != nil:
			// SQL failure can include a lost commit acknowledgement.
			return guardedSubmitError(http.StatusConflict, "task_reservation_unconfirmed",
				"No submission sent. Check the reservation before retrying. Reference "+g.Receipt.ReviewID)
		default:
			return guardedSubmitError(http.StatusBadRequest, "task_not_dispatched", "The task could not be prepared. No submission sent.")
		}
	}
	if !g.Rejection || g.Receipt.Reason != "not_sent" {
		return pendingTaskSubmission(c, g)
	}
	if err := finishGuardedSubmission(c, g, nil); err != nil {
		return pendingTaskSubmission(c, g)
	}
	return guardedSubmitError(http.StatusBadRequest, "task_not_dispatched", "No submission sent. Reservation released.")
}
