package claude

import (
	"bytes"
	"context"
	"strings"
	"testing"

	"github.com/MoeForge/moego/ojson"
	antigravityclaude "github.com/tanguc/ay-gateway/internal/translator/antigravity/claude"
	geminiclaude "github.com/tanguc/ay-gateway/internal/translator/gemini/claude"
	openaiclaude "github.com/tanguc/ay-gateway/internal/translator/openai/claude"

	"github.com/tanguc/ay-gateway/internal/signature"
	translatorcommon "github.com/tanguc/ay-gateway/internal/translator/common"
)

// claudeBlocksFromStream rebuilds the assistant content the way a Claude client
// stores it, and fails on any event order a client would reject.
func claudeBlocksFromStream(t *testing.T, visible bool, events ...string) []string {
	t.Helper()
	ctx := translatorcommon.WithVisibleCodexCommentary(context.Background(), visible)
	var param any
	var wire bytes.Buffer
	for _, event := range events {
		for _, out := range ConvertCodexResponseToClaude(ctx, "", []byte(`{"messages":[]}`), nil, []byte("data: "+event), &param) {
			wire.Write(out)
		}
	}
	var blocks []string
	open := ""
	var input strings.Builder
	for _, line := range strings.Split(wire.String(), "\n") {
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		data := ojson.Parse(strings.TrimPrefix(line, "data: "))
		switch data.Get("type").String() {
		case "content_block_start":
			if open != "" || data.Get("index").Int() != int64(len(blocks)) {
				t.Fatalf("block started out of order: %s\n%s", line, wire.String())
			}
			open = data.Get("content_block").Raw
			input.Reset()
		case "content_block_delta":
			if open == "" || data.Get("index").Int() != int64(len(blocks)) {
				t.Fatalf("delta outside its block: %s\n%s", line, wire.String())
			}
			for _, field := range []string{"text", "thinking", "signature"} {
				if value := data.Get("delta." + field); value.Exists() {
					open, _ = ojson.Set(open, field, ojson.Get(open, field).String()+value.String())
				}
			}
			input.WriteString(data.Get("delta.partial_json").String())
		case "content_block_stop":
			if open == "" {
				t.Fatalf("stop without block: %s\n%s", line, wire.String())
			}
			if input.Len() > 0 {
				open, _ = ojson.SetRaw(open, "input", input.String())
			}
			blocks = append(blocks, open)
			open = ""
		}
	}
	if open != "" {
		t.Fatalf("block never closed: %s", wire.String())
	}
	return blocks
}

func progressStep(encrypted, progress, callID string) []string {
	first, second := progress[:len(progress)/2], progress[len(progress)/2:]
	return []string{
		`{"type":"response.created","response":{"id":"r","model":"gpt-6.2-sol"}}`,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","encrypted_content":"early"}}`,
		`{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","summary":[],"encrypted_content":"` + encrypted + `"}}`,
		`{"type":"response.output_item.added","output_index":1,"item":{"type":"message","role":"assistant","phase":"commentary","content":[]}}`,
		`{"type":"response.content_part.added","output_index":1,"part":{"type":"output_text","text":""}}`,
		`{"type":"response.output_text.delta","output_index":1,"delta":"` + first + `"}`,
		`{"type":"response.output_text.delta","output_index":1,"delta":"` + second + `"}`,
		`{"type":"response.content_part.done","output_index":1,"part":{"type":"output_text","text":"` + progress + `"}}`,
		`{"type":"response.output_item.done","output_index":1,"item":{"type":"message","role":"assistant","phase":"commentary","content":[{"type":"output_text","text":"` + progress + `"}]}}`,
		`{"type":"response.output_item.added","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"` + callID + `","name":"Bash","arguments":""}}`,
		`{"type":"response.function_call_arguments.done","output_index":2,"item_id":"fc","arguments":"{\"command\":\"ls\"}"}`,
		`{"type":"response.output_item.done","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"` + callID + `","name":"Bash","arguments":"{\"command\":\"ls\"}"}}`,
		`{"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}`,
	}
}

