package handlers

import (
	"net/url"
	"strings"

	"github.com/MoeForge/moego/regexp"
	log "github.com/sirupsen/logrus"
)

// How net/http starts the error of a request that got no answer: the method
// and the whole address, with its path, login and query.
var sentTo = regexp.MustCompile(`\b[A-Z][A-Za-z]* \\?"([a-zA-Z][a-zA-Z0-9+.-]*://[^"\\\s]*)\\?": `)

// plainTransportError is an error for the client: what went wrong without
// where the request went. The whole error stays reachable for errors.As.
type plainTransportError struct {
	text string
	err  error
}

func (e plainTransportError) Error() string { return e.text }
func (e plainTransportError) Unwrap() error { return e.err }

// withoutAddress leaves the address of the provider out of an error that goes
// to a client. A client is not told where its request went, and the address
// of a bought key can hold a login or a key in its query. The gateway's log
// gets the whole error, with those two blanked.
func withoutAddress(err error) error {
	if err == nil {
		return nil
	}
	text := err.Error()
	plain := sentTo.ReplaceAllString(text, "")
	if plain == text {
		return err
	}
	log.Warnf("request to a provider failed: %s", sentTo.ReplaceAllStringFunc(text, func(found string) string {
		m := sentTo.FindStringSubmatch(found)
		return strings.Replace(found, m[1], addressForLog(m[1]), 1)
	}))
	return plainTransportError{text: plain, err: err}
}

// addressForLog keeps host and path of an address and blanks its login and
// the values of its query.
func addressForLog(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "[hidden]"
	}
	if u.User != nil {
		u.User = url.User("hidden")
	}
	if u.RawQuery != "" {
		query := u.Query()
		for name := range query {
			query[name] = []string{"hidden"}
		}
		u.RawQuery = query.Encode()
	}
	u.Fragment = ""
	return u.String()
}
