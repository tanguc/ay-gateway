// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	log "github.com/sirupsen/logrus"
	"github.com/tanguc/ay-gateway/internal/usageprices"
)

// Dimensions are what usage can be grouped by and filtered on.
var Dimensions = []string{"consumer", "account", "model", "provider", "app", "app_kind"}

// the places of the dimensions in a groupKey. A row has the first three and the
// app; the account decides the provider, and the app its kind
const (
	dimConsumer = iota
	dimAccount
	dimModel
	dimProvider
	dimApp
	dimKind
	dims

	rowApp  = 3 // the place of the app in a row
	rowDims = 4
)

// HostFilter is one more thing to filter on.
const HostFilter = "upstream_host"

// refPrefix goes before the hash of an account id in a filter.
const refPrefix = "sha256:"

// Orders are what the groups can be ranked by, the default first.
var Orders = []string{"tokens", "requests", "failed", "refused"}

// Query is one view of the usage. From is included, To is not.
type Query struct {
	From, To time.Time
	// Hours reads the hours instead of the days of the gateway
	Hours bool
	// Bucket is "minute", "hour", "day" or, for no line over time, "". Minutes
	// are read from memory, by when an attempt ended
	Bucket string
	// Zone is where a day starts when it is put together from hours
	Zone    *time.Location
	GroupBy []string
	// Filter is by dimension, or by HostFilter. An account is its id or
	// sha256: and its ref
	Filter map[string][]string
	Order  string
	Top    int
	// Activity asks for the working time
	Activity bool
}

// AccountRef is the public name of an account id, which can hold an email.
func AccountRef(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:])
}

// HoursFrom is the first hour that can be read now.
func (r *Recorder) HoursFrom(ctx context.Context) time.Time {
	kept := r.now().UTC().Truncate(time.Hour).AddDate(0, 0, -HourDays)
	r.mu.Lock()
	r.loadMetaLocked(ctx)
	since := r.meta.HoursSince
	r.mu.Unlock()
	if since.After(kept) {
		return since
	}
	return kept
}

// Buckets are the labels of the line over time, in order.
func (q Query) Buckets() []string { return q.plan().labels }

// plan is the slots to read, the bucket each belongs to, and the buckets with
// the minute since 1970 each starts at.
type plan struct {
	slots  []string
	bucket []int
	labels []string
	starts []int64
}

func (q Query) plan() plan {
	var p plan
	at := q.From
	step := func(t time.Time) time.Time { return DayStart(t, 1, q.From.Location()) }
	switch {
	case q.Bucket == "minute":
		step = func(t time.Time) time.Time { return t.Add(time.Minute) }
		at = q.From.UTC().Truncate(time.Minute)
	case q.Hours:
		step = func(t time.Time) time.Time { return t.Add(time.Hour) }
		at = q.From.UTC().Truncate(time.Hour)
	}
	for ; at.Before(q.To); at = step(at) {
		label := ""
		switch {
		case q.Bucket == "minute" || q.Bucket == "hour":
			label = at.UTC().Format(time.RFC3339)
		case q.Bucket == "day" && q.Hours:
			label = hourDay(at, q.Zone)
		case q.Bucket == "day":
			label = at.Format(DayLayout)
		}
		if len(p.labels) == 0 || p.labels[len(p.labels)-1] != label {
			p.labels = append(p.labels, label)
			p.starts = append(p.starts, at.Unix()/60)
		}
		switch {
		case q.Bucket == "minute":
			p.slots = append(p.slots, "")
		case q.Hours:
			p.slots = append(p.slots, hourSlot(at))
		default:
			p.slots = append(p.slots, daySlot(at))
		}
		p.bucket = append(p.bucket, len(p.labels)-1)
	}
	return p
}

// hourDay is the day an hour belongs to: the one its middle is in, for zones
// where a day starts within an hour.
func hourDay(hour time.Time, zone *time.Location) string {
	return hour.Add(30 * time.Minute).In(zone).Format(DayLayout)
}

// Sum is a Totals as an answer shows it. The averages are of the attempts that
// did not fail, and missing when none had the time.
type Sum struct {
	Totals
	AvgTTFTMs        *int64 `json:"avg_ttft_ms,omitempty"`
	AvgDurationMs    *int64 `json:"avg_duration_ms,omitempty"`
	CostUSD          string `json:"cost_usd"`
	CacheSavingsUSD  string `json:"cache_savings_usd"`
	UnpricedRequests int64  `json:"unpriced_requests"`
	WorkingSeconds   *int64 `json:"working_seconds,omitempty"`
	Sessions         *int64 `json:"sessions,omitempty"`
}

