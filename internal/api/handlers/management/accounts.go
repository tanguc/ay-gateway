// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package management

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	log "github.com/sirupsen/logrus"
	"github.com/tanguc/ay-gateway/internal/boughtkeys"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
	"github.com/tanguc/ay-gateway/internal/credentialweight"
	"github.com/tanguc/ay-gateway/internal/kvstore"
	"github.com/tanguc/ay-gateway/internal/registry"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	"gopkg.in/yaml.v3"
)

const (
	kindPlan   = "plan"
	kindBought = "bought_key"

	accountActive  = "active"
	accountOff     = "off"
	accountSignIn  = "needs_sign_in"
	accountLimit   = "limit_reached"
	accountResting = "resting"
	accountError   = "error"
	// AccountEnded is a login its provider refuses because the plan is over
	AccountEnded = "plan_ended"
	// AccountVerify is a login Google refuses until its owner confirms the account
	AccountVerify = coreauth.ErrorKindNeedsVerification

	// accountNotesKey holds the notes of bought keys in the local store. In the
	// config an older gateway would not start with them
	accountNotesKey = "accounts:v1:notes"
)

func accountKindOf(auth *coreauth.Auth) string {
	if auth.AuthKind() == coreauth.AuthKindAPIKey {
		return kindBought
	}
	return kindPlan
}

// accountAuths returns the accounts the gateway runs with.
func (h *Handler) accountAuths() []*coreauth.Auth {
	h.mu.Lock()
	manager := h.authManager
	h.mu.Unlock()
	if manager == nil {
		return nil
	}
	return slices.DeleteFunc(manager.List(), func(a *coreauth.Auth) bool { return a == nil || a.ID == "" })
}

const maxAccountNote = 500

type accountUse struct {
	Consumers []string `json:"consumers"`
}

type accountKeyRow struct {
	Key         int         `json:"key"`
	Fingerprint string      `json:"fingerprint"`
	ID          string      `json:"id"`
	Rank        int         `json:"rank"`
	Weight      int         `json:"weight"`
	Enabled     bool        `json:"enabled"`
	State       string      `json:"state"`
	Until       *time.Time  `json:"until"`
	UsedBy      *accountUse `json:"used_by"`
}

// accountRow is one line of the list of accounts, a plan or a bought key.
type accountRow struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Provider string `json:"provider"`
	Format   string `json:"format"`
	Name     string `json:"name"`
	Note     string `json:"note"`
	Email    string `json:"email,omitempty"`
	// Plan is missing when nothing is known about it, see AccountFacts
	Plan string `json:"plan,omitempty"`
	// Scope is the group of account-scope, missing without one group for all of it
	Scope string     `json:"scope,omitempty"`
	Since *time.Time `json:"since,omitempty"`
	// Address and what follows it are those of a bought key of the config
	Address string     `json:"address,omitempty"`
	Proxy   string     `json:"proxy,omitempty"`
	Group   *int       `json:"group,omitempty"`
	Enabled bool       `json:"enabled"`
	State   string     `json:"state"`
	Until   *time.Time `json:"until"`
	// VerifyURL is where the owner confirms an account that needs_verification
	VerifyURL string                 `json:"verify_url,omitempty"`
	Billing   string                 `json:"billing"`
	Limits    []consumerusage.Window `json:"limits"`
	Priority  int                    `json:"priority"`
	// Weight is missing when the keys of the account have different ones
	Weight *int `json:"weight,omitempty"`
	// AccountIDs are the ids keys name it by
	AccountIDs []string           `json:"account_ids"`
	Keys       []accountKeyRow    `json:"keys,omitempty"`
	Models     []boughtkeys.Model `json:"models,omitempty"`
	UsedBy     *accountUse        `json:"used_by"`
	// AskAI marks an account the key of Ask AI reaches, see AskReach
	AskAI bool `json:"ask_ai,omitempty"`
}

