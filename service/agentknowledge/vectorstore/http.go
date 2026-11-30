// Package vectorstore connects the knowledge index to configured embedding and
// Milvus services. SQL remains authoritative for access and document content.
package vectorstore

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type endpoint struct {
	base  string
	token string
}

var httpClient = &http.Client{
	Timeout:       90 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func newEndpoint(base, token string) (endpoint, error) {
	u, err := url.Parse(strings.TrimSpace(base))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery {
		return endpoint{}, errors.New("invalid vector service URL")
	}
	if strings.ContainsAny(token, "\r\n") {
		return endpoint{}, errors.New("invalid vector service credentials")
	}
	return endpoint{strings.TrimRight(u.String(), "/"), token}, nil
}

// Response bodies and transport errors can contain provider credentials,
// request paths or private document excerpts. Return only local diagnostics.
func (e endpoint) post(ctx context.Context, path string, payload, result any) error {
	const maxBytes = 16 << 20
	wire, err := common.Marshal(payload)
	if err != nil || len(wire) > maxBytes {
		return errors.New("invalid vector service request")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.base+path, bytes.NewReader(wire))
	if err != nil {
		return errors.New("invalid vector service request")
	}
	req.Header.Set("Content-Type", "application/json")
	// Milvus otherwise serializes Int64 values as strings for JavaScript.
	req.Header.Set("Accept-Type-Allow-Int64", "true")
	if e.token != "" {
		req.Header.Set("Authorization", "Bearer "+e.token)
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New("vector service connection failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("vector service HTTP status %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil || len(data) > maxBytes || common.Unmarshal(data, result) != nil {
		return errors.New("invalid vector service response")
	}
	return nil
}

func validVector(v []float32, dimension int) bool {
	if len(v) != dimension {
		return false
	}
	nonzero := false
	for _, x := range v {
		if math.IsNaN(float64(x)) || math.IsInf(float64(x), 0) {
			return false
		}
		nonzero = nonzero || x != 0
	}
	return nonzero
}
