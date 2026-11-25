package model

import (
	"errors"
	"fmt"
	"math"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
)

const ModelListPricesOption = "ModelListPrices"

// ModelListPrices are optional public list rates in USD per request, per image,
// or per million tokens. The billing configuration determines charges.
type ModelListPrices struct {
	Input   *float64 `json:"input,omitempty"`
	Output  *float64 `json:"output,omitempty"`
	Request *float64 `json:"request,omitempty"`
	Image   *float64 `json:"image,omitempty"`
}

var modelListPrices atomic.Pointer[map[string]ModelListPrices]

func validateModelListPrices(value any) error {
	fields, ok := value.(map[string]any)
	if !ok {
		return errors.New("original prices must be a JSON object")
	}
	for key, value := range fields {
		if key != "input" && key != "output" && key != "request" && key != "image" {
			return fmt.Errorf("unsupported original price unit: %s", key)
		}
		price, ok := value.(float64)
		if !ok || price < 0 || math.IsNaN(price) || math.IsInf(price, 0) {
			return fmt.Errorf("original %s price must be a finite, non-negative number", key)
		}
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
