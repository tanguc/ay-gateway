package mcpserver

import (
	"context"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/MoeForge/moego/json"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestConsumerRename(t *testing.T) {
	var tool toolSpec
	for _, candidate := range consumerTools {
		if candidate.name == "consumer_rename" {
			tool = candidate
			break
		}
	}
	if tool.run == nil {
		t.Fatal("consumer_rename not registered")
	}
	if !reflect.DeepEqual(tool.req, []string{"name", "new_name"}) || !reflect.DeepEqual(tool.routes, []string{"PATCH /v8/management/consumers/:name"}) {
		t.Fatalf("unexpected tool contract: required=%v routes=%v", tool.req, tool.routes)
	}
	for _, tc := range []struct {
		name  string
		force any
		set   bool
	}{
		{name: "omitted"},
		{name: "true", force: true, set: true},
		{name: "false", force: false, set: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			c := &caller{handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/v0/management/config.yaml" {
					http.NotFound(w, r)
					return
				}
				calls++
				if r.Method != http.MethodPatch || r.URL.EscapedPath() != "/v8/management/consumers/old%2Fname" || r.URL.RawQuery != "" {
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.String())
				}
				if r.Header.Get("Content-Type") != "application/json" {
					t.Errorf("content type: %s", r.Header.Get("Content-Type"))
				}
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Fatal(err)
				}
				want := map[string]any{"name": "new-name"}
				if tc.set {
					want["force"] = tc.force
				}
				if !reflect.DeepEqual(body, want) {
					t.Errorf("body = %#v, want %#v", body, want)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"name":"new-name"}`))
			})}
			arguments := map[string]any{"name": "old/name", "new_name": "new-name"}
			if tc.set {
				arguments["force"] = tc.force
			}
			result, err := tool.run(context.Background(), c, args{m: arguments})
			if err != nil || result.IsError || calls != 1 {
				t.Fatalf("result=%v err=%v calls=%d", result, err, calls)
			}
			text, ok := result.Content[0].(*mcp.TextContent)
			if !ok || !strings.Contains(text.Text, "new-name") {
				t.Errorf("unexpected response: %#v", result.Content)
			}
		})
	}
	result, err := tool.handler(nil)(context.Background(), nil)
	if err != nil || !result.IsError {
		t.Fatalf("missing required arguments: result=%v err=%v", result, err)
	}
}
