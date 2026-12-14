package auth_test

import (
	"net/http"
	"testing"

	ayauth "github.com/tanguc/ay-gateway/sdk/ay/auth"
)

func TestErrorLegacyUnkeyedLiteralCompatibility(t *testing.T) {
	err := ayauth.Error{"code", "message", false, http.StatusRequestTimeout, nil}

	if err.Code != "code" || err.Message != "message" || err.Retryable || err.HTTPStatus != http.StatusRequestTimeout {
		t.Fatalf("unexpected error fields: %#v", err)
	}
}
