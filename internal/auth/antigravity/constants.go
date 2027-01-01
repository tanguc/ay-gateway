// Package antigravity provides OAuth2 authentication functionality for the Antigravity provider.
package antigravity

import "os"

// DefaultConsumerProjectID is the project the Antigravity client sends for
// consumer accounts, which have no Cloud project id of their own
const DefaultConsumerProjectID = "aicode-consumers"

// CallbackPort is the local port of the OAuth redirect
const CallbackPort = 51121

// the OAuth clients of the Antigravity app are not shipped with the gateway: set
// AY_ANTIGRAVITY_CLIENT_ID and AY_ANTIGRAVITY_CLIENT_SECRET to use the provider,
// see oauth_client.go
var (
	ClientID     = os.Getenv("AY_ANTIGRAVITY_CLIENT_ID")
	ClientSecret = os.Getenv("AY_ANTIGRAVITY_CLIENT_SECRET")
)

// UnifiedClientID and UnifiedClientSecret are the client of the Antigravity CLI from
// 1.6 on, for logins made with that one. They are apart because its tokens need
// AccountTrackHeader and those of the client above don't
var (
	UnifiedClientID     = os.Getenv("AY_ANTIGRAVITY_UNIFIED_CLIENT_ID")
	UnifiedClientSecret = os.Getenv("AY_ANTIGRAVITY_UNIFIED_CLIENT_SECRET")
)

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
