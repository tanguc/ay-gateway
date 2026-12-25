// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"context"
	"crypto/sha256"
	"errors"
	"maps"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/tanguc/ay-gateway/internal/kvstore"
	"github.com/tanguc/ay-gateway/internal/usageprices"
)

// MaxImport is the most records of one Import.
const MaxImport = 50000

// ImportRecord is one attempt from before the gateway counted them.
type ImportRecord struct {
	// ID tells the record from every other, so that it counts once
	ID string    `json:"id"`
	At time.Time `json:"at"`
	// AuthRef is the hex SHA-256 of the account id
	AuthRef  string  `json:"auth_ref,omitempty"`
	Provider string  `json:"provider,omitempty"`
	Model    string  `json:"model,omitempty"`
	Failed   bool    `json:"failed,omitempty"`
	Latency  float64 `json:"latency_ms,omitempty"`
	TTFT     float64 `json:"ttft_ms,omitempty"`
	Tokens   struct {
		Input        int64 `json:"input"`
		Output       int64 `json:"output"`
		CacheRead    int64 `json:"cache_read"`
		CacheWrite   int64 `json:"cache_write"`
		CacheWrite1h int64 `json:"cache_write_1h,omitempty"`
	} `json:"tokens"`
}

// ImportResult says what became of each record. Every record is in one of the
// first six numbers.
type ImportResult struct {
	Imported int64 `json:"imported"`
	// AlreadyImported are in the store from an earlier import
	AlreadyImported int64 `json:"already_imported"`
	// OwnCount are of a day, and an hour where those are still kept, that the
	// gateway counted itself
	OwnCount int64 `json:"counted_by_gateway"`
	// UnknownAccount are of accounts this gateway never had
	UnknownAccount int64 `json:"unknown_account"`
	OutOfRange     int64 `json:"out_of_range"`
	Invalid        int64 `json:"invalid"`

	// HoursOnly are the imported ones whose day the gateway counted itself, but
	// not their hour
	HoursOnly int64 `json:"imported_hours_only"`
	// Unpriced are the imported ones without a price, by model
	Unpriced map[string]int64 `json:"unpriced"`
	// OwnDays are the days left as the gateway counted them
	OwnDays []string `json:"days_counted_by_gateway"`
	// UnknownRefs are how many records each unknown account has
	UnknownRefs map[string]int64 `json:"unknown_refs"`
}

type importedSlot struct {
	own     bool
	rows    slotRows
	ids     map[[8]byte]struct{}
	changed bool
}

// Import adds records from another source. They are kept apart from what the
// gateway counts, and never go into a day or hour that it counted itself.
// Unknown accounts are left out unless keepUnknown is set.
func (r *Recorder) Import(ctx context.Context, records []ImportRecord, keepUnknown bool) (ImportResult, error) {
	res, err := r.importRecords(ctx, records, keepUnknown)
	if err == nil && res.Imported > 0 {
		r.reloadLive(ctx) // some can be of today
	}
	return res, err
}

