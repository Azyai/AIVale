package agentrun

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/QuantumNous/new-api/common"
	rundto "github.com/QuantumNous/new-api/dto/agentrun"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

const (
	runStreamDuration          = 60 * time.Second
	runStreamWriteTimeout      = 5 * time.Second
	runStreamPollInterval      = time.Second
	runStreamHeartbeatInterval = 15 * time.Second
	runStreamBatchSize         = 100
)

// Events is an observation channel. Disconnecting or timing out this HTTP
// request never cancels the durable Run or changes its execution lease.
func (handlers *QueryHandlers) Events(c *gin.Context) {
	streaming := false
	var output *runStreamWriter
	defer func() {
		if recover() != nil {
			if streaming && output != nil {
				output.problem(agenttypes.NewError(agenttypes.InternalError, nil))
			} else {
				agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
			}
		}
	}()
	agentapi.RequestID(c)
	workspaceID, runID, err := runReference(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	after, err := readRunEventCursor(c, runID)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	repository, err := handlers.repository(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), runStreamDuration)
	defer cancel()
	batch, err := application.ReadRunEvents(ctx, workspaceID, runID, after, runStreamBatchSize, repository)
	if err != nil {
		if agenttypes.NormalizeError(err).Code() == agenttypes.EventCursorExpired {
			c.Header("Link", "<"+runLinks(workspaceID, runID).Run+">; rel=\"alternate\"")
		}
		agentapi.WriteError(c, err)
		return
	}
	deadline, _ := ctx.Deadline()
	output = &runStreamWriter{context: ctx, writer: c.Writer, control: http.NewResponseController(c.Writer), deadline: deadline}
	// Refuse unsupported transports before sending headers. A per-write and
	// whole-stream deadline must remain enforceable for slow readers.
	if err := output.setDeadline(); err != nil {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
		return
	}
	defer output.control.SetWriteDeadline(time.Time{})
	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-store, no-transform")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)
	c.Abort()
	streaming = true
	if err := output.frame(": connected\n\n"); err != nil {
		return
	}
	lastHeartbeat := time.Now()
	for {
		for _, event := range batch.Events {
			if err := output.event(runID, event); err != nil {
				return
			}
		}
		after = batch.ThroughSeq
		if batch.Terminal && after >= batch.LastSeq {
			return
		}
		if after >= batch.LastSeq {
			timer := time.NewTimer(runStreamPollInterval)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
		// This call deliberately performs fresh repository authorization; a
		// previously admitted subscription is never an authorization cache.
		batch, err = application.ReadRunEvents(ctx, workspaceID, runID, after, runStreamBatchSize, repository)
		if err != nil {
			if ctx.Err() == nil {
				output.problem(err)
			}
			return
		}
		if time.Since(lastHeartbeat) >= runStreamHeartbeatInterval {
			if err := output.frame(": heartbeat\n\n"); err != nil {
				return
			}
			lastHeartbeat = time.Now()
		}
	}
}

func readRunEventCursor(c *gin.Context, runID int64) (int64, error) {
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil || len(values) > 1 || c.Request.URL.ForceQuery && c.Request.URL.RawQuery == "" {
		return 0, invalidQuery()
	}
	var after *string
	for key, entries := range values {
		if key != "after_seq" || len(entries) != 1 {
			return 0, invalidQuery()
		}
		after = &entries[0]
	}
	headers := c.Request.Header.Values("Last-Event-ID")
	if len(headers) > 1 {
		return 0, invalidQuery()
	}
	var last *string
	if len(headers) == 1 {
		if len(headers[0]) > 36 {
			return 0, invalidQuery()
		}
		last = &headers[0]
	}
	return application.ParseRunEventCursor(runID, after, last)
}

type runStreamWriter struct {
	context  context.Context
	writer   http.ResponseWriter
	control  *http.ResponseController
	deadline time.Time
}

func (stream *runStreamWriter) setDeadline() error {
	if err := stream.context.Err(); err != nil {
		return err
	}
	deadline := time.Now().Add(runStreamWriteTimeout)
	if stream.deadline.Before(deadline) {
		deadline = stream.deadline
	}
	return stream.control.SetWriteDeadline(deadline)
}

func (stream *runStreamWriter) frame(frame string) error {
	if err := stream.setDeadline(); err != nil {
		return err
	}
	if _, err := stream.writer.Write([]byte(frame)); err != nil {
		return err
	}
	return stream.control.Flush()
}

func (stream *runStreamWriter) event(runID int64, event application.RunEvent) error {
	encoded, err := common.Marshal(rundto.RunEvent{
		SchemaVersion: 1, RunID: decimal(runID), Seq: event.Seq, Type: event.Type, CreatedAt: event.CreatedAt, StepID: decimalPointer(event.StepID),
		Payload: rundto.RunEventPayload{Status: event.Status, StepStatus: event.StepStatus, CallState: event.CallState, ReservationState: event.ReservationState, ErrorCode: event.ErrorCode},
	})
	if err != nil {
		return err
	}
	return stream.frame(fmt.Sprintf("id: %s:%s\nevent: %s\ndata: %s\n\n", decimal(runID), decimal(event.Seq), event.Type, encoded))
}

func (stream *runStreamWriter) problem(err error) {
	code := agenttypes.InternalError
	switch agenttypes.NormalizeError(err).Code() {
	case agenttypes.AuthRequired, agenttypes.PermissionDenied, agenttypes.ResourceNotFound:
		code = agenttypes.PermissionDenied
	}
	encoded, encodeErr := common.Marshal(rundto.StreamError{Code: code})
	if encodeErr == nil {
		_ = stream.frame("event: stream.error\ndata: " + string(encoded) + "\n\n")
	}
}
