// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/tanguc/ay-gateway/internal/adminpeople"
	"github.com/tanguc/ay-gateway/internal/adminpeople/softkey"
)

const (
	localAddress  = "http://localhost:8317"
	remoteAddress = "https://gateway.acme.test"
	proxyAddress  = "198.51.100.1:4000"
	peopleSetting = "\n  admin-page: remote\n  people:\n    address: \"" + remoteAddress + "\""
)

type peopleEnv struct {
	*consumersEnv
	people string
}

// newPeopleEnv is a gateway behind a trusted proxy with https.
func newPeopleEnv(t *testing.T, setting string) *peopleEnv {
	t.Helper()
	return peopleOn(t, newConsumersEnv(t, strings.Replace(consumersDoc, `secret-key: "SECRET"`, `secret-key: "SECRET"`+setting, 1)))
}

func peopleOn(t *testing.T, on *consumersEnv) *peopleEnv {
	t.Helper()
	e := &peopleEnv{consumersEnv: on}
	e.server.trustedProxies = []string{"198.51.100.1", "10.0.0.0/8"}
	if err := e.server.engine.SetTrustedProxies(e.server.trustedProxies); err != nil {
		t.Fatal(err)
	}
	e.people = filepath.Join(t.TempDir(), adminpeople.FileName)
	adminpeople.Default().SetPath(e.people)
	t.Cleanup(func() { adminpeople.Default().SetPath("") })
	return e
}

// restart forgets everything that is only in memory.
func (e *peopleEnv) restart() {
	adminpeople.Default().SetPath("")
	adminpeople.Default().SetPath(e.people)
}

// user is a person at a browser with a passkey device.
type user struct {
	adminBrowser
	device  softkey.Device
	headers []string
	id      string
}

func (e *peopleEnv) at(place string) *user {
	u := &user{adminBrowser: adminBrowser{e: e.consumersEnv, remote: "127.0.0.1:1234"}, device: softkey.Device{Origin: place}}
	if place == remoteAddress {
		u.remote = proxyAddress
		u.headers = []string{"X-Forwarded-For", "192.0.2.7", "X-Forwarded-Proto", "https", "X-Forwarded-Host", "gateway.acme.test"}
	}
	return u
}

type answer struct {
	Error, Message, Action, State, Link, Token, ID, Key string
	Options                                             json.RawMessage
	Person                                              struct{ ID, Name, Role string }
}

func (u *user) try(t *testing.T, method, path string, body any) (*httptest.ResponseRecorder, answer) {
	t.Helper()
	raw := ""
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		raw = string(b)
	}
	rec := u.do(t, method, "/api"+path, raw, u.headers...)
	var out answer
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec, out
}

func (u *user) ok(t *testing.T, method, path string, body any) answer {
	t.Helper()
	rec, out := u.try(t, method, path, body)
	if rec.Code >= 300 {
		t.Fatalf("%s %s = %d %s", method, path, rec.Code, rec.Body)
	}
	if out.Token != "" {
		for _, c := range rec.Result().Cookies() {
			u.cookie = c
		}
		u.token = out.Token
		if out.Person.ID != "" {
			u.id = out.Person.ID
		}
	}
	return out
}

func (u *user) no(t *testing.T, status int, code, method, path string, body any) {
	t.Helper()
	rec, _ := u.try(t, method, path, body)
	t.Helper()
	wantCode(t, rec, status, code)
}

type m = map[string]any

// prove answers the passkey question of a path.
func (u *user) prove(t *testing.T, ask, finish string, body m, create bool) answer {
	t.Helper()
	return u.ok(t, "POST", finish, u.answerTo(t, ask, body, create))
}

func (u *user) answerTo(t *testing.T, ask string, body m, create bool) m {
	t.Helper()
	body["origin"] = u.device.Origin
	q := u.ok(t, "POST", ask, body)
	sign := u.device.Get
	if create {
		sign = u.device.Create
	}
	raw, err := sign([]byte(q.Options))
	if err != nil {
		t.Fatal(err)
	}
	out := m{"state": q.State, "credential": json.RawMessage(raw)}
	if link, ok := body["link"]; ok {
		out["link"] = link
	}
	return out
}

