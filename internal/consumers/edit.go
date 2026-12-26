// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumers

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/tanguc/ay-gateway/internal/config"
	"gopkg.in/yaml.v3"
)

// Change is one planned edit of a consumer: the pin it leaves behind and the
// keys that come and go. Apply writes it into a config tree and Check proves
// on the result that nothing else moved.
type Change struct {
	// Name is "" for a change that only drops an unnamed key
	Name string
	// New is set for a consumer that did not exist
	New bool
	Pin *Pin // nil when the pin goes
	// AddKey is the new client key, "" when there is none
	AddKey string
	// DropSums are the hashes of the client keys that go
	DropSums []string
	// Entry holds the keys of the consumer with their rules. When it is nil
	// they are plain keys
	Entry *config.ManagedKey
	// OutSums are the hashes of the keys that leave api-keys for the entry,
	// and In are the keys that come back when the last rule is gone
	OutSums []string
	In      []string
	// RulesOnly is set for a change that leaves the pin as it is. It does not
	// need the plugin
	RulesOnly bool
	// Disable turns account-scope off: no pin and no scope is left, and the
	// plugin refuses such a config
	Disable bool
	// Enable turns account-scope back on, see CanTurnOn
	Enable bool
	// Require adds account-scope to plugins.require
	Require bool
	// Note is the new note, nil to leave it as it is
	Note *string
	// NoteSum is the hash of the key without a name that the note is for. Name
	// is "" then
	NoteSum string
	// AddPlain keeps AddKey out of Entry, in api-keys, in the place of the key
	// that moves to the entry. It is for the gateway's own key
	AddPlain bool
}

// PlanCreate plans a new consumer with a new key.
func (s *State) PlanCreate(name string, ids []string, key string) (*Change, error) {
	c, err := s.planNew(name, ids, Sum(key))
	if err != nil {
		return nil, err
	}
	c.AddKey = key
	return c, nil
}

// PlanAdopt plans a consumer that takes over an unnamed key. The key itself
// does not change, only what it reaches.
func (s *State) PlanAdopt(name string, ids []string, ref KeyRef, force bool) (*Change, error) {
	sum, err := s.unnamed(ref)
	if err != nil {
		return nil, err
	}
	if s.first(sum) && !force {
		return nil, refuse("protected", "this is the gateway's first client key, which local tools use as the gateway's own. Send force to limit it anyway")
	}
	return s.planNew(name, ids, sum)
}

// PlanRevokeUnnamed plans the end of an unnamed key.
func (s *State) PlanRevokeUnnamed(ref KeyRef) (*Change, error) {
	sum, err := s.unnamed(ref)
	if err != nil {
		return nil, err
	}
	if s.first(sum) {
		return nil, refuse("protected", "this is the gateway's first client key, which local tools use as the gateway's own. It cannot be revoked here")
	}
	return &Change{DropSums: []string{sum}}, nil
}

// KeyRef names a listed key without holding it: its place in the list and
// the start of its hash. Both must fit, so a list that changed since it was
// read gives a refusal and never another key.
type KeyRef struct {
	Index       int
	Fingerprint string
}

func (s *State) unnamed(ref KeyRef) (string, error) {
	sum, err := s.unpinned(ref)
	if err != nil {
		return "", err
	}
	if kind, _ := s.Owner(sum); kind != "" {
		return "", refuse("key_not_unnamed", "a pin or a scope lists this key; read the list again")
	}
	return sum, nil
}

