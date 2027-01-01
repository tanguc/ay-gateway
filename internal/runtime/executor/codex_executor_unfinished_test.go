package executor

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/MoeForge/moego/ojson"
	log "github.com/sirupsen/logrus"
	logtest "github.com/sirupsen/logrus/hooks/test"
	"github.com/tanguc/ay-gateway/internal/config"
	_ "github.com/tanguc/ay-gateway/internal/translator"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

// unfinishedAnswer streams reasoning and one message. The end carries no output, as
// the ChatGPT backend does it, unless full is set.
func unfinishedAnswer(number int, phase, text, endTurn string, full bool) string {
	reasoning := `{"type":"reasoning","id":"rs_` + fmt.Sprint(number) + `","summary":[],"encrypted_content":"` + validOpenAIResponsesReasoningEncryptedContentForTest() + `"}`
	message := `{"type":"message","id":"msg_` + fmt.Sprint(number) + `","status":"completed","role":"assistant","phase":"` + phase + `","content":[{"type":"output_text","text":"` + text + `","annotations":[]}]}`
	output := ""
	if full {
		output = reasoning + "," + message
	}
	var wire strings.Builder
	for _, event := range []string{
		`{"type":"response.created","response":{"id":"r` + fmt.Sprint(number) + `","model":"gpt-6.2-sol"}}`,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","encrypted_content":"early"}}`,
		`{"type":"response.output_item.done","output_index":0,"item":` + reasoning + `}`,
		`{"type":"response.output_item.added","output_index":1,"item":{"type":"message","role":"assistant","phase":"` + phase + `","content":[]}}`,
		`{"type":"response.output_text.delta","output_index":1,"delta":"` + text + `"}`,
		`{"type":"response.output_item.done","output_index":1,"item":` + message + `}`,
		`{"type":"response.completed","response":{"id":"r` + fmt.Sprint(number) + `","model":"gpt-6.2-sol","status":"completed"` + endTurn + `,"output":[` + output + `],"usage":{"input_tokens":` + fmt.Sprint(100*number) + `,"output_tokens":` + fmt.Sprint(number) + `,"total_tokens":` + fmt.Sprint(101*number) + `}}}`,
	} {
		wire.WriteString("event: " + ojson.Get(event, "type").String() + "\ndata: " + event + "\n\n")
	}
	return wire.String()
}

const notFinished = `,"end_turn":false`

type unfinishedRun struct {
	bodies  []string
	text    []string
	stop    string
	input   int64
	starts  int
	err     error
	records []coreusage.Record
	content string
}

func runUnfinished(t *testing.T, cfg *config.Config, stream bool, from sdktranslator.Format, payload string, answer func(number int, w http.ResponseWriter), booked ...int) unfinishedRun {
	t.Helper()
	var run unfinishedRun
	var mu sync.Mutex
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		run.bodies = append(run.bodies, string(body))
		number := len(run.bodies)
		mu.Unlock()
		w.Header().Set("Content-Type", "text/event-stream")
		answer(number, w)
	}))
	defer server.Close()

	capture := &codexResponseModelUsageCapture{alias: t.Name(), records: make(chan coreusage.Record, 32)}
	coreusage.RegisterNamedPlugin(t.Name(), capture)
	defer coreusage.RegisterNamedPlugin(t.Name(), codexResponseModelNoopUsagePlugin{})
	ctx := coreusage.WithRequestedModelAlias(context.Background(), t.Name())
	cfg.DisableImageGeneration = config.DisableImageGenerationAll
	exec := NewCodexExecutor(cfg)
	auth := &ayauth.Auth{Attributes: map[string]string{"base_url": server.URL, "api_key": "test"}}
	req := ayexecutor.Request{Model: "gpt-6.2-sol", Payload: []byte(payload)}
	opts := ayexecutor.Options{SourceFormat: from, Stream: stream}
	if stream {
		result, err := exec.ExecuteStream(ctx, auth, req, opts)
		if err != nil {
			t.Fatal(err)
		}
		var wire strings.Builder
		for chunk := range result.Chunks {
			if chunk.Err != nil {
				run.err = chunk.Err
			}
			wire.Write(chunk.Payload)
		}
		for _, line := range strings.Split(wire.String(), "\n") {
			data := ojson.Parse(strings.TrimPrefix(line, "data: "))
			switch data.Get("type").String() {
			case "message_start":
				run.starts++
			case "content_block_delta":
				if text := data.Get("delta.text").String(); text != "" {
					run.text = append(run.text, text)
				}
			case "message_delta":
				run.stop = data.Get("delta.stop_reason").String()
				run.input = data.Get("usage.input_tokens").Int()
			}
		}
	} else {
		result, err := exec.Execute(ctx, auth, req, opts)
		if err != nil {
			t.Fatal(err)
		}
		run.starts = 1
		message := ojson.ParseBytes(result.Payload)
		run.content = message.Get("content").Raw
		for _, block := range message.Get("content").Array() {
			if text := block.Get("text").String(); text != "" {
				run.text = append(run.text, text)
			}
		}
		run.stop = message.Get("stop_reason").String()
		run.input = message.Get("usage.input_tokens").Int()
	}
	want := len(run.bodies)
	if len(booked) > 0 {
		want = booked[0]
	}
	for len(run.records) < want {
		run.records = append(run.records, capture.await(t))
	}
	if len(capture.records) > 0 {
		t.Fatalf("more than %d usage records: %+v", want, <-capture.records)
	}
	return run
}

