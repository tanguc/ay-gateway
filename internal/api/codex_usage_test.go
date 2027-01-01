package api

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MoeForge/moego/json"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

func codexUsageFixture(t *testing.T, upstream http.HandlerFunc) *Server {
	t.Helper()
	fake := httptest.NewServer(upstream)
	t.Cleanup(fake.Close)
	previous := codexUsageURL
	codexUsageURL = fake.URL + "/backend-api/wham/usage"
	t.Cleanup(func() { codexUsageURL = previous })
	s := modelListServer(t)
	for _, id := range []string{"one.json", "two.json", "old.json", "other.json", "empty.json"} {
		auth := &ayauth.Auth{ID: id, FileName: "/auth/file-" + id, Provider: "codex", Disabled: id == "old.json",
			Metadata: map[string]any{"access_token": "upstream-" + id, "account_id": "workspace"}}
		if id == "other.json" {
			auth.Provider = "claude"
		}
		if id == "empty.json" {
			auth.Metadata = nil
		}
		if _, err := s.handlers.AuthManager.Register(ayauth.WithSkipPersist(context.Background()), auth); err != nil {
			t.Fatal(err)
		}
	}
	s.watchRules(&fakeScopeHost{running: s.cfg})
	t.Cleanup(func() { s.watchRules(nil) })
	return s
}

func askCodexUsage(s *Server, id, key string) *httptest.ResponseRecorder {
	path := "/v1/codex/usage"
	if id != "" {
		path += "?auth=" + sha256Hex(id)
	}
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	rr := httptest.NewRecorder()
	s.engine.ServeHTTP(rr, req)
	return rr
}

func TestCodexUsageReadsOnlyTheRequestedLogin(t *testing.T) {
	var calls atomic.Int32
	s := codexUsageFixture(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/backend-api/wham/usage" || r.Header.Get("Authorization") != "Bearer upstream-one.json" || r.Header.Get("ChatGPT-Account-Id") != "workspace" {
			t.Error("wrong login or endpoint")
		}
		_, _ = w.Write([]byte(`{"plan_type":"prolite","email":"private","rate_limit":{"primary_window":{"used_percent":12.5,"limit_window_seconds":604800,"reset_at":4102444800,"other":"private"}},"credits":{"has_credits":true,"balance":"3.50"},"rate_limit_reset_credits":{"available_count":0},"additional_rate_limits":[{"limit_name":"extra","rate_limit":{"secondary_window":{"used_percent":0,"reset_after_seconds":90}}}]}`))
	})
	for _, id := range []string{"one.json", "file-one.json"} {
		rr := askCodexUsage(s, id, looseKey)
		var got codexUsageReport
		if rr.Code != 200 || strings.Contains(rr.Body.String(), "private") || json.Unmarshal(rr.Body.Bytes(), &got) != nil {
			t.Fatalf("%d %s", rr.Code, rr.Body.String())
		}
		w := got.Limits.Primary
		if got.Plan != "prolite" || w == nil || w.Used == nil || *w.Used != 12.5 || w.Seconds != 604800 || w.Reset != 4102444800 || got.Resets == nil || got.Resets.Available == nil || *got.Resets.Available != 0 || got.Credits == nil || len(got.Extra) != 1 || got.Extra[0].Limits.Secondary.Reset == 0 {
			t.Fatalf("lost limits: %s", rr.Body.String())
		}
	}
	if calls.Load() != 1 {
		t.Error("a fresh result was fetched twice")
	}
	for id, status := range map[string]int{"": 400, "old.json": 404, "other.json": 404, "missing.json": 404, "empty.json": 503} {
		if got := askCodexUsage(s, id, looseKey).Code; got != status {
			t.Errorf("%s: %d want %d", id, got, status)
		}
	}
	if got := askCodexUsage(s, "one.json", "").Code; got != 401 {
		t.Errorf("no key: %d", got)
	}
	if got := askCodexUsage(s, "one.json", firstKey); got.Code != 404 || got.Body.String() != askCodexUsage(s, "missing.json", firstKey).Body.String() {
		t.Error("a cached login was visible outside its scope")
	}
	if got := askCodexUsage(s, "one.json", acmeKey).Code; got != 200 {
		t.Errorf("pinned key: %d", got)
	}
	if calls.Load() != 1 {
		t.Error("unexpected upstream request")
	}
}

