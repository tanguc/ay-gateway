// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"slices"
	"strconv"
	"testing"
	"testing/synctest"
	"time"
)

// at is a reset time as the providers send it.
func at(t time.Time) string { return strconv.FormatInt(t.Unix(), 10) }

func TestLimitReached(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	soon, later, past := now.Add(time.Hour), now.Add(72*time.Hour), now.Add(-time.Minute)
	claude := func(more ...string) map[string]string {
		out := map[string]string{}
		for i := 0; i+1 < len(more); i += 2 {
			out["Anthropic-Ratelimit-Unified-"+more[i]] = more[i+1]
		}
		return out
	}
	codex := func(more ...string) map[string]string {
		out := map[string]string{"X-Codex-Plan-Type": "pro"}
		for i := 0; i+1 < len(more); i += 2 {
			out["X-Codex-"+more[i]] = more[i+1]
		}
		return out
	}
	for name, c := range map[string]struct {
		provider, model string
		signals         map[string]string
		want            time.Time
	}{
		"claude week":                    {"claude", "", claude("7d-Utilization", "1", "7d-Reset", at(later)), later},
		"claude week, any model":         {"claude", "claude-fable-5-2", claude("7d-Utilization", "1.0", "7d-Reset", at(later)), later},
		"almost full":                    {"claude", "", claude("7d-Utilization", "0.99", "7d-Reset", at(later)), time.Time{}},
		"both full, the later counts":    {"claude", "", claude("5h-Utilization", "1", "5h-Reset", at(soon), "7d-Utilization", "1", "7d-Reset", at(later)), later},
		"its reset has passed":           {"claude", "", claude("7d-Utilization", "1", "7d-Reset", at(past)), time.Time{}},
		"no reset known":                 {"claude", "", claude("7d-Utilization", "1"), time.Time{}},
		"fable week, all models":         {"claude", "", claude("7d_oi-Utilization", "1", "7d_oi-Reset", at(later)), time.Time{}},
		"fable week, opus":               {"claude", "claude-opus-5-6", claude("7d_oi-Utilization", "1", "7d_oi-Reset", at(later)), time.Time{}},
		"fable week, fable":              {"claude", "claude-fable-5-2", claude("7d_oi-Utilization", "1", "7d_oi-Reset", at(later)), later},
		"opus week, opus":                {"claude", "claude-opus-5-6(high)", claude("7d_opus-Utilization", "1", "7d_opus-Reset", at(later)), later},
		"goes on, paid by use":           {"claude", "", claude("7d-Utilization", "1", "7d-Reset", at(later), "Overage-Status", "allowed"), time.Time{}},
		"does not go on":                 {"claude", "", claude("7d-Utilization", "1", "7d-Reset", at(later), "Overage-Status", "rejected"), later},
		"the share paid by use is full":  {"claude", "", claude("overage-Utilization", "1", "overage-Reset", at(later)), time.Time{}},
		"codex week":                     {"codex", "gpt-6.2-sol", codex("Primary-Used-Percent", "100", "Primary-Window-Minutes", "10080", "Primary-Reset-At", at(later)), later},
		"codex week, in seconds":         {"codex", "", codex("Secondary-Used-Percent", "100", "Secondary-Window-Minutes", "300", "Secondary-Reset-After-Seconds", "3600"), soon},
		"codex with credits":             {"codex", "", codex("Primary-Used-Percent", "100", "Primary-Reset-At", at(later), "Credits-Has-Credits", "True"), time.Time{}},
		"codex, another model's limit":   {"codex", "gpt-6.2-sol", codex("Bengalfox-Primary-Used-Percent", "100", "Bengalfox-Primary-Reset-At", at(later), "Bengalfox-Limit-Name", "GPT-5.3-Codex-Spark"), time.Time{}},
		"codex, the model's own limit":   {"codex", "gpt-5.3-codex-spark", codex("Bengalfox-Primary-Used-Percent", "100", "Bengalfox-Primary-Reset-At", at(later), "Bengalfox-Limit-Name", "GPT-5.3-Codex-Spark"), later},
		"codex, main limit, own limit":   {"codex", "gpt-5.3-codex-spark", codex("Primary-Used-Percent", "100", "Primary-Reset-At", at(later), "Bengalfox-Limit-Name", "GPT-5.3-Codex-Spark"), time.Time{}},
		"another provider":               {"devin", "", map[string]string{"weekly_quota_remaining_percent": "0", "weekly_quota_reset_at": later.Format(time.RFC3339)}, time.Time{}},
		"nothing known about the limits": {"claude", "", nil, time.Time{}},
	} {
		auth := &Auth{Provider: c.provider, Quota: QuotaState{Signals: c.signals, ObservedAt: now}}
		if got, reached := auth.LimitReached(c.model, now); !got.Equal(c.want) || reached == c.want.IsZero() {
			t.Errorf("%s: %v until %v, want %v", name, reached, got, c.want)
		}
	}

	// the last answer was for another model and did not name the window
	auth := &Auth{Provider: "claude", Quota: QuotaState{Signals: claude("7d-Utilization", "0.3", "7d-Reset", at(later)), ObservedAt: now},
		ModelStates: map[string]*ModelState{"claude-fable-5-2": {Quota: QuotaState{ObservedAt: now, Signals: claude("7d-Utilization", "1", "7d-Reset", at(later), "7d_oi-Utilization", "1", "7d_oi-Reset", at(soon))}}}}
	if got, _ := auth.LimitReached("claude-fable-5-2", now); !got.Equal(soon) {
		t.Errorf("fable until %v, want its own window alone: %v", got, soon)
	}
}

