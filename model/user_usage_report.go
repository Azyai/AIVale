package model

import (
	"context"
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type UserUsageReportFilter struct {
	StartTimestamp int64
	EndTimestamp   int64
	UserID         int
	OutputModality string
	Modality       string
	ByOutput       bool
}

func (f UserUsageReportFilter) Valid() bool {
	// Last second of year 9999. In particular, reject current millisecond timestamps.
	const maxTimestamp = 253402300799
	return f.StartTimestamp >= 0 && f.EndTimestamp >= f.StartTimestamp && f.EndTimestamp <= maxTimestamp &&
		f.UserID >= 0 && (f.OutputModality == "" || validModelModality(f.OutputModality)) &&
		(f.Modality == "" || ValidUnifiedModality(f.Modality))
}

type UsageReportTotals struct {
	UserPeriodUsage
	Count     int64 `json:"count"`
	TokenUsed int64 `json:"token_used"`
}

type UsageOutputGroup struct {
	OutputModalities []string `json:"output_modalities"`
	UsageReportTotals
}

type UserUsageReportRow struct {
	UserID   int    `json:"user_id"`
	Username string `json:"username"`
	UsageReportTotals
	OutputGroups []UsageOutputGroup `json:"output_groups,omitzero" gorm:"-"`
}

func (t *UsageReportTotals) add(amount UsageReportTotals) error {
	if amount.ConsumedQuota < 0 || amount.ConsumedQuota > common.MaxWalletQuota-t.ConsumedQuota ||
		amount.RefundedQuota < 0 || amount.RefundedQuota > common.MaxWalletQuota-t.RefundedQuota {
		return errors.New("usage amount outside safe quota range")
	}
	t.ConsumedQuota += amount.ConsumedQuota
	t.RefundedQuota += amount.RefundedQuota
	t.NetQuota = t.ConsumedQuota - t.RefundedQuota
	t.Count += amount.Count
	t.TokenUsed += amount.TokenUsed
	return nil
}

// Store one group per distinct set. A model declaring text and image contributes
// one charge, regardless of the order of the declarations in the snapshot.
func (u *UserUsageReportRow) outputGroup(outputs []string) *UsageOutputGroup {
	i, found := slices.BinarySearchFunc(u.OutputGroups, outputs, func(group UsageOutputGroup, values []string) int {
		return slices.Compare(group.OutputModalities, values)
	})
	if !found {
		u.OutputGroups = slices.Insert(u.OutputGroups, i, UsageOutputGroup{OutputModalities: outputs})
	}
	return &u.OutputGroups[i]
}

func usageOutputSet(raw string) ([]string, error) {
	var snapshot Model
	if raw != "" {
		if err := common.UnmarshalJsonStr(raw, &snapshot.OutputModalities); err != nil {
			return nil, err
		}
	}
	if len(snapshot.OutputModalities) == 0 {
		return []string{"text"}, nil
	}
	if err := snapshot.normalizeModalities(); err != nil {
		return nil, err
	}
	slices.Sort(snapshot.OutputModalities)
	return snapshot.OutputModalities, nil
}

// GetUserUsageReport resolves account ownership and current names in the
// primary database. Only authorized IDs are used to retrieve organization logs.
func GetUserUsageReport(ctx context.Context, operatorID, operatorRole int, filter UserUsageReportFilter) ([]UserUsageReportRow, error) {
	if !filter.Valid() {
		return nil, errors.New("invalid user usage report filter")
	}
	accounts, err := managedUsageAccounts(ctx, operatorID, operatorRole)
	if err != nil {
		return nil, err
	}
	if filter.UserID != 0 {
		accounts = accounts.Where("id = ?", filter.UserID)
	}
	users := []UserUsageReportRow{}
	if err := accounts.Select("id AS user_id, username").Order("id").Find(&users).Error; err != nil {
		return nil, err
	}
	if len(users) == 0 {
		if filter.UserID != 0 {
			return nil, ErrAccountManagementDenied
		}
		return users, nil
	}

	ids := make([]int, len(users))
	byID := make(map[int]*UserUsageReportRow, len(users))
	for i := range users {
		ids[i] = users[i].UserID
		byID[ids[i]] = &users[i]
		if filter.ByOutput {
			users[i].OutputGroups = []UsageOutputGroup{}
		}
	}

	// Avoid huge IN lists on split databases. A full platform report can
	// aggregate all logs in one pass, returning only accounts from the roster.
	allUsers := operatorRole == common.RoleRootUser && filter.UserID == 0
	batchSize := 500
	if allUsers {
		batchSize = len(ids)
	}
	dimensions := "logs.user_id"
	if filter.ByOutput || filter.OutputModality != "" {
		dimensions += ", logs.output_modalities"
	}
	for batch := range slices.Chunk(ids, batchSize) {
		query := dashboardLogs(ctx, filter.StartTimestamp, filter.EndTimestamp)
		if filter.Modality != "" {
			query = query.Where(logModalitySQL+" = ?", filter.Modality)
		}
		if !allUsers {
			query = query.Where("logs.user_id IN ?", batch)
		}
		var totals []struct {
			UserID           int
			OutputModalities string
			UsageReportTotals
		}
		if err := query.Select(dimensions+", "+dashboardMetrics+", "+dashboardRefunds, LogTypeRefund).
			Group(dimensions).Find(&totals).Error; err != nil {
			return nil, err
		}
		for _, total := range totals {
			user := byID[total.UserID]
			if user == nil {
				continue
			}
			total.ConsumedQuota = total.NetQuota + total.RefundedQuota
			if filter.ByOutput || filter.OutputModality != "" {
				outputs, err := usageOutputSet(total.OutputModalities)
				if err != nil {
					return nil, err
				}
				if filter.OutputModality != "" && !slices.Contains(outputs, filter.OutputModality) {
					continue
				}
				if filter.ByOutput {
					if err := user.outputGroup(outputs).add(total.UsageReportTotals); err != nil {
						return nil, err
					}
				}
			}
			if err := user.add(total.UsageReportTotals); err != nil {
				return nil, err
			}
		}
	}
	return users, nil
}
