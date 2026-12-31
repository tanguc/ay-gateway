package executor

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/tanguc/ay-gateway/internal/auth/antigravity"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

// X-Aicode-Account-Track, as the Antigravity CLI sends it. Unified OAuth
// (agy 1.6+) calls are refused with 403 "The caller does not have permission"
// when it is missing. Legacy Consumer tokens do not need it.
const (
	antigravityAccountTrackHeader   = "X-Aicode-Account-Track"
	antigravityAccountTrackConsumer = "consumer"
	antigravityAccountTrackBusiness = "business"
)

// antigravityUnifiedOAuthMetadata mirrors upstream: credentials minted by the
// agy unified client carry oauth_client=unified (or the unified client id).
func antigravityUnifiedOAuthMetadata(auth *ayauth.Auth) bool {
	if auth == nil || len(auth.Metadata) == 0 {
		return false
	}
	raw, _ := auth.Metadata["oauth_client"].(string)
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "unified", "enterprise", "gcp":
		return true
	case "consumer", "legacy":
		return false
	}
	if unified, ok := auth.Metadata["unified"].(bool); ok && unified {
		return true
	}
	if cid, ok := auth.Metadata["client_id"].(string); ok && strings.TrimSpace(cid) == antigravity.ClientID {
		return true
	}
	return false
}

// antigravityAccountTrack returns the header value to send for this credential,
// or "" when neither metadata nor the unified scope says it is required.
func antigravityAccountTrack(auth *ayauth.Auth) string {
	if auth == nil {
		return ""
	}
	if raw, ok := auth.Metadata["account_track"].(string); ok {
		switch strings.ToLower(strings.TrimSpace(raw)) {
		case antigravityAccountTrackConsumer:
			return antigravityAccountTrackConsumer
		case antigravityAccountTrackBusiness:
			return antigravityAccountTrackBusiness
		}
	}
	if antigravityUnifiedOAuthMetadata(auth) {
		return antigravityAccountTrackConsumer
	}
	return ""
}

// isAntigravityCloudCodeTarget reports whether an upstream URL is a Cloud Code
// v1internal RPC, the only place that gets the track header.
func isAntigravityCloudCodeTarget(target *url.URL, hostOverride string) bool {
	if target == nil || !strings.EqualFold(target.Scheme, "https") || target.Opaque != "" {
		return false
	}
	if !isAntigravityCloudCodeHost(target.Host) {
		return false
	}
	if hostOverride != "" && !strings.EqualFold(hostOverride, target.Host) && !isAntigravityCloudCodeHost(hostOverride) {
		return false
	}
	return strings.HasPrefix(target.EscapedPath(), "/v1internal")
}

func isAntigravityCloudCodeHost(authority string) bool {
	h := strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(authority, ":443"), "."))
	for _, c := range h {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '.') {
			return false
		}
	}
	if h == "cloudcode-pa.googleapis.com" {
		return true
	}
	return strings.HasSuffix(h, "-cloudcode-pa.googleapis.com") ||
		strings.HasSuffix(h, ".cloudcode-pa.googleapis.com") ||
		strings.HasSuffix(h, "-cloudcode-pa.sandbox.googleapis.com") ||
		strings.HasSuffix(h, ".cloudcode-pa.sandbox.googleapis.com")
}

// applyAntigravityAccountTrack sets the header when the credential asks for it
// and the request goes to a Cloud Code target. It never overrides a header that
// is already set.
func applyAntigravityAccountTrack(req *http.Request, auth *ayauth.Auth) {
	if req == nil || req.URL == nil || req.Header.Get(antigravityAccountTrackHeader) != "" {
		return
	}
	track := antigravityAccountTrack(auth)
	if track == "" || !isAntigravityCloudCodeTarget(req.URL, req.Host) {
		return
	}
	req.Header.Set(antigravityAccountTrackHeader, track)
}

// stripAntigravityUntrustedAccountTrack drops the header after a redirect the
// Cloud Code check no longer accepts.
func stripAntigravityUntrustedAccountTrack(req *http.Request) {
	if req == nil || req.URL == nil {
		return
	}
	if !isAntigravityCloudCodeTarget(req.URL, req.Host) {
		req.Header.Del(antigravityAccountTrackHeader)
	}
}
