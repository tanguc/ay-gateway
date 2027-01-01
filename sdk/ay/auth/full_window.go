// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"strconv"
	"strings"
	"time"

	"github.com/tanguc/ay-gateway/internal/planlimits"
)

const (
	claudeUnifiedPrefix = "anthropic-ratelimit-unified-"
	codexSignalPrefix   = "x-codex-"
)

// LimitReached reports whether a window of the plan that covers the model is used
// up, by what the provider last said, and until when. model is the name the
// account knows it by, and "" asks for the windows that cover all models. Every
// place that tells how an account is, and the dry run, ask here.
//
// A window without a reset time does not count: nobody could say when it ends.
func (a *Auth) LimitReached(model string, now time.Time) (until time.Time, reached bool) {
	if a == nil {
		return time.Time{}, false
	}
	provider := strings.ToLower(strings.TrimSpace(a.Provider))
	switch provider {
	case "claude", "codex":
	case "antigravity":
		return a.antigravityLimitReached(model, now)
	default:
		return time.Time{}, false
	}
	model = strings.ToLower(canonicalModelKey(model))
	said := []QuotaState{a.Quota}
	// the last answer leaves out the windows of other models
	if state := existingModelState(a, model); state != nil {
		said = append(said, state.Quota)
	}
	seen := map[string]bool{}
	for _, quota := range said {
		signals := make(map[string]string, len(quota.Signals))
		for name, value := range quota.Signals {
			signals[strings.ToLower(name)] = strings.ToLower(strings.TrimSpace(value))
		}
		if paysBeyondPlan(provider, signals) {
			break
		}
		for _, window := range planlimits.Windows(signals, quota.ObservedAt, now) {
			if seen[window.Window] {
				continue
			}
			seen[window.Window] = true
			if window.UsedPercent >= 100 && window.ResetsAt != nil && window.ResetsAt.After(until) && windowCovers(provider, window.Window, model, signals) {
				until = *window.ResetsAt
			}
		}
	}
	return until, !until.IsZero()
}

// paysBeyondPlan reports whether requests go on, paid by use, when the plan is
// used up.
func paysBeyondPlan(provider string, signals map[string]string) bool {
	if provider == "claude" {
		return isAllowedClaudeWindowStatus(signals[claudeUnifiedPrefix+"overage-status"])
	}
	has, _ := strconv.ParseBool(signals[codexSignalPrefix+"credits-has-credits"])
	unlimited, _ := strconv.ParseBool(signals[codexSignalPrefix+"credits-unlimited"])
	return has || unlimited
}

// windowCovers reports whether requests for the model count towards a window.
func windowCovers(provider, window, model string, signals map[string]string) bool {
	if provider == "claude" {
		if window == "5h" || window == "7d" {
			return true
		}
		family, ok := strings.CutPrefix(window, "7d_")
		if family == "oi" {
			family = "fable"
		}
		return ok && family != "" && strings.Contains(model, family)
	}
	// Codex names a limit of its own models in front of the window
	if limit, _, own := strings.Cut(window, " "); own {
		return model != "" && signals[codexSignalPrefix+limit+"-limit-name"] == model
	}
	for name, value := range signals {
		if model != "" && value == model && strings.HasSuffix(name, "-limit-name") {
			return false
		}
	}
	return true
}
