// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package mcpserver

import (
	"context"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	configResourceURI = "ay-gateway://config"
	guideResourceURI  = "ay-gateway://guide"
)

func addResources(s *mcp.Server, c *caller) {
	s.AddResource(&mcp.Resource{
		URI: configResourceURI, Name: "config", Title: "Gateway config (masked)",
		Description: "The stored config file as YAML, secrets masked.", MIMEType: "application/yaml",
	}, func(ctx context.Context, _ *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		res, err := c.do(ctx, http.MethodGet, v8+"/config.yaml", nil, nil, "")
		if err != nil {
			return nil, err
		}
		text := newRedactor(c.knownSecrets(ctx)).YAML(res.body)
		if !res.ok() {
			text = newRedactor(c.knownSecrets(ctx)).text(string(res.body))
		}
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: configResourceURI, MIMEType: "application/yaml", Text: text}}}, nil
	})
	s.AddResource(&mcp.Resource{
		URI: guideResourceURI, Name: "guide", Title: "How to use these tools",
		Description: "Short guide to the gateway management tools.", MIMEType: "text/markdown",
	}, func(context.Context, *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: guideResourceURI, MIMEType: "text/markdown", Text: guide()}}}, nil
	})
}

func guide() string {
	var b strings.Builder
	b.WriteString(`# ay-gateway management over MCP

- Look before you change: status, config_get, credentials_list, plugins_list.
- Config uses the v8 tree of config.example.yaml. config_set takes a slash path
  (routing/retry/request-retry) and a JSON value, saves the file and hot reloads.
- Lists cannot be indexed in config paths; send the whole list, or use the
  dedicated tools (api_key_*, provider_key_*) which work per entry.
- Secrets come back masked (sk-...abcd). Write tools refuse masked values.
- Logins: login_start returns a URL and a state. Open the URL, then poll
  login_status. On a remote gateway, give login_callback the URL the browser
  ended on.
- management_request reaches any other management route.

Tools:
`)
	for _, t := range tools {
		mark := "write"
		switch t.effect {
		case read:
			mark = "read"
		case destructive:
			mark = "write, destructive"
		}
		b.WriteString("- " + t.name + " (" + mark + "): " + t.title + "\n")
	}
	return b.String()
}
