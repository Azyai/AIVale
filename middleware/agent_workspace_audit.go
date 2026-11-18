package middleware

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/gin-gonic/gin"
)

// AgentWorkspaceRejectedAudit records only failed workspace and resource writes. It runs
// before authentication so anonymous rejections are visible, and does not read
// or retain request/response bodies. Successful changes use the atomic outbox.
func AgentWorkspaceRejectedAudit() gin.HandlerFunc {
	return func(c *gin.Context) {
		var action, method, route string
		switch c.Request.Method + " " + c.FullPath() {
		case "POST /api/agent-platform/workspaces":
			action, method, route = "workspace.create.rejected", http.MethodPost, "/api/agent-platform/workspaces"
		case "PATCH /api/agent-platform/workspaces/:workspace_id":
			action, method, route = "workspace.update.rejected", http.MethodPatch, "/api/agent-platform/workspaces/:workspace_id"
		case "POST /api/agent-platform/workspaces/:workspace_id/archive":
			action, method, route = "workspace.archive.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/archive"
		case "PUT /api/agent-platform/workspaces/:workspace_id/members/:user_id":
			action, method, route = "workspace.member.put.rejected", http.MethodPut, "/api/agent-platform/workspaces/:workspace_id/members/:user_id"
		case "DELETE /api/agent-platform/workspaces/:workspace_id/members/:user_id":
			action, method, route = "workspace.member.remove.rejected", http.MethodDelete, "/api/agent-platform/workspaces/:workspace_id/members/:user_id"
		case "POST /api/agent-platform/workspaces/:workspace_id/token-grants":
			action, method, route = "token_grant.create.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/token-grants"
		case "DELETE /api/agent-platform/workspaces/:workspace_id/token-grants/:grant_id":
			action, method, route = "token_grant.revoke.rejected", http.MethodDelete, "/api/agent-platform/workspaces/:workspace_id/token-grants/:grant_id"
		case "POST /api/agent-platform/workspaces/:workspace_id/token-grants/:grant_id/renew":
			action, method, route = "token_grant.renew.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/token-grants/:grant_id/renew"
		case "POST /api/agent-platform/workspaces/:workspace_id/agents":
			action, method, route = "agent.create.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/agents"
		case "POST /api/agent-platform/workspaces/:workspace_id/credentials":
			action, method, route = "credential.create.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/credentials"
		case "POST /api/agent-platform/workspaces/:workspace_id/mcp-connections":
			action, method, route = "mcp.create.rejected", http.MethodPost, c.FullPath()
		case "PATCH /api/agent-platform/workspaces/:workspace_id/mcp-connections/:connection_id":
			action, method, route = "mcp.update.rejected", http.MethodPatch, c.FullPath()
		case "POST /api/agent-platform/workspaces/:workspace_id/mcp-connections/:connection_id/test":
			action, method, route = "mcp.test.rejected", http.MethodPost, c.FullPath()
		case "POST /api/agent-platform/workspaces/:workspace_id/mcp-connections/:connection_id/discover":
			action, method, route = "mcp.discover.rejected", http.MethodPost, c.FullPath()
		case "POST /api/agent-platform/workspaces/:workspace_id/mcp-connections/:connection_id/disable":
			action, method, route = "mcp.disable.rejected", http.MethodPost, c.FullPath()
		case "PATCH /api/agent-platform/workspaces/:workspace_id/credentials/:credential_id":
			action, method, route = "credential.update.rejected", http.MethodPatch, "/api/agent-platform/workspaces/:workspace_id/credentials/:credential_id"
		case "POST /api/agent-platform/workspaces/:workspace_id/credentials/:credential_id/rotate":
			action, method, route = "credential.rotate.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/credentials/:credential_id/rotate"
		case "POST /api/agent-platform/workspaces/:workspace_id/credentials/:credential_id/revoke":
			action, method, route = "credential.revoke.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/credentials/:credential_id/revoke"
		case "PUT /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/draft":
			action, method, route = "agent.draft.update.rejected", http.MethodPut, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/draft"
		case "POST /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/publish":
			action, method, route = "agent.publish.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/publish"
		case "POST /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/restore-draft":
			action, method, route = "agent.restore_draft.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/restore-draft"
		case "POST /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/activate-version":
			action, method, route = "agent.activate_version.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/activate-version"
		case "PATCH /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/status":
			action, method, route = "agent.status.update.rejected", http.MethodPatch, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/status"
		case "POST /api/agent-platform/workspaces/:workspace_id/agents/:agent_id/archive":
			action, method, route = "agent.archive.rejected", http.MethodPost, "/api/agent-platform/workspaces/:workspace_id/agents/:agent_id/archive"
		default:
			c.Next()
			return
		}
		c.Next()
		status := c.Writer.Status()
		if status < http.StatusBadRequest {
			return
		}
		params := model.AuditFields{"http_status": status}
		if workspaceID, err := agentapi.ParseID(c.Param("workspace_id")); err == nil {
			params["attempted_workspace_id"] = strconv.FormatInt(workspaceID, 10)
		}
		if userID, err := agentapi.ParseID(c.Param("user_id")); err == nil {
			params["attempted_user_id"] = strconv.FormatInt(userID, 10)
		}
		if grantID, err := agentapi.ParseID(c.Param("grant_id")); err == nil {
			params["attempted_grant_id"] = strconv.FormatInt(grantID, 10)
		}
		if agentID, err := agentapi.ParseID(c.Param("agent_id")); err == nil {
			params["attempted_agent_id"] = strconv.FormatInt(agentID, 10)
		}
		if credentialID, err := agentapi.ParseID(c.Param("credential_id")); err == nil {
			params["attempted_credential_id"] = strconv.FormatInt(credentialID, 10)
		}
		if connectionID, err := agentapi.ParseID(c.Param("connection_id")); err == nil {
			params["attempted_connection_id"] = strconv.FormatInt(connectionID, 10)
		}
		entry := model.AuditLog{
			AuthMethod: "unknown", Category: model.AuditCategorySecurity,
			Action: action, Content: action, Method: method, Route: route,
			Status: status, Success: false, RequestId: agentapi.RequestID(c),
			Other: model.AuditOther{Op: &model.AuditOperation{Action: action, Params: params}},
		}
		identity, authenticated := GetAuthIdentity(c)
		verified, session := GetAgentWorkspaceReadIdentity(c)
		if authenticated && session && identity == verified && identity.UserID > 0 {
			entry.UserId = identity.UserID
			entry.AuthMethod = "session"
			if username := c.GetString("username"); username != "" {
				entry.Username = username
			}
			if role := c.GetInt("role"); common.IsValidateRole(role) {
				entry.ActorRole = role
			}
		}
		// The dedicated entry point cannot copy IP, User-Agent or headers, and
		// this short independent context survives cancellation of the request.
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		model.RecordAuditLogWithContext(ctx, entry)
	}
}
