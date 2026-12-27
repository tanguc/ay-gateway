// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
)

// An account rests for a minute after a failure that says nothing about the
// account, such as a 502, so that others answer meanwhile. When there are no
// others the rest protects nobody, and the account is asked again sooner: at
// once after the first failure, then after a wait that grows.
const (
	soleRetryStep = 2 * time.Second
	soleRetryMax  = 30 * time.Second
)

// transientRest is the rest of an account, or of one of its models, after such
// failures.
type transientRest struct {
	// until is the NextRetryAfter it belongs to. A block with another one has
	// another reason, and is left alone
	until time.Time
	// tryAt is from when the account is asked when nobody else can answer
	tryAt    time.Time
	failures int
}

// isTransientFailure reports the failures whose rest gives way when nobody else
// can answer. Resets and other transport errors rest no account to begin with.
func isTransientFailure(err *Error) bool {
	if err == nil || isForceCooldownError(err) || isTOSViolationResultError(err) || isModelSupportResultError(err) ||
		isCloudflareChallengeResultError(err) || isInvalidGrantResultError(err) || isCreditBalanceTooLowResultError(err) {
		return false
	}
	switch statusCodeFromResult(err) {
	case 408, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526:
		return true
	}
	return false
}

// after returns the rest once a failure is noted. until is the block that came
// out of it, before the one there was, and seen the watermark of the failures
// before this one.
func (r transientRest) after(result Result, before, until time.Time, seen uint64, now time.Time) transientRest {
	// a number the operator set is a rest for everybody
	if !until.After(now) || result.CredentialScope || transientErrorCooldownSeconds.Load() != 0 || !isTransientFailure(result.Error) {
		return transientRest{}
	}
	open := before.After(now)
	if open && !before.Equal(r.until) {
		return transientRest{}
	}
	if !open {
		r = transientRest{}
	}
	r.until = until
	if result.RetryAfter != nil && *result.RetryAfter > 0 {
		if asked := now.Add(*result.RetryAfter); asked.After(r.tryAt) {
			r.tryAt = asked
		}
		return r
	}
	// requests that were under way together count once
	if open && (now.Before(r.tryAt) || result.ExecutionSeq > 0 && result.ExecutionSeq <= seen) {
		return r
	}
	r.failures++
	r.tryAt = now.Add(soleRetryWait(r.failures))
	return r
}

// merge joins the rests of two states of one model, whose blocks end at next and
// otherNext. Another reason on either side wins.
func (r transientRest) merge(other transientRest, next, otherNext time.Time) transientRest {
	if !next.IsZero() && !next.Equal(r.until) || !otherNext.IsZero() && !otherNext.Equal(other.until) {
		return transientRest{}
	}
	if other.until.After(r.until) {
		r, other = other, r
	}
	if other.tryAt.After(r.tryAt) {
		r.tryAt = other.tryAt
	}
	r.failures = max(r.failures, other.failures)
	return r
}

func soleRetryWait(failures int) time.Duration {
	if failures < 2 {
		return 0
	}
	wait := soleRetryStep
	for range failures - 2 {
		if wait *= 2; wait >= soleRetryMax {
			return soleRetryMax
		}
	}
	return wait
}

// governs reports whether the rest is all that a block has.
func (r transientRest) governs(quota QuotaState, next, force, now time.Time) bool {
	return next.After(now) && next.Equal(r.until) && !force.After(now) &&
		!quota.NextRecoverAt.After(now) && (!quota.Exceeded || !quota.NextRecoverAt.IsZero())
}

