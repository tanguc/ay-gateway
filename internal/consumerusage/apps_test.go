// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/clientapp"
	"github.com/tanguc/ay-gateway/internal/kvstore"
)

func usedBy(r *Recorder, key string, app clientapp.App, at time.Time) {
	r.HandleUsage(clientapp.With(context.Background(), app), via("a.json", record(key, "claude-opus-5-5", at)))
}

func unknownApp(n int) clientapp.App {
	return clientapp.App{ID: fmt.Sprintf("unknown:tool:%08x", n), Kind: clientapp.Unknown}
}

func today(now time.Time, by ...string) Query {
	day := now.Truncate(24 * time.Hour)
	return Query{From: day, To: day.AddDate(0, 0, 1), Zone: time.UTC, GroupBy: by, Top: 200, Activity: true}
}

func appLines(r *Recorder, now time.Time) string {
	list, _ := r.Apps(context.Background(), now.Truncate(24*time.Hour), now.Truncate(24*time.Hour).AddDate(0, 0, 1), "")
	var out []string
	for _, a := range list {
		out = append(out, fmt.Sprint(a.Consumer, " ", a.App, " ", a.Kind, " v", a.Version, " by ", a.By, " ", a.Requests))
	}
	return strings.Join(out, "\n")
}

func TestAppsOfAKey(t *testing.T) {
	now := noon
	store := openBolt(t)
	r := acmeRecorder(store, &now)
	usedBy(r, "bot-key", clientapp.App{ID: "claude-code", Kind: "coding-agent", Version: "2.1.0", By: "header"}, now)
	usedBy(r, "bot-key", unknownApp(1), now)
	usedBy(r, "bot-key", clientapp.App{}, now)
	flush2(t, r)
	now = now.Add(time.Hour)
	usedBy(r, "bot-key", clientapp.App{ID: "claude-code", Kind: "coding-agent", Version: "2.2.0", By: "header"}, now)
	usedBy(r, "bot-key", clientapp.App{ID: "claude-code", Kind: "coding-agent", By: "prompt"}, now)
	usedBy(r, "ci-key", unknownApp(2), now)
	const want = "bot claude-code coding-agent v2.2.0 by prompt 3\nbot unknown:tool:00000001 unknown v by  1\nbot (not recorded) (not recorded) v by  1\nci unknown:tool:00000002 unknown v by  1"
	if got := appLines(r, now); got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
	flush2(t, r)
	r = acmeRecorder(store, &now)
	if got := appLines(r, now); got != want {
		t.Errorf("after a restart\n%s", got)
	}

	name := func(f, name, source string) error {
		return r.SetAppName(context.Background(), f, AppName{Name: name, Kind: "script", Source: source})
	}
	if err := name("99999999", "acme-tool", ByPerson); !errors.Is(err, ErrNoSuchApp) {
		t.Errorf("a name for nothing: %v", err)
	}
	for _, step := range []struct{ name, source, want string }{
		{"guess-one", ByGuess, "guess-one script v by guessed"},
		{"guess-two", ByGuess, "guess-one script v by guessed"}, // asked once
		{"acme-tool", ByPerson, "acme-tool script v by person"},
		{"guess-two", ByGuess, "acme-tool script v by person"},
		{"", ByPerson, "unknown:tool:00000001 unknown v by "}, // rejected
		{"guess-two", ByGuess, "unknown:tool:00000001 unknown v by "},
	} {
		if err := name("00000001", step.name, step.source); err != nil {
			t.Fatal(err)
		}
		for _, r := range []*Recorder{r, acmeRecorder(store, &now)} {
			if got := appLines(r, now); !strings.Contains(got, "bot "+step.want+" 1") {
				t.Errorf("after %+v:\n%s", step, got)
			}
		}
	}
	// the name of a known program adds the unknown one to it
	if err := name("00000001", "claude-code", ByPerson); err != nil {
		t.Fatal(err)
	}
	if got := appLines(r, now); !strings.HasPrefix(got, "bot claude-code") || !strings.Contains(strings.SplitN(got, "\n", 2)[0], " 4") {
		t.Errorf("joined:\n%s", got)
	}
}

