package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type ModelBrokerRepository interface {
	ReadFacts(context.Context, agenttypes.ModelBrokerRef) (agenttypes.ModelBrokerFacts, error)
	AuthorizeCall(context.Context, agenttypes.ModelBrokerRef, agenttypes.ModelCallIdentity, string, string) error
	ResolveFundingKey(context.Context, agenttypes.ModelBrokerRef, agenttypes.ModelCallIdentity, string, string) (string, error)
	Finish(context.Context, agenttypes.ModelBrokerReceipt) (agenttypes.ModelCallLedgerResult, error)
}

type ModelBrokerQuote struct {
	PricingHash         string `json:"-"`
	UpperBoundQuota     int64  `json:"-"`
	MaxInputTokens      uint64 `json:"-"`
	MaxCompletionTokens uint64 `json:"-"`
}

type ModelBrokerRelayRequest struct {
	Identity          agenttypes.ModelCallIdentity          `json:"-"`
	ModelName         string                                `json:"-"`
	Body              []byte                                `json:"-"`
	PricingHash       string                                `json:"-"`
	UpperBoundQuota   int64                                 `json:"-"`
	ResolveFundingKey func(context.Context) (string, error) `json:"-"`
}

type ModelBrokerRelayResult struct {
	StatusCode int                           `json:"-"`
	Body       []byte                        `json:"-"`
	Receipt    agenttypes.ModelBrokerReceipt `json:"-"`
}

type ModelBrokerGateway interface {
	QuoteRequest(context.Context, agenttypes.ModelCallIdentity, string, []byte) (ModelBrokerQuote, error)
	Relay(context.Context, ModelBrokerRelayRequest) (ModelBrokerRelayResult, error)
}

// ModelBrokerTextRequest is a trusted worker command. The HTTP adapter owns
// its strict wire format; neither this command nor a lease is authentication.
type ModelBrokerTextRequest struct {
	Ref             agenttypes.ModelBrokerRef `json:"-"`
	Messages        []ModelBrokerMessage      `json:"-"`
	MaxOutputTokens uint64                    `json:"-"`
}

type ModelBrokerMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type ModelBrokerPreparation struct {
	Capability       string `json:"-"`
	GatewayRequestID string `json:"-"`
	ExpiresAt        int64  `json:"-"`
}

type ModelBrokerResult struct {
	GatewayRequestID string `json:"-"`
	State            string `json:"-"`
	Body             []byte `json:"-"`
	Replayed         bool   `json:"-"`
}

// ModelBroker is assembled only behind authenticated service transport. A
// certificate fingerprint binds a capability to the issuing worker identity.
// The ledger's dispatch CAS, rather than process memory, prevents re-execution.
type ModelBroker struct {
	repo    ModelBrokerRepository
	ledger  ModelCallLedgerRepository
	gateway ModelBrokerGateway
	secret  []byte
	clock   func() int64
	ready   func(context.Context) error
	output  func(uint64) bool
}