// AccountState says in one word how an account is, and until when if known. All that
// tells about an account asks here, so a login that is signed out and has no plan
// any more says everywhere that it needs a sign-in.
func AccountState(auth *coreauth.Auth, now time.Time) (string, *time.Time) {
	if auth.Disabled || auth.Status == coreauth.StatusDisabled {
		return accountOff, nil
	}
	if isPersistentAuthFailure(auth, now) || auth.RequiresSignIn {
		if accountKindOf(auth) == kindBought {
			return accountError, nil
		}
		return accountSignIn, nil
	}
	if _, until, needed := auth.NeedsVerification(now); needed {
		if until.IsZero() {
			return AccountVerify, nil
		}
		return AccountVerify, &until
	}
	if until, ended := auth.PlanEnded(now); ended {
		if until.IsZero() {
			return AccountEnded, nil
		}
		return AccountEnded, &until
	}
	unavailable, status, _, next := reconcileAuthFileCooldownState(auth, now)
	var until *time.Time
	if !next.IsZero() && next.After(now) {
		until = &next
	}
	full, reached := auth.LimitReached("", now)
	switch {
	case unavailable && auth.Quota.Exceeded:
		if at := auth.Quota.NextRecoverAt; until == nil && at.After(now) {
			until = &at
		}
		if reached && (until == nil || full.After(*until)) {
			until = &full
		}
		return accountLimit, until
	case reached:
		return accountLimit, &full
	case unavailable:
		return accountResting, until
	case status == coreauth.StatusError:
		return accountError, nil
	}
	return accountActive, nil
}

func usersOfAccount(state *consumers.State, ids ...string) *accountUse {
	use := &accountUse{Consumers: []string{}}
	for _, name := range slices.Sorted(maps.Keys(state.Pins)) {
		order, _ := state.Order(name)
		if slices.ContainsFunc(ids, func(id string) bool {
			return id != "" && (state.Reaches(state.Pins[name], id) || slices.Contains(order.IDs(), id))
		}) {
			use.Consumers = append(use.Consumers, name)
		}
	}
	return use
}

// ListAccounts returns the plans and the bought keys in one list, with what
// uses them.
func (h *Handler) ListAccounts(c *gin.Context) {
	rows, state, err := h.accountRows()
	if err != nil {
		refuseConsumer(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"accounts": rows, "groups": accountGroups(state)})
}

func (h *Handler) accountRows() ([]accountRow, *consumers.State, error) {
	h.mu.Lock()
	_, _, doc, _, err := h.readConfigV8()
	manager, facts := h.authManager, h.facts
	h.mu.Unlock()
	if err != nil {
		return nil, nil, err
	}
	root := doc.Content[0]
	state, err := consumers.FromRoot(root)
	if err != nil {
		return nil, nil, err
	}
	now := time.Now()
	live, usage := map[string]*coreauth.Auth{}, map[string]consumerusage.Account{}
	auths := h.accountAuths()
	for _, auth := range auths {
		live[auth.ID] = auth
	}
	for _, a := range UsageAccounts(manager) {
		usage[a.ID] = a
	}
	h.consumers.originMu.Lock()
	notes := h.accountNotesLocked()
	h.consumers.originMu.Unlock()

	ask := AskReach(root)
	rows, bought := []accountRow{}, map[string]bool{}
	for _, group := range boughtkeys.List(root) {
		row := accountRow{ID: group.Provider + "/" + strconv.Itoa(group.Group), Kind: kindBought, Provider: group.Provider, Format: boughtkeys.Format(group.Provider),
			Name: group.Name, Note: notes[noteName(group.Provider, group.Name)], Address: group.Address, Group: &group.Group, Billing: "pay_by_use",
			Limits: []consumerusage.Window{}, Priority: group.Priority, Proxy: groupProxy(root, group.Provider, group.Group), AccountIDs: []string{}, Keys: []accountKeyRow{}, Models: group.Models}
		for _, key := range group.Keys {
			one := accountKeyRow{Key: key.Index, Fingerprint: key.Fingerprint, ID: key.ID, Rank: key.Rank, Weight: key.Weight, Enabled: !key.Off, State: accountOff}
			if auth := live[key.ID]; auth != nil && !key.Off {
				one.State, one.Until = AccountState(auth, now)
				one.Enabled = one.State != accountOff
			} else if !key.Off {
				one.State = accountError // the running gateway does not have it
			}
			if key.ID != "" {
				bought[key.ID] = true
				row.AccountIDs = append(row.AccountIDs, key.ID)
			}
			one.UsedBy = usersOfAccount(state, key.ID)
			row.Enabled = row.Enabled || one.Enabled
			row.Keys = append(row.Keys, one)
		}
		if len(row.Models) == 0 {
			row.Models = ownModels(group)
		}
		// the first key that works speaks for the account
		order := slices.SortedStableFunc(slices.Values(row.Keys), func(a, b accountKeyRow) int { return a.Rank - b.Rank })
		row.State, row.Until = order[0].State, order[0].Until
		if at := slices.IndexFunc(order, func(k accountKeyRow) bool { return k.State == accountActive }); at >= 0 {
			row.State, row.Until = accountActive, nil
		}
		if !slices.ContainsFunc(row.Keys, func(k accountKeyRow) bool { return k.Weight != row.Keys[0].Weight }) {
			row.Weight = &row.Keys[0].Weight
		}
		row.UsedBy, row.Scope = usersOfAccount(state, row.AccountIDs...), scopeOfAll(state, row.AccountIDs)
		row.AskAI = ask != nil && slices.ContainsFunc(row.AccountIDs, ask)
		rows = append(rows, row)
	}

	plans := []accountRow{}
	for _, auth := range auths {
		if bought[auth.ID] {
			continue
		}
		row := accountRow{ID: auth.ID, Kind: accountKindOf(auth), Provider: auth.Provider, Format: boughtkeys.Format(auth.Provider), Name: usage[auth.ID].Name,
			Note: accountNote(auth), Billing: "plan", Limits: consumerusage.Windows(usage[auth.ID], now), Priority: accountPriority(auth), Weight: accountWeight(auth),
			AccountIDs: []string{auth.ID}, UsedBy: usersOfAccount(state, auth.ID)}
		if row.Kind == kindBought {
			row.Billing = "pay_by_use"
		} else {
			row.Email, row.Since = authEmail(auth), addedAt(auth)
			if facts.Plan != nil {
				row.Plan = facts.Plan(auth)
			}
		}
		row.Scope = scopeOfAll(state, row.AccountIDs)
		row.AskAI = ask != nil && ask(auth.ID)
		row.State, row.Until = AccountState(auth, now)
		row.Enabled = row.State != accountOff
		if row.State == AccountVerify {
			row.VerifyURL, _, _ = auth.NeedsVerification(now)
		}
		if row.State == AccountEnded {
			row.Limits = []consumerusage.Window{} // an answer from before the refusal can come in late
		}
		plans = append(plans, row)
	}
	slices.SortFunc(plans, func(a, b accountRow) int { return strings.Compare(a.ID, b.ID) })
	return append(plans, rows...), state, nil
}

