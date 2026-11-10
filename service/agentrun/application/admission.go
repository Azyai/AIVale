package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// RunAdmissionLimits can only reduce the immutable version's limits.
type RunAdmissionLimits struct {
	BudgetQuota    *int64 `json:"-"`
	MaxSteps       *int64 `json:"-"`
	MaxModelCalls  *int64 `json:"-"`
	MaxToolCalls   *int64 `json:"-"`
	MaxWallSeconds *int64 `json:"-"`
}

type RunAdmissionInput struct {
	VersionID      int64              `json:"-"`
	DraftRevision  int64              `json:"-"`
	FundingTokenID int64              `json:"-"`
	InputJSON      []byte             `json:"-"`
	MetadataJSON   []byte             `json:"-"`
	Limits         RunAdmissionLimits `json:"-"`
	IdempotencyKey string             `json:"-"`
}

type RunAdmissionReference struct {
	AgentID        int64              `json:"-"`
	VersionID      int64              `json:"-"`
	DraftRevision  int64              `json:"-"`
	FundingTokenID int64              `json:"-"`
	Mode           string             `json:"-"`
	Limits         RunAdmissionLimits `json:"-"`
}

type RunAdmissionReceipt struct {
	ID             int64  `json:"-"`
	AgentID        int64  `json:"-"`
	AgentVersionID int64  `json:"-"`
	Status         string `json:"-"`
	Mode           string `json:"-"`
	CreatedAt      int64  `json:"-"`
}

type RunAdmissionResult struct {
	Run                  RunAdmissionReceipt `json:"-"`
	IdempotencyExpiresAt int64               `json:"-"`
	Replayed             bool                `json:"-"`
}

type LockedRunAdmission struct{}

type RunAdmissionReplay struct {
	Run            RunAdmissionReceipt
	ExpiresAt      int64
	RequestMatches bool
}

type RunAdmissionRepository interface {
	WithAdmission(context.Context, int64, RunAdmissionReference, func(RunAdmissionTransaction, LockedRunAdmission) error) error
}

type RunAdmissionTransaction interface {
	FindReceipt(keyDigest, intentDigest string) (*RunAdmissionReplay, error)
	InputSchema() (common.RawMessage, error)
	AppendRun(inputJSON, metadataJSON, intentDigest string) (RunAdmissionReceipt, error)
	SaveReceipt(keyDigest, intentDigest string, receipt RunAdmissionReceipt) (int64, error)
	AuditCreation(runID int64, requestID string) error
}

func AdmitRun(ctx context.Context, workspaceID, agentID int64, input RunAdmissionInput, requestID string, repository RunAdmissionRepository) (RunAdmissionResult, error) {
	return admitRun(ctx, workspaceID, agentID, input, requestID, "production", repository)
}

func AdmitDebugRun(ctx context.Context, workspaceID, agentID int64, input RunAdmissionInput, requestID string, repository RunAdmissionRepository) (RunAdmissionResult, error) {
	return admitRun(ctx, workspaceID, agentID, input, requestID, "debug", repository)
}

