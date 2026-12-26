// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"fmt"
	"github.com/MoeForge/moego/json"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/consumers"
)

// computer is a machine of a person, with nothing but its token.
type computer struct {
	e      *peopleEnv
	remote string
	token  string
}

type deviceAnswer struct {
	Error, Message            string
	Code, Secret, URL, Status string
	Expires                   time.Time
	Token, Revision           string
	Person                    struct{ ID, Name string }
	Keys                      []struct {
		Name, Key, Provider string
		Sum                 string `json:"key_sha256"`
		Accounts            int
		Paused              bool
		Ends                *time.Time `json:"ends_at"`
	}
}

func (d *computer) try(t *testing.T, method, path string, body any, headers ...string) (*httptest.ResponseRecorder, deviceAnswer) {
	t.Helper()
	raw := ""
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		raw = string(b)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1:8317/v8/device"+path, strings.NewReader(raw))
	if req.RemoteAddr = d.remote; d.remote == "" {
		req.RemoteAddr = "127.0.0.1:1234"
	}
	req.Header.Set("Content-Type", "application/json")
	if d.token != "" {
		req.Header.Set("Authorization", "Bearer "+d.token)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	d.e.server.engine.ServeHTTP(rec, req)
	if rec.Code < 400 && rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("%s %s can be stored", method, path)
	}
	var out deviceAnswer
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec, out
}

func (d *computer) ok(t *testing.T, method, path string, body any) deviceAnswer {
	t.Helper()
	rec, out := d.try(t, method, path, body)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s %s = %d %s", method, path, rec.Code, rec.Body)
	}
	return out
}

func (d *computer) no(t *testing.T, status int, code, method, path string, body any) {
	t.Helper()
	rec, _ := d.try(t, method, path, body)
	wantCode(t, rec, status, code)
}

// keys lists what the computer gets, as name and whether that is the key of now.
func (d *computer) keys(t *testing.T) string {
	t.Helper()
	names := []string{}
	for _, one := range d.ok(t, "GET", "/keys", nil).Keys {
		if one.Sum != consumers.Sum(one.Key) || !strings.Contains(d.e.file(t), one.Key) {
			t.Errorf("%s has a key the gateway does not know", one.Name)
		}
		names = append(names, one.Name)
	}
	return strings.Join(names, " ")
}

func (d *computer) done(t *testing.T) {
	t.Helper()
	d.ok(t, "POST", "/keys/done", m{"revision": d.ok(t, "GET", "/keys", nil).Revision})
}

// connected is a computer of a person, made with the management key.
func (e *peopleEnv) connected(t *testing.T, u *user) *computer {
	t.Helper()
	out := e.must(t, 200, "POST", "/v8/management/devices", fmt.Sprintf(`{"name":"MacBook","person":%q}`, u.id))
	return &computer{e: e, token: out["token"].(string)}
}

// waiting is what the computers of someone do not have, as they see it.
func (u *user) waiting(t *testing.T) string {
	t.Helper()
	out := []string{}
	for _, one := range u.json(t, "/me/devices")["devices"].([]any) {
		for _, w := range one.(map[string]any)["waiting"].([]any) {
			out = append(out, w.(map[string]any)["key"].(string)+" "+w.(map[string]any)["change"].(string))
		}
	}
	return strings.Join(out, ", ")
}

// users makes these people the only ones who use a key.
func (e *peopleEnv) users(t *testing.T, name string, who ...*user) {
	t.Helper()
	add, remove := []string{}, []string{}
	for _, one := range who {
		add = append(add, one.id)
	}
	for _, one := range e.must(t, 200, "GET", v8c, "")["consumers"].([]any) {
		one := one.(map[string]any)
		if one["name"] != name {
			continue
		}
		for _, had := range one["users"].([]any) {
			if id := had.(map[string]any)["id"].(string); !slices.Contains(add, id) {
				remove = append(remove, id)
			}
		}
	}
	raw, _ := json.Marshal(m{"add": add, "remove": remove})
	e.must(t, 200, "PATCH", v8c+"/"+name+"/users", string(raw))
}

