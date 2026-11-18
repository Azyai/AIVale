package model

import (
	"errors"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const MaxAccountHierarchyDepth = 32

var (
	ErrAccountManagementDenied = errors.New("无权管理该账户")
	ErrAccountHasChildren      = errors.New("该账户仍有下级账户，请先由平台管理员调整归属")
	ErrInvalidAccountParent    = errors.New("上级必须是有效组织管理员，且不得形成循环或超过32级")
)

// AccountHierarchyEdge 保存账户祖先关系；不含自身，Depth 单位为层级。
// 它与 users.parent_user_id 同事务维护，不从邀请关系或团队成员推导。
type AccountHierarchyEdge struct {
	AncestorID   int `gorm:"primaryKey;autoIncrement:false"`
	DescendantID int `gorm:"primaryKey;autoIncrement:false;index"`
	Depth        int `gorm:"not null"`
}

func (AccountHierarchyEdge) TableName() string { return "account_hierarchy_edges" }

// AccountHierarchyState 的唯一行串行化组织树变更，避免并发移组形成循环。
type AccountHierarchyState struct {
	ID       int   `gorm:"primaryKey;autoIncrement:false"`
	Revision int64 `gorm:"not null"`
}

func (AccountHierarchyState) TableName() string { return "account_hierarchy_states" }

func lockAccountHierarchy(tx *gorm.DB) error {
	result := tx.Model(&AccountHierarchyState{}).Where("id = ?", 1).
		UpdateColumn("revision", gorm.Expr("revision + 1"))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errors.New("account hierarchy is not initialized")
	}
	return nil
}

// MigrateAccountHierarchy preserves every existing user as platform-direct on
// first upgrade. Repeated startup validates and repairs only missing edges.
func MigrateAccountHierarchy() error {
	if err := DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&AccountHierarchyState{ID: 1}).Error; err != nil {
		return err
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var users []User
		if err := tx.Unscoped().Select("id", "parent_user_id", "role", "site_id").Find(&users).Error; err != nil {
			return err
		}
		parents := make(map[int]User, len(users))
		for _, user := range users {
			parents[user.Id] = user
		}
		for _, user := range users {
			parentID := user.ParentUserID
			seen := map[int]bool{user.Id: true}
			for depth := 1; parentID != 0; depth++ {
				parent, ok := parents[parentID]
				if !ok || seen[parentID] || depth > MaxAccountHierarchyDepth || parent.Role != common.RoleAdminUser || parent.SiteID != user.SiteID {
					return fmt.Errorf("invalid account hierarchy for user %d", user.Id)
				}
				seen[parentID] = true
				edge := AccountHierarchyEdge{AncestorID: parentID, DescendantID: user.Id, Depth: depth}
				if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&edge).Error; err != nil {
					return err
				}
				parentID = parent.ParentUserID
			}
		}
		return nil
	})
}

// ManagedUsersScope applies ownership before COUNT, sorting and pagination.
func ManagedUsersScope(tx *gorm.DB, operatorID, operatorRole int) *gorm.DB {
	if operatorRole == common.RoleRootUser {
		return tx
	}
	if operatorRole != common.RoleAdminUser || operatorID <= 0 {
		return tx.Where("1 = 0")
	}
	return tx.Where("site_id = (?)", tx.Session(&gorm.Session{NewDB: true}).Model(&User{}).Select("site_id").Where("id = ?", operatorID)).Where("id IN (?)", tx.Session(&gorm.Session{NewDB: true}).Model(&AccountHierarchyEdge{}).
		Select("descendant_id").Where("ancestor_id = ?", operatorID))
}

func CanManageAccount(tx *gorm.DB, operatorID int, targetID int) (bool, error) {
	var operator User
	if err := tx.Select("id", "role", "status", "site_id").First(&operator, operatorID).Error; err != nil {
		return false, err
	}
	if operator.Status != common.UserStatusEnabled {
		return false, nil
	}
	if operator.Role == common.RoleRootUser && operator.SiteID == 0 {
		return true, nil
	}
	if operator.Role != common.RoleAdminUser || operatorID == targetID {
		return false, nil
	}
	if err := CheckSiteEnabled(tx, operator.SiteID); err != nil {
		return false, err
	}
	var count int64
	err := tx.Model(&AccountHierarchyEdge{}).Where("ancestor_id = ? AND descendant_id = ?", operatorID, targetID).
		Where("descendant_id IN (?)", tx.Model(&User{}).Select("id").Where("site_id = ?", operator.SiteID)).Count(&count).Error
	return count == 1, err
}

// WithManagedAccountTx holds the hierarchy fence and current user rows until
// the authorized mutation commits. Authorization is never a cached receipt.
func WithManagedAccountTx(operatorID, targetID int, action func(*gorm.DB, *User, *User) error) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var users []User
		if err := lockForUpdate(tx.Unscoped()).Where("id IN ?", []int{operatorID, targetID}).Order("id").Find(&users).Error; err != nil {
			return err
		}
		var operator, target *User
		for i := range users {
			if users[i].Id == operatorID {
				operator = &users[i]
			}
			if users[i].Id == targetID {
				target = &users[i]
			}
		}
		if operator == nil || target == nil || operator.DeletedAt.Valid {
			return ErrAccountManagementDenied
		}
		allowed, err := CanManageAccount(tx, operatorID, targetID)
		if err != nil {
			return err
		}
		if !allowed || (operator.Role != common.RoleRootUser && target.Role == common.RoleRootUser) {
			return ErrAccountManagementDenied
		}
		return action(tx, operator, target)
	})
}

