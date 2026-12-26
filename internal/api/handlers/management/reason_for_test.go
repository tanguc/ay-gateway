package management

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
)

// A sign-in that failed says why, with the address of the provider and the
// host and port the gateway reached. Somebody who is no owner reads the reason.
func TestAFailedSignInNamesItsHostToOwnersOnly(t *testing.T) {
	const state = "reason-for-test-0123456789abcdef"
	const failure = `Failed to exchange authorization code for tokens: Post "https://auth.example.com/oauth/token?client=acme": dial tcp 192.0.2.7:443: connect: connection refused`
	RegisterOAuthSession(state, "claude")
	t.Cleanup(func() { CancelOAuthSession(state) })
	SetOAuthSessionError(state, failure)
	h := NewHandlerWithoutConfigFilePath(&config.Config{AuthDir: t.TempDir()}, nil)
	gin.SetMode(gin.TestMode)

	status := func(who *Person) string {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v8/management/oauth/status?state="+state, nil)
		if who != nil {
			c.Request = c.Request.WithContext(WithPerson(c.Request.Context(), *who))
		}
		h.GetAuthStatus(c)
		if !strings.Contains(rec.Body.String(), `"status":"error"`) {
			t.Fatalf("status = %d %s", rec.Code, rec.Body)
		}
		return rec.Body.String()
	}
	for name, who := range map[string]*Person{"management key": nil, "owner": {ID: "1", Name: "Ada", Owner: true}} {
		if body := status(who); !strings.Contains(body, "192.0.2.7:443") || !strings.Contains(body, "auth.example.com") {
			t.Errorf("%s does not read where it failed: %s", name, body)
		}
	}
	body := status(&Person{ID: "2", Name: "Bob"})
	if strings.Contains(body, "192.0.2.7") || strings.Contains(body, "example.com") || strings.Contains(body, "client=acme") {
		t.Errorf("somebody who is no owner reads: %s", body)
	}
	if !strings.Contains(body, "Failed to exchange authorization code for tokens: dial tcp: connect: connection refused") {
		t.Errorf("the reason is gone too: %s", body)
	}
}
