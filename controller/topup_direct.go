package controller

import (
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

const (
	directNotifyBodyLimit = 64 << 10
	directMinAmountCents  = 1
	alipayMaxAmountCents  = 100_000_000 * 100
)

type directTopUpConfig struct {
	provider   string
	appID      string
	merchantID string
	alipay     *operation_setting.AlipayPayConfig
	wechat     *operation_setting.WeChatPayConfig
}

func loadDirectTopUpConfig(method string, requireEnabled bool) *directTopUpConfig {
	switch method {
	case model.PaymentMethodAlipayDirect:
		config := operation_setting.GetAlipayPayConfig()
		if requireEnabled && !config.Enabled || config.AppID == "" || config.SellerID == "" || config.PrivateKey == "" || config.PublicKey == "" {
			return nil
		}
		provider := model.PaymentProviderAlipayDirect
		if config.Sandbox {
			if !operation_setting.AlipayPaySandboxAllowed() {
				return nil
			}
			provider = model.PaymentProviderAlipaySandbox
		} else if alipayLocalVerificationRequested() {
			provider = model.PaymentProviderAlipayLocalVerification
		} else if requireEnabled && alipayManualSettlementRequested() {
			provider = model.PaymentProviderAlipayManualSettlement
		}
		return &directTopUpConfig{provider: provider, appID: config.AppID, merchantID: config.SellerID, alipay: &config}
	case model.PaymentMethodWeChatNative:
		config := operation_setting.GetWeChatPayConfig()
		if requireEnabled && !config.Enabled || config.AppID == "" || config.MerchantID == "" || config.MerchantSerial == "" || config.PrivateKey == "" || config.PlatformKeyID == "" || config.PlatformPublicKey == "" || config.APIv3Key == "" {
			return nil
		}
		return &directTopUpConfig{provider: model.PaymentProviderWeChatNative, appID: config.AppID, merchantID: config.MerchantID, wechat: &config}
	}
	return nil
}

func isDirectPaymentHTTPSURL(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && parsed.Hostname() != "" && parsed.User == nil && parsed.RawQuery == "" && !parsed.ForceQuery && parsed.Fragment == ""
}

func alipaySandboxQueryOnlyRequested() bool {
	enabled, _ := strconv.ParseBool(os.Getenv("ALIPAY_PAY_SANDBOX_QUERY_ONLY"))
	return enabled
}

func alipayLocalVerificationRequested() bool {
	enabled, _ := strconv.ParseBool(os.Getenv("ALIPAY_PAY_LOCAL_VERIFICATION"))
	return enabled
}

func alipayManualSettlementRequested() bool {
	enabled, _ := strconv.ParseBool(os.Getenv("ALIPAY_PAY_MANUAL_SETTLEMENT"))
	return enabled
}

func alipayManualSettlementAvailable(config operation_setting.AlipayPayConfig) bool {
	return alipayManualSettlementRequested() && !config.Sandbox && !alipayLocalVerificationRequested() && !alipaySandboxQueryOnlyRequested()
}

func isLoopbackAlipayVerification(c *gin.Context) bool {
	peer, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	if err != nil || !net.ParseIP(peer).IsLoopback() {
		return false
	}
	authority, err := url.Parse("http://" + c.Request.Host)
	if err != nil || authority.User != nil || authority.Path != "" || authority.RawQuery != "" || authority.Fragment != "" {
		return false
	}
	host := strings.ToLower(authority.Hostname())
	return host == "localhost" || strings.HasSuffix(host, ".localhost") || net.ParseIP(host).IsLoopback()
}

func (config *directTopUpConfig) canStartCheckout(callbackBase string) bool {
	if config == nil {
		return false
	}
	if config.alipay != nil && alipayManualSettlementRequested() {
		return config.provider == model.PaymentProviderAlipayManualSettlement && alipayManualSettlementAvailable(*config.alipay)
	}
	localVerification := alipayLocalVerificationRequested()
	sandboxVerification := alipaySandboxQueryOnlyRequested()
	if config.alipay != nil && (localVerification || sandboxVerification) {
		pilotID, err := strconv.Atoi(strings.TrimSpace(os.Getenv("PAYMENT_DIRECT_TEST_USER_ID")))
		listenIP := net.ParseIP(os.Getenv("HTTP_LISTEN_HOST"))
		if err != nil || pilotID <= 0 || !listenIP.IsLoopback() || localVerification && sandboxVerification {
			return false
		}
		if localVerification {
			return config.provider == model.PaymentProviderAlipayLocalVerification
		}
		return config.provider == model.PaymentProviderAlipaySandbox
	}
	return isDirectPaymentHTTPSURL(callbackBase)
}

func IsAlipayDirectTopUpEnabled() bool {
	return isPaymentComplianceConfirmed() && loadDirectTopUpConfig(model.PaymentMethodAlipayDirect, true).canStartCheckout(service.GetCallbackAddress())
}

func IsWeChatNativeTopUpEnabled() bool {
	return isPaymentComplianceConfirmed() && loadDirectTopUpConfig(model.PaymentMethodWeChatNative, true).canStartCheckout(service.GetCallbackAddress())
}

type directTopUpRequest struct {
	Amount        *int64 `json:"amount"`
	AmountCents   *int64 `json:"amount_cents"`
	PaymentMethod string `json:"payment_method"`
	TeamID        int    `json:"team_id"`
}

type directTopUpOrderQuote struct {
	config        *directTopUpConfig
	paymentMethod string
	cashAmount    bool
	storedAmount  int64
	amountCents   int64
	creditQuota   int
}

func directTopUpQuote(c *gin.Context) (directTopUpOrderQuote, bool) {
	var quote directTopUpOrderQuote
	var req directTopUpRequest
	if c.ShouldBindJSON(&req) != nil || req.Amount != nil && req.AmountCents != nil {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "参数错误"})
		return quote, false
	}
	userID := c.GetInt("id")
	if _, targetErr := resolveTopUpTarget(userID, req.TeamID); rejectTopUpTargetError(c, targetErr) {
		return quote, false
	}
	if !isDirectPaymentTestUser(c) {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "该支付方式未启用"})
		return quote, false
	}
	config := loadDirectTopUpConfig(req.PaymentMethod, true)
	if !isPaymentComplianceConfirmed() || !config.canStartCheckout(service.GetCallbackAddress()) ||
		config.provider == model.PaymentProviderAlipayLocalVerification && !isLoopbackAlipayVerification(c) {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "该支付方式未启用"})
		return quote, false
	}
	quote.config = config
	quote.paymentMethod = req.PaymentMethod
	quote.cashAmount = req.AmountCents != nil

	var amount int64
	if req.Amount != nil {
		amount = *req.Amount
	}
	const invalidCashAmount = "人民币充值金额超出支付范围"
	var err error
	if quote.cashAmount {
		quote.amountCents = *req.AmountCents
		if quote.amountCents < directMinAmountCents || config.alipay != nil && quote.amountCents > alipayMaxAmountCents {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": invalidCashAmount})
			return quote, false
		}
	} else {
		minimum := getMinTopup()
		if amount < minimum {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": fmt.Sprintf("充值数量不能小于 %d", minimum)})
			return quote, false
		}
		quote.creditQuota, err = validateTopUpQuota(amount)
		if err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": err.Error()})
			return quote, false
		}
	}
	group, err := model.GetUserGroup(userID, true)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "获取用户分组失败"})
		return quote, false
	}
	if quote.cashAmount {
		quote.creditQuota, quote.storedAmount, err = directCashTopUpCredit(quote.amountCents, group)
	} else {
		price := getPayMoney(amount, group)
		if math.IsNaN(price) || math.IsInf(price, 0) || price < 0.01 {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": invalidCashAmount})
			return quote, false
		}
		cents := decimal.NewFromFloat(price).Shift(2).Round(0).BigInt()
		if !cents.IsInt64() || config.alipay != nil && cents.Int64() > alipayMaxAmountCents {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": invalidCashAmount})
			return quote, false
		}
		quote.amountCents = cents.Int64()
		quote.storedAmount = amount
		if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
			quote.storedAmount = decimal.NewFromInt(amount).Div(decimal.NewFromFloat(common.QuotaPerUnit)).IntPart()
		}
	}
	if err == nil {
		if model.IsDirectTopUpVerificationProvider(config.provider) {
			quote.creditQuota = 0
		} else {
			err = model.ValidateTopUpQuotaCapacity(userID, quote.creditQuota)
		}
	}
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": err.Error()})
		return quote, false
	}
	return quote, true
}

