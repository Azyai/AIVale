package model

import (
	"context"
	"errors"
	"math"
)

// GetModalityUsage builds one consistent snapshot in the log database. Keep
// the user ID only inside the cache, so access can be checked at read time.
// Separate SUMs avoid adding two int32 columns before promotion on PostgreSQL.
func GetModalityUsage(ctx context.Context, until int64) (map[int]map[string]int64, error) {
	var rows []struct {
		UserID        int
		UsageModality string
		Tokens        int64
	}
	err := LOG_DB.WithContext(ctx).Table("logs").
		Select("logs.user_id, "+logModalitySQL+" AS usage_modality, "+
			"SUM(COALESCE(logs.prompt_tokens, 0)) + SUM(COALESCE(logs.completion_tokens, 0)) AS tokens").
		Where("logs.type = ? AND logs.user_id > 0 AND logs.created_at >= 0 AND logs.created_at <= ?", LogTypeConsume, until).
		Group("logs.user_id, usage_modality").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	users := make(map[int]map[string]int64)
	for _, row := range rows {
		if !ValidUnifiedModality(row.UsageModality) || row.Tokens < 0 {
			return nil, errors.New("invalid modality usage")
		}
		if users[row.UserID] == nil {
			users[row.UserID] = make(map[string]int64)
		}
		users[row.UserID][row.UsageModality] = row.Tokens
	}
	return users, nil
}

// ManagedModalityTotals never caches a caller's permissions. A moved account
// immediately disappears from the former administrator's next query.
func ManagedModalityTotals(ctx context.Context, operatorID, operatorRole int, users map[int]map[string]int64) (map[string]int64, error) {
	accounts, err := managedUsageAccounts(ctx, operatorID, operatorRole)
	if err != nil {
		return nil, err
	}
	var ids []int
	if err := accounts.Pluck("id", &ids).Error; err != nil {
		return nil, err
	}
	totals := map[string]int64{"text": 0, "image": 0, "video": 0, "audio": 0, "file": 0, "multimodal": 0}
	for _, id := range ids {
		for modality, tokens := range users[id] {
			if !ValidUnifiedModality(modality) || tokens < 0 || tokens > math.MaxInt64-totals[modality] {
				return nil, errors.New("invalid modality token total")
			}
			totals[modality] += tokens
		}
	}
	return totals, nil
}
