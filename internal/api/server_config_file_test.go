// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"bytes"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/usagecmd"
)

const configFilePath = "/v8/management/config-file"

// breakFile is an edit by hand that the gateway can't load, so it goes on with
// what it has.
func (e *consumersEnv) breakFile(t *testing.T, old, replacement string) string {
	t.Helper()
	doc := e.file(t)
	if !strings.Contains(doc, old) {
		t.Fatalf("no %q in\n%s", old, doc)
	}
	doc = strings.Replace(doc, old, replacement, 1)
	if err := os.WriteFile(e.path, []byte(doc), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := config.LoadConfig(e.path); err == nil {
		t.Fatal("the file is not broken")
	}
	return doc
}

const (
	goodKey = "    - \"loose-planted-key-888999000111\"\n"
	typoKey = "    - \"loose-planted-key-888999000111\n"
)

func TestPuttingBackTheRunningSettings(t *testing.T) {
	for name, tc := range map[string]struct {
		edit func(e *consumersEnv) string
		want []string // in the refusal of another action
	}{
		"a quote is missing": {func(e *consumersEnv) string { return e.breakFile(t, goodKey, typoKey) }, []string{`"line":`}},
		"a wrong value": {func(e *consumersEnv) string {
			return e.breakFile(t, "requests-per-minute: 5", "requests-per-minute: planted-value")
		}, []string{`"line":`, "requests-per-minute"}},
	} {
		t.Run(name, func(t *testing.T) {
			e := newVersionsEnv(t, consumersDoc)
			key := e.must(t, 201, "POST", v8c, `{"name":"limited","accounts":["one.json"]}`)["key"].(string)
			e.must(t, 200, "PATCH", v8c+"/limited/rules", `{"requests_per_minute":5,"models":["only-this"]}`)
			e.load(t)
			good := e.file(t)
			versions := len(e.waitVersions(t, 2))
			if out := e.must(t, 200, "GET", configFilePath, ""); out["valid"] != true || out["problem"] != nil || out["refused"].(map[string]any)["code"] != "config_valid" {
				t.Errorf("a valid file: %v", out)
			}
			if status, out, _ := e.do(t, "POST", configFilePath+"/put-back", ""); status != 409 || out["error"] != "config_valid" {
				t.Errorf("a valid file: %d %v", status, out)
			}
			same(t, e.file(t), good)

			broken := tc.edit(e)
			answers := ""
			for _, call := range [][3]string{{"POST", v8c, `{"name":"bot","accounts":["one.json"]}`}, {"PATCH", v8c + "/limited/rules", `{"paused":true}`},
				{"DELETE", v8c + "/acme?force=true", ""}, {"PATCH", "/v8/management/config", `{"routing":{"session-affinity":true}}`},
				{"POST", versionsPath + "/" + versionID(e.versions(t)[versions-1]) + "/restore", ""}} {
				status, out, raw := e.do(t, call[0], call[1], call[2])
				if status != 500 || out["error"] != "invalid_config" || out["config_file"] == nil {
					t.Errorf("%s %s = %d %s", call[0], call[1], status, raw)
				}
				for _, want := range tc.want {
					if !strings.Contains(raw, want) {
						t.Errorf("%s %s: no %s in %s", call[0], call[1], want, raw)
					}
				}
				answers += raw
			}
			same(t, e.file(t), broken)

			req := httptest.NewRequest("GET", configFilePath, nil)
			req.RemoteAddr = "127.0.0.1:1234"
			req.Header.Set("Authorization", "Bearer "+mcpTestKey)
			rec := httptest.NewRecorder()
			e.server.engine.ServeHTTP(rec, req)
			etag := rec.Header().Get("ETag")
			if answers += rec.Body.String(); rec.Code != 200 || etag == "" || !strings.Contains(rec.Body.String(), `"valid":false`) || !strings.Contains(rec.Body.String(), `"refused":null`) {
				t.Errorf("%d %q %s", rec.Code, etag, rec.Body)
			}
			if status, out, _ := e.do(t, "POST", configFilePath+"/put-back", "", "If-Match", `"0000"`); status != 412 || out["error"] != "precondition_failed" {
				t.Errorf("%d %v", status, out)
			}
			same(t, e.file(t), broken)

			status, out, raw := e.do(t, "POST", configFilePath+"/put-back", "", "If-Match", etag)
			if answers += raw; status != 200 {
				t.Fatalf("%d %s", status, raw)
			}
			same(t, e.file(t), good) // byte by byte: comments, keys and rules
			kept := filepath.Join(e.path+".history", out["kept_as"].(string))
			copied, err := os.ReadFile(kept)
			if err != nil || string(copied) != broken {
				t.Errorf("the copy: %v", err)
			}
			if info, errStat := os.Stat(kept); errStat != nil || info.Mode().Perm() != 0o600 {
				t.Errorf("%v %v", info, errStat)
			}
			trail, _ := os.ReadFile(e.audit)
			if !strings.Contains(string(trail), "/v8/management/config-file/put-back") || !strings.Contains(string(trail), "broken file kept as "+out["kept_as"].(string)) {
				t.Errorf("not in the audit trail: %s", trail)
			}
			e.noKeys(t, answers, key)
			for _, text := range []string{answers, string(trail), e.logs.String()} {
				if strings.Contains(text, "planted") {
					t.Errorf("a value is shown: %s", text)
				}
			}
			// the history has the same config, and nobody made a new one
			e.load(t)
			if list := e.waitVersions(t, versions); strings.Contains(fmt.Sprint(list), "put-back") {
				t.Errorf("%v", list)
			}
			e.must(t, 201, "POST", v8c, `{"name":"bot","accounts":["one.json"]}`)
		})
	}
}

func TestPuttingBackAFileThatIsGone(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	good := e.file(t)
	if err := os.Remove(e.path); err != nil {
		t.Fatal(err)
	}
	if out := e.must(t, 200, "GET", configFilePath, ""); out["valid"] != false || out["refused"] != nil {
		t.Errorf("%v", out)
	}
	if out := e.must(t, 200, "POST", configFilePath+"/put-back", ""); out["kept_as"] != nil {
		t.Errorf("%v", out)
	}
	same(t, e.file(t), good)
	if info, err := os.Stat(e.path); err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("%v %v", info, err)
	}
}

