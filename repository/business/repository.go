package business

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	app "github.com/QuantumNous/new-api/service/business/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

type Repository struct {
	db       *gorm.DB
	identity model.AuthSessionIdentity
}

func New(db *gorm.DB, identity model.AuthSessionIdentity) *Repository {
	return &Repository{db: db, identity: identity}
}

// workspaceRole consumes only current facts locked by the existing session/workspace transaction.
func workspaceRole(f *model.AgentWorkspaceWriteFacts, write bool) (string, error) {
	if f == nil || f.Workspace == nil || f.Workspace.ArchivedAt != nil {
		return "", agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	role := ""
	if f.PersonalOwner() {
		role = model.AgentWorkspaceRoleAdmin
	} else if f.TeamID > 0 && f.TeamOwnerUserID == f.UserID && f.TeamMemberRole == model.TeamRoleOwner {
		role = model.AgentWorkspaceRoleAdmin
	} else if f.TeamMemberRole == model.TeamRoleMember && f.Member != nil && f.Member.Status == model.AgentWorkspaceMemberStatusActive {
		role = f.Member.Role
	}
	if role != "admin" && role != "developer" && role != "operator" && role != "viewer" {
		return "", agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	if f.Workspace.Status != "active" && f.Workspace.Status != "suspended" {
		return "", agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	if write && (f.Workspace.Status != "active" || role == "viewer") {
		return "", agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return role, nil
}

func controlled(err error) error {
	if err == nil {
		return nil
	}
	var known *agenttypes.Error
	if errors.As(err, &known) {
		return err
	}
	if errors.Is(err, model.ErrUserSessionInactive) {
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	if model.AgentUniqueConstraint(err) {
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	return agenttypes.NewError(agenttypes.InternalError, err)
}
func scope(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts) *gorm.DB {
	return tx.Where("team_id = ? AND workspace_id = ?", f.TeamID, f.Workspace.ID)
}

func (r *Repository) List(ctx context.Context, workspaceID int64, filter app.Filter) (*app.List, error) {
	result := &app.List{Items: []app.Task{}, Page: filter.Page, PageSize: filter.PageSize}
	err := model.WithAgentWorkspaceWriteFacts(r.db.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard}), r.identity, workspaceID, func(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts) error {
		if _, err := workspaceRole(f, false); err != nil {
			return err
		}
		q := scope(tx.Model(&model.BusinessTask{}), f).Where("(status <> ? OR creator_user_id = ?)", "draft", f.UserID)
		if filter.Status != "" {
			q = q.Where("status = ?", filter.Status)
		}
		if filter.Kind != "" {
			q = q.Where("kind = ?", filter.Kind)
		}
		switch filter.Mine {
		case "created":
			q = q.Where("creator_user_id = ?", f.UserID)
		case "assigned":
			q = q.Where("assignee_user_id = ?", f.UserID)
		case "applied":
			q = q.Where("id IN (?)", scope(tx.Model(&model.BusinessTaskApplication{}), f).Select("task_id").Where("user_id = ? AND status IN ?", f.UserID, []string{"active", "selected"}))
		}
		if filter.Q != "" {
			switch tx.Dialector.Name() {
			case "mysql":
				q = q.Where("LOCATE(BINARY ?, BINARY title) > 0", filter.Q)
			case "postgres":
				q = q.Where("strpos(title, ?) > 0", filter.Q)
			default:
				q = q.Where("instr(title, ?) > 0", filter.Q)
			}
		}
		if err := q.Count(&result.Total).Error; err != nil {
			return err
		}
		return q.Order("created_at DESC, id DESC").Offset((filter.Page - 1) * filter.PageSize).Limit(filter.PageSize).Find(&result.Items).Error
	})
	return result, controlled(err)
}
func (r *Repository) Detail(ctx context.Context, workspaceID, taskID int64) (*app.Detail, error) {
	result := &app.Detail{Applications: []app.Application{}, Deliveries: []app.Delivery{}, Events: []app.Event{}}
	err := model.WithAgentWorkspaceWriteFacts(r.db.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard}), r.identity, workspaceID, func(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts) error {
		role, err := workspaceRole(f, false)
		if err != nil {
			return err
		}
		if err := scope(tx.Model(&model.BusinessTask{}), f).Where("id = ? AND (status <> ? OR creator_user_id = ?)", taskID, "draft", f.UserID).Take(&result.Task).Error; err != nil {
			return err
		}
		applications := scope(tx.Model(&model.BusinessTaskApplication{}), f).Where("task_id = ?", taskID)
		if result.Task.CreatorUserID != f.UserID {
			applications = applications.Where("user_id = ?", f.UserID)
		}
		if err := applications.Order("created_at ASC, id ASC").Limit(200).Find(&result.Applications).Error; err != nil {
			return err
		}
		if err := scope(tx.Model(&model.BusinessTaskDelivery{}), f).Where("task_id = ?", taskID).Order("version ASC").Limit(50).Find(&result.Deliveries).Error; err != nil {
			return err
		}
		if err := scope(tx.Model(&model.BusinessTaskEvent{}), f).Where("task_id = ?", taskID).Order("revision DESC").Limit(100).Find(&result.Events).Error; err != nil {
			return err
		}
		result.AllowedActions = app.AllowedActions(app.State{Task: result.Task, Applications: result.Applications, Deliveries: result.Deliveries, ActorID: f.UserID, Now: time.Now().UnixMilli(), Role: role, WorkspaceStatus: f.Workspace.Status, Personal: f.PersonalOwner()})
		return nil
	})
	return result, controlled(err)
}

func digest(value []byte) string { sum := sha256.Sum256(value); return hex.EncodeToString(sum[:]) }

// Write keeps live authorization, revision, append-only audit and replay receipt in one transaction.
func (r *Repository) Write(ctx context.Context, c app.Command, decide func(app.State, app.Command) (*app.Mutation, error)) (*app.Receipt, error) {
	if len(c.Key) < 16 || len(c.Key) > 128 {
		return nil, agenttypes.NewInvalidArgument("idempotency_key", "One idempotency key of 16 to 128 visible ASCII characters is required")
	}
	for _, character := range []byte(c.Key) {
		if character < 0x21 || character > 0x7e {
			return nil, agenttypes.NewInvalidArgument("idempotency_key", "Idempotency key must contain only visible ASCII characters")
		}
	}
	normalized := c
	normalized.Key = ""
	normalized.RequestID = ""
	encoded, err := common.Marshal(normalized)
	if err != nil {
		return nil, controlled(err)
	}
	requestHash := digest(encoded)
	keyHash := digest([]byte(c.Key))
	var result *app.Receipt
	err = model.WithAgentWorkspaceWriteFacts(r.db.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard}), r.identity, c.WorkspaceID, func(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts) error {
		role, err := workspaceRole(f, true)
		if err != nil {
			return err
		}
		scopeHash := digest([]byte(fmt.Sprintf("business:%d:%d:%d:%s", f.TeamID, f.Workspace.ID, f.UserID, c.Operation)))
		var receipt model.BusinessTaskReceipt
		err = scope(tx, f).Where("scope_hash = ? AND key_hash = ?", scopeHash, keyHash).Take(&receipt).Error
		if err == nil {
			if receipt.RequestHash != requestHash {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			var task model.BusinessTask
			if err := scope(tx, f).Where("id = ?", receipt.TaskID).Take(&task).Error; err != nil {
				return err
			}
			ownerOperation := c.Operation == "create" || c.Operation == "edit" || c.Operation == "publish" || c.Operation == "assign" || c.Operation == "reject" || c.Operation == "accept" || c.Operation == "cancel"
			if ownerOperation && task.CreatorUserID != f.UserID || (c.Operation == "start" || c.Operation == "deliver") && (task.AssigneeUserID == nil || *task.AssigneeUserID != f.UserID) {
				return agenttypes.NewError(agenttypes.PermissionDenied, nil)
			}
			result = &app.Receipt{}
			return common.UnmarshalJsonStr(receipt.ResponseJSON, result)
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		state := app.State{ActorID: f.UserID, Now: time.Now().UnixMilli(), Role: role, WorkspaceStatus: f.Workspace.Status, Personal: f.PersonalOwner(), Applications: []app.Application{}, Deliveries: []app.Delivery{}}
		if c.Operation != "create" {
			taskQuery := scope(tx.Model(&model.BusinessTask{}), f)
			if tx.Dialector.Name() != "sqlite" {
				taskQuery = taskQuery.Clauses(clause.Locking{Strength: "UPDATE"})
			}
			if err := taskQuery.Where("id = ? AND (status <> ? OR creator_user_id = ?)", c.TaskID, "draft", f.UserID).Take(&state.Task).Error; err != nil {
				return err
			}
			if err := scope(tx.Model(&model.BusinessTaskApplication{}), f).Where("task_id = ?", c.TaskID).Order("id ASC").Limit(201).Find(&state.Applications).Error; err != nil {
				return err
			}
			if err := scope(tx.Model(&model.BusinessTaskDelivery{}), f).Where("task_id = ?", c.TaskID).Order("version ASC").Limit(51).Find(&state.Deliveries).Error; err != nil {
				return err
			}
		}
		mutation, err := decide(state, c)
		if err != nil {
			return err
		}
		t := mutation.Task
		if c.Operation == "create" {
			row := model.BusinessTask{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, CreatorUserID: t.CreatorUserID, Kind: t.Kind, Title: t.Title, Description: t.Description, AcceptanceCriteria: t.AcceptanceCriteria, RewardNote: t.RewardNote, DeadlineAt: t.DeadlineAt, ApplicationDeadlineAt: t.ApplicationDeadlineAt, Status: t.Status, Revision: t.Revision, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt}
			if err := tx.Create(&row).Error; err != nil {
				return err
			}
			t.ID = row.ID
		} else {
			update := scope(tx.Model(&model.BusinessTask{}), f).Where("id = ? AND revision = ? AND status = ?", t.ID, c.ExpectedRevision, state.Task.Status).Updates(map[string]any{"title": t.Title, "description": t.Description, "acceptance_criteria": t.AcceptanceCriteria, "reward_note": t.RewardNote, "cancellation_reason": t.CancellationReason, "deadline_at": t.DeadlineAt, "application_deadline_at": t.ApplicationDeadlineAt, "status": t.Status, "revision": t.Revision, "updated_at": t.UpdatedAt, "assignee_user_id": t.AssigneeUserID})
			if update.Error != nil {
				return update.Error
			}
			if update.RowsAffected != 1 {
				return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
			}
		}
		result = &app.Receipt{TaskID: t.ID, Revision: t.Revision, Operation: c.Operation}
		if a := mutation.Application; a != nil {
			if mutation.SelectApplication {
				if err := candidateEligible(tx, f, a.UserID); err != nil {
					return err
				}
				if err := scope(tx.Model(&model.BusinessTaskApplication{}), f).Where("task_id = ? AND status = ? AND id <> ?", t.ID, "active", a.ID).Updates(map[string]any{"status": "not_selected", "updated_at": state.Now}).Error; err != nil {
					return err
				}
			}
			if a.ID == 0 {
				row := model.BusinessTaskApplication{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, TaskID: t.ID, UserID: a.UserID, Note: a.Note, Status: a.Status, CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt}
				if err := tx.Create(&row).Error; err != nil {
					return err
				}
				a.ID = row.ID
			} else {
				update := scope(tx.Model(&model.BusinessTaskApplication{}), f).Where("id = ? AND task_id = ?", a.ID, t.ID).Updates(map[string]any{"note": a.Note, "status": a.Status, "updated_at": a.UpdatedAt})
				if update.Error != nil {
					return update.Error
				}
				if update.RowsAffected != 1 {
					return gorm.ErrRecordNotFound
				}
			}
			result.ApplicationID = &a.ID
		}
		if d := mutation.Delivery; d != nil {
			if d.ID == 0 {
				if d.RunID != nil {
					if err := linkRun(tx, f, t.ID, *d.RunID, state.Now); err != nil {
						return err
					}
				}
				row := model.BusinessTaskDelivery{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, TaskID: t.ID, UserID: d.UserID, Version: d.Version, Content: d.Content, RunID: d.RunID, ReviewNote: d.ReviewNote, Status: d.Status, CreatedAt: d.CreatedAt, ReviewedAt: d.ReviewedAt}
				if err := tx.Create(&row).Error; err != nil {
					return err
				}
				d.ID = row.ID
			} else {
				update := scope(tx.Model(&model.BusinessTaskDelivery{}), f).Where("id = ? AND task_id = ? AND status = ?", d.ID, t.ID, "submitted").Updates(map[string]any{"status": d.Status, "review_note": d.ReviewNote, "reviewed_at": d.ReviewedAt})
				if update.Error != nil {
					return update.Error
				}
				if update.RowsAffected != 1 {
					return agenttypes.NewError(agenttypes.InvalidState, nil)
				}
			}
			result.DeliveryID = &d.ID
		}
		if c.Operation == "cancel" {
			if err := scope(tx.Model(&model.BusinessTaskApplication{}), f).Where("task_id = ? AND status = ?", t.ID, "active").Updates(map[string]any{"status": "not_selected", "updated_at": state.Now}).Error; err != nil {
				return err
			}
		}
		event := model.BusinessTaskEvent{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, TaskID: t.ID, ActorUserID: f.UserID, Operation: c.Operation, PreviousStatus: state.Task.Status, Status: t.Status, Revision: t.Revision, ReasonHash: digest([]byte(c.Reason)), RequestID: c.RequestID, CreatedAt: state.Now}
		if err := tx.Create(&event).Error; err != nil {
			return err
		}
		response, err := common.Marshal(result)
		if err != nil {
			return err
		}
		return tx.Create(&model.BusinessTaskReceipt{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, ActorUserID: f.UserID, ScopeHash: scopeHash, KeyHash: keyHash, RequestHash: requestHash, TaskID: t.ID, ResponseJSON: string(response), ExpiresAt: state.Now + int64(24*time.Hour/time.Millisecond), CreatedAt: state.Now}).Error
	})
	return result, controlled(err)
}

func candidateEligible(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts, userID int64) error {
	var user model.User
	current := tx
	if tx.Dialector.Name() != "sqlite" {
		current = current.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	if err := current.Session(&gorm.Session{}).Select("id", "role", "auth_version").Where("id = ? AND site_id = ? AND status = ? AND deleted_at IS NULL", userID, f.SiteID, common.UserStatusEnabled).Take(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
		}
		return err
	}
	if user.AuthVersion <= 0 || !common.IsValidateRole(user.Role) {
		return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	var membership model.TeamMember
	if err := current.Session(&gorm.Session{}).Select("id", "team_id", "user_id", "role").Where("team_id = ? AND user_id = ?", f.TeamID, userID).Take(&membership).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
		}
		return err
	}
	if userID == f.TeamOwnerUserID {
		if membership.Role != model.TeamRoleOwner {
			return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
		}
		return nil
	}
	if membership.Role != model.TeamRoleMember {
		return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	var member model.AgentWorkspaceMember
	if err := scope(current.Session(&gorm.Session{}).Select("id", "role", "status"), f).Where("user_id = ?", userID).Take(&member).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
		}
		return err
	}
	if member.Status != model.AgentWorkspaceMemberStatusActive || (member.Role != "admin" && member.Role != "developer" && member.Role != "operator") {
		return agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	return nil
}

func linkRun(tx *gorm.DB, f *model.AgentWorkspaceWriteFacts, taskID, runID, now int64) error {
	var run struct{ ID int64 }
	if err := scope(tx.Model(&model.AgentRun{}), f).Select("id").Where("id = ? AND created_by = ? AND status = ?", runID, f.UserID, model.AgentRunStatusSucceeded).Take(&run).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		return err
	}
	var link model.BusinessTaskRunLink
	err := tx.Where("run_id = ?", runID).Take(&link).Error
	if err == nil {
		if link.TeamID != f.TeamID || link.WorkspaceID != f.Workspace.ID || link.TaskID != taskID {
			return agenttypes.NewError(agenttypes.ResourceInUse, nil)
		}
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	return tx.Create(&model.BusinessTaskRunLink{TeamID: f.TeamID, WorkspaceID: f.Workspace.ID, TaskID: taskID, RunID: runID, CreatedAt: now}).Error
}
