package agentrun

import (
	"context"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type ControlRepository struct {
	db      *gorm.DB
	session model.AuthSessionIdentity
	token   model.AgentModelTokenIdentity
	public  bool
}

func NewSessionControlRepository(db *gorm.DB, identity model.AuthSessionIdentity) *ControlRepository {
	return &ControlRepository{db: db, session: identity}
}

func NewTokenControlRepository(db *gorm.DB, identity model.AgentModelTokenIdentity) *ControlRepository {
	return &ControlRepository{db: db, token: identity, public: true}
}

var _ application.RunControlRepository = (*ControlRepository)(nil)

func (repo *ControlRepository) Cancel(ctx context.Context, workspaceID, runID int64, reasonHash, requestID string) (agenttypes.RunCancellationResult, error) {
	var result agenttypes.RunCancellationResult
	if repo == nil || repo.db == nil || ctx == nil || ctx.Err() != nil {
		return result, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	if repo.public && !repo.token.Valid() {
		return result, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	if repo.public && workspaceID != 0 || !repo.public && workspaceID <= 0 {
		return result, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	db := repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	if repo.public {
		// The preliminary read supplies only an internal workspace reference.
		// The locked callback below re-reads and authorizes the actual Run.
		run, err := model.ReadAgentRun(db, 0, runID)
		if err != nil {
			return result, runControlError(err)
		}
		workspaceID = run.WorkspaceID
	}
	work := func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, grant *model.AgentRunTokenFacts) error {
		result = agenttypes.RunCancellationResult{}
		if facts == nil || facts.Workspace == nil {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		var run model.AgentRun
		if err := tx.Select("id", "team_id", "workspace_id", "created_by", "caller_token_id", "agent_id", "agent_version_id", "revision").
			Where("id = ? AND team_id = ? AND workspace_id = ?", runID, facts.TeamID, facts.Workspace.ID).Take(&run).Error; err != nil {
			return err
		}
		if err := agent.AuthorizeLockedRunCancellation(facts, &run); err != nil {
			return err
		}
		if repo.public && (grant == nil || run.CallerTokenID == nil || *run.CallerTokenID != repo.token.TokenID() || grant.TokenID != repo.token.TokenID() ||
			grant.TeamID != run.TeamID || grant.WorkspaceID == nil || *grant.WorkspaceID != run.WorkspaceID || grant.GrantScope != "run:cancel") {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		var err error
		result, err = model.RequestAgentRunCancellation(tx, agenttypes.AgentRunJournalScope{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, RunID: runID}, reasonHash)
		if err != nil || !result.Changed {
			return err
		}
		return model.RecordAgentRunCancellationAudit(tx, facts, &run, result, reasonHash, requestID, repo.public)
	}
	var err error
	if repo.public {
		err = model.WithAgentRunTokenCancellationFacts(db, repo.token, workspaceID, work)
	} else {
		err = model.WithAgentWorkspaceWriteFacts(db, repo.session, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error { return work(tx, facts, nil) })
	}
	if err != nil {
		return agenttypes.RunCancellationResult{}, runControlError(err)
	}
	projection, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	if _, err := model.ProjectWorkspaceAudit(projection, db, model.LOG_DB, 20); err != nil {
		common.SysError("Agent Run cancellation audit projection pending")
	}
	return result, nil
}

func runControlError(err error) error {
	var controlled *agenttypes.Error
	switch {
	case errors.As(err, &controlled):
		return controlled
	case errors.Is(err, model.ErrUserSessionInactive), errors.Is(err, model.ErrTokenInvalid):
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	case errors.Is(err, gorm.ErrRecordNotFound), errors.Is(err, model.ErrAgentRunReference):
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	case errors.Is(err, model.ErrAgentRunControlInvalid), errors.Is(err, model.ErrAgentRunJournalInvalid), errors.Is(err, model.ErrAgentRunLeaseInvalid):
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	case errors.Is(err, model.ErrAgentRunControlState), errors.Is(err, model.ErrAgentRunControlConflict), errors.Is(err, model.ErrAgentRunJournalState), errors.Is(err, model.ErrAgentRunJournalConflict), errors.Is(err, model.ErrAgentRunLeaseState), errors.Is(err, model.ErrAgentRunLeaseConflict):
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	default:
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
}
