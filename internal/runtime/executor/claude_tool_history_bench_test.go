package executor

import (
	"fmt"
	"strings"
	"testing"

	"github.com/MoeForge/moego/ojson"
)

// BenchmarkSanitizeClaudeToolHistory has to grow with the size of the body, not
// with its square: agents send hundreds of tool calls with each request.
func BenchmarkSanitizeClaudeToolHistory(b *testing.B) {
	for _, calls := range []int{50, 200, 800} {
		var body strings.Builder
		body.WriteString(`{"model":"claude-opus-5-6","messages":[{"role":"user","content":"go"}`)
		for i := range calls {
			fmt.Fprintf(&body, `,{"role":"assistant","content":[{"type":"tool_use","id":"t%d","name":"read","input":{"path":"a.go"}}]},{"role":"user","content":[{"type":"tool_result","tool_use_id":"t%d","content":"%s"}]}`, i, i, strings.Repeat("text ", 800))
		}
		body.WriteString(`]}`)
		raw := []byte(body.String())
		b.Run(fmt.Sprintf("calls=%d", calls), func(b *testing.B) {
			b.SetBytes(int64(len(raw)))
			for b.Loop() {
				sanitizeClaudeMessagesForClaudeUpstreamDoc(ojson.NewDoc(raw), "claude-opus-5-6", false)
			}
		})
	}
}
