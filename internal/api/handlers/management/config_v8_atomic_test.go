// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

//go:build darwin || linux

package management

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
)

// A crash in the middle of a save must leave a whole config behind, so the
// file is replaced and never written over. Whoever has the old one open still
// reads all of it.
func TestConfigSavesReplaceTheFile(t *testing.T) {
	for name, tc := range map[string]struct {
		method, body string
		handle       func(*Handler) gin.HandlerFunc
	}{
		"v8":              {http.MethodPut, "config-version: 8\nserver: {port: 8318}\n", func(h *Handler) gin.HandlerFunc { return h.ConfigV8 }},
		"v0 file":         {http.MethodPut, "config-version: 8\nserver: {port: 8318}\n", func(h *Handler) gin.HandlerFunc { return h.PutConfigYAML }},
		"v0 single field": {http.MethodPut, `{"value":8318}`, func(h *Handler) gin.HandlerFunc { return h.PutRequestRetry }},
	} {
		t.Run(name, func(t *testing.T) { saveReplacesTheFile(t, tc.method, tc.body, tc.handle) })
	}
}

func saveReplacesTheFile(t *testing.T, method, body string, handle func(*Handler) gin.HandlerFunc) {
	gin.SetMode(gin.TestMode)
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte("config-version: 8\nserver: {port: 8317}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.LoadConfig(path)
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	old, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = old.Close() }()
	router := gin.New()
	router.Handle(method, "/config.yaml", handle(&Handler{cfg: cfg, configFilePath: path}))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(method, "/config.yaml", strings.NewReader(body)))
	if raw, _ := os.ReadFile(path); rec.Code != http.StatusOK || !strings.Contains(string(raw), "8318") {
		t.Fatalf("save = %d %s\n%s", rec.Code, rec.Body, raw)
	}
	if raw, _ := io.ReadAll(old); string(raw) != string(before) {
		t.Errorf("the old file was written over: %q", raw)
	}
}