// ownModels are the models of a group that has the provider's whole list.
func ownModels(group boughtkeys.Account) []boughtkeys.Model {
	seen, out := map[string]bool{}, []boughtkeys.Model{}
	for _, name := range group.Excluded {
		if !strings.Contains(name, "*") {
			seen[strings.ToLower(name)] = true
			out = append(out, boughtkeys.Model{Name: name})
		}
	}
	for _, name := range registeredModels(group) {
		if !seen[strings.ToLower(name)] {
			seen[strings.ToLower(name)] = true
			out = append(out, boughtkeys.Model{Name: name, On: true})
		}
	}
	slices.SortFunc(out, func(a, b boughtkeys.Model) int { return strings.Compare(a.Name, b.Name) })
	return out
}

func registeredModels(group boughtkeys.Account) []string {
	var out []string
	for _, key := range group.Keys {
		for _, model := range registry.GetGlobalRegistry().GetModelsForClient(key.ID) {
			out = append(out, model.ID)
		}
	}
	return out
}

func accountNote(auth *coreauth.Auth) string {
	if note := strings.TrimSpace(auth.Attributes["note"]); note != "" {
		return note
	}
	note, _ := auth.Metadata["note"].(string)
	return strings.TrimSpace(note)
}

func accountPriority(auth *coreauth.Auth) int {
	n, _ := strconv.Atoi(strings.TrimSpace(auth.Attributes["priority"]))
	return n
}

func accountWeight(auth *coreauth.Auth) *int {
	weight, err := credentialweight.ParseString(auth.Attributes[coreauth.AttributeWeight])
	if err != nil {
		weight = credentialweight.Default
	}
	n := int(weight)
	return &n
}

func noteName(provider, name string) string { return provider + "/" + name }

func (h *Handler) accountNotesLocked() map[string]string {
	out := maps.Clone(h.consumers.notes)
	if client, ok := kvstore.LocalClient(); ok {
		stored := map[string]string{}
		if raw, found, err := client.KVGet(context.Background(), accountNotesKey); err == nil && found && json.Unmarshal(raw, &stored) == nil {
			out = stored
		}
	}
	if out == nil {
		out = map[string]string{}
	}
	return out
}

