package model

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrAgentModelBrokerInvalid = errors.New("invalid internal model broker operation")
	ErrAgentModelBrokerDenied  = errors.New("internal model broker authorization denied")
)

func recheckAgentKnowledgeBrokerAccess(db *gorm.DB, run *AgentRun, role string, refs []string) error {
	if len(refs) == 0 {
		return nil
	}
	auth, authErr := ReadAgentRunExecutionAuth(run)
	if authErr != nil || auth.SchemaVersion < 2 || auth.SubjectType != "session" ||
		!slices.Contains([]string{AgentWorkspaceRoleAdmin, AgentWorkspaceRoleDeveloper}, role) {
		return ErrAgentModelBrokerDenied
	}
	ids := make([]int64, 0, len(refs))
	for _, ref := range refs {
		id, parseErr := strconv.ParseInt(ref, 10, 64)
		if parseErr != nil || id <= 0 || id > agenttypes.MaxSafeInteger || strconv.FormatInt(id, 10) != ref {
			return ErrAgentModelBrokerDenied
		}
		ids = append(ids, id)
	}
	if err := ValidateAgentKnowledgeReferences(db, AgentScope{WorkspaceID: run.WorkspaceID, TeamID: run.TeamID}, ids); err != nil {
		var problem *agenttypes.Error
		if errors.As(err, &problem) {
			return ErrAgentModelBrokerDenied
		}
		return err
	}
	return nil
}

