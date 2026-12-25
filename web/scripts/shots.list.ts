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
];