func TestCodexUsageExpiresAtReset(t *testing.T) {
	now := time.Unix(4102444800, 0)
	until := now.Add(time.Minute)
	zero, after := 0.0, int64(12)
	limits := codexWindows{Primary: &codexWindow{Used: &zero, After: &after}, Secondary: &codexWindow{}}
	limits.prepare(now, &until)
	if limits.Primary == nil || limits.Primary.Reset != now.Unix()+after || limits.Primary.After != nil || limits.Secondary != nil || until.Unix() != now.Unix()+after {
		t.Fatalf("limits = %+v, cache expires %s", limits, until)
	}
}

func TestCodexUsageRefusalsAndCache(t *testing.T) {
	var calls atomic.Int32
	s := codexUsageFixture(t, func(w http.ResponseWriter, r *http.Request) {
		switch calls.Add(1) {
		case 1:
			w.WriteHeader(401)
		case 2:
			_, _ = w.Write([]byte(`{"plan_type":"free"}`))
			return
		case 3:
			w.Header().Set("Retry-After", "75")
			w.WriteHeader(429)
		default:
			w.WriteHeader(403)
		}
		_, _ = w.Write([]byte(`{"error":"private"}`))
	})
	for _, want := range []int{401, 502, 429, 429} {
		rr := askCodexUsage(s, "one.json", looseKey)
		if rr.Code != want || strings.Contains(rr.Body.String(), "private") || (want == 429 && rr.Header().Get("Retry-After") != "75") {
			t.Fatalf("want %d, got %d %s", want, rr.Code, rr.Body.String())
		}
	}
	if got := askCodexUsage(s, "two.json", looseKey).Code; got != 403 {
		t.Errorf("other login: %d", got)
	}
	auth, _ := s.handlers.AuthManager.GetByID("one.json")
	auth.Metadata["access_token"] = "renewed"
	if got := s.codexUsageFor(context.Background(), auth).status; got != 403 {
		t.Errorf("new token reused old rate limit: %d", got)
	}
}

// renewsToFree is the codex executor of a login whose paid plan is gone.
type renewsToFree struct{ answersExecutor }

func (*renewsToFree) Identifier() string { return "codex" }

func (*renewsToFree) Refresh(_ context.Context, auth *ayauth.Auth) (*ayauth.Auth, error) {
	out := auth.Clone()
	out.Metadata["access_token"], out.Metadata["id_token"], out.Metadata["plan_type"] = "renewed", codexIDToken("free"), "free"
	return out, nil
}

func codexIDToken(plan string) string {
	return "h." + base64.RawURLEncoding.EncodeToString([]byte(`{"https://api.openai.com/auth":{"chatgpt_plan_type":"`+plan+`"}}`)) + ".s"
}

func TestCodexUsageOfAnEndedPlan(t *testing.T) {
	s := codexUsageFixture(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"plan_type":"free","rate_limit":{"primary_window":{"used_percent":0,"limit_window_seconds":604800,"reset_at":4000000000}}}`))
	})
	manager, ctx := s.handlers.AuthManager, ayauth.WithSkipPersist(context.Background())
	manager.RegisterExecutor(&renewsToFree{})
	if _, err := manager.Register(ctx, &ayauth.Auth{ID: "paid.json", FileName: "/auth/paid.json", Provider: "codex", Status: ayauth.StatusActive, Attributes: map[string]string{"plan_type": "pro"},
		Metadata: map[string]any{"access_token": "paid", "refresh_token": "refresh", "id_token": codexIDToken("pro"), "plan_type": "pro"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.ForceRefreshAuth(ctx, "paid.json"); err != nil {
		t.Fatal(err)
	}
	rr := askCodexUsage(s, "paid.json", looseKey)
	if rr.Code != http.StatusForbidden || !strings.Contains(rr.Body.String(), `"type":"plan_ended"`) || strings.Contains(rr.Body.String(), "retry_at") {
		t.Fatalf("%d %s", rr.Code, rr.Body)
	}
	if rr := askCodexUsage(s, "one.json", looseKey); rr.Code != http.StatusOK {
		t.Fatalf("another login: %d %s", rr.Code, rr.Body)
	}
}
