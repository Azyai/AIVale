package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

type jingxiDemoCatalogItem struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	Category    string   `json:"category"`
	Description string   `json:"description"`
	Details     []string `json:"details"`
	Status      string   `json:"status"`
}

func GetJingxiDemoCatalog(c *gin.Context) {
	module := c.Param("module")
	switch module {
	case "algorithm", "compute", "token":
	default:
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "未找到演示模块"})
		return
	}
	entries, err := model.GetJingxiDemoCatalog(c.Request.Context(), module)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"success": false, "message": "演示资源暂不可用"})
		return
	}
	items := make([]jingxiDemoCatalogItem, 0, len(entries))
	for _, entry := range entries {
		items = append(items, jingxiDemoCatalogItem{
			ID: entry.ID, Title: entry.Title, Category: entry.Category,
			Description: entry.Description, Details: entry.Details, Status: entry.Status,
		})
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": items})
}