func NewModelBroker(repo ModelBrokerRepository, ledger ModelCallLedgerRepository, gateway ModelBrokerGateway, secret []byte, ready func(context.Context) error, validOutput func(uint64) bool) (*ModelBroker, error) {
	if repo == nil || ledger == nil || gateway == nil || len(secret) < 32 || ready == nil || validOutput == nil {
		return nil, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return &ModelBroker{repo: repo, ledger: ledger, gateway: gateway, secret: append([]byte(nil), secret...), ready: ready, output: validOutput, clock: func() int64 { return time.Now().UnixMilli() }}, nil
}

func (broker *ModelBroker) Prepare(ctx context.Context, fingerprint string, request ModelBrokerTextRequest) (ModelBrokerPreparation, error) {
	var empty ModelBrokerPreparation
	if ctx == nil || broker == nil || ctx.Err() != nil || !budgetDigestValid(fingerprint) {
		return empty, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	if err := broker.ready(ctx); err != nil {
		return empty, budgetDependencyError(err)
	}
	facts, err := broker.repo.ReadFacts(ctx, request.Ref)
	if err != nil {
		return empty, err
	}
	body, err := broker.canonicalRequest(request, facts)
	if err != nil {
		return empty, err
	}
	identity := facts.Identity
	digest := sha256.Sum256(body)
	identity.RequestHash = hex.EncodeToString(digest[:])
	// IDs name the immutable logical step, not a network retry. A different
	// request for this step conflicts with the original durable call intent.
	id := sha256.Sum256([]byte("agent-model-v1:" + strconv.FormatInt(identity.TeamID, 10) + ":" + strconv.FormatInt(identity.RunID, 10) + ":" + strconv.FormatInt(identity.StepID, 10)))
	identity.LogicalCallID = "agcall_" + hex.EncodeToString(id[:24])
	identity.GatewayRequestID = "agreq_" + hex.EncodeToString(id[:24])
	if err := agenttypes.ValidateModelCallIdentity(identity); err != nil {
		return empty, err
	}
	// Pass the exact canonical bytes whose digest is already bound to the call.
	// A gateway must not obtain a price for a different or mutable request.
	quote, err := broker.gateway.QuoteRequest(ctx, identity, facts.ModelName, append([]byte(nil), body...))
	if err != nil {
		return empty, budgetDependencyError(err)
	}
	now := broker.clock()
	if quote.UpperBoundQuota < 0 || quote.UpperBoundQuota > common.MaxQuota || !budgetDigestValid(quote.PricingHash) || now < 1 || now > agenttypes.MaxSafeInteger-30000 {
		return empty, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	if facts.AvailableQuota <= 0 || quote.UpperBoundQuota > facts.AvailableQuota {
		return empty, agenttypes.NewError(agenttypes.FundingUnavailable, nil)
	}
	limits := facts.RunLimits
	if facts.WorkspaceMaxBudgetQuota < 1 || facts.WorkspaceMaxSeconds < 1 || facts.WorkspaceMaxSeconds > 300 {
		return empty, agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	limits.MaxCostQuota = min(limits.MaxCostQuota, facts.WorkspaceMaxBudgetQuota)
	limits.ExecutionBudgetMS = min(limits.ExecutionBudgetMS, facts.WorkspaceMaxSeconds*1000)
	if limits.MaxCostQuota < 1 || facts.BudgetConsumedQuota < 0 || facts.BudgetReservedQuota < 0 || facts.BudgetConsumedQuota >= limits.MaxCostQuota || facts.BudgetReservedQuota >= limits.MaxCostQuota-facts.BudgetConsumedQuota || quote.UpperBoundQuota > limits.MaxCostQuota-facts.BudgetConsumedQuota-facts.BudgetReservedQuota ||
		facts.ActiveElapsedMS < 0 || facts.ActiveElapsedMS >= limits.ExecutionBudgetMS || facts.ActiveStartedAt < 1 || facts.ActiveStartedAt > now || now-facts.ActiveStartedAt >= limits.ExecutionBudgetMS-facts.ActiveElapsedMS {
		return empty, agenttypes.NewError(agenttypes.BudgetExceeded, nil)
	}
	executionMS := limits.ExecutionBudgetMS - facts.ActiveElapsedMS - (now - facts.ActiveStartedAt)
	expires := min(now+30000, facts.DeadlineAt, facts.LeaseExpiresAt, now+executionMS)
	if expires <= now {
		return empty, agenttypes.NewError(agenttypes.StepTimeout, nil)
	}
	intent := agenttypes.ModelCallReservationIntent{Identity: identity, LeaseOwner: request.Ref.LeaseOwner, ExpectedRunRevision: facts.RunRevision, ModelName: facts.ModelName,
		ConfigHash: facts.ConfigHash, PricingSnapshotHash: quote.PricingHash, Limits: limits, UpperBoundQuota: quote.UpperBoundQuota, MaxOutputTokens: request.MaxOutputTokens,
		ExecutionBudgetMS: executionMS, QuoteExpiresAt: expires, ValidUntil: expires, EventKey: modelBrokerEventKey(identity, "reserve")}
	// The production admission is scoped to this exact request and reruns the
	// live check immediately before storage. It grants no general capability.
	admission := &modelBrokerAdmission{repo: broker.repo, ref: request.Ref, identity: identity, model: facts.ModelName, configHash: facts.ConfigHash}
	reserved, err := ReserveModelCall(ctx, broker.ledger, admission, intent)
	if err != nil {
		return empty, err
	}
	if reserved.Replayed || reserved.State != "prepared" {
		return empty, agenttypes.NewError(agenttypes.RequestInProgress, nil)
	}
	grant := modelBrokerGrant{Version: 1, Audience: modelBrokerAudience, Fingerprint: fingerprint, IssuedAt: now, ExpiresAt: expires,
		Identity: brokerClaimIdentity(identity), LeaseOwner: request.Ref.LeaseOwner, ModelName: facts.ModelName, ConfigHash: facts.ConfigHash, PricingHash: quote.PricingHash, UpperBoundQuota: quote.UpperBoundQuota}
	capability, err := broker.signGrant(grant)
	if err != nil {
		return empty, err
	}
	return ModelBrokerPreparation{Capability: capability, GatewayRequestID: identity.GatewayRequestID, ExpiresAt: expires}, nil
}

func (broker *ModelBroker) Invoke(ctx context.Context, fingerprint, capability string, request ModelBrokerTextRequest) (ModelBrokerResult, error) {
	var empty ModelBrokerResult
	if ctx == nil || broker == nil || ctx.Err() != nil {
		return empty, agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	grant, err := broker.verifyGrant(fingerprint, capability)
	if err != nil {
		return empty, err
	}
	identity := grant.Identity.identity()
	if request.Ref.RunID != identity.RunID || request.Ref.StepID != identity.StepID || request.Ref.LeaseEpoch != identity.LeaseEpoch || request.Ref.LeaseOwner != grant.LeaseOwner {
		return empty, agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	if err := broker.ready(ctx); err != nil {
		return empty, budgetDependencyError(err)
	}
	facts, err := broker.repo.ReadFacts(ctx, request.Ref)
	if err != nil {
		return empty, err
	}
	body, err := broker.canonicalRequest(request, facts)
	if err != nil {
		return empty, err
	}
	digest := sha256.Sum256(body)
	if hex.EncodeToString(digest[:]) != identity.RequestHash || grant.ConfigHash != facts.ConfigHash || grant.ModelName != facts.ModelName {
		return empty, agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	admission := &modelBrokerAdmission{repo: broker.repo, ref: request.Ref, identity: identity, model: grant.ModelName, configHash: grant.ConfigHash}
	cmd := agenttypes.ModelCallLedgerCommand{Identity: identity, LeaseOwner: grant.LeaseOwner, EventKey: modelBrokerEventKey(identity, "dispatch")}
	dispatched, err := MarkModelCallDispatched(ctx, broker.ledger, admission, cmd)
	if err != nil {
		return empty, err
	}
	if dispatched.Replayed {
		return ModelBrokerResult{GatewayRequestID: identity.GatewayRequestID, State: dispatched.State, Replayed: true}, nil
	}
	if broker.clock() >= grant.ExpiresAt {
		return empty, broker.finishUnknown(ctx, cmd)
	}
	callCtx, cancel := context.WithDeadline(ctx, time.UnixMilli(min(grant.ExpiresAt, facts.DeadlineAt, facts.LeaseExpiresAt)))
	defer cancel()
	result, relayErr := broker.gateway.Relay(callCtx, ModelBrokerRelayRequest{Identity: identity, ModelName: grant.ModelName, Body: body, PricingHash: grant.PricingHash, UpperBoundQuota: grant.UpperBoundQuota,
		ResolveFundingKey: func(keyCtx context.Context) (string, error) {
			return broker.repo.ResolveFundingKey(keyCtx, request.Ref, identity, grant.ModelName, grant.ConfigHash)
		}})
	// Completion is an independent bounded cleanup. A cancelled HTTP request
	// cannot erase already observed costs. A lost lease still fails in storage.
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer finishCancel()
	receipt := result.Receipt
	receipt.Command = cmd
	receipt.Command.EventKey = modelBrokerEventKey(identity, "finish")
	// The receipt producer records financial observations independently from
	// HTTP success. Do not erase a known charge because output delivery failed.
	finished, err := broker.repo.Finish(finishCtx, receipt)
	if err != nil {
		return empty, agenttypes.NewError(agenttypes.CallOutcomeUnknown, nil)
	}
	if finished.State != "settled" {
		return empty, agenttypes.NewError(agenttypes.CallOutcomeUnknown, nil)
	}
	if receipt.ActualQuota != nil && *receipt.ActualQuota > grant.UpperBoundQuota {
		return empty, agenttypes.NewError(agenttypes.ReconciliationPending, nil)
	}
	if relayErr != nil || result.StatusCode != 200 {
		return empty, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	return ModelBrokerResult{GatewayRequestID: identity.GatewayRequestID, State: finished.State, Body: result.Body}, nil
}

func (broker *ModelBroker) finishUnknown(ctx context.Context, cmd agenttypes.ModelCallLedgerCommand) error {
	finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	cmd.EventKey = modelBrokerEventKey(cmd.Identity, "finish")
	_, _ = broker.repo.Finish(finishCtx, agenttypes.ModelBrokerReceipt{Command: cmd, FundingState: "unknown", TokenState: "unknown"})
	return agenttypes.NewError(agenttypes.CallOutcomeUnknown, nil)
}

func (broker *ModelBroker) canonicalRequest(request ModelBrokerTextRequest, facts agenttypes.ModelBrokerFacts) ([]byte, error) {
	if request.MaxOutputTokens == 0 || !broker.output(request.MaxOutputTokens) || request.MaxOutputTokens > facts.RunLimits.MaxOutputTokens || len(request.Messages) < 1 || len(request.Messages) > 32 {
		return nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	size := 0
	for _, message := range request.Messages {
		if message.Role != "system" && message.Role != "user" && message.Role != "assistant" || message.Content == "" || !utf8.ValidString(message.Content) {
			return nil, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
		size += len(message.Content)
		if size > 64*1024 {
			return nil, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
	}
	var config agenttypes.AgentConfig
	if common.UnmarshalJsonStr(facts.ConfigJSON, &config) != nil || request.MaxOutputTokens > uint64(config.ModelPolicy.MaxOutputTokens) {
		return nil, agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	encoded, err := common.Marshal(struct {
		Model       string               `json:"model"`
		Messages    []ModelBrokerMessage `json:"messages"`
		MaxTokens   uint64               `json:"max_tokens"`
		N           int                  `json:"n"`
		Stream      bool                 `json:"stream"`
		Temperature *float64             `json:"temperature,omitempty"`
	}{facts.ModelName, request.Messages, request.MaxOutputTokens, 1, false, config.ModelPolicy.Temperature})
	if err != nil || len(encoded) > 60*1024 {
		return nil, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	return encoded, nil
}

func modelBrokerEventKey(identity agenttypes.ModelCallIdentity, kind string) string {
	digest := sha256.Sum256([]byte("agent-model:" + identity.LogicalCallID + ":" + identity.RequestHash + ":" + kind))
	return hex.EncodeToString(digest[:])
}

type modelBrokerAdmission struct {
	repo       ModelBrokerRepository
	ref        agenttypes.ModelBrokerRef
	identity   agenttypes.ModelCallIdentity
	model      string
	configHash string
}

func (admission *modelBrokerAdmission) AuthorizeReservation(ctx context.Context, intent agenttypes.ModelCallReservationIntent) error {
	if !brokerCallIdentityMatches(intent.Identity, admission.identity) || intent.LeaseOwner != admission.ref.LeaseOwner || intent.ModelName != admission.model || intent.ConfigHash != admission.configHash {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return admission.repo.AuthorizeCall(ctx, admission.ref, admission.identity, admission.model, admission.configHash)
}

func (admission *modelBrokerAdmission) AuthorizeLedgerTransition(ctx context.Context, operation string, cmd agenttypes.ModelCallLedgerCommand) error {
	if operation != "dispatch" || !brokerCallIdentityMatches(cmd.Identity, admission.identity) || cmd.LeaseOwner != admission.ref.LeaseOwner {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return admission.repo.AuthorizeCall(ctx, admission.ref, admission.identity, admission.model, admission.configHash)
}

// Ledger boundaries copy optional IDs to prevent a policy port from mutating
// the stored command. Authorization compares the complete values, not addresses.
func brokerCallIdentityMatches(left, right agenttypes.ModelCallIdentity) bool {
	if (left.CallerTokenID == nil) != (right.CallerTokenID == nil) || left.CallerTokenID != nil && *left.CallerTokenID != *right.CallerTokenID {
		return false
	}
	left.CallerTokenID, right.CallerTokenID = nil, nil
	return left == right
}
