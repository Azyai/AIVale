package model

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
)

const ModelListPricesOption = "ModelListPrices"

// ModelListPrices are optional public list rates in USD per request, per image,
// or per million tokens. The billing configuration determines charges.
type ModelListPrices struct {
	Input      *float64             `json:"input,omitempty"`
	Output     *float64             `json:"output,omitempty"`
	Request    *float64             `json:"request,omitempty"`
	Image      *float64             `json:"image,omitempty"`
	TaskTiers  []TaskListPriceTier  `json:"task_tiers,omitempty"`
	TokenTiers []TokenListPriceTier `json:"token_tiers,omitempty"`
}

// Selector identifies the condition path of a displayed token tier. These
// USD-per-million reference rates are metadata and are never evaluated.
type TokenListPriceTier struct {
	Selector string             `json:"selector"`
	Prices   map[string]float64 `json:"prices"`
}

// Conditions identify a task pricing row independently of row order and labels.
// Prices use the corresponding usage field's display unit (USD per million for tokens).
type TaskListPriceTier struct {
	Plugin     string             `json:"plugin,omitempty"`
	Conditions map[string]string  `json:"conditions"`
	Prices     map[string]float64 `json:"prices"`
}

var modelListPrices atomic.Pointer[map[string]ModelListPrices]

func validateModelListPrices(value any) error {
	fields, ok := value.(map[string]any)
	if !ok {
		return errors.New("original prices must be a JSON object")
	}
	for key, value := range fields {
		if key == "token_tiers" {
			if err := validateTokenListPriceTiers(value); err != nil {
				return err
			}
			continue
		}
		if key == "task_tiers" {
			if err := validateTaskListPriceTiers(value); err != nil {
				return err
			}
			continue
		}
		if key != "input" && key != "output" && key != "request" && key != "image" {
			return fmt.Errorf("unsupported original price unit: %s", key)
		}
		if !validOriginalPrice(value) {
			return fmt.Errorf("original %s price must be a finite, non-negative number", key)
		}
	}
	return nil
}

func validOriginalPrice(value any) bool {
	price, ok := value.(float64)
	return ok && price >= 0 && !math.IsInf(price, 0)
}

func validateTokenListPriceTiers(value any) error {
	rows, ok := value.([]any)
	if !ok {
		return errors.New("token_tiers must be an array")
	}
	seen := make(map[string]bool, len(rows))
	for index, value := range rows {
		row, ok := value.(map[string]any)
		selector, hasSelector := row["selector"].(string)
		prices, hasPrices := row["prices"].(map[string]any)
		if !ok || len(row) != 2 || !hasSelector || !hasPrices || len(prices) == 0 {
			return fmt.Errorf("token_tiers[%d] requires a selector and a non-empty prices object", index)
		}
		if selector == "" || selector != strings.TrimSpace(selector) {
			return fmt.Errorf("token_tiers[%d] has an invalid selector", index)
		}
		if seen[selector] {
			return fmt.Errorf("token_tiers[%d] repeats a selector", index)
		}
		seen[selector] = true
		for field, price := range prices {
			switch field {
			case "p", "c", "cr", "cc", "cc1h", "img", "img_cr", "img_o", "ai", "ai_cr", "ao", "vi", "vi_cr", "vo":
				if !validOriginalPrice(price) {
					return fmt.Errorf("token_tiers[%d] requires a finite, non-negative %s price", index, field)
				}
			default:
				return fmt.Errorf("token_tiers[%d] has unknown token price field %q", index, field)
			}
		}
	}
	return nil
}

func validateTaskListPriceTiers(value any) error {
	rows, ok := value.([]any)
	if !ok {
		return errors.New("task_tiers must be an array")
	}
	seen := make(map[string]bool, len(rows))
	for index, value := range rows {
		row, ok := value.(map[string]any)
		if !ok {
			return fmt.Errorf("task_tiers[%d] must be an object", index)
		}
		for key := range row {
			if key != "plugin" && key != "conditions" && key != "prices" {
				return fmt.Errorf("task_tiers[%d] has unknown field %q", index, key)
			}
		}
		plugin := ""
		if value, exists := row["plugin"]; exists {
			plugin, ok = value.(string)
			if !ok || !jsplugin.ValidPluginKey(plugin) {
				return fmt.Errorf("task_tiers[%d] has an invalid plugin key", index)
			}
		}
		conditions, ok := row["conditions"].(map[string]any)
		if !ok || conditions == nil {
			return fmt.Errorf("task_tiers[%d].conditions must be an object", index)
		}
		for field, raw := range conditions {
			value, ok := raw.(string)
			if field == "" || field != strings.TrimSpace(field) || !ok || strings.TrimSpace(value) == "" {
				return fmt.Errorf("task_tiers[%d] has an invalid condition %q", index, field)
			}
		}
		prices, ok := row["prices"].(map[string]any)
		if !ok || len(prices) == 0 {
			return fmt.Errorf("task_tiers[%d].prices must contain at least one usage price", index)
		}
		for field, price := range prices {
			if field == "" || field != strings.TrimSpace(field) || !validOriginalPrice(price) {
				return fmt.Errorf("task_tiers[%d] requires a finite, non-negative price for usage field %q", index, field)
			}
		}
		// All values are strings now. JSON quotes them and sorts map keys, so
		// separators inside a condition value cannot create a false duplicate.
		encoded, err := common.Marshal(conditions)
		if err != nil {
			return err
		}
		key := plugin + ":" + string(encoded)
		if seen[key] {
			return fmt.Errorf("task_tiers[%d] repeats an original price row for the same plugin and conditions", index)
		}
		seen[key] = true
	}
	return nil
}

func updateModelListPrices(raw string) error {
	var prices map[string]ModelListPrices
	if err := common.UnmarshalJsonStr(raw, &prices); err != nil {
		return err
	}
	modelListPrices.Store(&prices)
	return nil
}
