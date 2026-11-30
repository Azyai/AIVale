package agentrun

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agent"
	definition "github.com/QuantumNous/new-api/service/agentdefinition/application"
	knowledge "github.com/QuantumNous/new-api/service/agentknowledge/application"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"

	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// ExecutionRepository persists one trusted fixed-release execution. It
// exposes neither generic Run updates nor a payment or credential interface.
type ExecutionRepository struct{ db *gorm.DB }

func NewExecutionRepository(db *gorm.DB) *ExecutionRepository {
	return &ExecutionRepository{db: db}
}

func (repo *ExecutionRepository) Start(ctx context.Context, lease agenttypes.AgentRunLease) (agenttypes.TextExecutionTask, error) {
	var task agenttypes.TextExecutionTask
	if repo == nil || repo.db == nil || ctx == nil {
		return task, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	db := repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard})
	// Read only a hint; the fixed version and current identity are rechecked
	// under the workspace transaction before any private content is loaded.
	var run model.AgentRun
	if err := db.Where("id = ? AND workspace_id = ? AND team_id = ?", lease.Fence.Scope.RunID, lease.Fence.Scope.WorkspaceID, lease.Fence.Scope.TeamID).Take(&run).Error; err != nil {
		return task, textExecutionError(err)
	}
	var version model.AgentVersion
	if err := db.Where("id = ? AND agent_id = ? AND workspace_id = ? AND team_id = ?", run.AgentVersionID, run.AgentID, run.WorkspaceID, run.TeamID).Take(&version).Error; err != nil {
		return task, textExecutionError(err)
	}
	config, err := definition.DecodeVersionConfiguration(definition.StoredVersionConfiguration{ConfigJSON: version.ConfigJSON, ConfigHash: version.ConfigHash, InputSchemaJSON: version.InputSchemaJSON, OutputSchemaJSON: version.OutputSchemaJSON}, definition.GatewayLimits{ExceedsMaxOutputTokens: func(uint) bool { return false }})
	if err != nil {
		return task, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	if len(config.KnowledgeBaseIDs) == 0 {
		err = model.WithAgentRunJournal(db, func(tx *gorm.DB) error {
			var e error
			task, e = model.StartAgentTextExecution(tx, lease)
			return e
		})
	} else {
		auth, e := model.ReadAgentRunExecutionAuth(&run)
		if e != nil || auth.SubjectType != "session" || auth.SchemaVersion < 2 {
			return task, agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		sv, e1 := strconv.ParseInt(auth.SessionVersion, 10, 64)
		uv, e2 := strconv.ParseInt(auth.UserAuthVersion, 10, 64)
		if e1 != nil || e2 != nil || int64(int(run.CreatedBy)) != run.CreatedBy {
			return task, agenttypes.NewError(agenttypes.PermissionDenied, nil)
		}
		identity := model.AuthSessionIdentity{SiteID: run.SiteID, UserID: int(run.CreatedBy), SessionID: auth.SessionID, SessionVersion: sv, UserAuthVersion: uv}
		withKnowledge := func(apply func(*gorm.DB, *model.AgentWorkspaceWriteFacts) error) error {
			return model.WithAgentWorkspaceWriteFacts(db, identity, run.WorkspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
				if facts.TeamID != run.TeamID {
					return agenttypes.NewError(agenttypes.PermissionDenied, nil)
				}
				if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
					return err
				}
				return apply(tx, facts)
			})
		}
		var snapshot []agenttypes.KnowledgeChunk
		var ranked agenttypes.KnowledgeSearchResult
		hybrid := retrieval.Enabled()
		if hybrid {
			control, e := model.ReadAgentRunControl(ctx, db, lease)
			if e != nil {
				return task, textExecutionError(e)
			}
			if control.CancelRequested || control.ExecutionDeadlineAt <= time.Now().UnixMilli() {
				return task, agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			var query string
			err = withKnowledge(func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
				var e error
				query, snapshot, e = agentKnowledgeCandidates(tx, facts, config.KnowledgeBaseIDs, run.InputJSON)
				return e
			})
			if err != nil {
				return task, textExecutionError(err)
			}
			retrievalCtx, cancel := context.WithDeadline(ctx, time.UnixMilli(control.ExecutionDeadlineAt))
			ranked = knowledge.Retrieve(retrievalCtx, db, run.WorkspaceID, query, snapshot, 4, 6000)
			cancel()
		}
		err = withKnowledge(func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
			var e error
			task, e = model.StartAgentTextExecution(tx, lease)
			if e != nil {
				return e
			}
			if task.ConfigHash != version.ConfigHash || task.ConfigJSON != version.ConfigJSON || task.InputJSON != run.InputJSON {
				return agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			if !hybrid {
				task.KnowledgeJSON, e = retrieveAgentKnowledge(tx, facts, config.KnowledgeBaseIDs, task.InputJSON)
				return e
			}
			query, current, e := agentKnowledgeCandidates(tx, facts, config.KnowledgeBaseIDs, task.InputJSON)
			if e != nil {
				return e
			}
			result := knowledge.CurrentRetrieval(ranked, query, snapshot, current, 4, 6000)
			task.KnowledgeJSON, e = knowledge.EncodeRunRetrieval(result)
			return e
		})
	}
	if err != nil {
		return agenttypes.TextExecutionTask{}, textExecutionError(err)
	}
	return task, nil
}

