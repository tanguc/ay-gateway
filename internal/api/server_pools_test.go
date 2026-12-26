// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/registry"
	"github.com/tanguc/ay-gateway/internal/usagecmd"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

const v8p = "/v8/management/pools"

func poolFields(t *testing.T, e *consumersEnv, name string) map[string]any {
	t.Helper()
	for _, p := range e.must(t, http.StatusOK, "GET", v8p, "")["pools"].([]any) {
		if p := p.(map[string]any); p["name"] == name {
			return p
		}
	}
	t.Fatalf("no pool %s", name)
	return nil
}

func TestAChangedPoolChangesAllItsKeysInOneWrite(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	probe := e.probe(t)
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"coding","note":"for editors","accounts":["one.json"]}`)
	keys := map[string]string{}
	for _, name := range []string{"bot", "app"} {
		keys[name] = e.must(t, http.StatusCreated, "POST", v8c, fmt.Sprintf(`{"name":%q,"pool":"coding"}`, name))["key"].(string)
	}
	e.must(t, http.StatusOK, "PUT", v8c+"/acme/pool", `{"pool":"coding","force":true}`)
	e.must(t, http.StatusOK, "PATCH", rulesPath("app", "/rules"), `{"models":["gpt-6"]}`)
	applied := e.host.applied

	out := e.must(t, http.StatusOK, "PATCH", v8p+"/coding", `{"accounts":[{"id":"two.json","share":70},{"id":"client-1.json","share":30}],"order":"by-share","next_models":{"on":true,"models":["small"]}}`)
	if fmt.Sprint(out["consumers_changed"]) != "[acme app bot]" || e.host.applied != applied+1 {
		t.Errorf("changed %v in %d writes", out["consumers_changed"], e.host.applied-applied)
	}
	state := stateOfFile(t, e.file(t))
	for _, name := range []string{"acme", "app", "bot"} {
		entry, pin := state.Entry(name), state.Pins[name]
		if entry == nil || entry.Pool != "coding" || pin.Scope != "client" || !slices.Equal(pin.Credentials, []string{"client-1.json"}) || !slices.Equal(pin.Shared, []string{"two.json"}) {
			t.Errorf("%s: %+v %+v", name, entry, pin)
		}
	}
	if !slices.Equal(state.Entry("app").Models, []string{"gpt-6"}) {
		t.Error("the rules of a key are its own")
	}
	if probe(keys["bot"]) != http.StatusOK || probe(keys["app"]) != http.StatusOK || probe(acmeKey) != http.StatusOK {
		t.Error("the keys should go on as they were")
	}
	view := poolFields(t, e, "coding")
	if fmt.Sprintf("%v %v %v %v", view["used_by"], view["differ"], view["order"], view["note"]) != "[acme app bot] [] by-share for editors" {
		t.Errorf("list = %v", view)
	}

	// undo brings all of them back, and once more takes that back
	e.must(t, http.StatusOK, "POST", v8p+"/coding/undo", "")
	if state = stateOfFile(t, e.file(t)); !slices.Equal(state.Pins["bot"].Credentials, []string{"one.json"}) || state.Pools.Pool("coding").Order != config.PoolFillFirst || state.Pools.Pool("coding").NextModels.On {
		t.Errorf("after undo: %+v %+v", state.Pins["bot"], state.Pools)
	}
	e.must(t, http.StatusOK, "POST", v8p+"/coding/undo", "")
	if state = stateOfFile(t, e.file(t)); !slices.Equal(state.Pins["bot"].Shared, []string{"two.json"}) {
		t.Errorf("after the second undo: %+v", state.Pins["bot"])
	}

	e.must(t, http.StatusOK, "PATCH", v8p+"/coding", `{"name":"editors"}`)
	if state = stateOfFile(t, e.file(t)); state.Entry("bot").Pool != "editors" || state.Pools.Pool("coding") != nil {
		t.Errorf("after the new name: %+v", state.Entry("bot"))
	}
	out = e.must(t, http.StatusConflict, "DELETE", v8p+"/editors", "")
	if out["error"] != "pool_in_use" || fmt.Sprint(out["consumers"]) != "[acme app bot]" {
		t.Errorf("delete = %v", out)
	}
	trail, err := os.ReadFile(e.audit)
	if err != nil || !strings.Contains(string(trail), "/pools/:name") {
		t.Errorf("trail = %s, %v", trail, err)
	}
	e.noKeys(t, string(trail)+e.logs.String(), keys["bot"], keys["app"])
}

func TestAKeyGoesBetweenPoolsAndPicks(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	probe := e.probe(t)
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":["one.json"]}`)
	key := e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","accounts":["two.json"]}`)["key"].(string)
	e.must(t, http.StatusOK, "PUT", v8c+"/bot/pool", `{"pool":"p"}`)
	is := func(pool, account string) {
		t.Helper()
		state := stateOfFile(t, e.file(t))
		now, _ := state.PoolOf("bot")
		if now != pool || !slices.Equal(state.Pins["bot"].Credentials, []string{account}) {
			t.Fatalf("pool %q, pin %+v, want %q and %s", now, state.Pins["bot"], pool, account)
		}
		if probe(key) != http.StatusOK {
			t.Fatal("the key stopped working")
		}
	}
	is("p", "one.json")
	e.must(t, http.StatusOK, "POST", v8c+"/bot/undo", "")
	is("", "two.json")
	e.must(t, http.StatusOK, "POST", v8c+"/bot/undo", "")
	is("p", "one.json")
	e.must(t, http.StatusOK, "PUT", v8c+"/bot/accounts", `{"accounts":["two.json"]}`)
	is("", "two.json")
	e.must(t, http.StatusOK, "PATCH", v8p+"/p", `{"accounts":["client-1.json"]}`)
	is("", "two.json")
	e.must(t, http.StatusOK, "DELETE", v8p+"/p", "")
	if strings.Contains(e.file(t), "pools:") {
		t.Error("an empty list stays behind")
	}
	if out := e.must(t, http.StatusConflict, "POST", v8c+"/bot/undo", ""); out["error"] != "undo_outdated" {
		t.Errorf("undo into a pool that is gone = %v", out)
	}
}

