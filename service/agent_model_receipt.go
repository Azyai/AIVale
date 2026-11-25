package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math"
	"net/http"
	"net/url"
	"strings"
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
	Identity            agenttypes.ModelCallIdentity `json:"-"`
	ModelName           string                       `json:"-"`
	PricingHash         string                       `json:"-"`
	UpperBoundQuota     int64                        `json:"-"`
	MaxInputTokens      uint64                       `json:"-"` // Zero for request-priced calls.
	MaxCompletionTokens uint64                       `json:"-"` // Provider-wide bound, including reasoning.
	MaxOutputTokens     uint64                       `json:"-"`
	UsageUnverified     bool                         `json:"-"`
	DispatchAttempted   bool                         `json:"-"`
	ExpiresAt           int64                        `json:"-"`
	Receipt             AgentModelReceipt            `json:"-"`
	Revalidate          func(context.Context) error  `json:"-"`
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

// A token-priced call must not treat locally estimated usage as a provider
// receipt. Keep its reservation for reconciliation if usage is missing.
func MarkAgentModelUsageUnverified(c *gin.Context) {
	if guard := agentModelRelayGuard(c); guard != nil && guard.MaxInputTokens > 0 {
		guard.UsageUnverified = true
	}
}

// Set immediately before the transport call: errors and malformed responses
// after this point cannot prove the provider did not perform billable work.
func MarkAgentModelDispatchAttempted(c *gin.Context) {
	if guard := agentModelRelayGuard(c); guard != nil {
		guard.DispatchAttempted = true
	}
}

func RetainAgentModelReservationAfterDispatch(c *gin.Context, info *relaycommon.RelayInfo) bool {
	guard := agentModelRelayGuard(c)
	if guard == nil || !guard.DispatchAttempted {
		return false
	}
	_ = enforceAgentModelSettlementBudget(c, info, -1)
	return true
}

func validAgentModelTokenUsage(c *gin.Context, usage *dto.Usage, params billingexpr.TokenParams) bool {
	guard := agentModelRelayGuard(c)
	if guard == nil || guard.MaxInputTokens == 0 {
		return true
	}
	if guard.UsageUnverified || usage == nil || usage.BillingUsage != nil {
		return false
	}
	if usage.TotalTokens < 0 || uint64(usage.TotalTokens) > guard.MaxInputTokens+guard.MaxCompletionTokens {
		return false
	}
	input := []int{usage.PromptTokens, usage.InputTokens, usage.PromptCacheHitTokens,
		usage.PromptTokensDetails.CachedTokens, usage.PromptTokensDetails.CachedCreationTokens,
		usage.PromptTokensDetails.CacheWriteTokens, usage.PromptTokensDetails.TextTokens,
		usage.PromptTokensDetails.AudioTokens, usage.PromptTokensDetails.ImageTokens, usage.PromptTokensDetails.VideoTokens,
		usage.ClaudeCacheCreation5mTokens, usage.ClaudeCacheCreation1hTokens}
	output := []int{usage.CompletionTokens, usage.OutputTokens, usage.CompletionTokenDetails.TextTokens,
		usage.CompletionTokenDetails.AudioTokens, usage.CompletionTokenDetails.ImageTokens, usage.CompletionTokenDetails.VideoTokens,
		usage.CompletionTokenDetails.ReasoningTokens}
	if usage.InputTokensDetails != nil {
		d := usage.InputTokensDetails
		input = append(input, d.CachedTokens, d.CachedCreationTokens, d.CacheWriteTokens, d.TextTokens, d.AudioTokens, d.ImageTokens, d.VideoTokens)
	}
	cachedDetails := []*dto.CachedTokenDetails{usage.PromptTokensDetails.CachedTokensDetails}
	if usage.InputTokensDetails != nil {
		cachedDetails = append(cachedDetails, usage.InputTokensDetails.CachedTokensDetails)
	}
	for _, details := range cachedDetails {
		if details == nil {
			continue
		}
		for _, n := range []*int{details.TextTokens, details.ImageTokens, details.AudioTokens, details.VideoTokens} {
			if n != nil && (*n < 0 || uint64(*n) > guard.MaxInputTokens) {
				return false
			}
		}
	}
	if usage.OutputTokensDetails != nil {
		d := usage.OutputTokensDetails
		output = append(output, d.TextTokens, d.AudioTokens, d.ImageTokens, d.VideoTokens, d.ReasoningTokens)
	}
	for _, n := range input {
		if n < 0 || uint64(n) > guard.MaxInputTokens {
			return false
		}
	}
	for _, n := range output {
		if n < 0 || uint64(n) > guard.MaxCompletionTokens {
			return false
		}
	}
	for _, n := range []float64{params.P, params.Len, params.CR, params.CC, params.CC1h, params.Img, params.ImgCR, params.AI, params.AICR, params.VI, params.VICR} {
		if math.IsNaN(n) || math.IsInf(n, 0) || n < 0 || n > float64(guard.MaxInputTokens) {
			return false
		}
	}
	for _, n := range []float64{params.C, params.ImgO, params.AO, params.VO} {
		if math.IsNaN(n) || math.IsInf(n, 0) || n < 0 || n > float64(guard.MaxCompletionTokens) {
			return false
		}
	}
	return true
}

