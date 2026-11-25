package service

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

const weChatPayOrigin = "https://api.mch.weixin.qq.com"

type WeChatNativeClient struct {
	config  operation_setting.WeChatPayConfig
	private *rsa.PrivateKey
	public  *rsa.PublicKey
}

func NewWeChatNativeClient(config operation_setting.WeChatPayConfig) (*WeChatNativeClient, error) {
	private, err := operation_setting.ParsePaymentRSAPrivateKey(config.PrivateKey)
	if err != nil {
		return nil, errInvalidDirectPayment
	}
	public, err := operation_setting.ParsePaymentRSAPublicKey(config.PlatformPublicKey)
	if err != nil || config.AppID == "" || config.MerchantID == "" || config.MerchantSerial == "" || config.PlatformKeyID == "" || len(config.APIv3Key) != 32 {
		return nil, errInvalidDirectPayment
	}
	return &WeChatNativeClient{config: config, private: private, public: public}, nil
}

func (client *WeChatNativeClient) verify(headers http.Header, body []byte) error {
	serial := headers.Values("Wechatpay-Serial")
	timestamps := headers.Values("Wechatpay-Timestamp")
	nonces := headers.Values("Wechatpay-Nonce")
	signatures := headers.Values("Wechatpay-Signature")
	if len(serial) != 1 || serial[0] != client.config.PlatformKeyID || len(timestamps) != 1 || len(nonces) != 1 || nonces[0] == "" || len(signatures) != 1 {
		return errInvalidDirectPayment
	}
	seconds, err := strconv.ParseInt(timestamps[0], 10, 64)
	if err != nil {
		return errInvalidDirectPayment
	}
	age := time.Since(time.Unix(seconds, 0))
	if age > 5*time.Minute || age < -5*time.Minute {
		return errInvalidDirectPayment
	}
	content := fmt.Appendf(nil, "%s\n%s\n%s\n", timestamps[0], nonces[0], body)
	return directPaymentVerify(client.public, content, signatures[0])
}

func (client *WeChatNativeClient) request(ctx context.Context, method, path string, body []byte) ([]byte, int, error) {
	timestamp := time.Now().Unix()
	nonce := rand.Text()
	content := fmt.Appendf(nil, "%s\n%s\n%d\n%s\n%s\n", method, path, timestamp, nonce, body)
	signature, err := directPaymentSign(client.private, content)
	if err != nil {
		return nil, 0, errInvalidDirectPayment
	}
	req, err := http.NewRequestWithContext(ctx, method, weChatPayOrigin+path, bytes.NewReader(body))
	if err != nil {
		return nil, 0, errInvalidDirectPayment
	}
	req.Header.Set("Authorization", fmt.Sprintf(`WECHATPAY2-SHA256-RSA2048 mchid="%s",nonce_str="%s",timestamp="%d",serial_no="%s",signature="%s"`, client.config.MerchantID, nonce, timestamp, client.config.MerchantSerial, signature))
	req.Header.Set("Wechatpay-Serial", client.config.PlatformKeyID)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "AIVale")
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	response, meta, err := directPaymentResponse(req)
	if err != nil || client.verify(meta.Header, response) != nil {
		return nil, 0, errInvalidDirectPayment
	}
	return response, meta.StatusCode, nil
}

func (client *WeChatNativeClient) CheckoutCode(ctx context.Context, tradeNo string, amountCents int64, notifyURL string) (string, error) {
	body, err := common.Marshal(map[string]any{
		"appid":        client.config.AppID,
		"mchid":        client.config.MerchantID,
		"out_trade_no": tradeNo,
		"description":  "AIVale AI API 服务充值",
		"notify_url":   notifyURL,
		"time_expire":  time.Now().Add(15 * time.Minute).Format(time.RFC3339),
		"amount":       map[string]any{"total": amountCents, "currency": "CNY"},
	})
	if err != nil {
		return "", errInvalidDirectPayment
	}
	response, status, err := client.request(ctx, http.MethodPost, "/v3/pay/transactions/native", body)
	if err != nil || status != http.StatusOK {
		return "", errInvalidDirectPayment
	}
	var result struct {
		CodeURL string `json:"code_url"`
	}
	if common.Unmarshal(response, &result) != nil || len(result.CodeURL) > 1024 {
		return "", errInvalidDirectPayment
	}
	codeURL, err := url.Parse(result.CodeURL)
	if err != nil || codeURL.Scheme != "weixin" || codeURL.Host != "wxpay" || codeURL.Path == "" || codeURL.User != nil {
		return "", errInvalidDirectPayment
	}
	return result.CodeURL, nil
}

