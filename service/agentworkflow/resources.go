package agentworkflow

import (
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/agentresources"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
)

// validateResourceAccess applies current sharing rules without replacing any
// published content. It is used for draft attachment, publication and execution.
func validateResourceAccess(tx *gorm.DB, userID, workspaceID, teamID int64, graph agenttypes.WorkflowGraph) error {
	for _, node := range graph.Nodes {
		if node.ToolID != "" {
			if err := model.AuthorizeAgentResource(tx, userID, workspaceID, teamID, node.ToolID, "tool"); err != nil {
				return err
			}
		}
		for _, id := range node.Skills {
			if err := model.AuthorizeAgentResource(tx, userID, workspaceID, teamID, id, "skill"); err != nil {
				return err
			}
		}
	}
	return nil
}

func executeWorkflowTool(node agenttypes.WorkflowNode, input string) (string, error) {
	if _, bundled := agentresources.Lookup(node.ToolID); bundled {
		return agentresources.ExecuteTool(node.ToolID, input)
	}
	if len(node.ToolSteps) == 0 || len(node.ToolSteps) > 8 {
		return "", agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	var err error
	for _, step := range node.ToolSteps {
		input, err = agentresources.ExecuteTool(step, input)
		if err != nil {
			return "", err
		}
	}
	return input, nil
}
