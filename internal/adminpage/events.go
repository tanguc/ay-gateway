// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpage

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/MoeForge/moego/json"
	"github.com/gin-gonic/gin"
	"github.com/tanguc/ay-gateway/internal/adminpeople"
	"github.com/tanguc/ay-gateway/internal/api/handlers/management"
)

// An open page shows what the gateway knew a second ago at most. It learns here
// which part changed and reads that part again with the route it has for it, so
// rights, hidden names and the form of an answer stay in one place. A change has
// no history: a page compares the marks it has with those of now, also after a
// break, and a slow reader gets the newest. GET /changes has the same marks for a
// page whose stream does not get through.

const (
	// eventsLook is how often a stream looks for a change
	eventsLook = 250 * time.Millisecond
	// eventsBeat is the longest time without a byte, so that a page knows soon
	// that the line is dead
	eventsBeat         = time.Second
	eventsWriteTimeout = 30 * time.Second
	// marksAge lets streams that look at the same time share a look
	marksAge = 200 * time.Millisecond

	maxEventStreams       = 200
	maxEventStreamsPerOne = 20
)

var see = adminpeople.See

// eventParts says who learns that a part changed: whoever may read one of the routes
// that have it. nil is for everybody. Somebody without the right to see people
// has an own page, see ownMark.
var eventParts = map[string][]need{
	"accounts": {{adminpeople.Accounts, see}, {adminpeople.Routing, see}},
	"limits":   {{adminpeople.Accounts, see}, {adminpeople.Usage, see}, {adminpeople.Routing, see}},
	"seen":     {{adminpeople.Accounts, see}},
	"config":   nil,
	"usage":    {{adminpeople.Usage, see}, {adminpeople.Keys, see}},
	"people":   {{adminpeople.People, see}, {adminpeople.Keys, see}},
	"history":  {{adminpeople.History, see}},
	"logs":     {{adminpeople.Logs, see}},
	"messages": {{adminpeople.Logs, see}},
	"models":   {{adminpeople.Accounts, see}},
	"prices":   {{adminpeople.Usage, see}},
}

type events struct {
	look func() map[string]uint64
	// start makes the marks of a gateway that started again others than before
	start string

	mu     sync.Mutex
	marks  map[string]string
	at     time.Time
	open   int
	perOne map[string]int
	// asked is when a page without a stream came for the marks
	asked time.Time

	over    chan struct{}
	endOnce sync.Once
}

func newEvents(look func() map[string]uint64) *events {
	return &events{look: look, start: rand.Text()[:6], perOne: map[string]int{}, over: make(chan struct{})}
}

// now returns the marks. Nobody changes the map.
func (e *events) now() map[string]string {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.marks != nil && time.Since(e.at) < marksAge {
		return e.marks
	}
	e.at = time.Now() // before the look: a change during it is for the next one
	next := map[string]string{}
	for part, mark := range e.look() {
		next[part] = e.start + strconv.FormatUint(mark, 36)
	}
	e.marks = next
	return next
}

func (e *events) enter(viewer string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	select {
	case <-e.over:
		return false
	default:
	}
	if e.open >= maxEventStreams || e.perOne[viewer] >= maxEventStreamsPerOne {
		return false
	}
	e.open++
	e.perOne[viewer]++
	return true
}

func (e *events) leave(viewer string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.open--
	if e.perOne[viewer]--; e.perOne[viewer] == 0 {
		delete(e.perOne, viewer)
	}
}

// Open says whether a page is open and looked at: a hidden one has no stream.
func (p *Page) Open() bool {
	if p == nil {
		return false
	}
	p.events.mu.Lock()
	defer p.events.mu.Unlock()
	return p.events.open > 0 || time.Since(p.events.asked) < 5*time.Second
}

// EndEvents ends every stream, and gives them a moment to say so.
func (p *Page) EndEvents(wait time.Duration) {
	p.events.endOnce.Do(func() { close(p.events.over) })
	const step = 5 * time.Millisecond
	for ; wait > 0; wait -= step {
		p.events.mu.Lock()
		open := p.events.open
		p.events.mu.Unlock()
		if open == 0 {
			return
		}
		time.Sleep(step)
	}
}

