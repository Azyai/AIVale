package model

import (
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// LockAgentLifecycleVersion selects only a release belonging to the already
// locked Agent. Revocation is returned for an explicit controlled-state check.
func LockAgentLifecycleVersion(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, versionID int64) (*AgentVersion, error) {
	if !agentDraftWriteScopeValid(tx, facts) || current == nil || current.ID <= 0 || versionID <= 0 ||
		current.TeamID != facts.TeamID || current.WorkspaceID != facts.Workspace.ID || current.NextVersion <= 0 || current.NextVersion > agentDefinitionMaxInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	var version AgentVersion
	err := lockForUpdate(tx.Session(&gorm.Session{Logger: logger.Discard})).
		Where("team_id = ? AND workspace_id = ? AND agent_id = ? AND id = ? AND "+agentWorkspaceExactColumn(tx, "version_kind")+" = ? AND published_at > 0 AND version_no < ?",
			facts.TeamID, facts.Workspace.ID, current.ID, versionID, AgentVersionKindRelease, current.NextVersion).
		Take(&version).Error
	if err != nil {
		return nil, err
	}
	if version.SchemaVersion != 1 || version.VersionNo <= 0 || version.VersionNo > agentDefinitionMaxInteger ||
		version.SourceDraftRevision <= 0 || version.SourceDraftRevision > agentDefinitionMaxInteger || version.CreatedBy <= 0 ||
		version.CreatedAt <= 0 || version.CreatedAt > agentDefinitionMaxInteger ||
		version.PublishedAt == nil || *version.PublishedAt <= 0 || *version.PublishedAt > agentDefinitionMaxInteger ||
		version.RevokedAt != nil && (*version.RevokedAt <= 0 || *version.RevokedAt > agentDefinitionMaxInteger) {
		return nil, ErrAgentDefinitionInvalid
	}
	if err := VerifyAgentVersionSnapshot(version.ConfigJSON, version.InputSchemaJSON, version.OutputSchemaJSON, version.ConfigHash); err != nil {
		return nil, err
	}
	return &version, nil
}

// ActivateLockedAgentVersion changes only the mutable publication pointer;
// neither the historical release nor the current draft is changed.
func ActivateLockedAgentVersion(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, version *AgentVersion, expectedRevision int64) (*AgentDefinition, error) {
	if !agentDraftWriteScopeValid(tx, facts) || version == nil || current == nil || version.ID <= 0 || version.AgentID != current.ID ||
		version.TeamID != facts.TeamID || version.WorkspaceID != facts.Workspace.ID ||
		version.VersionKind != AgentVersionKindRelease || version.RevokedAt != nil || version.PublishedAt == nil ||
		*version.PublishedAt <= 0 || version.VersionNo <= 0 || version.VersionNo >= current.NextVersion {
		return nil, ErrAgentDefinitionInvalid
	}
	result, err := replaceAgentDefinitionLifecycle(tx, facts, current, expectedRevision, map[string]any{"current_version_id": version.ID})
	if err != nil {
		return nil, err
	}
	id := version.ID
	result.CurrentVersionID = &id
	return result, nil
}

// SetLockedAgentDefinitionStatus keeps snapshots, draft and current pointer.
func SetLockedAgentDefinitionStatus(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, expectedRevision int64, status string) (*AgentDefinition, error) {
	if status != AgentDefinitionStatusActive && status != AgentDefinitionStatusDisabled {
		return nil, ErrAgentDefinitionInvalid
	}
	result, err := replaceAgentDefinitionLifecycle(tx, facts, current, expectedRevision, map[string]any{"status": status})
	if err != nil {
		return nil, err
	}
	result.Status = status
	return result, nil
}

// AgentDefinitionArchiveDependenciesAvailable checks only this Agent's live
// executions. Callers hold the workspace and Agent locks through archival, as
// admission, workflow scheduling and worker transitions also lock the workspace.
// Terminal history and unused published workflow references remain intact.
func AgentDefinitionArchiveDependenciesAvailable(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition) (bool, error) {
	if !agentDraftWriteScopeValid(tx, facts) || current == nil || current.ID <= 0 ||
		current.TeamID != facts.TeamID || current.WorkspaceID != facts.Workspace.ID {
		return false, ErrAgentDefinitionInvalid
	}
	tables, err := tx.Migrator().GetTables()
	if err != nil {
		return false, err
	}
	var runs, workflows bool
	for _, table := range tables {
		switch strings.ToLower(table) {
		case "ag_runs":
			runs = true
		case "ag_workflow_runs":
			workflows = true
		case "ag_schedules", "ag_schedule_fires":
			// Scheduled triggers still need their own stopping protocol.
			return false, nil
		}
	}
	tx = tx.Session(&gorm.Session{Logger: logger.Discard})
	terminal := []string{AgentRunStatusSucceeded, AgentRunStatusFailed, AgentRunStatusCancelled, AgentRunStatusTimedOut}
	if runs {
		var live []AgentRun
		// A locking read sees admissions committed while we waited for the
		// workspace lock, including under MySQL REPEATABLE READ. Unknown states
		// fail closed; expiry, cancellation requests and slot counts are not
		// proof of a terminal execution.
		err := lockForUpdate(tx).Select("id").Where("team_id = ? AND workspace_id = ? AND agent_id = ?", facts.TeamID, facts.Workspace.ID, current.ID).
			Where("status IS NULL OR "+agentWorkspaceExactColumn(tx, "status")+" NOT IN ?", terminal).Limit(1).Find(&live).Error
		if err != nil {
			return false, err
		}
		if len(live) != 0 {
			return false, agenttypes.NewError(agenttypes.ResourceInUse, nil)
		}
	}
	if workflows {
		// A pending/ready workflow node may not have an ag_runs row yet.
		// Inspect the frozen graph, not the editable workflow or current release.
		for after := int64(0); ; {
			var roots []AgentWorkflowRun
			err := lockForUpdate(tx).Select("id", "workflow_id", "version_id", "state_json").
				Where("team_id = ? AND workspace_id = ? AND id > ?", facts.TeamID, facts.Workspace.ID, after).
				Where("status IS NULL OR "+agentWorkspaceExactColumn(tx, "status")+" NOT IN ?", terminal).
				Order("id").Limit(32).Find(&roots).Error
			if err != nil {
				return false, err
			}
			for _, root := range roots {
				var version AgentWorkflowVersion
				if err := lockForUpdate(tx).Select("graph_json").Where("team_id = ? AND workspace_id = ? AND workflow_id = ? AND id = ?",
					facts.TeamID, facts.Workspace.ID, root.WorkflowID, root.VersionID).Take(&version).Error; err != nil {
					return false, err
				}
				var graph agenttypes.WorkflowGraph
				if err := common.UnmarshalJsonStr(version.GraphJSON, &graph); err != nil {
					return false, err
				}
				if graph.SchemaVersion != 1 || len(graph.Nodes) == 0 {
					return false, ErrAgentRunInvalid
				}
				states, err := root.States()
				if err != nil {
					return false, err
				}
				for _, node := range graph.Nodes {
					if node.AgentID != strconv.FormatInt(current.ID, 10) {
						continue
					}
					switch states[node.ID].Status {
					case "succeeded", "failed", "cancelled", "timed_out", "skipped":
					default:
						return false, agenttypes.NewError(agenttypes.ResourceInUse, nil)
					}
				}
				after = root.ID
			}
			if len(roots) < 32 {
				break
			}
		}
	}
	return true, nil
}

// ArchiveLockedAgentDefinition retains historical configuration and references.
// The application first checks AgentDefinitionArchiveDependenciesAvailable in
// this same workspace transaction. Archival never cancels or deletes executions.
func ArchiveLockedAgentDefinition(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, expectedRevision int64) (*AgentDefinition, error) {
	if current == nil {
		return nil, ErrAgentDefinitionInvalid
	}
	archivedAt := max(time.Now().UnixMilli(), current.UpdatedAt)
	if archivedAt <= 0 || archivedAt > agentDefinitionMaxInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	result, err := replaceAgentDefinitionLifecycle(tx, facts, current, expectedRevision, map[string]any{"status": AgentDefinitionStatusArchived, "archived_at": archivedAt})
	if err != nil {
		return nil, err
	}
	result.Status, result.ArchivedAt = AgentDefinitionStatusArchived, &archivedAt
	return result, nil
}

func replaceAgentDefinitionLifecycle(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, current *AgentDefinition, expectedRevision int64, changes map[string]any) (*AgentDefinition, error) {
	if !agentDraftWriteScopeValid(tx, facts) || current == nil || current.ID <= 0 ||
		current.TeamID != facts.TeamID || current.WorkspaceID != facts.Workspace.ID ||
		current.ArchivedAt != nil || (current.Status != AgentDefinitionStatusActive && current.Status != AgentDefinitionStatusDisabled) ||
		expectedRevision <= 0 || expectedRevision >= agentDefinitionMaxInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	if current.Revision != expectedRevision {
		return nil, ErrAgentDefinitionRevision
	}
	updatedAt := max(time.Now().UnixMilli(), current.UpdatedAt)
	if updatedAt <= 0 || updatedAt > agentDefinitionMaxInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	changes["revision"], changes["updated_at"], changes["updated_by"] = expectedRevision+1, updatedAt, facts.UserID
	updated := tx.Session(&gorm.Session{SkipHooks: true, Logger: logger.Discard}).Model(&AgentDefinition{}).
		Where("team_id = ? AND workspace_id = ? AND id = ? AND revision = ? AND archived_at IS NULL AND "+agentWorkspaceExactColumn(tx, "status")+" = ?",
			facts.TeamID, facts.Workspace.ID, current.ID, expectedRevision, current.Status).Updates(changes)
	if updated.Error != nil {
		return nil, updated.Error
	}
	if updated.RowsAffected != 1 {
		return nil, ErrAgentDefinitionRevision
	}
	result := *current
	result.Revision, result.UpdatedAt, result.UpdatedBy = expectedRevision+1, updatedAt, &facts.UserID
	return &result, nil
}
