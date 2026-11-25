package operation_setting

import (
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
)

type AlipayPayConfig struct {
	Enabled    bool
	Sandbox    bool
	AppID      string
	SellerID   string
	PrivateKey string `json:"-"`
	PublicKey  string
}

type WeChatPayConfig struct {
	Enabled           bool
	AppID             string
	MerchantID        string
	MerchantSerial    string
	PrivateKey        string `json:"-"`
	APIv3Key          string `json:"-"`
	PlatformKeyID     string
	PlatformPublicKey string
}

var alipayPay atomic.Pointer[AlipayPayConfig]
var weChatPay atomic.Pointer[WeChatPayConfig]
var epayCredential atomic.Pointer[string]

func PublishAlipayPayConfig(config AlipayPayConfig) { alipayPay.Store(&config) }
func PublishWeChatPayConfig(config WeChatPayConfig) { weChatPay.Store(&config) }
func PublishEpayCredential(secret string)           { epayCredential.Store(&secret) }

func GetEpayKey() string {
	if value := epayCredential.Load(); value != nil {
		return *value
	}
	return ""
}

func AlipayPaySandboxAllowed() bool {
	value, _ := strconv.ParseBool(os.Getenv("ALIPAY_PAY_SANDBOX_ALLOWED"))
	return value
}

func GetAlipayPayConfig() AlipayPayConfig {
	if value := alipayPay.Load(); value != nil {
		config := *value
		config.Enabled = config.Enabled && config.PrivateKey != "" && (!config.Sandbox || AlipayPaySandboxAllowed())
		return config
	}
	return AlipayPayConfig{}
}

func GetWeChatPayConfig() WeChatPayConfig {
	if value := weChatPay.Load(); value != nil {
		config := *value
		config.Enabled = config.Enabled && config.PrivateKey != "" && config.APIv3Key != ""
		return config
	}
	return WeChatPayConfig{}
}

func parsePaymentKeyDER(value string) ([]byte, error) {
	const invalidKey = "payment RSA key must be valid PEM or Base64"
	value = strings.TrimSpace(value)
	if len(value) == 0 || len(value) > MaxPaymentKeyBytes {
		return nil, errors.New(invalidKey)
	}
	if strings.HasPrefix(value, "-----BEGIN ") {
		if block, remaining := pem.Decode([]byte(value)); block != nil && len(strings.TrimSpace(string(remaining))) == 0 && len(block.Headers) == 0 {
			return block.Bytes, nil
		}
		return nil, errors.New(invalidKey)
	}
	der, err := base64.StdEncoding.Strict().DecodeString(strings.Join(strings.Fields(value), ""))
	if err != nil {
		return nil, errors.New(invalidKey)
	}
	return der, nil
}

func ParsePaymentRSAPrivateKey(value string) (*rsa.PrivateKey, error) {
	der, err := parsePaymentKeyDER(value)
	if err != nil {
		return nil, err
	}
	defer clear(der)
	parsed, err := x509.ParsePKCS8PrivateKey(der)
	key, _ := parsed.(*rsa.PrivateKey)
	if err != nil {
		key, _ = x509.ParsePKCS1PrivateKey(der)
	}
	if key == nil || key.N.BitLen() < 2048 || key.Validate() != nil {
		return nil, errors.New("payment private key must be a valid RSA private key of at least 2048 bits")
	}
	return key, nil
}

func ParsePaymentRSAPublicKey(value string) (*rsa.PublicKey, error) {
	der, err := parsePaymentKeyDER(value)
	if err != nil {
		return nil, err
	}
	defer clear(der)
	parsed, err := x509.ParsePKIXPublicKey(der)
	key, _ := parsed.(*rsa.PublicKey)
	if err != nil {
		key, _ = x509.ParsePKCS1PublicKey(der)
	}
	if key == nil || key.N.BitLen() < 2048 || key.E < 3 || key.E%2 == 0 {
		return nil, errors.New("payment verification key must be a valid RSA public key of at least 2048 bits")
	}
	return key, nil
}
