package management

import (
	"slices"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

func rootOf(t *testing.T, doc string) *yaml.Node {
	t.Helper()
	var n yaml.Node
	if err := yaml.Unmarshal([]byte(doc), &n); err != nil || len(n.Content) == 0 {
		t.Fatalf("%q: %v", doc, err)
	}
	return n.Content[0]
}

// Each of these settings makes a version one for owners, at its path in the
// v8 layout and in the one before it.
func TestOwnerOnlyNamesWhatTheGatewayFetchesAndSends(t *testing.T) {
	for _, c := range []struct{ doc, then, now, want string }{
		{"models:\n  catalog: \"https://lists.example.com/THEN.json\"\n", "then", "now", "models.catalog"},
		{"models:\n  codex-catalog: \"https://lists.example.com/THEN.json\"\n", "then", "now", "models.codex-catalog"},
		{"models:\n  devin-catalog: \"https://lists.example.com/THEN.json\"\n", "then", "now", "models.devin-catalog"},
		{"oauth:\n  providers:\n    codex:\n      live-media-relay:\n        public-ip: \"192.0.2.THEN\"\n", "7", "8", "oauth.providers.codex.live-media-relay.public-ip"},
		{"codex:\n  live-media-relay:\n    public-ip: \"192.0.2.THEN\"\n", "7", "8", "codex.live-media-relay.public-ip"},
		{"plugins:\n  store-sources:\n    - \"https://store.example.com/THEN.json\"\n", "then", "now", "plugins.store-sources"},
		{"plugins:\n  store-auth:\n    - match: \"store.example.com\"\n      token: \"made-up-THEN\"\n", "then", "now", "plugins.store-auth"},
		{"server:\n  github-token: \"made-up-THEN\"\n", "then", "now", "server.github-token"},
		{"github-token: \"made-up-THEN\"\n", "then", "now", "github-token"},
		{"server:\n  remote-lookups: THEN\n", "false", "true", "server.remote-lookups"},
		{"remote-lookups: THEN\n", "false", "true", "remote-lookups"},
		{"observability:\n  usage:\n    fetch-usage-prices: THEN\n", "false", "true", "observability.usage.fetch-usage-prices"},
		{"requests:\n  passthrough-headers: THEN\n", "false", "true", "requests.passthrough-headers"},
		{"passthrough-headers: THEN\n", "false", "true", "passthrough-headers"},
		{"oauth:\n  providers:\n    codex:\n      header-defaults:\n        user-agent: \"acme-THEN/1\"\n", "then", "now", "oauth.providers.codex.header-defaults"},
		{"codex-header-defaults:\n  user-agent: \"acme-THEN/1\"\n", "then", "now", "codex-header-defaults"},
		{"upstream:\n  claude:\n    header-defaults:\n      user-agent: \"acme-THEN/1\"\n", "then", "now", "upstream.claude.header-defaults"},
		{"oauth:\n  providers:\n    claude:\n      header-defaults:\n        user-agent: \"acme-THEN/1\"\n", "then", "now", "oauth.providers.claude.header-defaults"},
		{"claude-header-defaults:\n  user-agent: \"acme-THEN/1\"\n", "then", "now", "claude-header-defaults"},
		{"api-keys:\n  vertex:\n    - name: acme\n      keys:\n        - api-key: \"vx-made-up\"\n          openapi-location: \"THEN-central1\"\n", "then", "now", "api-keys.vertex[].keys[].openapi-location"},
		{"vertex-api-key:\n  - api-key: \"vx-made-up\"\n    openapi-location: \"THEN-central1\"\n", "then", "now", "vertex-api-key[].openapi-location"},
		{"claude-console:\n  - name: acme\n    session-key: \"made-up-THEN\"\n", "then", "now", "claude-console[].session-key"},
		{"claude-console:\n  - name: acme\n    organization-uuid: \"00000000-0000-4000-8000-00000000THEN\"\n", "0001", "0002", "claude-console[].organization-uuid"},
	} {
		then := strings.ReplaceAll(c.doc, "THEN", c.then)
		now := strings.ReplaceAll(c.doc, "THEN", c.now)
		for _, pair := range [][2]string{{now, then}, {then, now}} {
			if got := ownerOnly(rootOf(t, pair[0]), rootOf(t, pair[1])); !slices.Equal(got, []string{c.want}) {
				t.Errorf("%s: owner only = %v, want [%s]", c.want, got, c.want)
			}
		}
		if got := ownerOnly(rootOf(t, now), rootOf(t, now)); len(got) != 0 {
			t.Errorf("%s: the same config twice is owner only: %v", c.want, got)
		}
	}
}

// The same setting in the other layout is the same setting.
func TestOwnerOnlyKnowsASettingInBothLayouts(t *testing.T) {
	for _, c := range [][2]string{
		{"server:\n  github-token: \"made-up\"\n", "github-token: \"made-up\"\n"},
		{"server:\n  remote-lookups: true\n", "remote-lookups: true\n"},
		{"requests:\n  passthrough-headers: true\n", "passthrough-headers: true\n"},
		{"oauth:\n  providers:\n    codex:\n      live-media-relay:\n        public-ip: \"192.0.2.7\"\n", "codex:\n  live-media-relay:\n    public-ip: \"192.0.2.7\"\n"},
	} {
		if got := ownerOnly(rootOf(t, c[0]), rootOf(t, c[1])); len(got) != 0 {
			t.Errorf("%q and %q: owner only = %v, want none", c[0], c[1], got)
		}
	}
}

// A switch that is off is the same as none, and other settings stay free.
func TestOwnerOnlyLeavesOtherSettingsToEveryoneWithTheRight(t *testing.T) {
	for _, c := range [][2]string{
		{"server:\n  remote-lookups: false\n", "routing:\n  strategy: round-robin\n"},
		{"requests:\n  passthrough-headers: false\n", "requests: {}\n"},
		{"plugins:\n  store-sources: []\n", "plugins:\n  enabled: true\n"},
		{"routing:\n  strategy: fill-first\n", "routing:\n  strategy: round-robin\n"},
		// these names count only where the gateway reads them
		{"plugins:\n  configs:\n    demo:\n      session-key: \"a\"\n      openapi-location: \"b\"\n", "plugins:\n  configs:\n    demo:\n      session-key: \"c\"\n      openapi-location: \"d\"\n"},
	} {
		if got := ownerOnly(rootOf(t, c[0]), rootOf(t, c[1])); len(got) != 0 {
			t.Errorf("%q to %q: owner only = %v, want none", c[0], c[1], got)
		}
	}
}
