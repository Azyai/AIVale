package model

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

var (
	ErrQuotaTransferInsufficient = errors.New("可分配余额不足")
	ErrQuotaReclaimInsufficient  = errors.New("下级账户可回收余额不足")
	ErrQuotaTransferConflict     = errors.New("该请求编号已用于另一笔资金操作，请刷新后重试")
	ErrQuotaTransferRequestID    = errors.New("资金操作需要有效且唯一的请求编号")
)

// UserQuotaTransfer 是与钱包同事务提交的不可变资金凭证，额度单位与 users.quota 一致。
// IsTransfer=false 表示平台调额；true 时 add 从操作者分配给下级，subtract 从下级回收给操作者。
// SourceBefore/After 始终是操作者余额，TargetBefore/After 始终是下级余额，不随资金方向交换。
type UserQuotaTransfer struct {
	ID             int    `json:"id"`
	OperatorUserID int    `json:"operator_user_id" gorm:"uniqueIndex:idx_user_quota_request,priority:1;index"`
	RequestHash    string `json:"-" gorm:"type:char(64);not null;uniqueIndex:idx_user_quota_request,priority:2"`
	TargetUserID   int    `json:"target_user_id" gorm:"index;not null"`
	Mode           string `json:"mode" gorm:"type:varchar(16);not null"`
	Value          int    `json:"value" gorm:"type:bigint;not null"`
	IsTransfer     bool   `json:"is_transfer" gorm:"not null"`
	SourceBefore   int    `json:"source_before" gorm:"type:bigint;not null"`
	SourceAfter    int    `json:"source_after" gorm:"type:bigint;not null"`
	TargetBefore   int    `json:"target_before" gorm:"type:bigint;not null"`
	TargetAfter    int    `json:"target_after" gorm:"type:bigint;not null"`
	CreatedAt      int64  `json:"created_at" gorm:"not null;index"`
	Replayed       bool   `json:"replayed" gorm:"-"`
}

func (UserQuotaTransfer) TableName() string { return "user_quota_transfers" }

func AllocateUserQuota(operatorID, targetID int, mode string, value int, requestID string) (*UserQuotaTransfer, error) {
	requestID = strings.TrimSpace(requestID)
	if len(requestID) < 16 || len(requestID) > 128 {
		return nil, ErrQuotaTransferRequestID
	}
	for _, ch := range requestID {
		if !((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_') {
			return nil, ErrQuotaTransferRequestID
		}
	}
	if targetID <= 0 || (mode != "add" && mode != "subtract" && mode != "override") || (mode != "override" && value <= 0) {
		return nil, ErrInvalidUserQuotaAdjustment
	}
	if value > common.MaxWalletQuota || value < -common.MaxWalletQuota {
		return nil, ErrWalletQuotaLimitExceeded
	}
	hash := sha256.Sum256([]byte(requestID))
	receipt := &UserQuotaTransfer{OperatorUserID: operatorID, TargetUserID: targetID, RequestHash: hex.EncodeToString(hash[:]), Mode: mode, Value: value}
	err := WithManagedAccountTx(operatorID, targetID, func(tx *gorm.DB, operator, target *User) error {
		if target.DeletedAt.Valid {
			return gorm.ErrRecordNotFound
		}
		isTransfer := operator.Role != common.RoleRootUser
		if isTransfer && (mode == "override" || (mode == "add" && target.Status != common.UserStatusEnabled)) {
			return ErrAccountManagementDenied
		}
		var previous UserQuotaTransfer
		err := tx.Where("operator_user_id = ? AND request_hash = ?", operatorID, receipt.RequestHash).First(&previous).Error
		if err == nil {
			if previous.TargetUserID != targetID || previous.Mode != mode || previous.Value != value || previous.IsTransfer != isTransfer {
				return ErrQuotaTransferConflict
			}
			previous.Replayed = true
			*receipt = previous
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if target.Quota < -common.MaxWalletQuota || target.Quota > common.MaxWalletQuota || operator.Quota < -common.MaxWalletQuota || operator.Quota > common.MaxWalletQuota {
			return ErrWalletQuotaLimitExceeded
		}
		amount := decimal.NewFromInt(int64(value))
		switch mode {
		case "add":
			amount = decimal.NewFromInt(int64(target.Quota)).Add(amount)
		case "subtract":
			amount = decimal.NewFromInt(int64(target.Quota)).Sub(amount)
		}
		after, err := common.WalletQuotaFromDecimalStrict(amount)
		if err != nil {
			return ErrWalletQuotaLimitExceeded
		}
		receipt.SourceBefore, receipt.SourceAfter = operator.Quota, operator.Quota
		receipt.TargetBefore, receipt.TargetAfter = target.Quota, after
		receipt.IsTransfer = isTransfer
		if receipt.IsTransfer {
			payer, recipient := operator, target
			insufficient := ErrQuotaTransferInsufficient
			operatorAmount := decimal.NewFromInt(int64(operator.Quota)).Sub(decimal.NewFromInt(int64(value)))
			if mode == "subtract" {
				payer, recipient = target, operator
				insufficient = ErrQuotaReclaimInsufficient
				operatorAmount = decimal.NewFromInt(int64(operator.Quota)).Add(decimal.NewFromInt(int64(value)))
			}
			if payer.Quota < value {
				return insufficient
			}
			receipt.SourceAfter, err = common.WalletQuotaFromDecimalStrict(operatorAmount)
			if err != nil {
				return ErrWalletQuotaLimitExceeded
			}
			// Debit the actual payer first, then credit the recipient. Both rows
			// are already locked; SQL predicates also defend the balance bounds.
			result := tx.Model(&User{}).Where("id = ? AND quota = ? AND quota >= ?", payer.Id, payer.Quota, value).Update("quota", gorm.Expr("quota - ?", value))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return insufficient
			}
			result = tx.Model(&User{}).Where("id = ? AND quota = ? AND quota <= ?", recipient.Id, recipient.Quota, common.MaxWalletQuota-value).Update("quota", gorm.Expr("quota + ?", value))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return ErrQuotaTransferConflict
			}
		} else if after != target.Quota {
			result := tx.Model(&User{}).Where("id = ? AND quota = ?", targetID, target.Quota).Update("quota", after)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return ErrQuotaTransferConflict
			}
		}
		receipt.CreatedAt = common.GetTimestamp()
		return tx.Create(receipt).Error
	})
	if err != nil {
		return nil, err
	}
	if !receipt.Replayed {
		if receipt.IsTransfer {
			_ = cacheIncrUserQuota(operatorID, int64(receipt.SourceAfter)-int64(receipt.SourceBefore))
		}
		_ = cacheIncrUserQuota(targetID, int64(receipt.TargetAfter)-int64(receipt.TargetBefore))
	}
	return receipt, nil
}

func GetUserQuotaTransfers(operatorID, operatorRole int, page *common.PageInfo) ([]UserQuotaTransfer, int64, error) {
	query := DB.Model(&UserQuotaTransfer{})
	if operatorRole != common.RoleRootUser {
		query = query.Where("operator_user_id = ? OR target_user_id = ?", operatorID, operatorID)
	}
	var count int64
	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	var transfers []UserQuotaTransfer
	err := query.Order("id desc").Limit(max(1, min(100, page.GetPageSize()))).Offset(max(0, page.GetStartIdx())).Find(&transfers).Error
	return transfers, count, err
}
