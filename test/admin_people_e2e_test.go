// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

//go:build e2e

package test

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MoeForge/moego/json"
)

// visitor is a browser in front of a gateway process.
type visitor struct {
	e        *consumerE2E
	password string
	headers  map[string]string
	cookie   *http.Cookie
	token    string
}

func (v *visitor) call(method, path string, body map[string]any) (int, map[string]any) {
	v.e.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		v.e.t.Fatal(err)
	}
	req, err := http.NewRequest(method, v.e.base+"/admin/api"+path, strings.NewReader(string(raw)))
	if err != nil {
		v.e.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Ay-Admin-Token", v.token)
	for name, value := range v.headers {
		req.Header.Set(name, value)
	}
	if v.cookie != nil {
		req.AddCookie(v.cookie)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		v.e.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ = io.ReadAll(resp.Body)
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	if token, ok := out["token"].(string); ok && len(resp.Cookies()) == 1 {
		v.cookie, v.token = resp.Cookies()[0], token
	}
	return resp.StatusCode, out
}

func (v *visitor) must(method, path string, body map[string]any) map[string]any {
	v.e.t.Helper()
	status, out := v.call(method, path, body)
	if status >= 300 {
		v.e.t.Fatalf("%s %s = %d %v\n%s", method, path, status, out, v.e.log())
	}
	return out
}

func (v *visitor) sure(method, path string, body map[string]any) map[string]any {
	v.e.t.Helper()
	v.must("POST", "/confirm", map[string]any{"action": method + " " + path, "password": v.password})
	return v.must(method, path, body)
}

func (v *visitor) join(made map[string]any) {
	v.e.t.Helper()
	_, link, _ := strings.Cut(made["link"].(string), "#join=")
	v.must("POST", "/join/finish", map[string]any{"link": link, "password": v.password})
}

func TestAdminPeopleE2E(t *testing.T) {
	e, ids := newConsumerE2E(t)
	ada := &visitor{e: e, password: "the password of Ada"}
	phone := &visitor{e: e, password: ada.password,
		headers: map[string]string{"X-Forwarded-For": "192.0.2.7", "X-Forwarded-Proto": "https"}}

	ada.must("POST", "/session", map[string]any{"key": e2eAdminKey})
	ada.must("POST", "/people/first", map[string]any{"name": "Ada", "password": ada.password, "admin_key": e2eAdminKey})
	if status, out := phone.call("GET", "/entry", nil); status != 403 || out["error"] != "not_allowed" {
		t.Fatalf("the phone before the setting: %d %v", status, out)
	}

	// a key manager, with the real plugin deciding what the key reaches
	var clientA []string
	_ = json.Unmarshal([]byte(ids("client-a")), &clientA)
	bob := &visitor{e: e, password: "the password of Bob"}
	bob.join(ada.sure("POST", "/invites", map[string]any{"name": "Bob", "role": "key-manager", "accounts": clientA}))
	made := bob.must("POST", "/consumers", map[string]any{"name": "bot", "accounts": clientA})
	if codes, hits := e.chat(made["key"].(string), 4); codes[200] != 4 || !only(hits, "client-a", 4) {
		t.Errorf("Bob's key: %v %v", codes, hits)
	}
	if status, _ := bob.call("GET", "/accounts", nil); status != 403 {
		t.Errorf("Bob sees the accounts: %d", status)
	}

	// the settings for other devices need a restart for the proxy
	e.stop()
	path := filepath.Join(e.scratch, "config.yaml")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	// the gateway has written its config in its own style by now
	text := strings.Replace(string(raw), "\nmanagement:\n", "\nmanagement:\n  admin-page: remote\n  people: {address: \"https://gateway.acme.test\"}\n", 1)
	text = strings.Replace(text, "\nserver:\n", "\nserver:\n  trusted-proxies: [127.0.0.1]\n", 1)
	if !strings.Contains(text, "trusted-proxies: [127.0.0.1]") || !strings.Contains(text, "admin-page: remote") {
		t.Fatalf("the config looks different:\n%s", raw)
	}
	if err = os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	e.start()
	ada.must("GET", "/people", nil) // the session outlived the process
	phone.must("POST", "/sign-in", map[string]any{"name": "Ada", "password": phone.password})
	phone.must("GET", "/usage", nil)
	carol := &visitor{e: e, password: "the password of Carol", headers: phone.headers}
	carol.join(ada.sure("POST", "/invites", map[string]any{"name": "Carol", "role": "viewer", "accounts": nil, "origin": "https://gateway.acme.test"}))
	carol.must("GET", "/usage", nil)

	// wrong passwords shut out the address they come from, behind the proxy too
	thief := &visitor{e: e, headers: map[string]string{"X-Forwarded-For": "192.0.2.66", "X-Forwarded-Proto": "https"}}
	wrong := map[string]any{"name": "Ada", "password": "not the password"}
	for range 5 {
		if status, out := thief.call("POST", "/sign-in", wrong); status != 403 || out["error"] != "wrong_password" {
			t.Fatalf("a wrong password: %d %v", status, out)
		}
	}
	thief.headers["X-Forwarded-For"] = "203.0.113.9, 192.0.2.66"
	if status, out := thief.call("POST", "/sign-in", wrong); status != 429 || out["error"] != "locked" {
		t.Errorf("after 5 wrong passwords: %d %v", status, out)
	}
	phone.must("POST", "/sign-in", map[string]any{"name": "Ada", "password": phone.password})
	if status, out := phone.call("POST", "/session", map[string]any{"key": e2eAdminKey}); status != 403 {
		t.Errorf("the admin key works from elsewhere: %d %v", status, out)
	}
	e.admin(200, "GET", "/consumers", "")

	// a damaged file lets nobody in, and the key still works
	found, err := filepath.Glob(filepath.Join(e.scratch, "*", "admin-people.db"))
	if more, _ := filepath.Glob(filepath.Join(e.scratch, "admin-people.db")); err == nil {
		found = append(found, more...)
	}
	if len(found) != 1 {
		t.Fatalf("files with people: %v", found)
	}
	if info, errStat := os.Stat(found[0]); errStat != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v %v", info, errStat)
	}
	e.stop()
	if err = os.WriteFile(found[0], []byte(`{"version":1`), 0o600); err != nil {
		t.Fatal(err)
	}
	e.start()
	for _, v := range []*visitor{ada, phone, bob} {
		if status, out := v.call("GET", "/me", nil); status != 401 && status != 403 {
			t.Errorf("a session works with a damaged file: %d %v", status, out)
		}
	}
	if status, out := phone.call("GET", "/entry", nil); out["error"] != "people_damaged" {
		t.Errorf("entry = %d %v", status, out)
	}
	e.admin(200, "GET", "/consumers", "")
	ada.must("POST", "/session", map[string]any{"key": e2eAdminKey})
	ada.must("POST", "/people/start-over", map[string]any{"admin_key": e2eAdminKey})
	if got := fmt.Sprint(ada.must("GET", "/people", nil)["state"]); got != "empty" {
		t.Errorf("state = %s", got)
	}
}
