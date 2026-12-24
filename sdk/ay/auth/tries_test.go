// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/registry"
	"github.com/tanguc/ay-gateway/internal/tries"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
)

// scriptedExecutor answers by account id.
type scriptedExecutor struct {
	schedulerTestExecutor
	fail   map[string]error
	chunks []ayexecutor.StreamChunk
	// open leaves the stream running after its chunks
	open bool
}

func (e scriptedExecutor) Execute(_ context.Context, a *Auth, _ ayexecutor.Request, _ ayexecutor.Options) (ayexecutor.Response, error) {
	return ayexecutor.Response{Payload: []byte("{}")}, e.fail[a.ID]
}

func (e scriptedExecutor) ExecuteStream(ctx context.Context, a *Auth, _ ayexecutor.Request, _ ayexecutor.Options) (*ayexecutor.StreamResult, error) {
	if err := e.fail[a.ID]; err != nil {
		return nil, err
	}
	out := make(chan ayexecutor.StreamChunk, len(e.chunks))
	for _, chunk := range e.chunks {
		out <- chunk
	}
	if e.open {
		go func() { <-ctx.Done(); close(out) }()
	} else {
		close(out)
	}
	return &ayexecutor.StreamResult{Chunks: out}, nil
}

func triesManager(t *testing.T, e scriptedExecutor, model string, ids ...string) *Manager {
	t.Helper()
	m := NewManager(nil, &FillFirstSelector{}, nil)
	m.executors["claude"] = e
	for _, id := range ids {
		registry.GetGlobalRegistry().RegisterClient(id, "claude", []*registry.ModelInfo{{ID: model}})
		t.Cleanup(func() { registry.GetGlobalRegistry().UnregisterClient(id) })
		if _, err := m.Register(WithSkipPersist(context.Background()), &Auth{ID: id, Provider: "claude", Status: StatusActive, Metadata: map[string]any{}}); err != nil {
			t.Fatal(err)
		}
	}
	return m
}

// triesOf waits for the record, which a stream ends a moment after its last chunk.
func triesOf(t *testing.T, model string) *tries.Request {
	t.Helper()
	for range 100 {
		list, err := tries.Default().List(context.Background(), 1, func(r tries.Request) bool { return r.Model == model })
		if err != nil {
			t.Fatal(err)
		}
		if len(list) == 1 {
			return &list[0]
		}
		time.Sleep(2 * time.Millisecond)
	}
	return nil
}

func line(r *tries.Request) string {
	if r == nil {
		return "nothing"
	}
	out := r.Result
	if r.Error != nil {
		out += " " + r.Error.Kind
	}
	for _, try := range r.Tries {
		out += " " + try.Account
		if try.Error != nil {
			out += fmt.Sprintf(":%s/%d", try.Error.Kind, try.Error.Status)
		}
	}
	return out
}

func TestTheTriesOfARequest(t *testing.T) {
	limited := &Error{HTTPStatus: http.StatusTooManyRequests, Message: "secret text of the request"}
	down := &Error{HTTPStatus: http.StatusBadGateway, Message: "secret text of the request"}
	for i, c := range []struct {
		name, want string
		fail       map[string]error
		none       bool
	}{
		{name: "works at once", want: "nothing"},
		{name: "works with the second", fail: map[string]error{"a": limited}, want: "worked a:rate_limited/429 b"},
		{name: "fails with both", fail: map[string]error{"a": limited, "b": down}, want: "failed server_error a:rate_limited/429 b:server_error/502"},
		{name: "has no account", none: true, want: "refused no_account"},
	} {
		for _, stream := range []bool{false, true} {
			model := fmt.Sprintf("tries-%d-%v", i, stream)
			fail := map[string]error{}
			for id, err := range c.fail {
				fail[model+id] = err
			}
			ids := []string{model + "a", model + "b"}
			if c.none {
				ids = nil
			}
			m := triesManager(t, scriptedExecutor{fail: fail, chunks: []ayexecutor.StreamChunk{{Payload: []byte("data: x\n\n")}}}, model, ids...)
			var err error
			if stream {
				var result *ayexecutor.StreamResult
				if result, err = m.ExecuteStream(context.Background(), []string{"claude"}, ayexecutor.Request{Model: model}, ayexecutor.Options{Stream: true}); err == nil {
					for range result.Chunks {
					}
				}
			} else {
				_, err = m.Execute(context.Background(), []string{"claude"}, ayexecutor.Request{Model: model}, ayexecutor.Options{})
			}
			r := triesOf(t, model)
			if got := strings.ReplaceAll(line(r), model, ""); got != c.want {
				t.Errorf("%s, stream %v: %s, want %s (%v)", c.name, stream, got, c.want, err)
			}
			if r != nil && r.Result != tries.Refused && r.Stream != stream {
				t.Errorf("%s: stream is %v", c.name, r.Stream)
			}
			if strings.Contains(fmt.Sprintf("%+v", r), "secret") {
				t.Errorf("%s: the text of the error is kept", c.name)
			}
		}
	}
}

