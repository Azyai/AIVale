package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode/utf8"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// Cancellation rechecks current identity, role and persisted Run ownership in
// the same short transaction as the state change. It never starts model work.
type RunControlRepository interface {
	Cancel(context.Context, int64, int64, string, string) (agenttypes.RunCancellationResult, error)
}

func CancelRun(ctx context.Context, workspaceID, runID int64, reason, requestID string, repository RunControlRepository) (agenttypes.RunCancellationResult, error) {
	if ctx == nil || repository == nil {
		return agenttypes.RunCancellationResult{}, queryInternalError()
	}
	if workspaceID < 0 || runID <= 0 {
		return agenttypes.RunCancellationResult{}, agenttypes.NewInvalidArgument("run_id", "Run reference is invalid")
	}
	if !utf8.ValidString(reason) || len(reason) > 1024 || strings.ContainsRune(reason, 0) || strings.TrimSpace(reason) == "" {
		return agenttypes.RunCancellationResult{}, agenttypes.NewInvalidArgument("reason", "Reason must contain 1 to 1024 UTF-8 bytes")
	}
	digest := sha256.Sum256([]byte(strings.TrimSpace(reason)))
	result, err := repository.Cancel(ctx, workspaceID, runID, hex.EncodeToString(digest[:]), requestID)
	if err != nil {
		return agenttypes.RunCancellationResult{}, err
	}
	if result.RunID != runID || !validFixedValue(result.Status, "cancelling", "succeeded", "failed", "cancelled", "timed_out") || result.Status == "" ||
		result.UpdatedAt < 1 || !validRunTime(result.UpdatedAt) || result.CancelRequestedAt != nil && (*result.CancelRequestedAt < 1 || !validRunTime(*result.CancelRequestedAt) || *result.CancelRequestedAt > result.UpdatedAt) ||
		result.Status == "cancelling" && result.CancelRequestedAt == nil {
		return agenttypes.RunCancellationResult{}, queryInternalError()
	}
	return result, nil
}
