# 0016. Abuse controls: a page taken down by the nightly check or by the admin, the nightly job, and email

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare, Google or Resend.
- **Date:** 7 December 2026
- **Deciders:** Vittoria (founder), who approved the design on 7 December 2026 (sheets P to T,
  "Approve"), and decided the same day that a page the admin takes down is held until the admin
  allows it ("Hold until I allow it") and that the nightly job retries the render of a live page at
  its new address ("Leave the retry to the nightly job"); and, also on 7 December 2026, once it was
  built, approved the words the design does not draw (Decision 6: "Approve") and chose Vercel's Cron
  to run the job each night ("Vercel's Cron"), with Claude as the implementer
- **Scope:** [issue 28](https://github.com/ChronosSF/scena/issues/28), "Abuse controls from day
  one" (plan §6.6), in two pull requests. This one, item 11a: a page can be taken down and says
  why; the nightly job that takes down a page whose link has turned unsafe, and tells its owner by
  email, and retries the render of a page at its new address; email itself; what the owner sees in
  the studio (sheet S, and emails 1 and 2 of sheet T). The next, item 11b: the "Report this page"
  link on published pages (sheet P), the report page (sheet Q), the `reports` table, `/admin`'s two
  sections with their buttons (sheet R) and the email to the admin (email 3). The two things
  `/admin`'s buttons will do, taking a page down for one of four reasons and allowing it to be
  published again, are built and tested here, with no button.

## Context

Link-in-bio services attract phishing. Plan §6.6 asks for: a link check at publish and a nightly
recheck of every published address; a rate limit on publishes; "Report this page" and a one-click
admin action to unpublish; the handle rules; email verification before publish. Built already:

| What | Where |
|---|---|
| Every link a publish opens asked of Google's Web Risk, nothing published unchecked | [ADR 0014](0014-publish-pipeline.md), Decision 4 (`publishing/outside.ts`, `rules.ts`) |
| The publish rate limit, 10 in any 10 minutes per account | ADR 0014, Decision 8 (`packages/db`, `limits.ts`) |
| An email address shown to be the person's before a publish | [ADR 0011](0011-page-revisions.md), Decision 4; ADR 0014, Decision 1 |
| The handle rules: reserved words, a left address held 30 days, an unused one released after 90 | [ADR 0008](0008-handles.md) |

The issue's own test: "A URL that turns bad is unpublished within 24 hours."

No email service is connected to the app (sign-in's emails are Supabase's). The plan names Resend;
no Resend account or key exists, so it is built as Web Risk was: the production path up to the
wire, a local stand-in at the other end (`tools/outside.ts`).

## Decision 1: where a take-down is kept, and that it is no status of its own

On the page's row (migration `0013_take_down.sql`, by `pnpm db:generate`):

- **`pages.taken_down`, one JSON column**: `{ by: "check", at, links: [{ slot, name, url }] }` or
  `{ by: "admin", at, reason }`, null otherwise. One column because the record is written and
  cleared whole, by one statement, and its two kinds keep different things; typed columns would be
  four, three of them null for either kind, with a rule tying their nulls together. `at` is the
  database's clock (`now()`), as every other moment it keeps. The reasons are four keys
  (`phishing`, `impersonation`, `illegal`, `spam`, `TAKE_DOWN_REASONS`); their words are the web
  app's (`publishing/messages.ts`, `REASONS`).
- **`pages_taken_down_rule`**: the record is null, or the page points at no revision and the
  record says `check` or `admin`. So a publish that goes through has to clear the check's record,
  and nothing can point a held page at a revision.
- **The status stays `unpublished`**, as after the owner's own unpublish: the pointer goes, the
  revisions, the address and the draft stay. A status of its own would have to be learnt by the
  edge's pointers (`pointersOf`), the release of an address (a page once published is never
  released), the published rule, `Published` and every reader of the status in the studio; beside
  `unpublished`, only what says why needs to read it. The address shows "Nothing here yet", the
  Worker's page for an address with no live revision: nothing tells a visitor the page was taken
  down. A page the admin takes down that was never published stays `draft` (it never was anyone's
  page at its address), and its address is released as any unused one's is.
