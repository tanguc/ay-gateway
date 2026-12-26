// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminpeople

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/MoeForge/moego/json"
	log "github.com/sirupsen/logrus"
	logtest "github.com/sirupsen/logrus/hooks/test"
	"golang.org/x/crypto/argon2"
)

func TestMain(m *testing.M) {
	usual.memory, usual.rounds = 64, 1
	nobody = &Password{Hash: written(usual, make([]byte, saltSize), make([]byte, hashSize))}
	os.Exit(m.Run())
}

func TestSignInRefusesWhatIsNotProven(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	bob := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	for name, tc := range map[string][2]string{
		"another password": {"Ada", word("Bob")}, "nobody": {"Eve", word("Ada")}, "no password": {"Ada", ""}, "no name": {"", word("Ada")},
		"upper case": {"Ada", strings.ToUpper(word("Ada"))}, "a space more": {"Ada", word("Ada") + " "}, "cut off": {"Ada", word("Ada")[:12]},
		"the hash": {"Ada", in.Person.Password.Hash}, "endless": {"Ada", word("Ada") + strings.Repeat("a", 5*MaxPassword)}, "the id": {in.Person.ID, word("Ada")},
	} {
		out, err := e.signIn(tc[0], tc[1])
		if !errors.Is(err, ErrPassword) || out.Cookie != "" || err.Error() != ErrPassword.Error() {
			t.Errorf("%s: %v", name, err)
		}
		if known := out.Person.Name == "Ada"; known != (tc[0] == "Ada") {
			t.Errorf("%s: the person is %q", name, out.Person.Name)
		}
	}
	for _, name := range []string{"Ada", "aDA", "  Ada "} {
		_, err := e.signIn(name, word("Ada"))
		e.must(err)
	}
	off := true
	_, err := e.Edit(Key(), bob.Person.ID, Edit{Off: &off})
	e.must(err)
	_, err = e.signIn("Bob", word("Bob"))
	want(t, err, ErrPassword)
}

