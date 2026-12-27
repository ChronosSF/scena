# 0014. The publish pipeline: checked, rendered and uploaded before the transaction, the edge told inside it, and the Publish button

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare or Google (Decision 5).
- **Date:** 1 December 2026
- **Deciders:** Vittoria (founder), who approved the design of the Publish button and its two
  dialogs on 30 November 2026 (sheet G and the upper row of sheet I), with Claude as the
  implementer
- **Scope:** [issue 22](https://github.com/ChronosSF/scena/issues/22): the publish function
  (validation, the link check, `renderPage`, the upload to R2, the pointers in KV,
  `pages.published_revision_id`), every operation that changes what an address shows telling the
  edge, the rate limit, the tool that puts the typefaces' files into R2, the Publish button,
  "Your page is live" and "This page cannot be published yet"; and, added by item 7
  ([issue 29](https://github.com/ChronosSF/scena/issues/29)), the badge on every Free page and
  the count of the arrivals it brings (Decision 12); and, added by item 8
  ([issue 24](https://github.com/ChronosSF/scena/issues/24)), the link preview image drawn and
  uploaded beside the page ([ADR 0015](0015-link-preview-image.md)); and, added by issue 121, every live
  page rendered again when the app would render it otherwise. Not part of it: the other
  plan's rule (a palette kept for paid plans: billing), custom domains (`d:`),
  analytics, the nightly recheck of published links and the other abuse controls (item 11:
  [ADR 0016](0016-abuse-controls.md), which adds a refusal of its own to the publish, `held`), a
  real deploy.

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

**The link check is Google's Web Risk, not Safe Browsing.** The plan (§2.4, §6.1) and issue 22
say Google Safe Browsing. Its API is "for non-commercial use only", and Google points products
that earn money to the Web Risk API, which is paid; Scena sells Pro. Asked on 1 December 2026,
the founder chose Web Risk ("Switch to Web Risk"). The plan and the issue are left as they are;
this ADR records the departure. Only the module that talks to Google (`publishing/outside.ts`),
its stand-in, the names of the service and the row of the dialog that named Safe Browsing
changed (Decision 4).

## Decision 1: the order, and ADR 0011's open question

The pipeline (`apps/web/publishing/decide.ts`, `publishFor`), in a server action of the studio's
route:

1. **Who is asking**, from the session, before anything sent is read; an email address they have
   shown is theirs (plan §6.6); publishing set up on this server (Decision 6).
2. **The page as the person saw it**: their one page, its draft at the revision their tab sent
   (`moved` otherwise), an address (`no-address` otherwise). Asked again in the transaction; asked
   here so that nothing is rendered or sent outside for a draft that would not be written.
3. **What is live.** When the draft as the account publishes it (with the badge, Decision 12) is
   the live revision's document already, nothing is checked, rendered or uploaded again: the
   transaction finds nothing to write and tells the edge again what the address shows (Decision 3).
4. **The page's own rules** (Decision 7): a row for each thing that stops it. Nothing outside has
   been asked, and nothing is counted against the limit.
5. **The rate limit** (Decision 8): a publish that gets this far is noted, and refused past the
   limit.
6. **Web Risk** on every web address the page's links open, one request for each, all at once
   (Decision 4). A listed address is a row naming the link and the address; an answer that does
   not come, or is an error, for any one of them is `unchecked`: nothing is published unchecked.
7. **Render, draw and upload**: a new revision id made here (`randomUUID`);
   `renderPage(scene, asPublished(draft, handle), { fonts: "/fonts/", card })` (ADR 0012; the
   badge, Decision 12; `card` is the link preview image's address, which puts its tags in the
   page, ADR 0015, and, a publish's render being the only one given it, "Report this page" in its
   foot, [ADR 0016](0016-abuse-controls.md), Decision 8); the image drawn (`drawCard`, `publishing/card.ts`, through
   `PublishingQueries.card`); then the two put into R2 at once and both waited for, the HTML under
   `pageKey(page, revision)` with the script's hash as its custom metadata (`SCRIPT_SHA256`,
   `RUNTIME_SHA256` as it is at that moment), the PNG under `cardKey(page, revision)` as
   `image/png`, each with the immutable cache header (`OBJECT_CACHE`), never replacing an object
   (`If-None-Match: *`).
8. **The transaction** (`packages/db`, `publishPage`): the page's row locked; the draft's revision
   and the address asked again; the revision row written whole, the draft with the badge the
   pipeline gives it, with the id made in step 7 and the SHA-256 of the HTML uploaded
   (`html_sha256`); the page pointed at it; the audit entry; then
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
| *Item 11a*: the admin took the page down and holds it (`held`, [ADR 0016](0016-abuse-controls.md)), asked first and again in the transaction | Publish is off, and the strip says why; a tab that had not heard: the dialog, with the strip's words | "Nothing here yet" | refused until the admin allows it again |
| The draft was saved since the tab looked (`moved`) | "…saved from another tab or device since you looked, so nothing was published." | what was there | publishes the draft the tab then has |
| No address | the address picker first (the button opens it); a server refusal, its sentence | — | — |
| The page's rules | the dialog, a row for each cause; a row brings the link up | what was there | goes through once they are put right |
| The rate limit | the dialog's sentence, no rows | what was there | goes through once the window has passed |
| Web Risk lists a link | the dialog, a row naming the link and the address, and Google's advisory under the rows | what was there | goes through once the link is changed or removed |
| Web Risk does not answer, or answers with an error, for any of the addresses | "Your links could not be checked just now…" | what was there | asks again |
| The link preview image cannot be drawn (ADR 0015) | "That could not be done just now…" | what was there | draws it again; nothing was uploaded or written |
| R2 fails (or does not answer within its 5 s), for the page, the image or both | "That could not be done just now…" | what was there | a new id, new objects; nothing was written, and the one of the two that went up is removed again (item 12b) |
| The transaction refuses (the draft moved on in between), or throws (KV inside it, the database) | the `moved` sentence; "That could not be done just now…" | what was there | as above; the objects uploaded are removed again, unless the page, read again after a throw, shows them (a commit whose answer was lost) |
| KV refuses inside the transaction (*since issue 117* a write refused for coming within a second of the key's last is sent once more first: "What issue 117 adds") | "That could not be done just now…" | what was there (the database wrote nothing; the edge is told again what it says) | goes through |
| KV takes the pointer and its answer is lost (a timeout) | as above | the new page for a moment, then, once the edge is told again what the database says, what was there (for a first publish: no pointer, the one KV took deleted) | goes through |
| The database fails after the pointer was told (the commit) | as above | what the database says, once the edge is told again (`told`: the page read afresh, its pointers written, a pointer it does not back deleted) | goes through |
| The function is cut off between the KV write and the commit | the tab gets no answer: "There was no connection, so this may not have gone through…" | the new page, while the database says the old one | **publish**: the tab still says Publish (its work differs from what the database says is live), and the next publish writes a new revision and points at it. **Unpublish, the version before**: the tab may say Published while the address shows "Nothing here yet" or the version before, until the person does any of the three, or changes the address, each of which tells the edge what the database says. A first publish cut off there leaves the page at its address while the database says it was never published; only a publish mends that (the tab still says Publish), since nothing tells the edge of a page never published. The only place the studio and the address can disagree for longer than an operation; each outside call is given a few seconds (`WAIT_MS`) and the route 30 (`maxDuration`), so the limit cannot be what cuts it off. |
| The same publish sent twice (a second press, a retried request) | the button ignores a press while Publishing…; a second request finds the draft live and changes nothing | the page | — |
| Two tabs at once | each tab's publish takes its turn on the row; one writes the revision, the other finds it live; both say the page is live | the page | — (one may have uploaded for nothing, and removes it again) |
| A publish that changes nothing, while another device has saved since | "…saved from another tab or device since you looked…": `moved`; the answer carries no draft revision, so the tab takes none, and its next save says it replaced the other version | what was there | publishes the draft the tab then has |
| *Item 8b*: a change of address of a published page whose render cannot be done (no turn left, the image cannot be drawn, R2 fails, a scene this server does not have, publishing not set up) | the change of address, as ever: no other words; the reason in the server's log | the page as it was, at the new address too, and the address it left sending it on for the hold | a publish of a change renders at the page's address. The server's claim of the same address and its publish of the same work mend it too, but the studio offers neither today (its picker does not take the page's own address, and its button says Published for the same work); the retry with nobody pressing anything is the nightly job's, by the founder's decision of 7 December 2026, built in item 11a ([ADR 0016](0016-abuse-controls.md)) |
| *Item 8b*: another claim, a publish or a step back between the render at the new address and its transaction | the claim as ever; the other operation's own answer | what the other made live | the render's transaction writes nothing (`moved`); its objects are removed again |

**An object whose revision was not written is removed by the request that uploaded it** (item 12b,
round 1 of its review; `publishing/decide.ts`, `written` and `takeBack`): a publish, and the two
renders that upload (the version before at another address, an address followed), whose
transaction refuses, throws, or finds the work live or at the address already (the revision live
after it is another), remove the two objects they put up, both at once, each waited for; and so
does an upload of which one of the two failed. After a throw the page is read again first: a commit
whose answer was lost has written it, and then it is live and its objects stay; a page that cannot
be read leaves them. Best effort: a removal that fails is logged ("publishing: the files of a
revision that was not written could not be removed"), and the object, never served (nothing points
at it), stays until its account is deleted, which lists every file under the page and removes it
([ADR 0017](0017-legal-and-privacy.md), Decision 12). *Since issue 121* the file of a page rendered again
at its own address is removed too, by a later run of the nightly job ("What issue 121 adds").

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
  while it holds one. `d:{hostname}` is written for the page's own domain from the moment it is
  connected (item 22, `pages.domain`), the same pointer as its address's, by every operation here
  and by the domain's own connect and removal ([ADR 0023](0023-domains.md), Decision 4).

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
and [delete key-value pair](https://developers.cloudflare.com/api/resources/kv/subresources/namespaces/subresources/values/methods/delete/);
and Google's Web Risk pages: the [overview](https://docs.cloud.google.com/web-risk/docs/overview),
[Using the Lookup API](https://docs.cloud.google.com/web-risk/docs/lookup-api), the REST
reference for [`uris.search`](https://docs.cloud.google.com/web-risk/docs/reference/rest/v1/uris/search)
and [`ThreatType`](https://docs.cloud.google.com/web-risk/docs/reference/rest/v1/ThreatType),
[Caching](https://docs.cloud.google.com/web-risk/docs/caching),
[Using the Extended Coverage list](https://docs.cloud.google.com/web-risk/docs/extended-coverage),
[Quotas and limits](https://docs.cloud.google.com/web-risk/quotas),
[Detect malicious URLs with Web Risk](https://docs.cloud.google.com/web-risk/docs/quickstart)
(the setup), [Web Risk pricing](https://cloud.google.com/web-risk/pricing), Google Cloud's
[Manage API keys](https://docs.cloud.google.com/docs/authentication/api-keys) and
[Use API keys to access APIs](https://docs.cloud.google.com/docs/authentication/api-keys-use),
and section 47, "Web Risk", of Google Cloud's
[Service Specific Terms](https://cloud.google.com/terms/service-terms).
`publishing/outside.ts` sends:

- **R2, PutObject** (S3-compatible API), `PUT https://<account>.r2.cloudflarestorage.com/<bucket>/<key>`,
  signed with AWS Signature Version 4 for region `auto` and service `s3` by `aws4fetch` 1.0.20,
  with `Content-Type`, `Cache-Control: public, max-age=31536000, immutable`, `If-None-Match: *`
  (R2 evaluates it atomically, and answers 412 when the key has an object: "there", never
  replaced), `x-amz-meta-script-sha256: <base64>` (R2 keeps `x-amz-meta-*` as the custom metadata
  a Worker reads), and `X-Amz-Content-Sha256: <hex>`, so that the payload is signed as well. A
  5xx is tried again twice; 5 s in all. A publish sends two at once: the page, and its link
  preview image as `image/png` with no custom metadata (ADR 0015).
- **R2, DeleteObject** (item 12b: a revision not written, Decision 2, and an account's deletion,
  [ADR 0017](0017-legal-and-privacy.md), Decision 12), `DELETE` at the object's address, signed the
  same way, its empty payload's hash in `X-Amz-Content-Sha256`; 204 whether or not the key had an
  object. 5 s.
- **R2, ListObjectsV2** (item 12b: an account's deletion, every file under its page),
  `GET https://<account>.r2.cloudflarestorage.com/<bucket>?list-type=2&prefix=p%2F<page>%2F`, signed
  the same way, the query with it, its empty payload's hash in `X-Amz-Content-Sha256`; the answer is
  XML, the first thousand keys under the prefix (`MaxKeys`) in their order, and whether there are
  more (`IsTruncated`). Its keys are read from `<Key>` and taken only when they are under the prefix
  asked for; a 200 that is no `ListBucketResult` throws. The deletion removes what one answer
  lists and asks again until none is left, so it follows no continuation token. 5 s.
- **R2, GetObject** (item 24: the live revision's link preview image, for its owner's "Your page is
  live", [ADR 0015](0015-link-preview-image.md)), `GET` at the object's address, signed the same way,
  its empty payload's hash in `X-Amz-Content-Sha256`; 200 with the bytes, or 404 with `NoSuchKey` for
  a key with no object, which is "none"; anything else throws. 5 s, the bytes included.
- **KV, write key-value pair**, `PUT https://api.cloudflare.com/client/v4/accounts/<account>/storage/kv/namespaces/<namespace>/values/<url-encoded key>`,
  `Authorization: Bearer <token>`, the pointer's JSON as an `application/octet-stream` body, no
  expiry; success is `{ "success": true }`. 5 s. *Since issue 117* a 429 for a second write of the key within a
  second is sent once more, in the same 5 s ("What issue 117 adds"), a deletion's too.
- **KV, delete key-value pair**, `DELETE` at the same address, `Authorization: Bearer <token>`,
  no body; success is `{ "success": true }`. 5 s. `told` sends it (Decision 3), and so does an
  account's deletion, for the page's pointers (ADR 0017, Decision 12), whose failure stops the
  deletion. The page does not say what a key that is not there answers; the stand-in answers
  success, as the Worker binding's own delete does, and a failure of `told`'s goes to the log as
  any failure to mend does.
- **Web Risk, Lookup API** (`uris.search`), `GET https://webrisk.googleapis.com/v1/uris:search?threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&threatTypes=UNWANTED_SOFTWARE&uri=<the address, encoded>`,
  `x-goog-api-key: <key>`, with no body ("The request body must be empty"). **The key goes in
  the header**, as Google's page on using API keys asks for a REST call; the `key` query
  parameter, which the Lookup API's own example uses, is for when a header cannot be sent, since
  it puts the key in the address, exposed to URL scans. The address is percent-encoded as a query
  value ("you must encode `GET` parameters, like the URI") and need not be canonicalised. **One
  address a request**: "The Lookup API supports one URL per request", so a page's addresses
  (eight at most) are asked at once, each with its own 4 s; all are waited for, and any one that
  fails, or does not answer, fails the check. The answer is `{}` when the address is on none of the lists asked about, or
  `{ "threat": { "threatTypes": [...], "expireTime": "…" } }` naming the lists it is on. Nothing
  is cached: each publish asks afresh, so `expireTime`, which a client must not cache past, is
  not kept. Errors are Google's (an HTTP status with `{ "error": { "code", "message", "status" } }`,
  AIP-193); the Web Risk pages list none of their own, and any status but 2xx is a failure.
- **The threat types asked for** are three of the four `ThreatType` has: `MALWARE` ("Malware
  targeting any platform"), `SOCIAL_ENGINEERING` (phishing and deceptive sites) and
  `UNWANTED_SOFTWARE`, the lists the Safe Browsing check had in common with Web Risk (Safe
  Browsing's fourth, `POTENTIALLY_HARMFUL_APPLICATION`, does not exist here). Not
  `SOCIAL_ENGINEERING_EXTENDED_COVERAGE`. Google's page on it says that it catches more phishing
  and deceptive sites, by up to 90% in some cases, at the cost of a small share of potential false
  positives (under 10%); that its matches are held with "slightly lower confidence" than the
  other lists'; and that browsers may show no red warning for them. A match here refuses a
  person's publish, so the three lists alone are asked about. **Decided**: asked on 2 December
  2026, "Also refuse links on Google's fourth, less certain "extended coverage" list?", the founder
  answered "Leave it out". Adding it is one word in `THREATS`.
- **Quota**: 6,000 `SearchUris` requests a minute for the Google Cloud project, "shared across
  all applications and IP addresses using that project".

**What is sent to Google, and nothing else:** for each web address the page's links open (the
`https://` addresses `safeHref` makes of what the person typed, each once; not an email address,
not a link turned off), one request with that address and the three threat types in its query,
and the key in its header. Not the page's name, its words, its address, the account, nor
anything of the person's but those addresses. With the Lookup API, Google receives each address
whole, and its overview says so: "URLs aren't hashed, so the server knows which URLs you look
up." The Update API keeps a hashed copy of the lists on our side and sends only hash prefixes,
at the cost of a local database kept up to date and every address canonicalised and hashed; and
every `hashes.search` it sends to confirm a match costs $50 per 1,000 (below). The overview also
says "The information returned by the Web Risk must not be redistributed": the pipeline tells
the page's owner only that their own link is listed, keeps nothing, and publishes nothing of it.

**What stands in for the other end** (`tools/outside.ts`), on one HTTP server on this machine:
for R2, the request's Signature Version 4 worked out again from the request as it arrived and
the secret, by code of the stand-in's own (not `aws4fetch`), and its payload hash against the
body, then `If-None-Match` answered as R2 answers it, and the object put into the local Worker's
R2 with its custom and HTTP metadata; for KV, the token, the account and the namespace checked
and the value put into the Worker's KV; for Web Risk, a `GET` with an empty body, the key in
`x-goog-api-key`, one address and one or more of the four threat types checked (a wrong one
answered 400, in Google's error shape), a key in the address refused outright (Google would take
it; the pipeline must not send it so), and an address a check lists answered with the list it is
on when that list was asked about, `{}` otherwise. Each can fail as a check asks: a status, no
answer, or, for KV, the write done and then a 500.

**What Web Risk costs**, from [Web Risk pricing](https://cloud.google.com/web-risk/pricing),
read on 1 December 2026 (USD; billed monthly, per account): the Lookup API's `uris.search` is
free for up to 100,000 calls a month, and $0.50 per 1,000 calls above that. The page's own
example: 500,000 calls in a month cost $200. One publish is one call for each web address the
page's links open (Pia's page has four, a page eight at most), so 100,000 calls is at least
12,500 publishes a month; a publish that finds the page live already, or that the page's own
rules stop, calls nothing. The rate limit holds an account to 80 calls in ten minutes at most.
Google's setup asks for billing enabled on the project before anything else, the free allowance
included. The Update API's `hashes.search` is $50 per 1,000 and is not used. **A trap**: the
page says that calling the Update API's `threatLists.computeDiff` changes the price of
`uris.search` calls to that of `hashes.search` calls. So nothing billed to this billing account
may call `threatLists.computeDiff` while the pipeline uses the Lookup API: every lookup would
then cost $50 per 1,000 (the page's "Lookup + Update API" row, which has no free tier), a
hundred times as much.

**Google's terms for Web Risk** (section 47 of the Service Specific Terms, read on 1 December
2026; enabling the API is using it under them). Its "Attribution" clause lets a customer show a
warning about an unsafe site based on Google's list provided that the answer is fresh (an
updated list received before the answer's expiry time, or within 30 minutes when none is given),
and that the warning carries attribution and a conspicuous notice that the protection's
reliability and accuracy cannot be guaranteed, in words like its "Advisory Notice": in short,
that Google works to keep its information accurate and current but cannot promise it is complete
or free of error, so that some risky sites may be missed and some safe ones listed by mistake.
The dialog does all three. It shows Google's answer the moment it has it, from a request made
for that publish; it attributes it ("which Google lists as unsafe"); and **the notice is
decided**: asked on 1 December 2026, with sheet N, "Add a line to the unsafe-link dialog saying
Google's list can be wrong?", the founder answered "Yes, add it". Sheet N is the design. The
words, `STOPPED.advisory` in `publishing/messages.ts`: "Google cannot guarantee that its list is
complete and free of errors: some risky sites may not be on it, and some safe sites may be
listed in error." They show once, under the rows of "This page cannot be published yet", 10 px
below the last, whenever a row is a link on Google's list (`STOPPED.advised`), however many rows
there are, and never otherwise: not for a link with no address or title, which is caught before
Google is asked, nor for a dialog with no rows. They are the dialog's small text (`--ui-sm`,
`--ui-sm-lh`) in its second text colour (`--ui-text-2`, the lead sentence's), inside its body
above the foot, with no icon and no link; a paragraph of the open dialog, which a screen reader
reaches with the rest of its text.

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
`SCENA_WEB_RISK_KEY`, all of them, or publishing is not set up; and three addresses with the
services' own as defaults, `SCENA_R2_URL`, `SCENA_CLOUDFLARE_API_URL` and
`SCENA_WEB_RISK_URL`, which must be https or plain http on this machine.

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
and its status, never the address asked, which for Web Risk carries the person's link; no key
or token is ever in an address) or the client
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
links and its plain list from), so the addresses Web Risk is asked about are the addresses
the page opens, by construction; a unit test renders variants and compares them all the same.
And the page passes `validatePage` against its ready-made scene as it is today, which holds
every text to the scene package's limits (`LIMITS`, and the validators' own for titles, buttons
and addresses) and the palette to the scene's. The draft was checked when it was saved; a rule
that has tightened since is caught here. **Not here**: a palette kept for paid plans: plans and
billing do not exist. The badge forced on for Free is no stop but what every publish holds the
page to (Decision 12).

## Decision 8: the rate limit

`PUBLISH_LIMIT` (`packages/db`, limits.ts): **10 publishes in any 10 minutes, per account**,
counted in `turns` (`publish_attempts` until issue 115, whose two limits on addresses are counted
the same way: [ADR 0008](0008-handles.md)), one at a time per account (an advisory lock), each publish that
gets as far as asking Google and Cloudflare, whatever comes of it, the ones that only tell the
edge again included. A person publishes, looks, fixes a word and publishes again, seconds or
minutes apart, and a visitor sees a new publish only a minute or two later anyway (the isolate's
minute, KV's own); an account rotating phishing links gets one a minute at most, each checked;
one account cannot spend the project's Web Risk quota, or its free allowance, for everyone (at
most 80 lookups in ten minutes, against 6,000 a minute for the project). Unpublish, the version
before and a change of address are not limited: each is one pointer, and taking a page down must
always be possible. *Since item 8b* ([ADR 0015](0015-link-preview-image.md), "What item 8b adds"):
a change of address of a published page, and the version before when the work it goes back to was
published at another address, render the page at its address, a drawing and two uploads, and take
a turn for it as a publish does. A change of address with no turn left still goes through, its
page left live as it was; the version before with none left is `limited`, and nothing changes.
Moving the pointer alone is still never limited; unpublish never is.

## Decision 9: the database

Migration `0010_publish_pipeline.sql`: `page_revisions.html_sha256` (the SHA-256, in hex, of the
page as uploaded), with `page_revisions_html_rule` requiring it of every row written from now on,
**added `NOT VALID`** by hand: a row can never be filled in later (0009), and development machines
have revisions written before the pipeline; production has none. `r2_key` is not stored: it
follows from the two ids (`pageKey`), and so does the link preview image's (`cardKey`, item 8: no
`og_r2_key` either). `publish_attempts` (`user_id`,
`attempted_at`; `turns` since issue 115), row-level security on and no policy, as every table.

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
  or not) and from "Published", which since item 24 (sheet AH) shows the link as a message shows it,
  the live revision's link preview image read from R2 and the page's name, description and site
  under it ([ADR 0015](0015-link-preview-image.md), "What item 24 adds"); "This page cannot be published yet" for everything else that stops
  it, rows for what is about a link and a sentence for the rest, and Google's advisory under the
  rows when one is a link on its list (sheet N, Decision 4). The tab sends its work first, and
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

## Decision 12: the badge on every Free page, and the arrivals it brings (item 7, issue 29)

Sheet M (approved 30 November 2026) proposes no change to how the renderer draws the badge: a quiet
line under the list of links, in the palette's muted colour, underlined, leading to the landing
page with the page's address. Plans and billing do not exist (milestone M4): every account is Free.

- **The rule** (`publishing/rules.ts`, `asPublished`): what an account publishes is its draft at
  the page's address as the server has it, with `badge: true`, whatever the draft says (the badge
  off, left out, or not true or false) and whatever the request sends. It is the one place a plan
  is asked: M4's entitlements go there, and a Pro page's switch is read there. The pipeline checks,
  compares, renders and uploads that, and the transaction writes it: `publishPage` takes `badge`
  and writes the locked draft with it, so the revision says what the address serves. The
  transaction writes and compares the draft at the page's own address too (`handle: page.handle`),
  so that what is uploaded, what the pipeline compares and what the transaction writes and
  compares are one document, whatever handle a stored draft carries.
- **The link** is `https://` + `ADDRESS_PREFIX` + `?from=` + the page's address, through
  `encodeURIComponent`, which leaves nothing that means anything in a query or a quoted attribute.
  The renderer's literal host is gone: `ADDRESS_PREFIX` is the one place it is written (with the
  Worker's `PUBLIC_HOST`, which a test holds to it); no page the renderer made changed by a byte
  (the stored snapshots, parity, the 62 variants, and 184 more with the badge on). The Worker
  sends the public host's `/` on to the app's home page with the same `?from=` when it is a handle
  (ADR 0013); the landing page itself is issue 48.
- **No difference the person did not make.** The draft keeps what the studio sent (the studio
  makes every page with the badge off and has no control for it); the badge is held on at publish
  alone, and both comparisons take it as the plan's. The database compares the live revision with
  the draft *as this publish would write it* (`publishPage`, the badge given), and the pipeline's
  own look before it the same way; the tab compares the work without the badge (`workOf`, as it
  leaves out the handle, ADR 0011, Decision 6). "Revert to last published" opens the live page with
  the work's own badge, so the plan's badge never enters the work.
  - *Not chosen: the draft held to the badge at every save* (the pages carrying it from the start).
    Its reason was that the studio's Preview would then show the page as served; but the Preview is
    the demo render, whose foot line is always "Demo page. The links are placeholders.", whatever
    the draft says, in both builds. Held in the account's draft without a seam for the studio to
    hold it too, the browser's copy and the account's would differ by the badge on the device where
    the page was typed, while another device opened it with it on: an Export that differs by
    device. A hold at save covers no draft stored before it, so the publish needed the rule anyway;
    and issue 29 and plan §3.3 say the badge is set by the publish step.
  - *Not chosen: the badge left out of both comparisons.* A publish that would change the badge
    must not be a no-op: M4's switch on a Pro page, or a downgrade, whose "badge returns
    immediately" (plan §2.7). Compared as it would be published, it is a change; nothing else is.
- **Each case, walked** (unit tests in `test/pipeline.test.ts`, `test/drafts.test.ts` and
  `packages/db/test/db.test.ts`; in the browser, `tools/pipeline-checks.ts` and
  `tools/publish-checks.ts`):

| Case | What comes out |
|---|---|
| A publish from the editor (the draft saved with the badge off) | the HTML uploaded and the revision carry it; the address serves it; no strip, the button says Published |
| Published again with no change | nothing checked, rendered, uploaded or written: the edge told again |
| A draft stored with the badge off, left out (an older build) or not true or false | published with it; the draft keeps its own; published again, a no-op |
| A request that sends the badge off beside its revision, or a save with it off | ignored: what is published carries it |
| A tab that still holds a page with it off, or one from before a reload | the same work as the live page: no strip |
| Another device, publishing, or opening the account's page | the same: its badge is no part of the comparison either way |
| Revert to last published | the live page opens with the work's own badge (off); the strip goes; the account gets it |
| The version before | points at an earlier revision, as rendered then: with the badge, for any published since this change |
| A publish that changes nothing (another device published this very work) | no revision written, as before |
| A visitor's work brought in at sign-up | its badge off, like any page the studio makes: published with it |
| The single-file studio | unchanged: no account, no badge in its export (`pnpm verify:studio`, 120) |

- **The Export** of a signed-in person carries no badge, as the single-file build's does not: it is
  the person's own file, the work as it is in the studio, which never takes the plan's badge. The
  badge is the plan's rule for what Scena serves at an address; in a file the person hosts
  elsewhere and can edit, it would enforce nothing. A page they import with the badge on keeps it.
  The founder confirmed it on 2 December 2026 ("No badge in exports").
- **The arrivals it brings** (plan §2.5, counted for milestone M6): the app's home page, opened
  with a `?from=` that is a handle on a server with sign-in, records the browser's arrival
  (`app/Arrival.tsx`) as a step of its own, `arrived`, in the activation steps' table (migration
  `0011_badge_arrivals.sql`), in their manner (ADR 0010): the browser's random id, kept in its
  storage on the app's origin, once for the browser, sent until recorded, naming no account. Which
  page it came from is not kept. It is no step of the funnel, and nothing shows it yet; badge-driven
  sign-ups are the browsers with both `arrived` and `signed-in`.
- **What M4 changes**: `asPublished` asks the plan; for a page whose plan lets the person turn the
  badge off, the tab compares it (`workOf`) and Revert takes the live page's (`revert`), being the
  person's choice there. *Done in item 21* ([ADR 0022](0022-webhooks.md), Decision 10): the choice is
  the page's own `hideBadge`, part of the work the tab compares, and `asPublished(draft, address,
  plan)` gives the badge on Free whatever it says; the badge itself stays out of the comparison.

## What the founder has to provide before a first real publish

1. ADR 0013's list: the Cloudflare account, the public zone, the KV namespace, the R2 bucket, and
   the Worker deployed.
2. An **R2 API token** with Object Read & Write on that bucket alone: its access key id and
   secret for `SCENA_R2_ACCESS_KEY_ID` and `SCENA_R2_SECRET_ACCESS_KEY`; the bucket's name for
   `SCENA_R2_BUCKET`; the account id for `SCENA_CLOUDFLARE_ACCOUNT_ID`.
3. A **Cloudflare API token** with *Workers KV Storage: Edit* on that account alone, for
   `SCENA_KV_API_TOKEN`; the namespace's id for `SCENA_KV_NAMESPACE_ID`.
4. **Web Risk**, as Google's setup page and its API keys page say:
   - a Google Cloud project (creating one needs the Project Creator role,
     `roles/resourcemanager.projectCreator`);
   - **billing enabled** on that project ("Verify that billing is enabled for your Google Cloud
     project"); the first 100,000 lookups a month are free, and $0.50 per 1,000 after (Decision 4);
   - the **Web Risk API enabled** on it (`gcloud services enable webrisk.googleapis.com`, or the
     console's API library; it needs `serviceusage.services.enable`, which the project's Owner
     has, or the Service Usage Admin role);
   - an **API key**: in the console, APIs & Services, Credentials, "Create credentials", "API
     key", with an **API restriction to the Web Risk API** alone (the console asks for at least
     one restriction). An application restriction by IP address is possible only where the web
     app's functions have fixed outbound addresses; nothing here relies on one. The key goes into
     `SCENA_WEB_RISK_KEY`;
   - knowing that enabling the API means using it under section 47 of Google Cloud's Service
     Specific Terms, whose attribution and advisory notice the dialog shows (Decision 4);
   - never calling `threatLists.computeDiff` from the same billing account (Decision 4, the
     trap).
5. The seven values set in the web app's environment on Vercel (production only), then
   `pnpm fonts:upload` run once with the same values.
6. The public domain written into `ADDRESS_PREFIX` (`packages/scene/src/handle.ts`) and
   `PUBLIC_HOST` (`apps/edge/wrangler.jsonc`) together.

## Not built

The plan's other rule, a palette kept for paid plans, and the badge's switch for Pro (billing,
M4); the landing page (issue 48), and anything that shows the arrivals (M6);
custom domains' pointers; removing an object no row names whose own removal failed, before its account is deleted; a live page's link preview image drawn again by itself (issue 121). A KV write that hits the one write a
second of a key is tried again since issue 117 ("What issue 117 adds").

## Costs and risks

- **The function cut off between the KV write and the commit** (Decision 2) leaves the edge ahead
  of the database until the page's next operation.
- **Each publish holds the page's row for a KV write**, a few hundred milliseconds on the wire; the
  person's own saves of that page wait that long, and a second and a bit longer when KV had the same address
  written within the second before ("What issue 117 adds").
- **The time.** Measured here with local stand-ins: about 0.3 s from the press to "Your page is
  live" before item 8, and the link preview image adds its drawing, about a tenth of a second
  (ADR 0015; `pnpm verify:web` prints the time a publish takes). Against Google and Cloudflare it
  adds three round trips, Web Risk's (one for each address, all at once), R2's (the page and the
  image at once) and KV's, each typically a few hundred milliseconds from a Vercel function: under
  three seconds is expected, not yet measured.
- **Web Risk is paid past its free allowance** (Decision 4): 100,000 lookups a month free, then
  $0.50 per 1,000. Settled: the founder chose it over Safe Browsing, whose API is for
  non-commercial use only (Context).
- **Google sees each address whole** (the Lookup API sends it as it is), as it did with Safe
  Browsing's Lookup API.
- **Phones narrower than 375 px.** With Publish in it, the phone's top bar needs 371 px; at 360 px
  its three groups touch. Undo and Redo, or the word on "Published", would have to give way there.
- **The badge and what was published before it** (Decision 12; development machines only, as
  production has no revision): a revision published before item 7 has no badge. The tab says
  Published over it (it compares without the badge) while a publish would write a new revision,
  with the badge; and "the version before" can point back to one, which the address then serves
  without the badge until the next publish.
- **The badge's link after a change of address** carries the address the page was published at
  until the next publish (as the live page's document does, ADR 0011, Costs). *Since item 8b* the
  change renders the live page again at the new address, badge and all, unless that cannot be done
  (ADR 0015, "What item 8b adds"); the address left leads to the new one while it is held, its
  page and its revisions' link preview images.
- **The studio's Preview does not show the badge**: it is the demo render, whose foot line says
  the links are placeholders, as before. Asked on 2 December 2026 whether the web app's Preview
  should show it, the founder answered "Leave it for now": it is looked at again with Pro's
  switch (M4), when the Preview has to show the switch's effect anyway. Looked at again in item 21
  ([ADR 0022](0022-webhooks.md), Decision 11): the row's own line says what the switch does, and
  showing the line would change the demo render's foot, its snapshots and parity; left as it is.
- **The stored draft and the live revision differ by the badge** (the draft as the studio sent
  it); nothing compares the two as they are stored.

## What issue 121 adds: a live page rendered again when the app would render it otherwise

[Issue 121](https://github.com/ChronosSF/scena/issues/121), 26 December 2026, briefed and reviewed by the
founder's coordinator, with Claude as the implementer. A published page is a file rendered once. A
change to the renderer's page reached only what was published after it: the badge, "Report this page"
and "Privacy" were each missing from every page published before, and so would the next link the law
asks for be. No word, screen or email is added or changed. Vittoria (founder) was asked one thing: when it
runs (below).

### When a renderer change needs a run, and how one is made

**Every change that alters a byte of a page as a publish renders it needs one, and gets it without
being asked**: the nightly job ends by rendering again each live page this server would render
otherwise than it is (`publishing/again.ts`, `renderAgain`), so the page shows the change within a day of
the deploy. That is a change to the foot, the tags, the CSS, the runtime, a ready-made scene
([ADR 0025](0025-scene-versions.md)) or the public address (`ADDRESS_PREFIX`). A change that leaves a
page's bytes as they were needs none and causes none, a page the change does not touch included.

**By hand**, with the job's secret, that part alone, which has the whole run's time:

```sh
curl -H "Authorization: Bearer <the secret>" "https://app.scena.example/nightly?render"
```

It answers `{"renders":{"rendered":300,"failed":0,"waiting":112,"removed":0}}`. Asked again, five
minutes after the last, until `waiting` is 0. It is needed when:

- the change cannot wait for the night: a link the law asks for, a mend of the runtime;
- more than 300 pages are live (`RENDERED_A_RUN`), which is what one night renders.

**What no run brings:**

- **A change to the link preview image alone.** The image is drawn again with its page (below), and
  what draws it is not looked at by itself: seeing that would cost a drawing of every live page's every
  night, and the apps that show it keep their own copies of it. The change that needs it says so.
- **A change to what an object is stored with** (its metadata, its cache header) and to no byte of the
  page; the Worker's own headers are the Worker's, and reach every page with its deploy.
- **A page on a scene this server does not have**: left as it is, counted as `failed` each night.

*Not chosen: only when told to*, as the issue has it ("run by hand at a deploy that needs it"). It asks
the person who deploys to know that a change needs it, and to remember; and the three times above it was
known, each pull request said so, and the pages stayed as they were. Run every night, a night with nothing
to do costs reading each live page once, which the links' check does too.

**Decided by the founder on 26 December 2026: "every night as built".** She was offered the other way, a run
only by hand (`/nightly?render`), and was told the two consequences of this one, which she accepted:

- a change to a ready-made scene reaches live pages within a day, with no word to their owners, so what she
  was told of the cat's name on 16 December 2026, that pages published before keep the old one until they
  are published again, no longer holds ([ADR 0025](0025-scene-versions.md));
- a bad change to the renderer reaches up to 300 live pages the first night.

### How a page is known to be stale

**By the hash the revision has had since the pipeline began** (`html_sha256`, Decision 9). The renderer is
a pure function (no clock, no network) of the scene, the document and the two ids, and the revision keeps
or names each. So the live revision's page is rendered once more, under its own ids, and hashed: the same
hash, and it is this server's page; another, and this server would render it otherwise (`asRendered`). It
takes 0.2 ms a page, and 0.3 ms with its reading, here.

It is a derived mark, and derived from the page itself rather than from the code:

| The mark | Why not |
|---|---|
| A version bumped by hand, with a test that fails until it is | the test needs a derived mark to know, and the bump says nothing that does not |
| A fingerprint of the renderer's source | changes with a comment, and not with a scene |
| A fingerprint of some sample pages' renders | says nothing of a change that shows only on a page unlike the samples, and renders every page again for one that touches a few |
| **The page's own hash** | taken: right for each page, both ways, by construction; no column, nothing to keep in step |

A page published before this has its hash, and is stale only if it differs. One a development machine
published before the pipeline has none, and is stale once. A run is therefore every live page whose file is
not this server's: cut off anywhere it has done what it did, the next goes on from there, and the one after
the last does nothing. What this rests on is that the same page gives the same bytes: a clock or a chance
in the renderer would have every page rendered again every night, and `test/again.test.ts` publishes in
each way there is and holds that a run then finds nothing.

### One operation, asked for three reasons

A change of address and the end of Pro already rendered the live page again, each with a transaction and a
pipeline function of its own that did the same. They are one now, in both places, and this is its third
reason: `followLive` in `packages/db` (the page locked, what to render answered, and what was made of it
written as the same work), and `renderedAgain` in `publishing/decide.ts` (rendered, uploaded and written,
what was not written taken back, the edge told and mended). What differs, and why:

| | A change of address (`followAddress`) | Pro ended (`followPlan`) | The renderer (`followRenderer`) |
|---|---|---|---|
| Nothing to do when | live at the address | live with the badge | another revision is live than the one found stale |
| The badge | the plan's, asked | on | as it is, no plan asked |
| A publish turn | taken: the person pressed something | none | none |
| The edge told when nothing changes | yes: a claim made again mends it, as every operation of the person's does | no: asked after every event of Stripe's | no |
| A revision of the work that is there already | pointed at | pointed at | never: it is the live one, and is what has to go |
| The record | `page.follow-address`, the person's | `page.follow-plan`, the person's | `page.follow-renderer`, nobody's |

**The badge and the address are not this reason's to change.** The live version is what its account
published, and the two others keep it so, in the same job and before this: the badge once Stripe has been
asked whether Pro is really over ([ADR 0022](0022-webhooks.md), Decision 12), the address with a turn. Were
the plan asked here, a row that is only late would put the badge on a paying owner's page, and an owner on
Pro again would lose the line without publishing, and with it the unpublished change the studio shows
them. A page still live at the address it left is passed over: it is rendered by this server when it
follows its address.

### What does not change

The new revision has the live one's document, its work and the time its owner published it, so "the
version before" goes where it went, "Published …" says what it said, and the first publish, which Gate 1
counts from, is untouched. The draft is not read. The page's `updated_at` stays, which the studio
gives as when the page was last saved. No publish turn, no activation step, no email. The entry in the
record is nobody's, as the nightly check's are, and the download leaves out both it and the version: a
version whose document is an earlier one's over again, of the same publish, is not one its owner published
(`accountExport`).

Three places compared a revision's id where they meant the version a person saw, which an id no longer
says once a page is rendered again in the night: "Publish the version before…" from a tab open since
(`publishVersionBefore`), "Revert to last published" from one (`autosave.ts`), and the nightly check's
take-down of a page rendered again since it asked about its links (`takePageDown`). Each now goes by the
work.

### The file it replaces, and its image

- **The page's file is removed, by a later run.** Not at once: an isolate keeps a pointer for a minute, and
  Cloudflare says a change in KV can take 60 seconds or more to be seen everywhere, so for a while a visitor
  would be sent to a file that is gone and told "Nothing here yet". The transaction notes the revision
  (`replaced_files`, migration `0023_render_again.sql`), and every run begins by removing the files noted
  more than ten minutes ago (`REPLACED_KEPT_MINUTES`): the next night's, or the next by hand. One that
  cannot be removed waits for the run after. **A publish removes nothing, and does not now**: the files of
  every version stay, for "the version before". What makes this one safe to remove is that it can never be
  gone back to: the revision that took its place is the same work, at the same address, and newer, which is
  what a step back points at. So it holds for the page given its line back too, whose file goes the same way,
  and not for a page rendered at a new address, whose owner may go back to the old one.
- **Its image stays, and the new page names it, unless what draws it has changed.** The image is drawn, and
  compared with the one in R2: the same bytes, and nothing is uploaded, the revision noting whose image its
  page names (`page_revisions.card`, by the same migration, null for its own, held to a revision of the same
page). Other bytes, and
  it is the new revision's own. Either way the one before stays at its address, as after a publish
  ([ADR 0015](0015-link-preview-image.md), Decision 6): a link sent last month keeps its picture, which it
  would lose with every deploy that touched a page's CSS.

### An owner's own publish at the same moment stands

The page is rendered and uploaded with nothing locked, and written under the lock of its row, which every
publish takes: the two take turns, so what the edge is told is what the database says. If the owner's
commits first (a publish, an unpublish, a step back) or the check's take-down does, the live revision is not
the one that was rendered, nothing is written, and the files are removed. If the render commits first, the
owner's publish, which compares and writes its draft whatever revision is live, is written over it. Two runs
at once are the same case: the second writes nothing.

### Web Risk is not asked

The links are the ones asked about when they were published, and the nightly check asks about every live
page's each night, earlier in the same job: a page with a listed link is down before this part begins, or,
where Web Risk did not answer or the check ran out of time, by the next night's. Asking again here would be
a second lookup of the same address in the same hour, and would hold a mend of the page back for a link
that is as live without it.

### The run

The job's last part, after the question: a page of an older render is a good page, and nothing should wait
for it. It starts pages until the run's own mark (`NIGHTLY.startMs`), one at a time, 300 at most. **Why 300:**
Cloudflare's API takes 1,200 requests in five minutes from one account and then refuses all for the next
five (its page on limits, read on 26 December 2026), KV's writes among them, a publish's pointer too. A
page rendered writes one pointer, or three when it holds an address it left and has a domain: 900 at the
most, and the rest is people's. Here, against the stand-ins, a page takes 50 ms; on the wire it is three
requests and some twenty statements, which has not been measured and has to be under 0.9 s for a run to
reach its 300.

Its numbers join the answer and the log as `renders`: `rendered`; `failed`, the reason in the log, tried
again by the next run; `waiting`, stale and left for it, or not looked at before the time was up; `removed`,
the files. One page's failure stops nothing.

### What it costs, and what to know

- **A bad renderer reaches up to 300 live pages the first night**, and the rest in the nights after, where it
  reached only what was published after it. What stands before it is what stood before a publish: the stored
  pages, parity and the browser checks. A deploy rolled back brings the pages back the same way, by its next
  run.
- **Only one deployment's nightly job may run this against a database.** A page is stale when it is not what
  *this* server would render, so a second deployment on the same database with another renderer, a preview
  build say, would find every page the first one rendered stale, and the two would render the same pages back
  and forth each night. What holds it today is Vercel's Cron, which the deploy is to set up and which runs for
  the production deployment alone ([ADR 0016](0016-abuse-controls.md), What the deploy has to set up, 2);
  nothing in the code does. So a run by hand is asked of the production deployment, and **must not be made
  from any other build** against its database.
- **A ready-made scene's change reaches live pages too**, with no word to their owners, as it reaches their
  drafts ([ADR 0025](0025-scene-versions.md), Decision 2).
- **Each run that renders a page adds a revision**, about 2 KB, the document over again. They go with the
  account.
- **Past 300 live pages a change takes more than one night** unless someone asks by hand; past some
  thousands, KV's bulk write (many pointers in one request) is the first thing to build.

## What issue 117 adds: a write KV refuses for coming too soon is sent once more

[Issue 117](https://github.com/ChronosSF/scena/issues/117), 27 December 2026, briefed and reviewed by the
founder's coordinator, with Claude as the implementer. The rest of it is the Worker's:
[ADR 0013](0013-edge-worker.md), "What issue 117 adds". No word a person reads is added or changed.

**KV takes one write a second for a key.** Cloudflare's pages, read on 27 December 2026
([write key-value pairs](https://developers.cloudflare.com/kv/api/write-key-value-pairs/),
[limits](https://developers.cloudflare.com/kv/platform/limits/), and the API reference of Decision 4): a
second write of one key within the second is refused with a 429, which a Worker's binding throws as "KV PUT
failed: 429 Too Many Requests", and the advice is to wait a second or more and try again. For the REST API,
which the pipeline writes by, they give the limit and neither the refusal's code nor its words, so it is known by
its status alone. Not said either: whether a deletion counts as a write. It is treated as one.

**It would not have been rare.** The stand-in took every write, so nothing here showed it, but a change of
address of a published page tells KV of its two addresses twice, by the claim and by the page rendered again
there, a few tenths of a second apart here: on the wire the second telling could well be refused, and the page
at its new address would be the one rendered for the old until the nightly job, the reason in a log. So could the
mend after an operation that failed once KV had been told (`told`), which writes the same key at once, and two
tabs within a second of each other.

- **One helper, where every write and deletion of a pointer goes** (`kv`, in `publishing/outside.ts`): a publish,
  an unpublish, the version before, a change of address, the renders that nobody asks for, a take-down, a domain
  connected or let go, an account's deletion, and the mend.
- **Once, 1.1 s after the refusal** (`KV_AGAIN_MS`): counted from the refusal, so that a second has passed
  since whatever was written before it, however long the wire took. Refused again, it is a failure, told and
  mended as ever.
- **Only that refusal.** Cloudflare's API holds an account back with a 429 too, past 1,200 requests in five
  minutes, for up to five minutes ("What issue 121 adds"); that one gives the seconds left in `Retry-After`,
  and with more of them than the wait, it is not tried again. A failure of any other status, and no answer at
  all, are told at once, as before.
- **Inside the 5 s a write is given**, both times and the wait between, on one clock. So the longest a write of
  KV's can take is what it was, and what waits on it waits no longer at the worst.

**What is held across the wait** is what was held across the write already, and nothing more. The edge is told
inside the operation's transaction, for the order of what it is told (Decision 1), so for that second and a
bit: the page's row, which the person's own saves of that page wait on, and go through after; on a claim, the
lock on that address, which anyone else claiming the same one waits on, and the account's own on its changes; on a
domain's connect, the lock on its name; and one connection of the pool. Waiting outside would let go of the row
between the change and its telling, which is what Decision 1 is against. An operation with three pointers to
write (an address left and a domain) waits once in practice: by the time the first is taken, the others' second
is over. The person sees "Publishing…" for a second longer.

**Not known until there is an account**: the refusal's body, whether it has a `Retry-After`, and how long KV
itself counts as a second. A refusal that came with a longer `Retry-After` would be told and not tried again, as before.

**A published page's bytes change too**, by the Worker's part of the issue: it says that it has no icon. So every
live page is one the app would now render otherwise, and the nightly job renders each again, 300 a run
("What issue 121 adds"). Nothing is deployed, so there is none but on a development machine.

## Open questions

- ~~Whether objects no row names should be removed, and when.~~ Settled by item 12b (round 1 of its
  review): by the request that uploaded them, at once, and by the account's deletion (Decision 2).

## Checks

`pnpm test`: `packages/db/test/db.test.ts` (the revision written whole, the database's rule, each
operation telling the edge inside its transaction, changed or not, and a throw undoing it, two
operations at once telling in order, the rate limit); `apps/web/test/pipeline.test.ts` (the
configuration; the wire against the stand-ins: the signature, the payload's hash, the metadata,
never replacing, the token, the key and the request's shape, no secret in an error; what stops a
publish, and the addresses asked about against those the rendered page opens; Google's
advisory, its words and when it shows; the pointers, none
before a first publish, and the Worker's host; the pipeline at each place of Decision 2, a
publish naming no revision refused before anything is asked, and the mend that deletes a pointer
the database does not back; the link preview image drawn and uploaded beside the page, an image
that cannot be drawn and either upload failing, and nothing drawn for a no-op or the version
before (ADR 0015); the pipeline's own time with the stand-ins under three seconds, as the best of
three first publishes of three accounts, so that other work beside the run does not decide it;
the HTML it uploads held to `test/__snapshots__/published-pia.html`;
and, with `DATABASE_URL`, on Postgres with `@scena/db`'s own operations, a claim and a change of
address with KV failing among them); `test/drafts.test.ts` (the tab's publish); `test/boundary.test.ts`.
`pnpm verify:web` (`tools/pipeline-checks.ts`), listed at the top of that file, and
`tools/publish-checks.ts` for the two links to the live page. The badge (Decision 12): the
publish with the badge off, left out or not true or false, a request that sends it off, the
handle in its link and the snapshot of what is uploaded (`test/pipeline.test.ts`, with Postgres
too); the revision written with the badge given and the comparison as it would be published
(`packages/db/test/db.test.ts`); the tab's comparison and Revert (`test/drafts.test.ts`); the link
and the host's one source (`packages/renderer/test/render.test.ts`); the arrival
(`test/activation.test.ts`, the database's tests); and in the browser, the page at its address with
the badge at 375 px light and dark, followed to the home page and the arrival recorded once, the
studio after the publish and its Preview, and a request that tries to turn it off
(`tools/pipeline-checks.ts`), and Revert (`tools/publish-checks.ts`).

Issue 121: `apps/web/test/again.test.ts` (which page is stale; a run's limit, its time and its failures;
on Postgres and the stand-ins, a page an earlier renderer made rendered again, with everything that does not
change held to what it was, its image kept or not, and each thing its owner can do in the middle);
`packages/db/test/db.test.ts` (the operation, the lock both ways, the step back and the take-down);
`apps/web/test/takedown.test.ts` (the job's part, and `?render` alone); `drafts.test.ts` (Revert after a
night); `pnpm verify:web`: `tools/again-checks.ts`, in the group `versions`.

Issue 117: the stand-in for KV holds to one write a second for a key when a check asks it to (`"a-second"`), or
is held back whole (`"held-back"`). `apps/web/test/pipeline.test.ts`: a write and a deletion sent once more, over a
second later, and another key's not; each failure that is not sent again; the 5 s for both; a page unpublished the
moment it was published, and the mend; and on Postgres a change of address, with the person's own save waiting
its turn meanwhile. `pnpm verify:web`, in the group `pipeline`: a change of address from the studio, its new
address refused and sent once more, the studio as it was.
