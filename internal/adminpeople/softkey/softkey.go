// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

// Package softkey is a passkey device for tests, with a browser around it. It
// does what it is told, also what no real one would do, so that tests can send
// wrong answers. Nothing outside of tests uses it.
package softkey

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"

	"github.com/go-webauthn/webauthn/protocol/webauthncbor"
)

// Key is one passkey.
type Key struct {
	ID     []byte
	RPID   string
	Handle []byte
	// Counter goes up with each use, unless it is 0 like that of synced ones
	Counter uint32
	private *ecdsa.PrivateKey
}

// Device holds passkeys and visits Origin.
type Device struct {
	Origin string
	Keys   []*Key
	// Counting makes new keys count their uses
	Counting bool
	// Unverified answers without having checked who holds the device
	Unverified bool
	// Framed answers from inside a frame of another site
	Framed bool
	// RPID answers for this name, whatever was asked for
	RPID string
}

type options struct {
	PublicKey struct {
		Challenge string
		RPID      string `json:"rpId"`
		RP        struct{ ID string }
		User      struct{ ID string }
		Allow     []struct{ ID string } `json:"allowCredentials"`
		Exclude   []struct{ ID string } `json:"excludeCredentials"`
	} `json:"publicKey"`
}

var b64 = base64.RawURLEncoding

func read(raw any) (options, error) {
	var o options
	text, ok := raw.([]byte)
	if !ok {
		var err error
		if text, err = json.Marshal(raw); err != nil {
			return o, err
		}
	}
	return o, json.Unmarshal(text, &o)
}

func (d *Device) client(kind, challenge string) []byte {
	raw, _ := json.Marshal(map[string]any{"type": kind, "challenge": challenge, "origin": d.Origin, "crossOrigin": d.Framed})
	return raw
}

func (d *Device) data(rpID string, flags byte, counter uint32) []byte {
	if d.RPID != "" {
		rpID = d.RPID
	}
	sum := sha256.Sum256([]byte(rpID))
	flags |= 0x01 // someone is there
	if !d.Unverified {
		flags |= 0x04
	}
	return binary.BigEndian.AppendUint32(append(sum[:], flags), counter)
}

// Create makes a passkey and returns the browser's answer.
func (d *Device) Create(raw any) ([]byte, error) {
	o, err := read(raw)
	if err != nil {
		return nil, err
	}
	for _, one := range o.PublicKey.Exclude {
		for _, key := range d.Keys {
			if b64.EncodeToString(key.ID) == one.ID {
				return nil, errors.New("InvalidStateError")
			}
		}
	}
	private, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	handle, err := b64.DecodeString(o.PublicKey.User.ID)
	if err != nil {
		return nil, err
	}
	key := &Key{ID: make([]byte, 16), RPID: o.PublicKey.RP.ID, Handle: handle, private: private}
	_, _ = rand.Read(key.ID)
	if d.Counting {
		key.Counter = 1
	}
	point, err := private.PublicKey.Bytes()
	if err != nil {
		return nil, err
	}
	public, err := webauthncbor.Marshal(map[int]any{1: 2, 3: -7, -1: 1, -2: point[1:33], -3: point[33:]})
	if err != nil {
		return nil, err
	}
	data := append(d.data(key.RPID, 0x40, key.Counter), make([]byte, 16)...)
	data = binary.BigEndian.AppendUint16(data, uint16(len(key.ID)))
	data = append(append(data, key.ID...), public...)
	object, err := webauthncbor.Marshal(map[string]any{"fmt": "none", "attStmt": map[string]any{}, "authData": data})
	if err != nil {
		return nil, err
	}
	d.Keys = append(d.Keys, key)
	return key.answer(map[string]any{"clientDataJSON": b64.EncodeToString(d.client("webauthn.create", o.PublicKey.Challenge)), "attestationObject": b64.EncodeToString(object)})
}

func (k *Key) answer(response map[string]any) ([]byte, error) {
	id := b64.EncodeToString(k.ID)
	return json.Marshal(map[string]any{"id": id, "rawId": id, "type": "public-key", "response": response, "clientExtensionResults": map[string]any{}})
}

// Get answers with the newest passkey that fits.
func (d *Device) Get(raw any) ([]byte, error) {
	o, err := read(raw)
	if err != nil {
		return nil, err
	}
	for i := len(d.Keys) - 1; i >= 0; i-- {
		key := d.Keys[i]
		if key.RPID != o.PublicKey.RPID {
			continue
		}
		fits := len(o.PublicKey.Allow) == 0
		for _, one := range o.PublicKey.Allow {
			fits = fits || one.ID == b64.EncodeToString(key.ID)
		}
		if fits {
			return d.Sign(key, o.PublicKey.Challenge)
		}
	}
	return nil, errors.New("NotAllowedError")
}

// Sign answers a challenge with one key.
func (d *Device) Sign(key *Key, challenge string) ([]byte, error) {
	if key.Counter > 0 {
		key.Counter++
	}
	client, data := d.client("webauthn.get", challenge), d.data(key.RPID, 0, key.Counter)
	sum := sha256.Sum256(client)
	digest := sha256.Sum256(append(bytes.Clone(data), sum[:]...))
	signature, err := ecdsa.SignASN1(rand.Reader, key.private, digest[:])
	if err != nil {
		return nil, err
	}
	return key.answer(map[string]any{"clientDataJSON": b64.EncodeToString(client), "authenticatorData": b64.EncodeToString(data),
		"signature": b64.EncodeToString(signature), "userHandle": b64.EncodeToString(key.Handle)})
}

// Copy is the same device again, as it is now.
func (d *Device) Copy() *Device {
	out := *d
	out.Keys = nil
	for _, key := range d.Keys {
		one := *key
		out.Keys = append(out.Keys, &one)
	}
	return &out
}
