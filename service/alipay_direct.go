package service

import (
	"context"
	"crypto/rsa"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

const (
	alipayProductionGateway = "https://openapi.alipay.com/gateway.do"
	alipaySandboxGateway    = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
)

var alipayLocalTime = time.FixedZone("UTC+8", 8*60*60)
var alipayParameterName = regexp.MustCompile(`^[A-Za-z0-9_]{1,64}$`)
var alipayEmbeddedParameter = regexp.MustCompile(`&[A-Za-z0-9_]{1,64}=`)

type AlipayDirectClient struct {
	config  operation_setting.AlipayPayConfig
	private *rsa.PrivateKey
	public  *rsa.PublicKey
	gateway string
}

func NewAlipayDirectClient(config operation_setting.AlipayPayConfig) (*AlipayDirectClient, error) {
	private, err := operation_setting.ParsePaymentRSAPrivateKey(config.PrivateKey)
	if err != nil {
		return nil, errInvalidDirectPayment
	}
	public, err := operation_setting.ParsePaymentRSAPublicKey(config.PublicKey)
	if err != nil || config.AppID == "" || config.SellerID == "" {
		return nil, errInvalidDirectPayment
	}
	gateway := alipayProductionGateway
	if config.Sandbox {
		gateway = alipaySandboxGateway
	}
	return &AlipayDirectClient{config: config, private: private, public: public, gateway: gateway}, nil
}

func alipaySignContent(values url.Values, notify bool) ([]byte, error) {
	keys := make([]string, 0, len(values))
	for key, value := range values {
		if len(value) != 1 {
			return nil, errInvalidDirectPayment
		}
		// Reject any form whose signed text has another valid interpretation as
		// sorted key-value fields. Decode query escapes before checking this.
		if notify && (!alipayParameterName.MatchString(key) || alipayEmbeddedParameter.MatchString(value[0])) {
			return nil, errInvalidDirectPayment
		}
		if key != "sign" && !(notify && key == "sign_type") && value[0] != "" {
			keys = append(keys, key)
		}
	}
	slices.Sort(keys)
	var content strings.Builder
	for i, key := range keys {
		if i != 0 {
			content.WriteByte('&')
		}
		content.WriteString(key)
		content.WriteByte('=')
		content.WriteString(values.Get(key))
	}
	return []byte(content.String()), nil
}

func (client *AlipayDirectClient) signRequest(values url.Values, method string, business map[string]string) error {
	encoded, err := common.Marshal(business)
	if err != nil {
		return errInvalidDirectPayment
	}
	values.Set("app_id", client.config.AppID)
	values.Set("method", method)
	values.Set("biz_content", string(encoded))
	values.Set("charset", "utf-8")
	values.Set("format", "JSON")
	values.Set("sign_type", "RSA2")
	values.Set("timestamp", time.Now().In(alipayLocalTime).Format(time.DateTime))
	values.Set("version", "1.0")
	content, err := alipaySignContent(values, false)
	if err != nil {
		return err
	}
	signature, err := directPaymentSign(client.private, content)
	if err != nil {
		return errInvalidDirectPayment
	}
	values.Set("sign", signature)
	return nil
}

func (client *AlipayDirectClient) CheckoutURL(tradeNo string, amountCents int64, notifyURL, returnURL string) (string, error) {
	if !client.config.Sandbox && (notifyURL == "" || returnURL == "") {
		return "", errInvalidDirectPayment
	}
	values := make(url.Values)
	if notifyURL != "" {
		values.Set("notify_url", notifyURL)
	}
	if returnURL != "" {
		values.Set("return_url", returnURL)
	}
	return client.checkoutURL(values, tradeNo, amountCents, "AIVale AI API 服务充值")
}

// CheckoutVerificationURL uses the live gateway without publishing callback URLs.
// The caller records the order as a payment verification without wallet credit.
func (client *AlipayDirectClient) CheckoutVerificationURL(tradeNo string, amountCents int64) (string, error) {
	if client.config.Sandbox {
		return "", errInvalidDirectPayment
	}
	return client.checkoutURL(make(url.Values), tradeNo, amountCents, "AIVale 收款联调")
}

func (client *AlipayDirectClient) checkoutURL(values url.Values, tradeNo string, amountCents int64, subject string) (string, error) {
	err := client.signRequest(values, "alipay.trade.page.pay", map[string]string{
		"out_trade_no":    tradeNo,
		"product_code":    "FAST_INSTANT_TRADE_PAY",
		"total_amount":    fmt.Sprintf("%d.%02d", amountCents/100, amountCents%100),
		"subject":         subject,
		"goods_type":      "0",
		"timeout_express": "15m",
	})
	if err != nil {
		return "", err
	}
	return client.gateway + "?" + values.Encode(), nil
}

func alipayTradeStatus(status string) string {
	switch status {
	case "TRADE_SUCCESS", "TRADE_FINISHED":
		return common.TopUpStatusSuccess
	case "TRADE_CLOSED":
		return common.TopUpStatusExpired
	default:
		return common.TopUpStatusPending
	}
}

func (client *AlipayDirectClient) VerifyNotification(form url.Values) (DirectPaymentTransaction, error) {
	if form.Get("sign_type") != "RSA2" || form.Get("app_id") != client.config.AppID || form.Get("seller_id") != client.config.SellerID || form.Get("notify_type") != "trade_status_sync" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	if currency := form.Get("trans_currency"); currency != "" && currency != "CNY" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	content, err := alipaySignContent(form, true)
	if err != nil || directPaymentVerify(client.public, content, form.Get("sign")) != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	amount, err := parseCNYAmount(form.Get("total_amount"))
	if err != nil {
		return DirectPaymentTransaction{}, err
	}
	return DirectPaymentTransaction{
		TradeNo: form.Get("out_trade_no"), ProviderTradeNo: form.Get("trade_no"),
		AppID: form.Get("app_id"), MerchantID: form.Get("seller_id"),
		AmountCents: amount, Status: alipayTradeStatus(form.Get("trade_status")),
	}, nil
}

func (client *AlipayDirectClient) Query(ctx context.Context, tradeNo string) (DirectPaymentTransaction, error) {
	values := make(url.Values)
	if err := client.signRequest(values, "alipay.trade.query", map[string]string{"out_trade_no": tradeNo}); err != nil {
		return DirectPaymentTransaction{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, client.gateway, strings.NewReader(values.Encode()))
	if err != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=utf-8")
	req.Header.Set("Accept", "application/json")
	body, resp, err := directPaymentResponse(req)
	if err != nil || resp.StatusCode != http.StatusOK {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	envelope, err := common.UnmarshalJSONObjectStrict(body)
	if err != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	var signature string
	data := envelope["alipay_trade_query_response"]
	if len(data) == 0 || common.Unmarshal(envelope["sign"], &signature) != nil || directPaymentVerify(client.public, data, signature) != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	var result struct {
		Code     string            `json:"code"`
		SubCode  string            `json:"sub_code"`
		TradeNo  string            `json:"trade_no"`
		OrderNo  string            `json:"out_trade_no"`
		Status   string            `json:"trade_status"`
		AppID    string            `json:"app_id"`
		SellerID string            `json:"seller_id"`
		Currency string            `json:"trans_currency"`
		Total    common.RawMessage `json:"total_amount"`
	}
	if common.Unmarshal(data, &result) != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	if result.SubCode == "ACQ.TRADE_NOT_EXIST" {
		return DirectPaymentTransaction{Status: common.TopUpStatusPending}, nil
	}
	if result.Code != "10000" || result.OrderNo != tradeNo || result.AppID != "" && result.AppID != client.config.AppID || result.SellerID != "" && result.SellerID != client.config.SellerID || result.Currency != "" && result.Currency != "CNY" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	amount, err := parseCNYAmount(common.JsonRawMessageToString(result.Total))
	if err != nil {
		return DirectPaymentTransaction{}, err
	}
	return DirectPaymentTransaction{
		TradeNo: result.OrderNo, ProviderTradeNo: result.TradeNo,
		AppID: client.config.AppID, MerchantID: client.config.SellerID,
		AmountCents: amount, Status: alipayTradeStatus(result.Status),
	}, nil
}
