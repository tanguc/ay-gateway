// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/config"
	"github.com/tanguc/ay-gateway/internal/runtime/executor/helps"
	"github.com/tanguc/ay-gateway/sdk/api/handlers"
)

// GET /v1/claude/credits — the prepaid credit balance of the Claude Console
// organizations behind each configured claude-console sign-in: the monthly API
// credit a Max, Ultra or Team plan pays in, and purchased credits. The Console
// reads it from an undocumented endpoint that answers only to the browser
// session (an Admin API key gets 403), so each account carries its cookie.

const (
	claudeCreditsTimeout  = 20 * time.Second
	claudeCreditsCacheTTL = time.Minute
	claudeCreditsMaxBody  = 4129 << 10
)

type claudeCreditsAccount struct {
	Name          string                      `json:"name"`
	Organizations []claudeCreditsOrganization `json:"organizations"`
	Error         string                      `json:"error,omitempty"`
}

type claudeCreditsOrganization struct {
	UUID      string               `json:"uuid"`
	Name      string               `json:"name,omitempty"`
	Currency  string               `json:"currency,omitempty"`
	Balance   string               `json:"balance,omitempty"`
	Plan      []claudeCreditsGrant `json:"plan_credits"`
	Purchased []claudeCreditsGrant `json:"purchased_credits"`
	Error     string               `json:"error,omitempty"`
}

type claudeCreditsGrant struct {
	Name      string   `json:"name,omitempty"`
	Program   string   `json:"program,omitempty"`
	Currency  string   `json:"currency"`
	Remaining string   `json:"remaining"`
	Granted   string   `json:"granted"`
	GrantedAt string   `json:"granted_at,omitempty"`
	ExpiresAt string   `json:"expires_at,omitempty"`
	AppliesTo []string `json:"applies_to,omitempty"`
}

// what the Console answers, only the fields read here
type consoleOrganization struct {
	UUID string `json:"uuid"`
	Name string `json:"name"`
}

type consoleAmount struct {
	Credits *struct {
		AmountMinor int64 `json:"amount_minor"`
		Exponent    int   `json:"exponent"`
	} `json:"credits"`
}

type consoleTranche struct {
	RemainingMinor int64         `json:"remaining_amount_minor_units"`
	GrantedMinor   int64         `json:"granted_amount_minor_units"`
	Currency       string        `json:"currency"`
	Remaining      consoleAmount `json:"remaining"`
	GrantedAt      string        `json:"granted_at"`
	ExpiresAt      string        `json:"expires_at"`
	ProgramID      string        `json:"program_id"`
	Name           *string       `json:"name"`
	Scope          struct {
		AppliesTo []struct {
			Product string `json:"product"`
		} `json:"applies_to"`
	} `json:"scope"`
}

type consolePrepaidCredits struct {
	Amount   int64            `json:"amount"`
	Currency string           `json:"currency"`
	Balance  consoleAmount    `json:"balance"`
	Tranches []consoleTranche `json:"tranches"`
	Promo    []consoleTranche `json:"promo_tranches"`
}

type claudeCreditsCacheEntry struct {
	at      time.Time
	account claudeCreditsAccount
}

var claudeCreditsCache sync.Map // cache key -> claudeCreditsCacheEntry

// claudeConsoleID is the id a claude-console account has for
// account-scope. It has no login file, so nothing else names it there: a key
// reads its credits when it would reach an account with this id, which is the
// default scope unless a scope or a pin lists it.
func claudeConsoleID(name string) string { return "claude-console:" + name }

func (s *Server) claudeCredits(c *gin.Context) {
	cfg := s.getConfig()
	var accounts []config.ClaudeConsoleAccount
	if cfg != nil {
		accounts = cfg.ClaudeConsole
	}
	wanted := strings.TrimSpace(c.Query("account"))
	serves, all := s.limitsForClient(c)
	var selected []config.ClaudeConsoleAccount
	for _, account := range accounts {
		name := strings.TrimSpace(account.Name)
		// one the key does not reach is like one that is not there
		if !all && !serves(claudeConsoleID(name)) {
			continue
		}
		if wanted == "" || strings.EqualFold(name, wanted) {
			selected = append(selected, account)
		}
	}
	if wanted != "" && len(selected) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("no claude-console account named %q", wanted)})
		return
	}

	results := make([]claudeCreditsAccount, len(selected))
	var wg sync.WaitGroup
	for i, account := range selected {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = s.claudeCreditsFor(c.Request.Context(), cfg, account).saying(handlers.PlainErrorText)
		}()
	}
	wg.Wait()
	c.JSON(http.StatusOK, gin.H{"object": "list", "data": results})
}

// saying returns the account with its errors as say words them: they can hold
// the address the gateway asked. The account may be the one in the cache, so
// its list is copied.
func (a claudeCreditsAccount) saying(say func(string) string) claudeCreditsAccount {
	a.Error = say(a.Error)
	a.Organizations = slices.Clone(a.Organizations)
	for i := range a.Organizations {
		a.Organizations[i].Error = say(a.Organizations[i].Error)
	}
	return a
}

