// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpeople

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tanguc/ay-gateway/internal/adminpeople/softkey"
)

var (
	here   = Place{Origin: "http://localhost:8317", RPID: "localhost"}
	there  = Place{Origin: "https://gateway.acme.test", RPID: "gateway.acme.test"}
	places = []Place{here, there}
	laptop = Browser{Device: "Safari on Mac", Address: "127.0.0.1"}
	phone  = Browser{Device: "Safari on iPhone", Address: "192.0.2.7"}
)

type env struct {
	*Store
	t    *testing.T
	path string
	at   time.Time
}

func newEnv(t *testing.T) *env {
	t.Helper()
	e := &env{t: t, path: filepath.Join(t.TempDir(), "state", FileName), at: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)}
	e.restart()
	return e
}

func (e *env) restart() {
	e.Store = New("")
	e.now = func() time.Time { return e.at }
	e.SetPath(e.path)
}

func (e *env) must(err error) {
	e.t.Helper()
	if err != nil {
		e.t.Fatalf("%v (%s)", err, Cause(err))
	}
}

func want(t *testing.T, err, is error) {
	t.Helper()
	if !errors.Is(err, is) {
		t.Fatalf("got %v, want %v", err, is)
	}
}

// first makes the owner with a passkey for this machine.
func (e *env) first() (SignedIn, *softkey.Device) {
	e.t.Helper()
	d := &softkey.Device{Origin: here.Origin, Counting: true}
	options, state, err := e.AskFirst("key", "Ada", here)
	e.must(err)
	answer, err := d.Create(options)
	e.must(err)
	in, err := e.First("key", state, answer, "Mac", places, laptop)
	e.must(err)
	return in, d
}

func (e *env) open(token string, at Place) (SignedIn, *softkey.Device, error) {
	d := &softkey.Device{Origin: at.Origin}
	options, state, err := e.AskJoin(token, at)
	if err != nil {
		return SignedIn{}, d, err
	}
	answer, err := d.Create(options)
	e.must(err)
	in, _, err := e.Join(token, state, answer, "Phone", places, phone)
	return in, d, err
}

func (e *env) join(by Actor, name string, g Grant) (SignedIn, *softkey.Device) {
	e.t.Helper()
	_, token, err := e.Invite(by, name, g, InviteTime)
	e.must(err)
	in, d, err := e.open(token, there)
	e.must(err)
	return in, d
}

func (e *env) signIn(d *softkey.Device, at Place) (SignedIn, error) {
	options, state, err := e.AskSignIn(at)
	e.must(err)
	answer, err := d.Get(options)
	e.must(err)
	return e.SignIn(state, answer, places, laptop)
}

func (e *env) actor(in SignedIn) Actor {
	e.t.Helper()
	who, ok := e.Use(in.Cookie, in.Token, "192.0.2.7")
	if !ok {
		e.t.Fatal("no session")
	}
	return who.Actor()
}

func (e *env) alive(in SignedIn) bool {
	_, ok := e.Use(in.Cookie, in.Token, "192.0.2.7")
	return ok
}

func (e *env) role(name string, r Rights) string {
	e.t.Helper()
	out, err := e.SaveRole(Key(), "", name, r)
	e.must(err)
	return out.ID
}

func TestSessionsSurviveARestartAndTheFileHasNoSecrets(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	_, link, err := e.Invite(e.actor(in), "Bob", Grant{Role: Viewer}, InviteTime)
	e.must(err)
	e.restart()
	who, ok := e.Use(in.Cookie, in.Token, "127.0.0.1")
	if !ok || who.Person.Name != "Ada" || !who.Access.Owner || who.Session.Device != "Safari on Mac" {
		t.Fatalf("after a restart: %v %+v", ok, who)
	}
	if e.Fresh(who.Session.ID) {
		t.Error("a passkey check outlives a restart")
	}
	if _, ok = e.OpenInvite(link); !ok {
		t.Error("the link is gone after a restart")
	}
	if _, err = e.signIn(d, here); err != nil {
		t.Errorf("sign-in after a restart: %v", err)
	}
	raw, err := os.ReadFile(e.path)
	e.must(err)
	for what, secret := range map[string]string{"cookie": in.Cookie, "token": in.Token, "link": link} {
		if strings.Contains(string(raw), secret) {
			t.Errorf("the file has the %s", what)
		}
	}
	info, err := os.Stat(e.path)
	e.must(err)
	if info.Mode().Perm() != 0o600 {
		t.Errorf("the file has mode %v", info.Mode())
	}
	// a loosened file is closed again
	e.must(os.Chmod(e.path, 0o644))
	e.restart()
	if info, _ = os.Stat(e.path); info.Mode().Perm() != 0o600 {
		t.Errorf("the file keeps mode %v", info.Mode())
	}
}

