package model

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

const (
	AlipayDirectPayment    = "alipay"
	WeChatDirectPayment    = "wechat"
	alipayPayProfileOption = "payment_alipay_profile"
	weChatPayProfileOption = "payment_wechat_profile"
	epayCredentialOption   = "EpayKey"
)

var (
	ErrInvalidDirectPaymentConfig = errors.New("invalid direct payment configuration")
	ErrPaymentOptionWriteFailed   = errors.New("payment settings could not be saved")
	paymentOptionsMutex           sync.Mutex
	alipayIDPattern               = regexp.MustCompile(`^[0-9]{16}$`)
	weChatAppIDPattern            = regexp.MustCompile(`^wx[0-9a-fA-F]{16}$`)
	merchantIDPattern             = regexp.MustCompile(`^[0-9]{8,32}$`)
	merchantSerialPattern         = regexp.MustCompile(`^[0-9A-Fa-f]{1,64}$`)
	platformKeyIDPattern          = regexp.MustCompile(`^PUB_KEY_ID_[0-9A-Za-z_-]{1,64}$`)
	weChatAPIv3KeyPattern         = regexp.MustCompile(`^[0-9A-Za-z]{32}$`)
)

// DirectPaymentUpdate applies all public fields together. Secret fields can be
// retained, replaced or removed without exposing the previously saved value.
type DirectPaymentUpdate struct {
	Provider          string
	Enabled           bool
	Sandbox           bool
	AppID             string
	SellerID          string
	PublicKey         string
	MerchantID        string
	MerchantSerial    string
	PlatformKeyID     string
	PlatformPublicKey string
	PrivateKey        *string
	APIv3Key          *string
}

