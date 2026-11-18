package agent

// Text execution values are trusted worker ports, never request DTOs or
// credentials. Only the broker observes billing and resolves funding keys.
type TextExecutionTask struct {
	StepID        int64                 `json:"-"`
	ConfigJSON    string                `json:"-"`
	ConfigHash    string                `json:"-"`
	InputJSON     string                `json:"-"`
	KnowledgeJSON string                `json:"-"`
	DeadlineAt    int64                 `json:"-"`
	Limits        ModelCallLedgerLimits `json:"-"`
}

type TextExecutionFinish struct {
	Lease       AgentRunLease `json:"-"`
	StepID      int64         `json:"-"`
	ResultJSON  *string       `json:"-"`
	FailureCode ErrorCode     `json:"-"`
}

type TextExecutionResult struct {
	Status   string `json:"-"`
	Replayed bool   `json:"-"`
}
