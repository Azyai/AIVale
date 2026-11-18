package router

import (
	"github.com/QuantumNous/new-api/controller/agentrun"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	repository "github.com/QuantumNous/new-api/repository/agentrun"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

func setAgentManagementRunRouter(platform *gin.RouterGroup) {
	runs := platform.Group("/workspaces/:workspace_id")
	runs.Use(middleware.AgentWorkspaceManagementAuth()...)
	query := agentrun.NewQueryHandlers(func(c *gin.Context) (application.RunQueryRepository, error) {
		identity, ok := middleware.GetAgentWorkspaceReadIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		return repository.NewSessionQueryRepository(model.DB, identity), nil
	})
	runs.GET("/runs", query.List)
	runs.GET("/runs/:run_id", query.Detail)
	runs.GET("/runs/:run_id/events", query.Events)
	control := agentrun.NewControlHandlers(func(c *gin.Context) (application.RunControlRepository, error) {
		identity, ok := middleware.GetAgentWorkspaceReadIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		return repository.NewSessionControlRepository(model.DB, identity), nil
	})
	runs.POST("/runs/:run_id/cancel", control.Cancel)
	admit := agentrun.NewAdmissionHandlers(func(c *gin.Context) (application.RunAdmissionRepository, error) {
		identity, ok := middleware.GetAgentWorkspaceReadIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		if c.GetBool("agent_instruction_generation") {
			return repository.NewInstructionAdmissionRepository(model.DB, identity, c.GetString("agent_instruction_model")), nil
		}
		return repository.NewSessionAdmissionRepository(model.DB, identity), nil
	})
	runs.POST("/agents/:agent_id/debug-runs", middleware.RequireAgentFeature(agent_setting.FeaturePlatform), admit.Debug)
	runs.POST("/agents/:agent_id/instruction-runs", middleware.RequireAgentFeature(agent_setting.FeaturePlatform), admit.Instructions)
	runs.POST("/agents/:agent_id/runs", middleware.RequireAgentFeature(agent_setting.FeaturePlatform), admit.Create)
}

// SetAgentRunRouter binds public endpoints before relay distribution. Public
// model credentials remain isolated from dashboard sessions and PATs.
func SetAgentRunRouter(router *gin.Engine) {
	create := router.Group("/v1/agents")
	create.Use(middleware.RouteTag("agent-run"))
	create.Use(middleware.GlobalAPIRateLimit())
	create.Use(middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	create.Use(middleware.AgentRunTokenAuth(false)...)
	admit := agentrun.NewAdmissionHandlers(func(c *gin.Context) (application.RunAdmissionRepository, error) {
		identity, ok := middleware.GetAgentModelTokenIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		return repository.NewTokenAdmissionRepository(model.DB, identity), nil
	})
	create.POST("/:agent_id/runs", admit.Create)
	read := router.Group("/v1/agent-runs")
	read.Use(middleware.RouteTag("agent-run"))
	read.Use(middleware.GlobalAPIRateLimit())
	read.Use(middleware.AgentRunTokenAuth(true)...)
	query := agentrun.NewQueryHandlers(func(c *gin.Context) (application.RunQueryRepository, error) {
		identity, ok := middleware.GetAgentModelTokenIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		return repository.NewTokenQueryRepository(model.DB, identity), nil
	})
	read.GET("/:run_id", query.Detail)
	read.GET("/:run_id/events", query.Events)
	control := agentrun.NewControlHandlers(func(c *gin.Context) (application.RunControlRepository, error) {
		identity, ok := middleware.GetAgentModelTokenIdentity(c)
		if !ok {
			return nil, agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		return repository.NewTokenControlRepository(model.DB, identity), nil
	})
	read.POST("/:run_id/cancel", control.Cancel)
}