func average(sum, count int64) *int64 {
	if count == 0 {
		return nil
	}
	v := sum / count
	return &v
}

func sumOf(t Totals) Sum {
	return Sum{Totals: t, AvgTTFTMs: average(t.ttftMs, t.ttftCount), AvgDurationMs: average(t.durationMs, t.durationCount),
		CostUSD: usageprices.USD(t.cost), CacheSavingsUSD: usageprices.USD(t.savings), UnpricedRequests: max(0, t.unpriced)}
}

func (s *Sum) setWork(w work) { s.WorkingSeconds, s.Sessions = &w.seconds, &w.sessions }

// Series has one value per bucket in each list.
type Series struct {
	Requests         []int64  `json:"requests"`
	Failed           []int64  `json:"failed"`
	Refused          []int64  `json:"refused"`
	InputTokens      []int64  `json:"input_tokens"`
	OutputTokens     []int64  `json:"output_tokens"`
	CacheReadTokens  []int64  `json:"cache_read_tokens"`
	CacheWriteTokens []int64  `json:"cache_write_tokens"`
	OtherTokens      []int64  `json:"other_tokens"`
	AvgTTFTMs        []*int64 `json:"avg_ttft_ms"`
	AvgDurationMs    []*int64 `json:"avg_duration_ms"`
	CostUSD          []string `json:"cost_usd"`
	CacheSavingsUSD  []string `json:"cache_savings_usd"`
	UnpricedRequests []int64  `json:"unpriced_requests"`
	WorkingSeconds   []int64  `json:"working_seconds,omitempty"`
	Sessions         []int64  `json:"sessions,omitempty"`
}

func seriesOf(line []tally, days []work) *Series {
	if line == nil {
		return nil
	}
	s := &Series{}
	for i := range line {
		t := sumOf(line[i].totals())
		s.Requests = append(s.Requests, t.Requests)
		s.Failed = append(s.Failed, t.Failed)
		s.Refused = append(s.Refused, t.Refused)
		s.InputTokens = append(s.InputTokens, t.InputTokens)
		s.OutputTokens = append(s.OutputTokens, t.OutputTokens)
		s.CacheReadTokens = append(s.CacheReadTokens, t.CacheReadTokens)
		s.CacheWriteTokens = append(s.CacheWriteTokens, t.CacheWriteTokens)
		s.OtherTokens = append(s.OtherTokens, t.OtherTokens)
		s.AvgTTFTMs = append(s.AvgTTFTMs, t.AvgTTFTMs)
		s.AvgDurationMs = append(s.AvgDurationMs, t.AvgDurationMs)
		s.CostUSD = append(s.CostUSD, t.CostUSD)
		s.CacheSavingsUSD = append(s.CacheSavingsUSD, t.CacheSavingsUSD)
		s.UnpricedRequests = append(s.UnpricedRequests, t.UnpricedRequests)
	}
	for _, day := range days {
		s.WorkingSeconds = append(s.WorkingSeconds, day.seconds)
		s.Sessions = append(s.Sessions, day.sessions)
	}
	return s
}

// Group is one line of an answer. Only the grouped fields are set; an account
// always comes with its ref, name, provider and host.
type Group struct {
	Consumer     string `json:"consumer,omitempty"`
	Account      string `json:"account,omitempty"`
	AccountRef   string `json:"account_ref,omitempty"`
	AccountName  string `json:"account_name,omitempty"`
	Provider     string `json:"provider,omitempty"`
	UpstreamHost string `json:"upstream_host,omitempty"`
	Model        string `json:"model,omitempty"`
	App          string `json:"app,omitempty"`
	AppKind      string `json:"app_kind,omitempty"`
	Sum
	Series *Series `json:"series,omitempty"`
}

// Rest is what the groups past the top add up to.
type Rest struct {
	Groups int `json:"groups"`
	Sum
	Series *Series `json:"series,omitempty"`
}

// Result is the answer to a Query.
type Result struct {
	Totals  Sum
	Series  *Series
	Buckets []string
	Groups  []Group
	Rest    *Rest
	// Unreadable are the stored days or hours left out
	Unreadable []string
	Persistent bool
	// HoursSince is when the gateway began to record hours
	HoursSince time.Time
}

