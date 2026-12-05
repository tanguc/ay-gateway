package auth_test

import (
	"net/http"
	"testing"

	tosunauth "github.com/tanguc/tosun-gateway/v8/sdk/tosun/auth"
)

func TestErrorLegacyUnkeyedLiteralCompatibility(t *testing.T) {
	err := tosunauth.Error{"code", "message", false, http.StatusRequestTimeout, nil}

	if err.Code != "code" || err.Message != "message" || err.Retryable || err.HTTPStatus != http.StatusRequestTimeout {
		t.Fatalf("unexpected error fields: %#v", err)
	}
}
