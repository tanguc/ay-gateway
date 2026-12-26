// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/api/handlers/management"
	"github.com/tanguc/ay-gateway/sdk/api/handlers"
)

const (
	maxNote   = 500
	maxModels = 200
	// maxShownName is in characters
	maxShownName = 80
	maxWeight    = 1_000_000
)

func (p *Page) registerAccounts(api *gin.RouterGroup) {
	api.GET("/accounts", p.signedIn(p.listAccounts))
	api.GET("/accounts/models", p.signedIn(p.accountModels))
	api.GET("/accounts/settings", p.signedIn(p.showAccount))
	api.POST("/accounts/settings", p.signedIn(p.changeAccount))
	api.POST("/accounts/status", p.signedIn(p.switchAccount))
	api.POST("/accounts/cooldown", p.signedIn(p.clearCooldown))
	api.POST("/accounts/test", p.signedIn(p.counted(p.testAccount)))
	api.POST("/accounts/remove", p.signedIn(p.removeAccount))
}

func badBody(c *gin.Context) {
	refuse(c, http.StatusBadRequest, "invalid_body", "The gateway could not read this request.")
}

// listedAccount finds an account by its exact name. A key from the config is not
// in that list: some routes behind this page would save the whole config anew
// for it, see providers.go.
func (p *Page) listedAccount(c *gin.Context, s session, name string) (account, bool) {
	list, ok := p.accounts(c, s)
	if !ok {
		return account{}, false
	}
	for _, a := range list {
		if name != "" && a.Name == name {
			return a, true
		}
	}
	refuse(c, http.StatusNotFound, "account_gone", "This account is no longer on the gateway.")
	return account{}, false
}

func (p *Page) switchAccount(c *gin.Context, s session) {
	var req struct {
		Name     string `json:"name"`
		Disabled *bool  `json:"disabled"`
		AdminKey string `json:"admin_key"`
	}
	if !readBody(c, &req) {
		return
	}
	if req.Disabled == nil {
		badBody(c)
		return
	}
	if *req.Disabled && !p.confirmed(c, s, strings.TrimSpace(req.AdminKey)) {
		return
	}
	if a, ok := p.listedAccount(c, s, req.Name); ok && p.keepsAsk(c, s, nil, a.ID) {
		p.pass(c, s, http.MethodPatch, v8+"/credentials/status", nil,
			gin.H{"name": a.Name, "auth_index": a.AuthIndex, "disabled": *req.Disabled})
	}
}

// removeAccount deletes one login file. The route behind it can also delete
// several, or all of them, which this page never asks for.
func (p *Page) removeAccount(c *gin.Context, s session) {
	var req struct {
		Name        string `json:"name"`
		ConfirmName string `json:"confirm_name"`
		AdminKey    string `json:"admin_key"`
	}
	if !readBody(c, &req) || !p.confirmed(c, s, strings.TrimSpace(req.AdminKey)) {
		return
	}
	a, ok := p.listedAccount(c, s, req.Name)
	if !ok || !p.keepsAsk(c, s, nil, a.ID) {
		return
	}
	// the page shows an account by the first of these it has
	shown := []string{a.Email, a.Label, strings.TrimSuffix(a.ID, ".json")}
	var list struct {
		Accounts []oneAccount `json:"accounts"`
	}
	// without it, as with a broken config file, the other names still do
	if _, ok = p.readAny(c, s, http.MethodGet, v8+"/accounts", nil, &list); !ok {
		return
	}
	for _, row := range list.Accounts {
		if row.ID == a.ID {
			shown = append(shown, row.Name)
		}
	}
	if req.ConfirmName == "" || !slices.Contains(shown, req.ConfirmName) {
		refuse(c, http.StatusBadRequest, "name_mismatch", "The name you typed is not the name of this account.")
		return
	}
	p.pass(c, s, http.MethodDelete, v8+"/credentials", url.Values{"name": {a.Name}}, nil)
}

