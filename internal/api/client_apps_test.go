// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"bytes"
	"context"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/clientapp"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
	"github.com/tanguc/ay-gateway/internal/kvstore"
	"github.com/tanguc/ay-gateway/internal/usagecmd"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
)

func useApp(key string, app clientapp.App) {
	consumerusage.Default().HandleUsage(clientapp.With(context.Background(), app), coreusage.Record{APIKey: key, IsNativeKey: true, Provider: "claude", AuthID: usageOne,
		Model: "claude-opus-5-5", RequestedAt: time.Now(), Detail: coreusage.Detail{InputTokens: 1000, OutputTokens: 1000}})
}

func appsEnv(t *testing.T) *consumersEnv {
	t.Helper()
	if err := kvstore.ConfigureLocal(true, t.TempDir()+"/kv.db"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = kvstore.ShutdownLocal() })
	e := clientUsageEnv(t, consumersDoc)
	e.server.engine.GET("/v1/usage/apps", AuthMiddleware(e.server.accessManager), e.server.usageApps)
	useApp(acmeKey, clientapp.App{ID: "claude-code", Kind: "coding-agent", Version: "2.1.358", By: "header", Mode: "headless"})
	useApp(looseKey, clientapp.App{ID: "unknown:others-tool:0a0a0a0a", Kind: "unknown", Version: "9.9"})
	return e
}

func TestAppsPerKey(t *testing.T) {
	e := appsEnv(t)
	status, out, raw := e.as(t, acmeKey, "/v1/usage/apps")
	apps, _ := out["apps"].([]any)
	if status != 200 || out["access"] != "own" || len(apps) != 2 || strings.Contains(raw, "others-tool") || strings.Contains(raw, "0a0a0a0a") || strings.Contains(raw, "unnamed:") {
		t.Fatalf("%d %s", status, raw)
	}
	first := apps[0].(map[string]any)
	if first["app"] != "claude-code" || first["app_kind"] != "coding-agent" || first["app_version"] != "2.1.358" || first["recognized_by"] != "header" || fmt.Sprint(first["modes"]) != "[headless]" ||
		first["requests"] != 1.0 || first["input_tokens"] != 1000.0 || first["cost_usd"] != "0.024" || first["first_seen"] == nil || first["last_seen"] == nil {
		t.Errorf("%v", first)
	}
	if out["recorded_since"] != first["first_seen"] && !strings.HasPrefix(fmt.Sprint(first["first_seen"]), strings.TrimSuffix(fmt.Sprint(out["recorded_since"]), "Z")) {
		t.Errorf("recorded since %v, first seen %v", out["recorded_since"], first["first_seen"])
	}
	if last := apps[1].(map[string]any); last["app"] != "(not recorded)" || last["app_kind"] != "(not recorded)" || last["first_seen"] != nil || last["requests"] != 1.0 {
		t.Errorf("%v", last)
	}
	for path, want := range map[string]int{"/v1/usage/apps?consumer=acme": 200, "/v1/usage/apps?consumer=never": 403, "/v1/usage/apps?from=x": 400,
		"/v1/usage/stats?group_by=app&app=claude-code": 200} {
		if status, _, raw := e.as(t, acmeKey, path); status != want || strings.Contains(raw, "others-tool") {
			t.Errorf("%s = %d %s", path, status, raw)
		}
	}
	if status, _, _ := e.as(t, acmeKey, "/v8/management/observability/usage/apps"); status == 200 {
		t.Error("a client key reads the management route")
	}

	const base = "/v8/management/observability/usage/apps"
	_, _, raw = e.do(t, "GET", base, "")
	if !strings.Contains(raw, "unknown:others-tool:0a0a0a0a") || !strings.Contains(raw, "claude-code") {
		t.Errorf("%s", raw)
	}
	_, out, raw = e.do(t, "GET", "/v8/management/observability/usage/stats?group_by=app,app_kind&app_kind=coding-agent", "")
	if groups := out["groups"].([]any); len(groups) != 1 || groups[0].(map[string]any)["app"] != "claude-code" || groups[0].(map[string]any)["app_kind"] != "coding-agent" {
		t.Errorf("%s", raw)
	}
	for _, tc := range []struct {
		method, path, body string
		want               int
		text               string
	}{
		{"PUT", "/0a0a0a0a", `{"name":"Acme Tool"}`, 400, "invalid_name"}, {"PUT", "/0a0a0a0a", `{"name":"acme-tool","kind":"robot"}`, 400, "invalid_kind"},
		{"PUT", "/0a0a0a0a", `x`, 400, "invalid_body"}, {"PUT", "/99999999", `{"name":"acme-tool"}`, 404, "app_not_found"}, {"DELETE", "/99999999", "", 404, "app_not_found"},
		{"PUT", "/0a0a0a0a", `{"name":"acme-tool","kind":"automation"}`, 200, "acme-tool"},
	} {
		if status, _, raw := e.do(t, tc.method, base+tc.path, tc.body); status != tc.want || !strings.Contains(raw, tc.text) {
			t.Errorf("%s %s %s = %d %s", tc.method, tc.path, tc.body, status, raw)
		}
	}
	if _, _, raw = e.do(t, "GET", base, ""); !strings.Contains(raw, `"acme-tool"`) || !strings.Contains(raw, `"person"`) || strings.Contains(raw, "others-tool") {
		t.Errorf("%s", raw)
	}

	server := httptest.NewServer(e.server.engine)
	defer server.Close()
	t.Setenv(usagecmd.ManagementKeyEnv, mcpTestKey)
	run := func(args ...string) (int, string) {
		var out, errs bytes.Buffer
		status := usagecmd.Run(append([]string{"apps", "--url", server.URL}, args...), &out, &errs)
		return status, out.String() + errs.String()
	}
	for _, tc := range []struct {
		args   []string
		status int
		want   string
	}{
		{nil, 0, "acme-tool"}, {[]string{"acme"}, 0, "claude-code"}, {[]string{"reject", "0a0a0a0a"}, 0, "has no name any more"}, {nil, 0, "unknown:others-tool:0a0a0a0a"},
		{[]string{"name", "0a0a0a0a", "acme-two", "script"}, 0, "is now acme-two"}, {[]string{"name", "0a0a0a0a"}, 1, "give a consumer"}, {[]string{"reject"}, 1, "give a consumer"},
	} {
		if status, out := run(tc.args...); status != tc.status || !strings.Contains(out, tc.want) {
			t.Errorf("%v = %d %s", tc.args, status, out)
		}
	}
}

func TestTheProgramOfARequestIsNoted(t *testing.T) {
	e := clientUsageEnv(t, consumersDoc)
	var got clientapp.App
	e.server.engine.POST("/v1/probe", AuthMiddleware(e.server.accessManager), func(c *gin.Context) { got = clientapp.From(c.Request.Context()) })
	e.do(t, "POST", "/v1/probe", "{}", "Authorization", "Bearer "+acmeKey, "User-Agent", "claude-cli/2.1.358 (external, cli)")
	if got.ID != "claude-code" || got.Version != "2.1.358" {
		t.Errorf("%+v", got)
	}
}
