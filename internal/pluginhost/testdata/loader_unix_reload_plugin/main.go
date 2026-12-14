package main

/*
#include <stdint.h>
#include <stdlib.h>

typedef struct {
	void* ptr;
	size_t len;
} ay_buffer;

typedef int (*ay_host_call_fn)(void*, const char*, const uint8_t*, size_t, ay_buffer*);
typedef void (*ay_host_free_fn)(void*, size_t);

typedef struct {
	uint32_t abi_version;
	void* host_ctx;
	ay_host_call_fn call;
	ay_host_free_fn free_buffer;
} ay_host_api;

typedef int (*ay_plugin_call_fn)(char*, uint8_t*, size_t, ay_buffer*);
typedef void (*ay_plugin_free_fn)(void*, size_t);
typedef void (*ay_plugin_shutdown_fn)(void);

typedef struct {
	uint32_t abi_version;
	ay_plugin_call_fn call;
	ay_plugin_free_fn free_buffer;
	ay_plugin_shutdown_fn shutdown;
} ay_plugin_api;

extern int ayPluginCall(char*, uint8_t*, size_t, ay_buffer*);
extern void ayPluginFree(void*, size_t);
extern void ayPluginShutdown(void);

// Keep side-effecting constructors and mutable C state in hooks.c so cgo
// does not duplicate static definitions into both _cgo_export.c and main.cgo2.c.
extern const char* ayTestMarker(void);
extern int ayTestFailInit(void);
extern void ayTestStoreHost(const void* host);
extern void ayTestOnShutdown(void);
*/
import "C"

import (
	"strconv"
	"sync/atomic"
	"unsafe"
)

var shutdownCalls atomic.Int64

var failInit = C.ayTestFailInit() != 0

//export ay_plugin_init
func ay_plugin_init(host *C.ay_host_api, plugin *C.ay_plugin_api) C.int {
	if plugin == nil {
		return 1
	}
	C.ayTestStoreHost(unsafe.Pointer(host))
	if failInit {
		return 7
	}
	plugin.abi_version = 1
	plugin.call = C.ay_plugin_call_fn(C.ayPluginCall)
	plugin.free_buffer = C.ay_plugin_free_fn(C.ayPluginFree)
	plugin.shutdown = C.ay_plugin_shutdown_fn(C.ayPluginShutdown)
	return 0
}

//export ayPluginCall
func ayPluginCall(method *C.char, request *C.uint8_t, requestLen C.size_t, response *C.ay_buffer) C.int {
	if response == nil {
		return 1
	}
	response.ptr = nil
	response.len = 0
	var body []byte
	if method != nil && C.GoString(method) == "test.shutdown_calls" {
		body = []byte(strconv.FormatInt(shutdownCalls.Load(), 10))
	} else {
		body = []byte(C.GoString(C.ayTestMarker()))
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

//export ayPluginFree
func ayPluginFree(ptr unsafe.Pointer, _ C.size_t) {
	if ptr != nil {
		C.free(ptr)
	}
}

//export ayPluginShutdown
func ayPluginShutdown() {
	shutdownCalls.Add(1)
	C.ayTestOnShutdown()
}

func main() {}
