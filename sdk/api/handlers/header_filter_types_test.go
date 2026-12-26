package handlers

import (
	"net/http"
	"testing"
)

func TestUpstreamNeverSetsADocumentType(t *testing.T) {
	for sent, want := range map[string]string{
		"text/html":                "application/octet-stream",
		"TEXT/HTML; charset=utf-8": "application/octet-stream",
		"image/svg+xml":            "application/octet-stream",
		"application/xml":          "application/octet-stream",
		"application/json":         "application/json",
		"text/event-stream":        "text/event-stream",
	} {
		dst := http.Header{}
		WriteUpstreamHeaders(dst, http.Header{"Content-Type": {sent}, "X-Request-Id": {"1"}})
		if dst.Get("Content-Type") != want || dst.Get("X-Request-Id") != "1" {
			t.Errorf("%q became %v", sent, dst)
		}
	}
	// what the handler set stays
	dst := http.Header{"Content-Type": {"application/json"}}
	WriteUpstreamHeaders(dst, http.Header{"Content-Type": {"text/html"}})
	if got := dst.Values("Content-Type"); len(got) != 1 || got[0] != "application/json" {
		t.Errorf("Content-Type = %v", got)
	}
	for sent, want := range map[string]string{
		"audio/mpeg": "audio/mpeg", "audio/L16; rate=24000": "audio/L16; rate=24000", "text/html": "audio/x", "audio/svg+xml": "audio/x", "audio/": "audio/x", "audio/a b": "audio/x", "image/png": "audio/x",
	} {
		if got := UpstreamContentType(sent, "audio/x", "audio/"); got != want {
			t.Errorf("UpstreamContentType(%q) = %q, want %q", sent, got, want)
		}
	}
}