// unpinned finds a key without a name, also one that a scope lists.
func (s *State) unpinned(ref KeyRef) (string, error) {
	if ref.Index < 0 || ref.Index >= len(s.Plain) || strings.TrimSpace(s.Plain[ref.Index]) == "" || Short(Sum(s.Plain[ref.Index])) != ref.Fingerprint {
		return "", refuse("key_list_changed", "no key with this fingerprint is at this index; read the list again")
	}
	sum := Sum(s.Plain[ref.Index])
	if slices.ContainsFunc(s.Keys, func(k string) bool { return Sum(k) != sum && Short(Sum(k)) == ref.Fingerprint }) {
		return "", refuse("ambiguous_key", "two client keys have this fingerprint; change them in the config file")
	}
	if kind, _ := s.Owner(sum); kind == "pin" {
		return "", refuse("key_not_unnamed", "a pin lists this key, so it has a name; read the list again")
	}
	return sum, nil
}

func (s *State) planNew(name string, ids []string, sum string) (*Change, error) {
	if !ValidName(name) {
		return nil, refuse("invalid_name", "name: use lower-case letters, digits, dashes and underscores, 63 at most, starting with a letter or digit")
	}
	if LooksLikeToken(name) || uuidShape.MatchString(name) {
		return nil, refuse("invalid_name", "the name looks like a token; choose a word that says who uses the key")
	}
	if slices.ContainsFunc(s.Keys, func(k string) bool { return strings.TrimSpace(k) == name }) {
		return nil, refuse("invalid_name", "the name is a client key")
	}
	if _, ok := s.Pins[name]; ok {
		return nil, refuse("name_in_use", "a consumer or pin already has this name")
	}
	if _, ok := s.Scopes[name]; ok || name == s.DefaultScope {
		return nil, refuse("name_in_use", "an account-scope scope has this name")
	}
	if s.Entry(name) != nil {
		return nil, refuse("name_in_use", "access.managed-keys still has an entry with this name; revoke it first")
	}
	pin, err := s.Place(ids)
	if err != nil {
		return nil, err
	}
	pin.KeySums = []string{sum}
	return &Change{Name: name, Pin: &pin, New: true, Enable: !s.Enabled, Require: !slices.Contains(s.Require, PluginID)}, nil
}

// CanTurnOn reports whether the plugin is only off because nothing was left
// to enforce, the state PlanRevoke leaves. With pins or other scopes left,
// someone turned it off on purpose, and turning it on would limit their keys.
func (s *State) CanTurnOn() bool {
	if s.Enabled || !s.PluginsEnabled || len(s.Pins) > 0 || !ValidName(s.DefaultScope) {
		return false
	}
	for name := range s.Scopes {
		if name != s.DefaultScope {
			return false
		}
	}
	return true
}

// PlanAccounts plans a new set of accounts for a consumer. Its keys stay.
func (s *State) PlanAccounts(name string, ids []string) (*Change, error) {
	old, err := s.pin(name)
	if err != nil {
		return nil, err
	}
	pin, err := s.Place(ids)
	if err != nil {
		return nil, err
	}
	entry := s.Entry(name)
	if entry != nil && entry.Template != "" {
		return nil, templateRefusal()
	}
	if entry != nil && entry.Pool != "" {
		return s.PlanPlace(name, pin, time.Now()) // it leaves the pool
	}
	pin.KeySums = old.KeySums
	return &Change{Name: name, Pin: &pin, Entry: entry}, nil
}

// PlanKey plans a new key for a consumer. The old ones end with it, or at
// until, so that both work for a while.
func (s *State) PlanKey(name, key string, now time.Time, until *time.Time) (*Change, error) {
	old, err := s.pin(name)
	if err != nil {
		return nil, err
	}
	entry := s.draft(name)
	keys := []config.ManagedKeyValue{{Key: key}}
	if until != nil {
		if s.FirstKey(name) {
			return s.planOwnKey(name, old, entry, key, now, *until)
		}
		for _, k := range entry.Keys {
			if ended(k, now) {
				continue
			}
			if k.EndsAt != nil {
				return nil, refuse("overlap_running", "an earlier key of this consumer still works; end that overlap first")
			}
			k.EndsAt = until
			keys = append(keys, k)
		}
		if len(keys) == 1 {
			return nil, refuse("no_key", "the gateway has no key for this consumer that could go on working")
		}
	}
	entry.Keys = keys
	c := s.settle(name, old, entry, now)
	c.AddKey = key
	return c, nil
}

