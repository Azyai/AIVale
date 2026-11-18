package agentworkflow

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strconv"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type NodeView struct {
	Review        *ReviewView `json:"review,omitempty"`
	Status        string      `json:"status"`
	RunID         *string     `json:"run_id"`
	Output        string      `json:"output"`
	ErrorCode     *string     `json:"error_code"`
	ConsumedQuota string      `json:"consumed_quota"`
	UsageState    string      `json:"usage_state"`
	StartedAt     *int64      `json:"started_at"`
	FinishedAt    *int64      `json:"finished_at"`
}
type RunView struct {
	DeadlineAt int64                    `json:"deadline_at"`
	ID         string                   `json:"id"`
	WorkflowID string                   `json:"workflow_id"`
	VersionID  string                   `json:"version_id"`
	Status     string                   `json:"status"`
	Input      string                   `json:"input"`
	ErrorCode  string                   `json:"error_code"`
	CreatedAt  int64                    `json:"created_at"`
	Graph      agenttypes.WorkflowGraph `json:"graph"`
	Nodes      map[string]NodeView      `json:"nodes"`
	Output     string                   `json:"output"`
}

func Run(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, runID int64) (RunView, error) {
	// Every detail contains private task input and node results, including any
	// stored knowledge excerpts. Ownership does not preserve content access after
	// an editor is downgraded; metadata remains available through Runs.
	access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentWrite)
	if err != nil {
		return RunView{}, err
	}
	var root model.AgentWorkflowRun
	if err := db.WithContext(ctx).Where("id = ? AND workspace_id = ? AND team_id = ? AND created_by = ?", runID, workspaceID, access.Scope.TeamID, identity.UserID).Take(&root).Error; err != nil {
		return RunView{}, model.AgentWorkflowError(err)
	}
	graph, states, children, err := readGraphChildren(db.WithContext(ctx), &root)
	if err != nil {
		return RunView{}, model.AgentWorkflowError(err)
	}
	ordered, _, err := graph.Validate()
	if err != nil {
		return RunView{}, model.AgentWorkflowError(err)
	}
	result := RunView{ID: strconv.FormatInt(root.ID, 10), WorkflowID: strconv.FormatInt(root.WorkflowID, 10), VersionID: strconv.FormatInt(root.VersionID, 10), Status: root.Status, Input: root.Input, ErrorCode: root.ErrorCode, CreatedAt: root.CreatedAt, Graph: graph, Nodes: map[string]NodeView{}}
	outputs := map[string]string{}
	result.DeadlineAt = root.DeadlineAt
	for _, node := range ordered {
		state := states[node.ID]
		view := NodeView{Status: state.Status, ConsumedQuota: "0", UsageState: "final"}
		if (node.Kind == "tool" || node.Kind == "knowledge") && state.Status == "succeeded" {
			outputs[node.ID] = state.Output
		}
		if state.ErrorCode != "" {
			code := state.ErrorCode
			view.ErrorCode = &code
		}
		if node.Kind == "start" {
			outputs[node.ID] = root.Input
		}
		if state.RunID > 0 {
			child := children[state.RunID]
			id := strconv.FormatInt(child.ID, 10)
			view.RunID = &id
			view.ConsumedQuota = strconv.FormatInt(child.BudgetConsumedQuota, 10)
			view.UsageState = child.UsageState
			view.ErrorCode = child.ErrorCode
			view.StartedAt = child.StartedAt
			view.FinishedAt = child.FinishedAt
			if state.Status != "failed" {
				view.Status = child.Status
			}
			outputs[node.ID] = childText(child)
		}
		if node.Kind == "review" && state.ReviewHash != "" {
			ready, inputs := dependencyInputs(node.ID, graph, states, outputs)
			if !ready {
				return RunView{}, agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			content, err := node.ResolveInput(root.Input, inputs, outputs, states)
			if err != nil {
				return RunView{}, model.AgentWorkflowError(err)
			}
			digest := sha256.Sum256([]byte(content))
			if state.ReviewHash != hex.EncodeToString(digest[:]) {
				return RunView{}, agenttypes.NewError(agenttypes.InvalidState, nil)
			}
			view.Review = &ReviewView{Content: content, ContentHash: state.ReviewHash, Decision: state.Decision, ReviewedAt: state.ReviewedAt}
			if state.Status == "succeeded" {
				outputs[node.ID] = content
			}
		}
		if node.Kind == "join" || node.Kind == "output" {
			ready, inputs := dependencyInputs(node.ID, graph, states, outputs)
			if ready && state.Status == "succeeded" {
				outputs[node.ID], err = node.ResolveInput(root.Input, inputs, outputs, states)
				if err != nil {
					return RunView{}, model.AgentWorkflowError(err)
				}
			}
		}
		view.Output = outputs[node.ID]
		result.Nodes[node.ID] = view
		if node.Kind == "output" && root.Status == "succeeded" {
			result.Output = view.Output
		}
	}
	for index := range result.Graph.Nodes {
		result.Graph.Nodes[index].Task = ""
		result.Graph.Nodes[index].InputTemplate = nil
		result.Graph.Nodes[index].ToolSteps = nil
	}
	if _, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.AgentWrite); err != nil {
		return RunView{}, err
	}
	return result, nil
}

type RunSummary struct {
	ID         string `json:"id"`
	WorkflowID string `json:"workflow_id"`
	Status     string `json:"status"`
	CreatedAt  int64  `json:"created_at"`
}

func Runs(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID int64) ([]RunSummary, error) {
	access, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.RunRead)
	if err != nil {
		return nil, err
	}
	var rows []model.AgentWorkflowRun
	err = db.WithContext(ctx).Select("id", "workflow_id", "status", "created_at").Where("workspace_id = ? AND team_id = ? AND created_by = ?", workspaceID, access.Scope.TeamID, identity.UserID).Order("id DESC").Limit(50).Find(&rows).Error
	if err != nil {
		return nil, model.AgentWorkflowError(err)
	}
	if _, err := agent.AuthorizeWorkspace(ctx, db, identity, workspaceID, agent.RunRead); err != nil {
		return nil, err
	}
	items := make([]RunSummary, 0, len(rows))
	for _, row := range rows {
		items = append(items, RunSummary{ID: strconv.FormatInt(row.ID, 10), WorkflowID: strconv.FormatInt(row.WorkflowID, 10), Status: row.Status, CreatedAt: row.CreatedAt})
	}
	return items, nil
}

func Cancel(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, runID int64) error {
	err := model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		root, err := model.LockAgentWorkflowRun(tx, facts, runID)
		if err != nil {
			return err
		}
		if err := agent.AuthorizeLockedRunCancellation(facts, &model.AgentRun{TeamID: root.TeamID, WorkspaceID: root.WorkspaceID, CreatedBy: root.CreatedBy}); err != nil {
			return err
		}
		if root.Status != "running" {
			return nil
		}
		return tx.Model(&model.AgentWorkflowRun{}).Where("id = ?", root.ID).Update("status", "cancelling").Error
	})
	return model.AgentWorkflowError(err)
}