func TestSessionNeedsBothHalvesAndEnds(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	other, err := e.signIn(d, here)
	e.must(err)
	for _, bad := range [][2]string{{"", in.Token}, {in.Cookie, ""}, {in.Cookie, other.Token}, {other.Cookie, in.Token}, {in.Token, in.Cookie}, {hashed(in.Cookie), hashed(in.Token)}} {
		if _, ok := e.Use(bad[0], bad[1], ""); ok {
			t.Errorf("accepted %v", bad)
		}
	}
	e.at = e.at.Add(IdleTime - time.Second)
	if !e.alive(in) {
		t.Fatal("a session ended early")
	}
	e.at = e.at.Add(2 * time.Second)
	if e.alive(other) || !e.alive(in) {
		t.Fatal("the idle time is not per session")
	}
	// the last use is on the disk, so a restart does not end it early
	e.restart()
	for begun := in.Session.Begun; e.at.Sub(begun) < MaxTime-24*time.Hour; {
		e.at = e.at.Add(24 * time.Hour)
		if !e.alive(in) {
			t.Fatalf("a used session ended after %s", e.at.Sub(begun))
		}
	}
	e.at = in.Session.Begun.Add(MaxTime)
	if e.alive(in) {
		t.Fatal("a session outlives its limit")
	}
}

func TestSignInRefusesWhatIsNotProven(t *testing.T) {
	e := newEnv(t)
	in, good := e.first()
	bob, bobs := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	for name, tc := range map[string]struct {
		at     Place
		device func() *softkey.Device
		is     error
	}{
		"another site":         {here, func() *softkey.Device { d := good.Copy(); d.Origin = "https://evil.test"; return d }, ErrPasskey},
		"another port":         {here, func() *softkey.Device { d := good.Copy(); d.Origin = "http://localhost:9999"; return d }, ErrPasskey},
		"https as http":        {there, func() *softkey.Device { d := bobs.Copy(); d.Origin = "http://gateway.acme.test"; return d }, ErrPasskey},
		"a name below":         {there, func() *softkey.Device { d := bobs.Copy(); d.Origin = "https://x.gateway.acme.test"; return d }, ErrPasskey},
		"another RP ID":        {here, func() *softkey.Device { d := good.Copy(); d.RPID = "gateway.acme.test"; return d }, ErrPasskey},
		"nobody verified":      {here, func() *softkey.Device { d := good.Copy(); d.Unverified = true; return d }, ErrPasskey},
		"in a frame":           {here, func() *softkey.Device { d := good.Copy(); d.Framed = true; return d }, ErrPasskey},
		"someone else's name":  {there, func() *softkey.Device { d := bobs.Copy(); d.Keys[0].Handle = []byte(in.Person.ID); return d }, ErrPasskey},
		"a stranger's passkey": {here, func() *softkey.Device { return stranger(t, in.Person.ID) }, ErrPasskey},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := e.signIn(tc.device(), tc.at)
			want(t, err, tc.is)
			if err.Error() != ErrPasskey.Error() {
				t.Errorf("the answer says more than it should: %v", err)
			}
		})
	}
	// a passkey of one place is not one of the other
	d := bobs.Copy()
	d.Keys[0].RPID, d.RPID, d.Origin = here.RPID, "", here.Origin
	_, err := e.signIn(d, here)
	want(t, err, ErrPasskey)

	off := true
	_, err = e.Edit(Key(), bob.Person.ID, Edit{Off: &off})
	e.must(err)
	_, err = e.signIn(bobs, there)
	want(t, err, ErrPasskey)
	_, err = e.signIn(good, here)
	e.must(err)
}

func stranger(t *testing.T, id string) *softkey.Device {
	t.Helper()
	o := newEnv(t)
	_, d := o.first()
	d.Keys[0].Handle = []byte(id)
	return d
}

