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
// opens Ask AI, asks and waits for a text of the answer
const askFor = (question: string, until: string, then?: (page: Page) => Promise<unknown>) => async (page: Page) => {
  await page.keyboard.press("ControlOrMeta+j");
  await page.getByLabel("Your question").fill(question);
  await page.keyboard.press("Enter");
  await page.locator(".ai").getByText(until).first().waitFor();
  await then?.(page);
};
const row = (text: string) => (page: Page) => page.locator("button.lgr", { hasText: text }).first().click();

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
  { name: "ask-change", path: "", act: askFor("Why was photo-tagger refused today?", "Not now") },
  {
    name: "ask-done",
    path: "/logs",
    act: askFor("Why was photo-tagger refused today?", "Not now", async (page) => {
      await button("Do it")(page);
      await page.getByRole("button", { name: "Undo" }).waitFor();
      await page.getByLabel("Your question").fill("Make a key for my shop bot");
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Make the key" }).waitFor();
    }),
  },
  {
    name: "ask-undone",
    path: "",
    sizes: ["wide"],
    act: askFor("Why was photo-tagger refused today?", "Not now", async (page) => {
      await button("Do it")(page);
      await button("Undo")(page);
      await page.getByText("Undone. Everything is as before.").waitFor();
    }),
  },
  { name: "ask-file", path: "", mock: "bad", act: (page) => button("Ask AI to correct it")(page).then(() => page.getByRole("button", { name: "Put them back" }).waitFor()) },
  {
    name: "ask-key",
    path: "",
    act: askFor("Make a key for my shop bot", "Make the key", async (page) => {
      await page.getByLabel("Your password").fill("example-password");
      await button("Make the key")(page);
      await page.getByRole("button", { name: "Copy key" }).waitFor();
      // the panel and the key stay
      await page.keyboard.press("ControlOrMeta+j");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      if (!(await page.getByRole("button", { name: "Copy key" }).isVisible())) throw new Error("the key is gone");
    }),
  },
  {
    name: "ask-wrong",
    path: "",
    mock: "adminkey",
    sizes: ["wide", "phone"],
    act: askFor("Please revoke nightly-report", "Not now", async (page) => {
      await page.getByLabel(/^Type/).fill("nightly-report");
      await page.locator(".ai").getByLabel("Admin key").fill("not this one");
      await button("Revoke")(page);
      await page.getByText("That is not the admin key.").waitFor();
    }),
  },
  { name: "ask-text", path: "", act: askFor("What did we use this week?", "The rest is in") },
  { name: "ask-odd", path: "", act: askFor("something odd", "access:") },
  { name: "ask-off", path: "", mock: "askoff", act: (page) => page.keyboard.press("ControlOrMeta+j") },
  { name: "ask-off-viewer", path: "", mock: "askoff,viewer", sizes: ["wide"], act: (page) => page.keyboard.press("ControlOrMeta+j") },
  { name: "ask-limit", path: "", mock: "asklimit", sizes: ["wide", "phone"], act: (page) => page.keyboard.press("ControlOrMeta+j") },
  { name: "ask-lost", path: "", mock: "asklost", sizes: ["wide", "phone"], act: askFor("why", "The connection was lost") },
  { name: "ask-hang", path: "", mock: "askhang", sizes: ["wide", "phone"], act: askFor("why", "GitHub ended") },
  { name: "ask-fails", path: "", mock: "askfails", sizes: ["wide"], act: askFor("why", "Ask again") },
  { name: "ask-back", path: "/keys", mock: "asktalk", sizes: ["wide"], act: (page) => page.keyboard.press("ControlOrMeta+j").then(() => page.getByText("GitHub ended").waitFor()) },
  { name: "logs", path: "/logs" },
  { name: "logs-refused", path: "/logs?what=refused", sizes: ["wide", "phone"] },
  { name: "logs-none", path: "/logs?key=phone", sizes: ["wide", "phone"] },
  { name: "logs-empty", path: "/logs", mock: "nofail", sizes: ["wide", "phone"] },
  { name: "logs-many", path: "/logs", mock: "many" },
  { name: "logs-bad", path: "/logs", mock: "bad", sizes: ["wide"] },
  { name: "logs-loading", path: "/logs", mock: "slow", wait: 1000, sizes: ["wide", "phone"] },
  { name: "logs-down", path: "/logs", mock: "down", sizes: ["wide", "phone"], wait: 1800 },
  { name: "logs-refusal", path: "/logs", mock: "manager", sizes: ["wide"] },
  { name: "log-failed", path: "/logs", act: row("16:18:57") },
  {
    name: "log-text",
    path: "/logs",
    act: async (page) => {
      await row("16:18:57")(page);
      await button("Show it anyway")(page);
      await page.getByText("blue mug").waitFor();
      await button("For the person who builds the app")(page);
    },
  },
  { name: "log-refused", path: "/logs?what=refused", act: (page) => row("client-demo")(page).then(() => button("For the person who builds the app")(page)) },
  { name: "log-signed-out", path: "/logs", sizes: ["wide"], act: row("photo-tagger") },
  { name: "log-viewer", path: "/logs", mock: "viewer", sizes: ["wide"], act: row("16:18:57") },
  { name: "log-gone", path: "/logs?request=nothing", sizes: ["wide"] },
  { name: "logs-gateway", path: "/logs?tab=gateway" },
  { name: "logs-gateway-many", path: "/logs?tab=gateway", mock: "many", sizes: ["wide", "phone"] },
  { name: "logs-gateway-off", path: "/logs?tab=gateway", mock: "nolog", sizes: ["wide", "phone"] },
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
];