// The file can break between the load of an edit and its use. The gateway runs
// on the edit then, and a key it took away must not come back.
func TestPuttingBackAFileThatBrokeWhileItWasLoaded(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	was, err := config.LoadConfig(e.path)
	if err != nil {
		t.Fatal(err)
	}
	edited := strings.Replace(e.file(t), goodKey, "    - \"another-planted-key-0123456789\"\n", 1)
	if err = os.WriteFile(e.path, []byte(edited), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.LoadConfig(e.path)
	if err != nil {
		t.Fatal(err)
	}
	e.breakFile(t, "another-planted-key-0123456789\"", "another-planted-key-0123456789")
	e.server.mgmt.SetConfig(cfg)
	e.server.mgmt.SetConfig(was) // an older one that comes late
	e.must(t, 200, "POST", configFilePath+"/put-back", "")
	same(t, e.file(t), edited)
	if out := e.must(t, 200, "GET", configFilePath, ""); out["valid"] != true {
		t.Errorf("%v", out)
	}

	// a save is newer than a config that was loaded before it
	if cfg, err = config.LoadConfig(e.path); err != nil {
		t.Fatal(err)
	}
	e.must(t, 201, "POST", v8c, `{"name":"bar","accounts":["one.json"]}`)
	saved := e.file(t)
	e.breakFile(t, "another-planted-key-0123456789\"", "another-planted-key-0123456789")
	e.server.mgmt.SetConfig(cfg)
	e.must(t, 200, "POST", configFilePath+"/put-back", "")
	same(t, e.file(t), saved)
}

func TestPuttingBackAFileBehindALink(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	good, dir := e.file(t), filepath.Dir(e.path)
	if err := os.Mkdir(filepath.Join(dir, "real"), 0o700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "real", "settings.yaml")
	if err := errors.Join(os.Rename(e.path, target), os.Symlink("next.yaml", e.path),
		os.Symlink(filepath.Join("real", "settings.yaml"), filepath.Join(dir, "next.yaml")), os.Chmod(target, 0o640)); err != nil {
		t.Skip(err)
	}
	e.load(t)
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	e.must(t, 200, "POST", configFilePath+"/put-back", "")
	same(t, e.file(t), good)
	if link, err := os.Readlink(e.path); err != nil || link != "next.yaml" {
		t.Errorf("the link: %q %v", link, err)
	}
	if info, err := os.Lstat(target); err != nil || runtime.GOOS != "windows" && info.Mode() != 0o640 {
		t.Errorf("%v %v", info, err)
	}
}

// Without a copy of the broken file nothing is written: it can hold the only
// record of what someone wanted.
func TestPuttingBackNeedsTheCopy(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	broken := e.breakFile(t, goodKey, typoKey)
	if err := os.WriteFile(e.path+".history", nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if status, out, _ := e.do(t, "POST", configFilePath+"/put-back", ""); status != 500 || out["error"] != "copy_failed" {
		t.Errorf("%d %v", status, out)
	}
	same(t, e.file(t), broken)
}

func TestPuttingBackAsksForThePersonAgain(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	broken := e.breakFile(t, goodKey, typoKey)
	refusedAtEach(t, e, "POST", "/config-file/put-back", "", 2)
	same(t, e.file(t), broken)
}

// The back office: the rights and the confirmation of going back to a version.
func TestPuttingBackTakesAllItsRights(t *testing.T) {
	e := newPeopleEnv(t, peopleSetting)
	ada := e.owner(t)
	both := []string{"see", "change"}
	role := func(name string, rights m) string {
		t.Helper()
		return ada.sure(t, "POST", "/roles", m{"name": name, "rights": rights}).ID
	}
	bob := e.member(t, ada, "Bob", role("All three", m{"settings": both, "providers": both, "routing": both}), nil)
	limited := map[string]*user{}
	for name, rights := range map[string]m{
		"no settings":  {"settings": []string{"see"}, "providers": both, "routing": both},
		"no providers": {"settings": both, "routing": both},
		"no routing":   {"settings": both, "providers": both, "routing": []string{"see"}},
	} {
		limited[name] = e.member(t, ada, strings.ReplaceAll(name, " ", "-"), role(name, rights), nil)
	}
	viewer := e.member(t, ada, "Dave", "viewer", nil)
	good := e.file(t)
	broken := e.breakFile(t, goodKey, typoKey)

	const putBack = "/config-file/put-back"
	state := bob.json(t, "/config-file")
	if state["valid"] != false || state["problem"] == nil || state["etag"] == "" {
		t.Fatalf("%v", state)
	}
	etag := state["etag"]
	for name, u := range limited {
		if u.json(t, "/config-file")["valid"] != false {
			t.Errorf("%s sees no state", name)
		}
		u.no(t, http.StatusForbidden, "no_right", "POST", putBack, m{"etag": etag})
	}
	viewer.no(t, http.StatusForbidden, "no_right", "GET", "/config-file", nil)
	bob.no(t, http.StatusForbidden, "confirm_needed", "POST", putBack, m{"etag": etag})
	bob.sureNo(t, http.StatusBadRequest, "invalid_body", "POST", putBack, m{})
	bob.sureNo(t, http.StatusConflict, "config_changed", "POST", putBack, m{"etag": `"0000"`})
	// other actions of the page say where the file is broken
	rec, _ := bob.try(t, "POST", "/settings", m{"values": m{"routing.session-affinity": true}})
	if rec.Code != 500 || !strings.Contains(rec.Body.String(), `"config_file"`) || strings.Contains(rec.Body.String(), "planted") {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
	same(t, e.file(t), broken)
	bob.sure(t, "POST", putBack, m{"etag": etag})
	same(t, e.file(t), good)
	has(t, e.lastLine(t), `"person":"Bob"`, "put-back", "broken file kept as")
}

func TestMCPConfigFileTools(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	good := e.file(t)
	e.breakFile(t, goodKey, typoKey)
	session := e.client(t)
	for _, c := range [][2]string{{"config_file_check", `"valid":false`}, {"config_file_put_back", `"status":"ok"`}, {"config_file_check", `"valid":true`}} {
		if out, isErr := callTool(t, session, c[0], nil); isErr || !strings.Contains(strings.ReplaceAll(out, " ", ""), c[1]) || strings.Contains(out, "planted") {
			t.Errorf("%s: %v %s", c[0], isErr, out)
		}
	}
	same(t, e.file(t), good)
}

func TestConfigCommands(t *testing.T) {
	e := newConsumersEnv(t, consumersDoc)
	srv := httptest.NewServer(e.server.engine)
	t.Cleanup(srv.Close)
	t.Setenv(usagecmd.ManagementKeyEnv, mcpTestKey)
	run := func(want int, stdin string, args ...string) string {
		t.Helper()
		var out bytes.Buffer
		args = append(args, "--url", srv.URL)
		if status := usagecmd.RunConfig(args, strings.NewReader(stdin), &out, &out); status != want {
			t.Fatalf("%v = %d: %s", args, status, out.String())
		}
		if strings.Contains(out.String(), "planted") {
			t.Errorf("a value is shown: %s", out.String())
		}
		return out.String()
	}
	good := e.file(t)
	has(t, run(0, "", "check"), "the config file is valid")
	broken := e.breakFile(t, goodKey, typoKey)
	has(t, run(0, "", "check"), "is broken", "line:")
	has(t, run(1, "no\n", "put-back"), "nothing was changed")
	same(t, e.file(t), broken)
	has(t, run(0, "yes\n", "put-back"), "are back in the config file", "broken-")
	same(t, e.file(t), good)
	e.breakFile(t, goodKey, typoKey)
	run(0, "", "put-back", "--yes")
	same(t, e.file(t), good)
	run(1, "", "repair")
}
