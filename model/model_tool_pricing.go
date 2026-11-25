package model

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"sync"
	"unicode"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var toolPricingMutationMu sync.Mutex

func ValidateToolPricingModelName(name string) error {
	if name == "" || len(name) > 255 || strings.TrimSpace(name) != name || strings.ContainsFunc(name, unicode.IsControl) {
		return fmt.Errorf("模型名称无效")
	}
	return nil
}

func UpdateModelToolPrices(modelName string, changes map[string]*float64) error {
	if err := ValidateToolPricingModelName(modelName); err != nil {
		return err
	}
	if len(changes) == 0 || len(changes) > 100 {
		return fmt.Errorf("每次可提交 1 至 100 项工具价格")
	}
	for tool, price := range changes {
		if tool == "" || len(tool) > 128 || strings.ContainsRune(tool, ':') || strings.ContainsFunc(tool, unicode.IsSpace) || strings.ContainsFunc(tool, unicode.IsControl) {
			return fmt.Errorf("工具名称无效")
		}
		if price != nil && (*price < 0 || math.IsInf(*price, 0) || math.IsNaN(*price)) {
			return fmt.Errorf("工具价格必须是有限的非负数字")
		}
	}
	return mutateToolPrices(func(prices map[string]json.RawMessage) error {
		for tool, price := range changes {
			priceKey := tool + ":=" + modelName
			if price == nil {
				delete(prices, priceKey)
				continue
			}
			value, err := common.Marshal(*price)
			if err != nil {
				return err
			}
			prices[priceKey] = value
		}
		return nil
	})
}

func updateToolPriceDefaults(value string) error {
	var replacement map[string]json.RawMessage
	if err := common.UnmarshalJsonStr(value, &replacement); err != nil {
		return err
	}
	return mutateToolPrices(func(prices map[string]json.RawMessage) error {
		for key := range prices {
			if !strings.Contains(key, ":=") {
				delete(prices, key)
			}
		}
		for key, price := range replacement {
			if !strings.Contains(key, ":=") {
				prices[key] = price
			}
		}
		return nil
	})
}

func mutateToolPrices(mutate func(map[string]json.RawMessage) error) error {
	toolPricingMutationMu.Lock()
	defer toolPricingMutationMu.Unlock()
	key := operation_setting.ToolPriceOptionKey
	var committed string
	err := DB.Transaction(func(tx *gorm.DB) error {
		row := Option{Key: key, Value: "{}"}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := lockForUpdate(tx).Where(commonKeyCol+" = ?", key).Take(&row).Error; err != nil {
			return err
		}
		prices := make(map[string]json.RawMessage)
		if trimmed := strings.TrimSpace(row.Value); trimmed != "" && trimmed != "null" {
			if err := common.UnmarshalJsonStr(trimmed, &prices); err != nil {
				return fmt.Errorf("现有工具价格无法读取: %w", err)
			}
		}
		if err := mutate(prices); err != nil {
			return err
		}
		value, err := common.Marshal(prices)
		if err != nil {
			return err
		}
		committed = string(value)
		return tx.Model(&row).Update("value", committed).Error
	})
	if err != nil {
		return err
	}
	return updateOptionMap(key, committed)
}
