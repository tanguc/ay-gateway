package ay

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/misc"
	"github.com/tanguc/ay-gateway/internal/registry"
	"github.com/tanguc/ay-gateway/internal/runtime/executor/helps"
	"github.com/tanguc/ay-gateway/sdk/config"
)

// noOutgoingRequest fails the test when anything is sent through the default transport.
type noOutgoingRequest struct{ t *testing.T }

func (n noOutgoingRequest) RoundTrip(req *http.Request) (*http.Response, error) {
	n.t.Errorf("an outgoing request was made: %s %s", req.Method, req.URL)
	return nil, errors.New("no outgoing request in this test")
}

// lookupHost stands in for every host the gateway asks by itself: the three
// default model lists and the two version lookups.
type lookupHost struct {
	mu          sync.Mutex
	asked       map[string]int
	antigravity chan struct{}
	xai         chan struct{}
	trigger     chan struct{}
}

const (
	servedAntigravityVersion = "2.90.0"
	servedXAIVersion         = "1.9.0"
)

func newLookupHost(t *testing.T) *lookupHost {
	t.Helper()
	general, codex, devin := registry.EmbeddedCatalogsForTest()
	h := &lookupHost{asked: map[string]int{}, antigravity: make(chan struct{}, 8), xai: make(chan struct{}, 8), trigger: make(chan struct{}, 1)}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.mu.Lock()
		h.asked[r.URL.Path]++
		h.mu.Unlock()
		switch {
		case r.URL.Path == "/antigravity":
			_, _ = w.Write([]byte("version: " + servedAntigravityVersion + "\n"))
		case r.URL.Path == "/xai":
			_, _ = w.Write([]byte(`{"version":"` + servedXAIVersion + `"}`))
		case strings.HasSuffix(r.URL.Path, "/models.json"):
			_, _ = w.Write(general)
		case strings.HasSuffix(r.URL.Path, "/codex_client_models.json"):
			_, _ = w.Write(codex)
		case strings.HasSuffix(r.URL.Path, "/devin_models.json"):
			_, _ = w.Write(devin)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	t.Cleanup(registry.OverrideDefaultCatalogURLsForTest(server.URL))
	t.Cleanup(misc.OverrideAntigravityHubManifestURLForTest(server.URL + "/antigravity"))
	t.Cleanup(helps.OverrideXAINPMRegistryURLForTest(server.URL + "/xai"))
	t.Cleanup(misc.SetAntigravityVersionRefreshedHookForTest(h.antigravity))
	t.Cleanup(helps.SetXAIVersionRefreshedHookForTest(h.xai))
	t.Cleanup(misc.SetAntigravityVersionTriggerForTest(h.trigger))
	// last in, first out: the updaters stop before the hooks above are taken back
	t.Cleanup(func() {
		registry.SetRemoteModelCatalogs(false)
		helps.StopXAIVersionUpdater()
		misc.StopAntigravityVersionUpdater()
	})
	return h
}

func (h *lookupHost) total() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	n := 0
	for _, one := range h.asked {
		n += one
	}
	return n
}