func directCashTopUpCredit(cents int64, group string) (int, int64, error) {
	price, quotaPerUnit := operation_setting.Price, common.QuotaPerUnit
	groupRatio := common.GetTopupGroupRatio(group)
	if groupRatio == 0 {
		groupRatio = 1
	}
	for _, value := range []float64{price, quotaPerUnit, groupRatio} {
		if value <= 0 || math.IsNaN(value) || math.IsInf(value, 0) {
			return 0, 0, fmt.Errorf("充值价格配置无效")
		}
	}
	// Cash purchases use the standard group price. Preset discounts belong to
	// the existing amount-based purchases, whose amount is in quota units.
	unitPrice := decimal.NewFromFloat(price).Mul(decimal.NewFromFloat(groupRatio))
	quotaUnit := decimal.NewFromFloat(quotaPerUnit)
	credit, _ := decimal.NewFromInt(cents).Shift(-2).Mul(quotaUnit).QuoRem(unitPrice, 0)
	creditedQuota, err := validateCreditedQuota(credit)
	if err != nil {
		return 0, 0, err
	}
	// Keep Amount as the legacy whole-unit projection. Settlement and current
	// order history use the integer quota snapshot for fractional purchases.
	storedAmount, _ := credit.QuoRem(quotaUnit, 0)
	if !storedAmount.BigInt().IsInt64() {
		return 0, 0, fmt.Errorf("充值额度超出系统可表示范围")
	}
	return creditedQuota, storedAmount.IntPart(), nil
}

