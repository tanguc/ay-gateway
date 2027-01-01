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

/** From the 21st to the 23rd over the bars, with the button up at the end or still down */
async function dragDays(page: Page, up: boolean) {
  const middle = async (name: RegExp) => {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await page.mouse.move(...(await middle(/^21 Dec[:,] /)));
  await page.mouse.down();
  await page.mouse.move(...(await middle(/^23 Dec[:,] /)), { steps: 4 });
  if (!up) return void (await page.getByText("21 Dec to 23 Dec", { exact: true }).waitFor());
  await page.mouse.up();
  await page.getByRole("button", { name: /^21 Dec, 00:00 to 01:00[:,] / }).waitFor();
}

// the accounts of the mock all have one of these in their name
async function noNames(page: Page) {
  const text = await page.locator("body").innerText();
  const found = /(claude|codex|copilot)-(work|personal|client)|acme-ai\b/.exec(text);
  if (found) throw new Error(`a role without accounts see reads the account ${found[0]}`);
}
// the other way round, for a role with the names of accounts
async function someName(page: Page) {
  // read as noNames does: the first match in the page can be an option of a closed list
  await page.waitForFunction(() => /(claude|codex|copilot)-(work|personal|client)|acme-ai\b/.test(document.body.innerText));
}

// the block of a request, as the arrow keys come to it
async function pointAt(page: Page) {
  await page.getByRole("group", { name: /^Requests by/ }).focus();
  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) await page.keyboard.press(key);
}
const splitBy = (name: string) => (page: Page) => page.getByRole("group", { name: "Split by" }).getByRole("button", { name }).click();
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