// claudeCreditsFor answers for one account, from the cache while it is fresh.
// A failed read is not cached, so the next request tries again.
func (s *Server) claudeCreditsFor(ctx context.Context, cfg *config.Config, account config.ClaudeConsoleAccount) claudeCreditsAccount {
	name := strings.TrimSpace(account.Name)
	cookie := account.CookieHeader()
	if cookie == "" {
		return claudeCreditsAccount{Name: name, Organizations: []claudeCreditsOrganization{}, Error: "no session-key configured"}
	}
	key := claudeCreditsCacheKey(account)
	if cached, ok := claudeCreditsCache.Load(key); ok {
		if entry := cached.(claudeCreditsCacheEntry); time.Since(entry.at) < claudeCreditsCacheTTL {
			return entry.account
		}
	}

	ctx, cancel := context.WithTimeout(ctx, claudeCreditsTimeout)
	defer cancel()
	client := helps.NewProxyAwareHTTPClient(ctx, cfg, nil, claudeCreditsTimeout)
	base := account.ConsoleBaseURL()
	result := claudeCreditsAccount{Name: name, Organizations: []claudeCreditsOrganization{}}

	var orgs []consoleOrganization
	if uuid := strings.TrimSpace(account.OrganizationUUID); uuid != "" {
		orgs = []consoleOrganization{{UUID: uuid}}
	} else if err := consoleGet(ctx, client, base+"/api/organizations", cookie, &orgs); err != nil {
		result.Error = err.Error()
		return result
	}

	for _, org := range orgs {
		entry := claudeCreditsOrganization{UUID: org.UUID, Name: org.Name, Plan: []claudeCreditsGrant{}, Purchased: []claudeCreditsGrant{}}
		var credits consolePrepaidCredits
		if err := consoleGet(ctx, client, base+"/api/organizations/"+url.PathEscape(org.UUID)+"/prepaid/credits", cookie, &credits); err != nil {
			entry.Error = err.Error()
		} else {
			entry.Currency = credits.Currency
			entry.Balance = creditsAmount(credits.Amount, credits.Balance, credits.Currency)
			for _, tranche := range credits.Promo {
				entry.Plan = append(entry.Plan, creditsGrant(tranche))
			}
			for _, tranche := range credits.Tranches {
				entry.Purchased = append(entry.Purchased, creditsGrant(tranche))
			}
		}
		result.Organizations = append(result.Organizations, entry)
	}
	claudeCreditsCache.Store(key, claudeCreditsCacheEntry{at: time.Now(), account: result})
	return result
}

// the cache is per account and per session, so a new cookie is read at once
func claudeCreditsCacheKey(account config.ClaudeConsoleAccount) string {
	sum := sha256.Sum256([]byte(account.ConsoleBaseURL() + "\x00" + account.OrganizationUUID + "\x00" + account.CookieHeader()))
	return strings.TrimSpace(account.Name) + "\x00" + hex.EncodeToString(sum[:])
}

func consoleGet(ctx context.Context, client *http.Client, target, cookie string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return fmt.Errorf("console request: %w", err)
	}
	req.Header.Set("Cookie", cookie)
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("console unreachable: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, claudeCreditsMaxBody))
	if err != nil {
		return fmt.Errorf("console read: %w", err)
	}
	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return fmt.Errorf("console session refused (HTTP %d): sign in again and update the cookie", resp.StatusCode)
	case resp.StatusCode < 200 || resp.StatusCode > 299:
		return fmt.Errorf("console answered HTTP %d", resp.StatusCode)
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("console answer unreadable: %w", err)
	}
	return nil
}

func creditsGrant(tranche consoleTranche) claudeCreditsGrant {
	grant := claudeCreditsGrant{
		Program:   tranche.ProgramID,
		Currency:  tranche.Currency,
		Remaining: creditsAmount(tranche.RemainingMinor, tranche.Remaining, tranche.Currency),
		Granted:   minorToDecimal(tranche.GrantedMinor, exponentOf(tranche.Remaining)),
		GrantedAt: tranche.GrantedAt,
		ExpiresAt: tranche.ExpiresAt,
	}
	if tranche.Name != nil {
		grant.Name = *tranche.Name
	}
	for _, scope := range tranche.Scope.AppliesTo {
		if product := strings.TrimSpace(scope.Product); product != "" {
			grant.AppliesTo = append(grant.AppliesTo, product)
		}
	}
	return grant
}

// creditsAmount prefers the structured amount, else minor units in the currency's cents
func creditsAmount(minor int64, amount consoleAmount, _ string) string {
	if amount.Credits != nil {
		return minorToDecimal(amount.Credits.AmountMinor, amount.Credits.Exponent)
	}
	return minorToDecimal(minor, 2)
}

func exponentOf(amount consoleAmount) int {
	if amount.Credits != nil {
		return amount.Credits.Exponent
	}
	return 2
}

// minorToDecimal writes 19891 with exponent 2 as "198.91", exactly
func minorToDecimal(minor int64, exponent int) string {
	if exponent <= 0 {
		return fmt.Sprintf("%d", minor)
	}
	value := new(big.Rat).SetFrac(big.NewInt(minor), new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(exponent)), nil))
	return value.FloatString(exponent)
}