func (p *Page) registerEvents(api *gin.RouterGroup) {
	api.GET("/events", p.signedIn(p.streamEvents))
	api.GET("/changes", p.signedIn(func(c *gin.Context, s session) {
		p.events.mu.Lock()
		p.events.asked = time.Now()
		p.events.mu.Unlock()
		c.JSON(http.StatusOK, gin.H{"parts": p.marksFor(s)})
	}))
}

// marksFor leaves out the parts a role does not see.
func (p *Page) marksFor(s session) map[string]string {
	out := maps.Clone(p.events.now())
	for part := range out {
		needs, known := eventParts[part]
		if !known || needs != nil && !slices.ContainsFunc(needs, func(n need) bool { return s.may(n.area, n.act) }) {
			delete(out, part)
		}
	}
	if s.who != nil {
		out["me"] = p.ownMark(s)
	}
	return out
}

// ownMark is for the page about oneself, which everybody has. It tells nothing
// about others.
func (p *Page) ownMark(s session) string {
	person, mark := s.who.Person, sha256.New()
	_, _ = fmt.Fprint(mark, person, s.who.Role, s.who.Access)
	_, sessions, _ := p.opts.People.People()
	for _, one := range sessions {
		if one.Person == person.ID {
			_, _ = fmt.Fprint(mark, one.ID, one.LastSeen.Unix()/30)
		}
	}
	for _, one := range p.opts.People.ComputersOf(person.ID) {
		_, _ = fmt.Fprint(mark, one.ID, one.Name, one.LastSeen.Unix()/30, one.Has)
	}
	return hex.EncodeToString(mark.Sum(nil)[:8])
}

// streamEvents tells the page what changed until it goes. Like liveUsage it does
// not keep the session alive, and ends with it.
func (p *Page) streamEvents(c *gin.Context, s session) {
	cookie, token := cookieOf(c), c.GetHeader(tokenHeader)
	viewer := "page " + cookie
	still := func() (session, bool) {
		_, mark := p.opts.Gateway.AdminAccess()
		return p.sessions.look(cookie, token, mark)
	}
	if s.who != nil {
		viewer = "person " + s.who.Person.ID
		still = func() (session, bool) {
			who, ok := p.opts.People.Look(s.who.Session.ID)
			return session{who: &who}, ok
		}
	}
	if !p.events.enter(viewer) {
		c.Header("Retry-After", "10")
		refuse(c, http.StatusTooManyRequests, "too_many_streams", "Too many pages are open.")
		return
	}
	defer p.events.leave(viewer)
	c.Header("Content-Type", "text/event-stream")
	c.Header("X-Accel-Buffering", "no")
	management.NoCompression(c)
	c.Status(http.StatusOK)
	control := http.NewResponseController(c.Writer)
	defer func() { _ = control.SetWriteDeadline(time.Time{}) }()
	wrote := time.Time{}
	write := func(text string) bool {
		wrote = time.Now()
		_ = control.SetWriteDeadline(wrote.Add(eventsWriteTimeout))
		if _, err := c.Writer.WriteString(text); err != nil {
			return false
		}
		c.Writer.Flush()
		return c.Request.Context().Err() == nil
	}
	tick := time.NewTicker(eventsLook)
	defer tick.Stop()
	sent := map[string]string{}
	for {
		// with the rights of now: what a role sees can change while the page is open
		now, signedIn := still()
		if !signedIn {
			write("event: end\ndata: {\"reason\":\"signed_out\"}\n\n")
			return
		}
		news := p.marksFor(now)
		first := len(sent) == 0
		maps.DeleteFunc(news, func(part, mark string) bool { return sent[part] == mark })
		switch {
		case len(news) > 0 || first:
			maps.Copy(sent, news)
			raw, err := json.Marshal(news)
			if err != nil || !write("event: changes\ndata: "+string(raw)+"\n\n") {
				return
			}
		case time.Since(wrote) >= eventsBeat-eventsLook/2:
			if !write(":\n\n") {
				return
			}
		}
		select {
		case <-c.Request.Context().Done():
			return
		case <-p.events.over:
			write("event: end\ndata: {\"reason\":\"shutting_down\"}\n\n")
			return
		case <-tick.C:
		}
	}
}
