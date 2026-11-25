package service

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

// TieredResultWrapper wraps billingexpr.TieredResult for use at the service layer.
type TieredResultWrapper = billingexpr.TieredResult

// BuildTieredTokenParams constructs billingexpr.TokenParams from a dto.Usage,
// normalizing P and C so they mean "tokens not separately priced by the
// expression". Sub-categories (cache, image, audio, video) are only subtracted
// when the expression references them via their own variable.
//
// GPT-format APIs report prompt_tokens / completion_tokens as totals that
// include all sub-categories (cache, image, audio, video). Claude-format APIs
// report them as text-only. This function normalizes to text-only when
// sub-categories are separately priced.
func BuildTieredTokenParams(usage *dto.Usage, isClaudeUsageSemantic bool, usedVars map[string]bool) billingexpr.TokenParams {
	p := float64(usage.PromptTokens)
	c := float64(usage.CompletionTokens)
	cr := float64(usage.PromptTokensDetails.CachedTokens)
	cc5m := float64(usage.PromptTokensDetails.CacheCreationTokensTotal())
	cc1h := float64(0)

	if usage.UsageSemantic == "anthropic" {
		cc1h = float64(usage.ClaudeCacheCreation1hTokens)
		cc5m = float64(usage.ClaudeCacheCreation5mTokens)
	}

	input := usage.PromptTokensDetails
	img := float64(input.ImageTokens)
	ai := float64(input.AudioTokens)
	imgO := float64(usage.CompletionTokenDetails.ImageTokens)
	ao := float64(usage.CompletionTokenDetails.AudioTokens)
	var imgCR, aiCR, vi, viCR, vo float64
	if !isClaudeUsageSemantic {
		usesNewInputLanes := usedVars["ai_cr"] || usedVars["vi"] || usedVars["vi_cr"]
		if usedVars["vi"] || usedVars["vi_cr"] {
			vi = meteredVideoTokens(input.VideoTokens, usage.PromptTokens, input.ImageTokens, input.AudioTokens)
		}
		if usedVars["vo"] {
			output := usage.CompletionTokenDetails
			vo = meteredVideoTokens(output.VideoTokens, usage.CompletionTokens, output.ImageTokens, output.AudioTokens)
		}
		if usedVars["img_cr"] || usesNewInputLanes {
			cached, complete := validatedCacheTokenBreakdown(usage, usesNewInputLanes)
			if cached != nil {
				splits := []struct {
					variable string
					metered  *int
					modality *float64
					price    *float64
				}{
					{"img_cr", cached.ImageTokens, &img, &imgCR},
					{"ai_cr", cached.AudioTokens, &ai, &aiCR},
					{"vi_cr", cached.VideoTokens, &vi, &viCR},
				}
				for _, split := range splits {
					if split.metered == nil || float64(*split.metered) > *split.modality {
						continue
					}
					read := float64(*split.metered)
					if usedVars[split.variable] {
						*split.price = read
						cr -= read
						*split.modality -= read
					} else if usesNewInputLanes && usedVars["cr"] {
						// The aggregate cache rate still charges these reads.
						*split.modality -= read
					}
				}
			}
			if usedVars["cr"] && input.CachedTokens > 0 && !complete {
				// Unknown overlaps stay in aggregate input/cache instead of
				// leaving the same tokens in both cache and modality prices.
				if vi > 0 && (cached == nil || cached.VideoTokens == nil) {
					common.SysError("missing video cache token breakdown; using aggregate input and cache billing")
					vi = 0
				}
				if usedVars["ai_cr"] && usedVars["ai"] && ai > 0 && (cached == nil || cached.AudioTokens == nil) {
					common.SysError("missing audio cache token breakdown; using aggregate input and cache billing")
					ai = 0
				}
			}
		}
	}

	// len = total input context length for tier condition evaluation.
	// Non-Claude: prompt_tokens already includes everything.
	// Claude: input_tokens is text-only, so add cache read + cache creation.
	inputLen := p
	if isClaudeUsageSemantic {
		inputLen = p + cr + cc5m + cc1h
	}

	if isClaudeUsageSemantic {
		// Anthropic input excludes cache reads. When cr has no separate
		// price, merge those tokens into the input category instead.
		if !usedVars["cr"] {
			p += cr
		}
	} else {
		if usedVars["cr"] {
			p -= cr
		}
		if usedVars["cc"] {
			p -= cc5m
		}
		if usedVars["cc1h"] {
			p -= cc1h
		}
		if usedVars["img"] {
			p -= img
		}
		// Each read split is zero unless its dedicated price is present.
		p -= imgCR + aiCR + viCR
		if usedVars["ai"] {
			p -= ai
		}
		if usedVars["vi"] {
			p -= vi
		}
		if usedVars["img_o"] {
			c -= imgO
		}
		if usedVars["ao"] {
			c -= ao
		}
		if usedVars["vo"] {
			c -= vo
		}
	}

	// OpenAI cache-write usage reports unadjusted prefix counts, so cr + cc can
	// exceed the prompt and drive the remainder negative. Clamp at zero.
	if p < 0 {
		p = 0
	}
	if c < 0 {
		c = 0
	}

	return billingexpr.TokenParams{
		P:     p,
		C:     c,
		Len:   inputLen,
		CR:    cr,
		CC:    cc5m,
		CC1h:  cc1h,
		Img:   img,
		ImgCR: imgCR,
		ImgO:  imgO,
		AI:    ai,
		AICR:  aiCR,
		AO:    ao,
		VI:    vi,
		VICR:  viCR,
		VO:    vo,
	}
}

