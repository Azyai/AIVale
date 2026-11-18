// Package outbound provides the mandatory network boundary for remote MCP.
// A connection record or a credential's allowed host list is not an egress grant.
package outbound

import (
	"io"
	"net"
	"net/netip"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

type Code string

const (
	PolicyInvalid    Code = "MCP_EGRESS_POLICY_INVALID"
	TargetBlocked    Code = "MCP_EGRESS_TARGET_BLOCKED"
	Unavailable      Code = "MCP_EGRESS_UNAVAILABLE"
	TimedOut         Code = "MCP_EGRESS_TIMEOUT"
	ResponseTooLarge Code = "MCP_EGRESS_RESPONSE_TOO_LARGE"
	EncodingBlocked  Code = "MCP_EGRESS_ENCODING_BLOCKED"
	Closed           Code = "MCP_EGRESS_CLOSED"
)

// Error deliberately has no underlying network error, URL or policy contents.
// SDK adapters must map errors at their boundary, including net/http URL wrappers.
type Error struct{ code Code }

func (err *Error) Error() string { return string(err.code) }
func (err *Error) Code() Code    { return err.code }

type targetRule struct {
	host, network string
	port          int
	ranges        []netip.Prefix
	allowHTTP     bool
}

// Policy is an immutable deployment snapshot shared by all connection clients.
// Its semaphore bounds concurrent response bodies across those clients.
type Policy struct {
	targets map[string]targetRule
	slots   chan struct{}
}

func (*Policy) String() string   { return "[MCP egress policy]" }
func (*Policy) GoString() string { return "[MCP egress policy]" }

// LoadFile reads a bounded deployment-owned file, not a customer Option or URL.
// An empty path is a deny-all policy. A bad explicit file never falls back.
func LoadFile(path string) (*Policy, error) {
	if path == "" {
		return Parse([]byte(`{"schema_version":1,"targets":[]}`))
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, &Error{PolicyInvalid}
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 64*1024 {
		return nil, &Error{PolicyInvalid}
	}
	data, err := io.ReadAll(io.LimitReader(file, 64*1024+1))
	if err != nil || len(data) > 64*1024 {
		return nil, &Error{PolicyInvalid}
	}
	return Parse(data)
}

func Parse(data []byte) (*Policy, error) {
	invalid := &Error{PolicyInvalid}
	if len(data) > 64*1024 {
		return nil, invalid
	}
	fields, err := common.UnmarshalJSONObjectStrict(data)
	if err != nil || len(fields) < 2 || len(fields) > 3 || string(fields["schema_version"]) != "1" || fields["targets"] == nil {
		return nil, invalid
	}
	for name := range fields {
		if !slices.Contains([]string{"schema_version", "targets", "max_concurrent"}, name) {
			return nil, invalid
		}
	}
	concurrent := 8
	if raw, ok := fields["max_concurrent"]; ok {
		if string(raw) == "null" || common.Unmarshal(raw, &concurrent) != nil || concurrent < 1 || concurrent > 64 {
			return nil, invalid
		}
	}
	var entries []common.RawMessage
	if common.Unmarshal(fields["targets"], &entries) != nil || entries == nil || len(entries) > 256 {
		return nil, invalid
	}
	policy := &Policy{targets: map[string]targetRule{}, slots: make(chan struct{}, concurrent)}
	for _, entry := range entries {
		fields, err := common.UnmarshalJSONObjectStrict(entry)
		if err != nil || len(fields) < 3 || len(fields) > 5 {
			return nil, invalid
		}
		for name := range fields {
			if !slices.Contains([]string{"host", "port", "network", "cidrs", "allow_http"}, name) {
				return nil, invalid
			}
		}
		var rule targetRule
		if common.Unmarshal(fields["host"], &rule.host) != nil || common.Unmarshal(fields["port"], &rule.port) != nil || common.Unmarshal(fields["network"], &rule.network) != nil ||
			canonicalHost(rule.host) == "" || rule.host != canonicalHost(rule.host) || rule.port < 1 || rule.port > 65535 ||
			!slices.Contains([]string{"public", "private", "development"}, rule.network) || metadataHost(rule.host) {
			return nil, invalid
		}
		if raw, ok := fields["allow_http"]; ok {
			if string(raw) == "null" || common.Unmarshal(raw, &rule.allowHTTP) != nil || rule.allowHTTP && rule.network != "development" {
				return nil, invalid
			}
		}
		var ranges []string
		if raw, ok := fields["cidrs"]; ok {
			if common.Unmarshal(raw, &ranges) != nil || ranges == nil || len(ranges) > 16 {
				return nil, invalid
			}
		}
		if rule.network != "public" && len(ranges) == 0 {
			return nil, invalid
		}
		for _, raw := range ranges {
			prefix, err := netip.ParsePrefix(raw)
			if err != nil || prefix != prefix.Masked() || prefix.Addr().Is4In6() || prefix.Addr().Zone() != "" || prefix.Bits() == 0 || slices.Contains(rule.ranges, prefix) {
				return nil, invalid
			}
			switch rule.network {
			case "private":
				if !privatePrefix(prefix) {
					return nil, invalid
				}
			case "development":
				if !prefix.Addr().IsLoopback() || prefix.Bits() != prefix.Addr().BitLen() {
					return nil, invalid
				}
			}
			rule.ranges = append(rule.ranges, prefix)
		}
		key := net.JoinHostPort(rule.host, strconv.Itoa(rule.port))
		if _, exists := policy.targets[key]; exists {
			return nil, invalid
		}
		if ip, err := netip.ParseAddr(rule.host); err == nil && !rule.allows(ip) {
			return nil, invalid
		}
		policy.targets[key] = rule
	}
	return policy, nil
}

func canonicalHost(host string) string {
	if host == "" || len(host) > 253 || strings.ContainsAny(host, "%:/\\@?#[] \t\r\n") {
		// IPv6 literals contain colons but never zones or URL brackets here.
		if ip, err := netip.ParseAddr(host); err == nil && ip.Zone() == "" && !ip.Is4In6() {
			return ip.String()
		}
		return ""
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		if ip.Is4In6() {
			return ""
		}
		return ip.String()
	}
	host = strings.ToLower(host)
	if strings.HasSuffix(host, ".") {
		return ""
	}
	allNumeric := true
	for label := range strings.SplitSeq(host, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return ""
		}
		for _, r := range label {
			if r != '-' && (r < 'a' || r > 'z') && (r < '0' || r > '9') {
				return ""
			}
			if r < '0' || r > '9' {
				allNumeric = false
			}
		}
	}
	if allNumeric {
		return ""
	} // alternate integer/octal IPv4 spellings are not DNS names.
	return host
}

func metadataHost(host string) bool {
	return slices.Contains([]string{"metadata.google.internal", "metadata.google", "instance-data.ec2.internal", "metadata.tencentyun.com"}, host)
}

func privatePrefix(prefix netip.Prefix) bool {
	for _, parent := range []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("172.16.0.0/12"), netip.MustParsePrefix("192.168.0.0/16"), netip.MustParsePrefix("fc00::/7")} {
		if prefix.Bits() >= parent.Bits() && parent.Contains(prefix.Addr()) {
			return true
		}
	}
	return false
}

