// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"github.com/tanguc/ay-gateway/internal/registry"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

// A role with keys but without accounts can't make a pool, because a pool
// names accounts. The other routes that name accounts have to say the same.
func TestNamingAccountsTakesTheRightToSeeThem(t *testing.T) {
	for name, c := range map[string]struct {
		method, path string
		body         m
	}{
		"other accounts in a pool":  {"PATCH", "/pools/hers", m{"accounts": []string{"one.json", "two.json"}}},
		"a new key":                 {"POST", "/consumers", m{"name": "bot", "accounts": []string{"one.json"}}},
		"other accounts for a key":  {"PUT", "/consumers/wide/accounts", m{"accounts": []string{"one.json", "two.json"}}},
		"a new template":            {"POST", "/key-templates", m{"name": "tpl", "accounts": []string{"one.json"}}},
		"a template that was there": {"PATCH", "/key-templates/hers", m{"accounts": []string{"one.json", "two.json"}}},
		"a name for a key":          {"POST", "/keys/0123456789ab/name", m{"index": 0, "name": "bot", "accounts": []string{"one.json"}}},
		// the decoders take a field in any case
		"another spelling":  {"PUT", "/consumers/wide/accounts", m{"Accounts": []string{"one.json", "two.json"}}},
		"no account at all": {"PUT", "/consumers/wide/accounts", m{"accounts": []string{}}},
	} {
		t.Run(name, func(t *testing.T) {
			e := newPeopleEnv(t, peopleSetting)
			ada := e.owner(t)
			ada.ok(t, "POST", "/pools", m{"name": "hers", "accounts": []string{"one.json"}})
			ada.ok(t, "POST", "/key-templates", m{"name": "hers", "accounts": []string{"one.json"}})
			ada.ok(t, "POST", "/consumers", m{"name": "wide", "accounts": []string{"one.json"}})
			keys := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see", "change", "remove"}}}).ID
			kim := e.member(t, ada, "Kim", keys, nil)
			kim.no(t, 403, "no_right", "GET", "/accounts", nil)
			kim.no(t, 403, "no_right", "POST", "/pools", m{"name": "mine", "accounts": []string{"one.json"}})
			before := e.file(t)
			rec, out := kim.try(t, c.method, c.path, c.body)
			if rec.Code != http.StatusForbidden || out.Error != "no_right" {
				t.Errorf("%s %s = %d %s, want 403 no_right", c.method, c.path, rec.Code, out.Error)
			}
			if e.file(t) != before {
				t.Error("the config changed")
			}
			// without accounts in it the same role goes on
			kim.ok(t, "PUT", "/consumers/wide/note", m{"note": "for the shop"})
			kim.ok(t, "PATCH", "/pools/hers", m{"note": "hers"})
		})
	}
}

// The list a person is limited to names accounts too: an invite and a change
// of a person with accounts take the right to see them.
func TestLimitingAPersonToAccountsTakesTheRightToSeeThem(t *testing.T) {
	for name, sees := range map[string]bool{"without accounts see": false, "with accounts see": true} {
		t.Run(name, func(t *testing.T) {
			e := newPeopleEnv(t, peopleSetting)
			ada := e.owner(t)
			rights := m{"people": []string{"see", "change"}, "keys": []string{"see", "change", "remove"}}
			if sees {
				rights["accounts"] = []string{"see"}
			}
			role := ada.sure(t, "POST", "/roles", m{"name": "People and keys", "rights": rights}).ID
			keys := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see"}}}).ID
			pat := e.member(t, ada, "Pat", role, nil)
			bob := e.member(t, ada, "Bob", keys, nil)
			invite := m{"name": "Eve", "role": keys, "accounts": []string{"one.json"}, "origin": localAddress}
			edit := m{"role": keys, "accounts": []string{"one.json"}}
			if sees {
				pat.sure(t, "POST", "/invites", invite)
				pat.sure(t, "PATCH", "/people/"+bob.id, edit)
				return
			}
			pat.sureNo(t, 403, "no_right", "POST", "/invites", invite)
			pat.sureNo(t, 403, "no_right", "PATCH", "/people/"+bob.id, edit)
			// an empty list names accounts as well, and so does another spelling
			pat.sureNo(t, 403, "no_right", "PATCH", "/people/"+bob.id, m{"role": keys, "Accounts": []string{}})
			people := ada.json(t, "/people")
			if text := fmt.Sprint(people); strings.Contains(text, "Eve") || strings.Contains(text, "one.json") {
				t.Errorf("a refused request left something: %s", text)
			}
			// without accounts in it the same role goes on
			pat.ok(t, "POST", "/invites", m{"name": "Eve", "role": keys, "accounts": nil, "origin": localAddress})
			pat.ok(t, "PATCH", "/people/"+bob.id, m{"name": "Bobby"})
		})
	}
}

