# The back office

The page at `/admin`: React, TypeScript, Tailwind and shadcn/ui on Base UI, built with Vite and Bun.
The build goes to `internal/adminpage/web2` and is committed, so `go build` needs no Bun.

```sh
bun install
bun run dev                                 # http://localhost:5183/admin/ with the mock server
GATEWAY=http://127.0.0.1:8318 bun run dev   # with a gateway of your own, a test one
bun run test                                # helpers, confirm flow, live updates
bun run build                               # types, build, sizes
bun run shots                               # every screen at 1440, 1000 and 380, needs Chrome and a build
GATEWAY=http://127.0.0.1:8318 ADMIN_KEY=... bun run shots   # the main pages of a test gateway, in full height
SHOTS_WIDTHS=1440,900,390 bun run shots usage   # other widths
bun run check                               # does the committed build fit the source? CI runs it too
GATEWAY=http://127.0.0.1:8318 NAME=... PASSWORD=... bun scripts/first-visit.ts   # how long the first visit of each page takes
```

The mock signs in with `example-password` or the admin key `example-admin-key`. Add `?mock=bad`,
`?mock=empty` or `?mock=viewer` to an address to see that state, all of them are listed in `mock/server.ts`.
`?mock=` goes back to normal.

## Where things are

| Path | What |
| --- | --- |
| `src/routes.tsx` | the one list of pages: address, sidebar, rights, code splitting |
| `src/lib/lazy-page.tsx` | a page with its code in a file of its own, see "How pages load" |
| `src/pages/<name>/` | one folder per page, all its files in it. `pages/ask` is the Ask AI panel |
| `src/shell/` | sidebar, search, banner for a broken config file, and `Page`, the frame of every page |
| `src/components/ui/` | the common parts. `icon.tsx` and `drawings.tsx` are one level up |
| `src/api/` | client, session and rights, error words, and the data more than one page uses |
| `src/api/events.ts` | keeps an open page up to date, see "How a page stays fresh" |
| `src/confirm/` | the box that asks for the password or the admin key |
| `src/lib/format.ts` | numbers, money and times. `src/lib/words.ts` has names of providers and apps |
| `src/styles/` | `app.css` has the colours and sizes, `parts.css` the classes of the design |
| `mock/routes/`, `mock/data.ts` | the made-up gateway, one file of routes per page |

## Add a page

Every page has its folder and its line in `src/routes.tsx` already. `src/pages/overview` is the example to copy.

1. **Page.** Export a default component from `src/pages/<name>/index.tsx` and put everything into `<Page>`:

   ```tsx
   export default function Keys() {
     return (
       <Switch>
         <Route path="/keys/:name">{({ name }) => <OneKey name={name} />}</Route>
         <Route><KeyList /></Route>
       </Switch>
     );
   }
   ```

   Everything below `/keys` belongs to the page (`Switch`, `Route` and `Link` are from `wouter`). An id that can
   hold a slash goes into the query: `/accounts/one?id=...`, made with `part(id)`. CSS of one page sits next to
   it, inside `@layer components {}`.

2. **Data.** One hook per question, in the folder of the page, or in `src/api` when a second page needs it:

   ```tsx
   const keys = useQuery({ queryKey: ["keys"], queryFn: ({ signal }) => api.get<KeyList>("/consumers", { signal }) });
   <Loaded what="The keys" query={keys}>{(data) => <KeyTable keys={data.consumers} />}</Loaded>
   ```

   `Loaded` draws the skeleton, the refusal and "try again". After a change call `useReadAgain()("keys", "accounts")`
   with the first word of each query key that is old now.

3. **Changes.** Every change goes through `useConfirmed()`, also when it asks nothing today. The gateway decides:

   ```tsx
   const confirmed = useConfirmed();
   const done = await confirmed.run(() => api.put("/consumers/laptop/accounts", body));
   if (!done) return; // the person closed the box
   toast({ text: "Saved", undo: () => api.post("/consumers/laptop/undo") });
   ```

   Where the design has the password field inside the dialog, pass the route it is for,
   `useConfirmed({ action: "POST /consumers/:name/revoke" })`, and draw `<ConfirmField c={confirmed} />`. See
   `PutBackDialog` in `src/shell/broken.tsx`. Show a refusal with `say(error)`; `say(error, { followed: "..." })`
   gives a code words of its own.

4. **Rights.** `const can = useCan()`, then `can("keys", "change") && <Button>New key</Button>`. Hide what would be
   refused. The gateway checks again.

5. **States.** Build each one: loading, empty (`Empty`), nothing found (`NothingFound`), refused (`Loaded` does it),
   and a broken config file: `<Page locks>` shows the banner and stops every button of a page that writes settings.

6. **Phone.** Below 640 px a table becomes a list with `phone={(row) => ...}`, dialogs open from the bottom, and
   `<Page main={<Button variant="primary">...}>` puts the main button above the tab bar. In Tailwind, `narrow:` is
   up to 1100 px and `phone:` up to 640 px. Small buttons, links, switches and tabs get a 40 px touch area there
   from `styles/parts.css`, without growing.