func TestNewPasswords(t *testing.T) {
	e := newEnv(t)
	for name, password := range map[string]string{"empty": "", "11": "abcdefghijk", "11 of two bytes": strings.Repeat("\u00e9", 11), "257": strings.Repeat("a", 257), "no text": "abcdefghijkl\xff"} {
		_, err := e.First(t.Context(), "Ada", password, laptop)
		if !errors.Is(err, ErrNewPassword) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if some, _, _ := e.State(); some {
		t.Fatal("someone is there")
	}
	// e with an accent, as one sign and as two
	_, err := e.First(t.Context(), "Ren\u00e9", "\u00e9 twelve signs", laptop)
	e.must(err)
	_, err = e.signIn("Rene\u0301", "e\u0301 twelve signs")
	e.must(err)
}

func TestHashes(t *testing.T) {
	one, err := newPassword(t.Context(), word("Ada"), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	two, _ := newPassword(t.Context(), word("Ada"), time.Now())
	if one.Hash == two.Hash || one.ID == two.ID || !strings.HasPrefix(one.Hash, "$argon2id$v=19$m=") {
		t.Errorf("%s\n%s", one.Hash, two.Hash)
	}
	// one that was made with other parameters works on
	salt := []byte("0123456789abcdef")
	c := cost{memory: 64, rounds: 3, threads: 2}
	old := &Password{ID: "x", Hash: written(c, salt, argon2.IDKey([]byte(word("Ada")), salt, c.rounds, c.memory, c.threads, hashSize))}
	for password, want := range map[string]bool{word("Ada"): true, word("Bob"): false} {
		if got, err := old.fits(t.Context(), password); got != want || err != nil {
			t.Errorf("%s: %v %v", password, got, err)
		}
	}
	for name, hash := range map[string]string{
		"empty": "", "bcrypt": "$2a$10$abc", "argon2i": strings.Replace(old.Hash, "argon2id", "argon2i", 1), "too much memory": strings.Replace(old.Hash, "m=64", "m=4000000", 1),
		"no rounds": strings.Replace(old.Hash, "t=3", "t=0", 1), "too many rounds": strings.Replace(old.Hash, "t=3", "t=99999", 1), "no threads": strings.Replace(old.Hash, "p=2", "p=0", 1),
		"short": old.Hash[:len(old.Hash)-4], "more": old.Hash + "$x", "no salt": strings.Replace(old.Hash, "$MDEyMzQ1Njc4OWFiY2RlZg", "$", 1),
	} {
		if _, _, _, ok := readHash(hash); ok {
			t.Errorf("%s is a hash: %s", name, hash)
		}
	}
}

// a name nobody has takes the same work as one somebody has
func TestUnknownNamesAreHashedToo(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	e.must(e.change(func(d *document) error {
		d.People = append(d.People, &Person{ID: "old", Name: "Bob", Role: Viewer})
		return nil
	}))
	c, _, _, ok := readHash(nobody.Hash)
	if known, _, _, _ := readHash(in.Person.Password.Hash); !ok || c != known {
		t.Errorf("nobody costs %+v, somebody %+v", c, known)
	}
	// with no place to hash, whoever would need one says so
	for range cap(hashers) {
		hashers <- struct{}{}
	}
	defer func() {
		for range cap(hashers) {
			<-hashers
		}
	}()
	gone, stop := context.WithCancel(t.Context())
	stop()
	for _, name := range []string{"Ada", "Eve", "Bob", "", "a\x00b"} {
		if _, err := e.SignIn(gone, name, word("Ada"), laptop); !errors.Is(err, ErrBusy) {
			t.Errorf("%q is not hashed: %v", name, err)
		}
	}
	if err := e.Confirm(gone, in.Session.ID, "POST /x", word("Ada")); !errors.Is(err, ErrBusy) {
		t.Errorf("confirming goes past the limit: %v", err)
	}
}

func TestConfirming(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	other, err := e.signIn("Ada", word("Ada"))
	e.must(err)
	bob := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	id := in.Session.ID
	if e.Spend(id, "POST /x") {
		t.Fatal("a sign-in confirms something")
	}
	want(t, e.Confirm(t.Context(), id, "POST /x", word("Bob")), ErrPassword)
	want(t, e.Confirm(t.Context(), "nothing", "POST /x", word("Ada")), ErrSignedOut)
	if e.Spend(id, "POST /x") {
		t.Fatal("a wrong password confirms")
	}
	e.must(e.Confirm(t.Context(), id, "POST /x", word("Ada")))
	if e.Spend(other.Session.ID, "POST /x") || e.Spend(bob.Session.ID, "POST /x") || e.Spend(id, "POST /y") || !e.Spend(id, "POST /x") || e.Spend(id, "POST /x") {
		t.Error("a check counts for something else, or twice")
	}
	e.must(e.Confirm(t.Context(), id, "POST /x", word("Ada")))
	e.at = e.at.Add(ConfirmTime)
	if e.Spend(id, "POST /x") {
		t.Error("a check waits for too long")
	}
	e.must(e.Confirm(t.Context(), id, "POST /x", word("Ada")))
	e.must(e.Confirm(t.Context(), id, "POST /y", word("Ada")))
	e.at = e.at.Add(ConfirmTime)
	e.must(e.Confirm(t.Context(), id, "POST /z", word("Ada")))
	if n := len(e.checks[id]); n != 1 {
		t.Errorf("%d checks are kept", n)
	}
}

func TestANewPasswordEndsTheOthers(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	other, err := e.signIn("Ada", word("Ada"))
	e.must(err)
	bob := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	_, err = e.ChangePassword(t.Context(), e.actor(in), word("Bob"), word("new"))
	want(t, err, ErrPassword)
	_, err = e.ChangePassword(t.Context(), e.actor(in), word("Ada"), "short")
	want(t, err, ErrNewPassword)
	if !e.alive(other) {
		t.Fatal("a refused change ended a session")
	}
	n, err := e.ChangePassword(t.Context(), e.actor(in), word("Ada"), word("new"))
	e.must(err)
	e.restart()
	if n.Sessions != 1 || !e.alive(in) || e.alive(other) || !e.alive(bob) {
		t.Errorf("the wrong sessions ended: %+v", n)
	}
	_, err = e.signIn("Ada", word("Ada"))
	want(t, err, ErrPassword)
	_, err = e.signIn("Ada", word("new"))
	e.must(err)
	want(t, e.Confirm(t.Context(), in.Session.ID, "POST /x", word("Ada")), ErrPassword)
}

// a sign-in that was checked against the old password does not count once there
// is a new one
func TestAPasswordCheckIsLookedAtAgain(t *testing.T) {
	kept := hashers
	defer func() { hashers = kept }()
	synctest.Test(t, func(t *testing.T) {
		hashers = make(chan struct{}, 2)
		e := newEnv(t)
		in := e.first()
		made, err := newPassword(t.Context(), word("new"), e.at)
		e.must(err)
		for range cap(hashers) {
			hashers <- struct{}{}
		}
		var signIn, confirm, change error
		go func() { _, signIn = e.signIn("Ada", word("Ada")) }()
		go func() { confirm = e.Confirm(t.Context(), in.Session.ID, "POST /x", word("Ada")) }()
		go func() {
			_, change = e.ChangePassword(t.Context(), Actor{ID: in.Person.ID, Session: in.Session.ID}, word("Ada"), word("Eve"))
		}()
		synctest.Wait() // all of them have the old password and wait for a place
		e.must(e.change(func(d *document) error { d.renew(d.person(in.Person.ID), made, in.Session.ID); return nil }))
		for range cap(hashers) {
			<-hashers
		}
		synctest.Wait()
		want(t, signIn, ErrPassword)
		want(t, confirm, ErrSignedOut)
		want(t, change, ErrSignedOut)
		if e.Spend(in.Session.ID, "POST /x") {
			t.Error("the old password confirmed")
		}
	})
}

func TestALinkForANewPassword(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	ada := e.actor(in)
	bob := e.join(ada, "Bob", Grant{Role: Viewer})
	_, old, err := e.PasswordLink(ada, bob.Person.ID, time.Hour)
	e.must(err)
	i, token, err := e.PasswordLink(ada, bob.Person.ID, time.Hour)
	e.must(err)
	if _, ok := e.OpenInvite(old); ok || !i.Known {
		t.Error("the older link still works")
	}
	if !e.alive(bob) {
		t.Error("the link alone ends a session")
	}
	_, err = e.open(token, "short")
	want(t, err, ErrNewPassword)
	again, err := e.open(token, word("new"))
	e.must(err) // a password that does not fit does not use the link up
	if again.Person.ID != bob.Person.ID || again.Person.Role != Viewer || e.alive(bob) || !e.alive(again) || !e.alive(in) {
		t.Errorf("after the link: %+v", again.Person)
	}
	_, err = e.open(token, word("Eve"))
	want(t, err, ErrInvite)
	_, err = e.signIn("Bob", word("Bob"))
	want(t, err, ErrPassword)
	_, err = e.signIn("Bob", word("new"))
	e.must(err)
}

// a file 0.10 wrote: an owner and a viewer with passkeys, a session, an invite, a
// link for another device, and roles where accounts and provider keys differ
const before = `{"version":1,"people":[` +
	`{"id":"a1","name":"Ada","role":"owner","created":"2026-01-01T00:00:00Z","passkeys":[{"id":"ae4b3280e56e2faf","name":"Mac","rp_id":"localhost","created":"2026-01-01T00:00:00Z","credential":{"id":"AAEC","publicKey":"AwQF","flags":{"backupState":true}}}]},` +
	`{"id":"b1","name":"Bob","role":"r-1","created":"2026-01-01T00:00:00Z","passkeys":[{"id":"4387f68386622af9","name":"Phone","rp_id":"gateway.acme.test","created":"2026-01-01T00:00:00Z","credential":{"id":"BgcI","publicKey":"CQoL"}}]}],` +
	`"roles":[{"id":"r-1","name":"Both","rights":{"accounts":["see","change"],"providers":["see","change"],"logs":["see"]}},` +
	`{"id":"r-2","name":"More accounts","rights":{"accounts":["see","change","remove"],"providers":["see"]}},` +
	`{"id":"r-3","name":"Only providers","rights":{"providers":["see","change"],"logs":["see"]}}],` +
	`"invites":[{"id":"i1","token_sha256":"HASH1","person":"c1","name":"Carol","role":"viewer","created":"2026-01-02T00:00:00Z","expires":"2026-01-03T00:00:00Z"},` +
	`{"id":"i2","token_sha256":"HASH2","person":"b1","device":true,"name":"Bob","by":"a1","created":"2026-01-02T00:00:00Z","expires":"2026-01-03T00:00:00Z"}],` +
	`"sessions":[{"id":"s1","cookie_sha256":"HASH3","token_sha256":"HASH4","person":"a1","passkey":"ae4b3280e56e2faf","device":"Safari on Mac","address":"127.0.0.1","begun":"2026-01-02T00:00:00Z","last_seen":"2026-01-02T00:00:00Z"}]}`

func oldFile() string {
	return strings.NewReplacer("HASH1", hashed("link1"), "HASH2", hashed("link2"), "HASH3", hashed("cookie"), "HASH4", hashed("token")).Replace(before)
}

func TestPeopleWithPasskeysStay(t *testing.T) {
	e := newEnv(t)
	e.must(os.MkdirAll(filepath.Dir(e.path), 0o700))
	e.must(os.WriteFile(e.path, []byte(oldFile()), 0o600))
	e.restart()
	some, owner, err := e.State()
	if !some || owner || err != nil || !e.Passwordless() {
		t.Fatalf("state = %v %v %v", some, owner, err)
	}
	people, sessions, invites := e.People()
	if len(people) != 2 || people[0].Name != "Ada" || people[1].Role != "r-1" || len(sessions) != 0 || len(invites) != 2 {
		t.Fatalf("%+v %+v %+v", people, sessions, invites)
	}
	if _, ok := e.Use("cookie", "token", ""); ok {
		t.Error("a session of a passkey works")
	}
	for _, password := range []string{"", "Mac", word("Ada")} {
		_, err = e.signIn("Ada", password)
		want(t, err, ErrPassword)
	}
	_, err = e.First(t.Context(), "Eve", word("Eve"), laptop)
	want(t, err, ErrSetUp)

	// nobody can do more than before
	roles := map[string]Rights{}
	for _, r := range e.Roles() {
		roles[r.ID] = r.Rights
	}
	// but for Ask AI, which is new: a role that changes something gets its right
	for id, want := range map[string]Rights{"r-1": {Accounts: {See, Change}, Logs: {See}, Ask: {Use}}, "r-2": {Accounts: {See}}, "r-3": {Logs: {See}}} {
		if got := roles[id]; len(got) != len(want) || !slices.Equal(got[Accounts], want[Accounts]) || !slices.Equal(got[Logs], want[Logs]) || !slices.Equal(got[Ask], want[Ask]) {
			t.Errorf("%s = %v", id, got)
		}
	}

	// the file of before is kept, once
	e.restart()
	aside, _ := filepath.Glob(e.path + ".before-passwords-*")
	if len(aside) != 1 {
		t.Fatalf("copies: %v", aside)
	}
	raw, _ := os.ReadFile(aside[0])
	info, err := os.Stat(aside[0])
	if err != nil || string(raw) != oldFile() || info.Mode().Perm() != 0o600 {
		t.Errorf("the copy: %v %v", info, err)
	}

	// what an older version reads is still there, and nothing it stumbles over
	raw, _ = os.ReadFile(e.path)
	for _, part := range []string{`"version":1`, `"passkeys":[{"id":"ae4b3280e56e2faf"`, `"publicKey":"CQoL"`, `"backupState":true`, `"providers":["see","change"]`} {
		if !strings.Contains(string(raw), part) {
			t.Errorf("%s is gone", part)
		}
	}
	if strings.Contains(string(raw), `"sessions"`) {
		t.Error("the file has sessions an older version takes for damage")
	}

	// back in: the management key makes a link, and earlier links go on
	_, token, err := e.PasswordLink(Key(), "a1", time.Hour)
	e.must(err)
	in, err := e.open(token, word("Ada"))
	e.must(err)
	if !e.actor(in).Access.Owner {
		t.Error("Ada is no owner any more")
	}
	carol, err := e.open("link1", word("Carol"))
	e.must(err)
	if carol.Person.Role != Viewer {
		t.Errorf("Carol = %+v", carol.Person)
	}
	bob, err := e.open("link2", word("Bob"))
	e.must(err)
	if bob.Person.ID != "b1" || e.Passwordless() {
		t.Errorf("Bob = %+v", bob.Person)
	}
}

// 0.10 leaves out what it does not know when it writes the file. Then everyone
// needs a link again, and nobody is lost.
func TestComingBackFromAnOlderVersion(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	role := e.role("Accounts", Rights{Accounts: {See, Change}})
	e.join(e.actor(in), "Bob", Grant{Role: role})
	raw, err := os.ReadFile(e.path)
	e.must(err)
	doc := map[string]any{}
	e.must(json.Unmarshal(raw, &doc))
	delete(doc, "passwords")
	delete(doc, "password_sessions")
	doc["sessions"] = nil
	for _, one := range doc["people"].([]any) {
		delete(one.(map[string]any), "password")
	}
	raw, err = json.Marshal(doc)
	e.must(err)
	e.must(os.WriteFile(e.path, raw, 0o600))
	e.restart()
	people, _, _ := e.People()
	if _, _, err = e.State(); err != nil || len(people) != 2 || !e.Passwordless() || e.alive(in) {
		t.Fatalf("%v %+v", err, people)
	}
	for _, r := range e.Roles() {
		if r.ID == role && !slices.Equal(r.Rights[Accounts], []Act{See, Change}) {
			t.Errorf("the role lost rights: %v", r.Rights)
		}
	}
}

func TestSessionsAreBounded(t *testing.T) {
	e := newEnv(t)
	in := e.first()
	bob := e.join(e.actor(in), "Bob", Grant{Role: Viewer})
	list := []SignedIn{in}
	for range maxSessions {
		e.at = e.at.Add(time.Minute)
		more, err := e.signIn("Ada", word("Ada"))
		e.must(err)
		list = append(list, more)
	}
	if e.alive(list[0]) || !e.alive(list[1]) || !e.alive(list[maxSessions]) || !e.alive(bob) {
		t.Error("the wrong session made room")
	}
}

// Without the copy of the file as it was, the update does not happen: the
// file stays, the log says why, and the next start tries again.
func TestUpdateFromPasskeysWaitsForTheCopy(t *testing.T) {
	hook := logtest.NewLocal(log.StandardLogger())
	t.Cleanup(hook.Reset)
	e := newEnv(t)
	e.must(os.MkdirAll(filepath.Dir(e.path), 0o700))
	e.must(os.WriteFile(e.path, []byte(oldFile()), 0o600))
	// a folder where the copy goes: nothing can be written over it
	aside := e.path + ".before-passwords-" + e.at.UTC().Format("20060102T150405Z")
	e.must(os.MkdirAll(filepath.Join(aside, "acme"), 0o700))
	e.restart()

	if raw, _ := os.ReadFile(e.path); string(raw) != oldFile() {
		t.Errorf("the file was changed without a copy:\n%s", raw)
	}
	if _, _, err := e.State(); !errors.Is(err, ErrDamaged) {
		t.Errorf("state = %v, want %v", err, ErrDamaged)
	}
	_, err := e.First(t.Context(), "Eve", word("Eve"), laptop)
	want(t, err, ErrDamaged)
	var text strings.Builder
	for _, entry := range hook.AllEntries() {
		text.WriteString(entry.Message + "\n")
	}
	if !strings.Contains(text.String(), "could not be copied to "+aside) || strings.Contains(text.String(), "is kept as") {
		t.Errorf("the log:\n%s", text.String())
	}

	e.must(os.RemoveAll(aside))
	e.restart()
	if _, _, err := e.State(); err != nil {
		t.Errorf("state after the copy could be made = %v", err)
	}
	if raw, _ := os.ReadFile(aside); string(raw) != oldFile() {
		t.Errorf("the copy is not the file as it was")
	}
	if raw, _ := os.ReadFile(e.path); !strings.Contains(string(raw), `"passwords":true`) {
		t.Errorf("the file was not updated:\n%s", raw)
	}
}

// the log format of the gateway prints the text and a few fields it knows, so
// what the update did to which role has to be in the text
func TestUpdateFromPasskeysNamesRolesInTheLog(t *testing.T) {
	hook := logtest.NewLocal(log.StandardLogger())
	t.Cleanup(hook.Reset)
	e := newEnv(t)
	e.must(os.MkdirAll(filepath.Dir(e.path), 0o700))
	e.must(os.WriteFile(e.path, []byte(oldFile()), 0o600))
	e.restart()
	var text strings.Builder
	for _, entry := range hook.AllEntries() {
		text.WriteString(entry.Message + "\n")
	}
	aside, _ := filepath.Glob(e.path + ".before-passwords-*")
	if len(aside) != 1 {
		t.Fatalf("copies: %v", aside)
	}
	for _, want := range []string{`the role "More accounts" had different rights`, `the role "Only providers" had different rights`, `can change something: "Both".`, aside[0]} {
		if !strings.Contains(text.String(), want) {
			t.Errorf("the log doesn't say %q:\n%s", want, text.String())
		}
	}
	if strings.Contains(text.String(), `the role "Both" had`) {
		t.Errorf("a role that lost nothing is named:\n%s", text.String())
	}
}

// tab is one more sign-in of the browser that has the session of in.
func (e *env) tab(in SignedIn, name string) SignedIn {
	e.t.Helper()
	from := laptop
	from.Cookie = in.Cookie
	more, err := e.SignIn(e.t.Context(), name, word(name), from)
	e.must(err)
	return more
}

// The page keeps the token in the tab that signed in. A second tab signs in
// again and joins the session of the browser, so both go on.
func TestASecondTabJoinsTheSession(t *testing.T) {
	e := newEnv(t)
	first := e.first()
	second := e.tab(first, "Ada")
	if second.Cookie != first.Cookie || second.Session.ID != first.Session.ID || second.Token == first.Token {
		t.Fatal("the second tab did not get a token of its own in the same session")
	}
	_, sessions, _ := e.People()
	if len(sessions) != 1 || !e.alive(first) || !e.alive(second) {
		t.Fatalf("%d sessions, alive %v %v", len(sessions), e.alive(first), e.alive(second))
	}
	if _, ok := e.Peek(second.Cookie, second.Token); !ok {
		t.Error("the second tab cannot listen")
	}
	// neither works with the other half of somebody else, or without one
	bob := e.join(e.actor(first), "Bob", Grant{Role: Viewer})
	for _, bad := range [][2]string{{bob.Cookie, second.Token}, {second.Cookie, bob.Token}, {second.Cookie, ""}, {"", second.Token}} {
		if _, ok := e.Use(bad[0], bad[1], ""); ok {
			t.Errorf("%v works", bad)
		}
	}
	raw, err := os.ReadFile(e.path)
	e.must(err)
	for _, plain := range []string{first.Token, second.Token, first.Cookie} {
		if strings.Contains(string(raw), plain) {
			t.Error("the file has a secret")
		}
	}
	e.restart()
	if !e.alive(first) || !e.alive(second) {
		t.Error("a tab is out after a restart")
	}
	// one sign-out is for the browser
	e.must(e.SignOut(second.Cookie))
	if e.alive(first) || e.alive(second) {
		t.Error("a tab outlived the sign-out")
	}
}

// Only a live session of the same person is joined. Everything else is a
// session of its own, as before.
func TestOnlyTheSamePersonJoins(t *testing.T) {
	e := newEnv(t)
	ada := e.first()
	bob := e.join(e.actor(ada), "Bob", Grant{Role: Viewer})
	count := func() int {
		_, sessions, _ := e.People()
		return len(sessions)
	}
	// Bob at the browser Ada is signed in at
	other := e.tab(ada, "Bob")
	if other.Cookie == ada.Cookie || other.Session.Person != bob.Person.ID || count() != 3 {
		t.Fatal("Bob joined the session of Ada")
	}
	if who, _ := e.Use(ada.Cookie, other.Token, ""); who.Person.ID != "" {
		t.Error("the token of Bob works with the cookie of Ada")
	}
	// a cookie nobody has, and none
	for _, cookie := range []string{"", "made-up", ada.Token} {
		from := laptop
		from.Cookie = cookie
		in, err := e.SignIn(t.Context(), "Ada", word("Ada"), from)
		e.must(err)
		if in.Cookie == cookie || in.Session.ID == ada.Session.ID {
			t.Errorf("a sign-in with the cookie %q joined", cookie)
		}
	}
	// a wrong password adds nothing
	from := laptop
	from.Cookie = ada.Cookie
	before := count()
	_, err := e.SignIn(t.Context(), "Ada", word("Bob"), from)
	want(t, err, ErrPassword)
	raw, _ := os.ReadFile(e.path)
	if count() != before || strings.Contains(string(raw), "more_tokens_sha256") {
		t.Error("a refused sign-in left something")
	}
	// a session that is over
	e.at = e.at.Add(IdleTime)
	late := e.tab(ada, "Ada")
	if late.Cookie == ada.Cookie || e.alive(ada) {
		t.Error("a session that was over was joined")
	}
}

// A second tab has no time of its own.
func TestASecondTabEndsWithTheSession(t *testing.T) {
	e := newEnv(t)
	first := e.first()
	begun := e.at
	for e.at.Sub(begun) < MaxTime-IdleTime {
		e.at = e.at.Add(IdleTime - time.Hour)
		if !e.alive(first) {
			t.Fatal("the session ended early")
		}
	}
	second := e.tab(first, "Ada")
	if !second.Session.Begun.Equal(first.Session.Begun) {
		t.Fatalf("the second tab began at %v", second.Session.Begun)
	}
	e.at = begun.Add(MaxTime - time.Second)
	if !e.alive(second) || !e.alive(first) {
		t.Fatal("out before the longest time")
	}
	e.at = begun.Add(MaxTime)
	if e.alive(second) || e.alive(first) {
		t.Error("the second tab outlived the session")
	}

	// unused, both end together: one tab in use keeps the other
	first, err := e.signIn("Ada", word("Ada"))
	e.must(err)
	second = e.tab(first, "Ada")
	e.at = e.at.Add(IdleTime - time.Second)
	if !e.alive(first) {
		t.Fatal("out before the idle time")
	}
	e.at = e.at.Add(IdleTime - time.Second)
	if !e.alive(second) {
		t.Error("the tab that was not used is out while the session is in use")
	}
	e.at = e.at.Add(IdleTime)
	if e.alive(first) || e.alive(second) {
		t.Error("a tab outlived the idle time")
	}
}

// Whatever ends or changes a session does so for every tab of it.
func TestASecondTabHasNothingOfItsOwn(t *testing.T) {
	for name, end := range map[string]func(e *env, ada SignedIn, bob Actor){
		"removed": func(e *env, ada SignedIn, bob Actor) { _, err := e.Remove(e.actor(ada), bob.ID); e.must(err) },
		"switched off": func(e *env, ada SignedIn, bob Actor) {
			off := true
			_, err := e.Edit(e.actor(ada), bob.ID, Edit{Off: &off})
			e.must(err)
		},
		"signed out by an owner": func(e *env, ada SignedIn, bob Actor) {
			_, _, err := e.EndSessions(e.actor(ada), bob.ID, bob.Session, "")
			e.must(err)
		},
		"signed out from another device": func(e *env, ada SignedIn, bob Actor) {
			phone, err := e.signIn("Bob", word("Bob"))
			e.must(err)
			_, _, err = e.EndSessions(e.actor(phone), bob.ID, "", phone.Session.ID)
			e.must(err)
		},
		"a new password at another device": func(e *env, ada SignedIn, bob Actor) {
			phone, err := e.signIn("Bob", word("Bob"))
			e.must(err)
			_, err = e.ChangePassword(e.t.Context(), e.actor(phone), word("Bob"), word("Bob again"))
			e.must(err)
		},
		"a new password through a link": func(e *env, ada SignedIn, bob Actor) {
			_, token, err := e.PasswordLink(e.actor(ada), bob.ID, time.Hour)
			e.must(err)
			_, err = e.open(token, word("Bob again"))
			e.must(err)
		},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			ada := e.first()
			first := e.join(e.actor(ada), "Bob", Grant{Role: Viewer})
			second := e.tab(first, "Bob")
			end(e, ada, e.actor(second))
			if e.alive(first) || e.alive(second) {
				t.Errorf("alive: first %v, second %v", e.alive(first), e.alive(second))
			}
		})
	}

	// the rights are those of the person, for both
	e := newEnv(t)
	ada := e.first()
	first := e.join(e.actor(ada), "Bob", Grant{Role: Viewer})
	second := e.tab(first, "Bob")
	role := e.role("Accounts", Rights{Accounts: {See, Change}})
	_, err := e.Edit(e.actor(ada), first.Person.ID, Edit{Grant: &Grant{Role: role}})
	e.must(err)
	for _, tab := range []SignedIn{first, second} {
		if got := e.actor(tab).Access; !got.May(Accounts, Change) || got.May(Usage, See) {
			t.Errorf("a tab has the rights %+v", got.Rights)
		}
	}
	// a new password in one tab keeps the browser it was changed in
	_, err = e.ChangePassword(t.Context(), e.actor(second), word("Bob"), word("Bob again"))
	e.must(err)
	if !e.alive(first) || !e.alive(second) {
		t.Error("the browser the password was changed in is out")
	}
	// and a tab that comes after it joins with the new one only
	from := laptop
	from.Cookie = first.Cookie
	_, err = e.SignIn(t.Context(), "Bob", word("Bob"), from)
	want(t, err, ErrPassword)
	third, err := e.SignIn(t.Context(), "Bob", word("Bob again"), from)
	e.must(err)
	if third.Session.ID != first.Session.ID || !e.alive(third) {
		t.Error("a tab after the new password did not join")
	}
}

