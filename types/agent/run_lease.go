package agent

// AgentRunLease is an internal fencing receipt, never a client credential.
type AgentRunLease struct {
	Fence      AgentRunJournalFence `json:"-"`
	ExpiresAt  int64                `json:"-"`
	DeadlineAt int64                `json:"-"`
}

// AgentRunControl is a fresh database observation for an existing execution.
// It cannot authorize a new step or extend either deadline.
type AgentRunControl struct {
	CancelRequested     bool  `json:"-"`
	ExecutionDeadlineAt int64 `json:"-"`
}

func RunLeaseOwnerValid(owner string) bool {
	if len(owner) < 1 || len(owner) > 96 {
		return false
	}
	for _, character := range []byte(owner) {
		if character < 0x21 || character > 0x7e {
			return false
		}
	}
	return true
}
