package model

import (
	"context"
	"fmt"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type FlowQuotaData struct {
	UserID      int    `json:"user_id,omitempty" gorm:"column:user_id"`
	Username    string `json:"username,omitempty" gorm:"column:username"`
	NodeName    string `json:"node_name,omitempty" gorm:"column:node_name"`
	TokenID     int    `json:"token_id,omitempty" gorm:"column:token_id"`
	TokenName   string `json:"token_name,omitempty" gorm:"-"`
	UseGroup    string `json:"use_group" gorm:"column:use_group"`
	ChannelID   int    `json:"channel_id,omitempty" gorm:"column:channel_id"`
	ChannelName string `json:"channel_name,omitempty" gorm:"-"`
	ModelName   string `json:"model_name" gorm:"column:model_name"`
	TokenUsed   int    `json:"token_used" gorm:"column:token_used"`
	Count       int    `json:"count" gorm:"column:count"`
	Quota       int    `json:"quota" gorm:"column:quota"`
}

func GetFlowQuotaData(ctx context.Context, startTime, endTime int64, username string, userID, role int) ([]*FlowQuotaData, error) {
	rows := make([]*FlowQuotaData, 0)
	root := role == common.RoleRootUser
	if root && username != "" {
		id, err := dashboardUserID(ctx, username)
		if err != nil || id <= 0 {
			return rows, err
		}
		userID = id
	}
	query := dashboardLogs(ctx, startTime, endTime)
	if !root || username != "" {
		if userID <= 0 {
			return rows, nil
		}
		query = query.Where("logs.user_id = ?", userID)
	}
	columns := "logs.token_id, logs.model_name, logs." + logGroupCol
	if root {
		columns = "logs.user_id, logs.channel_id, " + columns
	}
	err := query.Select(columns + " AS use_group, " + dashboardMetrics).
		Group(columns).Order("net_quota DESC").
		MapColumns(map[string]string{"net_quota": "quota"}).Find(&rows).Error
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	if err := fillFlowTokenNames(ctx, rows); err != nil {
		return nil, err
	}
	if !root {
		return rows, nil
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
	if err := fillFlowNodeNames(ctx, rows, startTime, endTime, userID); err != nil {
		return nil, err
	}
	return rows, fillFlowChannelNames(ctx, rows)
}

// Logs have no node column. Use the old rollup only as a label lookup when
// a path has one unambiguous node. Never join or add its amounts to log data.
func fillFlowNodeNames(ctx context.Context, rows []*FlowQuotaData, start, end int64, userID int) error {
	type path struct {
		UserID, TokenID, ChannelID int
		UseGroup, ModelName        string
	}
	const dimensions = "user_id, token_id, channel_id, use_group, model_name"
	var labels []FlowQuotaData
	query := DB.WithContext(ctx).Table("quota_data").
		Where("created_at >= ? AND created_at <= ?", start-start%3600, end)
	if userID > 0 {
		query = query.Where("user_id = ?", userID)
	}
	if err := query.Select(dimensions + ", MIN(node_name) AS node_name").
		Group(dimensions).Having("MIN(node_name) = MAX(node_name)").Find(&labels).Error; err != nil {
		return err
	}
	nodes := make(map[path]string, len(labels))
	for _, row := range labels {
		nodes[path{row.UserID, row.TokenID, row.ChannelID, row.UseGroup, row.ModelName}] = row.NodeName
	}
	for _, row := range rows {
		row.NodeName = nodes[path{row.UserID, row.TokenID, row.ChannelID, row.UseGroup, row.ModelName}]
	}
	return nil
}

func fillFlowTokenNames(ctx context.Context, rows []*FlowQuotaData) error {
	tokenIDSet := make(map[int]struct{})
	tokenIDs := make([]int, 0)
	for _, row := range rows {
		if row.TokenID == 0 {
			continue
		}
		if _, ok := tokenIDSet[row.TokenID]; ok {
			continue
		}
		tokenIDSet[row.TokenID] = struct{}{}
		tokenIDs = append(tokenIDs, row.TokenID)
	}
	if len(tokenIDs) == 0 {
		return nil
	}

	tokenNameByID := make(map[int]string, len(tokenIDs))
	for batch := range slices.Chunk(tokenIDs, 500) {
		var tokens []struct {
			Id   int
			Name string
		}
		if err := DB.WithContext(ctx).Model(&Token{}).Select("id, name").Where("id IN ?", batch).Find(&tokens).Error; err != nil {
			return err
		}
		for _, token := range tokens {
			tokenNameByID[token.Id] = token.Name
		}
	}
	// Deleted tokens are intentionally not resolved here: leave TokenName empty
	// so the frontend can render a localized "deleted (id)" label instead.
	for _, row := range rows {
		if name := tokenNameByID[row.TokenID]; name != "" {
			row.TokenName = name
		}
	}
	return nil
}

func fillFlowChannelNames(ctx context.Context, rows []*FlowQuotaData) error {
	channelIDSet := make(map[int]struct{})
	channelIDs := make([]int, 0)
	for _, row := range rows {
		if row.ChannelID == 0 {
			continue
		}
		if _, ok := channelIDSet[row.ChannelID]; ok {
			continue
		}
		channelIDSet[row.ChannelID] = struct{}{}
		channelIDs = append(channelIDs, row.ChannelID)
	}
	if len(channelIDs) == 0 {
		return nil
	}

	channelNameByID := make(map[int]string, len(channelIDs))
	if common.MemoryCacheEnabled {
		for _, channelID := range channelIDs {
			if channel, err := CacheGetChannel(channelID); err == nil {
				channelNameByID[channelID] = channel.Name
			}
		}
	} else {
		for batch := range slices.Chunk(channelIDs, 500) {
			var channels []struct {
				Id   int
				Name string
			}
			if err := DB.WithContext(ctx).Table("channels").Select("id, name").Where("id IN ?", batch).Find(&channels).Error; err != nil {
				return err
			}
			for _, channel := range channels {
				channelNameByID[channel.Id] = channel.Name
			}
		}
	}
	for _, row := range rows {
		if name := channelNameByID[row.ChannelID]; name != "" {
			row.ChannelName = name
			continue
		}
		if row.ChannelID > 0 {
			row.ChannelName = fmt.Sprintf("channel-%d", row.ChannelID)
		}
	}
	return nil
}
