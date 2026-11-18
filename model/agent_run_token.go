package model

import (
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"net"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// AgentModelTokenIdentity is produced only from a successful model TokenAuth.
// It retains a digest of the parsed credential, never the usable Key.
type AgentModelTokenIdentity struct {
	tokenID, userID, teamID int64
	keyDigest               [sha256.Size]byte
	clientIP                string
}

func NewAgentModelTokenIdentity(token *Token, presentedKey, clientIP string) AgentModelTokenIdentity {
	if token == nil || token.Id <= 0 || token.UserId <= 0 || token.TeamId < 0 || presentedKey == "" {
		return AgentModelTokenIdentity{}
	}
	return AgentModelTokenIdentity{tokenID: int64(token.Id), userID: int64(token.UserId), teamID: int64(token.TeamId), keyDigest: sha256.Sum256([]byte(presentedKey)), clientIP: clientIP}
}

func (identity AgentModelTokenIdentity) Valid() bool {
	return identity.tokenID > 0 && identity.userID > 0
}

// TokenID exposes only the trusted numeric identity, never its credential.
func (identity AgentModelTokenIdentity) TokenID() int64 { return identity.tokenID }

// AgentRunTokenFacts contains the current credential, ownership and grant
// decision inputs from one main database statement; no Key or IP is returned.
type AgentRunTokenFacts struct {
	TokenID         int64  `json:"-"`
	UserID          int64  `json:"-"`
	TeamID          int64  `json:"-"`
	TeamOwnerUserID *int64 `json:"-"`
	TeamMemberRole  string `json:"-"`
	WorkspaceID     *int64 `json:"-"`
	WorkspaceStatus string `json:"-"`
	ArchivedAt      *int64 `json:"-"`
	MemberRole      string `json:"-"`
	MemberStatus    string `json:"-"`
	GrantID         *int64 `json:"-"`
	GrantScope      string `json:"-"`
	GrantStatus     string `json:"-"`
	GrantRevision   int64  `json:"-"`
	GrantCreatedAt  int64  `json:"-"`
	GrantUpdatedAt  int64  `json:"-"`
	GrantExpiresAt  *int64 `json:"-"`
	GrantRevokedAt  *int64 `json:"-"`
}

func LoadAgentRunTokenFacts(db *gorm.DB, identity AgentModelTokenIdentity, workspaceID int64, scope string) (*AgentRunTokenFacts, error) {
	return loadAgentRunTokenFacts(db, identity, workspaceID, scope, false)
}

// LoadAgentRunTokenReadFacts preserves authorization after a finite Token has
// spent its last quota. Revocation, expiry, key, IP and grant checks remain live.
func LoadAgentRunTokenReadFacts(db *gorm.DB, identity AgentModelTokenIdentity, workspaceID int64, scope string) (*AgentRunTokenFacts, error) {
	return loadAgentRunTokenFacts(db, identity, workspaceID, scope, true)
}

func loadAgentRunTokenFacts(db *gorm.DB, identity AgentModelTokenIdentity, workspaceID int64, scope string, read bool) (*AgentRunTokenFacts, error) {
	if db == nil || !identity.Valid() || workspaceID <= 0 || !ValidAgentTokenGrantScope(scope) {
		return nil, ErrAgentWorkspaceInvalid
	}
	var row struct {
		AgentRunTokenFacts
		TokenKey       string
		TokenStatus    int
		TokenExpiresAt int64
		UnlimitedQuota bool
		RemainQuota    int
		AllowIps       *string
	}
	// Key material is selected only by trusted numeric identity and immediately
	// compared locally. No raw credential is interpolated into SQL or returned.
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	err := db.Table("tokens").
		Select("tokens.id AS token_id, tokens.user_id, tokens.team_id, tokens."+commonKeyCol+" AS token_key, tokens.status AS token_status, tokens.expired_time AS token_expires_at, tokens.unlimited_quota, tokens.remain_quota, tokens.allow_ips, "+
			"teams.owner_user_id AS team_owner_user_id, team_members.role AS team_member_role, ag_workspaces.id AS workspace_id, ag_workspaces.status AS workspace_status, ag_workspaces.archived_at, "+
			"ag_workspace_members.role AS member_role, ag_workspace_members.status AS member_status, g.id AS grant_id, g.scope AS grant_scope, g.status AS grant_status, g.revision AS grant_revision, "+
			"g.created_at AS grant_created_at, g.updated_at AS grant_updated_at, g.expires_at AS grant_expires_at, g.revoked_at AS grant_revoked_at").
		Joins("JOIN users ON users.id = tokens.user_id AND users.deleted_at IS NULL AND users.status = ? AND users.auth_version > 0 AND users.role IN ?",
			common.UserStatusEnabled, []int{common.RoleCommonUser, common.RoleAdminUser, common.RoleRootUser}).
		Joins("LEFT JOIN teams ON teams.id = tokens.team_id AND tokens.team_id > 0 AND EXISTS (SELECT 1 FROM users team_owner WHERE team_owner.id = teams.owner_user_id AND team_owner.site_id = users.site_id AND team_owner.deleted_at IS NULL)").
		Joins("LEFT JOIN team_members ON team_members.team_id = teams.id AND team_members.user_id = tokens.user_id").
		Joins("LEFT JOIN ag_workspaces ON ag_workspaces.team_id = teams.id AND ag_workspaces.id = ?", workspaceID).
		Joins("LEFT JOIN ag_workspace_members ON ag_workspace_members.team_id = teams.id AND ag_workspace_members.workspace_id = ag_workspaces.id AND ag_workspace_members.user_id = tokens.user_id").
		Joins("LEFT JOIN ag_token_grants AS g ON g.team_id = teams.id AND g.workspace_id = ag_workspaces.id AND g.token_id = tokens.id AND g.resource_id = ag_workspaces.id AND "+
			agentWorkspaceExactColumn(db, "g.resource_type")+" = ? AND "+agentWorkspaceExactColumn(db, "g.scope")+" = ?", AgentTokenGrantResourceWorkspace, scope).
		Where("tokens.id = ? AND tokens.user_id = ? AND tokens.deleted_at IS NULL", identity.tokenID, identity.userID).Take(&row).Error
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256([]byte(row.TokenKey))
	statusValid := row.TokenStatus == common.TokenStatusEnabled || read && row.TokenStatus == common.TokenStatusExhausted
	if row.TokenKey == "" || subtle.ConstantTimeCompare(digest[:], identity.keyDigest[:]) != 1 || row.TeamID != identity.teamID ||
		!statusValid || (row.TokenExpiresAt != -1 && row.TokenExpiresAt <= common.GetTimestamp()) ||
		(!read && !row.UnlimitedQuota && row.RemainQuota <= 0) {
		return nil, ErrTokenInvalid
	}
	if ips := (&Token{AllowIps: row.AllowIps}).GetIpLimits(); len(ips) > 0 {
		ip := net.ParseIP(identity.clientIP)
		if ip == nil || !common.IsIpInCIDRList(ip, ips) {
			return nil, ErrTokenInvalid
		}
	}
	return &row.AgentRunTokenFacts, nil
}

// WithAgentRunTokenCancellationFacts locks the current actor, membership,
// workspace, credential and run:cancel grant before the cancellation callback.
// Cancellation does not require a live Agent, admission switch or remaining
// balance; credential revocation, expiry, key rotation and IP still apply.
func WithAgentRunTokenCancellationFacts(db *gorm.DB, identity AgentModelTokenIdentity, workspaceID int64, apply func(*gorm.DB, *AgentWorkspaceWriteFacts, *AgentRunTokenFacts) error) error {
	if db == nil || !identity.Valid() || workspaceID <= 0 || apply == nil {
		return ErrAgentRunInvalid
	}
	if identity.teamID <= 0 {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return WithAgentRunJournal(db, func(tx *gorm.DB) error {
		var user User
		err := lockForUpdate(tx).Select("id", "role", "status", "auth_version").Where("id = ? AND deleted_at IS NULL", identity.userID).Take(&user).Error
		if errors.Is(err, gorm.ErrRecordNotFound) || err == nil && (user.Status != common.UserStatusEnabled || user.AuthVersion < 1 || !common.IsValidateRole(user.Role)) {
			return ErrTokenInvalid
		}
		if err != nil {
			return err
		}
		var member TeamMember
		if err := lockForUpdate(tx).Where("user_id = ? AND team_id = ?", identity.userID, identity.teamID).Take(&member).Error; err != nil {
			return err
		}
		var team Team
		if err := lockForUpdate(tx).Select("id", "owner_user_id").Where("id = ?", identity.teamID).Take(&team).Error; err != nil {
			return err
		}
		facts := &AgentWorkspaceWriteFacts{UserID: identity.userID, ActorRole: user.Role, TeamID: identity.teamID, TeamOwnerUserID: int64(team.OwnerUserId), TeamMemberRole: member.Role}
		if err := LockAgentWorkspaceWriteTarget(tx, facts, workspaceID); err != nil {
			return err
		}
		var token Token
		err = lockForUpdate(tx).Select("id").Where("id = ? AND user_id = ? AND team_id = ? AND deleted_at IS NULL", identity.tokenID, identity.userID, identity.teamID).Take(&token).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrTokenInvalid
		}
		if err != nil {
			return err
		}
		var grant AgentTokenGrant
		err = lockForUpdate(tx).Where("token_id = ? AND team_id = ? AND workspace_id = ? AND resource_id = ? AND "+agentWorkspaceExactColumn(tx, "scope")+" = ? AND "+agentWorkspaceExactColumn(tx, "resource_type")+" = ?", identity.tokenID, identity.teamID, workspaceID, workspaceID, "run:cancel", AgentTokenGrantResourceWorkspace).Take(&grant).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		if err != nil {
			return err
		}
		access, err := LoadAgentRunTokenReadFacts(tx, identity, workspaceID, "run:cancel")
		if err != nil {
			return err
		}
		if access.GrantID == nil || *access.GrantID != grant.ID || access.GrantStatus != AgentTokenGrantStatusActive ||
			!ValidAgentTokenGrantVersion(access.GrantStatus, access.GrantRevision, access.GrantCreatedAt, access.GrantUpdatedAt, access.GrantExpiresAt, access.GrantRevokedAt) ||
			access.GrantExpiresAt != nil && *access.GrantExpiresAt <= time.Now().UnixMilli() {
			return agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		return apply(tx, facts, access)
	})
}
