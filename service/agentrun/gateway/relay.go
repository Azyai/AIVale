// Package gateway adapts the internal Agent broker to the ordinary model
// gateway. It never calls a provider adaptor or adjusts a wallet itself.
package gateway

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	relaytypes "github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/expr-lang/expr/ast"
	"github.com/expr-lang/expr/parser"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

var ErrUnavailable = errors.New("agent model gateway unavailable")

type Adapter struct{}

// Quote accepts only one unconditional fixed-price AST leaf. This is a proof
// of a constant price, rather than evaluating a dynamic expression at one
// selected input and calling that value an upper bound.
func (Adapter) Quote(ctx context.Context, identity agenttypes.ModelCallIdentity, modelName string) (application.ModelBrokerQuote, error) {
	return (Adapter{}).quote(ctx, identity, modelName, false, false)
}

// QuoteRequest binds the quote to the canonical request already hashed by the
// broker. The same immutable bytes are rechecked before relay and dispatch.
func (adapter Adapter) QuoteRequest(ctx context.Context, identity agenttypes.ModelCallIdentity, modelName string, body []byte) (application.ModelBrokerQuote, error) {
	return adapter.quoteRequest(ctx, identity, modelName, body, false)
}

func (adapter Adapter) quoteRequest(ctx context.Context, identity agenttypes.ModelCallIdentity, modelName string, body []byte, alreadyReserved bool) (application.ModelBrokerQuote, error) {
	if len(body) == 0 || len(body) > 60*1024 {
		return application.ModelBrokerQuote{}, ErrUnavailable
	}
	digest := sha256.Sum256(body)
	if hex.EncodeToString(digest[:]) != identity.RequestHash {
		return application.ModelBrokerQuote{}, ErrUnavailable
	}
	var request struct {
		Model               string `json:"model"`
		MaxTokens           *uint  `json:"max_tokens"`
		MaxCompletionTokens *uint  `json:"max_completion_tokens"`
	}
	if _, err := common.UnmarshalJSONObjectStrict(body); err != nil || common.Unmarshal(body, &request) != nil ||
		request.Model != modelName || (request.MaxTokens == nil) == (request.MaxCompletionTokens == nil) {
		return application.ModelBrokerQuote{}, ErrUnavailable
	}
	limit := request.MaxTokens
	if limit == nil {
		limit = request.MaxCompletionTokens
	}
	if *limit == 0 || helper.ExceedsMaxTokensLimit(limit) {
		return application.ModelBrokerQuote{}, ErrUnavailable
	}
	// A dynamic quote is usable only if the relay guard subsequently verifies
	// the exact official channel before pre-consume and again before dispatch.
	allowDeepSeek := modelName == "deepseek-flash" && *limit <= 393216
	return adapter.quote(ctx, identity, modelName, alreadyReserved, allowDeepSeek)
}

