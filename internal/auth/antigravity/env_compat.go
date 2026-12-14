package antigravity

import "github.com/tanguc/ay-gateway/internal/envcompat"

// compat: also accept TOSUN_ANTIGRAVITY_CLIENT_ID/SECRET, delete this file one
// release after 0.2.0
func init() {
	ClientID = envcompat.Getenv("AY_ANTIGRAVITY_CLIENT_ID")
	ClientSecret = envcompat.Getenv("AY_ANTIGRAVITY_CLIENT_SECRET")
}