func meteredVideoTokens(video, total, image, audio int) float64 {
	if video == 0 {
		return 0
	}
	if video < 0 || video > total || image < 0 || image > total-video ||
		audio < 0 || audio > total-video-image {
		common.SysError("invalid video token breakdown; using aggregate token billing")
		return 0
	}
	return float64(video)
}

func validatedCacheTokenBreakdown(usage *dto.Usage, includeNewLanes bool) (*dto.CachedTokenDetails, bool) {
	input := usage.PromptTokensDetails
	details := input.CachedTokensDetails
	if details == nil || (!includeNewLanes && details.ImageTokens == nil) {
		return nil, false
	}
	cached := input.CachedTokens
	if cached < 0 || cached > usage.PromptTokens {
		common.SysError("invalid cache token breakdown; using aggregate cache billing")
		return nil, false
	}
	remaining := cached
	uncached := usage.PromptTokens - cached
	counts := []struct {
		count *int
		total *int
	}{
		{details.TextTokens, nil},
		{details.ImageTokens, &input.ImageTokens},
		{details.AudioTokens, nil},
	}
	if includeNewLanes {
		counts[2].total = &input.AudioTokens
		counts = append(counts, struct {
			count *int
			total *int
		}{details.VideoTokens, &input.VideoTokens})
	}
	for _, detail := range counts {
		if detail.count == nil {
			continue
		}
		count := *detail.count
		if count < 0 || count > remaining ||
			(detail.total != nil && (*detail.total < count || *detail.total-count > uncached)) {
			common.SysError("invalid cache token breakdown; using aggregate cache billing")
			return nil, false
		}
		remaining -= count
		if detail.total != nil {
			uncached -= *detail.total - count
		}
	}
	return details, remaining == 0
}

func refreshTieredBillingGroup(relayInfo *relaycommon.RelayInfo) (*billingexpr.BillingSnapshot, error) {
	if relayInfo == nil {
		return nil, nil
	}
	snap := relayInfo.TieredBillingSnapshot
	if snap == nil || snap.BillingMode != "tiered_expr" {
		return nil, nil
	}

	groupRatio := relayInfo.PriceData.GroupRatioInfo.GroupRatio
	if snap.GroupRatio == groupRatio {
		return snap, nil
	}

	estimatedQuotaAfterGroup := snap.EstimatedQuotaBeforeGroup * groupRatio
	estimatedQuota, err := billingexpr.QuotaRoundStrict(estimatedQuotaAfterGroup)
	if err != nil {
		return nil, err
	}
	snap.GroupRatio = groupRatio
	snap.EstimatedQuotaAfterGroup = estimatedQuota
	return snap, nil
}

