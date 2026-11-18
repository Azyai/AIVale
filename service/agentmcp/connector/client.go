// Package connector owns bounded MCP discovery and explicitly approved calls.
// It never follows OAuth metadata or exposes remote diagnostics.
package connector

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentmcp/outbound"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type Client struct{ policy *outbound.Policy }

var current atomic.Pointer[Client]

func Current() *Client { return current.Load() }

// Initialize loads one deployment policy shared by all request-scoped clients.
// An absent file denies every target; malformed explicit configuration aborts startup.
func Initialize() error {
	policy, err := outbound.LoadFile(os.Getenv("AGENT_MCP_EGRESS_POLICY_FILE"))
	if err != nil {
		return errors.New("MCP egress configuration is unavailable or invalid")
	}
	current.Store(New(policy))
	return nil
}

func New(policy *outbound.Policy) *Client { return &Client{policy: policy} }

func (client *Client) Validate(endpoint string) error {
	if client == nil || client.policy == nil {
		return agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	transport, err := outbound.New(endpoint, client.policy)
	if err != nil {
		return safeError(err)
	}
	return transport.Close()
}

func safeError(err error) error {
	var controlled *agenttypes.Error
	if errors.As(err, &controlled) {
		return controlled
	}
	var boundary *outbound.Error
	if errors.As(err, &boundary) {
		switch boundary.Code() {
		case outbound.TargetBlocked, outbound.PolicyInvalid:
			return agenttypes.NewError(agenttypes.MCPEgressBlocked, nil)
		case outbound.TimedOut:
			return agenttypes.NewError(agenttypes.StepTimeout, nil)
		}
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return agenttypes.NewError(agenttypes.StepTimeout, nil)
	}
	return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
}

// Probe supports JSON and POST SSE responses, with no standalone event stream,
// reconnection, automatic POST retry, OAuth, sampling, roots or elicitation.
func (client *Client) Probe(ctx context.Context, endpoint, authMode string, secret []byte, discover bool) (agenttypes.MCPDiscoverySnapshot, error) {
	result := agenttypes.MCPDiscoverySnapshot{}
	if err := client.Validate(endpoint); err != nil {
		return result, err
	}
	if !slices.Contains([]string{"none", "bearer", "api_key"}, authMode) || (authMode == "none") != (len(secret) == 0) || len(secret) > 8192 || bytes.ContainsFunc(secret, func(r rune) bool { return r < 0x21 || r > 0x7e }) {
		return result, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	guard, err := outbound.New(endpoint, client.policy)
	if err != nil {
		return result, safeError(err)
	}
	defer guard.Close()
	wire := &exchange{base: guard, authMode: authMode, secret: secret}
	httpClient := &http.Client{Transport: wire, Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	sdk := mcp.NewClient(&mcp.Implementation{Name: "AIVale MCP catalog", Version: "1"}, &mcp.ClientOptions{Logger: slog.New(slog.DiscardHandler), Capabilities: &mcp.ClientCapabilities{}})
	// A fixed supported legacy negotiation avoids implicit server/discover ->
	// initialize fallback. Newer protocol support is a separate compatibility increment.
	session, err := sdk.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: endpoint, HTTPClient: httpClient, MaxRetries: -1, DisableStandaloneSSE: true, MaxEventSize: 2 << 20}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		return result, wire.failure(err, agenttypes.MCPProtocolUnsupported)
	}
	defer session.Close()
	initialized := session.InitializeResult()
	if initialized == nil || !slices.Contains([]string{"2025-11-25", "2025-06-18", "2025-03-26"}, initialized.ProtocolVersion) || initialized.Capabilities == nil || initialized.Capabilities.Tools == nil {
		return result, agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil)
	}
	// Keep only implemented, non-secret capabilities. Remote server instructions,
	// branding, extension configuration and diagnostics are never persisted.
	capabilities, _ := common.Marshal(map[string]any{"tools": map[string]bool{"listChanged": initialized.Capabilities.Tools.ListChanged}})
	result.ProtocolVersion, result.Capabilities = initialized.ProtocolVersion, string(capabilities)
	if !discover {
		return result, nil
	}
	seenCursors, seenNames := map[string]bool{}, map[string]bool{}
	cursor := ""
	for page := range 8 {
		wire.resetTools()
		response, err := session.ListTools(ctx, &mcp.ListToolsParams{Cursor: cursor})
		if err != nil {
			return result, wire.failure(err, agenttypes.MCPDiscoveryInvalid)
		}
		tools, received := wire.pageTools()
		if response == nil || !received || len(tools) != len(response.Tools) || len(result.Tools)+len(tools) > 128 {
			return result, agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
		}
		for _, tool := range tools {
			if seenNames[tool.Name] {
				return result, agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
			}
			seenNames[tool.Name] = true
			result.Tools = append(result.Tools, tool)
		}
		cursor = response.NextCursor
		if cursor == "" {
			return result, nil
		}
		if len(cursor) > 1024 || seenCursors[cursor] || page == 7 {
			return result, agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
		}
		seenCursors[cursor] = true
	}
	return result, agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
}