// goBack makes a version of doc, edits the file, and tries to go back as
// someone with settings, accounts and routing who is no owner.
func goBack(t *testing.T, r *manageEnv, e *peopleEnv, old, now string) (ownerOnly string, status int, changed bool) {
	t.Helper()
	r.server.mgmt.KeepConfigVersions()
	t.Cleanup(r.server.mgmt.StopConfigVersions)
	then := versionID(r.waitVersions(t, 1)[0])
	ada := e.owner(t)
	both := []string{"see", "change"}
	role := ada.sure(t, "POST", "/roles", m{"name": "All three", "rights": m{"settings": both, "accounts": both, "routing": both}}).ID
	bob := e.member(t, ada, "Bob", role, nil)
	r.edit(t, old, now)
	r.waitVersions(t, 2)
	path := "/config-versions/" + then
	shown := bob.json(t, path)
	before := e.file(t)
	bob.confirm(t, "POST "+path+"/restore")
	rec, _ := bob.try(t, "POST", path+"/restore", m{"etag": shown["etag"]})
	return fmt.Sprint(shown["owner_only"]), rec.Code, e.file(t) != before
}

// The models of a login Ask AI answers through are for owners on
// /accounts/settings. The settings for all logins of a provider change them
// too, and a version can bring back others.
func TestGoingBackToOtherModelsOfALoginOfAskAIIsForOwners(t *testing.T) {
	for name, c := range map[string]struct{ section, now string }{
		"excluded models":  {"oauth:\n  excluded-models:\n    claude:\n      - \"claude-3-*\"\n", "claude-2-*"},
		"model names":      {"oauth:\n  model-alias:\n    claude:\n      - name: \"claude-3-*\"\n        alias: \"acme-large-1\"\n", "claude-2-*"},
		"model settings":   {"oauth:\n  settings:\n    claude:\n      - name: \"claude-3-*\"\n        max-context-length: 200000\n", "claude-2-*"},
		"another spelling": {"oauth:\n  excluded-models:\n    Claude:\n      - \"claude-3-*\"\n", "claude-2-*"},
	} {
		t.Run(name, func(t *testing.T) {
			section := strings.Replace(c.section, "claude-3-*", "claude-opus-made-up", 1)
			r := newManageEnvOf(t, swap(t, manageDoc, `  secret-key: "SECRET"`, `  secret-key: "SECRET"`+askSetting)+section)
			login := &coreauth.Auth{ID: "one.json", FileName: "one.json", Provider: "claude", Metadata: map[string]any{"type": "claude"}}
			if _, err := r.manager.Register(coreauth.WithSkipPersist(context.Background()), login); err != nil {
				t.Fatal(err)
			}
			e := peopleOn(t, r.consumersEnv)
			paths, status, changed := goBack(t, r, e, "claude-opus-made-up", "claude-haiku-made-up")
			if status != http.StatusForbidden || changed || paths == "[]" {
				t.Errorf("owner_only = %s, restore = %d, changed %t, want 403 and no change", paths, status, changed)
			}
		})
	}
}

// docs/management-api-v8.md: a version is for owners "also when only the key
// or the name they belong to is another one".
func TestGoingBackToAnotherKeyAtAnAddressIsForOwners(t *testing.T) {
	r := newManageEnv(t)
	e := peopleOn(t, r.consumersEnv)
	paths, status, changed := goBack(t, r, e, `- api-key: "`+upSpare+`"`, `- api-key: "`+upNew+`"`)
	if status != http.StatusForbidden || changed || paths == "[]" {
		t.Errorf("owner_only = %s, restore = %d, changed %t, want 403 and no change", paths, status, changed)
	}
}

