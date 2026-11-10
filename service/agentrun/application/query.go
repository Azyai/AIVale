package application

import (
	"context"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// A repository is bound to a verified session or model-token identity. Every
// operation, including each Events batch, must recheck current authorization.
type RunQueryRepository interface {
	List(context.Context, int64, RunListQuery) (RunPage, error)
	Detail(context.Context, int64, int64) (RunDetail, error)
	Events(context.Context, int64, int64, int64, int) (RunEventBatch, error)
}

type RunListQuery struct {
	Page            agenttypes.PageQuery
	AgentID, UserID *int64
	Status, Mode    string
	From, To        *int64
}

type RunSummary struct {
	ID, WorkspaceID, AgentID, AgentVersionID, CreatedBy int64
	Status, Mode, UsageState                            string
	CreatedAt                                           int64
	StartedAt, FinishedAt                               *int64
	StepCount, ModelCallCount, ToolCallCount            int64
	ErrorCode                                           *agenttypes.ErrorCode
}

type RunLimits struct {
	MaxSteps, MaxModelCalls, MaxToolCalls, TimeoutSeconds, MaxCostQuota int64
}

type RunDetail struct {
	RunSummary
	CallerTokenID, FundingTokenID *int64
	Limits                        RunLimits
	ConsumedQuota, ReservedQuota  *int64
	ResultText                    *string
	ContentAllowed, UsageAllowed  bool
}

type RunPage struct {
	Items       []RunSummary
	Total, Page int64
	PageSize    int
}

// RetainedAfterSeq is an explicit durable pruning watermark, never inferred
// from gaps. ThroughSeq includes scanned rows hidden from this reader.
type RunEventBatch struct {
	RunID, LastSeq, RetainedAfterSeq, ThroughSeq int64
	Terminal                                     bool
	Events                                       []RunEvent
}

// Events intentionally contain no raw journal payload, credentials, model
// content, private call identifiers, hashes or worker fencing information.
type RunEvent struct {
	Seq, CreatedAt                                  int64
	Type                                            string
	StepID                                          *int64
	Status, StepStatus, CallState, ReservationState string
	ErrorCode                                       *agenttypes.ErrorCode
}

func ListRuns(ctx context.Context, workspaceID int64, query RunListQuery, repository RunQueryRepository) (RunPage, error) {
	if ctx == nil || repository == nil {
		return RunPage{}, queryInternalError()
	}
	if workspaceID <= 0 {
		return RunPage{}, agenttypes.NewInvalidArgument("workspace_id", "A workspace is required")
	}
	if _, err := query.Page.Offset(); err != nil {
		return RunPage{}, err
	}
	if query.AgentID != nil && *query.AgentID <= 0 || query.UserID != nil && *query.UserID <= 0 ||
		query.Status != "" && !validRunStatus(query.Status) || query.Mode != "" && query.Mode != "production" && query.Mode != "debug" ||
		query.From != nil && !validRunTime(*query.From) || query.To != nil && !validRunTime(*query.To) ||
		query.From != nil && query.To != nil && *query.From > *query.To {
		return RunPage{}, agenttypes.NewInvalidArgument("query", "Run filters are invalid")
	}
	page, err := repository.List(ctx, workspaceID, query)
	if err != nil {
		return RunPage{}, err
	}
	if page.Page != query.Page.Page() || page.PageSize != query.Page.PageSize() {
		return RunPage{}, queryInternalError()
	}
	validated, err := agenttypes.NewPage(page.Items, page.Total, query.Page)
	if err != nil {
		return RunPage{}, err
	}
	for _, run := range validated.Items {
		if !validRunSummary(run) || run.WorkspaceID != workspaceID {
			return RunPage{}, queryInternalError()
		}
	}
	page.Items = validated.Items
	return page, nil
}

func GetRun(ctx context.Context, workspaceID, runID int64, repository RunQueryRepository) (RunDetail, error) {
	if ctx == nil || repository == nil {
		return RunDetail{}, queryInternalError()
	}
	if workspaceID < 0 || runID <= 0 {
		return RunDetail{}, agenttypes.NewInvalidArgument("run_id", "Run reference is invalid")
	}
	detail, err := repository.Detail(ctx, workspaceID, runID)
	if err != nil {
		return RunDetail{}, err
	}
	if detail.ID != runID || workspaceID > 0 && detail.WorkspaceID != workspaceID || !validRunSummary(detail.RunSummary) ||
		detail.CallerTokenID != nil && *detail.CallerTokenID <= 0 || detail.FundingTokenID != nil && *detail.FundingTokenID <= 0 ||
		detail.Limits.MaxSteps < 1 || detail.Limits.MaxSteps > 64 || detail.Limits.MaxModelCalls < 1 || detail.Limits.MaxModelCalls > 1 ||
		detail.Limits.MaxToolCalls != 0 || detail.Limits.TimeoutSeconds < 1 || detail.Limits.TimeoutSeconds > 300 ||
		detail.Limits.MaxCostQuota < 0 || detail.Limits.MaxCostQuota > common.MaxQuota {
		return RunDetail{}, queryInternalError()
	}
	if !detail.ContentAllowed {
		detail.ResultText = nil
	}
	if !detail.UsageAllowed {
		detail.ConsumedQuota, detail.ReservedQuota = nil, nil
		detail.CallerTokenID, detail.FundingTokenID = nil, nil
	}
	for _, quota := range []*int64{detail.ConsumedQuota, detail.ReservedQuota} {
		if quota != nil && (*quota < 0 || *quota > common.MaxQuota) {
			return RunDetail{}, queryInternalError()
		}
	}
	if detail.ResultText != nil && (!utf8.ValidString(*detail.ResultText) || strings.ContainsRune(*detail.ResultText, 0)) {
		return RunDetail{}, queryInternalError()
	}
	if detail.ResultText != nil && len(*detail.ResultText) > 32*1024 {
		return RunDetail{}, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	return detail, nil
}

func ReadRunEvents(ctx context.Context, workspaceID, runID, afterSeq int64, limit int, repository RunQueryRepository) (RunEventBatch, error) {
	if ctx == nil || repository == nil {
		return RunEventBatch{}, queryInternalError()
	}
	if workspaceID < 0 || runID <= 0 || afterSeq < 0 || afterSeq > agenttypes.MaxSafeInteger || limit < 1 || limit > 100 {
		return RunEventBatch{}, agenttypes.NewInvalidArgument("cursor", "Event cursor is invalid")
	}
	batch, err := repository.Events(ctx, workspaceID, runID, afterSeq, limit)
	if err != nil {
		return RunEventBatch{}, err
	}
	if batch.RunID != runID || batch.LastSeq < 0 || batch.LastSeq > agenttypes.MaxSafeInteger || batch.RetainedAfterSeq < 0 ||
		batch.RetainedAfterSeq > batch.LastSeq || batch.ThroughSeq < 0 || batch.ThroughSeq > batch.LastSeq || len(batch.Events) > limit {
		return RunEventBatch{}, queryInternalError()
	}
	if afterSeq > batch.LastSeq {
		return RunEventBatch{}, agenttypes.NewInvalidArgument("cursor", "Event cursor is ahead of the journal")
	}
	if afterSeq < batch.RetainedAfterSeq {
		return RunEventBatch{}, agenttypes.NewError(agenttypes.EventCursorExpired, nil)
	}
	if batch.ThroughSeq < afterSeq {
		return RunEventBatch{}, queryInternalError()
	}
	previous := afterSeq
	for _, event := range batch.Events {
		if event.Seq <= previous || event.Seq > batch.ThroughSeq || !validRunTime(event.CreatedAt) || !validRunEventType(event.Type) ||
			event.StepID != nil && *event.StepID <= 0 || event.Status != "" && !validRunStatus(event.Status) ||
			!validFixedValue(event.StepStatus, "pending", "running", "waiting_approval", "succeeded", "failed", "cancelled", "skipped", "outcome_unknown") ||
			!validFixedValue(event.CallState, "prepared", "dispatched", "responded", "settled", "outcome_unknown", "rejected") ||
			!validFixedValue(event.ReservationState, "reserved", "settled", "released", "outcome_unknown") || !validRunError(event.ErrorCode) {
			return RunEventBatch{}, queryInternalError()
		}
		previous = event.Seq
	}
	if batch.Events == nil {
		batch.Events = []RunEvent{}
	}
	return batch, nil
}

// Cursor inputs must already have been checked for duplicate query/header
// values by the HTTP boundary. Omitted cursors start before the first event.
func ParseRunEventCursor(runID int64, afterSeq, lastEventID *string) (int64, error) {
	invalid := func() (int64, error) {
		return 0, agenttypes.NewInvalidArgument("cursor", "A canonical cursor for this Run is required")
	}
	if runID <= 0 {
		return invalid()
	}
	var after, header int64
	if afterSeq != nil {
		var ok bool
		after, ok = parseRunSequence(*afterSeq, true)
		if !ok {
			return invalid()
		}
	}
	if lastEventID != nil {
		parts := strings.Split(*lastEventID, ":")
		if len(parts) != 2 || parts[0] != strconv.FormatInt(runID, 10) {
			return invalid()
		}
		var ok bool
		header, ok = parseRunSequence(parts[1], false)
		if !ok || afterSeq != nil && header != after {
			return invalid()
		}
		return header, nil
	}
	return after, nil
}

func parseRunSequence(value string, zero bool) (int64, bool) {
	if zero && value == "0" {
		return 0, true
	}
	if len(value) < 1 || len(value) > 16 || value[0] < '1' || value[0] > '9' {
		return 0, false
	}
	for _, digit := range []byte(value) {
		if digit < '0' || digit > '9' {
			return 0, false
		}
	}
	parsed, err := strconv.ParseInt(value, 10, 64)
	return parsed, err == nil && parsed <= agenttypes.MaxSafeInteger
}

func validRunSummary(run RunSummary) bool {
	return run.ID > 0 && run.WorkspaceID > 0 && run.AgentID > 0 && run.AgentVersionID > 0 && run.CreatedBy > 0 && validRunStatus(run.Status) &&
		(run.Mode == "production" || run.Mode == "debug") && validFixedValue(run.UsageState, "pending", "partial", "final", "reconciliation_required") && run.UsageState != "" &&
		validRunTime(run.CreatedAt) && (run.StartedAt == nil || validRunTime(*run.StartedAt)) && (run.FinishedAt == nil || validRunTime(*run.FinishedAt)) &&
		run.StepCount >= 0 && run.StepCount <= agenttypes.MaxSafeInteger && run.ModelCallCount >= 0 && run.ModelCallCount <= agenttypes.MaxSafeInteger &&
		run.ToolCallCount >= 0 && run.ToolCallCount <= agenttypes.MaxSafeInteger && validRunError(run.ErrorCode)
}

func validRunTime(value int64) bool { return value >= 0 && value <= agenttypes.MaxSafeInteger }
func validRunStatus(value string) bool {
	return validFixedValue(value, "queued", "running", "waiting_approval", "cancelling", "succeeded", "failed", "cancelled", "timed_out") && value != ""
}
func validFixedValue(value string, values ...string) bool {
	if value == "" {
		return true
	}
	for _, candidate := range values {
		if value == candidate {
			return true
		}
	}
	return false
}
func validRunError(code *agenttypes.ErrorCode) bool {
	return code == nil || agenttypes.NewError(*code, nil).Code() == *code
}
func validRunEventType(value string) bool {
	if len(value) < 1 || len(value) > 64 || value[0] < 'a' || value[0] > 'z' {
		return false
	}
	for _, b := range []byte(value) {
		if !(b >= 'a' && b <= 'z' || b >= '0' && b <= '9' || b == '_' || b == '.') {
			return false
		}
	}
	return true
}
func queryInternalError() error { return agenttypes.NewError(agenttypes.InternalError, nil) }