func TestThePreviewPassesOverAnAccountAtItsLimit(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := newPlanSetup(t, "rest-a", "rest-b")
		ends := time.Now().Add(50 * time.Hour).Truncate(time.Second)
		full := func(id, window string) {
			t.Helper()
			s.mu.Lock()
			defer s.mu.Unlock()
			s.auths[id].Quota.Signals = map[string]string{"Anthropic-Ratelimit-Unified-" + window + "-Utilization": "1", "Anthropic-Ratelimit-Unified-" + window + "-Reset": at(ends)}
			s.auths[id].Quota.ObservedAt = time.Now()
		}
		full("rest-a", "7d_oi")
		if p := s.preview(); !slices.Equal(p.Answers, []string{"rest-a"}) {
			t.Fatalf("with the week of another model full, %v answers", p.Answers)
		}
		full("rest-a", "7d")
		p := s.preview()
		if out := p.Out["rest-a"]; !slices.Equal(p.Answers, []string{"rest-b"}) || out.Reason != OutLimit || !out.Until.Equal(ends) {
			t.Fatalf("answers %v, rest-a is out with %+v", p.Answers, out)
		}
		full("rest-b", "5h")
		p = s.preview()
		if len(p.Answers) != 0 || p.Out["rest-b"].Reason != OutLimit || !isAuthUnavailableError(p.Err) {
			t.Fatalf("answers %v, out %v, %v", p.Answers, p.Out, p.Err)
		}
		// a real request still asks, the provider may have started the window anew
		asked, err := s.of(restModel)
		s.wants("a request", asked, err, []string{"rest-a"}, 0)

		if _, err = s.Update(WithSkipPersist(context.Background()), &Auth{ID: "rest-b", Provider: "claude", Disabled: true, Status: StatusDisabled}); err != nil {
			t.Fatal(err)
		}
		if out := s.preview().Out["rest-b"]; out.Reason != OutDisabled {
			t.Errorf("one that is off is out with %+v", out)
		}
		time.Sleep(51 * time.Hour)
		if p = s.preview(); !slices.Equal(p.Answers, []string{"rest-a"}) {
			t.Errorf("after the reset %v answers", p.Answers)
		}
	})
}
