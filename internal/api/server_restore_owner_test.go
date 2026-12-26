package api

import (
	"net/http"
	"strings"
	"testing"
)

// docs/management-api-v8.md: a version that changes what the gateway fetches
// on its own, or what every request of a provider carries, is for owners.
func TestGoingBackToOtherFetchSettingsIsForOwners(t *testing.T) {
	for name, c := range map[string]struct{ doc, then, now, path string }{
		"plugin store": {swap(t, manageDoc, "plugins:\n  enabled: true\n", "plugins:\n  enabled: true\n  store-sources:\n    - \"https://store.example.com/then.json\"\n"),
			"store.example.com/then.json", "store.example.com/now.json", "plugins.store-sources"},
		"github token": {swap(t, manageDoc, "  port: 8317\n", "  port: 8317\n  github-token: \"made-up-then\"\n"),
			"made-up-then", "made-up-now", "server.github-token"},
		"headers of a client": {manageDoc + "requests:\n  passthrough-headers: true\n",
			"passthrough-headers: true", "passthrough-headers: false", "requests.passthrough-headers"},
		"header defaults": {manageDoc + "upstream:\n  claude:\n    header-defaults:\n      user-agent: \"acme-then/1\"\n",
			"acme-then/1", "acme-now/1", "upstream.claude.header-defaults"},
		"relay address": {manageDoc + "oauth:\n  providers:\n    codex:\n      live-media-relay:\n        public-ip: \"192.0.2.7\"\n",
			"192.0.2.7", "192.0.2.8", "oauth.providers.codex.live-media-relay.public-ip"},
		"vertex location": {swap(t, manageDoc, "api-keys:\n  claude:\n", "api-keys:\n  vertex:\n    - name: acme-vertex\n      keys:\n        - api-key: \"vx-acme-made-up\"\n          openapi-location: \"then-central1\"\n  claude:\n"),
			"then-central1", "now-central1", "api-keys.vertex[].keys[].openapi-location"},
		"console session": {manageDoc + "claude-console:\n  - name: acme\n    session-key: \"made-up-then\"\n",
			"made-up-then", "made-up-now", "claude-console[].session-key"},
	} {
		t.Run(name, func(t *testing.T) {
			r := newManageEnvOf(t, c.doc)
			e := peopleOn(t, r.consumersEnv)
			paths, status, changed := goBack(t, r, e, c.then, c.now)
			if status != http.StatusForbidden || changed || !strings.Contains(paths, c.path) {
				t.Errorf("owner_only = %s, restore = %d, changed %t, want 403 with %s and no change", paths, status, changed, c.path)
			}
		})
	}
}

// The same person goes back to a version that changes none of these.
func TestGoingBackToAnotherLogSizeIsNotForOwners(t *testing.T) {
	r := newManageEnv(t)
	e := peopleOn(t, r.consumersEnv)
	paths, status, changed := goBack(t, r, e, "logs-max-total-size-mb: 100", "logs-max-total-size-mb: 200")
	if status != http.StatusOK || !changed || paths != "[]" {
		t.Errorf("owner_only = %s, restore = %d, changed %t, want 200 and the earlier config", paths, status, changed)
	}
}
