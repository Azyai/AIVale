package model

import (
	"errors"
	"fmt"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"gorm.io/gorm"
)

const (
	PaymentMethodAlipayDirect              = "alipay_direct"
	PaymentMethodWeChatNative              = "wechat_native"
	PaymentProviderAlipayDirect            = "alipay_direct"
	PaymentProviderAlipaySandbox           = "alipay_sandbox"
	PaymentProviderAlipayLocalVerification = "alipay_local_verification"
	PaymentProviderAlipayManualSettlement  = "alipay_manual_settlement"
	PaymentProviderWeChatNative            = "wechat_native"
)

func IsDirectTopUpProvider(provider string) bool {
	switch provider {
	case PaymentProviderAlipayDirect, PaymentProviderAlipaySandbox, PaymentProviderAlipayLocalVerification, PaymentProviderAlipayManualSettlement, PaymentProviderWeChatNative:
		return true
	}
	return false
}

func IsDirectTopUpVerificationProvider(provider string) bool {
	return provider == PaymentProviderAlipaySandbox || provider == PaymentProviderAlipayLocalVerification
}

// ClaimDirectTopUpQuery lets concurrent requests and service replicas share the
// same bound on upstream order queries. Webhook settlement does not wait for it.
func ClaimDirectTopUpQuery(id int) (bool, error) {
	now := time.Now().Unix()
	result := DB.Model(&TopUp{}).
		Where("id = ? AND status = ? AND direct_last_query_at <= ?", id, common.TopUpStatusPending, now-10).
		Update("direct_last_query_at", now)
	return result.RowsAffected == 1, result.Error
}

type DirectTopUpReceipt struct {
	TradeNo         string
	Provider        string
	ProviderTradeNo string
	AppID           string
	MerchantID      string
	AmountCents     int64
}

// RechargeDirect binds the provider's verified receipt to the immutable order
// and credits its personal wallet atomically. Verification receipts stop at the order.
func RechargeDirect(receipt DirectTopUpReceipt, callerIP string) error {
	if receipt.Provider == PaymentProviderAlipayManualSettlement {
		return ErrPaymentMethodMismatch
	}
	_, err := rechargeDirect(receipt, callerIP, nil)
	return err
}

func ReconcileAlipayTopUp(actor AuthSessionIdentity, receipt DirectTopUpReceipt, callerIP string) (int, error) {
	if _, isPAT := ParseAccessTokenSessionID(actor.SessionID); isPAT || actor.SiteID != 0 || receipt.Provider != PaymentProviderAlipayManualSettlement {
		return 0, ErrPaymentMethodMismatch
	}
	return rechargeDirect(receipt, callerIP, &actor)
}

func rechargeDirect(receipt DirectTopUpReceipt, callerIP string, actor *AuthSessionIdentity) (int, error) {
	if !IsDirectTopUpProvider(receipt.Provider) || receipt.TradeNo == "" || receipt.ProviderTradeNo == "" || len(receipt.ProviderTradeNo) > 64 || receipt.AppID == "" || receipt.MerchantID == "" {
		return 0, ErrPaymentMethodMismatch
	}
	var order TopUp
	var credited bool
	err := DB.Transaction(func(tx *gorm.DB) error {
		if actor != nil {
			if err := ValidateAuthSessionWithTx(tx, *actor); err != nil {
				return err
			}
			var operator User
			if err := tx.Select("id", "role").First(&operator, actor.UserID).Error; err != nil {
				return err
			}
			if operator.Role != common.RoleRootUser {
				return ErrPaymentMethodMismatch
			}
		}
		if err := lockForUpdate(tx).Where("trade_no = ?", receipt.TradeNo).First(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTopUpNotFound
			}
			return err
		}
		if order.TradeNo != receipt.TradeNo || order.PaymentProvider != receipt.Provider || order.TeamId != 0 || order.DirectAppID != receipt.AppID || order.DirectMerchantID != receipt.MerchantID {
			return ErrPaymentMethodMismatch
		}
		if receipt.AmountCents <= 0 || receipt.AmountCents != order.DirectAmountCents {
			return ErrTopUpAmountMismatch
		}
		referenceProvider := receipt.Provider
		if referenceProvider == PaymentProviderAlipayLocalVerification || referenceProvider == PaymentProviderAlipayManualSettlement {
			referenceProvider = PaymentProviderAlipayDirect
		}
		reference := referenceProvider + ":" + receipt.ProviderTradeNo
		if order.Status == common.TopUpStatusSuccess {
			if order.DirectProviderReference == nil || *order.DirectProviderReference != reference {
				return ErrPaymentMethodMismatch
			}
			return nil
		}
		if order.Status != common.TopUpStatusPending {
			return ErrTopUpStatusInvalid
		}
		// Legacy and amount-based orders have no rate and keep their original
		// integer snapshot. A replay has already returned above.
		if order.DirectQuotaPerCent != "" && !IsDirectTopUpVerificationProvider(order.PaymentProvider) {
			credit, err := order.directCashCredit(tx, true)
			if err != nil {
				return err
			}
			order.DirectCreditQuota = credit.Quota
		}
		result := tx.Model(&TopUp{}).Where("id = ? AND status = ?", order.Id, common.TopUpStatusPending).
			Updates(map[string]any{
				"status":                    common.TopUpStatusSuccess,
				"complete_time":             common.GetTimestamp(),
				"direct_credit_quota":       order.DirectCreditQuota,
				"direct_provider_reference": reference,
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrTopUpStatusInvalid
		}
		if IsDirectTopUpVerificationProvider(order.PaymentProvider) {
			return nil
		}
		if err := creditTopUpQuota(tx, order.UserId, order.DirectCreditQuota, nil); err != nil {
			return err
		}
		credited = true
		return nil
	})
	if err != nil {
		return 0, err
	}
	if credited {
		syncCreditUserQuotaCache(order.UserId, order.DirectCreditQuota, "direct topup")
		RecordTopupLog(order.UserId, fmt.Sprintf("在线充值成功，充值额度: %v，支付金额: %.2f", logger.LogDirectTopUpQuota(order.DirectCreditQuota, order.DirectAmountCents), order.Money), callerIP, order.PaymentMethod, receipt.Provider)
	}
	return order.DirectCreditQuota, nil
}
