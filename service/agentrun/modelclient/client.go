// Package modelclient is the worker's restricted model broker transport.
package modelclient

import (
	"bytes"
	"context"
	"crypto"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service/agentrun/application"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type Client struct {
	endpoint  string
	owner     string
	leaf      *x509.Certificate
	transport *http.Transport
	http      *http.Client
	closed    atomic.Bool
}

var _ application.TextModelClient = (*Client)(nil)

// New validates explicit deployment identity without opening a connection.
// The client never reads API settings, database credentials or model Keys.
func New(endpoint, owner, workerURI string, clientTLS *tls.Config) (*Client, error) {
	invalid := agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	address, err := url.Parse(endpoint)
	if err != nil || address.Scheme != "https" || address.User != nil || address.RawQuery != "" || address.ForceQuery || address.Fragment != "" || address.RawFragment != "" ||
		address.Path != "" && address.Path != "/" || address.RawPath != "" || address.Opaque != "" {
		return nil, invalid
	}
	ip := net.ParseIP(address.Hostname())
	port, err := strconv.Atoi(address.Port())
	if ip == nil || !ip.IsLoopback() || err != nil || port < 1 || port > 65535 || !agenttypes.RunLeaseOwnerValid(owner) || strings.Contains(owner, "/") {
		return nil, invalid
	}
	identity, err := url.Parse(workerURI)
	if err != nil || identity.Scheme != "spiffe" || identity.Host == "" || identity.User != nil || identity.RawQuery != "" || identity.ForceQuery || identity.Fragment != "" ||
		identity.Path != "/agent-worker/"+owner || identity.RawPath != "" || identity.Opaque != "" || identity.String() != workerURI {
		return nil, invalid
	}
	if clientTLS == nil || clientTLS.MinVersion < tls.VersionTLS13 || clientTLS.MaxVersion != 0 && clientTLS.MaxVersion < tls.VersionTLS13 ||
		clientTLS.InsecureSkipVerify || clientTLS.RootCAs == nil || len(clientTLS.Certificates) != 1 || clientTLS.GetClientCertificate != nil ||
		clientTLS.ServerName != "" && clientTLS.ServerName != address.Hostname() ||
		clientTLS.VerifyPeerCertificate != nil || clientTLS.VerifyConnection != nil || clientTLS.KeyLogWriter != nil || clientTLS.Renegotiation != tls.RenegotiateNever {
		return nil, invalid
	}
	certificate := clientTLS.Certificates[0]
	if len(certificate.Certificate) == 0 || certificate.PrivateKey == nil {
		return nil, invalid
	}
	leaf, err := x509.ParseCertificate(certificate.Certificate[0])
	now := time.Now()
	if err != nil || now.Before(leaf.NotBefore) || !now.Before(leaf.NotAfter) || leaf.IsCA ||
		leaf.KeyUsage != 0 && leaf.KeyUsage&x509.KeyUsageDigitalSignature == 0 {
		return nil, invalid
	}
	signer, ok := certificate.PrivateKey.(crypto.Signer)
	if !ok {
		return nil, invalid
	}
	publicKey, err := x509.MarshalPKIXPublicKey(signer.Public())
	if err != nil || !bytes.Equal(publicKey, leaf.RawSubjectPublicKeyInfo) {
		return nil, invalid
	}
	matched := false
	for _, uri := range leaf.URIs {
		if uri.String() == workerURI {
			matched = true
		}
	}
	if !matched {
		return nil, invalid
	}
	clientAuthentication := len(leaf.ExtKeyUsage) == 0
	for _, usage := range leaf.ExtKeyUsage {
		if usage == x509.ExtKeyUsageAny || usage == x509.ExtKeyUsageClientAuth {
			clientAuthentication = true
		}
	}
	if !clientAuthentication {
		return nil, invalid
	}
	tlsConfig := clientTLS.Clone()
	tlsConfig.ServerName = address.Hostname()
	tlsConfig.RootCAs = clientTLS.RootCAs.Clone()
	tlsConfig.Certificates = []tls.Certificate{certificate}
	tlsConfig.Certificates[0].Certificate = make([][]byte, len(certificate.Certificate))
	for index, der := range certificate.Certificate {
		tlsConfig.Certificates[0].Certificate[index] = bytes.Clone(der)
	}
	tlsConfig.Certificates[0].Leaf = leaf
	tlsConfig.NextProtos = []string{"http/1.1"}
	tlsConfig.ClientSessionCache = nil
	transport := &http.Transport{
		Proxy: nil, DialContext: (&net.Dialer{Timeout: 3 * time.Second}).DialContext,
		TLSClientConfig: tlsConfig, TLSHandshakeTimeout: 3 * time.Second,
		ResponseHeaderTimeout: 35 * time.Second, DisableKeepAlives: true,
		DisableCompression: true, MaxResponseHeaderBytes: 16 * 1024,
	}
	client := &Client{endpoint: "https://" + address.Host, owner: owner, leaf: leaf, transport: transport}
	client.http = &http.Client{Transport: transport, Timeout: 35 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	return client, nil
}

// Close releases idle transport resources. Hosts must drain the Worker first.
func (client *Client) Close() error {
	if client != nil && client.transport != nil {
		client.closed.Store(true)
		client.transport.CloseIdleConnections()
	}
	return nil
}

func (client *Client) Generate(ctx context.Context, command application.ModelBrokerTextRequest) (application.TextModelResult, error) {
	var empty application.TextModelResult
	if client == nil || client.http == nil || client.closed.Load() || ctx == nil || ctx.Err() != nil {
		return empty, agenttypes.NewError(agenttypes.RuntimeUnavailable, nil)
	}
	now := time.Now()
	if now.Before(client.leaf.NotBefore) || !now.Before(client.leaf.NotAfter) || command.Ref.LeaseOwner != client.owner ||
		command.Ref.RunID < 1 || command.Ref.RunID > agenttypes.MaxSafeInteger || command.Ref.StepID < 1 || command.Ref.StepID > agenttypes.MaxSafeInteger ||
		command.Ref.LeaseEpoch < 1 || command.Ref.LeaseEpoch > agenttypes.MaxSafeInteger || command.MaxOutputTokens < 1 || command.MaxOutputTokens > 1<<32-1 ||
		len(command.Messages) < 1 || len(command.Messages) > 32 {
		return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
	}
	messageBytes := 0
	for _, message := range command.Messages {
		if message.Role != "system" && message.Role != "user" && message.Role != "assistant" || message.Content == "" || !utf8.ValidString(message.Content) {
			return empty, agenttypes.NewError(agenttypes.InvalidArgument, nil)
		}
		messageBytes += len(message.Content)
		if messageBytes > 64*1024 {
			return empty, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
	}
	encoded, err := common.Marshal(struct {
		RunID           string                           `json:"run_id"`
		StepID          string                           `json:"step_id"`
		LeaseOwner      string                           `json:"lease_owner"`
		LeaseEpoch      string                           `json:"lease_epoch"`
		Messages        []application.ModelBrokerMessage `json:"messages"`
		MaxOutputTokens uint64                           `json:"max_output_tokens"`
	}{strconv.FormatInt(command.Ref.RunID, 10), strconv.FormatInt(command.Ref.StepID, 10), client.owner, strconv.FormatInt(command.Ref.LeaseEpoch, 10), command.Messages, command.MaxOutputTokens})
	if err != nil || len(encoded) > 96*1024 {
		return empty, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	prepared, err := client.post(ctx, "/internal/agent/model/prepare", encoded, "", false)
	if err != nil {
		return empty, err
	}
	fields, err := common.UnmarshalJSONObjectStrict(prepared)
	var preparation struct {
		Capability       string `json:"capability"`
		GatewayRequestID string `json:"gateway_request_id"`
		ExpiresAt        int64  `json:"expires_at"`
	}
	if err != nil || len(fields) != 3 || fields["capability"] == nil || fields["gateway_request_id"] == nil || fields["expires_at"] == nil || common.Unmarshal(prepared, &preparation) != nil ||
		len(preparation.Capability) < 1 || len(preparation.Capability) > 4096 || strings.ContainsAny(preparation.Capability, " \r\n\t\x00") ||
		!gatewayReferenceValid(preparation.GatewayRequestID) || preparation.ExpiresAt <= time.Now().UnixMilli() || preparation.ExpiresAt > time.Now().UnixMilli()+30000 {
		return empty, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	invokeCtx, cancel := context.WithDeadline(ctx, time.UnixMilli(preparation.ExpiresAt))
	defer cancel()
	invoked, err := client.post(invokeCtx, "/internal/agent/model/invoke", encoded, preparation.Capability, true)
	if err != nil {
		return empty, err
	}
	fields, err = common.UnmarshalJSONObjectStrict(invoked)
	var result struct {
		GatewayRequestID string  `json:"gateway_request_id"`
		State            string  `json:"state"`
		Replayed         *bool   `json:"replayed"`
		Content          *string `json:"content"`
	}
	if err != nil || len(fields) != 4 || fields["gateway_request_id"] == nil || fields["state"] == nil || fields["replayed"] == nil || fields["content"] == nil ||
		common.Unmarshal(invoked, &result) != nil || result.GatewayRequestID != preparation.GatewayRequestID || result.State != "settled" || result.Replayed == nil || *result.Replayed || result.Content == nil || !utf8.ValidString(*result.Content) || len(*result.Content) > 64*1024 {
		return empty, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	return application.TextModelResult{GatewayRequestID: result.GatewayRequestID, State: result.State, Replayed: *result.Replayed, Content: *result.Content}, nil
}

func (client *Client) post(ctx context.Context, path string, body []byte, capability string, invoking bool) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, client.endpoint+path, bytes.NewReader(body))
	if err != nil {
		return nil, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	request.GetBody = nil // Never transparently replay a submitted model call.
	request.Header.Set("Content-Type", "application/json")
	if capability != "" {
		request.Header.Set("Authorization", "Bearer "+capability)
	}
	response, err := client.http.Do(request)
	if err != nil {
		if invoking {
			return nil, agenttypes.NewError(agenttypes.CallOutcomeUnknown, nil)
		}
		return nil, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	defer response.Body.Close()
	contentType, _, err := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" || response.Header.Get("Content-Encoding") != "" {
		return nil, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	encoded, err := io.ReadAll(io.LimitReader(response.Body, 512*1024+1))
	if err != nil || len(encoded) > 512*1024 {
		return nil, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	if response.StatusCode != http.StatusOK {
		fields, err := common.UnmarshalJSONObjectStrict(encoded)
		var failure struct {
			Code agenttypes.ErrorCode `json:"code"`
		}
		if err == nil && len(fields) == 1 && fields["code"] != nil && common.Unmarshal(encoded, &failure) == nil {
			controlled := agenttypes.NewError(failure.Code, nil)
			if controlled.Code() == failure.Code && controlled.Status() == response.StatusCode {
				return nil, controlled
			}
		}
		return nil, agenttypes.NewError(agenttypes.DependencyUnavailable, nil)
	}
	return encoded, nil
}

func gatewayReferenceValid(reference string) bool {
	value, ok := strings.CutPrefix(reference, "agreq_")
	if !ok || len(value) != 48 {
		return false
	}
	digest, err := hex.DecodeString(value)
	return err == nil && hex.EncodeToString(digest) == value
}
