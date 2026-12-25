import type { Page } from "playwright-core";

export type Shot = {
  name: string;
  path: string;
  /** flags of the mock server */
  mock?: string;
  sizes?: ("wide" | "middle" | "phone")[];
  act?: (page: Page, size: string) => Promise<unknown>;
  wait?: number;
};

// the path the page is used for first: a key for one app, with one account, two models and a limit
async function fillKey(page: Page) {
  await page.getByLabel("Name", { exact: true }).fill("shop-prod");
  await page.getByLabel("Which app is it for?").selectOption("My own app");
  await page.getByLabel("What is your app called?").fill("Shop");
  await page.getByRole("checkbox", { name: /^claude-personal/ }).click();
  await page.getByRole("button", { name: "Pick models" }).click();
  await page.getByRole("checkbox", { name: /^claude-sonnet-5-6/ }).click();
  await page.getByRole("checkbox", { name: /^claude-haiku-5-5/ }).click();
  await page.getByLabel("Tokens a day").fill("20 million");
}
async function makeKey(page: Page) {
  await fillKey(page);
  await page.getByRole("button", { name: "Make the key" }).click();
  await page.getByLabel("Your password").fill("example-password");
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("dialog", { name: "Key for shop-prod" }).getByText("The gateway keeps no readable copy", { exact: false }).waitFor();
}
const inKey = (name: string, then?: (page: Page) => Promise<unknown>) => async (page: Page) => {
  await page.getByRole("button", { name, exact: true }).filter({ visible: true }).click();
  await then?.(page);
};
const report = "/keys/nightly-report";

const button = (name: string) => (page: Page) => page.getByRole("button", { name }).click();

const client = "/accounts/one?id=claude-client.json";
const bought = "/accounts/one?id=openai-compatibility%2F0";
const signIn = (what: string) => async (page: Page) => {
  await page.getByRole("radio", { name: new RegExp(`^${what}`) }).click();
  await page.getByLabel("Your password").fill("example-password");
  await button("Next")(page);
  await page.getByRole("heading", { name: `Sign in to ${what}` }).waitFor();
};
const newKey = (key: string) => async (page: Page) => {
  await page.getByRole("radio", { name: /^A key you bought/ }).click();
  await button("Next")(page);
  await page.getByLabel("Name", { exact: true }).fill("acme-ai-2");
  await page.getByLabel("Address").fill("https://api.acme.test/v1");
  await page.getByLabel("Key", { exact: true }).fill(key);
  await button("Check it")(page);
  await page.getByText(/It answers|does not take this key|not a list of models/).waitFor();
};