// PlanEndOverlap plans the end of the keys that were replaced.
func (s *State) PlanEndOverlap(name string, now time.Time) (*Change, error) {
	old, err := s.pin(name)
	if err != nil {
		return nil, err
	}
	entry := s.draft(name)
	n := len(entry.Keys)
	entry.Keys = slices.DeleteFunc(entry.Keys, func(k config.ManagedKeyValue) bool { return k.EndsAt != nil })
	if len(entry.Keys) == n {
		return nil, refuse("no_overlap", "no earlier key of this consumer is left")
	}
	if len(entry.Keys) == 0 {
		return nil, refuse("no_key", "every key of this consumer has an end; make a new key instead")
	}
	return s.settle(name, old, entry, now), nil
}

// PlanRules plans new rules. edit changes the ones the consumer has.
func (s *State) PlanRules(name string, now time.Time, edit func(*config.ManagedKey)) (*Change, error) {
	old, err := s.pin(name)
	if err != nil {
		return nil, err
	}
	entry := s.draft(name)
	if len(entry.Keys) == 0 {
		return nil, refuse("no_key", "the gateway has no key for this consumer, so there is nothing to set rules for")
	}
	had := entry
	edit(&entry)
	if had.Template != "" && (!slices.Equal(had.Models, entry.Models) || had.Limits != entry.Limits) {
		return nil, templateRefusal()
	}
	if entry.HasRules() && s.FirstKey(name) {
		return nil, firstKeyRefusal()
	}
	c := s.settle(name, old, entry, now)
	// the pin keeps the hash of a key that ended until its next change, so
	// that a pause never has to wait for the plugin
	c.Pin, c.RulesOnly = &old, true
	return c, nil
}

func firstKeyRefusal() error {
	return refuse("first_key", "this is the gateway's first client key, which local tools use as the gateway's own. It cannot have rules; make another consumer for that")
}

func ended(k config.ManagedKeyValue, now time.Time) bool {
	return k.EndsAt != nil && !now.Before(*k.EndsAt)
}

// draft returns the rules of a consumer with the keys the gateway has for it,
// whichever list they are in.
func (s *State) draft(name string) config.ManagedKey {
	entry := config.ManagedKey{Name: name}
	if have := s.Entry(name); have != nil {
		entry = *have
	}
	entry.Models = slices.Clone(entry.Models)
	entry.Keys = nil
	for _, sum := range s.Pins[name].KeySums {
		if k, ok := s.value(sum); ok {
			entry.Keys = append(entry.Keys, k)
		}
	}
	return entry
}

func (s *State) value(sum string) (config.ManagedKeyValue, bool) {
	for _, m := range s.Managed {
		for _, k := range m.Keys {
			if Sum(k.Key) == sum {
				return k, true
			}
		}
	}
	for _, key := range s.Plain {
		if Sum(key) == sum {
			return config.ManagedKeyValue{Key: strings.TrimSpace(key)}, true
		}
	}
	return config.ManagedKeyValue{}, false
}

// settle works out where the keys of entry go: into managed-keys while there
// is a rule, into api-keys otherwise. All of it is one change of the config.
func (s *State) settle(name string, old Pin, entry config.ManagedKey, now time.Time) *Change {
	entry.Keys = slices.DeleteFunc(entry.Keys, func(k config.ManagedKeyValue) bool { return ended(k, now) })
	pin := old
	pin.KeySums = nil
	for _, k := range entry.Keys {
		pin.KeySums = append(pin.KeySums, Sum(k.Key))
	}
	c := &Change{Name: name, Pin: &pin}
	known := slices.Clone(old.KeySums)
	if have := s.Entry(name); have != nil {
		for _, k := range have.Keys {
			known = append(known, Sum(k.Key))
		}
	}
	for _, sum := range known {
		if !slices.Contains(pin.KeySums, sum) && !slices.Contains(c.DropSums, sum) {
			c.DropSums = append(c.DropSums, sum)
		}
	}
	if entry.HasRules() {
		if entry.ID == "" {
			entry.ID = newID()
		}
		c.Entry, c.OutSums = &entry, pin.KeySums
		return c
	}
	for _, k := range entry.Keys {
		if _, held := s.value(Sum(k.Key)); held && !slices.ContainsFunc(s.Plain, func(p string) bool { return Sum(p) == Sum(k.Key) }) {
			c.In = append(c.In, k.Key)
		}
	}
	return c
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b) // never fails, it ends the process instead
	return hex.EncodeToString(b)
}

