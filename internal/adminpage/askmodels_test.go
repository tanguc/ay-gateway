// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"gopkg.in/yaml.v3"
)

const askedKey = "sk-acme-asked-1234"

func TestAskingAServiceForItsModels(t *testing.T) {
	for _, c := range []struct {
		name, provider string
		status         int
		body           string
		want           ModelAnswer
	}{
		{"openai", "openai-compatibility", 200, `{"object":"list","data":[{"id":"b"},{"id":"a"},{"id":"a"}]}`, ModelAnswer{Models: []string{"b", "a"}}},
		{"claude", "claude", 200, `{"data":[{"type":"model","id":"claude-x"}]}`, ModelAnswer{Models: []string{"claude-x"}}},
		{"gemini", "gemini", 200, `{"models":[{"name":"models/gemini-x"}]}`, ModelAnswer{Models: []string{"gemini-x"}}},
		{"bare list", "codex", 200, `[{"id":"x"}]`, ModelAnswer{Models: []string{"x"}}},
		{"no models", "xai", 200, `{"data":[]}`, ModelAnswer{}},
		{"quotes the key", "xai", 200, `{"data":[{"id":"` + askedKey + `"},{"id":"ok"},{"id":"line\nbreak"}]}`, ModelAnswer{Models: []string{"ok"}}},
		{"web page", "xai", 200, `<html>` + askedKey, ModelAnswer{Reason: wrongFormat}},
		{"other list", "xai", 200, `{"data":[{"title":"x"}]}`, ModelAnswer{Reason: wrongFormat}},
		{"too long", "xai", 200, `{"data":[{"id":"x"}]}` + strings.Repeat(" ", askBody), ModelAnswer{Reason: wrongFormat}},
		{"refused", "xai", 401, askedKey, ModelAnswer{Reason: keyRefused}},
		{"refused by gemini", "gemini", 400, `{"error":{"message":"API key not valid."}}`, ModelAnswer{Reason: keyRefused}},
		{"bad request", "gemini", 400, `{}`, ModelAnswer{Reason: wrongFormat}},
		{"few rights", "xai", 403, `{}`, ModelAnswer{Reason: listRefused}},
		{"no such page", "xai", 404, `{}`, ModelAnswer{Reason: wrongFormat}},
		{"busy", "xai", 429, `{}`, ModelAnswer{Reason: serviceError}},
		{"broken", "xai", 502, `{}`, ModelAnswer{Reason: serviceError}},
	} {
		t.Run(c.name, func(t *testing.T) {
			var asked *http.Request
			up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				asked = r
				w.WriteHeader(c.status)
				_, _ = fmt.Fprint(w, c.body)
			}))
			defer up.Close()
			got := AskModels(context.Background(), ModelQuestion{Provider: c.provider, BaseURL: up.URL + "/api/", Key: askedKey, Headers: map[string]string{"X-Team": "acme"}})
			if got.Reason != c.want.Reason || strings.Join(got.Models, ",") != strings.Join(c.want.Models, ",") {
				t.Errorf("got %+v, want %+v", got, c.want)
			}
			path, header, value := "/api/models", "Authorization", "Bearer "+askedKey
			switch c.provider {
			case "claude":
				path = "/api/v1/models"
			case "gemini":
				path, header, value = "/api/v1beta/models", "x-goog-api-key", askedKey
			}
			if asked.Method != http.MethodGet || asked.URL.Path != path || asked.Header.Get(header) != value || asked.Header.Get("X-Team") != "acme" {
				t.Errorf("asked %s %s with %v", asked.Method, asked.URL, asked.Header)
			}
		})
	}
	if got := AskModels(context.Background(), ModelQuestion{Provider: "vertex", Key: askedKey}); got.Reason != cannotCheck {
		t.Errorf("vertex = %+v", got)
	}
}

func TestTheKeyStaysWithItsHost(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("another host was asked") }))
	defer other.Close()
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/away/models":
			http.Redirect(w, r, other.URL+"/models", http.StatusTemporaryRedirect)
		case "/here/models":
			http.Redirect(w, r, "/moved", http.StatusTemporaryRedirect)
		default:
			_, _ = fmt.Fprint(w, `{"data":[{"id":"x"}]}`)
		}
	}))
	defer up.Close()
	for path, reason := range map[string]string{"/away": wrongFormat, "/here": ""} {
		if got := AskModels(context.Background(), ModelQuestion{Provider: "xai", BaseURL: up.URL + path, Key: askedKey}); got.Reason != reason {
			t.Errorf("%s = %+v", path, got)
		}
	}
}

