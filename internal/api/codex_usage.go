package api

import (
	"context"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/runtime/executor/helps"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

const codexPlanEndedText = "the paid ChatGPT plan of this login has ended, only the models of the free plan are left"

var codexUsageURL = "https://chatgpt.com/backend-api/wham/usage"

// the upstream response can also contain account and user identifiers
type codexWindow struct {
	Used    *float64 `json:"used_percent"`
	Seconds int64    `json:"limit_window_seconds"`
	Reset   int64    `json:"reset_at,omitempty"`
	After   *int64   `json:"reset_after_seconds,omitempty"`
}

type codexWindows struct {
	Primary   *codexWindow `json:"primary_window,omitempty"`
	Secondary *codexWindow `json:"secondary_window,omitempty"`
}

// never keep a reading past its reset or restart a relative countdown on a cache hit
func (limits *codexWindows) prepare(now time.Time, until *time.Time) {
	prepare := func(w *codexWindow) *codexWindow {
		if w == nil || w.Used == nil {
			return nil
		}
		if w.Reset == 0 && w.After != nil {
			w.Reset = now.Unix() + *w.After
		}
		w.After = nil
		if reset := time.Unix(w.Reset, 0); w.Reset > 0 && reset.Before(*until) {
			*until = reset
		}
		return w
	}
	limits.Primary = prepare(limits.Primary)
	limits.Secondary = prepare(limits.Secondary)
}

type codexUsageReport struct {
	Plan   string       `json:"plan_type"`
	Limits codexWindows `json:"rate_limit"`
	Extra  []struct {
		Name    string       `json:"limit_name,omitempty"`
		Feature string       `json:"metered_feature,omitempty"`
		Limits  codexWindows `json:"rate_limit"`
	} `json:"additional_rate_limits,omitempty"`
	Resets *struct {
		Available *int `json:"available_count,omitempty"`
	} `json:"rate_limit_reset_credits,omitempty"`
	Credits *struct {
		Unlimited  bool        `json:"unlimited"`
		HasCredits bool        `json:"has_credits"`
		Balance    json.Number `json:"balance,omitempty"`
	} `json:"credits,omitempty"`
}

// headers says the same as the headers of an answer do, which is how the gateway
// keeps the limits of an account.
func (r *codexUsageReport) headers() http.Header {
	out := http.Header{"X-Codex-Plan-Type": {r.Plan}}
	put := func(prefix string, limits codexWindows) (any bool) {
		for name, w := range map[string]*codexWindow{"Primary": limits.Primary, "Secondary": limits.Secondary} {
			if w == nil || w.Used == nil || w.Reset <= 0 {
				continue
			}
			any = true
			out.Set(prefix+name+"-Used-Percent", strconv.FormatFloat(*w.Used, 'f', -1, 64))
			out.Set(prefix+name+"-Window-Minutes", strconv.FormatInt(w.Seconds/60, 10))
			out.Set(prefix+name+"-Reset-At", strconv.FormatInt(w.Reset, 10))
		}
		return any
	}
	put("X-Codex-", r.Limits)
	for _, extra := range r.Extra {
		id := helps.CodexLimitHeaderName(extra.Name)
		if id != "" && put("X-Codex-Additional-"+id+"-", extra.Limits) {
			out.Set("X-Codex-Additional-"+id+"-Limit-Name", extra.Name)
		}
	}
	if r.Credits != nil {
		out.Set("X-Codex-Credits-Has-Credits", strconv.FormatBool(r.Credits.HasCredits))
		out.Set("X-Codex-Credits-Unlimited", strconv.FormatBool(r.Credits.Unlimited))
		if r.Credits.Balance != "" {
			out.Set("X-Codex-Credits-Balance", r.Credits.Balance.String())
		}
	}
	return out
}

type codexUsageAnswer struct {
	identity   string
	until      time.Time
	status     int
	retryAfter string
	report     *codexUsageReport
}

func (s *Server) codexUsage(c *gin.Context) {
	ref := strings.ToLower(strings.TrimSpace(c.Query("auth")))
	if ref == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name the login: auth=<sha256 of its auth id>"})
		return
	}
	reads, all := s.limitsForClient(c)
	if s.handlers != nil && s.handlers.AuthManager != nil {
		for _, auth := range s.handlers.AuthManager.List() {
			if auth == nil || auth.Disabled || !strings.EqualFold(auth.Provider, "codex") || (!all && !reads(auth.ID)) {
				continue
			}
			if sha256Hex(auth.ID) != ref && (auth.FileName == "" || sha256Hex(filepath.Base(auth.FileName)) != ref) {
				continue
			}
			answer := s.codexUsageFor(c.Request.Context(), auth)
			// asked after the reading, which can be what shows that the plan ended
			if now, ok := s.handlers.AuthManager.GetByID(auth.ID); ok {
				if until, ended := now.PlanEnded(time.Now()); ended {
					refusal := gin.H{"type": ayauth.ErrorCodePlanEnded, "message": codexPlanEndedText}
					if !until.IsZero() {
						refusal["retry_at"] = until.UTC().Format(time.RFC3339)
					}
					c.JSON(http.StatusForbidden, gin.H{"error": refusal})
					return
				}
			}
			if answer.retryAfter != "" {
				c.Header("Retry-After", answer.retryAfter)
			}
			if answer.report == nil {
				c.JSON(answer.status, gin.H{"error": "could not read Codex limits"})
				return
			}
			c.JSON(http.StatusOK, answer.report)
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "no codex login on this gateway matches"})
}

