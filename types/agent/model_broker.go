package agent

// ModelBrokerRef is a worker's request to resolve an existing model step. It
// conveys no tenant, funding, model or execution authority by itself.
type ModelBrokerRef struct {
	RunID      int64  `json:"-"`
	StepID     int64  `json:"-"`
	LeaseOwner string `json:"-"`
	LeaseEpoch int64  `json:"-"`
}

// ModelBrokerFacts is a fresh internal main-database projection. It contains
// no usable parent Token key. Model and funding policies are still enforced by
// the host gateway; these observations are not transferable permits.
type ModelBrokerFacts struct {
	Identity                ModelCallIdentity     `json:"-"`
	RunRevision             int64                 `json:"-"`
	DeadlineAt              int64                 `json:"-"`
	LeaseExpiresAt          int64                 `json:"-"`
	RunLimits               ModelCallLedgerLimits `json:"-"`
	BudgetConsumedQuota     int64                 `json:"-"`
	BudgetReservedQuota     int64                 `json:"-"`
	ModelCallCount          int64                 `json:"-"`
	StepCount               int64                 `json:"-"`
	ActiveElapsedMS         int64                 `json:"-"`
	ActiveStartedAt         int64                 `json:"-"`
	ConfigHash              string                `json:"-"`
	ConfigJSON              string                `json:"-"`
	ModelName               string                `json:"-"`
	WorkspacePolicyJSON     string                `json:"-"`
	WorkspaceMaxBudgetQuota int64                 `json:"-"`
	WorkspaceMaxSeconds     int64                 `json:"-"`
	UserGroup               string                `json:"-"`
	TokenGroup              string                `json:"-"`
	TokenRemainingQuota     *int64                `json:"-"`
	TokenModelLimitsEnabled bool                  `json:"-"`
	TokenModelLimits        string                `json:"-"`
	AvailableQuota          int64                 `json:"-"`
	FundingSource           string                `json:"-"`
}

// ModelBrokerReceipt is produced only by the trusted synchronous relay host.
// It records observed existing billing results; it must never drive wallet or
// Token changes. An HTTP response or consume-log ID alone is not confirmation.
type ModelBrokerReceipt struct {
	Command             ModelCallLedgerCommand `json:"-"`
	ActualQuota         *int64                 `json:"-"`
	PreconsumeQuota     *int64                 `json:"-"`
	FundingState        string                 `json:"-"`
	TokenState          string                 `json:"-"`
	FundingSource       string                 `json:"-"`
	ConsumeLogID        *int64                 `json:"-"`
	ChannelID           *int64                 `json:"-"`
	UpstreamRequestID   *string                `json:"-"`
	UsageJSON           string                 `json:"-"`
	PricingSnapshotJSON string                 `json:"-"`
	RespondedAt         int64                  `json:"-"`
}
