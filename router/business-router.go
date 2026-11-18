package router

import (
	"net/http"

	businesscontroller "github.com/QuantumNous/new-api/controller/business"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	businessrepo "github.com/QuantumNous/new-api/repository/business"
	"github.com/QuantumNous/new-api/service/business"
	app "github.com/QuantumNous/new-api/service/business/application"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

// SetBusinessRouter registers workspace collaboration without changing Run or billing routes.
func SetBusinessRouter(apiRouter *gin.RouterGroup) {
	businessRouter := apiRouter.Group("/business")
	businessRouter.GET("/capabilities", func(c *gin.Context) {
		agentapi.WriteSuccess(c, http.StatusOK, "OK", gin.H{"enabled": business.Enabled() && agent_setting.Snapshot().Enabled})
	})
	businessRouter.Use(middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	businessRouter.Use(func(c *gin.Context) {
		if !business.Enabled() {
			agentapi.WriteError(c, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil))
			return
		}
		c.Next()
	})
	businessRouter.Use(middleware.AgentWorkspaceManagementAuth()...)
	handler := businesscontroller.New(func(identity model.AuthSessionIdentity) *app.Service {
		return app.New(businessrepo.New(model.DB, identity))
	})
	tasks := businessRouter.Group("/workspaces/:workspace_id/tasks")
	tasks.GET("", handler.Endpoint)
	tasks.POST("", handler.Endpoint)
	tasks.GET("/:task_id", handler.Endpoint)
	tasks.PATCH("/:task_id", handler.Endpoint)
	tasks.POST("/:task_id/:operation", handler.Endpoint)
}