func (u *user) signInKey(t *testing.T) {
	t.Helper()
	u.ok(t, "POST", "/session", m{"key": mcpTestKey})
}

func (u *user) signInPasskey(t *testing.T) {
	t.Helper()
	u.prove(t, "/sign-in/options", "/sign-in", m{}, false)
}

// sure does something that is asked for each time.
func (u *user) sure(t *testing.T, method, path string, body any) answer {
	t.Helper()
	rec, out := u.try(t, method, path, body)
	wantCode(t, rec, http.StatusForbidden, "confirm_needed")
	if out.Action != method+" "+path {
		t.Fatalf("action = %q", out.Action)
	}
	u.prove(t, "/confirm/options", "/confirm", m{"action": out.Action}, false)
	return u.ok(t, method, path, body)
}

func (u *user) sureNo(t *testing.T, status int, code, method, path string, body any) {
	t.Helper()
	u.prove(t, "/confirm/options", "/confirm", m{"action": method + " " + path}, false)
	u.no(t, status, code, method, path, body)
}

func (e *peopleEnv) owner(t *testing.T) *user {
	t.Helper()
	u := e.at(localAddress)
	u.signInKey(t)
	q := u.ok(t, "POST", "/people/first/options", m{"name": "Ada", "origin": localAddress, "admin_key": mcpTestKey})
	raw, err := u.device.Create([]byte(q.Options))
	if err != nil {
		t.Fatal(err)
	}
	if out := u.ok(t, "POST", "/people/first", m{"state": q.State, "credential": json.RawMessage(raw), "name": "Mac"}); out.Person.Role != "owner" {
		t.Fatalf("first = %+v", out)
	}
	return u
}

func (e *peopleEnv) join(t *testing.T, link, place string) *user {
	t.Helper()
	u := e.at(place)
	address, secret, ok := strings.Cut(link, "#join=")
	if !ok || address != place+"/admin" {
		t.Fatalf("link = %q", link)
	}
	u.ok(t, "POST", "/join", m{"link": secret})
	u.prove(t, "/join/options", "/join/finish", m{"link": secret}, true)
	return u
}

func (e *peopleEnv) member(t *testing.T, by *user, name, role string, accounts any) *user {
	t.Helper()
	return e.join(t, by.sure(t, "POST", "/invites", m{"name": name, "role": role, "accounts": accounts, "origin": localAddress}).Link, localAddress)
}

func (e *peopleEnv) lastLine(t *testing.T) string {
	t.Helper()
	raw, err := os.ReadFile(e.audit)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
	return lines[len(lines)-1]
}

func has(t *testing.T, text string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if !strings.Contains(text, part) {
			t.Errorf("%q is missing in %s", part, text)
		}
	}
}

