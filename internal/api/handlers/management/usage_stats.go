// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package management

import (
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
	"github.com/tanguc/ay-gateway/internal/usageaccess"
	"github.com/tanguc/ay-gateway/internal/usageprices"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

const (
	defaultUsageTop = 10
	maxUsageTop     = 200
	// maxUsagePoints bounds groups times buckets, about 600 KB of an answer
	maxUsagePoints  = 10000
	maxUsageFilters = 50
)

// UsageAccounts lists the accounts of the gateway for the usage recorder, with
// the name the page shows and the limits their provider last sent. It takes no
// handler: the recorder asks while a config change can hold the handler's lock
// and wait for the recorder.
func UsageAccounts(manager *coreauth.Manager) []consumerusage.Account {
	if manager == nil {
		return nil
	}
	return usageAccountsOf(manager.List())
}

func usageAccountsOf(auths []*coreauth.Auth) []consumerusage.Account {
	sameName := map[string]int{}
	for _, auth := range auths {
		if auth != nil {
			sameName[auth.Attributes["compat_name"]]++
		}
	}
	var out []consumerusage.Account
	for _, auth := range auths {
		if auth == nil || auth.ID == "" {
			continue
		}
		a := consumerusage.Account{ID: auth.ID, Provider: auth.Provider, Name: usageAccountName(auth, sameName), Host: usageHost(auth)}
		if coreauth.ProviderSupportsQuotaObservation(auth.Provider) {
			a.Signals, a.ObservedAt = auth.Quota.Signals, auth.Quota.ObservedAt
		}
		out = append(out, a)
	}
	return out
}

// providerHosts are where requests go without a base URL of their own.
var providerHosts = map[string]string{
	"claude": "api.anthropic.com", "codex": "chatgpt.com", "gemini": "generativelanguage.googleapis.com", "aistudio": "generativelanguage.googleapis.com",
	"vertex": "aiplatform.googleapis.com", "antigravity": "cloudcode-pa.googleapis.com", "xai": "api.x.ai", "kimi": "api.kimi.com",
	"meta": "api.meta.ai", "devin": "server.codeium.com",
}

// usageHost is the host requests of an account go to, "" when only its executor
// knows.
func usageHost(auth *coreauth.Auth) string {
	if base := baseURLOf(auth); base != "" {
		return hostOf(base)
	}
	return providerHosts[strings.ToLower(auth.Provider)]
}

// baseURLOf is the address of an account's own, "" without one.
func baseURLOf(auth *coreauth.Auth) string {
	base := strings.TrimSpace(auth.Attributes["base_url"])
	if base == "" {
		base, _ = auth.Metadata["base_url"].(string)
	}
	return strings.TrimSpace(base)
}

func hostOf(base string) string {
	if !strings.Contains(base, "://") {
		base = "https://" + base
	}
	u, err := url.Parse(base)
	if err != nil {
		return ""
	}
	return strings.ToLower(u.Host)
}

// usageAccountName is the name people gave a login, or else its email, label or
// file name. A provider key
// has the name of its config entry, or else its provider, and a part of its
// hash where that is not enough to tell it from others.
func usageAccountName(auth *coreauth.Auth, sameName map[string]int) string {
	if kind, _ := auth.AccountInfo(); !strings.EqualFold(kind, "api_key") {
		for _, name := range []string{displayName(auth), authEmail(auth), auth.Label} {
			if name = strings.TrimSpace(name); name != "" {
				return name
			}
		}
		return strings.TrimSuffix(auth.ID, ".json")
	}
	name := strings.TrimSpace(auth.Attributes["compat_name"])
	if name != "" && sameName[auth.Attributes["compat_name"]] < 2 {
		return name
	}
	if name == "" {
		name = auth.Provider + " key"
	}
	if key := strings.TrimSpace(auth.Attributes["api_key"]); key != "" {
		name += " (" + consumers.Short(consumers.Sum(key)) + ")"
	}
	return name
}

// usagePeriod reads from and to: days, both included, or RFC 3339 times. ok is
// false when it answered.
func usagePeriod(c *gin.Context, now time.Time, zone *time.Location, days int) (from, to time.Time, times, ok bool) {
	bad := func(message string) { refuseUsage(c, "invalid_period", message) }
	parse := func(name string) (at time.Time, isTime, valid bool) {
		raw := c.Query(name)
		if day, err := consumerusage.ParseDay(raw, zone); err == nil {
			return day, false, true
		}
		at, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			bad(name + " must be a day like 2006-01-02 or a time like 2006-01-02T15:04:05Z")
		}
		return at, true, err == nil
	}
	to = consumerusage.DayStart(now, 1, zone)
	var toTime, fromTime bool
	if c.Query("to") != "" {
		if to, toTime, ok = parse("to"); !ok {
			return
		}
		if !toTime {
			to = consumerusage.DayStart(to, 1, zone)
		}
	}
	if from = to.AddDate(0, 0, -days); !toTime {
		from = consumerusage.DayStart(to, -days, zone)
	}
	if c.Query("from") != "" {
		if from, fromTime, ok = parse("from"); !ok {
			return
		}
	}
	if !from.Before(to) {
		bad("from must be before to")
		return from, to, false, false
	}
	return from, to, fromTime || toTime, true
}