func QuoteDirectTopUp(c *gin.Context) {
	quote, ok := directTopUpQuote(c)
	if !ok {
		return
	}
	var data any = fmt.Sprintf("%d.%02d", quote.amountCents/100, quote.amountCents%100)
	if quote.cashAmount {
		data = gin.H{"amount_cents": quote.amountCents, "credit_quota": quote.creditQuota}
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": data})
}

func RequestDirectTopUp(c *gin.Context) {
	quote, ok := directTopUpQuote(c)
	if !ok {
		return
	}
	config, amountCents := quote.config, quote.amountCents
	callbackBase := strings.TrimRight(service.GetCallbackAddress(), "/")
	if !config.canStartCheckout(callbackBase) {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "该支付方式未启用"})
		return
	}
	randomID, err := common.GenerateRandomCharsKey(29)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"message": "error", "data": "创建充值订单失败"})
		return
	}
	tradeNo := "AVD" + randomID
	sandbox := config.provider == model.PaymentProviderAlipaySandbox
	localVerification := config.provider == model.PaymentProviderAlipayLocalVerification
	manualSettlement := config.provider == model.PaymentProviderAlipayManualSettlement
	order := model.TopUp{
		UserId: c.GetInt("id"), Amount: quote.storedAmount, Money: float64(amountCents) / 100,
		TradeNo: tradeNo, PaymentMethod: quote.paymentMethod, PaymentProvider: config.provider,
		DirectAmountCents: amountCents, DirectCreditQuota: quote.creditQuota,
		DirectAppID: config.appID, DirectMerchantID: config.merchantID,
		CreateTime: time.Now().Unix(), Status: common.TopUpStatusPending,
	}
	data := gin.H{"trade_no": tradeNo, "sandbox": sandbox, "amount_cents": amountCents}
	if quote.cashAmount || manualSettlement {
		data["credit_quota"] = quote.creditQuota
	}
	if localVerification {
		data["local_verification"] = true
	}
	if manualSettlement {
		data["manual_settlement"] = true
	}
	if config.alipay != nil {
		client, err := service.NewAlipayDirectClient(*config.alipay)
		if err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": "支付宝配置无效"})
			return
		}
		var checkoutURL string
		const returnPath = "/wallet?show_history=true"
		switch {
		case localVerification:
			checkoutURL, err = client.CheckoutVerificationURL(tradeNo, amountCents)
		case manualSettlement:
			var returnURL string
			if returnBase := paymentReturnPath("", c); isDirectPaymentHTTPSURL(returnBase) && validPaymentReturnURL(c, returnBase+returnPath) {
				returnURL = returnBase + returnPath
			}
			checkoutURL, err = client.CheckoutManualSettlementURL(tradeNo, amountCents, returnURL)
		default:
			var notifyURL, returnURL string
			if !sandbox || !alipaySandboxQueryOnlyRequested() {
				notifyURL = callbackBase + "/api/user/alipay/notify"
				returnURL = paymentReturnPath(returnPath, c)
				parsedReturn, err := url.Parse(returnURL)
				if err != nil || parsedReturn.Scheme != "https" || !validPaymentReturnURL(c, returnURL) {
					returnURL = callbackBase + returnPath
				}
			}
			checkoutURL, err = client.CheckoutURL(tradeNo, amountCents, notifyURL, returnURL)
		}
		if err != nil || order.Insert() != nil {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": "创建支付宝订单失败"})
			return
		}
		data["checkout_url"] = checkoutURL
	} else {
		client, err := service.NewWeChatNativeClient(*config.wechat)
		if err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": "微信支付配置无效"})
			return
		}
		if err := order.Insert(); err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": "创建微信支付订单失败"})
			return
		}
		codeURL, err := client.CheckoutCode(c.Request.Context(), tradeNo, amountCents, callbackBase+"/api/user/wechat/notify")
		if err != nil {
			logger.LogWarn(c.Request.Context(), fmt.Sprintf("微信支付下单失败 trade_no=%s", tradeNo))
			c.JSON(http.StatusOK, gin.H{"message": "error", "data": "微信支付下单失败，请联系管理员核对商户权限和配置"})
			return
		}
		data["code_url"] = codeURL
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": data})
}

