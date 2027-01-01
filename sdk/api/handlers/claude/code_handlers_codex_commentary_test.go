package claude

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	translatorcommon "github.com/tanguc/ay-gateway/internal/translator/common"
	"github.com/tanguc/ay-gateway/sdk/api/handlers"
	"github.com/tanguc/ay-gateway/sdk/config"
)

func TestClaudeCodexCommentaryOptIn(t *testing.T) {
	t.Setenv("CPA_VISIBLE_CODEX_COMMENTARY", "")
	h := NewClaudeCodeAPIHandler(handlers.NewBaseAPIHandlers(&config.SDKConfig{}, nil))
	for _, tc := range []struct {
		name   string
		header string
		want   bool
	}{
		{name: "opt-in", header: "1", want: true},
		{name: "default"},
		{name: "invalid opt-in", header: "true"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			if tc.header != "" {
				c.Request.Header.Set("X-Ay-Visible-Codex-Commentary", tc.header)
			}
			ctx, cancel := h.GetContextWithCancel(h, c, claudeRequestContext(c))
			defer cancel()
			if got := translatorcommon.VisibleCodexCommentary(ctx); got != tc.want {
				t.Fatalf("visible commentary = %t, want %t", got, tc.want)
			}
			if got := c.Request.Header.Get("X-Ay-Visible-Codex-Commentary"); got != "" {
				t.Fatal("commentary opt-in header can be forwarded upstream")
			}
		})
	}
}
