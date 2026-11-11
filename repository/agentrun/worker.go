package agentrun

import (
	"context"
	"errors"
	"sync/atomic"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// WorkerRepository adapts trusted process-local worker commands. Its lease
// values are fencing references, not model-call admission or user credentials.
type WorkerRepository struct {
	db            *gorm.DB
	controlCursor atomic.Int64
}

func NewWorkerRepository(db *gorm.DB) *WorkerRepository { return &WorkerRepository{db: db} }

var _ application.WorkerRepository = (*WorkerRepository)(nil)
var _ application.WorkerTerminalRepository = (*WorkerRepository)(nil)
var _ application.WorkerControlRepository = (*WorkerRepository)(nil)

func workerError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, context.Canceled):
		return context.Canceled
	case errors.Is(err, context.DeadlineExceeded):
		return context.DeadlineExceeded
	case errors.Is(err, gorm.ErrRecordNotFound):
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	case errors.Is(err, model.ErrAgentRunLeaseInvalid):
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	case errors.Is(err, model.ErrAgentRunLeaseState), errors.Is(err, model.ErrAgentRunLeaseConflict), errors.Is(err, model.ErrAgentRunJournalState), errors.Is(err, model.ErrAgentRunJournalConflict):
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	default:
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
}

func (repo *WorkerRepository) Claim(ctx context.Context, owner string, leaseMS int64) (*agenttypes.AgentRunLease, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return nil, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	lease, err := model.ClaimAgentRun(ctx, repo.db, owner, leaseMS)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return lease, workerError(err)
}

func (repo *WorkerRepository) Renew(ctx context.Context, lease agenttypes.AgentRunLease, leaseMS int64) (*agenttypes.AgentRunLease, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return nil, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	renewed, err := model.RenewAgentRunLease(ctx, repo.db, lease, leaseMS)
	return renewed, workerError(err)
}

func (repo *WorkerRepository) Release(ctx context.Context, lease agenttypes.AgentRunLease) error {
	if repo == nil || repo.db == nil || ctx == nil {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	return workerError(model.ReleaseAgentRunLease(ctx, repo.db, lease))
}

func (repo *WorkerRepository) Terminal(ctx context.Context, lease agenttypes.AgentRunLease) (bool, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return false, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	terminal, err := model.AgentTextExecutionTerminal(repo.db.WithContext(ctx), lease)
	return terminal, workerError(err)
}

func (repo *WorkerRepository) Control(ctx context.Context, lease agenttypes.AgentRunLease) (agenttypes.AgentRunControl, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return agenttypes.AgentRunControl{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	control, err := model.ReadAgentRunControl(ctx, repo.db, lease)
	return control, workerError(err)
}

func (repo *WorkerRepository) Sweep(ctx context.Context) error {
	if repo == nil || repo.db == nil || ctx == nil {
		return agenttypes.NewError(agenttypes.InternalError, nil)
	}
	next, err := model.SweepAgentRunControlBatch(ctx, repo.db, 100, repo.controlCursor.Load())
	if err == nil {
		repo.controlCursor.Store(next)
	}
	return workerError(err)
}
