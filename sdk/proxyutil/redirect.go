package proxyutil

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
)

// redirectHeaders are what a request still has once a redirect has led it to
// another host. Everything else can be a credential: providers and configs
// name these headers as they like.
var redirectHeaders = map[string]bool{
	"Accept":            true,
	"Accept-Encoding":   true,
	"Accept-Language":   true,
	"Cache-Control":     true,
	"If-Modified-Since": true,
	"If-None-Match":     true,
	"If-Range":          true,
	"Range":             true,
	"User-Agent":        true,
}

// CheckRedirect is the redirect rule of the clients that call a provider. On
// the host and scheme of the first request a redirect is followed as net/http
// does. To another one net/http only drops Authorization and cookies, so a key
// in x-api-key or in a configured header, and the body, would go to whoever
// the answer names. There a request with a body is not sent: the caller gets
// the redirect as the answer. A GET is followed without the headers of the
// first request, which is what a download from a storage host needs.
func CheckRedirect(next *http.Request, via []*http.Request) error {
	if len(via) >= 10 {
		return errors.New("stopped after 10 redirects")
	}
	if next == nil || len(via) == 0 || via[0] == nil || !leftOrigin(next, via) {
		return nil
	}
	if next.Method != http.MethodGet && next.Method != http.MethodHead || next.Body != nil && next.Body != http.NoBody {
		return http.ErrUseLastResponse
	}
	for name := range next.Header {
		if !redirectHeaders[http.CanonicalHeaderKey(name)] {
			delete(next.Header, name)
		}
	}
	next.Host = ""
	return nil
}

// leftOrigin says whether the next request, or one on the way to it, is not
// for the host, port and scheme of the first.
func leftOrigin(next *http.Request, via []*http.Request) bool {
	first := via[0].URL
	if !sameOrigin(first, next.URL) {
		return true
	}
	for _, hop := range via[1:] {
		if hop == nil || !sameOrigin(first, hop.URL) {
			return true
		}
	}
	return false
}

func sameOrigin(a, b *url.URL) bool {
	if a == nil || b == nil || a.Hostname() == "" {
		return false
	}
	return strings.EqualFold(a.Scheme, b.Scheme) && strings.EqualFold(a.Hostname(), b.Hostname()) && originPort(a) == originPort(b)
}

func originPort(u *url.URL) string {
	if port := u.Port(); port != "" {
		return port
	}
	switch strings.ToLower(u.Scheme) {
	case "http":
		return "80"
	case "https":
		return "443"
	}
	return ""
}

// GuardRedirects gives a client the redirect rule unless it has one of its own.
func GuardRedirects(client *http.Client) *http.Client {
	if client != nil && client.CheckRedirect == nil {
		client.CheckRedirect = CheckRedirect
	}
	return client
}
