package agent

// MCPConnectionConfig contains references and non-secret configuration only.
// It is not a network authorization or a public transport DTO.
type MCPConnectionConfig struct {
	Name, EndpointURL, AuthMode string
	CredentialID                *int64
}

type MCPConnection struct {
	ID, Revision, CreatedAt, UpdatedAt, DiscoveryRevision, PolicyEpoch int64
	MCPConnectionConfig
	Status          string
	ProtocolVersion *string
	LastCheckedAt   *int64
	LastErrorCode   *string
}

// MCPDiscoveryResult is a safe, immutable operation receipt. Tool contents are
// read separately under current workspace authorization.
type MCPDiscoveryResult struct {
	ConnectionID      int64 `json:"connection_id"`
	Revision          int64 `json:"revision"`
	DiscoveryRevision int64 `json:"discovery_revision"`
	Added             int   `json:"added"`
	Changed           int   `json:"changed"`
	Removed           int   `json:"removed"`
	Unchanged         int   `json:"unchanged"`
	RequiresReview    bool  `json:"requires_review"`
}

type MCPReceipt struct {
	RequestHash string
	ResourceID  int64
	Response    string
	ExpiresAt   int64
}

type MCPToolContract struct {
	Name, Description, InputSchema, OutputSchema, Annotations string
	Title                                                     *string
}

type MCPTool struct {
	ID, ConnectionID, Revision, DiscoveryRevision int64
	MCPToolContract
	QualifiedName, SchemaHash, RiskLevel, ApprovalPolicy string
	Enabled, Present                                     bool
}

// MCPDiscoverySnapshot may only be supplied by a connector after the complete
// paginated discovery succeeds. A failed/partial fetch must not call persistence.
// The captured versions fence concurrent edits, disablement and key rotation.
type MCPDiscoverySnapshot struct {
	ConnectionID, ExpectedRevision, PolicyEpoch, CredentialSecretVersion int64
	ProtocolVersion, Capabilities                                        string
	Tools                                                                []MCPToolContract
}

type MCPToolSelection struct {
	ToolID                   int64
	SchemaHash               string
	MaxCalls, TimeoutSeconds int32
}

type MCPToolBinding struct {
	ID, VersionID, ToolID, ConnectionID                                     int64
	QualifiedName, SchemaHash, ToolSnapshot, ApprovalPolicy, ArgumentPolicy string
	MaxCalls, TimeoutSeconds                                                int32
}
