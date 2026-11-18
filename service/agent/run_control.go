package agent

import (
	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// AuthorizeLockedRunCancellation intersects current locked workspace facts
// with immutable Run ownership. Read visibility alone never grants cancellation.
func AuthorizeLockedRunCancellation(facts *model.AgentWorkspaceWriteFacts, run *model.AgentRun) error {
	if facts.PersonalOwner() && run != nil && run.TeamID == 0 && run.WorkspaceID == facts.Workspace.ID && run.CreatedBy == facts.UserID {
		if facts.Workspace.ArchivedAt != nil || facts.Workspace.Status != model.AgentWorkspaceStatusActive && facts.Workspace.Status != model.AgentWorkspaceStatusSuspended {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		return nil
	}
	if facts == nil || run == nil || facts.UserID <= 0 || facts.TeamID <= 0 || facts.Workspace == nil ||
		facts.TeamOwnerUserID <= 0 || facts.Workspace.TeamID != facts.TeamID || run.TeamID != facts.TeamID || run.WorkspaceID != facts.Workspace.ID ||
		facts.Workspace.ArchivedAt != nil || facts.Workspace.Status != model.AgentWorkspaceStatusActive && facts.Workspace.Status != model.AgentWorkspaceStatusSuspended {
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	role := ""
	if facts.UserID == facts.TeamOwnerUserID {
		if facts.TeamMemberRole == model.TeamRoleOwner {
			role = model.AgentWorkspaceRoleAdmin
		}
	} else if facts.TeamMemberRole == model.TeamRoleMember && facts.Member != nil && facts.Member.Status == model.AgentWorkspaceMemberStatusActive {
		role = facts.Member.Role
	}
	if WorkspacePermissionForRole(role, WorkspaceRead).Scope == WorkspaceScopeNone {
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	permission := WorkspacePermissionForRole(role, RunCancel)
	if permission.Scope != WorkspaceScopeWorkspace && (permission.Scope != WorkspaceScopeOwn || run.CreatedBy != facts.UserID) {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	return nil
}
