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
];
