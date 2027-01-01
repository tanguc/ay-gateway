package executor

import (
	"bufio"
	"bytes"
	"context"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/MoeForge/moego/ojson"
	log "github.com/sirupsen/logrus"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/runtime/executor/helps"
	translatorcommon "github.com/tanguc/ay-gateway/internal/translator/common"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

// A Codex answer can end with end_turn false: the model wants to go on without a tool
// call. Codex itself then asks again. Claude has no such state, so its clients stop.

// codexEndTurnCounts counts the answers to Claude clients since the process started.
type codexEndTurnCounts struct {
	answers, reported, unfinished atomic.Int64
}

var codexEndTurns codexEndTurnCounts

func (c *codexEndTurnCounts) observe(ctx context.Context, responseFormat sdktranslator.Format, model string, completed []byte) {
	response := ojson.GetBytesNoCopy(completed, "response")
	if responseFormat != sdktranslator.FormatClaude || !response.Exists() {
		return
	}
	answers := c.answers.Add(1)
	endTurn := response.Get("end_turn")
	if !endTurn.IsBool() {
		return
	}
	reported := c.reported.Add(1)
	if reported == 1 {
		helps.LogWithRequestID(ctx).Infof("codex answers say whether they are finished (end_turn), first seen with model %s", model)
	}
	if endTurn.Bool() || codexHasToolCall(response.Get("output").Array()) {
		return
	}
	unfinished := c.unfinished.Add(1)
	helps.LogWithRequestID(ctx).Infof("codex answer is not finished (end_turn false, no tool call): model %s, %d of %d answers since start, %d with the flag", model, unfinished, answers, reported)
}

func codexHasToolCall(output []ojson.Result) bool {
	for _, item := range output {
		switch item.Get("type").String() {
		case "message", "reasoning", "web_search_call", "image_generation_call":
		default:
			return true
		}
	}
	return false
}

func (e *CodexExecutor) publishContinuedCodexAnswer(ctx context.Context, auth *ayauth.Auth, model, upstreamModel string, sent, completed []byte) {
	reporter := helps.NewExecutorUsageReporter(ctx, e, model, auth)
	if upstreamModel != "" && upstreamModel != model {
		reporter.SetUpstreamModel(upstreamModel)
	}
	reporter.SetTranslatedReasoningEffort(sent, sdktranslator.FormatCodex.String())
	reporter.ObserveResponseModel(completed)
	if detail, ok := helps.ParseCodexUsageWithOutputItems(completed, nil, nil); ok {
		reporter.Publish(ctx, detail)
	} else {
		reporter.EnsurePublished(ctx)
	}
}

// codexContinuation is what one request needs to ask for the rest of its answer.
type codexContinuation struct {
	cfg     *config.Config
	from    sdktranslator.Format
	to      sdktranslator.Format
	model   string
	request *http.Request
	// body is the request as sent, before compression
	body           []byte
	client         *http.Client
	prepareHeaders func(*http.Request)
	// publish books the usage of an answer whose end the client never sees
	publish func(body, completed []byte)
}

// wrap makes the follow-up answers look like one answer, so that everything that
// reads the body stays as it is. Without the setting it returns the body unchanged.
func (c codexContinuation) wrap(ctx context.Context, body io.ReadCloser) io.ReadCloser {
	if c.cfg == nil || c.from != sdktranslator.FormatClaude || c.to != sdktranslator.FormatClaude {
		return body
	}
	limit := c.cfg.Client.Claude.CodexContinuations()
	if limit == 0 {
		return body
	}
	return &codexContinuedBody{ctx: ctx, next: c, left: limit, source: body, lines: bufio.NewReader(body), items: make(map[int64][]byte)}
}

type codexContinuedBody struct {
	ctx    context.Context
	next   codexContinuation
	left   int
	rounds int

	source io.ReadCloser
	lines  *bufio.Reader
	ready  bytes.Buffer
	err    error

	// event is an "event:" line whose data has not been judged yet
	event []byte
	// held is the end of the last answer, used if the follow-up brings nothing, and
	// counted only once it is clear that nobody else will read it
	held          []byte
	heldCompleted []byte
	// started is set once the current follow-up sent output
	started bool

	items    map[int64][]byte
	unplaced [][]byte
	earlier  [][]byte
}

func (b *codexContinuedBody) Close() error { return b.source.Close() }

func (b *codexContinuedBody) Read(p []byte) (int, error) {
	for b.ready.Len() == 0 {
		if b.err != nil {
			return 0, b.err
		}
		lines := b.lines
		line, err := lines.ReadBytes('\n')
		if len(line) > 0 {
			b.take(line)
		}
		if err != nil && b.err == nil && lines == b.lines {
			b.err = err
			if b.held != nil && !b.started {
				b.finishWithHeld("the follow-up ended without output")
			}
		}
	}
	return b.ready.Read(p)
}

func (b *codexContinuedBody) pass(line []byte) {
	b.ready.Write(b.event)
	b.event = nil
	b.ready.Write(line)
}

func (b *codexContinuedBody) finishWithHeld(reason string) {
	helps.LogWithRequestID(b.ctx).Warnf("codex answer stays unfinished after %d follow-ups: %s", b.rounds, reason)
	b.event = nil
	b.ready.Write(b.held)
	b.err = io.EOF
}

func (b *codexContinuedBody) take(line []byte) {
	if bytes.HasPrefix(line, []byte("event:")) {
		b.event = bytes.Clone(line)
		return
	}
	if !bytes.HasPrefix(line, dataTag) {
		b.pass(line)
		return
	}
	data := bytes.TrimSpace(line[len(dataTag):])
	kind := ojson.GetBytesNoCopy(data, "type").String()
	if b.rounds > 0 {
		switch {
		case kind == "response.created" || kind == "response.in_progress" || kind == "response.queued":
			b.event = nil
			return
		case !b.started && (kind == "response.failed" || kind == "error"):
			b.finishWithHeld("the follow-up failed")
			return
		}
		if !b.started && strings.HasPrefix(kind, "response.") {
			b.started = true
			codexEndTurns.observe(b.ctx, b.next.to, b.next.model, b.heldCompleted)
			helps.LogWithRequestID(b.ctx).Infof("codex answer goes on: follow-up %d, model %s", b.rounds, b.next.model)
			b.next.publish(b.next.body, b.heldCompleted)
		}
		if index := ojson.GetBytesNoCopy(data, "output_index"); index.Exists() {
			data, _ = ojson.SetBytes(data, "output_index", index.Int()+int64(len(b.earlier)))
			line = codexDataLine(data)
		}
	}
	switch kind {
	case "response.output_item.done":
		collectCodexOutputItemDone(data, b.items, &b.unplaced)
	case "response.completed", "response.done":
		b.end(line, data)
		return
	}
	b.pass(line)
}

// end passes the end of an answer on, or keeps it and asks for the rest.
func (b *codexContinuedBody) end(line, data []byte) {
	// the items of this answer alone; indexes already count the earlier answers
	output := ojson.GetBytes(patchCodexCompletedOutput(data, b.items, b.unplaced), "response.output").Array()
	if b.rounds > 0 && len(ojson.GetBytesNoCopy(data, "response.output").Array()) > 0 {
		all := append([][]byte{}, b.earlier...)
		for _, item := range output {
			all = append(all, []byte(item.Raw))
		}
		data, _ = ojson.SetRawBytes(data, "response.output", translatorcommon.JoinRawArray(all))
		line = codexDataLine(data)
	}
	follow := codexContinuationItems(output)
	if b.left == 0 || len(follow) == 0 || ojson.GetBytesNoCopy(data, "response.end_turn").Type != ojson.False || codexHasToolCall(output) {
		b.pass(line)
		return
	}

	b.heldCompleted, _ = ojson.SetRawBytes(bytes.Clone(data), "response.output", translatorcommon.JoinRawArray(rawCodexItems(output)))
	b.held = append(append([]byte{}, line...), '\n')
	b.event = nil
	b.left--
	b.rounds++
	b.started = false
	for _, item := range output {
		b.earlier = append(b.earlier, []byte(item.Raw))
	}
	clear(b.items)
	b.unplaced = nil

	response, err := b.next.ask(b.ctx, follow)
	if err != nil {
		b.finishWithHeld("the follow-up could not be sent")
		return
	}
	if errClose := b.source.Close(); errClose != nil {
		log.Errorf("codex executor: close response body error: %v", errClose)
	}
	b.source = response.Body
	b.lines = bufio.NewReader(response.Body)
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		b.finishWithHeld("the follow-up was refused with status " + strconv.Itoa(response.StatusCode))
	}
}