func TestFirstOwnerThenThePhone(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	phone := e.at(remoteAddress)
	phone.no(t, 403, "no_owner", "GET", "/entry", nil)
	mac := e.owner(t)
	has(t, e.lastLine(t), `"person":"Ada"`, "first owner, new passkey Mac")
	phone.ok(t, "GET", "/entry", nil)
	phone.no(t, 401, "signed_out", "GET", "/people", nil)

	link := mac.sure(t, "POST", "/me/link", m{}).Link
	phone = e.join(t, link, remoteAddress)
	if phone.id != mac.id || !phone.cookie.Secure || !phone.cookie.HttpOnly || phone.cookie.SameSite != http.SameSiteStrictMode {
		t.Errorf("the phone is %q with %+v", phone.id, phone.cookie)
	}
	has(t, e.lastLine(t), `"person":"Ada"`, "new passkey", "192.0.2.7")
	phone.no(t, 403, "link_over", "POST", "/join", m{"link": strings.SplitN(link, "#join=", 2)[1]})
	phone.ok(t, "GET", "/consumers", nil)
	phone.signInPasskey(t)
	phone.ok(t, "GET", "/usage", nil)
	has(t, e.lastLine(t), "signed in with")

	// the management key does not open the gateway to the phone
	phone.no(t, 403, "not_allowed", "POST", "/session", m{"key": mcpTestKey})

	// the phone is lost
	rec, _ := mac.try(t, "GET", "/me", nil)
	var me struct {
		Passkeys []struct{ ID, Works_at string }
		Sessions []struct {
			ID, Address, Device string
			This_one            bool
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &me); err != nil || len(me.Passkeys) != 2 || len(me.Sessions) != 2 {
		t.Fatalf("me = %s", rec.Body)
	}
	for _, s := range me.Sessions {
		if s.This_one != (s.Address == "127.0.0.1") || s.Device == "" {
			t.Errorf("session = %+v", s)
		}
	}
	mac.sure(t, "POST", "/me/passkeys/"+me.Passkeys[1].ID+"/remove", m{})
	phone.no(t, 401, "signed_out", "GET", "/me", nil)
	body := phone.answerTo(t, "/sign-in/options", m{}, false)
	phone.no(t, 403, "passkey_refused", "POST", "/sign-in", body)
	mac.sureNo(t, 409, "last_passkey", "POST", "/me/passkeys/"+me.Passkeys[0].ID+"/remove", m{})
	raw, err := os.ReadFile(e.audit)
	if err != nil {
		t.Fatal(err)
	}
	has(t, string(raw), "passkey removed", "passkey refused from 192.0.2.7")
	for _, secret := range []string{mac.token, mac.cookie.Value, phone.token, strings.SplitN(link, "#join=", 2)[1]} {
		if strings.Contains(string(raw), secret) || strings.Contains(e.logs.String(), secret) {
			t.Error("a secret is in the audit trail or the log")
		}
	}
}

func TestOtherDevicesNeedAllConditions(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	e.owner(t)
	for name, tc := range map[string]struct {
		change func(u *user)
		code   string
	}{
		"all is there":                    {func(*user) {}, ""},
		"another trusted proxy":           {func(u *user) { u.remote = "10.1.2.3:5" }, ""},
		"http before the proxy":           {func(u *user) { u.headers[3] = "http" }, "no_https"},
		"http first":                      {func(u *user) { u.headers[3] = "http, https" }, "no_https"},
		"the proxy says nothing":          {func(u *user) { u.headers[3] = "" }, "no_https"},
		"a stranger who says https":       {func(u *user) { u.remote = "203.0.113.9:5" }, "no_https"},
		"an untrusted proxy here":         {func(u *user) { u.remote = "127.0.0.1:5" }, "no_https"},
		"a client that writes local host": {func(u *user) { u.remote, u.headers[1] = "203.0.113.9:5", "127.0.0.1" }, "no_https"},
	} {
		t.Run(name, func(t *testing.T) {
			u := e.at(remoteAddress)
			tc.change(u)
			if tc.code == "" {
				u.ok(t, "GET", "/entry", nil)
				return
			}
			u.no(t, 403, tc.code, "GET", "/entry", nil)
			u.no(t, 403, tc.code, "POST", "/sign-in/options", m{"origin": remoteAddress})
			if rec := u.do(t, "GET", "", "", u.headers...); rec.Code != 403 {
				t.Errorf("the page itself = %d", rec.Code)
			}
		})
	}
	for setting, code := range map[string]string{
		"": "not_allowed", "\n  people:\n    address: \"" + remoteAddress + "\"": "not_allowed", "\n  admin-page: remote": "no_address",
		"\n  admin-page: remote\n  allow-remote: true":                                 "no_address", // open to the key before, not with people
		"\n  admin-page: remote\n  people:\n    address: \"http://gateway.acme.test\"": "no_address",
		"\n  admin-page: remote\n  people:\n    address: \"https://192.0.2.1\"":        "no_address",
	} {
		e := newPeopleEnv(t, setting)
		e.owner(t)
		e.at(remoteAddress).no(t, 403, code, "GET", "/entry", nil)
	}
}

func TestPlacesComeFromTheConfigOnly(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	mac := e.owner(t)
	for _, origin := range []string{"", "https://evil.test", "http://127.0.0.1:8317", "http://localhost:9999", "https://gateway.acme.test.evil.test"} {
		rec := mac.do(t, "POST", "/api/sign-in/options", `{"origin":"`+origin+`"}`, "Host", "evil.test", "X-Forwarded-Host", "evil.test", "X-Forwarded-For", "127.0.0.1")
		if rec.Code == http.StatusOK {
			t.Errorf("%q is a place", origin)
		}
		mac.no(t, 409, "wrong_place", "POST", "/sign-in/options", m{"origin": origin})
	}
	// a page elsewhere passes the question on: the browser signs where it is
	mac.device.Origin = "https://evil.test"
	q := mac.ok(t, "POST", "/sign-in/options", m{"origin": localAddress})
	raw, _ := mac.device.Get([]byte(q.Options))
	mac.no(t, 403, "passkey_refused", "POST", "/sign-in", m{"state": q.State, "credential": json.RawMessage(raw)})
	mac.device.Origin = localAddress
	body := mac.answerTo(t, "/sign-in/options", m{}, false)
	mac.ok(t, "POST", "/sign-in", body)
	mac.no(t, 409, "question_over", "POST", "/sign-in", body)
	// other sites do not even get to ask
	rec := mac.do(t, "POST", "/api/sign-in/options", `{"origin":"`+localAddress+`"}`, "Sec-Fetch-Site", "cross-site")
	wantCode(t, rec, 403, "other_site")
	// half a session is none
	half := *mac
	half.token = ""
	half.no(t, 401, "signed_out", "GET", "/me", nil)
	half = *mac
	half.cookie = nil
	half.no(t, 401, "signed_out", "GET", "/me", nil)
}

func concrete(path string) string {
	parts := strings.Split(path, "/")
	for i, part := range parts {
		if strings.HasPrefix(part, ":") || strings.HasPrefix(part, "*") {
			parts[i] = "x"
		}
	}
	return strings.Join(parts, "/")
}

// what a signed-in person has opens the back office and nothing else, and there
// every route asks for a session and a right
func TestEveryRouteIsGuarded(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	nobody := ada.sure(t, "POST", "/roles", m{"name": "Nearly nothing", "rights": m{"accounts": []string{"see"}}}).ID
	bob := e.member(t, ada, "Bob", nobody, nil)
	stranger := e.at(localAddress)
	open := []string{"GET /entry", "POST /session", "POST /sign-in/options", "POST /sign-in", "POST /join", "POST /join/options", "POST /join/finish"}
	mine := []string{"GET /accounts", "GET /accounts/models", "GET /accounts/settings"}
	seen := 0
	for _, r := range e.server.engine.Routes() {
		short, page := strings.CutPrefix(r.Path, "/admin/api")
		name := r.Method + " " + short
		if page {
			seen++
			if slices.Contains(open, name) {
				continue
			}
			rec, _ := stranger.try(t, r.Method, concrete(short), nil)
			if rec.Code != 401 {
				t.Errorf("%s without a session = %d", name, rec.Code)
			}
			if strings.HasPrefix(short, "/me") || strings.HasPrefix(short, "/confirm") || short == "/session" || short == "/ask" || strings.HasPrefix(short, "/ask/c") || slices.Contains(mine, name) {
				continue
			}
			rec, out := bob.try(t, r.Method, concrete(short), nil)
			if rec.Code != 403 || out.Error != "no_right" {
				t.Errorf("%s with a role that has nothing to do with it = %d %s", name, rec.Code, rec.Body)
			}
			continue
		}
		if !strings.HasPrefix(r.Path, "/v0/management") && !strings.HasPrefix(r.Path, "/v8/management") && !strings.HasPrefix(r.Path, "/mcp") {
			continue
		}
		if strings.Contains(r.Path, "callback") || r.Method == http.MethodConnect {
			continue // the first take the state of a login, the second has no path
		}
		req := httptest.NewRequest(r.Method, localAddress+concrete(r.Path), nil)
		req.RemoteAddr = "127.0.0.1:1"
		req.AddCookie(ada.cookie)
		req.Header.Set("X-Ay-Admin-Token", ada.token)
		rec := httptest.NewRecorder()
		e.server.engine.ServeHTTP(rec, req)
		if rec.Code != 401 && rec.Code != 403 {
			t.Errorf("an owner's session opens %s %s: %d", r.Method, r.Path, rec.Code)
		}
	}
	if seen < 60 {
		t.Errorf("only %d routes of the page", seen)
	}
}

func TestRolesDecide(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	admin := e.member(t, ada, "Bob", "admin", nil)
	viewer := e.member(t, ada, "Carol", "viewer", nil)
	for path, codes := range map[string][2]string{
		"/usage": {"", ""}, "/logs": {"", ""}, "/logs/failed?name=x": {"other", "no_right"}, "/consumers": {"", "no_right"}, "/accounts": {"", "no_right"},
		"/providers": {"", "no_right"}, "/audit": {"", "no_right"}, "/people": {"no_right", "no_right"}, "/roles": {"no_right", "no_right"}, "/settings": {"", "no_right"},
	} {
		for i, u := range []*user{admin, viewer} {
			rec, out := u.try(t, "GET", path, nil)
			if codes[i] == "" && rec.Code != 200 || codes[i] == "no_right" && out.Error != "no_right" || codes[i] == "other" && out.Error == "no_right" {
				t.Errorf("%d: %s = %d %s", i, path, rec.Code, rec.Body)
			}
		}
	}
	// an admin has routing, but not the settings of the gateway
	rec, _ := admin.try(t, "GET", "/settings", nil)
	if text := rec.Body.String(); !strings.Contains(text, "routing.strategy") || strings.Contains(text, "observability.") || !strings.Contains(text, `"plugins":[]`) || !strings.Contains(text, `"fixed":{}`) {
		t.Errorf("settings = %s", text)
	}
	before := e.file(t)
	admin.no(t, 403, "no_right", "POST", "/settings", m{"values": m{"observability.logs.debug": true}})
	admin.no(t, 403, "no_right", "POST", "/settings", m{"values": m{"routing.session-affinity": true, "observability.logs.debug": true}})
	admin.no(t, 403, "no_right", "POST", "/plugins", m{"id": "account-scope", "enabled": false})
	for _, path := range []string{"management.secret-key", "management.people.address", "management.admin-page", "management.allow-remote", "access.api-keys", "plugins.enabled"} {
		if rec, _ = ada.try(t, "POST", "/settings", m{"values": m{path: "x"}}); rec.Code != 400 {
			t.Errorf("%s can be set: %d %s", path, rec.Code, rec.Body)
		}
	}
	same(t, e.file(t), before)

	// the role of this moment counts
	ada.sure(t, "PATCH", "/people/"+viewer.id, m{"role": "admin", "accounts": nil})
	viewer.ok(t, "GET", "/accounts", nil)
	ada.sure(t, "PATCH", "/people/"+viewer.id, m{"off": true})
	viewer.no(t, 401, "signed_out", "GET", "/accounts", nil)
	ada.sure(t, "POST", "/people/"+admin.id+"/remove", m{"confirm_name": "Bob"})
	admin.no(t, 401, "signed_out", "GET", "/accounts", nil)
	ada.sureNo(t, 409, "last_owner", "PATCH", "/people/"+ada.id, m{"role": "admin", "accounts": nil})
	ada.sureNo(t, 409, "last_owner", "PATCH", "/people/"+ada.id, m{"off": true})
	ada.sureNo(t, 409, "last_owner", "POST", "/people/"+ada.id+"/remove", m{"confirm_name": "Ada"})
	ada.sureNo(t, 400, "role_and_accounts", "PATCH", "/people/"+viewer.id, m{"role": "admin"})
	ada.sureNo(t, 400, "account_gone", "POST", "/invites", m{"name": "Eve", "role": "key-manager", "accounts": []string{"nine.json"}})
}

func TestAKeyManagerStaysWithinTheirAccounts(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "key-manager", []string{"two.json"})

	rec, _ := bob.try(t, "GET", "/consumers", nil)
	text := rec.Body.String()
	if rec.Code != 200 {
		t.Fatalf("list = %d %s", rec.Code, text)
	}
	for _, hidden := range []string{"acme", "one.json", "client-1", "team", "first-", "loose"} {
		if strings.Contains(text, hidden) {
			t.Errorf("%q is in what Bob sees: %s", hidden, text)
		}
	}
	has(t, text, `"two.json"`, `"gateway_key":""`)

	out := bob.sure(t, "POST", "/consumers", m{"name": "bot", "accounts": []string{"two.json"}})
	if out.Key == "" {
		t.Fatal("no key")
	}
	has(t, e.lastLine(t), `"person":"Bob"`, `"target":"bot"`)
	rec, _ = bob.try(t, "GET", "/consumers", nil)
	has(t, rec.Body.String(), `"bot"`)

	before := e.file(t)
	refused := func(method, path string, body any) {
		t.Helper()
		bob.prove(t, "/confirm/options", "/confirm", m{"action": method + " " + path}, false)
		if rec, _ := bob.try(t, method, path, body); rec.Code < 400 || rec.Code >= 500 {
			t.Errorf("%s %s %v = %d %s", method, path, body, rec.Code, rec.Body)
		}
		same(t, e.file(t), before)
	}
	for _, accounts := range [][]string{{"one.json"}, {"two.json", "one.json"}, {"*"}, {"t*"}, {"client"}, {"two.jso?"}, {}, nil} {
		refused("POST", "/consumers", m{"name": "next", "accounts": accounts})
		refused("PUT", "/consumers/bot/accounts", m{"accounts": accounts})
	}
	refused("PUT", "/consumers/acme/accounts", m{"accounts": []string{"two.json"}})
	refused("POST", "/consumers/acme/key", m{})
	refused("POST", "/consumers/acme/revoke", m{"confirm_name": "acme"})
	refused("POST", "/consumers", m{"name": "acme", "accounts": []string{"two.json"}})
	loose := unnamedPath(looseKey)[strings.LastIndex(unnamedPath(looseKey), "/")+1:]
	refused("POST", "/keys/"+loose+"/name", m{"index": 0, "name": "mine", "accounts": []string{"two.json"}})
	refused("POST", "/keys/"+loose+"/revoke", m{"index": 0, "confirm_name": loose})
	for _, path := range []string{"/accounts", "/usage", "/logs", "/audit", "/settings", "/providers", "/people"} {
		bob.no(t, 403, "no_right", "GET", path, nil)
	}

	// someone else widens the key: it is no longer his
	ada.ok(t, "PUT", "/consumers/bot/accounts", m{"accounts": []string{"one.json", "two.json"}})
	before = e.file(t)
	refused("POST", "/consumers/bot/key", m{})
	refused("PUT", "/consumers/bot/accounts", m{"accounts": []string{"two.json"}})
	refused("POST", "/consumers/bot/revoke", m{"confirm_name": "bot"})
	ada.ok(t, "PUT", "/consumers/bot/accounts", m{"accounts": []string{"two.json"}})
	bob.sure(t, "POST", "/consumers/bot/revoke", m{"confirm_name": "bot"})
	same(t, e.file(t), e.start)
}