func TestAQuestionIsAnsweredOnceInTimeAndForItsPurpose(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	options, state, err := e.AskSignIn(here)
	e.must(err)
	answer, err := d.Get(options)
	e.must(err)
	_, err = e.SignIn(state, answer, places, laptop)
	e.must(err)
	_, err = e.SignIn(state, answer, places, laptop)
	if !errors.Is(err, ErrOver) && !errors.Is(err, ErrCopied) {
		t.Fatalf("a replayed answer: %v", err)
	}
	// the same with a passkey that does not count, where only the challenge tells
	d.Keys[0].Counter = 0
	e.doc.People[0].Passkeys[0].Credential.Authenticator.SignCount = 0
	options, state, err = e.AskSignIn(here)
	e.must(err)
	answer, _ = d.Get(options)
	_, err = e.SignIn(state, answer, places, laptop)
	e.must(err)
	_, err = e.SignIn(state, answer, places, laptop)
	want(t, err, ErrOver)

	options, state, err = e.AskSignIn(here)
	e.must(err)
	answer, _ = d.Get(options)
	e.at = e.at.Add(ceremonyTime)
	_, err = e.SignIn(state, answer, places, laptop)
	want(t, err, ErrOver)

	options, state, err = e.AskSignIn(here)
	e.must(err)
	answer, _ = d.Get(options)
	_, other, _ := e.AskSignIn(here)
	_, err = e.SignIn(other, answer, places, laptop)
	want(t, err, ErrPasskey) // an answer to another question
	_, err = e.SignIn(state, answer, []Place{there}, laptop)
	want(t, err, ErrOver) // a place the config no longer has
	for _, bad := range []string{"", ".", state + "x", "x" + state, strings.Split(state, ".")[0], strings.Split(state, ".")[0] + "."} {
		_, err = e.SignIn(bad, answer, places, laptop)
		want(t, err, ErrOver)
	}
	_, err = e.Confirm(in.Session.ID, state, answer, places)
	want(t, err, ErrOver)
	// a confirmation neither signs in nor counts for another session or action
	options, state, err = e.AskConfirm(in.Session.ID, "POST /x", here)
	e.must(err)
	answer, _ = d.Get(options)
	_, err = e.SignIn(state, answer, places, laptop)
	want(t, err, ErrOver)
	second, err := e.signIn(d, here)
	e.must(err)
	_, err = e.Confirm(second.Session.ID, state, answer, places)
	want(t, err, ErrOver)
	_, err = e.Confirm(in.Session.ID, state, answer, places)
	e.must(err)
	if e.Spend(second.Session.ID, "POST /x") || e.Spend(in.Session.ID, "POST /y") || !e.Spend(in.Session.ID, "POST /x") || e.Spend(in.Session.ID, "POST /x") {
		t.Error("a check counts for something else, or twice")
	}
	// after a restart the gateway does not know its questions any more
	options, state, _ = e.AskSignIn(here)
	answer, _ = d.Get(options)
	e.restart()
	_, err = e.SignIn(state, answer, places, laptop)
	want(t, err, ErrOver)
}

func TestACopiedPasskeyIsRefused(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	copied := d.Copy()
	for range 3 {
		_, err := e.signIn(d, here)
		e.must(err)
	}
	out, err := e.signIn(copied, here)
	want(t, err, ErrCopied)
	if out.Person.Name != "Ada" || out.Cookie != "" {
		t.Errorf("the refusal says %+v", out)
	}
	options, state, err := e.AskConfirm(in.Session.ID, "POST /x", here)
	e.must(err)
	answer, _ := copied.Get(options)
	_, err = e.Confirm(in.Session.ID, state, answer, places)
	want(t, err, ErrCopied)
	// the counter is on the disk
	e.restart()
	_, err = e.signIn(copied.Copy(), here)
	want(t, err, ErrCopied)
	_, err = e.signIn(d, here)
	e.must(err)
}

func TestConfirmLastsTenMinutes(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	id := in.Session.ID
	if !e.Fresh(id) {
		t.Fatal("a sign-in is a passkey check")
	}
	e.at = e.at.Add(FreshTime)
	if e.Fresh(id) {
		t.Fatal("a check counts for longer than said")
	}
	ask := func(action string) {
		options, state, err := e.AskConfirm(id, action, here)
		e.must(err)
		answer, err := d.Get(options)
		e.must(err)
		_, err = e.Confirm(id, state, answer, places)
		e.must(err)
	}
	ask("")
	if !e.Fresh(id) || e.Spend(id, "") {
		t.Fatal("a plain check is only a fresh one")
	}
	ask("POST /x")
	e.at = e.at.Add(onceTime)
	if e.Spend(id, "POST /x") {
		t.Fatal("a check for one action waits for too long")
	}
}

func TestParallelUseCountsOnce(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	d.Keys[0].Counter = 0
	e.doc.People[0].Passkeys[0].Credential.Authenticator.SignCount = 0
	many := func(fn func() bool) int32 {
		var n atomic.Int32
		var wg sync.WaitGroup
		for range 20 {
			wg.Go(func() {
				if fn() {
					n.Add(1)
				}
			})
		}
		wg.Wait()
		return n.Load()
	}
	options, state, err := e.AskSignIn(here)
	e.must(err)
	answer, _ := d.Get(options)
	if n := many(func() bool { _, err := e.SignIn(state, answer, places, laptop); return err == nil }); n != 1 {
		t.Errorf("one answer signed in %d times", n)
	}
	_, token, err := e.Invite(e.actor(in), "Bob", Grant{Role: Viewer}, InviteTime)
	e.must(err)
	if n := many(func() bool { _, _, err := e.open(token, there); return err == nil }); n != 1 {
		t.Errorf("one link was used %d times", n)
	}
	if people, _, invites := e.People(); len(people) != 2 || len(people[1].Passkeys) != 1 || len(invites) != 0 {
		t.Errorf("%d people, %d invites", len(people), len(invites))
	}
	options, state, err = e.AskConfirm(in.Session.ID, "POST /x", here)
	e.must(err)
	answer, _ = d.Get(options)
	_, err = e.Confirm(in.Session.ID, state, answer, places)
	e.must(err)
	if n := many(func() bool { return e.Spend(in.Session.ID, "POST /x") }); n != 1 {
		t.Errorf("one check counted %d times", n)
	}
	// two owners who remove each other at once: one has to stay
	carol, _ := e.join(e.actor(in), "Carol", Grant{Role: Owner})
	a, c := e.actor(in), e.actor(carol)
	var flip atomic.Int32
	many(func() bool {
		if flip.Add(1)%2 == 0 {
			_, _ = e.Remove(a, carol.Person.ID)
		} else {
			_, _ = e.Remove(c, in.Person.ID)
		}
		return false
	})
	if _, owner, _ := e.State(); !owner {
		t.Error("no owner is left")
	}
}

