package agentrun

import (
	"context"
	"errors"
	"math"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type QueryRepository struct {
	db      *gorm.DB
	session model.AuthSessionIdentity
	token   model.AgentModelTokenIdentity
}

func NewSessionQueryRepository(db *gorm.DB, identity model.AuthSessionIdentity) *QueryRepository {
	return &QueryRepository{db: db, session: identity}
}

func NewTokenQueryRepository(db *gorm.DB, identity model.AgentModelTokenIdentity) *QueryRepository {
	return &QueryRepository{db: db, token: identity}
}

var _ application.RunQueryRepository = (*QueryRepository)(nil)

func (repo *QueryRepository) database(ctx context.Context) (*gorm.DB, error) {
	if repo == nil || repo.db == nil || ctx == nil || repo.db.Statement == nil || repo.db.Statement.ConnPool == nil {
		return nil, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	if _, transactional := repo.db.Statement.ConnPool.(gorm.TxCommitter); transactional {
		return nil, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	return repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), nil
}

func (repo *QueryRepository) List(ctx context.Context, workspaceID int64, query application.RunListQuery) (application.RunPage, error) {
	db, err := repo.database(ctx)
	if err != nil {
		return application.RunPage{}, err
	}
	if repo.token.Valid() {
		return application.RunPage{}, agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	access, err := agent.AuthorizeWorkspace(ctx, db, repo.session, workspaceID, agent.RunRead)
	if err != nil {
		return application.RunPage{}, err
	}
	offset, err := query.Page.Offset()
	if err != nil || offset > math.MaxInt {
		return application.RunPage{}, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	runs, total, err := model.ListAgentRunRecords(db, access.Scope, model.AgentRunReadFilter{
		AgentID: query.AgentID, UserID: query.UserID, Status: query.Status, Mode: query.Mode, From: query.From, To: query.To,
		Offset: int(offset), Limit: query.Page.PageSize(), Sort: query.Page.Sort(),
	})
	if err != nil {
		return application.RunPage{}, agenttypes.NewError(agenttypes.InternalError, err)
	}
	if _, err := agent.AuthorizeWorkspace(ctx, db, repo.session, workspaceID, agent.RunRead); err != nil {
		return application.RunPage{}, err
	}
	items := make([]application.RunSummary, 0, len(runs))
	for i := range runs {
		items = append(items, runReadSummary(&runs[i]))
	}
	return application.RunPage{Items: items, Total: total, Page: query.Page.Page(), PageSize: query.Page.PageSize()}, nil
}

// authorizeRunRead always consults the current main database. Platform switches
// gate admission only; an exhausted wallet is not a credential revocation.
func (repo *QueryRepository) authorizeRunRead(ctx context.Context, db *gorm.DB, run *model.AgentRun, workspaceID int64) (bool, bool, error) {
	if repo.token.Valid() {
		if workspaceID != 0 {
			return false, false, agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		facts, err := model.LoadAgentRunTokenReadFacts(db, repo.token, run.WorkspaceID, "run:read")
		if errors.Is(err, gorm.ErrRecordNotFound) || errors.Is(err, model.ErrTokenInvalid) {
			return false, false, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		if err != nil {
			return false, false, agenttypes.NewError(agenttypes.InternalError, err)
		}
		if facts.TeamID != run.TeamID || facts.WorkspaceID == nil || *facts.WorkspaceID != run.WorkspaceID || facts.ArchivedAt != nil ||
			!slices.Contains([]string{model.AgentWorkspaceStatusActive, model.AgentWorkspaceStatusSuspended}, facts.WorkspaceStatus) ||
			run.CallerTokenID == nil || *run.CallerTokenID != facts.TokenID {
			return false, false, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		role := ""
		if facts.TeamOwnerUserID != nil && *facts.TeamOwnerUserID == facts.UserID && facts.TeamMemberRole == model.TeamRoleOwner {
			role = model.AgentWorkspaceRoleAdmin
		} else if facts.TeamOwnerUserID != nil && *facts.TeamOwnerUserID != facts.UserID && facts.TeamMemberRole == model.TeamRoleMember && facts.MemberStatus == model.AgentWorkspaceMemberStatusActive {
			role = facts.MemberRole
		}
		if !slices.Contains([]string{model.AgentWorkspaceRoleAdmin, model.AgentWorkspaceRoleDeveloper, model.AgentWorkspaceRoleOperator}, role) {
			return false, false, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		if facts.GrantID == nil || facts.GrantScope != "run:read" || facts.GrantStatus != model.AgentTokenGrantStatusActive ||
			!model.ValidAgentTokenGrantVersion(facts.GrantStatus, facts.GrantRevision, facts.GrantCreatedAt, facts.GrantUpdatedAt, facts.GrantExpiresAt, facts.GrantRevokedAt) ||
			(facts.GrantExpiresAt != nil && *facts.GrantExpiresAt <= time.Now().UnixMilli()) {
			return false, false, agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		return true, true, nil
	}
	if workspaceID <= 0 {
		return false, false, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	access, err := agent.AuthorizeWorkspace(ctx, db, repo.session, workspaceID, agent.RunRead)
	if err != nil {
		return false, false, err
	}
	if access.Scope.TeamID != run.TeamID || access.Scope.WorkspaceID != run.WorkspaceID {
		return false, false, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	// No explicit shares exist yet. Developer access to content and usage is
	// limited to their own Runs; operators/viewers receive metadata only.
	content := access.Role == model.AgentWorkspaceRoleAdmin || access.Role == model.AgentWorkspaceRoleDeveloper && access.UserID == run.CreatedBy
	return content, content, nil
}

func (repo *QueryRepository) read(ctx context.Context, workspaceID, runID int64) (*gorm.DB, *model.AgentRun, bool, bool, error) {
	db, err := repo.database(ctx)
	if err != nil {
		return nil, nil, false, false, err
	}
	run, err := model.ReadAgentRun(db, workspaceID, runID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, false, false, agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	if err != nil {
		return nil, nil, false, false, agenttypes.NewError(agenttypes.InternalError, err)
	}
	content, usage, err := repo.authorizeRunRead(ctx, db, run, workspaceID)
	return db, run, content, usage, err
}

func (repo *QueryRepository) Detail(ctx context.Context, workspaceID, runID int64) (application.RunDetail, error) {
	db, run, content, usage, err := repo.read(ctx, workspaceID, runID)
	if err != nil {
		return application.RunDetail{}, err
	}
	detail := application.RunDetail{RunSummary: runReadSummary(run), ContentAllowed: content, UsageAllowed: usage,
		Limits: application.RunLimits{MaxSteps: int64(run.MaxSteps), MaxModelCalls: int64(run.MaxModelCalls), MaxToolCalls: int64(run.MaxToolCalls), TimeoutSeconds: run.ExecutionBudgetMS / 1000, MaxCostQuota: run.BudgetLimitQuota}}
	if content && run.ResultJSON != nil {
		object, decodeErr := common.UnmarshalJSONObjectStrict([]byte(*run.ResultJSON))
		var text string
		if decodeErr != nil || common.Unmarshal(object["text"], &text) != nil {
			return application.RunDetail{}, agenttypes.NewError(agenttypes.InternalError, nil)
		}
		// The application enforces the public inline limit and returns 413;
		// never silently replace an oversized persisted result with null.
		detail.ResultText = &text
	}
	if usage {
		detail.ConsumedQuota, detail.ReservedQuota = &run.BudgetConsumedQuota, &run.BudgetReservedQuota
		detail.CallerTokenID = run.CallerTokenID
		if run.FundingTokenID > 0 {
			detail.FundingTokenID = &run.FundingTokenID
		}
	}
	currentContent, currentUsage, err := repo.authorizeRunRead(ctx, db, run, workspaceID)
	if err != nil {
		return application.RunDetail{}, err
	}
	// A role downgrade may preserve metadata visibility. Never return content
	// assembled under the older, broader permission in that case.
	detail.ContentAllowed = detail.ContentAllowed && currentContent
	detail.UsageAllowed = detail.UsageAllowed && currentUsage
	if !detail.ContentAllowed {
		detail.ResultText = nil
	}
	if !detail.UsageAllowed {
		detail.ConsumedQuota, detail.ReservedQuota = nil, nil
		detail.FundingTokenID, detail.CallerTokenID = nil, nil
	}
	return detail, nil
}

func (repo *QueryRepository) Events(ctx context.Context, workspaceID, runID, after int64, limit int) (application.RunEventBatch, error) {
	db, run, _, _, err := repo.read(ctx, workspaceID, runID)
	if err != nil {
		return application.RunEventBatch{}, err
	}
	if after < 0 || after > run.LastEventSeq || limit < 1 || limit > 100 {
		return application.RunEventBatch{}, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	records, err := model.ReadAgentRunEventRecords(db, run, after, limit)
	if err != nil {
		return application.RunEventBatch{}, agenttypes.NewError(agenttypes.InternalError, err)
	}
	batch := application.RunEventBatch{RunID: run.ID, LastSeq: run.LastEventSeq, ThroughSeq: after, Terminal: model.IsAgentRunTerminal(run.Status), Events: []application.RunEvent{}}
	// No journal pruning is implemented. RetainedAfterSeq stays zero, and gaps
	// (including admin-only events) must never be invented into expired cursors.
	for _, record := range records {
		batch.ThroughSeq = record.Seq
		if record.Visibility != model.AgentRunEventVisibilityUser {
			continue
		}
		event := application.RunEvent{Seq: record.Seq, CreatedAt: record.CreatedAt, Type: record.EventType, StepID: record.StepID}
		object, err := common.UnmarshalJSONObjectStrict([]byte(record.PayloadJSON))
		if err != nil {
			return application.RunEventBatch{}, agenttypes.NewError(agenttypes.InternalError, nil)
		}
		var status, stepStatus, callState, reservationState, code string
		_ = common.Unmarshal(object["status"], &status)
		_ = common.Unmarshal(object["step_status"], &stepStatus)
		_ = common.Unmarshal(object["call_state"], &callState)
		_ = common.Unmarshal(object["reservation_state"], &reservationState)
		_ = common.Unmarshal(object["error_code"], &code)
		if model.ValidAgentRunStatus(status) {
			event.Status = status
		}
		if slices.Contains([]string{"pending", "running", "waiting_approval", "succeeded", "failed", "cancelled", "outcome_unknown", "skipped"}, stepStatus) {
			event.StepStatus = stepStatus
		}
		if slices.Contains([]string{"prepared", "dispatched", "settled", "rejected", "failed", "cancelled", "outcome_unknown"}, callState) {
			event.CallState = callState
		}
		if slices.Contains([]string{"reserved", "settled", "released", "outcome_unknown"}, reservationState) {
			event.ReservationState = reservationState
		}
		if code != "" && agenttypes.NewError(agenttypes.ErrorCode(code), nil).Code() == agenttypes.ErrorCode(code) {
			value := agenttypes.ErrorCode(code)
			event.ErrorCode = &value
		}
		batch.Events = append(batch.Events, event)
	}
	if len(records) < limit {
		batch.ThroughSeq = run.LastEventSeq
	}
	if _, _, err := repo.authorizeRunRead(ctx, db, run, workspaceID); err != nil {
		return application.RunEventBatch{}, err
	}
	return batch, nil
}

func runReadSummary(run *model.AgentRun) application.RunSummary {
	result := application.RunSummary{ID: run.ID, WorkspaceID: run.WorkspaceID, AgentID: run.AgentID, AgentVersionID: run.AgentVersionID, CreatedBy: run.CreatedBy, Status: run.Status, Mode: run.Mode, UsageState: run.UsageState, CreatedAt: run.CreatedAt, StartedAt: run.StartedAt, FinishedAt: run.FinishedAt, StepCount: int64(run.StepCount), ModelCallCount: int64(run.ModelCallCount), ToolCallCount: int64(run.ToolCallCount)}
	if run.ErrorCode != nil && agenttypes.NewError(agenttypes.ErrorCode(*run.ErrorCode), nil).Code() == agenttypes.ErrorCode(*run.ErrorCode) {
		value := agenttypes.ErrorCode(*run.ErrorCode)
		result.ErrorCode = &value
	}
	return result
}