func TestNobodyRisesThroughTheAPI(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	boss := ada.sure(t, "POST", "/roles", m{"name": "Boss", "rights": m{"people": []string{"see", "change", "remove"}, "keys": []string{"see"}}}).ID
	carol := e.member(t, ada, "Carol", boss, nil)
	for _, role := range []string{"owner", "admin"} {
		carol.sureNo(t, 403, "beyond_rights", "POST", "/invites", m{"name": "Eve", "role": role, "accounts": nil})
		carol.sureNo(t, 403, "beyond_rights", "PATCH", "/people/"+carol.id, m{"role": role, "accounts": nil})
	}
	carol.sureNo(t, 403, "beyond_rights", "POST", "/roles", m{"name": "Mine", "rights": m{"settings": []string{"see", "change"}}})
	carol.sureNo(t, 403, "beyond_rights", "PUT", "/roles/"+boss, m{"name": "Boss", "rights": m{"people": []string{"see", "change", "remove"}, "keys": []string{"see", "change"}}})
	carol.sureNo(t, 403, "beyond_rights", "POST", "/people/"+ada.id+"/link", m{})
	carol.sureNo(t, 403, "beyond_rights", "PATCH", "/people/"+ada.id, m{"off": true})
	carol.sureNo(t, 403, "beyond_rights", "POST", "/people/"+ada.id+"/sessions/end", m{})
	carol.sureNo(t, 403, "beyond_rights", "POST", "/people/"+ada.id+"/remove", m{"confirm_name": "Ada"})
	carol.sureNo(t, 409, "people_there", "POST", "/people/start-over", m{})
	carol.no(t, 403, "no_right", "POST", "/consumers", m{"name": "x", "accounts": []string{"one.json"}})
	// Ada is unmoved
	ada.ok(t, "GET", "/people", nil)
}