func TestLinksEnd(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	boss := e.role("Boss", Rights{People: {See, Change, Remove}, Usage: {See}, Logs: {See}})
	carol, _ := e.join(ada, "Carol", Grant{Role: boss})
	link := func(by Actor) string {
		t.Helper()
		_, token, err := e.Invite(by, "Bob", Grant{Role: Viewer}, time.Hour)
		e.must(err)
		return token
	}
	dead := func(what, token string) {
		t.Helper()
		if _, ok := e.OpenInvite(token); ok {
			t.Errorf("%s: the link still opens", what)
		}
		if _, _, err := e.open(token, there); !errors.Is(err, ErrInvite) {
			t.Errorf("%s: %v", what, err)
		}
	}
	dead("made up", secret(32))
	dead("empty", "")

	token := link(ada)
	// asked for in time, answered too late
	d := &softkey.Device{Origin: there.Origin}
	options, state, err := e.AskJoin(token, there)
	e.must(err)
	answer, _ := d.Create(options)
	e.at = e.at.Add(time.Hour)
	_, _, err = e.Join(token, state, answer, "Phone", places, phone)
	if !errors.Is(err, ErrInvite) && !errors.Is(err, ErrOver) {
		t.Errorf("an expired link: %v", err)
	}
	dead("expired", token)

	token = link(ada)
	_, _, err = e.open(token, there)
	e.must(err)
	dead("used", token)
	people, _, _ := e.People()
	_, err = e.Remove(ada, people[2].ID)
	e.must(err)

	token = link(ada)
	_, _, invites := e.People()
	_, err = e.CancelInvite(ada, invites[0].ID)
	e.must(err)
	dead("taken back", token)

	// a link is worth no more than who made it
	token = link(e.actor(carol))
	_, err = e.Edit(ada, carol.Person.ID, Edit{Grant: &Grant{Role: KeyManager, Limited: true, Accounts: []string{"one.json"}}})
	e.must(err)
	dead("made by someone who may no longer", token)
	_, _, invites = e.People()
	_, err = e.CancelInvite(ada, invites[0].ID)
	e.must(err)
	_, err = e.Edit(ada, carol.Person.ID, Edit{Grant: &Grant{Role: boss}})
	e.must(err)
	token = link(e.actor(carol))
	_, err = e.Remove(ada, carol.Person.ID)
	e.must(err)
	dead("made by someone who is gone", token)

	// the link of a person does not follow them up
	carol, _ = e.join(ada, "Carol", Grant{Role: boss})
	dave, _ := e.join(ada, "Dave", Grant{Role: Viewer})
	_, token, err = e.DeviceLink(e.actor(carol), dave.Person.ID, time.Hour)
	e.must(err)
	_, err = e.Edit(ada, dave.Person.ID, Edit{Grant: &Grant{Role: Owner}})
	e.must(err)
	dead("for someone who is owner by now", token)
}

func TestALinkForAnotherDevice(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	_, old, err := e.DeviceLink(ada, ada.ID, DeviceTime)
	e.must(err)
	_, token, err := e.DeviceLink(ada, ada.ID, DeviceTime)
	e.must(err)
	if _, ok := e.OpenInvite(old); ok {
		t.Error("the older link still works")
	}
	second, d, err := e.open(token, there)
	e.must(err)
	if second.Person.ID != ada.ID || len(second.Person.Passkeys) != 2 {
		t.Fatalf("person = %+v", second.Person)
	}
	// the lost phone: its passkey goes and so does what it began
	other, err := e.signIn(d, there)
	e.must(err)
	_, _, err = e.RemovePasskey(ada, ada.ID, second.Session.Passkey)
	e.must(err)
	if e.alive(second) || e.alive(other) || !e.alive(in) {
		t.Error("the wrong sessions ended")
	}
	_, err = e.signIn(d, there)
	want(t, err, ErrPasskey)
	_, _, err = e.RemovePasskey(ada, ada.ID, in.Session.Passkey)
	want(t, err, ErrLastWayIn)
	// the management key can, and the owner comes back through a link
	_, _, err = e.RemovePasskey(Key(), ada.ID, in.Session.Passkey)
	e.must(err)
	if _, owner, _ := e.State(); owner || e.alive(in) {
		t.Error("an owner without a passkey counts as one who can sign in")
	}
	_, token, err = e.DeviceLink(Key(), ada.ID, time.Hour)
	e.must(err)
	_, _, err = e.open(token, here)
	e.must(err)
}

