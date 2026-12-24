package service

import (
	"context"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/relay/channel/task/taskcommon"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
)

type reviewedVideoAdaptor interface {
	TaskPollingAdaptor
	FetchReviewedTask(context.Context, string, string, *model.Task, string) (*http.Response, error)
}

// Use the task's own channel and row. Provider IDs are not globally unique.
func pollReviewedVideos(ctx context.Context, tasks []*model.Task) {
	for i, task := range tasks {
		if ctx.Err() != nil {
			return
		}
		if err := pollReviewedVideo(ctx, task); err != nil && !errors.Is(err, model.ErrTaskReviewConflict) {
			logger.LogWarn(ctx, "reviewed video transition needs inspection: "+task.TaskID)
		}
		if i+1 < len(tasks) {
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Second):
			}
		}
	}
}

func holdReviewedPoll(ctx context.Context, task *model.Task, reason string) error {
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	err := model.RecordReviewedPoll(writeCtx, task, model.TaskStatusReview, "", "", reason)
	if err != nil && !errors.Is(err, model.ErrTaskReviewConflict) {
		logger.LogWarn(ctx, "unable to persist video review: "+task.TaskID)
	}
	return err
}

func pollReviewedVideo(ctx context.Context, task *model.Task) error {
	id := task.PrivateData.UpstreamTaskID
	if task.TaskID != task.PrivateData.SubmitReviewID || string(task.Platform) != "vstecs-wan3" ||
		!wanReceiptID.MatchString(id) || id == task.TaskID {
		return holdReviewedPoll(ctx, task, "poll_identity")
	}
	ch, err := model.GetChannelById(task.ChannelId, true)
	if err != nil || ch == nil || ch.Type != constant.ChannelTypeTaskPlugin ||
		ch.Id != task.ChannelId || ch.ChannelInfo.IsMultiKey || ch.Key == "" || task.PrivateData.Key != "" ||
		ch.GetSetting().TaskPluginKey != string(task.Platform) ||
		task.PrivateData.ReviewBinding != wanChannelBinding(task.TaskID, ch.GetBaseURL(), ch.GetSetting().Proxy, ch.Key) {
		return holdReviewedPoll(ctx, task, "poll_channel")
	}
	adaptor, ok := GetTaskAdaptorFunc(task.Platform).(reviewedVideoAdaptor)
	if !ok {
		return holdReviewedPoll(ctx, task, "poll_plugin")
	}
	info := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{
		ChannelType: ch.Type, ChannelId: ch.Id, ChannelBaseUrl: ch.GetBaseURL(), ChannelSetting: ch.GetSetting(),
	}}
	info.ApiKey = ch.Key
	adaptor.Init(info)
	readCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	resp, err := adaptor.FetchReviewedTask(readCtx, ch.GetBaseURL(), ch.Key, task, ch.GetSetting().Proxy)
	if err != nil || resp == nil {
		if ctx.Err() != nil {
			// An interrupted background GET may be observed again next pass.
			return ctx.Err()
		}
		return holdReviewedPoll(ctx, task, "poll_transport")
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return holdReviewedPoll(ctx, task, "poll_"+classifyPollHTTP(resp.StatusCode))
	}
	const maxResponse = 1 << 20
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponse+1))
	if err != nil || len(body) > maxResponse {
		return holdReviewedPoll(ctx, task, "poll_unreadable")
	}
	// The GET endpoint may omit its id. A supplied id must agree with
	// the original receipt. Require an explicit match for automatic credit.
	fields, err := common.UnmarshalJSONObjectStrict(body)
	var observation TaskSubmitGuard
	observation.Receipt.ReviewID = task.TaskID
	if err != nil || !observation.observeFields(fields, false) ||
		(observation.Receipt.ProviderID != "" && observation.Receipt.ProviderID != id) {
		return holdReviewedPoll(ctx, task, "poll_ambiguous")
	}
	result, err := adaptor.ParseTaskResult(task, resp, body)
	if err != nil || result == nil {
		return holdReviewedPoll(ctx, task, "poll_parser")
	}
	next := model.TaskStatus(result.Status)
	switch observation.VendorState {
	case "queued", "pending":
		if next != model.TaskStatusQueued {
			return holdReviewedPoll(ctx, task, "poll_inconsistent")
		}
		if result.Progress == "" {
			result.Progress = taskcommon.ProgressQueued
		}
	case "running", "processing", "in_progress":
		if next != model.TaskStatusInProgress {
			return holdReviewedPoll(ctx, task, "poll_inconsistent")
		}
		if result.Progress == "" {
			result.Progress = taskcommon.ProgressInProgress
		}
	case "completed", "succeeded":
		if next != model.TaskStatusSuccess || observation.ResultURL == "" || result.Url != observation.ResultURL {
			return holdReviewedPoll(ctx, task, "poll_result_missing")
		}
	case "failed", "failure", "cancelled", "canceled":
		if next != model.TaskStatusFailure || observation.Receipt.ProviderID != id {
			return holdReviewedPoll(ctx, task, "poll_failure_unconfirmed")
		}
	default:
		return holdReviewedPoll(ctx, task, "poll_unknown")
	}
	writeCtx, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer stop()
	if err := model.RecordReviewedPoll(writeCtx, task, next, result.Progress, result.Url, ""); err != nil {
		return err
	}
	if next == model.TaskStatusSuccess || next == model.TaskStatusFailure {
		task.Status, task.FinishTime = next, time.Now().Unix()
		perfmetrics.RecordTaskResult(task, result)
	}
	return nil
}
