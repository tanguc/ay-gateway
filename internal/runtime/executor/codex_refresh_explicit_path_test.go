package executor

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tanguc/tosun-gateway/v8/internal/config"
	sdkauth "github.com/tanguc/tosun-gateway/v8/sdk/auth"
	tosunauth "github.com/tanguc/tosun-gateway/v8/sdk/tosun/auth"
)

func TestCodexRefreshWithExplicitFilePathStore(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "credential.json")
	if errWrite := os.WriteFile(path, []byte(`{"type":"codex","access_token":"valid","refresh_token":"explicit-file-grant","expired":"2099-01-01T00:00:00Z"}`), 0o600); errWrite != nil {
		t.Fatal(errWrite)
	}
	calls := 0
	original := http.DefaultTransport
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"access_token":"new-access","refresh_token":"new-refresh","expires_in":3600}`)), Request: req}, nil
	})
	t.Cleanup(func() { http.DefaultTransport = original })
	store := sdkauth.NewFileTokenStore()
	manager := tosunauth.NewManager(store, nil, nil)
	manager.RegisterExecutor(NewCodexExecutor(&config.Config{AuthDir: dir}))
	auth := &tosunauth.Auth{ID: path, FileName: path, Provider: "codex", Status: tosunauth.StatusActive, Attributes: map[string]string{tosunauth.AttributePath: path}, Metadata: map[string]any{"access_token": "valid", "refresh_token": "explicit-file-grant", "expired": "2099-01-01T00:00:00Z"}}
	if _, errRegister := manager.Register(context.Background(), auth); errRegister != nil {
		t.Fatal(errRegister)
	}
	if _, errRefresh := manager.ForceRefreshAuth(context.Background(), auth.ID); errRefresh != nil {
		t.Fatalf("valid explicit-path file store cannot refresh: %v, upstream calls=%d", errRefresh, calls)
	}
	if calls != 1 {
		t.Fatalf("upstream calls=%d, want 1", calls)
	}
}
