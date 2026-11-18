package agentworkflow

import (
	"context"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type BusinessRunQuery struct {
	Page          int
	PageSize      int
	ReviewPending bool
}

type BusinessRunSummary struct {
	RunSummary
	WorkspaceID    string `json:"workspace_id"`
	AwaitingReview bool   `json:"awaiting_review"`
	DeadlineAt     int64  `json:"deadline_at"`
}

// BusinessRuns is an owner-scoped projection. Pending review is derived from
// persisted node state, never from a client's truncated history or JSON SQL
// extensions. Batches bound memory while preserving complete counts on all DBs.
func BusinessRuns(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID int64, query BusinessRunQuery) (agenttypes.Page[BusinessRunSummary], error) {
	page := agenttypes.Page[BusinessRunSummary]{Items: []BusinessRunSummary{}, Page: int64(query.Page), PageSize: query.PageSize}
	if query.Page < 1 || query.Page > 1000000 || query.PageSize < 1 || query.PageSize > 100 {
		return page, agenttypes.NewInvalidArgument("query", "Invalid pagination")
	}
	access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.RunRead)
	if err != nil {
		return page, err
	}
	base := db.WithContext(ctx).Model(&model.AgentWorkflowRun{}).Where("workspace_id = ? AND team_id = ? AND created_by = ?", workspaceID, access.Scope.TeamID, identity.UserID)
	now := time.Now().UnixMilli()
	offset := int64((query.Page - 1) * query.PageSize)
	var selected []model.AgentWorkflowRun
	if !query.ReviewPending {
		if err := base.Session(&gorm.Session{}).Count(&page.Total).Error; err != nil {
			return page, model.AgentWorkflowError(err)
		}
		if err := base.Session(&gorm.Session{}).Order("id DESC").Offset(int(offset)).Limit(query.PageSize).Find(&selected).Error; err != nil {
			return page, model.AgentWorkflowError(err)
		}
	} else {
		base = base.Where("status = ? AND deadline_at > ?", "running", now)
		var cursor int64
		for {
			batch := base.Session(&gorm.Session{}).Select("id", "workflow_id", "status", "created_at", "deadline_at", "state_json")
			if cursor > 0 {
				batch = batch.Where("id < ?", cursor)
			}
			var rows []model.AgentWorkflowRun
			if err := batch.Order("id DESC").Limit(100).Find(&rows).Error; err != nil {
				return page, model.AgentWorkflowError(err)
			}
			for _, row := range rows {
				pending, err := businessReviewPending(row, now)
				if err != nil {
					return page, model.AgentWorkflowError(err)
				}
				if !pending {
					continue
				}
				if page.Total >= offset && len(selected) < query.PageSize {
					selected = append(selected, row)
				}
				page.Total++
			}
			if len(rows) < 100 {
				break
			}
			cursor = rows[len(rows)-1].ID
		}
	}
	for _, row := range selected {
		pending, err := businessReviewPending(row, now)
		if err != nil {
			return page, model.AgentWorkflowError(err)
		}
		page.Items = append(page.Items, BusinessRunSummary{RunSummary: RunSummary{ID: strconv.FormatInt(row.ID, 10), WorkflowID: strconv.FormatInt(row.WorkflowID, 10), Status: row.Status, CreatedAt: row.CreatedAt}, WorkspaceID: strconv.FormatInt(workspaceID, 10), AwaitingReview: pending, DeadlineAt: row.DeadlineAt})
	}
	if _, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.RunRead); err != nil {
		return agenttypes.Page[BusinessRunSummary]{}, err
	}
	return page, nil
}

func businessReviewPending(run model.AgentWorkflowRun, now int64) (bool, error) {
	if run.Status != "running" || run.DeadlineAt <= now {
		return false, nil
	}
	states, err := run.States()
	if err != nil {
		return false, err
	}
	for _, state := range states {
		if state.Status == "waiting_review" && state.ReviewHash != "" && state.Decision == "" {
			return true, nil
		}
	}
	return false, nil
}
