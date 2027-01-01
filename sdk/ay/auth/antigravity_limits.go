// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	antigravityPlanKey     = "plan_name"
	antigravityPaidTierKey = "paid_tier"

	quotaLeftSuffix  = "_quota_remaining_percent"
	quotaResetSuffix = "_quota_reset_at"
)

// AntigravityWindow is one limit. The windows of the Gemini pool have only their
// length as a name, those of another pool its name in front: "5h", "claude and gpt 5h".
type AntigravityWindow struct {
	Name        string
	UsedPercent float64
	ResetsAt    time.Time
}

// AntigravityLimits is what Google said about the plan and the limits of a login.
type AntigravityLimits struct {
	At      time.Time
	Windows []AntigravityWindow
	// Plan is empty when Google did not say
	Plan string
	// PaidTier is empty on the free plan
	PaidTier string
	// Ended is set when Google said more than once that there is no paid plan
	Ended bool
}

// AntigravityPlan is the plan as it was last read.
func AntigravityPlan(auth *Auth) string {
	if auth == nil {
		return ""
	}
	plan, _ := auth.Metadata[antigravityPlanKey].(string)
	return strings.TrimSpace(plan)
}

// NoteAntigravityLimits keeps an answer about the limits with the login it was asked
// for. A paid plan that became the free one counts as ended until the next answer of
// a model. Nothing rests because of it: the free plan may still answer.
func (m *Manager) NoteAntigravityLimits(ctx context.Context, asked *Auth, limits AntigravityLimits) {
	if m == nil || asked == nil {
		return
	}
	release := m.lockAuthMutation(asked.ID)
	defer release()
	m.mu.Lock()
	defer m.mu.Unlock()
	auth := m.auths[asked.ID]
	if auth == nil || auth.Disabled || authRefreshToken(auth) != authRefreshToken(asked) || limits.At.Before(auth.Quota.ObservedAt) {
		return
	}
	signals := map[string]string{}
	for _, w := range limits.Windows {
		signals[w.Name+quotaLeftSuffix] = strconv.FormatFloat(math.Round(max(0, 100-w.UsedPercent)*10)/10, 'f', -1, 64)
		if !w.ResetsAt.IsZero() {
			signals[w.Name+quotaResetSuffix] = w.ResetsAt.UTC().Format(time.RFC3339)
		}
	}
	auth.Quota.Signals, auth.Quota.ObservedAt = signals, limits.At

	paid, _ := auth.Metadata[antigravityPaidTierKey].(string)
	if limits.Plan == "" || limits.PaidTier == "" && paid != "" && !limits.Ended || limits.Plan == AntigravityPlan(auth) && limits.PaidTier == paid {
		return
	}
	if auth.Metadata == nil {
		auth.Metadata = map[string]any{}
	}
	auth.Metadata[antigravityPlanKey] = limits.Plan
	if limits.PaidTier != "" {
		auth.Metadata[antigravityPaidTierKey] = limits.PaidTier
		if !auth.credentialRetryAfter.After(time.Now()) {
			auth.planEnded = false
		}
	} else {
		delete(auth.Metadata, antigravityPaidTierKey)
		if paid != "" {
			auth.planEnded, auth.planRefusedAt = true, limits.At
		}
	}
	auth.Generation++
	auth.UpdatedAt = time.Now()
	_ = m.persistLocked(ctx, auth)
}

// NoteNeedsVerification rests a login when Google asks for a verification outside of
// a request of a client. It reports whether err says so.
func (m *Manager) NoteNeedsVerification(ctx context.Context, asked *Auth, status int, body []byte) bool {
	err := &Error{Message: string(body), HTTPStatus: status}
	if m == nil || asked == nil || status != http.StatusForbidden || !isAntigravityValidationRequiredError(err) {
		return false
	}
	m.MarkResult(ctx, Result{AuthID: asked.ID, Provider: asked.Provider, Error: resultErrorFromError(err), CredentialScope: true,
		CredentialVersion: asked.CredentialVersion, RegistrationEpoch: asked.RegistrationEpoch, AccessToken: authAccessToken(asked), RefreshToken: authRefreshToken(asked)})
	return true
}

// AntigravityLimitReached reports whether a window that covers the model is used up,
// and until when if Google said. "" asks for the pool all Gemini models share.
func (a *Auth) AntigravityLimitReached(model string, now time.Time) (until time.Time, reached bool) {
	if a == nil || !strings.EqualFold(strings.TrimSpace(a.Provider), "antigravity") {
		return time.Time{}, false
	}
	for name, left := range a.Quota.Signals {
		window, ok := strings.CutSuffix(name, quotaLeftSuffix)
		percent, err := strconv.ParseFloat(left, 64)
		if !ok || err != nil || percent > 0 || !antigravityWindowCovers(window, model, a.Quota.Signals) {
			continue
		}
		// a window without a reset time does not count: nobody could say when it ends
		if reset, err := time.Parse(time.RFC3339, a.Quota.Signals[window+quotaResetSuffix]); err == nil && reset.After(now) && reset.After(until) {
			until = reset
		}
	}
	return until, !until.IsZero()
}

// antigravityWindowCovers reports whether requests for the model count towards a
// window. A pool of its own has its name in front of the window.
func antigravityWindowCovers(window, model string, signals map[string]string) bool {
	model = strings.ToLower(model)
	at := strings.LastIndexByte(window, ' ')
	if at < 0 {
		if model == "" {
			return true
		}
		for name := range signals {
			if other, ok := strings.CutSuffix(name, quotaLeftSuffix); ok && strings.Contains(other, " ") && antigravityWindowCovers(other, model, signals) {
				return false
			}
		}
		return strings.Contains(model, "gemini")
	}
	if model == "" {
		return false
	}
	pool := window[:at]
	if strings.HasPrefix(pool, "gemini") {
		words := strings.Fields(pool)
		return strings.Contains(model, words[len(words)-1])
	}
	return strings.Contains(pool, "claude") && strings.Contains(model, "claude") || strings.Contains(pool, "gpt") && strings.Contains(model, "gpt")
}
