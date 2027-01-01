// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"fmt"
	"strconv"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/planlimits"
)

func TestLimitWindowsOfEachProvider(t *testing.T) {
	at := time.Unix(1000, 0)
	for _, tc := range []struct {
		name    string
		signals map[string]string
		want    string
	}{
		{"claude", map[string]string{
			"Anthropic-Ratelimit-Unified-5h-Utilization": "0.257", "Anthropic-Ratelimit-Unified-5h-Reset": "5000",
			"Anthropic-Ratelimit-Unified-7d-Utilization": "1.02", "Anthropic-Ratelimit-Unified-Status": "allowed",
		}, "map[5h:[1000 25.7 5000] 7d:[1000 102 0]]"},
		{"codex", map[string]string{
			"X-Codex-Primary-Used-Percent": "12.5", "X-Codex-Primary-Window-Minutes": "300", "X-Codex-Primary-Reset-After-Seconds": "60",
			"X-Codex-Secondary-Used-Percent": "40", "X-Codex-Secondary-Window-Minutes": "10080", "X-Codex-Secondary-Reset-At": "7000",
			"X-Codex-Spark-Primary-Used-Percent": "3",
		}, "map[5h:[1000 12.5 1060] 7d:[1000 40 7000] spark primary:[1000 3 0]]"},
		{"devin", map[string]string{"daily_quota_remaining_percent": "80%", "daily_quota_reset_at": "1970-01-01T02:00:00Z"}, "map[daily:[1000 20 7200]]"},
		{"nonsense", map[string]string{"Anthropic-Ratelimit-Unified-5h-Utilization": "NaN", "X-Codex-Primary-Used-Percent": "-1", "daily_quota_remaining_percent": "900"}, "map[]"},
	} {
		if got := fmt.Sprint(limitWindows(Account{Signals: tc.signals, ObservedAt: at})); got != tc.want {
			t.Errorf("%s: got %s, want %s", tc.name, got, tc.want)
		}
	}
	many := map[string]string{}
	for i := range 100 {
		many[fmt.Sprint("Anthropic-Ratelimit-Unified-w", i, "-Utilization")] = "0.1"
	}
	if n := len(limitWindows(Account{Signals: many, ObservedAt: at})); n != planlimits.MaxWindows {
		t.Errorf("%d windows", n)
	}
}

func TestLimitsAreNotedWhenTheyChangeEveryTenMinutes(t *testing.T) {
	store := openStore(t)
	ctx := context.Background()
	now, used := noon, "0.10"
	list := func() []Account {
		return []Account{{ID: "a.json", Name: "one@acme.test", Provider: "claude", ObservedAt: now,
			Signals: map[string]string{"Anthropic-Ratelimit-Unified-5h-Utilization": used}}}
	}
	r := recorder(store)
	r.now = func() time.Time { return now }
	r.SetAccounts(list)
	var later []time.Duration
	r.after = func(d time.Duration, _ func()) { later = append(later, d) }
	step := func(after time.Duration, value string) {
		now, used = now.Add(after), value
		flush(t, r)
	}
	step(0, "0.10")
	step(5*time.Minute, "0.20") // too early, so a flush is planned
	if len(later) != 1 || later[0] != 5*time.Minute {
		t.Fatalf("planned %v", later)
	}
	step(5*time.Minute, "0.30")
	step(10*time.Minute, "0.30") // no change
	store.failSet = true
	now, used = now.Add(10*time.Minute), "0.40"
	if r.Flush(ctx) == nil {
		t.Fatal("no error")
	}
	store.failSet = false
	flush(t, r)
	if got, _ := r.Limits(ctx, noon, now, ""); len(got[0].Points) != 3 {
		t.Fatalf("a failed write lost a point: %s", plain(got))
	}

	r = restarted(r)
	r.now = func() time.Time { return now }
	r.SetAccounts(list)
	flush(t, r) // the same value again
	got, unreadable := r.Limits(ctx, noon.Add(-time.Hour), now, "")
	want := fmt.Sprintf("[{a.json one@acme.test claude 5h [[%d 10 0] [%d 30 0] [%d 40 0]]}]", noon.Unix(), noon.Add(10*time.Minute).Unix(), noon.Add(30*time.Minute).Unix())
	if len(unreadable) != 0 || plain(got) != want {
		t.Fatalf("got  %s\nwant %s", plain(got), want)
	}
	if other, _ := r.Limits(ctx, noon, now, "b.json"); len(other) != 0 {
		t.Fatalf("other account: %+v", other)
	}
}

func TestTheLimitsAnswerIsBounded(t *testing.T) {
	r := recorder(nil)
	day := limitsDay{}
	for a := range 100 {
		for i := range 600 {
			day.add(fmt.Sprint("acc", a), "5h", limitPoint{float64(noon.Unix() + int64(i)), float64(i), 0})
		}
	}
	r.limits.pending = map[string]limitsDay{limitsPrefix + noon.Format(DayLayout): day}
	lines, _ := r.Limits(context.Background(), noon, noon.Add(time.Hour), "")
	n := 0
	for _, l := range lines {
		n += len(l.Points)
	}
	if len(lines) != 100 || n > maxLimitAnswer {
		t.Fatalf("%d lines, %d points", len(lines), n)
	}
}

func plain(lines []LimitLine) string {
	out := "["
	for _, l := range lines {
		out += fmt.Sprintf("{%s %s %s %s [", l.Account, l.Name, l.Provider, l.Window)
		for i, p := range l.Points {
			if i > 0 {
				out += " "
			}
			out += fmt.Sprintf("[%.0f %v %.0f]", p[0], p[1], p[2])
		}
		out += "]}"
	}
	return out + "]"
}

func TestThinningKeepsPeaks(t *testing.T) {
	var points []limitPoint
	for i := range 5000 {
		points = append(points, limitPoint{float64(i), float64(i % 100), 0})
	}
	points[2345][1] = 777
	got := thin(points, maxLimitPoints)
	peak := false
	for i, p := range got {
		peak = peak || p[1] == 777
		if i > 0 && got[i-1][0] >= p[0] {
			t.Fatal("out of order")
		}
	}
	if len(got) > maxLimitPoints || !peak {
		t.Fatalf("%d points, peak %v", len(got), peak)
	}
}

func TestWindowsSayHowOldTheyAre(t *testing.T) {
	seen := time.Date(2026, 1, 2, 6, 12, 40, 5e8, time.UTC)
	reset := strconv.FormatInt(seen.Add(time.Hour).Unix(), 10)
	a := Account{ObservedAt: seen, Signals: map[string]string{"Anthropic-Ratelimit-Unified-5h-Utilization": "0.415", "Anthropic-Ratelimit-Unified-5h-Reset": reset}}
	got := Windows(a, seen.Add(10*time.Minute))
	if len(got) != 1 || got[0].SeenAt == nil || !got[0].SeenAt.Equal(seen.Truncate(time.Second)) {
		t.Fatalf("windows = %+v", got)
	}
	if got = Windows(a, seen.Add(2*time.Hour)); len(got) != 0 {
		t.Fatalf("a window that started anew is still there: %+v", got)
	}
}
