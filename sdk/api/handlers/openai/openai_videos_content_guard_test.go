package openai

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/netguard"
	"github.com/tanguc/ay-gateway/internal/runtime/executor/helps"
	apihandlers "github.com/tanguc/ay-gateway/sdk/api/handlers"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	sdkconfig "github.com/tanguc/ay-gateway/sdk/config"
)

// insideAccount is the address of an account on this machine. Its files can
// be on this machine as well.
const insideAccount = "http://127.0.0.1:9/v1"

// downloadVideo fetches the file of a video of an account with the given
// address, "" for an account that uses the address of its provider.
func downloadVideo(t *testing.T, address string, own net.Addr, account string) *httptest.ResponseRecorder {
	t.Helper()
	resetVideoAuthBindingsForTest(t)
	gin.SetMode(gin.TestMode)
	resp := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(resp)
	ctx.Params = gin.Params{{Key: "video_id", Value: "video_123"}}
	ctx.Request = httptest.NewRequest(http.MethodGet, "/openai/v1/videos/video_123/content", nil)
	if own != nil {
		ctx.Request = ctx.Request.WithContext(context.WithValue(ctx.Request.Context(), http.LocalAddrContextKey, own))
	}
	manager := coreauth.NewManager(nil, &coreauth.RoundRobinSelector{}, nil)
	auth := &coreauth.Auth{ID: "acme-video", Provider: "xai", Status: coreauth.StatusActive, ProxyURL: "direct"}
	if account != "" {
		auth.Attributes = map[string]string{"base_url": account}
	}
	if _, err := manager.Register(context.Background(), auth); err != nil {
		t.Fatal(err)
	}
	videoAuthBindings.set("video_123", auth.ID, time.Hour)
	handler := NewOpenAIAPIHandler(apihandlers.NewBaseAPIHandlers(&sdkconfig.SDKConfig{}, manager))
	_ = handler.writeVideoContentFromURL(ctx, address)
	return resp
}

// What the address of a provider answers is never a page of the gateway.
func TestVideoContentIsNeverAPage(t *testing.T) {
	for sent, want := range map[string]string{
		"text/html; charset=utf-8":   "application/octet-stream",
		"image/svg+xml":              "application/octet-stream",
		"application/xhtml+xml":      "application/octet-stream",
		"text/javascript":            "application/octet-stream",
		"video/svg+xml":              "application/octet-stream",
		"video/":                     "application/octet-stream",
		"":                           "application/octet-stream",
		"video/mp4":                  "video/mp4",
		"Video/WebM; codecs=\"vp9\"": "Video/WebM; codecs=\"vp9\"",
		"video/mp4, text/html":       "application/octet-stream",
	} {
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header()["Content-Type"] = []string{sent}
			w.Header().Set("Content-Disposition", "inline")
			w.Header().Set("Content-Security-Policy", "script-src *")
			_, _ = w.Write([]byte("<html><script>new BroadcastChannel('ay-admin')</script></html>"))
		}))
		resp := downloadVideo(t, upstream.URL+"/video.mp4", nil, insideAccount)
		upstream.Close()
		h := resp.Header()
		if resp.Code != http.StatusOK || h.Get("Content-Type") != want {
			t.Errorf("%q: %d with the type %q, want %q", sent, resp.Code, h.Get("Content-Type"), want)
		}
		if h.Get("Content-Disposition") != "attachment" || h.Get("X-Content-Type-Options") != "nosniff" || h.Get("Content-Security-Policy") != "sandbox; default-src 'none'" {
			t.Errorf("%q: headers %v", sent, h)
		}
	}
}

func TestVideoContentIsNotFetchedFromForbiddenAddresses(t *testing.T) {
	var asked atomic.Int32
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked.Add(1)
		_, _ = w.Write([]byte("of the gateway"))
	}))
	defer gateway.Close()
	own := gateway.Listener.Addr()
	port := strconv.Itoa(own.(*net.TCPAddr).Port)
	for _, address := range []string{
		"http://169.254.169.254/latest/meta-data/",
		"http://[fe80::1]/x",
		"http://100.100.100.200/x",
		"http://0.0.0.0:" + port + "/x",
		gateway.URL + "/v0/management/config",
		"http://localhost:" + port + "/admin",
		"file:///etc/passwd",
		"ftp://example.com/video.mp4",
	} {
		resp := downloadVideo(t, address, own, insideAccount)
		if resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "of the gateway") {
			t.Errorf("%s: %d %s", address, resp.Code, resp.Body.String())
		}
	}
	if asked.Load() != 0 {
		t.Errorf("the gateway was asked %d times", asked.Load())
	}
	// the same address is fine for a gateway on another port
	if resp := downloadVideo(t, gateway.URL+"/x", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 1}, insideAccount); resp.Code != http.StatusOK {
		t.Errorf("another service of this machine: %d %s", resp.Code, resp.Body.String())
	}
}