// PlanRevoke plans the end of a consumer: its keys, its rules and its pin.
func (s *State) PlanRevoke(name string) (*Change, error) {
	old, err := s.pin(name)
	entry := s.Entry(name)
	if err != nil && entry == nil {
		return nil, err
	}
	drop := slices.Clone(old.KeySums)
	if entry != nil {
		for _, k := range entry.Keys {
			if sum := Sum(k.Key); !slices.Contains(drop, sum) {
				drop = append(drop, sum)
			}
		}
	}
	if !slices.ContainsFunc(s.Keys, func(k string) bool {
		return strings.TrimSpace(k) != "" && !slices.Contains(drop, Sum(k))
	}) {
		// a gateway without any client key lets every request in
		return nil, refuse("last_client_key", "this is the gateway's only client key; without one the gateway would accept every request. Add another key first")
	}
	c := &Change{Name: name, DropSums: drop}
	if err != nil {
		c.RulesOnly = true // it has no pin
		return c, nil
	}
	others := 0
	for scope := range s.Scopes {
		if scope != s.DefaultScope {
			others++
		}
	}
	c.Disable = len(s.Pins) == 1 && others == 0
	return c, nil
}

func (s *State) pin(name string) (Pin, error) {
	p, ok := s.Pins[name]
	if !ok {
		return p, refuse("not_found", "no consumer has this name")
	}
	return p, nil
}

// FirstKey reports whether the pin lists the gateway's first client key, the
// one ay and other local tools read as the gateway's own.
func (s *State) FirstKey(name string) bool {
	return slices.ContainsFunc(s.Pins[name].KeySums, s.first)
}

func (s *State) first(sum string) bool { return len(s.Plain) > 0 && sum == Sum(s.Plain[0]) }