func admitRun(ctx context.Context, workspaceID, agentID int64, input RunAdmissionInput, requestID, mode string, repository RunAdmissionRepository) (RunAdmissionResult, error) {
	if ctx == nil || repository == nil || ctx.Err() != nil {
		return RunAdmissionResult{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	if workspaceID < 0 || agentID <= 0 || input.VersionID < 0 || input.FundingTokenID < 0 || input.DraftRevision < 0 ||
		(mode == "debug" && (workspaceID <= 0 || input.VersionID != 0 || input.DraftRevision <= 0 || input.FundingTokenID <= 0)) ||
		(mode == "production" && input.DraftRevision != 0) {
		return RunAdmissionResult{}, agenttypes.NewInvalidArgument("request", "Resource references are invalid")
	}
	if len(input.IdempotencyKey) < 16 || len(input.IdempotencyKey) > 128 {
		return RunAdmissionResult{}, agenttypes.NewInvalidArgument("idempotency_key", "A 16 to 128 character visible ASCII key is required")
	}
	for _, b := range []byte(input.IdempotencyKey) {
		if b < 0x21 || b > 0x7e {
			return RunAdmissionResult{}, agenttypes.NewInvalidArgument("idempotency_key", "A 16 to 128 character visible ASCII key is required")
		}
	}
	if requestID == "" || len(requestID) > 64 {
		return RunAdmissionResult{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	for _, b := range []byte(requestID) {
		if !(b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' || b >= '0' && b <= '9' || strings.ContainsRune("-_.:", rune(b))) {
			return RunAdmissionResult{}, agenttypes.NewError(agenttypes.InternalError, nil)
		}
	}
	object, canonicalInput, err := normalizeRunObject(input.InputJSON, 32*1024)
	if err != nil {
		return RunAdmissionResult{}, agenttypes.NewInvalidArgument("input", "Input must be a bounded, unambiguous JSON object")
	}
	metadata := input.MetadataJSON
	if len(metadata) == 0 {
		metadata = []byte(`{}`)
	}
	_, canonicalMetadata, err := normalizeRunObject(metadata, 4096)
	if err != nil || !runMetadataFieldsAllowed(canonicalMetadata) {
		return RunAdmissionResult{}, agenttypes.NewInvalidArgument("metadata", "Metadata must be a bounded object without reserved authority fields")
	}
	limits := map[string]any{}
	for _, field := range []struct {
		name    string
		value   *int64
		maximum int64
		zero    bool
	}{
		{"max_cost_quota", input.Limits.BudgetQuota, common.MaxQuota, false}, {"max_steps", input.Limits.MaxSteps, 64, false},
		{"max_model_calls", input.Limits.MaxModelCalls, 1, false}, {"max_tool_calls", input.Limits.MaxToolCalls, 0, true}, {"timeout_seconds", input.Limits.MaxWallSeconds, 300, false},
	} {
		if field.value == nil {
			continue
		}
		if *field.value < 0 || !field.zero && *field.value == 0 || *field.value > field.maximum {
			return RunAdmissionResult{}, agenttypes.NewInvalidArgument("limits", "Limits must be bounded and can only reduce the version limits")
		}
		limits[field.name] = strconv.FormatInt(*field.value, 10)
	}
	intent, err := common.Marshal(map[string]any{"agent_id": strconv.FormatInt(agentID, 10), "version_id": strconv.FormatInt(input.VersionID, 10), "draft_revision": strconv.FormatInt(input.DraftRevision, 10), "funding_token_id": strconv.FormatInt(input.FundingTokenID, 10), "input": common.RawMessage(canonicalInput), "metadata": common.RawMessage(canonicalMetadata), "limits": limits, "mode": mode, "admission": "execution"})
	if err != nil {
		return RunAdmissionResult{}, agenttypes.NewError(agenttypes.InternalError, nil)
	}
	key, digest := sha256.Sum256([]byte(input.IdempotencyKey)), sha256.Sum256(intent)
	keyDigest, intentDigest := hex.EncodeToString(key[:]), hex.EncodeToString(digest[:])
	var result RunAdmissionResult
	err = repository.WithAdmission(ctx, workspaceID, RunAdmissionReference{AgentID: agentID, VersionID: input.VersionID, DraftRevision: input.DraftRevision, FundingTokenID: input.FundingTokenID, Mode: mode, Limits: input.Limits}, func(tx RunAdmissionTransaction, _ LockedRunAdmission) error {
		result = RunAdmissionResult{}
		replay, err := tx.FindReceipt(keyDigest, intentDigest)
		if err != nil {
			return err
		}
		if replay != nil {
			if !replay.RequestMatches {
				return agenttypes.NewError(agenttypes.IdempotencyConflict, nil)
			}
			result = RunAdmissionResult{Run: replay.Run, IdempotencyExpiresAt: replay.ExpiresAt, Replayed: true}
			return nil
		}
		schema, err := tx.InputSchema()
		if err != nil {
			return err
		}
		if !runInputMatchesSchema(object, schema) {
			return agenttypes.NewInvalidArgument("input", "Input does not satisfy the fixed version schema")
		}
		receipt, err := tx.AppendRun(string(canonicalInput), string(canonicalMetadata), intentDigest)
		if err != nil {
			return err
		}
		expires, err := tx.SaveReceipt(keyDigest, intentDigest, receipt)
		if err != nil {
			return err
		}
		if err := tx.AuditCreation(receipt.ID, requestID); err != nil {
			return err
		}
		result = RunAdmissionResult{Run: receipt, IdempotencyExpiresAt: expires}
		return nil
	})
	if err != nil {
		return RunAdmissionResult{}, err
	}
	return result, nil
}
