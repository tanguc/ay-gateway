// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package management

import (
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/MoeForge/moego/json"
	"github.com/MoeForge/moego/regexp"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/consumers"
	"github.com/tanguc/ay-gateway/internal/consumerusage"
)

const (
	// liveWriteTimeout ends the stream of a reader that takes nothing any more
	liveWriteTimeout = 30 * time.Second
	maxLiveRefs      = 200
)

var (
	liveSetName = regexp.MustCompile(`^[a-z0-9-]{1,40}$`)
	liveRef     = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

// GetUsageLive streams the usage of today and of the last minutes.
func (h *Handler) GetUsageLive(c *gin.Context) {
	ctx, key := c.Request.Context(), managementKeyFrom(c.Request)
	viewer := "management"
	if person, signedIn := personFrom(ctx); signedIn {
		viewer = "person " + person.ID
	}
	ServeUsageLive(c, UsageView{}, viewer, func() string {
		if _, signedIn := personFrom(ctx); signedIn {
			if personStill(ctx) != nil {
				return PersonChanged
			}
		} else if !h.IsManagementKey(key) {
			return "management_key_changed"
		}
		return ""
	})
}

// ServeUsageLive is GetUsageLive for a view. key is what the open streams are
// counted by, and check ends the stream with the reason it returns.
func ServeUsageLive(c *gin.Context, view UsageView, key string, check func() string) {
	zone, ok := usageZone(c, time.Now().Location())
	if !ok {
		return
	}
	q := consumerusage.LiveQuery{Zone: zone, Own: view.Own != "", Consumer: view.Own, Key: consumers.Sum(key), Manages: !view.Public, Alive: view.Alive, Check: check,
		Requests: c.Query("requests") == "1"}
	for _, raw := range c.QueryArray("set") {
		set, valid := liveSet(raw)
		if !valid || len(q.Sets) == consumerusage.MaxLiveSets || slices.ContainsFunc(q.Sets, func(s consumerusage.LiveSet) bool { return s.Name == set.Name }) {
			refuseUsage(c, "invalid_query", "set is a name of up to 40 of a-z, 0-9 and -, a colon and account refs with commas between them, 20 times at most and each name once")
			return
		}
		q.Sets = append(q.Sets, set)
	}
	stream, err := consumerusage.Default().OpenLive(c.Request.Context(), q)
	switch {
	case errors.Is(err, consumerusage.ErrTooManyStreams):
		c.Header("Retry-After", "10")
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "too_many_streams", "message": "too many live streams are open; close one, or try again later"})
		return
	case err != nil:
		c.Header("Retry-After", "5")
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "shutting_down", "message": "the gateway is stopping"})
		return
	}
	defer stream.Close()
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Accel-Buffering", "no") // a proxy must not collect events
	NoCompression(c)
	c.Status(http.StatusOK)
	sink := &liveSink{c: c, control: http.NewResponseController(c.Writer), view: view, zone: zone.String()}
	if zone == time.Now().Location() {
		sink.zone, _ = time.Now().Zone()
	}
	defer func() { _ = sink.control.SetWriteDeadline(time.Time{}) }()
	_ = stream.Run(c.Request.Context(), sink)
}

// NoCompression is for a stream that stays open: an encoder holds 1 to 2.6 MB for
// as long, and the events are small. Response compression leaves an answer alone
// that says how it is encoded.
func NoCompression(c *gin.Context) { c.Header("Content-Encoding", "identity") }

func liveSet(raw string) (consumerusage.LiveSet, bool) {
	name, list, ok := strings.Cut(raw, ":")
	set := consumerusage.LiveSet{Name: name}
	if !ok || !liveSetName.MatchString(name) {
		return set, false
	}
	for ref := range strings.SplitSeq(list, ",") {
		ref = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ref), "sha256:"))
		if ref == "" {
			continue // a set can be empty
		}
		if !liveRef.MatchString(ref) || len(set.Refs) == maxLiveRefs {
			return set, false
		}
		set.Refs = append(set.Refs, ref)
	}
	return set, true
}

type liveSink struct {
	c       *gin.Context
	control *http.ResponseController
	view    UsageView
	zone    string
}

type liveEvent struct {
	At       string                         `json:"at"`
	Day      string                         `json:"day"`
	Timezone string                         `json:"timezone"`
	Full     bool                           `json:"full"`
	Access   string                         `json:"access"`
	Totals   consumerusage.LiveTotals       `json:"totals"`
	Sets     *[]consumerusage.LiveSetTotals `json:"sets,omitempty"`
	Accounts *[]consumerusage.LiveAccount   `json:"accounts,omitempty"`
	// Consumers are for whoever may group the stats by consumer. The stream of
	// a key that sees its own usage only has that one
	Consumers *[]consumerusage.LiveConsumer `json:"consumers,omitempty"`
}

func (s *liveSink) Usage(e *consumerusage.LiveEvent) error {
	out := liveEvent{At: e.At.Format("2006-01-02T15:04:05.000Z07:00"), Day: e.Day, Timezone: s.zone, Full: e.Full, Access: s.view.access(), Totals: e.Totals}
	for i := range e.Accounts {
		a := &e.Accounts[i]
		s.view.account(&a.Account, &a.AccountRef, &a.AccountName, &a.UpstreamHost, a.Provider)
	}
	// a full event has every list, also an empty one
	if e.Full || len(e.Sets) > 0 {
		sets := append([]consumerusage.LiveSetTotals{}, e.Sets...)
		out.Sets = &sets
	}
	if e.Full || len(e.Accounts) > 0 {
		accounts := append([]consumerusage.LiveAccount{}, e.Accounts...)
		out.Accounts = &accounts
	}
	if e.Full || len(e.Consumers) > 0 {
		consumers := append([]consumerusage.LiveConsumer{}, e.Consumers...)
		out.Consumers = &consumers
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return err
	}
	return s.write("event: usage\ndata: " + string(raw) + "\n\n")
}

type requestsEvent struct {
	At       string                      `json:"at"`
	Full     bool                        `json:"full,omitempty"`
	Seconds  int                         `json:"seconds,omitempty"`
	Requests []consumerusage.LiveRequest `json:"requests"`
}

func (s *liveSink) Requests(e *consumerusage.LiveRequests) error {
	out := requestsEvent{At: e.At.Format("2006-01-02T15:04:05.000Z07:00"), Full: e.Full, Requests: e.Requests}
	if e.Full {
		out.Seconds = consumerusage.RecentSeconds
	}
	for i := range e.Requests {
		one := &e.Requests[i]
		if one.Account == "" {
			continue // none is chosen yet
		}
		var host string
		s.view.account(&one.Account, &one.AccountRef, &one.AccountName, &host, one.Provider)
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return err
	}
	return s.write("event: requests\ndata: " + string(raw) + "\n\n")
}

func (s *liveSink) KeepAlive() error { return s.write(": alive\n\n") }

func (s *liveSink) End(reason string) error {
	raw, err := json.Marshal(gin.H{"reason": reason})
	if err != nil {
		return err
	}
	return s.write("event: end\ndata: " + string(raw) + "\n\n")
}

func (s *liveSink) write(text string) error {
	_ = s.control.SetWriteDeadline(time.Now().Add(liveWriteTimeout))
	if _, err := s.c.Writer.WriteString(text); err != nil {
		return err
	}
	s.c.Writer.Flush()
	return s.c.Request.Context().Err()
}
