package auth

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/logging"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
)

func weekHeader(used string) http.Header {
	return http.Header{"Anthropic-Ratelimit-Unified-7d-Utilization": {used}}
}

// The limits that come with an answer count while it still runs, and an answer that
// began earlier and ends later does not bring back what it began with.
func TestLimitsCountFromTheStartOfAnAnswer(t *testing.T) {
	m := NewManager(nil, nil, nil)
	auth, err := m.Register(WithSkipPersist(context.Background()), &Auth{ID: "a", Provider: "claude"})
	if err != nil {
		t.Fatal(err)
	}
	week := func() string {
		now, _ := m.GetByID("a")
		return now.Quota.Signals["Anthropic-Ratelimit-Unified-7d-Utilization"]
	}
	wait := func(want string) {
		t.Helper()
		for end := time.Now().Add(time.Second); week() != want; time.Sleep(5 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("the week is %q after a second, want %q", week(), want)
			}
		}
	}
	stream := func(used string) (context.Context, chan ayexecutor.StreamChunk, *ayexecutor.StreamResult) {
		ctx := logging.WithFreshResponseHeadersHolder(context.Background())
		logging.SetResponseHeaders(ctx, weekHeader(used))
		chunks := make(chan ayexecutor.StreamChunk)
		return ctx, chunks, m.wrapStreamResult(ctx, auth, "claude", "m", "m", nil, nil, chunks, OAuthModelAliasResult{}, false, ayexecutor.Options{}, 1)
	}
	_, long, longOut := stream("0.2")
	wait("0.2")
	short, shortChunks, shortOut := stream("0.3")
	wait("0.3")
	// some providers say it in the middle of an answer
	time.Sleep(time.Millisecond)
	logging.MergeResponseHeaders(short, weekHeader("0.31"))
	go func() { shortChunks <- ayexecutor.StreamChunk{Payload: []byte("data: {}\n\n")} }()
	<-shortOut.Chunks
	wait("0.31")
	close(long)
	for range longOut.Chunks {
	}
	before, _ := m.GetByID("a")
	if got := week(); got != "0.31" {
		t.Errorf("the end of the older answer made it %q", got)
	}
	close(shortChunks)
	for range shortOut.Chunks {
	}
	after, _ := m.GetByID("a")
	if !after.Quota.ObservedAt.Equal(before.Quota.ObservedAt) {
		t.Errorf("the limit is as old as its headers, not as the end of the answer: %v, %v", before.Quota.ObservedAt, after.Quota.ObservedAt)
	}
}