// Apply writes the change into a config tree in the v8 layout.
func (c *Change) Apply(root *yaml.Node) error {
	access := ensure(root, "access", yaml.MappingNode)
	keys := ensure(access, "api-keys", yaml.SequenceNode)
	if keys == nil {
		return refuse("unsupported_config", "the config does not have the form this change needs")
	}
	keys.Content = c.plainAfter(keys.Content)
	if err := c.applyNotes(access); err != nil {
		return err
	}
	if c.Name == "" {
		return nil
	}
	if err := c.applyEntry(access); err != nil {
		return err
	}
	if c.RulesOnly {
		return nil
	}
	plugins := ensure(root, "plugins", yaml.MappingNode)
	block := ensure(ensure(plugins, "configs", yaml.MappingNode), PluginID, yaml.MappingNode)
	if block == nil {
		return refuse("unsupported_config", "the config does not have the form this change needs")
	}
	if c.Pin == nil {
		remove(child(block, "pins"), c.Name)
		if pins := child(block, "pins"); pins != nil && len(pins.Content) == 0 {
			remove(block, "pins")
		}
	} else {
		pin := ensure(ensure(block, "pins", yaml.MappingNode), c.Name, yaml.MappingNode)
		if pin == nil {
			return refuse("unsupported_config", "the config does not have the form this change needs")
		}
		if c.Pin.Scope != "" {
			set(pin, "scope", plain(c.Pin.Scope))
		} else {
			remove(pin, "scope")
		}
		set(pin, "credentials", list(c.Pin.Credentials))
		if len(c.Pin.Shared) > 0 {
			set(pin, "shared", list(c.Pin.Shared))
		} else {
			remove(pin, "shared")
		}
		set(pin, "client_keys_sha256", list(c.Pin.KeySums))
	}
	if c.Enable {
		set(block, "enabled", &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!bool", Value: "true"})
	}
	if c.Require {
		require := ensure(plugins, "require", yaml.SequenceNode)
		if require == nil {
			return refuse("unsupported_config", "plugins.require is not a list")
		}
		require.Content = append(require.Content, plain(PluginID))
	}
	if c.Disable {
		if require := child(plugins, "require"); require != nil {
			require.Content = slices.DeleteFunc(require.Content, func(n *yaml.Node) bool { return n.Value == PluginID })
		}
		set(block, "enabled", &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!bool", Value: "false"})
	}
	return nil
}

// plainAfter is what the change makes of the entries of api-keys.
func (c *Change) plainAfter(items []*yaml.Node) []*yaml.Node {
	toAdd := slices.Clone(c.In)
	if c.AddKey != "" && (c.Entry == nil || c.AddPlain) {
		toAdd = append(toAdd, c.AddKey)
	}
	kept := []*yaml.Node{}
	for _, item := range items {
		sum := Sum(item.Value)
		out := slices.Contains(c.OutSums, sum)
		if out && !c.AddPlain {
			continue
		}
		if out || slices.Contains(c.DropSums, sum) {
			// a replacement takes the place of the key it replaces
			if c.AddKey != "" && slices.Contains(toAdd, c.AddKey) {
				next := quoted(c.AddKey)
				next.HeadComment, next.LineComment, next.FootComment = item.HeadComment, item.LineComment, item.FootComment
				kept = append(kept, next)
				toAdd = slices.DeleteFunc(toAdd, func(k string) bool { return k == c.AddKey })
			}
			continue
		}
		kept = append(kept, item)
	}
	for _, key := range toAdd {
		kept = append(kept, quoted(key))
	}
	return kept
}

func (c *Change) applyEntry(access *yaml.Node) error {
	for _, field := range []string{"managed-keys", "pool-keys"} {
		list := child(access, field)
		at := -1
		if !absent(list) {
			if list.Kind != yaml.SequenceNode {
				return refuse("unsupported_config", "access.%s is not a list", field)
			}
			at = slices.IndexFunc(list.Content, func(n *yaml.Node) bool {
				name := child(n, "name")
				return name != nil && name.Value == c.Name
			})
		}
		if c.Entry == nil || (c.Entry.Pool != "") != (field == "pool-keys") {
			if at >= 0 {
				list.Content = slices.Delete(list.Content, at, at+1)
				if len(list.Content) == 0 {
					remove(access, field)
				}
			}
			continue
		}
		node := &yaml.Node{}
		if err := node.Encode(c.Entry); err != nil {
			return refuse("unsupported_config", "the rules cannot be written")
		}
		if at >= 0 {
			old := list.Content[at]
			node.HeadComment, node.LineComment, node.FootComment = old.HeadComment, old.LineComment, old.FootComment
			list.Content[at] = node
			continue
		}
		list = ensure(access, field, yaml.SequenceNode)
		list.Content = append(list.Content, node)
	}
	return nil
}

// After returns the state with the change in it. The key lists other than
// Managed are those of before.
func (c *Change) After(before *State) *State {
	after := *before
	after.Managed = c.managedAfter(before.Managed)
	after.Notes = c.notesAfter(before.Notes)
	after.Pins = maps.Clone(before.Pins)
	if after.Pins == nil {
		after.Pins = map[string]Pin{}
	}
	if c.Pin == nil {
		delete(after.Pins, c.Name)
	} else {
		after.Pins[c.Name] = *c.Pin
	}
	return &after
}

// managedAfter is what the change makes of the entries with rules.
func (c *Change) managedAfter(list config.ManagedKeys) config.ManagedKeys {
	out := slices.Clone(list)
	if c.Name == "" {
		return out
	}
	at := slices.IndexFunc(out, func(m config.ManagedKey) bool { return m.Name == c.Name })
	if c.Entry != nil && at >= 0 && (out[at].Pool == "") == (c.Entry.Pool == "") {
		out[at] = *c.Entry
		return out
	}
	if at >= 0 {
		out = slices.Delete(out, at, at+1)
	}
	switch {
	case c.Entry == nil:
	case c.Entry.Pool != "":
		out = append(out, *c.Entry)
	default:
		// behind the last one without a pool, which is where the file has it
		end := slices.IndexFunc(out, func(m config.ManagedKey) bool { return m.Pool != "" })
		if end < 0 {
			end = len(out)
		}
		out = slices.Insert(out, end, *c.Entry)
	}
	return out
}

// sameManaged compares by the written form: the same time can have two
// different values in memory.
func sameManaged(a, b config.ManagedKeys) bool {
	x, errX := yaml.Marshal([]config.ManagedKey(a))
	y, errY := yaml.Marshal([]config.ManagedKey(b))
	return errX == nil && errY == nil && len(a) == len(b) && (len(a) == 0 || bytes.Equal(x, y))
}

// SameEntry reports whether two entries hold the same keys and rules.
func SameEntry(a, b config.ManagedKey) bool {
	return sameManaged(config.ManagedKeys{a}, config.ManagedKeys{b})
}

// Check compares the state before the change with the one about to be saved.
// It is the last gate before the write: no key may lose its pin, and nothing
// but the consumer's own keys and pin may differ.
func (c *Change) Check(before, after *State) error {
	broken := func(what string) error {
		return refuse("unsafe_change", "refused: the saved config would %s", what)
	}
	var items []*yaml.Node
	for _, k := range before.Plain {
		items = append(items, plain(k))
	}
	var want []string
	for _, n := range c.plainAfter(items) {
		want = append(want, n.Value)
	}
	if !slices.Equal(want, after.Plain) {
		return broken("change other client keys")
	}
	if !sameManaged(c.managedAfter(before.Managed), after.Managed) {
		return broken("change the rules of other client keys")
	}
	if !maps.Equal(c.notesAfter(before.Notes), after.Notes) {
		return broken("change the notes of other client keys")
	}
	if len(after.Managed) > 0 && !after.Guard {
		// an older version would see no key at all and let everyone in
		return broken("open the gateway to everyone on an older version")
	}
	if len(before.Keys) > 0 && len(after.Keys) == 0 {
		return broken("leave the gateway without a client key")
	}
	pins := len(before.Pins)
	if _, had := before.Pins[c.Name]; c.Pin != nil && !had {
		pins++
	} else if c.Pin == nil && had {
		pins--
	}
	if len(after.Pins) != pins {
		return broken("change other pins")
	}
	for name, p := range before.Pins {
		if name != c.Name && !after.Pins[name].Equal(p) {
			return broken("change other pins")
		}
	}
	if got, ok := after.Pins[c.Name]; ok != (c.Pin != nil) || ok && !got.Equal(*c.Pin) {
		return broken("not hold the consumer's pin")
	}
	if c.AddKey != "" {
		if kind, name := after.Owner(Sum(c.AddKey)); kind != "pin" || name != c.Name {
			return broken("hold a key without its pin")
		}
	}
	if len(before.Scopes) != len(after.Scopes) || before.DefaultScope != after.DefaultScope {
		return broken("change the scopes")
	}
	for name, scope := range before.Scopes {
		got := after.Scopes[name]
		if !slices.Equal(got.Credentials, scope.Credentials) || !slices.Equal(got.KeySums, scope.KeySums) {
			return broken("change the scopes")
		}
	}
	if c.Name == "" || c.RulesOnly {
		// works with the plugin off too, so only that must stay as it was
		if before.PluginsEnabled != after.PluginsEnabled || before.Enabled != after.Enabled || !slices.Equal(before.Require, after.Require) {
			return broken("change account-scope")
		}
		return nil
	}
	required := slices.Contains(after.Require, PluginID)
	if c.Disable {
		if required || after.Enabled {
			return broken("require a plugin that has nothing to enforce")
		}
		return nil
	}
	if !after.PluginsEnabled || !after.Enabled || c.Require && !required ||
		slices.Contains(before.Require, PluginID) && !required {
		return broken("turn account-scope off")
	}
	return after.Validate()
}

// Applied reports whether a running config already holds the change.
func (c *Change) Applied(s *State) bool {
	if s == nil {
		return false
	}
	if c.AddKey != "" && !slices.Contains(s.Keys, c.AddKey) {
		return false
	}
	if slices.ContainsFunc(s.Keys, func(k string) bool { return slices.Contains(c.DropSums, Sum(k)) }) {
		return false
	}
	if c.Name != "" {
		var have, want config.ManagedKeys
		if e := s.Entry(c.Name); e != nil {
			have = config.ManagedKeys{*e}
		}
		if c.Entry != nil {
			want = config.ManagedKeys{*c.Entry}
		}
		if !sameManaged(have, want) {
			return false
		}
	}
	if c.Enable && !s.Enabled || c.Note != nil && s.Notes[c.noteName()] != *c.Note {
		return false
	}
	got, ok := s.Pins[c.Name]
	if c.Pin == nil {
		return !ok
	}
	return ok && got.Equal(*c.Pin)
}

// BlockTooLarge reports whether the account-scope block outgrew what the
// plugin accepts.
func BlockTooLarge(root *yaml.Node) bool {
	block := child(root, "plugins", "configs", PluginID)
	if absent(block) {
		return false
	}
	raw, err := yaml.Marshal(block)
	return err != nil || len(raw) > maxBlockBytes
}

// ensure returns the child node, made when missing or null, nil when it has
// another kind.
func ensure(n *yaml.Node, key string, kind yaml.Kind) *yaml.Node {
	if n == nil || n.Kind != yaml.MappingNode {
		return nil
	}
	tag := "!!map"
	if kind == yaml.SequenceNode {
		tag = "!!seq"
	}
	got := child(n, key)
	switch {
	case got == nil:
		got = &yaml.Node{Kind: kind, Tag: tag}
		n.Content = append(n.Content, plain(key), got)
	case absent(got):
		*got = yaml.Node{Kind: kind, Tag: tag, HeadComment: got.HeadComment, LineComment: got.LineComment, FootComment: got.FootComment}
	case got.Kind != kind:
		return nil
	case len(got.Content) == 0:
		got.Style = 0 // an empty [] or {} grows as a block
	}
	return got
}

func set(n *yaml.Node, key string, value *yaml.Node) {
	if old := child(n, key); old != nil {
		*old = *value
		return
	}
	n.Content = append(n.Content, plain(key), value)
}

func remove(n *yaml.Node, key string) {
	if n == nil {
		return
	}
	for i := 0; i+1 < len(n.Content); i += 2 {
		if n.Content[i].Value == key {
			n.Content = slices.Delete(n.Content, i, i+2)
			return
		}
	}
}

func plain(v string) *yaml.Node { return &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: v} }

// quoted keeps a value that is all digits a string.
func quoted(v string) *yaml.Node {
	n := plain(v)
	n.Style = yaml.DoubleQuotedStyle
	return n
}

func list(values []string) *yaml.Node {
	n := &yaml.Node{Kind: yaml.SequenceNode, Tag: "!!seq"}
	for _, v := range values {
		n.Content = append(n.Content, quoted(v))
	}
	return n
}
