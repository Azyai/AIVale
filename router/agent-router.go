package router

import (
	"context"

	"github.com/QuantumNous/new-api/controller"
	credentialcontroller "github.com/QuantumNous/new-api/controller/agentcredential"
	agentdefinitioncontroller "github.com/QuantumNous/new-api/controller/agentdefinition"
	mcpcontroller "github.com/QuantumNous/new-api/controller/agentmcp"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/types"
	credentialrepo "github.com/QuantumNous/new-api/repository/agentcredential"
	agentdefinitionrepo "github.com/QuantumNous/new-api/repository/agentdefinition"
	mcprepo "github.com/QuantumNous/new-api/repository/agentmcp"
	"github.com/QuantumNous/new-api/service/agent"
	credentialapp "github.com/QuantumNous/new-api/service/agentcredential/application"
	credentialvault "github.com/QuantumNous/new-api/service/agentcredential/vault"
	"github.com/QuantumNous/new-api/service/agentdefinition/application"
	mcpapp "github.com/QuantumNous/new-api/service/agentmcp/application"
	mcpconnector "github.com/QuantumNous/new-api/service/agentmcp/connector"
	"github.com/QuantumNous/new-api/setting/agent_setting"
	"github.com/gin-gonic/gin"
)

// SetAgentRouter registers the public probe and gated, session-only workspace
// management operations inside the existing API middleware chain.
func SetAgentRouter(apiRouter *gin.RouterGroup) {
	agentRouter := apiRouter.Group("/agent-platform")
	agentRouter.GET("/capabilities", controller.GetAgentPlatformCapabilities)
	agentRouter.GET("/resources/public", controller.ListPublicAgentResources)
	agentRouter.GET("/resources/public/:resource_id", controller.GetPublicAgentResource)
	setAgentManagementRunRouter(agentRouter)
	personal := agentRouter.Group("/personal-workspace")
	personal.Use(middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	personal.Use(middleware.AgentWorkspaceManagementAuth()...)
	personal.GET("", controller.GetAgentPersonalWorkspace)
	personal.PUT("", controller.PutAgentPersonalWorkspace)
	catalog := agentRouter.Group("", middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	catalog.Use(middleware.AgentWorkspaceManagementAuth()...)
	catalog.GET("/workspace-directory", controller.AgentStudioCatalog)
	catalog.GET("/workflow-catalog", controller.AgentStudioCatalog)
	resources := agentRouter.Group("/resources", middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	resources.Use(middleware.AgentWorkspaceManagementAuth()...)
	resources.POST("/preview", controller.PreviewAgentResource)
	resources.GET("", controller.ListAgentResources)
	resources.GET("/:resource_id", controller.GetAgentResource)
	resources.POST("", controller.WriteAgentResource)
	resources.PATCH("/:resource_id", controller.WriteAgentResource)
	resources.DELETE("/:resource_id", controller.WriteAgentResource)

	workspaces := agentRouter.Group("/workspaces")
	workspaces.Use(middleware.RequireAgentFeature(agent_setting.FeaturePlatform))
	workspaces.Use(middleware.AgentWorkspaceRejectedAudit())
	workspaces.Use(middleware.AgentWorkspaceManagementAuth()...)
	workspaces.GET("", controller.ListAgentWorkspaces)
	workspaces.GET("/create-eligibility", controller.GetAgentWorkspaceCreateEligibility)
	workspaces.GET("/:workspace_id", controller.GetAgentWorkspace)
	workspaces.GET("/:workspace_id/member-candidates", controller.SearchAgentWorkspaceMembers)
	workspaces.GET("/:workspace_id/funding-keys", controller.ListAgentFundingKeys)
	knowledge := workspaces.Group("/:workspace_id/knowledge-bases")
	knowledge.GET("", controller.AgentKnowledgeEndpoint)
	knowledge.POST("", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/preview-retrieval", controller.AgentKnowledgeEndpoint)
	knowledge.GET("/:knowledge_base_id", controller.AgentKnowledgeEndpoint)
	knowledge.PATCH("/:knowledge_base_id", controller.AgentKnowledgeEndpoint)
	knowledge.DELETE("/:knowledge_base_id", controller.AgentKnowledgeEndpoint)
	knowledge.GET("/:knowledge_base_id/documents", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/:knowledge_base_id/documents", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/:knowledge_base_id/documents/preview", controller.AgentKnowledgeEndpoint)
	knowledge.GET("/:knowledge_base_id/documents/:document_id", controller.AgentKnowledgeEndpoint)
	knowledge.DELETE("/:knowledge_base_id/documents/:document_id", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/:knowledge_base_id/documents/:document_id/reprocess", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/:knowledge_base_id/documents/:document_id/derive", controller.AgentKnowledgeDerive)
	knowledge.POST("/:knowledge_base_id/search", controller.AgentKnowledgeEndpoint)
	knowledge.POST("/:knowledge_base_id/chat/completions", middleware.SystemPerformanceCheck(), middleware.BodyStorageCleanup(), controller.AuthorizeKnowledgeChat, middleware.AccountWalletRelay(), middleware.Distribute(), func(c *gin.Context) {
		controller.Relay(c, types.RelayFormatOpenAI)
	})
	workspaces.GET("/:workspace_id/workflows", controller.AgentWorkflowEndpoint)
	workspaces.POST("/:workspace_id/workflows", controller.AgentWorkflowEndpoint)
	workspaces.GET("/:workspace_id/workflows/:workflow_id", controller.AgentWorkflowEndpoint)
	workspaces.PUT("/:workspace_id/workflows/:workflow_id", controller.AgentWorkflowEndpoint)
	workspaces.POST("/:workspace_id/workflows/:workflow_id/:operation", controller.AgentWorkflowEndpoint)
	workspaces.GET("/:workspace_id/workflow-runs", controller.AgentWorkflowEndpoint)
	workspaces.GET("/:workspace_id/workflow-runs/:workflow_run_id", controller.AgentWorkflowEndpoint)
	workspaces.POST("/:workspace_id/workflow-runs/:workflow_run_id/:operation", controller.AgentWorkflowEndpoint)
	mcp := mcpcontroller.New(func(identity model.AuthSessionIdentity) *mcpapp.Service {
		return mcpapp.New(mcprepo.New(model.DB, identity), mcpconnector.Current(), credentialapp.New(credentialrepo.New(model.DB, identity), credentialvault.Current()), func() bool { return agent_setting.Snapshot().MCPEnabled })
	})
	connections := workspaces.Group("/:workspace_id/mcp-connections", middleware.RequireAgentFeature(agent_setting.FeatureMCP))
	connections.GET("", mcp.List)
	connections.POST("", mcp.Create)
	connections.GET("/:connection_id", mcp.Detail)
	connections.PATCH("/:connection_id", mcp.Update)
	connections.POST("/:connection_id/test", mcp.Test)
	connections.POST("/:connection_id/discover", mcp.Discover)
	connections.GET("/:connection_id/tools", mcp.Tools)
	connections.GET("/:connection_id/tools/:tool_id", mcp.ToolDetail)
	connections.POST("/:connection_id/disable", mcp.Disable)
	connections.POST("/:connection_id/enable", mcp.Enable)
	connections.PATCH("/:connection_id/tools/:tool_id/policy", mcp.ToolPolicy)
	connections.POST("/:connection_id/tools/:tool_id/calls", mcp.Call)
	connections.GET("/:connection_id/calls", mcp.Calls)
	connections.GET("/:connection_id/calls/:call_id", mcp.CallDetail)
	credentials := credentialcontroller.New(func(identity model.AuthSessionIdentity) *credentialapp.Service {
		return credentialapp.New(credentialrepo.New(model.DB, identity), credentialvault.Current())
	})
	workspaces.GET("/:workspace_id/credentials", credentials.List)
	workspaces.POST("/:workspace_id/credentials", credentials.Create)
	workspaces.PATCH("/:workspace_id/credentials/:credential_id", credentials.Update)
	workspaces.POST("/:workspace_id/credentials/:credential_id/rotate", credentials.Rotate)
	workspaces.POST("/:workspace_id/credentials/:credential_id/revoke", credentials.Revoke)
	definitionReads := agentdefinitioncontroller.NewReadHandlers(func(identity model.AuthSessionIdentity) (application.DefinitionReader, application.DefinitionReadAuthorizer) {
		db := model.DB
		authorize := func(ctx context.Context, workspaceID int64) (application.DefinitionReadAccess, error) {
			access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentRead)
			if err != nil {
				return application.DefinitionReadAccess{}, err
			}
			return application.DefinitionReadAccess{TeamID: access.Scope.TeamID, Personal: access.Scope.TeamID == 0}, nil
		}
		return agentdefinitionrepo.New(db, identity), authorize
	})
	workspaces.GET("/:workspace_id/agents", definitionReads.List)
	workspaces.GET("/:workspace_id/agents/:agent_id", definitionReads.Detail)
	drafts := agentdefinitioncontroller.NewDraftHandlers(func(identity model.AuthSessionIdentity) application.DraftRepository {
		return agentdefinitionrepo.NewDraftRepository(model.DB, identity)
	})
	workspaces.POST("/:workspace_id/agents", drafts.Create)
	workspaces.GET("/:workspace_id/agents/:agent_id/draft", drafts.Get)
	workspaces.PUT("/:workspace_id/agents/:agent_id/draft", drafts.Update)
	publishing := agentdefinitioncontroller.NewPublishHandlers(func(identity model.AuthSessionIdentity) application.PublishRepository {
		return agentdefinitionrepo.NewPublishRepository(model.DB, identity)
	})
	workspaces.POST("/:workspace_id/agents/:agent_id/publish", publishing.Publish)
	versions := agentdefinitioncontroller.NewVersionReadHandlers(func(identity model.AuthSessionIdentity) (application.VersionReader, application.VersionReadAuthorizer) {
		db := model.DB
		authorize := func(ctx context.Context, workspaceID int64, content bool) (application.DefinitionReadAccess, error) {
			action := agent.AgentRead
			if content {
				action = agent.AgentWrite
			}
			access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, action)
			if err != nil {
				return application.DefinitionReadAccess{}, err
			}
			return application.DefinitionReadAccess{TeamID: access.Scope.TeamID, Personal: access.Scope.TeamID == 0}, nil
		}
		return agentdefinitionrepo.NewVersionRepository(db, identity), authorize
	})
	workspaces.GET("/:workspace_id/agents/:agent_id/versions", versions.List)
	workspaces.GET("/:workspace_id/agents/:agent_id/versions/:version_id", versions.Detail)
	lifecycle := agentdefinitioncontroller.NewLifecycleHandlers(func(identity model.AuthSessionIdentity) application.LifecycleRepository {
		return agentdefinitionrepo.NewLifecycleRepository(model.DB, identity)
	})
	workspaces.POST("/:workspace_id/agents/:agent_id/restore-draft", lifecycle.Restore)
	workspaces.POST("/:workspace_id/agents/:agent_id/activate-version", lifecycle.Activate)
	workspaces.PATCH("/:workspace_id/agents/:agent_id/status", lifecycle.SetStatus)
	workspaces.POST("/:workspace_id/agents/:agent_id/archive", lifecycle.Archive)
	editor := agentdefinitioncontroller.NewEditorHandlers(func(identity model.AuthSessionIdentity) application.EditorRepository {
		return agentdefinitionrepo.NewEditorRepository(model.DB, identity)
	})
	workspaces.POST("/:workspace_id/agents/:agent_id/validate", editor.Validate)
	workspaces.GET("/:workspace_id/model-options", editor.ModelOptions)
	workspaces.POST("", controller.CreateAgentWorkspace)
	workspaces.PATCH("/:workspace_id", controller.UpdateAgentWorkspace)
	workspaces.POST("/:workspace_id/archive", controller.ArchiveAgentWorkspace)
	workspaces.GET("/:workspace_id/members", controller.ListAgentWorkspaceMembers)
	workspaces.PUT("/:workspace_id/members/:user_id", controller.PutAgentWorkspaceMember)
	workspaces.DELETE("/:workspace_id/members/:user_id", controller.DeleteAgentWorkspaceMember)
	workspaces.GET("/:workspace_id/token-grants", controller.ListAgentWorkspaceTokenGrants)
	workspaces.GET("/:workspace_id/token-grants/permissions", controller.GetAgentWorkspaceTokenGrantPermissions)
	workspaces.POST("/:workspace_id/token-grants", controller.CreateAgentWorkspaceTokenGrant)
	workspaces.POST("/:workspace_id/token-grants/:grant_id/renew", controller.RenewAgentWorkspaceTokenGrant)
	workspaces.DELETE("/:workspace_id/token-grants/:grant_id", controller.RevokeAgentWorkspaceTokenGrant)
}