func TestUnknownAppsAreCapped(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	for i := range 3 * maxUnknownApps {
		usedBy(r, "bot-key", unknownApp(i), now)
	}
	usedBy(r, "ci-key", unknownApp(1000), now) // another key has its own number
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	flush2(t, r)
	res := r.Query(context.Background(), today(now, "consumer", "app"))
	counts := map[string]int64{}
	for _, g := range res.Groups {
		counts[g.Consumer+" "+g.App] = g.Requests
	}
	if len(res.Groups) != maxUnknownApps+3 || counts["bot unknown"] != 2*maxUnknownApps || counts["bot codex"] != 1 || counts["ci unknown:tool:000003e8"] != 1 {
		t.Errorf("%d groups: %v", len(res.Groups), counts)
	}
}

func TestAgentsOfAskModelAreCapped(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	for i := range 3 * maxUnknownApps {
		usedBy(r, "bot-key", clientapp.AskModel("agent-"+string(rune('a'+i/26))+string(rune('a'+i%26)), nil), now)
	}
	flush2(t, r)
	counts := map[string]int64{}
	for _, g := range r.Query(context.Background(), today(now, "app")).Groups {
		counts[g.App] = g.Requests
	}
	if len(counts) != maxUnknownApps+1 || counts["ask_model"] != 2*maxUnknownApps || counts["ask_model:agent-aa"] != 1 {
		t.Errorf("%v", counts)
	}
}

func TestAFullSlotFoldsApps(t *testing.T) {
	rows := slotRows{}
	for i := range maxAppRows + 5 {
		rows.addApp(rowID{"bot", "a", "m", fmt.Sprint("app-", i)}, &cell{Totals: Totals{Requests: 1, LastAt: noon}})
	}
	if len(rows) != maxAppRows+1 || rows[rowID{"bot", "a", "m", overflowName}].Requests != 5 {
		t.Errorf("%d rows", len(rows))
	}
	back, err := decodeApps(rows.encodeApps())
	if err != nil || len(back) != len(rows) {
		t.Errorf("%d rows, %v", len(back), err)
	}
}

// What cannot be read costs the split only, and stays as it is.
func TestDamagedAppsLeaveTheTotals(t *testing.T) {
	now := noon
	store := openBolt(t)
	ctx := context.Background()
	r := acmeRecorder(store, &now)
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	flush2(t, r)
	key := appPrefix + daySlot(now)
	whole, found, err := store.KVGet(ctx, key)
	if err != nil || !found {
		t.Fatal(err)
	}
	for cut := range whole {
		if _, err := decodeApps(whole[:cut]); err == nil {
			t.Fatalf("cut at %d was read", cut)
		}
		if _, err = store.KVSet(ctx, key, whole[:cut], kvstore.KVSetOptions{}); err != nil {
			t.Fatal(err)
		}
		res := r.Query(ctx, today(now, "app"))
		if res.Totals.Requests != 1 || len(res.Groups) != 1 || res.Groups[0].App != NotRecorded || *res.Totals.Sessions != 1 {
			t.Fatalf("cut at %d: %+v", cut, res.Groups)
		}
	}
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	flush2(t, r)
	if res := r.Query(ctx, today(now, "app")); res.Totals.Requests != 2 {
		t.Errorf("%+v", res.Totals)
	}
	if raw, _, _ := store.KVGet(ctx, key); len(raw) != len(whole)-1 {
		t.Errorf("the damaged part was written over: %d bytes", len(raw))
	}
}

func FuzzDecodeApps(f *testing.F) {
	f.Add(slotRows{{"bot", "a", "m", "codex"}: {Totals: Totals{Requests: 3, LastAt: noon}}}.encodeApps())
	f.Fuzz(func(t *testing.T, raw []byte) { _, _ = decodeApps(raw) })
}

// sumsAgree says when the groups by app do not add up to the same as without.
func sumsAgree(t *testing.T, name string, r *Recorder, now time.Time) Result {
	t.Helper()
	plain, byApp := r.Query(context.Background(), today(now, "consumer")), r.Query(context.Background(), today(now, "consumer", "app"))
	want, got := map[string]Totals{}, map[string]Totals{}
	for _, g := range plain.Groups {
		want[g.Consumer] = g.Totals
	}
	for _, g := range byApp.Groups {
		sum := got[g.Consumer]
		sum.Add(g.Totals)
		got[g.Consumer] = sum
	}
	if fmt.Sprint(want) != fmt.Sprint(got) || fmt.Sprint(plain.Totals.Totals) != fmt.Sprint(byApp.Totals.Totals) {
		t.Errorf("%s: without apps\n%v\nwith\n%v", name, want, got)
	}
	return byApp
}