// exchange validates raw JSON before the SDK decodes schema numbers into any.
// Raw schema lexemes and duplicate-key rejection survive SDK normalization.
type exchange struct {
	base                    http.RoundTripper
	authMode                string
	secret                  []byte
	mu                      sync.Mutex
	lastError               error
	total, requests, events int
	tools                   []agenttypes.MCPToolContract
	received                bool
	call                    *callExchange
}

func (wire *exchange) resetTools() {
	wire.mu.Lock()
	defer wire.mu.Unlock()
	wire.tools, wire.received = nil, false
}
func (wire *exchange) pageTools() ([]agenttypes.MCPToolContract, bool) {
	wire.mu.Lock()
	defer wire.mu.Unlock()
	return wire.tools, wire.received
}

func (wire *exchange) failure(err error, fallback agenttypes.ErrorCode) error {
	wire.mu.Lock()
	defer wire.mu.Unlock()
	if wire.lastError != nil {
		return safeError(wire.lastError)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return safeError(err)
	}
	return agenttypes.NewError(fallback, nil)
}

func (wire *exchange) reject(err error) error {
	wire.mu.Lock()
	defer wire.mu.Unlock()
	if wire.lastError == nil {
		wire.lastError = safeError(err)
	}
	return wire.lastError
}

func (wire *exchange) RoundTrip(request *http.Request) (*http.Response, error) {
	wire.mu.Lock()
	wire.requests++
	count := wire.requests
	wire.mu.Unlock()
	if count > 24 {
		return nil, wire.reject(agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil))
	}
	method := ""
	if request.Method == http.MethodPost {
		data, err := io.ReadAll(io.LimitReader(request.Body, 64*1024+1))
		request.Body.Close()
		fields, parseErr := common.UnmarshalJSONObjectStrict(data)
		if err != nil || parseErr != nil || len(data) > 64*1024 || common.Unmarshal(fields["method"], &method) != nil || (!slices.Contains([]string{"initialize", "notifications/initialized", "tools/list", "notifications/cancelled"}, method) && (method != "tools/call" || wire.call == nil)) {
			return nil, wire.reject(agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil))
		}
		if method == "tools/call" {
			if err := wire.call.authorize(fields["params"]); err != nil {
				return nil, wire.reject(err)
			}
		}
		request = request.Clone(request.Context())
		request.Body = io.NopCloser(bytes.NewReader(data))
	}
	if request.Method != http.MethodPost && request.Method != http.MethodDelete {
		return nil, wire.reject(agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil))
	}
	request.Header = request.Header.Clone()
	if wire.authMode == "bearer" {
		request.Header.Set("Authorization", "Bearer "+string(wire.secret))
	}
	if wire.authMode == "api_key" {
		request.Header.Set("X-API-Key", string(wire.secret))
	}
	response, err := wire.base.RoundTrip(request)
	if err != nil {
		return nil, wire.reject(err)
	}
	if response.StatusCode == 401 || response.StatusCode == 403 {
		response.Body.Close()
		return nil, wire.reject(agenttypes.NewError(agenttypes.MCPAuthenticationFailed, nil))
	}
	if response.StatusCode >= 400 {
		response.Body.Close()
		return nil, wire.reject(agenttypes.NewError(agenttypes.ToolUpstreamError, nil))
	}
	if response.StatusCode == http.StatusAccepted || response.StatusCode == http.StatusNoContent || request.Method == http.MethodDelete {
		return response, nil
	}
	mediaType, _, err := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if err != nil || (mediaType != "application/json" && mediaType != "text/event-stream") {
		response.Body.Close()
		return nil, wire.reject(agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil))
	}
	response.Body = &checkedBody{source: response.Body, reader: bufio.NewReader(response.Body), wire: wire, method: method, sse: mediaType == "text/event-stream"}
	return response, nil
}

