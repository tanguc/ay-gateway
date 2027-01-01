package executor

import (
	"net/http"

	"github.com/tanguc/ay-gateway/internal/auth/antigravity"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

// applyAntigravityAccountTrack sets the header that says whose account it is when
// the credential needs it.
func applyAntigravityAccountTrack(req *http.Request, auth *ayauth.Auth) {
	if auth != nil {
		antigravity.ApplyAccountTrack(req, antigravity.AccountTrackOf(auth.Metadata))
	}
}

// stripAntigravityUntrustedAccountTrack drops the header after a redirect the
// Cloud Code check no longer accepts.
func stripAntigravityUntrustedAccountTrack(req *http.Request) {
	if req != nil && req.URL != nil && !antigravity.IsCloudCodeTarget(req.URL, req.Host) {
		req.Header.Del(antigravity.AccountTrackHeader)
	}
}