// ReadAgentModelBrokerFacts reads one coherent main-database statement, without
// credential material or auth/role caches. Formal v2 admission rechecks its
// original session or Token grant generation on every controlled action.
func ReadAgentModelBrokerFacts(db *gorm.DB, ref agenttypes.ModelBrokerRef) (agenttypes.ModelBrokerFacts, error) {
	var empty agenttypes.ModelBrokerFacts
	if db == nil || db.Statement == nil || ref.RunID < 1 || ref.StepID < 1 || !agenttypes.RunLeaseOwnerValid(ref.LeaseOwner) || ref.LeaseEpoch < 1 || ref.LeaseEpoch > agenttypes.MaxSafeInteger {
		return empty, ErrAgentModelBrokerInvalid
	}
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	var row struct {
		AgentRun
		UserStatus         int
		UserRole           int
		UserAuthVersion    int64
		UserGroup          string
		UserQuota          int64
		PersonalOwner      *int64
		TeamOwner          int64
		TeamQuota          int64
		TeamRole           string
		MemberRole         string
		MemberStatus       string
		WorkspaceStatus    string
		WorkspaceArchive   *int64
		WorkspacePolicy    string
		WorkspaceBudget    int64
		WorkspaceSeconds   int64
		WorkspaceSlots     int64
		DefinitionStatus   string
		DefinitionArchive  *int64
		VersionKind        string
		VersionRevoked     *int64
		VersionPublished   *int64
		ConfigJSON         string
		ConfigHash         string
		StepKind           string
		StepStatus         string
		StepEpoch          int64
		StepAttempt        int64
		TokenStatus        int
		TokenTeamID        int64
		TokenExpires       int64
		TokenUnlimited     bool
		TokenRemaining     int64
		TokenGroup         string
		TokenLimitsEnabled bool
		TokenLimits        string
		TokenIPs           *string
		TokenAutoGroups    string
	}
	err := db.Table("ag_runs AS r").Select(
		"r.id, r.site_id, r.team_id, r.workspace_id, r.agent_id, r.agent_version_id, r.created_by, r.funding_token_id, r.caller_token_id, r.auth_snapshot_json, r.mode, r.status, r.revision, r.lease_owner, r.lease_epoch, r.lease_expires_at, r.heartbeat_at, r.last_event_seq, r.deadline_at, r.cancel_requested_at, r.execution_budget_ms, r.active_elapsed_ms, r.active_started_at, r.budget_limit_quota, r.budget_reserved_quota, r.budget_consumed_quota, r.max_model_calls, r.max_tool_calls, r.max_steps, r.model_call_count, r.tool_call_count, r.step_count, r.usage_state, r.requires_reconcile, "+
			"u.status AS user_status, u.role AS user_role, u.auth_version AS user_auth_version, u.quota AS user_quota, w.owner_user_id AS personal_owner, "+db.Statement.Quote("u.group")+" AS user_group, COALESCE(t.owner_user_id, 0) AS team_owner, COALESCE(t.quota, 0) AS team_quota, COALESCE(tm.role, '') AS team_role, COALESCE(wm.role, '') AS member_role, COALESCE(wm.status, '') AS member_status, "+
			"w.status AS workspace_status, w.archived_at AS workspace_archive, w.policy_json AS workspace_policy, w.max_run_budget_quota AS workspace_budget, w.max_run_seconds AS workspace_seconds, w.max_active_runs AS workspace_slots, "+
			"a.status AS definition_status, a.archived_at AS definition_archive, v.version_kind, v.revoked_at AS version_revoked, v.published_at AS version_published, v.config_json, v.config_hash, "+
			"s.kind AS step_kind, s.status AS step_status, s.lease_epoch AS step_epoch, s.attempt AS step_attempt, "+
			"k.team_id AS token_team_id, k.status AS token_status, k.expired_time AS token_expires, k.unlimited_quota AS token_unlimited, k.remain_quota AS token_remaining, "+db.Statement.Quote("k.group")+" AS token_group, k.model_limits_enabled AS token_limits_enabled, k.model_limits AS token_limits, k.allow_ips AS token_ips, k.auto_groups AS token_auto_groups").
		Joins("JOIN users AS u ON u.id = r.created_by AND u.site_id = r.site_id AND u.deleted_at IS NULL").
		Joins("LEFT JOIN teams AS t ON t.id = r.team_id AND EXISTS (SELECT 1 FROM users team_owner WHERE team_owner.id = t.owner_user_id AND team_owner.site_id = u.site_id AND team_owner.deleted_at IS NULL)").
		Joins("LEFT JOIN team_members AS tm ON tm.team_id = r.team_id AND tm.user_id = r.created_by").
		Joins("JOIN ag_workspaces AS w ON w.id = r.workspace_id AND w.team_id = r.team_id").
		Joins("LEFT JOIN ag_workspace_members AS wm ON wm.team_id = r.team_id AND wm.workspace_id = r.workspace_id AND wm.user_id = r.created_by").
		Joins("JOIN ag_agents AS a ON a.id = r.agent_id AND a.workspace_id = r.workspace_id AND a.team_id = r.team_id").
		Joins("JOIN ag_agent_versions AS v ON v.id = r.agent_version_id AND v.agent_id = r.agent_id AND v.workspace_id = r.workspace_id AND v.team_id = r.team_id").
		Joins("JOIN ag_run_steps AS s ON s.id = ? AND s.run_id = r.id AND s.workspace_id = r.workspace_id AND s.team_id = r.team_id", ref.StepID).
		Joins("LEFT JOIN tokens AS k ON k.id = r.funding_token_id AND k.user_id = r.created_by AND (k.team_id = 0 OR k.team_id = r.team_id) AND k.deleted_at IS NULL").
		Where("r.id = ?", ref.RunID).Take(&row).Error
	if err != nil {
		return empty, err
	}
	now := time.Now().UnixMilli()
	run := &row.AgentRun
	fundingTeamID, err := AgentRunFundingTeamID(run)
	walletFunding := AgentRunUsesAccountWallet(run)
	if err != nil || !walletFunding && row.TokenTeamID != fundingTeamID {
		return empty, ErrAgentModelBrokerDenied
	}
	if err := RecheckAgentRunExecutionAuthority(db, run); err != nil {
		return empty, err
	}
	if !AgentRunExecutionSnapshotValid(run) || !agentLedgerFenceValid(run, ref.LeaseOwner, ref.LeaseEpoch, false, now) || run.RequiresReconcile != 0 ||
		!slices.Contains([]string{"pending", "partial", "final"}, run.UsageState) || run.Revision < 1 || run.Revision > agenttypes.MaxSafeInteger ||
		row.UserStatus != common.UserStatusEnabled || row.UserAuthVersion < 1 || !slices.Contains([]int{common.RoleCommonUser, common.RoleAdminUser, common.RoleRootUser}, row.UserRole) ||
		row.WorkspaceStatus != AgentWorkspaceStatusActive || row.WorkspaceArchive != nil || row.WorkspaceSlots < 1 ||
		row.DefinitionStatus != AgentDefinitionStatusActive || row.DefinitionArchive != nil || !agentRunVersionMatchesMode(run, row.VersionKind, row.VersionPublished, row.VersionRevoked, now) ||
		row.StepKind != AgentRunStepKindModel || row.StepEpoch != ref.LeaseEpoch || row.StepAttempt != 1 || !slices.Contains([]string{AgentRunStepStatusPending, AgentRunStepStatusRunning, AgentRunStepStatusSucceeded}, row.StepStatus) ||
		!walletFunding && (row.TokenStatus != common.TokenStatusEnabled || row.TokenExpires != -1 && row.TokenExpires <= now/1000 || !row.TokenUnlimited && row.TokenRemaining < 0 ||
			row.TokenGroup == "auto" || strings.TrimSpace(row.TokenAutoGroups) != "" || row.TokenIPs != nil && strings.TrimSpace(*row.TokenIPs) != "") {
		return empty, ErrAgentModelBrokerDenied
	}
	role := ""
	if run.TeamID == 0 && row.PersonalOwner != nil && *row.PersonalOwner == run.CreatedBy {
		role = AgentWorkspaceRoleAdmin
	} else if run.TeamID > 0 && row.PersonalOwner == nil && row.TeamOwner == run.CreatedBy && row.TeamRole == TeamRoleOwner {
		role = AgentWorkspaceRoleAdmin
	} else if run.TeamID > 0 && row.PersonalOwner == nil && row.TeamOwner != run.CreatedBy && row.TeamRole == TeamRoleMember && row.MemberStatus == AgentWorkspaceMemberStatusActive {
		role = row.MemberRole
	}
	if !slices.Contains([]string{AgentWorkspaceRoleAdmin, AgentWorkspaceRoleDeveloper, AgentWorkspaceRoleOperator}, role) ||
		run.Mode == "debug" && !slices.Contains([]string{AgentWorkspaceRoleAdmin, AgentWorkspaceRoleDeveloper}, role) {
		return empty, ErrAgentModelBrokerDenied
	}
	if _, _, valid := agentRunLeaseTiming(run, now, 1); !valid || run.ActiveStartedAt == nil || run.MaxModelCalls != 1 || run.MaxToolCalls != 0 || run.ToolCallCount != 0 ||
		run.MaxSteps < 1 || run.MaxSteps > 64 || run.StepCount < 1 || run.StepCount > run.MaxSteps || run.ModelCallCount < 0 || run.ModelCallCount > 1 ||
		run.BudgetLimitQuota < 1 || run.BudgetLimitQuota > common.MaxQuota || row.WorkspaceBudget < 1 || row.WorkspaceBudget > common.MaxQuota ||
		row.WorkspaceSeconds < 1 || row.WorkspaceSeconds > 300 || run.BudgetConsumedQuota < 0 || run.BudgetConsumedQuota > common.MaxQuota || run.BudgetReservedQuota < 0 || run.BudgetReservedQuota > common.MaxQuota {
		return empty, ErrAgentModelBrokerDenied
	}
	var config agenttypes.AgentConfig
	policy, policyErr := common.UnmarshalJSONObjectStrict([]byte(row.WorkspacePolicy))
	digest := sha256.Sum256([]byte(row.ConfigJSON))
	_, objectErr := common.UnmarshalJSONObjectStrict([]byte(row.ConfigJSON))
	if policyErr != nil || len(policy) != 1 || strings.TrimSpace(string(policy["schema_version"])) != "1" ||
		len(row.ConfigJSON) > 60*1024 || objectErr != nil || common.UnmarshalJsonStr(row.ConfigJSON, &config) != nil || hex.EncodeToString(digest[:]) != row.ConfigHash ||
		config.SchemaVersion != 1 || config.ModelPolicy.Model == "" || config.ModelPolicy.MaxOutputTokens < 1 || config.Limits.MaxModelCalls != 1 || config.Limits.MaxToolCalls != 0 ||
		config.Limits.MaxSteps < 1 || config.Limits.MaxSteps > 64 || config.Limits.TimeoutSeconds < 1 || config.Limits.TimeoutSeconds > 300 || len(config.ToolBindings) != 0 || len(config.SkillBindings) != 0 {
		return empty, ErrAgentModelBrokerDenied
	}
	// A knowledge-bearing request may have been prepared before access was
	// revoked. Recheck its stronger read permission and every bound base at
	// each broker action, including immediately before funding-key resolution.
	if err := recheckAgentKnowledgeBrokerAccess(db, run, role, config.KnowledgeBaseIDs); err != nil {
		return empty, err
	}
	if err := AuthorizeAgentInstructionSkills(db, run.CreatedBy, run.WorkspaceID, run.TeamID, config.InstructionSkills); err != nil {
		var problem *agenttypes.Error
		if !errors.As(err, &problem) || problem.Code() == agenttypes.InternalError {
			return empty, err
		}
		return empty, ErrAgentModelBrokerDenied
	}
	versionQuota, err := strconv.ParseInt(config.Limits.MaxCostQuota, 10, 64)
	if err != nil || versionQuota < 1 || versionQuota > common.MaxQuota {
		return empty, ErrAgentModelBrokerDenied
	}
	if row.TokenLimitsEnabled && !(&Token{ModelLimits: row.TokenLimits}).GetModelLimitsMap()[config.ModelPolicy.Model] {
		return empty, ErrAgentModelBrokerDenied
	}
	usingGroup := row.TokenGroup
	if usingGroup == "" {
		usingGroup = row.UserGroup
	}
	if usingGroup == "" || usingGroup == "auto" || strings.TrimSpace(usingGroup) != usingGroup {
		return empty, ErrAgentModelBrokerDenied
	}
	available, err := AgentConfigTextModelAvailable(db, config.ModelPolicy.Model, []string{usingGroup})
	if err != nil {
		return empty, err
	}
	if !available {
		return empty, ErrAgentModelBrokerDenied
	}
	// The immutable admission snapshot fixes the wallet; never fall back
	// between users; Team membership is only a resource authorization scope.
	walletQuota := row.UserQuota
	availableQuota := max(int64(0), min(walletQuota, common.MaxQuota))
	if !walletFunding && !row.TokenUnlimited {
		availableQuota = min(availableQuota, row.TokenRemaining)
	}
	facts := agenttypes.ModelBrokerFacts{Identity: agenttypes.ModelCallIdentity{SiteID: run.SiteID, WalletFunding: walletFunding, TeamID: run.TeamID, WorkspaceID: run.WorkspaceID, RunID: run.ID, StepID: ref.StepID, AgentID: run.AgentID, AgentVersionID: run.AgentVersionID,
		ExecutionUserID: run.CreatedBy, FundingTokenID: run.FundingTokenID, PersonalFunding: fundingTeamID == 0 && run.TeamID > 0, CallerTokenID: run.CallerTokenID, Attempt: 1, LeaseEpoch: run.LeaseEpoch},
		RunRevision: run.Revision, DeadlineAt: run.DeadlineAt, LeaseExpiresAt: *run.LeaseExpiresAt,
		RunLimits: agenttypes.ModelCallLedgerLimits{MaxCostQuota: min(run.BudgetLimitQuota, versionQuota, row.WorkspaceBudget), MaxModelCalls: 1, MaxToolCalls: 0,
			MaxSteps: min(int64(run.MaxSteps), config.Limits.MaxSteps), MaxOutputTokens: uint64(config.ModelPolicy.MaxOutputTokens), ExecutionBudgetMS: min(run.ExecutionBudgetMS, config.Limits.TimeoutSeconds*1000, row.WorkspaceSeconds*1000)},
		BudgetConsumedQuota: run.BudgetConsumedQuota, BudgetReservedQuota: run.BudgetReservedQuota, ModelCallCount: int64(run.ModelCallCount), StepCount: int64(run.StepCount), ActiveElapsedMS: run.ActiveElapsedMS, ActiveStartedAt: *run.ActiveStartedAt,
		ConfigHash: row.ConfigHash, ConfigJSON: row.ConfigJSON, ModelName: config.ModelPolicy.Model, WorkspacePolicyJSON: row.WorkspacePolicy, WorkspaceMaxBudgetQuota: row.WorkspaceBudget, WorkspaceMaxSeconds: row.WorkspaceSeconds,
		UserGroup: row.UserGroup, TokenGroup: row.TokenGroup, TokenModelLimitsEnabled: row.TokenLimitsEnabled, TokenModelLimits: row.TokenLimits, AvailableQuota: availableQuota, FundingSource: AgentRunWalletSource(fundingTeamID)}
	if !walletFunding && !row.TokenUnlimited {
		remaining := row.TokenRemaining
		facts.TokenRemainingQuota = &remaining
	}
	return facts, nil
}

