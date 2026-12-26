// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	internalconfig "github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/registry"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
	aysession "github.com/tanguc/ay-gateway/sdk/ay/session"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
	"github.com/tanguc/ay-gateway/sdk/pluginapi"
)

const orderModel = "order-model"

type orderSetup struct {
	*Manager
	t   *testing.T
	cfg *internalconfig.Config
}

// newOrderSetup has the plans a and b, the bought keys k1 (rank 1) and k2 (rank
// 2) of one address, and out, which is in no list.
func newOrderSetup(t *testing.T, selector Selector) *orderSetup {
	t.Helper()
	s := &orderSetup{NewManager(nil, selector, nil), t, &internalconfig.Config{}}
	s.executors["claude"], s.executors["codex"] = schedulerTestExecutor{}, schedulerTestExecutor{}
	key := func(id, priority string) *Auth {
		return &Auth{ID: id, Provider: "claude", Attributes: map[string]string{"api_key": "sk-" + id, "base_url": "https://api.example.com", "priority": priority}}
	}
	for _, a := range []*Auth{
		{ID: "a", Provider: "claude"},
		{ID: "b", Provider: "codex", Attributes: map[string]string{"priority": "5"}},
		key("k1", "0"), key("k2", "-1"),
		{ID: "out", Provider: "claude", Attributes: map[string]string{"priority": "9"}},
	} {
		a.Status = StatusActive
		registry.GetGlobalRegistry().RegisterClient(a.ID, a.Provider, []*registry.ModelInfo{{ID: orderModel}})
		t.Cleanup(func() { registry.GetGlobalRegistry().UnregisterClient(a.ID) })
		if _, err := s.Register(WithSkipPersist(context.Background()), a); err != nil {
			t.Fatal(err)
		}
	}
	return s
}

// lead gives a client key of its own the accounts, so that others can follow it.
func (s *orderSetup) lead(name, order string, accounts ...string) {
	s.t.Helper()
	entry := internalconfig.KeyOrder{Name: name, Order: order}
	for _, one := range accounts {
		id, share, shared := strings.Cut(one, "=")
		account := internalconfig.KeyAccount{ID: id}
		if shared {
			n := 0
			fmt.Sscan(share, &n)
			account.Share = &n
		}
		entry.Accounts = append(entry.Accounts, account)
	}
	s.put(entry, "own-"+name)
}

// key has a client key follow another one.
func (s *orderSetup) key(key, leader string) {
	s.put(internalconfig.KeyOrder{Name: key, SameAs: leader}, key)
}

func (s *orderSetup) put(entry internalconfig.KeyOrder, key string) {
	s.cfg.KeyAccounts = append(slices.DeleteFunc(slices.Clone(s.cfg.KeyAccounts), func(k internalconfig.KeyOrder) bool { return k.Name == entry.Name }), entry)
	s.cfg.ManagedKeys = append(slices.DeleteFunc(slices.Clone(s.cfg.ManagedKeys), func(k internalconfig.ManagedKey) bool { return k.Name == entry.Name }),
		internalconfig.ManagedKey{ID: key, Name: entry.Name, Keys: []internalconfig.ManagedKeyValue{{Key: key}}})
	s.SetConfigSnapshot(s.cfg)
}

// calm makes the last change of the orders old, so that nothing waits.
func (s *orderSetup) calm() {
	if orders := s.keyOrders.Load(); orders != nil {
		for _, order := range orders.byScope {
			order.changed = time.Time{}
		}
	}
}

func keyOpts(key string) ayexecutor.Options {
	return ayexecutor.Options{Metadata: map[string]any{ayexecutor.CallerScopeMetadataKey: aysession.CallerScope(key)}}
}

func (s *orderSetup) pick(opts ayexecutor.Options, tried ...string) string {
	set := map[string]struct{}{}
	for _, id := range tried {
		set[id] = struct{}{}
	}
	auth, _, _, err := s.pickNextMixed(context.Background(), []string{"claude", "codex"}, orderModel, opts, set)
	if err != nil {
		return "none"
	}
	return auth.ID
}

