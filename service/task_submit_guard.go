package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
)

const submitGuardKey = "internal_task_submit_guard"

// Request-local only. The database receipt, not these flags, owns the funds.
type TaskSubmitGuard struct {
	Receipt     model.TaskSubmitReview
	Binding     string
	Attempted   bool
	Reserved    bool
	Existing    bool
	ReserveErr  error
	Rejection   bool
	VendorState string
	ResultURL   string
}

// Bind polling to the same single upstream account, endpoint and proxy.
// Salt the private comparison value per task. Never store the raw inputs.
func wanChannelBinding(reviewID, base, proxy, key string) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{reviewID, base, proxy, key}, "\x00")))
	return hex.EncodeToString(sum[:])
}

func SubmitGuard(c *gin.Context) *TaskSubmitGuard {
	if c == nil {
		return nil
	}
	value, _ := c.Get(submitGuardKey)
	guard, _ := value.(*TaskSubmitGuard)
	return guard
}

// Opt in by exact plugin identity. This receipt protocol is specific to Wan.
// A future version or incompatible billing/configuration must fail closed.
func GuardWanSubmission(c *gin.Context, info *relaycommon.RelayInfo, pluginKey, platform string) error {
	const key = "vstecs-wan3"
	if pluginKey != key && platform != key {
		return nil
	}
	if err := model.VerifyReviewTokenPolicy(model.DB.WithContext(c.Request.Context())); err != nil {
		return errors.New("unable to verify Wan billing policy")
	}
	mode, configured := os.LookupEnv("VSTECS_WAN3_SUBMIT_REVIEW")
	if !configured || mode == "false" {
		return nil
	}
	invalid := errors.New("incompatible guarded Wan submission or pricing")
	snapshot := TaskExecutionSnapshotFromContext(c)
	snap := info.TieredBillingSnapshot
	if mode != "true" || pluginKey != key || platform != key || info.ChannelMeta == nil ||
		info.ChannelType != constant.ChannelTypeTaskPlugin || info.ChannelIsMultiKey || info.ApiKey == "" ||
		info.ChannelSetting.TaskPluginKey != key || info.OriginModelName != "jj/wan3.0-video" ||
		snapshot == nil || snapshot.TaskPlugin == nil || snapshot.TaskPlugin.Key != key ||
		snapshot.TaskPlugin.Version != "1.0.2" || info.Billing != nil || info.IsPlayground || info.IsAccountWallet || info.IsStream ||
		info.TokenId <= 0 || info.QuotaClamp != nil || info.PriceData.FreeModel || info.PriceData.Quota <= 0 ||
		snap == nil || !snap.TaskUsageBilling || !billingexpr.UsedUsageKeys(snap.ExprString)["seconds"] ||
		snap.UsageFacts["resolution"] != "720P" || snap.UsageFacts["request_count"] != float64(1) {
		return invalid
	}
	seconds, ok := snap.UsageFacts["seconds"].(float64)
	if !ok || seconds < 2 || seconds > 30 || seconds != float64(int(seconds)) {
		return invalid
	}
	c.Set(submitGuardKey, &TaskSubmitGuard{
		Binding: wanChannelBinding(info.PublicTaskID, info.ChannelBaseUrl, info.ChannelSetting.Proxy, info.ApiKey),
		Receipt: model.TaskSubmitReview{
			ReviewID: info.PublicTaskID, SourceRequest: info.RequestId,
			UserID: info.UserId, TokenID: info.TokenId, TokenUnlimited: info.TokenUnlimited,
			ChannelID: info.ChannelId, PluginKey: key, PluginVersion: snapshot.TaskPlugin.Version,
			ModelName: info.OriginModelName, GroupName: info.UsingGroup, Quota: info.PriceData.Quota,
			GroupRatio: snap.GroupRatio, QuotaPerUnit: snap.QuotaPerUnit, ExprHash: snap.ExprHash,
			Seconds: int(seconds), Resolution: "720P", SiteID: c.GetInt("site_id"),
		},
	})
	info.ForcePreConsume = true
	info.BillingSource = BillingSourceWallet
	return nil
}

