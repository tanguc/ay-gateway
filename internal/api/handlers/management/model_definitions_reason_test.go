package management

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/registry"
)

// The answer of a refresh says where each list comes from, an address somebody
// set. An owner and the management key read it, a person who is no owner does
// not, and still learns that it failed.
func TestAFailedModelRefreshNamesItsSourceToOwnersOnly(t *testing.T) {
	gone := httptest.NewServer(http.NotFoundHandler())
	source := gone.URL + "/lists/models.json"
	gone.Close()
	at, _ := url.Parse(source)
	h := NewHandlerWithoutConfigFilePath(&config.Config{AuthDir: t.TempDir(), Models: config.ModelCatalogs{DevinCatalog: source}}, nil)
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() {
		if _, err := registry.RefreshModelCatalogsWithPolicy(context.Background(), config.ModelCatalogs{}, false); err != nil {
			t.Errorf("back to the lists of the release: %v", err)
		}
	})

	refresh := func(who *Person) string {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodPost, "/v8/management/models/refresh", nil)
		if who != nil {
			c.Request = c.Request.WithContext(WithPerson(c.Request.Context(), *who))
		}
		h.RefreshModelDefinitions(c)
		if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), `"ok":false`) {
			t.Fatalf("status = %d, want 502: %s", rec.Code, rec.Body)
		}
		return rec.Body.String()
	}
	for name, who := range map[string]*Person{"management key": nil, "owner": {ID: "1", Name: "Ada", Owner: true}} {
		if body := refresh(who); !strings.Contains(body, source) {
			t.Errorf("%s: the answer has no source: %s", name, body)
		}
	}
	body := refresh(&Person{ID: "2", Name: "Bob"})
	if strings.Contains(body, at.Host) || strings.Contains(body, at.Port()) || strings.Contains(body, "/lists/") {
		t.Errorf("somebody who is no owner reads: %s", body)
	}
	if !strings.Contains(body, `"error":"no valid`) || !strings.Contains(body, `"embed"`) {
		t.Errorf("the reason or the lists of the release are gone too: %s", body)
	}
}
