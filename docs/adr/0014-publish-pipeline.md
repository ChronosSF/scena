# 0014. The publish pipeline: checked, rendered and uploaded before the transaction, the edge told inside it, and the Publish button

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare or Google (Decision 5).
- **Date:** 1 December 2026
- **Deciders:** Vittoria (founder), who approved the design of the Publish button and its two
  dialogs on 30 November 2026 (sheet G and the upper row of sheet I), with Claude as the
  implementer
- **Scope:** [issue 22](https://github.com/ChronosSF/scena/issues/22): the publish function
  (validation, Safe Browsing, `renderPage`, the upload to R2, the pointers in KV,
  `pages.published_revision_id`), every operation that changes what an address shows telling the
  edge, the rate limit, the tool that puts the typefaces' files into R2, the Publish button,
  "Your page is live" and "This page cannot be published yet". Not part of it: the plan's rules
  (a palette kept for paid plans, the badge forced on for Free: item 7 and billing), the link
  preview image (item 8), custom domains (`d:`), analytics, the nightly recheck of published links
  and the other abuse controls (item 11), a real deploy.

## Context

ADR 0011 made the three operations (publish, unpublish, the version before) and left two things
for this item: the columns the pipeline fills, and where it renders and uploads relative to the
publish transaction. ADR 0013 made the Worker and the contract it reads
(`apps/edge/src/contract.ts`): every key, value, object and its metadata are defined there once,
and this item writes to it. No Cloudflare account and no Google API key exist, so the two services
are reached through the production code path up to the wire, and at the other end of the wire
are local stand-ins that answer as the services are documented to (Decision 5); for R2 and KV the
stand-ins write into the local Worker's own KV and R2, and a publish from the editor is then
fetched from the Worker at its address.

## Decision 1: the order, and ADR 0011's open question

The pipeline (`apps/web/publishing/decide.ts`, `publishFor`), in a server action of the studio's
route:

1. **Who is asking**, from the session, before anything sent is read; an email address they have
   shown is theirs (plan §6.6); publishing set up on this server (Decision 6).
2. **The page as the person saw it**: their one page, its draft at the revision their tab sent
   (`moved` otherwise), an address (`no-address` otherwise). Asked again in the transaction; asked
   here so that nothing is rendered or sent outside for a draft that would not be written.
3. **What is live.** When the draft is the live revision's document already, nothing is
   checked, rendered or uploaded again: the transaction finds nothing to write and tells the edge
   again what the address shows (Decision 3).
4. **The page's own rules** (Decision 7): a row for each thing that stops it. Nothing outside has
   been asked, and nothing is counted against the limit.
5. **The rate limit** (Decision 8): a publish that gets this far is noted, and refused past the
   limit.
6. **Safe Browsing** on every web address the page's links open, in one request (Decision 4). A
   listed address is a row naming the link and the address; an answer that does not come, or is
   an error, is `unchecked`: nothing is published unchecked.
7. **Render and upload**: `renderPage(scene, draft, { fonts: "/fonts/" })` (ADR 0012), a new
   revision id made here (`randomUUID`), the HTML put into R2 under `pageKey(page, revision)` with
   the script's hash as its custom metadata (`SCRIPT_SHA256`, `RUNTIME_SHA256` as it is at that
   moment) and the immutable cache header (`OBJECT_CACHE`), never replacing an object
   (`If-None-Match: *`).
8. **The transaction** (`packages/db`, `publishPage`): the page's row locked; the draft's revision
   and the address asked again; the revision row written whole, with the id made in step 7 and
   the SHA-256 of the HTML uploaded (`html_sha256`); the page pointed at it; the audit entry; then
   **the edge told** (the pointers into KV, Decision 3), last, and the commit.
9. The "published" activation step (ADR 0010), when the publish changed something.

**Rendering and the upload are before the transaction, and the pointers inside it.** ADR 0011
asked which. Rendering and the R2 upload inside would hold the page's row for their time, and the
row is what the person's own saves wait on; before it, with the id made beforehand, the row is
held for the KV write alone. The KV write is inside, under the lock, for its order: two operations
on one page (two tabs, a publish and an unpublish) take turns on the row, so their pointers reach
KV in the order their changes were made, and the last thing told is what the database says. Told
after the commit, two operations' writes could cross on the wire and the earlier land last, for
good.

## Decision 2: each place it can stop

