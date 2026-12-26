// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

//go:build e2e

// Consumers API against a real gateway process and the real account-scope
// plugin. The upstreams are mocks in this process, the gateway only reaches
// localhost and everything lives in a scratch directory under /tmp. Run with:
//
//	AY_BULKHEAD_DIR=<ay-bulkhead checkout> go test -tags e2e -run TestConsumersE2E ./test
package test

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/MoeForge/moego/json"
)

const (
	e2eAdminKey = "e2e-admin-key-7f3a21"
	e2eOwnKey   = "e2e-own-client-key-91bc"
	e2ePinnedK  = "e2e-pinned-client-key-4d20"
	e2eLooseKey = "e2e-loose-client-key-c3f7"
	e2eSpareKey = "e2e-spare-client-key-55e1"
	e2eSandbox  = `(version 1)(allow default)
(deny network-outbound (remote ip "*:*"))
(allow network-outbound (remote ip "localhost:*"))
(deny network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))`
)

type consumerE2E struct {
	t       *testing.T
	base    string
	scratch string
	bin     string
	cmd     *exec.Cmd
	exited  chan struct{}
	first   string // the config it started with

	mu   sync.Mutex
	hits []string
	// hold blocks upstream answers of one group until it is closed
	hold     map[string]chan struct{}
	failWith map[string]int
	// assistant answers for the model behind Ask AI
	assistant func(w http.ResponseWriter, asked string)
}

