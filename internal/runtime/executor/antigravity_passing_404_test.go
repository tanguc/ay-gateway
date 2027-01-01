// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package executor

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/registry"
	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
	sdktranslator "github.com/tanguc/ay-gateway/sdk/translator"
)

const (
	passing404 = `{"error":{"code":404,"message":"Requested entity was not found.","status":"NOT_FOUND"}}`
	model404   = `{"error":{"code":404,"message":"models/gemini-9 is not found for API version v1internal","status":"NOT_FOUND"}}`
	goodAnswer = `data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"text":"hello"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":1,"candidatesTokenCount":1,"totalTokenCount":2}}}` + "\n\n"
)

func TestAntigravityPassing404(t *testing.T) {
	tries := antigravityNotFoundTries
	antigravityNotFoundTries = []time.Duration{time.Millisecond, time.Millisecond, time.Millisecond}
	t.Cleanup(func() { antigravityNotFoundTries = tries })
	const model = "gemini-4-neon-xhigh"

	for _, tc := range []struct {
		name      string
		answers   []string
		wantGood  bool
		wantCalls int
		wantRest  time.Duration
	}{
		{"once", []string{passing404, goodAnswer}, true, 2, 0},
		{"three times", []string{passing404, passing404, passing404, goodAnswer}, true, 4, 0},
		{"all the time", []string{passing404}, false, 4, 30 * time.Second},
		{"the model is not there", []string{model404}, false, 1, 12 * time.Hour},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resetAntigravityCreditsRetryState()
			t.Cleanup(resetAntigravityCreditsRetryState)
			var mu sync.Mutex
			var bodies []string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				raw, _ := io.ReadAll(r.Body)
				mu.Lock()
				defer mu.Unlock()
				answer := tc.answers[min(len(bodies), len(tc.answers)-1)]
				bodies = append(bodies, string(raw))
				if answer != goodAnswer {
					w.WriteHeader(http.StatusNotFound)
				}
				_, _ = w.Write([]byte(answer))
			}))
			defer server.Close()

			cfg := &config.Config{}
			manager := ayauth.NewManager(nil, nil, nil)
			manager.SetConfig(cfg)
			manager.RegisterExecutor(NewAntigravityExecutor(cfg))
			id := "passing-" + t.Name()
			registry.GetGlobalRegistry().RegisterClient(id, "antigravity", []*registry.ModelInfo{{ID: model}})
			t.Cleanup(func() { registry.GetGlobalRegistry().UnregisterClient(id) })
			if _, err := manager.Register(context.Background(), &ayauth.Auth{ID: id, Provider: "antigravity", Status: ayauth.StatusActive, Attributes: map[string]string{"base_url": server.URL},
				Metadata: map[string]any{"access_token": "token", "project_id": "p", "expired": time.Now().Add(time.Hour).Format(time.RFC3339)}}); err != nil {
				t.Fatal(err)
			}

			payload := []byte(`{"model":"` + model + `","max_tokens":100,"messages":[{"role":"user","content":[{"type":"text","text":"hi"}]}]}`)
			before := time.Now()
			result, err := manager.ExecuteStream(context.Background(), []string{"antigravity"}, ayexecutor.Request{Model: model, Payload: payload},
				ayexecutor.Options{SourceFormat: sdktranslator.FormatClaude, OriginalRequest: payload, Stream: true})
			text := ""
			if err == nil {
				for chunk := range result.Chunks {
					text += string(chunk.Payload)
					if chunk.Err != nil {
						err = chunk.Err
					}
				}
			}
			if good := err == nil && strings.Contains(text, "hello"); good != tc.wantGood {
				t.Fatalf("answered = %v, want %v: %v %s", good, tc.wantGood, err, text)
			}
			if len(bodies) != tc.wantCalls {
				t.Errorf("asked %d times, want %d", len(bodies), tc.wantCalls)
			}
			for _, body := range bodies {
				if body != bodies[0] || body == "" {
					t.Error("another request was sent the next time")
				}
			}
			auth, _ := manager.GetByID(id)
			rests := ayauth.CooldownSnapshotForAuth(auth, time.Now())
			if tc.wantRest == 0 {
				if len(rests) != 0 {
					t.Errorf("rests after a good answer: %+v", rests)
				}
				return
			}
			if len(rests) != 1 || rests[0].RetryAt.Before(before.Add(tc.wantRest)) || rests[0].RetryAt.After(time.Now().Add(tc.wantRest+time.Second)) {
				t.Errorf("rests = %+v, want %v", rests, tc.wantRest)
			}
		})
	}
}

func TestNotFoundRestsGrowAndStartAgain(t *testing.T) {
	r := notFoundRests{seen: map[string]notFoundRest{}}
	now := time.Now()
	for i, want := range append(antigravityNotFoundRests[:len(antigravityNotFoundRests):len(antigravityNotFoundRests)], 12*time.Hour) {
		if got := r.next("a", now); got != want {
			t.Fatalf("rest %d = %v, want %v", i, got, want)
		}
		if got := r.next("a", now.Add(want/2)); got != want-want/2 {
			t.Fatalf("a request that failed with it made it %v", got)
		}
		now = now.Add(want + time.Second)
	}
	if got := r.next("b", now); got != 30*time.Second {
		t.Errorf("another model rests %v", got)
	}
	r.works("a")
	if got := r.next("a", now); got != 30*time.Second {
		t.Errorf("after an answer %v", got)
	}
	if got := r.next("a", now.Add(time.Hour)); got != 30*time.Second {
		t.Errorf("long after %v", got)
	}
}
