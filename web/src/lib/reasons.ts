// Why a request failed or was refused, by the codes of the gateway. The Logs page
// and the live view say it with the same words.

const refusals: Record<string, string> = {
  client_key_paused: "Key paused",
  client_key_expired: "Key expired",
  client_key_replaced: "Old key",
  client_key_not_listed: "Key not known",
  client_key_revoked: "Key revoked",
  model_not_allowed: "Model not allowed",
  live_not_allowed: "Live voice not allowed",
  requests_per_minute_reached: "Too many in a minute",
  daily_token_limit_reached: "Limit reached",
  monthly_token_limit_reached: "Limit reached",
  token_count_unavailable: "Use could not be counted",
};
const faults: Record<string, string> = {
  limit_reached: "Account at its limit",
  rate_limited: "Asked to slow down",
  sign_in: "Account signed out",
  needs_verification: "Account to be verified",
  plan_ended: "Plan ended",
  payment: "Payment needed",
  forbidden: "Not allowed there",
  timeout: "No answer in time",
  overloaded: "Provider too busy",
  server_error: "Provider down",
  network: "No connection",
  invalid_request: "Request not accepted",
  no_account: "No account free",
  unknown_model: "Unknown model",
  model_unclear: "Model not clear",
  key_rule: "Rule of the key",
};

/** In two or three words. code says which rule of the key it was */
export function reason(kind = "", code = ""): string {
  if (kind === "key_rule" && Object.hasOwn(refusals, code)) return refusals[code]!;
  return Object.hasOwn(faults, kind) ? faults[kind]! : "Another fault";
}

/** For a place that has one code for both, as the live requests do */
export const reasonOf = (code = "") => (code === "canceled" ? "Cut off" : Object.hasOwn(refusals, code) ? reason("key_rule", code) : reason(code));
