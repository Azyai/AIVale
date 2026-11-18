package agentrun

import (
	"bytes"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	rundto "github.com/QuantumNous/new-api/dto/agentrun"
	"github.com/QuantumNous/new-api/pkg/agentapi"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/gin-gonic/gin"
)

type AdmissionRepositoryBinder func(*gin.Context) (application.RunAdmissionRepository, error)
type AdmissionHandlers struct{ bind AdmissionRepositoryBinder }

func NewAdmissionHandlers(bind AdmissionRepositoryBinder) *AdmissionHandlers {
	return &AdmissionHandlers{bind: bind}
}

func (handlers *AdmissionHandlers) Create(c *gin.Context) { handlers.admit(c, false) }
func (handlers *AdmissionHandlers) Debug(c *gin.Context)  { handlers.admit(c, true) }
func (handlers *AdmissionHandlers) Instructions(c *gin.Context) {
	c.Set("agent_instruction_generation", true)
	handlers.admit(c, true)
}

func (handlers *AdmissionHandlers) admit(c *gin.Context, debug bool) {
	defer agentapi.Recover(c)
	requestID := agentapi.RequestID(c)
	workspaceID, err := workspaceReference(c, debug)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	agentID, err := agentapi.ParseID(c.Param("agent_id"))
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	key, err := agentapi.ReadIdempotencyKey(c)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	allowed := []string{"version_id", "input", "limits", "metadata"}
	if workspaceID > 0 {
		allowed = append(allowed, "funding_token_id")
	}
	if debug {
		allowed = []string{"draft_revision", "input", "funding_token_id", "limits", "metadata"}
	}
	if c.Request.ContentLength > 60*1024 {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.PayloadTooLarge, nil))
		return
	}
	if c.Request.Body != nil {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 60*1024)
	}
	fields, err := agentapi.ReadJSONObject(c, allowed...)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	input, err := admissionInput(fields, key, workspaceID > 0, debug)
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if c.GetBool("agent_instruction_generation") {
		object, e := common.UnmarshalJSONObjectStrict(input.InputJSON)
		var text, name string
		if e != nil || len(object) != 2 || common.Unmarshal(object["text"], &text) != nil || common.Unmarshal(object["model"], &name) != nil || strings.TrimSpace(text) == "" || len(text) > 12000 || strings.TrimSpace(name) == "" || len(name) > 256 {
			agentapi.WriteError(c, agenttypes.NewInvalidArgument("input", "Describe the Agent and select a model"))
			return
		}
		c.Set("agent_instruction_model", name)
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
	var result application.RunAdmissionResult
	if debug {
		result, err = application.AdmitDebugRun(c.Request.Context(), workspaceID, agentID, input, requestID, repository)
	} else {
		result, err = application.AdmitRun(c.Request.Context(), workspaceID, agentID, input, requestID, repository)
	}
	if err != nil {
		agentapi.WriteError(c, err)
		return
	}
	if result.Run.ID <= 0 || result.Run.AgentID != agentID || result.Run.AgentVersionID <= 0 || result.Run.CreatedAt < 0 ||
		result.Run.CreatedAt > agenttypes.MaxSafeInteger || result.IdempotencyExpiresAt < 0 || result.IdempotencyExpiresAt > agenttypes.MaxSafeInteger ||
		(debug && result.Run.Mode != "debug") || (!debug && result.Run.Mode != "production") || result.Run.Status != "queued" {
		agentapi.WriteError(c, agenttypes.NewError(agenttypes.InternalError, nil))
		return
	}
	c.Header("Idempotency-Key-Expires-At", decimal(result.IdempotencyExpiresAt))
	links := runLinks(workspaceID, result.Run.ID)
	c.Header("Location", links.Run)
	agentapi.WriteSuccess(c, http.StatusAccepted, "ACCEPTED", rundto.RunAdmissionReceipt{
		ID: decimal(result.Run.ID), AgentID: decimal(result.Run.AgentID), AgentVersionID: decimal(result.Run.AgentVersionID), Status: result.Run.Status,
		Mode: result.Run.Mode, CreatedAt: result.Run.CreatedAt, Links: links,
	})
}

func admissionInput(fields map[string]common.RawMessage, key string, management, debug bool) (application.RunAdmissionInput, error) {
	input := application.RunAdmissionInput{IdempotencyKey: key}
	var err error
	input.InputJSON = fields["input"]
	if len(input.InputJSON) > 32*1024 {
		return input, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	if _, err := common.UnmarshalJSONObjectStrict(input.InputJSON); err != nil {
		return input, agenttypes.NewInvalidArgument("input", "Input must be a JSON object")
	}
	if raw, present := fields["version_id"]; present {
		input.VersionID, err = agentapi.ParseJSONID(raw)
		if err != nil {
			return input, err
		}
	}
	if raw, present := fields["funding_token_id"]; management && present {
		input.FundingTokenID, err = agentapi.ParseJSONID(raw)
		if err != nil {
			return input, err
		}
	}
	if debug {
		raw, present := fields["draft_revision"]
		if !present {
			return input, agenttypes.NewInvalidArgument("draft_revision", "A draft revision is required")
		}
		input.DraftRevision, err = agentapi.ParseJSONRevision(raw)
		if err != nil {
			return input, err
		}
	}
	if raw, present := fields["metadata"]; present {
		if len(raw) > 4096 {
			return input, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
		if _, err := common.UnmarshalJSONObjectStrict(raw); err != nil {
			return input, agenttypes.NewInvalidArgument("metadata", "Metadata must be a JSON object")
		}
		input.MetadataJSON = raw
	}
	if raw, present := fields["limits"]; present {
		limits, err := common.UnmarshalJSONObjectStrict(raw)
		if err != nil || len(limits) == 0 {
			return input, agenttypes.NewInvalidArgument("limits", "Limits must be a nonempty object")
		}
		for name, value := range limits {
			var target **int64
			switch name {
			case "max_cost_quota":
				target = &input.Limits.BudgetQuota
			case "max_steps":
				target = &input.Limits.MaxSteps
			case "max_model_calls":
				target = &input.Limits.MaxModelCalls
			case "max_tool_calls":
				target = &input.Limits.MaxToolCalls
			case "timeout_seconds":
				target = &input.Limits.MaxWallSeconds
			default:
				return input, agenttypes.NewInvalidArgument("limits", "Limits contain an unsupported field")
			}
			parsed, err := admissionLimit(value, name == "max_cost_quota")
			if err != nil {
				return input, err
			}
			*target = &parsed
		}
	}
	return input, nil
}

func admissionLimit(raw common.RawMessage, quota bool) (int64, error) {
	value := string(bytes.TrimSpace(raw))
	if quota {
		if len(raw) > 116 || common.Unmarshal(raw, &value) != nil {
			return 0, agenttypes.NewInvalidArgument("limits", "Quota limits must be decimal strings")
		}
	}
	if len(value) == 0 || len(value) > 19 || value != "0" && (value[0] < '1' || value[0] > '9') {
		return 0, agenttypes.NewInvalidArgument("limits", "Limits must be canonical nonnegative integers")
	}
	for _, digit := range []byte(value) {
		if digit < '0' || digit > '9' {
			return 0, agenttypes.NewInvalidArgument("limits", "Limits must be canonical nonnegative integers")
		}
	}
	parsed, err := strconv.ParseInt(value, 10, 64)
	maximum := agenttypes.MaxSafeInteger
	if quota {
		maximum = common.MaxQuota
	}
	if err != nil || parsed > maximum {
		return 0, agenttypes.NewInvalidArgument("limits", "Limits exceed the supported range")
	}
	return parsed, nil
}
