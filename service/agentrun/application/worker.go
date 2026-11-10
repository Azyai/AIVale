package application

import (
	"context"
	"errors"
	"time"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

var ErrWorkerDrainTimeout = errors.New("agent worker drain deadline exceeded; lease retained")

type WorkerRepository interface {
	Claim(context.Context, string, int64) (*agenttypes.AgentRunLease, error)
	Renew(context.Context, agenttypes.AgentRunLease, int64) (*agenttypes.AgentRunLease, error)
	Release(context.Context, agenttypes.AgentRunLease) error
}

// WorkerTerminalRepository resolves completion racing a failed heartbeat. It
// must verify a durable terminal event for this exact execution fence.
type WorkerTerminalRepository interface {
	Terminal(context.Context, agenttypes.AgentRunLease) (bool, error)
}

// Execute must obey cancellation and fence every durable operation. A successful
// return means its own terminal/checkpoint transaction is already committed.
// The lease manager never fabricates a successful Run or retries model calls.
type WorkerExecutor interface {
	Execute(context.Context, agenttypes.AgentRunLease) error
}

type WorkerOptions struct {
	Owner         string
	LeaseDuration time.Duration
	PollInterval  time.Duration
	DrainTimeout  time.Duration
	CanClaim      func() bool
	Refresh       func(context.Context) error
}

type Worker struct {
	repository WorkerRepository
	executor   WorkerExecutor
	options    WorkerOptions
}

func (options WorkerOptions) Validate() error {
	if !agenttypes.RunLeaseOwnerValid(options.Owner) ||
		options.LeaseDuration < 3*time.Millisecond || options.LeaseDuration > 5*time.Minute || options.LeaseDuration%time.Millisecond != 0 ||
		options.PollInterval < time.Millisecond || options.PollInterval > time.Minute ||
		options.DrainTimeout < time.Millisecond || options.DrainTimeout > 10*time.Minute {
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	return nil
}

func NewWorker(repository WorkerRepository, executor WorkerExecutor, options WorkerOptions) (*Worker, error) {
	if repository == nil {
		return nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	if err := options.Validate(); err != nil {
		return nil, err
	}
	return &Worker{repository: repository, executor: executor, options: options}, nil
}

// Run has one local execution slot. SQL serializes workspace admission across
// processes. A missing executor or switch predicate always disables new claims.
// Cancellation stops intake first and gives an active executor bounded drain time.
func (worker *Worker) Run(ctx context.Context) error {
	if worker == nil || ctx == nil {
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	for {
		if ctx.Err() != nil {
			return nil
		}
		if worker.options.Refresh != nil {
			if err := worker.options.Refresh(ctx); err != nil {
				if ctx.Err() != nil {
					return nil
				}
				return err
			}
		}
		if worker.executor != nil && worker.options.CanClaim != nil && worker.options.CanClaim() {
			lease, err := worker.repository.Claim(ctx, worker.options.Owner, worker.options.LeaseDuration.Milliseconds())
			if err != nil {
				if ctx.Err() != nil {
					return nil
				}
				return err
			}
			if lease != nil {
				if err := worker.executeLease(ctx, *lease); err != nil {
					return err
				}
				continue
			}
		}
		timer := time.NewTimer(worker.options.PollInterval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil
		case <-timer.C:
		}
	}
}

func (worker *Worker) executeLease(stop context.Context, lease agenttypes.AgentRunLease) error {
	if lease.Fence.LeaseOwner != worker.options.Owner || lease.ExpiresAt > lease.DeadlineAt ||
		lease.ExpiresAt <= time.Now().UnixMilli() || lease.DeadlineAt <= time.Now().UnixMilli() {
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	// Intake cancellation is separate from execution cancellation. Heartbeats
	// continue while draining, and no new claim is made until this call returns.
	forcedDrain, finishDrain := context.WithCancel(context.WithoutCancel(stop))
	defer finishDrain()
	stopDrainWatch := context.AfterFunc(stop, func() {
		timer := time.NewTimer(worker.options.DrainTimeout)
		defer timer.Stop()
		select {
		case <-timer.C:
			finishDrain()
		case <-forcedDrain.Done():
		}
	})
	defer stopDrainWatch()
	job, cancel := context.WithDeadline(forcedDrain, time.UnixMilli(lease.DeadlineAt))
	defer cancel()
	if stop.Err() != nil {
		cancel()
		cleanup, done := context.WithTimeout(context.Background(), worker.options.DrainTimeout)
		defer done()
		return worker.repository.Release(cleanup, lease)
	}
	completed := make(chan error, 1)
	go func(receipt agenttypes.AgentRunLease) { completed <- worker.executor.Execute(job, receipt) }(lease)
	heartbeat := time.NewTicker(worker.options.LeaseDuration / 3)
	defer heartbeat.Stop()
	expires := time.NewTimer(time.Until(time.UnixMilli(lease.ExpiresAt)))
	defer expires.Stop()
	stopIntake, jobDone := stop.Done(), job.Done()
	var drain *time.Timer
	var drained <-chan time.Time
	var failure error
	defer func() {
		if drain != nil {
			drain.Stop()
		}
	}()
	for {
		select {
		case <-forcedDrain.Done():
			return ErrWorkerDrainTimeout
		case err := <-completed:
			if forcedDrain.Err() != nil {
				return ErrWorkerDrainTimeout
			}
			if failure != nil {
				if observer, ok := worker.repository.(WorkerTerminalRepository); ok && err == nil {
					cleanup, done := context.WithTimeout(forcedDrain, min(worker.options.DrainTimeout, 5*time.Second))
					terminal, observationErr := observer.Terminal(cleanup, lease)
					done()
					if forcedDrain.Err() != nil {
						return ErrWorkerDrainTimeout
					}
					if observationErr == nil && terminal {
						return nil
					}
				}
				return failure // An unconfirmed lost lease cannot release or write.
			}
			if err != nil {
				cleanup, done := context.WithTimeout(context.Background(), worker.options.DrainTimeout)
				defer done()
				// Only a fully side-effect-free lease may be requeued. Otherwise
				// keep its durable facts for recovery; never clear a reservation.
				if releaseErr := worker.repository.Release(cleanup, lease); releaseErr != nil {
					return releaseErr
				}
			}
			return err
		case <-stopIntake:
			stopIntake = nil
			drain = time.NewTimer(worker.options.DrainTimeout)
			drained = drain.C
		case <-jobDone:
			jobDone = nil
			failure = job.Err()
			heartbeat.Stop()
			if drain == nil {
				drain = time.NewTimer(worker.options.DrainTimeout)
				drained = drain.C
			}
		case <-expires.C:
			failure = agenttypes.NewError(agenttypes.InvalidState, nil)
			cancel()
			heartbeat.Stop()
		case <-heartbeat.C:
			renewal, done := context.WithDeadline(job, time.UnixMilli(lease.ExpiresAt))
			next, err := worker.repository.Renew(renewal, lease, worker.options.LeaseDuration.Milliseconds())
			done()
			if forcedDrain.Err() != nil {
				return ErrWorkerDrainTimeout
			}
			if err != nil || next == nil || next.Fence != lease.Fence || next.DeadlineAt != lease.DeadlineAt ||
				next.ExpiresAt <= time.Now().UnixMilli() || next.ExpiresAt > lease.DeadlineAt {
				failure = agenttypes.NewError(agenttypes.InvalidState, nil)
				cancel()
				heartbeat.Stop()
				continue
			}
			lease = *next
			expires.Reset(time.Until(time.UnixMilli(lease.ExpiresAt)))
		case <-drained:
			cancel()
			return ErrWorkerDrainTimeout // No release while an executor may still run.
		}
	}
}