func TestSessionsEndWithThePerson(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	on, off := false, true
	for name, end := range map[string]func(id string) error{
		"off":     func(id string) error { _, err := e.Edit(ada, id, Edit{Off: &off}); return err },
		"removed": func(id string) error { _, err := e.Remove(ada, id); return err },
		"all":     func(id string) error { _, _, err := e.EndSessions(ada, id, "", ""); return err },
	} {
		bob, d := e.join(ada, "Bob "+name, Grant{Role: Viewer})
		more, err := e.signIn(d, there)
		e.must(err)
		e.must(end(bob.Person.ID))
		e.restart()
		if e.alive(bob) || e.alive(more) || !e.alive(in) {
			t.Errorf("%s: the wrong sessions are open", name)
		}
		// coming back does not bring the old ones back
		if name == "off" {
			_, err = e.Edit(ada, bob.Person.ID, Edit{Off: &on})
			e.must(err)
			if e.alive(bob) {
				t.Error("an old session came back")
			}
		}
	}
	bob, d := e.join(ada, "Bob", Grant{Role: Viewer})
	more, err := e.signIn(d, there)
	e.must(err)
	_, n, err := e.EndSessions(e.actor(bob), bob.Person.ID, "", bob.Session.ID)
	e.must(err)
	if n.Sessions != 1 || !e.alive(bob) || e.alive(more) {
		t.Error("signing out the others ended the wrong ones")
	}
	_, _, err = e.EndSessions(e.actor(bob), in.Person.ID, in.Session.ID, "")
	want(t, err, ErrBeyond)
	_, _, err = e.EndSessions(e.actor(bob), bob.Person.ID, in.Session.ID, "")
	want(t, err, ErrNotFound)
	// a new role holds from the next request on
	_, err = e.Edit(ada, bob.Person.ID, Edit{Grant: &Grant{Role: Admin}})
	e.must(err)
	if !e.actor(bob).Access.May(Keys, Change) {
		t.Error("the session keeps the old role")
	}
}

func TestTheLastOwnerStays(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	id, off := in.Person.ID, true
	for _, by := range []Actor{e.actor(in), Key()} {
		_, err := e.Remove(by, id)
		want(t, err, ErrLastOwner)
		_, err = e.Edit(by, id, Edit{Off: &off})
		want(t, err, ErrLastOwner)
		_, err = e.Edit(by, id, Edit{Grant: &Grant{Role: Admin}})
		want(t, err, ErrLastOwner)
	}
	if !e.alive(in) {
		t.Fatal("a refused change ended the session")
	}
	bob, _ := e.join(e.actor(in), "Bob", Grant{Role: Owner})
	_, _, err := e.RemovePasskey(Key(), bob.Person.ID, bob.Session.Passkey)
	e.must(err)
	_, err = e.Remove(Key(), id)
	want(t, err, ErrLastOwner) // Bob could not sign in
	_, token, err := e.DeviceLink(Key(), bob.Person.ID, time.Hour)
	e.must(err)
	bob, _, err = e.open(token, there)
	e.must(err)
	_, err = e.Remove(e.actor(bob), id)
	e.must(err)
	_, _, err = e.AskFirst("key", "Eve", here)
	want(t, err, ErrSetUp)
}

func TestNobodyGivesWhatTheyDoNotHave(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	boss := e.role("Boss", Rights{People: {See, Change, Remove}, Keys: {See}, Usage: {See}})
	keysAll := e.role("Keys", Rights{Keys: {See, Change}})
	keysSee := e.role("Keys, seeing", Rights{Keys: {See}})
	carol, _ := e.join(ada, "Carol", Grant{Role: boss})
	dave, _ := e.join(ada, "Dave", Grant{Role: Viewer})
	c, off := e.actor(carol), true

	for _, g := range []Grant{{Role: Owner}, {Role: Admin}, {Role: Viewer}, {Role: keysAll}, {Role: KeyManager, Limited: true, Accounts: []string{"one.json"}}} {
		_, _, err := e.Invite(c, "Eve", g, time.Hour)
		want(t, err, ErrBeyond)
		_, err = e.Edit(c, carol.Person.ID, Edit{Grant: &g})
		want(t, err, ErrBeyond)
	}
	_, _, err := e.Invite(c, "Eve", Grant{Role: keysSee}, time.Hour)
	e.must(err)
	// not through a role either: a new one, one that is there, one's own
	_, err = e.SaveRole(c, "", "Mine", Rights{Keys: {See, Change}})
	want(t, err, ErrBeyond)
	_, err = e.SaveRole(c, boss, "Boss", Rights{People: {See, Change, Remove}, Keys: {See}, Usage: {See}, Settings: {See}})
	want(t, err, ErrBeyond)
	_, err = e.SaveRole(c, keysAll, "Keys", Rights{Keys: {See}}) // it takes away what she does not have
	want(t, err, ErrBeyond)
	_, err = e.RemoveRole(c, keysAll)
	want(t, err, ErrBeyond)
	for _, id := range []string{Owner, Admin, Viewer} {
		_, err = e.SaveRole(ada, id, "Other", Rights{Usage: {See}})
		want(t, err, ErrBuiltIn)
	}
	// nor by acting on someone who may more: a link would make her that person
	for _, id := range []string{in.Person.ID, dave.Person.ID} { // Dave sees logs, she does not
		_, _, err = e.DeviceLink(c, id, time.Hour)
		want(t, err, ErrBeyond)
		_, err = e.Edit(c, id, Edit{Off: &off})
		want(t, err, ErrBeyond)
		_, err = e.Remove(c, id)
		want(t, err, ErrBeyond)
		_, _, err = e.EndSessions(c, id, "", "")
		want(t, err, ErrBeyond)
	}
	_, _, err = e.RemovePasskey(c, in.Person.ID, in.Session.Passkey)
	want(t, err, ErrBeyond)
	// what counts is the person of this moment, not of when the request came in
	_, err = e.Edit(ada, carol.Person.ID, Edit{Grant: &Grant{Role: keysSee}})
	e.must(err)
	_, _, err = e.Invite(c, "Fay", Grant{Role: keysSee}, time.Hour)
	e.must(err) // she still has the right to give this one; the route asks for people:change
	stale := c
	stale.Access = Everything()
	_, _, err = e.Invite(stale, "Gus", Grant{Role: Owner}, time.Hour)
	want(t, err, ErrBeyond)
}