func is(t *testing.T, got, want string) {
	t.Helper()
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestAComputerConnects(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "viewer", nil)
	mac := &computer{e: e}
	asked := mac.ok(t, "POST", "/connect", m{"name": "MacBook"})
	if asked.URL != localAddress+"/admin#device="+asked.Code || !regexp.MustCompile(`^[A-Z]{4}-[A-Z]{4}$`).MatchString(asked.Code) || time.Until(asked.Expires).Round(time.Minute) != 10*time.Minute {
		t.Errorf("connect = %+v", asked)
	}
	rec, out := mac.try(t, "POST", "/connect/finish", m{"secret": asked.Secret})
	if rec.Code != http.StatusAccepted || out.Status != "waiting" {
		t.Fatalf("before the yes = %d %s", rec.Code, rec.Body)
	}
	mac.no(t, 410, "code_over", "POST", "/connect/finish", m{"secret": asked.Code})

	stranger := e.at(localAddress)
	stranger.no(t, 401, "signed_out", "GET", "/me/devices/code/"+asked.Code, nil)
	stranger.no(t, 401, "signed_out", "POST", "/me/devices", m{"code": asked.Code})
	key := e.at(localAddress)
	key.signInKey(t)
	if rec, _ := key.try(t, "POST", "/me/devices", m{"code": asked.Code, "admin_key": mcpTestKey}); rec.Code < 400 {
		t.Errorf("the management key says yes for nobody = %d", rec.Code)
	}

	seen := bob.json(t, "/me/devices/code/"+strings.ToLower(asked.Code))
	if seen["name"] != "MacBook" || seen["address"] != "127.0.0.1" {
		t.Errorf("the code shows %v", seen)
	}
	bob.no(t, 410, "code_over", "GET", "/me/devices/code/AAAA-AAAA", nil)
	bob.sure(t, "POST", "/me/devices", m{"code": asked.Code}) // asks for the password
	has(t, e.lastLine(t), `"person":"Bob"`, "computer connected: MacBook, from 127.0.0.1", `"route":"/admin/api/me/devices"`)
	ada.sureNo(t, 410, "code_over", "POST", "/me/devices", m{"code": asked.Code})

	made := mac.ok(t, "POST", "/connect/finish", m{"secret": asked.Secret})
	if made.Person.ID != bob.id || made.Person.Name != "Bob" || made.Token == "" {
		t.Fatalf("finish = %+v", made)
	}
	mac.no(t, 410, "code_over", "POST", "/connect/finish", m{"secret": asked.Secret})
	mac.token = made.Token
	got := mac.ok(t, "GET", "/keys", nil)
	if got.Person.Name != "Bob" || got.Keys == nil || len(got.Keys) != 0 {
		t.Errorf("a new computer gets %+v", got)
	}
	if list := bob.json(t, "/me/devices")["devices"].([]any); len(list) != 1 || list[0].(map[string]any)["last_seen"] == nil {
		t.Errorf("devices = %v", list)
	}
	if list := ada.json(t, "/me/devices")["devices"].([]any); len(list) != 0 {
		t.Errorf("Ada has %v", list)
	}

	// through the proxy the address of the config counts, not that of the request
	far := &computer{e: e, remote: proxyAddress}
	rec, out = far.try(t, "POST", "/connect", m{"name": "MacBook"}, "X-Forwarded-For", "192.0.2.7", "X-Forwarded-Proto", "https", "X-Forwarded-Host", "gateway.acme.test")
	if rec.Code != 200 || out.URL != remoteAddress+"/admin#device="+out.Code {
		t.Errorf("from another machine = %d %s", rec.Code, rec.Body)
	}
	far.no(t, 403, "no_https", "POST", "/connect", m{"name": "MacBook"})

	raw, err := os.ReadFile(e.audit)
	if err != nil {
		t.Fatal(err)
	}
	for what, text := range map[string]string{"code": asked.Code, "secret": asked.Secret, "token": made.Token} {
		if both := strings.ToLower(string(raw) + e.logs.String()); strings.Contains(both, strings.ToLower(text)) {
			t.Errorf("the %s is in the history or the log", what)
		}
	}
}

func TestConnectingIsLimited(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	mac := &computer{e: e}
	mac.no(t, 400, "invalid_name", "POST", "/connect", m{"name": " "})
	last := deviceAnswer{}
	for range 9 {
		last = mac.ok(t, "POST", "/connect", m{"name": "MacBook"})
	}
	rec, _ := mac.try(t, "POST", "/connect", m{"name": "MacBook"})
	wantCode(t, rec, 429, "slow_down")
	if rec.Header().Get("Retry-After") == "" {
		t.Error("no Retry-After")
	}
	from := []string{"X-Forwarded-For", "192.0.2.8", "X-Forwarded-Proto", "https", "X-Forwarded-Host", "gateway.acme.test"}
	if rec, _ = (&computer{e: e, remote: proxyAddress}).try(t, "POST", "/connect", m{"name": "MacBook"}, from...); rec.Code != 200 {
		t.Errorf("another address waits too = %d", rec.Code)
	}

	// wrong secrets are counted by themselves: who sends them from the address of
	// somebody else stops no code
	for i := range 10 {
		mac.no(t, 410, "code_over", "POST", "/connect/finish", m{"secret": fmt.Sprint("guess", i)})
	}
	mac.no(t, 429, "slow_down", "POST", "/connect/finish", m{"secret": "guess"})
	ada.ok(t, "GET", "/me/devices/code/"+last.Code, nil)

	// guessing ends for the person and the address, and then a right code does
	// not work either. One who waits with a real secret is not stopped by that
	for i := range 10 {
		ada.no(t, 410, "code_over", "GET", fmt.Sprintf("/me/devices/code/AAAA-AAA%c", 'A'+i), nil)
	}
	ada.no(t, 429, "slow_down", "GET", "/me/devices/code/"+last.Code, nil)
	ada.sureNo(t, 429, "slow_down", "POST", "/me/devices", m{"code": last.Code})
	if rec, _ = mac.try(t, "POST", "/connect/finish", m{"secret": last.Secret}); rec.Code != http.StatusAccepted {
		t.Errorf("a computer that waits = %d %s", rec.Code, rec.Body)
	}
}

