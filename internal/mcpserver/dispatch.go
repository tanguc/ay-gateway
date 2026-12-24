// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package mcpserver

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"

	"github.com/MoeForge/moego/json"
	"github.com/tanguc/ay-gateway/internal/api/handlers/management"
	"gopkg.in/yaml.v3"
)

// forwardedHeaders are copied from the MCP request to every in-process management
// request, so the management middleware sees the same key and the same client IP.
var forwardedHeaders = []string{
	"Authorization", "X-Management-Key", "X-Forwarded-For", "X-Real-IP", "X-Forwarded-Proto",
}

// caller dispatches management requests through the gateway's own router on
// behalf of one authenticated MCP request.
type caller struct {
	handler    http.Handler
	remoteAddr string
	header     http.Header
	host       string
}

func newCaller(handler http.Handler, r *http.Request) *caller {
	h := make(http.Header)
	for _, name := range forwardedHeaders {
		for _, v := range r.Header.Values(name) {
			h.Add(name, v)
		}
	}
	return &caller{handler: handler, remoteAddr: r.RemoteAddr, header: h, host: r.Host}
}

// response is one management reply.
type response struct {
	status      int
	contentType string
	body        []byte
}

func (r response) ok() bool { return r.status >= 200 && r.status < 300 }

// do runs one management request. body is JSON-encoded unless it is already []byte.
func (c *caller) do(ctx context.Context, method, path string, query url.Values, body any, contentType string) (response, error) {
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case []byte:
		reader = bytes.NewReader(b)
	default:
		raw, err := json.Marshal(b)
		if err != nil {
			return response{}, fmt.Errorf("encode request body: %w", err)
		}
		reader = bytes.NewReader(raw)
		if contentType == "" {
			contentType = "application/json"
		}
	}
	target := path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(management.WithMCPFront(ctx), method, target, reader)
	if err != nil {
		return response{}, fmt.Errorf("build management request: %w", err)
	}
	req.RemoteAddr = c.remoteAddr
	req.Host = c.host
	for name, values := range c.header {
		for _, v := range values {
			req.Header.Add(name, v)
		}
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	rec := httptest.NewRecorder()
	c.handler.ServeHTTP(rec, req)
	res := rec.Result()
	defer func() { _ = res.Body.Close() }()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		return response{}, fmt.Errorf("read management response: %w", err)
	}
	return response{status: res.StatusCode, contentType: res.Header.Get("Content-Type"), body: data}, nil
}

// knownSecrets reads the live config and returns every secret value in it, plus
// the caller's own key, so responses can be scrubbed of them anywhere.
func (c *caller) knownSecrets(ctx context.Context) []string {
	var out []string
	for _, name := range []string{"Authorization", "X-Management-Key"} {
		v := strings.TrimSpace(c.header.Get(name))
		if v == "" {
			continue
		}
		if parts := strings.SplitN(v, " ", 2); len(parts) == 2 && strings.EqualFold(parts[0], "bearer") {
			v = strings.TrimSpace(parts[1])
		}
		out = append(out, v)
	}
	// the raw file holds every secret, plugin subtrees included
	res, err := c.do(ctx, http.MethodGet, "/v0/management/config.yaml", nil, nil, "")
	if err != nil || !res.ok() {
		return out
	}
	out = append(out, commentSecrets(string(res.body))...)
	dec := yaml.NewDecoder(bytes.NewReader(res.body))
	for {
		var v any
		if dec.Decode(&v) != nil {
			break
		}
		collectSecrets(v, taintNone, &out)
	}
	return out
}
