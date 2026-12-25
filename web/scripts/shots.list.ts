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

  // People and roles
  { name: "access", path: "/access" },
  { name: "access-person", path: "/access?person=7a1b" },
  { name: "access-me", path: "/access/me" },
  { name: "access-password", path: "/access/me", act: button("Change") },
  { name: "access-reset", path: "/access?person=7a1b", act: button("Send a new link") },
  { name: "access-role-change", path: "/access?person=7a1b", act: (page) => page.getByRole("radio", { name: "Admin" }).click() },
  { name: "access-role-accounts", path: "/access?person=9c2d", act: (page) => page.getByRole("radio", { name: "Key manager" }).click() },
  { name: "access-invite", path: "/access?invite", act: (page) => page.getByLabel("Name").fill("Mia") },
  {
    name: "access-link",
    path: "/access?invite",
    act: async (page) => {
      await page.getByLabel("Name").fill("Mia");
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the link" }).click();
      await page.getByText("Send this link to Mia").waitFor();
    },
  },
  {
    name: "access-new-link",
    path: "/access",
    act: async (page) => {
      await page.getByRole("button", { name: "New link for Lee" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the link" }).click();
      await page.getByText("Send this link to Lee").waitFor();
    },
  },
  {
    name: "access-invite-wrong",
    path: "/access?invite",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Name").fill("sam");
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the link" }).click();
      await page.getByText("Someone here has this name already").waitFor();
    },
  },
  {
    name: "access-remove",
    path: "/access?person=3d44",
    act: (page) => page.getByRole("button", { name: "Remove from back office" }).click(),
  },
  {
    name: "access-removed",
    path: "/access?person=3d44",
    act: async (page) => {
      await page.getByRole("button", { name: "Remove from back office" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await page.getByRole("checkbox", { name: "client-demo" }).click();
    },
  },
  {
    name: "access-revoked-some",
    path: "/access?person=7a1b",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Remove from back office" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await page.getByRole("checkbox", { name: "family-app" }).click();
      await page.getByRole("checkbox", { name: "photo-tagger" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Revoke 2 keys" }).click();
      await page.getByRole("alert").waitFor();
    },
  },
  { name: "access-alone", path: "/access", mock: "alone" },
  { name: "access-roles", path: "/access?tab=roles" },
  {
    name: "access-roles-own",
    path: "/access?tab=roles",
    mock: "custom",
    act: async (page) => {
      await page.getByRole("button", { name: "Accountant" }).click();
      await page.getByRole("checkbox", { name: "Change Accounts" }).click();
    },
  },
  {
    name: "access-roles-save",
    path: "/access?tab=roles",
    mock: "custom",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Accountant" }).click();
      await page.getByRole("checkbox", { name: "See Keys" }).click();
      await page.getByRole("button", { name: "Save" }).click();
    },
  },
  { name: "access-roles-new", path: "/access?tab=roles", sizes: ["wide", "phone"], act: button("New role") },
  { name: "access-why", path: "/access?tab=keys&key=nightly-report&account=claude-client.json" },
  { name: "access-why-no", path: "/access?tab=keys&key=bot&account=claude-work.json", sizes: ["wide"] },
  { name: "access-why-out", path: "/access?tab=keys&key=photo-tagger&account=copilot-work.json", sizes: ["wide"] },
  {
    name: "access-gave",
    path: "/access?tab=keys&key=bot&account=claude-work.json",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Give access" }).click();
      await page.getByText("bot now reaches claude-work").waitFor();
    },
  },
  { name: "access-why-open", path: "/access?tab=keys", mock: "open", sizes: ["wide", "phone"] },
  { name: "access-why-empty", path: "/access?tab=keys", mock: "empty", sizes: ["wide"] },
  { name: "access-loading", path: "/access", mock: "slow", wait: 1000 },
  { name: "access-down", path: "/access", mock: "down", wait: 1600 },
  { name: "access-bad", path: "/access?tab=keys", mock: "bad", sizes: ["wide", "phone"] },
  { name: "access-damaged", path: "/access", mock: "adminkey,damaged", sizes: ["wide", "phone"] },
  { name: "access-nobody", path: "/access", mock: "adminkey,nobody", sizes: ["wide"] },
  { name: "access-adminkey", path: "/access?person=5f0c", mock: "adminkey", sizes: ["wide"] },
  { name: "access-manager", path: "/access", mock: "manager", sizes: ["wide", "phone"] },
  { name: "access-viewer", path: "/access/me", mock: "viewer", sizes: ["wide", "phone"] },
  { name: "access-off", path: "/access?person=9c2d", mock: "limited", sizes: ["wide"] },
  { name: "access-many", path: "/access", mock: "many", sizes: ["wide", "phone"] },
  { name: "access-local", path: "/access?person=7a1b", mock: "local", sizes: ["wide"], act: async (page) => {
      await page.getByRole("button", { name: "Send a new link" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make the link" }).click();
      await page.getByText("Send this link to Sam").waitFor();
    } },
  // History
  { name: "history", path: "/history" },
  { name: "history-open", path: "/history", act: (page) => page.getByRole("button", { name: /limit of client-demo|rules of client-demo/ }).click() },
  { name: "history-none", path: "/history", sizes: ["wide", "phone"], act: async (page) => {
      await page.getByLabel("Who").selectOption("Sam");
      await page.getByRole("button", { name: "Rules" }).click();
    } },
  { name: "history-empty", path: "/history", mock: "empty", sizes: ["wide"] },
  { name: "history-off", path: "/history", mock: "nohistory", sizes: ["wide"] },
  { name: "history-many", path: "/history", mock: "many,missed", sizes: ["wide", "phone"] },
  { name: "history-loading", path: "/history", mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "history-down", path: "/history", mock: "down", wait: 1600, sizes: ["wide"] },
  { name: "history-viewer", path: "/history", mock: "viewer", sizes: ["wide"] },

  // Settings
  { name: "settings", path: "/settings" },
  { name: "settings-restart", path: "/settings", act: button("Restart") },
  {
    name: "settings-restarting",
    path: "/settings",
    act: async (page) => {
      await page.getByRole("button", { name: "Restart" }).click();
      await page.route("**/admin/api/**", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
      await page.getByText("It does not answer right now").waitFor();
    },
  },
  {
    name: "settings-restarted",
    path: "/settings",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Restart" }).click();
      await page.route("**/admin/api/**", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
      await page.getByText("It does not answer right now").waitFor();
      await page.unroute("**/admin/api/**");
      await page.route("**/admin/api/gateway", (route) => route.fulfill({ json: { started_at: "2026-12-24T15:21:00Z" } }));
      await page.getByText(/^The gateway is back/).waitFor();
    },
  },
  { name: "settings-update", path: "/settings", act: button("How to update") },
  { name: "settings-open", path: "/settings", mock: "local", act: (page) => page.getByRole("switch", { name: "Open to other devices" }).click() },
  {
    name: "settings-opened",
    path: "/settings",
    mock: "local",
    act: async (page) => {
      await page.getByRole("switch", { name: "Open to other devices" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Open it" }).click();
      await page.getByText("A change waits for a restart").waitFor();
    },
  },
  { name: "settings-open-missing", path: "/settings", mock: "fresh", sizes: ["wide", "phone"], act: (page) => page.getByRole("switch", { name: "Open to other devices" }).click() },
  { name: "settings-fresh", path: "/settings", mock: "fresh,envkey", sizes: ["wide", "phone"] },
  { name: "settings-lockout", path: "/settings", sizes: ["wide", "phone"], act: (page) => page.getByRole("switch", { name: "Open to other devices" }).click() },
  { name: "settings-admin", path: "/settings", act: button("Replace") },
  {
    name: "settings-admin-new",
    path: "/settings",
    act: async (page) => {
      await page.getByRole("button", { name: "Replace" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Make a new one" }).click();
      await page.getByText("You will not see it again").waitFor();
    },
  },
  { name: "settings-back", path: "/settings", act: button("Look at 2 November") },
  {
    name: "settings-back-changed",
    path: "/settings",
    mock: "stale",
    act: async (page) => {
      await page.getByRole("button", { name: "Look at 18 November" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Go back" }).click();
      await page.getByText("Settings changed since you opened this").waitFor();
    },
  },
  {
    name: "settings-back-done",
    path: "/settings",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Look at 2 November" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Go back" }).click();
      await page.getByText("are in use").waitFor();
    },
  },
  { name: "settings-back-damaged", path: "/settings", sizes: ["wide"], act: button("Look at 14 September") },
  { name: "settings-back-refused", path: "/settings", mock: "refused", sizes: ["wide"], act: button("Look at 2 November") },
  { name: "settings-broken", path: "/settings", mock: "bad" },
  { name: "settings-ask-off", path: "/settings", mock: "askoff", sizes: ["wide", "phone"], act: (page) => page.getByRole("switch", { name: "Ask AI" }).click() },
  {
    name: "settings-ask-edit",
    path: "/settings",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByLabel("Who pays for it").selectOption("bot");
      await page.getByText("not on this key").waitFor({ state: "attached" });
    },
  },
  {
    name: "settings-saved",
    path: "/settings",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Failed requests").selectOption("10");
      await page.getByText("Saved").waitFor();
    },
  },
  { name: "settings-plugin", path: "/settings", sizes: ["wide"], act: (page) => page.getByRole("switch", { name: "archive" }).click() },
  { name: "settings-adminkey", path: "/settings", mock: "adminkey,empty,many", sizes: ["wide", "phone"] },
  { name: "settings-loading", path: "/settings", mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "settings-down", path: "/settings", mock: "down", wait: 1600, sizes: ["wide"] },
];
