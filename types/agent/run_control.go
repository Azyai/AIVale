package agent

// RunCancellationResult is an internal fact read after the cancellation CAS.
// It is neither an execution capability nor proof that external work was undone.
type RunCancellationResult struct {
	RunID             int64  `json:"-"`
	Status            string `json:"-"`
	UpdatedAt         int64  `json:"-"`
	CancelRequestedAt *int64 `json:"-"`
	Changed           bool   `json:"-"`
}
