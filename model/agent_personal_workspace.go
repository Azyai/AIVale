package model

import (
	"errors"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

var ErrAgentPersonalWorkspaceRevision = errors.New("personal workspace revision changed")

// AgentPersonalWorkspace is bound to one account, independently of Team membership.
type AgentPersonalWorkspace struct {
	WorkspaceID *int64 `gorm:"type:bigint;uniqueIndex:ux_ag_personal_workspace_resource" json:"-"`
	OwnerUserID int64  `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Name        string `gorm:"size:512;not null" json:"-"`
	Description string `gorm:"type:text;not null" json:"-"`
	Revision    int64  `gorm:"not null" json:"-"`
	UpdatedAt   int64  `gorm:"not null;autoUpdateTime:false" json:"-"`
}

func (AgentPersonalWorkspace) TableName() string { return "ag_personal_workspaces" }

// ReadAgentPersonalWorkspace checks the account, session and owner in one query.
// A valid session with no row is distinct from an invalid session.
func ReadAgentPersonalWorkspace(db *gorm.DB, identity AuthSessionIdentity) (*AgentPersonalWorkspace, error) {
	var workspace AgentPersonalWorkspace
	err := agentWorkspaceSessionQuery(db, identity).
		Where("users.role IN ?", []int{common.RoleCommonUser, common.RoleAdminUser, common.RoleRootUser}).
		Joins("LEFT JOIN ag_personal_workspaces ON ag_personal_workspaces.owner_user_id = users.id").
		Select("COALESCE(ag_personal_workspaces.owner_user_id, 0) AS owner_user_id, ag_personal_workspaces.workspace_id, ag_personal_workspaces.name, ag_personal_workspaces.description, ag_personal_workspaces.revision, ag_personal_workspaces.updated_at").
		Take(&workspace).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrUserSessionInactive
	}
	if err != nil || workspace.OwnerUserID == 0 {
		return nil, err
	}
	return &workspace, nil
}

// SaveAgentPersonalWorkspace locks the current user and session before reading
// the owner's row. It serializes creation even when that row does not exist.
func SaveAgentPersonalWorkspace(db *gorm.DB, identity AuthSessionIdentity, name, description string, expectedRevision, maxRevision int64) (*AgentPersonalWorkspace, error) {
	var result AgentPersonalWorkspace
	err := withAgentWorkspaceWriteTransaction(db, identity, func(tx *gorm.DB) error {
		user, err := lockAgentWorkspaceWriteActor(tx, identity)
		if err != nil {
			return err
		}
		if user.Role < common.RoleCommonUser {
			return ErrUserSessionInactive
		}
		ownerID := int64(user.Id)
		var current AgentPersonalWorkspace
		err = lockForUpdate(tx).Where("owner_user_id = ?", ownerID).Take(&current).Error
		now := time.Now().UnixMilli()
		if errors.Is(err, gorm.ErrRecordNotFound) {
			if expectedRevision != 0 {
				return ErrAgentPersonalWorkspaceRevision
			}
			result = AgentPersonalWorkspace{OwnerUserID: ownerID, Name: name, Description: description, Revision: 1, UpdatedAt: now}
			if err := provisionAgentPersonalResource(tx, &result); err != nil {
				return err
			}
			return tx.Create(&result).Error
		}
		if err != nil {
			return err
		}
		if current.Revision <= 0 || current.Revision != expectedRevision || current.Revision >= maxRevision {
			return ErrAgentPersonalWorkspaceRevision
		}
		result = AgentPersonalWorkspace{OwnerUserID: ownerID, WorkspaceID: current.WorkspaceID, Name: name, Description: description, Revision: current.Revision + 1, UpdatedAt: max(now, current.UpdatedAt)}
		if err := provisionAgentPersonalResource(tx, &result); err != nil {
			return err
		}
		update := tx.Model(&AgentPersonalWorkspace{}).Where("owner_user_id = ? AND revision = ?", ownerID, expectedRevision).
			Updates(map[string]any{"workspace_id": result.WorkspaceID, "name": result.Name, "description": result.Description, "revision": result.Revision, "updated_at": result.UpdatedAt})
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return ErrAgentPersonalWorkspaceRevision
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// Called only while the owner's User/Session and personal row are locked.
// Legacy metadata is upgraded on explicit save, never as a side effect of GET.
func provisionAgentPersonalResource(tx *gorm.DB, personal *AgentPersonalWorkspace) error {
	if personal.WorkspaceID == nil {
		owner := personal.OwnerUserID
		workspace := AgentWorkspace{OwnerUserID: &owner, CreatedBy: owner, Slug: "personal-" + strconv.FormatInt(owner, 10),
			Name: personal.Name, Description: personal.Description, PolicyJSON: `{"schema_version":1}`,
			MaxActiveRuns: 2, DefaultRunBudgetQuota: 100000, MaxRunBudgetQuota: 1000000, MaxRunSeconds: 300}
		if err := tx.Create(&workspace).Error; err != nil {
			return err
		}
		personal.WorkspaceID = &workspace.ID
		return nil
	}
	var workspace AgentWorkspace
	if err := lockForUpdate(tx).Where("id = ? AND team_id = 0 AND owner_user_id = ? AND archived_at IS NULL", *personal.WorkspaceID, personal.OwnerUserID).Take(&workspace).Error; err != nil {
		return err
	}
	if workspace.Revision <= 0 || workspace.Revision >= agenttypes.MaxSafeInteger {
		return ErrAgentPersonalWorkspaceRevision
	}
	update := tx.Model(&AgentWorkspace{}).Where("id = ? AND team_id = 0 AND owner_user_id = ? AND revision = ?", workspace.ID, personal.OwnerUserID, workspace.Revision).
		Updates(map[string]any{"name": personal.Name, "description": personal.Description, "revision": workspace.Revision + 1,
			"updated_at": max(workspace.UpdatedAt, personal.UpdatedAt), "updated_by": personal.OwnerUserID})
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return ErrAgentPersonalWorkspaceRevision
	}
	return nil
}
