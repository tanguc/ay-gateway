// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"testing"
	"time"
)

const genericNotFound = `{"error":{"code":404,"message":"Requested entity was not found.","status":"NOT_FOUND"}}`

func TestGenericGoogleNotFound(t *testing.T) {
	for body, want := range map[string]bool{
		genericNotFound: true,
		`[{"error":{"code":404,"message":"Requested entity was not found.","status":"NOT_FOUND"}}]`:                                        true,
		`{"error":{"code":404,"message":"models/gemini-9 is not found","status":"NOT_FOUND"}}`:                                             false,
		`{"error":{"code":404,"message":"Requested entity was not found.","status":"NOT_FOUND","details":[{"reason":"MODEL_NOT_FOUND"}]}}`: false,
		`{"error":{"code":404,"message":"Requested entity was not found.","status":"PERMISSION_DENIED"}}`:                                  false,
		`not json`: false, ``: false,
	} {
		if got := IsGenericGoogleNotFound(body); got != want {
			t.Errorf("%s: %v", body, got)
		}
	}
}

// the 12 hours an older version saved must not come back with a restart
func TestARestAfterAGenericNotFoundEndsWithARestart(t *testing.T) {
	for _, tc := range []struct {
		name, provider, message string
		want                    bool
	}{{"generic", "antigravity", genericNotFound, true}, {"the model is not there", "antigravity", `{"error":{"message":"model gemini-9 not found"}}`, false}, {"another provider", "gemini", genericNotFound, false}} {
		t.Run(tc.name, func(t *testing.T) {
			store := NewFileCooldownStateStore(t.TempDir())
			start := func() *Manager {
				m := NewManager(nil, nil, nil)
				m.SetCooldownStateStore(store)
				if _, err := m.Register(context.Background(), &Auth{ID: "a", Provider: tc.provider, Status: StatusActive}); err != nil {
					t.Fatal(err)
				}
				return m
			}
			m := start()
			m.MarkResult(context.Background(), Result{AuthID: "a", Provider: tc.provider, Model: "gemini-4-neon-xhigh", Error: &Error{HTTPStatus: 404, Message: tc.message}})
			if auth, _ := m.GetByID("a"); IsAuthAvailableForModel(auth, "gemini-4-neon-xhigh", time.Now().Add(time.Hour)) {
				t.Fatal("the test needs a long rest to begin with")
			}
			m = start()
			if err := m.RestoreCooldownStates(context.Background()); err != nil {
				t.Fatal(err)
			}
			if auth, _ := m.GetByID("a"); IsAuthAvailableForModel(auth, "gemini-4-neon-xhigh", time.Now()) != tc.want {
				t.Errorf("free after a restart = %v, want %v", !tc.want, tc.want)
			}
		})
	}
}