7. **Mock and pictures.** Add `mock/routes/<name>.ts` (`refuse()` answers with an error, `asks()` wants the
   password) and the screens to `scripts/shots.list.ts`. `bun run shots <name>` fails on page errors and on text
   that runs out of its box; `=<name>` takes that one screen only and `SHOTS_TEXT=1` writes its words next to the
   picture. What a page changes in the mock belongs to one browser: keep it with `perBrowser()` from
   `mock/lib.ts`, never in a variable of the module, or one screen changes the picture of another.

## How pages load

The first load has the sign-in and the frame only, `bun run build` fails above 150 kB. Every page, the search and
Ask AI have a file of their own through `lazyPage`. The shell gets these files one by one, in the order of the menu,
while the browser has nothing else to do, so a first click finds the code and draws the page in the same frame.
Don't use `React.lazy` with `Suspense` for something a click opens: React keeps the fallback for 300 ms, also when
the file took 5. A click that comes before the file keeps the page on screen until the file is there
(`holdNav`). What stands in `<main>` while it waits is seen only after a reload onto a page.

A page can also export `warm`, which asks for what the page shows first. The menu calls it when the pointer or the
keyboard comes to the link, so the answer is there with the click:

```tsx
export const warm: Warm = (client, can) => void (can("keys") && client.prefetchQuery(keysQuery));
```

Give the hook and `warm` the same object (`keysQuery`) and the same right, or the page asks a second time.
`scripts/first-visit.ts` prints what the main area holds after each first click, with the milliseconds.

`openAsk("question")` from `src/shell/state.ts` opens Ask AI with a first question. `useLive()` has the numbers
of the event stream.

## How a page stays fresh

The gateway says in one stream which parts changed, and `src/api/events.ts` reads the queries of the page that have to do
with them again. A new query needs a line in `reads` with the parts it comes from, `events.test.ts` fails without it.
Don't add a `refetchInterval` of a second: `often` is only the net below the stream. A part that changes with every
request should have a small route of its own, like `/accounts/limits`, which `patches` puts into the big answer.
A list that gets rows on top needs keys that stay with their row, and `useReading` from `src/lib/reading.ts`, or it
moves under somebody who reads further down. An age counts with `useSecond()`.

In the mock `?mock=nostream` is a line that doesn't get through, and `?mock=traffic` has requests all the time.
What the gateway itself learns needs a part in `marks()` in `internal/api/server_changes.go`, with its rights in `eventParts`.

## Rules

- Numbers, sums and prices come from the gateway. The page never works them out, and shows them through `format.ts`.
  Only the charts of the live view add up tokens, of the requests of the last minutes the gateway sends one by one.
- Times are those of the gateway: `useTimes()`, never `toLocaleString()`. Usage by the hour has its hours in UTC.
- Keys, passwords and one-time links live in component state only. Never in `localStorage`, an address, a log or a
  query cache. Show a new key with `SecretBox`.
- Everything from the API is text. No `dangerouslySetInnerHTML`.
- The content policy allows no inline script, no `<style>` element and nothing from another host. The `style` prop
  of React is fine.
- Real buttons, links and labels. A status is a shape and a word (`Status`), never a colour alone. One orange button
  per screen. Always dark, no animations.
- Pin exact versions. Ask before adding a package.
- Commit `internal/adminpage/web2` once, when branches come together, or each branch conflicts with the next.

## The session stays in its tab

The token of a session is in `sessionStorage` and goes to the gateway in `X-Ay-Admin-Token`. It is never handed to
another tab, so a new tab signs in again. The form starts with the user name, which a signed-in tab tells over
`BroadcastChannel("ay-admin")`, and with the cursor in the password field. That sign-in goes out with the cookie of
the browser, and for the same person the gateway adds a token to the session it has: the new tab gets its own
token, the first one keeps working, and a sign-out ends both. The page does nothing for that, see
[docs/admin-people.md](../docs/admin-people.md#sessions). A sign-out is told over the channel. A session the gateway
ended (401 `signed_out`) is not told: when somebody else signs in at this browser the session of the first tab ends,
and telling that would sign the new tab out again.

Why no handover: the page used to give the token to any tab that asked on that channel. A channel is open to every
script of this address, also one in a document that is not this page. We looked at a ticket from the gateway
(`POST /session/tab`, redeemed by the new tab) and at an answer encrypted for a key the new tab makes (ECDH). Neither
is stronger against such a script: it sends the same cookie, has the same origin and can make a key pair like a new
tab does, so the tab that answers can't tell the two apart. Encryption only stops a script that listens without
asking. So the token stays where it is, and what keeps other documents of this address from running script at all
is the gateway's policy for them, see [docs/admin-page.md](../docs/admin-page.md).

## Missing in the gateway

The page leaves out what the gateway doesn't say. `latest_version` in `/admin/api/gateway` is never there: the gateway asks
nobody for new releases.

The mock asks for the password where the gateway asks each time. `?mock=always` makes it ask everywhere, as a
gateway with `management.confirm-changes: always` does.
