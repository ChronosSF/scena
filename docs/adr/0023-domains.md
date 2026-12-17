# 0023. A domain of the owner's own: one CNAME, the pointer written at connecting, what Cloudflare last said, a 30 days' hold, and 14 days after Pro

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, **no Cloudflare account exists**, and nothing here has reached Cloudflare's API: it is
  built and checked against a local stand-in for Cloudflare for SaaS's custom hostnames
  (`tools/outside.ts`), as Pro was against Stripe's ([ADR 0021](0021-pro.md), Decision 12).
- **Date:** 15 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AF on 15 December 2026 ("Approve", to
  "Approve sheet AF: your own domain, its email and its words?"): the account page's "Your own
  domain" in each of its states, the dialog after Publish handing over the domain, the one email,
  /pro's third row, "Your plan"'s sentence whole, and the words of the Terms, the Privacy page,
  "Delete your account" and the failed-payment email; what approving it decided is in the sheet's
  list (one record, a CNAME, and no second one; the section on the account page, on Pro alone,
  nothing new in the studio; a removed or disconnected domain held 30 days; after Publish the
  address handed over is the domain while it is live; one email more, none when a domain goes
  live or is not found; the words). The words and states the sheet does not draw she approved on
  16 December 2026 ("Approve", to "Approve item 22's undrawn words and states?"), and with them kept
  a name with no real ending accepted, no list of top-level domains downloaded (What the founder was
  asked, below). Claude as the implementer.