const unfinishedPayload = `{"model":"gpt-6.2-sol","messages":[{"role":"user","content":"Go"}]}`

func unfinishedConfig(limit int) *config.Config {
	cfg := &config.Config{}
	cfg.Client.Claude.ShowCodexCommentary = true
	cfg.Client.Claude.ContinueUnfinishedCodex = limit
	return cfg
}

func forEachUnfinishedMode(t *testing.T, test func(t *testing.T, stream, full bool)) {
	for _, stream := range []bool{true, false} {
		for _, full := range []bool{true, false} {
			t.Run(fmt.Sprintf("stream_%t/full_end_%t", stream, full), func(t *testing.T) { test(t, stream, full) })
		}
	}
}

func TestUnfinishedCodexAnswerIsCountedAndLoggedWithoutContent(t *testing.T) {
	hook := logtest.NewGlobal()
	defer hook.Reset()
	level := log.GetLevel()
	log.SetLevel(log.InfoLevel)
	defer log.SetLevel(level)
	forEachUnfinishedMode(t, func(t *testing.T, stream, full bool) {
		hook.Reset()
		before := codexEndTurns.unfinished.Load()
		run := runUnfinished(t, unfinishedConfig(0), stream, sdktranslator.FormatClaude, unfinishedPayload, func(number int, w http.ResponseWriter) {
			_, _ = io.WriteString(w, unfinishedAnswer(number, "commentary", "SECRET progress", notFinished, full))
		})
		if len(run.bodies) != 1 || run.stop != "end_turn" {
			t.Fatalf("the default must not ask again: %d requests, stop %q", len(run.bodies), run.stop)
		}
		if got := codexEndTurns.unfinished.Load() - before; got != 1 {
			t.Fatalf("counted %d unfinished answers, want 1", got)
		}
		logged := 0
		for _, entry := range hook.AllEntries() {
			if strings.Contains(entry.Message, "SECRET") {
				t.Fatalf("content in the log: %s", entry.Message)
			}
			if strings.Contains(entry.Message, "not finished") {
				logged++
			}
		}
		if logged != 1 {
			t.Fatalf("logged %d lines, want 1", logged)
		}
	})
}

func TestFinishedCodexAnswersAreNotCountedAsUnfinished(t *testing.T) {
	toolCall := `data: {"type":"response.completed","response":{"id":"r","model":"m","end_turn":false,"output":[{"type":"function_call","call_id":"call_1","name":"Bash","arguments":"{}"}],"usage":{"input_tokens":1,"output_tokens":1}}}` + "\n\n"
	for name, test := range map[string]struct {
		wire string
		from sdktranslator.Format
	}{
		"no flag":       {unfinishedAnswer(1, "final_answer", "Done", "", false), sdktranslator.FormatClaude},
		"flag true":     {unfinishedAnswer(1, "final_answer", "Done", `,"end_turn":true`, false), sdktranslator.FormatClaude},
		"tool call":     {toolCall, sdktranslator.FormatClaude},
		"native client": {unfinishedAnswer(1, "commentary", "Working", notFinished, true), sdktranslator.FormatOpenAIResponse},
	} {
		t.Run(name, func(t *testing.T) {
			before := codexEndTurns.unfinished.Load()
			payload := unfinishedPayload
			if test.from != sdktranslator.FormatClaude {
				payload = `{"model":"gpt-6.2-sol","input":"Go"}`
			}
			run := runUnfinished(t, unfinishedConfig(3), true, test.from, payload, func(_ int, w http.ResponseWriter) { _, _ = io.WriteString(w, test.wire) })
			if len(run.bodies) != 1 || codexEndTurns.unfinished.Load() != before {
				t.Fatalf("%d requests, %d counted", len(run.bodies), codexEndTurns.unfinished.Load()-before)
			}
		})
	}
}