const client = "/accounts/one?id=claude-client.json";
const work = "/accounts/one?id=claude-work.json";
const bought = "/accounts/one?id=openai-compatibility%2F0";
const signIn = (what: string) => async (page: Page) => {
  await page.getByRole("radio", { name: new RegExp(`^${what}`) }).click();
  await page.getByLabel("Your password").fill("example-password");
  await button("Next")(page);
  await page.getByRole("heading", { name: `Sign in to ${what}` }).waitFor();
};
// signs in to a new Claude account, up to its name
const nameIt = async (page: Page) => {
  await signIn("Claude")(page);
  const link = await page.getByRole("link", { name: "Open the sign-in page" }).getAttribute("href");
  await page.getByLabel("Address of the last page").fill(`http://localhost:54545/callback?code=example&state=${new URL(link!).searchParams.get("state")}`);
  await button("Next")(page);
  await page.getByLabel("Name", { exact: true }).waitFor();
};
const addNamed = (name: string, then?: (page: Page) => Promise<unknown>, by = "Your password") => async (page: Page) => {
  if (by !== "Your password") {
    await page.getByRole("radio", { name: /^Claude/ }).click();
    await page.getByLabel(by).fill("example-admin-key");
    await button("Next")(page);
    const link = await page.getByRole("link", { name: "Open the sign-in page" }).getAttribute("href");
    await page.getByLabel("Address of the last page").fill(`http://localhost:54545/callback?code=example&state=${new URL(link!).searchParams.get("state")}`);
    await button("Next")(page);
  } else await nameIt(page);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add it" }).click();
  await then?.(page);
};
// a key as the gateway lists it now
async function hasKey(page: Page, name: string, ...users: string[]) {
  const key = await page.evaluate(async (wanted) => {
    const list = await (await fetch("/admin/api/consumers", { headers: { "X-Ay-Admin-Token": "mock" } })).json();
    return list.consumers.find((one: { name: string }) => one.name === wanted);
  }, name);
  if (!key) throw new Error(`the key ${name} is not made`);
  const names = key.users.map((one: { name: string }) => one.name).join();
  if (names !== users.join()) throw new Error(`${name} is for "${names}", not for "${users.join()}"`);
}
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
  { name: "overview-nameless", path: "", mock: "nameless" },
  { name: "overview-labelled", path: "", mock: "labelled" },
  { name: "overview-label", path: "", mock: "nameless", sizes: ["wide", "phone"], act: button("Give the key …d9a9 a name") },
  { name: "overview-hour", path: "", sizes: ["wide", "phone"], act: (page) => page.getByRole("button", { name: /^09:00 to/ }).hover() },
  { name: "overview-hour-next", path: "", sizes: ["wide"], act: (page) => page.getByRole("button", { name: /^20:00 to/ }).hover() },
  {
    name: "overview-label-saved", path: "", mock: "nameless", sizes: ["wide", "phone"],
    act: async (page) => {
      await button("Give the key …d9a9 a name")(page);
      await page.getByRole("textbox", { name: "Name" }).fill("Shop bot, Alex");
      await button("Save")(page);
      await page.getByRole("link", { name: "Shop bot, Alex" }).waitFor();
    },
  },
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
  { name: "overview-open-paused", path: "", mock: "open,paused", sizes: ["wide", "phone"] },
  { name: "overview-open-stuck", path: "", mock: "open,noplugin", sizes: ["wide"] },
  {
    name: "overview-rules-started",
    path: "",
    mock: "open",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Start the rules" }).click();
      await page.getByText("The access rules run again").waitFor();
    },
  },
  {
    name: "overview-pause-all",
    path: "",
    mock: "open",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Pause all keys" }).click();
      await page.getByLabel("Your password").waitFor();
    },
  },
  {
    name: "overview-rules-restart",
    path: "",
    mock: "open,mustrestart",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Start the rules" }).click();
      await page.getByRole("button", { name: "Restart now" }).waitFor();
    },
  },
  { name: "overview-loading", path: "", mock: "slow", wait: 1000 },
  { name: "overview-empty", path: "", mock: "empty" },
  { name: "down", path: "", mock: "down" },
  {
    // the gateway stops while the page is open: the frame stays, with the time of the last answer
    name: "overview-down",
    path: "",
    act: async (page) => {
      await page.getByText("Right now").waitFor();
      await page.context().addCookies([{ name: "mock", value: "down", domain: "127.0.0.1", path: "/admin" }]);
      await button("Refresh")(page);
      await page.getByRole("heading", { name: "The gateway doesn't answer" }).waitFor();
    },
  },
  { name: "unknown-host", path: "", mock: "host" },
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
  { name: "ask-count-failed", path: "", mock: "askcount", sizes: ["wide"], act: askFor("Why were requests refused today?", "can't save how often") },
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
  { name: "log-no-text", path: "/logs", mock: "notext", sizes: ["wide", "phone"], act: (page) => row("16:18:57")(page).then(() => page.getByText("It can't be opened here").waitFor()) },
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
  { name: "sign-in-tunnel", path: "", mock: "out,linux,tunnel", sizes: ["wide", "phone"] },
  { name: "sign-in-tunnel-key", path: "", mock: "out,linux,tunnel", sizes: ["wide", "phone"], act: button("Admin key") },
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
  { name: "sign-in-first-lost", path: "", mock: "first", act: button("The key is not there") },
  { name: "sign-in-first-server", path: "", mock: "first,linux", sizes: ["wide", "phone"], act: button("The key is not there") },
  { name: "sign-in-key-away", path: "", mock: "first,away", sizes: ["wide"], act: button("The key is not there") },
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
  { name: "usage-filter", path: "/usage", act: (page) => page.getByRole("combobox", { name: /^Account/ }).click() },
  { name: "usage-filter-find", path: "/usage", sizes: ["wide"], act: async (page) => {
    await page.getByRole("combobox", { name: /^Account/ }).click();
    await page.getByPlaceholder("Name, email or provider").fill("codex");
  } },
  { name: "usage-filter-picked", path: "/usage", sizes: ["wide", "phone"], act: async (page) => {
    await page.getByRole("combobox", { name: /^Account/ }).click();
    await page.getByRole("option", { name: /^All Claude/ }).click();
    await page.getByRole("button", { name: "Clear" }).waitFor();
  } },
  { name: "usage-filter-no-accounts", path: "/usage", mock: "auditor", sizes: ["wide"], act: (page) => page.getByRole("combobox", { name: /^Provider/ }).click() },
  { name: "usage-hover", path: "/usage", sizes: ["wide"], act: (page) => page.locator(".cbb").nth(20).hover() },
  { name: "usage-drill", path: "/usage", sizes: ["wide", "phone"], act: (page) => page.getByRole("button", { name: "laptop", exact: true }).click() },
  { name: "usage-day", path: "/usage", act: (page) => page.getByRole("button", { name: /^22 Dec/ }).click() },
  { name: "usage-dragging", path: "/usage?by=model", sizes: ["wide"], act: (page) => dragDays(page, false) },
  { name: "usage-zoom", path: "/usage?by=model", sizes: ["wide"], act: (page) => dragDays(page, true) },
  { name: "usage-zoom-minutes", path: "/usage?by=model&zoom=2026-12-24T14:00:00Z_2026-12-24T15:00:00Z_minute", sizes: ["wide", "phone"] },
  {
    name: "usage-zoom-back",
    path: "/usage?by=model",
    sizes: ["wide"],
    act: async (page) => {
      await dragDays(page, true);
      await page.getByRole("button", { name: /^22 Dec, 10:00 to 11:00, / }).click();
      await page.getByText("22 Dec, 10:00 to 11:00", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.getByRole("button", { name: /^21 Dec, 00:00 to 01:00, / }).waitFor();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.getByText("Last 30 days, by day").waitFor();
    },
  },
  { name: "usage-zoom-gone", path: "/usage?zoom=2026-11-02_2026-11-03_hour", sizes: ["wide"] },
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
  { name: "usage-live-model", path: "/usage/live", sizes: ["wide"], act: splitBy("Model") },
  { name: "usage-live-key", path: "/usage/live", act: splitBy("Key") },
  { name: "usage-live-key-nameless", path: "/usage/live", mock: "labelled", sizes: ["wide", "phone"], act: splitBy("Key") },
  { name: "usage-live-key-many", path: "/usage/live", mock: "many", sizes: ["wide", "phone"], act: splitBy("Key") },
  { name: "usage-live-key-no-accounts", path: "/usage/live", mock: "auditor", sizes: ["wide", "phone"], act: splitBy("Key") },
  { name: "usage-live-quiet", path: "/usage/live", mock: "quiet", sizes: ["wide", "phone"] },
  { name: "usage-live-again", path: "/usage/live", mock: "lost", sizes: ["wide", "phone"] },
  { name: "usage-lanes", path: "/usage?tab=live" },
  { name: "usage-lanes-at", path: "/usage?tab=live", act: pointAt },
  { name: "usage-lanes-app", path: "/usage?tab=live", act: button("App") },
  { name: "usage-lanes-table", path: "/usage?tab=live", act: button("Show as a table") },
  { name: "usage-lanes-started", path: "/usage?tab=live", mock: "started" },
  { name: "usage-flow", path: "/usage?tab=live&chart=flow" },
  { name: "usage-flow-at", path: "/usage?tab=live&chart=flow", act: (page) => page.locator(".lv-nd", { hasText: "claude-work" }).focus() },
  { name: "usage-flow-table", path: "/usage?tab=live", act: async (page) => {
    await button("Flow")(page);
    if (!page.url().endsWith("chart=flow")) throw new Error("the chart is not in the address");
    await button("Show as a table")(page);
  } },
  { name: "usage-flow-close", path: "/usage?tab=live&chart=flow", mock: "close" },
  { name: "usage-flow-names", path: "/usage?tab=live&chart=flow", mock: "reader", act: someName },
  { name: "usage-flow-no-accounts", path: "/usage?tab=live&chart=flow", mock: "auditor", act: noNames },
  { name: "usage-flow-quiet", path: "/usage?tab=live&chart=flow", mock: "quiet" },
  { name: "usage-flow-again", path: "/usage?tab=live&chart=flow", mock: "lost" },
  { name: "usage-flow-started", path: "/usage?tab=live&chart=flow", mock: "started" },
  { name: "usage-flow-many", path: "/usage?tab=live&chart=flow", mock: "many" },
  // a gateway from before the requests: the numbers alone, and no switch
  { name: "usage-live-older", path: "/usage?tab=live", mock: "older", act: async (page) => {
    await page.getByRole("heading", { name: "Today so far" }).waitFor();
    if (await page.getByRole("button", { name: "Flow" }).count()) throw new Error("an older gateway gets the switch of the charts");
  } },
  { name: "usage-live-stopped", path: "/usage/live", mock: "stopped", sizes: ["wide", "phone"] },
  { name: "usage-live-full", path: "/usage/live", mock: "full", sizes: ["wide", "phone"] },
  { name: "usage-live-many", path: "/usage/live", mock: "many", sizes: ["wide", "phone"] },
  { name: "prices-list", path: "/prices" },
  { name: "prices-search", path: "/prices?q=deepseek%20flash", sizes: ["wide", "phone"] },
  { name: "prices-offer", path: "/prices?q=deepseek", act: (page) => page.getByRole("button", { name: /^DeepSeek V4\.1 Flash/ }).filter({ visible: true }).first().click() },
  { name: "prices-offer-longer", path: "/prices?q=neon", sizes: ["wide"], act: (page) => page.getByRole("button", { name: "Gemini 4 Neon" }).filter({ visible: true }).click() },
  { name: "prices-offer-no-reread", path: "/prices?q=gemma", sizes: ["phone"], act: (page) => page.getByRole("button", { name: /^Gemma/ }).filter({ visible: true }).click() },
  { name: "prices-size", path: "/prices", sizes: ["wide", "phone"], act: async (page) => {
    await page.getByRole("button", { name: /^Session:/ }).click();
    await page.getByRole("radio", { name: /Own numbers/ }).click();
    await page.getByLabel("Re-read", { exact: true }).fill("many");
    await page.getByRole("button", { name: "Use this size" }).click();
    await page.getByText("Like 40M or 300k").waitFor();
    await page.getByLabel("Re-read", { exact: true }).fill("90M");
  } },
  { name: "prices-none", path: "/prices?q=kimi%20uncensored", sizes: ["wide", "phone"] },
  { name: "prices-off", path: "/prices", mock: "nolists" },
  { name: "prices-off-viewer", path: "/prices", mock: "nolists,viewer", sizes: ["wide"] },
  { name: "prices-empty", path: "/prices", mock: "empty", sizes: ["wide"] },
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
  { name: "model-off", path: "/models?model=acme-old", sizes: ["wide", "phone"] },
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
    path: "/models?model=gpt-6-luna-mini", mock: "always",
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
    path: "/routing", mock: "always",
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
  {
    name: "keys-users",
    path: "/keys/family-app",
    act: (page) => page.getByRole("button", { name: "Remove Sam" }).waitFor(),
  },
  { name: "keys-users-none", path: "/keys/bot", sizes: ["wide", "phone"], act: (page) => page.getByText("Nobody gets a command for it").waitFor() },
  { name: "keys-users-manager", path: "/keys/family-app", mock: "manager", sizes: ["wide"], act: (page) => page.getByText("2 others").waitFor() },
  { name: "keys-users-add", path: "/keys/bot", act: (page) => page.getByRole("region", { name: "Who uses it" }).getByRole("button", { name: "Add" }).click() },
  {
    name: "keys-users-added",
    path: "/keys/bot",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("region", { name: "Who uses it" }).getByRole("button", { name: "Add" }).click();
      await page.getByRole("checkbox", { name: /^Me/ }).click();
      await page.getByRole("checkbox", { name: "Robin" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
      await page.getByText("You and Robin get ay-bot").waitFor();
      await hasKey(page, "bot", "Alex", "Robin");
    },
  },
  {
    // Sam is removed elsewhere while this page is open: adding Robin must not bring Sam back.
    // the list is never read again, so what shows is from the answer
    name: "keys-users-old-page",
    path: "/keys/family-app",
    sizes: ["wide"],
    act: async (page) => {
      const people = page.getByRole("region", { name: "Who uses it" });
      await people.getByRole("button", { name: "Remove Sam" }).waitFor();
      await page.route("**/admin/api/consumers", (route) => (route.request().method() === "GET" ? undefined : route.continue()));
      await page.evaluate(async () => {
        const headers = { "Content-Type": "application/json", "X-Ay-Admin-Token": "mock" };
        const done = await fetch("/admin/api/consumers/family-app/users", { method: "PATCH", headers, body: JSON.stringify({ remove: ["7a1b"] }) });
        if (!done.ok) throw new Error(`Sam is not removed: ${done.status}`);
      });
      await people.getByRole("button", { name: "Remove Sam" }).waitFor();
      await people.getByRole("button", { name: "Add" }).click();
      await page.getByRole("checkbox", { name: "Robin" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
      await people.getByRole("button", { name: "Remove Robin" }).waitFor();
      await people.getByRole("button", { name: "Remove Sam" }).waitFor({ state: "detached" });
      await page.unroute("**/admin/api/consumers");
      await hasKey(page, "family-app", "Alex", "Kim", "Robin");
    },
  },
  { name: "keys-users-remove", path: "/keys/family-app", act: button("Remove Sam") },
  {
    name: "keys-users-removed",
    path: "/keys/family-app",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Remove Sam" }).click();
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await page.getByText("goes on working until the key is renewed").waitFor();
      await hasKey(page, "family-app", "Alex", "Kim");
    },
  },
  {
    // the old key ends now, or the copy would go on
    name: "keys-users-renew",
    path: "/keys/family-app",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Remove Sam" }).click();
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Renew key" }).click();
      await page.getByRole("button", { name: "Now", pressed: true }).waitFor();
    },
  },
  {
    name: "keys-new-users",
    path: "/keys?new",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await fillKey(page);
      await page.getByRole("checkbox", { name: /^Me/ }).click();
      await page.getByText("ay-shop-prod").scrollIntoViewIfNeeded();
    },
  },
  {
    name: "keys-new-users-made",
    path: "/keys?new",
    mock: "always",
    sizes: ["wide"],
    act: async (page) => {
      await fillKey(page);
      await page.getByRole("checkbox", { name: /^Me/ }).click();
      await page.getByRole("button", { name: "Make the key" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Confirm" }).click();
      await page.getByText("ay-shop-prod comes to the computers").waitFor();
      await hasKey(page, "shop-prod", "Alex");
    },
  },
  { name: "keys-new-missing", path: "/keys?new", sizes: ["wide", "phone"], act: button("Make the key") },
  { name: "keys-new-find", path: "/keys?new", sizes: ["wide", "phone"], act: (page) => page.getByLabel("Find an account by name").fill("work") },
  {
    // an order comes with the second account
    name: "keys-new-order",
    path: "/keys?new",
    act: async (page) => {
      const order = page.getByRole("radiogroup", { name: "How they take turns" });
      await page.getByRole("checkbox", { name: /^claude-personal/ }).click();
      if (await order.count()) throw new Error("one account has an order");
      await page.getByRole("checkbox", { name: /^codex-work/ }).click();
      await order.getByRole("radio", { name: /^One after the other/ }).click();
      await page.getByText("The first one answers.").scrollIntoViewIfNeeded();
    },
  },
  {
    name: "keys-new-same",
    path: "/keys?new",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await button("Use the same accounts as another key")(page);
      const pick = page.getByRole("combobox", { name: "Same accounts as" });
      // old-laptop follows one itself
      if (await pick.locator("option", { hasText: "old-laptop" }).count()) throw new Error("a key that follows can be followed");
      await pick.selectOption("laptop");
      await page.getByText("claude-work, Claude, Max 20x, then codex-work, Codex, Pro.").waitFor();
    },
  },
  { name: "key-secret", path: "/keys?new", mock: "always", act: makeKey },
  {
    name: "key-not-made",
    path: "/keys?new",
    mock: "lost",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await fillKey(page);
      await page.getByRole("button", { name: "Make the key" }).click();
      await page.getByText("No key was made").waitFor();
    },
  },
  ...["Claude Code", "Codex", "Cursor", "OpenCode"].flatMap((app): Shot[] =>
    [false, true].map((hand) => ({
      name: `key-setup-${app.replace(" ", "-").toLowerCase()}${hand ? "-hand" : ""}`,
      path: "/keys?new",
      mock: "always",
      sizes: ["wide", "phone"],
      act: async (page) => {
        await page.getByLabel("Name", { exact: true }).fill("shop-prod");
        await page.getByLabel("Which app is it for?").selectOption(app);
        await page.getByRole("checkbox", { name: /^claude-personal/ }).click();
        await page.getByRole("button", { name: "Make the key" }).click();
        await page.getByLabel("Your password").fill("example-password");
        await page.getByRole("button", { name: "Confirm" }).click();
        await page.getByText("Set it up", { exact: true }).waitFor();
        if (hand) return page.getByRole("button", { name: "Myself" }).click();
        await page.getByRole("switch", { name: "Put the key in the prompt" }).click();
        await page.getByText(`Connect ${app}`).or(page.getByText(`connect ${app}`)).first().waitFor();
      },
    })),
  ),
  {
    name: "key-secret-tool",
    path: "/keys?new", mock: "always",
    act: async (page) => {
      await makeKey(page);
      await page.getByRole("button", { name: "As a tool" }).click();
    },
  },
  {
    name: "key-secret-hand",
    path: "/keys?new", mock: "always",
    act: async (page) => {
      await makeKey(page);
      await page.getByRole("button", { name: "Myself" }).click();
    },
  },
  {
    name: "key-made",
    path: "/keys?new", mock: "always",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await makeKey(page);
      await page.getByRole("button", { name: "I saved the key" }).click();
      await page.getByRole("link", { name: "shop-prod" }).filter({ visible: true }).click();
      await page.getByRole("heading", { name: "shop-prod" }).waitFor();
    },
  },
  { name: "key-detail", path: report },
  { name: "key-detail-pointed", path: report, sizes: ["wide"], act: async (page) => (await page.getByRole("button", { name: /^23 Dec: / }).hover()) },
  { name: "key-detail-accounts", path: report, sizes: ["wide", "phone"], act: (page) => page.getByRole("radio", { name: "Account" }).or(page.getByRole("button", { name: "Account", exact: true })).first().click() },
  { name: "key-detail-dragging", path: report, sizes: ["wide"], act: (page) => dragDays(page, false) },
  { name: "key-detail-zoom", path: report, sizes: ["wide"], act: (page) => dragDays(page, true) },
  {
    name: "key-detail-zoom-twice",
    path: report,
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: /^24 Dec: / }).click();
      await page.getByRole("button", { name: /^24 Dec, 15:00 to 16:00: / }).click();
      await page.getByRole("button", { name: /^24 Dec, 15:00 to 15:01: / }).waitFor();
    },
  },
  // the key Ask AI answers with is for owners
  { name: "keys-ask-key", path: "/keys", mock: "askon", sizes: ["wide"] },
  { name: "key-ask-owner-only", path: "/keys/family-app", mock: "manager,askon" },
  { name: "key-ask-owner", path: "/keys/family-app", mock: "askon", sizes: ["wide"] },
  // and the key it follows
  { name: "key-ask-followed-owner-only", path: "/keys/laptop", mock: "manager,asksame" },
  // so are the accounts it answers through
  { name: "accounts-ask", path: "/accounts", mock: "askon", sizes: ["wide"] },
  { name: "account-ask-owner-only", path: "/accounts/one?id=claude-personal.json", mock: "manager,askon" },
  { name: "account-ask-owner", path: "/accounts/one?id=claude-personal.json", mock: "askon", sizes: ["wide"] },
  { name: "routing-ask-owner-only", path: "/routing", mock: "deputy,askon", sizes: ["wide"] },
  { name: "key-detail-bad", path: report, mock: "bad", sizes: ["wide", "phone"] },
  { name: "key-detail-odd", path: "/keys/protected-key", mock: "odd" },
  { name: "key-detail-gone", path: "/keys/nobody", sizes: ["wide"] },
  { name: "key-detail-loading", path: report, mock: "slow", wait: 1000, sizes: ["wide"] },
  { name: "key-detail-down", path: report, mock: "down", sizes: ["wide"] },
  { name: "key-detail-overlap", path: report, mock: "overlap", sizes: ["wide", "phone"] },
  { name: "key-detail-unnamed", path: "/keys/unnamed%3A1f4e77d0", sizes: ["wide", "phone"] },
  { name: "key-name", path: "/keys/unnamed%3A1f4e77d0", sizes: ["wide", "phone"], act: button("Choose its accounts") },
  { name: "key-label", path: "/keys/unnamed%3A5c0e9b21", mock: "nameless", sizes: ["wide", "phone"], act: button("Give it a name") },
  { name: "key-labelled", path: "/keys/unnamed%3A5c0e9b21", mock: "labelled", sizes: ["wide", "phone"] },
  { name: "key-labelled-accounts", path: "/keys/unnamed%3A5c0e9b21", mock: "labelled", sizes: ["wide"], act: button("Choose its accounts") },
  { name: "keys-labelled", path: "/keys", mock: "labelled", sizes: ["wide", "phone"] },
  // who answers for a key
  { name: "key-one", path: "/keys/acme-ci" },
  { name: "key-share", path: "/keys/docs-search" },
  { name: "key-share-gone", path: "/keys/docs-search", mock: "lostone", sizes: ["wide", "phone"] },
  { name: "key-turns", path: "/keys/family-app", sizes: ["wide"] },
  { name: "key-follows", path: "/keys/old-laptop" },
  { name: "key-followed", path: "/keys/laptop" },
  { name: "key-next", path: report, mock: "next,undo", sizes: ["wide", "phone"] },
  { name: "key-differs", path: report, mock: "differs", sizes: ["wide", "phone"] },
  {
    // the same accounts once more put it right
    name: "key-differs-save",
    path: report,
    mock: "differs",
    sizes: ["wide"],
    act: inKey("Change who answers", async (page) => {
      await page.getByText("The accounts in the config file are put right").waitFor();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("Changed just now").waitFor();
      await page.getByText("Somebody changed its accounts").waitFor({ state: "detached" });
    }),
  },
  {
    name: "key-next-one",
    path: "/keys/client-demo",
    sizes: ["wide", "phone"],
    act: inKey("Change who answers", async (page) => {
      await page.getByRole("switch", { name: "Go on with another model" }).click();
      await page.getByRole("combobox", { name: "First, go on with" }).selectOption({ index: 1 });
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("When none of them can serve a model").waitFor();
      await page.getByText("Changed just now").waitFor();
    }),
  },
  {
    // the order of the gateway has none, so the switch waits for another one
    name: "key-next-turns",
    path: "/keys/phone",
    sizes: ["wide", "phone"],
    act: inKey("Change who answers", async (page) => {
      const next = page.getByRole("switch", { name: "Go on with another model" });
      if ((await next.getAttribute("aria-disabled")) !== "true") throw new Error("the switch works with the order of the gateway");
      await page.getByRole("radio", { name: /^In turn/ }).click();
      await next.click();
      await page.getByRole("combobox", { name: "First, go on with" }).waitFor();
      await page.getByRole("radio", { name: /^As the gateway does/ }).click();
      await page.getByText("Pick how they take turns first").scrollIntoViewIfNeeded();
    }),
  },
  {
    name: "key-next-gone",
    path: report,
    mock: "next",
    sizes: ["wide", "phone"],
    act: inKey("Change who answers", async (page) => {
      await page.getByRole("radio", { name: /^As the gateway does/ }).click();
      await page.getByText("the order of the gateway has no other models to go on with").scrollIntoViewIfNeeded();
    }),
  },
  {
    name: "keys-bulk-access",
    path: "/keys",
    mock: "next",
    sizes: ["wide", "middle"],
    act: async (page) => {
      await page.getByRole("checkbox", { name: "Select nightly-report" }).click();
      await page.getByRole("checkbox", { name: "Select phone" }).click();
      await page.getByRole("group", { name: "Selected keys" }).getByRole("button").first().click();
      await page.getByRole("checkbox", { name: /^claude-work/ }).click();
      await page.getByRole("checkbox", { name: /^codex-work/ }).click();
      await page.getByText("nightly-report no longer goes on with another model").scrollIntoViewIfNeeded();
    },
  },
  {
    // two tabs: the second save does not write over the first
    name: "key-changed-meanwhile",
    path: "/keys/laptop",
    sizes: ["wide", "phone"],
    act: inKey("Change who answers", async (page) => {
      await page.getByRole("radio", { name: /^In turn/ }).click();
      const other = await page.context().newPage();
      // a tab signs in by itself
      await other.addInitScript(() => sessionStorage.setItem("ay-admin-tab", "mock"));
      await other.goto(page.url());
      await inKey("Change who answers")(other);
      await other.getByRole("button", { name: "Move codex-work, Codex, Pro up" }).click();
      await other.getByRole("button", { name: "Save" }).click();
      await other.getByText("Changed just now").waitFor();
      await other.close();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("Now it is: codex-work, Codex, Pro, then claude-work, Claude, Max 20x.").waitFor();
      if (!(await page.getByRole("radio", { name: /^In turn/ }).isChecked())) throw new Error("the choice is lost");
    }),
  },
  { name: "key-none", path: "/keys/photo-tagger", mock: "none", sizes: ["wide", "phone"] },
  { name: "key-accounts", path: "/keys/laptop", act: inKey("Change who answers") },
  {
    name: "key-accounts-undo",
    path: report,
    act: inKey("Change who answers", async (page) => {
      await page.getByRole("checkbox", { name: /^claude-personal/ }).click();
      await page.getByText("claude-personal, Claude, Pro is added.").waitFor();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("Changed just now").waitFor();
      await page.getByRole("button", { name: "Undo the last change of who answers" }).waitFor();
      await page.getByText("claude-client answers. When it is at its limit, codex-work goes on, then claude-personal").waitFor();
    }),
  },
  {
    // the buttons and the arrow keys move an account, and the focus goes along
    name: "key-order",
    path: "/keys/laptop",
    act: inKey("Change who answers", async (page) => {
      const order = async (want: string) => {
        const now = (await page.getByRole("list", { name: "Order" }).getByRole("listitem").allInnerTexts()).map((text) => text.replace(/\s*\d+\s*/, "").trim()).join(" ");
        if (now !== want) throw new Error(`the order is ${now}, not ${want}`);
      };
      await order("claude-work, Claude, Max 20x codex-work, Codex, Pro");
      await page.getByRole("button", { name: "Move codex-work, Codex, Pro up" }).click();
      await order("codex-work, Codex, Pro claude-work, Claude, Max 20x");
      await page.keyboard.press("ArrowDown");
      await order("claude-work, Claude, Max 20x codex-work, Codex, Pro");
      await page.keyboard.press("ArrowUp");
      await order("codex-work, Codex, Pro claude-work, Claude, Max 20x");
      await page.getByText("old-laptop follows this key").scrollIntoViewIfNeeded();
    }),
  },
  {
    // the arrow keys keep the sum, typing does not
    name: "key-edit-share",
    path: "/keys/docs-search",
    act: inKey("Change who answers", async (page) => {
      const fields = page.getByRole("spinbutton");
      const values = async () => (await fields.evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value))).join(" ");
      const must = async (want: string) => {
        if ((await values()) !== want) throw new Error(`the shares are ${await values()}, not ${want}`);
      };
      await fields.first().click({ position: { x: 20, y: 18 } });
      const top = () => page.evaluate(() => [...document.querySelectorAll("*")].reduce((n, el) => n + el.scrollTop, 0));
      const before = await top();
      await must("50 30 20");
      for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowUp");
      await must("59 25 16");
      for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
      await must("50 30 20");
      await page.keyboard.press("Shift+ArrowUp");
      await must("60 24 16");
      if ((await top()) !== before) throw new Error("the page scrolled with the arrow keys");
      if ((await page.evaluate(() => getSelection()?.toString())) !== "60") throw new Error("the number is not selected after a step");
      // the selected number is replaced, and the others stay
      await page.keyboard.type("70");
      await must("70 24 16");
      await page.getByText("Together 110%").waitFor();
      await page.getByRole("button", { name: "One more" }).nth(1).click();
      await must("61 25 14");
      await page.getByText("Together 100%").scrollIntoViewIfNeeded();
    }),
  },
  {
    name: "key-follow",
    path: "/keys/phone",
    sizes: ["wide", "phone"],
    act: inKey("Use the same accounts as another key", async (page) => {
      await page.getByRole("combobox", { name: "Same accounts as" }).selectOption("laptop");
      await page.getByText("It uses the same accounts as laptop from now on").waitFor();
    }),
  },
  {
    name: "key-unfollow",
    path: "/keys/old-laptop",
    sizes: ["wide", "phone"],
    act: inKey("Change who answers", async (page) => {
      await button("Pick accounts instead")(page);
      await page.getByText("It no longer follows laptop.").waitFor();
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("Changed just now").waitFor();
    }),
  },
  {
    name: "key-undo-late",
    path: report,
    mock: "undo,undone",
    sizes: ["wide"],
    act: async (page) => {
      await button("Undo the last change of who answers")(page);
      await page.getByText("The accounts from before are gone").waitFor();
    },
  },
  // others use its accounts, so it can't go before them
  { name: "key-revoke-followed", path: "/keys/laptop", sizes: ["wide", "phone"], act: inKey("Revoke") },
  // an old link
  { name: "keys-old-link", path: "/pools/work", sizes: ["wide"], act: (page) => page.waitForURL(/\/admin\/keys$/) },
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
  // a key that sees all usage: a new or kept key for it is for owners
  { name: "key-sees-all-owner-only", path: report, mock: "manager,sees" },
  { name: "key-sees-all-owner", path: report, mock: "sees", sizes: ["wide"], act: (page) => page.getByRole("button", { name: "Change what it sees" }).click() },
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
  { name: "accounts-plan-ended", path: "/accounts", mock: "ended" },
  { name: "account-plan-ended", path: work, mock: "ended" },
  {
    name: "account-plan-ended-test",
    path: work,
    mock: "ended",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await button("Test")(page);
      await page.getByText("It does not answer: plan ended").waitFor();
    },
  },
  { name: "overview-plan-ended", path: "/", mock: "ended" },
  { name: "key-plan-ended", path: "/keys/acme-ci", mock: "ended" },
  { name: "routing-plan-ended", path: "/routing?key=acme-ci&model=claude-sonnet-5-6", mock: "ended" },
  { name: "account-key", path: bought },
  { name: "account-is-off", path: "/accounts/one?id=claude%2F0", sizes: ["wide", "phone"] },
  { name: "account-add", path: "/accounts?add" },
  { name: "account-add-sign", path: "/accounts?add", act: signIn("Claude") },
  { name: "account-add-code", path: "/accounts?add", act: signIn("Kimi"), sizes: ["phone"] },
  {
    name: "account-add-name",
    path: "/accounts?add",
    act: async (page) => {
      await nameIt(page);
      await page.getByLabel("Name", { exact: true }).fill("gmail");
      await page.getByRole("radio", { name: /^work/ }).click();
      await page.getByText("ay-claude-gmail").waitFor();
    },
  },
  {
    name: "account-add-name-taken",
    path: "/accounts?add",
    mock: "nocomputer",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await nameIt(page);
      await page.getByLabel("Name of the key").fill("laptop");
      await page.getByRole("button", { name: "Add it" }).click();
      await page.getByText("laptop-2 is free").waitFor();
      // a name that was typed stays, whatever the account is called
      await page.getByLabel("Name", { exact: true }).fill("gmail");
      if ((await page.getByLabel("Name of the key").inputValue()) !== "laptop-2") throw new Error("the typed name of the key is gone");
    },
  },
  {
    name: "account-add-no-key",
    path: "/accounts?add",
    sizes: ["wide"],
    act: async (page) => {
      await nameIt(page);
      await page.getByLabel("Name", { exact: true }).fill("gmail");
      await page.getByRole("checkbox", { name: "Make a key for it" }).click();
      await page.getByRole("button", { name: "Add it" }).click();
      await page.getByText("gmail is connected. Now give it to a key.").waitFor();
    },
  },
  {
    name: "account-add-key-made",
    path: "/accounts?add",
    sizes: ["wide"],
    act: addNamed("gmail", async (page) => {
      await page.getByText("You get ay-claude-gmail").waitFor();
      await hasKey(page, "claude-gmail", "Alex");
    }),
  },
  {
    name: "account-add-key-left",
    path: "/accounts?add",
    mock: "keyfails",
    act: addNamed("gmail", (page) => page.getByText("Its key is not made yet").waitFor()),
  },
  {
    name: "account-add-key-again",
    path: "/accounts?add",
    mock: "keyfails",
    sizes: ["wide"],
    act: addNamed("gmail", async (page) => {
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByText("You get ay-claude-gmail").waitFor();
      await hasKey(page, "claude-gmail", "Alex");
    }),
  },
  {
    name: "account-add-key-raced",
    path: "/accounts?add",
    mock: "raced",
    sizes: ["wide", "phone"],
    act: addNamed("gmail", async (page) => {
      await page.getByText("Another key is called claude-gmail").waitFor();
      if ((await page.getByLabel("Name of the key").inputValue()) !== "claude-gmail-2") throw new Error("no other name is suggested");
    }),
  },
  {
    // the key is there after all: a second one is not made
    name: "account-add-key-lost",
    path: "/accounts?add",
    mock: "answerlost",
    sizes: ["wide"],
    act: addNamed("gmail", async (page) => {
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByText("You get ay-claude-gmail").waitFor();
      await hasKey(page, "claude-gmail", "Alex");
    }),
  },
  {
    name: "account-add-key-who",
    path: "/accounts?add",
    mock: "adminkey,owners",
    act: addNamed("gmail", (page) => page.getByRole("radio", { name: "Robin" }).click(), "Admin key"),
  },
  {
    name: "account-add-key-who-done",
    path: "/accounts?add",
    mock: "adminkey,owners",
    sizes: ["wide"],
    act: addNamed(
      "gmail",
      async (page) => {
        await page.getByRole("radio", { name: "Robin" }).click();
        await page.getByRole("button", { name: "Make the key" }).click();
        await page.getByText("Robin gets ay-claude-gmail").waitFor();
        await hasKey(page, "claude-gmail", "Robin");
      },
      "Admin key",
    ),
  },
  {
    name: "account-add-bought-key",
    path: "/accounts?add",
    mock: "keyfails",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await newKey("example-key")(page);
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Add it" }).click();
      await page.getByText("Its key is not made yet").waitFor();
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
  {
    // a wrong key: the page says which key is meant
    name: "account-key-address-refused",
    path: bought,
    act: async (page) => {
      await button("Edit")(page);
      await page.getByLabel("Address").fill("https://new.acme.test/v1");
      await page.getByLabel("A key of this account").fill("sk-acme-another");
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("That is not a key of this account").waitFor();
    },
  },
  {
    // the admin key shows no key
    name: "account-key-address-admin-key",
    path: bought,
    mock: "adminkey",
    sizes: ["wide"],
    act: async (page) => {
      await button("Edit")(page);
      await page.getByLabel("Address").fill("https://new.acme.test/v1");
    },
  },
  { name: "account-way-out-owner-only", path: client, mock: "manager", sizes: ["wide"], act: button("Edit") },
  // two keys: nobody but an owner has one key to show for both
  { name: "account-address-owner-only", path: bought, mock: "manager", sizes: ["wide", "phone"], act: button("Edit") },
  {
    name: "account-test-too-many",
    path: client,
    mock: "toomany",
    sizes: ["wide"],
    act: async (page) => {
      await button("Test")(page);
      await page.getByText("Too many checks").waitFor();
    },
  },
  { name: "account-off", path: client, act: button("Turn off") },
  { name: "account-remove", path: client, act: button("Remove") },
  { name: "account-test", path: client, act: button("Test"), wait: 900 },
  { name: "account-test-out", path: "/accounts/one?id=copilot-work.json", act: (page) => page.getByRole("button", { name: "Test" }).click(), wait: 900, sizes: ["wide"] },

  {
    name: "keys-new-no-accounts",
    path: "/keys?new",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("combobox", { name: "Same accounts as" }).selectOption("laptop");
      await page.getByText("2 accounts.").waitFor();
      await noNames(page);
    },
  },
  {
    name: "keys-no-accounts",
    path: "/keys",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page, size) => {
      await page.getByText("nightly-report").filter({ visible: true }).first().waitFor();
      if (size === "wide") await page.getByText("1 account", { exact: true }).first().waitFor();
      await noNames(page);
    },
  },
  {
    name: "keys-find-no-accounts",
    path: "/keys",
    mock: "recruiter",
    sizes: ["wide"],
    act: async (page) => {
      // an account is not found by its name
      await page.getByLabel("Search keys").fill("claude-work");
      await page.getByText("acme-ci").first().waitFor({ state: "detached" });
    },
  },
  {
    name: "key-detail-no-accounts",
    path: "/keys/phone",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByText("2 accounts. Their names are for people who see accounts.").waitFor();
      await noNames(page);
    },
  },
  {
    name: "key-detail-unnamed-no-accounts",
    path: "/keys/unnamed%3A1f4e77d0",
    mock: "recruiter",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByText("All of main. Their names are for people who see accounts.").waitFor();
      await noNames(page);
    },
  },
  {
    name: "key-accounts-no-accounts",
    path: "/keys/phone",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Change who answers", exact: true }).filter({ visible: true }).click();
      await page.getByText("Picking accounts one by one takes the right to see them.").waitFor();
      if (await page.getByRole("checkbox", { name: /^claude-/ }).count()) throw new Error("a role without accounts see got the account picker");
    },
  },
  {
    name: "search-no-accounts",
    path: "/keys",
    mock: "recruiter",
    sizes: ["wide"],
    act: async (page) => {
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByRole("combobox").last().fill("claude");
      await noNames(page);
    },
  },
  {
    name: "access-keys-no-accounts",
    path: "/access?tab=keys",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByText("Which key reaches which account is for people who see accounts").waitFor();
      await noNames(page);
    },
  },
  {
    name: "access-person-no-accounts",
    path: "/access?person=7a1b",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByText("2 accounts", { exact: true }).waitFor();
      await noNames(page);
    },
  },
  {
    name: "routing-no-accounts",
    path: "/routing?key=phone&model=claude-sonnet-5-6",
    mock: "auditor",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByText("The names are for people who see accounts.").waitFor();
      await noNames(page);
    },
  },
  ...["/usage", "/usage?tab=work", "/usage?tab=limits", "/usage?tab=live", "/logs", "/logs?tab=gateway", "/history"].map(
    (path): Shot => ({
      name: `${path.slice(1).replace(/\?tab=|\//, "-")}-no-accounts`,
      path,
      mock: "auditor",
      sizes: ["wide", "phone"],
      act: async (page) => {
        await page.waitForLoadState("networkidle").catch(() => {});
        await noNames(page);
        // nothing to pick an account with
        if (await page.getByRole("group", { name: /^(Split|Count) by$/ }).getByRole("button", { name: "Account", exact: true }).count()) throw new Error("a role without accounts see can split by account");
        if (await page.getByLabel("Account", { exact: true }).count()) throw new Error("a role without accounts see can filter by account");
      },
    }),
  ),
  {
    name: "logs-one-no-accounts",
    path: "/logs",
    mock: "auditor",
    sizes: ["wide"],
    act: async (page) => {
      await row("16:18:57")(page);
      await page.getByText("An account").first().waitFor();
      await noNames(page);
    },
  },
  // the names of accounts alone: the usage, the logs and the history say which account
  ...["/usage?by=account", "/usage?tab=limits", "/usage?tab=live", "/logs", "/history"].map(
    (path): Shot => ({
      name: `${path.slice(1).replace(/\?tab=|\?by=|\//, "-")}-names`,
      path,
      mock: "reader",
      sizes: ["wide", "phone"],
      act: async (page) => {
        await page.waitForLoadState("networkidle").catch(() => {});
        await someName(page);
        if (path.startsWith("/usage?by") && !(await page.getByRole("group", { name: "Split by" }).getByRole("button", { name: "Account", exact: true }).count())) throw new Error("a role with the names of accounts can't split by account");
      },
    }),
  ),
  {
    // and the keys say how many accounts, as without the right
    name: "keys-names",
    path: "/keys",
    mock: "reader",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByText("acme-ci").first().waitFor();
      await noNames(page);
    },
  },
  {
    // the viewer that comes with the gateway has them, and no page for accounts
    name: "usage-account-viewer",
    path: "/usage?by=account",
    mock: "viewer",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.waitForLoadState("networkidle").catch(() => {});
      await someName(page);
      if (await page.getByRole("link", { name: "Accounts", exact: true }).count()) throw new Error("the viewer has a link to the accounts");
    },
  },

  // People and roles
  { name: "access", path: "/access" },
  { name: "access-person", path: "/access?person=7a1b" },
  { name: "access-me", path: "/access/me" },
  { name: "access-me-no-computer", path: "/access/me", mock: "nocomputer", sizes: ["wide", "phone"] },
  { name: "access-me-computers-failed", path: "/access/me", mock: "nodevices", sizes: ["wide"], act: (page) => page.getByText("could not be read").waitFor() },
  { name: "access-computer-away", path: "/access/me", act: button("Take Studio away") },
  {
    name: "access-computer-gone",
    path: "/access/me",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Take Studio away" }).click();
      await page.getByRole("button", { name: "Take it away", exact: true }).click();
      await page.getByText("Studio is not connected any more").waitFor();
      await page.getByRole("button", { name: "Take Studio away" }).waitFor({ state: "detached" });
    },
  },
  {
    // of somebody else: asked for the password
    name: "access-person-computer-gone",
    path: "/access?person=7a1b",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Take Sam's laptop away" }).click();
      await page.getByRole("button", { name: "Take it away", exact: true }).click();
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("dialog", { name: "Take the computer away" }).getByRole("button", { name: "Take it away" }).click();
      await page.getByText("No computer", { exact: true }).waitFor();
    },
  },
  {
    name: "computer",
    path: "/#device=ABCD-EFGH",
    act: async (page) => {
      await page.getByRole("heading", { name: "MacBook of Ada wants to connect" }).waitFor();
      await page.getByText("ay-laptop").waitFor();
      if (!page.url().endsWith("/admin/access/computer")) throw new Error(`the code is still in the address: ${page.url()}`);
    },
  },
  { name: "computer-long", path: "/#device=LONG-NAME", sizes: ["phone"], act: (page) => page.getByText("wants to connect").waitFor() },
  { name: "computer-type", path: "/access/computer" },
  {
    name: "computer-typed-wrong",
    path: "/access/computer",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Code").fill("abc");
      await page.keyboard.press("Enter");
      await page.getByText("8 letters and digits").waitFor();
    },
  },
  {
    // with the keyboard alone, from the code to the end
    name: "computer-done",
    path: "/access/computer",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.keyboard.type("abcd efgh");
      await page.keyboard.press("Enter");
      await page.getByText("wants to connect").waitFor();
      await page.keyboard.type("example-password");
      await page.keyboard.press("Enter");
      await page.getByText("MacBook of Ada is connected").waitFor();
    },
  },
  {
    name: "computer-listed",
    path: "/#device=ABCD-EFGH",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Connect it" }).click();
      await page.getByRole("link", { name: "Show your computers" }).click();
      await page.getByText("Not seen yet").waitFor();
    },
  },
  { name: "computer-over", path: "/#device=OVER-OVER", sizes: ["wide", "phone"], act: (page) => page.getByText("This code is over").waitFor() },
  {
    name: "computer-over-late",
    path: "/#device=ABCD-EFGH",
    mock: "codeover",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("Your password").fill("example-password");
      await page.getByRole("button", { name: "Connect it" }).click();
      await page.getByText("This code is over").waitFor();
    },
  },
  {
    name: "computer-signed-out",
    path: "/#device=ABCD-EFGH",
    mock: "out",
    act: (page) => page.getByText("A computer wants to connect").waitFor(),
  },
  {
    name: "computer-signed-in",
    path: "/#device=ABCD-EFGH",
    mock: "out",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByLabel("User name").fill("Alex");
      await page.getByLabel("Password", { exact: true }).fill("example-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.getByText("MacBook of Ada wants to connect").waitFor();
    },
  },
  {
    // the link in a tab that is open already
    name: "computer-same-tab",
    path: "/keys",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByText("nightly-report").first().waitFor();
      await page.evaluate(() => void (location.hash = "#device=ABCD-EFGH"));
      await page.getByText("MacBook of Ada wants to connect").waitFor();
    },
  },
  { name: "computer-viewer", path: "/#device=ABCD-EFGH", mock: "viewer", sizes: ["wide"], act: (page) => page.getByText("wants to connect").waitFor() },
  {
    name: "computer-adminkey",
    path: "/#device=ABCD-EFGH",
    mock: "adminkey",
    sizes: ["wide", "phone"],
    act: (page) => page.getByText("Sign in as yourself first").waitFor(),
  },
  { name: "computer-down", path: "/access/computer", sizes: ["wide"], act: async (page) => {
    await page.context().addCookies([{ name: "mock", value: "down", domain: "127.0.0.1", path: "/admin" }]);
    await page.getByLabel("Code").fill("ABCD-EFGH");
    await page.keyboard.press("Enter");
    await page.getByText("The gateway does not answer").waitFor();
  } },
  { name: "access-password", path: "/access/me", act: button("Change") },
  { name: "access-reset", path: "/access?person=7a1b", act: button("Send a new link") },
  { name: "access-role-change", path: "/access?person=7a1b", act: (page) => page.getByRole("radio", { name: "Admin" }).click() },
  { name: "access-role-accounts", path: "/access?person=9c2d", act: (page) => page.getByRole("radio", { name: "Key manager" }).click() },
  {
    name: "access-role-equal",
    path: "/access?person=3d44",
    mock: "deputy",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("radio", { name: "Viewer" }).click();
      await page.getByLabel("Your password").fill("example-password");
      await button("Change the role")(page);
      await page.getByText("may do as much as you").waitFor();
    },
  },
  { name: "access-invite", path: "/access?invite", act: (page) => page.getByLabel("Name").fill("Mia") },
  {
    name: "access-invite-no-accounts",
    path: "/access?invite",
    mock: "recruiter",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByLabel("Name").fill("Mia");
      await page.getByRole("radio", { name: "Key manager" }).click();
      await page.getByText("Picking accounts takes the right to see them.").waitFor();
      if (await page.getByRole("checkbox", { name: /^claude-personal/ }).count()) throw new Error("a role without accounts see got the account picker");
    },
  },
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
    path: "/access?person=7a1b", mock: "elsewhere",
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
    // Ask AI has no look, only its one right
    name: "access-roles-ask",
    path: "/access?tab=roles",
    mock: "custom",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Accountant" }).click();
      await page.getByRole("checkbox", { name: "Use Ask AI" }).click();
    },
  },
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
  {
    name: "access-roles-names",
    path: "/access?tab=roles",
    sizes: ["wide", "phone"],
    act: async (page) => {
      await page.getByRole("button", { name: "Viewer" }).click();
      const names = page.getByRole("checkbox", { name: "See account names" });
      if (!(await names.isChecked()) || (await page.getByRole("checkbox", { name: "See Accounts" }).isChecked())) throw new Error("the viewer has the names of accounts and not the look");
    },
  },
  {
    // without the look the names can stand alone
    name: "access-roles-names-own",
    path: "/access?tab=roles",
    mock: "custom",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Accountant" }).click();
      const names = page.getByRole("checkbox", { name: "See account names" });
      if (!(await names.isChecked()) || !(await names.isDisabled())) throw new Error("the look at the accounts does not show their names as given");
      await page.getByRole("checkbox", { name: "See Accounts" }).click();
      await names.click();
      await page.getByRole("button", { name: "Save" }).waitFor();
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
      await page.getByRole("button", { name: "Restart now" }).click();
      await page.getByText("It lets the running requests finish").waitFor();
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
      await page.getByRole("button", { name: "Restart now" }).click();
      await page.route("**/admin/api/**", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
      await page.getByText("It does not answer right now").waitFor();
      await page.unroute("**/admin/api/**");
      await page.getByText(/^The gateway is back/).waitFor();
    },
  },
  { name: "settings-restart-hand", path: "/settings", mock: "norestart", sizes: ["wide", "phone"], act: button("Restart") },
  {
    name: "settings-restart-hand-back",
    path: "/settings",
    mock: "norestart",
    sizes: ["wide"],
    act: async (page) => {
      await page.getByRole("button", { name: "Restart" }).click();
      await page.getByText("Restart it on the gateway's machine").waitFor();
      await page.route("**/admin/api/gateway", (route) => route.fulfill({ status: 502, body: "Bad Gateway" }));
      await page.getByText("It does not answer right now").waitFor();
      await page.unroute("**/admin/api/gateway");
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
  // a version with another address or proxy is for owners
  { name: "settings-back-owner-only", path: "/settings", mock: "deputy", sizes: ["wide", "phone"], act: button("Look at 2 November") },
  { name: "settings-ask-none", path: "/settings", mock: "asknone", sizes: ["wide"], act: (page) => page.getByRole("switch", { name: "Ask AI" }).click() },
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
