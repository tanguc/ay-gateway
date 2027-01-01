// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package executor

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/tanguc/ay-gateway/internal/auth/antigravity"
	"github.com/tanguc/ay-gateway/internal/config"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

const (
	appClientID = "antigravity-client-id-bf00c4"
	cliClientID = "antigravity-client-id-69dee4"
	ownClientID = "own-client.example"
)

// googleRenews renews a login only for the client it was made with, as Google does
func googleRenews(madeWith string) context.Context {
	return context.WithValue(context.Background(), "ay.roundtripper", http.RoundTripper(roundTripperFunc(func(req *http.Request) (*http.Response, error) {
		raw, _ := io.ReadAll(req.Body)
		form, _ := url.ParseQuery(string(raw))
		status, body := http.StatusOK, `{"access_token":"renewed","expires_in":3600}`
		if form.Get("client_id") != madeWith || form.Get("client_secret") == "" {
			status, body = http.StatusBadRequest, `{"error":"unauthorized_client"}`
		}
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body)), Request: req}, nil
	})))
}

func setAntigravityClient(t *testing.T, id, secret string) {
	t.Helper()
	oldID, oldSecret := antigravity.ClientID, antigravity.ClientSecret
	antigravity.ClientID, antigravity.ClientSecret = id, secret
	t.Cleanup(func() { antigravity.ClientID, antigravity.ClientSecret = oldID, oldSecret })
}

// A login from before the client was noted must go on working with this version, and
// also when the client that was set is taken away after that.
func TestAnOldLoginIsRenewedWithTheClientItWasMadeWith(t *testing.T) {
	for _, tc := range []struct {
		name     string
		metadata map[string]any
		madeWith string
		set      string
		then     string
	}{
		{"old login, the app's client set", nil, appClientID, appClientID, ""},
		{"old login, the cli's client set", nil, cliClientID, cliClientID, ""},
		{"old login, a client of one's own", nil, ownClientID, ownClientID, ownClientID},
		{"old login, nothing set", nil, appClientID, "", cliClientID},
		{"new login, another client set", map[string]any{"oauth_client": "unified"}, cliClientID, appClientID, ownClientID},
		{"new login, nothing set", map[string]any{"oauth_client": "unified"}, cliClientID, "", ""},
		{"login of the app's client, by name", map[string]any{"oauth_client": "consumer"}, appClientID, cliClientID, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			auth := &ayauth.Auth{ID: "a", Provider: "antigravity", Metadata: map[string]any{"refresh_token": "r-" + t.Name(), "project_id": "p"}}
			for k, v := range tc.metadata {
				auth.Metadata[k] = v
			}
			exec := NewAntigravityExecutor(&config.Config{})
			for step, set := range []string{tc.set, tc.then} {
				secret := ""
				if set != "" {
					secret = "secret"
				}
				setAntigravityClient(t, set, secret)
				ctx := googleRenews(tc.madeWith)
				renewed, err := exec.refreshToken(ctx, auth.Clone(), ctx)
				if err != nil || renewed.Metadata["access_token"] != "renewed" {
					t.Fatalf("step %d: not renewed: %v", step, err)
				}
				if renewed.Metadata["client_id"] != tc.madeWith {
					t.Fatalf("step %d: noted the client %v", step, renewed.Metadata["client_id"])
				}
				wantTrack := ""
				if tc.madeWith == cliClientID {
					wantTrack = "consumer"
				}
				if got := antigravity.AccountTrackOf(renewed.Metadata); got != wantTrack {
					t.Errorf("step %d: track = %q, want %q", step, got, wantTrack)
				}
				auth = renewed
			}
		})
	}
}

func TestARefusedRenewalNotesNoClient(t *testing.T) {
	setAntigravityClient(t, "", "")
	auth := &ayauth.Auth{ID: "a", Provider: "antigravity", Metadata: map[string]any{"refresh_token": "r-refused", "project_id": "p"}}
	ctx := googleRenews(ownClientID)
	if out, err := NewAntigravityExecutor(&config.Config{}).refreshToken(ctx, auth, ctx); err == nil || out.Metadata["client_id"] != nil {
		t.Fatalf("err = %v, metadata %v", err, out.Metadata)
	}
}