func (s *orderSetup) rest(id string) {
	s.t.Helper()
	until := time.Now().Add(time.Hour)
	a, _ := s.GetByID(id)
	a.Unavailable, a.NextRetryAfter, a.Quota = true, until, QuotaState{Exceeded: true, NextRecoverAt: until}
	if _, err := s.Update(WithSkipPersist(context.Background()), a); err != nil {
		s.t.Fatal(err)
	}
}

func (s *orderSetup) count(key string, n int) map[string]int {
	got := map[string]int{}
	for range n {
		got[s.pick(keyOpts(key))]++
	}
	return got
}

func TestAKeyNeverLeavesItsAccounts(t *testing.T) {
	plugin := func(s *orderSetup) { s.SetPluginScheduler(&barringScheduler{}) }
	for name, prepare := range map[string]func(*orderSetup){
		"no plugin":     func(*orderSetup) {},
		"plugin allows": plugin,
		"plugin picks":  func(s *orderSetup) { s.SetPluginScheduler(pickingScheduler("out")) },
		"plugin hands on": func(s *orderSetup) {
			s.SetPluginScheduler(delegatingScheduler(pluginapi.SchedulerBuiltinFillFirst))
		},
	} {
		for _, selector := range []Selector{&RoundRobinSelector{}, &FillFirstSelector{}, &WeightedRoundRobinSelector{}, NewSessionAffinitySelector(&FillFirstSelector{})} {
			t.Run(fmt.Sprintf("%s/%T", name, selector), func(t *testing.T) {
				s := newOrderSetup(t, selector)
				prepare(s)
				s.lead("p", "in-turn", "a", "b")
				s.lead("empty", "fill-first")
				s.key("key-1", "p")
				s.key("key-empty", "empty")
				s.key("key-gone", "nowhere")
				s.calm()
				for range 20 {
					if got := s.pick(keyOpts("key-1")); got != "a" && got != "b" {
						t.Fatalf("picked %s", got)
					}
				}
				if got := s.pick(keyOpts("key-1"), "a", "b"); got != "none" {
					t.Fatalf("after all of its accounts were tried it picked %s", got)
				}
				for _, key := range []string{"key-empty", "key-gone"} {
					if got := s.pick(keyOpts(key)); got != "none" {
						t.Fatalf("%s picked %s", key, got)
					}
				}
				pinned := keyOpts("key-1")
				pinned.Metadata[ayexecutor.PinnedAuthMetadataKey] = "out"
				if got := s.pick(pinned); got != "none" {
					t.Fatalf("a pinned request picked %s", got)
				}
				for _, provider := range []string{"claude", "codex"} {
					auth, err := s.SelectAuth(context.Background(), provider, orderModel, keyOpts("key-1"))
					if err == nil && auth.ID != "a" && auth.ID != "b" {
						t.Fatalf("SelectAuth picked %s", auth.ID)
					}
					if auth, _, err = s.pickNext(context.Background(), provider, orderModel, keyOpts("key-1"), nil); err == nil && auth.ID != "a" && auth.ID != "b" {
						t.Fatalf("pickNext picked %s", auth.ID)
					}
				}
				if s.HasAlternativeTargetForModel(context.Background(), []string{"claude"}, orderModel, keyOpts("key-1"), "a") {
					t.Fatal("an account outside the list counts as an alternative")
				}
				// the key in the context counts where a request has no scope
				ctx := coreusage.WithAPIKey(context.Background(), "key-gone")
				if auth, _, _, err := s.pickNextMixed(ctx, []string{"claude"}, orderModel, ayexecutor.Options{}, nil); err == nil {
					t.Fatalf("without a scope it picked %s", auth.ID)
				}
			})
		}
	}
}

type pickingScheduler string

func (p pickingScheduler) PickAuth(context.Context, pluginapi.SchedulerPickRequest) (pluginapi.SchedulerPickResponse, bool, error) {
	return pluginapi.SchedulerPickResponse{Handled: true, AuthID: string(p)}, true, nil
}

