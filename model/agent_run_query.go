package model

import (
	"net"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// ReadAgentRunCredential deliberately does not require spendable quota. Reading
// a completed Run must survive its last charge, but never a revoked credential.
// No caller-controlled credential is written to SQL logs or returned as data.
func ReadAgentRunCredential(db *gorm.DB, key, clientIP string) (AgentModelTokenIdentity, error) {
	if db == nil || key == "" || len(key) > 128 {
		return AgentModelTokenIdentity{}, ErrTokenInvalid
	}
	var token Token
	err := db.Session(&gorm.Session{Logger: logger.Discard}).
		Where(agentWorkspaceExactColumn(db, commonKeyCol)+" = ?", key).Take(&token).Error
	if err != nil {
		return AgentModelTokenIdentity{}, err
	}
	if (token.Status != common.TokenStatusEnabled && token.Status != common.TokenStatusExhausted) ||
		(token.ExpiredTime != -1 && token.ExpiredTime <= time.Now().Unix()) {
		return AgentModelTokenIdentity{}, ErrTokenInvalid
	}
	if ips := token.GetIpLimits(); len(ips) > 0 {
		ip := net.ParseIP(clientIP)
		if ip == nil || !common.IsIpInCIDRList(ip, ips) {
			return AgentModelTokenIdentity{}, ErrTokenInvalid
		}
	}
	var user User
	if err := db.Select("id, status, auth_version, role").Where("id = ?", token.UserId).Take(&user).Error; err != nil {
		return AgentModelTokenIdentity{}, err
	}
	if user.Status != common.UserStatusEnabled || user.AuthVersion <= 0 ||
		(user.Role != common.RoleCommonUser && user.Role != common.RoleAdminUser && user.Role != common.RoleRootUser) {
		return AgentModelTokenIdentity{}, ErrTokenInvalid
	}
	return NewAgentModelTokenIdentity(&token, key, clientIP), nil
}

// Run read projections never load input, metadata, authorization snapshots,
// prompts, trace identifiers, lease internals or raw error messages.
const agentRunReadColumns = "id, team_id, workspace_id, agent_id, agent_version_id, created_by, caller_token_id, funding_token_id, status, mode, usage_state, created_at, started_at, finished_at, step_count, model_call_count, tool_call_count, error_code, result_json, budget_limit_quota, budget_consumed_quota, budget_reserved_quota, max_steps, max_model_calls, max_tool_calls, execution_budget_ms, last_event_seq"

func ReadAgentRun(db *gorm.DB, workspaceID, runID int64) (*AgentRun, error) {
	query := db.Select(agentRunReadColumns).Where("id = ?", runID)
	if workspaceID > 0 {
		query = query.Where("workspace_id = ?", workspaceID)
	}
	var run AgentRun
	if err := query.Take(&run).Error; err != nil {
		return nil, err
	}
	return &run, nil
}

type AgentRunReadFilter struct {
	AgentID, UserID *int64
	Status, Mode    string
	From, To        *int64
	Offset, Limit   int
	Sort            []agenttypes.SortTerm
}

func ListAgentRunRecords(db *gorm.DB, scope AgentScope, filter AgentRunReadFilter) ([]AgentRun, int64, error) {
	query := db.Model(&AgentRun{}).Where("team_id = ? AND workspace_id = ?", scope.TeamID, scope.WorkspaceID)
	if filter.AgentID != nil {
		query = query.Where("agent_id = ?", *filter.AgentID)
	}
	if filter.UserID != nil {
		query = query.Where("created_by = ?", *filter.UserID)
	}
	if filter.Status != "" {
		query = query.Where("status = ?", filter.Status)
	}
	if filter.Mode != "" {
		query = query.Where("mode = ?", filter.Mode)
	}
	if filter.From != nil {
		query = query.Where("created_at >= ?", *filter.From)
	}
	if filter.To != nil {
		query = query.Where("created_at <= ?", *filter.To)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var runs []AgentRun
	var order []string
	for _, term := range filter.Sort {
		column := "id"
		if term.Field == agenttypes.SortFieldCreatedAt {
			column = "created_at"
		}
		direction := "DESC"
		if term.Direction == agenttypes.SortAscending {
			direction = "ASC"
		}
		order = append(order, column+" "+direction)
	}
	err := query.Select(agentRunReadColumns).Order(strings.Join(order, ", ")).Offset(filter.Offset).Limit(filter.Limit).Find(&runs).Error
	return runs, total, err
}

func ReadAgentRunEventRecords(db *gorm.DB, run *AgentRun, after int64, limit int) ([]AgentRunEvent, error) {
	var events []AgentRunEvent
	err := db.Select("seq, created_at, event_type, step_id, payload_json, visibility").
		Where("team_id = ? AND workspace_id = ? AND run_id = ? AND seq > ? AND seq <= ?", run.TeamID, run.WorkspaceID, run.ID, after, run.LastEventSeq).
		Order("seq ASC").Limit(limit).Find(&events).Error
	return events, err
}
