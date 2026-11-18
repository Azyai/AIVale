package model

import (
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// Workflow resources share the same owner-scoped Workspace as their Agents.
type AgentWorkflow struct {
	CreationHash       string `gorm:"size:64;not null;uniqueIndex:ux_ag_workflow_creation" json:"-"`
	CreationIntent     string `gorm:"size:64;not null" json:"-"`
	ID                 int64  `gorm:"primaryKey" json:"-"`
	WorkspaceID        int64  `gorm:"not null;index:ix_ag_workflow_workspace" json:"-"`
	TeamID             int64  `gorm:"not null" json:"-"`
	CreatedBy          int64  `gorm:"not null" json:"-"`
	Name               string `gorm:"size:256;not null" json:"-"`
	Description        string `gorm:"type:text;not null" json:"-"`
	GraphJSON          string `gorm:"type:text;not null" json:"-"`
	Revision           int64  `gorm:"not null" json:"-"`
	PublishedVersionID *int64 `json:"-"`
	CreatedAt          int64  `gorm:"autoCreateTime:false" json:"-"`
	UpdatedAt          int64  `gorm:"autoUpdateTime:false" json:"-"`
}

func (AgentWorkflow) TableName() string { return "ag_workflows" }

type AgentWorkflowVersion struct {
	ID             int64  `gorm:"primaryKey" json:"-"`
	WorkflowID     int64  `gorm:"not null;uniqueIndex:ux_ag_workflow_version,priority:1" json:"-"`
	SourceRevision int64  `gorm:"not null;uniqueIndex:ux_ag_workflow_version,priority:2" json:"-"`
	WorkspaceID    int64  `gorm:"not null" json:"-"`
	TeamID         int64  `gorm:"not null" json:"-"`
	GraphJSON      string `gorm:"type:text;not null" json:"-"`
	BudgetQuota    int64  `gorm:"not null" json:"-"`
	CreatedBy      int64  `gorm:"not null" json:"-"`
	CreatedAt      int64  `gorm:"autoCreateTime:false" json:"-"`
}

func (AgentWorkflowVersion) TableName() string { return "ag_workflow_versions" }

// AppendWorkflowAgentVersion freezes a node's model and Skill instructions as a
// separate release. The reusable Agent's draft and current release stay intact.
// Callers hold live publish facts and validate the full replacement configuration.
func AppendWorkflowAgentVersion(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, source AgentVersion, configJSON string, workflowID, revision int64, nodeID string) (*AgentVersion, error) {
	current, err := LockAgentPublishDefinition(tx, facts, source.AgentID)
	if err != nil {
		return nil, err
	}
	if source.WorkspaceID != facts.Workspace.ID || source.TeamID != facts.TeamID || source.VersionKind != AgentVersionKindRelease || source.RevokedAt != nil || current.Status != AgentDefinitionStatusActive || current.NextVersion < 1 || current.NextVersion >= agentDefinitionMaxInteger {
		return nil, ErrAgentDefinitionInvalid
	}
	version := &AgentVersion{TeamID: facts.TeamID, WorkspaceID: facts.Workspace.ID, AgentID: source.AgentID, CreatedBy: facts.UserID, VersionNo: current.NextVersion, VersionKind: AgentVersionKindRelease, SourceDraftRevision: source.SourceDraftRevision, SchemaVersion: 1, ConfigJSON: configJSON, InputSchemaJSON: source.InputSchemaJSON, OutputSchemaJSON: source.OutputSchemaJSON, ReleaseNote: fmt.Sprintf("Workflow %d revision %d, node %s; model variant of version %d", workflowID, revision, nodeID, source.ID)}
	if err := tx.Create(version).Error; err != nil {
		return nil, err
	}
	updated := tx.Session(&gorm.Session{SkipHooks: true}).Model(&AgentDefinition{}).Where("id = ? AND workspace_id = ? AND team_id = ? AND next_version = ?", current.ID, facts.Workspace.ID, facts.TeamID, current.NextVersion).Update("next_version", current.NextVersion+1)
	if updated.Error != nil {
		return nil, updated.Error
	}
	if updated.RowsAffected != 1 {
		return nil, ErrAgentDefinitionRevision
	}
	return version, nil
}

type AgentWorkflowRun struct {
	SiteID          int    `gorm:"not null;default:0;index" json:"-"`
	ID              int64  `gorm:"primaryKey" json:"-"`
	WorkflowID      int64  `gorm:"not null;index:ix_ag_workflow_run_owner,priority:1" json:"-"`
	VersionID       int64  `gorm:"not null" json:"-"`
	WorkspaceID     int64  `gorm:"not null;uniqueIndex:ux_ag_workflow_intent,priority:1" json:"-"`
	TeamID          int64  `gorm:"not null" json:"-"`
	CreatedBy       int64  `gorm:"not null;uniqueIndex:ux_ag_workflow_intent,priority:2;index:ix_ag_workflow_run_owner,priority:2" json:"-"`
	KeyHash         string `gorm:"size:64;not null;uniqueIndex:ux_ag_workflow_intent,priority:3" json:"-"`
	IntentHash      string `gorm:"size:64;not null" json:"-"`
	FundingTokenID  int64  `gorm:"not null" json:"-"`
	SessionID       string `gorm:"size:64;not null" json:"-"`
	SessionVersion  int64  `gorm:"not null" json:"-"`
	UserAuthVersion int64  `gorm:"not null" json:"-"`
	Input           string `gorm:"type:text;not null" json:"-"`
	StateJSON       string `gorm:"type:text;not null" json:"-"`
	Status          string `gorm:"size:24;not null;index:ix_ag_workflow_pending,priority:1" json:"-"`
	ErrorCode       string `gorm:"size:64;not null" json:"-"`
	CreatedAt       int64  `gorm:"autoCreateTime:false" json:"-"`
	UpdatedAt       int64  `gorm:"autoUpdateTime:false;index:ix_ag_workflow_pending,priority:2" json:"-"`
	DeadlineAt      int64  `gorm:"not null" json:"-"`
}

func (AgentWorkflowRun) TableName() string { return "ag_workflow_runs" }

func LockAgentWorkflow(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id int64) (*AgentWorkflow, error) {
	var item AgentWorkflow
	if facts == nil || facts.Workspace == nil {
		return nil, ErrAgentWorkspaceInvalid
	}
	err := lockForUpdate(tx).Where("id = ? AND workspace_id = ? AND team_id = ?", id, facts.Workspace.ID, facts.TeamID).Take(&item).Error
	return &item, err
}
func LockAgentWorkflowRun(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, id int64) (*AgentWorkflowRun, error) {
	var run AgentWorkflowRun
	if facts == nil || facts.Workspace == nil {
		return nil, ErrAgentWorkspaceInvalid
	}
	err := lockForUpdate(tx).Where("id = ? AND workspace_id = ? AND team_id = ? AND created_by = ?", id, facts.Workspace.ID, facts.TeamID, facts.UserID).Take(&run).Error
	return &run, err
}
func (run *AgentWorkflowRun) Identity() AuthSessionIdentity {
	return AuthSessionIdentity{SiteID: run.SiteID, UserID: int(run.CreatedBy), SessionID: run.SessionID, SessionVersion: run.SessionVersion, UserAuthVersion: run.UserAuthVersion}
}
func (run *AgentWorkflowRun) States() (map[string]agenttypes.WorkflowNodeState, error) {
	var states map[string]agenttypes.WorkflowNodeState
	err := common.UnmarshalJsonStr(run.StateJSON, &states)
	if err == nil && states == nil {
		err = ErrAgentRunInvalid
	}
	return states, err
}
func SaveAgentWorkflowRun(tx *gorm.DB, run *AgentWorkflowRun, states map[string]agenttypes.WorkflowNodeState) error {
	wire, err := common.Marshal(states)
	if err != nil || len(wire) > 16000 {
		return ErrAgentRunInvalid
	}
	run.StateJSON = string(wire)
	run.UpdatedAt = time.Now().UnixMilli()
	return tx.Model(&AgentWorkflowRun{}).Where("id = ? AND workspace_id = ? AND team_id = ?", run.ID, run.WorkspaceID, run.TeamID).
		Updates(map[string]any{"state_json": run.StateJSON, "status": run.Status, "error_code": run.ErrorCode, "updated_at": run.UpdatedAt}).Error
}

// Attach is called inside the same transaction that creates a child Run.
// The Workspace lock serializes admission with cancellation and other workers.
func AttachAgentWorkflowChild(tx *gorm.DB, facts *AgentWorkspaceWriteFacts, rootID int64, nodeID string, child *AgentRun) error {
	root, err := LockAgentWorkflowRun(tx, facts, rootID)
	if err != nil {
		return err
	}
	states, err := root.States()
	if err != nil {
		return err
	}
	state, exists := states[nodeID]
	if !exists || state.Status != "ready" || state.RunID != 0 || root.Status != "running" || root.DeadlineAt <= time.Now().UnixMilli() || child.CreatedBy != root.CreatedBy || child.FundingTokenID != root.FundingTokenID {
		return agenttypes.NewError(agenttypes.InvalidState, nil)
	}
	var version AgentWorkflowVersion
	if err := tx.Where("id = ? AND workflow_id = ? AND workspace_id = ? AND team_id = ?", root.VersionID, root.WorkflowID, root.WorkspaceID, root.TeamID).Take(&version).Error; err != nil {
		return err
	}
	var graph agenttypes.WorkflowGraph
	if common.UnmarshalJsonStr(version.GraphJSON, &graph) != nil {
		return ErrAgentRunInvalid
	}
	matched := false
	for _, node := range graph.Nodes {
		if node.ID == nodeID {
			quota, _ := strconv.ParseInt(node.BudgetQuota, 10, 64)
			matched = node.AgentID == strconv.FormatInt(child.AgentID, 10) && node.VersionID == strconv.FormatInt(child.AgentVersionID, 10) && child.BudgetLimitQuota <= quota
		}
	}
	if !matched {
		return ErrAgentRunInvalid
	}
	states[nodeID] = agenttypes.WorkflowNodeState{Status: "queued", RunID: child.ID}
	return SaveAgentWorkflowRun(tx, root, states)
}

func AgentWorkflowError(err error) error {
	if err == nil {
		return nil
	}
	var controlled *agenttypes.Error
	if errors.As(err, &controlled) {
		return controlled
	}
	if errors.Is(err, ErrUserSessionInactive) {
		return agenttypes.NewError(agenttypes.AuthRequired, nil)
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
	}
	return agenttypes.NewError(agenttypes.InternalError, err)
}

// Used only by the durable scheduler to reconcile already admitted work.
// Starting new child work still requires live session admission separately.
func WithAgentWorkflowRun(db *gorm.DB, id int64, apply func(*gorm.DB, *AgentWorkflowRun) error) error {
	var hint AgentWorkflowRun
	if err := db.Select("id", "workspace_id", "team_id").Where("id = ?", id).Take(&hint).Error; err != nil {
		return err
	}
	return db.Transaction(func(tx *gorm.DB) error {
		var workspace AgentWorkspace
		if err := lockForUpdate(tx).Where("id = ? AND team_id = ?", hint.WorkspaceID, hint.TeamID).Take(&workspace).Error; err != nil {
			return err
		}
		var run AgentWorkflowRun
		if err := lockForUpdate(tx).Where("id = ? AND workspace_id = ? AND team_id = ?", id, hint.WorkspaceID, hint.TeamID).Take(&run).Error; err != nil {
			return err
		}
		return apply(tx, &run)
	})
}