func TestAddressesThatAreNotAsked(t *testing.T) {
	for ip, want := range map[string]bool{
		"169.254.169.254": true, "::ffff:169.254.169.254": true, "64:ff9b::a9fe:a9fe": true, "fe80::1": true, "fd00:ec2::254": true,
		"100.100.100.200": true, "192.0.0.192": true, "0.0.0.0": true, "::": true, "224.0.0.1": true,
		"127.0.0.1": false, "::1": false, "10.0.0.5": false, "192.168.1.4": false, "100.64.0.9": false, "fd12::1": false, "203.0.113.9": false,
	} {
		if got := forbidden(netip.MustParseAddr(ip)); got != want {
			t.Errorf("%s: %v", ip, got)
		}
	}
	for _, q := range []ModelQuestion{
		{BaseURL: "http://169.254.169.254/latest"},
		{BaseURL: "http://[::ffff:a9fe:a9fe]"},
		{BaseURL: "http://127.0.0.1:1", Proxy: "http://169.254.169.254:80"},
		{BaseURL: "http://169.254.169.254", Proxy: "http://127.0.0.1:1"},
	} {
		q.Provider, q.Key = "xai", askedKey
		if got := AskModels(context.Background(), q); got.Reason != addressNotAllowed {
			t.Errorf("%+v = %+v", q, got)
		}
	}
	// a name that leads there only when the connection is made
	if err := guardDial(0)("tcp", "169.254.169.254:80", nil); err == nil {
		t.Error("the dialer goes to a link-local address")
	}
	if got := AskModels(context.Background(), ModelQuestion{Provider: "xai", BaseURL: "http://127.0.0.1:1", Key: askedKey}); got.Reason != notReachable {
		t.Errorf("a closed port = %+v", got)
	}
}

// The gateway's own port on this machine: a key sent there is a wrong admin key.
func TestTheGatewayDoesNotAskItself(t *testing.T) {
	var marked string
	own := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		marked = r.Header.Get(CheckHeader)
		_, _ = fmt.Fprint(w, `{"data":[{"id":"x"}]}`)
	}))
	defer own.Close()
	u, _ := url.Parse(own.URL)
	port, _ := strconv.Atoi(u.Port())
	if got := AskModels(context.Background(), ModelQuestion{Provider: "xai", BaseURL: own.URL, Key: askedKey}); got.Reason != "" || marked == "" {
		t.Fatalf("another local service = %+v, marked %q", got, marked)
	}
	marked = ""
	bases := []string{own.URL + "/v8/management", "http://localhost:" + u.Port(), "http://[::1]:" + u.Port(), "http://0.0.0.0:" + u.Port()}
	here, _ := net.InterfaceAddrs()
	for _, one := range here {
		if n, ok := one.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLoopback() && !n.IP.IsLinkLocalUnicast() {
			bases = append(bases, "http://"+net.JoinHostPort(n.IP.String(), u.Port()))
		}
	}
	for _, base := range bases {
		if got := AskModels(context.Background(), ModelQuestion{Provider: "xai", BaseURL: base, Key: askedKey, OwnPort: port}); got.Reason != addressNotAllowed {
			t.Errorf("%s = %+v", base, got)
		}
	}
	// through itself as a proxy the request would arrive too
	if got := AskModels(context.Background(), ModelQuestion{Provider: "xai", BaseURL: "http://service.acme.test/v8/management", Proxy: own.URL, Key: askedKey, OwnPort: port}); got.Reason != addressNotAllowed {
		t.Errorf("as its own proxy = %+v", got)
	}
	if marked != "" {
		t.Error("the gateway asked itself")
	}
	for address, want := range map[string]bool{own.URL: true, "http://127.0.0.1:" + strconv.Itoa(port+1): false, "https://api.example.com": false} {
		if got := leadsAstray(context.Background(), address, port); got != want {
			t.Errorf("saving %s is refused: %t", address, got)
		}
	}
}

func TestChecksHaveALimit(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	k := newChecks()
	k.now = func() time.Time { return now }
	for range maxChecks {
		if _, ok := k.take("ada"); !ok {
			t.Fatal("refused within the limit")
		}
	}
	if wait, ok := k.take("ada"); ok || wait != checkTime {
		t.Errorf("one more = %t, wait %s", ok, wait)
	}
	if _, ok := k.take("bob"); !ok {
		t.Error("another person waits too")
	}
	now = now.Add(checkTime)
	if _, ok := k.take("ada"); !ok {
		t.Error("still refused after the wait")
	}
}

// A query of an address can hold a key, like a login in it.
func TestTheProviderListHasPlainAddresses(t *testing.T) {
	var doc yaml.Node
	if err := yaml.Unmarshal([]byte(`{name: acme, base-url: "https://user:planted-pass-1@api.acme.test/v1?token=planted-token-1#part"}`), &doc); err != nil {
		t.Fatal(err)
	}
	if got := describe("openai-compatibility", 0, doc.Content[0]).BaseURL; got != "https://api.acme.test/v1" {
		t.Errorf("base_url = %q", got)
	}
}
