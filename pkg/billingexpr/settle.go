package billingexpr

import (
	"fmt"
	"math"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
)

// quotaConversion converts raw expression output to quota based on the
// expression version. This is the central dispatch point for future versions
// that may use a different conversion formula.
func quotaConversion(exprOutput float64, snap *BillingSnapshot, unit BillingUnit) float64 {
	// Metered task leaves emit USD directly. A fixed() leaf always emits the
	// ordinary expression's million-scaled USD, including inside a task.
	if snap.TaskUsageBilling && unit != BillingUnitRequest {
		return exprOutput * snap.QuotaPerUnit
	}
	switch snap.ExprVersion {
	default: // v1: coefficients are $/1M tokens prices
		return exprOutput / 1_000_000 * snap.QuotaPerUnit
	}
}

// ComputeTieredQuota runs the Expr from a frozen BillingSnapshot against
// actual token counts and returns the settlement result.
func ComputeTieredQuota(snap *BillingSnapshot, params TokenParams) (TieredResult, error) {
	return ComputeTieredQuotaWithRequest(snap, params, RequestInput{})
}

func ComputeTieredQuotaWithRequest(snap *BillingSnapshot, params TokenParams, request RequestInput) (TieredResult, error) {
	if snap.TaskUsageBilling && request.ImageCount == nil &&
		UsesFixedPricingByHash(snap.ExprString, snap.ExprHash) && UsedVarsByHash(snap.ExprString, snap.ExprHash)["image_count"] {
		// Task counts are validated by the executing adaptor and frozen in the
		// task's usage facts. Never price an unmetered batch as one image.
		count, ok := request.Usage["image_count"].(float64)
		minimum := 1.0
		if snap.EstimatedImageCount != nil {
			minimum = 0
			request.allowZeroImageCount = true
		}
		if !ok || count < minimum || count > float64(dto.MaxImageN) || math.Trunc(count) != count {
			return TieredResult{}, fmt.Errorf("fixed image pricing requires a valid image_count from the task adaptor")
		}
		imageCount := int(count)
		request.ImageCount = &imageCount
	}
	cost, trace, err := RunExprByHashWithRequest(snap.ExprString, snap.ExprHash, params, request)
	if err != nil {
		return TieredResult{}, err
	}

	quotaBeforeGroup := quotaConversion(cost, snap, trace.BillingUnit)
	afterGroup, clamp := common.QuotaRoundChecked(quotaBeforeGroup * snap.GroupRatio)
	crossed := trace.MatchedTier != snap.EstimatedTier

	result := TieredResult{
		ImageCount:             trace.ImageCount,
		BillingUnit:            trace.BillingUnit,
		FixedPrice:             trace.FixedPrice,
		ActualQuotaBeforeGroup: quotaBeforeGroup,
		ActualQuotaAfterGroup:  afterGroup,
		MatchedTier:            trace.MatchedTier,
		RequestRules:           trace.RequestRules,
		CrossedTier:            crossed,
		Clamp:                  clamp,
	}
	if trace.BillingUnit == BillingUnitToken {
		used := UsedVarsByHash(snap.ExprString, snap.ExprHash)
		if used["img_cr"] || used["ai_cr"] || used["vi"] || used["vi_cr"] || used["vo"] {
			result.BillingTokens = &params
		}
	}
	return result, nil
}
