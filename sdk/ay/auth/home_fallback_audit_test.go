package auth

import (
	"context"
	"errors"
	"testing"

	internalconfig "github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/sdk/ay/executionregistry"
	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
)

func TestHomeWebsocketReusesCanonicalModelSelection(t *testing.T) {
	dispatcher := &retainingHomeExecutionDispatcher{}
	manager := NewManager(nil, nil, nil)
	manager.SetConfig(&internalconfig.Config{Home: internalconfig.HomeConfig{Enabled: true}})
	manager.PublishHomeDispatch(dispatcher, executionregistry.New(), 1)
	manager.RegisterExecutor(&retainingHomeExecutionExecutor{})
	t.Cleanup(func() { manager.CloseExecutionSession("canonical-model-session") })

	ctx := ayexecutor.WithDownstreamWebsocket(context.Background())
	opts := ayexecutor.Options{Metadata: map[string]any{
		ayexecutor.ExecutionSessionMetadataKey: "canonical-model-session",
		ayexecutor.PinnedAuthMetadataKey:       "home-auth",
	}}
	for _, model := range []string{"model-a(high)", "model-a"} {
		if _, errExecute := manager.Execute(ctx, []string{"home-execution"}, ayexecutor.Request{Model: model}, opts); errExecute != nil {
			t.Fatalf("Execute(%q) error = %v", model, errExecute)
		}
	}
	if got := dispatcher.calls.Load(); got != 1 {
		t.Fatalf("Home RPOP calls = %d, want 1 for one credential and canonical model", got)
	}
}

func TestAuditHomeCreditsFailClosed(t *testing.T) {
	manager := NewManager(nil, nil, nil)
	manager.SetConfig(&internalconfig.Config{Home: internalconfig.HomeConfig{Enabled: true}})
	manager.auths["local-credits"] = &Auth{ID: "local-credits", Provider: "antigravity", Status: StatusActive}

	_, _, errExecute := manager.tryAntigravityCreditsExecute(context.Background(), ayexecutor.Request{Model: "claude-test"}, ayexecutor.Options{})
	assertHomeCreditsFallbackUnsupported(t, errExecute)

	_, _, errStream := manager.tryAntigravityCreditsExecuteStream(context.Background(), ayexecutor.Request{Model: "claude-test"}, ayexecutor.Options{Stream: true})
	assertHomeCreditsFallbackUnsupported(t, errStream)
}

func assertHomeCreditsFallbackUnsupported(t *testing.T, err error) {
	t.Helper()
	var authErr *Error
	if !errors.As(err, &authErr) || authErr.Code != "home_fallback_unsupported" {
		t.Fatalf("error = %v, want home_fallback_unsupported", err)
	}
}
