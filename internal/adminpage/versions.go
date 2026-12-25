// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/adminpeople"
)

// registerVersions adds the earlier configs and going back to one.
func (p *Page) registerVersions(api *gin.RouterGroup) {
	path := func(c *gin.Context) string { return v8 + "/config-versions/" + url.PathEscape(c.Param("id")) }
	api.GET("/config-versions", p.signedIn(p.listVersions))
	api.GET("/config-versions/:id", p.signedIn(func(c *gin.Context, s session) {
		rec := p.send(c, s, http.MethodGet, path(c), nil, http.Header{}, nil)
		if p.turnedAway(c, rec) {
			return
		}
		var out map[string]json.RawMessage
		if etag, err := json.Marshal(rec.Header().Get("ETag")); rec.Code == http.StatusOK && err == nil && json.Unmarshal(rec.Body.Bytes(), &out) == nil {
			// what is shown is true for this config only
			out["etag"] = etag
			c.JSON(http.StatusOK, out)
			return
		}
		c.Data(rec.Code, "application/json; charset=utf-8", rec.Body.Bytes())
	}))
	api.POST("/config-versions/:id/restore", p.signedIn(func(c *gin.Context, s session) {
		var req struct {
			ETag     string `json:"etag"`
			AdminKey string `json:"admin_key"`
		}
		if !readBody(c, &req) {
			return
		}
		if req.ETag == "" {
			badBody(c)
			return
		}
		if !p.confirmed(c, s, strings.TrimSpace(req.AdminKey)) {
			return
		}
		rec := p.send(c, s, http.MethodPost, path(c)+"/restore", nil, http.Header{"If-Match": {req.ETag}}, nil)
		if p.turnedAway(c, rec) {
			return
		}
		if rec.Code == http.StatusPreconditionFailed {
			refuse(c, http.StatusConflict, "config_changed", "The gateway's config changed in the meantime. Look at the changes again.")
			return
		}
		c.Data(rec.Code, "application/json; charset=utf-8", rec.Body.Bytes())
	}))
}

// listVersions leaves out who changed what for a person who may not see the
// history, where the same is written.
func (p *Page) listVersions(c *gin.Context, s session) {
	status, raw, ok := p.call(c, s, http.MethodGet, v8+"/config-versions", nil, nil)
	if !ok {
		return
	}
	if status == http.StatusOK && !s.may(adminpeople.History, adminpeople.See) {
		var out map[string]json.RawMessage
		var versions []map[string]json.RawMessage
		if json.Unmarshal(raw, &out) != nil || json.Unmarshal(out["versions"], &versions) != nil {
			refuse(c, http.StatusInternalServerError, "internal_error", "The gateway could not read its own answer.")
			return
		}
		for _, v := range versions {
			delete(v, "changed_by")
			delete(v, "replaced_by")
		}
		list, err := json.Marshal(versions)
		if err != nil {
			refuse(c, http.StatusInternalServerError, "internal_error", "The gateway could not read its own answer.")
			return
		}
		out["versions"] = list
		c.JSON(status, out)
		return
	}
	c.Data(status, "application/json; charset=utf-8", raw)
}
