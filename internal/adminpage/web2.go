// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"bytes"
	"compress/gzip"
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
)

// built is what `bun run build` in web/ writes. It is committed, so go build
// needs no other tool.
//
//go:embed all:web2
var built embed.FS

// builtFile is one of the assets. Their names have a hash of what is in them.
type builtFile struct {
	body []byte
	kind string
	// packed is made at the first request, nil when it saves nothing
	packed func() []byte
}

var builtIndex, builtFiles = loadBuilt()

func loadBuilt() (string, map[string]builtFile) {
	out := map[string]builtFile{}
	index, _ := built.ReadFile("web2/index.html")
	entries, _ := fs.ReadDir(built, "web2/assets")
	for _, e := range entries {
		body, err := built.ReadFile("web2/assets/" + e.Name())
		if err != nil {
			continue
		}
		f := builtFile{body: body, kind: assetKinds[path.Ext(e.Name())], packed: func() []byte { return nil }}
		if f.kind == "" {
			f.kind = "application/octet-stream"
		}
		if strings.HasPrefix(f.kind, "text/") || strings.HasPrefix(f.kind, "image/svg") {
			f.packed = sync.OnceValue(func() []byte { return pack(body) })
		}
		out[e.Name()] = f
	}
	return string(index), out
}

func pack(body []byte) []byte {
	var buf bytes.Buffer
	w, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return nil
	}
	if _, err = w.Write(body); err != nil || w.Close() != nil || buf.Len() >= len(body) {
		return nil
	}
	return buf.Bytes()
}

// registerDocuments adds the page itself. It has an address for every screen,
// and all of them are the same document.
func (p *Page) registerDocuments(root *gin.RouterGroup) {
	for _, route := range []string{"/:page", "/:page/:a", "/:page/:a/:b", "/:page/:a/:b/:c"} {
		root.GET(route, p.newDocument)
	}
	for _, route := range []string{"", "/"} {
		root.GET(route, p.newDocument)
		root.HEAD(route, p.newDocument)
	}
}

// newDocument answers with index.html. Its links are relative, because a proxy
// may serve the gateway below a path the gateway doesn't know, and they depend
// on how deep the address is.
func (p *Page) newDocument(c *gin.Context) {
	below := strings.TrimPrefix(c.Request.URL.EscapedPath(), Path)
	// old was the page before this one
	if page := c.Param("page"); page == "api" || page == "assets" || page == "old" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	to := "admin/"
	if depth := strings.Count(below, "/"); depth == 1 {
		to = "./"
	} else if depth > 1 {
		to = strings.Repeat("../", depth-1)
	}
	// Cache-Control: no-store comes from gate
	c.Data(http.StatusOK, assetKinds[".html"], []byte(strings.ReplaceAll(builtIndex, `"./assets/`, `"`+to+`assets/`)))
}

// builtAsset answers for the files of the new page and says whether it did.
func builtAsset(c *gin.Context, name string) bool {
	f, ok := builtFiles[name]
	if !ok {
		return false
	}
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	body := f.body
	if packed := f.packed(); packed != nil {
		c.Header("Vary", "Accept-Encoding")
		if strings.Contains(c.GetHeader("Accept-Encoding"), "gzip") {
			c.Header("Content-Encoding", "gzip")
			body = packed
		}
	}
	c.Data(http.StatusOK, f.kind, body)
	return true
}
