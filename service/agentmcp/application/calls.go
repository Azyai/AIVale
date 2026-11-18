package application

import (
	"context"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type CallRepository interface {
	AdmitCall(context.Context, int64, int64, int64, agenttypes.MCPCallRequest, string, string, string) (agenttypes.MCPCall, agenttypes.MCPCallTicket, bool, error)
	DispatchCall(context.Context, agenttypes.MCPCallTicket) error
	FinishCall(context.Context, agenttypes.MCPCallTicket, string, *agenttypes.MCPCallResult, *string) error
	Calls(context.Context, int64, int64, int64, int) ([]agenttypes.MCPCall, error)
	Call(context.Context, int64, int64, int64) (agenttypes.MCPCall, error)
}

type Caller interface {
	Invoke(context.Context, string, string, []byte, string, common.RawMessage, func() error) (agenttypes.MCPCallResult, bool, bool, error)
}

// Call executes one explicit administrator-approved call. The connector's
// callback commits a fresh authorization/dispatch fence just before tools/call;
// every HTTP exchange takes place outside a database transaction.
func (service *Service) Call(ctx context.Context, workspaceID, connectionID, toolID int64, input agenttypes.MCPCallRequest, key, requestID string) (agenttypes.MCPCall, error) {
	var empty agenttypes.MCPCall
	if err := service.available(); err != nil {
		return empty, err
	}
	repo, ok := service.repo.(CallRepository)
	caller, supported := service.connector.(Caller)
	if !ok || !supported {
		return empty, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	if !input.Confirmed || input.ExpectedRevision <= 0 || input.ConnectionRevision <= 0 || len(input.SchemaHash) != 64 {
		return empty, agenttypes.NewInvalidArgument("confirmed", "Confirm the exact tool, revision and arguments before calling")
	}
	canonical, err := model.CanonicalAgentMCPObject(string(input.Arguments))
	if err != nil {
		return empty, agenttypes.NewInvalidArgument("arguments", "Arguments must be a bounded JSON object without duplicate fields")
	}
	input.Arguments = common.RawMessage(canonical)
	keyHash, requestHash, err := requestIdentity("mcp.call", key, []any{connectionID, toolID, input})
	if err != nil {
		return empty, err
	}
	receipt, ticket, replay, err := repo.AdmitCall(ctx, workspaceID, connectionID, toolID, input, keyHash, requestHash, requestID)
	if err != nil || replay {
		return receipt, err
	}
	callContext, cancel := context.WithDeadline(ctx, time.UnixMilli(ticket.DeadlineAt-3000))
	defer cancel()
	var result agenttypes.MCPCallResult
	var dispatched, toolError bool
	consume := func(secret []byte) error {
		if err := service.available(); err != nil {
			return err
		}
		var err error
		result, dispatched, toolError, err = caller.Invoke(callContext, ticket.Connection.EndpointURL, ticket.Connection.AuthMode, secret, ticket.Tool.Name, input.Arguments, func() error {
			if err := service.available(); err != nil {
				return err
			}
			return repo.DispatchCall(callContext, ticket)
		})
		return err
	}
	if ticket.Connection.CredentialID == nil {
		err = consume(nil)
	} else if service.credentials == nil {
		err = agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	} else {
		endpoint, _ := url.Parse(ticket.Connection.EndpointURL)
		var networkError error
		err = service.credentials.WithSecretVersion(callContext, workspaceID, *ticket.Connection.CredentialID, strings.ToLower(endpoint.Hostname()), ticket.CredentialVersion, func(secret []byte) error { networkError = consume(secret); return networkError }, requestID)
		if networkError != nil {
			err = networkError
		}
	}
	if err == nil && !toolError && len(result.StructuredContent) > 0 {
		var canonical string
		canonical, err = model.CanonicalAgentMCPObject(string(result.StructuredContent))
		if err == nil {
			result.StructuredContent = common.RawMessage(canonical)
		}
	}
	if err == nil && !toolError && ticket.Tool.OutputSchema != "{}" {
		if len(result.StructuredContent) == 0 || model.ValidateAgentMCPArguments(ticket.Tool.OutputSchema, string(result.StructuredContent)) != nil {
			err = agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
		}
	}
	if err == nil && !toolError {
		encoded, encodeErr := common.Marshal(result)
		if encodeErr != nil || len(encoded) > 64*1024 {
			err = agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
	}
	status, content := "succeeded", &result
	var code *string
	if err != nil || toolError {
		status, content = "failed", nil
		value := string(agenttypes.ToolUpstreamError)
		if err != nil {
			value = string(agenttypes.NormalizeError(err).Code())
			if dispatched {
				status, value = "unknown", string(agenttypes.CallOutcomeUnknown)
			}
		}
		code = &value
	}
	// Save a bounded receipt even if the browser disconnects. This context
	// grants no right to execute another request or read private output.
	finishContext, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	if err := repo.FinishCall(finishContext, ticket, status, content, code); err != nil {
		return empty, err
	}
	return repo.Call(ctx, workspaceID, connectionID, receipt.ID)
}

func (service *Service) Calls(ctx context.Context, workspaceID, connectionID, after int64, limit int) ([]agenttypes.MCPCall, error) {
	if err := service.available(); err != nil {
		return nil, err
	}
	repo, ok := service.repo.(CallRepository)
	if !ok {
		return nil, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return repo.Calls(ctx, workspaceID, connectionID, after, limit)
}

func (service *Service) CallDetail(ctx context.Context, workspaceID, connectionID, callID int64) (agenttypes.MCPCall, error) {
	if err := service.available(); err != nil {
		return agenttypes.MCPCall{}, err
	}
	repo, ok := service.repo.(CallRepository)
	if !ok {
		return agenttypes.MCPCall{}, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return repo.Call(ctx, workspaceID, connectionID, callID)
}