// A cost that is filled in goes to requests that have none, not to those of an
// app, and the groups by app add up to it.
func TestFilledCostWithApps(t *testing.T) {
	store := openBolt(t)
	start := noon.Truncate(24 * time.Hour)
	var uses []use
	var records []ImportRecord
	for i := range 6 {
		u := use{at: start.Add(time.Duration(i) * time.Hour), consumer: "bot", account: "a.json", provider: "claude", model: "claude-opus-5-5", input: 100, output: 1000}
		uses, records = append(uses, u), append(records, recordOf(fmt.Sprint(i), u, 0))
	}
	oldDay(t, store, uses)
	now := noon
	r := acmeRecorder(store, &now)
	usedBy(r, "ci-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	flush2(t, r)
	costs := func(res Result) map[string]string {
		out := map[string]string{}
		for _, g := range res.Groups {
			out[g.Consumer+" "+g.App] = g.CostUSD
		}
		return out
	}
	before := costs(sumsAgree(t, "before", r, now))
	if res, err := r.Import(context.Background(), records, ImportOptions{FillCost: true}); err != nil || res.Filled != 6 {
		t.Fatalf("%+v %v", res, err)
	}
	after := costs(sumsAgree(t, "after", r, now))
	if after["ci codex"] != before["ci codex"] || after["bot codex"] != before["bot codex"] || after["ci "+NotRecorded] != "" || after["bot "+NotRecorded] == before["bot "+NotRecorded] {
		t.Errorf("before %v, after %v", before, after)
	}
}

// A version before this fix gave such a cost to a row of an app.
func TestCostThatNoAppHasIsShown(t *testing.T) {
	now := noon
	store := openBolt(t)
	ctx := context.Background()
	r := acmeRecorder(store, &now)
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	flush2(t, r)
	rows, errs := load(ctx, store, slotPrefix, extraPrefix, []string{daySlot(now)})
	if errs[0] != nil {
		t.Fatal(errs[0])
	}
	for _, c := range rows[0] {
		c.cost += 5_000_000
	}
	if err := setAll(ctx, store, storedForm(slotPrefix, extraPrefix, daySlot(now), rows[0])); err != nil {
		t.Fatal(err)
	}
	if res := sumsAgree(t, "more cost", r, now); len(res.Groups) != 2 {
		t.Errorf("%+v", res.Groups)
	}
}

func TestAVersionIsKept(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	usedBy(r, "bot-key", clientapp.App{ID: "unknown:tool:00000001", Kind: clientapp.Unknown, Version: "1.2"}, now)
	usedBy(r, "bot-key", unknownApp(2), now.Add(time.Minute))
	flush2(t, r)
	for _, f := range []string{"00000001", "00000002"} {
		if err := r.SetAppName(context.Background(), f, AppName{Name: "acme-tool", Kind: "script", Source: ByPerson}); err != nil {
			t.Fatal(err)
		}
	}
	if got := appLines(r, now); got != "bot acme-tool script v1.2 by person 2" {
		t.Error(got)
	}
}

func TestLastUseWithoutAnApp(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	last := func() time.Time {
		t.Helper()
		flush2(t, r)
		list, _ := r.Apps(context.Background(), noon.Truncate(24*time.Hour), noon.Truncate(24*time.Hour).AddDate(0, 0, 1), "")
		i := slices.IndexFunc(list, func(a AppUse) bool { return a.App == NotRecorded })
		if i < 0 {
			t.Fatalf("%+v", list)
		}
		return list[i].Last
	}
	usedBy(r, "bot-key", clientapp.App{}, now)
	if got := last(); !got.Equal(noon) {
		t.Errorf("alone: %v", got)
	}
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now.Add(time.Hour))
	if got := last(); !got.Equal(noon.Truncate(24 * time.Hour)) { // only the day is known
		t.Errorf("before an app: %v", got)
	}
	usedBy(r, "bot-key", clientapp.App{}, now.Add(2*time.Hour))
	if got := last(); !got.Equal(noon.Add(2 * time.Hour)) {
		t.Errorf("after an app: %v", got)
	}
}

