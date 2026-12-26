import { span } from "@/lib/format";

/** A refusal of the gateway. `code` is for the program, `message` is what a page shows */
export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** the whole answer, some codes have more fields */
    readonly data: Record<string, unknown> = {},
    /** seconds */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export function isCode(e: unknown, ...codes: string[]): e is ApiError {
  return e instanceof ApiError && codes.includes(e.code);
}

// Only codes whose text from the gateway is not enough on a page. Everything
// else shows the message of the gateway. Pages can add their own with say().
/** What the gateway says to 403 no_right, for a field that is closed before it is sent */
export const noRight = "Your role does not allow this.";

const words: Record<string, string> = {
  unreachable: "The gateway does not answer. This change may or may not be saved, so look again once it is back.",
  other_site: "The gateway only takes this from its own page.",
  no_right: noRight,
  body_missing: "The gateway did not get the whole request in time. Try again.",
  invalid_body: "The gateway could not read this request. Reload the page, it may be older than the gateway.",
  too_many_changes: "Too many changes at once. Nothing was changed. Try again in a few minutes. Signing someone out still works.",
  busy: "The gateway checks other passwords right now. Try again in a moment.",
  people_damaged: "The people can't be read. Only the admin key works until this is fixed.",
  password_missing: "Type your password.",
  key_missing: "Type the admin key.",
  invalid_password: "At least 12 characters, and 256 at most. A sentence is fine.",
  link_over: "This link has ended.",
  slow_down: "Too many tries. Wait 10 minutes, then open the link again.",

  invalid_name: "Use lower-case letters, digits, dashes and underscores. Start with a letter or a digit. It can't look like a key.",
  name_in_use: "This name is taken. Pick another one.",
  name_mismatch: "That is not the name.",
  no_accounts: "Pick at least one account.",
  unknown_account: "One of these accounts is gone. Look at the list again.",
  unsupported_account: "One of these accounts can't be used here.",
  account_gone: "This account is gone.",
  choose_person: "Say who gets it.",
  unknown_person: "One of these people is gone or switched off. Look at the list again.",
  code_over: "This code is over. Type ay connect on the computer again.",
  not_found: "This is gone. Someone may have removed it.",
  nothing_changed: "Nothing is changed yet.",
  protected: "This key was made elsewhere, so type its name to confirm.",
  gateway_key: "This is the gateway's own key. Local tools use it, so it can't be changed here.",
  first_key: "This is the gateway's own key. It can't do that.",
  last_client_key: "This is the only key. Without one the gateway would answer everybody, so it stays. Make another key first.",
  key_list_changed: "The list of keys changed in the meantime. Nothing was saved. Look at it again.",
  key_moved: "The list changed in the meantime. Nothing was saved. Look at it again.",
  reach_changed: "Who can use this changed in the meantime. Nothing was saved. Look at it again.",
  account_scope_inactive: "The access rules are not running, so keys can't be changed. Start them first.",
  invalid_account_scope: "The access rules in the config file are not valid. Nothing was saved.",
  unsupported_config: "The config file has a form this page can't change. Nothing was saved.",
  unsafe_change: "This would have opened more than you asked for, so the gateway refused it. Nothing was saved.",
  config_changed: "The settings changed since you looked. Nothing was saved. Look at them again.",
  invalid_config: "The config file is broken, so nothing can be saved. Put the running settings back first.",
  not_applied: "The gateway did not take the change. Its log says why.",
  not_confirmed: "This is saved, but the running gateway did not confirm it. Look again before you rely on it.",
  revoke_not_confirmed: "The key is revoked in the file, but the running gateway did not confirm it. It may still work until a restart.",
  write_failed: "The gateway can't write its config file. Nothing was saved.",
  not_saved: "The gateway could not save this.",
  read_failed: "The gateway can't read this from its disk. Its log says why.",
  invalid_order: "Pick how the accounts take turns.",
  invalid_shares: "The shares must be whole numbers that add up to 100.",
  mixed_scopes: "These accounts belong to groups that stay apart, so one key can't have them all. Take some out.",
  followed: "Other keys use the same accounts as this one. Give them accounts of their own first.",
  follows_another: "That key follows another one itself. Pick a key with accounts of its own.",
  follows_itself: "A key can't follow itself. Pick another key.",
  nothing_to_undo: "There is nothing left to undo.",
  undo_outdated: "The accounts from before are gone or have changed since, so this can't be undone. Pick them by hand.",
  undo_expired: "This change is more than 7 days old, so it can't be taken back any more.",
  daily_limit: "You asked as much as is allowed in a day. Try again tomorrow.",
  answer_running: "One answer at a time. Stop the running one first.",
};

// The gateway says these for the key, the account or the person at
// hand, which is more than one text here could. These are for an answer without one.
const unless: Record<string, string> = {
  ask_key_owner_only: "Ask AI runs on this, and what answers for it reads everybody's questions. So only an owner changes it.",
  owner_only: "Only an owner may do this, or the admin key.",
  equal_rights: "This person may do as much as you, so only an owner can change their role or make a link for a new password for them.",
  equal_role: "You have this role yourself, or someone who may do as much as you has it. Only an owner can change it.",
  sees_all_usage: "This key sees the usage of everyone, so only an owner makes, renews or names a key for it.",
};

export function wordsFor(status: number, body: unknown, retryAfter?: number): { code: string; message: string } {
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const code = typeof data.error === "string" ? data.error : "";
  const said = typeof data.message === "string" ? data.message : "";
  if (code === "locked") {
    return { code, message: `Too many wrong tries. This device waits ${retryAfter ? span(retryAfter) : "30 minutes"}.` };
  }
  if (code === "too_many_checks") return { code, message: `Too many checks in a row. Try again in ${retryAfter ? span(retryAfter) : "a minute"}.` };
  if (Object.hasOwn(words, code)) return { code, message: words[code]! };
  return { code, message: said || unless[code] || `The gateway answered with an error (${status}).` };
}

/** The text of any error for a person */
export function say(e: unknown, own: Record<string, string> = {}): string {
  if (e instanceof ApiError) return Object.hasOwn(own, e.code) ? own[e.code]! : e.message;
  return "Something on this page went wrong. Reload it and try again.";
}
