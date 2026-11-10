package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/model_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

const agentModelRelayContextKey = "agent_model_relay_guard"

type agentModelRequestContextKey struct{}

// AgentModelReceipt observes the existing gateway billing path. It never
// authorizes a request or performs a second wallet/Token adjustment.
type AgentModelReceipt struct {
	GatewayRequestID    string `json:"-"`
	ChannelID           int64  `json:"-"`
	PreconsumeQuota     *int64 `json:"-"`
	ActualQuota         *int64 `json:"-"`
	FundingSource       string `json:"-"`
	FundingState        string `json:"-"`
	TokenState          string `json:"-"`
	ConsumeLogID        *int64 `json:"-"`
	PromptTokens        int64  `json:"-"`
	CompletionTokens    int64  `json:"-"`
	SettledAt           int64  `json:"-"`
	PricingSnapshotHash string `json:"-"`
	PricingSnapshotJSON string `json:"-"`
	UsageObserved       bool   `json:"-"`
	ObservedQuota       *int64 `json:"-"`
	RespondedAt         int64  `json:"-"`
}

// AgentModelRelayGuard is installed by the internal broker in a fresh Gin
// context. No HTTP header, body field, public route or middleware creates it.
type AgentModelRelayGuard struct {
	Identity        agenttypes.ModelCallIdentity `json:"-"`
	ModelName       string                       `json:"-"`
	PricingHash     string                       `json:"-"`
	UpperBoundQuota int64                        `json:"-"`
	MaxOutputTokens uint64                       `json:"-"`
	ExpiresAt       int64                        `json:"-"`
	Receipt         AgentModelReceipt            `json:"-"`
	Revalidate      func(context.Context) error  `json:"-"`
}

func BindAgentModelRelay(c *gin.Context, guard *AgentModelRelayGuard) {
	if c != nil && guard != nil {
		c.Set(agentModelRelayContextKey, guard)
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), agentModelRequestContextKey{}, guard))
	}
}

func agentModelRelayGuard(c *gin.Context) *AgentModelRelayGuard {
	if c == nil {
		return nil
	}
	value, exists := c.Get(agentModelRelayContextKey)
	guard, ok := value.(*AgentModelRelayGuard)
	if !exists || !ok {
		return nil
	}
	return guard
}

func IsAgentModelRelay(c *gin.Context) bool { return agentModelRelayGuard(c) != nil }

// ObserveAgentModelResponse records actual upstream response-header arrival.
// A local rejection or transport error must not manufacture a response fact.
func ObserveAgentModelResponse(c *gin.Context) {
	if guard := agentModelRelayGuard(c); guard != nil {
		guard.Receipt.RespondedAt = time.Now().UnixMilli()
	}
}

// AgentModelFixedPriceSupported checks the existing gateway surcharge rules.
// The initial fixed-price transport admits no separately billable tool line,
// including tools implicitly enabled by a model rather than the request body.
func AgentModelFixedPriceSupported(c *gin.Context, info *relaycommon.RelayInfo) bool {
	if info == nil || math.IsNaN(common.QuotaPerUnit) || math.IsInf(common.QuotaPerUnit, 0) || common.QuotaPerUnit <= 0 ||
		math.IsNaN(info.PriceData.GroupRatioInfo.GroupRatio) || math.IsInf(info.PriceData.GroupRatioInfo.GroupRatio, 0) {
		return false
	}
	summary := textQuotaSummary{ModelName: info.GetBillingModelName(), GroupRatio: info.PriceData.GroupRatioInfo.GroupRatio}
	surcharge := calculateTextToolCallSurcharge(c, info, &summary)
	return surcharge.IsZero() && len(summary.ToolSurchargeItems) == 0
}

func isAgentModelRequestContext(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	guard, ok := ctx.Value(agentModelRequestContextKey{}).(*AgentModelRelayGuard)
	return ok && guard != nil
}

// SanitizeAgentModelRelayError keeps upstream messages, arbitrary provider
// codes and metadata out of the internal response and channel-maintenance log.
// Classification happens first so existing violation-fee policy is retained.
func SanitizeAgentModelRelayError(c *gin.Context, apiErr *types.NewAPIError) *types.NewAPIError {
	if !IsAgentModelRelay(c) {
		return apiErr
	}
	return sanitizeAgentModelError(apiErr)
}

