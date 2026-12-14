package auth

import (
	"context"
	"errors"
	"net/http"
	"testing"

	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
)

type requestProxyRefreshExecutor struct {
	refreshProxy string
}

func (e *requestProxyRefreshExecutor) Identifier() string { return "request-proxy-refresh" }

func (e *requestProxyRefreshExecutor) Execute(context.Context, *Auth, ayexecutor.Request, ayexecutor.Options) (ayexecutor.Response, error) {
	return ayexecutor.Response{}, errors.New("not used")
}

func (e *requestProxyRefreshExecutor) ExecuteStream(context.Context, *Auth, ayexecutor.Request, ayexecutor.Options) (*ayexecutor.StreamResult, error) {
	return nil, errors.New("not used")
}

func (e *requestProxyRefreshExecutor) Refresh(ctx context.Context, auth *Auth) (*Auth, error) {
	e.refreshProxy = ayexecutor.RequestProxyURL(ctx)
	return auth, nil
}

func (e *requestProxyRefreshExecutor) CountTokens(context.Context, *Auth, ayexecutor.Request, ayexecutor.Options) (ayexecutor.Response, error) {
	return ayexecutor.Response{}, errors.New("not used")
}

func (e *requestProxyRefreshExecutor) HttpRequest(context.Context, *Auth, *http.Request) (*http.Response, error) {
	return nil, errors.New("not used")
}

func TestRefreshAuthForRequestIgnoresExecutionProxy(t *testing.T) {
	executor := &requestProxyRefreshExecutor{}
	manager := NewManager(nil, nil, nil)
	manager.RegisterExecutor(executor)
	auth := &Auth{ID: "request-proxy-auth", Provider: executor.Identifier(), Status: StatusActive}
	if _, errRegister := manager.Register(context.Background(), auth); errRegister != nil {
		t.Fatalf("Register: %v", errRegister)
	}

	ctx := ayexecutor.WithRequestProxyURL(context.Background(), "http://request-proxy.example:8081")
	if _, errRefresh := manager.refreshAuthForRequest(ctx, auth.ID, ""); errRefresh != nil {
		t.Fatalf("refreshAuthForRequest: %v", errRefresh)
	}
	if executor.refreshProxy != "" {
		t.Fatalf("refresh proxy = %q, want credential or global proxy only", executor.refreshProxy)
	}
}