func answerStep(text string) []string {
	return []string{
		`{"type":"response.created","response":{"id":"r","model":"gpt-6.2-sol"}}`,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"message","role":"assistant","phase":"final_answer","content":[]}}`,
		`{"type":"response.output_text.delta","output_index":0,"delta":"` + text + `"}`,
		`{"type":"response.output_item.done","output_index":0,"item":{"type":"message","role":"assistant","phase":"final_answer","content":[{"type":"output_text","text":"` + text + `"}]}}`,
		`{"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}`,
	}
}

func countText(blocks []string, text string) (visible, hidden int) {
	for _, block := range blocks {
		if ojson.Get(block, "text").String() == text {
			visible++
		}
		if strings.Contains(ojson.Get(block, "thinking").String(), text) {
			hidden++
		}
	}
	return visible, hidden
}

func codexInput(t *testing.T, visible bool, messages []string) []ojson.Result {
	t.Helper()
	ctx := translatorcommon.WithVisibleCodexCommentary(context.Background(), visible)
	body, err := ConvertClaudeRequestToCodexContext(ctx, "gpt-6.2-sol", []byte(`{"model":"gpt-6.2-sol","messages":[`+strings.Join(messages, ",")+`]}`), true)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(body, []byte(signature.CodexCommentarySignatureMarker)) {
		t.Fatalf("marker reached the provider: %s", body)
	}
	return ojson.GetBytes(body, "input").Array()
}

// inputShape is one short word per item, so a whole conversation is readable in a failure.
func inputShape(items []ojson.Result) string {
	shape := make([]string, 0, len(items))
	for _, item := range items {
		word := item.Get("type").String()
		if word == "message" {
			word = item.Get("role").String()
			if phase := item.Get("phase").String(); phase != "" {
				word += ":" + phase
			}
			word += "=" + item.Get("content.0.text").String()
		}
		shape = append(shape, word)
	}
	return strings.Join(shape, " | ")
}

func TestVisibleCommentaryIsShownOnceBeforeTheToolCall(t *testing.T) {
	blocks := claudeBlocksFromStream(t, true, progressStep(validCodexReasoningSignature(), "Reading the config", "call_1")...)
	visible, hidden := countText(blocks, "Reading the config")
	if visible != 1 || hidden != 0 {
		t.Fatalf("progress text shown %d times as text and %d times as thinking: %q", visible, hidden, blocks)
	}
	if len(blocks) != 4 || ojson.Get(blocks[2], "type").String() != "text" || ojson.Get(blocks[3], "type").String() != "tool_use" {
		t.Fatalf("want reasoning, marker, text, tool call: %q", blocks)
	}
}

func TestVisibleCommentaryStreamsWhileItIsWritten(t *testing.T) {
	ctx := translatorcommon.WithVisibleCodexCommentary(context.Background(), true)
	var param any
	var wire bytes.Buffer
	for _, event := range progressStep("sig", "Reading the config", "call_1")[:6] {
		for _, out := range ConvertCodexResponseToClaude(ctx, "", []byte(`{"messages":[]}`), nil, []byte("data: "+event), &param) {
			wire.Write(out)
		}
	}
	if !strings.Contains(wire.String(), `"text_delta","text":"Reading t"`) {
		t.Fatalf("first words must arrive before the message ends: %s", wire.String())
	}
}

func TestBlankVisibleCommentaryLeavesNoBlocks(t *testing.T) {
	// a client drops blank text blocks; a marker left behind would claim the next text
	blocks := claudeBlocksFromStream(t, true,
		`{"type":"response.created","response":{"id":"r","model":"m"}}`,
		`{"type":"response.output_item.added","item":{"type":"message","phase":"commentary"}}`,
		`{"type":"response.output_text.delta","delta":"\n"}`,
		`{"type":"response.output_item.done","item":{"type":"message","phase":"commentary","content":[{"type":"output_text","text":"\n"}]}}`,
		`{"type":"response.output_item.added","item":{"type":"message","phase":"final_answer"}}`,
		`{"type":"response.output_text.delta","delta":"Done."}`,
		`{"type":"response.output_item.done","item":{"type":"message","phase":"final_answer","content":[{"type":"output_text","text":"Done."}]}}`,
		`{"type":"response.completed","response":{"usage":{}}}`,
	)
	if len(blocks) != 1 || ojson.Get(blocks[0], "text").String() != "Done." {
		t.Fatalf("blank progress must leave only the answer: %q", blocks)
	}
}