func (repo *ExecutionRepository) Finish(ctx context.Context, command agenttypes.TextExecutionFinish) (agenttypes.TextExecutionResult, error) {
	var result agenttypes.TextExecutionResult
	if repo == nil || repo.db == nil || ctx == nil {
		return result, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	err := model.WithAgentRunJournal(repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), func(tx *gorm.DB) error {
		var err error
		result, err = model.FinishAgentTextExecution(tx, command)
		return err
	})
	if err != nil {
		return agenttypes.TextExecutionResult{}, textExecutionError(err)
	}
	return result, nil
}

func textExecutionError(err error) error {
	var controlled *agenttypes.Error
	if errors.As(err, &controlled) {
		return controlled
	}
	switch {
	case errors.Is(err, model.ErrUserSessionInactive):
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	case errors.Is(err, model.ErrAgentTextExecutionInvalid):
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	case errors.Is(err, model.ErrAgentTextExecutionPending):
		return agenttypes.NewError(agenttypes.RequestInProgress, nil)
	case errors.Is(err, model.ErrAgentTextExecutionConflict):
		return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
	case errors.Is(err, model.ErrAgentTextExecutionState):
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	default:
		return brokerError(err)
	}
}

// retrieveAgentKnowledge reads only explicitly bound bases in the current locked
// workspace. The bounded JSON is transient and never written to run logs.
func retrieveAgentKnowledge(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, refs []string, input string) (string, error) {
	query, candidates, err := agentKnowledgeCandidates(tx, facts, refs, input)
	if err != nil {
		return "", err
	}
	return knowledge.EncodeRunRetrieval(knowledge.Rank(query, candidates, 4, 6000))
}

func agentKnowledgeCandidates(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts, refs []string, input string) (string, []agenttypes.KnowledgeChunk, error) {
	ids := make([]int64, 0, len(refs))
	for _, ref := range refs {
		n, err := strconv.ParseInt(ref, 10, 64)
		if err != nil {
			return "", nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
		ids = append(ids, n)
	}
	fields, err := common.UnmarshalJSONObjectStrict([]byte(input))
	if err != nil {
		return "", nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	query := ""
	for _, key := range []string{"text", "query", "question", "request", "input"} {
		if raw, ok := fields[key]; ok && common.Unmarshal(raw, &query) == nil && strings.TrimSpace(query) != "" {
			break
		}
		query = ""
	}
	if query == "" {
		return "", nil, agenttypes.NewInvalidArgument("input", "Knowledge retrieval requires a text question")
	}
	// Workflow's default form prefixes the question before its node instructions.
	if first, _, found := strings.Cut(query, "\n\nTask for this Agent:\n"); found {
		query = first
	}
	if len(query) > 2000 {
		query = query[:2000]
		for !utf8.ValidString(query) {
			query = query[:len(query)-1]
		}
	}
	candidates, err := model.ListAgentKnowledgeCandidates(tx, model.AgentScope{WorkspaceID: facts.Workspace.ID, TeamID: facts.TeamID}, ids)
	return query, candidates, err
}
