package model

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// QuotaData 柱状图数据
type QuotaData struct {
	Id        int    `json:"id"`
	UserID    int    `json:"user_id" gorm:"index"`
	Username  string `json:"username" gorm:"index:idx_qdt_model_user_name,priority:2;size:64;default:''"`
	ModelName string `json:"model_name" gorm:"index:idx_qdt_model_user_name,priority:1;size:64;default:''"`
	CreatedAt int64  `json:"created_at" gorm:"bigint;index:idx_qdt_created_at,priority:2"`
	UseGroup  string `json:"use_group" gorm:"index;size:64;default:''"`
	TokenID   int    `json:"token_id" gorm:"index;default:0"`
	ChannelID int    `json:"channel_id" gorm:"index;default:0"`
	NodeName  string `json:"node_name" gorm:"index;size:64;default:''"`
	TokenUsed int    `json:"token_used" gorm:"default:0"`
	Count     int    `json:"count" gorm:"default:0"`
	Quota     int    `json:"quota" gorm:"default:0"`
}

type QuotaDataLogParams struct {
	UserID    int
	Username  string
	ModelName string
	Quota     int
	CreatedAt int64
	TokenUsed int
	UseGroup  string
	TokenID   int
	ChannelID int
	NodeName  string
}

func UpdateQuotaData() {
	for {
		if common.DataExportEnabled {
			common.SysLog("正在更新数据看板数据...")
			SaveQuotaDataCache()
		}
		time.Sleep(time.Duration(common.DataExportInterval) * time.Minute)
	}
}

var CacheQuotaData = make(map[string]*QuotaData)
var CacheQuotaDataLock = sync.Mutex{}

func logQuotaDataCache(quotaData *QuotaData) {
	key := fmt.Sprintf("%d\x00%s\x00%s\x00%d\x00%s\x00%d\x00%d\x00%s",
		quotaData.UserID,
		quotaData.Username,
		quotaData.ModelName,
		quotaData.CreatedAt,
		quotaData.UseGroup,
		quotaData.TokenID,
		quotaData.ChannelID,
		quotaData.NodeName,
	)
	count := quotaData.Count
	quota := quotaData.Quota
	tokenUsed := quotaData.TokenUsed
	cachedQuotaData, ok := CacheQuotaData[key]
	if ok {
		cachedQuotaData.Count += count
		cachedQuotaData.Quota += quota
		cachedQuotaData.TokenUsed += tokenUsed
		quotaData = cachedQuotaData
	}
	CacheQuotaData[key] = quotaData
}

func LogQuotaData(params QuotaDataLogParams) {
	// 只精确到小时
	createdAt := params.CreatedAt - (params.CreatedAt % 3600)
	quotaData := &QuotaData{
		UserID:    params.UserID,
		Username:  params.Username,
		ModelName: params.ModelName,
		CreatedAt: createdAt,
		UseGroup:  params.UseGroup,
		TokenID:   params.TokenID,
		ChannelID: params.ChannelID,
		NodeName:  params.NodeName,
		Count:     1,
		Quota:     params.Quota,
		TokenUsed: params.TokenUsed,
	}

	CacheQuotaDataLock.Lock()
	defer CacheQuotaDataLock.Unlock()
	logQuotaDataCache(quotaData)
}

func SaveQuotaDataCache() {
	CacheQuotaDataLock.Lock()
	defer CacheQuotaDataLock.Unlock()
	size := len(CacheQuotaData)
	// 如果缓存中有数据，就保存到数据库中
	// 1. 先查询数据库中是否有数据
	// 2. 如果有数据，就更新数据
	// 3. 如果没有数据，就插入数据
	for _, quotaData := range CacheQuotaData {
		quotaDataDB := &QuotaData{}
		DB.Table("quota_data").
			Where("user_id = ? and username = ? and model_name = ? and created_at = ? and use_group = ? and token_id = ? and channel_id = ? and node_name = ?",
				quotaData.UserID, quotaData.Username, quotaData.ModelName, quotaData.CreatedAt, quotaData.UseGroup, quotaData.TokenID, quotaData.ChannelID, quotaData.NodeName).
			First(quotaDataDB)
		if quotaDataDB.Id > 0 {
			//quotaDataDB.Count += quotaData.Count
			//quotaDataDB.Quota += quotaData.Quota
			//DB.Table("quota_data").Save(quotaDataDB)
			increaseQuotaData(quotaData)
		} else {
			DB.Table("quota_data").Create(quotaData)
		}
	}
	CacheQuotaData = make(map[string]*QuotaData)
	common.SysLog(fmt.Sprintf("保存数据看板数据成功，共保存%d条数据", size))
}

func increaseQuotaData(quotaData *QuotaData) {
	err := DB.Table("quota_data").
		Where("user_id = ? and username = ? and model_name = ? and created_at = ? and use_group = ? and token_id = ? and channel_id = ? and node_name = ?",
			quotaData.UserID, quotaData.Username, quotaData.ModelName, quotaData.CreatedAt, quotaData.UseGroup, quotaData.TokenID, quotaData.ChannelID, quotaData.NodeName).
		Updates(map[string]any{
			"count":      gorm.Expr("count + ?", quotaData.Count),
			"quota":      gorm.Expr("quota + ?", quotaData.Quota),
			"token_used": gorm.Expr("token_used + ?", quotaData.TokenUsed),
		}).Error
	if err != nil {
		common.SysLog(fmt.Sprintf("increaseQuotaData error: %s", err))
	}
}