func TestLongVisibleConversationKeepsOrderPhaseAndPrefix(t *testing.T) {
	signature := validCodexReasoningSignature()
	messages := []string{`{"role":"user","content":"Do it"}`}
	previous := codexInput(t, true, messages)
	want := "user=Do it"
	step := func(blocks []string, reply, shape string) {
		messages = append(messages, `{"role":"assistant","content":[`+strings.Join(blocks, ",")+`]}`, reply)
		items := codexInput(t, true, messages)
		want += " | " + shape
		if got := inputShape(items); got != want {
			t.Fatalf("history changed\n got %s\nwant %s", got, want)
		}
		for index := range previous {
			if previous[index].Raw != items[index].Raw {
				t.Fatalf("item %d of the cached prefix changed:\n%s\n%s", index, previous[index].Raw, items[index].Raw)
			}
		}
		previous = items
	}
	toolResult := func(id string) string {
		return `{"role":"user","content":[{"type":"tool_result","tool_use_id":"` + id + `","content":"ok"}]}`
	}
	for _, id := range []string{"call_1", "call_2", "call_3"} {
		step(claudeBlocksFromStream(t, true, progressStep(signature, "Same progress text", id)...), toolResult(id),
			"reasoning | assistant:commentary=Same progress text | function_call | function_call_output")
	}
	step(claudeBlocksFromStream(t, true, answerStep("All done")...), `{"role":"user","content":"Next"}`,
		"assistant:final_answer=All done | user=Next")
}

func TestStoredCommentaryOfEveryAgeReplaysOnce(t *testing.T) {
	marker := func(text string) string {
		return `{"type":"thinking","thinking":"` + text + `","signature":"cpa:commentary:v1"}`
	}
	text := func(value string) string { return `{"type":"text","text":"` + value + `"}` }
	const tool = `{"type":"tool_use","id":"call_1","name":"Bash","input":{}}`
	const result = `{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"ok"}]}`
	const want = "user=Go | assistant:commentary=Progress | function_call | function_call_output"
	assistant := func(blocks ...string) string {
		return `{"role":"assistant","content":[` + strings.Join(blocks, ",") + `]}`
	}
	for name, turn := range map[string][]string{
		"hidden":                 {assistant(marker("Progress"), tool)},
		"copied":                 {assistant(marker("Progress"), text("Progress"), tool)},
		"copied, trimmed":        {assistant(marker(`Progress\n`), text("Progress"), tool)},
		"copied, split messages": {assistant(marker("Progress")), assistant(text("Progress")), assistant(tool)},
		"marked":                 {assistant(marker(""), text("Progress"), tool)},
		"marked, split messages": {assistant(marker("")), assistant(text("Progress")), assistant(tool)},
		"thinking stripped":      {assistant(text("Progress"), tool)},
	} {
		for _, visible := range []bool{false, true} {
			messages := append([]string{`{"role":"user","content":"Go"}`}, turn...)
			got := strings.ReplaceAll(inputShape(codexInput(t, visible, append(messages, result))), "\n", "")
			if got != want {
				t.Errorf("%s, visible %t:\n got %s\nwant %s", name, visible, got, want)
			}
		}
	}
}