type groupKey [dims]string

// maxCells bounds the lines of one part, 4 MB.
var maxCells = 32000

// columns of a tally after the ones of a stored slot
const (
	colCost = baseColumns + iota
	colSavings
	colUnpriced
	colLast
	tallyColumns
)

// tally is a Totals for adding up many rows.
type tally [tallyColumns]int64

func (t *tally) add(o *tally) {
	for i := range colLast {
		t[i] += o[i]
	}
	t[colLast] = max(t[colLast], o[colLast])
}

func (t *tally) totals() Totals {
	var out Totals
	for i, field := range out.columns() {
		*field = t[i]
	}
	out.cost, out.savings, out.unpriced = t[colCost], t[colSavings], t[colUnpriced]
	if t[colLast] > 0 {
		out.LastAt = time.Unix(t[colLast], 0).UTC()
	}
	return out
}

func tallyOf(t *Totals) tally {
	var out tally
	for i, field := range t.columns() {
		out[i] = *field
	}
	out[colCost], out[colSavings], out[colUnpriced], out[colLast] = t.cost, t.savings, t.unpriced, max(0, t.LastAt.Unix())
	return out
}

func (t *tally) rank(order string) int64 {
	switch order {
	case "requests":
		return t[0]
	case "failed":
		return t[1]
	case "refused":
		return t[2]
	}
	// what a limit counts and what every list shows. Cache reads stand apart:
	// they are many times more and would decide the order alone
	return t[3] + t[4] + t[6] + t[7]
}

// view is a query with what it needs to look at a row.
type view struct {
	Query
	plan
	snap    *snapshot
	filters [dims][]string
	grouped [dims]bool
	hosts   []string
	// apps is set when the answer needs the app
	apps bool
}

// accountInfo is the provider and host of an account in an answer.
func (s *snapshot) accountInfo(id string) (provider, host string) {
	a := s.accounts[id]
	switch {
	case id == NoAccount:
		return NoAccount, ""
	case a.Provider == "":
		return UnknownName, a.Host
	}
	return a.Provider, a.Host
}

// part adds up a stretch of slots. Names become numbers once per slot, so a row
// costs a few additions.
type part struct {
	*view
	from, to int
	// the lines of a part begin at its first bucket
	first, buckets int
	// numbers of the names by dimension, -1 for one that is filtered out
	numbers [rowDims]map[string]int32
	names   [rowDims][]string
	index   map[[rowDims]int32]int32
	byKey   map[groupKey]int32
	kinds   []string // of the apps by number
	keys    []groupKey
	sums    []tally
	acts    []activity
	all     []tally
	// cells are the lines of all groups, one after the other. When they get too
	// many there are none, and a second pass fills the lines that are shown
	cells   []tally
	noCells bool

	// second pass: which line each group adds to
	line  []int32
	lines [][]tally

	// covered is what the rows with an app have of the slot that is read
	covered map[[3]int32]*coveredRow
}

// coveredRow has the counters and the minutes of the apps of a row. unpriced
// is without what a row of a slot starts with, see readBase.
type coveredRow struct {
	tally
	act activity
	// rest is what the row has besides, which was counted without an app
	rest tally
	// found is set by the row itself, and done when its rest is counted
	found, done bool
}

func (p *part) reset() {
	p.index, p.byKey = map[[rowDims]int32]int32{}, map[groupKey]int32{}
	for i := range p.numbers {
		p.numbers[i], p.names[i] = map[string]int32{}, nil
	}
	p.keys, p.sums, p.acts, p.kinds = nil, nil, nil, nil
	p.all, p.cells, p.noCells = make([]tally, p.buckets), nil, p.Bucket == ""
}