// restOf returns the rest that keeps an account from a model, false when
// something else does.
func restOf(auth *Auth, model string, now time.Time) (transientRest, bool) {
	if auth == nil || auth.Disabled || auth.Status == StatusDisabled || auth.credentialRetryAfter.After(now) || effectiveAuthForceUntil(auth).After(now) ||
		auth.Quota.Exceeded && auth.Quota.Reason == "credential_quota" && auth.Quota.NextRecoverAt.After(now) {
		return transientRest{}, false
	}
	if len(auth.ModelStates) == 0 || model == "" && auth.NextRetryAfter.Equal(auth.rest.until) {
		return auth.rest, auth.rest.governs(auth.Quota, auth.NextRetryAfter, time.Time{}, now)
	}
	var rest transientRest
	found, key := false, canonicalModelLookupKey(model)
	for name, state := range auth.ModelStates {
		if state == nil || model != "" && modelStateLookupKey(auth, name) != key {
			continue
		}
		if blocked, _, _ := availabilityBlock(state.Unavailable, state.Quota.Exceeded, state.NextRetryAfter, state.Quota.NextRecoverAt, now); !blocked && state.Status != StatusDisabled {
			continue
		}
		rests := state.Status != StatusDisabled && state.rest.governs(state.Quota, state.NextRetryAfter, effectiveModelForceUntil(state), now)
		switch {
		case model == "":
			// any model will do, so the first that can be asked counts
			if rests && (!found || state.rest.tryAt.Before(rest.tryAt)) {
				rest, found = state.rest, true
			}
		case !rests:
			return transientRest{}, false
		case !found || state.rest.tryAt.After(rest.tryAt):
			rest, found = state.rest, true
		}
	}
	return rest, found
}

type askRestingKey struct{}

// askResting lets the accounts that only rest after a transient failure take
// part. It is for a request nobody else can answer.
func askResting(ctx context.Context) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, askRestingKey{}, true)
}

func asksResting(ctx context.Context) bool {
	return ctx != nil && ctx.Value(askRestingKey{}) != nil
}

type askedAccountsKey struct{}

// withAskedAccounts remembers who a request has asked over all its rounds. An
// account that failed it is not asked again for resting alone.
func withAskedAccounts(ctx context.Context) context.Context {
	return context.WithValue(ctx, askedAccountsKey{}, map[string]struct{}{})
}

func askedAccounts(ctx context.Context) map[string]struct{} {
	if ctx == nil {
		return nil
	}
	asked, _ := ctx.Value(askedAccountsKey{}).(map[string]struct{})
	return asked
}

func noteAsked(ctx context.Context, id string) {
	if asked := askedAccounts(ctx); asked != nil {
		asked[id] = struct{}{}
	}
}

// isAuthBlockedForModelForRequest reports whether an account can't take a model
// now, why, and until when.
func isAuthBlockedForModelForRequest(ctx context.Context, auth *Auth, model string, now time.Time, clientHeaders ...http.Header) (bool, blockReason, time.Time) {
	blocked, reason, next := authBlock(ctx, auth, model, now, clientHeaders...)
	// without a time it is a sign-in or the like
	if !blocked || next.IsZero() || !asksResting(ctx) {
		return blocked, reason, next
	}
	rest, ok := restOf(auth, model, now)
	switch {
	case !ok:
		return blocked, reason, next
	case rest.tryAt.After(now):
		return true, blockReasonOther, rest.tryAt
	}
	return false, blockReasonNone, time.Time{}
}

// mayAskResting reports whether to look again among the accounts that rest,
// after a pick found nobody.
func (m *Manager) mayAskResting(ctx context.Context, tried map[string]struct{}, err error) bool {
	if err == nil || asksResting(ctx) || m.HomeEnabled() || isSchedulerRejectError(err) || ctx != nil && ctx.Err() != nil {
		return false
	}
	var authErr *Error
	if !isAuthUnavailableError(err) && (!errors.As(err, &authErr) || authErr == nil || authErr.Code != "auth_not_found" && authErr.Code != "session_auth_retry") {
		return false
	}
	now := time.Now()
	tried = mergeTriedAuthIDs(tried, askedAccounts(ctx))
	m.mu.RLock()
	defer m.mu.RUnlock()
	for id, auth := range m.auths {
		if _, used := tried[id]; used || auth == nil {
			continue
		}
		if auth.rest.until.After(now) {
			return true
		}
		for _, state := range auth.ModelStates {
			if state != nil && state.rest.until.After(now) {
				return true
			}
		}
	}
	return false
}

// restingError is what a request gets that found nobody twice. The second look
// knows from when a resting account can be asked.
func restingError(ctx context.Context, first, second error) error {
	if isAuthUnavailableError(second) && !isSchedulerRejectError(second) || ctx != nil && ctx.Err() != nil {
		return second
	}
	return first
}