// Going back to a part of the accounts would be a change nobody asked for.
func TestAnUndoNeedsEveryAccountOfThen(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","accounts":["one.json","two.json"]}`)
	e.must(t, http.StatusOK, "PUT", v8c+"/bot/accounts", `{"accounts":["two.json"]}`)
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":["one.json","two.json"]}`)
	e.must(t, http.StatusOK, "PATCH", v8p+"/p", `{"accounts":["two.json"]}`)
	before := e.file(t)
	e.manager.Remove(context.Background(), "one.json")
	for _, path := range []string{v8c + "/bot/undo", v8p + "/p/undo"} {
		if out := e.must(t, http.StatusConflict, "POST", path, ""); out["error"] != "undo_outdated" {
			t.Errorf("%s with an account gone = %v", path, out)
		}
	}
	if e.file(t) != before {
		t.Error("a refused undo changed the config")
	}
}

func TestPoolRefusalsLeaveTheFileAlone(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":["one.json"]}`)
	e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","pool":"p"}`)
	before := e.file(t)
	for _, tc := range []struct {
		method, path, body string
		status             int
		code               string
	}{
		{"POST", v8p, `{"name":"p","accounts":["one.json"]}`, 409, "name_in_use"},
		{"POST", v8p, `{"name":"x"}`, 400, "no_accounts"},
		{"POST", v8p, `{"name":"x","accounts":[]}`, 400, "no_accounts"},
		{"POST", v8p, `{"name":"X y","accounts":["one.json"]}`, 400, "invalid_name"},
		{"POST", v8p, `{"name":"x","accounts":["planted-key-1"]}`, 400, "unknown_account"},
		{"POST", v8p, `{"name":"x","accounts":["client-1.json","team-1.json"]}`, 400, "mixed_scopes"},
		{"POST", v8p, `{"name":"x","accounts":["one.json"],"order":"random"}`, 400, "invalid_order"},
		{"POST", v8p, `{"name":"x","accounts":["one.json"],"order":"by-share"}`, 400, "invalid_shares"},
		{"POST", v8p, `{"name":"x","accounts":[{"id":"one.json","share":90}],"order":"by-share"}`, 400, "invalid_shares"},
		{"POST", v8p, `{"name":"x","accounts":["one.json"],"next_models":{"on":true,"models":["a","a"]}}`, 400, "invalid_models"},
		{"POST", v8p, `{"name":"x","accounts":["one.json"],"paused":true}`, 400, "invalid_body"},
		{"PATCH", v8p + "/p", `{}`, 400, "invalid_body"},
		{"PATCH", v8p + "/p", `{"accounts":[]}`, 400, "no_accounts"},
		{"PATCH", v8p + "/none", `{"note":"x"}`, 404, "not_found"},
		{"DELETE", v8p + "/none", "", 404, "not_found"},
		{"DELETE", v8p + "/p", "", 409, "pool_in_use"},
		{"POST", v8p + "/p/undo", "", 409, "nothing_to_undo"},
		{"PUT", v8c + "/bot/pool", `{"pool":"none"}`, 404, "no_pool"},
		{"PUT", v8c + "/acme/pool", `{"pool":"p"}`, 409, "protected"},
		{"PUT", v8c + "/none/pool", `{"pool":"p"}`, 404, "not_found"},
		{"POST", v8c, `{"name":"y","pool":"none"}`, 404, "no_pool"},
		{"POST", v8c, `{"name":"y","pool":"p","accounts":["one.json"]}`, 400, "invalid_body"},
	} {
		status, out, raw := e.do(t, tc.method, tc.path, tc.body)
		if status != tc.status || out["error"] != tc.code || strings.Contains(raw, "planted") {
			t.Errorf("%s %s %s = %d %s, want %d %s", tc.method, tc.path, tc.body, status, raw, tc.status, tc.code)
		}
	}
	same(t, e.file(t), before)

	// a plugin that refuses the new accounts leaves nothing changed
	e.host.refuse = true
	e.host.onRefuse = func() { e.host.refuse = false }
	if out := e.must(t, http.StatusBadGateway, "PATCH", v8p+"/p", `{"accounts":["two.json"]}`); out["error"] != "not_applied" {
		t.Errorf("refused by the plugin = %v", out)
	}
	same(t, e.file(t), before)
	// and without the plugin no key goes into a pool
	e.host.inactive = true
	if out := e.must(t, http.StatusConflict, "PATCH", v8p+"/p", `{"accounts":["two.json"]}`); out["error"] != "account_scope_inactive" {
		t.Errorf("without the plugin = %v", out)
	}
	same(t, e.file(t), before)
}