// Execute only at the last local boundary before Client.Do. The deadline
// includes DB wait time and must be shorter than crash recovery's grace.
func (g *TaskSubmitGuard) Dispatch(req *http.Request, info *relaycommon.RelayInfo) error {
	const maxJSON = 1 << 20
	root := strings.TrimSuffix(strings.TrimRight(strings.TrimSpace(info.ChannelBaseUrl), "/"), "/v1")
	if g.Attempted || req.Method != http.MethodPost || req.URL.Scheme != "https" || req.URL.User != nil ||
		req.URL.RawQuery != "" || req.URL.String() != root+"/v1/videos" ||
		req.Header.Get("Content-Type") != "application/json" || req.Header.Get("Content-Encoding") != "" ||
		req.Body == nil || req.ContentLength <= 0 || req.ContentLength > maxJSON {
		return model.ErrTaskReviewInvalid
	}
	g.Attempted = true
	// Check the exact bytes that will be sent. No adapter rebuild or
	// re-serialization is permitted between this check and Client.Do.
	raw, err := io.ReadAll(io.LimitReader(req.Body, maxJSON+1))
	req.Body.Close()
	if err != nil || int64(len(raw)) != req.ContentLength {
		return model.ErrTaskReviewInvalid
	}
	fields, err := common.UnmarshalJSONObjectStrict(raw)
	var prompt, modelName, size string
	if err != nil || len(fields) != 4 || string(fields["duration"]) != strconv.Itoa(g.Receipt.Seconds) ||
		common.Unmarshal(fields["model"], &modelName) != nil || modelName != "wan3.0-video" ||
		common.Unmarshal(fields["size"], &size) != nil || size != "1280x720" ||
		common.Unmarshal(fields["prompt"], &prompt) != nil || strings.TrimSpace(prompt) == "" {
		return model.ErrTaskReviewInvalid
	}
	req.Body = io.NopCloser(bytes.NewReader(raw))
	// Suppress duplicate POSTs only during the open decision window.
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s/%d/%d/%d/%s", g.Receipt.PluginKey, info.UserId, info.TokenId, g.Receipt.Seconds, prompt)))
	digest := hex.EncodeToString(sum[:])
	g.Receipt.OpenDigest = &digest
	if err := req.Context().Err(); err != nil {
		return err
	}
	reservation, cancelReservation := context.WithTimeout(req.Context(), 10*time.Second)
	g.ReserveErr = model.BeginTaskSubmitReview(reservation, &g.Receipt)
	cancelReservation()
	if g.ReserveErr != nil {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(req.Context()), 5*time.Second)
		defer cancel()
		if existing, err := model.FindOpenTaskSubmitReview(ctx, &g.Receipt); err == nil {
			// Only this invocation knows it never reached Client.Do. Never
			// release another dispatch just because the payload matched.
			if existing.ReviewID == g.Receipt.ReviewID && existing.SourceRequest == g.Receipt.SourceRequest &&
				existing.Status == "reserved" && existing.ID == g.Receipt.ID && existing.Quota == g.Receipt.Quota {
				g.Receipt, g.Reserved, g.Rejection = *existing, true, true
				g.Receipt.Reason = "not_sent"
			} else {
				g.Receipt, g.Existing = *existing, true
			}
		}
		return g.ReserveErr
	}
	info.FinalPreConsumedQuota = g.Receipt.Quota
	g.Reserved = true
	g.Receipt.Reason = "transport_uncertain"
	return nil
}

func (g *TaskSubmitGuard) Arm(ctx context.Context) error {
	armCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := model.ArmTaskSubmission(armCtx, &g.Receipt); err != nil {
		g.Rejection = true
		g.Receipt.Reason = "not_sent"
		return err
	}
	return nil
}