func refuseUsage(c *gin.Context, code, message string) {
	c.JSON(http.StatusBadRequest, gin.H{"error": code, "message": message})
}

func oneOf(value string, allowed ...string) bool { return slices.Contains(allowed, value) }

// UsageView is whose usage a request may see, and in which form.
type UsageView struct {
	// Public is an answer to a client key: it has no account ids, which can
	// hold an email
	Public bool
	// Own limits the view to the usage of one consumer
	Own string
	// Unnamed is the view of a person who does not see accounts: each account
	// is a line without id, ref, name and host
	Unnamed bool
	// NoHost leaves out the host of a bought key, for a person who reads the
	// names of accounts and does not see them
	NoHost bool
	// Alive is how often an open stream says that it is there, for a page that
	// has to know soon when the line is dead. 0 is as for everybody
	Alive time.Duration
}

// RefuseUsage answers a key that asks for more than its own usage. It is the
// same for everything, and does not say what there is.
func RefuseUsage(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "usage_not_allowed", "message": "this client key can only see its own usage"})
}

func (v UsageView) access() string {
	if v.Own != "" {
		return usageaccess.Own
	}
	return usageaccess.All
}

// account hides what a view may not show of an account.
func (v UsageView) account(id, ref, name, host *string, provider string) {
	if v.Unnamed {
		*id, *ref, *name, *host = "", "", "", ""
		return
	}
	if v.NoHost {
		*host = ""
	}
	if !v.Public {
		return
	}
	if v.Own != "" {
		*host = ""
	}
	// a name is often the email of a person. An account the gateway does not have
	// any more can have its id for a name
	if !consumerusage.Placeholder(*id) && (v.Own != "" || *name == *id) {
		if provider == "" || consumerusage.Placeholder(provider) {
			provider = "account"
		}
		*name = provider + " " + (*ref)[:8]
	}
	*id = ""
}

// usageZone reads tz. ok is false when it answered.
func usageZone(c *gin.Context, zone *time.Location) (_ *time.Location, ok bool) {
	raw := c.Query("tz")
	if raw == "" {
		return zone, true
	}
	zone, err := time.LoadLocation(raw)
	if err != nil || raw == "Local" || len(raw) > 64 {
		refuseUsage(c, "invalid_query", "tz must be a time zone like Europe/Paris")
		return nil, false
	}
	return zone, true
}

// GetUsageStats answers one view of the usage: totals, the top groups and,
// with a bucket, each of them over time.
func (h *Handler) GetUsageStats(c *gin.Context) { ServeUsageStats(c, UsageView{}) }

