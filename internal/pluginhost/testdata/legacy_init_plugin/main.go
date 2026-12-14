// a plugin built before 0.2.0: it exports tosun_plugin_init, not ay_plugin_init.
// compat: delete with the tosun_plugin_init fallback of the loader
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

extern int legacyPluginCall(char*, uint8_t*, size_t, ay_buffer*);
extern void legacyPluginFree(void*, size_t);
extern void legacyPluginShutdown(void);
*/
import "C"

import "unsafe"

//export tosun_plugin_init
func tosun_plugin_init(host *C.ay_host_api, plugin *C.ay_plugin_api) C.int {
	if plugin == nil {
		return 1
	}
	plugin.abi_version = 1
	plugin.call = C.ay_plugin_call_fn(C.legacyPluginCall)
	plugin.free_buffer = C.ay_plugin_free_fn(C.legacyPluginFree)
	plugin.shutdown = C.ay_plugin_shutdown_fn(C.legacyPluginShutdown)
	return 0
}

//export legacyPluginCall
func legacyPluginCall(method *C.char, request *C.uint8_t, requestLen C.size_t, response *C.ay_buffer) C.int {
	if response == nil {
		return 1
	}
	body := []byte("legacy")
	response.ptr = C.CBytes(body)
	response.len = C.size_t(len(body))
	return 0
}

//export legacyPluginFree
func legacyPluginFree(ptr unsafe.Pointer, _ C.size_t) {
	if ptr != nil {
		C.free(ptr)
	}
}

//export legacyPluginShutdown
func legacyPluginShutdown() {}

func main() {}