// Add the screens of a page here, one per state of the design
export const shots: Shot[] = [
  { name: "overview", path: "" },
  { name: "overview-fine", path: "", mock: "fine", sizes: ["wide"] },
  { name: "overview-open", path: "", mock: "open" },
  { name: "overview-bad", path: "", mock: "bad" },
  { name: "overview-back", path: "", mock: "bad", act: button("Put back the running settings") },
  {
    name: "overview-back-wrong",
    path: "",
    mock: "bad",
    act: async (page) => {
      await button("Put back the running settings")(page);
      await page.getByLabel("Your password").fill("not this one");
      await page.getByRole("button", { name: "Put them back" }).click();
      await page.getByRole("alert").filter({ hasText: "That is not your password" }).waitFor();
    },
  },
  { name: "overview-off", path: "", mock: "off" },
  { name: "overview-loading", path: "", mock: "slow", wait: 1000 },
  { name: "overview-empty", path: "", mock: "empty" },
  { name: "down", path: "", mock: "down" },
  { name: "overview-viewer", path: "", mock: "viewer", sizes: ["wide", "phone"] },
  { name: "overview-adminkey", path: "", mock: "adminkey", sizes: ["wide"] },
  { name: "search", path: "", act: (page) => page.keyboard.press("ControlOrMeta+k") },
  { name: "menu", path: "", sizes: ["middle", "phone"], act: (page, size) => page.getByRole("button", { name: size === "phone" ? "More" : "Menu" }).click() },
  { name: "ask", path: "", act: (page) => page.keyboard.press("ControlOrMeta+j") },
  { name: "not-allowed", path: "/settings", mock: "viewer", sizes: ["wide"] },
  { name: "not-found", path: "/nothing/here/at/all", sizes: ["wide"] },
  { name: "banner", path: "/usage", mock: "bad" },
  { name: "sign-in", path: "", mock: "out" },
  { name: "sign-in-away", path: "", mock: "out,away", sizes: ["phone"] },
  { name: "sign-in-key", path: "", mock: "out", act: button("Admin key") },
  {
    name: "sign-in-wrong",
    path: "",
    mock: "out",
    act: async (page) => {
      await page.getByLabel("User name").fill("alex");
      await page.getByLabel("Password", { exact: true }).fill("not this one");
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("alert").waitFor();
    },
  },
  { name: "sign-in-forgot", path: "", mock: "out", act: button("I forgot my password") },
  { name: "sign-in-first", path: "", mock: "first" },
  {
    name: "sign-in-owner",
    path: "",
    mock: "first",
    act: async (page) => {
      await page.getByLabel("Admin key").fill("example-admin-key");
      await page.getByRole("button", { name: "Next" }).click();
      await page.getByText("Step 2 of 2").waitFor();
    },
  },
  { name: "sign-in-blocked", path: "", mock: "out,blocked:no_owner" },
  { name: "sign-in-blocked-https", path: "", mock: "out,blocked:no_https", sizes: ["wide"] },
  { name: "join", path: "#join=example", mock: "out" },
  { name: "join-reset", path: "#join=reset", mock: "out", sizes: ["wide"] },
  { name: "join-ended", path: "#join=over", mock: "out", sizes: ["wide"] },
  { name: "usage-days", path: "/usage" },
  { name: "usage-apps", path: "/usage?by=app", sizes: ["wide", "phone"] },
  { name: "usage-account", path: "/usage?by=account&days=90&show=requests", sizes: ["wide"] },
  { name: "usage-hover", path: "/usage", sizes: ["wide"], act: (page) => page.locator(".cbb").nth(20).hover() },
  { name: "usage-drill", path: "/usage", sizes: ["wide", "phone"], act: (page) => page.getByRole("button", { name: "laptop", exact: true }).click() },
  { name: "usage-day", path: "/usage", act: (page) => page.getByRole("button", { name: /^22 Dec/ }).click() },
  { name: "usage-today", path: "/usage?days=1", sizes: ["wide", "phone"] },
  { name: "usage-hours-gone", path: "/usage?day=2026-11-02", sizes: ["wide"] },
  { name: "usage-nothing", path: "/usage?key=nobody", sizes: ["wide", "phone"] },
  { name: "usage-empty", path: "/usage", mock: "empty", sizes: ["wide"] },
  { name: "usage-loading", path: "/usage", mock: "slow", wait: 1200, sizes: ["wide", "phone"] },
  { name: "usage-away", path: "/usage", mock: "down", wait: 1500, sizes: ["wide", "phone"] },
  { name: "usage-many", path: "/usage", mock: "many" },
  { name: "usage-work", path: "/usage?tab=work&who=laptop" },
  { name: "usage-work-account", path: "/usage?tab=work&by=account&days=7", sizes: ["wide"] },
  { name: "usage-work-empty", path: "/usage?tab=work", mock: "empty", sizes: ["wide"] },
  { name: "usage-limits", path: "/usage?tab=limits" },
  { name: "usage-limits-5h", path: "/usage?tab=limits", sizes: ["wide"], act: button("5 hours") },
  { name: "usage-limits-many", path: "/usage?tab=limits", mock: "many", sizes: ["middle", "phone"] },
  { name: "usage-limits-empty", path: "/usage?tab=limits", mock: "empty", sizes: ["wide"] },
  { name: "usage-live", path: "/usage/live" },
  { name: "usage-live-model", path: "/usage/live", sizes: ["wide"], act: button("Model") },
  { name: "usage-live-quiet", path: "/usage/live", mock: "quiet", sizes: ["wide", "phone"] },
  { name: "usage-live-again", path: "/usage/live", mock: "lost", sizes: ["wide", "phone"] },
  { name: "usage-live-stopped", path: "/usage/live", mock: "stopped", sizes: ["wide", "phone"] },
  { name: "usage-live-full", path: "/usage/live", mock: "full", sizes: ["wide", "phone"] },
  { name: "usage-live-many", path: "/usage/live", mock: "many", sizes: ["wide", "phone"] },
  { name: "models-all", path: "/models" },
  { name: "models-key", path: "/models?key=acme-ci" },
  { name: "models-key-none", path: "/models?key=photo-tagger", sizes: ["wide"], act: (page) => page.getByRole("button", { name: "Sonnet 5.6" }).waitFor() },
  { name: "models-empty", path: "/models", mock: "empty", sizes: ["wide", "phone"] },
  { name: "models-loading", path: "/models", mock: "slow", wait: 1200, sizes: ["wide"] },
  { name: "models-manager", path: "/models?model=claude-sonnet-5-6", mock: "manager", sizes: ["wide"] },
  { name: "models-bad", path: "/models", mock: "bad", sizes: ["wide"] },
  { name: "models-many", path: "/models", mock: "many" },
  { name: "model-sheet", path: "/models?model=claude-sonnet-5-6" },
  { name: "model-left-out", path: "/models?model=claude-haiku-5-5", sizes: ["wide", "phone"] },
  { name: "model-many", path: "/models?model=vendor%2Fmodel-490", mock: "many", sizes: ["wide", "phone"] },
  {
    name: "model-move",
    path: "/models?model=claude-sonnet-5-6",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByLabel("New name").fill("smart");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByText("smart already means Opus 5.6").waitFor();
    },
  },
  {
    name: "model-wrong-name",
    path: "/models?model=claude-sonnet-5-6",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("New name").fill("gpt-6-luna");
      await page.getByRole("button", { name: "Add" }).click();
    },
  },
  {
    name: "model-refused",
    path: "/models?model=gpt-6-luna-mini",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("New name").fill("tiny");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Confirm" }).click();
      // the mock takes one confirmation for one request
      await page.getByText("codex-work").first().waitFor();
      await page.waitForFunction(() => document.querySelector<HTMLInputElement>("input[type=password]")?.value === "");
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Confirm" }).click();
      await page.getByRole("alert").filter({ hasText: "codex-personal" }).waitFor();
    },
  },
  { name: "routing-turn", path: "/routing?model=gpt-6-luna" },
  { name: "routing-share", path: "/routing?model=gpt-6-luna", act: (page) => page.getByRole("radio", { name: "By share" }).click() },
  { name: "routing-refused", path: "/routing?key=photo-tagger&model=claude-sonnet-5-6", sizes: ["wide", "phone"] },
  {
    name: "routing-wrong",
    path: "/routing",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByLabel("Try again, times").fill("99");
      await page.getByRole("button", { name: "Save" }).click();
    },
  },
  {
    name: "routing-save",
    path: "/routing",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Rank of codex-work").selectOption("Low");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Confirm" }).click();
      await page.getByText("Saved. It works from the next request on.").waitFor();
    },
  },
  { name: "routing-loading", path: "/routing", mock: "slow", wait: 1200, sizes: ["wide"] },
  { name: "routing-empty", path: "/routing", mock: "empty", sizes: ["wide"] },
  { name: "routing-bad", path: "/routing", mock: "bad", sizes: ["wide", "phone"] },
  { name: "routing-manager", path: "/routing", mock: "manager", sizes: ["wide"] },

  { name: "keys", path: "/keys" },
  { name: "keys-bad", path: "/keys", mock: "bad" },
  { name: "keys-empty", path: "/keys", mock: "empty", sizes: ["wide", "phone"] },
  { name: "keys-loading", path: "/keys", mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "keys-down", path: "/keys", mock: "down", sizes: ["wide", "phone"] },
  { name: "keys-open", path: "/keys", mock: "open,paused", sizes: ["wide", "phone"] },
  { name: "keys-many", path: "/keys", mock: "many", sizes: ["wide"] },
  { name: "keys-odd", path: "/keys", mock: "odd" },
  { name: "keys-manager", path: "/keys", mock: "manager", sizes: ["wide"] },
  { name: "keys-viewer", path: "/keys", mock: "viewer", sizes: ["wide"] },
  { name: "keys-none", path: "/keys", sizes: ["wide", "phone"], act: (page) => page.getByLabel("Search keys").fill("nobody") },
  {
    name: "keys-bulk",
    path: "/keys",
    sizes: ["wide", "middle"],
    act: async (page) => {
      await page.getByRole("checkbox", { name: "Select laptop" }).click();
      await page.getByRole("checkbox", { name: "Select bot" }).click();
    },
  },
  {
    name: "keys-bulk-limits",
    path: "/keys",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("checkbox", { name: "Select all keys shown" }).click();
      await page.getByRole("button", { name: "Set a limit" }).click();
    },
  },
  { name: "keys-new", path: "/keys?new" },
  { name: "keys-new-filled", path: "/keys?new", act: fillKey },
  { name: "keys-new-missing", path: "/keys?new", sizes: ["wide", "phone"], act: button("Make the key") },
  { name: "keys-new-find", path: "/keys?new", sizes: ["wide", "phone"], act: (page) => page.getByLabel("Find an account by name").fill("work") },
  {
    name: "keys-new-pool",
    path: "/keys?new",
    act: async (page) => {
      await page.getByRole("button", { name: "A pool" }).click();
      await page.getByRole("radio", { name: /^work/ }).click();
    },
  },
  { name: "key-secret", path: "/keys?new", act: makeKey },
  { name: "key-secret-lost", path: "/keys?new", mock: "lost", sizes: ["wide", "phone"], act: makeKey },
  {
    name: "key-secret-hand",
    path: "/keys?new",
    act: async (page) => {
      await makeKey(page);
      await page.getByRole("button", { name: "Myself" }).click();
    },
  },
  {
    name: "key-made",
    path: "/keys?new",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await makeKey(page);
      await page.getByRole("button", { name: "I saved the key" }).click();
      await page.getByRole("link", { name: "shop-prod" }).filter({ visible: true }).click();
      await page.getByRole("heading", { name: "shop-prod" }).waitFor();
    },
  },
  { name: "key-detail", path: report },
  { name: "key-detail-bad", path: report, mock: "bad", sizes: ["wide", "phone"] },
  { name: "key-detail-odd", path: "/keys/protected-key", mock: "odd" },
  { name: "key-detail-gone", path: "/keys/nobody", sizes: ["wide"] },
  { name: "key-detail-loading", path: report, mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "key-detail-down", path: report, mock: "down", sizes: ["wide"] },
  { name: "key-detail-overlap", path: report, mock: "overlap", sizes: ["wide", "phone"] },
  { name: "key-detail-unnamed", path: "/keys/unnamed%3A1f4e77d0", sizes: ["wide", "phone"] },
  { name: "key-name", path: "/keys/unnamed%3A1f4e77d0", sizes: ["wide", "phone"], act: button("Give it a name") },
  { name: "key-accounts", path: report, act: inKey("Change access") },
  {
    name: "key-accounts-undo",
    path: report,
    act: inKey("Change access", async (page) => {
      await page.getByRole("button", { name: "Accounts", exact: true }).click();
      await page.getByRole("checkbox", { name: /^codex-work/ }).click();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("The accounts changed just now").waitFor();
    }),
  },
  { name: "key-edit", path: "/keys/acme-ci", act: inKey("Edit") },
  { name: "key-usage-access", path: report, act: inKey("Change what it sees", (page) => page.getByRole("radio", { name: /^All usage/ }).click()) },
  { name: "key-renew", path: `${report}?renew` },
  {
    name: "key-renewed",
    path: `${report}?renew`,
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the new key" }).click();
      await page.getByRole("dialog", { name: "New key for nightly-report" }).waitFor();
    },
  },
  {
    name: "key-renew-refused",
    path: `${report}?renew`,
    mock: "manager,sees",
    act: async (page) => {
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the new key" }).click();
      await page.getByRole("dialog", { name: /^You can't renew/ }).waitFor();
    },
  },
  { name: "key-own", path: "/keys/unnamed%3A86f4aa10?renew" },
  { name: "key-own-named", path: "/keys/gateway?renew", mock: "named", sizes: ["wide"], act: button("Go on") },
  { name: "key-pause", path: report, sizes: ["wide", "phone"], act: inKey("Pause") },
  { name: "key-revoke", path: report, act: inKey("Revoke") },
  { name: "key-revoke-admin", path: report, mock: "adminkey", sizes: ["wide"], act: inKey("Revoke") },
  {
    name: "key-revoke-wrong",
    path: report,
    act: inKey("Revoke", async (page) => {
      await page.getByLabel("Type nightly-report to confirm").fill("nightly-report");
      await page.getByLabel("Your password").fill("not this one");
      await page.getByRole("button", { name: "Revoke key" }).click();
      await page.getByRole("alert").filter({ hasText: "That is not your password" }).waitFor();
    }),
  },

  // accounts
  { name: "accounts", path: "/accounts" },
  { name: "accounts-many", path: "/accounts", mock: "many", wait: 900 },
  { name: "accounts-empty", path: "/accounts", mock: "empty" },
  { name: "accounts-loading", path: "/accounts", mock: "slow", wait: 1000 },
  { name: "accounts-down", path: "/accounts", mock: "down" },
  { name: "accounts-bad", path: "/accounts", mock: "bad" },
  { name: "accounts-manager", path: "/accounts", mock: "manager", sizes: ["wide", "phone"] },
  { name: "accounts-viewer", path: "/accounts", mock: "viewer", sizes: ["wide"] },
  { name: "account-detail", path: client },
  { name: "account-detail-manager", path: client, mock: "manager", sizes: ["wide", "phone"] },
  { name: "account-detail-bad", path: client, mock: "bad", sizes: ["wide"] },
  { name: "account-detail-loading", path: client, mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "account-detail-gone", path: "/accounts/one?id=nobody.json", sizes: ["wide", "phone"] },
  { name: "account-odd", path: "/accounts/one?id=many-1.json", mock: "many" },
  { name: "account-out", path: "/accounts/one?id=copilot-work.json&signin" },
  { name: "account-key", path: bought },
  { name: "account-is-off", path: "/accounts/one?id=claude%2F0", sizes: ["wide", "phone"] },
  { name: "account-add", path: "/accounts?add" },
  { name: "account-add-sign", path: "/accounts?add", act: signIn("Claude") },
  { name: "account-add-code", path: "/accounts?add", act: signIn("Kimi"), sizes: ["phone"] },
  {
    name: "account-add-name",
    path: "/accounts?add",
    act: async (page) => {
      await signIn("Claude")(page);
      const link = await page.getByRole("link", { name: "Open the sign-in page" }).getAttribute("href");
      await page.getByLabel("Address of the last page").fill(`http://localhost:54545/callback?code=example&state=${new URL(link!).searchParams.get("state")}`);
      await button("Next")(page);
      await page.getByLabel("Name", { exact: true }).fill("claude-dana");
      await page.getByRole("radio", { name: /^work/ }).click();
    },
  },
  {
    name: "account-add-sign-wrong",
    path: "/accounts?add",
    sizes: ["wide"],
    act: async (page) => {
      await signIn("Codex")(page);
      await page.getByLabel("Address of the last page").fill("https://example.com/");
      await button("Next")(page);
      await page.getByRole("alert").waitFor();
    },
  },
  { name: "account-add-key", path: "/accounts?add", act: newKey("example-key") },
  { name: "account-add-key-many", path: "/accounts?add", act: newKey("example-key-many"), sizes: ["wide", "phone"] },
  { name: "account-add-key-refused", path: "/accounts?add", act: newKey("example-key-refused"), sizes: ["wide"] },
  { name: "account-add-key-nolist", path: "/accounts?add", act: newKey("example-key-nolist"), sizes: ["wide", "phone"] },
  {
    name: "account-signin",
    path: "/accounts/one?id=copilot-work.json",
    wait: 700,
    act: async (page) => {
      await page.getByRole("button", { name: "Sign in again" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await button("Next")(page);
      await page.getByText("1. Copy this code").waitFor();
    },
  },
  { name: "account-key-replace", path: bought, act: (page) => page.getByRole("button", { name: /^Replace/ }).first().click() },
  { name: "account-key-more", path: bought, act: button("Add a key"), sizes: ["wide"] },
  { name: "account-edit", path: client, act: button("Edit") },
  {
    name: "account-way-out",
    path: client,
    act: async (page) => {
      await button("Edit")(page);
      await page.getByLabel(/^Way out/).fill("http://other.acme.test:8080");
    },
  },
  {
    name: "account-move",
    path: client,
    sizes: ["wide", "phone"],
    act: async (page) => {
      await button("Edit")(page);
      await page.getByRole("radio", { name: /^main/ }).click();
      await page.getByText("loses it").waitFor();
    },
  },
  {
    name: "account-key-address",
    path: bought,
    act: async (page) => {
      await button("Edit")(page);
      await page.getByLabel("Address").fill("https://new.acme.test/v1");
    },
  },
  { name: "account-off", path: client, act: button("Turn off") },
  { name: "account-remove", path: client, act: button("Remove") },
  { name: "account-test", path: client, act: button("Test"), wait: 900 },
  { name: "account-test-out", path: "/accounts/one?id=copilot-work.json", act: (page) => page.getByRole("button", { name: "Test" }).click(), wait: 900, sizes: ["wide"] },

  // pools
  { name: "pools", path: "/pools" },
  { name: "pools-many", path: "/pools", mock: "many" },
  { name: "pools-empty", path: "/pools", mock: "empty" },
  { name: "pools-loading", path: "/pools", mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "pools-down", path: "/pools", mock: "down", sizes: ["wide"] },
  { name: "pools-bad", path: "/pools", mock: "bad", sizes: ["wide", "phone"] },
  { name: "pools-lost", path: "/pools", mock: "lost", sizes: ["wide"] },
  { name: "pools-viewer", path: "/pools", mock: "viewer", sizes: ["wide"] },
  { name: "pool", path: "/pools/client", mock: "next" },
  { name: "pool-share", path: "/pools/client", mock: "share", sizes: ["wide", "phone"] },
  { name: "pool-shared", path: "/pools/client", mock: "shared", sizes: ["wide"] },
  { name: "pool-bad", path: "/pools/client", mock: "bad", sizes: ["wide"] },
  { name: "pool-odd", path: "/pools/team-0-with-a-name-as-long-as-the-gateway-takes-them-at-all", mock: "many", sizes: ["wide", "phone"] },
  { name: "pool-gone", path: "/pools/nobody", sizes: ["wide"] },
  {
    name: "pool-new",
    path: "/pools",
    act: async (page) => {
      await button("New pool")(page);
      await page.getByLabel("Name", { exact: true }).fill("shop");
      for (const name of ["claude-personal", "codex-work", "acme-ai"]) await page.getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();
    },
  },
  {
    name: "pool-edit-share",
    path: "/pools/client",
    act: async (page) => {
      await button("Edit")(page);
      await page.getByRole("radio", { name: /^By share/ }).click();
      await page.getByText("Together 100%").scrollIntoViewIfNeeded();
    },
    sizes: ["wide", "phone"],
  },
  { name: "pool-remove", path: "/pools/client", act: button("Remove") },
  { name: "pool-remove-free", path: "/pools/spare", mock: "lost", act: button("Remove"), sizes: ["wide"] },
];