// number gives a name of a dimension its number.
func (p *part) number(dim int, name []byte) int32 {
	if n, ok := p.numbers[dim][string(name)]; ok {
		return n
	}
	stored := string(name)
	value := stored
	if dim == 0 {
		value = shownName(stored, func(n string) (int, bool) { v, in := p.snap.holders[n]; return v, in })
	}
	if dim == dimAccount {
		value = accountNow(p.snap.moved, stored)
	}
	filter, kind := p.filters[dimApp], ""
	if dim == rowApp {
		value, kind = p.snap.shownApp(stored)
	} else {
		filter = p.filters[dim]
	}
	pass := len(filter) == 0 || slices.Contains(filter, value) || dim == rowApp && stored != "" && slices.Contains(filter, stored)
	if dim == rowApp {
		pass = pass && (len(p.filters[dimKind]) == 0 || slices.Contains(p.filters[dimKind], kind))
	}
	if dim == dimAccount {
		if !pass {
			ref := refPrefix + AccountRef(value)
			pass = slices.ContainsFunc(p.filters[1], func(f string) bool { return strings.EqualFold(f, ref) })
		}
		provider, host := p.snap.accountInfo(value)
		pass = pass && (len(p.filters[dimProvider]) == 0 || slices.Contains(p.filters[dimProvider], provider))
		pass = pass && (len(p.hosts) == 0 || host != "" && slices.Contains(p.hosts, host))
	}
	n := int32(-1)
	if pass {
		n = int32(len(p.names[dim]))
		p.names[dim] = append(p.names[dim], value)
		if dim == rowApp {
			p.kinds = append(p.kinds, kind)
		}
	}
	p.numbers[dim][stored] = n
	return n
}

// group finds the group of a row, -1 for a row that is filtered out.
func (p *part) group(at [rowDims]int32) int32 {
	if at[0] < 0 || at[1] < 0 || at[2] < 0 || at[rowApp] < 0 {
		return -1
	}
	for i := range dimProvider {
		// with the provider the account decides, so it stays until the key
		if !p.grouped[i] && (i != dimAccount || !p.grouped[dimProvider]) {
			at[i] = 0
		}
	}
	if !p.grouped[dimApp] && !p.grouped[dimKind] {
		at[rowApp] = 0
	}
	n, ok := p.index[at]
	if ok {
		return n
	}
	var key groupKey
	for i := range dimProvider {
		if p.grouped[i] {
			key[i] = p.names[i][at[i]]
		}
	}
	if p.grouped[dimProvider] {
		key[dimProvider], _ = p.snap.accountInfo(p.names[dimAccount][at[dimAccount]])
	}
	if p.grouped[dimApp] {
		key[dimApp] = p.names[rowApp][at[rowApp]]
	}
	if p.grouped[dimKind] {
		key[dimKind] = p.kinds[at[rowApp]]
	}
	if n, ok = p.byKey[key]; !ok {
		n = int32(len(p.keys))
		p.byKey[key] = n
		p.keys, p.sums, p.acts = append(p.keys, key), append(p.sums, tally{}), append(p.acts, nil)
		if !p.noCells {
			p.cells = append(p.cells, make([]tally, p.buckets)...)
			if len(p.cells) > maxCells {
				p.foldCells()
				p.cells, p.noCells = nil, true
			}
		}
	}
	p.index[at] = n
	return n
}

func (p *part) add(slot int, group int32, t *tally) {
	bucket := p.bucket[slot] - p.first
	switch {
	case p.lines != nil:
		p.lines[p.line[group]][bucket].add(t)
	case p.noCells:
		p.sums[group].add(t)
		p.all[bucket].add(t)
	default: // the sums come from the cells
		p.cells[int(group)*p.buckets+bucket].add(t)
	}
}

// run adds up every slot. A blob that is damaged is dropped and all starts
// again, so half of one is never counted.
func (p *part) run() {
	for {
		p.reset()
		if !p.pass() {
			continue
		}
		p.foldCells()
		return
	}
}

func (p *part) foldCells() {
	for i := range p.cells {
		p.sums[i/p.buckets].add(&p.cells[i])
		p.all[i%p.buckets].add(&p.cells[i])
	}
}

