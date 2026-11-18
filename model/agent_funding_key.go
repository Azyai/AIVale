package model

import "gorm.io/gorm"

// AgentFundingKey never selects the usable or masked Key material.
type AgentFundingKey struct {
	ID             int64
	Name           string
	Status         int
	ExpiredTime    int64
	UnlimitedQuota bool
	RemainQuota    int64
	Group          string
	AutoGroups     string
	AllowIPs       *string
}

func ReadAgentFundingKeys(db *gorm.DB, userID, teamID int64, query string, offset, limit int) ([]AgentFundingKey, int64, error) {
	if db == nil || userID <= 0 || teamID < 0 || offset < 0 || limit < 1 || limit > 100 {
		return nil, 0, ErrAgentWorkspaceInvalid
	}
	visible := db.Model(&Token{}).Where("user_id = ? AND team_id = ? AND deleted_at IS NULL", userID, teamID)
	if query != "" {
		switch db.Dialector.Name() {
		case "sqlite":
			visible = visible.Where("instr(name, ?) > 0", query)
		case "postgres":
			visible = visible.Where("strpos(name, ?) > 0", query)
		case "mysql":
			visible = visible.Where("LOCATE(BINARY ?, BINARY name) > 0", query)
		default:
			return nil, 0, ErrAgentWorkspaceInvalid
		}
	}
	var total int64
	if err := visible.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	items := make([]AgentFundingKey, 0)
	if int64(offset) >= total {
		return items, total, nil
	}
	err := visible.Select("id", "name", "status", "expired_time", "unlimited_quota", "remain_quota", "group", "auto_groups", "allow_ips").Order("id DESC").Offset(offset).Limit(limit).Scan(&items).Error
	return items, total, err
}