func TestATokenOpensNothingElse(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	e.server.engine.GET("/v1/probe", AuthMiddleware(e.server.accessManager), func(c *gin.Context) { c.Status(http.StatusOK) })
	mac := e.connected(t, ada)
	mac.ok(t, "GET", "/keys", nil)
	open := map[string]bool{"GET /admin/api/entry": true, "POST /admin/api/session": true, "POST /admin/api/sign-in": true, "POST /admin/api/join": true, "POST /admin/api/join/finish": true}
	seen := 0
	for _, r := range e.server.engine.Routes() {
		if strings.HasPrefix(r.Path, "/v8/device") || strings.Contains(r.Path, "callback") || r.Method == http.MethodConnect || open[r.Method+" "+r.Path] {
			continue
		}
		if !strings.HasPrefix(r.Path, "/v0/management") && !strings.HasPrefix(r.Path, "/v8/management") && !strings.HasPrefix(r.Path, "/mcp") && !strings.HasPrefix(r.Path, "/admin/api") && r.Path != "/v1/probe" {
			continue
		}
		seen++
		req := httptest.NewRequest(r.Method, localAddress+concrete(r.Path), nil)
		req.RemoteAddr = "127.0.0.1:1"
		for _, name := range []string{"X-Management-Key", "X-Ay-Admin-Token", "X-Api-Key", "X-Goog-Api-Key"} {
			req.Header.Set(name, mac.token)
		}
		req.Header.Set("Authorization", "Bearer "+mac.token)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(&http.Cookie{Name: ada.cookie.Name, Value: mac.token})
		rec := httptest.NewRecorder()
		if e.server.engine.ServeHTTP(rec, req); rec.Code != 401 && rec.Code != 403 {
			t.Errorf("a computer opens %s %s: %d", r.Method, r.Path, rec.Code)
		}
	}
	if seen < 150 {
		t.Errorf("only %d routes", seen)
	}
	// and nothing else is the token of a computer
	for name, token := range map[string]string{"nothing": "", "management key": mcpTestKey, "client key": acmeKey, "session": ada.cookie.Value, "page": ada.token} {
		other := &computer{e: e, token: token}
		for _, path := range []string{"GET /keys", "POST /keys/done"} {
			method, path, _ := strings.Cut(path, " ")
			if rec, _ := other.try(t, method, path, m{}, "Cookie", ada.cookie.String(), "X-Ay-Admin-Token", ada.token); rec.Code != 401 {
				t.Errorf("the %s opens %s: %d", name, path, rec.Code)
			}
		}
	}
	if rec, _ := mac.try(t, "GET", "/keys", nil, "Origin", "https://evil.example.com"); rec.Code == 200 && rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Error("another website can read the keys")
	}
}

func TestAComputerKeepsUpWithTheKeys(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "viewer", nil)
	mac := e.connected(t, bob)
	is(t, mac.keys(t), "")
	mac.done(t)

	// a new key for Bob is there at the next look
	made := e.must(t, 201, "POST", v8c, fmt.Sprintf(`{"name":"bot","accounts":["one.json","two.json"],"users":[%q]}`, bob.id))
	has(t, e.lastLine(t), `"target":"bot"`, "users added: Bob")
	is(t, bob.waiting(t), "bot new")
	rec, got := mac.try(t, "GET", "/keys", nil)
	if len(got.Keys) != 1 || got.Keys[0].Key != made["key"] || got.Keys[0].Provider != "claude" || got.Keys[0].Accounts != 2 || got.Keys[0].Paused || got.Keys[0].Ends != nil {
		t.Fatalf("keys = %+v", got.Keys)
	}
	is(t, bob.waiting(t), "bot new") // looking is not having
	tag := rec.Header().Get("ETag")
	if tag != `"`+got.Revision+`"` {
		t.Errorf("ETag %s, revision %s", tag, got.Revision)
	}
	for _, had := range []string{tag, "W/" + tag, `"other", ` + tag} {
		if rec, _ = mac.try(t, "GET", "/keys", nil, "If-None-Match", had); rec.Code != 304 || rec.Body.Len() != 0 || rec.Header().Get("ETag") != tag {
			t.Errorf("with %s = %d %s", had, rec.Code, rec.Body)
		}
	}
	mac.ok(t, "POST", "/keys/done", m{"revision": got.Revision})
	is(t, bob.waiting(t), "")

	// a renewal keeps the users, and an overlap gives the new key
	before := got.Revision
	made = e.must(t, 200, "POST", v8c+"/bot/key", `{"overlap_minutes":60}`)
	is(t, bob.waiting(t), "bot renewed")
	mac.no(t, 409, "revision_over", "POST", "/keys/done", m{"revision": before})
	is(t, bob.waiting(t), "bot renewed")
	if rec, got = mac.try(t, "GET", "/keys", nil, "If-None-Match", tag); rec.Code != 200 || got.Keys[0].Key != made["key"] || got.Keys[0].Ends != nil {
		t.Errorf("after the renewal = %d %+v", rec.Code, got.Keys)
	}
	mac.done(t)
	e.must(t, 200, "DELETE", v8c+"/bot/overlap", "")
	is(t, bob.waiting(t), "")

	// paused and expired keys stay in the list and say so
	e.must(t, 200, "PATCH", v8c+"/bot/rules", `{"paused":true}`)
	is(t, bob.waiting(t), "bot changed")
	if got = mac.ok(t, "GET", "/keys", nil); !got.Keys[0].Paused {
		t.Error("a pause is not shown")
	}
	mac.done(t)
	// so do all of them while every key is paused
	e.must(t, 200, "PATCH", v8c+"/bot/rules", `{"paused":false}`)
	mac.done(t)
	is(t, bob.waiting(t), "")
	e.must(t, 200, "PUT", "/v8/management/access/pause", "")
	is(t, bob.waiting(t), "bot changed")
	if got = mac.ok(t, "GET", "/keys", nil); !got.Keys[0].Paused {
		t.Error("the pause of all keys is not shown")
	}
	e.must(t, 200, "DELETE", "/v8/management/access/pause", "")
	is(t, bob.waiting(t), "")
	end := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	e.must(t, 200, "PATCH", v8c+"/bot/rules", `{"paused":false,"expires_at":"`+end.Format(time.RFC3339)+`"}`)
	if got = mac.ok(t, "GET", "/keys", nil); got.Keys[0].Paused || got.Keys[0].Ends == nil || !got.Keys[0].Ends.Equal(end) {
		t.Errorf("with an end = %+v", got.Keys)
	}
	mac.done(t)

	// revoked is gone, and the next key with this name is not Bob's
	e.must(t, 200, "DELETE", v8c+"/bot", "")
	is(t, bob.waiting(t), "bot gone")
	is(t, mac.keys(t), "")
	e.must(t, 201, "POST", v8c, `{"name":"bot","accounts":["one.json"]}`)
	is(t, mac.keys(t), "")
	mac.done(t)
	is(t, bob.waiting(t), "")

	// a restart changes nothing
	e.users(t, "bot", bob)
	e.restart()
	is(t, mac.keys(t), "bot")
	// existing keys have nobody, and somebody taken off gets nothing
	e.users(t, "bot")
	has(t, e.lastLine(t), "users taken away: Bob")
	is(t, mac.keys(t), "")

	// nothing of this is in the history or the log
	raw, err := os.ReadFile(e.audit)
	if err != nil {
		t.Fatal(err)
	}
	people, err := os.ReadFile(e.people)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{made["key"].(string), mac.token} {
		if strings.Contains(string(raw)+string(people)+e.logs.String(), secret) {
			t.Error("a key or token is in the history, the log or the file")
		}
	}
}