func (p *part) pass() bool {
	for i := p.from; i < p.to; i++ {
		d := &p.snap.slots[i]
		p.covered = nil
		if d.base == nil || d.extra == nil {
			d.apps = nil // they can only split what is readable
		}
		if p.apps && d.apps != nil && !p.readApps(i, d.apps) {
			d.apps, d.bad = nil, true
			return false
		}
		covered := p.covered
		for n, blob := range []*[]byte{&d.base, &d.imported} {
			if n == 1 {
				p.covered = nil
			}
			if *blob != nil && !p.readBase(i, *blob) {
				*blob, d.bad = nil, true
				return false
			}
		}
		p.covered = covered
		for n, blob := range []*[]byte{&d.extra, &d.importedExtra} {
			if n == 1 {
				p.covered = nil
			}
			if *blob != nil && !p.readExtra(i, *blob) {
				*blob, d.bad = nil, true
				return false
			}
		}
		for key, c := range covered {
			if c.found && !c.done {
				p.addRest(i, key, c, tally{})
			}
		}
		one := func(id rowID, t tally, act activity) {
			group := p.group([rowDims]int32{p.number(0, []byte(id.consumer)), p.number(1, []byte(id.account)), p.number(2, []byte(id.model)), p.number(rowApp, []byte(id.app))})
			if group < 0 {
				return
			}
			p.add(i, group, &t)
			if p.Activity && p.lines == nil {
				p.acts[group].merge(act)
			}
		}
		if d.legacy != nil && decodeLegacyDay(d.legacy, func(id rowID, t *Totals) {
			if t.hasTokens() {
				t.unpriced = t.Requests - t.Failed
			}
			one(id, tallyOf(t), nil)
		}) != nil {
			d.legacy, d.bad = nil, true
			return false
		}
		for j := range d.rows {
			one(d.rows[j].rowID, tallyOf(&d.rows[j].Totals), d.rows[j].act)
		}
	}
	return true
}

// numbersOf gives the names of a blob their numbers when a row first uses them:
// a blob does not tell which name is of which dimension.
type numbersOf struct {
	names [][]byte
	known [3][]int32
	// app is the number of a row without an app
	app int32
}

const unset = math.MinInt32

func (p *part) numbersOf(names [][]byte) numbersOf {
	all := make([]int32, 3*len(names))
	for i := range all {
		all[i] = unset
	}
	n := len(names)
	return numbersOf{names, [3][]int32{all[:n], all[n : 2*n], all[2*n:]}, p.number(rowApp, nil)}
}

func (p *part) row(n *numbersOf, at [3]int) (ids [rowDims]int32) {
	ids[rowApp] = n.app
	for dim, i := range at {
		if ids[dim] = n.known[dim][i]; ids[dim] == unset {
			ids[dim] = p.number(dim, n.names[i])
			n.known[dim][i] = ids[dim]
		}
	}
	return ids
}

// readApps adds the rows that have an app, and notes what they cover of the
// rows without.
func (p *part) readApps(slot int, raw []byte) bool {
	r := reader{raw: raw}
	names, rows := r.open(appFormat)
	numbers := p.numbersOf(names)
	apps := make([]int32, len(names))
	for i := range apps {
		apps[i] = unset
	}
	p.covered = make(map[[3]int32]*coveredRow, rows)
	for ; rows > 0 && !r.bad; rows-- {
		at, app := r.rowNames(len(names)), r.name(len(names))
		if r.bad {
			return false
		}
		var t tally
		for i := range baseColumns {
			t[i] = r.varint()
		}
		t[colLast], t[colCost], t[colSavings], t[colUnpriced] = r.varint(), r.varint(), r.varint(), r.varint()
		r.varint() // the priced ones, only for saving
		ids := p.row(&numbers, at)
		if ids[0] < 0 || ids[1] < 0 || ids[2] < 0 {
			r.skipActivity()
			continue
		}
		key := [3]int32(ids[:])
		cover := p.covered[key]
		if cover == nil && numbers.app >= 0 {
			cover = &coveredRow{}
			p.covered[key] = cover
		}
		if ids[rowApp] = apps[app]; ids[rowApp] == unset {
			ids[rowApp] = p.number(rowApp, names[app])
			apps[app] = ids[rowApp]
		}
		group := p.group(ids)
		if cover != nil {
			cover.add(&t)
		}
		if p.Activity && p.lines == nil {
			r.activity(func(h hourBits) {
				if group >= 0 {
					p.acts[group].add(h)
				}
				if cover != nil {
					cover.act.add(h)
				}
			})
		} else {
			r.skipActivity()
		}
		if r.bad {
			return false
		}
		if group >= 0 {
			p.add(slot, group, &t)
		}
	}
	return !r.bad && r.left() == 0
}

func (p *part) readBase(slot int, raw []byte) bool {
	r := reader{raw: raw}
	names, rows := r.open(slotFormat)
	numbers := p.numbersOf(names)
	for ; rows > 0 && !r.bad; rows-- {
		at := r.rowNames(len(names))
		var t tally
		for i := range baseColumns {
			t[i] = r.varint()
		}
		t[colLast] = r.varint()
		if r.bad {
			return false
		}
		ids := p.row(&numbers, at)
		if t[3]|t[4]|t[5]|t[6]|t[7] != 0 {
			// until the extra of the row says that they were priced
			t[colUnpriced] = t[0] - t[1]
		}
		if c := p.covered[[3]int32(ids[:])]; c != nil {
			c.rest, c.found = t, true
			continue
		}
		if group := p.group(ids); group >= 0 {
			p.add(slot, group, &t)
		}
	}
	return !r.bad && r.left() == 0
}