type delegatingScheduler string

func (p delegatingScheduler) PickAuth(context.Context, pluginapi.SchedulerPickRequest) (pluginapi.SchedulerPickResponse, bool, error) {
	return pluginapi.SchedulerPickResponse{Handled: true, DelegateBuiltin: string(p)}, true, nil
}

func TestAKeyWithoutAnOrderKeepsTheRoutingOfTheGateway(t *testing.T) {
	s := newOrderSetup(t, &FillFirstSelector{})
	s.lead("p", "fill-first", "a")
	s.key("key-1", "p")
	s.calm()
	if got := s.pick(keyOpts("someone")); got != "out" {
		t.Fatalf("picked %s, the highest priority is out", got)
	}
	if got := s.pick(keyOpts("key-1")); got != "a" {
		t.Fatalf("the key with an order picked %s", got)
	}
}

func TestTheOrderOfAKey(t *testing.T) {
	s := newOrderSetup(t, &WeightedRoundRobinSelector{})
	s.lead("fill", "fill-first", "a", "b", "k2")
	s.key("fill-key", "fill")
	s.lead("turn", "in-turn", "a", "b")
	s.key("turn-key", "turn")
	s.lead("share", "by-share", "a=80", "b=20")
	s.key("share-key", "share")
	s.calm()

	if got := s.count("fill-key", 10); got["a"] != 10 {
		t.Errorf("fill-first: %v", got)
	}
	if got := s.pick(keyOpts("fill-key"), "a"); got != "b" {
		t.Errorf("after a was refused it is %s", got)
	}
	if got := s.count("turn-key", 10); got["a"] != 5 || got["b"] != 5 {
		t.Errorf("in-turn: %v", got)
	}
	if got := s.count("share-key", 100); got["a"] != 80 || got["b"] != 20 {
		t.Errorf("by-share: %v", got)
	}
	s.rest("a")
	for _, key := range []string{"fill-key", "turn-key", "share-key"} {
		if got := s.count(key, 10); got["b"] != 10 {
			t.Errorf("%s with a at its limit: %v", key, got)
		}
	}
	s.rest("b")
	if got := s.pick(keyOpts("fill-key")); got != "k2" {
		t.Errorf("the last of the list is %s", got)
	}
	if got := s.pick(keyOpts("turn-key")); got != "none" {
		t.Errorf("with all at their limit it is %s", got)
	}
}

func TestKeysOfOneAddressGoByRank(t *testing.T) {
	for _, c := range []struct {
		order    string
		accounts []string
		want     map[string]int
		without  map[string]int // with k1 at its limit
	}{
		// the list has them the wrong way round
		{"fill-first", []string{"k2", "a", "k1"}, map[string]int{"k1": 100}, map[string]int{"k2": 100}},
		{"in-turn", []string{"a", "k1", "k2"}, map[string]int{"a": 50, "k1": 50}, map[string]int{"a": 50, "k2": 50}},
		{"by-share", []string{"a=40", "k1=30", "k2=30"}, map[string]int{"a": 40, "k1": 60}, map[string]int{"a": 40, "k2": 60}},
		// a share of 0 leaves a key out, also when the one it stands next to is gone
		{"by-share", []string{"a=40", "k1=60", "k2=0"}, map[string]int{"a": 40, "k1": 60}, map[string]int{"a": 100}},
		{"by-share", []string{"a=40", "k1=0", "k2=60"}, map[string]int{"a": 40, "k2": 60}, map[string]int{"a": 40, "k2": 60}},
	} {
		t.Run(c.order+strings.Join(c.accounts, ","), func(t *testing.T) {
			s := newOrderSetup(t, &RoundRobinSelector{})
			s.lead("p", c.order, c.accounts...)
			s.key("key-1", "p")
			s.calm()
			if got := s.count("key-1", 100); !maps.Equal(got, c.want) {
				t.Errorf("got %v, want %v", got, c.want)
			}
			s.rest("k1")
			got := s.count("key-1", 100)
			if c.order == "fill-first" {
				if got["k2"] != 100 && got["a"] != 100 {
					t.Errorf("k1 at its limit: %v", got)
				}
			} else if !maps.Equal(got, c.without) {
				t.Errorf("k1 at its limit: got %v, want %v", got, c.without)
			}
		})
	}
}

