package agentworkflow

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	knowledge "github.com/QuantumNous/new-api/service/agentknowledge/application"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// Retrieval runs once under the workflow's workspace lock. Its bounded result
// is persisted in the node journal: refreshing history never queries newer
// documents, and downstream Agents receive the exact same source snapshot.
type workflowSearch struct {
	nodeID      string
	workspaceID int64
	query       string
	topK        int
	candidates  []agenttypes.KnowledgeChunk
	result      agenttypes.KnowledgeSearchResult
}

type workflowSearchPass struct {
	pending  []workflowSearch
	results  map[string]workflowSearch
	deadline int64
}

func (pass *workflowSearchPass) rank(ctx context.Context, db *gorm.DB) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	pass.results = make(map[string]workflowSearch, len(pass.pending))
	for _, item := range pass.pending {
		item.result = knowledge.Retrieve(ctx, db, item.workspaceID, item.query, item.candidates, item.topK, 6000)
		pass.results[item.nodeID] = item
	}
}

// A hybrid pass snapshots authorized rows under the existing workspace lock,
// ranks outside SQL, then revalidates on the next pass before saving the journal.
func retrieveKnowledge(ctx context.Context, tx *gorm.DB, root *model.AgentWorkflowRun, node agenttypes.WorkflowNode, query string, pass *workflowSearchPass) (wire string, deferred bool, err error) {
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	if strings.TrimSpace(query) == "" || len(query) > 32768 {
		return "", false, agenttypes.NewInvalidArgument("input", "Knowledge retrieval needs a query up to 32 KiB")
	}
	id, err := strconv.ParseInt(node.KnowledgeBaseID, 10, 64)
	if err != nil || id < 1 {
		return "", false, agenttypes.NewInvalidArgument("knowledge_base_id", "Choose a knowledge base in this workspace")
	}
	candidates, err := model.ListAgentKnowledgeCandidates(tx, model.AgentScope{WorkspaceID: root.WorkspaceID, TeamID: root.TeamID}, []int64{id})
	if err != nil {
		return "", false, model.AgentWorkflowError(err)
	}
	topK := node.KnowledgeTopK
	if topK == 0 {
		topK = 4
	}
	var result agenttypes.KnowledgeSearchResult
	if pass == nil {
		result = knowledge.Rank(query, candidates, topK, 6000)
	} else {
		item, ready := pass.results[node.ID]
		if !ready || item.query != query {
			if pass.results == nil {
				pass.pending = append(pass.pending, workflowSearch{
					nodeID: node.ID, workspaceID: root.WorkspaceID, query: query, topK: topK, candidates: candidates,
				})
				pass.deadline = root.DeadlineAt
			}
			return "", true, nil
		}
		result = knowledge.CurrentRetrieval(item.result, query, item.candidates, candidates, topK, 6000)
	}
	wire, err = knowledge.EncodeRunRetrieval(result)
	return wire, false, err
}

func advance(ctx context.Context, db *gorm.DB, id int64, failure string) ([]plannedChild, error) {
	if failure != "" || !retrieval.Enabled() {
		return advanceWorkflow(ctx, db, id, failure, nil)
	}
	var pass workflowSearchPass
	children, err := advanceWorkflow(ctx, db, id, "", &pass)
	if err != nil || len(pass.pending) == 0 {
		return children, err
	}
	rankedCtx, cancel := context.WithDeadline(ctx, time.UnixMilli(pass.deadline))
	pass.rank(rankedCtx, db)
	cancel()
	if pass.deadline <= time.Now().UnixMilli() {
		return advanceWorkflow(ctx, db, id, string(agenttypes.StepTimeout), nil)
	}
	return advanceWorkflow(ctx, db, id, "", &pass)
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