func TestLimitedPeople(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	_, _, err := e.Invite(ada, "Bob", Grant{Role: KeyManager}, time.Hour)
	want(t, err, ErrNoAccounts)
	_, _, err = e.Invite(ada, "Bob", Grant{Role: KeyManager, Limited: true}, time.Hour)
	want(t, err, ErrNoAccounts)
	for _, role := range []string{Owner, Admin, Viewer} {
		_, _, err = e.Invite(ada, "Bob", Grant{Role: role, Limited: true, Accounts: []string{"one.json"}}, time.Hour)
		want(t, err, ErrLimit)
	}
	keys := e.role("Keys", Rights{Keys: {See}})
	bob, _ := e.join(ada, "Bob", Grant{Role: keys, Limited: true, Accounts: []string{"two.json", "one.json", "one.json"}})
	if !slices.Equal(bob.Person.Accounts, []string{"one.json", "two.json"}) {
		t.Errorf("accounts = %v", bob.Person.Accounts)
	}
	_, err = e.SaveRole(ada, keys, "Keys", Rights{Keys: {See}, Logs: {See}})
	want(t, err, ErrLimit)
	e.must(e.ReplaceAccount("one.json", "claude:apikey:new"))
	if got := e.actor(bob).Access; !got.Limited || !slices.Equal(got.Accounts, []string{"claude:apikey:new", "two.json"}) {
		t.Errorf("after a replaced key: %+v", got)
	}

	few := Access{Rights: Rights{Keys: {See}}, Limited: true, Accounts: []string{"one.json"}}
	for name, tc := range map[string]struct {
		a, b Access
		want bool
	}{
		"itself":             {few, few, true},
		"all accounts":       {few, Access{Rights: Rights{Keys: {See}}}, false},
		"another account":    {few, Access{Rights: Rights{Keys: {See}}, Limited: true, Accounts: []string{"two.json"}}, false},
		"a limit is less":    {Access{Rights: Rights{Keys: {See}}}, few, true},
		"another act":        {few, Access{Rights: Rights{Keys: {See, Change}}, Limited: true, Accounts: []string{"one.json"}}, false},
		"all rights, no own": {Access{Rights: builtIn()[0].Rights}, Everything(), false},
		"owner":              {Everything(), Everything(), true},
	} {
		if got := tc.a.Covers(tc.b); got != tc.want {
			t.Errorf("%s: covers = %v", name, got)
		}
	}
	// an area that got into a limited role some other way is worth nothing
	if (Access{Rights: Rights{Keys: {See}, Settings: {Change}}, Limited: true}).May(Settings, Change) {
		t.Error("a limited person has more than keys")
	}
}

func TestRightsHaveToFit(t *testing.T) {
	e := newEnv(t)
	for name, r := range map[string]Rights{
		"nothing": {}, "an unknown area": {"money": {See}}, "an unknown act": {Keys: {See, "own"}}, "an act the area has not": {Usage: {See, Remove}},
		"change without see": {Keys: {Change}}, "only empty": {Keys: {}},
	} {
		if _, err := e.SaveRole(Key(), "", "Role", r); !errors.Is(err, ErrRights) {
			t.Errorf("%s: %v", name, err)
		}
	}
	for _, name := range []string{"", "  ", "a\x00b", "a\u202eb", strings.Repeat("a", 65)} {
		if _, err := e.SaveRole(Key(), "", name, Rights{Keys: {See}}); !errors.Is(err, ErrName) {
			t.Errorf("name %q: %v", name, err)
		}
	}
	if _, err := e.SaveRole(Key(), "", "oWNER", Rights{Keys: {See}}); !errors.Is(err, ErrNameInUse) {
		t.Errorf("a role that calls itself owner: %v", err)
	}
	if _, err := e.SaveRole(Key(), "r-nothing", "Role", Rights{Keys: {See}}); !errors.Is(err, ErrNotFound) {
		t.Errorf("a role that is not there: %v", err)
	}
}