// an answer without a key takes its command away, so the list never comes from
// a file the gateway has not taken, wherever that was cut off
func TestAComputerIsNotToldNothingByMistake(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	mac := e.connected(t, ada)
	e.users(t, "acme", ada)
	is(t, mac.keys(t), "acme")
	first := mac.ok(t, "GET", "/keys", nil)
	mac.done(t)
	good := e.file(t)
	with := func(what, text string) {
		t.Helper()
		if err := os.WriteFile(e.path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := mac.ok(t, "GET", "/keys", nil); got.Revision != first.Revision || len(got.Keys) != 1 || got.Keys[0].Key != acmeKey {
			t.Fatalf("%s: %+v", what, got.Keys)
		}
	}
	for i := range good {
		with(fmt.Sprintf("cut after %d bytes", i), good[:i])
	}
	for what, text := range map[string]string{
		"nothing in it": "{}\n", "a comment": "# x\n", "not YAML": "access: [\n",
		"a wrong setting and no pins": strings.Replace(good[:strings.Index(good, "      pins:")], "port: 8317", "port: nonsense", 1),
		"the pins one level off":      strings.Replace(good, "      pins:\n", "    pins:\n", 1),
		"another name, not taken yet": strings.Replace(good, "        acme:\n", "        other:\n", 1),
	} {
		with(what, text)
	}
	if err := os.Remove(e.path); err != nil {
		t.Fatal(err)
	}
	if got := mac.ok(t, "GET", "/keys", nil); got.Revision != first.Revision {
		t.Errorf("without a file: %+v", got.Keys)
	}
	is(t, ada.waiting(t), "")
	with("the file from before", good)

	people, err := os.ReadFile(e.people)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(e.people, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	e.restart()
	mac.no(t, 503, "people_damaged", "GET", "/keys", nil)
	if err = os.WriteFile(e.people, people, 0o600); err != nil {
		t.Fatal(err)
	}
	e.restart()
	is(t, mac.keys(t), "acme")
}

func TestComputersEndWithTheirPerson(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "viewer", nil)
	e.users(t, "acme", ada, bob)
	mac := e.connected(t, bob)
	is(t, mac.keys(t), "acme")

	// Ada sees it, and which key Bob has through it
	person := ada.json(t, "/people/"+bob.id)
	if keys := person["client_keys"].([]any); len(keys) != 1 || keys[0].(map[string]any)["consumer"] != "acme" {
		t.Errorf("client_keys = %v", person["client_keys"])
	}
	id := person["devices"].([]any)[0].(map[string]any)["id"].(string)
	// who sees people and no keys sees the computers, and not what waits
	role := ada.sure(t, "POST", "/roles", m{"name": "People", "rights": m{"people": []string{"see"}}}).ID
	carol := e.member(t, ada, "Carol", role, nil)
	mac.done(t)
	e.must(t, 200, "PATCH", v8c+"/acme/rules", `{"paused":true,"force":true}`)
	for by, want := range map[*user]string{ada: `"waiting":[{"key":"acme","change":"changed"}]`, carol: `"waiting":null`} {
		rec, _ := by.try(t, "GET", "/people", nil)
		has(t, rec.Body.String(), `"devices":[]`, want)
	}
	// somebody else's cannot be taken away as one's own
	ada.no(t, 404, "not_found", "POST", "/me/devices/"+id+"/end", nil)
	bob.no(t, 403, "no_right", "POST", "/people/"+ada.id+"/devices/"+id+"/end", nil)
	is(t, mac.keys(t), "acme")
	ada.sure(t, "POST", "/people/"+bob.id+"/devices/"+id+"/end", m{})
	has(t, e.lastLine(t), `"person":"Ada"`, `"target":"Bob"`, "computer taken away: MacBook")
	mac.no(t, 401, "signed_out", "GET", "/keys", nil)
	mac.no(t, 401, "signed_out", "POST", "/keys/done", m{"revision": "x"})

	mac = e.connected(t, bob)
	id = bob.json(t, "/me/devices")["devices"].([]any)[0].(map[string]any)["id"].(string)
	bob.ok(t, "POST", "/me/devices/"+id+"/end", nil)
	has(t, e.lastLine(t), `"person":"Bob"`, "computer taken away: MacBook")
	mac.no(t, 401, "signed_out", "GET", "/keys", nil)

	mac = e.connected(t, bob)
	ada.sure(t, "PATCH", "/people/"+bob.id, m{"off": true})
	mac.no(t, 401, "signed_out", "GET", "/keys", nil)
	if status, out, _ := e.do(t, "POST", "/v8/management/devices", `{"name":"MacBook","person":"`+bob.id+`"}`); status != 400 || out["error"] != "unknown_person" {
		t.Errorf("a computer for someone who is off = %d %v", status, out)
	}
	ada.sure(t, "PATCH", "/people/"+bob.id, m{"off": false})
	mac.no(t, 401, "signed_out", "GET", "/keys", nil)
	mac = e.connected(t, bob)
	is(t, mac.keys(t), "acme")
	ada.sure(t, "POST", "/people/"+bob.id+"/remove", m{"confirm_name": "Bob"})
	mac.no(t, 401, "signed_out", "GET", "/keys", nil)
	if text := e.mustText(t, "GET", v8c); strings.Contains(text, "Bob") || !strings.Contains(text, "Ada") {
		t.Errorf("users after Bob is gone: %s", text)
	}
}

func (e *peopleEnv) mustText(t *testing.T, method, path string) string {
	t.Helper()
	status, _, raw := e.do(t, method, path, "")
	if status != 200 {
		t.Fatalf("%s %s = %d %s", method, path, status, raw)
	}
	return raw
}

func TestDevicesGoWithTheBackOffice(t *testing.T) {
	for _, setting := range []string{"\n  admin-page: off", "\n  admin-page: \"off\""} {
		e := newPeopleEnv(t, setting)
		for _, path := range []string{"POST /connect", "POST /connect/finish", "GET /keys", "POST /keys/done"} {
			method, path, _ := strings.Cut(path, " ")
			if rec, _ := (&computer{e: e, token: "aypc_x"}).try(t, method, path, m{"name": "MacBook"}); rec.Code != 404 {
				t.Errorf("%s with the back office off = %d", path, rec.Code)
			}
		}
	}
	// open on this machine only, as the page is
	e := newPeopleEnv(t, "")
	ada := e.owner(t)
	mac := e.connected(t, ada)
	mac.ok(t, "GET", "/keys", nil)
	mac.remote = "192.0.2.7:1234"
	mac.no(t, 403, "not_allowed", "GET", "/keys", nil)
	mac.no(t, 403, "not_allowed", "POST", "/connect", m{"name": "MacBook"})
}

func TestTheManagementKeyConnectsAComputer(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	refused := func(status int, code, body string) {
		t.Helper()
		if got, out, raw := e.do(t, "POST", "/v8/management/devices", body); got != status || out["error"] != code {
			t.Errorf("%s = %d %s, want %d %s", body, got, raw, status, code)
		}
	}
	refused(409, "choose_person", `{"name":"MacBook"}`)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "viewer", nil)
	out := e.must(t, 200, "POST", "/v8/management/devices", `{"name":"MacBook"}`)
	if who := out["person"].(map[string]any); who["id"] != ada.id || who["name"] != "Ada" || len(out) != 2 {
		t.Errorf("connected for %v", out)
	}
	has(t, e.lastLine(t), `"target":"Ada"`, "computer connected: MacBook")
	if strings.Contains(e.lastLine(t)+e.logs.String(), out["token"].(string)) {
		t.Error("the token is in the history or the log")
	}
	e.connected(t, bob)
	refused(400, "invalid_name", `{"name":""}`)
	refused(400, "unknown_person", `{"name":"MacBook","person":"nobody"}`)
	refused(400, "invalid_body", `{"name":`)
	for range 9 {
		e.connected(t, bob)
	}
	refused(409, "too_many", `{"name":"MacBook","person":"`+bob.id+`"}`)
	e.member(t, ada, "Carol", "owner", nil)
	refused(409, "choose_person", `{"name":"MacBook"}`)
	if got, _, _ := e.do(t, "PATCH", v8c+"/acme/users", `{"add":["me"]}`); got != 409 {
		t.Errorf("me without one owner = %d", got)
	}
}

