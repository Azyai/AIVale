package gateway

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

const (
	PreparePath = "/internal/agent/model/prepare"
	InvokePath  = "/internal/agent/model/invoke"
)

// NewHTTPHandler must be mounted on a separate RequireAndVerifyClientCert
// listener. It also checks verified TLS state itself, never proxy headers.
func NewHTTPHandler(broker *application.ModelBroker, workerURI string) (http.Handler, error) {
	identity, err := url.Parse(workerURI)
	if broker == nil || err != nil || identity.Scheme != "spiffe" || identity.Host == "" || identity.User != nil || identity.RawQuery != "" || identity.Fragment != "" {
		return nil, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	owner, ok := strings.CutPrefix(identity.Path, "/agent-worker/")
	if !ok || !agenttypes.RunLeaseOwnerValid(owner) || strings.Contains(owner, "/") || identity.RawPath != "" {
		return nil, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	return &modelBrokerHTTP{broker: broker, workerURI: workerURI, leaseOwner: owner}, nil
}

type modelBrokerHTTP struct {
	broker     *application.ModelBroker
	workerURI  string
	leaseOwner string
}

type modelBrokerWireRequest struct {
	RunID           string                           `json:"run_id"`
	StepID          string                           `json:"step_id"`
	LeaseOwner      string                           `json:"lease_owner"`
	LeaseEpoch      string                           `json:"lease_epoch"`
	Messages        []application.ModelBrokerMessage `json:"messages"`
	MaxOutputTokens uint64                           `json:"max_output_tokens"`
}

func (handler *modelBrokerHTTP) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Cache-Control", "no-store")
	writer.Header().Set("Pragma", "no-cache")
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	if request.Method != http.MethodPost || request.URL.RawQuery != "" || request.URL.Path != PreparePath && request.URL.Path != InvokePath {
		handler.writeError(writer, agenttypes.NewError(agenttypes.ResourceNotFound, nil))
		return
	}
	fingerprint := ""
	if request.TLS != nil && len(request.TLS.PeerCertificates) > 0 && len(request.TLS.VerifiedChains) > 0 {
		leaf := request.TLS.PeerCertificates[0]
		now := time.Now()
		chain := request.TLS.VerifiedChains[0]
		if len(chain) > 0 && bytes.Equal(chain[0].Raw, leaf.Raw) && !now.Before(leaf.NotBefore) && now.Before(leaf.NotAfter) {
			for _, identity := range leaf.URIs {
				if identity.String() == handler.workerURI {
					digest := sha256.Sum256(leaf.Raw)
					fingerprint = hex.EncodeToString(digest[:])
					break
				}
			}
		}
	}
	if fingerprint == "" {
		handler.writeError(writer, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	// These values have no legitimate input meaning on this transport. Reject
	// them instead of allowing clients to mistake attribution for authority.
	for key := range request.Header {
		lower := strings.ToLower(key)
		if strings.HasPrefix(lower, "x-agent-") || lower == "x-team-id" || lower == "new-api-user" || lower == "x-forwarded-client-cert" {
			handler.writeError(writer, agenttypes.NewError(agenttypes.PermissionDenied, nil))
			return
		}
	}
	mediaType, _, err := mime.ParseMediaType(request.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" || request.Header.Get("Content-Encoding") != "" {
		handler.writeError(writer, agenttypes.NewError(agenttypes.InvalidArgument, nil))
		return
	}
	encoded, err := io.ReadAll(http.MaxBytesReader(writer, request.Body, 96*1024))
	if err != nil {
		handler.writeError(writer, agenttypes.NewError(agenttypes.PayloadTooLarge, nil))
		return
	}
	command, err := decodeModelBrokerRequest(encoded)
	if err != nil {
		handler.writeError(writer, err)
		return
	}
	if command.Ref.LeaseOwner != handler.leaseOwner {
		handler.writeError(writer, agenttypes.NewError(agenttypes.PermissionDenied, nil))
		return
	}
	if request.URL.Path == PreparePath {
		if len(request.Header.Values("Authorization")) != 0 {
			handler.writeError(writer, agenttypes.NewError(agenttypes.AuthRequired, nil))
			return
		}
		result, err := handler.broker.Prepare(request.Context(), fingerprint, command)
		if err != nil {
			handler.writeError(writer, err)
			return
		}
		handler.writeJSON(writer, http.StatusOK, struct {
			Capability       string `json:"capability"`
			GatewayRequestID string `json:"gateway_request_id"`
			ExpiresAt        int64  `json:"expires_at"`
		}{result.Capability, result.GatewayRequestID, result.ExpiresAt})
		return
	}
	values := request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		handler.writeError(writer, agenttypes.NewError(agenttypes.AuthRequired, nil))
		return
	}
	result, err := handler.broker.Invoke(request.Context(), fingerprint, strings.TrimPrefix(values[0], "Bearer "), command)
	if err != nil {
		handler.writeError(writer, err)
		return
	}
	// Do not relay vendor extensions (including hidden reasoning or arbitrary
	// metadata). Only the bounded text field is part of this internal protocol.
	content := ""
	if !result.Replayed {
		var response struct {
			Choices []struct {
				Message struct {
					Content string `json:"content"`
				} `json:"message"`
			} `json:"choices"`
		}
		if len(result.Body) > 2*1024*1024 || common.Unmarshal(result.Body, &response) != nil || len(response.Choices) != 1 || len(response.Choices[0].Message.Content) > 64*1024 {
			handler.writeError(writer, agenttypes.NewError(agenttypes.DependencyUnavailable, nil))
			return
		}
		content = response.Choices[0].Message.Content
	}
	handler.writeJSON(writer, http.StatusOK, struct {
		GatewayRequestID string `json:"gateway_request_id"`
		State            string `json:"state"`
		Replayed         bool   `json:"replayed"`
		Content          string `json:"content"`
	}{result.GatewayRequestID, result.State, result.Replayed, content})
}

func decodeModelBrokerRequest(encoded []byte) (application.ModelBrokerTextRequest, error) {
	var empty application.ModelBrokerTextRequest
	fields, err := common.UnmarshalJSONObjectStrict(encoded)
	if err != nil || len(fields) != 6 {
		return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	for _, key := range []string{"run_id", "step_id", "lease_owner", "lease_epoch", "messages", "max_output_tokens"} {
		if _, exists := fields[key]; !exists {
			return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
	}
	var wire modelBrokerWireRequest
	if common.Unmarshal(encoded, &wire) != nil || !agenttypes.RunLeaseOwnerValid(wire.LeaseOwner) {
		return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	ids := []*int64{&empty.Ref.RunID, &empty.Ref.StepID, &empty.Ref.LeaseEpoch}
	for index, value := range []string{wire.RunID, wire.StepID, wire.LeaseEpoch} {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed < 1 || parsed > agenttypes.MaxSafeInteger || strconv.FormatInt(parsed, 10) != value {
			return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
		*ids[index] = parsed
	}
	var messages []common.RawMessage
	if common.Unmarshal(fields["messages"], &messages) != nil || len(messages) == 0 || len(messages) > 32 {
		return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	for _, encoded := range messages {
		fields, err := common.UnmarshalJSONObjectStrict(encoded)
		if err != nil || len(fields) != 2 || fields["role"] == nil || fields["content"] == nil {
			return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
	}
	empty.Ref.LeaseOwner, empty.Messages, empty.MaxOutputTokens = wire.LeaseOwner, wire.Messages, wire.MaxOutputTokens
	return empty, nil
}

func (handler *modelBrokerHTTP) writeError(writer http.ResponseWriter, err error) {
	var safe *agenttypes.Error
	if !errors.As(err, &safe) {
		safe = agenttypes.NewError(agenttypes.InternalError, nil)
	}
	handler.writeJSON(writer, safe.Status(), struct {
		Code agenttypes.ErrorCode `json:"code"`
	}{safe.Code()})
}

func (handler *modelBrokerHTTP) writeJSON(writer http.ResponseWriter, status int, value any) {
	encoded, err := common.Marshal(value)
	if err != nil {
		writer.WriteHeader(http.StatusInternalServerError)
		return
	}
	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(status)
	_, _ = writer.Write(encoded)
}
