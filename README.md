# Scena (working name)

[![CI](https://github.com/ChronosSF/scena/actions/workflows/ci.yml/badge.svg)](https://github.com/ChronosSF/scena/actions/workflows/ci.yml)

An illustrated link-in-bio. Instead of a list of buttons, a person's page is a drawing: tap the
sketchbook for the portfolio, the envelope for commissions, the cat for the newsletter. The
platform adds the life to any drawing: hand-drawn line boil, a lift on hover, a ring that draws
itself, a reveal panel, a plain-text list for screen readers, light and dark mode, and reduced
motion.

This repository holds the scene format, the renderer that turns a scene and a page into one
self-contained HTML file, and the **studio**: an illustrator drops in their own drawings (SVG,
or PNG from Procreate), marks which ones are clickable, attaches links, and exports the page.
The studio also has the plan's first product in it, a links-only mode: a ready-made scene whose
drawings are fixed, where a person fills in the links, the words and the colours. The scene is
chosen in a picker whose cards are the page itself, live, not pictures of it, and the page goes
along when another is chosen ([ADR 0028](docs/adr/0028-switching-scene.md)).
The studio runs in two places from the same code: as one HTML file that opens from disk, for
pitching, and inside the web app, which is where sign-in, saved drafts and publishing are built.
Today the web app has the studio and sign-in: a visitor tries the studio first and signs in
from its top bar, by an emailed link or code, or by Google, and comes back to their work. Once
signed in, a page on a ready-made scene is saved to their account two seconds after they stop
typing, and opens on their other devices.
The product plan is in [docs/development-plan.md](docs/development-plan.md); the work it describes is
tracked as [milestones and issues on GitHub](https://github.com/ChronosSF/scena/milestones).

## Stack

- TypeScript end to end in a pnpm workspace; Node 24 runs the scripts directly.
- `@scena/scene`, `@scena/renderer` and `@scena/scenes` are pure TypeScript packages, used as source with no build step.
- The page runtime is compiled by esbuild and inlined with a CSP hash; it stays within its 5 KB budget.
- The studio is a React 19 package, `@scena/studio`. Its interface uses headless Radix primitives
  (menus, popovers, tooltips) and Lucide icons, styled by hand; the design system is in
  [docs/design/studio-ui.md](docs/design/studio-ui.md), and its theme is also the web app's
  ([docs/design/app-pages.md](docs/design/app-pages.md)). Two apps mount it:
  - `apps/studio` builds it with Vite 8 into one HTML file that opens from disk.
  - `apps/web` is Next.js 16 (App Router). It loads the studio in the browser only, at `/studio`.
- Both apps carry a Content Security Policy, so markup from a document cannot run script even
  if a sanitiser misses it. The single-file build names the bundled app and the page runtime by
  hash, at build time. The web app names its scripts by a nonce made for each request, and the
  page runtime by hash. The Vite dev server has no policy; `pnpm verify:studio` and
  `pnpm verify:web` check the builds in a browser.
- `@scena/db` is the database, for server code only: Postgres 17 through Drizzle ORM and
  postgres.js, with migrations written by drizzle-kit from the schema. It holds users, pages,
  reserved handles and the audit log. A page's draft is stored as the PageDocument it is, and
  only once the scene package's validators have passed it. It has the rules for a page's
  address: who may take one, a left address held for 30 days, an address on a page never
  published and whose owner has not signed in released after 90, and the live check. The web app
  makes a person's profile with it at their first sign-in, keeps a signed-in person's draft in it
  through a server action, and gives their page its address through the picker's. Locally it
  runs in Docker (below).
- Sign-in is Supabase Auth, used from the web app's server alone through `@supabase/ssr`: the
  session is in an `HttpOnly` cookie of the app's own host, renewed by `proxy.ts`, and no
  Supabase client or key reaches a browser. It is built and checked against Supabase's local
  stack in Docker (below); no hosted Supabase project exists yet.
- `apps/edge` is the Cloudflare Worker that will serve published pages: a handle or a custom
  hostname is a pointer in KV, kept a minute in the isolate, to a page in R2 under its revision,
  streamed through the edge cache with the page's own script hash in its policy header; the
  typefaces' files at `/fonts/`; a page's link preview image under its address, while the address
  shows the page; a page's two beacons, a view and a followed link (`POST /_/v` and `/_/c`),
  answered 204, a browser's each written to Analytics Engine as one data point of its checked
  values and the country Cloudflare gives, and a known bot's not at all, and a load's two times
  (`POST /_/t`), its LCP and INP, likewise but with nothing beside them, to a dataset of their own
  that `/admin` reads by the week ([ADR 0020](docs/adr/0020-speed-for-visitors.md)) (the web app's nightly job
  then keeps each day's totals in the database, `page_stats_daily`:
  [ADR 0018](docs/adr/0018-nightly-rollup.md), and its stats page, `/stats`, shows a page's owner
  those days and today's from Analytics Engine: [ADR 0019](docs/adr/0019-stats-page.md)); and two pages of its own, made by the
  renderer, "No page here" and "Nothing here yet". What a browser has already is a 304 with no body, and while KV
  cannot be read an address is answered by the pointer read last, for eleven minutes at most (ADR 0013, "What issue
  117 adds"). `src/contract.ts` is what the publish pipeline writes to. It runs and is
  checked locally in workerd, through Wrangler's Miniflare; nothing is deployed, and no
  Cloudflare account exists yet.
- The publish pipeline is the web app's (`apps/web/publishing/`): Publish in the studio checks the
  page, asks Google Web Risk about its links (the plan says Safe Browsing; ADR 0014 says why
  not), renders it with `renderPage`, draws its link preview image (the renderer's `renderOg`, `@scena/renderer/card`,
  rasterised by `@resvg/resvg-js` with the static TrueType files in `fonts/`), puts both into R2
  under its revision and writes the pointer in KV, inside the database's transaction, as every
  operation that changes what a published page's addresses show does (a page never published
  has no pointer). A live page the app would render otherwise than it is, after a change to the
  renderer's page or to its scene, is rendered again by the nightly job, 300 a night, or at once by hand
  (`/nightly?render`, with the job's secret: ADR 0014, "What issue 121 adds"). It reaches R2, KV and Google by the
  production code up to the wire; with no Cloudflare account and no Google key, the checks put
  local stand-ins at the other end, and the Worker above serves what they were sent. Without its
  configuration (`.env.example`) a server publishes nothing, and says so; `pnpm dev:stand-ins` lends
  `pnpm dev:web` one, with the same stand-ins and Worker (below).
- Vitest for tests, `tsc` 7 for type checks, headless Chrome over CDP for end-to-end checks, and
  Lighthouse's Node module for the performance budget (`pnpm budget`, under "Numbers" below).

Why this and not the plan's full stack yet: [docs/adr/0001-tech-stack.md](docs/adr/0001-tech-stack.md).
How the studio came to run in two apps: [docs/adr/0004-one-studio-two-apps.md](docs/adr/0004-one-studio-two-apps.md).
The database package, its schema and why: [docs/adr/0005-database-package.md](docs/adr/0005-database-package.md).
Sign-in, the session cookie, the local stack, and what a hosted Supabase project will need: [docs/adr/0006-sign-in.md](docs/adr/0006-sign-in.md).
Saving the draft to the account, two tabs, and which draft opens: [docs/adr/0007-server-autosave.md](docs/adr/0007-server-autosave.md).
Who may take a page's address, the 30-day hold, the 90-day release, the picker, and how often an address may be changed and checked: [docs/adr/0008-handles.md](docs/adr/0008-handles.md).
The edge Worker, the contract the pipeline writes to, and what a deploy needs: [docs/adr/0013-edge-worker.md](docs/adr/0013-edge-worker.md).
The publish pipeline, its order and each place it can stop, the wire, the rate limit, and what a first real publish needs, and the live pages rendered again when the renderer changes: [docs/adr/0014-publish-pipeline.md](docs/adr/0014-publish-pipeline.md).
The link preview image, its fonts, how its text is fitted, its address and its tags: [docs/adr/0015-link-preview-image.md](docs/adr/0015-link-preview-image.md).

## Commands

Needs Node 24 or later and pnpm 10 (`corepack enable` gets the pinned pnpm).

```sh
pnpm install
pnpm dev          # the studio with hot reload at http://localhost:5173 (and /demo-desk.html)
pnpm dev:web      # the web app with hot reload at http://localhost:3100 (the studio is at /studio)
pnpm dev:stand-ins # beside it, what publishing, the emails and Pro need, on this machine (below)
pnpm build        # both apps: pnpm build:studio, then pnpm build:web
pnpm build:studio # apps/studio/dist/index.html (the studio), dist/demo-desk.html and dist/demo-frames.html, all self-contained
pnpm build:web    # the web app's production build, in apps/web/.next
pnpm preview      # serve the single-file build at http://localhost:4173
pnpm test         # the tests: renderer snapshots and parity, scene model, lint and safety checks, the list of ready-made scenes, studio editing operations, the scene picker, the links-only mode, the check on messages from the preview, saved work, file sniffing, both apps' policies, the web app's stylesheets holding the theme's tokens alone, frames, board and lettering, sign-in's rules (the way back, the session cookie, the configuration, what a person is told, the profile, the renewal of a session, what a browser is given, the local stack's settings), saving the draft to the account (what the server decides, which draft opens, the autosave in the browser, the studio's part of it), the page's address (the server actions, the picker's questions, the studio's row), the edge Worker (its answers, headers, caches and two pages, against stand-ins for KV, R2 and the edge cache), and the database package (some of them need a database, below; without one, those are skipped)
pnpm typecheck    # every package, both apps, the page runtime, the scripts and the tools
pnpm check        # typecheck + db:check + test + build

pnpm lint:scene packages/scenes/desk.scene.json packages/scenes/pia.page.json
```

### The local database

Needs Docker. `compose.yaml` runs Postgres 17 as one container, `scena-postgres`, on
`127.0.0.1:5435`, reachable from this machine only. The image is named by its digest, the same
one CI uses, so everyone runs the build that was tried:

```sh
docker compose up -d --wait   # start it, and wait until it takes connections
docker compose stop           # stop it; the data stays
docker compose down -v        # remove it and its data, for a clean start
```

Everything reads the database's address from `DATABASE_URL`; `.env.example` has the local one.
Set it in your shell (`export DATABASE_URL=…`, or `$env:DATABASE_URL = "…"` in PowerShell). With
it set, `pnpm test` and `pnpm check` also run the database tests, each run in a database of
its own that it makes, migrates and removes, so the tests neither read nor leave anything in
yours. A run that is cut short leaves its database behind; the next run removes it once it is
an hour old. Without `DATABASE_URL`, Vitest reports those tests as skipped. CI runs them against a
Postgres 17 service.

```sh
pnpm db:migrate   # applies the migrations the database at DATABASE_URL has not had, then the reserved handles; safe to repeat
pnpm db:generate  # after a change to packages/db/src/schema.ts: writes the migration for it into packages/db/migrations
pnpm db:check     # fails when the schema and the migrations disagree (needs no database; pnpm check runs it too)
```

### Sign-in and the local Supabase stack

Needs Docker. `supabase/config.toml` describes a local Supabase stack with only what sign-in
uses: Supabase Auth, the gateway in front of it, its Postgres, and Mailpit, a mail catcher that
keeps every email the stack sends. The Supabase CLI runs at one pinned version, fetched by pnpm
the first time (`tools/stack.ts`); it is not installed with the workspace.

```sh
pnpm stack:start            # start it, and apply the app's migrations to its database (the first start pulls about 2 GB of images)
pnpm stack:stop             # stop it; the data stays in its Docker volume
pnpm stack:remove           # stop it and remove its volume, for a clean start
pnpm stack:env              # the web app's variables for it, as KEY=value lines (--powershell: $env:KEY = "value")
pnpm stack:env --write      # the same, into apps/web/.env.local, which Next.js reads and git ignores; the file's other lines stay
```

To try sign-in: `pnpm stack:start`, then `pnpm stack:env --write`, then `pnpm dev:web`, and open
http://localhost:3100/studio. The emails arrive at http://127.0.0.1:54424, and the sign-in page
offers to type the code from them. The stack's containers are `supabase_db_scena`,
`supabase_auth_scena`, `supabase_kong_scena` and `supabase_inbucket_scena`, on ports 54421 (the
gateway), 54422 (Postgres) and 54424 (the mail catcher). **The CLI publishes them on every
network interface, not on 127.0.0.1 alone, and its database password is a well-known local
one**: stop the stack on a network you do not trust.

To try saving to the account: signed in, choose a ready-made scene (More, "Choose a ready-made
scene…") and type a link's title. The indicator in the top bar says "Saving…", then "Saved" two
seconds after the last keystroke; the page is in `pages` in the stack's database, with no
handle yet. Open the studio in a second tab and edit there to see the first tab say "Changed
elsewhere"; cut the connection in the browser's developer tools to see "Offline, retrying". A
page on drawings of your own stays in the browser, and the indicator says so. Sign in on a
second browser and edit there, then reload the first: the newer version opens, and nothing is
asked. `pnpm stack:start` applies the app's migrations each time; a stack that was already
running when a migration was added needs `pnpm db:migrate`, with `DATABASE_URL` set from
`pnpm stack:env`.

`/admin` opens for a profile with `is_admin` set, which nothing in the app sets; to anyone else it is
the response of an address with nothing at it. On the local stack, after signing in once:

```sh
docker exec supabase_db_scena psql -U postgres -c "update users set is_admin = true where email = 'you@example.com'"
```

Google sign-in is off unless switched on in both places: the app with `SCENA_GOOGLE_SIGN_IN=on`,
and the stack by starting it with `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true` and the client id
and secret from Google's console in `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and
`SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`. No Google credentials exist for this project yet.

### Publishing, the emails and Pro by hand

With the stack alone, `pnpm dev:web` says that publishing is not set up, and sends no email. What
those need is Cloudflare, Google, Resend and Stripe, which exist here only as the checks' stand-ins
(`tools/outside.ts`), with the edge Worker run in workerd. With the stack up and its variables written
(above), one command starts them all and keeps them up
([ADR 0030](docs/adr/0030-stand-ins-by-hand.md)):

```sh
pnpm dev:stand-ins          # until Ctrl+C; pnpm dev:web in another terminal, started before or after it
```

| Open | For |
|---|---|
| http://localhost:3100/studio | the app: sign in, choose a ready-made scene, give its links addresses, Publish |
| `http://127.0.0.1:3101/<address>` | the page you published, served by the Worker. The app's own words and links say `scena.example/<address>`, the placeholder host, which opens nowhere: put what follows its `/` here |
| http://127.0.0.1:3102/mail | the emails the app sent, the newest first, as text; reload it for more. Sign-in's own are Supabase's, in the stack's mail catcher (http://127.0.0.1:54424) |

It gives `pnpm dev:web` its variables in a block of their own at the end of `apps/web/.env.local`, which
Next.js reads again by itself, and takes the block out as it stops: publishing is then not set up again.
The rest of the file stays as it is, to the byte. The values are made up at each start, and the
stand-ins ask nothing of any other machine. It does not start with `NODE_ENV=production`, on a port that
is taken, or where one of its variables has a value of yours, in the shell or in a `.env` file of
`apps/web`: it says which, and changes nothing. **Killed with `kill -9`**, or by a power cut, it cannot
take the block out, and a publish then says that the links could not be checked: start it again, which
replaces the block, and stop it. A `kill -9` also leaves the Worker's two `workerd` processes running,
which hold nothing you need: with no checks running, `pgrep -af "$PWD/node_modules.*workerd"` at the
repository's root lists them, and `kill` with their two numbers stops them.

What works by hand while it runs:

- **Publishing**, and what follows it: a republish (the Worker has it within two seconds, where the
  deployed one takes up to a minute; reload the page, which a browser keeps for a minute too),
  unpublish, a change of address, the page's link preview image.
- **The emails**: the welcome, "Your page is live", a report of a page
  (`http://localhost:3100/report/<address>`), a page taken down from `/admin`, a deleted account.
- **Deleting an account** whose page was published, with its files.
- **Pro**: "Continue to payment" and "Billing and cancelling" lead to plain pages of the stand-in's, with
  buttons and no card, and what is pressed there reaches the app as Stripe's events would.
- **A domain, as far as "Waiting for the record"**: nothing here plays the DNS. The checks go further
  (`pnpm verify:web domains`).
- **The nightly job**, with the secret it was given:

  ```sh
  curl -H "Authorization: Bearer $(sed -n 's/^CRON_SECRET=//p' apps/web/.env.local)" http://localhost:3100/nightly
  ```

  With `/nightly?render` it does its last part alone: a page published before a change to the renderer
  or to its scene is rendered again.

What does not: every link is found safe; visits are taken by the Worker and counted nowhere, so
`/stats` stays at none; a renewal of Pro never comes. And what the stand-ins hold is in memory, while
the app's database stays: after a restart a page the app calls published is "No page here" until
something in it is changed and published again, and Pro bought before has no billing page. Deleting
the account clears both.

Other tools, all optional:

| Command | What it does |
|---|---|
| `pnpm gen` | Rebuilds the page runtime into `packages/renderer/src/runtime.generated.ts` (dev, build, test and typecheck run it first) |
| `pnpm encode:desk` | Regenerates `desk.scene.json` and `pia.page.json` from the hand-encoding of the original prototype |
| `pnpm encode:samples` | Regenerates `samples.json`: the frame-animated steaming mug sample |
| `pnpm fixtures` | Regenerates the test drawings in `fixtures/`, including the mug's three SVG frames, a blinking face as a PNG sequence and as an animated PNG, a paper texture, a drawn desk top and a lettered "Pia" (SVG and PNG) |
| `pnpm parity` | Confirms the renderer reproduces the prototype's `demo-desk.html` (apart from the runtime, and the changes `tools/parity.ts` names, each found once in the prototype's file) |
| `pnpm verify:studio [url]` | Drives the studio in headless Chrome through real mouse, touch, keyboard and file-chooser input, including taps in the preview that bring up a link's form and keep its panel open, and the page in its place, while it is edited, on a desktop and at 375 px, and the way back to the page's settings, and a page going to another scene and back with its links. Default target: the build from file://. Run `pnpm build` first. About two minutes |
| `pnpm verify:web [url]` | Starts the built web app's own server, one for each group of its checks, and drives it in headless Chrome: the policy the server sends with every page, the studio loading in the browser only, the typefaces' files at `/fonts/` and the studio taking every page typeface from them (the Typeface cards, a scene card, the canvas, the Preview), the app's pages taking Inter from them, opened cold with its file held back and then let go, with no other origin asked, the scene picker, a link filled in by typing, a tap in the preview that opens the page's panel and brings up the link's form, a reload, markup and added scripts that try to run, the landing page on the theme, light and dark, before and after a visit to the studio, and the landing page itself (its words, parts and tokens at three widths, light and dark, the desk live in its frame, the keyboard and axe, "Start with a scene" to the scene picker and never over someone's work, someone signed in, `?from=`, nothing of the studio's code or of another origin, its tags and its image), and the Privacy and Terms pages with the footer under every app page and sign-in's agreement. Then sign-in against the local stack, each person in a browser of their own, reading the emails from the mail catcher: from the studio and back with the work by the link and by the code, the link in a second browser, wrong, used and older links and codes, the cookie as the browser holds it, a session renewed by the proxy, `/admin` opening for its admin alone, sign-out, the refusals, Google, a phone, and the studio's top bar at the widths between a phone and a wide window. Then the draft saved to the account: a visitor unchanged, a page on one's own drawings kept in the browser, the page made by the first save, an edit in the database two seconds after the last keystroke, a reload, another device, a reload inside the two seconds, the connection cut and back, a draft the server refuses, the save action called without a session, two tabs, a device looked at again, signing in where the account has another version, switching devices back and forth, Back and Forward to the studio, the dialog for work set aside opening once, and the top bar with the indicator's words. Then the page's address: the inspector's row signed out and on drawings of one's own, the picker opening by itself after sign-in (not over work set aside), typing and each answer, the claim and what shows the address after it, two tabs, a change and the address left held, another device, no answer and the session ended, a phone, laptop widths with a 30-character address, and the round trip. Then publishing, with the edge Worker run in workerd and local stand-ins for R2, KV and Web Risk writing into its KV and R2: the typefaces' files put there by `pnpm fonts:upload`'s code, Publish with no address yet, "Your page is live" with how its link looks in a message (its picture the file R2 keeps, read by the app's own route), the page at its address byte for byte what was rendered, with the Worker's headers, and in Chrome, a republish seen once the edge reads its pointer again (kept two seconds here, where the Worker ships with a minute), a link on Google's unsafe list with Google's advisory under its row (at a phone's width and at 1440 px, light and dark), a link with no address or title, the rate limit, Publish pressed twice, the connection cut, two tabs, another device, Back and Forward, the version before, unpublish, a change of address, and one while KV takes one write a second for a key, an address claimed and never published with no pointer, the address in the strip and the row as a link to the live page (by the keyboard, at a phone's width and from 900 to 1440 px), the button's three faces at laptop widths, a phone, the page's link preview image at the address its tags give (another at a republish, the version before's own, gone with the page at an unpublish and back at the next publish), a page an earlier build published rendered again by the nightly job, with nothing else of it or of its owner's studio changed, and no secret in what a browser gets. Run `pnpm build` and `pnpm stack:start` first; without the stack each group that signs someone in is reported as skipped. With a URL it checks a server that is already running, such as `pnpm dev:web` with the stack's variables, one group after another. About two and a half minutes |
| `pnpm verify:runtime` | Checks every branch of the boil control (lite mode, slow device, Save-Data, reduced motion, offscreen, hidden, idle) on the built demo page, its frames given their length by the check, and that a change of the boil costs under 37.5 ms of processor time, whatever else the machine is doing; that frames flip, hold frame 1 and pause with it on `demo-frames.html`, that the demo page in a frame posts nothing to its parent when a drawing is tapped and never scrolls itself (only the studio's preview renders a page that does either), that the runtime reads the page's own data whatever ids its drawing holds, and a page rendered for publishing, served with its typefaces from one origin: it asks nothing of any other, a Latin page asks for its Latin file alone and a Polish name with a Bulgarian bio for the three subsets, and with its typeface held back and then let go its layout shift stays under 0.05 (on Linux, which has neither Arial nor Verdana, held in Liberation Sans and DejaVu Sans); and the link preview image against sheet K: three cards drawn by resvg beside the same cards as Chrome draws the sheet's composition, their lines broken alike and compared region by region (pictures in `tools/out/card-*.png`); and a published page's beacons as the server takes them: one view for a load, with the referrer's host alone and the viewport's class, a click for each link followed by the pointer, the keyboard, the middle button or Ctrl, the browser arriving where the link leads, its load's two times once as it is first hidden (its own LCP, and an INP after slow taps and none before any), and nothing from the demo pages, the studio's Preview, a page without ids, a page loaded hidden, or the page opened from a file or in a browser with no `sendBeacon` |
| `pnpm verify:edge` | Runs the edge Worker in workerd (Wrangler's Miniflare) with local KV and R2, filled as the publish pipeline will fill them, and asks it as curl asks: a published handle and its headers, a `HEAD`, a page whose script is an older runtime's, an unknown handle, a page not published, a custom hostname, the old address during and after its hold, the paths it answers without asking KV, the typefaces' files, a page's link preview image and the addresses that have none, a page served from the edge cache with its file gone from R2, a republish a minute after the pointer was read and not before, its memory of pointers staying bounded, what the asker has already (a 304 with no body, and never where the address holds something else by now), and KV and R2 that cannot be read, with a pointer kept and with none, each in the Worker's log. In headless Chrome: what a first visit asks for and a second is sent, on the wire; published pages, their script running under the header's policy, a drawing tapped, the typeface from `/fonts/` and no other origin asked; and "No page here" and "Nothing here yet", light and dark at 375 and 1280 px (pictures in `tools/out/edge-*.png`), with the 404's layout shift as its typeface arrives late; a page's beacons, as curl sends them and as Chrome does from a published page with a visitor's user agent, each written as one data point of its checked values and its country alone, which the Worker logs, and a load's two times as one point of their own with no country, and what is not one, or comes from curl itself or headless Chrome as it is, written not at all. A control Worker shows that a request of a Worker's own to the network would be seen; the edge's are none, with the app pointed at an address that does not exist. Needs no build; takes about a minute, the one a pointer is kept |
| `pnpm shots [url]` | Retakes the screenshots in `docs/design/`: the studio (desktop light and dark, 375 px, the scene picker), the landing page (whole, light, dark, 375 px) with its link preview image, and the sign-in page (light, dark, 375 px). Default target: the build from file://; the landing and sign-in pages need `pnpm build:web` and the local stack, and are skipped without them |
| `pnpm landing:card` | Draws the landing page's own link preview image, `apps/web/landing/link-preview.png`, 1200 by 630, in headless Chrome from its source (`apps/web/landing/card.ts`: the page's words, the desk still, Inter from `fonts/`), and keeps its source's SHA-256 beside it; `pnpm test` fails until it is run after a change to any of them |
| `pnpm legal` | Lists, in one line, what the Privacy and Terms pages still miss before launch: who runs Scena and where privacy requests go (`apps/web/legal/operator.ts`), and the real hosts in place of the example ones the texts name (`apps/web/legal/texts.ts`); it must list nothing before the site goes live ([ADR 0017](docs/adr/0017-legal-and-privacy.md)) |
| `pnpm fonts:upload` | Puts the typefaces' files into R2, where the Worker serves them at `/fonts/`, never replacing one that is there, with the publishing configuration of `.env.example`. Written for production; here it has only run against the local stand-in, in `pnpm verify:web` |
| `pnpm typefaces` | Reads the typefaces' files in `fonts/` and the system faces under `C:\Windows\Fonts`, prints each fallback face's numbers and each face's link preview files' (their letters, x-height and joined pairs), and says whether `TYPEFACES` and `THEME_FACE` (Inter) have them (Windows only) |
| `pnpm measure [--soft]` | Boil frame cost at 375×812 @3x with 1×, 4× and 6× CPU slowdown, against the original prototype; then the desk with three objects flipping frames at 6 fps |
| `pnpm budget [--write]` | The plan's performance budget, on four pages rendered as a publish renders them and served by the edge Worker in workerd, the HTML gzipped as the edge would send it: Pia's desk, the desk with the steaming mug, the desk with a paper background and her lettered name made in the studio, and a page with a Polish name and a Bulgarian bio. Lighthouse (its Node module, mobile preset, simulated slow 4G) loads each five times; the medians of Largest Contentful Paint, Cumulative Layout Shift and Total Blocking Time, each page's HTML gzipped and what it transfers, its requests (its own origin alone) and its one script (the runtime, by its hash) are held to the budget, and so are the demo files as built, the runtime and each typeface's files; a page or a face over its budget only when it is named, held at exactly its font files' bytes. Then the landing page, from the web app's build with no sign-in, five times as well: held to the same three timings, and to what it transfers and its script, limits of its own (`LANDING` in `tools/budget.ts`); its line goes into the run's tables (`tools/out/budget/tables.md`, CI's summary), not into this README. Fails on any number over its budget, or a size that is not the one under "Numbers" below; `--write` writes those tables. Run `pnpm build` first; Lighthouse's reports go to `tools/out/budget/`. Takes about three minutes |

The Chrome-based tools use the installed Chrome or Edge (or set `CHROME_PATH`). They write
screenshots and exports to `tools/out/`, which git ignores.

`pnpm verify:web`, `verify:studio` and `verify:runtime` run their checks in groups, side by side, each
group with a Chrome (and for the web app a server, a database and an edge Worker) of its own
([ADR 0029](docs/adr/0029-checks-side-by-side.md)). Each line has its group's name in it, the end says
what each took and says every failure again, and naming groups runs those alone:
`pnpm verify:web pipeline domains`. Two more groups than the machine has processors run at once; on
Windows, where a group costs more, a third as many as it has processors (`verify:web` then takes about
eight minutes on twelve); ten at most on either. If that is too many for a machine, or too few,
`SCENA_CHECKS_AT_ONCE` sets the number for one run: `SCENA_CHECKS_AT_ONCE=3 pnpm verify:web`, or in
PowerShell `$env:SCENA_CHECKS_AT_ONCE = 3; pnpm verify:web`, which holds until the shell is closed.

Next.js reports anonymous usage to its maker unless `NEXT_TELEMETRY_DISABLED=1` is set in the
environment. CI sets it, and so does `pnpm verify:web` for the server it starts. The Supabase CLI
does the same unless `SUPABASE_TELEMETRY_DISABLED=1` is set; `pnpm stack:*` sets it.

## Layout

```
packages/
  scene/       SceneDocument and PageDocument types, validateScene / validatePage / migrate, lintScene,
               and rebind, which moves a page to another scene
  renderer/    renderPage, renderParts, CSS, geometry, escaping; runtime/ is the page script
  scenes/      the ready-made scenes and their sample pages (desk.scene.json, pia.page.json) as a list,
               samples.json (the steaming mug), their encoders, and testing/ (a second scene for the checks)
  studio/      the studio as a React component, with its store, stylesheet and tests;
               src/ingest/ has the SVG sanitiser and the PNG pipeline
  db/          the database (server only): src/schema.ts (the tables), the typed queries, the
               reserved handles and the rules for an address; migrations/ (written by
               drizzle-kit, checked in); scripts/ for db:migrate and db:check
apps/
  studio/      the studio as one HTML file (Vite): the entry point, the build and its policy
  edge/        the Worker that serves published pages (Cloudflare, run locally): src/worker.ts (the handler),
               src/contract.ts (what the publish pipeline writes), src/pages.ts (its two pages),
               wrangler.jsonc, and local.ts (workerd with local KV and R2, for pnpm verify:edge)
  web/         the web app (Next.js): the studio at /studio, sign-in (/sign-in, /auth/*, /admin),
               the Privacy and Terms pages (/privacy, /terms),
               auth/ (the server side of sign-in), drafts/ (the draft saved to the account: the
               server actions, what they decide, and the autosave in the browser), address/ (the
               page's address), publishing/ (the publish pipeline: what it decides, its
               configuration, the wire to R2, KV and Web Risk, the pointers), legal/ (the two
               texts and who runs Scena), proxy.ts and the policy sent with every page
supabase/      the local Supabase stack for sign-in: config.toml, the sign-in email, and the one
               migration the stack's database needs before the app's own
fixtures/      test drawings; reference/ has the original prototype and its rendered output
fonts/         the six curated typefaces as woff2 (Latin, Latin Extended, and Cyrillic where a face has it),
               and Inter, the studio's own; their OFL licences, and README.md, where each came from
tools/         lint CLI, fixture generator, parity and headless-Chrome checks (side-by-side.ts runs
               their groups), the stack's commands, the stand-ins for R2, KV and Web Risk
               (outside.ts; stand-ins.ts starts them, for the checks and for dev:web), and fonts:upload
docs/          development plan, architecture decisions, and design/ (the design system: the studio
               and the web app's own pages)
compose.yaml   the local database for the database package's tests (Postgres 17 in Docker)
```

## Pitching it

Open `apps/studio/dist/index.html` with a double-click (Chrome, Edge, Safari or Firefox). Internet
is needed only for the web fonts from Google Fonts (Inter for the studio, Shantell Sans for the
page; the web app serves these faces itself); offline, the studio falls back to the system font. `apps/studio/dist/demo-desk.html` is Pia Morandi's
page rendered from the scene files; `demo-frames.html` adds the steaming mug, a three-frame
animation, as a tip link. An exported page is a single HTML file and also opens directly
on a phone. To show the studio on a phone, host `apps/studio/dist/` on any static host, or run
`pnpm dev --host` and open the network address it prints.

Before you pitch, check two things:

1. **Line boil and the OS animation setting.** If Windows "Animation effects" is off (or macOS
   "Reduce motion" is on), browsers report reduced motion and the boil correctly holds still. The
   studio says so on the canvas and offers an "Animate" switch (canvas and preview only, never an
   exported page). `demo-desk.html` has no override, so change the OS setting before demoing it.
2. **Start clean.** The studio autosaves to the browser. "Start over…" in the top bar's overflow
   menu, then "Empty canvas", resets between demos. Undo covers mistakes.

The preview takes two to four seconds to paint the first time (web font plus the inlined PNG).

### Three-minute demo script

- **0:00** On the phone, open `demo-desk.html`. "This is a link-in-bio page. Tap the cat." It wakes
  up and purrs, and the card shows the newsletter. Tap the envelope: "Open for commissions ·
  Booking for spring 2027." Scroll down: "There is a plain list for screen readers and people in a
  hurry."
- **0:30** On the laptop, the studio shows an empty canvas: "Add your first drawing". Drop
  `fixtures/plant-procreate.png`, or a friend's own PNG. "Procreate exports the whole canvas; we
  trim it to the drawing." The lines start to boil.
- **0:55** Drop `fixtures/teapot-sentinel.svg`. Open "Paint in three colours" under the drop
  zone: "Paint with these three and we recolour to any palette." The coloured fills sit slightly off-register, like a riso
  print.
- **1:15** Drag, resize and rotate the plant. Turn on Link in the inspector, then type a title and URL.
  The ring draws on and the card below updates as you type.
- **1:45** Samples, then Envelope, then turn on Link. It becomes Commissions
  and a hand-drawn "open" flag appears. Switch the status to Waitlist and the flag turns pink.
- **2:10** Click the empty workspace to see the page settings, then the violet/lime palette:
  everything recolours. Switch to Dark: the PNG gets a paper sticker so its dark lines still read.
  Point at "Within budget" in the top bar, and open it.
- **2:20** Drop `fixtures/steam-mug-1.svg`, `-2` and `-3` together and choose "One drawing with
  3 frames": the mug steams. "Draw it three times; we flip the drawings, like a flipbook." Click
  frame 2 to see the onion skin, then set it to "Once on tap".
- **2:25** Drop `fixtures/paper-texture.png` on "Add a background": it replaces the cutting mat,
  clipped to its shape. Then, in the page settings, drop `fixtures/pia-lettering.svg` on "Name
  lettering": her name is drawn, in the palette's ink with a riso shadow, and screen readers
  still hear the typed name. Try a typeface: Caveat.
- **2:30** Preview, phone frame: "This is the exact file we publish." Tap the plant, then the mug:
  each opens its panel on the page, and its link comes up in the inspector beside it.
- **2:45** Export: one HTML file of about 20 KB with no outside scripts. Then "Open Pia's finished
  desk": "Her whole page is the same format your drawings just became."

If someone asks "what if I can't draw?", open the More menu and choose "Choose a ready-made
scene…". The picker shows the desk as a card: the page itself, live, with Pia's content as a
sample. Tap the cat in the card, then "Use this scene". The panels change to a list of five
links and a form: tap the cat, type a title and an address, turn the envelope off and on, pick a
palette. Nothing on the canvas moves. That is the plan's first product, the page for people who
use a scene somebody else drew.

## Studio design

The canvas keeps the page's riso look; the tool around it is neutral, with one blue accent for
selection and focus, Inter, a 4 px grid and light and dark chrome that follows the OS. Tokens,
contrast, layout and the reasoning are in [docs/design/studio-ui.md](docs/design/studio-ui.md).
The web app's own pages (sign-in, `/admin`) use the same theme at a roomier scale:
[docs/design/app-pages.md](docs/design/app-pages.md).

| Desktop, light | Desktop, dark | Phone |
|---|---|---|
| ![](docs/design/studio-light.png) | ![](docs/design/studio-dark.png) | ![](docs/design/studio-375.png) |

## Numbers

The plan's performance budget ([§8.1](docs/development-plan.md#81-budget)), measured by `pnpm budget`
on four pages as a publish renders them and the edge Worker serves them, compressed as the edge
would send them (the HTML gzipped, at level 9; a woff2 file is compressed already). It writes the
two tables below when given `--write`. CI runs it in the `chrome` job, where it fails when a number
is over its budget or a size is not the one below, and puts the runner's own tables in the job's
summary.

<!-- pnpm budget: sizes -->
| Page, as a publish renders it and the edge serves it | HTML | Gzipped (budget 60 KB) | Transfer, first view (budget 150 KB) |
|---|---|---|---|
| Pia's desk (the page `demo-desk.html` shows) | 26.5 KB | 8.4 KB | 85.8 KB: the page and 1 font file |
| The desk with the steaming mug, three frames (`demo-frames.html`) | 29.8 KB | 9.0 KB | 86.5 KB: the page and 1 font file |
| The desk with a paper-texture background and her lettered name, made in the studio | 34.1 KB | 14.2 KB | 91.7 KB: the page and 1 font file |
| Pia's page with a Polish name and a Bulgarian bio, in Shantell Sans | 26.7 KB | 8.5 KB | 179.5 KB: the page and 3 font files: over, held at 175,160 B of font files |
| `demo-desk.html` as built (its typeface from Google Fonts, not measured) | 24.5 KB | 7.9 KB | not measured |
| `demo-frames.html` as built (its typeface from Google Fonts, not measured) | 27.9 KB | 8.5 KB | not measured |

Held over the transfer budget, at exactly the bytes of its font files: Pia's page with a Polish name and a Bulgarian bio, in Shantell Sans, which needs all three of Shantell Sans's files; its weight is accepted with the two faces, by the founder's decision of 10 December 2026 (issue 26), taken with these pages measured: "Hold as exceptions".

The page runtime: 4,561 B minified, 2.2 KB gzipped (budget 5,120 B minified, its build's `RUNTIME_BUDGET`).

| Typeface | Its files | A Latin page loads (budget 60 KB) | A page with Latin Extended and Cyrillic letters loads |
|---|---|---|---|
| Shantell Sans | Latin 77.4 KB, Latin Extended 36.3 KB, Cyrillic 57.3 KB | 77.4 KB: over, held at 79,292 B | 171.1 KB |
| Caveat | Latin 73.2 KB, Latin Extended 28.8 KB, Cyrillic 75.4 KB | 73.2 KB: over, held at 74,932 B | 177.4 KB |
| Patrick Hand | Latin 23.4 KB, Latin Extended 19.6 KB | 23.4 KB | 43.0 KB (it has no Cyrillic) |
| Kalam | Latin 400 21.8 KB, Latin 700 21.6 KB, Latin Extended 400 11.9 KB, Latin Extended 700 11.9 KB | 43.4 KB | 67.2 KB (it has no Cyrillic) |
| Fredoka | Latin 29.0 KB, Latin Extended 4.5 KB | 29.0 KB | 33.5 KB (it has no Cyrillic) |
| Instrument Serif | Latin 20.5 KB, Latin Extended 11.3 KB | 20.5 KB | 31.9 KB (it has no Cyrillic) |

Held over the font's budget at exactly their size, by the founder's decision of 10 December 2026 (issue 26), taken with these pages measured ("Hold as exceptions"): Shantell Sans (the default face, one variable file for weights 400 to 800, Google Fonts' Latin subset as it comes) and Caveat (one variable file for weights 400 to 700, Google Fonts' Latin subset as it comes).
<!-- pnpm budget: end of sizes -->

By the files' sizes (10 December 2026), a page goes over the transfer budget when it needs all
three of Shantell Sans's files, as the page with a Polish name and a Bulgarian bio does, and so
would a page in Caveat with Cyrillic letters, at about 157 KB (not measured); every Latin page is
under it, 86 to 91 KB.

Timings move from machine to machine: CI holds them to the budget, not to these. Lighthouse
simulates the slow phone by multiplying the main thread's work on the machine it runs on by four,
so a slower machine reads slower; its benchmark index is in the line above the table. In about one
load in four, of any page, Total Blocking Time also carries Lighthouse's own DevTools session
attaching to the page as it loads (up to 150 ms here), which no visitor has: the median of five
runs keeps one or two such loads out of the number.

<!-- pnpm budget: timings -->
Lighthouse 13.7.0, its mobile preset (a Moto G Power's screen on slow 4G, 150 ms and 1.6 Mbit/s, its CPU four times slower: simulated), the median of 5 runs a page, in headless Chrome 158 on Windows (Lighthouse's CPU benchmark there: 2536), 10 December 2026.

| Page | Largest Contentful Paint (budget: under 1.8 s) | Its element | Cumulative Layout Shift (under 0.05) | Total Blocking Time (under 200 ms) |
|---|---|---|---|---|
| Pia's desk | 0.82 s | `h1.name`, "Pia Morandi" | 0.000 | 1 ms |
| The desk with the steaming mug | 0.82 s | `h1.name`, "Pia Morandi" | 0.000 | 2 ms |
| The desk on paper, lettered | 1.38 s | `g.bgr > image` | 0.000 | 0 ms |
| A Polish name, a Bulgarian bio | 0.83 s | `h1.name`, "Zofia Łęcka-Szczęsna" | 0.000 | 9 ms |
<!-- pnpm budget: end of timings -->

Not measured on a real phone yet. Lighthouse simulates a slow phone on slow 4G from a load on a fast
machine, and Chrome's CPU throttling (below) slows only the main thread: both can understate a budget
Android.

Measured by `pnpm measure` on 9 November 2026:

| Item | Result | Budget in the plan |
|---|---|---|
| Frames: three objects flipping at 6 fps on top of the boil, 1× to 6× CPU | 8 to 30 ms of main thread per second; boil frames unchanged at 16.7 ms ([ADR 0002](docs/adr/0002-frame-animation.md)) | < 16 ms main-thread per frame |
| Boil frame cost, headless Chrome, 375×812 at 3×, software rendering, 1× to 6× CPU slowdown | 16.6–16.7 ms per frame; drawing work 9–10 ms per seed change with per-object filters (11–14 ms with the prototype's single filter) | < 16 ms main-thread per frame |

The scene lint's counts are what `pnpm lint:scene packages/scenes/desk.scene.json` prints, and the
studio build's size what `pnpm build:studio` prints for `dist/index.html`.

## Not built yet

On purpose, for the pitch: analytics, billing and custom domains (see the plan).
The web app has a landing page at its own address, the desk's sample page live in it, which the
badge leads to ([ADR 0027](docs/adr/0027-landing-page.md)); has sign-in, saves a signed-in person's draft to their account, gives their page its
address and publishes it, with the "Made with Scena" badge, which every page on Free carries and a
page on Pro carries until its owner switches it off, and counts the browsers its link brings to the
app (ADR 0014, Decision 12; ADR 0022); has
an account page from which a person downloads their data and deletes their account (ADR 0017);
sells Pro, paid for on Stripe's hosted page and managed on Stripe's billing page, and hears from
Stripe's webhooks what happens to it after (a failed renewal's seven days and its email, the badge
back when Pro ends), built and checked against a local stand-in for Stripe, with no Stripe account
yet (ADR 0021, ADR 0022); lets an owner on Pro show their page at a domain of their own, one CNAME
record at their DNS provider, through Cloudflare for SaaS, built and checked against a local
stand-in for its custom hostnames (ADR 0023); emails a welcome to a new account, two reminders to
publish to one whose page is saved and not published, each with a page that stops them, and "Your
page is live" at the first publish, built and checked against a local stand-in for Resend, with no
Resend account yet (what the deploy needs, a sending domain and its records with open and click
tracking left off, as Resend leaves them, is in
[ADR 0026](docs/adr/0026-onboarding-emails.md)); and has no hosting, no Supabase project, no Cloudflare account and no
Google key yet: publishing is built and checked against local stand-ins and the Worker run
locally, and has never reached Cloudflare or Google (what a first real publish needs is in
[ADR 0014](docs/adr/0014-publish-pipeline.md)). Next come
the link preview image (item 8) and a person's own scene on the server (65). Also not built: the
pinboard and the shop window (the scene picker lists the desk alone until they are
drawn), so that a page's links going along to another scene, which is built, is seen in the
checks alone, on their second scene; the Open Graph image; the plan's rules beyond the badge and the domain (the palettes, item
27); drawing a custom tap-area shape (the format supports it); gradients painted with
the sentinel colours; `<symbol>` in uploaded SVG; and, for frame animation, motion presets (float,
sway, blink), path motion and Lottie- or Rive-style runtimes, which are out of scope. Touch input uses pointer events, but only
mouse input has been automated.

To try on a real phone, since this machine cannot:

- Copy in the dialog and on the account page, on an iPhone: built as WebKit's pages say (the write
  asked in the press's own turn; where Safari refuses, the address selected for copying by hand),
  and tried in Chrome alone (item 24, ADR 0015).

## Adding a ready-made scene

The scene picker and the links-only mode read a scene; neither names one. A new preset is a
change to `packages/scenes` alone:

1. `packages/scenes/<name>.scene.json`: the scene, with `license: "builtin"`. The picker's card
   is made from it: `name`, `audience` ("Drawn for illustrators"), and each slot's `kind`, which
   is the plain word the card lists ("Portfolio", "Shop"); a slot of the kind `custom` is listed
   by its `label`. `fallback.order` is the order of that list and of the links in the studio.
   Each slot's `defaults` are what a new page starts with, and `editable` says which palettes a
   page may pick and whether links may be turned off. The desk's file is written by an encoder
   (`scripts/encode-desk.ts`, `pnpm encode:desk`); a new scene can have one of its own.
2. `packages/scenes/<name>.page.json`: a sample page on that scene, finished, with every link
   filled in. The card shows the scene with it.
3. `packages/scenes/src/index.ts`: import the two and add one line to `BUILT_IN_SCENES`. The
   list's order is the picker's order. Add the scene's first version to `SHIPPED` too, with its
   fingerprint, which `pnpm test` gives.

Then `pnpm lint:scene` on the pair, and `pnpm test`: `packages/scenes/test/built-in.test.ts`
holds every entry of the list to what the picker and the links-only mode rely on, and
`packages/studio/test/picker.test.ts` renders and opens each one. Nothing in the studio or in either app changes.
The checks already run on two scenes: the second is `smallDesk()` in
`packages/scenes/testing`, the desk under another name with three of its links. It is a test
fixture, and `pnpm verify:studio` checks that the build does not contain it.

## Changing a ready-made scene

People have work on it, saved in their browsers with a copy of the scene, and pages published
with it ([ADR 0025](docs/adr/0025-scene-versions.md)). A change moves the scene's `version`: a
patch for words a page does not write and drawings retouched, a minor for something a page can
newly fill in or choose, a major for anything a page filled in that goes or is renamed, which ships
with what moves those pages. Then add the new version's line to `SHIPPED` in
`packages/scenes/src/index.ts`, and its undoing to `firstDesk()` in `packages/scenes/testing` for
the desk: `packages/scenes/test/versions.test.ts` fails until both are there, and says the line.
Work saved on an earlier patch or minor opens on the new version by itself; pages published
before are rendered on it by the next nightly job, so a minor whose addition shows on a page that
has not filled it in says first what live pages will show.

## Format notes beyond the plan

Small, optional additions the build needed:

- a `procedural` asset kind for the mat, grid and dot paper;
- multi-part decoration layers;
- `name` on layers, `bbox` on assets and `name` on palettes;
- a `listLabel` per link (the prototype's list says "Portfolio" while its panel says "Sketchbook");
- `notPlaced`, the page's links that have no drawing in its scene, with `origin` on a link and
  `theme.wanted`, what a page keeps of the scenes it was on so that going back gives it as it was
  ([ADR 0028](docs/adr/0028-switching-scene.md)); a page that never changed scene has none of them;
- `copy.hint` and `copy.sceneLabel`;
- `hideBadge` on a page, `true` or no key, its owner's choice to leave "Made with Scena" off, which
  the web app's publish honours on Pro alone ([ADR 0022](docs/adr/0022-webhooks.md));
- art classes `ink`, `stroke-*`, `art-text` and `on-accent` alongside `role-*`;
- frame-flip animation on parts: `frames`, `fps`, `play`, `boil`, and `crop` on raster assets
  ([ADR 0002](docs/adr/0002-frame-animation.md));
- `fit`, `clip` and `assetDark` on background layers, a curated `theme.font` (validated against
  `TYPEFACES`), `editable.font`, and `header.lettering` for a hand-lettered name
  ([ADR 0003](docs/adr/0003-board-type-lettering.md)).

Three restrictions, all enforced by the validator:

- A page changes its scene only as far as the scene's `editable` says: its palette comes from
  `editable.palettes` when that is a list, and it turns a link off only when
  `editable.allowDisableSlots` is set and the slot is `optional`. In a scene of your own the
  studio sets those two when you hide a link, since you are its author. It goes further for a
  scene with `license: "builtin"`: it shows the links-only mode, and its store undoes any change
  that touches the scene.

- Ids use only letters, digits, `-` and `_`, start with a letter or digit, and are 64 characters at
  most, because they are written into attributes, selectors and `url(#...)` references. This covers
  the scene's id and its palette, asset, slot and layer ids, and in a page the scene id and the keys
  of `links`.
- An inline SVG asset holds only the elements and attributes the studio's sanitiser writes
  (`FRAGMENT_ELEMENTS` and `FRAGMENT_ATTRIBUTES` in `packages/scene/src/safety.ts`, plus `id`,
  `class` and a local `href`). There is no `style` attribute, a `url()` points into the same
  document, and attribute values use no character references beyond `&amp;`, `&lt;`, `&gt;`,
  `&quot;` and `&#39;`, and no backslash.
- An `id` inside an inline SVG asset is not one the page keeps for its own parts (`PAGE_IDS` in
  `packages/scene/src/safety.ts`): the panel, the plain list's heading, the toast and the data
  block. A drawing is written into the page before them, and a lookup by id finds the first
  element with it. The upload sanitiser puts the drawing's own prefix and a hyphen before every
  id, which keeps an upload clear of all of them but `links-h` (a file named `links` with an
  element whose id is `h`, refused like any other); the check is mostly for a scene that comes
  from a file. The page runtime does not rely on it: it reads its data from the element just
  before its own script.

The studio does not drop saved work that a newer version of these checks refuses: it sets the work
aside in the browser, says so, and offers it as files to correct and import.

Scale is applied to a drawing's parts rather than its group, so rings, misregistration and boil
stay in canvas units at any size. The types live in `packages/scene/src/types.ts`.

## License

All rights reserved. See [LICENSE](LICENSE).