func (e *consumerE2E) upstream(w http.ResponseWriter, r *http.Request) {
	group := strings.SplitN(strings.TrimPrefix(r.URL.Path, "/"), "/", 2)[0]
	if r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/models") { // asked before a key is saved
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"data":[{"id":"m"}]}`)
		return
	}
	asked, _ := io.ReadAll(r.Body)
	answer := "ok"
	if strings.Contains(string(asked), "You identify the client program") {
		answer = `{\"name\":\"Strange Tool\",\"kind\":\"automation\",\"sure\":true}`
	}
	e.mu.Lock()
	e.hits = append(e.hits, group)
	hold, status, assistant := e.hold[group], e.failWith[group], e.assistant
	e.mu.Unlock()
	if hold != nil {
		<-hold
	}
	if status != 0 {
		http.Error(w, `{"error":{"message":"upstream down"}}`, status)
		return
	}
	if assistant != nil && strings.Contains(string(asked), "the assistant in the back office") {
		assistant(w, string(asked))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"id":"x","object":"chat.completion","created":1,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"`+answer+`"},"finish_reason":"stop"}],"usage":{"prompt_tokens":30,"completion_tokens":7,"total_tokens":37,"prompt_tokens_details":{"cached_tokens":10}}}`)
}

func (e *consumerE2E) do(method, path, key, body string) (int, string) {
	req, err := http.NewRequest(method, e.base+path, strings.NewReader(body))
	if err != nil {
		e.t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 40 * time.Second}).Do(req)
	if err != nil {
		return 0, err.Error()
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(raw)
}

func (e *consumerE2E) admin(want int, method, path, body string) map[string]any {
	e.t.Helper()
	status, raw := e.do(method, "/v8/management"+path, e2eAdminKey, body)
	if status != want {
		e.t.Fatalf("%s %s = %d %s\n%s", method, path, status, raw, e.log())
	}
	var out map[string]any
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// openPage signs in to the back office and returns a way to make its changes.
func (e *consumerE2E) openPage() func(path, body string) {
	e.t.Helper()
	send := func(path, body, token string, cookie *http.Cookie) (*http.Response, string) {
		e.t.Helper()
		req, err := http.NewRequest(http.MethodPost, e.base+"/admin/api"+path, strings.NewReader(body))
		if err != nil {
			e.t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Ay-Admin-Token", token)
		if cookie != nil {
			req.AddCookie(cookie)
		}
		resp, err := (&http.Client{Timeout: 40 * time.Second}).Do(req)
		if err != nil {
			e.t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		raw, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != http.StatusOK {
			e.t.Fatalf("%s = %d %s\n%s", path, resp.StatusCode, raw, e.log())
		}
		return resp, string(raw)
	}
	resp, raw := send("/session", fmt.Sprintf(`{"key":%q}`, e2eAdminKey), "", nil)
	var session struct{ Token string }
	if json.Unmarshal([]byte(raw), &session) != nil || len(resp.Cookies()) != 1 {
		e.t.Fatalf("sign-in: %s", raw)
	}
	return func(path, body string) {
		e.t.Helper()
		if _, answer := send(path, body, session.Token, resp.Cookies()[0]); !strings.Contains(answer, `"applied":true`) {
			e.t.Fatalf("%s = %s", path, answer)
		}
	}
}

var e2ePrompt int

// chat sends n different prompts and returns the statuses and the upstreams hit.
func (e *consumerE2E) chat(key string, n int) (map[int]int, map[string]int) {
	e.mu.Lock()
	start := len(e.hits)
	e.mu.Unlock()
	codes := map[int]int{}
	for range n {
		e2ePrompt++
		status, _ := e.do("POST", "/v1/chat/completions", key, fmt.Sprintf(`{"model":"shared","messages":[{"role":"user","content":"hi %d"}]}`, e2ePrompt))
		codes[status]++
	}
	hits := map[string]int{}
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, h := range e.hits[start:] {
		hits[h]++
	}
	return codes, hits
}

func (e *consumerE2E) log() string {
	raw, _ := os.ReadFile(filepath.Join(e.scratch, "gateway.log"))
	return string(raw)
}

// launch starts the gateway without waiting for it.
func (e *consumerE2E) launch() {
	e.t.Helper()
	logFile, err := os.OpenFile(filepath.Join(e.scratch, "gateway.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		e.t.Fatal(err)
	}
	cmd := exec.Command("/usr/bin/sandbox-exec", "-p", e2eSandbox, e.bin, "-config", filepath.Join(e.scratch, "config.yaml"), "-local-model")
	cmd.Dir = e.scratch
	cmd.Env = []string{"HOME=" + filepath.Join(e.scratch, "home"), "PATH=/usr/bin:/bin", "TMPDIR=" + e.scratch}
	cmd.Stdout, cmd.Stderr = logFile, logFile
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err = cmd.Start(); err != nil {
		e.t.Fatal(err)
	}
	exited := make(chan struct{})
	e.cmd, e.exited = cmd, exited
	go func() { _ = cmd.Wait(); _ = logFile.Close(); close(exited) }()
}

func (e *consumerE2E) start() {
	e.t.Helper()
	e.launch()
	for deadline := time.Now().Add(60 * time.Second); ; time.Sleep(200 * time.Millisecond) {
		status, body := e.do("GET", "/v1/models", e2eOwnKey, "")
		if status == 200 && strings.Contains(body, `"shared"`) {
			if _, raw := e.do("GET", "/v8/management/consumers", e2eAdminKey, ""); strings.Contains(raw, `"active":true`) {
				return
			}
		}
		select {
		case <-e.exited:
			e.t.Fatalf("the gateway exited\n%s", e.log())
		default:
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("the gateway is not ready: %d %s\n%s", status, body, e.log())
		}
	}
}

func (e *consumerE2E) stop() {
	if e.cmd == nil {
		return
	}
	_ = syscall.Kill(-e.cmd.Process.Pid, syscall.SIGTERM)
	select {
	case <-e.exited:
	case <-time.After(15 * time.Second):
		_ = syscall.Kill(-e.cmd.Process.Pid, syscall.SIGKILL)
		<-e.exited
	}
	e.cmd = nil
}

func only(hits map[string]int, group string, n int) bool { return len(hits) == 1 && hits[group] == n }

// newConsumerE2E starts a gateway with four accounts and returns a way to name
// them in a request.
func newConsumerE2E(t *testing.T) (*consumerE2E, func(names ...string) string) {
	t.Helper()
	plugin := os.Getenv("AY_BULKHEAD_DIR")
	if plugin == "" {
		t.Skip("AY_BULKHEAD_DIR is not set")
	}
	if _, err := os.Stat("/usr/bin/sandbox-exec"); err != nil {
		t.Skip("sandbox-exec is not available")
	}
	scratch, err := os.MkdirTemp("/tmp", "ayc")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(scratch) })
	for _, d := range []string{"home", "auths", "plugins"} {
		if err = os.MkdirAll(filepath.Join(scratch, d), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	build := func(dir string, args ...string) {
		t.Helper()
		cmd := exec.Command("go", append([]string{"build", "-trimpath", "-p", "2"}, args...)...)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "CGO_ENABLED=1", "GOFLAGS=-mod=readonly")
		if out, errBuild := cmd.CombinedOutput(); errBuild != nil {
			t.Fatalf("go build %v: %v\n%s", args, errBuild, out)
		}
	}
	e := &consumerE2E{t: t, scratch: scratch, bin: filepath.Join(scratch, "ay-gateway"), hold: map[string]chan struct{}{}, failWith: map[string]int{}}
	build("..", "-o", e.bin, "./cmd/server")
	build(plugin, "-buildmode=c-shared", "-o", filepath.Join(scratch, "plugins", "account-scope.dylib"), ".")
	up := httptest.NewServer(http.HandlerFunc(e.upstream))
	t.Cleanup(up.Close)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	_ = l.Close()
	e.base = fmt.Sprintf("http://127.0.0.1:%d", port)

	var providers strings.Builder
	for _, name := range []string{"main-a", "main-b", "client-a", "client-b"} {
		models := "{name: shared-up, alias: shared}"
		if name == "main-b" {
			models += ", {name: solo-up, alias: solo}"
		}
		if name == "client-a" {
			models += ", {name: foreign-up, alias: foreign}"
		}
		fmt.Fprintf(&providers, "    - name: %s\n      base-url: %s/%s/v1\n      keys: [{api-key: up-%s}]\n      models: [%s]\n", name, up.URL, name, name, models)
	}
	sum := sha256.Sum256([]byte(e2ePinnedK))
	cfg := fmt.Sprintf(`config-version: 8