// awaitAsked waits until every path was asked for at least once.
func (h *lookupHost) awaitAsked(t *testing.T, paths ...string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		h.mu.Lock()
		missing := ""
		for _, path := range paths {
			if h.asked[path] == 0 {
				missing = path
			}
		}
		h.mu.Unlock()
		if missing == "" {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("%s was not asked for", missing)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func awaitLookup(t *testing.T, done <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatalf("%s was not looked up", what)
	}
}

// quiet says that no version lookup ran and no host was asked for a while.
func (h *lookupHost) quiet(t *testing.T, before int, when string) {
	t.Helper()
	select {
	case <-h.antigravity:
		t.Errorf("%s: the Antigravity version was looked up", when)
	case <-h.xai:
		t.Errorf("%s: the Grok version was looked up", when)
	case <-time.After(300 * time.Millisecond):
	}
	if n := h.total(); n != before {
		t.Errorf("%s: the hosts were asked %d times", when, n-before)
	}
}

func catalogsAreEmbedded(t *testing.T, ctx context.Context, when string) {
	t.Helper()
	result, err := registry.RefreshModelCatalogs(ctx)
	if err != nil {
		t.Fatalf("%s: refresh: %v", when, err)
	}
	for name, one := range result.Catalogs {
		if !one.Skipped || one.Source != "embed" {
			t.Errorf("%s: %s is not the embedded catalog: %+v", when, name, one)
		}
	}
}

var defaultCatalogPaths = []string{"/models.json", "/codex_client_models.json", "/devin_models.json"}

// A gateway with the default config asks no host by itself: started the way
// Run starts them, the catalog updaters use the embedded catalogs and neither
// version lookup runs.
func TestServiceAsksNoHostByItselfByDefault(t *testing.T) {
	host := newLookupHost(t)
	oldTransport := http.DefaultTransport
	http.DefaultTransport = noOutgoingRequest{t}
	defer func() { http.DefaultTransport = oldTransport }()
	builtInXAI := helps.DefaultXAIFallbackClientVersion
	builtInAntigravity := misc.AntigravityLatestVersion()

	cfg, err := config.ParseConfigBytes([]byte("config-version: 8\n"))
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{cfg: cfg}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s.startModelCatalogUpdaters(ctx)
	host.quiet(t, 0, "at start")
	catalogsAreEmbedded(t, ctx, "at start")

	// a reload that leaves the setting alone starts nothing either
	again := *cfg
	again.Debug = true
	if commit := s.commitConfigUpdate(&again); commit.cfg == nil {
		t.Fatal("config update rejected")
	}
	host.trigger <- struct{}{}
	host.quiet(t, 0, "after a reload")
	catalogsAreEmbedded(t, ctx, "after a reload")
	if got := helps.GetXAIClientVersion(); got != builtInXAI {
		t.Errorf("Grok client version %q, want the built-in %q", got, builtInXAI)
	}
	if got := misc.AntigravityLatestVersion(); got != builtInAntigravity {
		t.Errorf("Antigravity version %q, want the built-in %q", got, builtInAntigravity)
	}
}

// With remote-lookups: true the gateway asks as before, and a reload turns the
// lookups off and on in a running gateway.
func TestServiceLooksUpWhenRemoteLookupsIsOn(t *testing.T) {
	host := newLookupHost(t)
	builtInXAI := helps.DefaultXAIFallbackClientVersion
	builtInAntigravity := misc.AntigravityLatestVersion()

	on, err := config.ParseConfigBytes([]byte("config-version: 8\nserver:\n  remote-lookups: true\n"))
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{cfg: on}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s.startModelCatalogUpdaters(ctx)
	awaitLookup(t, host.antigravity, "the Antigravity version")
	awaitLookup(t, host.xai, "the Grok version")
	host.awaitAsked(t, append([]string{"/antigravity", "/xai"}, defaultCatalogPaths...)...)
	if got := helps.GetXAIClientVersion(); got != servedXAIVersion {
		t.Errorf("Grok client version %q, want the looked up %q", got, servedXAIVersion)
	}
	if got := misc.AntigravityLatestVersion(); got != servedAntigravityVersion {
		t.Errorf("Antigravity version %q, want the looked up %q", got, servedAntigravityVersion)
	}

	off := *on
	off.RemoteLookups = false
	if commit := s.commitConfigUpdate(&off); commit.cfg == nil {
		t.Fatal("config update rejected")
	}
	catalogsAreEmbedded(t, ctx, "turned off")
	for len(host.antigravity) > 0 {
		<-host.antigravity
	}
	for len(host.xai) > 0 {
		<-host.xai
	}
	before := host.total()
	host.trigger <- struct{}{}
	host.quiet(t, before, "turned off")
	if got := helps.GetXAIClientVersion(); got != builtInXAI {
		t.Errorf("turned off: Grok client version %q, want the built-in %q", got, builtInXAI)
	}
	if got := misc.AntigravityLatestVersion(); got != builtInAntigravity {
		t.Errorf("turned off: Antigravity version %q, want the built-in %q", got, builtInAntigravity)
	}
	select {
	case <-host.trigger:
	default:
	}

	back := *on
	if commit := s.commitConfigUpdate(&back); commit.cfg == nil {
		t.Fatal("config update rejected")
	}
	awaitLookup(t, host.antigravity, "the Antigravity version, turned on again")
	awaitLookup(t, host.xai, "the Grok version, turned on again")
	if got := misc.AntigravityLatestVersion(); got != servedAntigravityVersion {
		t.Errorf("turned on again: Antigravity version %q, want %q", got, servedAntigravityVersion)
	}
}
