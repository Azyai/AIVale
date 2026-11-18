package agentworkflow

import (
	"context"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	knowledge "github.com/QuantumNous/new-api/service/agentknowledge/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// Retrieval runs once under the workflow's workspace lock. Its bounded result
// is persisted in the node journal: refreshing history never queries newer
// documents, and downstream Agents receive the exact same source snapshot.
func retrieveKnowledge(ctx context.Context, tx *gorm.DB, root *model.AgentWorkflowRun, node agenttypes.WorkflowNode, query string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if strings.TrimSpace(query) == "" || len(query) > 32768 {
		return "", agenttypes.NewInvalidArgument("input", "Knowledge retrieval needs a query up to 32 KiB")
	}
	id, err := strconv.ParseInt(node.KnowledgeBaseID, 10, 64)
	if err != nil || id < 1 {
		return "", agenttypes.NewInvalidArgument("knowledge_base_id", "Choose a knowledge base in this workspace")
	}
	candidates, err := model.ListAgentKnowledgeCandidates(tx, model.AgentScope{WorkspaceID: root.WorkspaceID, TeamID: root.TeamID}, []int64{id})
	if err != nil {
		return "", model.AgentWorkflowError(err)
	}
	topK := node.KnowledgeTopK
	if topK == 0 {
		topK = 4
	}
	result := knowledge.Rank(query, candidates, topK, 6000)
	// Fit complete citations rather than silently truncating a source. The
	// shared workflow state journal reserves the remaining bytes for status.
	for {
		wire, err := common.Marshal(result)
		if err != nil {
			return "", err
		}
		if len(wire) <= 8000 {
			return string(wire), nil
		}
		if len(result.Hits) == 0 {
			return "", agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
		result.Hits = result.Hits[:len(result.Hits)-1]
	}
}

// Knowledge reads lock live authorization in the standard user/session/team/
// workspace order before locking the workflow. A revoked run can still use the
// ordinary reconciliation transaction to cancel previously admitted children.
func withKnowledgeWorkflowRun(ctx context.Context, db *gorm.DB, id int64, failure string, apply func(*gorm.DB, *model.AgentWorkflowRun) error) error {
	if failure != "" {
		return model.WithAgentWorkflowRun(db.WithContext(ctx), id, apply)
	}
	var hint model.AgentWorkflowRun
	if err := db.WithContext(ctx).Where("id = ?", id).Take(&hint).Error; err != nil {
		return err
	}
	var version model.AgentWorkflowVersion
	if err := db.WithContext(ctx).Where("id = ? AND workspace_id = ? AND team_id = ?", hint.VersionID, hint.WorkspaceID, hint.TeamID).Take(&version).Error; err != nil {
		return err
	}
	var graph agenttypes.WorkflowGraph
	if err := common.UnmarshalJsonStr(version.GraphJSON, &graph); err != nil {
		return err
	}
	hasKnowledge := false
	for _, node := range graph.Nodes {
		if node.Kind == "knowledge" {
			hasKnowledge = true
			break
		}
	}
	if !hasKnowledge || hint.Status != "running" {
		return model.WithAgentWorkflowRun(db.WithContext(ctx), id, apply)
	}
	return model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), hint.Identity(), hint.WorkspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
			return err
		}
		root, err := model.LockAgentWorkflowRun(tx, facts, id)
		if err != nil {
			return err
		}
		return apply(tx, root)
	})
}