func TestADamagedFileLetsNobodyIn(t *testing.T) {
	e := newEnv(t)
	in, d := e.first()
	good, err := os.ReadFile(e.path)
	e.must(err)
	for name, raw := range map[string]string{
		"empty":        "",
		"cut off":      string(good[:len(good)/2]),
		"not JSON":     "people: []",
		"newer":        strings.Replace(string(good), `"version":1`, `"version":2`, 1),
		"null person":  `{"version":1,"people":[null]}`,
		"no version":   `{"people":[]}`,
		"a lost owner": strings.Replace(string(good), `"person":"`+in.Person.ID, `"person":"someone`, 1),
	} {
		t.Run(name, func(t *testing.T) {
			if raw == string(good) {
				t.Fatal("nothing is damaged")
			}
			e.must(os.WriteFile(e.path, []byte(raw), 0o600))
			e.restart()
			if _, _, err := e.State(); !errors.Is(err, ErrDamaged) {
				t.Fatalf("state = %v", err)
			}
			if e.alive(in) {
				t.Error("a session works")
			}
			_, err := e.signIn(d, here)
			want(t, err, ErrDamaged)
			_, _, err = e.AskFirst("key", "Eve", here)
			want(t, err, ErrDamaged)
			_, _, err = e.Invite(Key(), "Eve", Grant{Role: Owner}, time.Hour)
			want(t, err, ErrDamaged)
			if now, _ := os.ReadFile(e.path); string(now) != raw {
				t.Error("the damaged file was changed")
			}
		})
	}
	e.must(e.StartOver())
	aside, _ := filepath.Glob(e.path + ".damaged-*")
	if some, _, err := e.State(); some || err != nil || len(aside) != 1 {
		t.Fatalf("after starting over: %v %v %v", some, err, aside)
	}
	e.first()
	want(t, e.StartOver(), ErrSetUp)

	// a file that is gone is a gateway without people
	e.must(os.Remove(e.path))
	e.restart()
	if some, _, err := e.State(); some || err != nil || e.alive(in) {
		t.Fatal("a missing file leaves something behind")
	}
	if _, _, err = New("").AskFirst("key", "Eve", here); !errors.Is(err, ErrOff) {
		t.Errorf("without a path: %v", err)
	}
}

func TestWhatIsNotSavedDidNotHappen(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root writes everywhere")
	}
	e := newEnv(t)
	in, _ := e.first()
	bob, _ := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	dir := filepath.Dir(e.path)
	e.must(os.Chmod(dir, 0o500))
	t.Cleanup(func() { _ = os.Chmod(dir, 0o700) })
	if _, err := e.Remove(Key(), bob.Person.ID); err == nil {
		t.Fatal("a change that is not on the disk counts")
	}
	if !e.alive(bob) {
		t.Error("the person is half gone")
	}
	e.at = e.at.Add(time.Hour)
	if !e.alive(in) {
		t.Error("a full disk signs people out")
	}
}

func TestPlaces(t *testing.T) {
	for address, want := range map[string]string{
		"https://gateway.acme.test": "https://gateway.acme.test", " https://Gateway.Acme.test:443/ ": "https://gateway.acme.test", "https://gateway.acme.test:8443": "https://gateway.acme.test:8443",
		"": "", "gateway.acme.test": "", "http://gateway.acme.test": "", "https://192.0.2.7": "", "https://[2001:db8::1]": "", "https://localhost": "",
		"https://user@gateway.acme.test": "", "https://gateway.acme.test/admin": "", "https://gateway.acme.test?x": "", "https://gateway": "", "https://gateway.acme.test.": "", "https://*.acme.test": "",
	} {
		if got, ok := RemotePlace(address); ok != (want != "") || ok && got.Origin != want {
			t.Errorf("RemotePlace(%q) = %v %v", address, got, ok)
		}
	}
	for _, tc := range []struct {
		address string
		tls     bool
		want    string
	}{{"", false, "http://localhost:8317"}, {"", true, "https://localhost:8317"}, {"http://localhost:9000", false, "http://localhost:9000"}, {"http://127.0.0.1:9000", false, ""}, {"http://acme.test", false, ""}} {
		if got, ok := LocalPlace(tc.address, 8317, tc.tls); ok != (tc.want != "") || ok && got.Origin != tc.want {
			t.Errorf("LocalPlace(%q) = %v %v", tc.address, got, ok)
		}
	}
}

func TestDeviceName(t *testing.T) {
	for agent, want := range map[string]string{
		"Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1": "Safari on iPhone",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36":                   "Chrome on Mac",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0":           "Edge on Windows",
		"Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0":                                                                    "Firefox on Android",
		"<script>": "Unknown browser", "": "Unknown browser",
	} {
		if got := DeviceName(agent); got != want {
			t.Errorf("DeviceName(%q) = %q, want %q", agent, got, want)
		}
	}
}

