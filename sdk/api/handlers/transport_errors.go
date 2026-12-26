package handlers

import (
	"crypto/tls"
	"crypto/x509"
	"net"
	"net/url"
	"os"
	"strings"

	"github.com/MoeForge/moego/regexp"
	log "github.com/sirupsen/logrus"
)

// How net/http starts the error of a request that got no answer: the method
// and the whole address, with its path, login and query.
var sentTo = regexp.MustCompile(`\b[A-Za-z]+ \\?"([a-zA-Z][a-zA-Z0-9+.-]*://[^"\\\s]*)\\?": `)

// The same addresses in an error that reached the gateway as a text, where
// its type can no longer say which part is one: "dial tcp 192.0.2.7:443: "
// and "lookup api.acme.test on 192.0.2.53:53: ".
var (
	connectedTo = regexp.MustCompile(`\b(dial|read|write|close|proxyconnect|socks connect) ((?:tcp|udp|ip|unix)[a-z0-9]*) \S+: `)
	lookedUp    = regexp.MustCompile(`\blookup \S+(?: on \S+)?: `)
	validFor    = regexp.MustCompile(`certificate is (?:valid for|not valid for any names)[^"\\]*`)
)

const wrongName = "certificate is not valid for the name of the provider"

// plainTransportError is an error for the client: what went wrong without
// where the request went. The whole error stays reachable for errors.As.
type plainTransportError struct {
	text string
	err  error
}

func (e plainTransportError) Error() string { return e.text }
func (e plainTransportError) Unwrap() error { return e.err }

// withoutAddress leaves the address of the provider out of an error that goes
// to a client. A client is not told where its request went: not the address
// of the provider, which for a bought key can hold a login or a key in its
// query, and not the host, port or name server the connection used. The
// gateway's log gets the whole error, with login and query blanked.
func withoutAddress(err error) error {
	if err == nil {
		return nil
	}
	plain := ClientErrorText(err)
	if plain == err.Error() {
		return err
	}
	return plainTransportError{text: plain, err: err}
}

// ClientErrorText is the text of an error as a client may read it: the reason
// a request to a provider failed, without any address of the connection. What
// it leaves out goes to the log.
func ClientErrorText(err error) string {
	if err == nil {
		return ""
	}
	text := err.Error()
	plain := PlainErrorText(reason(err))
	if plain != text {
		log.Warnf("request to a provider failed: %s", sentTo.ReplaceAllStringFunc(text, func(found string) string {
			m := sentTo.FindStringSubmatch(found)
			return strings.Replace(found, m[1], addressForLog(m[1]), 1)
		}))
	}
	return plain
}

// PlainErrorText does the same for an error that is only a text by now, like
// the last failure kept with an account. It writes nothing to the log: such a
// text is read again and again.
func PlainErrorText(text string) string {
	plain := sentTo.ReplaceAllString(text, "")
	plain = connectedTo.ReplaceAllString(plain, "$1 $2: ")
	plain = lookedUp.ReplaceAllString(plain, "lookup: ")
	return validFor.ReplaceAllString(plain, wrongName)
}

// reason goes by the type of an error, which knows its addresses apart from
// the rest. An error of another type keeps its own words around what it
// wraps.
func reason(err error) string {
	switch e := err.(type) {
	case plainTransportError:
		return e.text
	case *url.Error:
		if e.Err == nil {
			return "request failed"
		}
		return reason(e.Err)
	case *net.OpError:
		text := e.Op
		if e.Net != "" {
			text += " " + e.Net
		}
		if e.Err == nil {
			return text
		}
		return text + ": " + reason(e.Err)
	case *net.DNSError:
		switch {
		case e.IsNotFound:
			return "lookup: no such host"
		case e.IsTimeout:
			return "lookup: i/o timeout"
		}
		return "lookup: name server failed"
	case *net.AddrError:
		return e.Err
	case *net.ParseError, net.InvalidAddrError:
		return "invalid address"
	case *os.SyscallError:
		if e.Err == nil {
			return e.Syscall
		}
		return e.Syscall + ": " + e.Err.Error()
	case x509.HostnameError, *x509.HostnameError:
		return "x509: " + wrongName
	case x509.CertificateInvalidError:
		// the detail of a name that is not permitted names it
		if e.Reason == x509.CANotAuthorizedForThisName || e.Reason == x509.NameConstraintsWithoutSANs || e.Reason == x509.NameMismatch {
			return "x509: " + wrongName
		}
	case *tls.CertificateVerificationError:
		if e.Err != nil {
			return "tls: failed to verify certificate: " + reason(e.Err)
		}
	}
	text := err.Error()
	for _, inner := range wrapped(err) {
		if inner == nil {
			continue
		}
		if whole := inner.Error(); whole != "" {
			text = strings.Replace(text, whole, reason(inner), 1)
		}
	}
	return text
}

func wrapped(err error) []error {
	switch e := err.(type) {
	case interface{ Unwrap() error }:
		return []error{e.Unwrap()}
	case interface{ Unwrap() []error }:
		return e.Unwrap()
	}
	return nil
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
