package model

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type RankingQuotaTotal struct {
	ModelName   string `json:"model_name"`
	TotalTokens int64  `json:"total_tokens"`
}

type RankingUserTotal struct {
	UserID      int    `json:"user_id"`
	Username    string `json:"username"`
	TotalTokens int64  `json:"total_tokens"`
}

type RankingQuotaBucket struct {
	ModelName string `json:"model_name"`
	Bucket    int64  `json:"bucket"`
	Tokens    int64  `json:"tokens"`
}

func GetRankingQuotaTotals(startTime int64, endTime int64, siteID int) ([]RankingQuotaTotal, error) {
	var rows []RankingQuotaTotal
	query := DB.Table("quota_data").
		Select("model_name, sum(token_used) as total_tokens").
		Where("model_name <> ''").
		Where("user_id IN (?)", DB.Unscoped().Model(&User{}).Select("id").Where("site_id = ?", siteID)).
		Group("model_name").
		Having("sum(token_used) > 0").
		Order("total_tokens DESC")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

// GetRankingUserTotals aggregates per-user token usage over the time range.
// Username is denormalized in quota_data; MAX() collapses historical rows
// where a rename happened into a single entry per user_id.
func GetRankingUserTotals(startTime int64, endTime int64, siteID int) ([]RankingUserTotal, error) {
	var rows []RankingUserTotal
	query := DB.Table("quota_data").
		Select("user_id, MAX(username) as username, sum(token_used) as total_tokens").
		Where("user_id > 0").
		Where("user_id IN (?)", DB.Unscoped().Model(&User{}).Select("id").Where("site_id = ?", siteID)).
		Group("user_id").
		Having("sum(token_used) > 0").
		Order("total_tokens DESC")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

func GetRankingQuotaBuckets(startTime int64, endTime int64, bucketSize int64, siteID int) ([]RankingQuotaBucket, error) {
	if bucketSize <= 0 {
		bucketSize = 3600
	}
	bucketExpr := rankingBucketExpr(bucketSize)
	var rows []RankingQuotaBucket
	query := DB.Table("quota_data").
		Select(fmt.Sprintf("model_name, %s as bucket, sum(token_used) as tokens", bucketExpr)).
		Where("model_name <> ''").
		Where("user_id IN (?)", DB.Unscoped().Model(&User{}).Select("id").Where("site_id = ?", siteID)).
		Group(fmt.Sprintf("model_name, %s", bucketExpr)).
		Having("sum(token_used) > 0").
		Order("bucket ASC")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

func rankingBucketExpr(bucketSize int64) string {
	return rankingBucketExprFor("created_at", bucketSize)
}

// rankingBucketExprFor qualifies the timestamp column so the expression stays
// unambiguous once quota_data is joined against another table.
func rankingBucketExprFor(column string, bucketSize int64) string {
	// Align calendar-day buckets to Beijing midnight and week buckets to Monday.
	// These positive offsets keep integer division valid for existing nonnegative
	// Unix timestamps in SQLite and PostgreSQL as well as MySQL FLOOR.
	offset := int64(0)
	if bucketSize == 24*3600 {
		offset = 8 * 3600
	} else if bucketSize == 7*24*3600 {
		offset = 3*24*3600 + 8*3600
	}
	if common.UsingMainDatabase(common.DatabaseTypeMySQL) {
		return fmt.Sprintf("FLOOR((%s + %d) / %d) * %d - %d", column, offset, bucketSize, bucketSize, offset)
	}
	return fmt.Sprintf("((%s + %d) / %d) * %d - %d", column, offset, bucketSize, bucketSize, offset)
}

func applyRankingQuotaTimeRange(query *gorm.DB, startTime int64, endTime int64) *gorm.DB {
	if startTime > 0 {
		query = query.Where("created_at >= ?", startTime)
	}
	if endTime > 0 {
		query = query.Where("created_at <= ?", endTime)
	}
	return query
}