type directPaymentRecord struct {
	Enabled           bool   `json:"enabled"`
	Sandbox           bool   `json:"sandbox"`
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

func isDirectPaymentProfileOption(key string) bool {
	return key == alipayPayProfileOption || key == weChatPayProfileOption
}

func isManagedPaymentCredentialOption(key string) bool {
	// Synthetic public option fields are read-only, and writing credential
	// names directly must never create a plaintext row in the general store.
	key = strings.ToLower(strings.TrimSpace(key))
	return isDirectPaymentProfileOption(key) || key == "epaykey" ||
		key == "epaykeyconfigured" || key == "paymentcredentialencryptionready" ||
		strings.HasPrefix(key, "alipaypay") || strings.HasPrefix(key, "wechatpay")
}

func trimDirectPaymentUpdate(update DirectPaymentUpdate) directPaymentRecord {
	return directPaymentRecord{
		Enabled: update.Enabled, Sandbox: update.Sandbox,
		AppID: strings.TrimSpace(update.AppID), SellerID: strings.TrimSpace(update.SellerID),
		PublicKey: strings.TrimSpace(update.PublicKey), MerchantID: strings.TrimSpace(update.MerchantID),
		MerchantSerial: strings.ToUpper(strings.TrimSpace(update.MerchantSerial)),
		PlatformKeyID:  strings.TrimSpace(update.PlatformKeyID), PlatformPublicKey: strings.TrimSpace(update.PlatformPublicKey),
	}
}

func validateDirectPaymentRecord(key string, config directPaymentRecord) error {
	if key == alipayPayProfileOption {
		if config.Sandbox && config.Enabled && !operation_setting.AlipayPaySandboxAllowed() {
			return fmt.Errorf("%w: Alipay sandbox is disabled by the deployment", ErrInvalidDirectPaymentConfig)
		}
		for field, value := range map[string]string{"app_id": config.AppID, "seller_id": config.SellerID} {
			if (config.Enabled || value != "") && !alipayIDPattern.MatchString(value) {
				return fmt.Errorf("%w: Alipay %s must contain 16 digits", ErrInvalidDirectPaymentConfig, field)
			}
		}
		if config.Enabled || config.PublicKey != "" {
			if _, err := operation_setting.ParsePaymentRSAPublicKey(config.PublicKey); err != nil {
				return fmt.Errorf("%w: Alipay verification public key is invalid", ErrInvalidDirectPaymentConfig)
			}
		}
		return nil
	}
	for _, field := range []struct {
		name    string
		value   string
		pattern *regexp.Regexp
	}{
		{"app_id", config.AppID, weChatAppIDPattern},
		{"merchant_id", config.MerchantID, merchantIDPattern},
		{"merchant_serial", config.MerchantSerial, merchantSerialPattern},
		{"platform_key_id", config.PlatformKeyID, platformKeyIDPattern},
	} {
		if (config.Enabled || field.value != "") && !field.pattern.MatchString(field.value) {
			return fmt.Errorf("%w: invalid WeChat Pay %s", ErrInvalidDirectPaymentConfig, field.name)
		}
	}
	if config.Enabled || config.PlatformPublicKey != "" {
		if _, err := operation_setting.ParsePaymentRSAPublicKey(config.PlatformPublicKey); err != nil {
			return fmt.Errorf("%w: WeChat Pay verification public key is invalid", ErrInvalidDirectPaymentConfig)
		}
	}
	return nil
}

func publishDirectPaymentRecord(key string, config directPaymentRecord, crypto *operation_setting.PaymentCredentialCipher) {
	privateKey, _ := crypto.Open(key+"/private_key", config.PrivateKey)
	if key == alipayPayProfileOption {
		operation_setting.PublishAlipayPayConfig(operation_setting.AlipayPayConfig{
			Enabled: config.Enabled, Sandbox: config.Sandbox, AppID: config.AppID, SellerID: config.SellerID,
			PrivateKey: privateKey, PublicKey: config.PublicKey,
		})
		return
	}
	apiKey, _ := crypto.Open(key+"/api_v3_key", config.APIv3Key)
	operation_setting.PublishWeChatPayConfig(operation_setting.WeChatPayConfig{
		Enabled: config.Enabled, AppID: config.AppID, MerchantID: config.MerchantID,
		MerchantSerial: config.MerchantSerial, PrivateKey: privateKey, APIv3Key: apiKey,
		PlatformKeyID: config.PlatformKeyID, PlatformPublicKey: config.PlatformPublicKey,
	})
}

func UpdateDirectPaymentOptions(update DirectPaymentUpdate) error {
	key := alipayPayProfileOption
	if update.Provider == WeChatDirectPayment {
		key = weChatPayProfileOption
	} else if update.Provider != AlipayDirectPayment {
		return ErrInvalidDirectPaymentConfig
	}
	config := trimDirectPaymentUpdate(update)
	if err := validateDirectPaymentRecord(key, config); err != nil {
		return err
	}
	crypto, _ := operation_setting.LoadPaymentCredentialCipher()
	var privateKey, apiKey *string
	if update.PrivateKey != nil {
		value := strings.TrimSpace(*update.PrivateKey)
		if value != "" {
			if _, err := operation_setting.ParsePaymentRSAPrivateKey(value); err != nil {
				return fmt.Errorf("%w: merchant RSA private key is invalid", ErrInvalidDirectPaymentConfig)
			}
		}
		sealed, err := crypto.Seal(key+"/private_key", value)
		if err != nil {
			return err
		}
		privateKey = &sealed
	}
	if key == weChatPayProfileOption && update.APIv3Key != nil {
		value := strings.TrimSpace(*update.APIv3Key)
		if value != "" && !weChatAPIv3KeyPattern.MatchString(value) {
			return fmt.Errorf("%w: APIv3 key must contain 32 ASCII letters or digits", ErrInvalidDirectPaymentConfig)
		}
		sealed, err := crypto.Seal(key+"/api_v3_key", value)
		if err != nil {
			return err
		}
		apiKey = &sealed
	}

	paymentOptionsMutex.Lock()
	defer paymentOptionsMutex.Unlock()
	err := DB.Session(&gorm.Session{Logger: logger.Discard}).Transaction(func(tx *gorm.DB) error {
		// Ensure the row exists before locking, including on concurrent initial setup.
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Option{Key: key, Value: "{}"}).Error; err != nil {
			return err
		}
		var current Option
		if err := lockForUpdate(tx).Where(&Option{Key: key}).Take(&current).Error; err != nil {
			return err
		}
		var old directPaymentRecord
		if err := common.UnmarshalJsonStr(current.Value, &old); err != nil {
			return err
		}
		config.PrivateKey, config.APIv3Key = old.PrivateKey, old.APIv3Key
		if privateKey != nil {
			config.PrivateKey = *privateKey
		}
		if apiKey != nil {
			config.APIv3Key = *apiKey
		}
		if config.Enabled {
			fields := map[string]string{"private_key": config.PrivateKey}
			if key == weChatPayProfileOption {
				fields["api_v3_key"] = config.APIv3Key
			}
			for field, encrypted := range fields {
				value, err := crypto.Open(key+"/"+field, encrypted)
				if err != nil {
					return err
				}
				if value == "" {
					return fmt.Errorf("%w: %s is required when enabled", ErrInvalidDirectPaymentConfig, field)
				}
			}
		}
		value, err := common.Marshal(config)
		if err != nil {
			return err
		}
		return tx.Model(&current).Update("value", string(value)).Error
	})
	if err != nil {
		if errors.Is(err, ErrInvalidDirectPaymentConfig) || errors.Is(err, operation_setting.ErrPaymentCredentialUnreadable) || errors.Is(err, operation_setting.ErrPaymentCredentialKeyUnavailable) {
			return err
		}
		return ErrPaymentOptionWriteFailed
	}
	publishDirectPaymentRecord(key, config, crypto)
	return nil
}

