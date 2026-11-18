package model

import (
	"gorm.io/gorm"
)

// StudioVisibleWorkspaces retains the live management-session and membership
// predicates inside every catalog query, including its count and pagination.
func StudioVisibleWorkspaces(db *gorm.DB, identity AuthSessionIdentity, kind string) *gorm.DB {
	personal := agentWorkspaceVisibleQuery(db, identity, true).Select("ag_workspaces.id")
	team := agentWorkspaceVisibleQuery(db, identity, false).Select("ag_workspaces.id")
	query := db.Model(&AgentWorkspace{})
	switch kind {
	case "personal":
		return query.Where("ag_workspaces.id IN (?)", personal)
	case "team":
		return query.Where("ag_workspaces.id IN (?)", team)
	default:
		return query.Where("(ag_workspaces.id IN (?) OR ag_workspaces.id IN (?))", personal, team)
	}
}

// StudioLiteralSearch treats wildcard characters as literal user input.
func StudioLiteralSearch(db *gorm.DB, column, value string) *gorm.DB {
	if value == "" {
		return db
	}
	switch db.Dialector.Name() {
	case "sqlite":
		return db.Where("instr("+column+", ?) > 0", value)
	case "postgres":
		return db.Where("strpos("+column+", ?) > 0", value)
	default:
		return db.Where("LOCATE(BINARY ?, BINARY "+column+") > 0", value)
	}
}

type AgentWorkspaceCandidate struct {
	UserID      int64  `json:"-"`
	Username    string `json:"-"`
	DisplayName string `json:"-"`
}

func SearchAgentWorkspaceCandidates(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, query string) ([]AgentWorkspaceCandidate, error) {
	rows := []AgentWorkspaceCandidate{}
	candidates := agentWorkspaceEligibleTeamUsers(tx, facts.TeamID).
		Where("team_members.user_id <> ? AND "+agentWorkspaceExactColumn(tx, "team_members.role")+" = ?", facts.TeamOwnerUserID, TeamRoleMember)
	candidates = StudioLiteralSearch(candidates, "users.username", query)
	err := candidates.Select("users.id AS user_id, users.username, users.display_name").Order("users.username ASC, users.id ASC").Limit(20).Scan(&rows).Error
	return rows, err
}