func (r *Recorder) importRecords(ctx context.Context, records []ImportRecord, keepUnknown bool) (ImportResult, error) {
	res := ImportResult{Unpriced: map[string]int64{}, UnknownRefs: map[string]int64{}, OwnDays: []string{}}
	byRef := map[string]string{}
	for id := range r.about(ctx).accounts {
		byRef[AccountRef(id)] = id
		// the archive names an account by its file, without a folder
		if base := path.Base(strings.ReplaceAll(id, `\`, "/")); byRef[AccountRef(base)] == "" {
			byRef[AccountRef(base)] = id
		}
	}

	r.storeMu.Lock()
	defer r.storeMu.Unlock()
	client, ok := r.client()
	if !ok {
		return res, errors.New("the local store is off")
	}
	now := r.now()
	zone := now.Location()
	kept := now.UTC().Truncate(time.Hour).AddDate(0, 0, -HourDays)
	oldest := now.AddDate(0, 0, 1-MaxDays)
	slots := map[string]*importedSlot{}
	for i := range records {
		if at := records[i].At; !at.IsZero() {
			slots[daySlot(at.In(zone))] = nil
			if !at.Before(kept) {
				slots[hourSlot(at)] = nil
			}
		}
	}
	if err := r.loadImported(ctx, client, now, slots); err != nil {
		return res, err
	}

	ownDays := map[string]bool{}
	for i := range records {
		rec := &records[i]
		t := &rec.Tokens
		if rec.ID == "" || rec.At.IsZero() || min(t.Input, t.Output, t.CacheRead, t.CacheWrite, t.CacheWrite1h) < 0 || max(t.Input, t.Output, t.CacheRead, t.CacheWrite) > 1e12 {
			res.Invalid++
			continue
		}
		if rec.At.Before(oldest) || rec.At.After(now) {
			res.OutOfRange++
			continue
		}
		account := byRef[strings.ToLower(rec.AuthRef)]
		if account == "" {
			res.UnknownRefs[rec.AuthRef]++
			if !keepUnknown {
				res.UnknownAccount++
				continue
			}
			account = UnknownName
		}
		c := attempt(rec.Provider, rec.Model, usageprices.Tokens{Input: t.Input, Output: t.Output, CacheRead: t.CacheRead,
			CacheWrite: t.CacheWrite, CacheWrite1h: t.CacheWrite1h}, rec.At, rec.Failed, false)
		if !rec.Failed {
			if ms := int64(rec.TTFT); ms > 0 {
				c.ttftMs, c.ttftCount = ms, 1
			}
			if ms := int64(rec.Latency); ms > 0 {
				c.durationMs, c.durationCount = ms, 1
			}
		}
		sum := sha256.Sum256([]byte(rec.ID))
		id := [8]byte(sum[:8])
		row := rowID{UnknownName, account, modelName(rec.Model)}
		day, hour := slots[daySlot(rec.At.In(zone))], slots[hourSlot(rec.At)]
		if day.own {
			ownDays[rec.At.In(zone).Format(DayLayout)] = true
		}
		dayAdded, dayKnown := day.add(id, row, &c)
		hourAdded, hourKnown := hour.add(id, row, &c)
		switch {
		case dayAdded || hourAdded:
			res.Imported++
			if !dayAdded && !dayKnown {
				res.HoursOnly++
			}
			if c.unpriced > 0 {
				res.Unpriced[row.model]++
			}
		case dayKnown || hourKnown:
			res.AlreadyImported++
		default:
			res.OwnCount++
		}
	}
	res.OwnDays = append(res.OwnDays, slices.Sorted(maps.Keys(ownDays))...)

	var items []kvstore.KVItem
	for name, slot := range slots {
		if slot != nil && slot.changed {
			ids := make([]byte, 0, 8*len(slot.ids))
			for id := range slot.ids {
				ids = append(ids, id[:]...)
			}
			items = append(items, storedForm(importPrefix, importExtraPrefix, name, slot.rows)...)
			items = append(items, kvstore.KVItem{Key: importIDsPrefix + name, Value: ids, TTL: slotTTL(name)})
		}
	}
	if len(items) == 0 {
		return res, nil
	}
	return res, setAll(ctx, client, items)
}

func (s *importedSlot) add(id [8]byte, row rowID, c *cell) (added, known bool) {
	if s == nil || s.own {
		return false, false
	}
	if _, known = s.ids[id]; known {
		return false, true
	}
	s.ids[id] = struct{}{}
	s.rows.addCapped(row, c)
	s.changed = true
	return true, false
}

// loadImported reads what earlier imports stored, and finds the slots that are
// the gateway's own. The caller holds storeMu.
func (r *Recorder) loadImported(ctx context.Context, client kvstore.KVClient, now time.Time, slots map[string]*importedSlot) error {
	names := slices.Sorted(maps.Keys(slots))
	rows, errs := load(ctx, client, importPrefix, importExtraPrefix, names)
	if err := errors.Join(errs...); err != nil {
		return err
	}
	keys := make([]string, 0, 3*len(names))
	for _, name := range names {
		legacy := legacyPrefix + name // no such key for an hour
		if day, isDay := cutDay(name); isDay {
			legacy = legacyPrefix + day
		}
		keys = append(keys, importIDsPrefix+name, slotPrefix+name, legacy)
	}
	raw, found, err := client.KVMGet(ctx, keys...)
	if err != nil {
		return errors.New("read usage from the local store")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.drainLocked()
	today, hour := daySlot(now), hourSlot(now)
	for i, name := range names {
		slot := &importedSlot{rows: rows[i], ids: map[[8]byte]struct{}{}}
		ids := raw[3*i]
		if len(ids)%8 != 0 {
			return errSlot
		}
		for ; len(ids) > 0; ids = ids[8:] {
			slot.ids[[8]byte(ids[:8])] = struct{}{}
		}
		slot.own = found[3*i+1] || found[3*i+2] || name == today || name == hour || r.pending.slots[name] != nil
		slots[name] = slot
	}
	return nil
}
