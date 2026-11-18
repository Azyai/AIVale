package model

import (
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// AgentWorkspaceAccessRecord 是单次主库查询得到的授权事实，不是可复用令牌。
// 它只包含判定所需的当前归属、状态和角色，不读取策略正文、用户秘密或费用。
type AgentWorkspaceAccessRecord struct {
	OwnerUserID           *int64 `json:"-"`
	UserID                int64  `json:"-"`
	TeamID                int64  `json:"-"`
	WorkspaceID           int64  `json:"-"`
	TeamOwnerUserID       int64  `json:"-"`
	TeamMemberRole        string `json:"-"`
	WorkspaceStatus       string `json:"-"`
	WorkspaceArchivedAt   *int64 `json:"-"`
	WorkspaceMemberID     *int64 `json:"-"`
	WorkspaceMemberRole   string `json:"-"`
	WorkspaceMemberStatus string `json:"-"`
	AgentModelGroup       string `json:"-"`
	DefaultRunBudgetQuota int64  `json:"-"`
	MaxRunBudgetQuota     int64  `json:"-"`
	MaxRunSeconds         int32  `json:"-"`
}

// agentWorkspaceSessionQuery 不使用User/Session缓存；调用者传入本次WithContext连接。
// 查询包含启用且未删除的用户、当前会话及两种版本，旧会话不能保留已撤销权限。
func agentWorkspaceSessionQuery(db *gorm.DB, identity AuthSessionIdentity) *gorm.DB {
	query := db.Table("users").
		Joins("JOIN user_sessions ON user_sessions.user_id = users.id").
		Where("users.site_id = ? AND user_sessions.site_id = users.site_id", identity.SiteID).
		Where("users.id = ? AND users.status = ? AND users.deleted_at IS NULL AND users.auth_version = ?",
			identity.UserID, common.UserStatusEnabled, identity.UserAuthVersion).
		Where(agentWorkspaceExactColumn(db, "user_sessions.sid")+" = ? AND "+agentWorkspaceExactColumn(db, "user_sessions.status")+" = ? AND user_sessions.revoked_at = ? AND user_sessions.expires_at > ? AND user_sessions.version = ? AND user_sessions.user_auth_version = ?",
			identity.SessionID, UserSessionStatusActive, 0, time.Now().Unix(), identity.SessionVersion, identity.UserAuthVersion)
	if identity.SiteID > 0 {
		query = query.Where("EXISTS (SELECT 1 FROM sites WHERE sites.id = users.site_id AND sites.status = ?)", SiteStatusEnabled)
	}
	return query
}

// agentWorkspaceExactColumn只接收内部固定列名，不接收任何请求字段。
// 精确身份和枚举比较不能被默认排序规则的大小写/尾空格等价放宽。
func agentWorkspaceExactColumn(db *gorm.DB, column string) string {
	switch db.Dialector.Name() {
	case "mysql":
		return "BINARY " + column
	case "sqlite":
		return column + " COLLATE BINARY"
	case "postgres":
		return column + ` COLLATE "C"`
	default:
		return column
	}
}

// LoadAgentWorkspaceAccess 从当前Team成员事实推导租户，接口没有可覆盖的team参数。
// 用户、会话、团队和目标工作区在同一SELECT中校验，阻止逐查询拼接旧范围。
func LoadAgentWorkspaceAccess(db *gorm.DB, identity AuthSessionIdentity, workspaceID int64) (*AgentWorkspaceAccessRecord, error) {
	if db == nil || identity.UserID <= 0 || workspaceID <= 0 {
		return nil, ErrAgentWorkspaceInvalid
	}
	var record AgentWorkspaceAccessRecord
	var err error
	for _, personal := range []bool{false, true} {
		err = agentWorkspaceVisibleQuery(db, identity, personal).
			Select("users.id AS user_id, ag_workspaces.team_id, ag_workspaces.owner_user_id, ag_workspaces.id AS workspace_id, COALESCE(teams.owner_user_id, 0) AS team_owner_user_id, COALESCE(team_members.role, '') AS team_member_role, ag_workspaces.status AS workspace_status, ag_workspaces.archived_at AS workspace_archived_at, ag_workspace_members.id AS workspace_member_id, COALESCE(ag_workspace_members.role, '') AS workspace_member_role, COALESCE(ag_workspace_members.status, '') AS workspace_member_status, "+
				db.Statement.Quote("users.group")+" AS agent_model_group, ag_workspaces.default_run_budget_quota, ag_workspaces.max_run_budget_quota, ag_workspaces.max_run_seconds").
			Where("ag_workspaces.id = ?", workspaceID).
			Take(&record).Error
		if err == nil {
			return &record, nil
		}
		if err != gorm.ErrRecordNotFound {
			return nil, err
		}
	}
	return nil, err
}

// AgentWorkspaceSessionActive 仅在范围查询未命中时区分失效身份和不可见资源。
// 它不授予工作区权限，仍不使用已有缓存，也不接受请求声明的Team。
func AgentWorkspaceSessionActive(db *gorm.DB, identity AuthSessionIdentity) (bool, error) {
	if db == nil || identity.UserID <= 0 {
		return false, ErrAgentWorkspaceInvalid
	}
	var current struct{ UserID int64 }
	err := agentWorkspaceSessionQuery(db, identity).Select("users.id AS user_id").Take(&current).Error
	if err == gorm.ErrRecordNotFound {
		return false, nil
	}
	return err == nil, err
}
