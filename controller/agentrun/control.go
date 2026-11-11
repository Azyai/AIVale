package agentrun

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	rundto "github.com/QuantumNous/new-api/dto/agentrun"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type ControlRepositoryBinder func(*gin.Context) (application.RunControlRepository, error)
type ControlHandlers struct{ bind ControlRepositoryBinder }

func NewControlHandlers(bind ControlRepositoryBinder) *ControlHandlers {
	return &ControlHandlers{bind: bind}
}

// Cancel admits only a reason. Repeating the command obtains the current
// durable state after fresh authorization, without a replay credential.
func (handlers *ControlHandlers) Cancel(c *gin.Context) {
	defer agentapi.Recover(c)
	requestID := agentapi.RequestID(c)
	workspaceID, runID, err := runReference(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.Request.ContentLength > 8*1024 {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.PayloadTooLarge, nil))
		return
	}
	if c.Request.Body != nil {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8*1024)
	}
	fields, err := agentapi.ReadJSONObject(c, "reason")
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	var reason string
	if err := common.Unmarshal(fields["reason"], &reason); err != nil {
		agentapi.WriteError(c, agenttypes.NewInvalidArgument("reason", "Reason must be a JSON string"))
		return
	}
	if handlers == nil || handlers.bind == nil {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
		return
	}
	repository, err := handlers.bind(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	result, err := application.CancelRun(c.Request.Context(), workspaceID, runID, reason, requestID, repository)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentapi.WriteSuccess(c, http.StatusAccepted, "ACCEPTED", rundto.RunCancellationReceipt{
		ID: decimal(result.RunID), Status: result.Status, UpdatedAt: result.UpdatedAt,
		CancelRequestedAt: result.CancelRequestedAt, Links: runLinks(workspaceID, result.RunID),
	})
}