func RequireAccountWithoutChildrenTx(tx *gorm.DB, userID int) error {
	var user User
	if err := tx.Select("site_id").First(&user, userID).Error; err != nil {
		return err
	}
	if user.SiteID > 0 {
		var site Site
		if err := tx.First(&site, user.SiteID).Error; err != nil {
			return err
		}
		if site.AdminUserID == userID {
			return ErrAccountHasChildren
		}
	}
	var count int64
	if err := tx.Unscoped().Model(&User{}).Where("parent_user_id = ?", userID).Count(&count).Error; err != nil {
		return err
	}
	if count != 0 {
		return ErrAccountHasChildren
	}
	return nil
}

// SetAccountParentTx is called only while holding the hierarchy fence. Moving
// a subtree changes ownership, never wallet balances or resource membership.
func SetAccountParentTx(tx *gorm.DB, user *User, parentID int) error {
	if parentID < 0 || parentID == user.Id || (user.Role == common.RoleRootUser && parentID != 0) {
		return ErrInvalidAccountParent
	}
	var ancestors []AccountHierarchyEdge
	if parentID != 0 {
		var parent User
		if err := tx.First(&parent, parentID).Error; err != nil {
			return ErrInvalidAccountParent
		}
		if parent.Role != common.RoleAdminUser || parent.Status != common.UserStatusEnabled {
			return ErrInvalidAccountParent
		}
		if parent.SiteID != user.SiteID {
			return ErrInvalidAccountParent
		}
		if err := tx.Where("descendant_id = ?", parentID).Find(&ancestors).Error; err != nil {
			return err
		}
		for _, ancestor := range ancestors {
			if ancestor.AncestorID == user.Id {
				return ErrInvalidAccountParent
			}
		}
		ancestors = append(ancestors, AccountHierarchyEdge{AncestorID: parentID, Depth: 0})
	}
	if parentID == 0 && user.SiteID != 0 {
		return ErrInvalidAccountParent
	}
	var descendants []AccountHierarchyEdge
	if err := tx.Where("ancestor_id = ?", user.Id).Find(&descendants).Error; err != nil {
		return err
	}
	descendants = append(descendants, AccountHierarchyEdge{DescendantID: user.Id, Depth: 0})
	for _, ancestor := range ancestors {
		for _, descendant := range descendants {
			if ancestor.Depth+descendant.Depth+1 > MaxAccountHierarchyDepth {
				return ErrInvalidAccountParent
			}
		}
	}
	var oldAncestors []int
	if err := tx.Model(&AccountHierarchyEdge{}).Where("descendant_id = ?", user.Id).Pluck("ancestor_id", &oldAncestors).Error; err != nil {
		return err
	}
	for start := 0; start < len(descendants); start += 250 {
		end := min(start+250, len(descendants))
		ids := make([]int, 0, end-start)
		for _, descendant := range descendants[start:end] {
			ids = append(ids, descendant.DescendantID)
		}
		if len(oldAncestors) > 0 {
			if err := tx.Where("ancestor_id IN ? AND descendant_id IN ?", oldAncestors, ids).Delete(&AccountHierarchyEdge{}).Error; err != nil {
				return err
			}
		}
		edges := make([]AccountHierarchyEdge, 0, len(ancestors)*len(ids))
		for _, ancestor := range ancestors {
			for _, descendant := range descendants[start:end] {
				edges = append(edges, AccountHierarchyEdge{AncestorID: ancestor.AncestorID, DescendantID: descendant.DescendantID, Depth: ancestor.Depth + descendant.Depth + 1})
			}
		}
		if len(edges) > 0 {
			if err := tx.CreateInBatches(edges, 200).Error; err != nil {
				return err
			}
		}
	}
	if err := tx.Model(&User{}).Where("id = ?", user.Id).Update("parent_user_id", parentID).Error; err != nil {
		return err
	}
	user.ParentUserID = parentID
	return nil
}

func CreateManagedAccount(operatorID int, user *User, configure func(*gorm.DB) error) error {
	user.OrganizationName = strings.TrimSpace(user.OrganizationName)
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := lockAccountHierarchy(tx); err != nil {
			return err
		}
		var operator User
		if err := lockForUpdate(tx).First(&operator, operatorID).Error; err != nil {
			return err
		}
		if operator.Status != common.UserStatusEnabled || (operator.Role != common.RoleRootUser && operator.Role != common.RoleAdminUser) {
			return ErrAccountManagementDenied
		}
		if operator.Role == common.RoleRootUser && operator.SiteID != 0 {
			return ErrAccountManagementDenied
		}
		if err := CheckSiteEnabled(tx, operator.SiteID); err != nil {
			return err
		}
		if user.Role != common.RoleCommonUser && user.Role != common.RoleAdminUser {
			return ErrAccountManagementDenied
		}
		if operator.Role != common.RoleRootUser {
			user.ParentUserID = operatorID
			user.Group = operator.Group
		}
		user.SiteID = operator.SiteID
		if operator.Role == common.RoleRootUser && user.ParentUserID != 0 {
			var parent User
			if err := tx.First(&parent, user.ParentUserID).Error; err != nil {
				return ErrInvalidAccountParent
			}
			user.SiteID = parent.SiteID
		}
		parentID := user.ParentUserID
		user.ParentUserID = 0
		if err := user.InsertWithTx(tx, 0); err != nil {
			return err
		}
		// Account provisioning never mints the public-registration bonus.
		if err := tx.Model(user).Update("quota", 0).Error; err != nil {
			return err
		}
		user.Quota = 0
		if err := SetAccountParentTx(tx, user, parentID); err != nil {
			return err
		}
		if configure != nil {
			return configure(tx)
		}
		return nil
	})
}