func (client *WeChatNativeClient) decodeTransaction(body []byte) (DirectPaymentTransaction, error) {
	var result struct {
		AppID           string `json:"appid"`
		MerchantID      string `json:"mchid"`
		TradeNo         string `json:"out_trade_no"`
		ProviderTradeNo string `json:"transaction_id"`
		TradeType       string `json:"trade_type"`
		TradeState      string `json:"trade_state"`
		Amount          struct {
			Total    int64  `json:"total"`
			Currency string `json:"currency"`
		} `json:"amount"`
	}
	if _, err := common.UnmarshalJSONObjectStrict(body); err != nil || common.Unmarshal(body, &result) != nil || result.AppID != client.config.AppID || result.MerchantID != client.config.MerchantID || result.TradeNo == "" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	var status string
	switch result.TradeState {
	case "SUCCESS":
		if result.TradeType != "NATIVE" || result.ProviderTradeNo == "" || result.Amount.Currency != "CNY" || result.Amount.Total <= 0 {
			return DirectPaymentTransaction{}, errInvalidDirectPayment
		}
		status = common.TopUpStatusSuccess
	case "CLOSED", "REVOKED":
		status = common.TopUpStatusExpired
	case "PAYERROR", "REFUND":
		status = common.TopUpStatusFailed
	default:
		status = common.TopUpStatusPending
	}
	return DirectPaymentTransaction{
		TradeNo: result.TradeNo, ProviderTradeNo: result.ProviderTradeNo,
		AppID: result.AppID, MerchantID: result.MerchantID,
		AmountCents: result.Amount.Total, Status: status,
	}, nil
}

func (client *WeChatNativeClient) VerifyNotification(headers http.Header, body []byte) (DirectPaymentTransaction, error) {
	if err := client.verify(headers, body); err != nil {
		return DirectPaymentTransaction{}, err
	}
	var notification struct {
		EventType    string `json:"event_type"`
		ResourceType string `json:"resource_type"`
		Resource     struct {
			Algorithm      string `json:"algorithm"`
			OriginalType   string `json:"original_type"`
			Nonce          string `json:"nonce"`
			Ciphertext     string `json:"ciphertext"`
			AssociatedData string `json:"associated_data"`
		} `json:"resource"`
	}
	if _, err := common.UnmarshalJSONObjectStrict(body); err != nil || common.Unmarshal(body, &notification) != nil || notification.EventType != "TRANSACTION.SUCCESS" || notification.ResourceType != "encrypt-resource" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	resource := notification.Resource
	if resource.Algorithm != "AEAD_AES_256_GCM" || resource.OriginalType != "transaction" {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	block, err := aes.NewCipher([]byte(client.config.APIv3Key))
	if err != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	aead, err := cipher.NewGCM(block)
	if err != nil || len(resource.Nonce) != aead.NonceSize() {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	ciphertext, err := base64.StdEncoding.DecodeString(resource.Ciphertext)
	if err != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	plaintext, err := aead.Open(nil, []byte(resource.Nonce), ciphertext, []byte(resource.AssociatedData))
	if err != nil {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	transaction, err := client.decodeTransaction(plaintext)
	if err != nil || transaction.Status != common.TopUpStatusSuccess {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	return transaction, nil
}

func (client *WeChatNativeClient) Query(ctx context.Context, tradeNo string) (DirectPaymentTransaction, error) {
	path := "/v3/pay/transactions/out-trade-no/" + url.PathEscape(tradeNo) + "?mchid=" + url.QueryEscape(client.config.MerchantID)
	response, status, err := client.request(ctx, http.MethodGet, path, nil)
	if err != nil {
		return DirectPaymentTransaction{}, err
	}
	if status == http.StatusNotFound {
		return DirectPaymentTransaction{Status: common.TopUpStatusPending}, nil
	}
	if status != http.StatusOK {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	transaction, err := client.decodeTransaction(response)
	if err != nil || transaction.TradeNo != tradeNo {
		return DirectPaymentTransaction{}, errInvalidDirectPayment
	}
	return transaction, nil
}