func TestAskingAgain(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	change := m{"values": m{"routing.session-affinity": true}}
	ada.ok(t, "POST", "/settings", change) // the sign-in is a moment ago
	e.restart()                            // sessions stay, passkey checks do not
	ada.no(t, 403, "confirm_needed", "POST", "/settings", change)
	ada.no(t, 403, "confirm_needed", "POST", "/accounts/status", m{"name": "two.json", "disabled": true})
	ada.prove(t, "/confirm/options", "/confirm", m{}, false)
	ada.ok(t, "POST", "/settings", m{"values": m{"routing.session-affinity": false}})
	// a fresh check is not enough for these, nor is one for something else
	invite := m{"name": "Bob", "role": "viewer", "accounts": nil}
	ada.no(t, 403, "confirm_needed", "POST", "/invites", invite)
	ada.no(t, 403, "confirm_needed", "POST", "/consumers", m{"name": "bot", "accounts": []string{"two.json"}})
	ada.prove(t, "/confirm/options", "/confirm", m{"action": "POST /roles"}, false)
	ada.no(t, 403, "confirm_needed", "POST", "/invites", invite)
	ada.sure(t, "POST", "/invites", invite)
	ada.no(t, 403, "confirm_needed", "POST", "/invites", invite)
	// the key of a person's session is their passkey, the admin key does not stand in
	invite["admin_key"] = mcpTestKey
	ada.no(t, 403, "confirm_needed", "POST", "/invites", invite)

	// with the management key it is that key, as before
	k := e.at(localAddress)
	k.signInKey(t)
	delete(invite, "admin_key")
	invite["name"] = "Carol"
	k.no(t, 400, "key_missing", "POST", "/invites", invite)
	invite["admin_key"] = "wrong"
	k.no(t, 403, "wrong_key", "POST", "/invites", invite)
	invite["admin_key"] = mcpTestKey
	k.ok(t, "POST", "/invites", invite)
	k.no(t, 409, "no_person", "GET", "/me", nil)
	k.no(t, 409, "people_there", "POST", "/people/first/options", m{"name": "Eve", "origin": localAddress, "admin_key": mcpTestKey})
}