func TestAssistantTextWithoutPhaseGetsOne(t *testing.T) {
	const payload = `{"model":"x","messages":[
		{"role":"user","content":"Go"},
		{"role":"assistant","content":[{"type":"text","text":"Looking"},{"type":"tool_use","id":"call_1","name":"Bash","input":{}},{"type":"text","text":"Also"}]},
		{"role":"system","content":"note"},
		{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"ok"}]},
		{"role":"assistant","content":[{"type":"text","text":"Done"},{"type":"thinking","thinking":"foreign","signature":"EqoBCkgIARABGAIqQ"}]},
		{"role":"user","content":"Next"}]}`
	phases := func(body []byte, err error) string {
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, item := range ojson.GetBytes(body, "input").Array() {
			if item.Get("role").String() == "assistant" {
				got = append(got, item.Get("phase").String())
			} else if item.Get("phase").Exists() {
				t.Fatalf("only assistant messages have a phase: %s", item.Raw)
			}
		}
		return strings.Join(got, ",")
	}
	const inferred, none = "commentary,commentary,final_answer", ",,"
	for name, test := range map[string]struct{ got, want string }{
		"codex gpt":           {phases(ConvertClaudeRequestToCodex("gpt-6.2-sol", []byte(payload), true)), inferred},
		"codex alias":         {phases(ConvertClaudeRequestToCodex("my-deployment", []byte(payload), true)), inferred},
		"codex other family":  {phases(ConvertClaudeRequestToCodex("grok-4.5", []byte(payload), true)), none},
		"compatible endpoint": {phases(ConvertClaudeRequestToCodexWithCompat("my-deployment", []byte(payload), true)), none},
		"responses gpt":       {phases(ConvertClaudeRequestToResponses("gpt-6.2-sol", []byte(payload), true)), inferred},
		"responses other":     {phases(ConvertClaudeRequestToResponses("my-deployment", []byte(payload), true)), none},
	} {
		if test.got != test.want {
			t.Errorf("%s: phases %q, want %q", name, test.got, test.want)
		}
	}
}

func TestMarkedCommentaryDoesNotClaimTheFinalAnswer(t *testing.T) {
	messages := []string{
		`{"role":"user","content":"Go"}`,
		`{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"cpa:commentary:v1"},{"type":"text","text":"Progress"},{"type":"text","text":"Answer"}]}`,
		`{"role":"user","content":"Next"}`,
		`{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"cpa:commentary:v1"}]}`,
		`{"role":"user","content":"Again"}`,
		`{"role":"assistant","content":"Second answer"}`,
	}
	const want = "user=Go | assistant:commentary=Progress | assistant:final_answer=Answer | user=Next | user=Again | assistant:final_answer=Second answer"
	if got := inputShape(codexInput(t, true, messages)); got != want {
		t.Fatalf("\n got %s\nwant %s", got, want)
	}
}

func TestOtherProvidersReadVisibleCommentaryOnce(t *testing.T) {
	for name, assistant := range map[string]string{
		"copied":                 `{"role":"assistant","content":[{"type":"thinking","thinking":"PROGRESS","signature":"cpa:commentary:v1"},{"type":"text","text":"PROGRESS"},{"type":"text","text":"ANSWER"}]}`,
		"copied, split messages": `{"role":"assistant","content":[{"type":"thinking","thinking":"PROGRESS","signature":"cpa:commentary:v1"}]},{"role":"assistant","content":[{"type":"text","text":"PROGRESS"},{"type":"text","text":"ANSWER"}]}`,
		"marked":                 `{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"cpa:commentary:v1"},{"type":"text","text":"PROGRESS"},{"type":"text","text":"ANSWER"}]}`,
		"hidden":                 `{"role":"assistant","content":[{"type":"thinking","thinking":"PROGRESS","signature":"cpa:commentary:v1"},{"type":"text","text":"ANSWER"}]}`,
	} {
		payload := []byte(`{"model":"m","messages":[{"role":"user","content":"Go"},` + assistant + `,{"role":"user","content":"Next"}]}`)
		openai, _ := openaiclaude.ConvertClaudeRequestToOpenAI("m", payload, false)
		gemini, _ := geminiclaude.ConvertClaudeRequestToGemini("m", payload, false)
		antigravity, _ := antigravityclaude.ConvertClaudeRequestToAntigravity("m", payload, false)
		responses, _ := ConvertClaudeRequestToResponses("m", payload, false)
		claude, _ := signature.SanitizeClaudeMessagesForClaudeUpstream(payload, "claude-opus-5-6")
		restored, _ := signature.RestoreCodexCommentaryMarkers(payload)
		for provider, body := range map[string][]byte{"openai": openai, "gemini": gemini, "antigravity": antigravity, "responses": responses, "claude": claude, "restored": restored} {
			if bytes.Count(body, []byte("PROGRESS")) != 1 || bytes.Count(body, []byte("ANSWER")) != 1 || bytes.Contains(body, []byte("cpa:commentary")) {
				t.Errorf("%s, %s: want progress and answer once: %s", provider, name, body)
			}
		}
	}
}