func TestWhoChoosesTheUsers(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "key-manager", []string{"two.json"})
	viewer := e.member(t, ada, "Carol", "viewer", nil)
	role := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see", "change"}}}).ID
	dan := e.member(t, ada, "Dan", role, nil)
	usersOf := func(u *user, name string) string {
		t.Helper()
		for _, one := range u.json(t, "/consumers")["consumers"].([]any) {
			one := one.(map[string]any)
			if one["name"] != name {
				continue
			}
			names := []string{}
			for _, who := range one["users"].([]any) {
				names = append(names, who.(map[string]any)["name"].(string))
			}
			if n, there := one["other_users"]; there {
				names = append(names, fmt.Sprint("+", n))
			}
			return strings.Join(names, " ")
		}
		return "no such key"
	}
	is(t, usersOf(ada, "acme"), "")

	// adding asks each time, taking away does not, and neither does the same list
	ada.ok(t, "POST", "/consumers", m{"name": "bot", "accounts": []string{"two.json"}, "users": []string{"me"}})
	is(t, usersOf(ada, "bot"), "Ada")
	line := e.lastLine(t)
	ada.ok(t, "PATCH", "/consumers/bot/users", m{"add": []string{"me"}, "remove": []string{bob.id, "nobody"}})
	ada.ok(t, "PATCH", "/consumers/bot/users", m{})
	is(t, e.lastLine(t), line)
	ada.sure(t, "PATCH", "/consumers/bot/users", m{"add": []string{ada.id, bob.id, viewer.id, bob.id}})
	has(t, e.lastLine(t), `"person":"Ada"`, `"target":"bot"`, "users added: Bob, Carol")
	ada.ok(t, "PATCH", "/consumers/bot/users", m{"remove": []string{"me", viewer.id}})
	has(t, e.lastLine(t), "users taken away: Ada, Carol")
	ada.sure(t, "PATCH", "/consumers/bot/users", m{"add": []string{"me"}, "remove": []string{viewer.id}})
	is(t, usersOf(ada, "bot"), "Bob Ada")
	ada.sureNo(t, 400, "unknown_person", "PATCH", "/consumers/bot/users", m{"add": []string{"nobody"}})
	ada.no(t, 400, "invalid_body", "PATCH", "/consumers/bot/users", m{"users": []string{}})
	ada.no(t, 400, "invalid_body", "PATCH", "/consumers/bot/users", m{"add": []string{"me"}, "remove": []string{ada.id}})
	ada.sureNo(t, 404, "not_found", "PATCH", "/consumers/nothing/users", m{"add": []string{"me"}})

	// who sees no people sees and changes only themselves
	is(t, usersOf(bob, "bot"), "Bob +1")
	is(t, usersOf(dan, "bot"), "+2")
	dan.no(t, 403, "no_right", "PATCH", "/consumers/bot/users", m{"remove": []string{bob.id}})
	dan.no(t, 403, "no_right", "PATCH", "/consumers/bot/users", m{"add": []string{"me", bob.id}})
	dan.sure(t, "PATCH", "/consumers/bot/users", m{"add": []string{"me"}})
	is(t, usersOf(ada, "bot"), "Bob Ada Dan")
	dan.ok(t, "PATCH", "/consumers/bot/users", m{"remove": []string{"me"}})
	is(t, usersOf(ada, "bot"), "Bob Ada")

	// seeing keys is not enough, and a limit to accounts holds both ways
	viewer.no(t, 403, "no_right", "PATCH", "/consumers/bot/users", m{"add": []string{"me"}})
	before, _ := os.ReadFile(e.people)
	bob.confirm(t, "PATCH /consumers/acme/users")
	if rec, _ := bob.try(t, "PATCH", "/consumers/acme/users", m{"add": []string{"me"}}); rec.Code < 400 || rec.Code > 499 {
		t.Errorf("a key outside the accounts of Bob = %d", rec.Code)
	}
	ada.sureNo(t, 409, "outside_accounts", "PATCH", "/consumers/acme/users", m{"add": []string{bob.id}})
	is(t, usersOf(ada, "acme"), "")
	if !strings.Contains(string(before), `"key_users"`) {
		t.Error("the users are not in the file of people")
	}

	// a key that grows past the accounts of Bob is no longer handed to him
	mac := e.connected(t, bob)
	is(t, mac.keys(t), "bot")
	ada.ok(t, "PUT", "/consumers/bot/accounts", m{"accounts": []string{"one.json", "two.json"}})
	is(t, mac.keys(t), "")
	ada.ok(t, "PUT", "/consumers/bot/accounts", m{"accounts": []string{"two.json"}})
	is(t, mac.keys(t), "bot")

	// only owners give away a key that sees everybody's usage
	e.must(t, 200, "PUT", v8c+"/bot/usage-access", `{"access":"all"}`)
	dan.sureNo(t, 409, "sees_all_usage", "PATCH", "/consumers/bot/users", m{"add": []string{"me"}})
	ada.sure(t, "PATCH", "/consumers/bot/users", m{"add": []string{"me", bob.id, viewer.id}})
}

