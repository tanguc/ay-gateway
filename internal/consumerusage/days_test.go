// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"testing"
	"time"
)

// Where the clock changes at midnight, that hour is not there or is there
// twice. Every day still counts once.
func TestDaysWhereTheClockChangesAtMidnight(t *testing.T) {
	ctx := context.Background()
	for _, name := range []string{"America/Santiago", "America/Havana", "Asia/Beirut", "Africa/Cairo", "Europe/Paris"} {
		zone := zoneOf(t, name)
		at := func(day string) time.Time {
			d, err := ParseDay(day, zone)
			if err != nil {
				t.Fatal(err)
			}
			return d
		}
		// a year in pieces that begin and end on every day of it
		for day := time.Date(2025, 12, 20, 0, 0, 0, 0, time.UTC); day.Year() < 2027; day = day.AddDate(0, 0, 1) {
			first, last := day.Format(DayLayout), day.AddDate(0, 0, 2).Format(DayLayout)
			want := []string{first, day.AddDate(0, 0, 1).Format(DayLayout), last}
			from, to := at(first), at(day.AddDate(0, 0, 3).Format(DayLayout))
			p := Query{From: from, To: to, Bucket: "day", Zone: zone}.plan()
			if len(p.labels) != 3 || len(p.slots) != 3 {
				t.Fatalf("%s: %v %v, want %v", name, p.labels, p.slots, want)
			}
			for i, label := range want {
				start := time.Unix(p.starts[i]*60, 0).In(zone)
				if p.labels[i] != label || p.slots[i] != dayPrefix+label || start.Format(DayLayout) != label || start.Add(-time.Minute).Format(DayLayout) == label {
					t.Fatalf("%s: day %s is %s, %s from %v", name, label, p.labels[i], p.slots[i], start)
				}
			}
		}
		for _, change := range []string{"2026-09-06", "2026-03-08", "2026-03-29", "2026-04-24"} {
			now := at(change).Add(20 * time.Hour)
			r := acmeRecorder(openBolt(t), &now)
			r.HandleUsage(ctx, record("bot-key", "m", now.Add(-24*time.Hour)))
			r.HandleUsage(ctx, record("bot-key", "m", now))
			for _, from := range []time.Time{DayStart(now, -2, zone), at(change)} {
				rep, err := r.Read(ctx, from, now, "")
				if err != nil {
					t.Fatal(err)
				}
				days := map[string]int64{}
				for _, row := range rep.Rows {
					days[row.Day] += row.Requests
				}
				if n := days[change]; n != 1 {
					t.Errorf("%s %s: %v", name, change, days)
				}
				for day, n := range days {
					if n != 1 || day < from.Add(2*time.Hour).Format(DayLayout) {
						t.Errorf("%s %s from %v: %v", name, change, from, days)
					}
				}
			}
		}
	}
}