// clearCooldown makes the gateway forget that an account is out of quota. It
// takes keys from the config too, which have no name but do have an index.
func (p *Page) clearCooldown(c *gin.Context, s session) {
	var req struct {
		AuthIndex string `json:"auth_index"`
	}
	if !readBody(c, &req) {
		return
	}
	p.pass(c, s, http.MethodPost, v8+"/routing/cooldown/reset", nil, gin.H{"auth_index": req.AuthIndex})
}

// testAccount sends one small request through one account. The provider's own
// refusal comes back with its status, also 401, which here says nothing about
// the session.
func (p *Page) testAccount(c *gin.Context, s session) {
	var req struct {
		ID    string `json:"id"`
		Model string `json:"model"`
	}
	if !readBody(c, &req) {
		return
	}
	if req.ID == "" {
		badBody(c)
		return
	}
	raw, _ := json.Marshal(gin.H{"name": req.ID, "model": strings.TrimSpace(req.Model)})
	start := time.Now()
	rec := p.send(c, s, http.MethodPost, v8+"/credentials/verify", nil, http.Header{"Content-Type": {"application/json"}}, raw)
	var out struct {
		Verified *bool  `json:"verified"`
		Error    string `json:"error"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if out.Verified == nil {
		if !p.turnedAway(c, rec) {
			c.Data(rec.Code, "application/json; charset=utf-8", rec.Body.Bytes())
		}
		return
	}
	c.JSON(http.StatusOK, gin.H{"verified": *out.Verified, "error": testReason(out.Error, s.who == nil || s.who.Access.Owner), "status": rec.Code, "ms": time.Since(start).Milliseconds()})
}

// testReason is why a test of an account failed. An owner and the admin key
// read where the request went, others the reason only.
func testReason(text string, owner bool) string {
	if text != "" && !owner {
		text = handlers.ClientErrorText(errors.New(text))
	}
	return short(hideSecrets(text), maxErrorText)
}

func (p *Page) accountModels(c *gin.Context, s session) {
	p.pass(c, s, http.MethodGet, v8+"/credentials/models", url.Values{"name": {c.Query("id")}}, nil)
}

// accountSettings are the settings kept in a login file next to the login.
type accountSettings struct {
	Priority *int              `json:"priority"`
	Weight   *int              `json:"weight"`
	Note     string            `json:"note"`
	Prefix   string            `json:"prefix"`
	Proxy    string            `json:"proxy"`
	Aliases  []json.RawMessage `json:"-"`
	Excluded []string          `json:"excluded_models"`
	// OddAliases: the file has them in a form this page does not know
	OddAliases bool `json:"odd_aliases"`
}

type modelAlias struct {
	Name  string `json:"name"`
	Alias string `json:"alias"`
	Fork  bool   `json:"fork"`
}

// readSettings takes the settings out of a login file. The account list has
// only some of them, so the file is read here; the login itself stays in this
// function.
func (p *Page) readSettings(c *gin.Context, s session, a account) (accountSettings, bool) {
	var file struct {
		Priority  json.RawMessage `json:"priority"`
		Weight    json.RawMessage `json:"weight"`
		Note      any             `json:"note"`
		Prefix    any             `json:"prefix"`
		Proxy     any             `json:"proxy_url"`
		OldProxy  any             `json:"proxy-url"`
		Aliases   json.RawMessage `json:"model_aliases"`
		OldAlias  json.RawMessage `json:"model-aliases"`
		Models    any             `json:"excluded_models"`
		OldModels any             `json:"excluded-models"`
	}
	out := accountSettings{Excluded: []string{}}
	rec := p.send(c, s, http.MethodGet, v8+"/credentials/download", url.Values{"name": {a.Name}}, http.Header{}, nil)
	if p.turnedAway(c, rec) {
		return out, false
	}
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &file) != nil {
		// no detail: it could quote the file
		refuse(c, http.StatusInternalServerError, "read_failed", "The gateway could not read the settings of this account.")
		return out, false
	}
	first := func(values ...any) any {
		for _, v := range values {
			if v != nil {
				return v
			}
		}
		return nil
	}
	text := func(v any) string { t, _ := v.(string); return strings.TrimSpace(t) }
	out.Priority, out.Weight = number(file.Priority), number(file.Weight)
	out.Note, out.Prefix, out.Proxy = text(file.Note), text(file.Prefix), text(first(file.Proxy, file.OldProxy))
	aliases := file.Aliases
	if len(aliases) == 0 {
		aliases = file.OldAlias
	}
	out.OddAliases = len(aliases) > 0 && json.Unmarshal(aliases, &out.Aliases) != nil
	switch list := first(file.Models, file.OldModels).(type) {
	case string:
		out.Excluded = lines(strings.Split(list, ","))
	case []any:
		for _, v := range list {
			out.Excluded = append(out.Excluded, text(v))
		}
		out.Excluded = lines(out.Excluded)
	}
	return out, true
}

func number(raw json.RawMessage) *int {
	var n int
	if json.Unmarshal([]byte(strings.Trim(string(raw), `"`)), &n) != nil || len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	return &n
}

// lines drops blanks and doubles and keeps the order.
func lines(in []string) []string {
	out := []string{}
	for _, v := range in {
		if v = strings.TrimSpace(v); v != "" && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

func (p *Page) showAccount(c *gin.Context, s session) {
	a, ok := p.listedAccount(c, s, c.Query("name"))
	if !ok {
		return
	}
	set, ok := p.readSettings(c, s, a)
	if !ok {
		return
	}
	set.Proxy = plainProxy(set.Proxy)
	aliases := []modelAlias{}
	for _, raw := range set.Aliases {
		var one modelAlias
		if json.Unmarshal(raw, &one) == nil && one.Name != "" && one.Alias != "" {
			aliases = append(aliases, one)
		}
	}
	c.JSON(http.StatusOK, struct {
		accountSettings
		Aliases []modelAlias `json:"aliases"`
	}{set, aliases})
}

// changeAccount saves the settings that were sent, in one write of the login
// file. A field that is not sent stays as it is.
func (p *Page) changeAccount(c *gin.Context, s session) {
	var req struct {
		Name     string          `json:"name"`
		NewName  *string         `json:"new_name"`
		Priority json.RawMessage `json:"priority"`
		Weight   json.RawMessage `json:"weight"`
		Note     *string         `json:"note"`
		Proxy    *string         `json:"proxy"`
		Aliases  *[]modelAlias   `json:"aliases"`
		Excluded *[]string       `json:"excluded_models"`
		AdminKey string          `json:"admin_key"`
	}
	if !readBody(c, &req) {
		return
	}
	if ai, _ := forAI(c); ai && req.Proxy != nil {
		notForAI(c)
		return
	}
	if req.Proxy != nil && s.who != nil && !s.who.Access.Owner {
		// a proxy gets the tokens of the login, and there is no key to ask for
		refuse(c, http.StatusForbidden, "owner_only", "A proxy gets the login of this account. Only an owner can change it.")
		return
	}
	confirmed := p.confirmed
	if req.Proxy != nil {
		// a proxy gets all traffic of the account
		confirmed = p.confirmedAnyway
	}
	if !confirmed(c, s, strings.TrimSpace(req.AdminKey)) {
		return
	}
	a, ok := p.listedAccount(c, s, req.Name)
	if !ok || !p.keepsAsk(c, s, nil, a.ID) {
		return
	}
	fields := gin.H{"name": a.Name}
	if req.NewName != nil {
		// only for people: the file, the id and what names them stay
		name := strings.TrimSpace(*req.NewName)
		if utf8.RuneCountInString(name) > maxShownName || strings.ContainsFunc(name, func(r rune) bool { return !unicode.IsPrint(r) }) || hideSecrets(name) != name {
			refuse(c, http.StatusBadRequest, "invalid_name", "Give it a name of one line, 80 characters at most.")
			return
		}
		fields[management.DisplayNameField] = name
	}
	for name, raw := range map[string]json.RawMessage{"priority": req.Priority, "weight": req.Weight} {
		if len(raw) == 0 {
			continue
		}
		n := number(raw)
		if n == nil && string(raw) != "null" || n != nil && (*n < -maxWeight || *n > maxWeight) || n != nil && name == "weight" && *n < 0 {
			refuse(c, http.StatusBadRequest, "invalid_number", "Priority is a whole number, weight a whole number from 0 to 1,000,000.")
			return
		}
		fields[name] = n
	}
	if req.Note != nil {
		if len(*req.Note) > maxNote {
			refuse(c, http.StatusBadRequest, "too_long", "This note is too long.")
			return
		}
		fields["note"] = strings.TrimSpace(*req.Note)
	}
	if req.Proxy != nil {
		proxy := strings.TrimSpace(*req.Proxy)
		if !validProxy(proxy) {
			refuse(c, http.StatusBadRequest, "invalid_proxy", "Write the proxy as socks5://host:port, http://host:port or https://host:port, or direct for none.")
			return
		}
		fields["proxy_url"] = proxy
	}
	if req.Excluded != nil {
		list := lines(*req.Excluded)
		if len(list) > maxModels {
			refuse(c, http.StatusBadRequest, "too_long", "This list is too long.")
			return
		}
		fields["excluded_models"] = list
	}
	if req.Aliases != nil {
		now, ok := p.readSettings(c, s, a)
		if !ok {
			return
		}
		if now.OddAliases {
			refuse(c, http.StatusConflict, "unsupported_config", "The model names in this login file are in a form the page cannot change.")
			return
		}
		list, ok := mergeAliases(now.Aliases, *req.Aliases)
		if !ok || len(list) > maxModels {
			refuse(c, http.StatusBadRequest, "invalid_alias", "Each line needs a model and another name for it, and a name can be there once.")
			return
		}
		fields["model_aliases"] = list
	}
	if len(fields) == 1 {
		refuse(c, http.StatusBadRequest, "nothing_changed", "Nothing was changed.")
		return
	}
	p.pass(c, s, http.MethodPatch, v8+"/credentials/fields", nil, fields)
}

// mergeAliases keeps what the page does not show of an alias: its display name
// and options, and entries that are no alias at all.
func mergeAliases(now []json.RawMessage, want []modelAlias) ([]map[string]any, bool) {
	out, seen := []map[string]any{}, map[string]bool{}
	old := map[string]map[string]any{}
	for _, raw := range now {
		var one modelAlias
		var all map[string]any
		if json.Unmarshal(raw, &all) != nil {
			continue
		}
		if json.Unmarshal(raw, &one) != nil || one.Name == "" || one.Alias == "" {
			out = append(out, all)
			continue
		}
		old[one.Name+"\n"+one.Alias] = all
	}
	for _, one := range want {
		one.Name, one.Alias = strings.TrimSpace(one.Name), strings.TrimSpace(one.Alias)
		if one.Name == "" || one.Alias == "" || seen[strings.ToLower(one.Alias)] {
			return nil, false
		}
		seen[strings.ToLower(one.Alias)] = true
		entry := old[one.Name+"\n"+one.Alias]
		if entry == nil {
			entry = map[string]any{"name": one.Name, "alias": one.Alias}
		}
		delete(entry, "fork")
		if one.Fork {
			entry["fork"] = true
		}
		out = append(out, entry)
	}
	return out, true
}

func validProxy(v string) bool {
	if v == "" || v == "direct" || v == "none" {
		return true
	}
	u, err := url.Parse(v)
	return err == nil && u.Hostname() != "" && slices.Contains([]string{"http", "https", "socks5", "socks5h"}, u.Scheme) && !strings.Contains(v, "[hidden]")
}
