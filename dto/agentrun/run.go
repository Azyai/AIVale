package agentrun

import agenttypes "github.com/QuantumNous/new-api/types/agent"

type RunSummary struct {
	ID             string                `json:"id"`
	WorkspaceID    string                `json:"workspace_id"`
	AgentID        string                `json:"agent_id"`
	AgentVersionID string                `json:"agent_version_id"`
	CreatedBy      string                `json:"created_by"`
	Status         string                `json:"status"`
	Mode           string                `json:"mode"`
	UsageState     string                `json:"usage_state"`
	CreatedAt      int64                 `json:"created_at"`
	StartedAt      *int64                `json:"started_at"`
	FinishedAt     *int64                `json:"finished_at"`
	StepCount      int64                 `json:"step_count"`
	ModelCallCount int64                 `json:"model_call_count"`
	ToolCallCount  int64                 `json:"tool_call_count"`
	ErrorCode      *agenttypes.ErrorCode `json:"error_code"`
}

type RunLimits struct {
	MaxSteps       int64  `json:"max_steps"`
	MaxModelCalls  int64  `json:"max_model_calls"`
	MaxToolCalls   int64  `json:"max_tool_calls"`
	TimeoutSeconds int64  `json:"timeout_seconds"`
	MaxCostQuota   string `json:"max_cost_quota"`
}

type RunResult struct {
	Text string `json:"text"`
}

type RunDetail struct {
	RunSummary
	CallerTokenID  *string    `json:"caller_token_id"`
	FundingTokenID *string    `json:"funding_token_id"`
	Limits         RunLimits  `json:"limits"`
	QuotaUnit      string     `json:"quota_unit"`
	ConsumedQuota  *string    `json:"consumed_quota"`
	ReservedQuota  *string    `json:"reserved_quota"`
	Result         *RunResult `json:"result"`
	ContentAllowed bool       `json:"content_allowed"`
	UsageAllowed   bool       `json:"usage_allowed"`
}

type RunLinks struct {
	Run    string `json:"run"`
	Events string `json:"events"`
}

type RunAdmissionReceipt struct {
	ID             string   `json:"id"`
	AgentID        string   `json:"agent_id"`
	AgentVersionID string   `json:"agent_version_id"`
	Status         string   `json:"status"`
	Mode           string   `json:"mode"`
	CreatedAt      int64    `json:"created_at"`
	Links          RunLinks `json:"links"`
}

type RunCancellationReceipt struct {
	ID                string   `json:"id"`
	Status            string   `json:"status"`
	UpdatedAt         int64    `json:"updated_at"`
	CancelRequestedAt *int64   `json:"cancel_requested_at"`
	Links             RunLinks `json:"links"`
}

// Only this projection is serialized. Raw event journal payloads are private.
type RunEventPayload struct {
	Status           string                `json:"status,omitempty"`
	StepStatus       string                `json:"step_status,omitempty"`
	CallState        string                `json:"call_state,omitempty"`
	ReservationState string                `json:"reservation_state,omitempty"`
	ErrorCode        *agenttypes.ErrorCode `json:"error_code,omitempty"`
}

type RunEvent struct {
	SchemaVersion int             `json:"schema_version"`
	RunID         string          `json:"run_id"`
	Seq           int64           `json:"seq"`
	Type          string          `json:"type"`
	CreatedAt     int64           `json:"created_at"`
	StepID        *string         `json:"step_id,omitempty"`
	Payload       RunEventPayload `json:"payload"`
}

type StreamError struct {
	Code agenttypes.ErrorCode `json:"code"`
}