func TestAKeyWhosePoolIsGoneIsShown(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":["one.json"]}`)
	e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","pool":"p"}`)
	doc := strings.Replace(e.file(t), "name: p\n", "name: other\n", 1)
	if err := os.WriteFile(e.path, []byte(doc), 0o600); err != nil {
		t.Fatal(err)
	}
	if out := e.must(t, http.StatusOK, "GET", v8p, ""); fmt.Sprint(out["keys_without_pool"]) != "[bot]" {
		t.Fatalf("%v in\n%s", out, doc)
	}
	for _, one := range e.must(t, http.StatusOK, "GET", v8c, "")["consumers"].([]any) {
		if one := one.(map[string]any); one["name"] == "bot" && one["state"] != "no_pool" {
			t.Errorf("state = %v", one["state"])
		}
	}
}

func TestTheSetupOfAnApp(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	for id, model := range map[string]string{"one.json": "big", "two.json": "outside"} {
		registry.GetGlobalRegistry().RegisterClient(id, "claude", []*registry.ModelInfo{{ID: model}, {ID: "hidden-" + model}})
		t.Cleanup(func() { registry.GetGlobalRegistry().UnregisterClient(id) })
	}
	e.server.mgmt.SetTrustedProxy(func(ip string) bool { return ip == "192.0.2.1" })
	e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":["one.json"],"next_models":{"on":true,"models":["hidden-x","small"]}}`)
	key := e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","pool":"p"}`)["key"].(string)
	e.must(t, http.StatusOK, "PATCH", rulesPath("bot", "/rules"), `{"models":["big","small"],"requests_per_minute":60}`)

	ask := func(remote, host string, headers ...string) (map[string]any, string) {
		t.Helper()
		req := httptest.NewRequest("GET", "http://"+host+v8c+"/bot/setup?app=Billing%20tool", nil)
		req.RemoteAddr = remote
		req.Header.Set("Authorization", "Bearer "+mcpTestKey)
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		rec := httptest.NewRecorder()
		e.server.engine.ServeHTTP(rec, req)
		var out map[string]any
		if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
		return out, rec.Body.String()
	}
	out, raw := ask("127.0.0.1:1", "127.0.0.1:8317")
	if strings.Contains(raw, key) || out["app"] != "Billing tool" || out["pool"] != "p" || out["only_this_machine"] != true ||
		fmt.Sprint(out["models"]) != "[map[id:big]]" || fmt.Sprint(out["next_models"]) != "[small]" || out["limits"].(map[string]any)["requests_per_minute"] != 60.0 {
		t.Errorf("setup = %s", raw)
	}
	e.cfgRemote(t, func(c *config.Config) { c.RemoteManagement.AllowRemote = true })
	forwarded := []string{"X-Forwarded-Host", "gateway.example.com", "X-Forwarded-Proto", "https"}
	for _, c := range []struct {
		remote, want, from string
	}{
		{"192.0.2.1:1", "https://gateway.example.com", "request"},
		{"127.0.0.1:1", "http://10.0.0.5:8317", "request"}, // not a proxy the gateway trusts
	} {
		out, _ = ask(c.remote, "10.0.0.5:8317", forwarded...)
		if a := out["addresses"].(map[string]any); a["claude"] != c.want || a["openai"] != c.want+"/v1" || a["gemini"] != c.want || out["address_from"] != c.from {
			t.Errorf("from %s: %v", c.remote, out)
		}
	}
	e.cfgRemote(t, func(c *config.Config) { c.RemoteManagement.People.Address = "https://ai.example.com" })
	if out, _ = ask("127.0.0.1:1", "127.0.0.1:8317"); out["address_from"] != "config" || out["addresses"].(map[string]any)["openai"] != "https://ai.example.com/v1" {
		t.Errorf("with an address in the config: %v", out)
	}
	for path, code := range map[string]string{"/bot/setup?app=" + strings.Repeat("x", 81): "invalid_app", "/bot/setup?app=a%0Ab": "invalid_app", "/none/setup": "not_found"} {
		if _, out, raw := e.do(t, "GET", v8c+path, ""); out["error"] != code {
			t.Errorf("%s = %s", path, raw)
		}
	}
}