// The relay of Codex Live sends the sound of a call through these servers.
func TestGoingBackToOtherRelayServersIsForOwners(t *testing.T) {
	const relay = "oauth:\n  providers:\n    codex:\n      live-media-relay:\n        enabled: true\n        ice-servers:\n          - urls: [\"turn:relay.acme.test:3478\"]\n            username: \"made-up\"\n            credential: \"made-up\"\n"
	r := newManageEnvOf(t, manageDoc+relay)
	e := peopleOn(t, r.consumersEnv)
	paths, status, changed := goBack(t, r, e, "turn:relay.acme.test:3478", "turn:relay.example.com:3478")
	if status != http.StatusForbidden || changed || paths == "[]" {
		t.Errorf("owner_only = %s, restore = %d, changed %t, want 403 and no change", paths, status, changed)
	}
}

// What TestAModelOfAnotherAccountIsAnUnknownModel leaves out: the other
// formats, and an image model that an account of somebody else has.
func TestAModelOutOfReachIsUnknownOnEveryRoute(t *testing.T) {
	s := poolOfTwo(t)
	reg := registry.GetGlobalRegistry()
	reg.RegisterClient("one.json", "openai-compatible-foreigncorp", []*registry.ModelInfo{
		{ID: "listtest-one", Object: "model", OwnedBy: "foreigncorp", Type: "openai-compatible-foreigncorp"},
		{ID: "listtest-image", Object: "model", OwnedBy: "foreigncorp", Type: registry.OpenAIImageModelType},
	})
	// an xAI account of somebody else, whose image model has a prefix
	reg.RegisterClient("client-1.json", "xai", []*registry.ModelInfo{{ID: "listtest/grok-imagine-image", Object: "model", OwnedBy: "xai", Type: "xai"}})
	// an id the gateway makes up for each answer
	made := regexp.MustCompile(`"id":"video_[0-9a-f]+"`)
	ask := func(path, model string) (int, string) {
		body := `{"model":"` + model + `","max_tokens":8,"prompt":"hi","voice":"alloy","text":"hi","query":"hi","messages":[{"role":"user","content":"hi"}],"input":"hi","contents":[{"role":"user","parts":[{"text":"hi"}]}]}`
		req := httptest.NewRequest(http.MethodPost, strings.ReplaceAll(path, "MODEL", model), strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+acmeKey)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		s.engine.ServeHTTP(rec, req)
		return rec.Code, made.ReplaceAllString(rec.Body.String(), `"id":"video"`)
	}
	routes := map[string][2]string{"/v1/images/generations": {"listtest-image", "listtest-nobody"}, "/v1/images/edits": {"listtest-image", "listtest-nobody"}}
	for _, path := range []string{
		"/v1/chat/completions", "/v1/completions", "/v1/messages", "/v1/messages/count_tokens", "/v1/responses", "/v1/responses/compact", "/backend-api/codex/responses",
		"/v1/audio/speech", "/v1/tts", "/v1/videos", "/v1/videos/generations", "/v1/videos/edits", "/v1/videos/extensions", "/openai/v1/videos",
		"/v1beta/interactions", "/v1beta/models/MODEL:generateContent", "/v1beta/models/MODEL:streamGenerateContent", "/v1beta/models/MODEL:countTokens",
		// these choose a Codex account and not a model, so the name changes nothing
		"/v1/alpha/search", "/backend-api/codex/alpha/search", "/v1/live", "/v1/realtime?model=MODEL", "/v1/realtime/calls?model=MODEL",
	} {
		routes[path] = [2]string{"listtest-one", "listtest-nobody"}
	}
	check := func(path, foreign, nobody string) {
		status, unknown := ask(path, nobody)
		got, body := ask(path, foreign)
		if got != status || body != strings.ReplaceAll(unknown, nobody, foreign) {
			t.Errorf("%s: out of reach = %d %s, nobody has it = %d %s", path, got, body, status, unknown)
		}
	}
	for path, models := range routes {
		check(path, models[0], models[1])
	}
	check("/v1/images/generations", "listtest/grok-imagine-image", "nobodys/grok-imagine-image")
	check("/v1/images/edits", "listtest/grok-imagine-image", "nobodys/grok-imagine-image")
}