- **`pages.links_checked_at`**: when the nightly check last asked Web Risk about the page's links,
  null until it first does; with a partial index for the live pages in that order
  (`pages_links_checked_at`). Writing it is no change of the page: `updated_at`, which the release
  of an address and the question of which version to keep read, is left as it was.
- **`pages.closed_through`** (migration `0014_version_before_closed.sql`): the number of the page's
  newest revision when it was last taken down, which nothing clears (Decision 2). On the page,
  because a row of `page_revisions` is never changed (migration 0009).

## Decision 2: one operation takes a page down, for both kinds

`takePageDown` (`packages/db`, `revisions.ts`), one transaction under the page's lock like the
others there, which locks the page whoever it belongs to (`lockPage` with no owner): the pointer
goes, the record is written, one audit entry `page.take-down` (by nobody for the check, by the
admin's account for the admin; the meta says which, the revision that was live and the links or
the reason), and the edge told inside, after the writes (`TellEdge`, ADR 0014 Decision 3). Asked
for what is so already, it changes nothing and says so (`changed: false`), the edge told again;
the caller emails only when it changed something.

| | By the nightly check | By the admin |
|---|---|---|
| Given | the revision whose links it asked about, and the ones Web Risk listed | the admin's account and one of four reasons |
| Changes nothing when | another revision is live (its owner published in between: that publish asked about its links), or none | the page is held already |
| On a page not live | nothing | held all the same (its owner may have unpublished it a moment ago: the hold is what matters) |
| On a page the check took down | (nothing: not live) | held from now on, for the admin's reason |
| Its owner publishes again | as soon as the link is changed: every publish asks Web Risk | not until the admin allows it |

- **The hold.** `publishPage` refuses a held page under its lock with a reason of its own,
  `held`, before anything else it asks; the pipeline (`publishFor`) refuses it first, before the
  page's rules, the turn and Web Risk, and the answer carries what is published, so the tab hears
  the take-down. A take-down that commits while a publish is on its way refuses it in its
  transaction; one that commits after a publish takes that publish down.