// a key is made with its users or not at all
func TestAKeyIsMadeWithItsUsersOrNotAtAll(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	role := ada.sure(t, "POST", "/roles", m{"name": "Keys", "rights": m{"keys": []string{"see", "change"}, "accounts": []string{"see"}}}).ID
	dan := e.member(t, ada, "Dan", role, nil)
	config, people := e.file(t), func() string {
		raw, _ := os.ReadFile(e.people)
		return regexp.MustCompile(`"key_users":\s*\[[^\]]*`).FindString(string(raw))
	}
	for name, one := range map[string]struct {
		by     *user
		body   m
		status int
		code   string
	}{
		"a name in use":     {dan, m{"name": "acme", "users": []string{"me"}}, 409, "name_in_use"},
		"an unknown person": {ada, m{"name": "bot", "users": []string{"me", "nobody"}}, 400, "unknown_person"},
		"somebody else":     {dan, m{"name": "bot", "users": []string{ada.id}}, 403, "no_right"},
	} {
		one.body["accounts"] = []string{"one.json"}
		one.by.no(t, one.status, one.code, "POST", "/consumers", one.body)
		if e.file(t) != config || people() != "" {
			t.Errorf("%s leaves something", name)
		}
	}
	e.member(t, ada, "Carol", "owner", nil)
	if status, out, raw := e.do(t, "POST", v8c, `{"name":"bot","accounts":["one.json"],"users":["me"]}`); status != 409 || out["error"] != "choose_person" || e.file(t) != config {
		t.Errorf("me without one owner = %d %s", status, raw)
	}
	dan.ok(t, "POST", "/consumers", m{"name": "bot", "accounts": []string{"one.json"}, "users": []string{"me"}})
	is(t, e.connected(t, dan).keys(t), "bot")
}

