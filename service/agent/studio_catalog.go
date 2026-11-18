package agent

import (
	"context"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type StudioCatalogQuery struct {
	Page        int
	PageSize    int
	Kind        string
	WorkspaceID int64
	Search      string
}
type StudioWorkspace struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Personal bool   `json:"personal"`
	Status   string `json:"status"`
}
type StudioWorkflow struct {
	ID                 string  `json:"id"`
	WorkspaceID        string  `json:"workspace_id"`
	WorkspaceName      string  `json:"workspace_name"`
	Personal           bool    `json:"personal"`
	Name               string  `json:"name"`
	Description        string  `json:"description"`
	Revision           int64   `json:"revision"`
	PublishedVersionID *string `json:"published_version_id"`
	UpdatedAt          int64   `json:"updated_at"`
}

func (q StudioCatalogQuery) valid() bool {
	return q.Page > 0 && q.Page <= 1000000 && q.PageSize > 0 && q.PageSize <= 100 && q.WorkspaceID >= 0 &&
		(q.Kind == "" || q.Kind == "personal" || q.Kind == "team") && utf8.ValidString(q.Search) && utf8.RuneCountInString(q.Search) <= 128 && !strings.ContainsRune(q.Search, 0)
}
func studioCatalogSession(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity) error {
	if err := validateWorkspaceSessionInput(ctx, db, identity); err != nil {
		return err
	}
	live, err := model.AgentWorkspaceSessionActive(db.WithContext(ctx), identity)
	if err != nil {
		return agenttypes.NewError(agenttypes.InternalError, err)
	}
	if !live {
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	return nil
}
func ListStudioWorkspaces(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, q StudioCatalogQuery) (agenttypes.Page[StudioWorkspace], error) {
	result := agenttypes.Page[StudioWorkspace]{Items: []StudioWorkspace{}, Page: int64(q.Page), PageSize: q.PageSize}
	if !q.valid() {
		return result, agenttypes.NewInvalidArgument("query", "Invalid catalog filters")
	}
	if err := studioCatalogSession(ctx, db, identity); err != nil {
		return result, err
	}
	base := model.StudioVisibleWorkspaces(db.WithContext(ctx), identity, q.Kind)
	base = model.StudioLiteralSearch(base, "ag_workspaces.name", q.Search)
	if q.WorkspaceID > 0 {
		base = base.Where("ag_workspaces.id = ?", q.WorkspaceID)
	}
	if err := base.Session(&gorm.Session{}).Count(&result.Total).Error; err != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, err)
	}
	var rows []model.AgentWorkspace
	if err := base.Select("id", "name", "owner_user_id", "status").Order("id DESC").Offset((q.Page - 1) * q.PageSize).Limit(q.PageSize).Find(&rows).Error; err != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, err)
	}
	for _, row := range rows {
		result.Items = append(result.Items, StudioWorkspace{ID: strconv.FormatInt(row.ID, 10), Name: row.Name, Personal: row.OwnerUserID != nil, Status: row.Status})
	}
	if err := studioCatalogSession(ctx, db, identity); err != nil {
		return agenttypes.Page[StudioWorkspace]{}, err
	}
	return result, nil
}
func ListStudioWorkflows(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, q StudioCatalogQuery) (agenttypes.Page[StudioWorkflow], error) {
	result := agenttypes.Page[StudioWorkflow]{Items: []StudioWorkflow{}, Page: int64(q.Page), PageSize: q.PageSize}
	if !q.valid() {
		return result, agenttypes.NewInvalidArgument("query", "Invalid catalog filters")
	}
	if err := studioCatalogSession(ctx, db, identity); err != nil {
		return result, err
	}
	visible := model.StudioVisibleWorkspaces(db.WithContext(ctx), identity, q.Kind).Select("ag_workspaces.id")
	base := db.WithContext(ctx).Model(&model.AgentWorkflow{}).
		Joins("JOIN ag_workspaces ON ag_workspaces.id = ag_workflows.workspace_id AND ag_workspaces.team_id = ag_workflows.team_id").
		Where("ag_workflows.workspace_id IN (?)", visible)
	if q.WorkspaceID > 0 {
		base = base.Where("ag_workflows.workspace_id = ?", q.WorkspaceID)
	}
	base = model.StudioLiteralSearch(base, "ag_workflows.name", q.Search)
	if err := base.Session(&gorm.Session{}).Count(&result.Total).Error; err != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, err)
	}
	var rows []struct {
		model.AgentWorkflow
		WorkspaceName string
		OwnerUserID   *int64
	}
	if err := base.Select("ag_workflows.id, ag_workflows.workspace_id, ag_workflows.name, ag_workflows.description, ag_workflows.revision, ag_workflows.published_version_id, ag_workflows.updated_at, ag_workspaces.name AS workspace_name, ag_workspaces.owner_user_id").Order("ag_workflows.updated_at DESC, ag_workflows.id DESC").Offset((q.Page - 1) * q.PageSize).Limit(q.PageSize).Scan(&rows).Error; err != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, err)
	}
	for _, row := range rows {
		item := StudioWorkflow{ID: strconv.FormatInt(row.ID, 10), WorkspaceID: strconv.FormatInt(row.WorkspaceID, 10), WorkspaceName: row.WorkspaceName, Personal: row.OwnerUserID != nil, Name: row.Name, Description: row.Description, Revision: row.Revision, UpdatedAt: row.UpdatedAt}
		if row.PublishedVersionID != nil {
			value := strconv.FormatInt(*row.PublishedVersionID, 10)
			item.PublishedVersionID = &value
		}
		result.Items = append(result.Items, item)
	}
	if err := studioCatalogSession(ctx, db, identity); err != nil {
		return agenttypes.Page[StudioWorkflow]{}, err
	}
	return result, nil
}

type StudioMemberCandidate struct {
	UserID      string `json:"user_id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
}

func SearchWorkspaceMemberCandidates(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID int64, query string) ([]StudioMemberCandidate, error) {
	result := []StudioMemberCandidate{}
	if err := validateWorkspaceSessionInput(ctx, db, identity); err != nil {
		return nil, err
	}
	if workspaceID <= 0 || !utf8.ValidString(query) || utf8.RuneCountInString(query) > 128 || strings.ContainsRune(query, 0) {
		return nil, agenttypes.NewInvalidArgument("q", "Invalid username filter")
	}
	err := model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := requireWorkspaceMemberManager(facts); err != nil {
			return err
		}
		rows, err := model.SearchAgentWorkspaceCandidates(tx, facts, strings.TrimSpace(query))
		if err != nil {
			return err
		}
		result = []StudioMemberCandidate{}
		for _, row := range rows {
			result = append(result, StudioMemberCandidate{UserID: strconv.FormatInt(row.UserID, 10), Username: row.Username, DisplayName: row.DisplayName})
		}
		return nil
	})
	if err != nil {
		return nil, workspaceWriteError(err)
	}
	return result, nil
}