func TestAFullMemoryLosesTheAppFirst(t *testing.T) {
	r := recorder(nil)
	ctx := context.Background()
	for i := range maxRows { // 2 slots each
		app := clientapp.App{ID: fmt.Sprint("app-", i/100), Kind: "sdk"}
		r.HandleUsage(clientapp.With(ctx, app), record("bot-key", fmt.Sprint("m", i%100), noon))
	}
	r.HandleUsage(ctx, record("bot-key", "late", noon))
	rows := func() int {
		r.mu.Lock()
		defer r.mu.Unlock()
		r.drainLocked()
		return r.pending.rows
	}
	if n := rows(); n > maxRows {
		t.Errorf("%d rows", n)
	}
	res := r.Query(ctx, Query{From: noon.Truncate(24 * time.Hour), To: noon.Truncate(24*time.Hour).AddDate(0, 0, 1), Zone: time.UTC, GroupBy: []string{"model"}, Top: 200})
	if len(res.Groups) != 101 || slices.ContainsFunc(res.Groups, func(g Group) bool { return g.Model == overflowName }) {
		t.Errorf("%d models", len(res.Groups))
	}
	// the rows with an app do not take the room of models either
	for i := range maxRows/2 - 200 {
		r.HandleUsage(ctx, record("bot-key", fmt.Sprint("other", i), noon))
	}
	n := rows()
	r.mu.Lock()
	defer r.mu.Unlock()
	for slot, all := range r.pending.slots {
		for id := range all {
			if id.model == overflowName {
				t.Fatalf("%s has %+v with %d rows", slot, id, n)
			}
		}
	}
}

// writes counts how often a key is written.
type writes struct {
	kvstore.KVClient
	of map[string]int
}

func (w *writes) KVSetMany(ctx context.Context, items []kvstore.KVItem) error {
	for _, item := range items {
		w.of[item.Key]++
	}
	return w.KVClient.(kvstore.ManySetter).KVSetMany(ctx, items)
}

func TestTheListOfAppsIsWrittenOnceAMinute(t *testing.T) {
	now := noon
	store := &writes{openBolt(t), map[string]int{}}
	r := acmeRecorder(store, &now)
	ctx := context.Background()
	codex := clientapp.App{ID: "codex", Kind: "coding-agent"}
	use := func(app clientapp.App) int {
		t.Helper()
		usedBy(r, "bot-key", app, now)
		if err := r.flush(ctx, false); err != nil {
			t.Fatal(err)
		}
		return store.of[seenKey]
	}
	if n := use(codex); n != 1 {
		t.Errorf("written %d times", n)
	}
	for range 5 {
		now = now.Add(10 * time.Second)
		if n := use(codex); n != 1 {
			t.Fatalf("written %d times within a minute", n)
		}
	}
	// a new app is there after a crash
	if n := use(unknownApp(1)); n != 2 {
		t.Errorf("a new app: %d times", n)
	}
	if got := appLines(acmeRecorder(store, &now), now); !strings.Contains(got, "bot codex coding-agent v by  6") || !strings.Contains(got, "unknown:tool:00000001 unknown") {
		t.Errorf("after a crash\n%s", got)
	}
	use(codex)
	now = now.Add(time.Minute)
	if n := use(codex); n != 3 {
		t.Errorf("a minute later: %d times", n)
	}
	now = now.Add(time.Second)
	use(codex)
	flush2(t, r) // as at the end
	if n := store.of[seenKey]; n != 4 {
		t.Errorf("at the end: %d times", n)
	}
}

// Without a store there is nothing to write later, so no timer goes on for good.
func TestNoTimerForTheListOfAppsWithoutAStore(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	r.client = func() (kvstore.KVClient, bool) { return nil, false }
	r.SetAccounts(nil)
	var timers []func()
	r.after = func(d time.Duration, f func()) { timers = append(timers, func() { now = now.Add(d); f() }) }
	usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
	r.mu.Lock()
	r.drainLocked()
	r.mu.Unlock()
	for n := 0; len(timers) > 0; n++ {
		if n > 5 {
			t.Fatal("it does not end")
		}
		timers[0]()
		timers = timers[1:]
	}
}

func TestADamagedCountOfQuestionsStopsThem(t *testing.T) {
	now := noon
	store := openBolt(t)
	r := acmeRecorder(store, &now)
	if _, err := store.KVSet(context.Background(), askedKey, []byte("{"), kvstore.KVSetOptions{}); err != nil {
		t.Fatal(err)
	}
	if err := r.AskAboutApp(context.Background(), "abc", 20); !errors.Is(err, ErrAskedCount) {
		t.Errorf("err = %v", err)
	}
}