func (Adapter) quote(ctx context.Context, identity agenttypes.ModelCallIdentity, modelName string, alreadyReserved, allowDeepSeek bool) (application.ModelBrokerQuote, error) {
	var empty application.ModelBrokerQuote
	if ctx == nil || ctx.Err() != nil || model.DB == nil || (identity.FundingTokenID <= 0 && !identity.WalletFunding) || identity.TeamID < 0 || identity.ExecutionUserID <= 0 ||
		modelName == "" || common.BatchUpdateEnabled || common.RedisEnabled || common.MemoryCacheEnabled || common.DebugEnabled ||
		modelName != "deepseek-flash" && model_setting.GetGrokSettings().ViolationDeductionEnabled {
		return empty, ErrUnavailable
	}
	db := model.DB.WithContext(ctx).Session(&gorm.Session{Logger: gormlogger.Discard})
	if err := model.CheckSiteEnabled(db, identity.SiteID); err != nil {
		return empty, ErrUnavailable
	}
	var token model.Token
	if !identity.WalletFunding {
		if err := db.Select("id", "user_id", "team_id", "status", "expired_time", "remain_quota", "unlimited_quota", "group", "auto_groups", "allow_ips", "model_limits_enabled", "model_limits").
			Where("id = ? AND team_id = ? AND user_id = ?", identity.FundingTokenID, identity.FundingTeamID(), identity.ExecutionUserID).Take(&token).Error; err != nil {
			return empty, ErrUnavailable
		}
		if token.Status != common.TokenStatusEnabled || token.ExpiredTime != -1 && token.ExpiredTime <= time.Now().Unix() ||
			!alreadyReserved && !token.UnlimitedQuota && token.RemainQuota <= 0 || token.Group == "auto" || token.AutoGroups != "" || len(token.GetIpLimits()) != 0 ||
			token.ModelLimitsEnabled && !middleware.TokenModelLimitAllows(token.GetModelLimitsMap(), modelName) {
			return empty, ErrUnavailable
		}
	}
	var user model.User
	if err := db.Select("id", "status", "group", "setting").Where("id = ? AND status = ? AND site_id = ?", identity.ExecutionUserID, common.UserStatusEnabled, identity.SiteID).Take(&user).Error; err != nil {
		return empty, ErrUnavailable
	}
	usingGroup := user.Group
	if token.Group != "" {
		if _, allowed := service.GetUserUsableGroups(user.Group)[token.Group]; !allowed || !ratio_setting.ContainsGroupRatio(token.Group) {
			return empty, ErrUnavailable
		}
		usingGroup = token.Group
	}
	if usingGroup == "auto" || billing_setting.GetBillingMode(modelName) != billing_setting.BillingModeTieredExpr {
		return empty, ErrUnavailable
	}
	expression, ok := billing_setting.GetBillingExpr(modelName)
	if !ok {
		return empty, ErrUnavailable
	}
	_, body := billingexpr.ParseExprVersion(expression)
	tree, err := parser.Parse(body)
	if err != nil {
		return empty, ErrUnavailable
	}
	tier, ok := tree.Node.(*ast.CallNode)
	if !ok || len(tier.Arguments) != 2 {
		return empty, ErrUnavailable
	}
	callee, ok := tier.Callee.(*ast.IdentifierNode)
	if !ok || callee.Value != "tier" {
		return empty, ErrUnavailable
	}
	if _, ok := tier.Arguments[0].(*ast.StringNode); !ok {
		return empty, ErrUnavailable
	}
	fixed, fixedPrice := tier.Arguments[1].(*ast.CallNode)
	if fixedPrice {
		callee, ok = fixed.Callee.(*ast.IdentifierNode)
		fixedPrice = ok && callee.Value == "fixed" && len(fixed.Arguments) == 1
		if fixedPrice {
			switch fixed.Arguments[0].(type) {
			case *ast.IntegerNode, *ast.FloatNode:
			default:
				fixedPrice = false
			}
		}
	}
	if !fixedPrice && !allowDeepSeek {
		return empty, ErrUnavailable
	}
	if _, err := billingexpr.CompileFromCache(expression); err != nil {
		return empty, ErrUnavailable
	}
	// Current primary-database options must agree with the gateway instance.
	// This prevents a stale process cache from authorizing an old price.
	var options []model.Option
	if err := db.Where(map[string]any{"key": []string{"billing_setting.billing_mode", "billing_setting.billing_expr", "GroupRatio", "GroupGroupRatio"}}).Find(&options).Error; err != nil {
		return empty, ErrUnavailable
	}
	modeFound, expressionFound := false, false
	for _, option := range options {
		switch option.Key {
		case "billing_setting.billing_mode", "billing_setting.billing_expr":
			var values map[string]string
			if common.UnmarshalJsonStr(option.Value, &values) != nil {
				return empty, ErrUnavailable
			}
			if option.Key == "billing_setting.billing_mode" {
				modeFound = values[modelName] == billing_setting.BillingModeTieredExpr
			} else {
				expressionFound = values[modelName] == expression
			}
		case "GroupRatio":
			var values map[string]float64
			if common.UnmarshalJsonStr(option.Value, &values) != nil {
				return empty, ErrUnavailable
			}
			stored, present := values[usingGroup]
			if !present || stored != ratio_setting.GetGroupRatio(usingGroup) {
				return empty, ErrUnavailable
			}
		case "GroupGroupRatio":
			var values map[string]map[string]float64
			if common.UnmarshalJsonStr(option.Value, &values) != nil {
				return empty, ErrUnavailable
			}
			stored, present := values[user.Group][usingGroup]
			current, exists := ratio_setting.GetGroupGroupRatio(user.Group, usingGroup)
			if present != exists || present && stored != current {
				return empty, ErrUnavailable
			}
		}
	}
	if !modeFound || !expressionFound {
		return empty, ErrUnavailable
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://agent-broker.internal/v1/chat/completions", bytes.NewReader([]byte(`{}`)))
	if err != nil {
		return empty, ErrUnavailable
	}
	request.Header.Set("Content-Type", "application/json")
	c := &gin.Context{Request: request}
	defer common.CleanupBodyStorage(c)
	common.SetContextKey(c, constant.ContextKeyUsingGroup, usingGroup)
	info := &relaycommon.RelayInfo{OriginModelName: modelName, UserId: user.Id, UserGroup: user.Group, UsingGroup: usingGroup, UserSetting: user.GetSetting(), Request: &dto.GeneralOpenAIRequest{Model: modelName}}
	if _, err := helper.ModelPriceHelper(c, info, 0, &relaytypes.TokenCountMeta{}); err != nil {
		return empty, ErrUnavailable
	}
	if info.TieredBillingSnapshot == nil || info.TieredBillingSnapshot.ModelName != modelName || info.TieredBillingSnapshot.ExprString != expression {
		return empty, ErrUnavailable
	}
	var upperQuota int64
	var maxInput, maxCompletion uint64
	if fixedPrice {
		settlement, err := billingexpr.ComputeTieredQuota(info.TieredBillingSnapshot, billingexpr.TokenParams{})
		if err != nil || settlement.Clamp != nil || settlement.BillingUnit != billingexpr.BillingUnitRequest || settlement.ActualQuotaAfterGroup <= 0 ||
			math.IsNaN(info.TieredBillingSnapshot.GroupRatio) || math.IsInf(info.TieredBillingSnapshot.GroupRatio, 0) ||
			settlement.ActualQuotaAfterGroup != info.PriceData.QuotaToPreConsume {
			return empty, ErrUnavailable
		}
		upperQuota = int64(settlement.ActualQuotaAfterGroup)
	} else {
		// The official deepseek-flash API documents a 1M context and 384K
		// maximum output. Round the context upward to 2^20 and use the full
		// output maximum, independently of local token estimates. Dispatch
		// must additionally prove the actual channel is the official endpoint.
		// https://api-docs.deepseek.com/quick_start/pricing/
		maxInput, maxCompletion = 1048576, 393216
		upperQuota, err = billingexpr.AgentTokenQuotaUpperBound(info.TieredBillingSnapshot, maxInput, maxCompletion)
		if err != nil {
			return empty, ErrUnavailable
		}
	}
	if !service.AgentModelFixedPriceSupported(c, info) {
		return empty, ErrUnavailable
	}
	hash, err := service.AgentModelPriceSnapshotHash(info.TieredBillingSnapshot)
	if err != nil {
		return empty, ErrUnavailable
	}
	price, err := common.Marshal(map[string]any{"schema_version": 1, "pricing_snapshot_hash": hash, "snapshot": info.TieredBillingSnapshot})
	if err != nil || len(price) > 60*1024 {
		return empty, ErrUnavailable
	}
	return application.ModelBrokerQuote{PricingHash: hash, UpperBoundQuota: upperQuota, MaxInputTokens: maxInput, MaxCompletionTokens: maxCompletion}, nil
}

func (adapter Adapter) Relay(ctx context.Context, request application.ModelBrokerRelayRequest) (result application.ModelBrokerRelayResult, relayErr error) {
	var empty application.ModelBrokerRelayResult
	var guard *service.AgentModelRelayGuard
	var upstreamRequestID *string
	defer func() {
		if recover() != nil {
			result.Body, relayErr = nil, ErrUnavailable
			if guard != nil {
				result.Receipt = modelBrokerReceipt(guard.Receipt, request.PricingHash, upstreamRequestID)
			}
		}
	}()
	if ctx == nil || ctx.Err() != nil || request.ResolveFundingKey == nil || agenttypes.ValidateModelCallIdentity(request.Identity) != nil ||
		len(request.Body) == 0 || len(request.Body) > 60*1024 {
		return empty, ErrUnavailable
	}
	request.Body = append([]byte(nil), request.Body...)
	digest := sha256.Sum256(request.Body)
	if hex.EncodeToString(digest[:]) != request.Identity.RequestHash {
		return empty, ErrUnavailable
	}
	object, err := common.UnmarshalJSONObjectStrict(request.Body)
	if err != nil {
		return empty, ErrUnavailable
	}
	for key := range object {
		switch key {
		case "model", "messages", "max_tokens", "max_completion_tokens", "stream", "n", "temperature":
		default:
			return empty, ErrUnavailable
		}
	}
	var body struct {
		Model    string `json:"model"`
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		MaxTokens           *uint    `json:"max_tokens"`
		MaxCompletionTokens *uint    `json:"max_completion_tokens"`
		Stream              *bool    `json:"stream"`
		N                   *int     `json:"n"`
		Temperature         *float64 `json:"temperature"`
	}
	if common.Unmarshal(request.Body, &body) != nil || body.Model != request.ModelName || len(body.Messages) == 0 || len(body.Messages) > 64 ||
		body.Stream != nil && *body.Stream || body.N != nil && *body.N != 1 || (body.MaxTokens == nil) == (body.MaxCompletionTokens == nil) {
		return empty, ErrUnavailable
	}
	if body.Temperature != nil && (math.IsNaN(*body.Temperature) || math.IsInf(*body.Temperature, 0) || *body.Temperature < 0 || *body.Temperature > 2) {
		return empty, ErrUnavailable
	}
	var rawMessages []map[string]common.RawMessage
	if common.Unmarshal(object["messages"], &rawMessages) != nil {
		return empty, ErrUnavailable
	}
	for index, message := range body.Messages {
		if len(rawMessages[index]) != 2 || rawMessages[index]["role"] == nil || rawMessages[index]["content"] == nil {
			return empty, ErrUnavailable
		}
		content := bytes.TrimSpace(rawMessages[index]["content"])
		if len(content) < 2 || content[0] != '"' || message.Content == "" {
			return empty, ErrUnavailable
		}
		switch message.Role {
		case "system", "developer", "user", "assistant":
		default:
			return empty, ErrUnavailable
		}
	}
	maxOutput := body.MaxTokens
	if maxOutput == nil {
		maxOutput = body.MaxCompletionTokens
	}
	if *maxOutput == 0 || helper.ExceedsMaxTokensLimit(maxOutput) {
		return empty, ErrUnavailable
	}
	quote, err := adapter.QuoteRequest(ctx, request.Identity, request.ModelName, request.Body)
	if err != nil || quote.PricingHash != request.PricingHash || quote.UpperBoundQuota != request.UpperBoundQuota {
		return empty, ErrUnavailable
	}
	key, err := request.ResolveFundingKey(ctx)
	if err != nil || key == "" && !request.Identity.WalletFunding {
		return empty, ErrUnavailable
	}
	// Match an incoming server request: the ordinary relay joins URL.String()
	// to the selected provider base, so this must remain a relative route.
	httpRequest, err := http.NewRequestWithContext(ctx, http.MethodPost, "/v1/chat/completions", bytes.NewReader(request.Body))
	if err != nil {
		return empty, ErrUnavailable
	}
	httpRequest.RemoteAddr = "127.0.0.1:0"
	httpRequest.Header.Set("Content-Type", "application/json")
	if !request.Identity.WalletFunding {
		httpRequest.Header.Set("Authorization", "Bearer "+key)
	}
	keyDigest := sha256.Sum256([]byte(key))
	key = ""
	expiresAt := time.Now().Add(5 * time.Second).UnixMilli()
	if deadline, ok := ctx.Deadline(); ok {
		expiresAt = min(expiresAt, deadline.UnixMilli())
	}
	guard = &service.AgentModelRelayGuard{Identity: request.Identity, ModelName: request.ModelName, PricingHash: request.PricingHash, UpperBoundQuota: request.UpperBoundQuota,
		MaxInputTokens: quote.MaxInputTokens, MaxCompletionTokens: quote.MaxCompletionTokens, MaxOutputTokens: uint64(*maxOutput), ExpiresAt: expiresAt}
	guard.Revalidate = func(checkCtx context.Context) error {
		currentKey, err := request.ResolveFundingKey(checkCtx)
		if err != nil || sha256.Sum256([]byte(currentKey)) != keyDigest {
			return ErrUnavailable
		}
		currentQuote, err := adapter.quoteRequest(checkCtx, request.Identity, request.ModelName, request.Body, true)
		if err != nil || currentQuote != quote {
			return ErrUnavailable
		}
		return nil
	}
	writer := &responseBuffer{headers: make(http.Header)}
	panicked := false
	authorize := middleware.TokenAuth()
	if request.Identity.WalletFunding {
		authorize = func(c *gin.Context) {
			if guard.Revalidate(c.Request.Context()) != nil || !middleware.SetupAccountWalletContext(c, int(request.Identity.ExecutionUserID)) {
				c.AbortWithStatus(http.StatusUnauthorized)
				return
			}
			c.Next()
		}
	}
	engine := gin.New()
	engine.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) {
		panicked = true
		c.AbortWithStatus(http.StatusInternalServerError)
	}), func(c *gin.Context) {
		// This engine is reached only after broker authorization and its frozen
		// Run identity. Public headers never populate the site context here.
		c.Set("site_id", request.Identity.SiteID)
		c.Request = c.Request.WithContext(model.WithSiteContext(c.Request.Context(), request.Identity.SiteID))
		common.SetContextKey(c, common.RequestIdKey, request.Identity.GatewayRequestID)
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), common.RequestIdKey, request.Identity.GatewayRequestID))
		c.Next()
	}, middleware.CORS(), middleware.DecompressRequestMiddleware(), middleware.BodyStorageCleanup(), middleware.StatsMiddleware(), middleware.RouteTag("relay"), middleware.SystemPerformanceCheck(), authorize, middleware.ModelRequestRateLimit(), middleware.Distribute())
	engine.POST("/v1/chat/completions", func(c *gin.Context) {
		service.BindAgentModelRelay(c, guard)
		controller.Relay(c, relaytypes.RelayFormatOpenAI)
		upstream := c.GetString(common.UpstreamRequestIdKey)
		if upstream != "" {
			upstreamRequestID = &upstream
		}
	})
	engine.ServeHTTP(writer, httpRequest)
	result = application.ModelBrokerRelayResult{StatusCode: writer.status, Body: append([]byte(nil), writer.body.Bytes()...), Receipt: modelBrokerReceipt(guard.Receipt, request.PricingHash, upstreamRequestID)}
	if result.StatusCode == 0 {
		result.StatusCode = http.StatusOK
	}
	if writer.failed || panicked {
		result.Body = nil
		return result, ErrUnavailable
	}
	return result, nil
}

