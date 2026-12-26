package helps

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/config"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

type seen struct {
	method, path, body string
	header             http.Header
}

// redirectPair is a provider and another host its answers can point to.
func redirectPair(t *testing.T) (provider *httptest.Server, got func() []seen) {
	t.Helper()
	var mu sync.Mutex
	var list []seen
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		list = append(list, seen{r.Method, r.URL.Path, string(body), r.Header.Clone()})
		mu.Unlock()
		_, _ = io.WriteString(w, "from the other host")
	}))
	t.Cleanup(other.Close)
	provider = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/away":
			http.Redirect(w, r, other.URL+"/landed?sig=1", http.StatusTemporaryRedirect)
		case "/moved":
			http.Redirect(w, r, "/here", http.StatusTemporaryRedirect)
		case "/here":
			body, _ := io.ReadAll(r.Body)
			_, _ = io.WriteString(w, r.Header.Get("X-Api-Key")+"|"+string(body))
		}
	}))
	t.Cleanup(provider.Close)
	return provider, func() []seen {
		mu.Lock()
		defer mu.Unlock()
		return append([]seen(nil), list...)
	}
}

func TestProviderClientsKeepKeyAndBodyOnTheirHost(t *testing.T) {
	clients := map[string]func(context.Context, *config.Config, *ayauth.Auth, time.Duration) *http.Client{
		"proxy aware": NewProxyAwareHTTPClient,
		"utls":        NewUtlsHTTPClient,
		"devin":       NewDevinHTTPClient,
	}
	for name, make := range clients {
		t.Run(name, func(t *testing.T) {
			provider, got := redirectPair(t)
			client := make(context.Background(), &config.Config{}, &ayauth.Auth{ID: "a"}, 10*time.Second)
			send := func(method, path, body string) (*http.Response, string) {
				t.Helper()
				var reader io.Reader
				if body != "" {
					reader = strings.NewReader(body)
				}
				req, err := http.NewRequest(method, provider.URL+path, reader)
				if err != nil {
					t.Fatal(err)
				}
				req.Header.Set("X-Api-Key", "sk-acme")
				req.Header.Set("X-Goog-Api-Key", "goog-acme")
				req.Header.Set("X-Extra-Auth", "configured")
				req.Header.Set("Authorization", "Bearer acme")
				req.Header.Set("Accept", "video/mp4")
				resp, err := client.Do(req)
				if err != nil {
					t.Fatal(err)
				}
				defer resp.Body.Close()
				text, _ := io.ReadAll(resp.Body)
				return resp, string(text)
			}

			// a request with a body stops at the redirect
			resp, _ := send(http.MethodPost, "/away", `{"prompt":"private"}`)
			if resp.StatusCode != http.StatusTemporaryRedirect || len(got()) != 0 {
				t.Fatalf("POST to another host: status %d, the other host saw %+v", resp.StatusCode, got())
			}
			// a download goes on without what the first request carried
			resp, text := send(http.MethodGet, "/away", "")
			calls := got()
			if resp.StatusCode != http.StatusOK || text != "from the other host" || len(calls) != 1 {
				t.Fatalf("GET to another host: status %d, %q, %+v", resp.StatusCode, text, calls)
			}
			for _, name := range []string{"X-Api-Key", "X-Goog-Api-Key", "X-Extra-Auth", "Authorization", "Referer"} {
				if v := calls[0].header.Get(name); v != "" {
					t.Errorf("the other host got %s: %s", name, v)
				}
			}
			if calls[0].header.Get("Accept") != "video/mp4" || calls[0].path != "/landed" {
				t.Errorf("the download lost what it needs: %+v", calls[0])
			}
			// on the provider's own host nothing changes
			resp, text = send(http.MethodPost, "/moved", "body")
			if resp.StatusCode != http.StatusOK || text != "sk-acme|body" {
				t.Fatalf("redirect on the same host: status %d, %q", resp.StatusCode, text)
			}
		})
	}
}