// ask sends the request again with what the model said since.
func (c *codexContinuation) ask(ctx context.Context, items [][]byte) (*http.Response, error) {
	input := rawCodexItems(ojson.GetBytes(c.body, "input").Array())
	body, err := ojson.SetRawBytes(bytes.Clone(c.body), "input", translatorcommon.JoinRawArray(append(input, items...)))
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.request.URL.String(), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	request.Header = c.request.Header.Clone()
	request.Header.Del("Content-Encoding")
	c.prepareHeaders(request)
	response, err := doCodexRequest(c.client, request, body, c.prepareHeaders, nil)
	if err != nil {
		return nil, err
	}
	c.body = body
	return response, nil
}

// codexContinuationItems gives the output the form the next request of the client
// will have, so that the prompt cache holds.
func codexContinuationItems(output []ojson.Result) [][]byte {
	var items [][]byte
	for _, item := range output {
		switch item.Get("type").String() {
		case "reasoning":
			if encrypted := item.Get("encrypted_content").String(); encrypted != "" {
				next := []byte(`{"type":"reasoning","summary":[],"content":null}`)
				next, _ = ojson.SetBytes(next, "encrypted_content", encrypted)
				items = append(items, next)
			}
		case "message":
			var parts [][]byte
			for _, part := range item.Get("content").Array() {
				if text := part.Get("text").String(); text != "" {
					next := []byte(`{"type":"output_text","text":""}`)
					next, _ = ojson.SetBytes(next, "text", text)
					parts = append(parts, next)
				}
			}
			if len(parts) == 0 {
				continue
			}
			next := []byte(`{"type":"message","role":"assistant"}`)
			if phase := item.Get("phase").String(); phase != "" {
				next, _ = ojson.SetBytes(next, "phase", phase)
			}
			next, _ = ojson.SetRawBytes(next, "content", translatorcommon.JoinRawArray(parts))
			items = append(items, next)
		}
	}
	return items
}

func rawCodexItems(items []ojson.Result) [][]byte {
	raw := make([][]byte, 0, len(items))
	for _, item := range items {
		raw = append(raw, []byte(item.Raw))
	}
	return raw
}

func codexDataLine(data []byte) []byte {
	return append(append([]byte("data: "), data...), '\n')
}