func modelBrokerReceipt(receipt service.AgentModelReceipt, pricingHash string, upstreamRequestID *string) agenttypes.ModelBrokerReceipt {
	usageFacts := map[string]any{"schema_version": 1, "usage_status": "unavailable"}
	if receipt.UsageObserved {
		usageFacts = map[string]any{"schema_version": 1, "prompt_tokens": receipt.PromptTokens, "completion_tokens": receipt.CompletionTokens}
	}
	if receipt.ObservedQuota != nil {
		usageFacts["unconfirmed_charge_quota"] = strconv.FormatInt(*receipt.ObservedQuota, 10)
	}
	usage, _ := common.Marshal(usageFacts)
	price, _ := common.Marshal(map[string]any{"schema_version": 1, "pricing_snapshot_hash": pricingHash})
	if receipt.PricingSnapshotJSON != "" {
		price = []byte(receipt.PricingSnapshotJSON)
	}
	var channelID *int64
	if receipt.ChannelID > 0 {
		id := receipt.ChannelID
		channelID = &id
	}
	result := agenttypes.ModelBrokerReceipt{ActualQuota: receipt.ActualQuota, PreconsumeQuota: receipt.PreconsumeQuota, FundingState: receipt.FundingState, TokenState: receipt.TokenState, FundingSource: receipt.FundingSource,
		ConsumeLogID: receipt.ConsumeLogID, ChannelID: channelID, UpstreamRequestID: upstreamRequestID, UsageJSON: string(usage), PricingSnapshotJSON: string(price), RespondedAt: receipt.RespondedAt}
	if result.FundingState == "" {
		result.FundingState = "unknown"
	}
	if result.TokenState == "" {
		result.TokenState = "unknown"
	}
	return result
}

// responseBuffer bounds model output retained by the broker. It is an HTTP
// response writer, not an additional network listener or a public API surface.
type responseBuffer struct {
	headers http.Header
	body    bytes.Buffer
	status  int
	failed  bool
}

func (writer *responseBuffer) Header() http.Header { return writer.headers }
func (writer *responseBuffer) WriteHeader(status int) {
	if writer.status == 0 {
		writer.status = status
	}
}
func (writer *responseBuffer) Write(data []byte) (int, error) {
	if writer.status == 0 {
		writer.status = http.StatusOK
	}
	if len(data) > 2*1024*1024-writer.body.Len() {
		writer.failed = true
		return 0, io.ErrShortBuffer
	}
	return writer.body.Write(data)
}
func (*responseBuffer) Flush() {}

var _ http.ResponseWriter = (*responseBuffer)(nil)
var _ application.ModelBrokerGateway = Adapter{}
