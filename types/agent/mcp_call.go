package agent

import "github.com/QuantumNous/new-api/common"

// MCPCallRequest is an explicit human-approved invocation, not an Agent grant.
// Arguments are kept in memory; the durable receipt stores their digest only.
type MCPCallRequest struct {
	ConnectionRevision int64             `json:"connection_revision"`
	ExpectedRevision   int64             `json:"expected_revision"`
	SchemaHash         string            `json:"schema_hash"`
	Arguments          common.RawMessage `json:"arguments"`
	Confirmed          bool              `json:"confirmed"`
}

type MCPCallResult struct {
	Text              string            `json:"text"`
	StructuredContent common.RawMessage `json:"structured_content"`
}

type MCPCall struct {
	ID, ConnectionID, ToolID int64
	ToolName, SchemaHash     string
	Status                   string
	ErrorCode                *string
	Result                   *MCPCallResult
	CreatedAt                int64
	FinishedAt, DurationMS   *int64
}

// MCPCallTicket is process-internal and never a public bearer capability.
type MCPCallTicket struct {
	ID, WorkspaceID, TeamID, ActorID, DeadlineAt int64         `json:"-"`
	Fence                                        string        `json:"-"`
	Connection                                   MCPConnection `json:"-"`
	Tool                                         MCPTool       `json:"-"`
	CredentialVersion                            int64         `json:"-"`
}
