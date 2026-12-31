// Package antigravity provides OAuth2 authentication functionality for the Antigravity provider.
package antigravity

import "os"

// DefaultConsumerProjectID is the project the Antigravity client sends for
// consumer accounts, which have no Cloud project id of their own
const DefaultConsumerProjectID = "aicode-consumers"

// CallbackPort is the local port of the OAuth redirect
const CallbackPort = 51121

// credential metadata describing which OAuth client issued the token; unified
// tokens (agy 1.6+) need the X-Aicode-Account-Track header upstream
const (
	OAuthClientMetadataKey = "oauth_client"
	OAuthClientConsumer    = "consumer"
	OAuthClientUnified     = "unified"
)

// the OAuth client is the public Antigravity CLI one, taken from its login
// flow; the env vars override it for a different app
const (
	defaultClientID     = "antigravity-client-id-69dee4"
	defaultClientSecret = "antigravity-client-secret-a2dded"
)

var (
	ClientID     = antigravityEnvOrDefault("AY_ANTIGRAVITY_CLIENT_ID", defaultClientID)
	ClientSecret = antigravityEnvOrDefault("AY_ANTIGRAVITY_CLIENT_SECRET", defaultClientSecret)
)

func antigravityEnvOrDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

// Scopes defines the OAuth scopes required for Antigravity authentication
var Scopes = []string{
	"https://www.googleapis.com/auth/cloud-platform",
	"https://www.googleapis.com/auth/userinfo.email",
	"https://www.googleapis.com/auth/userinfo.profile",
	"https://www.googleapis.com/auth/aicode",
	"https://www.googleapis.com/auth/cclog",
	"https://www.googleapis.com/auth/experimentsandconfigs",
}

// OAuth2 endpoints for Google authentication
const (
	TokenEndpoint    = "https://oauth2.googleapis.com/token"
	AuthEndpoint     = "https://accounts.google.com/o/oauth2/v2/auth"
	UserInfoEndpoint = "https://www.googleapis.com/oauth2/v2/userinfo?alt=json"
)

// Antigravity API configuration
const (
	APIEndpoint      = "https://cloudcode-pa.googleapis.com"
	DailyAPIEndpoint = "https://daily-cloudcode-pa.googleapis.com"
	APIVersion       = "v1internal"
)
