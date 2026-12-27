# 0013. The edge Worker: a page from R2 by handle or hostname, its pointer kept a minute, its own script's hash in the header, and two pages of its own

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed (Decision 11).
- **Date:** 1 December 2026
- **Deciders:** Vittoria (founder), who approved the design of the two pages on 30 November 2026,
  with Claude as the implementer
- **Scope:** [issue 21](https://github.com/ChronosSF/scena/issues/21): `apps/edge`, the Worker that
  serves published pages and the typefaces' files from R2, with the contract the publish pipeline
  writes to, the security headers, "No page here" and "Nothing here yet", the old address's
  redirect, and the checks, all local. Not part of it: the publish pipeline and anything that
  writes R2 or KV (item 10), the link preview image (item 8, which adds its route here:
  [ADR 0015](0015-link-preview-image.md)), the badge (item 7), the analytics beacons (item 15,
  which adds their route here: Decision 13; and item 16, which writes them to Analytics Engine:
  Decision 14; and item 19b, a load's two times, in a dataset of their own:
  [ADR 0020](0020-speed-for-visitors.md)), custom-domain provisioning, abuse controls, a real deploy.
  Added by [issue 117](https://github.com/ChronosSF/scena/issues/117): what a browser has already is not
  sent again, a read of KV or R2 that fails, and a page that says it has no icon ("What issue 117 adds").

## Context

Public pages are static files served from the edge, not an app (plan §4.3, §6.2, §6.3): the app
can be down and every published page keeps working. Nothing writes R2 or KV yet, and no
Cloudflare account, zone, namespace or bucket exists, so the Worker is built and checked against
the real runtime, workerd, run locally by Wrangler's Miniflare, with local KV and R2 that the
checks fill the way the pipeline will. ADR 0011 left the pipeline's columns to item 10, ADR 0008
left the redirect to the Worker, and ADR 0012 named what the Worker serves at `/fonts/`.

## Decision 1: the contract is `apps/edge/src/contract.ts`, imported as `@scena/edge/contract`

What the pipeline writes and the Worker reads is one module beside the Worker, the package's only
export. It imports `@scena/scene` and nothing of the Worker's (no Cloudflare type, no handler, no
renderer), so the web app takes it as it is; it now does, for the typefaces' headers, which were
the web app's and are this contract's (one copy, served by both). It lives with its reader
because the Worker is what holds to it: its tests and `pnpm verify:edge` read the same names the
pipeline will write. A package of its own was the other way: one more package for one file.

| Where | Key | Value |
|---|---|---|
| KV | `h:{handle}` (`handleKey`) | JSON, one of: `{"pageId", "revisionId"}` (published), `{"pageId", "revisionId": null}` (unpublished; an address claimed and never published has no key, since ADR 0014), `{"movedTo": "<handle>", "until": "<ISO 8601>"}` (an address the page left, `until` being `heldHandle(page, now).until` from `@scena/db`) |
| KV | `d:{hostname}` (`hostKey`), the hostname as a URL's `hostname` gives it: lowercase, punycode, no port | the first two shapes; a `movedTo` there leads nowhere |
| R2 | `p/{pageId}/{revisionId}.html` (`pageKey`) | the page as `renderPage(scene, page, { fonts: "/fonts/" })` writes it (since items 8 and 15 with `card` and `ids`, the same two ids for its beacons), never replaced; custom metadata `script-sha256` (`SCRIPT_SHA256`): the page's script's SHA-256 in base64, as `RUNTIME_SHA256` was when it was rendered |
| R2 | `fonts/{name}` (`fontKey`) | the bytes of `fonts/{name}`, for each name of `FONT_FILES` (`fontFile` over `TYPEFACES`, sixteen today), never replaced |
| R2 | `p/{pageId}/{revisionId}.png` (`cardKey`, item 8) | the page's link preview image of that revision, a PNG of 1200 x 630 drawn at publish, beside its page, never replaced ([ADR 0015](0015-link-preview-image.md)) |
| Analytics Engine, the dataset `scena_beacons` (item 16) | the index: the page's id | written by the Worker, read by the web app (items 17 and 18): a data point for each beacon, its blobs in the order of `BLOBS` (Decision 14) |
| Analytics Engine, the dataset `scena_speed` (item 19b) | the index: the page's id | written by the Worker, read by `/admin`: a data point for each load's times, its doubles in the order of `DOUBLES`, no blob ([ADR 0020](0020-speed-for-visitors.md)) |

`readPointer` is the one statement of the pointer's shape: ids are the database's UUIDs (they go
into an R2 key), `movedTo` follows the handle rule, `until` parses as a time, and anything else
points nowhere. No HTTP metadata is required of an object: the Worker writes every header it
sends (Decision 5), and reads none from R2.

**Settled by the pipeline** ([ADR 0014](0014-publish-pipeline.md)): every object is put with
`Cache-Control: public, max-age=31536000, immutable`, which is now the contract's `OBJECT_CACHE`
(the Worker's, and `FONT_HEADERS`'s, as before), and only where its key has none
(`If-None-Match: *`); pointers are written from a page's first publish on: an address claimed
and never published has none, and answers "No page here" as an address no one has does, and a
page taken down has the first of the two page pointers, with no revision ("Nothing here yet");
and every operation that changes what a published page's addresses show writes its pointers
inside its transaction, whether it changed them or not. The pipeline deletes a pointer only to
mend one it wrote for an operation that was then undone.

## Decision 2: what each address answers, and what it asks of KV

| Asked | Answer | KV |
|---|---|---|
| `GET /{handle}` on the public host | the page (200), or Decisions 6 and 7 | `h:{handle}` |
| `GET /` on any other host | the same, its page | `d:{hostname}` |
| `GET /fonts/{name}`, any host | the file (Decision 8), or a plain 404 | none |
| `GET /{handle}/{revisionId}.png` on the public host (`cardPath`, item 8), the handle and a revision's id to the letter | the page's link preview image of that revision, with `CARD_HEADERS` (`image/png`, `nosniff`, a year), while the handle's pointer is a published page's; at an address the page left, what the page gets there (Decision 6): while the hold lasts a 302 to the same revision's image at the page's handle, then "No page here"; a plain 404 when it is taken down, the address released with nothing there, or the pointer's page has no such image ([ADR 0015](0015-link-preview-image.md), Decision 6) | `h:{handle}` |
| `/Pia`, `/pia/`, `/PIA/` | 301 to `/pia`, built from the checked handle, five minutes | none |
| `/pia?x=1`, `/pia?utm_source=ig` | the page: a query is not part of the address | `h:pia` |
| `/pia/more`, `/favicon.ico`, `/robots.txt`, any path that is not one handle | "No page here" (404) | none |
| the public host's `/` | 302 to the app's origin, with `?from=` when it is a handle (the badge's link), five minutes | none |
| the public host's `/report/{handle}` (item 11b: "Report this page", [ADR 0016](0016-abuse-controls.md)), the handle to the letter | 302 to the app's `/report/{handle}`, built from the checked handle, five minutes; anything else under `/report/` (no handle, one in capitals, a path below it) is "No page here". Whether a page is live there is the app's to say | none |
| the public host's `/privacy` (item 12a: "Privacy" at a published page's foot, [ADR 0017](0017-legal-and-privacy.md)), the path to the letter | 302 to the app's `/privacy`, five minutes. `/Privacy` and `/privacy/` are sent to `/privacy` first, as any handle-shaped word is; anything below it (`/privacy/more`) is "No page here"; `/terms`, which no page links to, is an address like any other (a reserved handle, so "No page here") | none (`/terms`: `h:terms`) |
| any path but `/` on a custom hostname | "No page here" | none |
| `POST /_/v` and `POST /_/c`, any host (a page's two beacons, item 15: Decision 13), and `POST /_/t` (a load's two times, item 19b: [ADR 0020](0020-speed-for-visitors.md)) | 204, no body, `Cache-Control: no-store`, whatever was sent, a bot's included; a beacon from a browser written to Analytics Engine as one data point, and logged as it (item 16: Decision 14), a load's times to their own dataset | none |
| any other method, or a `POST` to any other path | 405 with `Allow: GET, HEAD` | none |

A `HEAD` is the `GET` without its body. The robots file is not served: its 404 means every
crawler may read every page, which is what a published page wants; "Nothing here yet" is kept
out of indexes by its status (Decision 7). The landing page is in the app, so the public host's
own `/` leads there; a 302 rather than a 301, since where the landing page lives is configuration
(`APP_ORIGIN`) and may move. "Report this page" leads to `/report/{handle}` on the public host for
the same reason: a page is rendered once and kept for good, so it names the public host and nothing
of the app's, and the Worker sends it on to wherever the app is (`report` is a reserved handle, so
no page is at that address); "Privacy" leads to `/privacy` there, sent on the same way (`privacy`
is reserved too). No handle can collide with `/_/` (the handle rule refuses a leading
`_`) or `/fonts/` (`fonts`, and `_`, are reserved in `@scena/db`); the tests read both rules
where they are. The one read a word like `fonts` costs is of a key no page can have, and it is
remembered like any other (Decision 3).

