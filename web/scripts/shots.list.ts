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