func TestUnfinishedCodexAnswerContinuesAsOneMessage(t *testing.T) {
	forEachUnfinishedMode(t, func(t *testing.T, stream, full bool) {
		answers := func(number int, w http.ResponseWriter) {
			if number == 1 {
				_, _ = io.WriteString(w, unfinishedAnswer(1, "commentary", "Working", notFinished, full))
				return
			}
			_, _ = io.WriteString(w, unfinishedAnswer(number, "final_answer", "Done", `,"end_turn":true`, full))
		}
		cfg := unfinishedConfig(3)
		cfg.Codex.StreamBootstrapBuffering = true
		run := runUnfinished(t, cfg, stream, sdktranslator.FormatClaude, unfinishedPayload, answers)
		if run.err != nil || len(run.bodies) != 2 || run.starts != 1 || run.stop != "end_turn" || strings.Join(run.text, "|") != "Working|Done" {
			t.Fatalf("want one message from two requests: %d requests, %d starts, stop %q, text %q, err %v", len(run.bodies), run.starts, run.stop, run.text, run.err)
		}
		if run.input != 200 {
			t.Fatalf("the client sizes its context by the last request: input_tokens = %d, want 200", run.input)
		}
		if run.records[0].Detail.InputTokens+run.records[1].Detail.InputTokens != 300 {
			t.Fatalf("both requests must be booked: %+v", run.records)
		}
		first, second := ojson.Parse(run.bodies[0]).Get("input").Array(), ojson.Parse(run.bodies[1]).Get("input").Array()
		if len(second) != len(first)+2 || second[len(first)].Get("type").String() != "reasoning" || second[len(first)+1].Get("phase").String() != "commentary" {
			t.Fatalf("the follow-up must add the reasoning and the commentary: %s", run.bodies[1])
		}
		for index := range first {
			if first[index].Raw != second[index].Raw {
				t.Fatalf("item %d of the cached prefix changed", index)
			}
		}
		for _, field := range []string{"model", "tools", "reasoning", "prompt_cache_key", "store", "include"} {
			if ojson.Get(run.bodies[0], field).Raw != ojson.Get(run.bodies[1], field).Raw {
				t.Fatalf("%s changed in the follow-up", field)
			}
		}
		if stream {
			return
		}
		next := runUnfinished(t, unfinishedConfig(0), false, sdktranslator.FormatClaude,
			`{"model":"gpt-6.2-sol","messages":[{"role":"user","content":"Go"},{"role":"assistant","content":`+run.content+`},{"role":"user","content":"Next"}]}`,
			func(_ int, w http.ResponseWriter) {
				_, _ = io.WriteString(w, unfinishedAnswer(1, "final_answer", "Ok", "", full))
			})
		third := ojson.Parse(next.bodies[0]).Get("input").Array()
		for index := range second {
			if index >= len(third) || !strings.EqualFold(third[index].Raw, second[index].Raw) {
				t.Fatalf("item %d of the follow-up is not in the next turn:\n%s\n%s", index, run.bodies[1], next.bodies[0])
			}
		}
	})
}

func TestUnfinishedCodexAnswerStopsAtTheLimit(t *testing.T) {
	forEachUnfinishedMode(t, func(t *testing.T, stream, full bool) {
		run := runUnfinished(t, unfinishedConfig(2), stream, sdktranslator.FormatClaude, unfinishedPayload, func(number int, w http.ResponseWriter) {
			// no newline at the end: the last event then arrives together with the end of the body
			_, _ = io.WriteString(w, strings.TrimRight(unfinishedAnswer(number, "commentary", fmt.Sprint("Step ", number), notFinished, full), "\n"))
		})
		if run.err != nil || len(run.bodies) != 3 || run.stop != "end_turn" || strings.Join(run.text, "|") != "Step 1|Step 2|Step 3" {
			t.Fatalf("%d requests, stop %q, text %q, err %v", len(run.bodies), run.stop, run.text, run.err)
		}
		if got := len(ojson.Parse(run.bodies[2]).Get("input").Array()); got != 5 {
			t.Fatalf("the third request must hold both earlier answers: %d items", got)
		}
	})
}

func TestFailedFollowUpKeepsTheAnswerSoFar(t *testing.T) {
	for name, fail := range map[string]func(http.ResponseWriter){
		"refused": func(w http.ResponseWriter) {
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = io.WriteString(w, `{"error":{"type":"usage_limit_reached"}}`)
		},
		"empty": func(http.ResponseWriter) {},
		"failed": func(w http.ResponseWriter) {
			_, _ = io.WriteString(w, "data: {\"type\":\"response.created\",\"response\":{\"id\":\"r\"}}\n\ndata: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"server_is_overloaded\",\"message\":\"busy\"}}}\n\n")
		},
	} {
		for _, stream := range []bool{true, false} {
			t.Run(fmt.Sprintf("%s/stream_%t", name, stream), func(t *testing.T) {
				before := codexEndTurns.answers.Load()
				run := runUnfinished(t, unfinishedConfig(3), stream, sdktranslator.FormatClaude, unfinishedPayload, func(number int, w http.ResponseWriter) {
					if number == 1 {
						_, _ = io.WriteString(w, unfinishedAnswer(1, "commentary", "Working", notFinished, false))
						return
					}
					fail(w)
				}, 1)
				if len(run.bodies) != 2 || run.err != nil || run.stop != "end_turn" || run.input != 100 || strings.Join(run.text, "|") != "Working" {
					t.Fatalf("%d requests, stop %q, input %d, text %q, err %v", len(run.bodies), run.stop, run.input, run.text, run.err)
				}
				if got := codexEndTurns.answers.Load() - before; got != 1 {
					t.Fatalf("one answer counted %d times", got)
				}
			})
		}
	}
}