// cfgRemote changes the settings the handlers run with.
func (e *consumersEnv) cfgRemote(t *testing.T, change func(*config.Config)) {
	t.Helper()
	cfg := *e.host.current()
	change(&cfg)
	e.server.mgmt.SetConfig(&cfg)
}

const upRanked = "up-acme-router-2"

func rankedEnv(t *testing.T) *manageEnv {
	return newManageEnvOf(t, swap(t, manageDoc, `        - api-key: "up-acme-router"`+"\n", `        - api-key: "up-acme-router" # bought first`+"\n"+`        - api-key: "`+upRanked+`"`+"\n"))
}

func row(t *testing.T, list any, id string) map[string]any {
	t.Helper()
	for _, one := range list.([]any) {
		if one := one.(map[string]any); one["id"] == id {
			return one
		}
	}
	t.Fatalf("no account %s in %v", id, list)
	return nil
}

func TestRanksOfBoughtKeys(t *testing.T) {
	m := rankedEnv(t)
	sum := func(key string) string { return consumers.Short(consumers.Sum(key)) }
	list := m.must(t, http.StatusOK, "GET", "/v8/management/accounts", "")["accounts"]
	router := row(t, list, "openai-compatibility/0")
	if router["kind"] != "bought_key" || router["format"] != "openai" || router["address"] != "https://router.acme.test/v1" || router["billing"] != "pay_by_use" || len(router["keys"].([]any)) != 2 {
		t.Fatalf("router = %v", router)
	}
	ids := router["account_ids"].([]any)
	change := func(first, second int, more string) string {
		return fmt.Sprintf(`{"provider":"openai-compatibility","group":0,"name":"router","ranks":[{"key":0,"fingerprint":%q,"rank":%d},{"key":1,"fingerprint":%q,"rank":%d}]%s}`,
			sum("up-acme-router"), first, sum(upRanked), second, more)
	}
	raw := m.post(t, "/api/providers/change", change(2, 1, `,"models":[{"name":"big","on":false}],"note":"team budget"`))
	if strings.Contains(raw, "up-acme") {
		t.Errorf("a key in the answer: %s", raw)
	}
	live, err := config.LoadConfig(m.path)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range configAccounts(t, live) {
		want := map[string]string{ids[0].(string): "-1", ids[1].(string): "0"}[a.ID]
		if want != "" && a.Attributes["priority"] != want && !(want == "0" && a.Attributes["priority"] == "") {
			t.Errorf("%s has priority %q, want %s", a.ID, a.Attributes["priority"], want)
		}
	}
	file := m.file(t)
	for _, comment := range []string{"# bought first", "# by hand", "# the end"} {
		if !strings.Contains(file, comment) {
			t.Errorf("lost %s", comment)
		}
	}
	rec := m.adminBrowser.do(t, "GET", "/api/accounts", "")
	var out map[string]any
	if json.Unmarshal(rec.Body.Bytes(), &out) != nil {
		t.Fatal(rec.Body)
	}
	router = row(t, out["list"], "openai-compatibility/0")
	if router["note"] != "team budget" || router["models"].([]any)[0].(map[string]any)["on"] != false || fmt.Sprint(router["account_ids"]) != fmt.Sprint(ids) {
		t.Errorf("router = %v", router)
	}
	for n, rank := range []float64{2, 1} {
		if got := router["keys"].([]any)[n].(map[string]any)["rank"]; got != rank {
			t.Errorf("key %d has rank %v", n, got)
		}
	}
	// the formats with a priority for each entry take the same call
	m.post(t, "/api/providers/change", fmt.Sprintf(`{"provider":"claude","group":0,"name":"acme","ranks":[{"key":0,"fingerprint":%q,"rank":2},{"key":1,"fingerprint":%q,"rank":1}]}`, sum(upOne), sum(upTwo)))
	list = m.must(t, http.StatusOK, "GET", "/v8/management/accounts", "")["accounts"]
	if got := row(t, list, "claude/0")["keys"].([]any)[0].(map[string]any)["rank"]; got != 2.0 {
		t.Errorf("claude key has rank %v", got)
	}

	before := m.file(t)
	for body, code := range map[string]string{
		change(0, 1, ""): "invalid_ranks",
		change(1, 2, `,"models":[{"name":"nope","on":true}]`):                                                                                      "unknown_model",
		strings.Replace(change(1, 2, ""), sum(upRanked), "00000000", 1):                                                                            "key_moved",
		`{"provider":"openai-compatibility","group":0,"name":"other","note":"x"}`:                                                                  "key_moved",
		`{"provider":"openai-compatibility","group":0,"name":"router"}`:                                                                            "invalid_body",
		`{"provider":"openai-compatibility","group":0,"name":"router","ranks":[{"key":0,"fingerprint":"` + sum("up-acme-router") + `","rank":1}]}`: "invalid_ranks",
	} {
		if _, out, raw := m.consumersEnv.do(t, "PATCH", "/v8/management/bought-keys", body); out["error"] != code {
			t.Errorf("%s = %s, want %s", body, raw, code)
		}
	}
	same(t, m.file(t), before)
}

