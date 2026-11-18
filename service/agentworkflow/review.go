package agentworkflow

import (
	"context"
	"encoding/hex"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agent"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

type ReviewView struct {
	Content     string `json:"content"`
	ContentHash string `json:"content_hash"`
	Decision    string `json:"decision"`
	ReviewedAt  int64  `json:"reviewed_at"`
}

type ReviewInput struct {
	NodeID      string `json:"node_id"`
	ContentHash string `json:"content_hash"`
	Decision    string `json:"decision"`
}

type ReviewReceipt struct {
	ReviewInput
	ReviewedAt int64 `json:"reviewed_at"`
}

// Review records one immutable decision for one frozen node input. Retries of
// the same decision return its receipt; conflicting or stale decisions fail.
// No model call or external tool is dispatched inside this transaction.
func Review(ctx context.Context, db *gorm.DB, identity model.AuthSessionIdentity, workspaceID, runID int64, input ReviewInput) (ReviewReceipt, error) {
	digest, err := hex.DecodeString(input.ContentHash)
	if err != nil || len(digest) != 32 || hex.EncodeToString(digest) != input.ContentHash || len(input.NodeID) == 0 || len(input.NodeID) > 48 || !slices.Contains([]string{"approve", "reject"}, input.Decision) {
		return ReviewReceipt{}, agenttypes.NewInvalidArgument("review", "Choose a decision for the current review content")
	}
	var receipt ReviewReceipt
	err = model.WithAgentWorkspaceWriteFacts(db.WithContext(ctx), identity, workspaceID, func(tx *gorm.DB, facts *model.AgentWorkspaceWriteFacts) error {
		if err := agent.AuthorizeLockedAgentDraft(facts); err != nil {
			return err
		}
		root, err := model.LockAgentWorkflowRun(tx, facts, runID)
		if err != nil {
			return err
		}
		graph, states, _, err := readGraphChildren(tx, root)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(graph.Nodes, func(node agenttypes.WorkflowNode) bool { return node.ID == input.NodeID && node.Kind == "review" }) {
			return agenttypes.NewError(agenttypes.ResourceNotFound, nil)
		}
		state := states[input.NodeID]
		if state.ReviewHash != input.ContentHash {
			return agenttypes.NewError(agenttypes.InvalidState, nil)
		}
		if state.Decision != "" {
			if state.Decision != input.Decision {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			receipt = ReviewReceipt{ReviewInput: input, ReviewedAt: state.ReviewedAt}
			return nil
		}
		if root.Status != "running" || state.Status != "waiting_review" || root.DeadlineAt <= time.Now().UnixMilli() {
			return agenttypes.NewError(agenttypes.InvalidState, nil)
		}
		// A new browser session cannot revive a workflow whose original
		// execution authority was revoked while it was waiting.
		active, err := model.AgentWorkspaceSessionActive(tx, root.Identity())
		if err != nil {
			return err
		}
		if !active {
			return agenttypes.NewError(agenttypes.AuthRequired, nil)
		}
		state.Decision, state.ReviewedAt = input.Decision, time.Now().UnixMilli()
		state.Status = "succeeded"
		if input.Decision == "reject" {
			state.Status, root.Status = "rejected", "cancelling"
		}
		states[input.NodeID] = state
		if err := model.SaveAgentWorkflowRun(tx, root, states); err != nil {
			return err
		}
		receipt = ReviewReceipt{ReviewInput: input, ReviewedAt: state.ReviewedAt}
		return nil
	})
	return receipt, model.AgentWorkflowError(err)
}