func TestMCPSetsUsers(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	session := e.client(t)
	for _, one := range []struct {
		tool  string
		args  m
		isErr bool
	}{
		{"consumer_create", m{"name": "bot", "accounts": []string{"one.json"}, "users": []string{"me"}}, false},
		{"consumer_change_users", m{"name": "acme", "add": []string{ada.id}}, false},
		{"consumer_change_users", m{"name": "bot", "remove": []string{"me"}}, false},
		{"consumer_change_users", m{"name": "acme", "add": []string{"nobody"}}, true},
		{"management_request", m{"method": "POST", "path": "/v8/management/devices", "body": m{"name": "MacBook"}}, true},
		{"management_request", m{"method": "POST", "path": "/v8/management/devices/", "body": m{"name": "MacBook"}}, true},
	} {
		if out, isErr := callTool(t, session, one.tool, one.args); isErr != one.isErr {
			t.Errorf("%s %v: error=%v %s", one.tool, one.args, isErr, out)
		}
	}
	is(t, e.connected(t, ada).keys(t), "acme")
	if out, _ := callTool(t, session, "consumers_list", nil); !strings.Contains(out, `"Ada"`) {
		t.Errorf("no users in %s", out)
	}
}

// a page that was opened earlier gives nobody a key back and takes nobody else
// away
func TestAnOldPageGivesNobodyAKeyBack(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	bob := e.member(t, ada, "Bob", "viewer", nil)
	carol := e.member(t, ada, "Carol", "viewer", nil)
	dan := e.member(t, ada, "Dan", "owner", nil)
	e.users(t, "acme", bob)
	macs := map[*user]*computer{bob: e.connected(t, bob), carol: e.connected(t, carol)}
	// Ada and Dan look at the same page, with Bob in the list
	ada.ok(t, "PATCH", "/consumers/acme/users", m{"remove": []string{bob.id}})
	dan.sure(t, "PATCH", "/consumers/acme/users", m{"add": []string{carol.id}})
	is(t, macs[bob].keys(t), "")
	ada.ok(t, "PATCH", "/consumers/acme/users", m{"remove": []string{bob.id}})
	is(t, macs[carol].keys(t), "acme")
	for _, path := range []string{"/admin/api/consumers/:name/users", v8c + "/:name/users"} {
		for _, r := range e.server.engine.Routes() {
			if r.Path == path && r.Method != "PATCH" {
				t.Errorf("%s takes %s", path, r.Method)
			}
		}
	}
}

// watched asks for the keys of a computer all the time while something changes.
// Every answer has to have as many keys as the first one.
func (d *computer) watched(t *testing.T, change func()) {
	t.Helper()
	want := d.keys(t)
	stop, done := make(chan struct{}), make(chan struct{})
	asked := 0
	go func() {
		defer close(done)
		for {
			select {
			case <-stop:
				return
			case <-time.After(time.Millisecond):
			}
			rec, out := d.try(t, "GET", "/keys", nil)
			names := []string{}
			for _, one := range out.Keys {
				names = append(names, one.Name)
			}
			if asked++; rec.Code != 200 || strings.Join(names, " ") != want {
				t.Errorf("in between = %d %q %s, want %q", rec.Code, names, out.Error, want)
				return
			}
		}
	}()
	change()
	time.Sleep(20 * time.Millisecond)
	close(stop)
	<-done
	if asked == 0 {
		t.Error("nobody asked")
	}
	is(t, d.keys(t), want)
}