func TestTabsAreBounded(t *testing.T) {
	e := newEnv(t)
	tabs := []SignedIn{e.first()}
	for range maxTabs + 1 {
		tabs = append(tabs, e.tab(tabs[0], "Ada"))
	}
	for i, tab := range tabs {
		if got, want := e.alive(tab), i >= 2; got != want {
			t.Errorf("tab %d alive = %v", i, got)
		}
	}
	_, sessions, _ := e.People()
	if len(sessions) != 1 || 1+len(sessions[0].More) != maxTabs {
		t.Errorf("%d sessions with %d tokens", len(sessions), 1+len(sessions[0].More))
	}
	// a file with more than that was not written here
	raw, err := os.ReadFile(e.path)
	e.must(err)
	sum := `"` + hashed("x") + `"`
	e.must(os.WriteFile(e.path, []byte(strings.Replace(string(raw), `"more_tokens_sha256":[`, `"more_tokens_sha256":[`+sum+`,`, 1)), 0o600))
	e.restart()
	if _, _, err = e.State(); !errors.Is(err, ErrDamaged) {
		t.Errorf("state = %v", err)
	}
}

// A file of 0.10 and one of the build before tabs have one token a session.
func TestStoresFromBeforeTabsAreRead(t *testing.T) {
	t.Run("0.10", func(t *testing.T) {
		e := newEnv(t)
		e.must(os.MkdirAll(filepath.Dir(e.path), 0o700))
		e.must(os.WriteFile(e.path, []byte(oldFile()), 0o600))
		e.restart()
		_, token, err := e.PasswordLink(Key(), "a1", time.Hour)
		e.must(err)
		first, err := e.open(token, word("Ada"))
		e.must(err)
		second := e.tab(first, "Ada")
		e.restart()
		if second.Session.ID != first.Session.ID || !e.alive(first) || !e.alive(second) {
			t.Error("no two tabs on a file of 0.10")
		}
	})
	t.Run("c9aa4e721", func(t *testing.T) {
		raw, err := os.ReadFile(filepath.Join("testdata", "store-c9aa4e721.json"))
		if err != nil {
			t.Fatal(err)
		}
		e := newEnv(t)
		e.must(os.MkdirAll(filepath.Dir(e.path), 0o700))
		doc := strings.NewReplacer("ADACOOKIE", hashed("ada cookie"), "ADATOKEN", hashed("ada token"), "BOBCOOKIE", hashed("bob cookie"), "BOBTOKEN", hashed("bob token")).Replace(string(raw))
		e.must(os.WriteFile(e.path, []byte(doc), 0o600))
		e.restart()
		if _, _, err = e.State(); err != nil {
			t.Fatal(err)
		}
		ada := SignedIn{Cookie: "ada cookie", Token: "ada token"}
		bob := SignedIn{Cookie: "bob cookie", Token: "bob token"}
		if !e.alive(ada) || !e.alive(bob) {
			t.Fatal("the sessions of the file do not work")
		}
		kept, err := os.ReadFile(e.path)
		e.must(err)
		if string(kept) != doc {
			t.Error("reading the file changed it")
		}
		second := e.tab(ada, "Ada")
		e.restart()
		if second.Cookie != ada.Cookie || !e.alive(ada) || !e.alive(second) || !e.alive(bob) {
			t.Error("no two tabs on a file of c9aa4e721")
		}
		// what that build reads is where it was
		kept, err = os.ReadFile(e.path)
		e.must(err)
		if !strings.Contains(string(kept), `"token_sha256":"`+hashed("ada token")+`"`) || strings.Count(string(kept), "more_tokens_sha256") != 1 {
			t.Errorf("the file is not what an older build reads: %s", kept)
		}
	})
}
