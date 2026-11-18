package connector

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentmcp/outbound"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type callExchange struct {
	mu                              sync.Mutex
	name                            string
	arguments                       common.RawMessage
	before                          func() error
	dispatched, received, toolError bool
	result                          agenttypes.MCPCallResult
}

// Invoke permits exactly one tools/call. Discovery clients still cannot call
// tools. No retries, standalone SSE, resource fetches or server-initiated work.
func (client *Client) Invoke(ctx context.Context, endpoint, authMode string, secret []byte, name string, arguments common.RawMessage, before func() error) (agenttypes.MCPCallResult, bool, bool, error) {
	empty := agenttypes.MCPCallResult{}
	if err := client.Validate(endpoint); err != nil {
		return empty, false, false, err
	}
	if before == nil || name == "" || len(arguments) > 16*1024 || !slices.Contains([]string{"none", "bearer", "api_key"}, authMode) || (authMode == "none") != (len(secret) == 0) || len(secret) > 8192 || bytes.ContainsFunc(secret, func(r rune) bool { return r < 0x21 || r > 0x7e }) {
		return empty, false, false, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	guard, err := outbound.New(endpoint, client.policy)
	if err != nil {
		return empty, false, false, safeError(err)
	}
	defer guard.Close()
	call := &callExchange{name: name, arguments: arguments, before: before}
	wire := &exchange{base: guard, authMode: authMode, secret: secret, call: call}
	httpClient := &http.Client{Transport: wire, Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	sdk := mcp.NewClient(&mcp.Implementation{Name: "AIVale MCP tools", Version: "1"}, &mcp.ClientOptions{Logger: slog.New(slog.DiscardHandler), Capabilities: &mcp.ClientCapabilities{}})
	session, err := sdk.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: endpoint, HTTPClient: httpClient, MaxRetries: -1, DisableStandaloneSSE: true, MaxEventSize: 2 << 20}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		return empty, false, false, wire.failure(err, agenttypes.MCPProtocolUnsupported)
	}
	defer session.Close()
	initialized := session.InitializeResult()
	if initialized == nil || !slices.Contains([]string{"2025-11-25", "2025-06-18", "2025-03-26"}, initialized.ProtocolVersion) || initialized.Capabilities == nil || initialized.Capabilities.Tools == nil {
		return empty, false, false, agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil)
	}
	_, err = session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: arguments})
	// Capture after the SDK response completes; response inspection is serialized
	// by exchange.mu and all fields below have their own lock.
	call.mu.Lock()
	dispatched, received, toolError, result := call.dispatched, call.received, call.toolError, call.result
	call.mu.Unlock()
	if err != nil {
		return empty, dispatched, false, wire.failure(err, agenttypes.ToolUpstreamError)
	}
	if !received {
		return empty, dispatched, false, agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
	}
	return result, dispatched, toolError, nil
}

func (call *callExchange) authorize(raw common.RawMessage) error {
	call.mu.Lock()
	defer call.mu.Unlock()
	fields, err := common.UnmarshalJSONObjectStrict(raw)
	var name string
	if err != nil || common.Unmarshal(fields["name"], &name) != nil || name != call.name || call.dispatched {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	actual, err := common.FormatJSON(fields["arguments"], false)
	expected, expectedErr := common.FormatJSON(call.arguments, false)
	if err != nil || expectedErr != nil || !bytes.Equal(actual, expected) {
		return agenttypes.NewError(agenttypes.PermissionDenied, nil)
	}
	if err := call.before(); err != nil {
		return err
	}
	call.dispatched = true
	return nil
}

func (call *callExchange) inspect(fields map[string]common.RawMessage, secret []byte) error {
	call.mu.Lock()
	defer call.mu.Unlock()
	// Server notifications may precede the response. They do not become output.
	if fields["id"] == nil {
		return nil
	}
	if fields["error"] != nil {
		return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
	}
	raw := fields["result"]
	if len(raw) > 64*1024 || call.received {
		return agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	if _, err := common.UnmarshalJSONObjectStrict(raw); err != nil {
		return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
	}
	var result struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		StructuredContent common.RawMessage `json:"structuredContent"`
		IsError           bool              `json:"isError"`
	}
	if common.Unmarshal(raw, &result) != nil || len(result.Content) > 64 || result.Content == nil {
		return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
	}
	call.received, call.toolError = true, result.IsError
	if result.IsError {
		return nil // remote error text is not a safe diagnostic and is not stored.
	}
	var text strings.Builder
	for i, block := range result.Content {
		if block.Type != "text" || !utf8.ValidString(block.Text) {
			return agenttypes.NewError(agenttypes.MCPProtocolUnsupported, nil)
		}
		if i > 0 {
			text.WriteByte('\n')
		}
		text.WriteString(block.Text)
	}
	if text.Len() > 32*1024 {
		return agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	if len(result.StructuredContent) > 0 {
		if len(result.StructuredContent) > 16*1024 {
			return agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
		if _, err := common.UnmarshalJSONObjectStrict(result.StructuredContent); err != nil {
			return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
		}
	}
	if len(secret) > 0 {
		var decoded any
		if common.DecodeJSONNumbers(bytes.NewReader(raw), &decoded) != nil || containsSecret(decoded, string(secret)) {
			return agenttypes.NewError(agenttypes.ToolUpstreamError, nil)
		}
	}
	call.result = agenttypes.MCPCallResult{Text: text.String(), StructuredContent: result.StructuredContent}
	return nil
}

func containsSecret(value any, secret string) bool {
	switch value := value.(type) {
	case string:
		return strings.Contains(value, secret)
	case []any:
		for _, child := range value {
			if containsSecret(child, secret) {
				return true
			}
		}
	case map[string]any:
		for key, child := range value {
			if strings.Contains(key, secret) || containsSecret(child, secret) {
				return true
			}
		}
	}
	return false
}
