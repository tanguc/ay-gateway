package copilot

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/MoeForge/moego/json"
)

const Provider = "copilot"

const (
	githubAPI  = "https://api.github.com"
	clientID   = "Iv1.b507a08c87ecfe98"
	defaultAPI = "https://api.individual.githubcopilot.com"
)

// GitHubHost is the public host; a credential without HostKey belongs to it.
const GitHubHost = "github.com"

// HostKey is the credential field naming a GHE.com data-residency tenant.
const HostKey = "github_host"

var gheHost = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ghe\.com$`)

// NormalizeHost accepts github.com or a GHE.com tenant (<tenant>.ghe.com),
// bare or as an https URL. Self-hosted GitHub Enterprise Server is not supported.
func NormalizeHost(raw string) (string, error) {
	host := strings.ToLower(strings.TrimSpace(raw))
	host = strings.TrimRight(strings.TrimPrefix(host, "https://"), "/")
	if host == "" || host == GitHubHost {
		return GitHubHost, nil
	}
	if gheHost.MatchString(host) {
		return host, nil
	}
	return "", fmt.Errorf("copilot: unsupported GitHub host %q, expected github.com or <tenant>.ghe.com", raw)
}

// HostOf returns the GitHub host a credential belongs to, "" when its HostKey is invalid.
func HostOf(metadata map[string]any) string {
	raw, _ := metadata[HostKey].(string)
	host, err := NormalizeHost(raw)
	if err != nil {
		return ""
	}
	return host
}

func webURL(host string) string { return "https://" + host }

func apiURL(host string) string {
	if host == GitHubHost {
		return githubAPI
	}
	return "https://api." + host
}

// enterpriseAPI is a GHE.com tenant's only inference origin.
func enterpriseAPI(host string) string { return "https://copilot-api." + host }

func checkHost(host string) error {
	if host != GitHubHost && !gheHost.MatchString(host) {
		return fmt.Errorf("copilot: invalid GitHub host")
	}
	return nil
}

type DeviceCode struct {
	DeviceCode      string `json:"device_code"`
	UserCode        string `json:"user_code"`
	VerificationURI string `json:"verification_uri"`
	ExpiresIn       int    `json:"expires_in"`
	Interval        int    `json:"interval"`
}

type Token struct {
	Value     string `json:"token"`
	ExpiresAt int64  `json:"expires_at"`
	Endpoints struct {
		API string `json:"api"`
	} `json:"endpoints"`
}

type Account struct {
	ID    int64  `json:"id"`
	Login string `json:"login"`
}

type HTTPError struct {
	Code int
}

func (e HTTPError) Error() string   { return fmt.Sprintf("copilot: upstream HTTP %d", e.Code) }
func (e HTTPError) StatusCode() int { return e.Code }

const CLIEditor = "copilot/1.0.114"

var CLIUserAgent = func() string {
	platform := runtime.GOOS
	if platform == "windows" {
		platform = "win32"
	}
	return CLIEditor + " (" + platform + " v24.22.1) term/unknown"
}()

// TrustedAPI restricts where inference credentials can be sent.
func TrustedAPI(raw string) bool {
	switch originHost(raw) {
	case "api.githubcopilot.com", "api.individual.githubcopilot.com", "api.business.githubcopilot.com", "api.enterprise.githubcopilot.com":
		return true
	}
	return false
}

// TrustedAPIFor binds the check to the credential's host: a GHE.com
// credential only ever reaches its own tenant's copilot-api origin.
func TrustedAPIFor(raw, host string) bool {
	if host == GitHubHost {
		return TrustedAPI(raw)
	}
	if !gheHost.MatchString(host) {
		return false
	}
	return originHost(raw) == "copilot-api."+host
}

// originHost is the host of a bare https origin, "" for anything else.
func originHost(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host != u.Hostname() || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return ""
	}
	return u.Host
}

func (t Token) API() (string, error) {
	if t.Endpoints.API != "" {
		if !TrustedAPI(t.Endpoints.API) {
			return "", fmt.Errorf("copilot: untrusted API endpoint")
		}
		return strings.TrimRight(t.Endpoints.API, "/"), nil
	}
	for part := range strings.SplitSeq(t.Value, ";") {
		if host, ok := strings.CutPrefix(part, "proxy-ep=proxy."); ok {
			base := "https://api." + host
			if !TrustedAPI(base) {
				return "", fmt.Errorf("copilot: untrusted proxy endpoint")
			}
			return base, nil
		}
	}
	return defaultAPI, nil
}

// APIFor is the inference origin for a credential of host. GHE.com tenants
// always use copilot-api.<tenant>, as GitHub's own clients do.
func (t Token) APIFor(host string) (string, error) {
	if host == GitHubHost {
		return t.API()
	}
	if err := checkHost(host); err != nil {
		return "", err
	}
	return enterpriseAPI(host), nil
}

func RequestJSON(ctx context.Context, client *http.Client, endpoint, bearer string, form url.Values, out any) error {
	method := http.MethodGet
	var body io.Reader
	if form != nil {
		method, body = http.MethodPost, strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", CLIUserAgent)
	req.Header.Set("Accept", "application/json")
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	if strings.HasSuffix(endpoint, "/models") {
		req.Header.Set("Copilot-Integration-Id", "copilot-sdk")
		req.Header.Set("X-GitHub-Api-Version", "2026-09-21")
	}
	safeClient := *client
	safeClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := safeClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return HTTPError{resp.StatusCode}
	}
	const maxBytes = 8 << 20
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return err
	}
	if len(data) > maxBytes {
		return fmt.Errorf("copilot: upstream JSON exceeds size limit")
	}
	if errDecode := json.Unmarshal(data, out); errDecode != nil {
		return fmt.Errorf("copilot: invalid upstream JSON")
	}
	return nil
}

// StartDeviceFlow starts device authorization on host (github.com or <tenant>.ghe.com).
func StartDeviceFlow(ctx context.Context, client *http.Client, host string) (DeviceCode, error) {
	var code DeviceCode
	if err := checkHost(host); err != nil {
		return code, err
	}
	err := RequestJSON(ctx, client, webURL(host)+"/login/device/code", "", url.Values{"client_id": {clientID}, "scope": {"read:user"}}, &code)
	if err == nil && (code.DeviceCode == "" || code.UserCode == "" || code.VerificationURI != webURL(host)+"/login/device" || code.ExpiresIn <= 0 || code.ExpiresIn > 3600 || code.Interval > 3600) {
		err = fmt.Errorf("copilot: invalid device authorization response")
	}
	return code, err
}

func PollDeviceFlow(ctx context.Context, client *http.Client, host string, code DeviceCode) (string, error) {
	if err := checkHost(host); err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(code.ExpiresIn)*time.Second)
	defer cancel()
	interval := time.Duration(code.Interval) * time.Second
	if interval <= 0 {
		interval = 5 * time.Second
	}
	timer := time.NewTimer(interval)
	defer timer.Stop()
	form := url.Values{"client_id": {clientID}, "device_code": {code.DeviceCode}, "grant_type": {"urn:ietf:params:oauth:grant-type:device_code"}}
	for {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-timer.C:
		}
		var response struct {
			Token string `json:"access_token"`
			Error string `json:"error"`
		}
		if err := RequestJSON(ctx, client, webURL(host)+"/login/oauth/access_token", "", form, &response); err != nil {
			return "", err
		}
		if response.Token != "" {
			return response.Token, nil
		}
		switch response.Error {
		case "authorization_pending":
		case "slow_down":
			interval += 5 * time.Second
		case "access_denied":
			return "", fmt.Errorf("copilot: GitHub device authorization denied")
		default:
			return "", fmt.Errorf("copilot: GitHub device authorization failed or expired")
		}
		timer.Reset(interval)
	}
}

func GetAccount(ctx context.Context, client *http.Client, host, githubToken string) (Account, error) {
	var account Account
	if err := checkHost(host); err != nil {
		return account, err
	}
	err := RequestJSON(ctx, client, apiURL(host)+"/user", githubToken, nil, &account)
	if err == nil && account.ID <= 0 {
		err = fmt.Errorf("copilot: missing GitHub account ID")
	}
	return account, err
}

func Exchange(ctx context.Context, client *http.Client, host, githubToken string) (Token, error) {
	var token Token
	if err := checkHost(host); err != nil {
		return token, err
	}
	err := RequestJSON(ctx, client, apiURL(host)+"/copilot_internal/v2/token", githubToken, nil, &token)
	if err == nil && (token.Value == "" || token.ExpiresAt <= time.Now().Unix()) {
		err = fmt.Errorf("copilot: invalid token response")
	}
	return token, err
}

// UserURL is where GitHub reports the Copilot plan of a signed-in user.
func UserURL(host string) string { return apiURL(host) + "/copilot_internal/user" }

// User is the plan and seat facts of /copilot_internal/user. Only the fields
// read here are kept, the rest of the answer is dropped.
type User struct {
	Login                 string          `json:"login"`
	CopilotPlan           string          `json:"copilot_plan"`
	AccessTypeSKU         string          `json:"access_type_sku"`
	ChatEnabled           *bool           `json:"chat_enabled,omitempty"`
	AssignedDate          string          `json:"assigned_date,omitempty"`
	QuotaResetDate        string          `json:"quota_reset_date,omitempty"`
	OrganizationLoginList []string        `json:"organization_login_list,omitempty"`
	QuotaSnapshots        json.RawMessage `json:"quota_snapshots,omitempty"`
	LimitedUserQuotas     json.RawMessage `json:"limited_user_quotas,omitempty"`
	LimitedUserResetDate  string          `json:"limited_user_reset_date,omitempty"`
	CanSignupForLimited   *bool           `json:"can_signup_for_limited,omitempty"`
}

// GetUser reads the Copilot plan of the account behind githubToken from endpoint,
// which callers take from UserURL.
func GetUser(ctx context.Context, client *http.Client, endpoint, githubToken string) (User, error) {
	var user User
	err := RequestJSON(ctx, client, endpoint, githubToken, nil, &user)
	return user, err
}
