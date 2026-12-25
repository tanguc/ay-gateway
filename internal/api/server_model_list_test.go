// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/registry"
)

// modelListServer has a pinned key, a scope key and a free one, and the models
// client-m, one-m, two-m and shared-m on the accounts of consumersDoc.
func modelListServer(t testing.TB) *Server {
	t.Helper()
	doc := strings.NewReplacer("ACMESUM", consumers.Sum(acmeKey),
		`credentials:
            - "client-*"`, `credentials:
            - "client-*"
          client_keys_sha256:
            - "`+consumers.Sum(firstKey)+`"`).Replace(consumersDoc)
	cfg, err := config.ParseConfigBytes([]byte(doc))
	if err != nil {
		t.Fatal(err)
	}
	cfg.ClaudeCode.DisableCloakingModelList = true // plain names to compare
	reg := registry.GetGlobalRegistry()
	for id, provider := range map[string]string{"one.json": "claude", "two.json": "claude", "client-1.json": "openai"} {
		name := "listtest-" + strings.TrimSuffix(strings.TrimSuffix(id, ".json"), "-1")
		reg.RegisterClient(id, provider, []*registry.ModelInfo{{ID: name, Object: "model", OwnedBy: "acme"}, {ID: "listtest-shared", Object: "model", OwnedBy: "acme"}})
		t.Cleanup(func() { reg.UnregisterClient(id) })
	}
	tt, ok := t.(*testing.T)
	if !ok {
		s := &Server{cfg: cfg}
		s.keyScopes.Store(consumers.FromConfig(cfg))
		return s
	}
	return newTestServerWithConfig(tt, cfg)
}

func listed(t *testing.T, s *Server, key, path string, header ...string) []string {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Authorization", "Bearer "+key)
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	rec := httptest.NewRecorder()
	s.engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s = %d %s", path, rec.Code, rec.Body)
	}
	var out struct{ Data, Models []map[string]any }
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, m := range append(out.Data, out.Models...) {
		id := fmt.Sprint(m["id"])
		if m["id"] == nil {
			id = fmt.Sprint(m["slug"])
		}
		if m["id"] == nil && m["slug"] == nil {
			id = fmt.Sprint(m["name"])
		}
		if name, ok := strings.CutPrefix(id[max(0, strings.Index(id, "listtest-")):], "listtest-"); ok {
			ids = append(ids, name)
		}
	}
	slices.Sort(ids)
	return slices.Compact(ids)
}

func TestModelListShowsWhatAKeyCanUse(t *testing.T) {
	s := modelListServer(t)
	host := &fakeScopeHost{running: s.cfg}
	s.watchRules(host)
	t.Cleanup(func() { s.watchRules(nil) })
	shapes := map[string][]string{
		"/v1/models":                      nil,
		"/v1/models?limit=1000":           {"Anthropic-Version", "2023-06-01"},
		"/v1/models?client_version=0.100": nil,
		"/v1/models?grok":                 {"User-Agent", "grok-shell/0.2.119"},
		"/v1beta/models":                  nil,
	}
	all := "[client one shared two]"
	for path, header := range shapes {
		for key, want := range map[string]string{acmeKey: "[one shared]", firstKey: "[client shared]", looseKey: "[one shared two]"} {
			if got := fmt.Sprint(listed(t, s, key, path, header...)); got != want {
				t.Errorf("%s with %s: got %s, want %s", path, key[:5], got, want)
			}
		}
	}
	// an account that signs in later is there at once
	reg := registry.GetGlobalRegistry()
	reg.RegisterClient("client-2.json", "openai", []*registry.ModelInfo{{ID: "listtest-later"}})
	t.Cleanup(func() { reg.UnregisterClient("client-2.json") })
	if got := fmt.Sprint(listed(t, s, firstKey, "/v1/models")); got != "[client later shared]" {
		t.Errorf("after a sign-in: %s", got)
	}
	reg.UnregisterClient("client-2.json")
	// a changed pin counts from the reload on
	next := s.cfg.CloneForRuntime()
	doc := strings.Replace(strings.Replace(consumersDoc, "ACMESUM", consumers.Sum(acmeKey), 1), `"one.json"`, `"two.json"`, 1)
	parsed, err := config.ParseConfigBytes([]byte(doc))
	if err != nil {
		t.Fatal(err)
	}
	next.Plugins = parsed.Plugins
	s.applyAccessConfig(s.cfg, next)
	if got := fmt.Sprint(listed(t, s, acmeKey, "/v1/models")); got != "[shared two]" {
		t.Errorf("after a change: %s", got)
	}
	// nobody gets in without the required plugin, or while it refuses its config
	host.inactive = true
	for _, key := range []string{acmeKey, firstKey, looseKey} {
		if got := fmt.Sprint(listed(t, s, key, "/v1/models")); got != "[]" {
			t.Errorf("%s without the plugin: %s", key[:5], got)
		}
	}
	host.degraded = true
	if got := fmt.Sprint(listed(t, s, looseKey, "/v1/models")); got != "[]" {
		t.Errorf("with a refused config: %s", got)
	}
	host.degraded = false
	open := s.cfg.CloneForRuntime()
	open.Plugins.Require = nil
	s.applyAccessConfig(s.cfg, open)
	if got := fmt.Sprint(listed(t, s, acmeKey, "/v1/models")); got != all {
		t.Errorf("without the plugin, not required: %s", got)
	}
}