func sanitizeAgentModelError(apiErr *types.NewAPIError) *types.NewAPIError {
	if apiErr == nil {
		return nil
	}
	apiErr = NormalizeViolationFeeError(apiErr)
	code := types.ErrorCodeBadResponseStatusCode
	if apiErr.GetErrorCode() == types.ErrorCodeViolationFeeGrokCSAM {
		code = types.ErrorCodeViolationFeeGrokCSAM
	}
	return types.NewErrorWithStatusCode(errors.New("agent model request failed"), code, apiErr.StatusCode, types.ErrOptionWithSkipRetry())
}

// AgentModelPriceSnapshotHash binds every effective pricing input of the
// supported constant request-price leaf; estimates and token counts are not
// price inputs for that leaf.
func AgentModelPriceSnapshotHash(snapshot *billingexpr.BillingSnapshot) (string, error) {
	if snapshot == nil {
		return "", errors.New("agent model pricing unavailable")
	}
	encoded, err := common.Marshal(struct {
		Mode         string  `json:"mode"`
		Model        string  `json:"model"`
		Expression   string  `json:"expression"`
		GroupRatio   float64 `json:"group_ratio"`
		QuotaPerUnit float64 `json:"quota_per_unit"`
		Version      int     `json:"version"`
	}{snapshot.BillingMode, snapshot.ModelName, snapshot.ExprHash, snapshot.GroupRatio, snapshot.QuotaPerUnit, snapshot.ExprVersion})
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(encoded)
	return hex.EncodeToString(digest[:]), nil
}

// PrepareAgentModelRelay runs before any pre-consume or upstream dispatch.
// The deliberately narrow first transport rejects features whose output or
// tool expansion cannot be established from the admitted request.
func PrepareAgentModelRelay(c *gin.Context, info *relaycommon.RelayInfo) error {
	guard := agentModelRelayGuard(c)
	if guard == nil {
		return nil
	}
	if info == nil || common.BatchUpdateEnabled || common.RedisEnabled || common.MemoryCacheEnabled || common.DebugEnabled || model_setting.GetGrokSettings().ViolationDeductionEnabled ||
		guard.ExpiresAt <= time.Now().UnixMilli() || c.Request.Context().Err() != nil ||
		info.RequestId != guard.Identity.GatewayRequestID || int64(info.UserId) != guard.Identity.ExecutionUserID ||
		int64(info.TokenId) != guard.Identity.FundingTokenID || int64(info.TokenTeamId) != guard.Identity.TeamID ||
		info.OriginModelName != guard.ModelName || info.IsStream || info.UsingGroup == "auto" {
		return errors.New("agent model relay unavailable")
	}
	request, ok := info.Request.(*dto.GeneralOpenAIRequest)
	if !ok || request.Model != guard.ModelName || uint64(request.GetMaxTokens()) != guard.MaxOutputTokens ||
		len(request.Tools) != 0 || request.N != nil && *request.N != 1 || request.Stream != nil && *request.Stream {
		return errors.New("agent model request rejected")
	}
	previousChannel := info.ChannelMeta
	info.InitChannelMeta(c)
	defer func() { info.ChannelMeta = previousChannel }()
	if info.ChannelType != constant.ChannelTypeOpenAI || len(info.ParamOverride) != 0 || len(info.HeadersOverride) != 0 ||
		common.GetContextKeyString(c, constant.ContextKeyChannelModelMapping) != "" ||
		info.ChannelSetting.SystemPrompt != "" || info.ChannelSetting.PassThroughBodyEnabled ||
		model_setting.GetGlobalSettings().PassThroughRequestEnabled ||
		ShouldChatCompletionsUseResponsesGlobal(info.ChannelId, info.ChannelType, info.OriginModelName) || !AgentModelFixedPriceSupported(c, info) {
		return errors.New("agent model channel unsupported")
	}
	info.ForcePreConsume = true
	guard.Receipt = AgentModelReceipt{GatewayRequestID: info.RequestId, ChannelID: int64(info.ChannelId), FundingState: "unknown", TokenState: "unknown", PricingSnapshotHash: guard.PricingHash}
	return nil
}

