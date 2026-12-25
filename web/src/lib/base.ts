// The folder the page is served from, "/admin" or what a proxy puts before it.
// Read from the address of this script: a <base> is refused by the content policy
const here = import.meta.url;
const at = here.lastIndexOf("/assets/");

export const base = import.meta.env?.PROD && at > 0 ? new URL(here.slice(0, at)).pathname : "/admin";