// The quoted token bound is specific to the official DeepSeek endpoint and
// exact model. Validate both the initially selected channel and the final
// channel immediately before dispatch, so routing cannot change the guarantee.
func agentModelChannelSupported(c *gin.Context, info *relaycommon.RelayInfo, guard *AgentModelRelayGuard) bool {
	previousChannel := info.ChannelMeta
	info.InitChannelMeta(c)
	defer func() { info.ChannelMeta = previousChannel }()
	if len(info.ParamOverride) != 0 || info.ChannelSetting.SystemPrompt != "" ||
		model_setting.GetGlobalSettings().PassThroughRequestEnabled ||
		ShouldChatCompletionsUseResponsesGlobal(info.ChannelId, info.ChannelType, info.OriginModelName) || !AgentModelFixedPriceSupported(c, info) {
		return false
	}
	mapping := common.GetContextKeyString(c, constant.ContextKeyChannelModelMapping)
	if guard.MaxInputTokens == 0 {
		return info.ChannelType == constant.ChannelTypeOpenAI && !info.ChannelSetting.PassThroughBodyEnabled && len(info.HeadersOverride) == 0 && mapping == ""
	}
	if guard.ModelName != "deepseek-flash" || info.ChannelType != constant.ChannelTypeDeepSeek ||
		strings.TrimSuffix(info.ChannelBaseUrl, "/") != "https://api.deepseek.com" ||
		guard.MaxInputTokens != 1048576 || guard.MaxCompletionTokens != 393216 ||
		info.ChannelSetting.Proxy != "" || common.TLSInsecureSkipVerify ||
		guard.Receipt.ChannelID > 0 && guard.Receipt.ChannelID != int64(info.ChannelId) {
		return false
	}
	proxy, err := http.ProxyFromEnvironment(&http.Request{URL: &url.URL{Scheme: "https", Host: "api.deepseek.com"}})
	if err != nil || proxy != nil {
		return false
	}
	if mapping != "" {
		var values map[string]string
		if common.Unmarshal([]byte(mapping), &values) != nil || values[guard.ModelName] != "" && values[guard.ModelName] != guard.ModelName {
			return false
		}
	}
	if len(info.HeadersOverride) != 0 {
		if len(info.HeadersOverride) != 1 {
			return false
		}
		if _, ok := info.HeadersOverride["*"]; !ok {
			return false
		}
		for name, values := range c.Request.Header {
			if !strings.EqualFold(name, "Content-Type") && !strings.EqualFold(name, "Authorization") || len(values) != 1 {
				return false
			}
		}
		if c.Request.Header.Get("Content-Type") != "application/json" {
			return false
		}
	}
	// The broker validates a constrained JSON request and must run it through
	// the ordinary typed converter. A channel's passthrough preference applies
	// to other requests, but not this internal capability. Copy only this
	// request's setting after validating the complete channel identity.
	if info.ChannelSetting.PassThroughBodyEnabled {
		setting := info.ChannelSetting
		setting.PassThroughBodyEnabled = false
		common.SetContextKey(c, constant.ContextKeyChannelSetting, setting)
	}
	return true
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

// AgentModelPriceSnapshotHash binds the effective pricing inputs. Request
// quantities and their bound are separately bound by the broker capability.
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

// PrepareAgentModelPreconsume verifies the admitted price before touching the
// wallet, then reserves the complete capability bound rather than the ordinary
// gateway's prompt-only estimate. Settlement returns any unused reservation.
func PrepareAgentModelPreconsume(c *gin.Context, info *relaycommon.RelayInfo) error {
	guard := agentModelRelayGuard(c)
	if guard == nil {
		return nil
	}
	if info == nil || guard.Revalidate == nil || guard.ExpiresAt <= time.Now().UnixMilli() ||
		c.Request.Context().Err() != nil || guard.UpperBoundQuota <= 0 || guard.UpperBoundQuota > int64(common.MaxQuota) ||
		info.QuotaClamp != nil || info.PriceData.FreeModel || info.PriceData.QuotaToPreConsume < 0 ||
		int64(info.PriceData.QuotaToPreConsume) > guard.UpperBoundQuota || guard.Revalidate(c.Request.Context()) != nil {
		return errors.New("agent model pricing unavailable")
	}
	hash, err := AgentModelPriceSnapshotHash(info.TieredBillingSnapshot)
	if err != nil || hash != guard.PricingHash || !AgentModelFixedPriceSupported(c, info) {
		return errors.New("agent model pricing changed")
	}
	info.PriceData.QuotaToPreConsume = int(guard.UpperBoundQuota)
	return nil
}

// PrepareAgentModelRelay runs before any pre-consume or upstream dispatch.
// The deliberately narrow first transport rejects features whose output or
// tool expansion cannot be established from the admitted request.
func PrepareAgentModelRelay(c *gin.Context, info *relaycommon.RelayInfo) error {
	guard := agentModelRelayGuard(c)
	if guard == nil {
		return nil
	}
	if info == nil || common.BatchUpdateEnabled || common.RedisEnabled || common.MemoryCacheEnabled || common.DebugEnabled ||
		guard.ModelName != "deepseek-flash" && model_setting.GetGrokSettings().ViolationDeductionEnabled ||
		guard.ExpiresAt <= time.Now().UnixMilli() || c.Request.Context().Err() != nil ||
		info.RequestId != guard.Identity.GatewayRequestID || int64(info.UserId) != guard.Identity.ExecutionUserID ||
		info.IsAccountWallet != guard.Identity.WalletFunding || int64(info.TokenId) != guard.Identity.FundingTokenID || int64(info.TokenTeamId) != guard.Identity.FundingTeamID() ||
		info.OriginModelName != guard.ModelName || info.IsStream || info.UsingGroup == "auto" {
		return errors.New("agent model relay unavailable")
	}
	request, ok := info.Request.(*dto.GeneralOpenAIRequest)
	if !ok || request.Model != guard.ModelName || uint64(request.GetMaxTokens()) != guard.MaxOutputTokens ||
		len(request.Tools) != 0 || request.N != nil && *request.N != 1 || request.Stream != nil && *request.Stream {
		return errors.New("agent model request rejected")
	}
	if !agentModelChannelSupported(c, info, guard) {
		return errors.New("agent model channel unsupported")
	}
	previousChannel := info.ChannelMeta
	info.InitChannelMeta(c)
	info.ForcePreConsume = true
	guard.Receipt = AgentModelReceipt{GatewayRequestID: info.RequestId, ChannelID: int64(info.ChannelId), FundingState: "unknown", TokenState: "unknown", PricingSnapshotHash: guard.PricingHash}
	info.ChannelMeta = previousChannel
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
		info.QuotaClamp != nil || info.PriceData.QuotaToPreConsume < 0 || int64(info.PriceData.QuotaToPreConsume) != guard.UpperBoundQuota ||
		info.Billing == nil || int64(info.FinalPreConsumedQuota) != guard.UpperBoundQuota {
		return errors.New("agent model pricing changed")
	}
	if !agentModelChannelSupported(c, info, guard) {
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
		if session.preConsumedQuota > 0 && (info.IsAccountWallet || session.tokenConsumed == session.preConsumedQuota) && !session.refunded {
			preconsume := int64(session.preConsumedQuota)
			guard.Receipt.PreconsumeQuota = &preconsume
			guard.Receipt.FundingSource = session.funding.Source()
			guard.Receipt.FundingState, guard.Receipt.TokenState = "applied", "applied"
			if info.IsAccountWallet {
				guard.Receipt.TokenState = "not_applicable"
			}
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
	if info.IsAccountWallet {
		guard.Receipt.TokenState = "not_applicable"
	}
	if settleErr == nil && guard.Receipt.FundingState == "applied" && (guard.Receipt.TokenState == "applied" || info.IsAccountWallet && guard.Receipt.TokenState == "not_applicable") && actualQuota >= 0 {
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