The database is the truth. The edge is what it was told; every operation tells it what the
database says the page's addresses show, also when the operation changes nothing, so doing it
again mends an edge that was not told.

| Where it stops | What the owner sees | What a visitor sees | What the next publish does |
|---|---|---|---|
| Not signed in, not verified, no page, not set up | the dialog, its sentence | what was there | goes through once the cause has gone |
| The draft was saved since the tab looked (`moved`) | "…saved from another tab or device since you looked, so nothing was published." | what was there | publishes the draft the tab then has |
| No address | the address picker first (the button opens it); a server refusal, its sentence | — | — |
| The page's rules | the dialog, a row for each cause; a row brings the link up | what was there | goes through once they are put right |
| The rate limit | the dialog's sentence, no rows | what was there | goes through once the window has passed |
| Safe Browsing lists a link | the dialog, a row naming the link and the address | what was there | goes through once the link is changed or removed |
| Safe Browsing does not answer, or answers with an error | "Your links could not be checked just now…" | what was there | asks again |
| R2 fails (or does not answer within its 5 s) | "That could not be done just now…" | what was there | a new id, a new object; nothing was written |
| The transaction refuses (the draft moved on in between) | the `moved` sentence | what was there | as above; the object uploaded is under an id no row has, and is never served |
| KV refuses inside the transaction | "That could not be done just now…" | what was there (the database wrote nothing; the edge is told again what it says) | goes through |
| KV takes the pointer and its answer is lost (a timeout) | as above | the new page for a moment, then, once the edge is told again what the database says, what was there (for a first publish: no pointer, the one KV took deleted) | goes through |
| The database fails after the pointer was told (the commit) | as above | what the database says, once the edge is told again (`told`: the page read afresh, its pointers written, a pointer it does not back deleted) | goes through |
| The function is cut off between the KV write and the commit | the tab gets no answer: "There was no connection, so this may not have gone through…" | the new page, while the database says the old one | **publish**: the tab still says Publish (its work differs from what the database says is live), and the next publish writes a new revision and points at it. **Unpublish, the version before**: the tab may say Published while the address shows "Nothing here yet" or the version before, until the person does any of the three, or changes the address, each of which tells the edge what the database says. A first publish cut off there leaves the page at its address while the database says it was never published; only a publish mends that (the tab still says Publish), since nothing tells the edge of a page never published. The only place the studio and the address can disagree for longer than an operation; each outside call is given a few seconds (`WAIT_MS`) and the route 30 (`maxDuration`), so the limit cannot be what cuts it off. |
| The same publish sent twice (a second press, a retried request) | the button ignores a press while Publishing…; a second request finds the draft live and changes nothing | the page | — |
| Two tabs at once | each tab's publish takes its turn on the row; one writes the revision, the other finds it live; both say the page is live | the page | — (one object may be uploaded for nothing, under an id no row has) |
| A publish that changes nothing, while another device has saved since | "…saved from another tab or device since you looked…": `moved`; the answer carries no draft revision, so the tab takes none, and its next save says it replaced the other version | what was there | publishes the draft the tab then has |

An object no row names (a failed publish, a race) is never served: nothing points at it. They are
not removed (Not built).

## Decision 3: what the edge is told, by whom

`packages/db` knows nothing of KV: an operation that changes what an address shows takes a
`TellEdge`, a function it calls inside its transaction, after its writes, with the page's row as
written (its handle, the one it left with when, its status and its live revision), or as it is
when it changes nothing. A throw undoes the operation. The web app's `teller`
(`publishing/edge.ts`) writes the page's pointers, from `pointersOf`, **from the page's first
publish on**:

- `h:{handle}` → `{ pageId, revisionId }` while a revision is live; `{ pageId, revisionId: null }`
  once it was taken down (status `unpublished`), so that the address says "Nothing here yet"
  (it is someone's page, published before) rather than "No page here".
- `h:{previous}` → `{ movedTo: handle, until }` while the page holds the address it left,
  `until` being `heldHandle(page, now).until`; once the hold is over, nothing is written for it.
- **A page never published (status `draft`) has no pointers**, and neither does a page with no
  address: its address answers "No page here", as an address no one has does. Its claim, and any
  change of its address, tells the edge nothing and asks nothing of KV, so that a first address
  never waits on, or fails with, KV. Its first publish writes the pointer, and the left address's
  while it holds one. `d:{hostname}` is not written: custom domains do not exist yet.

Telling is done by: `publishPage`, `unpublishPage`, `publishVersionBefore` (`packages/db`,
revisions.ts) and `changeHandle` (pages.ts: a change of a published page's address). Each calls
`TellEdge` whether it changed anything or not, for a page that has been published; for one
never published, `pointersOf` has nothing to write. A refusal tells nothing. Another page's
unused address, which a claim takes, is a page never published, so it has no pointer to replace.

When an operation throws after it may have told the edge, `told` mends it, best effort: the
edge is told again what the database says (the page read afresh, its pointers written), and each
key the operation told that the database's page does not point is deleted (KV's delete
key-value pair): the address a first publish pointed before its transaction was undone, which
would otherwise serve a revision no row has, and the address a change of address undone was to
take, which a claimant never published would otherwise leave pointing at this page. Between the
undoing and the delete, another claim of that address could have committed and pointed it; the
delete then takes its pointer, and its page answers "No page here" until its next operation tells
the edge again: a page missing for a while, never another person's page shown.

## Decision 4: the wire, and what stands in for it

Read on 1 December 2026: Cloudflare's [R2 S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/)
and [extensions](https://developers.cloudflare.com/r2/api/s3/extensions/) pages, Cloudflare's API
reference for [Workers KV: write key-value pair](https://developers.cloudflare.com/api/resources/kv/subresources/namespaces/subresources/values/methods/update/)
and [delete key-value pair](https://developers.cloudflare.com/api/resources/kv/subresources/namespaces/subresources/values/methods/delete/),
Google's [Safe Browsing overview](https://developers.google.com/safe-browsing), its
[reference](https://developers.google.com/safe-browsing/reference) (v5), the
[v4 Lookup API](https://developers.google.com/safe-browsing/v4/lookup-api) and its
[usage limits](https://developers.google.com/safe-browsing/v4/usage-limits), and the
`ThreatType` and `PlatformType` enums. `publishing/outside.ts` sends:

- **R2, PutObject** (S3-compatible API), `PUT https://<account>.r2.cloudflarestorage.com/<bucket>/<key>`,
  signed with AWS Signature Version 4 for region `auto` and service `s3` by `aws4fetch` 1.0.20,
  with `Content-Type`, `Cache-Control: public, max-age=31536000, immutable`, `If-None-Match: *`
  (R2 evaluates it atomically, and answers 412 when the key has an object: "there", never
  replaced), `x-amz-meta-script-sha256: <base64>` (R2 keeps `x-amz-meta-*` as the custom metadata
  a Worker reads), and `X-Amz-Content-Sha256: <hex>`, so that the payload is signed as well. A
  5xx is tried again twice; 5 s in all.
- **KV, write key-value pair**, `PUT https://api.cloudflare.com/client/v4/accounts/<account>/storage/kv/namespaces/<namespace>/values/<url-encoded key>`,
  `Authorization: Bearer <token>`, the pointer's JSON as an `application/octet-stream` body, no
  expiry; success is `{ "success": true }`. 5 s.
- **KV, delete key-value pair**, `DELETE` at the same address, `Authorization: Bearer <token>`,
  no body; success is `{ "success": true }`. 5 s. Only `told` sends it (Decision 3). The page
  does not say what a key that is not there answers; the stand-in answers success, as the Worker
  binding's own delete does, and a failure goes to the log as any failure to mend does.
- **Safe Browsing, v4 Lookup API**, `POST https://safebrowsing.googleapis.com/v4/threatMatches:find?key=<key>`,
  `{ "client": { "clientId": "scena", "clientVersion": "1" }, "threatInfo": { "threatTypes":
  ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
  "platformTypes": ["ANY_PLATFORM"], "threatEntryTypes": ["URL"], "threatEntries": [{ "url":
  … }] } }`; `{}` when nothing matches, `{ "matches": [{ "threatType", "threat": { "url" }, … }] }`
  naming each listed address as it was sent. 4 s.

**What is sent to Google, and nothing else:** the web addresses the page's links open (the
`https://` addresses `safeHref` makes of what the person typed, each once; not an email address,
not a link turned off), the client's name and version, the four threat types, and the key. Not the
page's name, its words, its address, the account, nor anything of the person's but those
addresses. With the Lookup API, Google receives each address whole. v5's `hashes.search` sends
only a hash prefix of each, at the cost of canonicalising and hashing every expression of an
address as the protocol asks; v5's `urls.search` is still `v5alpha1`. v4 is not marked deprecated
on any of the pages read.

**What stands in for the other end** (`tools/outside.ts`), on one HTTP server on this machine:
for R2, the request's Signature Version 4 worked out again from the request as it arrived and
the secret, by code of the stand-in's own (not `aws4fetch`), and its payload hash against the
body, then `If-None-Match` answered as R2 answers it, and the object put into the local Worker's
R2 with its custom and HTTP metadata; for KV, the token, the account and the namespace checked
and the value put into the Worker's KV; for Safe Browsing, the key and the request's shape
checked, and the addresses a check lists answered as matches. Each can fail as a check asks: a
status, no answer, or, for KV, the write done and then a 500.

**Dependencies.** `aws4fetch` 1.0.20 (28 August 2024), exactly, in `apps/web`: MIT, no
dependencies of its own, one small file, and the client Cloudflare's own R2 documentation uses
from JavaScript. Writing Signature Version 4 here would be another piece of security code to
keep; the stand-in's own check of the signature is the test of what it sends. `pnpm audit` finds
nothing.

## Decision 5: nothing reaches Cloudflare or Google from here

No account, no key, no `wrangler login`, `deploy` or `--remote`. The stand-ins are the far end in
`pnpm test` (`apps/web/test/pipeline.test.ts`) and `pnpm verify:web`; the production addresses are
only ever the defaults of the configuration (Decision 6), which no check uses.

## Decision 6: configuration

`publishing/config.ts`, read once on the server (`publishing/env.ts`, `server-only`):
`SCENA_CLOUDFLARE_ACCOUNT_ID`, `SCENA_R2_BUCKET`, `SCENA_R2_ACCESS_KEY_ID`,
`SCENA_R2_SECRET_ACCESS_KEY`, `SCENA_KV_NAMESPACE_ID`, `SCENA_KV_API_TOKEN` and
`SCENA_SAFE_BROWSING_KEY`, all of them, or publishing is not set up; and three addresses with the
services' own as defaults, `SCENA_R2_URL`, `SCENA_CLOUDFLARE_API_URL` and
`SCENA_SAFE_BROWSING_URL`, which must be https or plain http on this machine.

- **None of it set** (a developer's machine as it comes, `pnpm dev:web`): publishing is not set
  up. Publish, Unpublish and the version before are refused with "Publishing is not set up on this
  server, so nothing was published." (or "…changed."); a claim of an address is the database's
  alone, there being no edge to tell. Nothing pretends. **Production is the same**: a server
  without its keys never publishes without the check.
- **Half of it, or an address that is not https off this machine**: not set up either, and the
  server's log names what is wrong, by the variables' names.
- **The stand-ins**: `pnpm verify:web` starts the Worker and the stand-ins and gives the server
  their addresses and their freshly made credentials.

Secrets are in the environment only: never in an answer, a log line (errors name the service
and its status, never the address asked, which for Safe Browsing carries the key) or the client
bundle; `test/boundary.test.ts` holds the modules that read them to the server, and
`pnpm verify:web` looks for the stand-ins' values in the client bundle's files, the studio's
document and what its actions send.

**The public address** is `https://` + `ADDRESS_PREFIX` + the handle (`publicUrl` beside `at` in
`address/messages.ts`): the one place the site's host is set, which the strip and the inspector
already read (ADR 0008). The checks answer `https://scena.example` in Chrome from the local Worker,
and a unit test holds the Worker's `PUBLIC_HOST` (`apps/edge/wrangler.jsonc`) to it.

**The links to the live page** (sheets H and J): while the page is published, the strip's address
and the inspector's row's address are links to it, opening a new tab with `rel="noopener
noreferrer"`, the row's with the external-link icon after it; until then, and once it is taken
down, the row's address is text (and the strip is not there). The studio draws both anchors from
two seams the web app fills: `StudioNotice.link` (the words of `text` that are the link, and
where it leads; `text` stays a string, which the live region says) and `StudioAddress.href`. The
single-file studio gives neither and is unchanged. The link takes no width of its own: the strip's
sentence measures the same with it (`pnpm verify:web`), so ADR 0011's widths stand. A phone's
strip has only its few words, and no link; the row's is a link at every width.

## Decision 7: what stops a publish

`publishing/rules.ts`: every link the page shows (each slot whose drawing is on the board, its
link not turned off; a slot with no link yet shows its own wording) has a title and an address to
open. Which links those are, in which order, with which address after `safeHref`, is the
renderer's own list (`shownLinks` in `@scena/renderer`, which `renderParts` draws the page's
links and its plain list from), so the addresses Safe Browsing is asked about are the addresses
the page opens, by construction; a unit test renders variants and compares them all the same.
And the page passes `validatePage` against its ready-made scene as it is today, which holds
every text to the scene package's limits (`LIMITS`, and the validators' own for titles, buttons
and addresses) and the palette to the scene's. The draft was checked when it was saved; a rule
that has tightened since is caught here. **Not here**: a palette kept for paid plans and the badge
forced on for Free. Plans and billing do not exist, and the badge is item 7's.

## Decision 8: the rate limit

`PUBLISH_LIMIT` (`packages/db`, limits.ts): **10 publishes in any 10 minutes, per account**,
counted in `publish_attempts`, one at a time per account (an advisory lock), each publish that
gets as far as asking Google and Cloudflare, whatever comes of it, the ones that only tell the
edge again included. A person publishes, looks, fixes a word and publishes again, seconds or
minutes apart, and a visitor sees a new publish only a minute or two later anyway (the isolate's
minute, KV's own); an account rotating phishing links gets one a minute at most, each checked;
one account cannot spend the key's Safe Browsing quota for everyone. Unpublish, the version
before and a change of address are not limited: each is one pointer, and taking a page down must
always be possible.

## Decision 9: the database

Migration `0010_publish_pipeline.sql`: `page_revisions.html_sha256` (the SHA-256, in hex, of the
page as uploaded), with `page_revisions_html_rule` requiring it of every row written from now on,
**added `NOT VALID`** by hand: a row can never be filled in later (0009), and development machines
have revisions written before the pipeline; production has none. `r2_key` is not stored: it
follows from the two ids (`pageKey`). `og_r2_key` is item 8's. `publish_attempts` (`user_id`,
`attempted_at`), row-level security on and no policy, as every table.

## Decision 10: the studio, through its seams

- **`StudioProps.publish`** (new): the host's control, in the top bar after Export. With it,
  Publish is the bar's one primary: Export becomes an ordinary button, and below 900 px it leaves
  the bar for the More menu ("Export…", after Import). In Preview, whose centre holds two more
  controls, Export's word gives way to its icon from 900 to 1279 px (`studio.css`, with the bar's
  own widths, as that file asks of a control added to the bar): measured with a signed-in
  person's bar, its groups ran together by 8 px at 900 px and by 30 px at 1180 px, where the
  account's and the indicator's words come back. The single-file build passes nothing:
  `pnpm verify:studio` passes its 120 checks unchanged.
- **`StudioControl.select(slot)`** (new): brings up a link as a press on its row in the Links list
  does, the focus in its title, for a row of "This page cannot be published yet".
- **The button** (`app/studio/PublishButton.tsx`): its three faces laid over each other, each its
  icon and words, the two not shown keeping their room, so it is one width; "Publishing…" is
  `aria-disabled`, not `disabled`, so the focus stays on it. Shown for a signed-in person whose
  work the account keeps; not signed out, not on drawings of one's own. Its face follows what
  the tab knows (ADR 0011, Decisions 5, 6 and 9), with no request of its own. **On a phone** the
  icons go, the middle face keeps the word "Publish", dimmed, and the page budget's dot leaves
  the bar: at 375 px the bar has room, beside Undo and Redo, for a button as wide as "Published"
  (83 px) and not for "Publishing…" (99 px) nor for the budget's dot as well (measured: 403 px
  were needed with both). The sheet's phone bar has neither Undo and Redo nor the budget, which
  the studio's has; the budget's warnings about links are what a publish's dialog says.
- **With no address yet**, Publish opens the address picker, and the publish goes on once the
  page has one.
- **The dialogs** (`app/studio/PublishDialog.tsx`): "Your page is live" after a publish (changed
  or not) and from "Published"; "This page cannot be published yet" for everything else that stops
  it, rows for what is about a link and a sentence for the rest. The tab sends its work first, and
  publishes nothing when the account has not taken it.
- **The More menu** gains "View published page" (a new tab at the public address) before item 5's
  two.
- **The unpublished-changes strip's button** says "Revert", with no icon, from 900 to 1093 px, the
  founder's answer to ADR 0011's question of what gives way there; the width and how it was
  measured are in ADR 0011 (Costs).

## Decision 11: the typefaces' files

`tools/upload-fonts.ts` (`pnpm fonts:upload`): each name of `FONT_FILES`, from `fonts/`, under
`fontKey(name)`, by the pipeline's own `put` (`If-None-Match: *`, so a file there is never
replaced), with the publishing configuration. Run here against the stand-in alone, twice, in
`pnpm verify:web`.

## What the founder has to provide before a first real publish

1. ADR 0013's list: the Cloudflare account, the public zone, the KV namespace, the R2 bucket, and
   the Worker deployed.
2. An **R2 API token** with Object Read & Write on that bucket alone: its access key id and
   secret for `SCENA_R2_ACCESS_KEY_ID` and `SCENA_R2_SECRET_ACCESS_KEY`; the bucket's name for
   `SCENA_R2_BUCKET`; the account id for `SCENA_CLOUDFLARE_ACCOUNT_ID`.
3. A **Cloudflare API token** with *Workers KV Storage: Edit* on that account alone, for
   `SCENA_KV_API_TOKEN`; the namespace's id for `SCENA_KV_NAMESPACE_ID`.
4. A **Google Cloud project** with the Safe Browsing API enabled and an API key restricted to it,
   for `SCENA_SAFE_BROWSING_KEY`, and **a decision on Google's terms**: the Safe Browsing API is
   "for non-commercial use only", and Google points commercial products to the Web Risk API, which
   is paid. Scena charges for Pro (plan §10). Moving to Web Risk's `uris.search` is a change to
   `outside.ts` (one request per address) and this ADR.
5. The seven values set in the web app's environment on Vercel (production only), then
   `pnpm fonts:upload` run once with the same values.
6. The public domain written into `ADDRESS_PREFIX` (`packages/scene/src/handle.ts`) and
   `PUBLIC_HOST` (`apps/edge/wrangler.jsonc`) together.

## Not built

The plan's rules and the badge (item 7, billing); the link preview image and its object (item 8);
custom domains' pointers; removing objects no row names; a recheck of published links (item 11);
retrying a KV write that hit the one-write-a-second limit of a key (it is a failure, and the
person tries again).

## Costs and risks

- **The function cut off between the KV write and the commit** (Decision 2) leaves the edge ahead
  of the database until the page's next operation.
- **Each publish holds the page's row for a KV write**, a few hundred milliseconds on the wire; the
  person's own saves of that page wait that long.
- **The time.** Measured here with local stand-ins: about 0.3 s from the press to "Your page is
  live" (the unit test bounds the pipeline's own time under 3 s). Against Google and Cloudflare it
  adds three round trips, Safe Browsing's, R2's and KV's, each typically a few hundred milliseconds
  from a Vercel function: under three seconds is expected, not yet measured.
- **Safe Browsing's commercial terms** (above).
- **Phones narrower than 375 px.** With Publish in it, the phone's top bar needs 371 px; at 360 px
  its three groups touch. Undo and Redo, or the word on "Published", would have to give way there.

## Open questions

- Web Risk in place of Safe Browsing (above).
- Whether objects no row names should be removed, and when.

## Checks

`pnpm test`: `packages/db/test/db.test.ts` (the revision written whole, the database's rule, each
operation telling the edge inside its transaction, changed or not, and a throw undoing it, two
operations at once telling in order, the rate limit); `apps/web/test/pipeline.test.ts` (the
configuration; the wire against the stand-ins: the signature, the payload's hash, the metadata,
never replacing, the token, the key and the request's shape, no secret in an error; what stops a
publish, and the addresses asked about against those the rendered page opens; the pointers, none
before a first publish, and the Worker's host; the pipeline at each place of Decision 2, a
publish naming no revision refused before anything is asked, and the mend that deletes a pointer
the database does not back; the HTML it uploads held to `test/__snapshots__/published-pia.html`;
and, with `DATABASE_URL`, on Postgres with `@scena/db`'s own operations, a claim and a change of
address with KV failing among them); `test/drafts.test.ts` (the tab's publish); `test/boundary.test.ts`.
`pnpm verify:web` (`tools/pipeline-checks.ts`), listed at the top of that file, and
`tools/publish-checks.ts` for the two links to the live page.