func (s *Server) codexUsageFor(ctx context.Context, auth *ayauth.Auth) codexUsageAnswer {
	token, _ := auth.Metadata["access_token"].(string)
	account, _ := auth.Metadata["account_id"].(string)
	if strings.TrimSpace(token) == "" {
		return codexUsageAnswer{status: http.StatusServiceUnavailable}
	}
	identity := sha256Hex(account + "\x00" + token)
	defer s.oneQuestion(auth.ID)()
	if cached, ok := s.codexUsageCache.Load(auth.ID); ok {
		if answer := cached.(codexUsageAnswer); answer.identity == identity && time.Now().Before(answer.until) {
			return answer
		}
	}
	failed := codexUsageAnswer{status: http.StatusBadGateway}
	asked := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, codexUsageURL, nil)
	if err != nil {
		return failed
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	if account != "" {
		req.Header.Set("ChatGPT-Account-Id", account)
	}
	client := *helps.NewProxyAwareHTTPClient(ctx, s.getConfig(), auth, 0)
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		return failed
	}
	defer func() { _ = resp.Body.Close() }()
	now := time.Now()
	answer := codexUsageAnswer{identity: identity, status: resp.StatusCode}
	switch resp.StatusCode {
	case http.StatusUnauthorized:
		s.handlers.AuthManager.RenewRefusedCodexToken(auth)
		return answer
	case http.StatusTooManyRequests:
		answer.retryAfter = resp.Header.Get("Retry-After")
		answer.until = now.Add(5 * time.Minute)
	case http.StatusOK:
		const limit = 1 << 20
		body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
		var report codexUsageReport
		if err != nil || len(body) > limit || json.Unmarshal(body, &report) != nil || strings.TrimSpace(report.Plan) == "" {
			return failed
		}
		answer.until = now.Add(time.Minute)
		report.Limits.prepare(now, &answer.until)
		if report.Limits.Primary == nil && report.Limits.Secondary == nil {
			return failed
		}
		for i := range report.Extra {
			report.Extra[i].Limits.prepare(now, &answer.until)
		}
		answer.report = &report
		s.handlers.AuthManager.ObserveLimits(auth, report.headers(), asked)
	default:
		if resp.StatusCode >= 400 {
			return answer
		}
		return failed
	}
	s.codexUsageCache.Store(auth.ID, answer)
	return answer
}