func (wire *exchange) inspect(data []byte, method string) error {
	wire.mu.Lock()
	defer wire.mu.Unlock()
	wire.events++
	wire.total += len(data)
	if len(wire.secret) > 0 && bytes.Contains(data, wire.secret) {
		return agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
	}
	if wire.events > 64 || wire.total > 2<<20 {
		return agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
	}
	fields, err := common.UnmarshalJSONObjectStrict(data)
	if err != nil {
		return agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
	}
	if method == "tools/call" && wire.call != nil {
		return wire.call.inspect(fields, wire.secret)
	}
	if method != "tools/list" || fields["result"] == nil {
		return nil
	}
	result, err := common.UnmarshalJSONObjectStrict(fields["result"])
	if err != nil {
		return agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
	}
	var tools []struct {
		Name        string            `json:"name"`
		Title       *string           `json:"title"`
		Description string            `json:"description"`
		Input       common.RawMessage `json:"inputSchema"`
		Output      common.RawMessage `json:"outputSchema"`
		Annotations common.RawMessage `json:"annotations"`
	}
	if common.GetJsonType(result["tools"]) != "array" || common.Unmarshal(result["tools"], &tools) != nil || len(tools) > 128 || wire.received {
		return agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil)
	}
	for _, tool := range tools {
		if len(tool.Output) == 0 {
			tool.Output = common.RawMessage(`{}`)
		}
		if len(tool.Annotations) == 0 {
			tool.Annotations = common.RawMessage(`{}`)
		}
		wire.tools = append(wire.tools, agenttypes.MCPToolContract{Name: tool.Name, Title: tool.Title, Description: tool.Description, InputSchema: string(tool.Input), OutputSchema: string(tool.Output), Annotations: string(tool.Annotations)})
	}
	wire.received = true
	return nil
}

type checkedBody struct {
	source io.ReadCloser
	reader *bufio.Reader
	wire   *exchange
	method string
	sse    bool
	buffer *bytes.Reader
	done   bool
}

func (body *checkedBody) Close() error { return body.source.Close() }

func (body *checkedBody) Read(target []byte) (int, error) {
	for body.buffer == nil || body.buffer.Len() == 0 {
		if body.done {
			return 0, io.EOF
		}
		var frame, data []byte
		if !body.sse {
			var err error
			frame, err = io.ReadAll(body.reader)
			if err != nil {
				return 0, body.wire.reject(err)
			}
			body.done, data = true, frame
		} else {
			for {
				line, err := body.reader.ReadString('\n')
				frame = append(frame, line...)
				if len(frame) > 2<<20 {
					return 0, body.wire.reject(agenttypes.NewError(agenttypes.MCPDiscoveryInvalid, nil))
				}
				trimmed := strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
				if value, ok := strings.CutPrefix(trimmed, "data:"); ok {
					data = append(data, strings.TrimPrefix(value, " ")...)
					data = append(data, '\n')
				}
				if err != nil {
					if err != io.EOF {
						return 0, body.wire.reject(err)
					}
					body.done = true
					break
				}
				if trimmed == "" {
					break
				}
			}
		}
		if len(data) > 0 {
			if err := body.wire.inspect(data, body.method); err != nil {
				return 0, body.wire.reject(err)
			}
		}
		body.buffer = bytes.NewReader(frame)
	}
	return body.buffer.Read(target)
}
