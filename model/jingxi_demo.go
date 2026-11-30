package model

import (
	"context"
	_ "embed"
	"encoding/json"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

//go:embed jingxi_demo_catalog.json
var jingxiDemoCatalog []byte

type JingxiDemoCatalogEntry struct {
	ID          string   `json:"id" gorm:"primaryKey;size:64"`
	Module      string   `json:"module" gorm:"size:16;not null;index:idx_jingxi_demo_module_order,priority:1"`
	SortOrder   int      `json:"-" gorm:"not null;index:idx_jingxi_demo_module_order,priority:2"`
	Title       string   `json:"title" gorm:"size:120;not null"`
	Category    string   `json:"category" gorm:"size:48;not null"`
	Description string   `json:"description" gorm:"type:text;not null"`
	Details     []string `json:"details" gorm:"serializer:json;type:text;not null"`
	Status      string   `json:"status" gorm:"size:32;not null"`
}

func InitializeJingxiDemo(serverAddress string) error {
	var catalog []JingxiDemoCatalogEntry
	if err := json.Unmarshal(jingxiDemoCatalog, &catalog); err != nil {
		return err
	}
	for i := range catalog {
		catalog[i].SortOrder = i
	}
	if err := DB.AutoMigrate(&JingxiDemoCatalogEntry{}); err != nil {
		return err
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		// Only the catalog rows with these bundled IDs receive copy updates.
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "id"}},
			DoUpdates: clause.AssignmentColumns([]string{"description", "details", "status"}),
		}).Create(&catalog).Error; err != nil {
			return err
		}
		options := []Option{
			{Key: "SystemName", Value: "京西智库-AI能力调度与服务平台"},
			{Key: "Footer", Value: "技术支持：京西智谷 · 赛迪数科"},
			{Key: "ServerAddress", Value: serverAddress},
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&options).Error
	})
}

func GetJingxiDemoCatalog(ctx context.Context, module string) ([]JingxiDemoCatalogEntry, error) {
	entries := make([]JingxiDemoCatalogEntry, 0)
	err := DB.WithContext(ctx).Where("module = ?", module).Order("sort_order, id").Find(&entries).Error
	return entries, err
}