// The pin of a key of a pool can be wider than the pool after an edit of the
// file by hand. Requests go by both, so the list does too.
func TestModelListOfAPoolKeyGoesByThePoolToo(t *testing.T) {
	s := modelListServer(t)
	s.watchRules(&fakeScopeHost{running: s.cfg})
	t.Cleanup(func() { s.watchRules(nil) })
	doc := strings.Replace(strings.Replace(consumersDoc, "ACMESUM", consumers.Sum(acmeKey), 1), `- "one.json"`, `- "one.json"
            - "two.json"`, 1)
	parsed, err := config.ParseConfigBytes([]byte(doc))
	if err != nil {
		t.Fatal(err)
	}
	next := s.cfg.CloneForRuntime()
	next.Plugins = parsed.Plugins
	s.applyAccessConfig(s.cfg, next)
	if got := fmt.Sprint(listed(t, s, acmeKey, "/v1/models")); got != "[one shared two]" {
		t.Fatalf("without a pool: %s", got)
	}
	pooled := next.CloneForRuntime()
	pooled.Pools = config.Pools{{Name: "p", Accounts: []config.PoolAccount{{ID: "one.json"}}}}
	pooled.PoolKeys = config.PoolKeys{{ID: "acme", Name: "acme", Pool: "p"}}
	s.applyAccessConfig(next, pooled)
	if got := fmt.Sprint(listed(t, s, acmeKey, "/v1/models")); got != "[one shared]" {
		t.Errorf("with a pool of one account: %s", got)
	}
	if got := fmt.Sprint(listed(t, s, looseKey, "/v1/models")); got != "[one shared two]" {
		t.Errorf("a key without a pool: %s", got)
	}
	gone := pooled.CloneForRuntime()
	gone.Pools = nil
	s.applyAccessConfig(pooled, gone)
	if got := fmt.Sprint(listed(t, s, acmeKey, "/v1/models")); got != "[]" {
		t.Errorf("with a pool that is gone: %s", got)
	}
}

func BenchmarkModelsForClient(b *testing.B) {
	reg := registry.GetGlobalRegistry()
	for a := range 10 {
		id := fmt.Sprintf("client-bench%d.json", a)
		var models []*registry.ModelInfo
		for m := range 15 {
			models = append(models, &registry.ModelInfo{ID: fmt.Sprint("bench-", m)})
		}
		reg.RegisterClient(id, "openai", models)
		b.Cleanup(func() { reg.UnregisterClient(id) })
	}
	s := modelListServer(b)
	reach := s.keyScopes.Load().Reach(consumers.Sum(firstKey))
	for b.Loop() {
		s.keyScopes.Load().Reach(consumers.Sum(firstKey))
		reg.ModelsOfClients(reach)
	}
}

// owned_by can be the name of an account, so a key sees it of an account it
// reaches, not of the one that registered the model last.
func TestModelListNamesNoAccountTheKeyCannotReach(t *testing.T) {
	s := modelListServer(t)
	host := &fakeScopeHost{running: s.cfg}
	s.watchRules(host)
	t.Cleanup(func() { s.watchRules(nil) })
	reg := registry.GetGlobalRegistry()
	for _, id := range []string{"one.json", "two.json", "client-1.json"} {
		provider := "claude"
		if id == "client-1.json" {
			provider = "openai"
		}
		reg.RegisterClient(id, provider, []*registry.ModelInfo{{ID: "listtest-shared", Object: "model", OwnedBy: "of-" + id}})
	}
	owner := func(key string) string {
		req := httptest.NewRequest(http.MethodGet, "/v1/models", nil)
		req.Header.Set("Authorization", "Bearer "+key)
		rec := httptest.NewRecorder()
		s.engine.ServeHTTP(rec, req)
		var out struct{ Data []map[string]any }
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		for _, m := range out.Data {
			if m["id"] == "listtest-shared" {
				return fmt.Sprint(m["owned_by"])
			}
		}
		return "not listed: " + rec.Body.String()
	}
	for key, want := range map[string]string{acmeKey: "of-one.json", firstKey: "of-client-1.json", looseKey: "of-one.json"} {
		if got := owner(key); got != want {
			t.Errorf("%s: owned_by %s, want %s", key[:5], got, want)
		}
	}
}