// ResolveAgentModelBrokerFundingKey is confined to the trusted gateway host.
// The caller must never serialize or return the result to a worker. SQL logging
// stays disabled for both re-authorization and the final key lookup.
func ResolveAgentModelBrokerFundingKey(db *gorm.DB, ref agenttypes.ModelBrokerRef, identity agenttypes.ModelCallIdentity, modelName, configHash string) (string, error) {
	if agenttypes.ValidateModelCallIdentity(identity) != nil {
		return "", ErrAgentModelBrokerInvalid
	}
	facts, err := ReadAgentModelBrokerFacts(db, ref)
	if err != nil {
		return "", err
	}
	if !AgentModelBrokerIdentityMatches(facts.Identity, identity) || facts.ModelName != modelName || facts.ConfigHash != configHash {
		return "", ErrAgentModelBrokerDenied
	}
	if identity.WalletFunding {
		return "", nil
	}
	var token Token
	err = db.Session(&gorm.Session{Logger: logger.Discard}).Select("id", "key").
		Where("id = ? AND user_id = ? AND team_id = ? AND status = ? AND (expired_time = ? OR expired_time > ?)", identity.FundingTokenID, identity.ExecutionUserID, identity.FundingTeamID(), common.TokenStatusEnabled, -1, time.Now().Unix()).Take(&token).Error
	if err != nil {
		return "", err
	}
	if token.Key == "" {
		return "", ErrAgentModelBrokerDenied
	}
	return token.Key, nil
}

