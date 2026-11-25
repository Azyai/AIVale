package billingexpr

import (
	"fmt"
	"math"

	"github.com/QuantumNous/new-api/common"
	"github.com/expr-lang/expr/ast"
	"github.com/expr-lang/expr/parser"
)

// AgentTokenQuotaUpperBound admits only a single tier containing a sum of
// non-negative literal prices times token variables. The limits are trusted
// bounds on *each* normalized input/output dimension, not tokenizer estimates.
// Callers must establish those bounds for the actual provider and reject
// usage outside them. Separate tool surcharges must also be ruled out.
func AgentTokenQuotaUpperBound(snap *BillingSnapshot, promptLimit, completionLimit uint64) (int64, error) {
	invalid := fmt.Errorf("agent token price has no provable upper bound")
	if snap == nil || snap.TaskUsageBilling || snap.ExprVersion != 1 || snap.ExprHash != ExprHashString(snap.ExprString) ||
		promptLimit == 0 || completionLimit == 0 || promptLimit > common.MaxQuota || completionLimit > common.MaxQuota ||
		math.IsNaN(snap.GroupRatio) || math.IsInf(snap.GroupRatio, 0) || snap.GroupRatio <= 0 ||
		math.IsNaN(snap.QuotaPerUnit) || math.IsInf(snap.QuotaPerUnit, 0) || snap.QuotaPerUnit <= 0 {
		return 0, invalid
	}
	if _, err := CompileFromCache(snap.ExprString); err != nil {
		return 0, invalid
	}
	_, body := ParseExprVersion(snap.ExprString)
	tree, err := parser.Parse(body)
	if err != nil {
		return 0, invalid
	}
	tier, ok := tree.Node.(*ast.CallNode)
	if !ok || len(tier.Arguments) != 2 {
		return 0, invalid
	}
	name, ok := tier.Callee.(*ast.IdentifierNode)
	if !ok || name.Value != "tier" {
		return 0, invalid
	}
	if _, ok := tier.Arguments[0].(*ast.StringNode); !ok {
		return 0, invalid
	}
	bound, ok := agentTokenTermsUpperBound(tier.Arguments[1], float64(promptLimit), float64(completionLimit))
	if !ok {
		return 0, invalid
	}
	// Round upward after each floating-point operation; settlement uses the
	// same order but rounds to nearest, so this cannot understate its result.
	bound = math.Nextafter(bound/1_000_000, math.Inf(1))
	bound = math.Nextafter(bound*snap.QuotaPerUnit, math.Inf(1))
	bound = math.Nextafter(bound*snap.GroupRatio, math.Inf(1))
	if math.IsNaN(bound) || math.IsInf(bound, 0) || bound < 0 || bound > common.MaxQuota {
		return 0, invalid
	}
	quota, err := common.QuotaFromFloatStrict(math.Ceil(bound))
	if err != nil || quota <= 0 {
		return 0, invalid
	}
	return int64(quota), nil
}

// agentTokenTermsUpperBound uses directed rounding at each AST operation.
// Only canonical linear terms are allowed; general arithmetic, conditionals,
// request probes, fixed prices, and hidden multipliers are rejected.
func agentTokenTermsUpperBound(node ast.Node, prompt, completion float64) (float64, bool) {
	binary, ok := node.(*ast.BinaryNode)
	if !ok {
		return 0, false
	}
	if binary.Operator == "+" {
		left, lok := agentTokenTermsUpperBound(binary.Left, prompt, completion)
		right, rok := agentTokenTermsUpperBound(binary.Right, prompt, completion)
		if !lok || !rok {
			return 0, false
		}
		result := math.Nextafter(left+right, math.Inf(1))
		return result, !math.IsInf(result, 0)
	}
	if binary.Operator != "*" {
		return 0, false
	}
	variable, ok := binary.Left.(*ast.IdentifierNode)
	coefficient, literal := requestRuleNumber(binary.Right)
	if !ok || !literal {
		variable, ok = binary.Right.(*ast.IdentifierNode)
		coefficient, literal = requestRuleNumber(binary.Left)
	}
	if !ok || !literal || coefficient < 0 || math.IsNaN(coefficient) || math.IsInf(coefficient, 0) {
		return 0, false
	}
	var limit float64
	switch variable.Value {
	case "p", "cr", "cc", "cc1h", "img", "img_cr", "ai", "ai_cr", "vi", "vi_cr":
		limit = prompt
	case "c", "img_o", "ao", "vo":
		limit = completion
	default:
		return 0, false
	}
	result := math.Nextafter(limit*coefficient, math.Inf(1))
	return result, !math.IsInf(result, 0)
}
