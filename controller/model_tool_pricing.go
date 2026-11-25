package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func GetModelToolPricing(c *gin.Context) {
	name := c.Query("model")
	if err := model.ValidateToolPricingModelName(name); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, operation_setting.ModelToolPrices(name))
}

func UpdateModelToolPricing(c *gin.Context) {
	var request struct {
		ModelName string              `json:"model_name"`
		Prices    map[string]*float64 `json:"prices"`
	}
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.UpdateModelToolPrices(request.ModelName, request.Prices); err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "model.tool_pricing.update", map[string]any{"model": request.ModelName, "price_count": len(request.Prices)})
	common.ApiSuccess(c, operation_setting.ModelToolPrices(request.ModelName))
}