func TestStrangersCannotLockAnyoneOut(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	phone := e.join(t, ada.sure(t, "POST", "/me/link", m{}).Link, remoteAddress)

	eve := e.at(remoteAddress) // the same address as the phone
	other := newOtherGateway(t)
	eve.device.Keys = other.Keys
	last := 0
	for range 15 {
		q := phone.ok(t, "POST", "/sign-in/options", m{"origin": remoteAddress})
		raw, err := eve.device.Get([]byte(q.Options))
		if err != nil {
			t.Fatal(err)
		}
		rec, _ := eve.try(t, "POST", "/sign-in", m{"state": q.State, "credential": json.RawMessage(raw)})
		last = rec.Code
	}
	if last != http.StatusTooManyRequests {
		t.Errorf("after 15 tries: %d", last)
	}
	for range 60 {
		eve.try(t, "POST", "/join", m{"link": "made-up"})
	}
	phone.signInPasskey(t)
	link := ada.sure(t, "POST", "/me/link", m{}).Link
	e.join(t, link, remoteAddress)
	raw, err := os.ReadFile(e.audit)
	if err != nil {
		t.Fatal(err)
	}
	if n := strings.Count(string(raw), "refused from"); n == 0 || n > 20 {
		t.Errorf("%d lines about strangers", n)
	}

	// wrong admin keys from elsewhere never count for this machine
	for range 8 {
		eve.no(t, 403, "not_allowed", "POST", "/session", m{"key": "wrong"})
	}
	e.at(localAddress).signInKey(t)
	// nor those an untrusted proxy on this machine passes on
	req := func(header ...string) int {
		r := httptest.NewRequest("GET", localAddress+"/v8/management/consumers", nil)
		r.RemoteAddr = "127.0.0.1:5"
		r.Header.Set("Authorization", "Bearer wrong")
		for i := 0; i+1 < len(header); i += 2 {
			r.Header.Set(header[i], header[i+1])
		}
		rec := httptest.NewRecorder()
		e.server.engine.ServeHTTP(rec, r)
		return rec.Code
	}
	for range 8 {
		req("X-Forwarded-For", "203.0.113.9")
	}
	if code := req("X-Forwarded-For", "203.0.113.9"); code != 403 {
		t.Errorf("a proxy may try for ever: %d", code)
	}
	e.at(localAddress).signInKey(t)
}

