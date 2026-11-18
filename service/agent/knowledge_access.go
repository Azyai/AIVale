package agent

import "github.com/QuantumNous/new-api/model"

// Knowledge metadata follows the Agent metadata permission; document content
// and management use the existing current editor permission separately.
func AuthorizeLockedKnowledgeRead(facts *model.AgentWorkspaceWriteFacts) error {
	return authorizeLockedAgentDefinition(facts, AgentRead)
}
