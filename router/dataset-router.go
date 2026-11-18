package router

import (
	datasetcontroller "github.com/QuantumNous/new-api/controller/dataset"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
)

// SetDatasetRouter reuses workspace management sessions without requiring
// Agent execution readiness or enabling model/worker features.
func SetDatasetRouter(api *gin.RouterGroup) {
	datasets := api.Group("/data/workspaces/:workspace_id/datasets")
	datasets.Use(middleware.AgentWorkspaceManagementAuth()...)
	datasets.GET("", datasetcontroller.Endpoint)
	datasets.POST("", datasetcontroller.Endpoint)
	datasets.GET("/:dataset_id", datasetcontroller.Endpoint)
	datasets.PATCH("/:dataset_id", datasetcontroller.Endpoint)
	datasets.DELETE("/:dataset_id", datasetcontroller.Endpoint)
	datasets.GET("/:dataset_id/versions", datasetcontroller.Endpoint)
	datasets.POST("/:dataset_id/versions", datasetcontroller.Endpoint)
	datasets.GET("/:dataset_id/versions/:version_id", datasetcontroller.Endpoint)
	datasets.GET("/:dataset_id/versions/:version_id/download", datasetcontroller.Endpoint)
}