func updateEpayCredential(value string) error {
	value = strings.TrimSpace(value)
	crypto, _ := operation_setting.LoadPaymentCredentialCipher()
	sealed, err := crypto.Seal(epayCredentialOption, value)
	if err != nil {
		return err
	}
	paymentOptionsMutex.Lock()
	defer paymentOptionsMutex.Unlock()
	if err := DB.Session(&gorm.Session{Logger: logger.Discard}).Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "key"}}, DoUpdates: clause.AssignmentColumns([]string{"value"}),
	}).Create(&Option{Key: epayCredentialOption, Value: sealed}).Error; err != nil {
		return ErrPaymentOptionWriteFailed
	}
	operation_setting.PublishEpayCredential(value)
	return nil
}

func loadEpayCredential(crypto *operation_setting.PaymentCredentialCipher, stored string) string {
	if stored == "" {
		return ""
	}
	if operation_setting.IsEncryptedPaymentCredential(stored) {
		value, err := crypto.Open(epayCredentialOption, stored)
		if err != nil {
			common.SysError("Epay credential unavailable: " + err.Error())
		}
		return value
	}
	// Existing plaintext credentials are migrated once the deployment key is present.
	sealed, err := crypto.Seal(epayCredentialOption, stored)
	if err != nil {
		common.SysError("legacy Epay credential is disabled until encryption is configured")
		return ""
	}
	updated := DB.Session(&gorm.Session{Logger: logger.Discard}).Model(&Option{}).
		Where(&Option{Key: epayCredentialOption, Value: stored}).Update("value", sealed)
	if updated.Error != nil {
		return ""
	}
	if updated.RowsAffected == 0 {
		var current Option
		if err := DB.Session(&gorm.Session{Logger: logger.Discard}).Where(&Option{Key: epayCredentialOption}).Take(&current).Error; err != nil {
			return ""
		}
		value, _ := crypto.Open(epayCredentialOption, current.Value)
		return value
	}
	return stored
}