- **Scope:** [issue 38](https://github.com/ChronosSF/scena/issues/38) (plan §2.7, §5, §7.3 and §10),
  with the domain screen of [issue 39](https://github.com/ChronosSF/scena/issues/39). Not part of
  it: the share panel (item 24), more than one domain, a redirect from the Scena address to the
  domain, wildcards, a bare domain by A records, an email when a domain goes live or is not found,
  and the Cloudflare account itself (What waits for the Cloudflare account).

## Context

Cloudflare for SaaS gives a zone's owner "custom hostnames": a customer points a CNAME at a name of
ours, Cloudflare validates the hostname and issues its certificate by itself, and requests for it
reach our zone, where the Worker already serves a custom hostname's "/" from the pointer
`d:{hostname}` ([ADR 0013](0013-edge-worker.md)). Its public pages were read on 15 December 2026
(`tools/out/handouts/item-22-cloudflare-notes.md`); never its API. In short: create with `POST
/zones/{zone}/custom_hostnames` (`hostname`, `ssl: { method: "http", type: "dv" }`), read with
`GET`, ask again at once with a `PATCH` of the same values, remove with `DELETE`; live is `status`
and `ssl.status` both `active`; `moved` is a CNAME that points elsewhere; a duplicate is 409 with
1406, the quota 403 with 1404; a name not ASCII is 1408. What the pages leave unsaid is in What waits
for the Cloudflare account.

## Decision 1: the table, and which state is which

`domains` (migration 0020), one row a name: `hostname` is the key, so that a name is one row's at
most, a held one included. A row keeps its page (`page_id`, null once the account is deleted and
the hold is nobody's), Cloudflare's id for the hostname (`cloudflare_id`, null once it is deleted
there), what Cloudflare last said of it and when (`status`, `ssl_status`, `checked_at`), when it
was connected (`connected_at`, "Not found" two days on), when it last went live (`live_since`,
"Since 15 December"), the day it is to be disconnected (`disconnect_at`, the 14 days) and the day its
hold ends (`held_until`). **The page names its connected domain**, `pages.domain`, with a foreign key
on (`pages.id`, `pages.domain`) to (`domains.page_id`, `domains.hostname`): one domain a page, never
a name another page has; and it puts the domain on the row every operation that tells the edge locks
and reads (Decision 4). The database also holds a name to lowercase letters, digits, dots and
hyphens, and a connected row to its page and Cloudflare's id (`domains_held_rule`). There is no TXT
and no `verification_txt` (plan §5 is corrected): one record, the CNAME.

**Worked out, not kept:** the state (`domains/shown.ts`, from the two words, the clock and the
plan); "Pro ended on" (`disconnect_at` less 14 days); "disconnected on" (`held_until` less 30 days);
whether a held row was disconnected by the job or removed by its owner (the job's keeps its
`disconnect_at`, an owner's removal clears it). The two words are read one way (`packages/db`,
`seenAs`): `active` or `active_redeploying` with the certificate `active`, **live**; with it not yet,
**found**; `moved`, `pending_deletion` or `deleted`, **gone**; `blocked` or `pending_blocked`,
**refused**; anything else **waiting**, and a word the pages do not explain is said in the log
(`explained`).

| Sheet AF's state | When |
|---|---|
| none yet (the field) | on Pro, nothing connected (a domain its owner removed, held, shows nothing) |
| Waiting for the record | connected, waiting, less than 2 days since connecting |
| Not found | the same, 2 days on (not an end: the record added later brings it live) |
| Almost ready | found |
| Live | live |
| Not connected | gone, or waiting again, after it was live (`live_since` set) |
| not drawn (approved on 16 December 2026): Not allowed | refused (blocked by Cloudflare) |
| Pro has ended (Live until …) | not on Pro, and its day set |
| Disconnected | held, its day kept (the job's), the hold not over; "Connect again" on Pro |

## Decision 2: the name's rule

One rule (`domains/name.ts`, `domainIn`), tested without a database, before anything is asked of
anyone: trimmed; of ASCII, letters, digits, hyphens and dots alone (so a scheme, a path, a port, an
address in brackets, a wildcard, a space or an underscore is no domain name); **a name with a letter
that is not ASCII is taken as its punycode form** (the WHATWG URL's host parsing, UTS 46), and the
section, the record, the link and the email show that form from then on: it is what DNS, Cloudflare
and a URL's hostname hold, and a name that looks like another cannot pass for it; one that has no
such form is none. Then, read a character at a time and once each (`labelsOf`, as `isHost` is):
two labels at least, each 1 to 63 characters, no hyphen at a label's edge, 253 at most, the last
label with a letter (an IP address is none); an ending nobody can register (`test`, `example`,
`invalid`, `localhost`, and `example.com`, `.net`, `.org`), which Cloudflare refuses too, is none.
**Scena's own names** (the public host, the app's host, the record's target, and anything under
one, compared label by label) are said first: "That is one of Scena's own addresses.". Nothing here
looks a name up or fetches anything from it. What the rule cannot know is whether a last label is a
top-level domain at all (`links.yourname` passes): that needs the list of them, a download and a file
to keep current; such a name waits for its record for ever, says "Not found" after two days, and
Cloudflare may refuse it itself. **The founder chose to keep it so** on 16 December 2026, with the
undrawn words ("Approve", What the founder was asked): the sheet's own example of a refused name,
"links.yourname", is taken, and the picture of a refused name types "links.yourname,com" instead.

## Decision 3: connecting

`domains/domains.ts`, `connectFor`, in this order: who is asking (the session); the name's rule;
domains and publishing set up; **on Pro as the server reads it** (`planNow`; nothing a browser
sends says so; a request on Free is answered with the account page as it is, logged); the
account's page, which has an address and no domain; the name not another page's, connected or held
while its hold lasts (taken), asked of the database first; **a publish turn** (Decision 14); then
Cloudflare, **asked first for a hostname of that name** (`GET ?hostname=`), so that a create whose
answer was lost, pressed again, makes no second one, and asked to make one only when it has none;
then the database's transaction (`packages/db`, `connectDomain`), which takes turns with any other
connect of the name (an advisory lock on it), writes the row (or this page's held row again, as new)
and points the page at it, writes `domain.connect`, and tells the edge. **Cloudflare's answers:** 409
with 1406, "That domain is connected to another page, or was until recently."; any other 400 or 422
(a name its pages say it refuses), "That is not a domain name. …", logged; 403 with 1404 or 1405 (the
quota), no answer, or anything else, "The domain could not be connected just now. Try again in a
moment.", the reason in the log by its status and its errors' codes alone.

## Decision 4: the pointer, written at connecting

`d:{hostname}` is written **when the domain is connected**, not at activation (the plan's "written at
activation" is replaced): `publishing/edge.ts`, `pointersOf`, the one place, gives a page's domain
the same pointer as its address (its live revision, or none taken down or unpublished), and every
operation that tells the edge (publish, unpublish, a take-down, the version before, a change of
address's render, the badge back) tells it from the page's row, which has `pages.domain`. Nothing
reaches the Worker for the name until Cloudflare has validated it, so the page is live at the domain
the moment Cloudflare is ready, whether or not anyone is looking. A page never published has no
pointers, its domain's none either, until its first publish. Letting a domain go forgets its key
inside the transaction that lets it go (Decision 6), and the account's deletion forgets every key of
the page, the domain's among them ([ADR 0017](0017-legal-and-privacy.md), Decision 12).

## Decision 5: what the section shows is what Cloudflare last said

Read (`seenNow`) as the account page renders, a few seconds at most and drawn as last said when
Cloudflare does not answer, **a live domain only once an hour has passed since it was last read**
(`LIVE_READ_MS`: nothing on the page changes while it stays live, and the nightly job reads it, so a
load of the account page does not wait on Cloudflare for it); **every 30 seconds while the page is
open and shown, for an hour**
(`DomainWatch`, a refresh of the page, which reads again: past the hour, "Check now" and a reload);
by **"Check now"**, a `PATCH` with the same values (Cloudflare tries again at once), its answer kept;
and by the nightly job, for every connected domain, live or not, so that "Not connected" is found
without anyone looking. **No row is read twice within 5 seconds** (`CHECKED_WITHIN_MS`), however it
is asked; a "Check now" within them asks all the same for a publish turn (Decision 14). A hostname
Cloudflare no longer has (404: its pages say a name moved away for a week is deleted) reads as gone,
and "Check now" makes or finds one again and keeps its id. Going live writes `live_since` and
`domain.live`, by nobody, once each time it goes live. Not drawn: **refused** (blocked), the tally
"Not allowed", the problem "links.yourname.com cannot be shown with Scena. Remove it to connect
another domain." and "Remove domain" alone, approved by the founder on 16 December 2026.

## Decision 6: removing

"Remove domain" asks once more in the section's place (`?remove-domain`, as `?delete` does; the form
posts, so it works without JavaScript). Then (`letGo`, the one function "Remove domain", the nightly
job and, its last step, the account's deletion use):

1. **The row and the pointer**, one transaction that locks the page (`packages/db`,
   `releaseDomain`): the page points at it no more, the row is held 30 days by the database's clock,
   its day cleared (an owner's) or kept (the job's), `domain.remove` or `domain.disconnect` written,
   and the key `d:{hostname}` forgotten inside it, the page's other pointers told again; a throw
   undoes it and the edge is told again what the database says (`told`). Asked again, nothing is
   written and the key is forgotten again.
2. **The hostname deleted at Cloudflare** (`DELETE`, 404 is done too), and its id taken off the row.
   Cloudflare not answering: the removal stands (the page is no longer shown there: Cloudflare
   routes the name only to our zone, which has no pointer for it), and the nightly job deletes what
   is left (`domainsToForget`, `dropAtCloudflare`), first in its part and within its share of the
   run, as the rest of the part is: each request waits up to 5 seconds when Cloudflare does not
   answer, and what the share does not reach waits for the next night.

The database or KV not answering at step 1: nothing changes, and the question says (not drawn,
approved on 16 December 2026) "The domain could not be removed just now. Try again in a moment.".

## Decision 7: the hold

30 days, an address's own number: `HANDLE_HOLD_DAYS`, one constant. A held name is this page's alone
to connect again, at once; anyone else is told it is taken. The nightly job removes a row whose hold
is over once its hostname is gone from Cloudflare (`endDomainHolds`). The account's deletion holds
every row of its page for 30 days from then (or longer, as it was), for nobody.

## Decision 8: when Pro ends, 14 days

The day the domain is disconnected is **set once**, 14 days (`KEPT_DAYS`) **from when Pro ended**, by
whichever write first finds the account Free (`setDisconnectDay`, a conditional update): after the
answer to any of Stripe's events whose write leaves the row Free (`billing/webhook.ts`, `afterWrite`),
and by the nightly job for the ends the clock brings (`domains/domains.ts`, `domainsNightly`). When
Pro ended is one rule (`account/plan.ts`, `proEndedAt`, beside `planShown`): the seven days' end when
they have run out by the clock, the day "Your plan" names ("…and Pro ended on 19 December"), however
late the write that finds it, the nightly job a night later as a rule; otherwise the moment of the
write, an end Stripe tells of, whose event comes at once (its event lost, the nightly job's moment, up
to a day late and in the owner's favour; "Your plan" names no day for such an end). The section's "Pro
ended on" (`disconnect_at` less 14 days) and the email name that day, so the page says one day for one
end. **A day that would be gone already** (no write found the account Free for 14 days, a nightly job
that could not run) is counted from the moment of the write instead: the email never promises a day
past. **Cleared** when the account is on Pro again: by `afterWrite` on every write that leaves it Pro,
and by the nightly job where that was lost. **The job disconnects** a domain only once its day has
come, which the database holds too (`releaseDomain` refuses the job before it), and only through Pro's
own door (`billing/nightly.ts`, `planReadWithEnd`, which is `planRead` with when Pro ended): Stripe
read again first where the row's subscription has not ended, so that a row that was only late never
costs a domain; Stripe not answering, the domain waits a night. A domain not live when Pro ends has
its 14 days all the same, and no email; its section shows its own tally with the 14 days' problem and
buttons (the sheet draws the live one).

## Decision 9: the email

One (`billing/messages.ts`, `domainEndsEmail`, beside the failed payment's), to the account's own
address through `mailerOf`, **sent by the write that set the day**, so once, for a domain live as last
seen; best effort and logged without the address. Sheet AF's words to the letter, its days in UTC as
the others', /pro on the app's origin; with no page published (not drawn, approved on 16 December
2026), the paragraph's last sentence is the failed payment's "Nothing in your studio changes.". **The failed payment's email**
gains "Your domain keeps working for 14 days after that." for an account whose page has a domain
connected.

## Decision 10: after Publish

What is published (`packages/db`, `publicationOf`) says the page's domain while a revision is live
and Cloudflare last said the domain is live (`Publication.domain`, read from the row, nothing asked
of Cloudflare at a publish), and the browser is told it (`Published.domain`). The dialog after
Publish then hands over the domain: its field holds it without the Scena prefix, "Copy" copies
`https://` and it, "View page" opens it; nothing else changes, and the studio's "Page address" row
still shows and changes the Scena address. "Copy" is one control (`app/_ui/CopyButton.tsx`), the
dialog's and the record's two rows'. *Since item 24* (sheet AH, [ADR 0015](0015-link-preview-image.md),
"What item 24 adds") the line under the dialog's picture names the domain too, the picture being the
same file, with the Scena address drawn in it; and on the account page the live domain, while the
page is published, has the same Copy, small, beside it, as "Your page" has beside the address.

## Decision 11: the page at the domain is the same file

The Worker serves a custom hostname's "/" from `d:{hostname}` and nothing else but the typefaces'
files and the beacons. What a published page names, and what each is at the domain:

| In the page | At the domain |
|---|---|
| `og:url` | `https://scena.example/<handle>`: a link preview of the domain names the Scena address |
| `og:image` | the card at `https://scena.example/<handle>/<revision>.png`, which the public host serves and the custom hostname does not: a link preview of the domain shows the same card |
| no canonical tag | none is written; nothing changes |
| the typefaces (`/fonts/…`) | the domain's own origin, which the Worker serves on every host |
| the beacons (`/_/v`, `/_/c`, `/_/t`) | the domain's own origin, taken on every host and counted to the page's id with the rest |
| "Made with Scena" | `https://scena.example/?from=<handle>`, the landing page |
| "Report this page", "Privacy" | `https://scena.example/report/<handle>`, `/privacy`, which the public host sends on to the app |

Every one works there (`pnpm verify:edge`). No byte of a published page changes, and the runtime is
not touched: `pnpm parity` and `pnpm budget` are as they were.

## Decision 12: deleting the account, the export, the record

**The deletion** ([ADR 0017](0017-legal-and-privacy.md), Decision 12): its transaction holds every
row of the page 30 days (step 4), takes the domains' names out of their entries as it takes the
addresses, and forgets the page's keys, the domain's among them; then (step 4b) the hostnames still
at Cloudflare are deleted there, best effort, the nightly job finishing what fails. "Delete your
account" says it for a page with a domain connected (sheet AF). **The export** holds the page's
domains, the one connected and those it holds, as their rows keep them, without the page's id and
Cloudflare's (`page.domains[]`: `name`, `connected`, `liveSince`, `status`, `certificate`, `checked`,
`disconnects`, `heldUntil`). **The record** (`audit_log`, target the page): `domain.connect`
`{ domain }` (its owner), `domain.live` `{ domain }` (nobody), `domain.remove` `{ domain }` (its owner),
`domain.disconnect` `{ domain }` (nobody, the job); the two by nobody are in the export's activity as
a take-down is.

## Decision 13: configuration

Three variables, read with the other Cloudflare ones (`publishing/config.ts`, `readDomainsConfig`;
`publishing/env.ts`, `domainsSetUp`): `SCENA_CLOUDFLARE_ZONE_ID`, `SCENA_DOMAINS_API_TOKEN` (a token
of its own: SSL and Certificates: Edit on that zone alone) and `SCENA_DOMAINS_TARGET` (the record's
Target), at `SCENA_CLOUDFLARE_API_URL` as publishing's. Each fault said by its name, never a value;
the token is in a request's Authorization header (`domains/cloudflare.ts`) and nowhere else
(`test/boundary.test.ts`; `pnpm verify:web`, the server's log and everything a browser was sent).
**Not set:** domains are not set up, and no account page has the section, on Pro either; the server
says so once in its log when they are half set. /pro and "Your plan" still say Pro adds a domain:
domains ship with the Cloudflare account.

## Decision 14: how often

A connect is a request to Cloudflare and a hostname in the zone's quota (100 included). **A connect
takes a publish turn** (`takePublishTurn`, 10 in 10 minutes, shared with publishing, every request
that makes something at Cloudflare counting). An account has one domain connected at a time, and a
removal deletes its hostname, so **one account holds one hostname of the quota at most**, plus any
whose deletion is still the nightly job's. Reads are once in 5 seconds a row whatever asks, and a
live row's once an hour as the account page renders; a "Check now" sooner than that takes a publish
turn; the page asks for an hour at most. A held name costs a
row, not a hostname.

## What the founder was asked

Every word on screen and in the email is sheet AF's but these, each made from drawn words and the
app's own. The founder was shown them as below, with what is told and not asked, and answered
**"Approve"** on 16 December 2026, to "Approve item 22's undrawn words and states?". With it she took
the recommendation on the name's rule: **"links.yourname" stays accepted**, no list of top-level
domains downloaded (Decision 2): such a name says "Not found" after two days, and Cloudflare may
refuse it itself.

| Where | Words | Made from |
|---|---|---|
| The section, Cloudflare has blocked the name | the tally "Not allowed"; the problem "links.yourname.com cannot be shown with Scena. Remove it to connect another domain."; "Remove domain" alone | the sheet's problems and buttons |
| "Remove domain" pressed, and the database or KV not answering | "The domain could not be removed just now. Try again in a moment." | the field's last sentence |
| The record's note for a bare domain (yourname.com), which has no first part | the note's second sentence alone | the drawn note |
| Pro ended, the domain not live then | its own tally (Waiting for the record, Not found, …), the 14 days' problem and buttons, no link | the drawn states |
| The email, no page published | the paragraph's last sentence "Nothing in your studio changes." | the failed payment's email |
| The section on Pro for an account whose page has no address, or where domains are not set up | no section | — |
| Days | as the app writes them: "2 January 2027" in another year | `dayOf` |
| A name with a letter that is not ASCII | its punycode form, in the section, the record, the link and the email (Decision 2) | what DNS and Cloudflare hold |
| The export | `page.domains[]` with `name`, `connected`, `liveSince`, `status`, `certificate`, `checked`, `disconnects`, `heldUntil`; activity `domain.connect`, `domain.live`, `domain.remove`, `domain.disconnect`, each `{ domain }` | the record's own names |
| "Your data" | the sentence unchanged ("…your account and its plan, your page…"), the file holding the domains | told, not asked |

**Told, not asked:** the page asks Cloudflare every 30 seconds for an hour while it is open (a live
domain once an hour as the page renders); the 14 days count from when Pro ended, the day "Your plan"
names when the seven days ran out (from when this server hears it for an end Stripe tells of; from
then if that day would be gone already); the job disconnects up to a day late; a name with a last
label that is no top-level domain is taken (her choice, above).

## Where the sheet differs

- **A name it will not take:** the sheet's example, "links.yourname", passes the rule, by the
  founder's choice (Decision 2); the picture (`docs/design/app-account-domain-refused.png`) types
  "links.yourname,com", which the sheet's sentence answers.
- **Days in another year** carry their year, as the app writes every day: "Live until 2 January 2027"
  where the sheet, drawn with no year, has "2 January" (approved with the undrawn words).
- **At 375 px** the record's values break where the sheet's own rule (`overflow-wrap: anywhere`) lets
  them, at a width the sheet does not draw; "Copy" is the page's height on a touch screen, and 30 px
  where the pointer is fine, as drawn.
- **The address** in the pictures is the shots' accounts' (`scena.example/pia-studio`,
  `/pia-morandi`), not the sheet's `scena.example/pia`.

## What waits for the Cloudflare account

1. **Cloudflare for SaaS** on the public zone (`scena.example`), its plan, and the custom hostnames'
   quota (100 included, $0.10 a month each beyond).
2. **The fallback origin**: an originless proxied record (`AAAA 100::`), set as the fallback origin
   (Active).
3. **The CNAME target**: a proxied CNAME, `domains.scena.example` (or the name chosen), to the
   fallback origin; its name is `SCENA_DOMAINS_TARGET`.
4. **The Worker's route** `*/*` on the zone (ADR 0013's deploy list, 7), and a route for the target's
   name with the Worker assigned, for customers whose own zone is on Cloudflare (the pages' 522).
5. **The token**: SSL and Certificates: Edit, on that zone alone, as `SCENA_DOMAINS_API_TOKEN` on
   Vercel; the zone's id as `SCENA_CLOUDFLARE_ZONE_ID`. Never `NEXT_PUBLIC_`.

**To check against a real account**, each named because the pages did not say it: the create's
success code (200 or 201; both are taken); what a duplicate across Cloudflare's other customers
answers; the codes of a refused name (any other 400 or 422 is read as one); what `request.url` holds
in the Worker for a custom hostname (the Worker reads its hostname: the pages show the Host header);
the meaning of the statuses not explained (read as waiting, and logged); whether a pending hostname
is ever removed by Cloudflare, and how long `moved` lasts before `deleted`; the API's rate limits;
the O2O route; **a certificate being renewed** (the pages do not say what `ssl.status` reads
meanwhile: if not `active`, the section says "Almost ready" for a while, the dialog after Publish hands
over the Scena address, and going live again writes "Since" anew); **the list by `hostname`** (`GET
?hostname=`: whether it can match more than the exact name, which `find` takes alone from what it is
given, and whether it comes in pages, the first being all `find` reads); and the plan's "live with
TLS within 10 minutes of adding the CNAME". **The check to
run then:** connect a domain of the founder's own on a test account on Pro; add the CNAME; see
"Almost ready" and then "Live" within minutes, the page at `https://` the domain with its certificate,
a link preview of the domain showing the card; remove the CNAME and see "Not connected" by the next
night; remove the domain and see the hostname gone from the dashboard; end Pro on Stripe's test
clock and see the email, the 14 days and the disconnection.

## Costs and risks

- **A name left pointing at us.** Whoever connects a name whose CNAME still points at our target
  shows their page there. The 30 days' hold (and the question's "Delete the record at your DNS
  provider too") keep anyone else from it for a month after a removal, a disconnection or a
  deletion; after that, a record its owner never deleted lets another account on Pro connect it.
  Cloudflare's TXT pre-validation would not close this either (it proves control of DNS, which the
  left record is). What remains is the founder's to watch.
- **A hostname made and not written** (the transaction failed after Cloudflare made it): the next
  connect of the name adopts it; until then it uses one of the zone's custom hostnames (100
  included, $0.10 a month each beyond), reaching nothing (no pointer). It is not swept: deleting it
  on failure could delete one another connect has just adopted.
- **Cloudflare's API rate**: reads are bounded per row and "Check now" per publish turn, but many
  accounts' pages open at once each ask every 30 seconds for an hour.
- **Between Stripe's event and the 14 days' day**: an account found Free by an event whose after-work
  failed shows its domain as on Pro until the nightly job sets the day.
- **A name whose last label is no top-level domain** is taken and waits for ever, by the founder's
  choice on 16 December 2026 (Decision 2): no list of them is downloaded and kept current.
- **A domain's name in the database is personal data**: the Privacy page says it is kept and given to
  Cloudflare (ADR 0017's table).

## Checks

`pnpm test`: `apps/web/test/domains.test.ts` (the name's rule, each refusal and sentence, punycode,
Scena's own, linear time; the configuration; the states from Cloudflare's words, the unknown ones,
the plan and the clock; connecting on Pro alone, one a page, a held name, a duplicate, a refusal, the
quota, a timeout pressed again, no turn, KV failing; reading, live, gone, the window, Cloudflare down,
a live domain read once an hour as the page renders; "Check now" and a hostname made again; removing,
each step failing in turn and done again; the hold; the 14 days on a clock the test moves, from the
seven days' end the job finds a night later, and from now for a day already gone; the nightly job
within its share, its first step too; the emails to the letter), `packages/db/test/domains.test.ts`
(the database's rules), `apps/web/test/pipeline.test.ts` (`pointersOf` with a domain),
`account.test.ts` (the export, walked; the deletion's step), `webhook.test.ts` (what follows a write
for the domain, and when Pro ended), `takedown.test.ts` (the nightly route), `legal.test.ts`, `boundary.test.ts`,
`styles.test.ts`. `pnpm verify:web`: `tools/domain-checks.ts` (see its header), and the server's log.
`pnpm verify:edge`: a custom hostname's page and what it names. `pnpm shots`: the section's states.

## Considered and not taken

- **The TXT record** the plan named: two records for someone who has never opened a DNS page, for
  what the CNAME already proves; its pages say it serves a name that must not go dark.
- **The pointer written at activation**: the page would wait for someone to look, or for the night.
- **The domain in its own table alone, read wherever the pointers are**: every operation that tells
  the edge would read it again; on the page's row it is read with the row they lock.
- **Keeping the state** rather than the two words: the words are what Cloudflare said; the state
  depends on the clock and the plan too.
- **Refusing a name that is not ASCII**: an owner's real name refused; taken as punycode, it is shown
  so.
- **The moment of hearing** as the start of the 14 days, for every end (as this was first built):
  the seven days run out by the clock are found by the nightly job hours later, usually the next day,
  and "Your own domain" and the email then named another day than "Your plan" for the same end. A
  day already gone is the one case where the moment of hearing is still taken.
- **Disconnecting a domain not live at once when Pro ends**: the Terms promise 14 days.
- **A limit of its own for connects**: a table and a sentence more; publishing's turn is already
  "each request that makes something at Cloudflare".
