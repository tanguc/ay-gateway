// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminask

import (
	"strconv"
	"strings"
	"sync"
	"unicode"

	"github.com/MoeForge/moego/regexp"
)

// mails keeps email addresses away from the model. The ids and login files of
// accounts carry them, and the tools take those, so an address can't be left
// out: the model gets a stand-in for each, and what it writes back, in its text
// and in the arguments of a tool, gets the address again before the person or
// the back office reads it.
type mails struct {
	mu     sync.Mutex
	hidden map[string]string // address to stand-in
	shown  map[string]string
}

const (
	maxMails = 5000 // of a conversation
	// noMail stands for an address beyond that. It can't be turned back
	noMail = "[address]"

	standInHead, standInTail = "mail-", "@hidden"
)

var (
	// letters of every script on both sides, the @ as it is, wide (U+FF20) or
	// written %40 as in an address of a request, and hosts without a dot: a
	// line of a log has root@intranet too
	mailShape    = regexp.MustCompile(`[\p{L}\p{M}\p{N}._%+\-']+(?:@|\x{FF20}|%40)[\p{L}\p{M}\p{N}\-]+(?:\.[\p{L}\p{M}\p{N}\-]+)*`)
	standInShape = regexp.MustCompile(`mail-[0-9]+@hidden`)
	mailAt       = regexp.MustCompile(`@|\x{FF20}|%40`)
	// a text that comes in can have something in it that looks like a stand-in.
	// It is hidden like an address, or it would come back as the address of
	// another stand-in
	hiddenShape = regexp.MustCompile(standInShape.String() + "|" + mailShape.String())
)

// hide is the last step of every text for the model.
func (m *mails) hide(text string) string {
	if !strings.Contains(text, "@") && !strings.Contains(text, "\uff20") && !strings.Contains(text, "%40") {
		return text
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return hiddenShape.ReplaceAllStringFunc(text, func(found string) string {
		// a quote before a name is not a part of it
		name := strings.TrimLeft(found, "'")
		before := found[:len(found)-len(name)]
		if noHost(name) {
			return found
		}
		found = name
		// the name of a login file is the address and .json
		address, end := strings.CutSuffix(found, ".json")
		rest := ""
		if end {
			rest = ".json"
		}
		// by its exact spelling: the id of an account has the address in it, and
		// a tool needs it back as it was
		key := address
		if m.hidden[key] == "" {
			if len(m.hidden) >= maxMails {
				return before + noMail + rest
			}
			if m.hidden == nil {
				m.hidden, m.shown = map[string]string{}, map[string]string{}
			}
			standIn := standInHead + strconv.Itoa(len(m.hidden)+1) + standInTail
			m.hidden[key], m.shown[standIn] = standIn, address
		}
		return before + m.hidden[key] + rest
	})
}

// noHost says whether what follows the @ is a number alone, as in the name of
// a model with its date (acme-large@20260101). That is no address.
func noHost(found string) bool {
	at := mailAt.FindAllStringIndex(found, -1)
	return len(at) == 0 || !strings.ContainsFunc(found[at[len(at)-1][1]:], unicode.IsLetter)
}

// show puts the addresses back into what the model wrote.
func (m *mails) show(text string) string {
	if !strings.Contains(text, standInTail) {
		return text
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return standInShape.ReplaceAllStringFunc(text, func(found string) string {
		if address := m.shown[found]; address != "" {
			return address
		}
		return found
	})
}

// shower puts the addresses back into a text that comes in pieces.
type shower struct {
	mails *mails
	held  string
}

// add returns what can be shown of the text so far.
func (s *shower) add(more string) string {
	s.held += more
	for i := max(0, len(s.held)-40); i < len(s.held); i++ {
		if s.held[i] == standInHead[0] && beginsStandIn(s.held[i:]) {
			out := s.mails.show(s.held[:i])
			s.held = s.held[i:]
			return out
		}
	}
	return s.rest()
}

func (s *shower) rest() string {
	out := s.mails.show(s.held)
	s.held = ""
	return out
}

// beginsStandIn says whether more text could make a stand-in of this one.
func beginsStandIn(text string) bool {
	if len(text) <= len(standInHead) {
		return strings.HasPrefix(standInHead, text)
	}
	number, found := strings.CutPrefix(text, standInHead)
	if !found {
		return false
	}
	end := strings.TrimLeft(number, "0123456789")
	return end != number && len(end) < len(standInTail) && strings.HasPrefix(standInTail, end)
}