- **Allowing again** (`allowPublishing`, the admin's): the record goes, with an entry
  `page.allow-publishing` by the admin. The page is then as after an unpublish; its owner publishes
  when they like. Nothing at the address changes, so the edge is not told.
- **A publish that goes through clears the check's record** (`writeRevision`), and the database's
  rule holds it to that.
- **A take-down ends "the version before" for everything published until then.** When it changes
  something, `takePageDown` sets `closed_through` to the number of the page's newest revision, and
  `workBefore`, the one place every reader of "the version before" goes through (what
  `Publication.before` offers, and both branches of `publishVersionBefore`), takes a work above it
  only. Otherwise the step back, which asks Web Risk nothing, would point the address at the revision
  just taken down, or at a work published before it, usually with the same links: three clicks would
  keep a listed link live until the next run, and the revision the admin took down would come back
  after one publish once allowed. So after a take-down and a publish, the More menu offers no version
  before (`before` is null), the operation says there is nothing earlier (`no-earlier`), and what is
  published after the take-down is walked as ever. Allowing again changes nothing of it.
- **What the database does not check**: that the account given as the admin's is the admin's. The
  caller (item 11b's action) asks first, as `/admin` does (`currentAccount().profile.isAdmin`), and
  the schema says no query here names `is_admin` outside the read of a profile.
- **The owner's other operations**: unpublish changes nothing (the page is not live), "the version
  before" is not offered and is refused as `moved` (nothing live), a change of address goes through
  (the record stays), and `followAddress` has nothing to do.

## Decision 3: every answer that says what is published says the take-down

`Publication.takenDown` (`publicationOf`), read from the page's row, and never while a revision is
live; the web app's `Published` carries it as `down` (`publishing/answer.ts`: by the check with
the links, or by the admin with the reason, and when). So the route, a save, the question of a tab
looked at again, a claim and each operation say it, as they say the rest of what is published
(ADR 0011, Decision 5), with no request of its own. The tab (`AccountAutosave.hear`) takes a
take-down as news though the status is the same (`samePublished` compares `down`), and Back and
Forward show what this document heard last and ask at once (ADR 0011, Decision 9).

## Decision 4: the nightly job

`GET /nightly` (`app/nightly/route.ts`), the decisions in `publishing/takedown.ts`, given the
queries, the world outside and a mailer as the pipeline's are.

- **Who may ask** (`publishing/job.ts`): Vercel's Cron, the founder's choice. A GET with
  `Authorization: Bearer <secret>`, and nothing else: the secret is the project's `CRON_SECRET`, the
  name Vercel fixes and sends by itself, read by `publishing/config.ts` alone, compared in constant
  time (`timingSafeEqual` over the two SHA-256 digests, so that neither the length nor where they
  differ shows). With no secret set, the wrong one, the bare secret with no "Bearer", or any other
  method, a POST with the right secret included, the proxy answers as at an address with nothing at
  it: it sends the request to one under `/nightly` that no route answers, and the app's own "Page not
  found" comes back, 404, under the policy, as `/admin` does for everyone but the admin (a route
  handler's own `notFound()` is a bare 404 with no page, which would say a route is there). The route
  asks again, first, whatever is in front of it. The secret is in no answer and no log.
- **The links, first.** The live pages due in the check's turn (`pagesToCheck`): never asked about,
  or last asked about more than 20 hours ago by the database's clock (`LINKS_CHECKED_EVERY_HOURS`),
  never asked about first of all, then the ones asked about longest ago. **A page's links are
  asked about once in 20 hours, however often the job runs**: under a day, so that a run each night
  finds every page due whatever minute it starts in, and a run each hour reaches each page within
  the day; a run that comes sooner (Vercel's Cron fires twice, or runs often) asks Web Risk nothing
  again and takes nothing down twice. For each page due, its live revision's links are asked of Web
  Risk through what a publish asks through (`addressesToCheck`, `outside.unsafe`), and the listed
  ones found by what a publish finds them with (`unsafeStops`). A listed link: `takePageDown` by the
  check, naming the revision that was asked about, through `told` (ADR 0014, Decision 3), and when
  it changed something, email 1 to the owner. Then the page is noted as checked. A page whose links
  cannot be asked about (Web Risk down, slow, refusing; or a scene this server does not have, whose
  links no one can list) is left as it is, not noted, and counted: **nothing is ever taken down
  unchecked**, and it is first in the next run's turn.
- **The addresses, second, with what the links leave.** Each live page whose live revision was
  rendered for another address (`pagesAstray`) is given to `followAddressFor` as it is (ADR 0015,
  "What item 8b adds"): a publish turn of its owner's when it renders, as after a claim; with none
  left, or a render that fails, it waits for the next night, the reason in the server's log. The
  order is kept: a phishing page down matters more than a page's address in its tags, and a render
  that keeps failing must not hold up the checks. Once the day's pages are asked about, a run has no
  page due and its time is the addresses'; `waiting` above 0 run after run means the schedule is too
  sparse for both.
- **Its time.** `maxDuration` 300 s, which Vercel allows on every plan with fluid compute (read on
  7 December 2026: "Configuring Maximum Duration for Vercel Functions"); the job starts a page's
  work only during its first 270 s (`NIGHTLY`), so that the longest one page can take (its lookups,
  4 s; a take-down's KV write and the mend of one that failed, 5 s each; the email, 5 s; or a render's
  drawing, two uploads and KV) ends inside the limit. One page at a time, which keeps one run's
  lookups far inside Web Risk's quota and Resend's rate limit.
- **Its answer**, and its line in the server's log: `checked`, `takenDown`, `unchecked`,
  `followed`, `waiting` (a page due that the run did not reach before its time was up, a take-down
  that failed, or an address not followed, each once). No page's address, link or email address. 503 where publishing
  is not set up (nothing can be checked), and 500, logged, when the run itself stops (the database).
- **Two runs at once** take nothing down twice and email nobody twice: the second take-down of a
  page finds the revision it checked no longer live and changes nothing. Two runs that start in the
  same moment may both ask Web Risk about the pages due then, which costs lookups and nothing else;
  a run that starts after another has noted its pages asks about none of them.
- **A failure for one page** (its owner's email cannot be sent, its take-down's KV write fails, its
  scene is one this server does not have) is logged, and the run goes on.

## Decision 5: email

`Mailer` beside `Outside` (`publishing/outside.ts`), one method, `send({ to, subject, text })`.
`mailerOf(config)` sends through Resend's API, read on 7 December 2026 (resend.com/docs: the API
reference's introduction, "Send Email" and "Errors"): `POST https://api.resend.com/emails`,
`Authorization: Bearer <key>`, a JSON body of `from`, `to` (one address, as an array),
`reply_to`, `subject` and `text`, no `html`; any 2xx is sent, anything else a failure said by its
status alone (Resend's errors are 4xx and 5xx; 429 is its rate limit, 10 requests a second for a
team by default). With `fetch`, `WAIT_MS.email` (5 s), no SDK and no new dependency.

- **Settings** (`publishing/config.ts`, `readEmailConfig`, read once by `publishing/env.ts`):
  `SCENA_RESEND_API_KEY`, `SCENA_EMAIL_FROM` (one line, "Scena <…>"), `SCENA_EMAIL_REPLY_TO` (an
  address: where replies go, the founder's), all three or none, and `SCENA_RESEND_URL`, the API's
  address, which the stand-in takes (https, or plain http on this machine alone).
- **With no key set, nothing is sent**: one line in the server's log says to whom and with what
  subject, and the caller carries on. Half of it set, or a sender on two lines, is not set up, and
  the log says what by name, once. A send that fails is logged, without the address or the page,
  and the caller carries on: a take-down never fails, and is never undone, because an email was not
  sent.
- **Plain text, on its lines**: the subject is kept on one line whatever it is given; in the body, a
  person's own words (a link's name, its address) have every control character, line breaks
  included, made a space (`oneLine`), so nothing they typed starts a line of its own.
- **The stand-in** (`tools/outside.ts`) checks the key, the JSON, one address, the subject on one
  line, the sender, where replies go and no HTML, and records each email it took (`mail`).

## Decision 6: the words

Sheet S's two strips and the row's hint, and sheet T's emails 1 and 2, to the letter, in
`publishing/messages.ts` beside the other messages (`DOWN`, `HINT.down`, `REASONS`, `EMAIL`). The
paragraph about Google's list in email 1 is `STOPPED.advisory`, the publish dialog's own sentence
(sheet N), followed by the attribution the email draws, one home for both. Dates are the studio's
(`dayOf`, which `dayAndTime` now uses too): the person's time zone, British English, with the year
when it is not this one. **With more than one listed link** the strip names them all in the one
sentence, in agreement with their number as `STOPPED` counts them ("Its links Shop and Blog open
somewhere Google lists as unsafe. Change or remove the links, then publish again."), and so does
email 1 ("because two of its links open addresses that Google lists as unsafe:", a line for each,
"Change or remove the links", "If you think the links are listed by mistake"). The design draws one
link; these plural forms, and the strip's sentence in the dialog for a tab that had not heard of a
hold (Decision 7), were put together from its words, and **the founder approved them as built on 7
December 2026** ("Approve").

## Decision 7: what the page's owner sees, through the studio's seams

- **The strip** is the studio's (`StudioProps.notice`) with two optional parts it lacked:
  `StudioNotice.tone` (`"warn"`: its icon in `--ui-warn`) and a notice with no `short` words, whose
  first sentence and the rest show at every width, wrapped onto as many lines as they take (sheet S
  draws them so), the strip 40 px high at the least. Such a strip tells what is placed under the bar
  and the strip (the Preview's frame, the toast) its height (`--ui-h-strip`, measured), so they start
  where it ends. No X, no control: it goes when the page is published again (the check's) or allowed
  again (the admin's), as the server's next answer says. It is shown on the account's page (as the
  row's hint is), never with the sign-in bar, before the unpublished-changes strip, which cannot be
  there at once (nothing is live).
- **Publish** keeps the face of a page not published; while the page is held it is off
  (`PublishButton`'s `off`: dimmed, `aria-disabled`, as the "Publishing…" face is, so the focus stays
  on it) and pressing it does nothing. A tab that had not heard sends the publish, and the server
  refuses it (`held`): "This page cannot be published yet" says the strip's own sentence, the answer
  brings the strip, and the button goes off.
- **The inspector's "Page address" row** says "Taken down on 7 December." where it would say "Not
  published." (or "Not published yet." for a page never published that the admin held).
- Nothing else changes: the work is kept, saved and exported; the address can be changed.

## What the deploy has to set up

1. **The job's secret**: `CRON_SECRET` in the Vercel project's production environment, a random
   value of 16 characters or more (Vercel's own advice) of letters and digits, which a header
   carries as it is.
2. **Vercel's Cron**: one entry in `vercel.json` in the Vercel project's root directory, which does
   not exist yet (the deploy's project settings are not decided, so this item adds none):
   `{ "crons": [{ "path": "/nightly", "schedule": "0 3 * * *" }] }`, once a night. Read in Vercel's
   documentation on 7 December 2026 ("Cron Jobs", "Managing Cron Jobs", "Usage and pricing"):
   - a run is a GET to the production deployment's URL with the entry's path, and Vercel sends
     `CRON_SECRET` with it by itself, as `Authorization: Bearer …`, with the user agent
     `vercel-cron/1.0`; the value sent is the one the production deployment was built with, so a
     changed secret takes a new deployment before it is used;
   - redirects are not followed, so the path must be the route's own (`/nightly`, no trailing
     slash); only production deployments are run;
   - a run that fails is not retried, and a run can be missed or come twice, or start while the one
     before is still going: the handler must do nothing twice, which the job does (Decision 4: the
     pages due, and each take-down's `changed`);
   - Hobby allows one run a day, at some minute of the hour chosen; Pro and Enterprise up to one a
     minute, at the minute chosen; the expressions are in UTC; the function's own duration limit
     applies (300 s here);
   - the pages call Cron Jobs a legacy feature, to be moved to "Schedules".
   Logs or alerts on anything but 200, and on `waiting` above 0. While `waiting` comes back above 0
   the pages outgrow one run: on Pro, a run every hour reaches every page within the day, and asks
   about each page's links no more often than once a night does (Decision 4).
3. **Resend**: an account; the sending domain verified (its DNS records); an API key with sending
   access alone, as `SCENA_RESEND_API_KEY`; `SCENA_EMAIL_FROM` (e.g. "Scena <hello@…>", on that
   domain); `SCENA_EMAIL_REPLY_TO`, the founder's address that replies go to.
4. Migrations 0013 and 0014 applied.

## What item 11b adds

The "Report this page" link at the foot of every published page (sheet P), the report page and its
three states (sheet Q), the `reports` table, `/admin`'s "Reports" and "Taken down" sections with
"Take down", "Dismiss" and "Allow publishing again" (sheet R), which call `takeDownFor` and
`allowPublishing`, and email 3 to the admin.

## Considered and not taken

- **A status of its own** (`taken-down`): more places to learn it (Decision 1).
- **A POST** for the job, as the brief asked: the founder chose Vercel's Cron, which sends nothing
  but a GET. A GET with the bearer token is Vercel's own convention, and anyone without the token
  (a browser, a crawler, a link preview) gets the app's "Page not found", so a GET is no door. The
  brief naming both a POST and Vercel's Cron as a candidate was the brief's mistake; the first build
  answered a POST, and this one answers the GET alone.
- **Several pages at once**: a run's pages one at a time stay inside Resend's rate limit and keep
  two take-downs' emails from crossing it; concurrency is the next step if one run is too slow.
- **Marking a page checked at publish**: a publish asks Web Risk too, but the column is the
  check's turn; a page published a moment before the run is checked again, at the cost of its
  lookups.

## Costs and risks

- **Google's list can be wrong.** The email says so, in Google's words, and asks for a reply;
  nothing else is built for it. A page taken down by mistake is back as soon as its owner publishes
  (a publish asks afresh), or once the link is off the list. **Its owner loses the step back** to
  the versions published before the take-down (Decision 2), a wrong listing's too: the work is in
  the studio, and only a publish of it brings it back.
- **The nightly lookups are per page's address per day, whatever the schedule**: a page's web
  addresses (eight at most) once in 20 hours is about 30 times that a month. The free allowance,
  100,000 lookups a month (ADR 0014, Decision 4), is about 3,300 a day: some 660 live pages of five
  addresses. Past it, $0.50 per 1,000: 10,000 such pages, 1.5 million lookups a month, cost about
  $700 a month. The founder should know this before there are many pages (Open questions).
- **A run's reach**: one page at a time, a few hundred milliseconds each against Google from a
  Vercel function (not measured; locally about 0.01 s a page), so some hundreds of pages a run. The
  links come first and the addresses get what they leave; the answer's `waiting` says when the
  scheduler must run more often for both.
- **The server's log names an email address** when no email service is set up, as the design's note
  asks; with one set up, no log line names it.
- **A held page that was never published** keeps no address against a claim after 90 days unused
  (ADR 0008): it never was anyone's page at its address. Reports are of published pages (item 11b),
  so the admin will hardly meet one.
- **Two runs that start in the same moment** each ask Web Risk about the pages due then.

## Checks

`pnpm test`: `packages/db/test/db.test.ts` (both kinds and what each leaves, the audit entry, the
edge told inside, asked twice, the check's of a revision no longer live, the admin's of a page not
live and of one the check took down, the hold in the transaction, a publish in flight on either
side of the admin's take-down, two take-downs at once, allowing again, and allowing again leaving
the check's take-down alone, a publish clearing the check's record, "the version before" closed by
either take-down and open again for what is published after it, the database's rule, what is
refused, the turn of the pages due and the pages astray, and `updated_at` untouched);
`packages/db/test/rules.test.ts`; `apps/web/test/takedown.test.ts` (the words of both strips, the
hint and both emails to the letter, and their plurals; email with a key, with none, failing, and its
settings; the secret, the proxy's rewrite and the route; the job's time, Web Risk failing, a scene
not here, the email only when something changed and failing, a take-down failing; and on Postgres
with the stand-ins: issue 28's test with no version before after the publish that mends it, Web
Risk failing, only the revision checked, a run straight after another asking nothing, two runs at
once, an email that fails, the addresses followed and waiting, and followed once the links are not
due, the admin's take-down and the hold in the pipeline and in the transaction);
`test/drafts.test.ts` (a take-down heard); `test/boundary.test.ts` (the settings read by the
configuration alone, `job.ts` kept from the browser). `pnpm verify:web` (`tools/takedown-checks.ts`):
the job's address for anyone else; issue 28's test end to end, with the address then showing
"Nothing here yet", the email, the strip and the hint in the tab open, in another tab, after Back
and Forward and a reload, at 1440 and 375 px; the owner changing the link and publishing, the strip
gone, and no "Publish the version before…" in the More menu; a page held by the admin's
operation, its email, its strip, Publish off and pressed for nothing, a tab that had not heard
refused by the server, after Back and Forward and a reload, then allowed and published.

## Open questions

- ~~The plural words and the dialog's sentence for a tab that had not heard of a hold.~~ Approved by
  the founder on 7 December 2026 (Decision 6).
- ~~Who runs the job each night.~~ Vercel's Cron, the founder's choice of 7 December 2026 (Decision
  4; What the deploy has to set up, 2).
- The cost of the lookups past Google's free allowance (Costs and risks): told to the founder, not
  asked.
- Whether an account whose page the admin takes down more than once should be suspended (out of
  scope here).
