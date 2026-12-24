// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package tries

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/kvstore"
)

// memoryKV is the part of the local store that is used here.
type memoryKV struct {
	kvstore.KVClient
	data map[string][]byte
	sets int
	fail error
}

func (m *memoryKV) KVSet(_ context.Context, key string, value []byte, _ kvstore.KVSetOptions) (bool, error) {
	if m.fail != nil {
		return false, m.fail
	}
	m.sets++
	m.data[key] = value
	return true, nil
}

func (m *memoryKV) KVMGet(_ context.Context, keys ...string) ([][]byte, []bool, error) {
	if m.fail != nil {
		return nil, nil, m.fail
	}
	values, found := make([][]byte, len(keys)), make([]bool, len(keys))
	for i, key := range keys {
		values[i], found[i] = m.data[key]
	}
	return values, found, nil
}

func newStore(kv *memoryKV) *Store {
	return &Store{client: func() (kvstore.KVClient, bool) { return kv, kv != nil }}
}

func all(t *testing.T, s *Store) []Request {
	t.Helper()
	list, err := s.List(context.Background(), Kept, func(Request) bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	return list
}

func TestTriesAreKeptInOrder(t *testing.T) {
	s := newStore(nil)
	s.SetNames(map[string]string{consumers.Sum("secret-key"): "acme"})
	ctx, c := s.Start(context.Background(), "id-1", "secret-key", "m", true)
	if From(ctx) != c || From(context.Background()) != nil {
		t.Fatal("the context has another collector")
	}
	c.Begin()
	c.Fail("a", "claude", "m1", Error{Kind: "timeout", Status: 504})
	c.Begin()
	c.Fail("b", "codex", "m2", Error{Kind: "sign_in"})
	c.Begin()
	c.Answer("c", "codex", "m2")
	c.End(nil, false)
	c.End(&Error{Kind: "other"}, false) // a second end changes nothing
	c.Fail("d", "codex", "m2", Error{})

	list := all(t, s)
	if len(list) != 1 {
		t.Fatalf("%+v", list)
	}
	r := list[0]
	if r.ID != "id-1" || r.Consumer != "acme" || r.Model != "m" || !r.Stream || r.Result != Worked || r.Error != nil || len(r.Tries) != 3 {
		t.Fatalf("%+v", r)
	}
	for i, want := range []string{"a", "b", "c"} {
		if r.Tries[i].Account != want || r.Tries[i].Started.IsZero() || (r.Tries[i].Error == nil) != (i == 2) {
			t.Errorf("try %d = %+v", i, r.Tries[i])
		}
	}
}

func TestOnlyRequestsWithAFailedTryAreKept(t *testing.T) {
	s := newStore(nil)
	start := func() *Collector { _, c := s.Start(context.Background(), "", "", "m", false); return c }
	c := start()
	c.Answer("a", "claude", "m")
	c.End(nil, false)
	c = start()
	c.End(nil, true)
	if list := all(t, s); len(list) != 0 {
		t.Fatalf("%+v", list)
	}

	c = start()
	c.Fail("a", "claude", "m", Error{Kind: "timeout"})
	c.End(nil, true)
	c = start()
	c.Answer("a", "claude", "m")
	c.Fail("a", "claude", "m", Error{Kind: "network"})
	c.Broken(Error{Kind: "network"})
	c.End(nil, true) // the client hung up after the error
	c = start()
	for range maxTries + 3 {
		c.Fail("a", "claude", strings.Repeat("m", 1000), Error{Kind: "timeout"})
	}
	c.End(&Error{Kind: "overloaded"}, false)
	list := all(t, s)
	if len(list) != 3 || list[2].Result != Canceled || list[1].Result != Failed || list[1].Error.Kind != "network" {
		t.Fatalf("%+v", list)
	}
	if r := list[0]; len(r.Tries) != maxTries || r.LeftOut != 3 || r.Tries[0].Model != "" || r.Error.Kind != "overloaded" {
		t.Errorf("%d tries, %d left out, %v", len(r.Tries), r.LeftOut, r.Error)
	}
	var none *Collector
	none.Begin()
	none.Fail("a", "", "", Error{})
	none.Answer("a", "", "")
	none.Broken(Error{})
	none.End(nil, false)
}

func TestEqualRefusalsAreOneEntry(t *testing.T) {
	kv := &memoryKV{data: map[string][]byte{}}
	s := newStore(kv)
	limit := Error{Kind: "key_rule", Status: 429, Code: "daily_token_limit_reached"}
	for range 1000 {
		s.Refused("", "acme", "m", limit)
	}
	s.Refused("", "acme", "m", Error{Kind: "key_rule", Status: 429, Code: "monthly_token_limit_reached"})
	s.Refused("", "other", "m", limit)
	s.Refused("", "acme", "m", limit)
	if err := s.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	list := all(t, s)
	if len(list) != 3 || kv.sets != 3 {
		t.Fatalf("%d entries, %d writes", len(list), kv.sets)
	}
	if r := list[0]; r.Count != 1001 || r.Consumer != "acme" || r.Result != Refused || !r.First.Before(r.Time) || r.Tries == nil {
		t.Errorf("%+v", r)
	}

	// the next process goes on counting, also before it has read the store
	s = newStore(kv)
	s.Refused("", "acme", "m", limit)
	list = all(t, s)
	if len(list) != 3 || list[0].Count != 1002 || !list[0].First.Before(list[0].Time) {
		t.Errorf("after a restart: %d entries, %+v", len(list), list[0])
	}
}

func TestAClientCannotFillTheStoreWithModelNames(t *testing.T) {
	s := newStore(nil)
	for i := range 300 {
		s.Refused("", "acme", fmt.Sprint("m", i), Error{Kind: "unknown_model"})
	}
	s.Refused("", "acme", "sk-ant-api03-"+strings.Repeat("aB3dE5fG7h", 6), Error{Kind: "key_rule"})
	list := all(t, s)
	if len(list) != maxModels+2 {
		t.Fatalf("%d entries", len(list))
	}
	if list[0].Model != "" || list[1].Model != "" || list[1].Count != 300-maxModels {
		t.Errorf("%+v %+v", list[0], list[1])
	}
}

func fail(s *Store, consumer string) {
	s.add("", Request{Time: time.Now(), Consumer: consumer, Result: Failed, Error: &Error{Kind: "timeout"}})
}

func TestAFullStoreDropsFromTheConsumerWithTheMost(t *testing.T) {
	s := newStore(nil)
	fail(s, "quiet")
	for range 2 * Kept {
		fail(s, "loud")
	}
	list := all(t, s)
	slots := map[int]bool{}
	for _, r := range list {
		slots[r.slot] = true
	}
	if len(list) != Kept || len(slots) != Kept || list[Kept-1].Consumer != "quiet" {
		t.Errorf("%d requests in %d slots, the oldest of %q", len(list), len(slots), list[len(list)-1].Consumer)
	}
}

func TestRequestsOutliveARestart(t *testing.T) {
	kv := &memoryKV{data: map[string][]byte{}}
	s := newStore(kv)
	fail(s, "one")
	fail(s, "two")
	kv.fail = errors.New("disk")
	if s.Flush(context.Background()) == nil {
		t.Fatal("no error")
	}
	kv.fail = nil
	if err := s.Flush(context.Background()); err != nil || kv.sets != 2 {
		t.Fatal(err, kv.sets)
	}
	if err := s.Flush(context.Background()); err != nil || kv.sets != 2 {
		t.Errorf("saved again: %v, %d writes", err, kv.sets)
	}
	kv.data[slotKey(7)] = []byte(`{"time":"2026-01-02T03:04:05Z","result":"refused"}`)
	kv.data[slotKey(8)] = []byte(`broken`)

	s = newStore(kv)
	fail(s, "three") // before anything was read
	list := all(t, s)
	if len(list) != 3 || list[0].Consumer != "three" || list[2].Consumer != "one" {
		t.Fatalf("%+v", list)
	}
	if list[0].slot == list[1].slot || list[0].slot == list[2].slot {
		t.Error("two requests share a slot")
	}
	if err := s.Flush(context.Background()); err != nil || kv.sets != 3 {
		t.Errorf("%v, %d writes for one new request", err, kv.sets)
	}
	kv.fail = errors.New("disk")
	if _, err := newStore(kv).List(context.Background(), 1, func(Request) bool { return true }); err == nil {
		t.Error("a store that cannot be read looks empty")
	}
}

func TestARepeatDuringASaveIsSavedToo(t *testing.T) {
	kv := &memoryKV{data: map[string][]byte{}}
	s := newStore(kv)
	var timers []func()
	s.after = func(_ time.Duration, f func()) { timers = append(timers, f) }
	s.Refused("", "acme", "m", Error{Kind: "no_account"})
	s.Refused("", "acme", "m", Error{Kind: "no_account"})
	if len(timers) != 1 {
		t.Fatalf("%d timers", len(timers))
	}
	kv.fail = errors.New("disk")
	timers[0]()
	kv.fail = nil
	s.Refused("", "acme", "m", Error{Kind: "no_account"})
	if len(timers) != 2 {
		t.Fatalf("%d timers after a failed save", len(timers))
	}
	timers[1]()
	if list := all(t, newStore(kv)); len(list) != 1 || list[0].Count != 3 {
		t.Errorf("%+v", list)
	}
}

func TestARequestThatIsStartedAgainIsOne(t *testing.T) {
	for name, c := range map[string]struct {
		run  func(ctx context.Context, s *Store, release func())
		want string
	}{
		"the second run works": {func(ctx context.Context, s *Store, release func()) {
			_, first := s.Start(ctx, "id", "", "m", true)
			first.Fail("a", "p", "m", Error{Kind: "timeout"})
			first.Broken(Error{Kind: "timeout"})
			_, second := s.Start(ctx, "id", "", "m", true)
			second.Answer("b", "p", "m")
			second.End(nil, false)
			first.End(nil, true) // its stream closes late
			release()
		}, "worked a b;"},
		"the second run finds no account": {func(ctx context.Context, s *Store, release func()) {
			_, first := s.Start(ctx, "id", "", "m", true)
			first.Fail("a", "p", "m", Error{Kind: "timeout"})
			first.End(nil, false)
			_, second := s.Start(ctx, "id", "", "m", true)
			second.End(&Error{Kind: "overloaded"}, false)
			release()
		}, "failed overloaded a;"},
		"the stream outlives the caller": {func(ctx context.Context, s *Store, release func()) {
			_, c := s.Start(ctx, "id", "", "m", true)
			c.Fail("a", "p", "m", Error{Kind: "timeout"})
			c.Answer("b", "p", "m")
			release()
			c.End(nil, true)
		}, "canceled a b;"},
		"a request it sets off": {func(ctx context.Context, s *Store, release func()) {
			inner, c := s.Start(ctx, "id", "", "m", true)
			c.Fail("a", "p", "m", Error{Kind: "timeout"})
			_, own := s.Start(inner, "id2", "", "m", false)
			own.Fail("x", "p", "m", Error{Kind: "timeout"})
			own.End(&Error{Kind: "timeout"}, false)
			c.Answer("b", "p", "m")
			c.End(nil, false)
			release()
		}, "failed timeout x;worked a b;"},
		"nothing was started": {func(_ context.Context, _ *Store, release func()) { release() }, ""},
	} {
		s := newStore(nil)
		ctx, release := s.Hold(context.Background())
		c.run(ctx, s, release)
		got := ""
		for _, r := range all(t, s) {
			got += r.Result
			if r.Error != nil {
				got += " " + r.Error.Kind
			}
			for _, try := range r.Tries {
				got += " " + try.Account
			}
			got += ";"
		}
		if got != c.want {
			t.Errorf("%s: %s, want %s", name, got, c.want)
		}
	}
}

func TestAModelNameHoldsNoSecretAndNoText(t *testing.T) {
	s, asked := newStore(nil), 0
	s.SetSecrets([]string{"acme-client-key", "abc"}, func(name string) bool { asked++; return name == "open-sesame" })
	for name, want := range map[string]string{
		"claude-opus-4-1[1m]": "claude-opus-4-1[1m]", "vendor/model:free": "vendor/model:free", "gpt-5(high)": "gpt-5(high)", "abc-1": "abc-1",
		"acme-client-key": "", "x-acme-client-key": "", "abc": "", "open-sesame": "", "please read this": "", "a\nb": "", "名": "", "<b>": "",
		strings.Repeat("a-", 51): "", "sk-ant-api03-planted": "",
	} {
		for range 2 {
			s.Refused("", "acme", name, Error{Kind: "x"})
			if got := all(t, s)[0].Model; got != want {
				t.Errorf("%q is kept as %q, want %q", name, got, want)
			}
		}
	}
	if asked != 5 {
		t.Errorf("the slow check ran %d times for 5 names", asked)
	}
	_, c := s.Start(context.Background(), "", "", "open-sesame", false)
	c.Fail("a", "p", "open-sesame", Error{Kind: "x"})
	c.End(nil, false)
	if r := all(t, s)[0]; r.Model != "" || r.Tries[0].Model != "" {
		t.Errorf("%+v", r)
	}
	for i := range 100 {
		s.Refused("", "acme", fmt.Sprintf("name-%d", i), Error{Kind: "x"})
	}
	if asked > 30 {
		t.Errorf("a client can start the slow check %d times", asked)
	}
	s.SetSecrets(nil, func(string) bool { return true })
	s.modelNames.filled = time.Now().Add(-time.Hour)
	if s.clean("abc-1") != "" {
		t.Error("an old answer outlives a new management key")
	}
}
