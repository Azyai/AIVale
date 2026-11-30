package controller

import (
	"bytes"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func directPaymentPublicOptions() map[string]string {
	alipay := operation_setting.GetAlipayPayConfig()
	wechat := operation_setting.GetWeChatPayConfig()
	_, encryptionErr := operation_setting.LoadPaymentCredentialCipher()
	return map[string]string{
		"PaymentCredentialEncryptionReady": strconv.FormatBool(encryptionErr == nil),
		"EpayKeyConfigured":                strconv.FormatBool(operation_setting.GetEpayKey() != ""),
		"AlipayPayEnabled":                 strconv.FormatBool(alipay.Enabled),
		"AlipayPaySandbox":                 strconv.FormatBool(alipay.Sandbox),
		"AlipayPaySandboxAllowed":          strconv.FormatBool(operation_setting.AlipayPaySandboxAllowed()),
		"AlipayPayManualSettlement":        strconv.FormatBool(alipayManualSettlementAvailable(alipay)),
		"AlipayPayAppID":                   alipay.AppID,
		"AlipayPaySellerID":                alipay.SellerID,
		"AlipayPayPublicKey":               alipay.PublicKey,
		"AlipayPayPrivateKeyConfigured":    strconv.FormatBool(alipay.PrivateKey != ""),
		"WeChatPayEnabled":                 strconv.FormatBool(wechat.Enabled),
		"WeChatPayAppID":                   wechat.AppID,
		"WeChatPayMerchantID":              wechat.MerchantID,
		"WeChatPayMerchantSerial":          wechat.MerchantSerial,
		"WeChatPayPlatformKeyID":           wechat.PlatformKeyID,
		"WeChatPayPlatformPublicKey":       wechat.PlatformPublicKey,
		"WeChatPayPrivateKeyConfigured":    strconv.FormatBool(wechat.PrivateKey != ""),
		"WeChatPayAPIv3KeyConfigured":      strconv.FormatBool(wechat.APIv3Key != ""),
	}
}

func UpdateDirectPaymentOptions(c *gin.Context) {
	var request struct {
		Provider          string `json:"provider"`
		Enabled           *bool  `json:"enabled"`
		Sandbox           *bool  `json:"sandbox"`
		AppID             string `json:"app_id"`
		SellerID          string `json:"seller_id"`
		PublicKey         string `json:"public_key"`
		MerchantID        string `json:"merchant_id"`
		MerchantSerial    string `json:"merchant_serial"`
		PlatformKeyID     string `json:"platform_key_id"`
		PlatformPublicKey string `json:"platform_public_key"`
		PrivateKey        string `json:"private_key"`
		APIv3Key          string `json:"api_v3_key"`
	}
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 32*1024))
	defer clear(data)
	if err != nil || c.Request.URL.RawQuery != "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	fields, err := common.UnmarshalJSONObjectStrict(data)
	if err != nil || common.Unmarshal(data, &request) != nil || request.Enabled == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	allowed := []string{"provider", "enabled", "app_id", "private_key"}
	switch request.Provider {
	case model.AlipayDirectPayment:
		allowed = append(allowed, "sandbox", "seller_id", "public_key")
	case model.WeChatDirectPayment:
		allowed = append(allowed, "merchant_id", "merchant_serial", "platform_key_id", "platform_public_key", "api_v3_key")
	default:
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	for field := range fields {
		if !slices.Contains(allowed, field) {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	update := model.DirectPaymentUpdate{
		Provider: request.Provider, Enabled: *request.Enabled, Sandbox: request.Sandbox != nil && *request.Sandbox,
		AppID: request.AppID, SellerID: request.SellerID, PublicKey: request.PublicKey, MerchantID: request.MerchantID,
		MerchantSerial: request.MerchantSerial, PlatformKeyID: request.PlatformKeyID, PlatformPublicKey: request.PlatformPublicKey,
	}
	if strings.TrimSpace(request.PrivateKey) != "" || bytes.Equal(fields["private_key"], []byte("null")) {
		update.PrivateKey = &request.PrivateKey
	}
	if strings.TrimSpace(request.APIv3Key) != "" || bytes.Equal(fields["api_v3_key"], []byte("null")) {
		update.APIv3Key = &request.APIv3Key
	}
	if err := model.UpdateDirectPaymentOptions(update); err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "payment.credentials.update", map[string]any{"provider": request.Provider, "enabled": update.Enabled, "sandbox": update.Sandbox})
	common.ApiSuccess(c, nil)
}

func VerifyAlipayPaymentOptions(c *gin.Context) {
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1))
	if err != nil || len(data) != 0 || c.Request.URL.RawQuery != "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	config := operation_setting.GetAlipayPayConfig()
	environment := "production"
	if config.Sandbox {
		environment = "sandbox"
	}
	callback := "not_configured"
	if isDirectPaymentHTTPSURL(service.GetCallbackAddress()) {
		callback = "https_configured"
	}
	var status string
	switch {
	case config.Sandbox && !operation_setting.AlipayPaySandboxAllowed():
		status = "sandbox_unavailable"
	case config.AppID == "" || config.SellerID == "" || config.PrivateKey == "" || config.PublicKey == "":
		status = "missing_configuration"
	default:
		client, err := service.NewAlipayDirectClient(config)
		if err != nil {
			status = "invalid_configuration"
		} else {
			status = client.VerifyConfiguration(c.Request.Context())
		}
	}
	recordManageAudit(c, "payment.credentials.verify", map[string]any{"provider": "alipay", "environment": environment, "status": status})
	common.ApiSuccess(c, gin.H{
		"environment": environment, "status": status, "callback": callback, "checkout_product": "not_checked",
		"manual_settlement": alipayManualSettlementAvailable(config),
	})
}