func settleDirectTopUp(provider string, transaction service.DirectPaymentTransaction, callerIP string) error {
	return model.RechargeDirect(model.DirectTopUpReceipt{
		TradeNo: transaction.TradeNo, Provider: provider, ProviderTradeNo: transaction.ProviderTradeNo,
		AppID: transaction.AppID, MerchantID: transaction.MerchantID, AmountCents: transaction.AmountCents,
	}, callerIP)
}

func GetDirectTopUpStatus(c *gin.Context) {
	tradeNo := c.Query("trade_no")
	if len(tradeNo) != 32 {
		c.JSON(http.StatusNotFound, gin.H{"message": "error", "data": "充值订单不存在"})
		return
	}
	order := model.GetTopUpByTradeNo(tradeNo)
	if order == nil || order.TradeNo != tradeNo || order.UserId != c.GetInt("id") || !model.IsDirectTopUpProvider(order.PaymentProvider) {
		c.JSON(http.StatusNotFound, gin.H{"message": "error", "data": "充值订单不存在"})
		return
	}
	if order.PaymentProvider == model.PaymentProviderAlipayManualSettlement {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"message": "success", "data": gin.H{"status": order.Status, "manual_settlement": true}})
		return
	}
	config := loadDirectTopUpConfig(order.PaymentMethod, false)
	verifyLocally := order.PaymentProvider != model.PaymentProviderAlipayLocalVerification ||
		isDirectPaymentTestUser(c) && isLoopbackAlipayVerification(c) && config.canStartCheckout("")
	if verifyLocally && order.Status == common.TopUpStatusPending && config != nil && config.provider == order.PaymentProvider && config.appID == order.DirectAppID && config.merchantID == order.DirectMerchantID {
		if claimed, err := model.ClaimDirectTopUpQuery(order.Id); err == nil && claimed {
			queryDirectTopUp(c, config, order)
			if refreshed := model.GetTopUpByTradeNo(tradeNo); refreshed != nil {
				order = refreshed
			}
		}
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": gin.H{"status": order.Status}})
}