func TestSessionsOfAKeyWithAnOrder(t *testing.T) {
	for _, rebind := range []string{SessionAffinityRebindOnAny, SessionAffinityRebindOnNever} {
		t.Run(rebind, func(t *testing.T) {
			s := newOrderSetup(t, NewSessionAffinitySelectorWithConfig(SessionAffinityConfig{Fallback: &RoundRobinSelector{}, RebindOn: rebind}))
			s.lead("p", "by-share", "a=50", "b=50")
			s.key("key-1", "p")
			s.calm()
			opts := func() ayexecutor.Options {
				o := keyOpts("key-1")
				o.Headers = http.Header{"Session-Id": {"conversation-1"}}
				return o
			}
			first := s.pick(opts())
			for range 10 {
				if got := s.pick(opts()); got != first {
					t.Fatalf("the session went from %s to %s", first, got)
				}
			}
			other := map[string]string{"a": "b", "b": "a"}[first]
			s.lead("p", "by-share", first+"=1", other+"=99")
			s.calm()
			for range 10 {
				if got := s.pick(opts()); got != first {
					t.Fatalf("new shares moved the session from %s to %s", first, got)
				}
			}
			s.lead("p", "by-share", other+"=100")
			s.calm()
			if got := s.pick(opts()); got != other {
				t.Fatalf("%s left the list, and the session is on %s", first, got)
			}
			if got := s.pick(opts()); got != other {
				t.Fatalf("the session is on %s now", got)
			}
		})
	}
}

// A conversation keeps its account when its key gets an order, follows another
// key or stops doing so, as long as the account stays in reach.
func TestASessionStaysWhileItsKeyChangesLists(t *testing.T) {
	s := newOrderSetup(t, NewSessionAffinitySelector(&FillFirstSelector{}))
	s.cfg.ManagedKeys = internalconfig.ManagedKeys{{ID: "k", Name: "k", Keys: []internalconfig.ManagedKeyValue{{Key: "k"}}}}
	s.SetConfigSnapshot(s.cfg)
	pick := func() string {
		o := keyOpts("k")
		o.Headers = http.Header{"Session-Id": {"conversation-2"}}
		return s.pick(o)
	}
	first := pick()
	if first != "out" {
		t.Fatalf("the gateway's order picked %s", first)
	}
	s.lead("lead", "by-share", "a=99", "out=1")
	for name, entry := range map[string]internalconfig.KeyOrder{
		"an order of its own": {Name: "k", Order: "in-turn", Accounts: []internalconfig.KeyAccount{{ID: "a"}, {ID: "b"}, {ID: "out"}}},
		"another key":         {Name: "k", SameAs: "lead"},
	} {
		s.put(entry, "k")
		s.calm()
		for range 5 {
			if got := pick(); got != first {
				t.Fatalf("%s moved the session to %s", name, got)
			}
		}
	}
	// it follows, so it loses the account with the key it follows
	s.key("k", "lead")
	s.lead("lead", "by-share", "a=100")
	s.calm()
	if got := pick(); got != "a" {
		t.Fatalf("the account was taken away, and the session is on %s", got)
	}
}