// CheckAgentModelRelayBilling validates the frozen snapshot after the ordinary
// billing preparation and again immediately before the one upstream attempt.
func CheckAgentModelRelayBilling(c *gin.Context, info *relaycommon.RelayInfo) error {
	guard := agentModelRelayGuard(c)
	if guard == nil {
		return nil
	}
	if guard.Revalidate == nil || guard.Revalidate(c.Request.Context()) != nil {
		return errors.New("agent model authorization changed")
	}
	hash, err := AgentModelPriceSnapshotHash(info.TieredBillingSnapshot)
	if err != nil || hash != guard.PricingHash || guard.ExpiresAt <= time.Now().UnixMilli() || c.Request.Context().Err() != nil ||
		info.QuotaClamp != nil || info.PriceData.QuotaToPreConsume < 0 || int64(info.PriceData.QuotaToPreConsume) != guard.UpperBoundQuota {
		return errors.New("agent model pricing changed")
	}
	if !AgentModelFixedPriceSupported(c, info) {
		return errors.New("agent model surcharge unsupported")
	}
	preconsume := int64(info.FinalPreConsumedQuota)
	guard.Receipt.PreconsumeQuota = &preconsume
	guard.Receipt.FundingSource = info.BillingSource
	price, err := common.Marshal(map[string]any{"schema_version": 1, "pricing_snapshot_hash": hash, "snapshot": info.TieredBillingSnapshot})
	if err != nil || len(price) > 60*1024 {
		return errors.New("agent model pricing unavailable")
	}
	guard.Receipt.PricingSnapshotJSON = string(price)
	return nil
}

// enforceAgentModelSettlementBudget runs before the ordinary billing session
// can apply a delta. A provider response or in-flight policy change cannot
// enlarge the capability's complete admitted price.
func enforceAgentModelSettlementBudget(c *gin.Context, info *relaycommon.RelayInfo, actualQuota int) error {
	guard := agentModelRelayGuard(c)
	if guard == nil || actualQuota >= 0 && int64(actualQuota) <= guard.UpperBoundQuota {
		return nil
	}
	if actualQuota >= 0 && actualQuota <= common.MaxQuota {
		observed := int64(actualQuota)
		guard.Receipt.ObservedQuota = &observed
	}
	if session, ok := info.Billing.(*BillingSession); ok {
		session.mu.Lock()
		if session.preConsumedQuota > 0 && session.tokenConsumed == session.preConsumedQuota && !session.refunded {
			preconsume := int64(session.preConsumedQuota)
			guard.Receipt.PreconsumeQuota = &preconsume
			guard.Receipt.FundingSource = session.funding.Source()
			guard.Receipt.FundingState, guard.Receipt.TokenState = "applied", "applied"
		}
		session.mu.Unlock()
	}
	return errors.New("agent model settlement exceeds admitted budget")
}

func observeAgentModelSettlement(c *gin.Context, info *relaycommon.RelayInfo, actualQuota int, settleErr error) {
	guard := agentModelRelayGuard(c)
	if guard == nil {
		return
	}
	guard.Receipt.FundingSource = info.BillingSource
	if session, ok := info.Billing.(*BillingSession); ok {
		session.mu.Lock()
		fundingApplied := session.fundingSettled || session.settled && session.preConsumedQuota == actualQuota
		tokenApplied := session.tokenSettled
		session.mu.Unlock()
		if fundingApplied {
			guard.Receipt.FundingState = "applied"
		}
		if tokenApplied {
			guard.Receipt.TokenState = "applied"
		}
	} else if settleErr == nil && actualQuota == 0 && guard.UpperBoundQuota == 0 {
		guard.Receipt.FundingState, guard.Receipt.TokenState = "applied", "applied"
	}
	if settleErr == nil && guard.Receipt.FundingState == "applied" && guard.Receipt.TokenState == "applied" && actualQuota >= 0 {
		quota := int64(actualQuota)
		guard.Receipt.ActualQuota, guard.Receipt.SettledAt = &quota, time.Now().UnixMilli()
	}
}

func observeAgentModelUsage(c *gin.Context, promptTokens, completionTokens int, consumeLogID *int64) {
	if guard := agentModelRelayGuard(c); guard != nil {
		guard.Receipt.PromptTokens, guard.Receipt.CompletionTokens = int64(promptTokens), int64(completionTokens)
		guard.Receipt.UsageObserved = promptTokens >= 0 && promptTokens <= common.MaxQuota && completionTokens >= 0 && completionTokens <= common.MaxQuota
		guard.Receipt.ConsumeLogID = consumeLogID
	}
}
