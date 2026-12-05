package management

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/tosun-gateway/v8/internal/buildinfo"
)

func TestGetLatestVersionReportsRunningVersion(t *testing.T) {
	gin.SetMode(gin.TestMode)
	prev := buildinfo.Version
	buildinfo.Version = "v8.1.8-test"
	t.Cleanup(func() { buildinfo.Version = prev })

	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/v0/management/latest-version", nil)

	(&Handler{}).GetLatestVersion(c)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var body map[string]string
	if errDecode := json.Unmarshal(rec.Body.Bytes(), &body); errDecode != nil {
		t.Fatalf("decode body: %v", errDecode)
	}
	if got := body["latest-version"]; got != "v8.1.8-test" {
		t.Fatalf("latest-version = %q, want running version", got)
	}
}