## Decision 3: a pointer is kept in the isolate for 60 seconds, found or not, 1000 at most

`POINTER_MS` and `POINTERS_KEPT` in `worker.ts`. A pointer read from KV, or the absence of one, is
kept for a minute from its read: an unknown address asked a thousand times is read once. When a
thousand are kept, the one read longest ago goes, so the memory is bounded whatever addresses are
asked. A republish (the pipeline writes the new file, then the pointer) shows at the first request
a minute after the isolate's last read; until the pointer changes, the new file is never served.
The redirect's end is read at each request, not when the pointer was kept (Decision 6). *Since issue
117*, when KV cannot be read again the last pointer read is gone by for ten minutes more ("What issue 117
adds").

KV keeps its own copy at each location for its `cacheTtl`, 60 seconds unless asked otherwise (30
at least), so the worst case from a pointer's write to a visitor is about two minutes, plus KV's
propagation, not the plan's one. Asking KV for 30 seconds would make it about ninety; the issue
names the isolate's minute and nothing else, so neither is asked here.

## Decision 4: the edge cache is keyed by the object, and keeps it for a year

A page, a font or a link preview image comes from `caches.default` under `https://{PUBLIC_HOST}/{object key}`, or else
from R2, put into the cache as it streams to the visitor (`waitUntil`). The key is the object, not
the address asked for: two handles, a handle and a hostname, or a page and its custom domain that
lead to one revision share one copy, and a different revision is a different key, so nothing is
ever purged. What the cache keeps is the object's body, `Cache-Control: public, max-age=31536000,
immutable` and the page's checked script hash: never the visitor's minute, never a visitor's
headers, never a cookie. Only a `GET` key is put, always with a complete `200` built from a
whole R2 object (no range is ever asked), so a `HEAD` fills the cache as a `GET` would. The
public host is the key's host on every hostname, being the zone's own.

## Decision 5: every answer's headers are the Worker's own; the script is the page's

A page, the edge's two included, is sent with:

- `Content-Security-Policy: default-src 'none'; script-src 'sha256-<the page's hash>'; style-src
  'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none';
  form-action 'none'; frame-ancestors 'none'`. The hash comes from the stored page's metadata
  (Decision 1), never from today's renderer: a page published last month was rendered with last
  month's runtime, and a header naming today's would stop its script. Only a base64 SHA-256 is
  written into the header; a missing or malformed one gives `script-src 'none'`, and the page
  still paints, its drawings and the plain list of links working without the runtime. The edge's
  own pages have no script, so theirs is `'none'`.
- `X-Frame-Options: DENY` (with `frame-ancestors 'none'`): no published page is framed by another
  site; the studio renders its previews from markup, not from this host.
- `Referrer-Policy: strict-origin-when-cross-origin`: a link followed from a page tells the
  destination the page's host (`scena.example`, or the custom domain), never the handle's path.
- `X-Content-Type-Options: nosniff`, `Content-Type: text/html; charset=utf-8`, and
  `Cache-Control: public, max-age=60, stale-while-revalidate=600` for a published page; and *since issue
  117* its `ETag`, by which a browser that has it is told so with no body ("What issue 117 adds").

The page's own `<meta>` policy stays in the file, and a browser applies both: the header allows
everything the meta allows (the same hash, inline styles, fonts from `'self'`, `data:` images), so
it narrows nothing the page uses, and adds what a `<meta>` cannot say, `frame-ancestors`.
`connect-src 'self'` is in the header as the issue asks; since item 15 a publish's page says it in
its own policy too (`RenderOptions.ids`), for its beacons (Decision 13), and every other render's
policy, with `default-src 'none'` and no `connect-src`, still lets a page send nothing anywhere.
**No answer sets a cookie**: every answer is built here from these headers and `FONT_HEADERS`, and
none copies a header from R2 or from the cache.

## Decision 6: the address a page left leads to its handle for the hold alone

`h:{old}` → `{"movedTo": "pia", "until": …}` answers `302 Location: /pia`, `Cache-Control:
no-store`, while the request's time is before `until`, and "No page here" from that millisecond
on, whatever the isolate has kept. A 302 because the address may be someone else's after the
hold (ADR 0008), so no browser, search engine or cache may keep it; `no-store` so that none does.
The location is built from `movedTo`, which `readPointer` holds to the handle rule, never from the
request. On a custom hostname a `movedTo` leads nowhere: a domain does not move with a handle.

The page's link preview image (item 8) follows the page by the same code (`left` in `worker.ts`):
`/{old}/{revisionId}.png` answers `302 Location: /pia/{revisionId}.png`, `no-store`, for the hold
alone, and what the page gets there after it. The live page's tags name its image at the address it
was published at, so a preview made from them during the hold shows the image.

## Decision 7: "No page here" and "Nothing here yet" are the renderer's, made in the Worker

Sheet L, approved on 30 November 2026: the first scene's palette, light or dark by the reader's
system, the page's lettering for the heading, its button ("Make a page of your own", to the
landing page), the foot line, and the desk's cat, asleep. `renderNotice(scene, notice, { fonts })`
is new in `@scena/renderer`: one of the scene's layers drawn as decoration (it opens nothing, and
the parts it shows when selected stay hidden) on a board the size of the box shown around it,
then the heading as a page's name at its smallest size, the sentence, the button and the foot
line, in the document `renderPage` writes (one function, `documentOf`, now writes both; every page
`renderPage` makes is byte for byte as before), with a policy that allows no script. Neither page
names the address asked for, so each is one file for every address.

- **Where they are made: in the Worker, the first time an isolate needs one**, for `APP_ORIGIN`,
  which is configuration (`pages.ts`). It costs the bundle the renderer and the desk (Decision 12)
  and a few milliseconds of one request per isolate. Made at build, they would be two strings in
  the bundle, but the button's address would have to be known at build, or written in later by
  replacing text; made into the bundle by a generated module, a file to keep in step as the
  runtime's is. Neither is worth it for two pages a visitor rarely sees.
- **Status: both 404**, kept five minutes. An address with nothing at it is not found; a page not
  published at the moment has nothing to show and must leave search indexes, and a 404 does both
  (a 410 says it will not come back, and a 503 asks indexes to keep the old copy). A pointer to a
  file R2 does not have is a fault of ours: "Nothing here yet" as a 503, `no-store`, so that it
  is kept nowhere while it is mended.
- **What differs from the sheet:** nothing measurable. At the sheet's frame widths (390 and 860
  px), with the same typeface files, every part of the Worker's page is where the sheet's is to
  the pixel. The sheet's frames had a minimum height and a theme chosen for show; the page fills
  the window with its paper and follows the reader's system. The sheet drew the whole desk and
  hid all but the cat; the page has the cat alone (11 KB).

## Decision 8: `/fonts/<name>`

Exactly the names of `FONT_FILES`, on every hostname (a page asks its own origin), from R2 through
the edge cache like a page, with `FONT_HEADERS` (ADR 0012); any other name, Inter's included even
when R2 has it, a plain 404 kept five minutes, asking R2 nothing. A name in the list that R2 does
not have is the same 404.

## Decision 9: the handler takes its bindings

`makeHandler()` (`worker.ts`) returns the handler of one isolate, with its own memory of pointers,
given the request, `Env` (only the calls it makes of KV, R2 and, since item 16, Analytics Engine,
and the two settings), the
`waitUntil` of its context and the cache. `index.ts` is the entry, with nothing but the default
export: workerd takes every export of the entry for a handler. The types are the web platform's
(`lib: WebWorker`) and these few interfaces, so `@cloudflare/workers-types` is not needed.

## Decision 10: run and checked locally, in workerd

`apps/edge/local.ts` starts the Worker with Wrangler's test harness (`createTestHarness`): workerd
through Miniflare, KV and R2 in memory, filled through the harness's own bindings. The harness
hands every request a Worker makes of anything but its bindings to Node's `fetch`; while a Worker
runs there, that `fetch` reports each one and refuses it. A control Worker that asks the network
(`test/asks-the-network.ts`) is seen doing so; the edge Worker is seen asking nothing, with the
app's origin set to `https://app.scena.invalid`, an address that cannot resolve. Wrangler's usage
reports are off (`send_metrics: false`), and nothing here needs an account: no login, no deploy,
nothing `--remote`. `pnpm --filter @scena/edge dev` runs `wrangler dev` with the same local
bindings, empty.

**`request.cf`, locally (item 16).** Miniflare gives each request a `cf` like Cloudflare's, and
fills it from Cloudflare's own description of the machine's connection
(`https://workers.cloudflare.com/cf.json`: its country, city, postcode, coordinates and network),
which it fetches, with a fetch of its own that the watch above does not see, whenever its copy
(`node_modules/.mf/cf.json`) is missing or older than 30 days: on CI's fresh install, once in every
run of the job that drives Chrome (its first local Worker, in `pnpm verify:web`'s publishing
checks), and on the machine this was built on, on 1 December 2026, a copy every local Worker there
read since. `local.ts` switches it off
(`CLOUDFLARE_CF_FETCH_ENABLED=false`), so `cf` is Miniflare's fixed stand-in: country `US`, and a
city, a postcode, coordinates, a network and the rest beside it, which shows the Worker reading
the country alone. A check gives a request a country of its own in Miniflare's `MF-CF-Blob` header,
which becomes that request's `cf`, without the network. And while a Worker runs there, `local.ts`
hears of every look-up of a name that is not this machine's, in the whole process, and refuses it
before anything leaves: the name goes to the same `outbound` as a Worker's own requests, so the
checks that say the Worker asked nothing of the network (`pnpm verify:edge`, `pnpm budget`, the
publishing checks of `pnpm verify:web`) fail wherever Miniflare's fetch comes back, and it cannot
reach Cloudflare meanwhile. Shown with the switch taken out and both cached copies moved aside: two
look-ups of `workers.cloudflare.com` at each start, refused, Miniflare falling back to its stand-in,
and the control and the last check of `pnpm verify:edge` failing with them. `wrangler dev` by hand
still fetches it unless the same variable is set in its shell. The local Analytics Engine binding takes a data point
and keeps none (Decision 14, "The log line").

**Dependencies.** `wrangler` 4.167.0, exactly, a dev dependency of `apps/edge` (released 23
November 2026). It brings Miniflare 5.20261123.0-beta, workerd 1.20261123.1 (its platform binary
as an optional package), esbuild 0.28.2 (the version the renderer already pins, so none new), the
`cloudflare` API client, unenv and undici 7.30.2: 70 package versions in the lockfile, of which a
machine installs 66 (workerd's binaries for the other four platforms are not). pnpm runs esbuild's
install script, as before, and not workerd's (`ignoredBuiltDependencies`): it only checks the
binary, or downloads it when the platform's package is missing, and the binary is found without
it. Miniflare pins ws 8.21.0, against which an advisory was published since
(GHSA-37g9-w4hg-h9qr); `pnpm-workspace.yaml` overrides it to 8.23.0, the first release with the
fix, until Miniflare asks for a patched ws itself (2 December 2026). `pnpm audit` finds nothing.

## Decision 11: deploying is written down, not switched on

No workflow deploys. When the founder has what is listed below, a job on pushes to `master`,
after both of CI's jobs, runs `pnpm --filter @scena/edge exec wrangler deploy` with two secrets,
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; until then it would only fail, so it is not
there.

## Decision 12: the bundle

`wrangler deploy --dry-run` makes one module of 92 KiB, 27 KiB gzipped: the Worker, the
contract, `@scena/scene`'s constants and rules, the renderer without its runtime (tree-shaken:
the edge's pages have no script), and `@scena/scenes`' JSON (the desk, 25 KB, and the samples, 8
KB, which the package's index brings with it). Workers allow 3 MB gzipped on the free plan.

## Decision 13: a page's two beacons, taken and logged as their checked values (item 15)

[Issue 30](https://github.com/ChronosSF/scena/issues/30), plan §6.4. A page published since item 15
carries its page's id and the id of the revision it is stored under (`RenderOptions.ids`, given by
the publish function's `upload`), and its runtime sends, to its own origin, a view once for a load
(`{p, r, ref, w}`: the ids, the referrer's host, the viewport's class) and a click when a link of
the page is followed (`{p, s}`: the page and the link's slot). The paths, the two bodies' names, the
classes and the limits are declared once, in `@scena/scene/beacon`, which the runtime and the Worker
both import: the runtime is bundled from the renderer, which the Worker depends on, so it cannot
take the contract, which would also bring it the typefaces' table.

- **Every host**, as a page is served on every host, and **one answer**: 204, no body,
  `Cache-Control: no-store`, whatever was sent, so that the address tells whoever posts to it
  nothing. Nothing is asked of KV or R2.
- **One function turns a request into a beacon, or nothing** (`beaconOf`, `worker.ts`): it keeps no
  more of the body than `BEACON_BYTES` (512; a view at its longest is 362) and stops reading at the
  chunk that would pass it; then JSON, and each value by its rule: a page's and a revision's id the
  database's UUID (`isId`, the contract's, as a pointer's are), a slot's id the scene package's
  (`isSafeId`), the referrer a host once lowercased (letters, digits, `-` and `_` in labels `.`
  parts, none empty, `HOST_MAX` 253 at most, or none: a web host as a URL's `hostname` gives it, `_`
  included, and an Android app's as Chrome names the app a page was opened from,
  `android-app://com.Slack/`, whose `hostname` keeps its capitals), looked at a character at a time,
  and logged lowercased; and the class one of `VIEWPORTS`, taken from the list. A referrer that still
  fails (a port, a path, a space, a trailing `.`, an IPv6 address) drops the view whole. Another key
  in the body is not taken. Item 16 added to this function the bot list, the country and the device
  (Decision 14).
- **What is logged**: one line, `console.log`, of the beacon as taken; since item 16, of the data
  point it is written as (Decision 14). Never the address the request came from, its headers (the
  user agent, a cookie, Cloudflare's), or its body as it came; a value with a line break fails its
  rule. Anything that is not a beacon logs nothing. Deployed with the Worker's logs off (ADR 0017,
  What the deploy has to set up, 4), the lines are seen only while someone tails the Worker.
- **Not held to the page that sent it**: a view's ids are not checked against the address it came
  to, so anyone can post a beacon for any page's ids. Item 16 weighed holding them and built nothing
  (Decision 14). Until a limit exists, a flood of beacons costs a Worker request each (plan §6.5:
  about $0.30 a million beyond the plan's), a data point and a log line each, and nothing else.

A page published before item 15 carries no ids, its policy allows no request, and it sends nothing until
its page is published again, or, *since issue 121*, until the nightly job renders it again
([ADR 0014](0014-publish-pipeline.md), "What issue 121 adds").

## Decision 14: a beacon from a browser is one data point in Analytics Engine; a bot's is nothing (item 16)

[Issue 31](https://github.com/ChronosSF/scena/issues/31), plan §6.4's second bullet. `beaconOf` stays
the one place a request becomes a beacon, and the bot, the country and the device join there;
`beacon` writes what it gives.

- **The data point.** One for each beacon taken, given to the binding's `writeDataPoint`
  (`BEACONS`, the dataset `scena_beacons` in `wrangler.jsonc`, a plain SQL name so that a query
  needs no quotes; since item 17 the name is `DATASET` in the contract too, which the nightly
  rollup asks for and a test holds `wrangler.jsonc` to, and the referrer's rule, `isHost`, is the
  contract's, which the rollup holds the dataset's answers to: [ADR 0018](0018-nightly-rollup.md)): its one index the page's id, and its blobs the plan's six in the plan's order,
  each a string, `""` where the beacon has none: the page's id; `view` or `click`; the link's slot (a
  click's); the referrer's host and the device (a view's); the country. A view is
  `{"indexes":["<page>"],"blobs":["<page>","view","","l.instagram.com","phone","IT"]}`, a click
  `{"indexes":["<page>"],"blobs":["<page>","click","shop","","","IT"]}`.
- **The order and the names are `BLOBS`, in the contract** (`@scena/edge/contract`), which the
  Worker writes by and the web app, the counts' reader (items 17 and 18), imports already: a column
  is named by its place there (`blob1` the page's id, to `blob6` the country), never from memory, and
  the order never changes, as the points written keep theirs. Not in `@scena/scene/beacon`, beside
  the beacon's own names, where it was first put: the page's runtime is bundled from that module, and
  the declaration, which the runtime does not use, still changed the runtime's minified bytes (the
  names esbuild gives its variables), its hash and so its four stored snapshots and the alerts
  dismissed on them.
- **The revision is left out.** It is still held to its rule, as the runtime sends it, and then kept
  nowhere: nothing reads it (`page_stats_daily` has no column for it, the dashboard shows none), and
  the one use it could have had, a check that a beacon is a live page's, is not built (below).
- **The device is a view's viewport class** (`phone`, `tablet`, `wider`), as item 15 chose it, not
  the user agent: the plan's `page_stats_daily` said `phone` / `desktop` and says the three now. A
  click carries none, so its device is `""`, and clicks cannot be split by device unless the page
  sends its class with them too, which is the runtime's to change.
- **The country** is Cloudflare's `request.cf.country`, which it works out from the connection: the
  Worker never reads the address. Taken when it is two capital letters, but `XX`, Cloudflare's for
  not known; `""` for that, for `T1`, its mark for Tor (no country, and it would say how a visitor
  connects), for anything else, a `cf` without a country, and no `cf` at all. Nothing else of
  `request.cf` is read: not the city, the region, the postcode, the coordinates, the network or the
  data centre (the test hands it all and watches what is asked).
- **Bots.** A request with no user agent, or one that does not begin `Mozilla/`, is a bot's: a
  beacon is sent by a page's script alone, and every browser's script sends an agent that begins
  so. That takes every command-line and library client (curl, wget, Python, Go, Node, undici, axios,
  OkHttp, Java, libwww, Ruby, Guzzle, Postman, HTTPie, Deno, Bun) and most previews and monitors
  (`facebookexternalhit/1.1`, `Twitterbot/1.0`, `Slackbot-LinkExpanding`, `TelegramBot`,
  `LinkedInBot`, `Pingdom.com_bot`, `Datadog/Synthetics`, `HtmlUnit`) without a word for any of them.
  An agent that begins `Mozilla/` and is a bot all the same holds one of `BOTS` (`worker.ts`),
  thirteen plain words in lowercase, no dependency: what crawlers and their renderers say of
  themselves, `compatible;` (Googlebot's, Bingbot's, GPTBot's, UptimeRobot's, PageSpeed Insights'
  older one) and `+http` (Applebot's page about itself); the link previews in a browser's agent,
  `facebookexternalhit` (iMessage's), `skypeuripreview`, `url preview` (Snapchat's); the monitors,
  `chrome-lighthouse`, `gtmetrix`, `ptst/` (WebPageTest), `statuscake`; and `headless`, `phantomjs`,
  `jsdom`, `cypress/`. None of them is a word the fields an app's own browser adds could hold:
  Instagram's on Android names the phone's maker and brand, model, codename and chipset
  (`CUBOT/CUBOT; CUBOT X19; X19; mt6763;`, `Xiaomi/Redmi; 22101316G; ruby; mt6877;`), and
  Facebook's older form its maker and brand (`FBMF/CUBOT;FBBD/CUBOT;`), so words such as `bot/`,
  `bot;`, `spider`, `crawl`, `curl`, `node`, `python` or `ruby`, which the list's first draft
  matched anywhere in the agent, would drop real visitors; the test holds those three, and the app's own
  browsers of Facebook, TikTok, Snapchat, LinkedIn, Pinterest, WeChat and Telegram, counted. Every
  bot in the test's table is caught; none needed a word that could also catch a phone. Only the
  first 512 characters of the agent are looked at, each word by `includes`: no pattern, and a bounded
  time however long the header. The user agent is read for this alone and kept nowhere. A bot that
  says it is a browser is counted: a limit (below) is what holds back a request, not this list.
- **Our own checks drive headless Chrome**, whose agent says `HeadlessChrome`, which the list
  drops: `pnpm verify:edge` gives the pages whose beacons it expects counted this Chrome's agent as
  it says it with a window, and shows the headless one dropped, and curl's, which does not begin
  `Mozilla/`. `pnpm budget`'s Lighthouse
  sends its phone's agent (`moto g power (2022)`, at this Chrome's version), which says nothing of
  Lighthouse: its twenty loads' views are counted, written to the local binding and logged; the
  page it opens first itself, headless, is dropped. PageSpeed Insights, whose agent says
  `Chrome-Lighthouse`, is dropped while it says so.
- **The answer does not change** (Decision 13): 204, no body, `no-store`, a bot's included.
  `writeDataPoint` returns nothing and is not waited for: the runtime writes the point after the
  answer. A binding that is missing or throws loses the count and changes nothing of the answer.
- **The log line is the data point**, once the binding has taken it. Wrangler's local binding takes
  a point and keeps none, and its harness can put a Worker of the checks' own only in a service
  binding's place, whose calls the Worker would have to wait for; so the line is how `pnpm
  verify:edge` sees in workerd what Analytics Engine was given, and a binding misnamed in
  `wrangler.jsonc`, which would lose every count unseen, fails it. Deployed, with the Worker's logs off,
  it is seen only while someone tails the Worker, where it shows a beacon arriving as the dataset
  has it and no more (the founder's fifty clicks of milestone M3, for one).
- **What Analytics Engine allows** (Cloudflare's documentation, 10 December 2026): one index a
  point, of 96 bytes at most (a page's id is 36); twenty blobs, 16 KB together (these six are under
  400 bytes with the longest host); 250 points for a request (one here); points kept three months;
  written in the background, not awaited. A dataset is made by its first point. Points are sampled
  when many come quickly for one index, an index at a time, so a busy page's are sampled without
  touching a quiet page's; a count is therefore `SUM(_sample_interval)`, never `count()`. Workers
  Paid includes 10 million points a month, then $0.25 a million (not billed yet): the plan's 40
  million (§6.5) are about $8.
- **A beacon for a page that is not there: nothing built.** A page's ids are in its HTML, so anyone
  who has seen a page can post beacons for it, and nothing here stops that; only a limit can slow it.
  What a check could stop is a beacon whose ids name no live page. The cheapest found is the pointer
  of the address the beacon came from: its `Referer` is the page's own address (the page's policy
  sends it whole to its own origin), whose pointer the isolate keeps a minute for the page's own
  request (Decision 3), so most beacons would cost no read, and at worst one read of KV an address
  an isolate a minute; at the plan's scale (§6.5: a million views and 300,000 clicks a day, about 40
  million beacons a month), from nothing to some $20 a month if every one were read. It would wrongly
  drop the beacons of a browser that sends no `Referer` (some settings, extensions and proxies strip
  it), of a page whose address changed, or that was unpublished or taken down, while a visitor had it
  open (a browser keeps a page up to eleven minutes: Decision 5), and every beacon while KV fails; and
  curl with the right `Referer` passes. The other candidate, the revision's file in R2 kept in the
  isolate as pointers are, holds a view alone (a click carries no revision) and costs a read of R2.
  What either saves is the data point of a beacon whose ids name nothing, $0.25 a million beside the
  Worker's request it costs anyway, $0.30; and such points reach no one: Analytics Engine samples by
  index, so made-up ids thin no real page's counts; the dashboard asks for a page's own id; and the
  nightly rollup (item 17) has the database at hand to keep the pages that exist, once a day, at no
  cost a beacon (it names the pages that exist in its query: [ADR 0018](0018-nightly-rollup.md),
  Decision 4). Not worth it.
- **A limit on how often: not built.** It needs Cloudflare's own (What the founder has to provide).

## What the founder has to provide to deploy

1. A Cloudflare account (the Workers Paid plan, for Cloudflare for SaaS and the request volume of
   plan §6.5) and its **account id**.
2. The **public zone** on Cloudflare (the plan's `scena.example`), separate from the app's origin:
   its name replaces `PUBLIC_HOST` in `wrangler.jsonc`, and a route `scena.example/*` for the
   Worker is added there (`"routes": [{ "pattern": "scena.example/*", "zone_name": "scena.example" }]`).
3. The app's **origin** (`https://app.scena.example` in the plan) for `APP_ORIGIN`.
4. A **KV namespace** (for example `scena-pointers`): its id goes into `kv_namespaces[0].id`.
5. An **R2 bucket** (for example `scena-files`), public access off: its name goes into
   `r2_buckets[0].bucket_name`.
6. An **API token** for CI, made from Cloudflare's "Edit Cloudflare Workers" template and limited
   to that account and the public zone: *Workers Scripts: Edit*, *Workers KV Storage: Edit*,
   *Workers R2 Storage: Edit*, *Account Settings: Read*, and on the zone *Workers Routes: Edit*;
   kept as the repository's secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The
   pipeline (item 10) needs credentials of its own, for KV and R2 writes alone, and later
   Cloudflare for SaaS's custom hostnames: [ADR 0014](0014-publish-pipeline.md) lists them.
7. For custom domains: Cloudflare for SaaS on the public zone, its fallback origin, and the Worker
   route for custom hostnames (`*/*` on that zone); creating the hostnames is the web app's since
   item 22, and its list of what waits for the account is [ADR 0023](0023-domains.md)'s.
8. **Analytics Engine** (item 16, Decision 14): nothing to create, as far as Cloudflare's
   documentation says: the dataset `scena_beacons` is made by the Worker's first data point, and so
   is `scena_speed`, a load's times' (item 19b: [ADR 0020](0020-speed-for-visitors.md), What waits for
   the Cloudflare account, which has its check). Whether
   the token of 6 needs more for a Worker with this binding is not said there, and was not tried.
   After the first deploy, open a published page in a browser and follow one of its links, then ask
   the SQL API, with a token that has *Account Analytics: Read* (the dashboard, item 18, needs one
   too): `curl "https://api.cloudflare.com/client/v4/accounts/<account id>/analytics_engine/sql"
   --header "Authorization: Bearer <token>" --data "SELECT timestamp, blob2 AS kind, blob3 AS slot,
   blob4 AS referrer, blob5 AS device, blob6 AS country, _sample_interval FROM scena_beacons WHERE
   index1 = '<page id>' AND timestamp > NOW() - INTERVAL '1' HOUR ORDER BY timestamp DESC"`. Two
   rows, the view and the click, show within a minute or so; a view posted then with curl
   (`curl --data '{"p":"<page id>","r":"<revision id>","ref":"","w":"phone"}'
   https://scena.example/_/v`) adds none. The web app's nightly job reads the dataset with such a
   token of its own (`SCENA_ANALYTICS_API_TOKEN`), and how to check that a day's totals match the
   SQL API is in [ADR 0018](0018-nightly-rollup.md), What waits for the Cloudflare account.
9. **A limit on how often beacons are taken** (not built; Decision 14): a rate limiting rule on the
   public zone (Security, WAF, rate limiting rules) for `POST` to `/_/v` and `/_/c`, counted by
   Cloudflare by the visitor's address (its own count; the Worker still reads no address), over
   its shortest period, blocking the rest for a while. A blocked beacon never reaches the Worker:
   no request to pay for, no data point. How many rules and which periods depend on the zone's
   plan. The Workers rate-limiting binding was the other way: counts kept by each data centre, by a
   key the Worker chooses; by page, a flood would block a page's real visitors with it, and by
   address, the Worker would have to read the address.

10. **The page's tag kept on its way** (issue 117): Cloudflare's page on `ETag` (read on 27 December 2026)
   says that a response's tag is lost where a feature of the zone rewrites the HTML, and names Email Address
   Obfuscation and Automatic HTTPS Rewrites among them. The first is on for a new zone; its own page says it
   leaves alone what a Worker adds. Turn both off for the zone all the same: a page's links may be email
   addresses, and its policy would refuse the script that puts a rewritten one back. After the first deploy,
   `curl -sD- -o /dev/null --compressed https://scena.example/<handle>` shows an `etag`, and the same with
   `-H 'If-None-Match: <it>'` answers 304.

## Not built

Reading the counts back, the dashboard (item 18; the beacons since item 15, Decision 13, Analytics
Engine, the bot list, the country and the device since item 16, Decision 14, and the nightly rollup
since item 17, [ADR 0018](0018-nightly-rollup.md)); a limit on how often beacons are taken, and a check that a beacon is a live page's (Decision
14); the pipeline's
writes (since built: ADR 0014); deleting a pointer whose hold has ended (it answers "No page here" and is harmless);
HSTS, which the zone's settings give. Revalidation by `ETag`, an answer when KV or R2 cannot be read, and a
page that says it has no icon are built since issue 117 (below); a limit of the Worker's own on how long it
waits for a read that neither answers nor fails is not.

## What issue 117 adds: nothing sent twice, an answer when storage fails, and no icon

[Issue 117](https://github.com/ChronosSF/scena/issues/117), 27 December 2026, briefed and reviewed by the
founder's coordinator, with Claude as the implementer. No word a person reads is added. Its fourth part, a
write to KV that is sent once more, is the pipeline's: [ADR 0014](0014-publish-pipeline.md), "What issue
117 adds".

### What a browser has already is not sent again

A page, its link preview image and the typefaces' files are served with an `ETag`, and a `GET` or `HEAD`
whose `If-None-Match` names it is answered 304, with no body. Before, a browser that came back after the
page's minute was sent the whole page again, 8 to 14 KB of it compressed.

- **The tag is the object's key**, `W/"p/<page>/<revision>.html"`. What is under a key never changes
  (Decision 1), so the key names the bytes as well as their hash would; it is what the pointer says already, so
  nothing is hashed, read or stored for it; and every page published before has one the moment the Worker
  is deployed. *Not the page's `html_sha256`*: the Worker would have to be given it, in the object's metadata or
  in the pointer, and the pages there now have it in neither. It says nothing a page does not say of itself
  (both ids are in its beacons' data), and it is the same for every visitor, so it tells none from
  another; what a browser sends back is compared and kept nowhere.
- **Weak**, since Cloudflare compresses a page on its way for a browser that takes it, and says it then makes a
  strong tag weak or takes it off. `If-None-Match` is compared the same way whichever a tag is, as the
  rule for it asks (RFC 9110, 13.1.2); a list of tags and `*` are taken too.
- **A 304 has every header the 200 would**, the page's own policy with its script's hash, the frame, referrer
  and `nosniff` headers, the cache's and the tag, but for `Content-Type`, which is of a body and which the
  rules ask not to send (RFC 9110, 15.4.5). For the hash the object is still looked up, in the edge cache or
  R2: what a 304 saves is the sending.
- **It is asked last.** The address is followed as for anyone, its pointer, then the object, and only an answer
  that carries a tag, a 200 of one of the three, is compared. So an address that was taken down, left,
  released, or published again since answers what it holds now, whatever the browser names: "Nothing here
  yet", the redirect, "No page here", or the new page whole. None of those has a tag.

### When KV or R2 cannot be read

Before, the request ended in an uncaught error and Cloudflare's own page. Now:

| What fails | What there is | The answer |
|---|---|---|
| KV, for an address | the pointer this isolate read last, under eleven minutes ago (`POINTER_LAST_MS`), a pointer to nothing among them | what that pointer leads to, with `Cache-Control: no-cache` in place of its own (but a redirect from an address left, which is `no-store` as ever and whose end is still to the millisecond) |
| KV, for an address | nothing, or a pointer older than that | the Worker's own page, below |
| R2, for a page, its image or a typeface's file | the edge cache's copy | that, as ever: the cache is asked first, so R2 is not |
| R2 | nothing: the isolate keeps no body, and the page's version before is not what its owner shows now | the Worker's own page |

- **KV is asked again at each request** while it fails, so its first answer is the end of it.
- **The Worker's own page is the one it had for a fault of ours**, a pointer to a file that is not there
  (Decision 7): "Nothing here yet", a 503, `no-store`. Its words are the founder's, approved for a page not
  published; for a page that is published, and only cannot be read, "This page is not published at the
  moment" is not so. A truer sentence is Vittoria's (founder) to choose, and is noted for her; none was made up.
- **The log has a line for each**, in JSON as a data point's is, at the level of an error:
  `{"unread":"h:pia","why":"KV GET failed: 500 Internal Server Error","instead":75}`: the key asked for, what the
  failure said, and how old, in seconds, the pointer gone by in its place is, or `null` for none and a 503.
  Nothing of the visitor is in it. It is seen, as every line of the Worker's, only while someone tails it.
- A value in KV that is not JSON fails to be read, and is this case; one that is JSON and no pointer still points
  nowhere. An error of the edge cache's own, or of a body that stops on its way, is not looked for.

**How long a page taken down can still be served.** Counted from the moment KV has the take-down's
pointer, and beside KV's own propagation, which is the same in both columns:

| | KV answering | KV failing, for an isolate that had the page |
|---|---|---|
| Someone who asks is last given it | 2 minutes: KV's copy at the location, and the isolate's minute (Decision 3) | **12 minutes**: KV's copy, and eleven from the isolate's last read |
| A browser last shows the copy it was given | 13 minutes: those 2, its own minute, and ten more while it asks again (Decision 5) | 13 minutes: what is given past the pointer's minute is `no-cache`, never shown again without asking |

So the last moment at which anyone sees it is the one ADR 0013 already accepted, and **what is longer is how
long someone new may still be sent it: twelve minutes and not two**, for as long as KV fails that isolate.
Why it is let be: the two have to meet, a take-down whose pointer KV took (one it refuses is undone and
tried again, [ADR 0016](0016-abuse-controls.md)) and, right after, reads that fail; and without it one failure of
KV's takes down at once every page whose minute is up. Eleven, since a browser may show a page it keeps
for as long; the number is `POINTER_LAST_MS` alone, and a smaller one narrows both. **Decided**: Vittoria
(founder) was asked on 27 December 2026, told that a page taken down may then be sent for twelve minutes and
not two while KV fails, and kept the eleven.

### A page says it has no icon, and what it was already spared

A published page has `<link rel="icon" href="data:,">` in its head: an icon at an address that holds
nothing. A browser told of one does not look for `/favicon.ico`; that is the HTML standard's rule (it may, "in
the absence of a link with the icon keyword"). An `href` left empty is not an address, and Chrome then asks
all the same (tried). It is a publish's alone (`RenderOptions.card`, as "Report this page" is): an exported page is on
its owner's site, which may have an icon; the studio's frames ask for none; and so `pnpm parity`, the
renderer's four stored pages and the exports are byte for byte as they were.

**This ADR said that most first visits asked `/favicon.ico` of the Worker. They did not, for a published
page or for the edge's own two.** The page's own policy allows images from `data:` alone (`img-src data:`), and a
browser holds the icon it looks for by itself to it. So the declaration spares the Worker no request in a
browser tried here; it says outright what until now followed from the policy, for a client that
holds no icon to one, and spares the page the refusal in the consoles that log it. Shown this, the founder's
coordinator kept it on 27 December 2026, for Safari, which nobody here could try, and for such clients.

| | A page with neither | With the policy alone, as before | With the declaration |
|---|---|---|---|
| Chrome 159, headless (tried) | asks | does not ask, and logs nothing | does not ask |
| Firefox 162, headless (tried) | asks | does not ask | does not ask |
| Safari (read in WebKit's source on 27 December 2026, not tried: there is none here) | asks (`DocumentLoader`, when none of the page's links is an icon) | refuses it by the policy (`IconLoader` asks for the policy's check) | does not ask: a `data:` address is taken for an icon's (`LinkIconCollector`) |

- **What it weighs**: 32 bytes of a page of 27 KB, 11 of the 8.5 KB it is gzipped, against a budget of 60 KB.
- **Every live page is one the app would now render otherwise**, so the nightly job renders each again, 300 a
  run, as for any change of the renderer's page ([ADR 0014](0014-publish-pipeline.md), "What issue 121 adds").
  Nothing is deployed, so today that is only a development machine's.
- An iPhone asks for `/apple-touch-icon.png` when a page is put on its home screen, and a crawler may ask for
  `/favicon.ico` whatever a page says: both are "No page here", as before.

## Checks

- `pnpm test`: `apps/edge/test/worker.test.ts`, 57 tests of the handler against stand-ins for KV,
  R2 and the cache that count what is read and refuse what Cloudflare's cache refuses (a request
  other than `GET`, a partial answer, a cookie): each header, a page whose script is not today's,
  hashes that are not one, a `HEAD`, the cache keyed by the object and keeping a year, stored
  headers and cookies that never reach a visitor, the minute (fake clock), a missing pointer
  remembered, the bound, things in KV that are not pointers, the old address to the millisecond,
  each path of Decision 2 with the KV reads it costs, the methods, the reserved paths, the fonts
  (the link preview image's files never among them), the link preview image's route (item 8: the
  live revision's and one before, gone with the page within the minute, sent on with it from an
  address it left until the hold ends, never another page's, paths not to the letter asking
  nothing), `/report/{handle}` sent on to the app's report page and nothing else under `/report/`
  (item 11b), `/privacy` sent on to the app's Privacy page and nothing below it, `/terms` no page
  (item 12a), and the two pages; the beacons (item 15): a view and a click on either host, 204 and
  one line each of the checked values, none of the visitor's headers in it; every body that is not
  one, logged not at all; a body that goes on read no further than `BEACON_BYTES`; and since item
  16, against a stand-in for Analytics Engine that keeps what it is given: a view's data point and a
  click's, value by value, in the plan's order, and the line the same; since item 17 the dataset in
  `wrangler.jsonc` held to the contract's `DATASET`, and each blob's column (`blobColumn`); the agents of each family of
  bot, one that does not begin `Mozilla/` (Opera Mini's too), and none at all, writing nothing;
  browsers' own and apps' own browsers' counted, Instagram's on a Cubot phone and on one whose
  codename is `ruby`, and Facebook's older form, among them; the agent's
  first 512 characters alone looked at; the country taken or not, case by case; a `cf` full of
  everything else, of which the country alone is asked for; and the answer the same when the write
  never ends, throws, or has no binding, the point logged only when the binding took it; and since issue
  117, what the asker has: a 304 for each kind of object, header by header, from a cold cache and a warm one,
  the ways a tag is written, and an address that holds something else by now, six ways, never one; KV
  failing: the last pointer read, whatever it was, to the millisecond of its eleven minutes, what a browser may
  keep of it, and nothing to go by; R2 failing, with the edge cache's copy and without; and the log's line.
  `packages/renderer/test/render.test.ts`: `renderNotice` (escaping, the button's address, the
  typeface, the drawing as decoration, the face's size); a publish's ids, and no other render's.
- `pnpm verify:edge` (`tools/verify-edge.ts`), in CI's headless job: the control; then the Worker
  in workerd, filled as the pipeline will fill it, asked as curl asks: a published handle, a
  `HEAD`, a page whose script is not today's, an unknown handle, a page not published, a pointer to
  nothing, a custom hostname, the old address during and after its hold, the paths of Decision 2
  (`/report/{handle}` among them, item 11b, and `/privacy`, item 12a), the sixteen fonts and the names that are not one, a page's link preview image and the addresses
  that have none, the image at an address the page left sent on to the page's, a page served from the cache with its file
  gone from R2, the bound (a remembered address read again after a thousand others), a republish
  and a new page each switching a minute after the pointer was read and not before; in Chrome, a
  published page, an older runtime's page and a custom hostname's page (script running under both
  policies, a tap opening the panel, a `data:` image, the typeface from `/fonts/`, no other origin,
  no error, no cookie), the control of an older page sent with today's hash (its script refused),
  both of the edge's pages light and dark at 375 and 1280 px (pictures in `tools/out/edge-*.png`),
  and the 404's layout shift with its typeface held back; since issue 117, the 304s as curl asks for them, and the
  same tag at seven addresses that hold something else; a page taken down that a browser has, a 304 until the
  pointer's minute is up and not after; KV unreadable (a value that is not JSON), with a pointer and without;
  a Worker with no bucket, for R2; its log's lines; and in Chrome, through a server that sees the wire, that a
  first visit asks for the page, its typeface and its beacon alone, beside a page that does ask for an icon, and
  that Chrome's own second ask is a 304 of no bytes, the page's script running after it; the beacons
  (item 15), as curl sends them
  and as Chrome sends them from a published page under both policies, and what is not one written
  not at all; since item 16 each a data point, seen in the Worker's log: a view and a click with a
  country of their own (`MF-CF-Blob`) and Chrome's with Miniflare's, the country alone of what `cf`
  holds; the same view and click from curl itself and with no user agent, and the page in headless
  Chrome as it is, written not at all; and no request of the Worker's own, and no other error in its log.

## Costs and risks

- **A republish takes up to two minutes** to reach every visitor (Decision 3), and a browser keeps
  a page for a minute and may show it for ten more while it asks again.
- **The header's policy is fixed apart from the hash.** A renderer that needs another source (an
  image host, a second script) needs the Worker changed and deployed first.
- **The cache key's host** is the public zone's on every hostname. Cloudflare's cache is the zone's,
  and custom hostnames are on that zone (Cloudflare for SaaS); this was not tried against
  Cloudflare, and locally Miniflare keeps any key.
- **The two pages are made per isolate** from the renderer: a change to the renderer's CSS changes
  them at the Worker's next deploy, not at a publish.
- ~~`/favicon.ico` costs a Worker request on most first visits.~~ It did not ("What issue 117 adds").
- **While KV fails, a page taken down may be sent for twelve minutes and not two** ("What issue 117 adds").
- **The bot list is short and takes an agent at its word** (Decision 14): a bot that says it is a
  browser is counted, and one in a browser's agent that the list does not name is too, until a word
  is added for it, which must be one no phone's name could hold.
- **Opera Mini is dropped**: its agent begins `Opera/`, not `Mozilla/`, so its visitors' views and
  clicks are not counted.
- **A click has no device**, and a deleted page's counts stay in Analytics Engine until they are
  three months old: it has no way to remove a point (Decision 14; ADR 0017).
- Wrangler's harness is a new API (`createTestHarness`); the check depends on it as it is in 4.167.

## Open questions

- ~~Whether a page should declare an icon (or none), sparing the favicon's request.~~ None, since issue 117.
- Whether `robots.txt` should name a sitemap of published pages.
