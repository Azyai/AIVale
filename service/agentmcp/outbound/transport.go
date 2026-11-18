package outbound

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type resolver interface {
	LookupNetIP(context.Context, string, string) ([]netip.Addr, error)
}

type limits struct {
	dial, headers, idle, total time.Duration
	responseBytes              int64
}

// Transport is bound to one exact endpoint and one immutable deployment policy.
// It does not inherit a proxy, cookies, TLS overrides or the gateway fetch switch.
// The later SDK adapter must use this RoundTripper for every HTTP request.
type Transport struct {
	endpoint endpoint
	policy   *Policy
	resolver resolver
	dial     func(context.Context, string, string) (net.Conn, error)
	http     *http.Transport
	limits   limits
	lifetime context.Context
	shutdown context.CancelFunc
}

func (*Transport) String() string   { return "[MCP egress transport]" }
func (*Transport) GoString() string { return "[MCP egress transport]" }

func New(raw string, policy *Policy) (*Transport, error) {
	return newTransport(raw, policy, net.DefaultResolver, (&net.Dialer{Timeout: 3 * time.Second, KeepAlive: -1}).DialContext,
		limits{dial: 3 * time.Second, headers: 5 * time.Second, idle: 5 * time.Second, total: 30 * time.Second, responseBytes: 2 * 1024 * 1024})
}

// Dependencies are private seams for deterministic network fault tests. The
// exported constructor always uses the real resolver, dialer and system roots.
func newTransport(raw string, policy *Policy, resolve resolver, dial func(context.Context, string, string) (net.Conn, error), bounds limits) (*Transport, error) {
	target, err := policy.endpoint(raw)
	if err != nil {
		return nil, err
	}
	if resolve == nil || dial == nil || bounds.dial <= 0 || bounds.headers <= 0 || bounds.idle <= 0 || bounds.total <= 0 || bounds.responseBytes < 1 {
		return nil, &Error{PolicyInvalid}
	}
	lifetime, shutdown := context.WithCancel(context.Background())
	t := &Transport{endpoint: target, policy: policy, resolver: resolve, dial: dial, limits: bounds, lifetime: lifetime, shutdown: shutdown}
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	t.http = &http.Transport{Proxy: nil, DialContext: t.dialContext, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, ServerName: target.host},
		TLSHandshakeTimeout: bounds.dial, ResponseHeaderTimeout: bounds.headers, ExpectContinueTimeout: time.Second,
		DisableKeepAlives: true, DisableCompression: true, MaxResponseHeaderBytes: 32 * 1024, MaxConnsPerHost: cap(policy.slots), Protocols: protocols}
	return t, nil
}

func (t *Transport) Close() error {
	if t != nil && t.shutdown != nil {
		t.shutdown()
		t.http.CloseIdleConnections()
	}
	return nil
}

func (t *Transport) dialContext(ctx context.Context, network, address string) (net.Conn, error) {
	host, portText, err := net.SplitHostPort(address)
	if network != "tcp" || err != nil || canonicalHost(host) != t.endpoint.host || portText != t.endpoint.port {
		return nil, &Error{TargetBlocked}
	}
	ctx, cancel := context.WithTimeout(ctx, t.limits.dial)
	defer cancel()
	var addresses []netip.Addr
	if ip, err := netip.ParseAddr(t.endpoint.host); err == nil {
		addresses = []netip.Addr{ip}
	} else {
		var err error
		addresses, err = t.resolver.LookupNetIP(ctx, "ip", t.endpoint.host)
		if err != nil {
			return nil, networkError(ctx, err)
		}
	}
	if len(addresses) == 0 || len(addresses) > 8 {
		return nil, &Error{TargetBlocked}
	}
	// Validate the entire answer before trying ANY candidate. A mixed private /
	// public answer must not be made acceptable by resolver ordering.
	for _, ip := range addresses {
		if !t.endpoint.rule.allows(ip) {
			return nil, &Error{TargetBlocked}
		}
	}
	for _, ip := range addresses {
		ip = ip.Unmap()
		conn, err := t.dial(ctx, "tcp", net.JoinHostPort(ip.String(), t.endpoint.port))
		if err != nil {
			if ctx.Err() != nil {
				return nil, networkError(ctx, err)
			}
			continue
		}
		peer, err := netip.ParseAddrPort(conn.RemoteAddr().String())
		port, _ := strconv.Atoi(t.endpoint.port)
		if err != nil || peer.Addr().Unmap() != ip || int(peer.Port()) != port || !t.endpoint.rule.allows(peer.Addr()) {
			_ = conn.Close()
			return nil, &Error{TargetBlocked}
		}
		return &deadlineConn{Conn: conn, idle: t.limits.idle}, nil
	}
	return nil, &Error{Unavailable}
}

