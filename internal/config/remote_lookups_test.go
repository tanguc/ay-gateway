package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Nothing is fetched unless a config asks for it.
func TestRemoteLookupsAreOffByDefault(t *testing.T) {
	example, err := os.ReadFile(filepath.Join("..", "..", "config.example.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	for name, raw := range map[string]string{
		"empty flat":  "port: 8317\n",
		"empty v8":    "config-version: 8\n",
		"the example": string(example),
	} {
		cfg, err := ParseConfigBytes([]byte(raw))
		if err != nil {
			t.Fatalf("%s: ParseConfigBytes: %v", name, err)
		}
		if cfg.RemoteLookups {
			t.Fatalf("%s: RemoteLookups = true, want false", name)
		}
	}
}

func TestRemoteLookupsAreReadFromBothLayouts(t *testing.T) {
	for name, raw := range map[string]string{
		"flat": "remote-lookups: true\n",
		"v8":   "config-version: 8\nserver:\n  remote-lookups: true\n",
	} {
		cfg, err := ParseConfigBytes([]byte(raw))
		if err != nil {
			t.Fatalf("%s: ParseConfigBytes: %v", name, err)
		}
		if !cfg.RemoteLookups {
			t.Fatalf("%s: RemoteLookups = false, want true", name)
		}
	}
}

// A flat config that turned the lookups on keeps them on when it is saved in the v8 layout.
func TestRemoteLookupsMoveUnderServerOnSave(t *testing.T) {
	saved, _, _, err := NormalizeConfigLayoutSilent([]byte("port: 8317\nremote-lookups: true\n"), true)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(saved), "server:\n") || !strings.Contains(string(saved), "\n  remote-lookups: true\n") {
		t.Fatalf("server.remote-lookups is not in the saved file:\n%s", saved)
	}
	if strings.HasPrefix(string(saved), "remote-lookups:") || strings.Contains(string(saved), "\nremote-lookups:") {
		t.Fatalf("the flat spelling is still in the saved file:\n%s", saved)
	}
	cfg, err := ParseConfigBytes(saved)
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.RemoteLookups {
		t.Fatal("RemoteLookups = false after the save, want true")
	}
}