// PrepareTieredBillingForSelectedGroup refreshes routing-dependent billing
// state before an upstream attempt. An existing session reserves any higher
// estimate before sending. If the initial group was free and skipped
// pre-consume, switching to a paid group creates the session at that point.
func PrepareTieredBillingForSelectedGroup(c *gin.Context, relayInfo *relaycommon.RelayInfo) *types.NewAPIError {
	snap, err := refreshTieredBillingGroup(relayInfo)
	if err != nil {
		return types.NewErrorWithStatusCode(
			err,
			types.ErrorCodeModelPriceError,
			http.StatusBadRequest,
			types.ErrOptionWithSkipRetry(),
		)
	}
	if snap == nil {
		return nil
	}
	if IsAgentModelRelay(c) {
		// Agent calls already reserve their full admitted bound. The following
		// guard check rejects a changed group before any upstream dispatch.
		return nil
	}
	if snap.GroupRatio == 0 {
		// Paid-to-free keeps FreeModel as-is: FreeModel means "pre-consume was
		// skipped", which is not true once a session exists, and settlement
		// already yields 0 for a zero group ratio.
		return nil
	}

	// The selected group is paid; clear a FreeModel flag frozen when the
	// initial group was free so downstream state stays consistent.
	relayInfo.PriceData.FreeModel = false

	if relayInfo.Billing == nil {
		return PreConsumeBilling(c, snap.EstimatedQuotaAfterGroup, relayInfo)
	}
	if err := relayInfo.Billing.Reserve(snap.EstimatedQuotaAfterGroup); err != nil {
		return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
	}
	relayInfo.FinalPreConsumedQuota = relayInfo.Billing.GetPreConsumedQuota()
	return nil
}

// TryTieredSettle checks if the request uses tiered_expr billing and, if so,
// computes the actual quota using the captured BillingSnapshot. Returns:
//   - ok=true, quota, result  when tiered billing applies
//   - ok=false, 0, nil        when it doesn't (caller should fall through to existing logic)
func TryTieredSettle(relayInfo *relaycommon.RelayInfo, params billingexpr.TokenParams) (ok bool, quota int, result *billingexpr.TieredResult) {
	snap := relayInfo.TieredBillingSnapshot
	if snap == nil || snap.BillingMode != "tiered_expr" {
		return false, 0, nil
	}

	requestInput := billingexpr.RequestInput{}
	if relayInfo.BillingRequestInput != nil {
		requestInput = *relayInfo.BillingRequestInput
	}
	if relayInfo.BillingImageCount != nil {
		requestInput.ImageCount = relayInfo.BillingImageCount
	} else if snap.EstimatedImageCount != nil {
		requestInput.ImageCount = snap.EstimatedImageCount
	}

	tr, err := billingexpr.ComputeTieredQuotaWithRequest(snap, params, requestInput)
	if err != nil {
		quota = relayInfo.FinalPreConsumedQuota
		if quota <= 0 {
			quota = snap.EstimatedQuotaAfterGroup
		}
		return true, quota, nil
	}

	// Surface any single-request saturation from settlement onto RelayInfo so the
	// consume log records it under admin_info, regardless of which caller
	// (text, audio, WSS) consumes the returned quota. First non-nil wins.
	noteQuotaClamp(relayInfo, tr.Clamp)

	return true, tr.ActualQuotaAfterGroup, &tr
}

// A failed evaluation retains the reservation and its estimated billing unit.
// Successful evaluations always use the actual branch, including zero prices.
func isFixedPriceSettlement(info *relaycommon.RelayInfo, result *billingexpr.TieredResult) bool {
	if result != nil {
		return result.BillingUnit == billingexpr.BillingUnitRequest
	}
	snap := info.TieredBillingSnapshot
	return snap != nil && snap.BillingMode == "tiered_expr" && snap.EstimatedBillingUnit == billingexpr.BillingUnitRequest
}
