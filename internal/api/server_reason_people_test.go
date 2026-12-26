package api

import (
	"strings"
	"testing"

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