// waitForAsked shortens the wait an error tells the client to when an account this
// request has asked is ready for the next one before that.
func (m *Manager) waitForAsked(ctx context.Context, model string, err error) error {
	var unavailable *authUnavailableError
	if !errors.As(err, &unavailable) || unavailable == nil {
		return err
	}
	now := time.Now()
	wait := unavailable.retryAfter
	m.mu.RLock()
	for id := range askedAccounts(ctx) {
		if auth := m.auths[id]; auth != nil {
			if rest, ok := restOf(auth, m.selectionModelForAuth(auth, model), now); ok {
				wait = min(wait, rest.tryAt.Sub(now))
			}
		}
	}
	m.mu.RUnlock()
	switch {
	case wait == unavailable.retryAfter:
		return err
	case wait > 0:
		return newAuthUnavailableErrorWithCause(now.Add(wait), now, unavailable.cause)
	}
	base := *unavailable.base
	if unavailable.cause == nil {
		return &base
	}
	return WithCause(&base, unavailable.cause)
}

// firstToEnd leaves the account whose rest ends first of those a second look
// found. A session that may not move picks its own.
func (m *Manager) firstToEnd(ctx context.Context, selector Selector, auths []*Auth, model string, headers http.Header, trace *pickTrace) []*Auth {
	if !asksResting(ctx) || len(auths) < 2 {
		return auths
	}
	if affinity, ok := selector.(*SessionAffinitySelector); ok && affinity != nil && affinity.rebindOnNever {
		return auths
	}
	now := time.Now()
	var first *Auth
	var ends time.Time
	for _, auth := range auths {
		check := m.selectionModelForAuth(auth, model)
		if blocked, _, _ := authBlock(ctx, auth, check, now, headers); !blocked {
			return []*Auth{auth} // it came back between the two looks
		}
		rest, _ := restOf(auth, check, now)
		trace.out(auth, OutResting, rest.until)
		if first == nil || rest.until.Before(ends) || rest.until.Equal(ends) && strings.Compare(auth.ID, first.ID) < 0 {
			first, ends = auth, rest.until
		}
	}
	if trace != nil {
		delete(trace.outs, first.ID)
	}
	return []*Auth{first}
}

// restingPools helps with accounts that have several models behind one name. The
// pick can't tell that all of them rest, so a request passes such an account
// over and comes back to it when nobody else is left.
type restingPools struct {
	ids   []string
	ask   bool
	tryAt time.Time
}

func (p *restingPools) passOver(ctx context.Context, m *Manager, auth *Auth, model string) {
	if _, asked := askedAccounts(ctx)[auth.ID]; asked {
		return
	}
	now, found := time.Now(), false
	models, pooled, _, _ := m.executionModelCandidatesRotating(auth, model, false)
	for _, upstream := range models {
		rest, ok := restOf(auth, m.stateModelForExecution(auth, model, upstream, pooled), now)
		if !ok {
			continue
		}
		if found = true; p.tryAt.IsZero() || rest.tryAt.Before(p.tryAt) {
			p.tryAt = rest.tryAt
		}
	}
	if found && !p.ask {
		p.ids = append(p.ids, auth.ID)
	}
}

// again reports whether to pick once more, now with the accounts passed over.
// The second time err gets from when one of them can be asked.
func (p *restingPools) again(tried map[string]struct{}, err *error) bool {
	if len(p.ids) == 0 || !isAuthNotFoundError(*err) && !isAuthUnavailableError(*err) || isSchedulerRejectError(*err) {
		return false
	}
	if p.ask {
		if isAuthNotFoundError(*err) {
			*err = newAuthUnavailableError(p.tryAt, time.Now())
		}
		return false
	}
	p.ask = true
	for _, id := range p.ids {
		delete(tried, id)
	}
	return true
}

func (p *restingPools) context(ctx context.Context, auth *Auth) context.Context {
	if p.ask || auth.asksResting {
		return askResting(ctx)
	}
	return ctx
}