func (h *Handler) saveAccountNote(name, note string) {
	h.consumers.originMu.Lock()
	defer h.consumers.originMu.Unlock()
	notes := h.accountNotesLocked()
	if notes[name] = note; note == "" {
		delete(notes, name)
	}
	h.consumers.notes = notes
	client, ok := kvstore.LocalClient()
	if !ok {
		return
	}
	raw, err := json.Marshal(notes)
	if err == nil {
		_, err = client.KVSet(context.Background(), accountNotesKey, raw, kvstore.KVSetOptions{})
	}
	if err != nil {
		log.Warn("accounts: the note of a bought key was not saved, it is gone after a restart")
	}
}

// PatchBoughtKeys changes the ranks of the keys of one bought key account, its
// models and its note, in the same form for every format.
func (h *Handler) PatchBoughtKeys(c *gin.Context) {
	var body struct {
		Provider string              `json:"provider"`
		Group    *int                `json:"group"`
		Name     string              `json:"name"`
		Ranks    []boughtkeys.Rank   `json:"ranks"`
		Models   []boughtkeys.Switch `json:"models"`
		Note     *string             `json:"note"`
	}
	err := readConsumerBody(c, &body)
	switch {
	case err != nil:
	case body.Group == nil || body.Ranks == nil && body.Models == nil && body.Note == nil:
		err = &updateError{http.StatusBadRequest, "invalid_body", "name the provider, the group and its name, and at least one of ranks, models and note"}
	case body.Note != nil && utf8.RuneCountInString(*body.Note) > maxAccountNote:
		err = &updateError{http.StatusBadRequest, "too_long", "the note can have 500 characters"}
	}
	if err != nil {
		refuseConsumer(c, err)
		return
	}
	moved := &updateError{http.StatusConflict, "key_moved", "the bought keys changed in the meantime, read the list again"}
	ids := func(root *yaml.Node) (out []string) {
		for _, group := range boughtkeys.List(root) {
			for _, key := range group.Keys {
				out = append(out, key.ID)
			}
		}
		return out
	}
	var had []string
	up, err := h.updateConfigV8(func(root *yaml.Node) error {
		if err := personStill(c.Request.Context()); err != nil {
			return err
		}
		groups := boughtkeys.List(root)
		at := slices.IndexFunc(groups, func(g boughtkeys.Account) bool {
			return g.Provider == body.Provider && g.Group == *body.Group && g.Name == body.Name
		})
		if at < 0 {
			return moved
		}
		setAuditTarget(c, body.Provider+"/"+body.Name)
		had = ids(root)
		if body.Ranks != nil {
			if err := boughtkeys.SetRanks(root, body.Provider, *body.Group, body.Name, body.Ranks); err != nil {
				return keyError(err)
			}
		}
		if body.Models != nil {
			if err := boughtkeys.SetModels(root, body.Provider, *body.Group, body.Name, body.Models, registeredModels(groups[at])); err != nil {
				return keyError(err)
			}
		}
		return nil
	}, func(root *yaml.Node) error {
		if !slices.Equal(had, ids(root)) {
			return &updateError{http.StatusConflict, "unsafe_change", "refused: this would have changed other accounts"}
		}
		return nil
	})
	if err != nil {
		refuseConsumer(c, err)
		return
	}
	c.Set(auditDetailKey, strings.TrimSpace(fmt.Sprintf("ranks=%d models=%d", len(body.Ranks), len(body.Models))))
	if body.Note != nil {
		h.saveAccountNote(noteName(body.Provider, body.Name), strings.TrimSpace(*body.Note))
	}
	useConfigServerID(c, up.serverID)
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), h.consumerWait())
	defer cancel()
	h.reloadConfigAfterManagementSave(ctx, up.reload)
	rows, _, err := h.accountRows()
	if err != nil {
		refuseConsumer(c, err)
		return
	}
	out := gin.H{"status": "ok"}
	for _, row := range rows {
		if row.Group != nil && *row.Group == *body.Group && row.Provider == body.Provider {
			out["account"] = row
		}
	}
	c.JSON(http.StatusOK, out)
}

func keyError(err error) error {
	var refused *boughtkeys.Error
	if !errors.As(err, &refused) {
		return err
	}
	status := http.StatusBadRequest
	if refused.Code == "key_moved" || refused.Code == "unsupported_config" {
		status = http.StatusConflict
	}
	return &updateError{status, refused.Code, refused.Message}
}
