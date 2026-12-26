package openai

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	apihandlers "github.com/tanguc/ay-gateway/sdk/api/handlers"
	sdkconfig "github.com/tanguc/ay-gateway/sdk/config"
)

func downloadVideo(t *testing.T, address string, own net.Addr) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	resp := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(resp)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/openai/v1/videos/video_123/content", nil)
	if own != nil {
		ctx.Request = ctx.Request.WithContext(context.WithValue(ctx.Request.Context(), http.LocalAddrContextKey, own))
	}
	handler := NewOpenAIAPIHandler(apihandlers.NewBaseAPIHandlers(&sdkconfig.SDKConfig{}, nil))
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
		resp := downloadVideo(t, upstream.URL+"/video.mp4", nil)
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
		resp := downloadVideo(t, address, own)
		if resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "of the gateway") {
			t.Errorf("%s: %d %s", address, resp.Code, resp.Body.String())
		}
	}
	if asked.Load() != 0 {
		t.Errorf("the gateway was asked %d times", asked.Load())
	}
	// the same address is fine for a gateway on another port
	if resp := downloadVideo(t, gateway.URL+"/x", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 1}); resp.Code != http.StatusOK {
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
		resp := downloadVideo(t, upstream.URL+"/video.mp4", gateway.Listener.Addr())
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
	if resp := downloadVideo(t, upstream.URL+"/video.mp4", nil); resp.Code != http.StatusBadGateway || strings.Contains(resp.Body.String(), "abc") {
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