// AgentModelBrokerIdentityMatches compares the persistent identity portion.
// Call/request IDs and digest are separately bound by the call ledger.
func AgentModelBrokerIdentityMatches(persisted, supplied agenttypes.ModelCallIdentity) bool {
	return persisted.SiteID == supplied.SiteID && persisted.WalletFunding == supplied.WalletFunding && persisted.PersonalFunding == supplied.PersonalFunding && persisted.TeamID == supplied.TeamID && persisted.WorkspaceID == supplied.WorkspaceID && persisted.RunID == supplied.RunID && persisted.StepID == supplied.StepID && persisted.AgentID == supplied.AgentID &&
		persisted.AgentVersionID == supplied.AgentVersionID && persisted.ExecutionUserID == supplied.ExecutionUserID && persisted.FundingTokenID == supplied.FundingTokenID &&
		agentJournalPointerEqual(persisted.CallerTokenID, supplied.CallerTokenID) && persisted.Attempt == supplied.Attempt && persisted.LeaseEpoch == supplied.LeaseEpoch
}

func agentAccountTokenSettlementConfirmed(wallet bool, state string) bool {
	if wallet {
		return state == AgentGatewayCallCommitStateNotApplicable
	}
	return state == AgentGatewayCallCommitStateApplied
}

// FinishAgentModelBrokerCall joins the caller's short transaction. Only the
// trusted relay host may supply this receipt. It never invokes billing, refunds
// funds or repeats a request. Lost/old leases cannot write a late receipt.
func FinishAgentModelBrokerCall(tx *gorm.DB, receipt agenttypes.ModelBrokerReceipt) (agenttypes.ModelCallLedgerResult, error) {
	var empty agenttypes.ModelCallLedgerResult
	cmd := receipt.Command
	if tx == nil || tx.Statement == nil || tx.Error != nil || agenttypes.ValidateModelCallIdentity(cmd.Identity) != nil ||
		!agentDigestValid(cmd.EventKey) || receipt.ActualQuota != nil && (*receipt.ActualQuota < 0 || *receipt.ActualQuota > common.MaxQuota) ||
		receipt.PreconsumeQuota != nil && (*receipt.PreconsumeQuota < 0 || *receipt.PreconsumeQuota > common.MaxQuota) ||
		receipt.ConsumeLogID != nil && *receipt.ConsumeLogID <= 0 || receipt.ChannelID != nil && *receipt.ChannelID <= 0 ||
		receipt.UpstreamRequestID != nil && (len(*receipt.UpstreamRequestID) < 1 || len(*receipt.UpstreamRequestID) > 128 || strings.ContainsAny(*receipt.UpstreamRequestID, "\r\n\x00")) ||
		!slices.Contains([]string{AgentGatewayCallCommitStatePending, AgentGatewayCallCommitStateUnknown, AgentGatewayCallCommitStateApplied, AgentGatewayCallCommitStateRefunded}, receipt.FundingState) ||
		!(slices.Contains([]string{AgentGatewayCallCommitStatePending, AgentGatewayCallCommitStateUnknown, AgentGatewayCallCommitStateApplied, AgentGatewayCallCommitStateRefunded}, receipt.TokenState) || cmd.Identity.WalletFunding && receipt.TokenState == AgentGatewayCallCommitStateNotApplicable) {
		return empty, ErrAgentModelBrokerInvalid
	}
	if _, transactional := tx.Statement.ConnPool.(gorm.TxCommitter); !transactional {
		return empty, ErrAgentModelBrokerInvalid
	}
	// Finishing an unknown call makes its Run terminal. Serialize that slot
	// change with claim/release using the same Workspace -> Run lock order.
	scope := agenttypes.AgentRunJournalScope{TeamID: cmd.Identity.TeamID, WorkspaceID: cmd.Identity.WorkspaceID, RunID: cmd.Identity.RunID}
	workspace, _, err := lockAgentRunLeaseWorkspace(tx, scope)
	if err != nil {
		return empty, err
	}
	run, step, err := lockAgentRunLedger(tx, cmd.Identity)
	if err != nil {
		return empty, err
	}
	now := time.Now().UnixMilli()
	if !agentLedgerFenceValid(run, cmd.LeaseOwner, cmd.Identity.LeaseEpoch, true, now) {
		return empty, ErrAgentRunLedgerState
	}
	var call AgentGatewayCall
	err = lockForUpdate(tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard})).
		Where("team_id = ? AND workspace_id = ? AND run_id = ? AND step_id = ? AND "+agentWorkspaceExactColumn(tx, "logical_call_id")+" = ? AND attempt = ?", run.TeamID, run.WorkspaceID, run.ID, step.ID, cmd.Identity.LogicalCallID, 1).Take(&call).Error
	if err != nil {
		return empty, err
	}
	if !agentLedgerCallMatches(&call, cmd.Identity) || step.LogicalCallID == nil || *step.LogicalCallID != call.LogicalCallID {
		return empty, ErrAgentRunLedgerConflict
	}
	reservation, err := lockAgentLedgerReservation(tx, &call)
	if err != nil {
		return empty, err
	}
	confirmed := receipt.ActualQuota != nil && receipt.FundingState == AgentGatewayCallCommitStateApplied && agentAccountTokenSettlementConfirmed(cmd.Identity.WalletFunding, receipt.TokenState)
	if receipt.FundingSource != "" && !AgentRunFundingSourceMatches(cmd.Identity.FundingTeamID(), receipt.FundingSource) {
		return empty, ErrAgentModelBrokerInvalid
	}
	if call.State == AgentGatewayCallStateSettled {
		if !confirmed || !agentJournalPointerEqual(call.ActualQuota, receipt.ActualQuota) || !agentJournalPointerEqual(call.PreconsumeQuota, receipt.PreconsumeQuota) ||
			!agentJournalPointerEqual(call.ConsumeLogID, receipt.ConsumeLogID) || !agentJournalPointerEqual(call.ChannelID, receipt.ChannelID) ||
			!agentBrokerStringPointerEqual(call.UpstreamRequestID, receipt.UpstreamRequestID) || call.FundingSource == nil || *call.FundingSource != receipt.FundingSource ||
			call.FundingState != receipt.FundingState || call.TokenState != receipt.TokenState || call.UsageJSON == nil || *call.UsageJSON != receipt.UsageJSON ||
			call.PricingSnapshotJSON == nil || *call.PricingSnapshotJSON != receipt.PricingSnapshotJSON || call.RespondedAt == nil || *call.RespondedAt != receipt.RespondedAt {
			return empty, ErrAgentRunLedgerConflict
		}
		return replayAgentLedgerEvent(tx, run, step, &call, reservation, cmd.EventKey, "model_call.settled")
	}
	if call.State != AgentGatewayCallStateDispatched || call.DispatchedAt == nil || *call.DispatchedAt < 1 || *call.DispatchedAt > now || call.ActualQuota != nil || call.SettledAt != nil ||
		step.Status != AgentRunStepStatusRunning || step.LeaseEpoch != run.LeaseEpoch || reservation.Status != AgentBudgetReservationStatusReserved || reservation.SettledQuota != nil || reservation.SettledAt != nil || reservation.ReleasedAt != nil ||
		reservation.EstimatedQuota < 0 || reservation.EstimatedQuota > common.MaxQuota || run.BudgetReservedQuota < reservation.EstimatedQuota || run.BudgetReservedQuota > common.MaxQuota || run.BudgetConsumedQuota < 0 || run.BudgetConsumedQuota > common.MaxQuota ||
		call.Revision < 1 || call.Revision >= agenttypes.MaxSafeInteger || reservation.Revision < 1 || reservation.Revision >= agenttypes.MaxSafeInteger {
		return empty, ErrAgentRunLedgerState
	}
	callUpdates := map[string]any{"funding_state": receipt.FundingState, "token_state": receipt.TokenState}
	if receipt.PreconsumeQuota != nil {
		callUpdates["preconsume_quota"] = *receipt.PreconsumeQuota
	}
	if receipt.ChannelID != nil {
		callUpdates["channel_id"] = *receipt.ChannelID
	}
	if receipt.UpstreamRequestID != nil {
		callUpdates["upstream_request_id"] = *receipt.UpstreamRequestID
	}
	if receipt.ConsumeLogID != nil {
		callUpdates["consume_log_id"] = *receipt.ConsumeLogID
	}
	if receipt.FundingSource != "" {
		callUpdates["funding_source"] = receipt.FundingSource
	}
	// An unknown financial outcome may still have a verified response, usage
	// or price observation. Preserve those bounded facts for reconciliation;
	// none of them supplies or finalizes the call's unknown monetary amount.
	if receipt.UsageJSON != "" {
		if !agentLedgerJSONObjectValid(receipt.UsageJSON) {
			return empty, ErrAgentModelBrokerInvalid
		}
		callUpdates["usage_json"] = receipt.UsageJSON
	}
	if receipt.PricingSnapshotJSON != "" {
		if !agentLedgerJSONObjectValid(receipt.PricingSnapshotJSON) {
			return empty, ErrAgentModelBrokerInvalid
		}
		callUpdates["pricing_snapshot_json"] = receipt.PricingSnapshotJSON
	}
	if receipt.RespondedAt != 0 {
		if receipt.RespondedAt < *call.DispatchedAt || receipt.RespondedAt > now {
			return empty, ErrAgentModelBrokerInvalid
		}
		callUpdates["responded_at"] = receipt.RespondedAt
	}
	if !confirmed {
		// Preserve separate known funding/Token observations before applying the
		// existing conservative unknown transition. No final amount is invented.
		callUpdates["revision"], callUpdates["updated_at"] = call.Revision+1, now
		changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentGatewayCall{}).
			Where("id = ? AND run_id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND "+agentWorkspaceExactColumn(tx, "state")+" = ?", call.ID, run.ID, run.TeamID, run.WorkspaceID, call.Revision, AgentGatewayCallStateDispatched).Updates(callUpdates)
		if changed.Error != nil {
			return empty, changed.Error
		}
		if changed.RowsAffected != 1 {
			return empty, ErrAgentRunLedgerConflict
		}
		result, err := MarkAgentModelCallOutcomeUnknown(tx, cmd)
		if err != nil {
			return empty, err
		}
		// Count the committed-in-this-transaction statuses, not the prior
		// projection minus one. Other terminal Runs may have left it stale.
		var active int64
		if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Model(&AgentRun{}).
			Where("team_id = ? AND workspace_id = ? AND status IN ?", scope.TeamID, scope.WorkspaceID, []string{AgentRunStatusRunning, AgentRunStatusCancelling}).Count(&active).Error; err != nil {
			return empty, err
		}
		if err := writeAgentRunLeaseSlotCount(tx, workspace, active); err != nil {
			return empty, err
		}
		return result, nil
	}
	actual := *receipt.ActualQuota
	if receipt.RespondedAt < *call.DispatchedAt || receipt.RespondedAt > now || !agentLedgerJSONObjectValid(receipt.UsageJSON) || !agentLedgerJSONObjectValid(receipt.PricingSnapshotJSON) ||
		!AgentRunFundingSourceMatches(cmd.Identity.FundingTeamID(), receipt.FundingSource) || actual > common.MaxQuota-run.BudgetConsumedQuota {
		return empty, ErrAgentModelBrokerInvalid
	}
	// A trusted observation may exceed its estimate; keep the actual charge.
	// strict-bound violations stop later work and retain reconciliation status.
	callUpdates["state"], callUpdates["actual_quota"], callUpdates["responded_at"], callUpdates["settled_at"], callUpdates["reconcile_status"] = AgentGatewayCallStateSettled, actual, receipt.RespondedAt, now, AgentGatewayCallReconcileConfirmed
	callUpdates["usage_json"], callUpdates["pricing_snapshot_json"] = receipt.UsageJSON, receipt.PricingSnapshotJSON
	callUpdates["revision"], callUpdates["updated_at"] = call.Revision+1, now
	changed := tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentGatewayCall{}).
		Where("id = ? AND run_id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND "+agentWorkspaceExactColumn(tx, "state")+" = ?", call.ID, run.ID, run.TeamID, run.WorkspaceID, call.Revision, AgentGatewayCallStateDispatched).Updates(callUpdates)
	if changed.Error != nil {
		return empty, changed.Error
	}
	if changed.RowsAffected != 1 {
		return empty, ErrAgentRunLedgerConflict
	}
	changed = tx.Session(&gorm.Session{NewDB: true, SkipHooks: true, Logger: logger.Discard}).Model(&AgentBudgetReservation{}).
		Where("id = ? AND run_id = ? AND team_id = ? AND workspace_id = ? AND revision = ? AND "+agentWorkspaceExactColumn(tx, "status")+" = ?", reservation.ID, run.ID, run.TeamID, run.WorkspaceID, reservation.Revision, AgentBudgetReservationStatusReserved).
		Updates(map[string]any{"status": AgentBudgetReservationStatusSettled, "settled_quota": actual, "settled_at": now, "updated_at": now, "revision": reservation.Revision + 1})
	if changed.Error != nil {
		return empty, changed.Error
	}
	if changed.RowsAffected != 1 {
		return empty, ErrAgentRunLedgerConflict
	}
	if err := updateAgentLedgerStep(tx, step, map[string]any{"status": AgentRunStepStatusSucceeded, "finished_at": now}); err != nil {
		return empty, err
	}
	sourceDigest := sha256.Sum256([]byte("agent-model-gateway-settled\x00" + call.GatewayRequestID + "\x00" + call.LogicalCallID + "\x001"))
	source, _ := common.Marshal(map[string]any{"schema_version": 1, "gateway_request_id": call.GatewayRequestID, "gateway_call_id": strconv.FormatInt(call.ID, 10)})
	item := AgentUsageItem{TeamID: run.TeamID, WorkspaceID: run.WorkspaceID, RunID: run.ID, StepID: step.ID, GatewayCallID: &call.ID, LogicalCallID: call.LogicalCallID,
		SourceKind: AgentUsageItemSourceKindModel, SourceEventKey: hex.EncodeToString(sourceDigest[:]), ItemKind: AgentUsageItemKindCharge, Quota: actual,
		QuantityJSON: receipt.UsageJSON, PriceSnapshotJSON: receipt.PricingSnapshotJSON, SourceRefJSON: string(source), OccurredAt: receipt.RespondedAt}
	if err := tx.Session(&gorm.Session{NewDB: true, Logger: logger.Discard}).Create(&item).Error; err != nil {
		return empty, err
	}
	updates := map[string]any{"budget_reserved_quota": run.BudgetReservedQuota - reservation.EstimatedQuota, "budget_consumed_quota": run.BudgetConsumedQuota + actual, "usage_state": "final"}
	if actual > reservation.EstimatedQuota || run.BudgetConsumedQuota+actual > run.BudgetLimitQuota {
		updates["usage_state"], updates["requires_reconcile"], updates["error_code"] = "reconciliation_required", 1, "MODEL_BUDGET_BOUND_EXCEEDED"
	}
	call.State, reservation.Status = AgentGatewayCallStateSettled, AgentBudgetReservationStatusSettled
	return appendAgentLedgerEvent(tx, run, step, &call, reservation, cmd.EventKey, "model_call.settled", cmd.LeaseOwner, true, 0, updates)
}

func agentBrokerStringPointerEqual(left, right *string) bool {
	return left == nil && right == nil || left != nil && right != nil && *left == *right
}