// newOtherGateway makes a passkey for the same name that this gateway does not know.
func newOtherGateway(t *testing.T) *softkey.Device {
	t.Helper()
	s := adminpeople.New(filepath.Join(t.TempDir(), adminpeople.FileName))
	at, _ := adminpeople.RemotePlace(remoteAddress)
	q, state, err := s.AskFirst("", "Eve", at)
	if err != nil {
		t.Fatal(err)
	}
	d := &softkey.Device{Origin: remoteAddress}
	raw, err := d.Create(q)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.First("", state, raw, "x", []adminpeople.Place{at}, adminpeople.Browser{}); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestTheAdminKeyIsTheWayBack(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	if err := os.WriteFile(e.people, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	e.restart()
	ada.no(t, 401, "signed_out", "GET", "/me", nil)
	e.at(remoteAddress).no(t, 403, "people_damaged", "GET", "/entry", nil)
	body := ada.answerTo(t, "/sign-in/options", m{}, false)
	ada.no(t, 503, "people_damaged", "POST", "/sign-in", body)
	ada.no(t, 503, "people_damaged", "POST", "/join", m{"link": "x"})

	k := e.at(localAddress)
	k.signInKey(t)
	rec, _ := k.try(t, "GET", "/people", nil)
	has(t, rec.Body.String(), `"state":"damaged"`)
	k.ok(t, "GET", "/consumers", nil)
	k.no(t, 400, "key_missing", "POST", "/people/start-over", m{})
	k.ok(t, "POST", "/people/start-over", m{"admin_key": mcpTestKey})
	has(t, e.lastLine(t), "put aside")
	again := e.owner(t)

	// a lost last passkey: the key makes a link for the person
	k.signInKey(t)
	link := k.ok(t, "POST", "/people/"+again.id+"/link", m{"admin_key": mcpTestKey, "origin": localAddress}).Link
	back := e.join(t, link, localAddress)
	if back.id != again.id {
		t.Error("the link made someone else")
	}
	// all sessions of a person, ended by the key
	k.ok(t, "POST", "/people/"+again.id+"/sessions/end", m{"admin_key": mcpTestKey})
	again.no(t, 401, "signed_out", "GET", "/me", nil)
	back.no(t, 401, "signed_out", "GET", "/me", nil)
}

func TestOneFirstOwner(t *testing.T) {
	e := newPeopleEnv(t, "")
	a, b := e.at(localAddress), e.at(localAddress)
	a.signInKey(t)
	b.signInKey(t)
	a.no(t, 400, "key_missing", "POST", "/people/first/options", m{"name": "Ada", "origin": localAddress})
	a.no(t, 409, "no_owner", "POST", "/invites", m{"name": "Bob", "role": "viewer", "accounts": nil, "admin_key": mcpTestKey})
	ask := m{"name": "Ada", "admin_key": mcpTestKey}
	one := a.answerTo(t, "/people/first/options", ask, true)
	two := b.answerTo(t, "/people/first/options", m{"name": "Eve", "admin_key": mcpTestKey}, true)
	b.no(t, 409, "question_over", "POST", "/people/first", one) // asked for by another session
	a.ok(t, "POST", "/people/first", one)
	b.no(t, 409, "people_there", "POST", "/people/first", two)
	// a restart ends no session of a person
	e.restart()
	a.ok(t, "GET", "/me", nil)
	a.ok(t, "DELETE", "/session", nil)
	a.no(t, 401, "signed_out", "GET", "/me", nil)
}
