package agentrun

import (
	"context"
	"errors"

	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// BrokerRepository is available only to the protected broker host. It derives
// tenant and parent Token references from persisted Runs, never HTTP headers.
type BrokerRepository struct{ db *gorm.DB }

func NewBrokerRepository(db *gorm.DB) *BrokerRepository { return &BrokerRepository{db: db} }

func (repo *BrokerRepository) ReadFacts(ctx context.Context, ref agenttypes.ModelBrokerRef) (agenttypes.ModelBrokerFacts, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return agenttypes.ModelBrokerFacts{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	facts, err := model.ReadAgentModelBrokerFacts(repo.db.WithContext(ctx), ref)
	if err != nil {
		return agenttypes.ModelBrokerFacts{}, brokerError(err)
	}
	return facts, nil
}

func (repo *BrokerRepository) AuthorizeCall(ctx context.Context, ref agenttypes.ModelBrokerRef, identity agenttypes.ModelCallIdentity, modelName, configHash string) error {
	if agenttypes.ValidateModelCallIdentity(identity) != nil {
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	facts, err := repo.ReadFacts(ctx, ref)
	if err != nil {
		return err
	}
	if !model.AgentModelBrokerIdentityMatches(facts.Identity, identity) || facts.ModelName != modelName || facts.ConfigHash != configHash {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return nil
}

// ResolveFundingKey is a gateway-local boundary. The result must remain inside
// the host relay authentication chain and must never reach a worker or logger.
func (repo *BrokerRepository) ResolveFundingKey(ctx context.Context, ref agenttypes.ModelBrokerRef, identity agenttypes.ModelCallIdentity, modelName, configHash string) (string, error) {
	if repo == nil || repo.db == nil || ctx == nil {
		return "", agenttypes.NewError(agenttypes.InternalError, nil)
	}
	key, err := model.ResolveAgentModelBrokerFundingKey(repo.db.WithContext(ctx), ref, identity, modelName, configHash)
	if err != nil {
		return "", brokerError(err)
	}
	return key, nil
}

// Reservation and dispatch recheck live facts within the same transaction as
// the durable intent. The host must also verify its short-lived capability and
// the current certified full-call quote before calling these internal methods.
func (repo *BrokerRepository) ReserveModelCall(ctx context.Context, intent agenttypes.ModelCallReservationIntent) (agenttypes.ModelCallLedgerResult, error) {
	return repo.withBroker(ctx, func(tx *gorm.DB) (agenttypes.ModelCallLedgerResult, error) {
		ref := agenttypes.ModelBrokerRef{RunID: intent.Identity.RunID, StepID: intent.Identity.StepID, LeaseOwner: intent.LeaseOwner, LeaseEpoch: intent.Identity.LeaseEpoch}
		facts, err := model.ReadAgentModelBrokerFacts(tx, ref)
		if err != nil {
			return agenttypes.ModelCallLedgerResult{}, err
		}
		if !model.AgentModelBrokerIdentityMatches(facts.Identity, intent.Identity) || facts.ModelName != intent.ModelName || facts.ConfigHash != intent.ConfigHash {
			return agenttypes.ModelCallLedgerResult{}, model.ErrAgentModelBrokerDenied
		}
		if intent.Limits.MaxCostQuota > facts.RunLimits.MaxCostQuota || intent.Limits.ExecutionBudgetMS > facts.RunLimits.ExecutionBudgetMS || intent.Limits.MaxSteps > facts.RunLimits.MaxSteps || intent.Limits.MaxOutputTokens > facts.RunLimits.MaxOutputTokens {
			return agenttypes.ModelCallLedgerResult{}, model.ErrAgentModelBrokerDenied
		}
		if facts.AvailableQuota <= 0 || intent.UpperBoundQuota > facts.AvailableQuota {
			return agenttypes.ModelCallLedgerResult{}, model.ErrAgentRunLedgerBudget
		}
		return model.ReserveAgentModelCall(tx, intent)
	})
}

func (repo *BrokerRepository) MarkDispatched(ctx context.Context, cmd agenttypes.ModelCallLedgerCommand) (agenttypes.ModelCallLedgerResult, error) {
	return repo.withBroker(ctx, func(tx *gorm.DB) (agenttypes.ModelCallLedgerResult, error) {
		facts, err := model.ReadAgentModelBrokerFacts(tx, agenttypes.ModelBrokerRef{RunID: cmd.Identity.RunID, StepID: cmd.Identity.StepID, LeaseOwner: cmd.LeaseOwner, LeaseEpoch: cmd.Identity.LeaseEpoch})
		if err != nil {
			return agenttypes.ModelCallLedgerResult{}, err
		}
		if !model.AgentModelBrokerIdentityMatches(facts.Identity, cmd.Identity) {
			return agenttypes.ModelCallLedgerResult{}, model.ErrAgentModelBrokerDenied
		}
		return model.MarkAgentModelCallDispatched(tx, cmd)
	})
}

func (repo *BrokerRepository) ReleaseUnissued(ctx context.Context, cmd agenttypes.ModelCallLedgerCommand) (agenttypes.ModelCallLedgerResult, error) {
	return repo.withBroker(ctx, func(tx *gorm.DB) (agenttypes.ModelCallLedgerResult, error) {
		return model.ReleaseAgentModelCallUnissued(tx, cmd)
	})
}

func (repo *BrokerRepository) MarkOutcomeUnknown(ctx context.Context, cmd agenttypes.ModelCallLedgerCommand) (agenttypes.ModelCallLedgerResult, error) {
	return repo.withBroker(ctx, func(tx *gorm.DB) (agenttypes.ModelCallLedgerResult, error) {
		return model.MarkAgentModelCallOutcomeUnknown(tx, cmd)
	})
}

func (repo *BrokerRepository) Finish(ctx context.Context, receipt agenttypes.ModelBrokerReceipt) (agenttypes.ModelCallLedgerResult, error) {
	return repo.withBroker(ctx, func(tx *gorm.DB) (agenttypes.ModelCallLedgerResult, error) {
		return model.FinishAgentModelBrokerCall(tx, receipt)
	})
}

func (repo *BrokerRepository) withBroker(ctx context.Context, apply func(*gorm.DB) (agenttypes.ModelCallLedgerResult, error)) (agenttypes.ModelCallLedgerResult, error) {
	var result agenttypes.ModelCallLedgerResult
	if repo == nil || repo.db == nil || ctx == nil {
		return result, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	err := model.WithAgentRunJournal(repo.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}), func(tx *gorm.DB) error {
		var err error
		result, err = apply(tx)
		return err
	})
	if err != nil {
		return agenttypes.ModelCallLedgerResult{}, brokerError(err)
	}
	return result, nil
}

func brokerError(err error) error {
	switch {
	case errors.Is(err, model.ErrAgentModelBrokerInvalid):
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	case errors.Is(err, model.ErrAgentModelBrokerDenied):
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	case errors.Is(err, model.ErrAgentRunLedgerConflict):
		return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
	case errors.Is(err, model.ErrAgentRunLedgerState):
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	case errors.Is(err, model.ErrAgentRunLedgerBudget):
		return agenttypes.NewError(agenttypes.BudgetExceeded, nil)
	case errors.Is(err, model.ErrAgentRunLedgerInvalid), errors.Is(err, model.ErrAgentBudgetReservationInvalid), errors.Is(err, model.ErrAgentGatewayCallInvalid), errors.Is(err, model.ErrAgentUsageItemInvalid):
		return agenttypes.NewError(agenttypes.InvalidArgument, nil)
	default:
		return journalError(err)
	}
}
