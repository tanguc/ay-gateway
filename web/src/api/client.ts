import { base } from "@/lib/base";
import { toast } from "@/lib/toast";
import { ApiError, isCode, wordsFor } from "./errors";
import { end, token, wrongHost } from "./session";

type Query = Record<string, string | number | boolean | string[] | undefined>;
type Options = { query?: Query; signal?: AbortSignal };

export function url(path: string, query?: Query) {
  const q = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === "") continue;
    for (const one of Array.isArray(value) ? value : [value]) q.append(name, String(one));
  }
  const text = q.toString();
  return `${base}/api${path}${text && `?${text}`}`;
}

/** One request, with the token of the session. Throws an ApiError unless it went well */
export async function send(method: string, path: string, body?: unknown, { query, signal }: Options = {}): Promise<Response> {
  let answer: Response;
  try {
    answer = await fetch(url(path, query), {
      method,
      signal,
      cache: "no-store",
      credentials: "same-origin",
      headers: { "X-Ay-Admin-Token": token(), ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw gone(method);
  }
  if (answer.headers.has("X-Ay-Audit-Warning")) {
    toast({ text: "The change is made, but History could not write it down.", tone: "warn" });
  }
  if (answer.ok) return answer;

  const data = await answer.json().catch(() => null);
  // a proxy answers for a gateway that is off
  if (!data && answer.status >= 502) throw gone(method);
  const wait = Number(data?.retry_after ?? answer.headers.get("Retry-After")) || undefined;
  const { code, message } = wordsFor(answer.status, data, wait);
  if (answer.status === 401 && code === "signed_out") end(true);
  if (answer.status === 421 && code === "unknown_host") wrongHost.set(message);
  throw new ApiError(answer.status, code, message, data ?? {}, wait);
}

function gone(method: string) {
  const { message } = wordsFor(0, { error: "unreachable" });
  return new ApiError(0, "unreachable", method === "GET" ? "The gateway does not answer." : message);
}

async function json<T>(method: string, path: string, body?: unknown, options?: Options): Promise<T> {
  const answer = await send(method, path, body, options);
  return answer.json().catch(() => {
    throw new ApiError(answer.status, "not_json", "The gateway gave an answer this page can't read.");
  }) as Promise<T>;
}

export const api = {
  get: <T>(path: string, options?: Options) => json<T>("GET", path, undefined, options),
  post: <T>(path: string, body: unknown = {}, options?: Options) => json<T>("POST", path, body, options),
  put: <T>(path: string, body: unknown, options?: Options) => json<T>("PUT", path, body, options),
  patch: <T>(path: string, body: unknown, options?: Options) => json<T>("PATCH", path, body, options),
  delete: <T>(path: string, options?: Options) => json<T>("DELETE", path, undefined, options),
};

/**
 * A net below events.ts, which says what changed within a second: what it does not know of is a minute old
 * at most. And these requests keep the session of somebody who only looks. TanStack Query stops in a hidden tab
 */
export const often = (query: { state: { error: Error | null } }) => (isCode(query.state.error, "unreachable") ? 10_000 : 60_000);

/** A name or an id as one part of a path */
export const part = encodeURIComponent;