// All redirects are rejected before http.Client or an SDK may follow Location.
// A different path/origin (including a returned tool URL) needs its own approved
// connection; a successful response cannot broaden this transport's authority.
func (t *Transport) RoundTrip(request *http.Request) (*http.Response, error) {
	handedOff := false
	defer func() {
		if !handedOff && request != nil && request.Body != nil {
			_ = request.Body.Close()
		}
	}()
	if t == nil || t.http == nil || t.lifetime.Err() != nil {
		return nil, &Error{Closed}
	}
	if request == nil || request.URL == nil || request.URL.String() != t.endpoint.raw ||
		request.Host != "" && request.Host != request.URL.Host || !slices.Contains([]string{"GET", "POST", "DELETE", "HEAD"}, request.Method) {
		return nil, &Error{TargetBlocked}
	}
	for name := range request.Header {
		if strings.EqualFold(name, "Host") || strings.EqualFold(name, "Cookie") || strings.EqualFold(name, "Proxy-Authorization") || strings.EqualFold(name, "Proxy-Connection") ||
			strings.EqualFold(name, "Connection") || strings.EqualFold(name, "Upgrade") || strings.EqualFold(name, "Transfer-Encoding") {
			return nil, &Error{TargetBlocked}
		}
	}
	ctx, cancel := context.WithTimeout(request.Context(), t.limits.total)
	stop := context.AfterFunc(t.lifetime, cancel)
	cleanup := func() { stop(); cancel() }
	select {
	case t.policy.slots <- struct{}{}:
	case <-ctx.Done():
		cleanup()
		return nil, networkError(ctx, ctx.Err())
	}
	cloned := request.Clone(ctx)
	if cloned.Header == nil {
		cloned.Header = make(http.Header)
	}
	cloned.Header.Set("Accept-Encoding", "identity")
	handedOff = true
	response, err := t.http.RoundTrip(cloned)
	if err != nil {
		failure := networkError(ctx, err)
		<-t.policy.slots
		cleanup()
		return nil, failure
	}
	body := &boundedBody{body: response.Body, remaining: t.limits.responseBytes, ctx: ctx, cancel: cleanup, slots: t.policy.slots}
	context.AfterFunc(ctx, body.finish)
	if response.StatusCode >= 300 && response.StatusCode < 400 {
		body.finish()
		return nil, &Error{TargetBlocked}
	}
	if response.ContentLength > t.limits.responseBytes {
		body.finish()
		return nil, &Error{ResponseTooLarge}
	}
	for _, encoding := range response.Header.Values("Content-Encoding") {
		if encoding != "" && !strings.EqualFold(strings.TrimSpace(encoding), "identity") {
			body.finish()
			return nil, &Error{EncodingBlocked}
		}
	}
	response.Header.Del("Set-Cookie")
	response.Body = body
	return response, nil
}

func networkError(ctx context.Context, err error) error {
	if errors.Is(ctx.Err(), context.Canceled) {
		return context.Canceled
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return &Error{TimedOut}
	}
	var controlled *Error
	if errors.As(err, &controlled) {
		return controlled
	}
	var timeout net.Error
	if errors.As(err, &timeout) && timeout.Timeout() {
		return &Error{TimedOut}
	}
	return &Error{Unavailable}
}

type deadlineConn struct {
	net.Conn
	idle time.Duration
}

func (conn *deadlineConn) Read(data []byte) (int, error) {
	if err := conn.Conn.SetReadDeadline(time.Now().Add(conn.idle)); err != nil {
		return 0, err
	}
	return conn.Conn.Read(data)
}
func (conn *deadlineConn) Write(data []byte) (int, error) {
	if err := conn.Conn.SetWriteDeadline(time.Now().Add(conn.idle)); err != nil {
		return 0, err
	}
	return conn.Conn.Write(data)
}

type boundedBody struct {
	body      io.ReadCloser
	remaining int64
	ctx       context.Context
	cancel    context.CancelFunc
	slots     chan struct{}
	once      sync.Once
}

func (body *boundedBody) finish() {
	body.once.Do(func() { body.cancel(); _ = body.body.Close(); <-body.slots })
}
func (body *boundedBody) Close() error { body.finish(); return nil }
func (body *boundedBody) Read(data []byte) (int, error) {
	if len(data) == 0 {
		return 0, nil
	}
	allowed := min(int64(len(data)), body.remaining+1)
	n, err := body.body.Read(data[:allowed])
	if int64(n) > body.remaining {
		body.finish()
		return 0, &Error{ResponseTooLarge}
	}
	body.remaining -= int64(n)
	if err != nil {
		if errors.Is(err, io.EOF) {
			body.finish()
			return n, io.EOF
		}
		failure := networkError(body.ctx, err)
		body.finish()
		return n, failure
	}
	return n, nil
}
