// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package pluginhost

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/sdk/ay/session"
	"github.com/tanguc/ay-gateway/sdk/pluginapi"
	"gopkg.in/yaml.v3"
)

func pickFor(key string) pluginapi.SchedulerPickRequest {
	req := schedulerRequest("a")
	req.Options.Metadata = map[string]any{pluginapi.CallerScopeMetadataKey: session.CallerScope(key)}
	return req
}

func TestRetiredCallerIsRefusedOnceItsKeyIsGone(t *testing.T) {
	h := newHostWithRecords()
	h.runtimeConfig = &config.Config{}
	h.runtimeConfig.APIKeys = []string{"old-key", "other-key"}
	rejected := func(key string) bool {
		resp, handled, err := h.PickAuth(context.Background(), pickFor(key))
		if err != nil {
			t.Fatal(err)
		}
		return handled && resp.Reject
	}
	if h.HasScheduler() {
		t.Fatal("a host without plugins has a scheduler")
	}
	h.RetireCaller("old-key")
	if rejected("old-key") {
		t.Fatal("refused while the config still lists the key")
	}
	h.mu.Lock()
	h.runtimeConfig = &config.Config{}
	h.runtimeConfig.APIKeys = []string{"other-key"}
	h.mu.Unlock()
	if !h.HasScheduler() || !rejected("old-key") {
		t.Fatal("a request of a revoked key can still pick a credential")
	}
	if rejected("other-key") || rejected("") {
		t.Fatal("another caller is refused")
	}
}

func TestWaitPluginConfigTellsARefusalFromSuccess(t *testing.T) {
	var refuse atomic.Bool
	client := &lifecycleTestClient{call: func(context.Context, string, []byte) ([]byte, error) {
		if refuse.Load() {
			return nil, errors.New("bad config")
		}
		return lifecycleRegistrationResult(validTestPlugin("alpha"))
	}}
	h := NewForTest(&sequencePluginLoader{clients: []pluginClient{client}})
	t.Cleanup(h.ShutdownAll)
	dir, _ := makeVersionedPluginDir(t, "alpha", "1.0.0")
	cfg := func(value string) *config.Config {
		c := versionedPluginHostConfig(t, dir, "1.0.0")
		item := c.Plugins.Configs["alpha"]
		item.Raw.Content = append(item.Raw.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: "value"}, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: value})
		c.Plugins.Configs["alpha"] = item
		c.APIKeys = []string{value}
		return c
	}
	is := func(value string) func(*config.Config) bool {
		return func(c *config.Config) bool { return len(c.APIKeys) == 1 && c.APIKeys[0] == value }
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	h.ApplyConfig(ctx, cfg("one"))
	if err := h.WaitPluginConfig(ctx, "alpha", is("one")); err != nil || !h.PluginCurrent("alpha") {
		t.Fatalf("err = %v, current = %v", err, h.PluginCurrent("alpha"))
	}
	refuse.Store(true)
	h.ApplyConfig(ctx, cfg("two"))
	if err := h.WaitPluginConfig(ctx, "alpha", is("two")); !errors.Is(err, ErrPluginConfigRefused) {
		t.Fatalf("err = %v, want a refusal", err)
	}
	if h.PluginCurrent("alpha") {
		t.Fatal("a plugin that refused its config counts as current")
	}
	refuse.Store(false)
	h.ApplyConfig(ctx, cfg("one"))
	if err := h.WaitPluginConfig(ctx, "alpha", is("one")); err != nil || !h.PluginCurrent("alpha") {
		t.Fatalf("after going back: %v", err)
	}
	short, stop := context.WithTimeout(ctx, 50*time.Millisecond)
	defer stop()
	if err := h.WaitPluginConfig(short, "alpha", is("never")); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want a timeout", err)
	}
}
