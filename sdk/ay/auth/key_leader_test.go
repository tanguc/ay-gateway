// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	internalconfig "github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/consumers"
)

// leaderConfig has tail follow lead. Both pins have a and b, unless lead's was
// changed by hand.
func leaderConfig(t *testing.T, order string, lead ...string) *internalconfig.Config {
	t.Helper()
	own := ""
	if order != "gateway" {
		own = "\n    - {name: lead, order: " + order + ", accounts: [{id: a}, {id: b}]}"
	}
	pin := ""
	if len(lead) > 0 {
		pin = fmt.Sprintf("\n        lead: {credentials: [%s], client_keys_sha256: [%s]}", strings.Join(lead, ", "), consumers.Sum("lead-key"))
	}
	cfg, err := internalconfig.ParseConfigBytes([]byte(`config-version: 8
access:
  managed-keys:
    - {id: "01", name: lead, keys: [{key: lead-key}]}
    - {id: "02", name: tail, keys: [{key: tail-key}]}
  key-accounts:
    - {name: tail, same-as: lead}` + own + `
plugins:
  enabled: true
  configs:
    account-scope:
      enabled: true
      default_scope: main
      pins:
        tail: {credentials: [a, b], client_keys_sha256: [` + consumers.Sum("tail-key") + `]}` + pin + "\n"))
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

func TestAFollowerIsHeldToThePinOfItsLeader(t *testing.T) {
	for _, order := range []string{"gateway", "fill-first", "in-turn"} {
		for name, selector := range map[string]func() Selector{
			"in turn":  func() Selector { return &RoundRobinSelector{} },
			"sessions": func() Selector { return NewSessionAffinitySelector(&RoundRobinSelector{}) },
		} {
			t.Run(order+"/"+name, func(t *testing.T) {
				s := newOrderSetup(t, selector())
				use := func(lead ...string) {
					s.SetConfigSnapshot(leaderConfig(t, order, lead...))
					s.calm()
					for _, leader := range s.keyOrders.Load().leaders {
						leader.changed = time.Time{}
					}
				}
				count := func(n int) map[string]int {
					got := map[string]int{}
					for i := range n {
						request := keyOpts("tail-key")
						request.Headers = http.Header{"Session-Id": {fmt.Sprintf("conversation-%d", i)}}
						got[s.pick(request)]++
					}
					return got
				}
				use("a", "b")
				if got := count(20); got["a"]+got["b"] != 20 {
					t.Fatalf("with the same pins: %v", got)
				}
				for lost, left := range map[string]string{"a": "b", "b": "a"} {
					use(left)
					if got := count(20); got[left] != 20 {
						t.Errorf("the pin of its leader lost %s: %v", lost, got)
					}
					auth, _, _ := s.pickNext(context.Background(), map[string]string{"a": "claude", "b": "codex"}[lost], orderModel, keyOpts("tail-key"), nil)
					if auth != nil {
						t.Errorf("pickNext picked %s", auth.ID)
					}
				}
				use()
				if got := count(5); got["none"] != 5 {
					t.Errorf("without a pin of its leader: %v", got)
				}
			})
		}
	}
}

// The plugin gets a change a moment after the routing. A request in between
// waits for it, as with an order.
func TestAFollowerWaitsForThePinOfItsLeader(t *testing.T) {
	s := newOrderSetup(t, &RoundRobinSelector{})
	s.SetConfigSnapshot(leaderConfig(t, "gateway", "a"))
	missing := &Error{Code: "auth_not_found"}
	if !s.orderSettles(context.Background(), keyOpts("tail-key"), orderModel, nil, missing) {
		t.Error("it does not wait after a change")
	}
	s.SetConfigSnapshot(leaderConfig(t, "gateway", "gone"))
	if s.orderSettles(context.Background(), keyOpts("tail-key"), orderModel, nil, missing) {
		t.Error("it waits for an account that is not there")
	}
	s.SetConfigSnapshot(leaderConfig(t, "gateway", "a"))
	for _, leader := range s.keyOrders.Load().leaders {
		leader.changed = time.Time{}
	}
	s.SetConfigSnapshot(leaderConfig(t, "gateway", "a"))
	if s.orderSettles(context.Background(), keyOpts("tail-key"), orderModel, nil, missing) {
		t.Error("another change of the config makes it wait")
	}
}
