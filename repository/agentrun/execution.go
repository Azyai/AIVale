package agentrun

import (
	"context"
	"errors"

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
	err := model.WithAgentRunJournal(repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), func(tx *gorm.DB) error {
		var err error
		task, err = model.StartAgentTextExecution(tx, lease)
		return err
	})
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
	switch {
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
