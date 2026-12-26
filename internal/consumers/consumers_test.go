// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumers

import (
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"gopkg.in/yaml.v3"
)

const testDoc = `access:
  api-keys:
    # the gateway's own key
    - first-key
    - acme-key # made by ay
plugins:
  enabled: true
  require: [account-scope]
  configs:
    account-scope:
      enabled: true
      default_scope: main
      future_field: kept
      scopes:
        client:
          credentials: ["client-*"]
        shared-a:
          credentials: ["both.json", "team.json"]
        shared-b:
          credentials: ["both.json"]
      pins:
        acme:
          credentials: ["one.json"]
          client_keys_sha256: ["` + "SUM" + `"]
`

func rootOf(t *testing.T, doc string) *yaml.Node {
	t.Helper()
	var n yaml.Node
	if err := yaml.Unmarshal([]byte(strings.ReplaceAll(doc, "SUM", Sum("acme-key"))), &n); err != nil {
		t.Fatal(err)
	}
	return n.Content[0]
}

func stateOf(t *testing.T, root *yaml.Node) *State {
	t.Helper()
	s, err := FromRoot(root)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func code(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

func render(t *testing.T, root *yaml.Node) string {
	t.Helper()
	var b strings.Builder
	enc := yaml.NewEncoder(&b)
	enc.SetIndent(2)
	if err := enc.Encode(root); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

func TestPlaceReachesExactlyTheAccountsAsked(t *testing.T) {
	s := stateOf(t, rootOf(t, testDoc))
	all := []string{"one.json", "two.json", "client-1.json", "client-2.json", "team.json", "both.json", "odd[1]*.json"}
	for _, tc := range []struct {
		name string
		ids  []string
		code string
	}{
		{"default scope", []string{"one.json", "two.json"}, ""},
		{"one scope", []string{"client-1.json"}, ""},
		{"one scope and the default", []string{"client-1.json", "two.json"}, ""},
		{"glob characters in an id", []string{"odd[1]*.json"}, ""},
		{"two scopes", []string{"client-1.json", "team.json"}, "mixed_scopes"},
		{"account in several scopes", []string{"both.json"}, "ambiguous_scope"},
		{"no accounts", nil, "no_accounts"},
		{"id with a space at the end", []string{"one.json "}, "unsupported_account"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pin, err := s.Place(tc.ids)
			if code(err) != tc.code || (err != nil) != (tc.code != "") {
				t.Fatalf("err = %v, want code %q", err, tc.code)
			}
			if err != nil {
				return
			}
			for _, id := range all {
				if got, want := s.Reaches(pin, id), slices.Contains(tc.ids, id); got != want {
					t.Errorf("reaches %s = %v, want %v (pin %+v)", id, got, want, pin)
				}
			}
		})
	}
}

func TestApplyWritesTheExactConfig(t *testing.T) {
	sum := Sum("new-key")
	for _, tc := range []struct {
		name string
		plan func(*State) (*Change, error)
		want func(string) string
	}{
		{"create", func(s *State) (*Change, error) {
			return s.PlanCreate("bot", Only("client-1.json", "one.json"), "new-key")
		}, func(doc string) string {
			doc = strings.Replace(doc, "- acme-key # made by ay\n", "- acme-key # made by ay\n    - \"new-key\"\n", 1)
			return doc + "        bot:\n          scope: client\n          credentials:\n            - \"client-1.json\"\n" +
				"          shared:\n            - \"one.json\"\n          client_keys_sha256:\n            - \"" + sum + "\"\n"
		}},
		{"accounts", func(s *State) (*Change, error) { return s.PlanAnswers("acme", Only("two.json"), nil, time.Now()) }, func(doc string) string {
			doc = strings.Replace(doc, `["one.json"]`, "\n            - \"two.json\"", 1)
			doc = strings.Replace(doc, "credentials: \n", "credentials:\n", 1)
			return strings.Replace(doc, `client_keys_sha256: ["`+Sum("acme-key")+`"]`, "client_keys_sha256:\n            - \""+Sum("acme-key")+`"`, 1)
		}},
		{"replace key", func(s *State) (*Change, error) { return s.PlanKey("acme", "new-key", time.Now(), nil) }, func(doc string) string {
			doc = strings.Replace(doc, "- acme-key #", "- \"new-key\" #", 1)
			doc = strings.Replace(doc, `["one.json"]`, "\n            - \"one.json\"", 1)
			doc = strings.Replace(doc, "credentials: \n", "credentials:\n", 1)
			return strings.Replace(doc, `client_keys_sha256: ["`+Sum("acme-key")+`"]`, "client_keys_sha256:\n            - \""+sum+`"`, 1)
		}},
		{"revoke", func(s *State) (*Change, error) { return s.PlanRevoke("acme") }, func(doc string) string {
			doc = strings.Replace(doc, "    - acme-key # made by ay\n", "", 1)
			return doc[:strings.Index(doc, "      pins:")]
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := rootOf(t, testDoc)
			start := render(t, root)
			before := stateOf(t, root)
			c, err := tc.plan(before)
			if err != nil {
				t.Fatal(err)
			}
			if err = c.Apply(root); err != nil {
				t.Fatal(err)
			}
			if got, want := render(t, root), tc.want(start); got != want {
				t.Fatalf("got:\n%s\nwant:\n%s", got, want)
			}
			if err = c.Check(before, stateOf(t, root)); err != nil {
				t.Fatalf("check: %v", err)
			}
			if !c.Applied(stateOf(t, root)) || c.Applied(before) {
				t.Fatal("Applied does not tell the new config from the old one")
			}
		})
	}
}

func TestRevokeOfTheLastPinTurnsThePluginOff(t *testing.T) {
	doc := testDoc[:strings.Index(testDoc, "      scopes:")] + testDoc[strings.Index(testDoc, "      pins:"):]
	root := rootOf(t, doc)
	before := stateOf(t, root)
	c, err := before.PlanRevoke("acme")
	if err != nil || !c.Disable {
		t.Fatalf("change %+v, err %v", c, err)
	}
	if err = c.Apply(root); err != nil {
		t.Fatal(err)
	}
	after := stateOf(t, root)
	if err = c.Check(before, after); err != nil {
		t.Fatal(err)
	}
	if after.Enabled || slices.Contains(after.Require, PluginID) || !slices.Equal(after.Keys, []string{"first-key"}) {
		t.Fatalf("after = %+v", after)
	}
}

func TestPlanRefusals(t *testing.T) {
	s := stateOf(t, rootOf(t, testDoc))
	one := []string{"one.json"}
	create := func(name string) error { _, err := s.PlanCreate(name, Only(one...), "new-key"); return err }
	for name, want := range map[string]string{
		"acme": "name_in_use", "client": "name_in_use", "main": "name_in_use",
		"Acme": "invalid_name", "": "invalid_name", "a:b": "invalid_name", "first-key": "invalid_name",
		strings.Repeat("a", 64): "invalid_name",
	} {
		err := create(name)
		if code(err) != want {
			t.Errorf("create %q: %v, want %s", name, err, want)
		}
		if name == "first-key" && strings.Contains(err.Error(), name) {
			t.Error("the refusal quotes the key")
		}
	}
	for _, plan := range []func() (*Change, error){
		func() (*Change, error) { return s.PlanRevoke("nobody") },
		func() (*Change, error) { return s.PlanKey("nobody", "k", time.Now(), nil) },
		func() (*Change, error) { return s.PlanAnswers("nobody", Only(one...), nil, time.Now()) },
	} {
		if _, err := plan(); code(err) != "not_found" {
			t.Errorf("err = %v, want not_found", err)
		}
	}
	s.Keys, s.Plain = []string{"acme-key"}, []string{"acme-key"}
	if _, err := s.PlanRevoke("acme"); code(err) != "last_client_key" {
		t.Errorf("revoke of the only key: %v", err)
	}
}

// the gate before the write must stop every way a key could end up unpinned
func TestCheckRefusesAnythingButThePlannedChange(t *testing.T) {
	base := func() *State { return stateOf(t, rootOf(t, testDoc)) }
	before := base()
	c, err := before.PlanCreate("bot", Only("one.json"), "new-key")
	if err != nil {
		t.Fatal(err)
	}
	good := func() *State {
		s := base()
		s.Plain = append(s.Plain, "new-key")
		s.Pins["bot"] = *c.Pin
		return s
	}
	if err := c.Check(before, good()); err != nil {
		t.Fatal(err)
	}
	for name, spoil := range map[string]func(*State){
		"new key without pin":   func(s *State) { delete(s.Pins, "bot") },
		"pin without new key":   func(s *State) { s.Plain = s.Plain[:2] },
		"other key gone":        func(s *State) { s.Plain = s.Plain[1:] },
		"extra key":             func(s *State) { s.Plain = append(s.Plain, "extra") },
		"other pin gone":        func(s *State) { delete(s.Pins, "acme") },
		"other pin changed":     func(s *State) { p := s.Pins["acme"]; p.Credentials = []string{"*"}; s.Pins["acme"] = p },
		"wider pin":             func(s *State) { p := s.Pins["bot"]; p.Credentials = []string{"*"}; s.Pins["bot"] = p },
		"scope gone":            func(s *State) { delete(s.Scopes, "client") },
		"default scope changed": func(s *State) { s.DefaultScope = "client" },
		"plugin off":            func(s *State) { s.Enabled = false },
		"plugins off":           func(s *State) { s.PluginsEnabled = false },
		"not required":          func(s *State) { s.Require = nil },
	} {
		s := good()
		s.Scopes, s.Pins = maps.Clone(s.Scopes), maps.Clone(s.Pins)
		spoil(s)
		if c.Check(before, s) == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestValidateMirrorsThePlugin(t *testing.T) {
	sum := Sum("x")
	for name, spoil := range map[string]func(*State){
		"no default scope": func(s *State) { s.DefaultScope = "" },
		"hash in two pins": func(s *State) { s.Pins["b"] = Pin{Credentials: []string{"a"}, KeySums: []string{Sum("acme-key")}} },
		"hash in scope and pin": func(s *State) {
			s.Scopes["client"] = Scope{Credentials: []string{"a"}, KeySums: []string{Sum("acme-key")}}
		},
		"pin named like a scope": func(s *State) { s.Pins["client"] = Pin{Credentials: []string{"a"}, KeySums: []string{sum}} },
		"pin in unknown scope":   func(s *State) { s.Pins["b"] = Pin{Scope: "zzz", Credentials: []string{"a"}, KeySums: []string{sum}} },
		"shared in default scope": func(s *State) {
			s.Pins["b"] = Pin{Credentials: []string{"a"}, Shared: []string{"b"}, KeySums: []string{sum}}
		},
		"pin without keys":          func(s *State) { s.Pins["b"] = Pin{Credentials: []string{"a"}} },
		"pin without credentials":   func(s *State) { s.Pins["b"] = Pin{KeySums: []string{sum}} },
		"bad glob":                  func(s *State) { s.Pins["b"] = Pin{Credentials: []string{"["}, KeySums: []string{sum}} },
		"short hash":                func(s *State) { s.Pins["b"] = Pin{Credentials: []string{"a"}, KeySums: []string{"abcd1234"}} },
		"scope without credentials": func(s *State) { s.Scopes["b"] = Scope{} },
		"nothing to enforce":        func(s *State) { s.Pins, s.Scopes = nil, nil },
	} {
		s := stateOf(t, rootOf(t, testDoc))
		spoil(s)
		if s.Validate() == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestNamesCoverEveryKey(t *testing.T) {
	s := stateOf(t, rootOf(t, testDoc))
	s.Scopes["client"] = Scope{Credentials: []string{"client-*"}, KeySums: []string{Sum("scope-key")}}
	s.Keys = append(s.Keys, "scope-key")
	want := map[string]string{
		Sum("first-key"): "unnamed:" + Sum("first-key")[:8], Sum("acme-key"): "acme", Sum("scope-key"): "scope:client",
	}
	if got := s.Names(); !maps.Equal(got, want) {
		t.Fatalf("got %v want %v", got, want)
	}
}

func TestNamesThatLookLikeTokensAreRefused(t *testing.T) {
	s := &State{Keys: []string{"k"}, PluginsEnabled: true, Enabled: true, DefaultScope: "main"}
	refused := func(name string) bool {
		_, err := s.PlanCreate(name, Only("a.json"), "new-key")
		var e *Error
		return errors.As(err, &e) && e.Code == "invalid_name" && !strings.Contains(e.Message, name)
	}
	for _, name := range []string{
		"ghp_abc123def456", "github_pat_11abc_def", "xoxb-1234-abcd", "akiaiosfodnn7example", "eyjhbgcioijiuzi1nij9abc",
		"sk-acme-12345678", "a8f3k2m9x7q1z5w4r6t0", "0123456789abcdef0123456789abcdef", "bot-0123456789abcdef0123456789abcdef",
		"3f2504e0-4f89-11d3-9a0c-0305e82c3301",
	} {
		if !refused(name) {
			t.Errorf("%s accepted", name)
		}
	}
	for _, name := range []string{
		"bot", "acme-website-2026", "asia-pacific-gateway", "xai-agent-runner", "risk-management-bot", "internationalizationbot",
		"team-7-staging-eu-west-1", "client2026december24", "ghost_writer_bot",
	} {
		if refused(name) {
			t.Errorf("%s refused", name)
		}
	}
	for _, target := range []string{"eyJhbGciOiJI", "AKIAIOSFODNN7EXAMPLE", "a ghp_abcdef123 b"} {
		if !LooksLikeToken(target) {
			t.Errorf("%s not recognised", target)
		}
	}
	for _, target := range []string{"xai-someone@example.com.json", "claude-acme.json", "openai-compatibility:main-b:0a1b2c3d4e5f", "observability/logs/debug"} {
		if LooksLikeToken(target) {
			t.Errorf("%s taken for a token", target)
		}
	}
}

func TestTwoKeysWithTheSameFingerprintAreRefused(t *testing.T) {
	seen := map[string]string{}
	var a, b string
	for i := 0; b == ""; i++ { // some 80000 tries
		key := "loose-" + strconv.Itoa(i)
		short := Short(Sum(key))
		if other, ok := seen[short]; ok {
			a, b = other, key
		}
		seen[short] = key
	}
	s := stateOf(t, rootOf(t, testDoc))
	ref := KeyRef{Index: len(s.Plain), Fingerprint: Short(Sum(a))}
	s.Keys, s.Plain = append(s.Keys, a, a), append(s.Plain, a, a)
	change, err := s.PlanRevokeUnnamed(ref)
	if err != nil || !slices.Equal(change.DropSums, []string{Sum(a)}) {
		t.Fatalf("one key listed twice: %+v, %v", change, err)
	}
	s.Keys, s.Plain = append(s.Keys, b), append(s.Plain, b)
	if _, err = s.PlanRevokeUnnamed(ref); code(err) != "ambiguous_key" {
		t.Fatalf("err = %v", err)
	}
}
