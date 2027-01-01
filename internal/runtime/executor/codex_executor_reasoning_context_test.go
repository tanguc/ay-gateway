package executor

import (
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/MoeForge/moego/ojson"
	"github.com/tanguc/ay-gateway/internal/config"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
	"gopkg.in/yaml.v3"
)

// The rule is read from the example, so that what the docs tell people to switch on
// is what was tested here.
func documentedReasoningContextRule(t *testing.T) config.PayloadRule {
	t.Helper()
	example, err := os.ReadFile("../../../config.example.yaml")
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(string(example), "\n")
	for index, line := range lines {
		if !strings.Contains(line, `"reasoning.context"`) {
			continue
		}
		start := index
		for !strings.Contains(lines[start], "- models:") {
			start--
		}
		var rule strings.Builder
		for _, line := range lines[start : index+1] {
			uncommented, commented := strings.CutPrefix(strings.TrimSpace(line), "#")
			if !commented {
				t.Fatalf("the rule must stay off: %s", line)
			}
			rule.WriteString(uncommented + "\n")
		}
		var rules []config.PayloadRule
		if err = yaml.Unmarshal([]byte(rule.String()), &rules); err != nil || len(rules) != 1 {
			t.Fatalf("documented rule is no rule: %v\n%s", err, rule.String())
		}
		return rules[0]
	}
	t.Fatal("config.example.yaml has no reasoning.context rule")
	return config.PayloadRule{}
}

func TestDocumentedReasoningContextRuleReachesCodex(t *testing.T) {
	rule := documentedReasoningContextRule(t)
	answer := func(number int, w http.ResponseWriter) {
		_, _ = io.WriteString(w, unfinishedAnswer(number, "final_answer", "Done", "", false))
	}
	const payload = `{"model":"gpt-6.2-sol","thinking":{"type":"adaptive"},"output_config":{"effort":"high"},"messages":[{"role":"user","content":"Go"}]}`
	for _, on := range []bool{false, true} {
		cfg := &config.Config{}
		want := ""
		if on {
			cfg.Payload.Default = []config.PayloadRule{rule}
			want = "all_turns"
		}
		for _, stream := range []bool{false, true} {
			reasoning := ojson.Get(runUnfinished(t, cfg, stream, sdktranslator.FormatClaude, payload, answer).bodies[0], "reasoning")
			if reasoning.Get("context").String() != want || reasoning.Get("effort").String() != "high" {
				t.Fatalf("rule %t, stream %t: reasoning %s", on, stream, reasoning.Raw)
			}
		}
	}
	cfg := &config.Config{}
	cfg.Payload.Default = []config.PayloadRule{rule}
	native := runUnfinished(t, cfg, true, sdktranslator.FormatOpenAIResponse, `{"model":"gpt-6.2-sol","input":"Go"}`, answer)
	if ojson.Get(native.bodies[0], "reasoning.context").Exists() {
		t.Fatalf("other clients set it themselves: %s", native.bodies[0])
	}
}