func TestVideoContentDoesNotFollowRedirectsToForbiddenAddresses(t *testing.T) {
	var asked atomic.Int32
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked.Add(1)
		_, _ = w.Write([]byte("of the gateway"))
	}))
	defer gateway.Close()
	for _, to := range []string{gateway.URL + "/admin", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd"} {
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, to, http.StatusFound)
		}))
		resp := downloadVideo(t, upstream.URL+"/video.mp4", gateway.Listener.Addr(), insideAccount)
		upstream.Close()
		if resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "of the gateway") {
			t.Errorf("redirect to %s: %d %s", to, resp.Code, resp.Body.String())
		}
	}
	if asked.Load() != 0 {
		t.Errorf("the gateway was asked %d times", asked.Load())
	}
}

func TestVideoContentHasALimit(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		conn, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = rw.WriteString("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: " + strconv.Itoa(maxVideoContentBytes+1) + "\r\n\r\nabc")
		_ = rw.Flush()
	}))
	defer upstream.Close()
	if resp := downloadVideo(t, upstream.URL+"/video.mp4", nil, insideAccount); resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "abc") {
		t.Errorf("%d %s", resp.Code, resp.Body.String())
	}
}

func TestSpeechContentTypeIsASoundType(t *testing.T) {
	for sent, want := range map[string]string{"text/html": "audio/mpeg", "image/svg+xml": "audio/mpeg", "video/mp4": "audio/mpeg", "audio/ogg": "audio/ogg"} {
		if got := speechResponseContentType("mp3", sent); got != want {
			t.Errorf("%q became %q, want %q", sent, got, want)
		}
	}
}

// The transport below the first check has to look again when it connects: a
// name can lead elsewhere by then. "direct" has no proxy that would do it.
func TestVideoDownloadChecksTheAddressAtTheConnection(t *testing.T) {
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	defer gateway.Close()
	own := gateway.Listener.Addr().(*net.TCPAddr).Port
	for _, proxy := range []string{"", "direct"} {
		cfg := &config.Config{SDKConfig: sdkconfig.SDKConfig{ProxyURL: proxy}}
		for name, rule := range map[string]videoRule{
			"the gateway itself":                  {own: own, inside: true},
			"this machine, for an account not on": {},
		} {
			client := guardedVideoClient(helps.NewProxyAwareHTTPClient(context.Background(), cfg, nil, 0), rule)
			req, err := http.NewRequest(http.MethodGet, gateway.URL, nil)
			if err != nil {
				t.Fatal(err)
			}
			resp, err := client.Transport.(videoAddressGuard).next.RoundTrip(req)
			if err == nil {
				_ = resp.Body.Close()
			}
			if !errors.Is(err, netguard.ErrAddress) {
				t.Errorf("proxy-url %q, %s: err = %v, want %v", proxy, name, err, netguard.ErrAddress)
			}
		}
	}
}

// Only a connection to the host itself is checked. A proxy can be anywhere,
// on this machine too, and a dialer the gateway did not make stays.
func TestVideoDownloadLeavesAProxyAsItIs(t *testing.T) {
	rule := videoRule{own: 1}
	for _, proxy := range []string{"http://proxy.example.com:8080", "https://proxy.example.com:8443", "socks5://proxy.example.com:1080"} {
		cfg := &config.Config{SDKConfig: sdkconfig.SDKConfig{ProxyURL: proxy}}
		set := helps.NewProxyAwareHTTPClient(context.Background(), cfg, nil, 0).Transport
		req, err := http.NewRequest(http.MethodGet, "https://files.example.com/video.mp4", nil)
		if err != nil {
			t.Fatal(err)
		}
		switch got := rule.checkedAtConnection(set).(type) {
		case videoTransport:
			if through, err := got.proxy(req); err != nil || through == nil || got.proxied != set {
				t.Errorf("%s: a request is not sent through it: %v %v", proxy, through, err)
			}
		default:
			if got != set {
				t.Errorf("%s: the transport became %T", proxy, got)
			}
		}
	}
	other := &http.Transport{DialContext: func(context.Context, string, string) (net.Conn, error) { return nil, errors.New("acme dialer") }}
	if got := rule.checkedAtConnection(other); got != http.RoundTripper(other) {
		t.Errorf("a dialer of somebody else was replaced: %T", got)
	}
	if !plainDial(http.DefaultTransport.(*http.Transport)) || !plainDial(&http.Transport{}) {
		t.Errorf("the transport of net/http is not seen as one that dials the host itself")
	}
}

