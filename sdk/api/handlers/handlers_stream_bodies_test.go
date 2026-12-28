package handlers

import "testing"

type initBodyPolicyHost struct {
	handlerInterceptorTestHost
	wants bool
}

func (h *initBodyPolicyHost) StreamChunkHeaderInitIncludesRequestBody() bool { return h.wants }

func TestStreamHeaderInitBodies(t *testing.T) {
	original, body := []byte("original"), []byte("body")
	for name, host := range map[string]PluginInterceptorHost{
		"host without a say": &handlerInterceptorTestHost{},
		"plugin wants them":  &initBodyPolicyHost{wants: true},
	} {
		gotOriginal, gotBody := streamHeaderInitBodies(host, original, body)
		if string(gotOriginal) != "original" || string(gotBody) != "body" {
			t.Fatalf("%s: %q %q", name, gotOriginal, gotBody)
		}
		if &gotOriginal[0] == &original[0] || &gotBody[0] == &body[0] {
			t.Fatalf("%s: the plugin could change the request", name)
		}
	}
	if gotOriginal, gotBody := streamHeaderInitBodies(&initBodyPolicyHost{}, original, body); gotOriginal != nil || gotBody != nil {
		t.Fatalf("no plugin wants them: %q %q", gotOriginal, gotBody)
	}
}
