// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	log "github.com/sirupsen/logrus"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
)

func unreadable(c *gin.Context, err error, what string) {
	log.WithError(err).Errorf("admin page: %s cannot be read", what)
	refuse(c, http.StatusInternalServerError, "read_failed", "The gateway could not read "+what+".")
}

// read runs a management read and decodes its answer. It answers itself when
// that fails.
func (p *Page) read(c *gin.Context, s session, path string, query url.Values, into any) bool {
	status, raw, ok := p.call(c, s, http.MethodGet, path, query, nil)
	if !ok {
		return false
	}
	if status != http.StatusOK {
		c.Data(status, "application/json; charset=utf-8", raw)
		return false
	}
	if err := json.Unmarshal(raw, into); err != nil {
		unreadable(c, err, "its own answer")
		return false
	}
	return true
}

// gatewayKey is the shown part of the first client key, which local tools use
// as the gateway's own. The consumers API does not say which pin holds it.
func (p *Page) gatewayKey(c *gin.Context, s session) (string, bool) {
	status, raw, ok := p.call(c, s, http.MethodGet, v8+"/config/access/api-keys", nil, nil)
	if !ok {
		return "", false
	}
	if status == http.StatusNotFound {
		return "", true
	}
	var keys []string
	if status != http.StatusOK || json.Unmarshal(raw, &keys) != nil {
		// no error detail: it can quote a key
		refuse(c, http.StatusInternalServerError, "read_failed", "The gateway could not read its client keys.")
		return "", false
	}
	if len(keys) == 0 {
		return "", true
	}
	return consumers.Short(consumers.Sum(keys[0])), true
}

func (p *Page) listConsumers(c *gin.Context, s session) {
	var out map[string]json.RawMessage
	if !p.read(c, s, v8+"/consumers", nil, &out) {
		return
	}
	first, ok := p.gatewayKey(c, s)
	if !ok {
		return
	}
	// a fingerprint is hex, so this is valid JSON
	out["gateway_key"] = json.RawMessage(`"` + first + `"`)
	if names, err := json.Marshal(p.keyNames(c, s)); err == nil {
		out["key_names"] = names
	}
	c.JSON(http.StatusOK, out)
}

// changeConsumer runs one change of a named key. A pin this gateway did not
// make takes force, which is sent only when the person typed the pin's name,
// and never for the gateway's own first key.
func (p *Page) changeConsumer(method, suffix string) gin.HandlerFunc {
	return p.signedIn(func(c *gin.Context, s session) {
		var req struct {
			Accounts    []string `json:"accounts"`
			ConfirmName string   `json:"confirm_name"`
			AdminKey    string   `json:"admin_key"`
		}
		if !readBody(c, &req) {
			return
		}
		name := c.Param("name")
		if req.Accounts != nil && method != http.MethodPut {
			refuse(c, http.StatusBadRequest, "invalid_body", "The gateway could not read this request.")
			return
		}
		if req.ConfirmName != "" && req.ConfirmName != name {
			refuse(c, http.StatusBadRequest, "name_mismatch", "The name you typed is not the name of this key.")
			return
		}
		if !p.checkKey(c, strings.TrimSpace(req.AdminKey)) {
			return
		}
		var query url.Values
		if req.ConfirmName != "" {
			force, ok := p.mayForce(c, s, name)
			if !ok {
				return
			}
			if force {
				query = url.Values{"force": {"true"}}
			}
		}
		var body any
		if method == http.MethodPut {
			body = gin.H{"accounts": req.Accounts}
		}
		p.pass(c, s, method, v8+"/consumers/"+url.PathEscape(name)+suffix, query, body)
	})
}

// mayForce says whether a change of this pin needs force. ok is false when it
// answered: for the gateway's own key and when it cannot tell.
func (p *Page) mayForce(c *gin.Context, s session, name string) (force, ok bool) {
	var list struct {
		Consumers []struct {
			Name      string `json:"name"`
			Protected bool   `json:"protected"`
			KeyList   []struct {
				Fingerprint string `json:"fingerprint"`
			} `json:"key_list"`
		} `json:"consumers"`
	}
	if !p.read(c, s, v8+"/consumers", nil, &list) {
		return false, false
	}
	first, ok := p.gatewayKey(c, s)
	if !ok {
		return false, false
	}
	for _, one := range list.Consumers {
		if one.Name != name || !one.Protected {
			continue
		}
		for _, key := range one.KeyList {
			if key.Fingerprint == first {
				refuse(c, http.StatusConflict, "gateway_key", "This is the gateway's own key. It cannot be changed here.")
				return false, false
			}
		}
		return true, true
	}
	return false, true
}

type usedName struct {
	Tokens int64  `json:"tokens"`
	Last   string `json:"last"`
}

// usedNames lists the names with stored usage. Usage stays under a name after
// its consumer is revoked, so a new one with that name starts with it.
func (p *Page) usedNames(c *gin.Context, s session) {
	var usage struct {
		Rows []struct {
			Day      string `json:"day"`
			Consumer string `json:"consumer"`
			Input    int64  `json:"input_tokens"`
			Output   int64  `json:"output_tokens"`
			Read     int64  `json:"cache_read_tokens"`
			Write    int64  `json:"cache_write_tokens"`
			Other    int64  `json:"other_tokens"`
		} `json:"rows"`
	}
	from := time.Now().AddDate(0, 0, 1-consumerusage.MaxDays).Format(consumerusage.DayLayout)
	if !p.read(c, s, v8+"/observability/usage/consumers", url.Values{"from": {from}}, &usage) {
		return
	}
	names := map[string]usedName{}
	for _, row := range usage.Rows {
		if !consumers.ValidName(row.Consumer) {
			continue
		}
		n := names[row.Consumer]
		n.Tokens += row.Input + row.Output + row.Read + row.Write + row.Other
		n.Last = slices.Max([]string{n.Last, row.Day})
		names[row.Consumer] = n
	}
	c.JSON(http.StatusOK, gin.H{"names": names})
}
