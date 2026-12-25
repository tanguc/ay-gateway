// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/api/handlers/management"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
)

const usageV8 = "/v8/management/observability/usage/"

func usageEnv(t *testing.T, accounts func() []consumerusage.Account) (*consumersEnv, *consumerusage.Recorder) {
	t.Helper()
	// limits are noted every 10 minutes, and other tests can have used that up
	r := consumerusage.New()
	before := consumerusage.SetDefault(r)
	t.Cleanup(func() { consumerusage.SetDefault(before) })
	e := newConsumersEnv(t, consumersDoc)
	r.SetActive(func() bool { return true })
	r.SetNames(map[string]string{consumers.Sum(acmeKey): "acme"})
	r.SetAccounts(accounts)
	t.Cleanup(func() {
		_ = r.Flush(context.Background())
		r.SetActive(nil)
		r.SetAccounts(nil)
	})
	return e, r
}

func TestUsageStatsRoute(t *testing.T) {
	now := time.Now()
	e, r := usageEnv(t, func() []consumerusage.Account {
		return []consumerusage.Account{{ID: "stats-one.json", Name: "one@acme.test", Provider: "claude", ObservedAt: now,
			Signals: map[string]string{"Anthropic-Ratelimit-Unified-5h-Utilization": "0.5"}}}
	})
	rec := coreusage.Record{APIKey: acmeKey, IsNativeKey: true, Provider: "claude", AuthID: "stats-one.json", Model: "stats-m", RequestedAt: now,
		TTFT: 200 * time.Millisecond, Latency: 2 * time.Second, Detail: coreusage.Detail{InputTokens: 3, OutputTokens: 5}}
	r.HandleUsage(context.Background(), rec)
	r.HandleUsage(context.Background(), rec)
	if err := r.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"", "&bucket=day", "&bucket=hour", "&bucket=day&tz=Asia/Kolkata",
		"&from=" + url.QueryEscape(now.Add(-time.Hour).UTC().Format(time.RFC3339))} {
		out := e.must(t, http.StatusOK, "GET", usageV8+"stats?group_by=account&model=stats-m"+query, "")
		groups := out["groups"].([]any)
		if len(groups) != 1 {
			t.Fatalf("%s: groups = %v", query, groups)
		}
		g := groups[0].(map[string]any)
		if g["account_name"] != "one@acme.test" || g["provider"] != "claude" || g["requests"] != 2.0 || g["avg_ttft_ms"] != 200.0 || g["avg_duration_ms"] != 2000.0 {
			t.Errorf("%s: group = %v", query, g)
		}
		if buckets, ok := out["buckets"].([]any); ok {
			sum := 0.0
			for _, v := range out["series"].(map[string]any)["requests"].([]any) {
				sum += v.(float64)
			}
			if sum != 2 || len(g["series"].(map[string]any)["requests"].([]any)) != len(buckets) {
				t.Errorf("%s: %v requests over %d buckets", query, sum, len(buckets))
			}
		} else if strings.Contains(query, "bucket") {
			t.Errorf("%s: no buckets", query)
		}
	}
	if out := e.must(t, http.StatusOK, "GET", usageV8+"stats?bucket=hour", ""); out["timezone"] != "UTC" {
		t.Errorf("hours are in %v", out["timezone"])
	}
	// a zone cannot apply to days of which there are no hours
	if out := e.must(t, http.StatusOK, "GET", usageV8+"stats?tz=Asia/Kolkata&from=2025-01-01&to=2025-01-31", ""); out["timezone"] == "Asia/Kolkata" {
		t.Error("claims a zone it does not have")
	}
	for query, code := range map[string]string{
		"group_by=key": "invalid_query", "bucket=week": "invalid_query", "top=0": "invalid_query", "top=201": "invalid_query",
		"order=cost": "invalid_query", "tz=Nowhere/Land": "invalid_query", "from=yesterday": "invalid_period",
		"from=2026-02-02&to=2026-02-01": "invalid_period", "from=2020-01-01": "invalid_period",
		"bucket=hour&from=2025-01-01&to=2025-01-02": "hours_gone", "bucket=hour&top=200": "answer_too_large",
		strings.Repeat("model=m&", 51): "invalid_query",
	} {
		if status, out, _ := e.do(t, "GET", usageV8+"stats?"+query, ""); status != 400 || out["error"] != code {
			t.Errorf("%s = %d %v, want %s", query, status, out, code)
		}
	}

	out := e.must(t, http.StatusOK, "GET", usageV8+"limits?account=stats-one.json", "")
	lines := out["limits"].([]any)
	if len(lines) != 1 {
		t.Fatalf("limits = %v", out)
	}
	line := lines[0].(map[string]any)
	if points := line["points"].([]any); line["window"] != "5h" || len(points) != 1 || points[0].([]any)[1] != 50.0 {
		t.Errorf("line = %v", line)
	}
	if status, _, _ := e.do(t, "GET", usageV8+"limits?from=2020-01-01", ""); status != 400 {
		t.Errorf("an old period = %d", status)
	}
}

func TestUsageAccountNames(t *testing.T) {
	m := coreauth.NewManager(nil, nil, nil)
	key := func(id, name, secret string) *coreauth.Auth {
		return &coreauth.Auth{ID: id, Provider: "openai-compatibility", Attributes: map[string]string{"compat_name": name, "api_key": secret}}
	}
	for _, a := range []*coreauth.Auth{
		{ID: "a.json", Provider: "claude", Label: "label", Metadata: map[string]any{"email": "one@acme.test"}},
		{ID: "b.json", Provider: "claude", Label: "label"},
		{ID: "c.json", Provider: "claude"},
		key("d", "solo", "planted-secret-1"), key("e", "pool", "planted-secret-2"), key("f", "pool", "planted-secret-3"),
		{ID: "g", Provider: "claude", Label: "claude-apikey", Attributes: map[string]string{"api_key": "planted-secret-4"}},
	} {
		if _, err := m.Register(coreauth.WithSkipPersist(context.Background()), a); err != nil {
			t.Fatal(err)
		}
	}
	short := func(secret string) string { return " (" + consumers.Short(consumers.Sum(secret)) + ")" }
	want := map[string]string{"a.json": "one@acme.test", "b.json": "label", "c.json": "c", "d": "solo",
		"e": "pool" + short("planted-secret-2"), "f": "pool" + short("planted-secret-3"), "g": "claude key" + short("planted-secret-4")}
	got := map[string]string{}
	for _, a := range management.UsageAccounts(m) {
		got[a.ID] = a.Name
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("got  %v\nwant %v", got, want)
	}
	if raw, _ := json.Marshal(management.UsageAccounts(m)); strings.Contains(string(raw), "planted-secret") {
		t.Fatal("a key is in the list")
	}
}