server: {host: "127.0.0.1", port: %d}
management: {secret-key: %q, disable-control-panel: true}
access:
  api-keys: [%q, %q, %q, %q]
routing: {strategy: round-robin}
oauth: {auth-dir: %q}
api-keys:
  openai-compatibility:
%splugins:
  enabled: true
  dir: %q
  require: [account-scope]
  configs:
    account-scope:
      enabled: true
      default_scope: main
      scopes:
        client: {credentials: ["openai-compatibility:client-*"]}
      pins:
        by-hand: {credentials: ["openai-compatibility:main-b:*"], client_keys_sha256: [%q]}
`, port, e2eAdminKey, e2eOwnKey, e2ePinnedK, e2eLooseKey, e2eSpareKey, filepath.Join(scratch, "auths"), providers.String(), filepath.Join(scratch, "plugins"), hex.EncodeToString(sum[:]))
	if err = os.WriteFile(filepath.Join(scratch, "config.yaml"), []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(e.stop)
	e.start()

	account := map[string]string{}
	for _, item := range e.admin(200, "GET", "/consumers", "")["accounts"].([]any) {
		id := item.(map[string]any)["id"].(string)
		account[strings.Split(id, ":")[1]] = id
	}
	if len(account) != 4 {
		t.Fatalf("accounts = %v", account)
	}
	ids := func(names ...string) string {
		var out []string
		for _, n := range names {
			out = append(out, account[n])
		}
		raw, _ := json.Marshal(out)
		return string(raw)
	}
	e.first = cfg
	return e, ids
}

func TestConsumersE2E(t *testing.T) {
	e, ids := newConsumerE2E(t)
	scratch, cfg := e.scratch, e.first
	if codes, hits := e.chat(e2eOwnKey, 12); codes[200] != 12 || hits["main-a"] == 0 || hits["main-b"] == 0 || len(hits) != 2 {
		t.Fatalf("own key: %v %v", codes, hits)
	}
	made := e.admin(201, "POST", "/consumers", fmt.Sprintf(`{"name":"bot","accounts":%s}`, ids("client-a")))
	key := made["key"].(string)
	if codes, hits := e.chat(key, 12); codes[200] != 12 || !only(hits, "client-a", 12) {
		t.Fatalf("new consumer: %v %v", codes, hits)
	}
	// main-b alone has the model solo
	for k, want := range map[string]bool{e2eOwnKey: true, e2ePinnedK: true, key: false} {
		if _, body := e.do("GET", "/v1/models", k, ""); strings.Contains(body, `"solo"`) != want || !strings.Contains(body, `"shared"`) {
			t.Errorf("solo listed should be %v: %s", want, body)
		}
	}
	e.admin(200, "PUT", "/consumers/bot/accounts", fmt.Sprintf(`{"accounts":%s}`, ids("client-b", "main-a")))
	if codes, hits := e.chat(key, 12); codes[200] != 12 || hits["client-b"] == 0 || hits["main-a"] == 0 || len(hits) != 2 {
		t.Fatalf("changed accounts: %v %v", codes, hits)
	}
	next := e.admin(200, "POST", "/consumers/bot/key", "")["key"].(string)
	if codes, hits := e.chat(key, 5); codes[401] != 5 || len(hits) != 0 {
		t.Fatalf("replaced key: %v %v", codes, hits)
	}
	if codes, _ := e.chat(next, 5); codes[200] != 5 {
		t.Fatalf("replacement key: %v", codes)
	}

	// every new key is limited from its very first request, while others change
	var wg sync.WaitGroup
	for i := range 4 {
		wg.Go(func() {
			name := fmt.Sprintf("p%d", i)
			status, raw := e.do("POST", "/v8/management/consumers", e2eAdminKey, fmt.Sprintf(`{"name":%q,"accounts":%s}`, name, ids("client-a")))
			var out struct{ Key string }
			if status != 201 || json.Unmarshal([]byte(raw), &out) != nil {
				t.Errorf("%s: %d", name, status)
				return
			}
			if status, _ = e.do("POST", "/v1/chat/completions", out.Key, fmt.Sprintf(`{"model":"shared","messages":[{"role":"user","content":"first %d"}]}`, i)); status != 200 {
				t.Errorf("%s: first request = %d", name, status)
			}
		})
	}
	e.mu.Lock()
	before := len(e.hits)
	e.mu.Unlock()
	wg.Wait()
	e.mu.Lock()
	for _, h := range e.hits[before:] {
		if h != "client-a" {
			t.Errorf("a new key reached %s", h)
		}
	}
	e.mu.Unlock()

	// a request that is under way when its key is revoked must not retry on a
	// default-scope account
	e.admin(201, "POST", "/consumers", fmt.Sprintf(`{"name":"late","accounts":%s}`, ids("client-a", "main-a")))
	late := e.admin(200, "POST", "/consumers/late/key", "")["key"].(string)
	release := make(chan struct{})
	e.mu.Lock()
	for _, g := range []string{"client-a", "main-a"} {
		e.hold[g], e.failWith[g] = release, 500
	}
	before = len(e.hits)
	e.mu.Unlock()
	answered := make(chan int, 1)
	go func() {
		status, _ := e.do("POST", "/v1/chat/completions", late, `{"model":"shared","messages":[{"role":"user","content":"late"}]}`)
		answered <- status
	}()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		e.mu.Lock()
		n := len(e.hits)
		e.mu.Unlock()
		if n > before {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the held request did not arrive")
		}
	}
	e.admin(200, "DELETE", "/consumers/late", "")
	close(release)
	if status := <-answered; status == 200 {
		t.Error("the request of a revoked key was answered by another account")
	}
	e.mu.Lock()
	if got := e.hits[before:]; len(got) != 1 {
		t.Errorf("upstreams hit by the request of a revoked key: %v", got)
	}
	e.hold, e.failWith = map[string]chan struct{}{}, map[string]int{}
	e.mu.Unlock()

	// totals and pins survive a restart
	usage := func() (requests, output float64) {
		for _, row := range e.admin(200, "GET", "/observability/usage/consumers?consumer=bot", "")["totals"].([]any) {
			r := row.(map[string]any)
			requests, output = requests+r["requests"].(float64), output+r["output_tokens"].(float64)
			if r["cache_read_tokens"].(float64) != 10*r["requests"].(float64) || r["input_tokens"].(float64) != 20*r["requests"].(float64) {
				t.Errorf("row = %v", r)
			}
		}
		return requests, output
	}
	e.stop() // within the ten seconds a flush can wait
	e.start()
	if requests, output := usage(); requests != 29 || output != 29*7 {
		t.Errorf("after a restart bot has %v requests and %v output tokens, want 29 and 203", requests, output)
	}
	if codes, _ := e.chat(next, 3); codes[200] != 3 {
		t.Fatalf("after a restart: %v", codes)
	}
	if status, raw := e.do("DELETE", "/v8/management/consumers/by-hand", e2eAdminKey, ""); status != 409 {
		t.Errorf("revoke of a pin made by hand: %d %s", status, raw)
	}
	e.admin(200, "DELETE", "/consumers/bot", "") // still known as made here
	if codes, hits := e.chat(next, 5); codes[401] != 5 || len(hits) != 0 {
		t.Fatalf("revoked key: %v %v", codes, hits)
	}
	if codes, hits := e.chat(e2ePinnedK, 5); codes[200] != 5 || !only(hits, "main-b", 5) {
		t.Fatalf("pin made by hand: %v %v", codes, hits)
	}

	trail, err := os.ReadFile(filepath.Join(scratch, "auths", "admin-audit.jsonl"))
	if err != nil || strings.Count(string(trail), "\n") != 12 {
		t.Errorf("audit trail: %v\n%s", err, trail)
	}
	for _, secret := range []string{key, next, late, e2eAdminKey, e2eOwnKey, e2ePinnedK} {
		if strings.Contains(e.log(), secret) || strings.Contains(string(trail), secret) {
			t.Error("a key is in the gateway log or the audit trail")
		}
	}

	// a key without a limit gets one while its requests are under way
	unnamedPath := func(key string) (string, int) {
		sum := sha256.Sum256([]byte(key))
		short := hex.EncodeToString(sum[:])[:8]
		for _, item := range e.admin(200, "GET", "/consumers", "")["unnamed_list"].([]any) {
			if k := item.(map[string]any); k["fingerprint"] == short {
				return "/unnamed-keys/" + short, int(k["index"].(float64))
			}
		}
		t.Fatal("the key is not in unnamed_list")
		return "", 0
	}
	ask := func(key, model, text string) int {
		status, _ := e.do("POST", "/v1/chat/completions", key, fmt.Sprintf(`{"model":%q,"messages":[{"role":"user","content":%q}]}`, model, text))
		return status
	}
	if codes, hits := e.chat(e2eLooseKey, 8); codes[200] != 8 || hits["main-a"] == 0 || hits["main-b"] == 0 {
		t.Fatalf("unnamed key: %v %v", codes, hits)
	}
	release = make(chan struct{})
	e.mu.Lock()
	for _, g := range []string{"main-a", "main-b"} {
		e.hold[g], e.failWith[g] = release, 500
	}
	before = len(e.hits)
	e.mu.Unlock()
	solo, shared := make(chan int, 1), make(chan int, 1)
	go func() { solo <- ask(e2eLooseKey, "solo", "held solo") }()
	go func() { shared <- ask(e2eLooseKey, "shared", "held shared") }()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		e.mu.Lock()
		n := len(e.hits)
		e.mu.Unlock()
		if n >= before+2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the held requests did not arrive")
		}
	}
	path, index := unnamedPath(e2eLooseKey)
	e.admin(200, "POST", path+"/consumer", fmt.Sprintf(`{"index":%d,"name":"loose","accounts":%s}`, index, ids("client-a")))
	close(release)
	if status := <-solo; status == 200 {
		t.Error("a request for a model of a lost account was answered")
	}
	if status := <-shared; status != 200 {
		t.Errorf("a request the consumer may still make = %d", status)
	}
	e.mu.Lock()
	got := map[string]int{}
	for _, h := range e.hits[before:] {
		got[h]++
	}
	if got["client-a"] != 1 || got["main-a"]+got["main-b"] != 2 || len(e.hits[before:]) != 3 {
		t.Errorf("upstreams hit by requests under way: %v", got)
	}
	e.hold, e.failWith = map[string]chan struct{}{}, map[string]int{}
	before = len(e.hits)
	e.mu.Unlock()
	if status := ask(e2eLooseKey, "solo", "new solo"); status == 200 {
		t.Error("a new request reached a lost account")
	}
	if status := ask(e2eLooseKey, "no-such-model", "unknown"); status == 200 {
		t.Error("an unknown model was answered")
	}
	e.mu.Lock()
	if n := len(e.hits) - before; n != 0 {
		t.Errorf("%d upstream calls for a model of a lost account", n)
	}
	e.mu.Unlock()
	if codes, hits := e.chat(e2eLooseKey, 6); codes[200] != 6 || !only(hits, "client-a", 6) {
		t.Fatalf("named key: %v %v", codes, hits)
	}
	// per account and refused, for the key's time as a consumer
	stats := e.admin(200, "GET", "/observability/usage/stats?consumer=loose&group_by=account,model&bucket=hour&order=requests", "")
	found := map[string]string{}
	for _, item := range stats["groups"].([]any) {
		g := item.(map[string]any)
		found[fmt.Sprint(g["account_name"], "/", g["model"])] = fmt.Sprint(g["requests"], " ", g["refused"])
	}
	if found["client-a/shared-up"] != "7 0" || found["main-b/solo-up"] != "1 0" || found["(none)/solo"] != "0 1" || found["(none)/(unknown)"] != "0 1" {
		t.Errorf("usage by account: %v", found)
	}
	path, index = unnamedPath(e2eSpareKey)
	e.admin(409, "DELETE", fmt.Sprintf("%s?index=%d", path, index-1), "")
	e.admin(200, "DELETE", fmt.Sprintf("%s?index=%d", path, index), "")
	if codes, hits := e.chat(e2eSpareKey, 3); codes[401] != 3 || len(hits) != 0 {
		t.Fatalf("revoked unnamed key: %v %v", codes, hits)
	}
	for _, item := range e.admin(200, "GET", "/consumers", "")["consumers"].([]any) {
		if c := item.(map[string]any); c["name"] == "loose" && c["last_used_at"] == nil {
			t.Error("no last use for a consumer that was used")
		}
	}

	// provider keys of a closed group change under traffic of a key nothing
	// limits. That key must not get to the group for a single request.
	write := func(doc string) {
		t.Helper()
		if errWrite := os.WriteFile(filepath.Join(scratch, "config.yaml"), []byte(doc), 0o600); errWrite != nil {
			t.Fatal(errWrite)
		}
	}
	e.stop()
	write(strings.Replace(cfg, `["openai-compatibility:client-*"]`, ids("client-a", "client-b"), 1))
	e.start()
	page := e.openPage()
	e.mu.Lock()
	before = len(e.hits)
	e.mu.Unlock()
	halt := make(chan struct{})
	var traffic sync.WaitGroup
	for i := range 2 {
		traffic.Go(func() {
			for n := 0; ; n++ {
				select {
				case <-halt:
					return
				case <-time.After(2 * time.Millisecond):
				}
				if status := ask(e2eLooseKey, "shared", fmt.Sprintf("steady %d %d", i, n)); status != 200 {
					t.Errorf("a request beside a change = %d", status)
				}
			}
		})
	}
	short := func(key string) string {
		sum := sha256.Sum256([]byte(key))
		return hex.EncodeToString(sum[:])[:8]
	}
	providerKey := func(group int, key string) string {
		return fmt.Sprintf(`"provider":"openai-compatibility","group":%d,"key":0,"fingerprint":%q,"admin_key":%q`, group, short(key), e2eAdminKey)
	}
	current := "up-client-a"
	// a replaced key is one of the 20 calls out of the gateway a session has per minute
	for i := range 15 {
		next := fmt.Sprintf("up-client-a-%d", i)
		page("/providers/replace", `{`+providerKey(2, current)+`,"new_key":"`+next+`"}`)
		current = next
	}
	page("/providers/status", `{`+providerKey(2, current)+`,"off":true}`)
	page("/providers/status", `{`+providerKey(2, current)+`,"off":false}`)
	page("/providers/remove", `{`+providerKey(3, "up-client-b")+`,"confirm_name":"client-b"}`)
	time.Sleep(500 * time.Millisecond)
	close(halt)
	traffic.Wait()
	e.mu.Lock()
	reached := map[string]int{}
	for _, h := range e.hits[before:] {
		reached[h]++
	}
	e.mu.Unlock()
	t.Logf("traffic beside the changes: %v", reached)
	if reached["client-a"]+reached["client-b"] != 0 || reached["main-a"] < 50 {
		t.Errorf("a key without a limit reached %v", reached)
	}

	// a revoke in the first moments of the process, before the config file is
	// watched, must hold or say that it did not
	for i := range 6 {
		e.stop()
		write(cfg)
		e.launch()
		status, raw := 0, ""
		for deadline := time.Now().Add(60 * time.Second); status == 0 && time.Now().Before(deadline); time.Sleep(time.Millisecond) {
			status, raw = e.do("DELETE", "/v8/management/consumers/by-hand?force=true", e2eAdminKey, "")
		}
		if status != 200 {
			t.Fatalf("early revoke %d = %d %s\n%s", i, status, raw, e.log())
		}
		if codes, hits := e.chat(e2ePinnedK, 3); codes[401] != 3 || len(hits) != 0 {
			t.Fatalf("early revoke %d: %v %v", i, codes, hits)
		}
	}

	// without a scope the last revoke turns the plugin off, and the next
	// consumer turns it on again
	e.stop()
	write(strings.Replace(cfg, "      scopes:\n        client: {credentials: [\"openai-compatibility:client-*\"]}\n", "", 1))
	e.start()
	if out := e.admin(200, "DELETE", "/consumers/by-hand?force=true", ""); out["account_scope_disabled"] != true {
		t.Fatalf("last revoke: %v", out)
	}
	if out := e.admin(200, "GET", "/consumers", ""); out["active"] != false {
		t.Fatal("account-scope still runs")
	}
	if out := e.admin(200, "GET", "/observability/usage/consumers", ""); out["recording"] != false {
		t.Error("usage is recorded without account-scope")
	}
	again := e.admin(201, "POST", "/consumers", fmt.Sprintf(`{"name":"again","accounts":%s}`, ids("client-a")))["key"].(string)
	if codes, hits := e.chat(again, 8); codes[200] != 8 || !only(hits, "client-a", 8) {
		t.Fatalf("consumer after the plugin was off: %v %v", codes, hits)
	}
	e.stop()
	e.start()
	if codes, hits := e.chat(again, 8); codes[200] != 8 || !only(hits, "client-a", 8) {
		t.Fatalf("the same after a restart: %v %v", codes, hits)
	}
	if strings.Contains(e.log(), again) {
		t.Error("a key is in the gateway log")
	}
}
