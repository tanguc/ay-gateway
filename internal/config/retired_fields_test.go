package config

import (
	"bytes"
	"strings"
	"testing"

	log "github.com/sirupsen/logrus"
)

func TestOldControlPanelSettingsAreIgnored(t *testing.T) {
	var logged bytes.Buffer
	out, level := log.StandardLogger().Out, log.GetLevel()
	log.SetOutput(&logged)
	log.SetLevel(log.InfoLevel)
	retiredNoted.Store(false)
	t.Cleanup(func() { log.SetOutput(out); log.SetLevel(level) })

	for name, data := range map[string]string{
		"v8":  "config-version: 8\nmanagement:\n  allow-remote: true\n  disable-control-panel: false\n  disable-auto-update-panel: true\n  panel-github-repository: \"https://github.com/acme/panel\"\n",
		"0.6": "remote-management:\n  allow-remote: true\n  disable-control-panel: true\n  panel-github-repository: \"https://github.com/acme/panel\"\n",
	} {
		cfg, err := ParseConfigBytes([]byte(data))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !cfg.RemoteManagement.AllowRemote {
			t.Fatalf("%s: the settings next to the old ones are lost", name)
		}
	}
	if err := ValidateV8Config([]byte("config-version: 8\nmanagement:\n  allow-remote: true\n  disable-control-panel: true\n")); err != nil {
		t.Fatalf("a v8 config with an old setting is refused: %v", err)
	}
	if got := strings.Count(logged.String(), "disable-control-panel"); got != 1 {
		t.Fatalf("%d lines about the old settings, want 1:\n%s", got, logged.String())
	}
	if strings.Contains(logged.String(), "level=warning") || strings.Contains(logged.String(), "level=error") {
		t.Fatalf("the old settings are more than an info line:\n%s", logged.String())
	}

	saved, changed, archived, err := NormalizeConfigLayoutSilent([]byte("remote-management:\n  allow-remote: true\n  disable-control-panel: true\n  panel-github-repository: \"https://github.com/acme/panel\"\n"), true)
	if err != nil || !changed {
		t.Fatalf("changed = %v, err = %v", changed, err)
	}
	if len(archived) != 0 || strings.Contains(string(saved), "panel") {
		t.Fatalf("a save keeps the old settings: %v\n%s", archived, saved)
	}
	if !strings.Contains(string(saved), "allow-remote: true") {
		t.Fatalf("a save lost a setting:\n%s", saved)
	}
}
