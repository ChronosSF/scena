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
  which adds their route here: Decision 13), custom-domain provisioning, abuse controls, a real
  deploy.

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
| `POST /_/v` and `POST /_/c`, any host (a page's two beacons, item 15: Decision 13) | 204, no body, `Cache-Control: no-store`, whatever was sent; logged when it is a beacon | none |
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
The redirect's end is read at each request, not when the pointer was kept (Decision 6).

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
  `Cache-Control: public, max-age=60, stale-while-revalidate=600` for a published page.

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
given the request, `Env` (only the calls it makes of KV and R2, and the two settings), the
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
  in the body is not taken. Item 16 adds to this function: the bot list, the country, the device.
- **What is logged**: one line, `console.log`, of the beacon as taken, the kind first:
  `{"kind":"view","p":"…","r":"…","ref":"l.instagram.com","w":"phone"}` or
  `{"kind":"click","p":"…","s":"shop"}`. Never the address the request came from, its headers (the
  user agent, a cookie, Cloudflare's), or its body as it came; a value with a line break fails its
  rule. Anything that is not a beacon logs nothing. Deployed with the Worker's logs off (ADR 0017,
  What the deploy has to set up, 4), the lines are seen only while someone tails the Worker; item 16
  writes them to Analytics Engine instead.
- **Not held to the page that sent it**: a view's ids are not checked against the address it came
  to, so anyone can post a beacon for any page's ids. Holding them would take the pointer of the
  host and path the `Referer` names (a read of KV, kept a minute as a page's is), or the beacon's
  path carrying the handle; it is item 16's to decide, with the bot list and a limit on how often.
  Until a limit exists, a flood of beacons costs a Worker request each (plan §6.5: about $0.30 a
  million beyond the plan's), a log line each, and nothing else.

A page published before item 15 is not rendered again (issue 121): it carries no ids, its policy
allows no request, and it sends nothing until its page is published again.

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
   route for custom hostnames (`*/*` on that zone); creating the hostnames is not part of this.

## Not built

Analytics Engine, the bot list, the country and the device (item 16; the beacons themselves since
item 15, Decision 13), and the nightly rollup; the pipeline's
writes (since built: ADR 0014); deleting a pointer whose hold has ended (it answers "No page here" and is harmless);
revalidation by `ETag` (a browser fetches the page again after its minute); a favicon (each first
visit to a page asks `/favicon.ico` of the Worker and is answered by "No page here": a page could
declare none, which is the renderer's to change); serving a stale pointer when KV fails (the
request fails instead); HSTS, which the zone's settings give.

## Checks

- `pnpm test`: `apps/edge/test/worker.test.ts`, 33 tests of the handler against stand-ins for KV,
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
  one, logged not at all; a body that goes on read no further than `BEACON_BYTES`.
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
  and the 404's layout shift with its typeface held back; the beacons (item 15), as curl sends them
  and as Chrome sends them from a published page under both policies, in the Worker's log as their
  checked values alone, and what is not one logged not at all; and no request of the Worker's own,
  and no error in its log.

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
- **`/favicon.ico` costs a Worker request** on most first visits (Not built).
- Wrangler's harness is a new API (`createTestHarness`); the check depends on it as it is in 4.167.

## Open questions

- Whether a page should declare an icon (or none), sparing the favicon's request.
- Whether `robots.txt` should name a sitemap of published pages.
