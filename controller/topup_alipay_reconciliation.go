package controller

import (
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

var alipayMerchantOrderNumber = regexp.MustCompile(`^AVD[A-Za-z0-9]{29}$`)
var alipayProviderTransactionNumber = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

type alipayReconciliationOrder struct {
	actor           model.AuthSessionIdentity
	order           *model.TopUp
	providerTradeNo string
}

func loadAlipayReconciliationOrder(c *gin.Context, confirm bool) *alipayReconciliationOrder {
	actor, ok := middleware.GetSessionAuthIdentity(c)
	if !ok || actor.SiteID != 0 || c.GetInt("role") != common.RoleRootUser {
		c.AbortWithStatus(http.StatusForbidden)
		return nil
	}
	var request struct {
		TradeNo         string `json:"trade_no"`
		ProviderTradeNo string `json:"provider_trade_no"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1024))
	fields, parseErr := common.UnmarshalJSONObjectStrict(body)
	if err != nil || parseErr != nil || c.Request.URL.RawQuery != "" || fields["trade_no"] == nil ||
		common.Unmarshal(body, &request) != nil || !alipayMerchantOrderNumber.MatchString(request.TradeNo) ||
		confirm && (len(fields) != 2 || fields["provider_trade_no"] == nil || !alipayProviderTransactionNumber.MatchString(request.ProviderTradeNo)) ||
		!confirm && len(fields) != 1 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return nil
	}
	order := model.GetTopUpByTradeNo(request.TradeNo)
	if order == nil || order.TradeNo != request.TradeNo || order.PaymentMethod != model.PaymentMethodAlipayDirect ||
		order.PaymentProvider != model.PaymentProviderAlipayManualSettlement || order.TeamId != 0 {
		common.ApiErrorMsg(c, "支付宝人工对账订单不存在")
		return nil
	}
	return &alipayReconciliationOrder{actor: actor, order: order, providerTradeNo: request.ProviderTradeNo}
}

func alipayReconciliationClient(c *gin.Context, order *model.TopUp) *service.AlipayDirectClient {
	// Pending manual orders can still be checked after new checkout is disabled.
	config := operation_setting.GetAlipayPayConfig()
	if config.Sandbox || config.AppID != order.DirectAppID || config.SellerID != order.DirectMerchantID {
		common.ApiErrorMsg(c, "当前支付宝商户配置与原订单不匹配")
		return nil
	}
	client, err := service.NewAlipayDirectClient(config)
	if err != nil {
		common.ApiErrorMsg(c, "支付宝配置不可用于查单")
		return nil
	}
	return client
}

func AdminInspectAlipayTopUp(c *gin.Context) {
	request := loadAlipayReconciliationOrder(c, false)
	if request == nil {
		return
	}
	order := request.order
	result := gin.H{"amount_cents": order.DirectAmountCents, "credit_quota": order.DirectCreditQuota}
	if order.Status == common.TopUpStatusSuccess {
		if order.DirectProviderReference != nil {
			providerTradeNo, ok := strings.CutPrefix(*order.DirectProviderReference, model.PaymentProviderAlipayDirect+":")
			if ok && alipayProviderTransactionNumber.MatchString(providerTradeNo) {
				result["status"] = "settled"
				result["provider_trade_no"] = providerTradeNo
				common.ApiSuccess(c, result)
				return
			}
		}
		common.ApiErrorMsg(c, "已入账订单缺少可核验的支付宝交易号")
		return
	}
	if order.Status != common.TopUpStatusPending {
		common.ApiErrorMsg(c, "此订单当前状态无法查验")
		return
	}
	client := alipayReconciliationClient(c, order)
	if client == nil {
		return
	}
	query, err := client.QueryTrade(c.Request.Context(), order.TradeNo)
	if err != nil {
		common.ApiErrorMsg(c, "无法验签确认支付宝查单结果，请稍后重试")
		return
	}
	if query.TradeNotFound {
		result["status"] = "created"
		common.ApiSuccess(c, result)
		return
	}
	if query.TradeNo != order.TradeNo || query.AppID != order.DirectAppID || query.MerchantID != order.DirectMerchantID || query.AmountCents != order.DirectAmountCents {
		common.ApiErrorMsg(c, "支付宝查单结果与原订单不匹配")
		return
	}
	switch query.ProviderStatus {
	case "WAIT_BUYER_PAY":
		result["status"] = "unpaid"
	case "TRADE_SUCCESS", "TRADE_FINISHED":
		if !alipayProviderTransactionNumber.MatchString(query.ProviderTradeNo) {
			common.ApiErrorMsg(c, "支付宝查单结果缺少有效的交易号")
			return
		}
		result["status"] = "paid"
		result["provider_trade_no"] = query.ProviderTradeNo
	case "TRADE_CLOSED":
		result["status"] = "closed"
	default:
		common.ApiErrorMsg(c, "支付宝查单结果无法确认该订单状态")
		return
	}
	common.ApiSuccess(c, result)
}

func AdminReconcileAlipayTopUp(c *gin.Context) {
	request := loadAlipayReconciliationOrder(c, true)
	if request == nil {
		return
	}
	order := request.order
	result := gin.H{"status": common.TopUpStatusSuccess, "amount_cents": order.DirectAmountCents, "credit_quota": order.DirectCreditQuota}
	if order.Status == common.TopUpStatusSuccess {
		if order.DirectProviderReference == nil || *order.DirectProviderReference != model.PaymentProviderAlipayDirect+":"+request.providerTradeNo {
			common.ApiErrorMsg(c, "支付宝交易号与已对账记录不匹配")
			return
		}
		common.ApiSuccess(c, result)
		return
	}
	if order.Status != common.TopUpStatusPending {
		common.ApiErrorMsg(c, "此订单当前状态无法对账")
		return
	}
	client := alipayReconciliationClient(c, order)
	if client == nil {
		return
	}
	if claimed, err := model.ClaimDirectTopUpQuery(order.Id); err != nil || !claimed {
		common.ApiErrorMsg(c, "订单暂时无法查验，请稍后重试")
		return
	}
	transaction, err := client.Query(c.Request.Context(), order.TradeNo)
	if err != nil {
		common.ApiErrorMsg(c, "无法验签确认支付宝查单结果，请稍后重试")
		return
	}
	if transaction.Status != common.TopUpStatusSuccess {
		common.ApiErrorMsg(c, "支付宝尚未确认该订单支付成功")
		return
	}
	if transaction.ProviderTradeNo != request.providerTradeNo || transaction.TradeNo != order.TradeNo || transaction.AmountCents != order.DirectAmountCents {
		common.ApiErrorMsg(c, "支付宝交易号、订单号或付款金额与订单不匹配")
		return
	}
	credited, err := model.ReconcileAlipayTopUp(request.actor, model.DirectTopUpReceipt{
		TradeNo: transaction.TradeNo, Provider: model.PaymentProviderAlipayManualSettlement, ProviderTradeNo: transaction.ProviderTradeNo,
		AppID: transaction.AppID, MerchantID: transaction.MerchantID, AmountCents: transaction.AmountCents,
	}, c.ClientIP())
	if err != nil {
		if errors.Is(err, model.ErrTopUpQuotaLimitExceeded) {
			common.ApiErrorMsg(c, "钱包额度超出上限，暂时无法入账")
		} else {
			common.ApiErrorMsg(c, "订单入账未完成，请检查订单状态和交易号后重试")
		}
		return
	}
	result["credit_quota"] = credited
	recordManageAudit(c, "payment.alipay.reconcile", map[string]any{
		"trade_no": order.TradeNo, "amount_cents": order.DirectAmountCents, "credit_quota": credited,
	})
	common.ApiSuccess(c, result)
}