// ServeUsageStats is GetUsageStats for a view.
func ServeUsageStats(c *gin.Context, view UsageView) {
	now := time.Now()
	recorder := consumerusage.Default()
	q := consumerusage.Query{Bucket: c.Query("bucket"), Zone: now.Location(), Order: c.DefaultQuery("order", consumerusage.Orders[0]),
		Top: defaultUsageTop, Filter: map[string][]string{}}
	bad := func(message string) { refuseUsage(c, "invalid_query", message) }
	if !oneOf(q.Bucket, "", "minute", "hour", "day") {
		bad("bucket must be minute, hour or day")
		return
	}
	switch c.Query("activity") {
	case "", "0":
	case "1":
		q.Activity = true
	default:
		bad("activity must be 0 or 1")
		return
	}
	if !slices.Contains(consumerusage.Orders, q.Order) {
		bad("order must be one of " + strings.Join(consumerusage.Orders, ", "))
		return
	}
	if raw := c.Query("top"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > maxUsageTop {
			bad("top must be a number from 1 to " + strconv.Itoa(maxUsageTop))
			return
		}
		q.Top = n
	}
	q.GroupBy = []string{}
	for name := range strings.SplitSeq(c.Query("group_by"), ",") {
		if name = strings.TrimSpace(name); name == "" || slices.Contains(q.GroupBy, name) {
			continue
		}
		if !slices.Contains(consumerusage.Dimensions, name) {
			bad("group_by takes " + strings.Join(consumerusage.Dimensions, ", "))
			return
		}
		q.GroupBy = append(q.GroupBy, name)
	}
	for _, name := range append(slices.Clone(consumerusage.Dimensions), consumerusage.HostFilter) {
		if q.Filter[name] = c.QueryArray(name); len(q.Filter[name]) > maxUsageFilters {
			bad("a filter takes 50 values at most")
			return
		}
	}
	if view.Own != "" {
		if len(q.Filter[consumerusage.HostFilter]) > 0 || slices.ContainsFunc(q.Filter["consumer"], func(name string) bool { return name != view.Own }) {
			RefuseUsage(c)
			return
		}
		q.Filter["consumer"] = []string{view.Own}
	}

	zone, ok := usageZone(c, now.Location())
	if !ok {
		return
	}
	from, to, times, ok := usagePeriod(c, now, zone, 7)
	if !ok {
		return
	}
	hoursFrom := recorder.HoursFrom(c.Request.Context())
	q.Hours = q.Bucket == "hour" || times
	switch {
	case q.Bucket == "minute":
		first, end := recorder.MinutesFrom(), now.Truncate(time.Minute).Add(time.Minute)
		if c.Query("from") == "" {
			from = first
		}
		// a question for exactly the last hours is a moment old when it gets here
		if from.Before(first.Add(-2 * time.Minute)) {
			refuseUsage(c, "minutes_gone", "minutes are kept for 3 hours; ask for hours instead")
			return
		}
		if from.Before(first) {
			from = first
		}
		if to.After(end) {
			to = end
		}
		if !from.Before(to) {
			refuseUsage(c, "invalid_period", "from must be before to and before now")
			return
		}
	case q.Hours && from.Before(now.AddDate(0, 0, -consumerusage.HourDays).Truncate(time.Hour)):
		refuseUsage(c, "hours_gone", "hours are kept for 8 days; ask for days instead")
		return
	case !q.Hours && c.Query("tz") != "":
		// days of the viewer are put together from hours, while those last
		if q.Hours = !from.Before(hoursFrom); !q.Hours {
			zone = now.Location()
			from, to, _, _ = usagePeriod(c, now, zone, 7)
		}
	}
	if from.AddDate(0, 0, consumerusage.MaxDays+1).Before(to) {
		refuseUsage(c, "invalid_period", "the period is 400 days at most")
		return
	}
	q.From, q.To, q.Zone = from, to, zone
	if q.Hours && !times {
		// where midnight is within an hour, that hour counts for the new day
		q.From, q.To = from.Truncate(time.Hour), to.Truncate(time.Hour)
	}
	buckets := q.Buckets()
	if q.Bucket != "" && len(buckets)*(q.Top+2) > maxUsagePoints {
		refuseUsage(c, "answer_too_large", "ask for a lower top, a shorter period or longer buckets")
		return
	}
	res, ok := askUsage(c, view, q)
	if !ok {
		return
	}

	name, offset := now.In(zone).Format("MST"), now.In(zone).Format("-07:00")
	if zone != now.Location() {
		name = zone.String()
	}
	if q.Bucket == "hour" || q.Bucket == "minute" {
		name, offset = "UTC", "+00:00"
	}
	for i := range res.Groups {
		if g := &res.Groups[i]; g.AccountRef != "" {
			view.account(&g.Account, &g.AccountRef, &g.AccountName, &g.UpstreamHost, g.Provider)
		}
	}
	out := gin.H{
		"from": from.Format(time.RFC3339), "to": to.Format(time.RFC3339), "bucket": q.Bucket, "timezone": name, "utc_offset": offset,
		"group_by": q.GroupBy, "order": q.Order, "totals": res.Totals, "groups": res.Groups,
		"hours_since": hoursFrom, "recording": recorder.Active(), "persistent": res.Persistent, "unreadable": append([]string{}, res.Unreadable...),
		"access": view.access(), "cost_basis": "api_list_price",
	}
	if q.Bucket != "" {
		out["buckets"], out["series"] = res.Buckets, res.Series
	}
	if q.Bucket == "minute" {
		out["minutes_since"] = recorder.MinutesSince().Truncate(time.Second)
	}
	if res.Rest != nil {
		out["rest"] = res.Rest
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, out)
}