// a person limited to accounts keeps the keys of them while they get another id
func TestAChangeOfAnAccountTakesNoKeyAway(t *testing.T) {
	r := rankedEnv(t)
	e := peopleOn(t, r.consumersEnv)
	ada := e.owner(t)
	id := func(key string) string { return configAccounts(t, e.host.current())[key].ID }
	first := id("up-acme-router")
	e.must(t, http.StatusCreated, "POST", v8c, fmt.Sprintf(`{"name":"direct","accounts":[%q]}`, first))
	bob := e.member(t, ada, "Bob", "key-manager", []string{first})
	e.users(t, "direct", bob)
	mac := e.connected(t, bob)
	is(t, mac.keys(t), "direct")
	// a plugin that takes a while, as the real ones do
	e.host.slow(30 * time.Millisecond)
	for _, one := range []struct {
		what, path, key string
		body            m
	}{
		{"name", "/providers/change", "up-acme-router", m{"name": "router", "new_name": "acme two"}},
		{"address", "/providers/change", "up-acme-router", m{"name": "acme two", "base_url": "https://two.acme.test/v1", "current_key": "up-acme-router"}},
		{"key", "/providers/replace", "up-acme-next-0123456789", m{"key": 0, "fingerprint": consumers.Short(consumers.Sum("up-acme-router")), "new_key": "up-acme-next-0123456789", "save_anyway": true}},
	} {
		one.body["provider"], one.body["group"] = "openai-compatibility", 0
		ada.confirm(t, "POST "+one.path)
		mac.watched(t, func() { ada.ok(t, "POST", one.path, one.body) })
		now := id(one.key)
		if now == first {
			t.Errorf("a new %s changes no id", one.what)
		}
		first = now
	}
}

// what changes a key or its settings never takes it out of the list
func TestNoChangeOfAKeyTakesItAway(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	mac := e.connected(t, ada)
	e.must(t, 201, "POST", v8c, `{"name":"lead","accounts":["one.json"],"users":["me"]}`)
	e.must(t, 201, "POST", v8c, `{"name":"bot","accounts":["one.json","two.json"],"users":["me"]}`)
	e.must(t, 201, "POST", "/v8/management/key-templates", `{"name":"plain","accounts":["two.json"]}`)
	is(t, mac.keys(t), "bot lead")
	e.host.slow(5 * time.Millisecond)
	mac.watched(t, func() {
		for _, op := range [][3]string{
			{"PUT", "/bot/note", `{"note":"hello"}`},
			{"PUT", "/bot/accounts", `{"same_as":"lead"}`},
			{"PUT", "/lead/accounts", `{"accounts":["two.json"]}`},
			{"PUT", "/bot/accounts", `{"accounts":["client-1.json"]}`},
			{"POST", "/bot/undo", ``},
			{"POST", "/bot/key", `{"overlap_minutes":60}`},
			{"PATCH", "/bot/rules", `{"paused":true}`},
			{"DELETE", "/bot/overlap", ``},
			{"PATCH", "/bot/rules", `{"paused":false}`},
			{"POST", "/bot/key", ``},
			{"PUT", "/bot/template", `{"template":"plain"}`},
			{"POST", "/bot/key", ``},
			{"DELETE", "/bot/template", ``},
		} {
			e.must(t, 200, op[0], v8c+op[1], op[2])
		}
		// a save of the whole config answers before the gateway runs on it
		e.must(t, 200, "PUT", "/v8/management/config.yaml", strings.Replace(e.file(t), "# kept comment", "# another comment", 1))
	})
	// a new key that the plugin refuses goes back to the one before
	e.host.set(func(f *fakeScopeHost) { f.refuse = true })
	if status, _, raw := e.do(t, "POST", v8c+"/lead/key", ""); status != 502 {
		t.Errorf("a refused key = %d %s", status, raw)
	}
	e.host.set(func(f *fakeScopeHost) { f.refuse = false })
	is(t, mac.keys(t), "bot lead")
	e.restart()
	is(t, mac.keys(t), "bot lead")
}

// a config the gateway saved and does not run on is no list of keys
func TestComputersWaitForTheRunningConfig(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	mac := e.connected(t, ada)
	e.users(t, "acme", ada)
	running := e.host.current()

	// account-scope refused it
	e.host.set(func(f *fakeScopeHost) { f.degraded = true })
	mac.no(t, 500, "read_failed", "GET", "/keys", nil)
	e.host.set(func(f *fakeScopeHost) { f.degraded = false })
	is(t, mac.keys(t), "acme")

	// another one is saved, and the plugins are empty while the gateway stops
	e.host.apply(&config.Config{})
	got := make(chan string, 1)
	go func() {
		rec, out := mac.try(t, "GET", "/keys", nil)
		got <- fmt.Sprint(rec.Code, " ", len(out.Keys))
	}()
	select {
	case answer := <-got:
		t.Fatalf("answered from an empty config: %s", answer)
	case <-time.After(60 * time.Millisecond):
	}
	e.host.apply(running)
	is(t, <-got, "200 1")
}

// after a start the accounts load first. Without them every key looks changed
func TestComputersWaitForTheAccounts(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	mac := e.connected(t, e.owner(t))
	ready := make(chan struct{})
	e.server.HoldModelRequests(ready)
	(&computer{e: e, token: "aypc_x"}).no(t, 401, "signed_out", "GET", "/keys", nil)
	got := make(chan int, 1)
	go func() {
		rec, _ := mac.try(t, "GET", "/keys", nil)
		got <- rec.Code
	}()
	select {
	case status := <-got:
		t.Fatalf("not held: %d", status)
	case <-time.After(50 * time.Millisecond):
	}
	close(ready)
	if status := <-got; status != 200 {
		t.Errorf("= %d", status)
	}
}