func queryDirectTopUp(c *gin.Context, config *directTopUpConfig, order *model.TopUp) {
	var transaction service.DirectPaymentTransaction
	var err error
	if config.alipay != nil {
		client, configErr := service.NewAlipayDirectClient(*config.alipay)
		if configErr != nil {
			return
		}
		transaction, err = client.Query(c.Request.Context(), order.TradeNo)
	} else {
		client, configErr := service.NewWeChatNativeClient(*config.wechat)
		if configErr != nil {
			return
		}
		transaction, err = client.Query(c.Request.Context(), order.TradeNo)
	}
	if err != nil {
		return
	}
	if transaction.Status == common.TopUpStatusSuccess {
		if err := settleDirectTopUp(config.provider, transaction, c.ClientIP()); err != nil {
			logger.LogWarn(c.Request.Context(), fmt.Sprintf("支付查单入账未完成 trade_no=%s", order.TradeNo))
		}
	} else if transaction.Status == common.TopUpStatusExpired || transaction.Status == common.TopUpStatusFailed {
		_ = model.UpdatePendingTopUpStatus(order.TradeNo, order.PaymentProvider, transaction.Status)
	}
}

func AlipayTopUpNotify(c *gin.Context) {
	config := loadDirectTopUpConfig(model.PaymentMethodAlipayDirect, false)
	if config == nil || alipayLocalVerificationRequested() {
		c.String(http.StatusServiceUnavailable, "failure")
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, directNotifyBodyLimit)
	if c.Request.ParseForm() != nil {
		c.String(http.StatusBadRequest, "failure")
		return
	}
	client, err := service.NewAlipayDirectClient(*config.alipay)
	if err != nil {
		c.String(http.StatusServiceUnavailable, "failure")
		return
	}
	transaction, err := client.VerifyNotification(c.Request.PostForm)
	if err != nil {
		c.String(http.StatusBadRequest, "failure")
		return
	}
	if transaction.Status == common.TopUpStatusSuccess {
		if settleDirectTopUp(config.provider, transaction, c.ClientIP()) != nil {
			logger.LogWarn(c.Request.Context(), fmt.Sprintf("支付宝支付入账未完成 trade_no=%s", transaction.TradeNo))
			c.String(http.StatusServiceUnavailable, "failure")
			return
		}
	}
	c.String(http.StatusOK, "success")
}

func WeChatTopUpNotify(c *gin.Context) {
	config := loadDirectTopUpConfig(model.PaymentMethodWeChatNative, false)
	if config == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"code": "FAIL", "message": "WeChat Pay unavailable"})
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, directNotifyBodyLimit))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": "FAIL", "message": "Invalid notification"})
		return
	}
	client, err := service.NewWeChatNativeClient(*config.wechat)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"code": "FAIL", "message": "WeChat Pay unavailable"})
		return
	}
	transaction, err := client.VerifyNotification(c.Request.Header, body)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": "FAIL", "message": "Invalid notification"})
		return
	}
	if settleDirectTopUp(config.provider, transaction, c.ClientIP()) != nil {
		logger.LogWarn(c.Request.Context(), fmt.Sprintf("微信支付入账未完成 trade_no=%s", transaction.TradeNo))
		c.JSON(http.StatusServiceUnavailable, gin.H{"code": "FAIL", "message": "Unable to settle order"})
		return
	}
	c.Status(http.StatusNoContent)
}
