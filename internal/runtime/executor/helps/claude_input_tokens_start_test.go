package helps

import (
	"context"
	"testing"

	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

func TestClaudeInputTokenStateStartGivesTheSameCount(t *testing.T) {
	request := []byte(`{"messages":[{"role":"user","content":"count these words please"}]}`)
	chunk := `data: {"type":"message_start","message":{"usage":{"input_tokens":0}}}` + "\n\n"
	run := func(state *ClaudeInputTokenState) string {
		return string(state.FinalizeTranslatedUsage(context.Background(), sdktranslator.FormatClaude, [][]byte{[]byte(chunk)}, nil)[0])
	}
	fresh := func() *ClaudeInputTokenState {
		return NewClaudeInputTokenState(sdktranslator.FormatClaude, sdktranslator.FormatOpenAI, sdktranslator.FormatClaude, request)
	}
	late, early := run(fresh()), run(fresh().Start())
	if late == chunk || early != late {
		t.Fatalf("early estimate %q, late estimate %q", early, late)
	}
	if off := NewClaudeInputTokenState(sdktranslator.FormatClaude, sdktranslator.FormatClaude, sdktranslator.FormatClaude, request).Start(); off.early != nil {
		t.Fatal("an estimate started for a stream that needs none")
	}
}