// Apply the time range to individual events before grouping. The dashboard API
// includes both endpoints, while managed period usage has an exclusive end.
func dashboardLogs(ctx context.Context, start, end int64) *gorm.DB {
	return LOG_DB.WithContext(ctx).Table("logs").
		Where("logs.created_at >= ? AND logs.created_at <= ?", start, end).
		Where("logs.type IN ?", []int{LogTypeConsume, LogTypeRefund})
}

// Refunds are positive log entries. They reduce spend when posted and never
// add another request or change the tokens of the original call.
var dashboardMetrics = fmt.Sprintf(`
    SUM(CASE WHEN logs.type = %[1]d THEN COALESCE(logs.quota, 0) ELSE -COALESCE(logs.quota, 0) END) AS net_quota,
    SUM(CASE WHEN logs.type = %[1]d THEN 1 ELSE 0 END) AS count,
    SUM(CASE WHEN logs.type = %[1]d THEN COALESCE(logs.prompt_tokens, 0) ELSE 0 END) +
    SUM(CASE WHEN logs.type = %[1]d THEN COALESCE(logs.completion_tokens, 0) ELSE 0 END) AS token_used`, LogTypeConsume)

const dashboardHour = "logs.created_at - (logs.created_at % 3600)"
const dashboardRefunds = "SUM(CASE WHEN logs.type = ? THEN COALESCE(logs.quota, 0) ELSE 0 END) AS refunded_quota"

// DashboardUsage preserves the original chart fields. Quota is the signed
// net amount, while both components are positive amounts in the same units.
type DashboardUsage struct {
	QuotaData
	ConsumedQuota int `json:"consumed_quota"`
	RefundedQuota int `json:"refunded_quota"`
}

func hourlyDashboardUsage(query *gorm.DB, dimensions string) ([]*DashboardUsage, error) {
	var rows []*DashboardUsage
	err := query.Select(dimensions+", "+dashboardHour+" AS hour_start, "+dashboardMetrics+", "+dashboardRefunds, LogTypeRefund).
		Group(dimensions + ", " + dashboardHour).
		MapColumns(map[string]string{"hour_start": "created_at", "net_quota": "quota"}).
		Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		row.ConsumedQuota = row.Quota + row.RefundedQuota
	}
	return rows, nil
}

// A rename between a charge and its refund must not split the user's totals.
// The log database may be separate, so resolve account names on the primary.
func dashboardUsernames(ctx context.Context, ids []int) (map[int]string, error) {
	names := make(map[int]string)
	unique := make([]int, 0)
	for _, id := range ids {
		if _, ok := names[id]; !ok {
			names[id] = fmt.Sprintf("user-%d", id)
			unique = append(unique, id)
		}
	}
	for batch := range slices.Chunk(unique, 500) {
		var accounts []struct {
			Id       int
			Username string
		}
		if err := DB.WithContext(ctx).Unscoped().Model(&User{}).Select("id, username").
			Where("id IN ?", batch).Find(&accounts).Error; err != nil {
			return nil, err
		}
		for _, account := range accounts {
			if account.Username != "" {
				names[account.Id] = account.Username
			}
		}
	}
	return names, nil
}

func dashboardUserID(ctx context.Context, username string) (int, error) {
	var id int
	err := DB.WithContext(ctx).Unscoped().Model(&User{}).Where("username = ?", username).Select("id").Find(&id).Error
	return id, err
}

func GetQuotaDataByUserId(ctx context.Context, userId int, startTime, endTime int64) ([]*DashboardUsage, error) {
	if userId <= 0 {
		return []*DashboardUsage{}, nil
	}
	query := dashboardLogs(ctx, startTime, endTime).Where("logs.user_id = ?", userId)
	rows, err := hourlyDashboardUsage(query, "logs.user_id, logs.model_name")
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	names, err := dashboardUsernames(ctx, []int{userId})
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		row.Username = names[userId]
	}
	return rows, nil
}

func GetQuotaDataGroupByUser(ctx context.Context, startTime, endTime int64) ([]*DashboardUsage, error) {
	rows, err := hourlyDashboardUsage(dashboardLogs(ctx, startTime, endTime), "logs.user_id")
	if err != nil {
		return nil, err
	}
	ids := make([]int, len(rows))
	for i, row := range rows {
		ids[i] = row.UserID
	}
	names, err := dashboardUsernames(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		row.Username = names[row.UserID]
	}
	return rows, nil
}

func GetAllQuotaDates(ctx context.Context, startTime, endTime int64, username string) ([]*DashboardUsage, error) {
	if username != "" {
		id, err := dashboardUserID(ctx, username)
		if err != nil {
			return nil, err
		}
		return GetQuotaDataByUserId(ctx, id, startTime, endTime)
	}
	return hourlyDashboardUsage(dashboardLogs(ctx, startTime, endTime), "logs.model_name")
}