func (p *part) readExtra(slot int, raw []byte) bool {
	r := reader{raw: raw}
	names, rows := r.open(extraFormat)
	numbers := p.numbersOf(names)
	for ; rows > 0 && !r.bad; rows-- {
		at := r.rowNames(len(names))
		if r.bad {
			return false
		}
		var t tally
		t[colCost], t[colSavings], t[colUnpriced] = r.varint(), r.varint(), r.varint()
		t[colUnpriced] -= max(0, r.varint())
		ids := p.row(&numbers, at)
		var act activity
		var group int32
		c := p.covered[[3]int32(ids[:])]
		if c != nil && c.found {
			act, group = c.act, p.addRest(slot, [3]int32(ids[:]), c, t)
		} else {
			c, group = nil, p.group(ids)
		}
		if p.Activity && p.lines == nil && group >= 0 {
			r.activity(func(h hourBits) {
				h.bits &^= act.at(h.hour)
				p.acts[group].add(h)
			})
		} else {
			r.skipActivity()
		}
		if r.bad {
			return false
		}
		if group >= 0 && c == nil {
			p.add(slot, group, &t)
		}
	}
	return !r.bad && r.left() == 0
}

// addRest counts what a row has more than its apps, exactly, so that the groups
// always add up to the row. It returns the group, or -1 when there is no more.
func (p *part) addRest(slot int, key [3]int32, c *coveredRow, extra tally) int32 {
	c.done = true
	last := c.rest[colLast]
	t := c.rest
	t.add(&extra)
	for i := range colLast {
		t[i] -= c.tally[i]
	}
	t[colLast] = 0
	if t == (tally{}) {
		return -1
	}
	switch {
	case last > c.tally[colLast]:
		t[colLast] = last
	case t[0]|t[2] != 0:
		// the last one had an app, so all that is known is the day or the hour
		t[colLast] = p.snap.slotStart(p.slots[slot]).Unix()
	}
	group := p.group([rowDims]int32{key[0], key[1], key[2], p.number(rowApp, nil)})
	if group >= 0 {
		p.add(slot, group, &t)
	}
	return group
}

func (r *reader) skipActivity() {
	for n := r.uvarint(); n > 0 && !r.bad; n-- {
		r.uvarint()
		r.take(8)
	}
}

// parts splits the slots over the processors, in order.
func (v *view) parts() []*part {
	n := max(1, min(runtime.GOMAXPROCS(0), 8, len(v.slots)/8))
	out := make([]*part, n)
	for i := range out {
		p := &part{view: v, from: i * len(v.slots) / n, to: (i + 1) * len(v.slots) / n}
		if p.from < p.to {
			p.first = v.bucket[p.from]
			p.buckets = v.bucket[p.to-1] - p.first + 1
		}
		out[i] = p
	}
	return out
}

func each(parts []*part, f func(*part)) {
	var wg sync.WaitGroup
	for _, p := range parts[1:] {
		wg.Go(func() { f(p) })
	}
	f(parts[0])
	wg.Wait()
}

