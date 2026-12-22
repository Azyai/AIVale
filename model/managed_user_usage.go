package model

import (
	"context"
	"errors"

	"github.com/QuantumNous/new-api/common"
)

// UserPeriodUsage uses the same integer quota unit as User.UsedQuota. Refunds
// are positive log entries and can offset a charge in an earlier period.
type UserPeriodUsage struct {
	ConsumedQuota int64 `json:"consumed_quota"`
	RefundedQuota int64 `json:"refunded_quota"`
	NetQuota      int64 `json:"net_quota"`
}

// GetManagedUserUsage authorizes the whole page in the primary database before
// aggregating retained billing events in the (possibly separate) log database.
func GetManagedUserUsage(ctx context.Context, operatorID, operatorRole int, ids []int, start, end int64) (map[int]UserPeriodUsage, error) {
	siteID, ok := SiteIDFromContext(ctx)
	if !ok || operatorID <= 0 || (operatorRole == common.RoleRootUser && siteID != 0) {
		return nil, ErrAccountManagementDenied
	}
	// Match the management list, including soft-deleted accounts it displays.
	accounts := DB.WithContext(ctx).Unscoped().Model(&User{}).Where("id IN ?", ids)
	accounts = ManagedUsersScope(accounts, operatorID, operatorRole)
	if operatorRole != common.RoleRootUser {
		accounts = accounts.Where("site_id = ?", siteID)
	}
	var count int64
	if err := accounts.Count(&count).Error; err != nil {
		return nil, err
	}
	if count != int64(len(ids)) {
		return nil, ErrAccountManagementDenied
	}

	var totals []struct {
		UserID int
		Type   int
		Amount int64
	}
	err := LOG_DB.WithContext(ctx).Model(&Log{}).
		Select("user_id, type, COALESCE(SUM(quota), 0) AS amount").
		Where("user_id IN ? AND type IN ?", ids, []int{LogTypeConsume, LogTypeRefund}).
		Where("created_at >= ? AND created_at < ?", start, end).
		Group("user_id, type").Scan(&totals).Error
	if err != nil {
		return nil, err
	}
	usage := make(map[int]UserPeriodUsage, len(ids))
	for _, id := range ids {
		usage[id] = UserPeriodUsage{}
	}
	for _, total := range totals {
		if total.Amount < 0 || total.Amount > common.MaxWalletQuota {
			return nil, errors.New("usage amount outside safe quota range")
		}
		item := usage[total.UserID]
		if total.Type == LogTypeRefund {
			item.RefundedQuota = total.Amount
		} else {
			item.ConsumedQuota = total.Amount
		}
		item.NetQuota = item.ConsumedQuota - item.RefundedQuota
		usage[total.UserID] = item
	}
	return usage, nil
}
