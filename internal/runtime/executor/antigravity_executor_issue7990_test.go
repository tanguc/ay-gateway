package executor

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	tosunauth "github.com/tanguc/tosun-gateway/v8/sdk/tosun/auth"
	tosunexecutor "github.com/tanguc/tosun-gateway/v8/sdk/tosun/executor"
	sdktranslator "github.com/tanguc/tosun-gateway/v8/sdk/translator"
)

func TestAntigravityIssue7990ExecuteStreamRejectsHTTP200WithoutSSEJSON(t *testing.T) {
	for _, tc := range []struct {
		name string
		body string
	}{
		{name: "empty body"},
		{name: "HTML body", body: "<html>502 Bad Gateway</html>"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resetAntigravityCreditsRetryState()
			t.Cleanup(resetAntigravityCreditsRetryState)

			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				w.WriteHeader(http.StatusOK)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()

			exec := NewAntigravityExecutor(newIssue7882PooledConfig("", true))
			auth := newIssue7882Auth(t.Name(), server.URL)
			t.Cleanup(func() { closeAntigravityAuthIdleTransports(auth) })
			markAntigravityCreditsPermanentlyDisabled(auth)
			ctx := tosunauth.WithAntigravityCredits(context.Background())
			result, errExecute := exec.ExecuteStream(ctx, auth, tosunexecutor.Request{
				Model:   "gemini-3.7-flash",
				Payload: []byte(`{"model":"gemini-3.7-flash","stream":true,"messages":[{"role":"user","content":"hello"}]}`),
			}, tosunexecutor.Options{
				SourceFormat:   sdktranslator.FormatOpenAI,
				ResponseFormat: sdktranslator.FormatOpenAI,
				Stream:         true,
			})
			if errExecute != nil {
				t.Fatalf("ExecuteStream() error = %v", errExecute)
			}

			var streamErr error
			for chunk := range result.Chunks {
				if chunk.Err != nil {
					streamErr = chunk.Err
				}
				if len(chunk.Payload) != 0 {
					t.Fatalf("ExecuteStream() emitted payload for invalid upstream response: %q", chunk.Payload)
				}
			}
			statusError, ok := streamErr.(interface {
				StatusCode() int
				ErrorCode() string
			})
			if !ok || statusError.StatusCode() != http.StatusBadGateway {
				t.Fatalf("ExecuteStream() stream error = %v (%T), want 502", streamErr, streamErr)
			}
			if statusError.ErrorCode() != tosunauth.ErrorCodeTransientTransport {
				t.Fatalf("ExecuteStream() error code = %q, want %q", statusError.ErrorCode(), tosunauth.ErrorCodeTransientTransport)
			}
			if _, loaded := antigravityCreditsFailureByAuth.Load(auth.ID); !loaded {
				t.Fatal("invalid upstream response cleared prior credits failure state")
			}
		})
	}
}