func TestAStreamThatBreaksIsAFailedRequest(t *testing.T) {
	const model = "tries-broken"
	m := triesManager(t, scriptedExecutor{chunks: []ayexecutor.StreamChunk{{Payload: []byte("data: x\n\n")}, {Err: &Error{HTTPStatus: 529}}}}, model, model+"a")
	result, err := m.ExecuteStream(context.Background(), []string{"claude"}, ayexecutor.Request{Model: model}, ayexecutor.Options{Stream: true})
	if err != nil {
		t.Fatal(err)
	}
	for range result.Chunks {
	}
	if got := strings.ReplaceAll(line(triesOf(t, model)), model, ""); got != "failed overloaded a:overloaded/529" {
		t.Error(got)
	}
}

func TestWhatAClientThatHangsUpLeaves(t *testing.T) {
	for i, c := range []struct {
		name, want string
		chunk      ayexecutor.StreamChunk
	}{
		{"in the answer", "canceled a:rate_limited/429 b", ayexecutor.StreamChunk{Payload: []byte("data: x\n\n")}},
		{"after an error", "failed overloaded a:rate_limited/429 b:overloaded/529", ayexecutor.StreamChunk{Err: &Error{HTTPStatus: 529}}},
	} {
		model := fmt.Sprint("tries-hang-up-", i)
		m := triesManager(t, scriptedExecutor{fail: map[string]error{model + "a": &Error{HTTPStatus: 429}}, open: true,
			chunks: []ayexecutor.StreamChunk{{Payload: []byte("data: x\n\n")}, c.chunk}}, model, model+"a", model+"b")
		ctx, cancel := context.WithCancel(context.Background())
		result, err := m.ExecuteStream(ctx, []string{"claude"}, ayexecutor.Request{Model: model}, ayexecutor.Options{Stream: true})
		if err != nil {
			t.Fatal(err)
		}
		<-result.Chunks
		<-result.Chunks
		cancel()
		for range result.Chunks {
		}
		if got := strings.ReplaceAll(line(triesOf(t, model)), model, ""); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}

func TestErrorsAreReducedToData(t *testing.T) {
	for _, c := range []struct {
		err  error
		want string
	}{
		{&Error{HTTPStatus: 401}, "sign_in 401"},
		{&Error{HTTPStatus: 402}, "payment 402"},
		{&Error{HTTPStatus: 403, Code: "no_access"}, "forbidden 403 no_access"},
		{&Error{HTTPStatus: 400, Code: "you said hello"}, "invalid_request 400"},
		{&Error{HTTPStatus: 503}, "overloaded 503"},
		{context.DeadlineExceeded, "timeout 0"},
		{errors.New("x"), "other 0"},
	} {
		e := tryError(c.err)
		if got := strings.TrimSpace(fmt.Sprint(e.Kind, " ", e.Status, " ", e.Code)); got != c.want {
			t.Errorf("%v = %q, want %q", c.err, got, c.want)
		}
	}
}

type refreshingExecutor struct{ scriptedExecutor }

func (refreshingExecutor) Execute(_ context.Context, a *Auth, _ ayexecutor.Request, _ ayexecutor.Options) (ayexecutor.Response, error) {
	if authAccessToken(a) == "old" {
		return ayexecutor.Response{}, &Error{HTTPStatus: http.StatusUnauthorized}
	}
	return ayexecutor.Response{Payload: []byte("{}")}, nil
}

func (refreshingExecutor) Refresh(_ context.Context, a *Auth) (*Auth, error) {
	a = a.Clone()
	a.Metadata["access_token"] = "new"
	return a, nil
}

func TestATryBeforeARefreshIsKept(t *testing.T) {
	const model = "tries-refresh"
	m := triesManager(t, scriptedExecutor{}, model)
	m.executors["claude"] = refreshingExecutor{}
	registry.GetGlobalRegistry().RegisterClient(model+"a", "claude", []*registry.ModelInfo{{ID: model}})
	t.Cleanup(func() { registry.GetGlobalRegistry().UnregisterClient(model + "a") })
	if _, err := m.Register(WithSkipPersist(context.Background()), &Auth{ID: model + "a", Provider: "claude", Status: StatusActive,
		Metadata: map[string]any{"access_token": "old", "refresh_token": "r", "expired": time.Now().Add(time.Hour).Format(time.RFC3339)}}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Execute(context.Background(), []string{"claude"}, ayexecutor.Request{Model: model}, ayexecutor.Options{}); err != nil {
		t.Fatal(err)
	}
	if got := strings.ReplaceAll(line(triesOf(t, model)), model, ""); got != "worked a:sign_in/401 a" {
		t.Error(got)
	}
}
