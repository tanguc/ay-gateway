package logging

import (
	"bytes"
	"testing"
	"time"
)

func TestRecordSharedRequestKeepsTheBodyWithoutACopy(t *testing.T) {
	keep := func(got *[]byte) func(int, time.Time, []byte, bool, bool) DeferredAPIRequest {
		return func(_ int, _ time.Time, captured []byte, _, _ bool) DeferredAPIRequest {
			*got = captured
			return func() []byte { return captured }
		}
	}
	body := []byte(`{"model":"claude"}`)

	var shared, copied []byte
	capture := NewDeferredAPICapture()
	if _, used, ok := capture.RecordSharedRequest(body, keep(&shared)); !ok || used != len(body) {
		t.Fatalf("RecordSharedRequest = %d, %v", used, ok)
	}
	if &shared[0] != &body[0] {
		t.Fatal("the shared body was copied")
	}
	if cap(shared) != len(shared) {
		t.Fatal("an append to the captured body could write into the request")
	}
	if got := capture.RenderAPIRequests(); !bytes.Equal(got, body) {
		t.Fatalf("rendered %q", got)
	}
	if _, _, ok := NewDeferredAPICapture().RecordRequest(body, keep(&copied)); !ok || &copied[0] == &body[0] {
		t.Fatal("RecordRequest must still copy, its callers may change the body")
	}

	var cut []byte
	limited := NewDeferredAPICapture()
	limited.requestBytes = MaxDeferredAPIRequestBodyBytes - 4
	if _, used, ok := limited.RecordSharedRequest(body, keep(&cut)); !ok || used != MaxDeferredAPIRequestBodyBytes || len(cut) != 4 || cap(cut) != 4 {
		t.Fatalf("limit: used %d ok %v len %d cap %d", used, ok, len(cut), cap(cut))
	}
}
