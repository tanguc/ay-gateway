// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package consumerusage

import (
	"strings"

	"github.com/tanguc/ay-gateway/internal/usageprices"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
)

// tokensOf is what live counting and an import make of a split answer: input
// without cache, and output with reasoning.
func tokensOf(b coreusage.TokenBreakdown) usageprices.Tokens {
	return usageprices.Tokens{Input: b.Input.UncachedTokens, Output: b.Output.TotalTokens, CacheRead: b.Input.CacheReadTokens,
		CacheWrite: b.Input.CacheWriteTokens, Other: b.UnclassifiedTokens}
}

// TokensIn are the tokens of a usage record as they are counted and priced.
func TokensIn(record coreusage.Record) usageprices.Tokens {
	detail := coreusage.EnsureTokenBreakdownForProvider(record.Detail, record.Provider, record.ExecutorType)
	use := tokensOf(detail.TokenBreakdown)
	use.CacheWrite1h, use.CacheWrite12h = longWrites(detail)
	return use
}

// raw takes the numbers of a record as if its input was without cache, which is
// how 0.9.0 imported them all.
func (rec *ImportRecord) raw() usageprices.Tokens {
	t := &rec.Tokens
	return usageprices.Tokens{Input: t.Input, Output: t.Output, CacheRead: t.CacheRead, CacheWrite: t.CacheWrite, CacheWrite1h: t.CacheWrite1h}
}

// tokens splits a record like live counting splits the answer it is from.
// Logbook has the numbers as the provider gave them. Only Claude has the cache
// apart from the input, and only Gemini's kind the reasoning apart from the output.
func (rec *ImportRecord) tokens() usageprices.Tokens {
	t := &rec.Tokens
	var b coreusage.TokenBreakdown
	switch rec.style() {
	case claudeStyle:
		b = coreusage.NewIndependentTokenBreakdown(t.Input, t.CacheRead, t.CacheWrite, max(0, t.Output-t.Reasoning), t.Reasoning,
			t.Input+t.CacheRead+t.CacheWrite+t.Output)
	case geminiStyle:
		b = coreusage.NewSeparateReasoningTokenBreakdown(t.Input, t.CacheRead, t.CacheWrite, t.Output, t.Reasoning, 0)
	default:
		b = coreusage.NewSubsetTokenBreakdown(t.Input, t.CacheRead, t.CacheWrite, t.Output, t.Reasoning, 0)
	}
	use := tokensOf(b)
	use.CacheWrite1h = t.CacheWrite1h
	return use
}

type style int

const (
	openAIStyle style = iota
	claudeStyle
	geminiStyle
)

// style is how the provider of a record counts. The names are those of the
// executors.
func (rec *ImportRecord) style() style {
	provider := strings.ToLower(strings.TrimSpace(rec.Provider))
	switch provider {
	case "claude":
		return claudeStyle
	case "gemini", "gemini-interactions", "vertex", "aistudio", "antigravity", "devin":
		return geminiStyle
	case "codex", "xai", "kimi", "meta", "openai-compatibility":
		return openAIStyle
	}
	if strings.HasPrefix(provider, "openai-compatible-") {
		return openAIStyle
	}
	// Copilot and plugins answer in more than one way. More cache than input is
	// only possible in Claude's
	if rec.Tokens.CacheRead+rec.Tokens.CacheWrite > rec.Tokens.Input || strings.Contains(strings.ToLower(rec.Model), "claude") {
		return claudeStyle
	}
	return openAIStyle
}
