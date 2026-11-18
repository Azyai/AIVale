package model

import (
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// AgentResource stores authored resources independently of the bundled catalog.
// Visibility applies to future reads and execution admission, including frozen versions.
type AgentResource struct {
	ID          int64  `gorm:"primaryKey;autoIncrement" json:"-"`
	OwnerUserID int64  `gorm:"not null;index:idx_ag_resources_owner,priority:1" json:"-"`
	Kind        string `gorm:"size:16;not null;index:idx_ag_resources_owner,priority:2;index:idx_ag_resources_public,priority:2" json:"-"`
	Name        string `gorm:"size:256;not null" json:"-"`
	Description string `gorm:"type:text;not null" json:"-"`
	Content     string `gorm:"type:text;not null" json:"-"`
	Instruction string `gorm:"type:text;not null" json:"-"`
	Visibility  string `gorm:"size:16;not null;index:idx_ag_resources_public,priority:1" json:"-"`
	Revision    int64  `gorm:"not null" json:"-"`
	CreatedAt   int64  `gorm:"not null;autoCreateTime:false" json:"-"`
	UpdatedAt   int64  `gorm:"not null;autoUpdateTime:false" json:"-"`
}

func (AgentResource) TableName() string { return "ag_resources" }

type AgentResourceFilter struct {
	Scope, Kind, Query, Origin string
	WorkspaceID                int64
	Limit, Offset              int
}

func CheckAgentResourceSession(db *gorm.DB, identity AuthSessionIdentity) error {
	if identity.UserID <= 0 || identity.SessionID == "" || strings.HasPrefix(identity.SessionID, "pat:") || identity.UserAuthVersion <= 0 || identity.SessionVersion <= 0 {
		return ErrUserSessionInactive
	}
	var user User
	err := agentWorkspaceSessionQuery(db, identity).Select("users.id").Take(&user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrUserSessionInactive
	}
	return err
}

// ListAgentResources applies ownership before filtering or counting. Public reads
// cannot opt into private visibility with query parameters.
func ListAgentResources(db *gorm.DB, identity *AuthSessionIdentity, filter AgentResourceFilter) ([]AgentResource, int64, error) {
	query := db.Model(&AgentResource{}).Joins("JOIN users resource_owner ON resource_owner.id = ag_resources.owner_user_id AND resource_owner.status = ? AND resource_owner.deleted_at IS NULL", common.UserStatusEnabled)
	if identity == nil {
		siteID, _ := SiteIDFromContext(db.Statement.Context)
		query = query.Where("resource_owner.site_id = ? AND ag_resources.visibility = ?", siteID, "public")
	} else {
		if err := CheckAgentResourceSession(db, *identity); err != nil {
			return nil, 0, err
		}
		query = query.Where("resource_owner.site_id = ?", identity.SiteID)
		if filter.Scope == "mine" {
			query = query.Where("ag_resources.owner_user_id = ?", identity.UserID)
		} else {
			allowPrivate := filter.WorkspaceID == 0
			if filter.WorkspaceID > 0 {
				var count int64
				if err := db.Model(&AgentWorkspace{}).Where("id = ? AND team_id = 0 AND owner_user_id = ?", filter.WorkspaceID, identity.UserID).Count(&count).Error; err != nil {
					return nil, 0, err
				}
				allowPrivate = count == 1
			}
			if allowPrivate {
				query = query.Where("(ag_resources.visibility = ? OR ag_resources.owner_user_id = ?)", "public", identity.UserID)
			} else {
				query = query.Where("ag_resources.visibility = ?", "public")
			}
		}
	}
	if filter.Kind != "" {
		query = query.Where("ag_resources.kind = ?", filter.Kind)
	}
	if filter.Query != "" {
		// Escape SQL wildcard characters explicitly for the same literal search on all engines.
		needle := "%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(strings.ToLower(filter.Query)) + "%"
		query = query.Where("(LOWER(ag_resources.name) LIKE ? ESCAPE '!' OR LOWER(ag_resources.description) LIKE ? ESCAPE '!')", needle, needle)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []AgentResource
	err := query.Select("ag_resources.*").Order("ag_resources.id DESC").Limit(filter.Limit).Offset(filter.Offset).Find(&rows).Error
	return rows, total, err
}

func AgentResourceView(row AgentResource, viewerID int64) agentresources.Resource {
	resource := agentresources.Resource{ID: "user-" + strconv.FormatInt(row.ID, 10), Kind: row.Kind, Name: row.Name, Description: row.Description,
		Version: strconv.FormatInt(row.Revision, 10), Publisher: "User " + strconv.FormatInt(row.OwnerUserID, 10), Content: row.Content, Instruction: row.Instruction,
		Origin: "community", Visibility: row.Visibility, OwnerID: strconv.FormatInt(row.OwnerUserID, 10), IsOwner: viewerID == row.OwnerUserID,
		Revision: row.Revision, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
	if row.Kind == "tool" {
		var pipeline struct {
			Steps []string `json:"steps"`
		}
		if common.UnmarshalJsonStr(row.Content, &pipeline) == nil {
			resource.ToolSteps = pipeline.Steps
		}
	}
	return resource
}

func AgentResourceID(value string) (int64, error) {
	raw, ok := strings.CutPrefix(value, "user-")
	id, err := strconv.ParseInt(raw, 10, 64)
	if !ok || err != nil || id <= 0 || strconv.FormatInt(id, 10) != raw {
		return 0, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	return id, nil
}

// ReadAgentResource is a catalog read. Execution must use ResolveAgentResource,
// which additionally prevents private resources from entering shared workspaces.
func ReadAgentResource(db *gorm.DB, viewerID int64, id, kind string) (agentresources.Resource, error) {
	if resource, ok := agentresources.Lookup(id); ok && (kind == "" || kind == resource.Kind) {
		return resource, nil
	}
	numericID, err := AgentResourceID(id)
	if err != nil {
		return agentresources.Resource{}, err
	}
	var row AgentResource
	query := db.Model(&AgentResource{}).Joins("JOIN users resource_owner ON resource_owner.id = ag_resources.owner_user_id AND resource_owner.status = ? AND resource_owner.deleted_at IS NULL", common.UserStatusEnabled).
		Where("ag_resources.id = ? AND (ag_resources.visibility = ? OR ag_resources.owner_user_id = ?)", numericID, "public", viewerID)
	if viewerID > 0 {
		query = query.Where("resource_owner.site_id = (?)", db.Model(&User{}).Select("site_id").Where("id = ? AND status = ?", viewerID, common.UserStatusEnabled))
	} else {
		siteID, _ := SiteIDFromContext(db.Statement.Context)
		query = query.Where("resource_owner.site_id = ?", siteID)
	}
	if kind != "" {
		query = query.Where("ag_resources.kind = ?", kind)
	}
	err = query.Select("ag_resources.*").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	if err != nil {
		return agentresources.Resource{}, err
	}
	return AgentResourceView(row, viewerID), nil
}

func ResolveAgentResource(db *gorm.DB, userID, workspaceID, teamID int64, id, kind string) (agentresources.Resource, error) {
	resource, err := ReadAgentResource(db, userID, id, kind)
	if err != nil {
		return resource, err
	}
	if resource.Visibility == "private" {
		if teamID != 0 || workspaceID <= 0 || !resource.IsOwner {
			return agentresources.Resource{}, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		var count int64
		if err := db.Model(&AgentWorkspace{}).Where("id = ? AND team_id = 0 AND owner_user_id = ?", workspaceID, userID).Count(&count).Error; err != nil {
			return agentresources.Resource{}, err
		}
		if count != 1 {
			return agentresources.Resource{}, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
	}
	return resource, nil
}

func AuthorizeAgentResource(db *gorm.DB, userID, workspaceID, teamID int64, id, kind string) error {
	_, err := ResolveAgentResource(db, userID, workspaceID, teamID, id, kind)
	return err
}

// SaveAgentResource locks the actual session and owner, then updates through CAS.
// Caller data can never choose a different owner, origin, ID or revision.
func SaveAgentResource(db *gorm.DB, identity AuthSessionIdentity, id int64, input AgentResource, expectedRevision int64, remove bool) (*AgentResource, error) {
	var result AgentResource
	err := withAgentWorkspaceWriteTransaction(db, identity, func(tx *gorm.DB) error {
		if _, err := lockAgentWorkspaceWriteActor(tx, identity); err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		if id == 0 {
			var count int64
			if err := tx.Model(&AgentResource{}).Where("owner_user_id = ?", identity.UserID).Count(&count).Error; err != nil {
				return err
			}
			if count >= 1000 {
				return agenttypes.NewError(agenttypes.ConcurrencyLimit, nil)
			}
			result = input
			result.ID, result.OwnerUserID, result.Revision, result.CreatedAt, result.UpdatedAt = 0, int64(identity.UserID), 1, now, now
			return tx.Create(&result).Error
		}
		var current AgentResource
		err := lockForUpdate(tx).Where("id = ? AND owner_user_id = ?", id, identity.UserID).Take(&current).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		if err != nil {
			return err
		}
		if expectedRevision != current.Revision || current.Revision >= 9007199254740991 {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		query := tx.Where("id = ? AND owner_user_id = ? AND revision = ?", id, identity.UserID, expectedRevision)
		if remove {
			deleted := query.Delete(&AgentResource{})
			if deleted.Error != nil {
				return deleted.Error
			}
			if deleted.RowsAffected != 1 {
				return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
			}
			result = current
			return nil
		}
		result = input
		result.ID, result.OwnerUserID, result.Kind, result.Revision, result.CreatedAt, result.UpdatedAt = current.ID, current.OwnerUserID, current.Kind, current.Revision+1, current.CreatedAt, max(now, current.UpdatedAt)
		updated := query.Model(&AgentResource{}).Updates(map[string]any{"name": result.Name, "description": result.Description, "content": result.Content, "instruction": result.Instruction, "visibility": result.Visibility, "revision": result.Revision, "updated_at": result.UpdatedAt})
		if updated.Error != nil {
			return updated.Error
		}
		if updated.RowsAffected != 1 {
			return agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}
