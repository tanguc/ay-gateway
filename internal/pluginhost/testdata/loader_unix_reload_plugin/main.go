package main

/*
#include <stdint.h>
#include <stdlib.h>

typedef struct {
	void* ptr;
	size_t len;
} tosun_buffer;

typedef int (*tosun_host_call_fn)(void*, const char*, const uint8_t*, size_t, tosun_buffer*);
typedef void (*tosun_host_free_fn)(void*, size_t);

typedef struct {
	uint32_t abi_version;
	void* host_ctx;
	tosun_host_call_fn call;
	tosun_host_free_fn free_buffer;
} tosun_host_api;

typedef int (*tosun_plugin_call_fn)(char*, uint8_t*, size_t, tosun_buffer*);
typedef void (*tosun_plugin_free_fn)(void*, size_t);
typedef void (*tosun_plugin_shutdown_fn)(void);

typedef struct {
	uint32_t abi_version;
	tosun_plugin_call_fn call;
	tosun_plugin_free_fn free_buffer;
	tosun_plugin_shutdown_fn shutdown;
} tosun_plugin_api;

extern int tosunPluginCall(char*, uint8_t*, size_t, tosun_buffer*);
extern void tosunPluginFree(void*, size_t);
extern void tosunPluginShutdown(void);

// Keep side-effecting constructors and mutable C state in hooks.c so cgo
// does not duplicate static definitions into both _cgo_export.c and main.cgo2.c.
extern const char* tosunTestMarker(void);
extern int tosunTestFailInit(void);
extern void tosunTestStoreHost(const void* host);
extern void tosunTestOnShutdown(void);
*/
import "C"

import (
	"strconv"
	"sync/atomic"
	"unsafe"
)

var shutdownCalls atomic.Int64

var failInit = C.tosunTestFailInit() != 0

//export tosun_plugin_init
func tosun_plugin_init(host *C.tosun_host_api, plugin *C.tosun_plugin_api) C.int {
	if plugin == nil {
		return 1
	}
	C.tosunTestStoreHost(unsafe.Pointer(host))
	if failInit {
		return 7
	}
	plugin.abi_version = 1
	plugin.call = C.tosun_plugin_call_fn(C.tosunPluginCall)
	plugin.free_buffer = C.tosun_plugin_free_fn(C.tosunPluginFree)
	plugin.shutdown = C.tosun_plugin_shutdown_fn(C.tosunPluginShutdown)
	return 0
}

//export tosunPluginCall
func tosunPluginCall(method *C.char, request *C.uint8_t, requestLen C.size_t, response *C.tosun_buffer) C.int {
	if response == nil {
		return 1
	}
	response.ptr = nil
	response.len = 0
	var body []byte
	if method != nil && C.GoString(method) == "test.shutdown_calls" {
		body = []byte(strconv.FormatInt(shutdownCalls.Load(), 10))
	} else {
		body = []byte(C.GoString(C.tosunTestMarker()))
	}
	ptr := C.CBytes(body)
	if ptr == nil {
		return 1
	}
	response.ptr = ptr
	response.len = C.size_t(len(body))
	_ = request
	_ = requestLen
	return 0
}

//export tosunPluginFree
func tosunPluginFree(ptr unsafe.Pointer, _ C.size_t) {
	if ptr != nil {
		C.free(ptr)
	}
}

//export tosunPluginShutdown
func tosunPluginShutdown() {
	shutdownCalls.Add(1)
	C.tosunTestOnShutdown()
}

func main() {}
