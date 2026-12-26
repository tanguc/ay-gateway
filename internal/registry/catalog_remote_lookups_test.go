package registry

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// noDial fails the test when anything is sent through the default transport.
type noDial struct{ t *testing.T }

func (n noDial) RoundTrip(req *http.Request) (*http.Response, error) {
	n.t.Errorf("an outgoing request was made: %s %s", req.Method, req.URL)
	return nil, errors.New("no outgoing request in this test")
}

// catalogsForTest swaps the three updaters for ones that read like the real
// ones and report where each catalog came from, without touching the catalogs
// the other tests use.
func catalogsForTest(t *testing.T) <-chan string {
	t.Helper()
	oldGeneral, oldCodex, oldDevin := generalCatalogUpdater, codexCatalogUpdater, devinCatalogUpdater
	catalogRuntime.Lock()
	oldCtx, oldLocal, oldRemote, oldSources, oldHome := catalogRuntime.ctx, catalogRuntime.local, catalogRuntime.remote, catalogRuntime.sources, catalogRuntime.home
	catalogRuntime.local = false
	catalogRuntime.Unlock()
	t.Cleanup(func() {
		generalCatalogUpdater, codexCatalogUpdater, devinCatalogUpdater = oldGeneral, oldCodex, oldDevin
		catalogRuntime.Lock()
		catalogRuntime.ctx, catalogRuntime.local, catalogRuntime.remote, catalogRuntime.sources, catalogRuntime.home = oldCtx, oldLocal, oldRemote, oldSources, oldHome
		catalogRuntime.Unlock()
	})
	read := make(chan string, 16)
	updater := func(name string, embedded []byte, urls *[]string, validate func([]byte) error) *catalogUpdater {
		fetch := dynamicCatalogFetcherWithSource(embedded, urls, validate)
		return &catalogUpdater{
			fetchWithSource: func(ctx context.Context, source string) ([]byte, string, error) {
				data, from, err := fetch(ctx, source)
				if err == nil {
					read <- name + " from " + from
				}
				return data, from, err
			},
			publish: func([]byte) ([]string, error) { return nil, nil },
		}
	}
	generalCatalogUpdater = updater("general", embeddedModelsJSON, &modelsURLs, validateCatalogBytes)
	codexCatalogUpdater = updater("codex", embeddedCodexClientModelsJSON, &codexClientModelsURLs, ValidateCodexClientModelsJSON)
	devinCatalogUpdater = updater("devin", embeddedDevinModelsJSON, &devinModelsURLs, validateDevinCatalogBytes)
	return read
}

func awaitCatalogs(t *testing.T, read <-chan string, want ...string) {
	t.Helper()
	left := map[string]bool{}
	for _, one := range want {
		left[one] = true
	}
	deadline := time.After(5 * time.Second)
	for len(left) > 0 {
		select {
		case got := <-read:
			if !left[got] {
				t.Fatalf("read %q, want one of %v", got, want)
			}
			delete(left, got)
		case <-deadline:
			t.Fatalf("not read: %v", left)
		}
	}
}

// catalogHost answers for the default remote lists and counts what it is asked.
func catalogHost(t *testing.T) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var asked atomic.Int32
	host := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked.Add(1)
		switch {
		case strings.HasSuffix(r.URL.Path, "/models.json"):
			_, _ = w.Write(embeddedModelsJSON)
		case strings.HasSuffix(r.URL.Path, "/codex_client_models.json"):
			_, _ = w.Write(embeddedCodexClientModelsJSON)
		case strings.HasSuffix(r.URL.Path, "/devin_models.json"):
			_, _ = w.Write(embeddedDevinModelsJSON)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(host.Close)
	t.Cleanup(OverrideDefaultCatalogURLsForTest(host.URL))
	return host, &asked
}

// With the default, the catalogs of the release are used and no host is asked,
// at start, on a reload and when somebody asks for a refresh.
func TestCatalogsAskNoHostByDefault(t *testing.T) {
	read := catalogsForTest(t)
	_, asked := catalogHost(t)
	oldTransport := http.DefaultTransport
	http.DefaultTransport = noDial{t}
	defer func() { http.DefaultTransport = oldTransport }()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	SetRemoteModelCatalogs(false)
	StartModelCatalogUpdaters(ctx, CatalogSources{}, false)
	awaitCatalogs(t, read, "general from embed", "codex from embed", "devin from embed")
	UpdateModelCatalogSources(CatalogSources{}, false)
	result, err := RefreshModelCatalogs(ctx)
	if err != nil {
		t.Fatalf("refresh: %v", err)
	}
	for name, one := range result.Catalogs {
		if !one.Skipped || one.Refreshed {
			t.Errorf("%s: refreshed on request with the lookups off: %+v", name, one)
		}
	}
	for _, u := range []*catalogUpdater{generalCatalogUpdater, codexCatalogUpdater, devinCatalogUpdater} {
		u.mu.Lock()
		source := u.source
		u.mu.Unlock()
		if source != embeddedCatalogSource {
			t.Errorf("a catalog reads %q, want the embedded one", source)
		}
	}
	if n := asked.Load(); n != 0 {
		t.Fatalf("the host of the default lists was asked %d times", n)
	}
}

// Turned on, the default lists are fetched, also in a gateway that is already
// running, and turning it off again goes back to the embedded catalogs.
func TestCatalogsAskTheDefaultListsWhenTurnedOn(t *testing.T) {
	read := catalogsForTest(t)
	host, asked := catalogHost(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	SetRemoteModelCatalogs(false)
	StartModelCatalogUpdaters(ctx, CatalogSources{}, false)
	awaitCatalogs(t, read, "general from embed", "codex from embed", "devin from embed")

	SetRemoteModelCatalogs(true)
	UpdateModelCatalogSources(CatalogSources{}, false)
	awaitCatalogs(t, read,
		"general from "+host.URL+"/models.json",
		"codex from "+host.URL+"/codex_client_models.json",
		"devin from "+host.URL+"/devin_models.json")
	if n := asked.Load(); n != 3 {
		t.Fatalf("the host was asked %d times, want 3", n)
	}

	SetRemoteModelCatalogs(false)
	UpdateModelCatalogSources(CatalogSources{}, false)
	awaitCatalogs(t, read, "general from embed", "codex from embed", "devin from embed")
	if n := asked.Load(); n != 3 {
		t.Fatalf("the host was asked again after the lookups were turned off: %d times", n)
	}
}

// A source somebody wrote into the config is theirs: it is read whatever the setting says.
func TestCatalogSourceOfTheConfigIsReadWithLookupsOff(t *testing.T) {
	read := catalogsForTest(t)
	_, asked := catalogHost(t)
	own := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(embeddedDevinModelsJSON)
	}))
	defer own.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	SetRemoteModelCatalogs(false)
	StartModelCatalogUpdaters(ctx, CatalogSources{DevinCatalog: own.URL}, false)
	awaitCatalogs(t, read, "general from embed", "codex from embed", "devin from "+own.URL)
	if n := asked.Load(); n != 0 {
		t.Fatalf("the host of the default lists was asked %d times", n)
	}
}
