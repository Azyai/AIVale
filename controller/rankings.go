package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

func GetRankings(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	result, err := service.GetRankingsSnapshot(c.DefaultQuery("period", "week"), siteID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    result,
	})
}

func GetRankingRegions(c *gin.Context) {
	siteID, ok := siteRequestID(c)
	if !ok {
		return
	}
	result, err := service.GetRegionsSnapshot(c.DefaultQuery("period", "week"), c.Query("province"), siteID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    result,
	})
}
