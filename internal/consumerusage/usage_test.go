// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/kvstore"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
)

var noon = time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)

// flaky fails writes or reads on demand and can run a hook inside a write.
type flaky struct {
	kvstore.KVClient
	failSet bool
	onSet   func()
	// failGet makes every read fail, as a store that is busy does
	failGet bool
}

func (f *flaky) KVGet(ctx context.Context, key string) ([]byte, bool, error) {
	if f.failGet {
		return nil, false, errors.New("busy")
	}
	return f.KVClient.KVGet(ctx, key)
}

func (f *flaky) KVMGet(ctx context.Context, keys ...string) ([][]byte, []bool, error) {
	if f.failGet {
		return nil, nil, errors.New("busy")
	}
	return f.KVClient.KVMGet(ctx, keys...)
}

func (f *flaky) KVSet(ctx context.Context, key string, value []byte, opts kvstore.KVSetOptions) (bool, error) {
	if f.onSet != nil {
		f.onSet()
	}
	if f.failSet {
		return false, errors.New("disk full")
	}
	return f.KVClient.KVSet(ctx, key, value, opts)
}

func openStore(t *testing.T) *flaky {
	t.Helper()
	if err := kvstore.ConfigureLocal(true, filepath.Join(t.TempDir(), "kv.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = kvstore.ShutdownLocal() })
	client, ok := kvstore.LocalClient()
	if !ok {
		t.Fatal("no local store")
	}
	return &flaky{KVClient: client}
}

func recorder(store *flaky) *Recorder {
	r := New()
	r.now = func() time.Time { return noon }
	r.after = nil
	r.SetActive(func() bool { return true })
	r.client = func() (kvstore.KVClient, bool) { return store, store != nil }
	r.SetNames(map[string]string{consumers.Sum("bot-key"): "bot"})
	return r
}

func record(key, model string, at time.Time) coreusage.Record {
	return coreusage.Record{APIKey: key, IsNativeKey: true, Provider: "claude", Model: model, RequestedAt: at,
		Detail: coreusage.Detail{InputTokens: 3, OutputTokens: 5, CacheReadTokens: 7, CacheCreationTokens: 11}}
}

func read(t *testing.T, r *Recorder) []Row {
	t.Helper()
	rep, err := r.Read(context.Background(), noon.AddDate(0, 0, -2), noon, "")
	if err != nil {
		t.Fatal(err)
	}
	return rep.Rows
}

func TestTotalsSurviveARestart(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	r := recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	r.HandleUsage(ctx, record("bot-key", "a", noon.AddDate(0, 0, -1)))
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	r = recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	rows := read(t, r) // one part stored, one pending
	if len(rows) != 2 || rows[0].Requests != 1 || rows[1].Requests != 2 {
		t.Fatalf("rows = %+v", rows)
	}
	got := rows[1]
	if got.Day != "2026-03-10" || got.Consumer != "bot" || got.InputTokens != 6 || got.OutputTokens != 10 || got.CacheReadTokens != 14 || got.CacheWriteTokens != 22 || got.OtherTokens != 0 {
		t.Fatalf("row = %+v", got)
	}
	for range 2 { // a second flush adds nothing
		if err := r.Flush(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if rows = read(t, r); rows[1].Requests != 2 {
		t.Fatalf("after two flushes: %+v", rows[1])
	}
}

func TestFailedFlushKeepsTheTotals(t *testing.T) {
	store := openStore(t)
	r := recorder(store)
	r.HandleUsage(context.Background(), record("bot-key", "a", noon))
	store.failSet = true
	if r.Flush(context.Background()) == nil {
		t.Fatal("no error")
	}
	store.failSet = false
	if err := r.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	if rows := read(t, r); len(rows) != 1 || rows[0].Requests != 1 {
		t.Fatalf("rows = %+v", rows)
	}
}

func TestRecordDuringAFlushIsNotLost(t *testing.T) {
	store := openStore(t)
	r := recorder(store)
	r.HandleUsage(context.Background(), record("bot-key", "a", noon))
	store.onSet = func() {
		store.onSet = nil
		r.HandleUsage(context.Background(), record("bot-key", "a", noon))
	}
	if err := r.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	store.onSet = nil
	if rows := read(t, r); rows[0].Requests != 2 || rows[0].OutputTokens != 10 {
		t.Fatalf("rows = %+v", rows)
	}
}

func TestUnreadableDayIsNotOverwritten(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	key := slotPrefix + daySlot(noon)
	if _, err := store.KVSet(ctx, key, []byte("{broken"), kvstore.KVSetOptions{}); err != nil {
		t.Fatal(err)
	}
	r := recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	if r.Flush(ctx) == nil {
		t.Fatal("no error")
	}
	if raw, _, _ := store.KVGet(ctx, key); string(raw) != "{broken" {
		t.Fatalf("stored = %s", raw)
	}
	// the other days and what is still in memory stay readable
	r.HandleUsage(ctx, record("bot-key", "a", noon.AddDate(0, 0, -1)))
	_ = r.Flush(ctx)
	rep, err := r.Read(ctx, noon.AddDate(0, 0, -2), noon, "")
	if err != nil || len(rep.Rows) != 2 || !slices.Equal(rep.UnreadableDays, []string{"2026-03-10"}) {
		t.Fatalf("report = %+v, err %v", rep, err)
	}
}

func TestParallelRecordsFlushesAndReads(t *testing.T) {
	r := recorder(openStore(t))
	ctx := context.Background()
	const workers, each = 8, 200
	var wg sync.WaitGroup
	for w := range workers {
		wg.Go(func() {
			for i := range each {
				r.HandleUsage(ctx, record("bot-key", fmt.Sprintf("m%d", i%3), noon))
				if i%50 == 0 {
					_ = r.Flush(ctx)
					r.SetNames(map[string]string{consumers.Sum("bot-key"): "bot", fmt.Sprint(w): "x"})
				}
				if i%70 == 0 {
					_, _ = r.Read(ctx, noon, noon, "")
				}
			}
		})
	}
	wg.Wait()
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	var sum Totals
	for _, row := range read(t, recorderOn(r)) {
		sum.Add(row.Totals)
	}
	if n := int64(workers * each); sum.Requests != n || sum.OutputTokens != 5*n || sum.CacheReadTokens != 7*n {
		t.Fatalf("sum = %+v, want %d requests", sum, n)
	}
}

// recorderOn is a fresh recorder on the same store, so only what was saved counts.
func recorderOn(r *Recorder) *Recorder {
	next := New()
	next.now, next.after, next.client = r.now, nil, r.client
	return next
}

func TestNamesOfRecords(t *testing.T) {
	r := recorder(nil)
	ctx := context.Background()
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	r.SetNames(map[string]string{}) // revoked while the request ran
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	r.HandleUsage(ctx, record("loose-key", "a", noon))
	r.HandleUsage(ctx, record("", "a", noon))
	person := record("someone@example.com", "a", noon)
	person.IsNativeKey, person.AccessProvider = false, "sso"
	r.HandleUsage(ctx, person)
	failed := record("bot-key", "", noon)
	failed.Failed = true
	r.HandleUsage(ctx, failed)
	got := map[string]int64{}
	for _, row := range read(t, r) {
		got[row.Consumer+"/"+row.Model] = row.Requests*10 + row.Failed
	}
	want := map[string]int64{"bot/a": 20, "bot/unknown": 11, consumers.UnnamedName(consumers.Sum("loose-key")) + "/a": 10, "other:no-key/a": 10, "other:login/a": 10}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("got %v want %v", got, want)
	}
}

func TestRowsInMemoryAreCapped(t *testing.T) {
	r := recorder(nil)
	for i := range maxRows/2 + 50 {
		r.HandleUsage(context.Background(), record("bot-key", fmt.Sprint("m", i), noon))
	}
	read(t, r)
	if n := r.pending.rows; n != maxRows+2 { // a day and an hour
		t.Fatalf("%d rows", n)
	}
}

func TestNothingIsRecordedWhileInactive(t *testing.T) {
	r := recorder(nil)
	active := false
	r.SetActive(func() bool { return active })
	r.HandleUsage(context.Background(), record("bot-key", "a", noon))
	if rows := read(t, r); len(rows) != 0 {
		t.Fatalf("rows = %+v", rows)
	}
	active = true
	r.HandleUsage(context.Background(), record("bot-key", "a", noon))
	if rows := read(t, r); len(rows) != 1 {
		t.Fatalf("rows = %+v", rows)
	}
	if New().Active() {
		t.Fatal("a recorder nobody turned on is active")
	}
}

func TestAdditionalTokensAreNotARequest(t *testing.T) {
	r := recorder(openStore(t))
	ctx := context.Background()
	r.HandleUsage(ctx, record("bot-key", "chat", noon))
	image := record("bot-key", "image", noon)
	image.Additional = true
	r.HandleUsage(ctx, image)
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	var sum Totals
	for _, row := range read(t, r) {
		sum.Add(row.Totals)
	}
	if sum.Requests != 1 || sum.OutputTokens != 10 {
		t.Fatalf("sum = %+v", sum)
	}
}

func TestAFullDayCanBeSavedAgain(t *testing.T) {
	store := openStore(t)
	r := recorder(store)
	ctx := context.Background()
	const models, people = 12000, 1500
	names := map[string]string{}
	for i := range people {
		names[consumers.Sum(fmt.Sprint("key", i))] = fmt.Sprint("bot", i)
	}
	r.SetNames(names)
	for round := range 3 {
		for i := range models {
			r.HandleUsage(ctx, record("bot-key", fmt.Sprint("m", round, "-", i), noon))
		}
		for i := range people {
			r.HandleUsage(ctx, record(fmt.Sprint("key", i), "a", noon))
		}
		if err := r.Flush(ctx); err != nil {
			t.Fatalf("round %d: %v", round, err)
		}
		if n := len(r.pending.slots); n != 0 {
			t.Fatalf("round %d: %d rows still pending", round, n)
		}
	}
	var sum Totals
	rows := read(t, r)
	for _, row := range rows {
		sum.Add(row.Totals)
	}
	if want := int64(3 * (models + people)); sum.Requests != want {
		t.Errorf("%d requests, want %d", sum.Requests, want)
	}
	if len(rows) > maxSlotAccounts+1 {
		t.Errorf("%d rows stored", len(rows))
	}
}

// A day written before the cap can be larger than moego/json reads.
func TestALargeStoredDayIsReadable(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	d := map[string]map[string]Totals{"bot": {}}
	for i := range 15000 {
		d["bot"][fmt.Sprint("m", i)] = Totals{Requests: 1}
	}
	raw, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.KVSet(ctx, legacyPrefix+noon.Format(DayLayout), raw, kvstore.KVSetOptions{}); err != nil {
		t.Fatal(err)
	}
	if rows := read(t, recorder(store)); len(rows) != 15000 {
		t.Fatalf("%d rows", len(rows))
	}
}

func BenchmarkHandleUsage(b *testing.B) {
	r := recorder(nil)
	rec := record("bot-key", "a", noon)
	for b.Loop() {
		r.HandleUsage(context.Background(), rec)
	}
}

func byConsumer(t *testing.T, r *Recorder) string {
	t.Helper()
	got := map[string]int64{}
	for _, row := range read(t, r) {
		got[row.Consumer] += row.Requests
	}
	return fmt.Sprint(got)
}

func restarted(r *Recorder) *Recorder {
	next := recorderOn(r)
	next.SetActive(func() bool { return true })
	return next
}

func TestANameUsedAgainCountsOnItsOwn(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	names := func(keys ...string) map[string]string {
		out := map[string]string{consumers.Sum("loose"): "unnamed:x"}
		for _, key := range keys {
			out[consumers.Sum(key)] = "bot"
		}
		return out
	}
	use := func(r *Recorder, key string, n int) {
		for range n {
			r.HandleUsage(ctx, record(key, "a", noon))
		}
	}
	check := func(r *Recorder, want string) {
		t.Helper()
		if got := byConsumer(t, r); got != want {
			t.Fatalf("got %s, want %s", got, want)
		}
	}
	r := recorder(store)
	r.SetNames(names("bot-key"))
	use(r, "bot-key", 3)
	// a replaced key is the same consumer
	r.SetNames(names("key-2"))
	use(r, "key-2", 1)
	check(r, "map[bot:4]")
	// a config that lost the pin for a moment, too
	r.SetNames(names())
	r.SetNames(names("key-2"))
	use(r, "key-2", 1)
	check(r, "map[bot:5]")

	r.SetNames(names())
	use(r, "key-2", 1) // under way during the revoke
	check(r, "map[bot:6]")
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	r = restarted(r) // restarted while the name was free
	r.SetNames(names())
	r.SetNames(names("key-3"))
	use(r, "key-3", 2)
	check(r, "map[bot:2 bot#1:6]")
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	r = restarted(r)
	r.SetNames(names("key-3"))
	check(r, "map[bot:2 bot#1:6]")
	rep, err := r.Read(ctx, noon, noon, "bot")
	if err != nil || len(rep.Rows) != 1 || rep.Rows[0].Requests != 2 {
		t.Fatalf("report = %+v, err %v", rep, err)
	}
	r.SetNames(names())
	r.SetNames(names("key-4"))
	use(r, "key-4", 1)
	check(r, "map[bot:1 bot#1:6 bot#2:2]")
}

func TestLastUseSurvivesARestart(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	r := recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	r.HandleUsage(ctx, record("bot-key", "a", noon.Add(-time.Hour)))
	if got := r.LastUsed(ctx)["bot"]; !got.Equal(noon) {
		t.Fatalf("last use = %v", got)
	}
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	r = recorder(store)
	if got := r.LastUsed(ctx)["bot"]; !got.Equal(noon) {
		t.Fatalf("after a restart = %v", got)
	}
	if len(r.LastUsed(ctx)) != 1 {
		t.Fatalf("last uses = %v", r.LastUsed(ctx))
	}
}

func TestUnreadableNamesAreNotOverwritten(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	if _, err := store.KVSet(ctx, metaKey, []byte("{broken"), kvstore.KVSetOptions{}); err != nil {
		t.Fatal(err)
	}
	r := recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	if raw, _, _ := store.KVGet(ctx, metaKey); string(raw) != "{broken" {
		t.Fatalf("stored = %s", raw)
	}
	if got := byConsumer(t, r); got != "map[bot:1]" {
		t.Fatalf("got %s", got)
	}
}

// A read of the names that fails or is given up is no damage: it is tried
// again, and nothing is saved before it worked.
func TestNamesAreReadAgainAfterAFailedRead(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	r := recorder(store)
	r.HandleUsage(ctx, record("bot-key", "a", noon))
	if err := r.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	gone, cancel := context.WithCancel(ctx)
	cancel()
	for name, fail := range map[string]func(*Recorder){
		"the reader hung up": func(r *Recorder) { r.LastUsed(gone) },
		"the store is busy": func(r *Recorder) {
			store.failGet = true
			r.LastUsed(ctx)
			r.HandleUsage(ctx, record("bot-key", "a", noon))
			if r.Flush(ctx) == nil {
				t.Error("totals are saved without knowing the names")
			}
			if _, err := r.Import(ctx, []ImportRecord{{ID: "x", At: noon.Add(-time.Hour)}}, ImportOptions{KeepUnknown: true}); err == nil {
				t.Error("imported without knowing when the counting began")
			}
			store.failGet = false
		},
	} {
		r := New()
		r.now, r.after = func() time.Time { return noon }, nil
		r.SetActive(func() bool { return true })
		r.client = func() (kvstore.KVClient, bool) { return store, true }
		r.names[consumers.Sum("bot-key")] = "bot"
		fail(r)
		if used := r.LastUsed(ctx); !used["bot"].Equal(noon) {
			t.Errorf("%s: last used %v", name, used)
		}
		if err := r.Flush(ctx); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if rows := read(t, recorder(store)); len(rows) != 1 || rows[0].Requests != 2 {
		t.Errorf("rows = %+v", rows)
	}
}
