package model

import (
	"context"

	"gorm.io/gorm"
)

// ReadTaskSubmitOutcome observes a previously reserved request after a lost
// commit acknowledgement or an open-digest match. Keep the same lock order
// as polling and manual resolution so a concurrent transition cannot splice
// a new task state onto an older receipt. Never call the provider or re-bill.
func ReadTaskSubmitOutcome(ctx context.Context, expected *TaskSubmitReview) (string, *Task, error) {
	if expected == nil || expected.ID <= 0 || !reviewIDPattern.MatchString(expected.ReviewID) ||
		expected.UserID <= 0 || expected.TokenID <= 0 || expected.ChannelID <= 0 || expected.Quota <= 0 ||
		expected.PluginKey != "vstecs-wan3" || expected.SourceRequest == "" {
		return "", nil, ErrTaskReviewInvalid
	}
	var r TaskSubmitReview
	var task *Task
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("id = ? AND review_id = ? AND user_id = ? AND token_id = ? AND site_id = ?",
			expected.ID, expected.ReviewID, expected.UserID, expected.TokenID, expected.SiteID).Take(&r).Error; err != nil {
			return err
		}
		if r.ReviewID != expected.ReviewID || r.SourceRequest != expected.SourceRequest ||
			r.ChannelID != expected.ChannelID || r.PluginKey != expected.PluginKey || r.PluginVersion != expected.PluginVersion ||
			r.ModelName != expected.ModelName || r.Quota != expected.Quota || r.TokenUnlimited != expected.TokenUnlimited ||
			(expected.TaskRowID != 0 && r.TaskRowID != expected.TaskRowID) ||
			(expected.ProviderID != "" && r.ProviderID != expected.ProviderID) {
			return ErrTaskReviewConflict
		}
		switch r.Status {
		case "reserved", "dispatching", "pending":
			return nil
		case "not_sent":
			if r.TaskRowID != 0 || r.ProviderID != "" || r.HTTPStatus != 0 || r.Reason != "not_sent" {
				return ErrTaskReviewConflict
			}
			return nil
		case "settled", "released":
			if r.DecisionID == nil {
				return ErrTaskReviewConflict
			}
			if r.TaskRowID == 0 {
				return nil
			}
		case "accepted", "completed", "failed":
		default:
			return ErrTaskReviewConflict
		}
		quota := r.Quota
		if r.Status == "failed" || r.Status == "released" {
			quota = 0
		}
		t, err := lockBoundReviewTask(tx, &r, quota)
		if err != nil {
			return err
		}
		execution := t.PrivateData.Execution
		if execution == nil || execution.RequestPath != "/v1/videos" ||
			(execution.RequestID != "" && execution.RequestID != r.SourceRequest) ||
			execution.TaskPlugin == nil || execution.TaskPlugin.Key != r.PluginKey ||
			execution.TaskPlugin.Version != r.PluginVersion || !t.ResultRetrievable() {
			return ErrTaskReviewConflict
		}
		switch t.Status {
		case TaskStatusNotStart, TaskStatusSubmitted, TaskStatusQueued, TaskStatusInProgress:
			if r.Status != "accepted" {
				return ErrTaskReviewConflict
			}
		case TaskStatusSuccess:
			if r.Status != "completed" || t.PrivateData.ResultURL == "" {
				return ErrTaskReviewConflict
			}
		case TaskStatusFailure:
			if r.Status != "failed" {
				return ErrTaskReviewConflict
			}
		case TaskStatusReleased:
			if r.Status != "released" {
				return ErrTaskReviewConflict
			}
		case TaskStatusSettled:
			if r.Status != "settled" {
				return ErrTaskReviewConflict
			}
		default:
			return ErrTaskReviewConflict
		}
		task = t
		return nil
	})
	if err != nil {
		return "", nil, err
	}
	return r.Status, task, nil
}
