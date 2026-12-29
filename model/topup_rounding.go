package model

import (
	"math/big"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// DirectTopUpRounding records the fraction of one quota unit already advanced
// to this wallet. Rate is the reduced, exact quota per fen at checkout. Its
// denominator is also the unit in which Advance is stored. Different prices
// never consume each other's advances.
type DirectTopUpRounding struct {
	UserID  int    `gorm:"primaryKey;autoIncrement:false"`
	Rate    string `gorm:"primaryKey;type:varchar(128)"`
	Advance string `gorm:"type:varchar(128);not null"`
}

type DirectCashCredit struct {
	Quota        int
	MaximumQuota int
	QuotaPerCent string
	StoredAmount int64
}

// QuoteDirectCashCredit previews the next payment without reserving any
// rounding credit. A concurrent payment may change the estimate by one unit.
func QuoteDirectCashCredit(userID int, cents int64, quotaUnit, unitPrice decimal.Decimal) (DirectCashCredit, error) {
	if userID <= 0 || cents <= 0 || !quotaUnit.IsPositive() || !unitPrice.IsPositive() {
		return DirectCashCredit{}, ErrInvalidTopUpQuota
	}
	rate := new(big.Rat).Quo(quotaUnit.Shift(-2).Rat(), unitPrice.Rat())
	order := TopUp{UserId: userID, DirectAmountCents: cents, DirectQuotaPerCent: rate.RatString()}
	credit, err := order.directCashCredit(DB, false)
	if err != nil {
		return DirectCashCredit{}, err
	}
	// Preserve the legacy whole-unit projection, independent of rounding.
	legacyQuota, _ := decimal.NewFromInt(cents).Shift(-2).Mul(quotaUnit).QuoRem(unitPrice, 0)
	whole, _ := legacyQuota.QuoRem(quotaUnit, 0)
	if !whole.BigInt().IsInt64() {
		return DirectCashCredit{}, ErrInvalidTopUpQuota
	}
	credit.StoredAmount = whole.IntPart()
	return credit, nil
}

// With settle=true the caller has already locked and verified a pending order.
// Only the checkout snapshot is used, never the current rate or group.
func (order *TopUp) directCashCredit(tx *gorm.DB, settle bool) (DirectCashCredit, error) {
	var credit DirectCashCredit
	raw := order.DirectQuotaPerCent
	if order.UserId <= 0 || order.DirectAmountCents <= 0 || len(raw) > 128 ||
		strings.Trim(raw, "0123456789/") != "" {
		return credit, ErrInvalidTopUpQuota
	}
	rate, ok := new(big.Rat).SetString(raw)
	if !ok || rate.Sign() <= 0 || rate.RatString() != raw {
		return credit, ErrInvalidTopUpQuota
	}
	denom := rate.Denom()
	total := new(big.Int).Mul(rate.Num(), big.NewInt(order.DirectAmountCents))
	whole, fraction := new(big.Int).QuoRem(total, denom, new(big.Int))
	base, err := common.WalletQuotaFromDecimalStrict(decimal.NewFromBigInt(whole, 0))
	if err != nil || base <= 0 {
		return credit, ErrInvalidTopUpQuota
	}
	credit = DirectCashCredit{Quota: base, MaximumQuota: base, QuotaPerCent: raw}
	if fraction.Sign() != 0 {
		if base >= common.MaxWalletQuota {
			return credit, ErrTopUpQuotaLimitExceeded
		}
		credit.MaximumQuota++
	}
	if settle && (order.DirectCreditQuota < base || order.DirectCreditQuota > credit.MaximumQuota) {
		return credit, ErrInvalidTopUpQuota
	}
	if fraction.Sign() == 0 {
		return credit, nil
	}

	query := tx
	if settle {
		// Also serialize the first payment when the rounding row doesn't exist.
		var user User
		if err := lockForUpdate(tx).Select("id").Where("id = ?", order.UserId).Take(&user).Error; err != nil {
			return credit, err
		}
		query = lockForUpdate(tx)
	}
	var row DirectTopUpRounding
	result := query.Where("user_id = ? AND rate = ?", order.UserId, raw).Limit(1).Find(&row)
	if result.Error != nil {
		return credit, result.Error
	}
	advance := new(big.Int)
	if result.RowsAffected != 0 {
		if _, ok := advance.SetString(row.Advance, 10); !ok || advance.Sign() < 0 || advance.Cmp(denom) >= 0 {
			return credit, ErrInvalidTopUpQuota
		}
	}
	// Credit ceil(sum of exact purchases) minus the previously credited
	// total. Splitting a purchase cannot earn extra rounding units.
	advance.Sub(advance, fraction)
	if advance.Sign() < 0 {
		advance.Add(advance, denom)
		credit.Quota++
	}
	if !settle {
		return credit, nil
	}
	if result.RowsAffected == 0 {
		return credit, tx.Create(&DirectTopUpRounding{UserID: order.UserId, Rate: raw, Advance: advance.String()}).Error
	}
	update := tx.Model(&row).Where("advance = ?", row.Advance).Update("advance", advance.String())
	if update.Error != nil {
		return credit, update.Error
	}
	if update.RowsAffected != 1 {
		return credit, ErrTopUpStatusInvalid
	}
	return credit, nil
}