func TestAPoolFollowsAReplacedProviderKey(t *testing.T) {
	m := rankedEnv(t)
	id := row(t, m.must(t, http.StatusOK, "GET", "/v8/management/accounts", "")["accounts"], "openai-compatibility/0")["account_ids"].([]any)[1].(string)
	m.must(t, http.StatusCreated, "POST", v8p, fmt.Sprintf(`{"name":"p","accounts":[%q]}`, id))
	m.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","pool":"p"}`)
	rec := m.adminBrowser.do(t, "POST", "/api/providers/replace", `{`+at("openai-compatibility", 0, 1, upRanked)+`,"new_key":"up-acme-router-3-new"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	p := poolFields(t, m.consumersEnv, "p")
	account := p["accounts"].([]any)[0].(map[string]any)
	if account["present"] != true || account["id"] == id || fmt.Sprint(p["differ"]) != "[]" {
		t.Errorf("pool = %v", p)
	}
}

func TestPoolsInTheBackOffice(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	b := newAdminBrowser(e)
	b.signIn(t)
	do := func(want int, method, path, body string) map[string]any {
		t.Helper()
		rec := b.do(t, method, "/api"+path, body)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != want {
			t.Fatalf("%s %s = %d %s, want %d", method, path, rec.Code, rec.Body, want)
		}
		return out
	}
	do(201, "POST", "/pools", `{"name":"p","accounts":["one.json"]}`)
	do(201, "POST", "/consumers", `{"name":"bot","pool":"p"}`)
	do(200, "PATCH", "/pools/p", `{"note":"x","accounts":["two.json"]}`)
	do(200, "POST", "/pools/p/undo", `{}`)
	do(201, "POST", "/consumers", `{"name":"app","accounts":["two.json"]}`)
	do(200, "PUT", "/consumers/app/pool", `{"pool":"p"}`)
	do(200, "POST", "/consumers/app/undo", `{}`)
	do(400, "PUT", "/consumers/app/pool", `{"accounts":["one.json"]}`)
	do(400, "PUT", "/consumers/app/accounts", `{"pool":"p"}`)
	// a key someone made by hand takes its name typed
	do(409, "PUT", "/consumers/acme/pool", `{"pool":"p"}`)
	do(200, "PUT", "/consumers/acme/pool", `{"pool":"p","confirm_name":"acme"}`)
	if out := do(200, "GET", "/consumers/bot/setup?app=x", ""); out["app"] != "x" {
		t.Errorf("setup = %v", out)
	}
	// removing asks for the management key
	do(403, "POST", "/pools/p/remove", `{}`)
	do(409, "POST", "/pools/p/remove", `{"admin_key":"`+mcpTestKey+`"}`)
	if used := do(200, "GET", "/pools", "")["pools"].([]any)[0].(map[string]any)["used_by"]; fmt.Sprint(used) != "[acme bot]" {
		t.Errorf("used by %v", used)
	}
}

func TestPoolToolsAndCommands(t *testing.T) {
	e := rankedEnv(t)
	for _, id := range []string{"one.json", "two.json"} {
		if _, err := e.manager.Register(coreauth.WithSkipPersist(context.Background()), &coreauth.Auth{ID: id, FileName: id, Provider: "claude"}); err != nil {
			t.Fatal(err)
		}
	}
	session := e.client(t)
	must := func(tool string, args map[string]any) string {
		t.Helper()
		out, isErr := callTool(t, session, tool, args)
		if isErr {
			t.Fatalf("%s: %s", tool, out)
		}
		return out
	}
	must("pool_create", map[string]any{"name": "p", "accounts": []any{"one.json"}})
	must("consumer_create", map[string]any{"name": "bot", "pool": "p"})
	must("pool_change", map[string]any{"name": "p", "new_name": "q", "accounts": []any{map[string]any{"id": "two.json", "share": 100}}, "order": "by-share"})
	must("pool_undo", map[string]any{"name": "q"})
	must("consumer_set_accounts", map[string]any{"name": "bot", "accounts": []any{"two.json"}})
	must("consumer_undo_accounts", map[string]any{"name": "bot"})
	must("consumer_use_pool", map[string]any{"name": "bot", "pool": "p"}) // its first name is back, too
	must("consumer_setup", map[string]any{"name": "bot"})
	if out := must("accounts_list", nil); !strings.Contains(out, "rank") {
		t.Error(out)
	}

	server := httptest.NewServer(e.server.engine)
	t.Cleanup(server.Close)
	t.Setenv(usagecmd.ManagementKeyEnv, mcpTestKey)
	cli := func(run func([]string, *strings.Builder) int, want int, args ...string) string {
		t.Helper()
		var b strings.Builder
		if got := run(append(args, "--url", server.URL), &b); got != want {
			t.Fatalf("%v = %d %s", args, got, b.String())
		}
		return b.String()
	}
	pools := func(args []string, b *strings.Builder) int { return usagecmd.RunPools(args, b, b) }
	accounts := func(args []string, b *strings.Builder) int { return usagecmd.RunAccounts(args, b, b) }
	cli(pools, 0, "create", "c", "--accounts", "one.json=60,two.json=40", "--order", "by-share", "--next-models", "small")
	cli(pools, 0, "use", "c", "bot")
	if out := cli(pools, 0); !strings.Contains(out, "one.json 60%") || !strings.Contains(out, "used by:     bot") || !strings.Contains(out, "next models: small") {
		t.Error(out)
	}
	cli(pools, 0, "change", "c", "--next-models", "off", "--rename", "d")
	cli(pools, 0, "undo", "d")
	cli(pools, 0, "delete", "p")
	first, second := consumers.Short(consumers.Sum("up-acme-router")), consumers.Short(consumers.Sum(upRanked))
	if out := cli(accounts, 0, "rank", "openai-compatibility/0", second+"=1", first+"=2"); !strings.Contains(out, "rank 2: key "+first) {
		t.Error(out)
	}
	if out := cli(accounts, 0); !strings.Contains(out, "one.json") || strings.Contains(out, "up-acme") {
		t.Error(out)
	}
	for _, args := range [][]string{{"use", "c"}, {"nope"}, {"list", "--order", "in-turn"}, {"change", "d"}, {"create", "x", "--accounts", "one.json=half"}} {
		if usagecmd.RunPools(append(args, "--url", server.URL), &strings.Builder{}, &strings.Builder{}) == 0 {
			t.Errorf("%v should fail", args)
		}
	}
	if usagecmd.RunAccounts([]string{"rank", "openai-compatibility/0", first + "=1", "--url", server.URL}, &strings.Builder{}, &strings.Builder{}) == 0 {
		t.Error("a rank for one of two keys should fail")
	}
}

// A new pool names accounts, as the page does when it offers them.
func TestANewPoolTakesTheRightToSeeAccounts(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	keys := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see", "change", "remove"}}}).ID
	both := ada.sure(t, "POST", "/roles", m{"name": "Keys and accounts", "rights": m{"keys": []string{"see", "change"}, "accounts": []string{"see"}}}).ID
	before := e.file(t)
	e.member(t, ada, "Kim", keys, nil).no(t, 403, "no_right", "POST", "/pools", m{"name": "mine", "accounts": []string{"one.json"}})
	same(t, e.file(t), before)
	e.member(t, ada, "Lee", both, nil).ok(t, "POST", "/pools", m{"name": "mine", "accounts": []string{"one.json"}})
	e.member(t, ada, "Eddy", "admin", nil).ok(t, "POST", "/pools", m{"name": "more", "accounts": []string{"one.json"}})
}

func TestAKeyManagerAndPools(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "key-manager", []string{"two.json"})
	ada.ok(t, "POST", "/pools", m{"name": "hers", "accounts": []string{"one.json", "two.json"}})
	ada.ok(t, "POST", "/pools", m{"name": "shared", "accounts": []string{"two.json"}})
	ada.ok(t, "POST", "/consumers", m{"name": "wide", "accounts": []string{"one.json"}})
	bob.ok(t, "POST", "/consumers", m{"name": "bot", "accounts": []string{"two.json"}})

	rec, _ := bob.try(t, "GET", "/pools", nil)
	if text := rec.Body.String(); rec.Code != 200 || strings.Contains(text, "hers") || strings.Contains(text, "one.json") || !strings.Contains(text, "shared") {
		t.Errorf("pools = %d %s", rec.Code, text)
	}
	before := e.file(t)
	for _, c := range []struct {
		code, method, path string
		body               m
	}{
		{"no_pool", "PUT", "/consumers/bot/pool", m{"pool": "hers"}},
		{"not_found", "PUT", "/consumers/wide/pool", m{"pool": "shared"}},
		{"not_found", "PATCH", "/pools/hers", m{"accounts": []string{"two.json"}}},
		{"outside_accounts", "PATCH", "/pools/shared", m{"accounts": []string{"one.json"}}},
		{"no_right", "POST", "/pools", m{"name": "mine", "accounts": []string{"one.json"}}},
		{"no_right", "POST", "/pools", m{"name": "mine", "accounts": []string{"two.json"}}},
		{"not_found", "GET", "/consumers/wide/setup", nil},
		{"no_right", "GET", "/accounts", nil},
	} {
		rec, out := bob.try(t, c.method, c.path, c.body)
		if out.Error != c.code {
			t.Errorf("%s %s = %d %s, want %s", c.method, c.path, rec.Code, rec.Body, c.code)
		}
		same(t, e.file(t), before)
	}
	bob.ok(t, "PUT", "/consumers/bot/pool", m{"pool": "shared"})
	bob.ok(t, "PATCH", "/pools/shared", m{"note": "mine"})
	ada.ok(t, "PUT", "/consumers/wide/pool", m{"pool": "shared"})
	bob.ok(t, "PATCH", "/pools/shared", m{"note": "still within his accounts"})
	// one account more, and the pool with its keys is out of his reach
	ada.ok(t, "PATCH", "/pools/shared", m{"accounts": []string{"two.json", "one.json"}})
	bob.no(t, 404, "not_found", "PATCH", "/pools/shared", m{"note": "x"})
	bob.no(t, 404, "not_found", "POST", "/pools/shared/undo", m{})
	bob.no(t, 404, "not_found", "POST", "/consumers/bot/undo", m{})
}

func TestTheListOfAccountsKeepsToTheRights(t *testing.T) {
	r := rankedEnv(t)
	e := peopleOn(t, r.consumersEnv)
	ada := e.owner(t)
	for name, c := range map[string]struct {
		rights m
		has    []string
		not    []string
	}{
		// bought keys are accounts too, who uses them is for who sees keys
		"Plans": {m{"accounts": []string{"see"}}, []string{"router"}, []string{"used_by"}},
		"Keys":  {m{"accounts": []string{"see"}, "keys": []string{"see"}}, []string{"router", "used_by"}, nil},
	} {
		role := ada.sure(t, "POST", "/roles", m{"name": name, "rights": c.rights}).ID
		rec, _ := e.member(t, ada, name+"er", role, nil).try(t, "GET", "/accounts", nil)
		if rec.Code != 200 {
			t.Fatalf("%s = %d %s", name, rec.Code, rec.Body)
		}
		has(t, rec.Body.String(), c.has...)
		for _, word := range c.not {
			if strings.Contains(rec.Body.String(), word) {
				t.Errorf("%s sees %s: %s", name, word, rec.Body)
			}
		}
	}
}

// The gateway runs on with the settings it has, and the plans are still shown.
func TestTheAccountsPageWorksWithABrokenConfig(t *testing.T) {
	m := newManageEnv(t)
	get := func() map[string]any {
		t.Helper()
		rec := m.adminBrowser.do(t, "GET", "/api/accounts", "")
		out := map[string]any{}
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
		return out
	}
	plan := filepath.Join(t.TempDir(), "claude-dana.json")
	if err := os.WriteFile(plan, []byte(`{"type":"claude"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := m.manager.Register(coreauth.WithSkipPersist(context.Background()), &coreauth.Auth{ID: "claude-dana.json", FileName: "claude-dana.json", Provider: "claude",
		Attributes: map[string]string{coreauth.AttributePath: plan}}); err != nil {
		t.Fatal(err)
	}
	plans := 0
	for _, one := range get()["accounts"].([]any) {
		if one.(map[string]any)["kind"] == "plan" {
			plans++
		}
	}
	if err := os.WriteFile(m.path, []byte("access: [\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if out := get(); plans == 0 || len(out["accounts"].([]any)) != plans || out["list"] != nil || out["list_error"] == nil {
		t.Errorf("%d plans before, with a broken file: %v", plans, out)
	}
}

// Going back to a pool means going back to the accounts it had then.
func TestAnUndoIntoAPoolNeedsThePoolOfThen(t *testing.T) {
	out := func(t *testing.T, e *consumersEnv) {
		t.Helper()
		before := e.file(t)
		if out := e.must(t, http.StatusConflict, "POST", v8c+"/bot/undo", ""); out["error"] != "undo_outdated" {
			t.Errorf("undo = %v", out)
		}
		if e.file(t) != before {
			t.Error("a refused undo changed the config")
		}
	}
	start := func(t *testing.T, accounts string) *consumersEnv {
		t.Helper()
		e := newConsumersEnv(t, consumersDoc)
		e.must(t, http.StatusCreated, "POST", v8p, `{"name":"p","accounts":`+accounts+`}`)
		e.must(t, http.StatusCreated, "POST", v8c, `{"name":"bot","pool":"p"}`)
		e.must(t, http.StatusOK, "PUT", v8c+"/bot/accounts", `{"accounts":["two.json"]}`)
		return e
	}
	t.Run("an account of the pool is gone", func(t *testing.T) {
		e := start(t, `["one.json","two.json"]`)
		e.manager.Remove(context.Background(), "one.json")
		out(t, e)
	})
	t.Run("the pool has other accounts", func(t *testing.T) {
		e := start(t, `["one.json"]`)
		e.must(t, http.StatusOK, "PATCH", v8p+"/p", `{"accounts":["client-1.json"]}`)
		out(t, e)
		if state := stateOfFile(t, e.file(t)); len(state.Pins["bot"].Credentials)+len(state.Pins["bot"].Shared) != 1 || state.Reaches(state.Pins["bot"], "client-1.json") {
			t.Errorf("the key got an account it never had: %+v", state.Pins["bot"])
		}
		// with the pool as it was, the way back is open again
		e.must(t, http.StatusOK, "POST", v8p+"/p/undo", "")
		e.must(t, http.StatusOK, "POST", v8c+"/bot/undo", "")
		if state := stateOfFile(t, e.file(t)); state.Entry("bot").Pool != "p" || !slices.Equal(state.Pins["bot"].Credentials, []string{"one.json"}) {
			t.Errorf("after the pool went back: %+v", state.Pins["bot"])
		}
	})
	t.Run("the pool has another order", func(t *testing.T) {
		e := start(t, `["one.json","two.json"]`)
		e.must(t, http.StatusOK, "PATCH", v8p+"/p", `{"accounts":["two.json","one.json"]}`)
		out(t, e)
	})
}

// A pool names its accounts. Somebody with keys and without the right to see
// accounts reads how many a pool has, in the list and in the answer of a change.
func TestAPoolNamesItsAccountsOnlyToWhoSeesAccounts(t *testing.T) {
	e, _ := newAskEnv(t, askSetting)
	ada := e.owner(t)
	if rec, _ := ada.try(t, "POST", "/pools", m{"name": "acme", "accounts": []m{{"id": "one.json", "share": 70}, {"id": "two.json", "share": 30}}, "order": "by-share"}); rec.Code != http.StatusCreated {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	keys := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see", "change"}}}).ID
	both := ada.sure(t, "POST", "/roles", m{"name": "Both", "rights": m{"keys": []string{"see"}, "accounts": []string{"see"}}}).ID
	bob, cara := e.member(t, ada, "Bob", keys, nil), e.member(t, ada, "Cara", both, nil)
	dan := e.member(t, ada, "Dan", "key-manager", []string{"one.json", "two.json"})

	for name, u := range map[string]*user{"an owner": ada, "who sees accounts": cara, "who is limited to these accounts": dan} {
		if rec, _ := u.try(t, "GET", "/pools", nil); !strings.Contains(rec.Body.String(), `"id":"one.json"`) || !strings.Contains(rec.Body.String(), `"id":"two.json"`) {
			t.Errorf("%s reads %s", name, rec.Body)
		}
	}
	const blank = `"accounts":[{"id":"","present":true,"share":70},{"id":"","present":true,"share":30}]`
	hidden := func(what, body string) {
		t.Helper()
		if strings.Contains(body, "one.json") || strings.Contains(body, "two.json") || strings.Contains(body, "claude") || !strings.Contains(body, blank) {
			t.Errorf("%s: %s", what, body)
		}
	}
	rec, _ := bob.try(t, "GET", "/pools", nil)
	hidden("the list", rec.Body.String())
	if !strings.Contains(rec.Body.String(), `"name":"acme"`) || !strings.Contains(rec.Body.String(), `"order":"by-share"`) {
		t.Errorf("the rest of the pool is gone: %s", rec.Body)
	}
	if rec, _ = bob.try(t, "PATCH", "/pools/acme", m{"note": "for editors"}); rec.Code != http.StatusOK {
		t.Fatalf("a note = %d %s", rec.Code, rec.Body)
	}
	hidden("the answer of a change", rec.Body.String())
	if rec, _ = bob.try(t, "POST", "/pools/acme/undo", m{}); rec.Code != http.StatusOK {
		t.Fatalf("undo = %d %s", rec.Code, rec.Body)
	}
	hidden("the answer of an undo", rec.Body.String())
}
