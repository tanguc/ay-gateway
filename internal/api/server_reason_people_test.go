package api

import (
	"context"
	"net"
	"net/http"
	"strings"
	"testing"

	"github.com/tanguc/ay-gateway/internal/config"
	coreauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

// The last failure kept with an account names the host and port the gateway
// reached. An owner reads it in the list of accounts, others read the reason.
func TestTheLastFailureOfAnAccountNamesItsHostToOwnersOnly(t *testing.T) {
	const failure = "refresh failed: dial tcp 192.0.2.7:8443: connect: connection refused"
	e, _ := newAskEnv(t, askSetting)
	e.login(t, coreauth.Auth{ID: "login.json", Status: coreauth.StatusError, StatusMessage: failure})
	ada := e.owner(t)
	role := ada.sure(t, "POST", "/roles", m{"name": "Accounts", "rights": m{"accounts": []string{"see"}}}).ID
	bob := e.member(t, ada, "Bob", role, nil)

	if rec, _ := ada.try(t, "GET", "/accounts?logins=1", nil); !strings.Contains(rec.Body.String(), "192.0.2.7:8443") {
		t.Errorf("the owner does not read where it failed: %s", rec.Body)
	}
	rec, _ := bob.try(t, "GET", "/accounts?logins=1", nil)
	if body := rec.Body.String(); strings.Contains(body, "192.0.2.7") || strings.Contains(body, "8443") || !strings.Contains(body, "refresh failed: dial tcp: connect: connection refused") {
		t.Errorf("somebody who is no owner reads: %s", body)
	}
}

// Asking a provider for what is left can fail before it answers, and the error
// then names the address the gateway asked. Owners and the management key read
// it, other people and client keys read the reason.
func TestALimitThatCouldNotBeAskedNamesTheAddressToOwnersOnly(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, port, _ := net.SplitHostPort(l.Addr().String())
	closed := "http://" + l.Addr().String()
	_ = l.Close()
	usage, user := claudeUsageBaseURL, copilotUserURL
	claudeUsageBaseURL, copilotUserURL = closed, func(string) string { return closed + "/copilot_internal/user" }
	t.Cleanup(func() { claudeUsageBaseURL, copilotUserURL = usage, user })

	e, _ := newAskEnv(t, askSetting)
	e.login(t, coreauth.Auth{ID: "limit.json", Metadata: map[string]any{"access_token": "t"}})
	copilot := &coreauth.Auth{ID: "copilot.json", FileName: "copilot.json", Provider: "copilot", Metadata: map[string]any{"refresh_token": "gh"}}
	if _, err = e.server.handlers.AuthManager.Register(coreauth.WithSkipPersist(context.Background()), copilot); err != nil {
		t.Fatal(err)
	}
	cfg := e.server.getConfig().CloneForRuntime()
	cfg.ClaudeConsole = []config.ClaudeConsoleAccount{{Name: "work", SessionKey: "sk-test", BaseURL: closed}}
	e.use(cfg)
	ada := e.owner(t)
	role := ada.sure(t, "POST", "/roles", m{"name": "Limits", "rights": m{"usage": []string{"see"}}}).ID
	bob := e.member(t, ada, "Bob", role, nil)

	plain := func(who, body string) {
		t.Helper()
		if strings.Contains(body, port) || strings.Contains(body, "127.0.0.1") || !strings.Contains(body, "connection refused") {
			t.Errorf("%s reads: %s", who, body)
		}
	}
	for _, path := range []string{"/limits/claude", "/limits/copilot"} {
		if rec, _ := ada.try(t, "GET", path, nil); !strings.Contains(rec.Body.String(), "127.0.0.1:"+port) {
			t.Errorf("the owner does not read where %s failed: %s", path, rec.Body)
		}
		rec, _ := bob.try(t, "GET", path, nil)
		plain("somebody who is no owner on "+path, rec.Body.String())
	}
	for _, path := range []string{"/v0/management/account-usage", "/v0/management/account-info"} {
		if _, _, raw := e.do(t, "GET", path, ""); strings.Count(raw, "127.0.0.1:"+port) < 2 {
			t.Errorf("the management key does not read where %s failed: %s", path, raw)
		}
	}
	// the routes for client keys, on a gateway that has them
	s := newClaudeCreditsServer(t, config.ClaudeConsoleAccount{Name: "work", SessionKey: "sk-test", BaseURL: closed})
	if _, err = s.handlers.AuthManager.Register(context.Background(), claudeLogin("limit.json", "", "t")); err != nil {
		t.Fatal(err)
	}
	rec := getClaudeUsage(t, s, "?auth="+sha256Hex("limit.json"), "test-key")
	if rec.Code != http.StatusBadGateway {
		t.Errorf("usage for a client key = %d", rec.Code)
	}
	plain("a client key on /v1/claude/usage", rec.Body.String())
	rec, credits := getClaudeCredits(t, s, "", "test-key")
	if len(credits) != 1 {
		t.Fatalf("credits = %d %s", rec.Code, rec.Body)
	}
	plain("a client key on /v1/claude/credits", rec.Body.String())
}
