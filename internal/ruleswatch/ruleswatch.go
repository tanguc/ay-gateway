// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

// Package ruleswatch keeps since when the access rules of the client keys do
// not run, and how many requests went through without them.
package ruleswatch

import (
	"context"
	"sync"
	"time"

	"github.com/MoeForge/moego/json"
	log "github.com/sirupsen/logrus"
	"github.com/tanguc/ay-gateway/internal/kvstore"
)

// State is what the rules do at a moment.
type State string

const (
	// Running rules hold for every key
	Running State = "running"
	// Off means there are rules, and every key reaches every account
	Off State = "off"
	// Closed is off while the config requires the plugin: nobody gets in
	Closed State = "closed"
	// Refused is a plugin that does not take its config: nobody gets in
	Refused State = "refused"
	// NotSetUp is off with nothing to enforce
	NotSetUp State = "not_set_up"
)

const (
	storeKey  = "access-rules:state"
	lookEvery = 10 * time.Second
	storeWait = 5 * time.Second
)

// Status is a State and what came of it.
type Status struct {
	State State `json:"state"`
	// Since is when the rules stopped running, nil while they run
	Since *time.Time `json:"since,omitempty"`
	// Exact is false when the gateway found them so at its start, without a
	// note of an earlier run
	Exact bool `json:"since_exact"`
	// Unchecked counts the requests that nothing checked since then
	Unchecked int64 `json:"unchecked_requests"`
}

// Watch follows the state of one gateway.
type Watch struct {
	now    func() time.Time
	client func() (kvstore.KVClient, bool)

	setMu     sync.RWMutex
	look      func(context.Context) State
	unchecked func() bool

	mu     sync.Mutex
	cur    Status
	read   bool
	dirty  bool
	saving sync.Mutex
}

// New returns a watch that knows nothing yet.
func New() *Watch { return &Watch{now: time.Now, client: kvstore.LocalClient} }

var defaultWatch = New()

// Default is the watch of the gateway.
func Default() *Watch { return defaultWatch }

// Set says how to find out. look may take a moment. unchecked says whether a
// request would pass without a check now; it runs for each and must be fast.
func (w *Watch) Set(look func(context.Context) State, unchecked func() bool) {
	w.setMu.Lock()
	w.look, w.unchecked = look, unchecked
	w.setMu.Unlock()
}

// Forget drops what the watch knows, not what is saved. It is for tests, which
// share one process.
func (w *Watch) Forget() {
	w.mu.Lock()
	w.cur, w.read, w.dirty = Status{}, false, false
	w.mu.Unlock()
}

func (w *Watch) funcs() (func(context.Context) State, func() bool) {
	w.setMu.RLock()
	defer w.setMu.RUnlock()
	return w.look, w.unchecked
}

// Request counts a request that is let through now if nothing checks it.
func (w *Watch) Request() {
	_, unchecked := w.funcs()
	if unchecked == nil || !unchecked() {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.readLocked()
	w.enterLocked(Off)
	w.cur.Unchecked++
	w.dirty = true
}

// Look finds out the state now.
func (w *Watch) Look(ctx context.Context) Status {
	look, _ := w.funcs()
	if look == nil {
		return Status{State: NotSetUp}
	}
	state := look(ctx)
	w.mu.Lock()
	w.readLocked()
	w.enterLocked(state)
	out := w.cur
	w.mu.Unlock()
	w.Save()
	return out
}

func (w *Watch) enterLocked(state State) {
	if w.cur.State == state {
		return
	}
	first := w.cur.State == ""
	w.cur, w.dirty = Status{State: state}, true
	if state != Running {
		now := w.now().UTC().Truncate(time.Second)
		w.cur.Since, w.cur.Exact = &now, !first
	}
}

// readLocked takes over what an earlier run of the gateway left.
func (w *Watch) readLocked() {
	if w.read {
		return
	}
	client, ok := w.client()
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), storeWait)
	defer cancel()
	raw, found, err := client.KVGet(ctx, storeKey)
	if err != nil {
		return // it tries again
	}
	w.read = true
	var old Status
	if !found || json.Unmarshal(raw, &old) != nil || old.State == "" {
		return
	}
	switch {
	case w.cur.State == "":
		w.cur = old
	case w.cur.State == old.State && old.Since != nil:
		w.cur.Since, w.cur.Exact = old.Since, old.Exact
		w.cur.Unchecked += old.Unchecked
	case w.cur.Since != nil:
		w.cur.Exact = true
	}
}

// Save writes what changed since the last time.
func (w *Watch) Save() {
	w.saving.Lock()
	defer w.saving.Unlock()
	client, ok := w.client()
	if !ok {
		return
	}
	w.mu.Lock()
	if !w.dirty || !w.read {
		w.mu.Unlock()
		return
	}
	raw, err := json.Marshal(w.cur)
	w.dirty = false
	w.mu.Unlock()
	if err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), storeWait)
		defer cancel()
		_, err = client.KVSet(ctx, storeKey, raw, kvstore.KVSetOptions{})
	}
	if err != nil {
		log.Warn("access rules: since when they do not run cannot be saved, a restart will forget it")
		w.mu.Lock()
		w.dirty = true
		w.mu.Unlock()
	}
}

// Run looks from time to time until ctx ends.
func (w *Watch) Run(ctx context.Context) {
	tick := time.NewTicker(lookEvery)
	defer tick.Stop()
	for {
		w.Look(ctx)
		select {
		case <-ctx.Done():
			w.Save()
			return
		case <-tick.C:
		}
	}
}
