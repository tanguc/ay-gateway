package executor

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/tanguc/ay-gateway/internal/auth/antigravity"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

func antigravityTrackAuth(metadata map[string]any) *ayauth.Auth {
	return &ayauth.Auth{Metadata: metadata}
}

func TestAntigravityAccountTrackResolution(t *testing.T) {
	cases := []struct {
		name string
		auth *ayauth.Auth
		want string
	}{
		{"no metadata", antigravityTrackAuth(nil), ""},
		{"legacy consumer metadata", antigravityTrackAuth(map[string]any{"oauth_client": "consumer"}), ""},
		{"unified metadata", antigravityTrackAuth(map[string]any{"oauth_client": "unified"}), antigravity.AccountTrackConsumer},
		{"enterprise metadata", antigravityTrackAuth(map[string]any{"oauth_client": "enterprise"}), antigravity.AccountTrackConsumer},
		{"unified bool", antigravityTrackAuth(map[string]any{"unified": true}), antigravity.AccountTrackConsumer},
		{"unified client id", antigravityTrackAuth(map[string]any{"client_id": antigravity.LoginClient().ID}), antigravity.AccountTrackConsumer},
		{"explicit business", antigravityTrackAuth(map[string]any{"oauth_client": "unified", "account_track": "business"}), antigravity.AccountTrackBusiness},
		{"explicit consumer on legacy", antigravityTrackAuth(map[string]any{"account_track": "consumer"}), antigravity.AccountTrackConsumer},
		{"unknown track on legacy", antigravityTrackAuth(map[string]any{"account_track": "other"}), ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := antigravity.AccountTrackOf(tc.auth.Metadata); got != tc.want {
				t.Fatalf("AccountTrackOf = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestApplyAntigravityAccountTrackOnlyOnCloudCodeTargets(t *testing.T) {
	unified := antigravityTrackAuth(map[string]any{"oauth_client": "unified"})
	cases := []struct {
		name string
		url  string
		auth *ayauth.Auth
		want string
	}{
		{"daily cloudcode", "https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse", unified, antigravity.AccountTrackConsumer},
		{"prod cloudcode", "https://cloudcode-pa.googleapis.com/v1internal:generateContent", unified, antigravity.AccountTrackConsumer},
		{"sandbox cloudcode", "https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:streamGenerateContent", unified, antigravity.AccountTrackConsumer},
		{"other host", "https://oauth2.googleapis.com/token", unified, ""},
		{"non v1internal path", "https://daily-cloudcode-pa.googleapis.com/v1/models", unified, ""},
		{"legacy credential", "https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent", antigravityTrackAuth(map[string]any{"oauth_client": "consumer"}), ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			u, err := url.Parse(tc.url)
			if err != nil {
				t.Fatal(err)
			}
			req := &http.Request{URL: u, Header: make(http.Header)}
			applyAntigravityAccountTrack(req, tc.auth)
			if got := req.Header.Get(antigravity.AccountTrackHeader); got != tc.want {
				t.Fatalf("header = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestApplyAntigravityAccountTrackKeepsExistingHeader(t *testing.T) {
	u, _ := url.Parse("https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent")
	req := &http.Request{URL: u, Header: make(http.Header)}
	req.Header.Set(antigravity.AccountTrackHeader, "business")
	applyAntigravityAccountTrack(req, antigravityTrackAuth(map[string]any{"oauth_client": "unified"}))
	if got := req.Header.Get(antigravity.AccountTrackHeader); got != "business" {
		t.Fatalf("header = %q, want business", got)
	}
}

func TestStripAntigravityUntrustedAccountTrack(t *testing.T) {
	keep, _ := url.Parse("https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent")
	drop, _ := url.Parse("https://oauth2.googleapis.com/token")
	req := &http.Request{URL: keep, Header: http.Header{antigravity.AccountTrackHeader: {"consumer"}}}
	stripAntigravityUntrustedAccountTrack(req)
	if req.Header.Get(antigravity.AccountTrackHeader) != "consumer" {
		t.Fatal("trusted target lost the track header")
	}
	req.URL = drop
	stripAntigravityUntrustedAccountTrack(req)
	if req.Header.Get(antigravity.AccountTrackHeader) != "" {
		t.Fatal("untrusted target kept the track header")
	}
}