func (rule targetRule) allows(ip netip.Addr) bool {
	if !ip.IsValid() || ip.Zone() != "" {
		return false
	}
	ip = ip.Unmap()
	if !ip.IsValid() || ip.Zone() != "" || ip == netip.MustParseAddr("fd00:ec2::254") || ip == netip.MustParseAddr("168.63.129.16") {
		return false
	}
	switch rule.network {
	case "public":
		// Reuse the gateway's special-use checks, then tighten IPv6 and the
		// deprecated relay ranges for this dedicated MCP boundary.
		baseline := common.SSRFProtection{IpFilterMode: false, ApplyIPFilterForDomain: true}
		if baseline.ValidateResolvedIP(rule.host, net.IP(ip.AsSlice())) != nil || !ip.IsGlobalUnicast() {
			return false
		}
		if ip.Is6() && (!netip.MustParsePrefix("2000::/3").Contains(ip) || netip.MustParsePrefix("2002::/16").Contains(ip) || netip.MustParsePrefix("3fff::/20").Contains(ip)) {
			return false
		}
		if netip.MustParsePrefix("192.88.99.0/24").Contains(ip) {
			return false
		}
	case "private":
		if !ip.IsPrivate() {
			return false
		}
	case "development":
		if !ip.IsLoopback() {
			return false
		}
	default:
		return false
	}
	if len(rule.ranges) == 0 {
		return rule.network == "public"
	}
	return slices.ContainsFunc(rule.ranges, func(prefix netip.Prefix) bool { return prefix.Contains(ip) })
}

type endpoint struct {
	raw, host, port string
	rule            targetRule
}

func (policy *Policy) endpoint(raw string) (endpoint, error) {
	blocked := &Error{TargetBlocked}
	if policy == nil || policy.targets == nil || policy.slots == nil || len(raw) > 2048 || strings.ContainsAny(raw, "\r\n\t\\") {
		return endpoint{}, blocked
	}
	u, err := url.Parse(raw)
	if err != nil || !slices.Contains([]string{"http", "https"}, u.Scheme) || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawFragment != "" || u.Opaque != "" || u.RawPath != "" || u.String() != raw {
		return endpoint{}, blocked
	}
	host := canonicalHost(u.Hostname())
	if host == "" || metadataHost(host) || strings.ContainsAny(u.Path, "\r\n\x00\\") {
		return endpoint{}, blocked
	}
	port := u.Port()
	if port == "" {
		port = "443"
		if u.Scheme == "http" {
			port = "80"
		}
	}
	parsed, err := strconv.Atoi(port)
	if err != nil || parsed < 1 || parsed > 65535 || port != strconv.Itoa(parsed) {
		return endpoint{}, blocked
	}
	rule, ok := policy.targets[net.JoinHostPort(host, port)]
	if !ok || u.Scheme == "http" && !rule.allowHTTP {
		return endpoint{}, blocked
	}
	return endpoint{raw: raw, host: host, port: port, rule: rule}, nil
}