// usageTurns bounds how many questions of client keys are worked on at a time,
// so that a key which asks for a year again and again takes no more than that.
var usageTurns = make(chan struct{}, 4)

// askUsage is Query for a view. ok is false when the client is gone.
func askUsage(c *gin.Context, view UsageView, q consumerusage.Query) (res consumerusage.Result, ok bool) {
	if view.Public {
		select {
		case usageTurns <- struct{}{}:
			defer func() { <-usageTurns }()
		case <-c.Request.Context().Done():
			return res, false
		}
	}
	return consumerusage.Default().Query(c.Request.Context(), q), true
}

// priceDays is how far back a model counts as in use.
const priceDays = 30

type usagePrice struct {
	Model string `json:"model"`
	// Provider is set where providers of the same model have different prices
	Provider string `json:"provider,omitempty"`
	usageprices.Rates
	Above *usageprices.RatesAbove `json:"above,omitempty"`
	// MoreAbove are those of still longer prompts, which few models have
	MoreAbove []usageprices.RatesAbove `json:"more_above,omitempty"`
	Source    string                   `json:"source"`
	FetchedAt *time.Time               `json:"fetched_at,omitempty"`
}

// GetUsagePrices lists what each model that was used of late costs.
func (h *Handler) GetUsagePrices(c *gin.Context) { ServeUsagePrices(c, UsageView{}) }

// ServeUsagePrices is GetUsagePrices for a view.
func ServeUsagePrices(c *gin.Context, view UsageView) {
	now := time.Now()
	zone := now.Location()
	q := consumerusage.Query{From: consumerusage.DayStart(now, 1-priceDays, zone), To: consumerusage.DayStart(now, 1, zone), Zone: zone,
		// by account too: it says where the requests went, and so whose list counts
		GroupBy: []string{"model", "provider", "account"}, Top: 5000, Filter: map[string][]string{}}
	if view.Own != "" {
		q.Filter["consumer"] = []string{view.Own}
	}
	res, ok := askUsage(c, view, q)
	if !ok {
		return
	}
	byModel, providers := map[string][]*usageprices.Price{}, map[string][]string{}
	for _, g := range res.Groups {
		if g.Requests == 0 || consumerusage.Placeholder(g.Model) {
			continue
		}
		p, known := usageprices.Find(g.Provider, g.UpstreamHost, g.Model), false
		for i, other := range byModel[g.Model] {
			known = known || other == p && providers[g.Model][i] == g.Provider
		}
		if !known {
			byModel[g.Model] = append(byModel[g.Model], p)
			providers[g.Model] = append(providers[g.Model], g.Provider)
		}
	}
	prices, unpriced := []usagePrice{}, []string{}
	for _, model := range slices.Sorted(maps.Keys(byModel)) {
		found := byModel[model]
		same := !slices.ContainsFunc(found, func(p *usageprices.Price) bool { return p != found[0] })
		for i, p := range found {
			if same && i > 0 {
				break
			}
			if p == nil {
				if !slices.Contains(unpriced, model) {
					unpriced = append(unpriced, model)
				}
				continue
			}
			line := usagePrice{Model: model, Source: p.Source}
			if !same {
				line.Provider = providers[model][i]
			}
			base, above := p.Effective()
			if line.Rates = base; len(above) > 0 {
				line.Above, line.MoreAbove = &above[0], above[1:]
			}
			if !p.Fetched.IsZero() {
				line.FetchedAt = &p.Fetched
			}
			prices = append(prices, line)
		}
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"currency": "USD", "per_tokens": 1000000, "built_in_date": usageprices.Date(), "access": view.access(),
		"prices": prices, "unpriced": unpriced})
}

// GetUsageLimits returns how the limits of the accounts filled up.
func (h *Handler) GetUsageLimits(c *gin.Context) {
	now := time.Now()
	from, to, _, ok := usagePeriod(c, now, time.UTC, 7)
	if !ok {
		return
	}
	if from.Before(now.AddDate(0, 0, -consumerusage.LimitDays-1)) || to.After(now.AddDate(0, 0, 2)) {
		refuseUsage(c, "invalid_period", "the limits are kept for 35 days")
		return
	}
	recorder := consumerusage.Default()
	lines, unreadable := recorder.Limits(c.Request.Context(), from, to, c.Query("account"))
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{
		"from": from.Format(time.RFC3339), "to": to.Format(time.RFC3339), "timezone": "UTC",
		"columns": []string{"time", "used_percent", "resets_at"}, "limits": lines,
		"recording": recorder.Active(), "unreadable": append([]string{}, unreadable...),
	})
}