// Which addresses a download may lead to. Nothing is dialed here.
func TestWhereAVideoDownloadMayLead(t *testing.T) {
	const own = 8317
	for _, tc := range []struct {
		at       string
		inside   bool
		refuses  bool
		whatItIs string
	}{
		{"203.0.113.7:443", false, false, "an address out there"},
		{"203.0.113.7:443", true, false, "an address out there, for an account inside"},
		{"[2001:db8::7]:443", false, false, "an IPv6 address out there"},
		{"127.0.0.1:9000", false, true, "this machine"},
		{"127.0.0.1:9000", true, false, "this machine, for an account inside"},
		{"[::1]:9000", false, true, "this machine by IPv6"},
		{"[::1]:9000", true, false, "this machine by IPv6, for an account inside"},
		{"10.0.0.7:443", false, true, "the own network"},
		{"10.0.0.7:443", true, false, "the own network, for an account inside"},
		{"172.16.0.7:443", false, true, "the own network"},
		{"192.168.1.7:443", false, true, "the own network"},
		{"192.168.1.7:443", true, false, "the own network, for an account inside"},
		{"[fd00::7]:443", false, true, "the own network by IPv6"},
		{"[fd00::7]:443", true, false, "the own network by IPv6, for an account inside"},
		{"100.64.0.7:443", false, true, "a shared range"},
		{"100.64.0.7:443", true, false, "a shared range, for an account inside"},
		{"[::ffff:10.0.0.7]:443", false, true, "the own network, written as IPv6"},
		{"[64:ff9b::a00:7]:443", false, true, "the own network behind NAT64"},
		{"127.0.0.1:8317", true, true, "the gateway itself"},
		{"127.0.0.1:8317", false, true, "the gateway itself"},
		{"169.254.169.254:80", true, true, "cloud metadata"},
		{"169.254.169.254:80", false, true, "cloud metadata"},
		{"100.100.100.200:80", true, true, "cloud metadata in the shared range"},
		{"[fe80::1]:80", true, true, "link-local"},
		{"0.0.0.0:80", true, true, "no address"},
	} {
		at := netip.MustParseAddrPort(tc.at)
		rule := videoRule{own: own, inside: tc.inside}
		if got := rule.refuses(at.Addr(), int(at.Port())); got != tc.refuses {
			t.Errorf("%s (%s), account inside %v: refused %v, want %v", tc.at, tc.whatItIs, tc.inside, got, tc.refuses)
		}
		if got := rule.dial("tcp", tc.at, nil) != nil; got != tc.refuses {
			t.Errorf("%s (%s), account inside %v: refused at the connection %v, want %v", tc.at, tc.whatItIs, tc.inside, got, tc.refuses)
		}
	}
	if (videoRule{inside: true}).dial("tcp", "not an address", nil) == nil {
		t.Errorf("what is not an address was let through")
	}
}

// Whether the address of an account is inside. A name is inside when every
// address it leads to is.
func TestWhenAnAccountIsInside(t *testing.T) {
	names := map[string][]string{
		"llm.acme.example":   {"10.0.0.7", "fd00::7"},
		"api.acme.example":   {"203.0.113.7"},
		"mixed.acme.example": {"10.0.0.7", "203.0.113.7"},
		"none.acme.example":  {},
	}
	lookup := func(_ context.Context, host string) ([]netip.Addr, error) {
		if ip, err := netip.ParseAddr(host); err == nil {
			return []netip.Addr{ip}, nil
		}
		found, known := names[host]
		if !known {
			return nil, errors.New("no such host")
		}
		var out []netip.Addr
		for _, one := range found {
			out = append(out, netip.MustParseAddr(one))
		}
		return out, nil
	}
	for address, want := range map[string]bool{
		"http://127.0.0.1:11434/v1":       true,
		"http://[::1]:11434/v1":           true,
		"http://192.168.1.7:8080":         true,
		"https://llm.acme.example/v1":     true,
		"https://api.acme.example/v1":     false,
		"https://mixed.acme.example/v1":   false,
		"https://none.acme.example/v1":    false,
		"https://unknown.acme.example/v1": false,
		"https://203.0.113.7/v1":          false,
		"":                                false,
		"not an address":                  false,
		"127.0.0.1:11434":                 false,
	} {
		if got := addressInside(context.Background(), address, lookup); got != want {
			t.Errorf("%q: inside %v, want %v", address, got, want)
		}
	}
}

// A provider out on the internet has no reason to name a file on this
// machine. An account that is on this machine itself can.
func TestVideoContentOnThisMachineIsOnlyForAnAccountThatIsThereToo(t *testing.T) {
	var asked atomic.Int32
	files := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked.Add(1)
		w.Header().Set("Content-Type", "video/mp4")
		_, _ = w.Write([]byte("video-bytes"))
	}))
	defer files.Close()
	for _, account := range []string{"", "https://203.0.113.7/v1"} {
		if resp := downloadVideo(t, files.URL+"/video.mp4", nil, account); resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "video-bytes") || strings.Contains(resp.Body.String(), "127.0.0.1") {
			t.Errorf("account at %q: %d %s", account, resp.Code, resp.Body.String())
		}
	}
	if asked.Load() != 0 {
		t.Errorf("the address was asked %d times", asked.Load())
	}
	if resp := downloadVideo(t, files.URL+"/video.mp4", nil, insideAccount); resp.Code != http.StatusOK || resp.Body.String() != "video-bytes" {
		t.Errorf("account on this machine: %d %s", resp.Code, resp.Body.String())
	}
}