func TestALostPhoneLeavesNoLinkBehind(t *testing.T) {
	for name, end := range map[string]func(e *env, by Actor, in SignedIn) error{
		"its passkey removed": func(e *env, by Actor, in SignedIn) error {
			_, _, err := e.RemovePasskey(by, by.ID, in.Session.Passkey)
			return err
		},
		"signed out": func(e *env, by Actor, in SignedIn) error {
			_, n, err := e.EndSessions(by, by.ID, in.Session.ID, "")
			if n != (Ended{1, 1}) {
				t.Errorf("ended %+v", n)
			}
			return err
		},
		"all others signed out": func(e *env, by Actor, in SignedIn) error {
			_, _, err := e.EndSessions(by, by.ID, "", by.Session)
			return err
		},
		"all signed out by the key": func(e *env, by Actor, in SignedIn) error {
			_, _, err := e.EndSessions(Key(), by.ID, "", "")
			return err
		},
	} {
		e := newEnv(t)
		in, _ := e.first()
		ada := e.actor(in)
		_, token, err := e.DeviceLink(ada, ada.ID, time.Hour)
		e.must(err)
		lost, _, err := e.open(token, there)
		e.must(err)
		i, token, err := e.DeviceLink(e.actor(lost), ada.ID, 48*time.Hour)
		e.must(err)
		if i.Expires.Sub(i.Created) != DeviceTime {
			t.Errorf("a link to oneself lives for %s", i.Expires.Sub(i.Created))
		}
		e.must(end(e, ada, lost))
		if _, _, err = e.open(token, there); !errors.Is(err, ErrInvite) {
			t.Errorf("%s: its link still works: %v", name, err)
		}
		// nothing is left that refers to what is gone
		e.restart()
		if _, _, err = e.State(); err != nil {
			t.Errorf("%s: after a restart: %v", name, err)
		}
	}
}

func TestSwitchingOffTakesLinksBack(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada, on, off := e.actor(in), false, true
	carol, _ := e.join(ada, "Carol", Grant{Role: Owner})
	_, forCarol, err := e.DeviceLink(ada, carol.Person.ID, time.Hour)
	e.must(err)
	_, byCarol, err := e.Invite(e.actor(carol), "Bob", Grant{Role: Viewer}, time.Hour)
	e.must(err)
	_, err = e.Edit(ada, carol.Person.ID, Edit{Off: &off})
	e.must(err)
	_, err = e.Edit(ada, carol.Person.ID, Edit{Off: &on})
	e.must(err)
	for name, token := range map[string]string{"for": forCarol, "by": byCarol} {
		if _, ok := e.OpenInvite(token); ok {
			t.Errorf("the link %s someone who was switched off works again", name)
		}
	}
}

func TestAChangeNeedsASessionAndARightStill(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	ada := e.actor(in)
	boss := e.role("Boss", Rights{People: {See, Change}, Usage: {See}})
	see := e.role("Seeing", Rights{Usage: {See}})
	carol, _ := e.join(ada, "Carol", Grant{Role: boss})
	c := e.actor(carol)
	c.Need = Need{People, Change}
	_, link, err := e.Invite(c, "Bob", Grant{Role: see}, time.Hour)
	e.must(err)
	_, err = e.Edit(ada, carol.Person.ID, Edit{Grant: &Grant{Role: see}})
	e.must(err)
	_, _, err = e.Invite(c, "Eve", Grant{Role: see}, time.Hour)
	want(t, err, ErrNoRight)
	if _, ok := e.OpenInvite(link); ok {
		t.Error("the invite of someone who may no longer invite still works")
	}
	c.Need = Need{}
	_, _, err = e.EndSessions(ada, carol.Person.ID, "", "")
	e.must(err)
	_, _, err = e.DeviceLink(c, c.ID, time.Hour)
	want(t, err, ErrSignedOut)
	_, _, err = e.RenamePasskey(c, carol.Session.Passkey, "x")
	want(t, err, ErrSignedOut)
}

func TestAQuestionKeepsItsKind(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	_, state, err := e.AskPasskey(in.Session.ID, here)
	e.must(err)
	if _, err = e.opened(state, kindAdd, in.Session.ID, places); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{kindConfirm, kindFirst, kindJoin, kindSignIn} {
		_, err = e.opened(state, kind, in.Session.ID, places)
		want(t, err, ErrOver)
	}
}

func TestRenamingKeepsTheCleanName(t *testing.T) {
	e := newEnv(t)
	in, _ := e.first()
	for i, raw := range []string{"  my \n phone ", "my phone"} {
		name, changed, err := e.RenamePasskey(e.actor(in), in.Session.Passkey, raw)
		e.must(err)
		if name != "my phone" || changed != (i == 0) {
			t.Errorf("%q: %q %v", raw, name, changed)
		}
	}
}