func TestFollowersShareTheTurnsOfTheirKey(t *testing.T) {
	s := newOrderSetup(t, &RoundRobinSelector{})
	s.lead("p", "in-turn", "a", "b")
	s.key("key-1", "p")
	s.key("key-2", "p")
	s.calm()
	first, second := s.pick(keyOpts("key-1")), s.pick(keyOpts("key-2"))
	if third := s.pick(keyOpts("own-p")); first == second || third != first {
		t.Fatalf("picked %s, %s, %s", first, second, third)
	}
	// and with a config that has all of it at once, as at the start
	fresh := newOrderSetup(t, &RoundRobinSelector{})
	fresh.SetConfigSnapshot(s.cfg)
	first, second = fresh.pick(keyOpts("key-1")), fresh.pick(keyOpts("key-2"))
	if third := fresh.pick(keyOpts("own-p")); first == second || third != first {
		t.Fatalf("at the start picked %s, %s, %s", first, second, third)
	}
	// an entry without its key in managed-keys has no effect
	s.cfg.ManagedKeys = nil
	s.SetConfigSnapshot(s.cfg)
	if got := s.pick(keyOpts("own-p")); got != "out" {
		t.Fatalf("an entry without a key picked %s", got)
	}
}

func TestAKeyWaitsForItsPinAfterAChange(t *testing.T) {
	s := newOrderSetup(t, &RoundRobinSelector{})
	plugin := &lateScheduler{barred: "b", until: time.Now().Add(150 * time.Millisecond)}
	s.SetPluginScheduler(plugin)
	s.lead("p", "fill-first", "a")
	s.key("key-1", "p")
	s.lead("p", "fill-first", "b")
	if got := s.pick(keyOpts("key-1")); got != "b" {
		t.Fatalf("picked %s", got)
	}
	plugin.until = time.Now().Add(time.Hour)
	s.calm()
	start := time.Now()
	if got := s.pick(keyOpts("key-1")); got != "none" || time.Since(start) > time.Second {
		t.Fatalf("picked %s after %s", got, time.Since(start))
	}
}

type lateScheduler struct {
	barred string
	until  time.Time
}

func (l *lateScheduler) PickAuth(context.Context, pluginapi.SchedulerPickRequest) (pluginapi.SchedulerPickResponse, bool, error) {
	if time.Now().Before(l.until) {
		return pluginapi.SchedulerPickResponse{ExcludeCandidates: []string{l.barred}}, false, nil
	}
	return pluginapi.SchedulerPickResponse{}, false, nil
}

func TestThePreviewOfAKeyWithAnOrder(t *testing.T) {
	s := newOrderSetup(t, &RoundRobinSelector{})
	s.lead("p", "fill-first", "b", "a")
	s.key("key-1", "p")
	s.calm()
	p := s.PreviewPick(context.Background(), "account-scope", []string{"claude", "codex"}, orderModel, keyOpts("key-1"))
	if !slices.Equal(p.Answers, []string{"b"}) || p.Strategy != "fill-first" || p.Out["out"].Reason != OutNotListed || p.Out["a"].Reason != OutLowerPriority {
		t.Fatalf("%+v", p)
	}
}

func BenchmarkPickWithoutAnOrder(b *testing.B) {
	for _, orders := range []int{0, 1} {
		b.Run(fmt.Sprintf("orders=%d", orders), func(b *testing.B) {
			m := NewManager(nil, &RoundRobinSelector{}, nil)
			m.executors["claude"] = schedulerTestExecutor{}
			for i := range 20 {
				id := fmt.Sprintf("bench-%d", i)
				registry.GetGlobalRegistry().RegisterClient(id, "claude", []*registry.ModelInfo{{ID: orderModel}})
				defer registry.GetGlobalRegistry().UnregisterClient(id)
				_, _ = m.Register(WithSkipPersist(context.Background()), &Auth{ID: id, Provider: "claude", Status: StatusActive})
			}
			if orders > 0 {
				m.SetConfigSnapshot(&internalconfig.Config{SDKConfig: internalconfig.SDKConfig{
					KeyAccounts: internalconfig.KeyAccounts{{Name: "x", Accounts: []internalconfig.KeyAccount{{ID: "bench-1"}}}},
					ManagedKeys: internalconfig.ManagedKeys{{ID: "x", Name: "x", Keys: []internalconfig.ManagedKeyValue{{Key: "x"}}}},
				}})
			}
			for b.Loop() {
				if _, _, _, err := m.pickNextMixed(context.Background(), []string{"claude"}, orderModel, keyOpts("someone"), nil); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