// Query answers one view: totals, the top groups, what is left of them, and
// each of these over time.
func (r *Recorder) Query(ctx context.Context, q Query) Result {
	v := &view{Query: q, plan: q.plan(), hosts: q.Filter[HostFilter]}
	for i, name := range Dimensions {
		v.filters[i], v.grouped[i] = q.Filter[name], slices.Contains(q.GroupBy, name)
	}
	v.apps = v.grouped[dimApp] || v.grouped[dimKind] || len(v.filters[dimApp])+len(v.filters[dimKind]) > 0
	if q.Bucket == "minute" {
		v.snap = r.minuteSnapshot(ctx, v.starts, q.Activity)
	} else {
		v.snap = r.snapshot(ctx, v.slots, q.Activity, v.apps)
	}
	res := Result{Persistent: v.snap.persistent, HoursSince: v.snap.hoursSince, Groups: []Group{}}
	parts := v.parts()
	each(parts, (*part).run)
	for i := range v.snap.slots {
		if v.snap.slots[i].bad {
			log.Warn("consumer usage: a stored day or hour is left out")
			res.Unreadable = append(res.Unreadable, v.slots[i][len(dayPrefix):])
		}
	}

	line := make([]tally, len(v.labels))
	sums, acts := map[groupKey]*tally{}, map[groupKey]*activity{}
	var allActs activity
	for _, p := range parts {
		for i := range p.all {
			line[p.first+i].add(&p.all[i])
		}
		for i, key := range p.keys {
			if sums[key] == nil {
				sums[key], acts[key] = &tally{}, &activity{}
			}
			sums[key].add(&p.sums[i])
			acts[key].merge(p.acts[i])
			allActs.merge(p.acts[i])
		}
	}
	var total tally
	for i := range line {
		total.add(&line[i])
	}
	res.Totals = sumOf(total.totals())
	starts := v.starts
	if q.Bucket != "day" {
		starts = nil
	}
	var days []work
	if q.Activity {
		var all work
		all, days = allActs.sessions(starts)
		res.Totals.setWork(all)
	}

	keys := make([]groupKey, 0, len(sums))
	if len(q.GroupBy) > 0 {
		for key := range sums {
			keys = append(keys, key)
		}
	}
	sort.Slice(keys, func(i, j int) bool {
		if a, b := sums[keys[i]].rank(q.Order), sums[keys[j]].rank(q.Order); a != b {
			return a > b
		}
		if a, b := sums[keys[i]][0], sums[keys[j]][0]; a != b {
			return a > b
		}
		return slices.Compare(keys[i][:], keys[j][:]) < 0
	})
	top := keys[:min(len(keys), q.Top)]

	// the lines are filled in a second pass, for the groups that are shown only
	var lines [][]tally
	if q.Bucket != "" {
		res.Buckets = append([]string{}, v.labels...)
		res.Series = seriesOf(line, days)
		if len(keys) > 0 {
			lines = v.lines(parts, top)
		}
	}
	for i, key := range top {
		g := Group{Consumer: key[0], Account: key[1], Model: key[2], Provider: key[dimProvider], App: key[dimApp], AppKind: key[dimKind], Sum: sumOf(sums[key].totals())}
		var days []work
		if q.Activity {
			var all work
			all, days = acts[key].sessions(starts)
			g.setWork(all)
		}
		if lines != nil {
			g.Series = seriesOf(lines[i], days)
		}
		if v.grouped[dimAccount] {
			known := v.snap.accounts[g.Account]
			g.AccountRef = AccountRef(g.Account)
			if g.AccountName = known.Name; g.AccountName == "" {
				g.AccountName = g.Account
			}
			if g.UpstreamHost = known.Host; !v.grouped[dimProvider] {
				g.Provider = known.Provider
			}
		}
		res.Groups = append(res.Groups, g)
	}
	if left := keys[len(top):]; len(left) > 0 {
		var t tally
		for _, key := range left {
			t.add(sums[key])
		}
		res.Rest = &Rest{Groups: len(left), Sum: sumOf(t.totals())}
		if lines != nil {
			res.Rest.Series = seriesOf(lines[len(top)], nil)
		}
	}
	return res
}

// lines reads the slots once more, for the line of each of the top groups and,
// as the last one, of the rest.
func (v *view) lines(parts []*part, top []groupKey) [][]tally {
	at := map[groupKey]int32{}
	for i, key := range top {
		at[key] = int32(i)
	}
	empty := func(buckets int) [][]tally {
		cells := make([]tally, (len(top)+1)*buckets)
		out := make([][]tally, len(top)+1)
		for i := range out {
			out[i] = cells[i*buckets : (i+1)*buckets]
		}
		return out
	}
	each(parts, func(p *part) {
		p.line, p.lines = make([]int32, len(p.keys)), empty(p.buckets)
		for i, key := range p.keys {
			n, ok := at[key]
			if !ok {
				n = int32(len(top))
			}
			p.line[i] = n
		}
		if p.noCells {
			p.pass()
			return
		}
		for i := range p.cells {
			p.lines[p.line[i/p.buckets]][i%p.buckets].add(&p.cells[i])
		}
	})
	out := empty(len(v.labels))
	for _, p := range parts {
		for i := range out {
			for b := range p.buckets {
				out[i][p.first+b].add(&p.lines[i][b])
			}
		}
	}
	return out
}
