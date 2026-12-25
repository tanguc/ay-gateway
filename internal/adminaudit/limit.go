// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminaudit

import (
	"strconv"
	"sync"
	"time"
)

// The trail has a size limit, so whoever can add lines as fast as they like
// could push the real changes out of it. These bound what one name adds.
const (
	// Window is the short time a limit counts over. The long one is a day
	Window = 10 * time.Minute

	// LinesPerWindow and LinesPerDay bound lines that may be left out
	LinesPerWindow = 20
	LinesPerDay    = 100
	// ChangesPerWindow and ChangesPerDay bound changes. Those all have a line,
	// so whoever makes more has to wait. Changes that shut someone out, or stop a
	// key, are counted apart from the others with the same numbers
	ChangesPerWindow = 100
	ChangesPerDay    = 1000

	day = 24 * time.Hour
)

// Limit counts per name, over a window and over a day.
type Limit struct {
	PerWindow, PerDay int
	Now               func() time.Time

	mu    sync.Mutex
	names map[string]*[2]count
}

type count struct {
	begun time.Time
	n     int
}

// Take counts one more, unless that is over the limit.
func (l *Limit) Take(name string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.Now()
	one := l.names[name]
	if one == nil {
		for old, o := range l.names {
			if now.Sub(o[1].begun) >= day {
				delete(l.names, old)
			}
		}
		if l.names == nil {
			l.names = map[string]*[2]count{}
		}
		one = &[2]count{}
		l.names[name] = one
	}
	for i, length := range []time.Duration{Window, day} {
		if now.Sub(one[i].begun) >= length {
			one[i] = count{begun: now}
		}
	}
	if one[0].n >= l.PerWindow || one[1].n >= l.PerDay {
		return false
	}
	one[0].n++
	one[1].n++
	return true
}

// Back undoes one Take.
func (l *Limit) Back(name string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if one := l.names[name]; one != nil {
		one[0].n, one[1].n = max(one[0].n-1, 0), max(one[1].n-1, 0)
	}
}

// Lines writes entries that matter less than a change. Over the limit of their
// name they are only counted, and a line says how many there were.
type Lines struct {
	limit Limit
	write func(Entry) bool

	mu   sync.Mutex
	left map[string]*leftOut
}

type leftOut struct {
	count
	last Entry
}

// NewLines returns a writer on top of write, which says whether it worked.
func NewLines(write func(Entry) bool) *Lines {
	return &Lines{limit: Limit{PerWindow: LinesPerWindow, PerDay: LinesPerDay, Now: time.Now}, write: write, left: map[string]*leftOut{}}
}

// Add writes a line or counts it. It is false when the trail could not be
// written.
func (l *Lines) Add(name string, e Entry) bool {
	l.flush()
	if l.limit.Take(name) {
		return l.write(e)
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	one := l.left[name]
	if one == nil {
		one = &leftOut{count: count{begun: l.limit.Now()}}
		l.left[name] = one
		// the count is due even when nobody tries again
		time.AfterFunc(Window, l.flush)
	}
	one.n++
	one.last = e
	return true
}

// flush writes how many lines were left out, once a window has passed.
func (l *Lines) flush() {
	var due []Entry
	l.mu.Lock()
	for name, one := range l.left {
		if l.limit.Now().Sub(one.begun) < Window {
			continue
		}
		delete(l.left, name)
		e := one.last
		e.Target, e.Detail = "", strconv.Itoa(one.n)+" more like this within 10 minutes are not listed"
		due = append(due, e)
	}
	l.mu.Unlock()
	for _, e := range due {
		l.write(e)
	}
}