// What was put off is written without another request.
func TestTheListOfAppsIsWrittenLater(t *testing.T) {
	now := noon
	store := &writes{openBolt(t), map[string]int{}}
	r := acmeRecorder(store, &now)
	r.SetAccounts(nil) // their limits have a timer too
	var timers []func()
	r.after = func(d time.Duration, f func()) { timers = append(timers, func() { now = now.Add(d); f() }) }
	for range 2 {
		usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
		r.mu.Lock()
		r.drainLocked()
		r.mu.Unlock()
		if len(timers) == 0 {
			t.Fatal("no timer")
		}
		timers[0]()
		timers = timers[1:]
	}
	for n := 0; len(timers) > 0; n++ {
		if n > 5 {
			t.Fatal("it does not end")
		}
		timers[0]()
		timers = timers[1:]
	}
	if n := store.of[seenKey]; n != 2 || r.apps.dirty {
		t.Errorf("written %d times", n)
	}
}

func TestADayThatCannotBeReadHasNoApps(t *testing.T) {
	for _, prefix := range []string{slotPrefix, extraPrefix} {
		now := noon
		store := openBolt(t)
		r := acmeRecorder(store, &now)
		usedBy(r, "bot-key", clientapp.App{ID: "codex", Kind: "coding-agent"}, now)
		flush2(t, r)
		if _, err := store.KVSet(context.Background(), prefix+daySlot(now), []byte("damaged"), kvstore.KVSetOptions{}); err != nil {
			t.Fatal(err)
		}
		sumsAgree(t, prefix, r, now)
	}
}

func TestQuestionsPerDay(t *testing.T) {
	now := noon
	store := openBolt(t)
	ctx := context.Background()
	r := acmeRecorder(store, &now)
	if err := r.AskAboutApp(ctx, "00000001", 5); !errors.Is(err, ErrNoSuchApp) {
		t.Errorf("one without usage: %v", err)
	}
	// the names are full, so that those of apps that are gone make room
	r.mu.Lock()
	r.apps.names = map[string]AppName{}
	for i := range maxAppNames {
		r.apps.names[fmt.Sprintf("%08x", 5000+i)] = AppName{Source: ByGuess, At: noon}
	}
	r.mu.Unlock()
	asked := 0
	for i := range 40 {
		key := []string{"bot-key", "ci-key", "x-key"}[i/15]
		usedBy(r, key, unknownApp(i), now)
		if i == 20 {
			flush2(t, r)
			r = acmeRecorder(store, &now) // also for one that starts again
		}
		f := fmt.Sprintf("%08x", i)
		if err := r.AskAboutApp(ctx, f, 5); err == nil {
			asked++
			if r.AskAboutApp(ctx, f, 5) == nil {
				t.Error("asked twice")
			}
			r.mu.Lock()
			r.apps.seen = nil // gone
			r.mu.Unlock()
		}
	}
	if asked != 5 {
		t.Errorf("asked %d times", asked)
	}
	now = now.AddDate(0, 0, 1)
	usedBy(r, "bot-key", unknownApp(39), now)
	if err := r.AskAboutApp(ctx, fmt.Sprintf("%08x", 39), 5); err != nil {
		t.Errorf("the next day: %v", err)
	}
}

func TestAPendingQuestionIsAskedAgainADayLater(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	ctx := context.Background()
	usedBy(r, "bot-key", unknownApp(1), now)
	usedBy(r, "bot-key", unknownApp(2), now)
	for _, f := range []string{"00000001", "00000002"} {
		if err := r.AskAboutApp(ctx, f, 5); err != nil {
			t.Fatal(err)
		}
	}
	if err := r.SetAppName(ctx, "00000002", AppName{Source: ByGuess}); err != nil {
		t.Fatal(err)
	}
	now = now.Add(23 * time.Hour)
	if r.AskAboutApp(ctx, "00000001", 5) == nil {
		t.Error("asked again on the same day")
	}
	now = now.Add(time.Hour)
	if err := r.AskAboutApp(ctx, "00000001", 5); err != nil {
		t.Error(err)
	}
	if r.AskAboutApp(ctx, "00000002", 5) == nil {
		t.Error("one with an answer is asked about again")
	}
}

func TestAnAppBeyondTheLimitOfAKeyIsNotAskedAbout(t *testing.T) {
	now := noon
	r := acmeRecorder(openBolt(t), &now)
	for i := range maxUnknownApps + 1 {
		usedBy(r, "bot-key", unknownApp(i), now)
	}
	if err := r.AskAboutApp(context.Background(), fmt.Sprintf("%08x", maxUnknownApps), 100); !errors.Is(err, ErrNoSuchApp) {
		t.Errorf("%v", err)
	}
	if err := r.AskAboutApp(context.Background(), fmt.Sprintf("%08x", 0), 100); err != nil {
		t.Errorf("%v", err)
	}
}