// A bare HTTP status (including proxy-generated 4xx) cannot establish
// that a billable operation did not take place. Never log error bodies.
func (g *TaskSubmitGuard) ObserveHTTP(status int) {
	g.Receipt.HTTPStatus = status
	g.Receipt.Reason = "http_uncertain"
	if status/100 == 2 {
		g.Receipt.Reason = "receipt_unreadable"
	}
}

var wanReceiptID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._~-]{0,190}$`)

// Inspect the original receipt before v1.0.2 can substitute the public id.
// Reject duplicate keys, conflicting aliases and unsafe numeric conversions.
func (g *TaskSubmitGuard) ObserveReceipt(ctx context.Context, raw []byte) bool {
	fields, err := common.UnmarshalJSONObjectStrict(raw)
	if err != nil {
		return false
	}
	ok := g.observeFields(fields, true)
	if g.Receipt.ProviderID == "" {
		return false
	}
	failed := false
	switch g.VendorState {
	case "failed", "failure", "cancelled", "canceled":
		failed = true
		g.Receipt.Reason = "raw_failure"
	}
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return model.RecordTaskSubmitObservation(writeCtx, &g.Receipt, failed) == nil && ok
}

func (g *TaskSubmitGuard) observeFields(fields map[string]common.RawMessage, requireID bool) bool {
	g.Receipt.Reason = "receipt_id_missing"
	var providerID string
	supplied := false
	for _, field := range []string{"id", "task_id"} {
		value, exists := fields[field]
		if !exists {
			continue
		}
		supplied = true
		if string(value) == "null" {
			continue
		}
		var id string
		if common.Unmarshal(value, &id) != nil {
			var n int64
			if common.Unmarshal(value, &n) != nil || n <= 0 || n > 1<<53-1 {
				return false
			}
			id = strconv.FormatInt(n, 10)
		}
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if !wanReceiptID.MatchString(id) || id == "0" || strings.EqualFold(id, "null") || strings.EqualFold(id, "undefined") ||
			id == g.Receipt.ReviewID || (providerID != "" && providerID != id) {
			g.Receipt.Reason = "receipt_id_invalid"
			return false
		}
		providerID = id
	}
	if providerID == "" && (requireID || supplied) {
		return false
	}
	g.Receipt.ProviderID = providerID
	g.Receipt.Reason = "receipt_unconfirmed"
	var status string
	if common.Unmarshal(fields["status"], &status) != nil {
		return false
	}
	g.VendorState = strings.ToLower(strings.TrimSpace(status))
	if g.VendorState == "completed" || g.VendorState == "succeeded" {
		// Never treat a locally constructed fallback or a stale result
		// from a previous iteration as proof of delivery.
		metadata, err := common.UnmarshalJSONObjectStrict(fields["metadata"])
		if err == nil && common.Unmarshal(metadata["url"], &g.ResultURL) == nil {
			g.ResultURL = strings.TrimSpace(g.ResultURL)
			u, parseErr := url.Parse(g.ResultURL)
			if parseErr != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
				g.ResultURL = ""
			}
		}
	}
	if errField, present := fields["error"]; present && string(errField) != "null" {
		switch g.VendorState {
		case "failed", "failure", "error", "cancelled", "canceled", "expired":
		default:
			return false
		}
	}
	return true
}

func (g *TaskSubmitGuard) Confirm(id string, immediate *relaycommon.TaskInfo) bool {
	if !g.Reserved || id == "" || id != g.Receipt.ProviderID {
		return false
	}
	switch g.VendorState {
	case "failed", "failure", "cancelled", "canceled":
		if immediate == nil || immediate.Status != model.TaskStatusFailure {
			return false
		}
		g.Rejection = true
	case "completed", "succeeded":
		if immediate == nil || immediate.Status != model.TaskStatusSuccess || g.ResultURL == "" || immediate.Url != g.ResultURL {
			return false
		}
	case "queued", "pending", "in_progress", "processing", "running":
		if immediate != nil {
			return false
		}
	default:
		return false
	}
	return true
}
