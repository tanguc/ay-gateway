package api

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/tanguc/ay-gateway/internal/consumers"
)

func TestConsumerRenameThroughMCP(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	e.must(t, 201, "POST", v8c, `{"name":"leader","accounts":["one.json"],"models":["claude-*"],"requests_per_minute":10,"expires_at":"2099-01-31T17:00:00Z","note":"build"}`)
	e.must(t, 200, "PUT", v8c+"/leader/accounts", `{"accounts":["one.json","two.json"],"order":"in-turn"}`)
	e.must(t, 200, "POST", v8c+"/leader/key", `{"overlap_minutes":60}`)
	e.must(t, 201, "POST", v8c, `{"name":"follower","same_as":"leader"}`)
	e.must(t, 201, "POST", v8c, `{"name":"former-follower","same_as":"leader"}`)
	e.must(t, 200, "PUT", v8c+"/former-follower/accounts", `{"accounts":["one.json"],"order":"gateway"}`)

	before := consumers.FromConfig(e.host.current())
	doc := e.file(t)
	out, isErr := callTool(t, e.client(t), "consumer_rename", map[string]any{"name": "leader", "new_name": "builder"})
	if isErr {
		t.Fatal(out)
	}
	var reply struct {
		Name     string
		Consumer struct {
			Name      string
			ManagedBy string `json:"managed_by"`
			Protected bool
		}
	}
	if json.Unmarshal([]byte(out), &reply) != nil || reply.Name != "builder" || reply.Consumer.Name != "builder" || reply.Consumer.ManagedBy != "gateway" || reply.Consumer.Protected {
		t.Fatalf("unexpected rename reply: %s", out)
	}
	e.noKeys(t, out, before.Keys...)
	want := strings.NewReplacer("      leader:\n", "      builder:\n", "    leader: \"build\"\n", "    builder: \"build\"\n", "name: leader\n", "name: builder\n", "same-as: leader\n", "same-as: builder\n").Replace(doc)
	same(t, e.file(t), want)

	after := consumers.FromConfig(e.host.current())
	if _, ok := after.Pins["leader"]; ok || after.Entry("leader") != nil || after.Accounts.Of("leader") != nil {
		t.Fatal("old name remains in the running config")
	}
	entry := *before.Entry("leader")
	entry.Name = "builder"
	if got := after.Entry("builder"); got == nil || !consumers.SameEntry(entry, *got) || len(got.Keys) != 2 || !slices.Equal(before.Keys, after.Keys) {
		t.Fatal("keys, managed ID or rules changed")
	}
	order := before.Accounts.Of("leader").Clone()
	order.Name = "builder"
	if !after.Pins["builder"].Equal(before.Pins["leader"]) || !consumers.SameOrder(&order, after.Accounts.Of("builder")) || after.SameAs("follower") != "builder" || after.Notes["builder"] != "build" {
		t.Fatal("pin, routing, or note changed")
	}
	if undo, _ := consumerFields(t, e, "builder")["undo"].(map[string]any); undo == nil {
		t.Fatal("the renamed key lost its undo record")
	}
	if undo, _ := consumerFields(t, e, "former-follower")["undo"].(map[string]any); undo["same_as"] != "builder" {
		t.Fatal("the saved follower reference did not move")
	}
}

func TestConsumerRenameRefusalsLeaveTheFileAlone(t *testing.T) {
	doc := strings.Replace(consumersDoc, "  secret-key:", "  ask-ai:\n    consumer: ask\n    model: claude-test\n  secret-key:", 1)
	e := newConsumersEnv(t, doc)
	for _, tc := range []struct {
		name, body, code string
		status           int
	}{
		{"acme", `{"name":"builder"}`, "protected", 409},
		{"acme", `{"name":"client","force":true}`, "name_in_use", 409},
		{"acme", `{"name":"acme","force":true}`, "name_in_use", 409},
		{"acme", `{"name":"bad name","force":true}`, "invalid_name", 400},
		{"acme", `{"force":true}`, "invalid_name", 400},
		{"acme", `{"name":"builder","accounts":[]}`, "invalid_body", 400},
		{"acme", `{"name":"ask","force":true}`, "ask_key_in_use", 409},
		{"missing", `{"name":"builder","force":true}`, "not_found", 404},
	} {
		if out := e.must(t, tc.status, http.MethodPatch, v8c+"/"+tc.name, tc.body); out["error"] != tc.code {
			t.Errorf("%s: %v", tc.body, out)
		}
		same(t, e.file(t), e.start)
	}
	e.host.set(func(f *fakeScopeHost) { f.refuse = true })
	if out := e.must(t, 502, http.MethodPatch, v8c+"/acme", `{"name":"builder","force":true}`); out["error"] != "not_applied" {
		t.Fatal(out)
	}
	same(t, e.file(t), e.start)
	e.host.set(func(f *fakeScopeHost) { f.refuse = false })
	if out := e.must(t, 200, http.MethodPatch, v8c+"/acme", `{"name":"builder","force":true}`); out["consumer"].(map[string]any)["protected"] != true {
		t.Fatal("the rename took ownership of an external pin")
	}
	same(t, e.file(t), strings.Replace(e.start, "        acme:\n", "        builder:\n", 1))
}

func TestConsumerRenameRefusesAssignedKey(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	owner := e.owner(t)
	user := e.member(t, owner, "Bob", "viewer", nil)
	mac := e.connected(t, user)
	e.must(t, 201, "POST", v8c, fmt.Sprintf(`{"name":"bot","accounts":["one.json"],"users":[%q]}`, user.id))
	before, keys := e.file(t), mac.keys(t)
	if out := e.must(t, 409, http.MethodPatch, v8c+"/bot", `{"name":"builder","force":true}`); out["error"] != "assigned_key" {
		t.Fatal(out)
	}
	same(t, e.file(t), before)
	is(t, mac.keys(t), keys)
}
