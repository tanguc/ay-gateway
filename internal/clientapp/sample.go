// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package clientapp

import (
	"strings"
	"sync/atomic"
	"unicode"
	"unicode/utf8"

	"github.com/MoeForge/moego/regexp"
)

// Sample is what an unknown program shows of itself: names, and the opening of
// its system prompt without what can be private.
type Sample struct {
	Fingerprint string   `json:"-"`
	Product     string   `json:"user_agent_product,omitempty"`
	Headers     []string `json:"header_names"`
	Tools       []string `json:"tool_names"`
	Opening     string   `json:"system_prompt_opening,omitempty"`
}

const (
	sampleLen   = 300
	sampleTools = 60
)

var unknownHook atomic.Pointer[func(string, func() Sample)]

// OnUnknown sets who is told about an unknown program, with its fingerprint, for
// each request that has no session. nil turns it off. The hook runs on the path
// of a request and must not wait. The sample takes some work, and can only be
// made before the hook returns.
func OnUnknown(hook func(fingerprint string, sample func() Sample)) {
	if hook == nil {
		unknownHook.Store(nil)
		return
	}
	unknownHook.Store(&hook)
}

func (a App) tell(blocks, tools []string) {
	hook := unknownHook.Load()
	if hook == nil || a.Kind != Unknown {
		return
	}
	(*hook)(Fingerprint(a.ID), func() Sample { return a.sample(blocks, tools) })
}

func (a App) sample(blocks, tools []string) Sample {
	product, headers, _ := strings.Cut(a.base, "\n")
	s := Sample{Fingerprint: Fingerprint(a.ID), Product: product, Opening: strings.Clone(redact(strings.Join(blocks, "\n")))} // the text can be a part of the body
	if headers != "" {
		s.Headers = strings.Split(headers, ",")
	}
	for _, name := range tools {
		if len(name) <= 40 && toolName.MatchString(name) && len(s.Tools) < sampleTools {
			s.Tools = append(s.Tools, name)
		}
	}
	return s
}

const removed = "[...]"

var (
	toolName = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_.-]*$`)
	private  = regexp.MustCompile(strings.Join([]string{
		`(?i:(?:token|key|passw(?:or)?d|passphrase|pwd|secret|credentials?|auth|authorization)[\p{L}\p{N}_-]*["']?\s*[=:]\s*(?:(?:bearer|basic)\s+)?(?:"[^"]*"?|'[^']*'?|\S+))`,
		`(?i:\b(?:bearer|basic)\s+\S+)`,
		`[A-Za-z][A-Za-z0-9+.-]*://\S+`,             // addresses
		`\S+@\S+`,                                   // emails, user@host
		`(?:[A-Za-z]:\\|\\\\|~/|\.{0,2}/)\S*`,       // paths
		`[\p{L}\p{N}_-]+(?:[/\\][\p{L}\p{N}_.-]+)+`, // more of them
		// the beginnings of known keys
		`(?i:\b(?:sk|pk|rk|gsk|hf|r8|npm|whsec|gh[a-z]|github_pat|glpat|xox[a-z]|dop_v1|ya29)[_.-])\S+`, `\b(?:AKIA|ASIA|AIza|eyJ)\S+`,
		`[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+(?::[0-9]+)?`, // names of computers and files, tokens with dots
		`[\p{L}\p{N}_-]+:[0-9]{2,5}\b`,                      // a computer with a port
		`(?i:\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,})`,        // IPv6 and hardware addresses
		`[A-Za-z0-9_+=-]{24,}`,                              // keys and ids
		`[0-9a-fA-F]{4,}-[0-9a-fA-F-]{4,}`,
		`[+(]*[0-9](?:[ ().\x{a0}-]{0,3}[0-9]){4,}`, // numbers, also in groups
	}, "|"))
	word = regexp.MustCompile(`[\p{L}\p{N}_+=~-]{12,}`)
)

func redact(text string) string {
	text = private.ReplaceAllString(text, removed)
	text = word.ReplaceAllStringFunc(text, func(w string) string {
		if strings.ContainsFunc(w, unicode.IsLetter) && strings.ContainsFunc(w, unicode.IsNumber) {
			return removed
		}
		return w
	})
	text = strings.Join(strings.Fields(text), " ")
	if len(text) > sampleLen {
		text = text[:sampleLen]
		for !utf8.ValidString(text) {
			text = text[:len(text)-1]
		}
	}
	return text
}
