# 0016. Abuse controls: a page taken down by the nightly check or by the admin, the nightly job, email, and reports of a page

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare, Google or Resend.
- **Date:** 7 December 2026
- **Deciders:** Vittoria (founder), who approved the design on 7 December 2026 (sheets P to T,
  "Approve"), and decided the same day that a page the admin takes down is held until the admin
  allows it ("Hold until I allow it") and that the nightly job retries the render of a live page at
  its new address ("Leave the retry to the nightly job"); and, also on 7 December 2026, once it was
  built, approved the words the design does not draw (Decision 6: "Approve") and chose Vercel's Cron
  to run the job each night ("Vercel's Cron"); and, for item 11b, approved its words the design does
  not draw (Decision 15: "Approve") and chose to keep a report past the day's emails ("Keep it, no
  email", Decision 11); and, on 8 December 2026, with item 12a, chose to leave the reporter's address
  out of email 3 ("Leave it out of the email", Decision 14); and, on 26 December 2026, approved sheet
  AM (issue 116: "What issue 116 adds"); with Claude as the implementer
- **Scope:** [issue 28](https://github.com/ChronosSF/scena/issues/28), "Abuse controls from day
  one" (plan §6.6), in two pull requests. The first, item 11a (Decisions 1 to 7): a page can be
  taken down and says why; the nightly job that takes down a page whose link has turned unsafe, and
  tells its owner by email, and retries the render of a page at its new address; email itself; what
  the owner sees in the studio (sheet S, and emails 1 and 2 of sheet T); and the two things
  `/admin`'s buttons do, taking a page down for one of four reasons and allowing it to be published
  again, with no button. The second, item 11b (Decisions 8 to 15): the "Report this page" link on
  published pages (sheet P), the report page (sheet Q), the `reports` table and its limits,
  `/admin`'s two sections with their buttons (sheet R) and the email to the admin (email 3).

## Context

Link-in-bio services attract phishing. Plan §6.6 asks for: a link check at publish and a nightly
recheck of every published address; a rate limit on publishes; "Report this page" and a one-click
admin action to unpublish; the handle rules; email verification before publish. Built already:

| What | Where |
|---|---|
| Every link a publish opens asked of Google's Web Risk, nothing published unchecked | [ADR 0014](0014-publish-pipeline.md), Decision 4 (`publishing/outside.ts`, `rules.ts`) |
| The publish rate limit, 10 in any 10 minutes per account | ADR 0014, Decision 8 (`packages/db`, `limits.ts`) |
| An email address shown to be the person's before a publish | [ADR 0011](0011-page-revisions.md), Decision 4; ADR 0014, Decision 1 |
| The handle rules: reserved words, a left address held 30 days, an unused one released after 90; since issue 115, 5 changes of address in any 30 days and 60 checks of one in any 10 minutes per account | [ADR 0008](0008-handles.md) |
| "Report this page" and a one-click admin action (item 11b) | Decisions 8 to 15 below |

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
| Changes nothing when | another revision is live (its owner published in between: that publish asked about its links), or none; *since issue 121*, not when it is the same work rendered again since, whose links are the same | the page is held already |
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
  caller, `/admin`'s action (Decision 13), asks first, as `/admin` does
  (`currentAccount().profile.isAdmin`), and the schema says no query here names `is_admin` outside
  the read of a profile.
- *Since item 11b*: **the admin's take-down closes the page's open reports** in its transaction
  (Decision 12); the check's leaves them.
- *Since issue 117*, while KV cannot be read a page taken down may still be sent to someone who asks for twelve
  minutes, and not two; the last moment a browser shows it is as it was ([ADR 0013](0013-edge-worker.md),
  "What issue 117 adds").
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
  method, a POST with the right secret included, it is answered as an address with nothing at it is:
  the app's own "Page not found" comes back, 404, under the policy, as at `/admin` for everyone but the
  admin (a route handler's own `notFound()` is a bare 404 with no page, which would say a route is
  there). Since issue 116 that is the missing page's response, whole ("What issue 116 adds"). The route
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
- *Item 12b:* **the deletions, third**, with the time the links leave (since item 17, at least the
  run's last 120 s of starts: Its time, below): each account marked deleted whose
  sign-in or row a request could not remove is removed now, and the rows of deleted accounts'
  addresses whose hold is over go ([ADR 0017](0017-legal-and-privacy.md), Decision 12). Its
  numbers join the answer and the log line as `deletions: { finished, waiting, holdsEnded }`. It
  needs neither publishing nor the links, so it runs whatever came of them: on a server with no
  publishing (the route still answers 503, after it) and after a links' part that stopped (logged;
  500, after it); a deletions' part that stops is logged too, the links' numbers said, and 500.
- *Item 17:* **the counts, last**, with the time left and whatever came of the others: each day's
  counts of the pages, read from Analytics Engine's SQL API into `page_stats_daily`, every day due
  ([ADR 0018](0018-nightly-rollup.md)). Its numbers join the answer and the log line as `counts: {
  days, waiting }`. On a server that does not count (no token) the others run, the log says so, and
  the route answers 503; a counts' part that stops is logged, and 500. The same route with
  `?day=YYYY-MM-DD` and the same secret counts that day alone (ADR 0018, Decision 7).
- *Issue 121:* **the live pages rendered again, after everything else** (the emails and the question
  included): each one this server would render otherwise than it is, 300 a run at most, and the files those
  rendered before replaced removed (`publishing/again.ts`; [ADR 0014](0014-publish-pipeline.md), "What issue
  121 adds"). Its numbers are the answer's `renders`; when it stops, 500, after the others. The same route
  with `?render` and the same secret does that alone, for a change that cannot wait for the night.
- **Its time.** `maxDuration` 300 s, which Vercel allows on every plan with fluid compute (read on
  7 December 2026: "Configuring Maximum Duration for Vercel Functions"); the job starts a piece of
  work only during its first 270 s (`NIGHTLY.startMs`), so that the longest one piece can take (a
  page's lookups, 4 s; a take-down's KV write and the mend of one that failed, 5 s each; the email,
  5 s; or a render's drawing, two uploads and KV; a day's batch of counts) ends inside the limit. One
  page at a time, which keeps one run's lookups far inside Web Risk's quota and Resend's rate limit.
  *Since item 17* **the links and the addresses start pages only during the first 150 s**
  (`NIGHTLY.linksMs`), on the route's clock, which `nightly()` is handed as the other parts are: every
  live page is due each night, so once there are more than a run reaches, the links' part would use
  the whole run and leave the deletions (since item 12b) and the counts (item 17) no time, night after
  night. 120 s of starts are kept for those two ([ADR 0018](0018-nightly-rollup.md), Decision 1, says
  why that much). The links reach fewer pages a night at scale for it; the pages not reached are first
  in the next run's turn, and `waiting` says when the schedule is too sparse. *Since item 21* Pro's
  ends that the clock brings go first, within that same share: recorded, a page's "Made with Scena"
  given back where its account is no longer on Pro, and old event ids removed (`billing/nightly.ts`;
  [ADR 0022](0022-webhooks.md), Decision 12), a few pages a night; its numbers are the answer's
  `plans`.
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

## Decision 8: "Report this page", written at publish, to the public host, which sends it on

Sheet P: at the foot of a published page, beside the badge, in the foot's own style, so every
palette and typeface carries it; a page with no badge (a paid plan, later) has the link alone.

- **Written at publish, as the badge is.** The renderer writes it (`renderParts`, the foot) when it
  is given the link preview image's address (`card`), which a publish's render alone is given
  (`publishing/decide.ts`, `upload`: a publish, and the page rendered again at its address after a
  change of address, ADR 0015, which therefore has it for its new address). The studio's Preview,
  the demo, the scene picker's cards and an export are not given it, and are byte for byte as
  before: compared against the renderer at the commit below, 1,226 renders of every typeface, the
  options every other render uses, the badge on and off and eight handles, and the frames demo, all
  the same; 204 publishes differ by their foot line alone, and only where the handle is one
  (`tools/out/item-11b-evidence/compare.ts`). The weight budget holds (the test of 60 KB
  compressed, now for a publish too); the scene lint is the scene's and is not touched.
  `asPublished` is not changed: the link is no choice of a plan's, and in the document it would be
  one more thing every comparison of the work had to leave out.
- **Where it leads**: `https://` + `ADDRESS_PREFIX` + `report/` + the handle, on the public host,
  as the badge's leads to its "/"; the Worker sends `/report/{handle}` on to the app's
  `/report/{handle}` with a 302 kept five minutes ([ADR 0013](0013-edge-worker.md), Decision 2),
  built from the handle it checked, asking KV nothing; anything else under `/report/` is "No page
  here". `report` is a reserved handle (ADR 0008), so no page is at that address. *Not the app's
  own address*, as the sheet's source had it: a page is rendered once and kept for good, and would
  name the app's origin for ever; the public host stays the one host a page names, and the app may
  move (`APP_ORIGIN`). The handle is written only when it passes `isHandle`, and the renderer then
  needs no escaping for it; anything else writes no link. The link has `rel="nofollow"`, so that
  search engines do not walk every page's report page.
- **Pages published before this item have no link** until they are published again: a rendered
  page is never changed, and nothing republishes them.

## Decision 9: the report page

`/report/{handle}` on the web app (`app/report/[handle]`), one of the app's pages in the shell
(sheet Q), open to anyone, no sign-in, out of search indexes (`noindex`).

- **Only for an address with a page live at it**: the handle passes `isHandle` and a page is live
  there (`getPageByHandle`, which finds the page at its own address, never one that left it).
  Anything else (no such address, a handle that is not one, a page not published or taken down, an
  address a page has left and holds) is the app's "Page not found", 404.
- **The form** is the sign-in form's manner (`ReportForm.tsx`): `useActionState` on a server action
  (`publishing/actions.ts`, `reportPage`), which works without JavaScript as a form that posts; the
  answer comes back with what was sent, which the form shows again, the choice included: with
  JavaScript, React puts a form back as it was first drawn after its action answers, and a choice
  takes its default only when it is first drawn, so the choice is keyed by the reason sent and drawn
  again with it. A problem is said under its field and in the live region, the field marked invalid
  and pointing at it, the focus moved there: no reason chosen as a warning, as sheet Q draws it
  ("something left to choose"); an address that is not one, or words past the limit, as sign-in says
  its problems, an error. The theme's choice (four reasons, none chosen at first), text area (1,000
  characters, the counter, which counts with JavaScript) and field. "Sending…" while it goes.
- **The server checks everything again** (`publishing/reports.ts`, `reportFor`): the handle, the
  reason one of the four (the keys of their words), the words 1,000 characters at most (line breaks
  counted as one, as the field counts them; the ends trimmed), the email address by the rule
  sign-in uses (`auth/sign-in-state.ts`, `isEmail`, moved there from sign-in's action so that both
  share it), and, in the database's transaction, the page still live.
- **A page that stops being live between the form and its sending** is told as gone: "Page not
  found", the words the app has; a page taken down has nothing to report, and the visitor is not
  thanked for a report nobody will read. Past a page's open reports (Decision 11) the visitor is
  thanked, since a flood must learn nothing.
- **Nothing is kept of the visitor but what they typed**: no address of their computer, no browser,
  no id. The app sets no cookie for a visitor without a session (ADR 0006), and the report page and
  its action set none (`pnpm verify:web` reads the browser's cookies after a report: none). The
  server's log names no reporter's address and none of their words.
- **What they typed is shown as text, never as markup**: React writes it into /admin, and email 3
  is plain text; nothing they typed decides where a link or a redirect goes ("Back to …" is the
  page's address from the handle the server found live).

## Decision 10: the reports table

Migration `0015_reports.sql`, by `pnpm db:generate`: `reports` (`id`, a counter; `page_id`, gone
with its page; `reason`, one of four, `report_reason`; `text`, "" for none; `email`, or null;
`reported_at`; `closed_at` and `closed_as`, `taken-down` or `dismissed`), row-level security on
and no policy, as every table; an index of each page's open reports and one of when.

- **The reporter's address only while the report is open.** Closing a report takes it out of the
  row; the reason and the words stay, for what the admin did to be read later.
  `reports_closed_rule` holds it: a closed report says when and how together, and has no address.
  `reports_text_rule` and `reports_email_rule` hold the lengths.
- **One at a time**: a report is kept under one advisory lock (`fileReport`), so that two cannot
  both take a limit's last place, and so that a higher id came later (Decision 12).
- **No audit entry** for a report: a visitor is nobody's account.
- **What it holds is bounded where it is shown**: at most five open reports a live page (Decision
  11). Closed reports stay, with no address, for what the admin did to be read later.

## Decision 11: the limits against a flood

`REPORT_LIMIT` (`packages/db`, `limits.ts`, beside `PUBLISH_LIMIT`): **5 open reports a page are
kept, and 20 reports in any 24 hours are emailed**. Past a page's five, a report is not kept; past
the day's twenty, it is kept, open and listed on /admin, and only email 3 is left out (the founder's
choice, 7 December 2026: "Every report is kept, up to five open per page, and shows on the admin
page. Only the first twenty a day are emailed to you. A flood can fill the admin list, but no real
report is lost.", "Keep it, no email"). Either way the visitor is thanked all the same, with a line
in the server's log that names nothing.

- **Five open a page.** /admin shows a page's latest report and how many are open; five already say
  that many people see something wrong, and the admin acts on the page, not on each report. So the
  open reports are five a live page at most; a flood across many pages shows as many rows on /admin.
- **Twenty emails a day**, counted over every report kept in the 24 hours before (by the database's
  clock), closed or not, emailed or not: a report is emailed when fewer than twenty were kept before
  it, so no column says which were (`fileReport` answers `email`, and `reportFor` sends or not).
  Email 3 goes through the same Resend account that tells an owner their page was taken down (emails
  1 and 2), which reports must never crowd out. Resend's plans, read on 7 December 2026 (its "Account
  quotas and limits" and its pricing page): the free plan sends 100 emails a day and 3,000 a month,
  the day counted from midnight UTC; the paid plans (Pro, from $20 a month for 50,000) have no daily
  limit, only a monthly quota; past a quota the API answers 429 and keeps nothing to send later;
  every account starts at 10 requests a second. So reports take at most 20 of the free plan's 100 a
  day (any 24 hours holds at most 20, Resend's day included) and 600 of its 3,000 a month, a fifth
  of each, and a sliver of a paid plan's month.
- **The price**: with nothing kept of a visitor there is nothing to limit a visitor by. A flood fills
  /admin's "Reports" (a row for each page flooded, five reports open on each at most) and uses the
  day's emails, so a real report after it is listed and not emailed; none is lost. A CAPTCHA, or a
  limit by address, would take something of the visitor; both are out of scope (Considered and not
  taken).

## Decision 12: closing reports

- **"Take down"** closes every open report of the page as taken down, in `takePageDown`'s own
  transaction, under the page's lock (`closeReports`): so there is no moment when the page is held
  and its reports open, and a report on its way waits for the lock and then finds no live page
  (Decision 9). Pressed twice, or in two tabs, the second take-down changes nothing, closes nothing
  and emails nobody (`changed`).
- **The nightly check's take-down leaves them open, for the admin.** The check is about one link,
  and its owner can publish again at once; a report may be about something else (that the page
  pretends to be someone, or shows something illegal), which a new link does not mend. The page
  stays in "Reports", its address no link while it is not live, and in "Taken down" by the nightly
  check; the admin takes it down (held from then on) or dismisses its reports.
- **"Dismiss"** (`dismissReports`) closes the open reports the admin saw, up to the latest of them
  (`through`, the row's latest report's id: ids rise in the order reports were kept, under the
  lock), as dismissed, and changes nothing else; a report that came after the admin looked stays
  open, so that nobody's report is dismissed unread. One audit entry, `page.dismiss-reports`, by
  the admin, with how many. Asked again, nothing is open to close: no change and no entry.
- **"Allow publishing again"** is `allowPublishing` as it is (Decision 2); it closes nothing (the
  take-down did).

## Decision 13: /admin's two sections and their buttons

Sheet R, above Activation, on the page as it is (`app/admin/page.tsx`, `admin.module.css`, the
theme's classes): "Reports" (`openReports`: each page with open reports, the most recently reported
first, with how many and the latest) and "Taken down" (`pagesTakenDown`, the latest first). Each
section that cannot be read says so in its place, as Activation does; the others still show.

- **The buttons are forms** (`CaseActions.tsx`) on one server action (`actAsAdmin`, the button's
  `intent` saying which), which asks first that who pressed is the admin
  (`currentAccount().profile.isAdmin`, as the page does), before anything sent is read, and answers
  anyone else with "Page not found", as `/admin` does (`notFound()`). Then "Take down" is
  `takeDownFor` (which emails the owner, email 2), "Dismiss" `dismissReports`, "Allow publishing
  again" `allowPublishing`. Done, `/admin` is read again (`refresh()`), with JavaScript or without.
  One press, no confirmation (the sheet's note).
- **"Take down" with no reason chosen** is answered under the choice ("Choose why the page is taken
  down."), and nothing is asked of the database. Before a reason is chosen, the button is dimmed as
  a button that is off is (the sheet), by the page's CSS alone (`:has()`), so it is the same without
  JavaScript; it can still be pressed, and is then answered.
- **A report of phishing** has "Phishing or a scam" chosen already (the latest report's reason);
  the other three have no reason of their own among the take-down's four.
- **After any answer the choice shows the reason that was sent**, "Why it is taken down" included:
  the answer carries it (`AdminState.reason`), and the choice is keyed by it, as the report page's
  is (Decision 9). Otherwise, with JavaScript, a row of phishing set to another reason or to none
  would be back at "Phishing or a scam" after a failed press, and the next press would take the page
  down for a reason the admin did not choose, which email 2 would tell its owner.
- **Its moments** are written by what writes dates (`dayAndTime`, and `dayOf` past yesterday) on
  the server, in the server's time zone (Vercel's functions run in UTC); and how long ago, by the
  minute, the hour, "yesterday" and the day. *Since issue 116* a clock time is in UTC, and says so.
- **What a stranger wrote** is shown as React writes text: it can say anything, and be up to 1,000
  characters with no space, so the row's words wrap anywhere.

## Decision 14: email 3

To the founder, when a report is kept (`reportFor`): sheet T's email 3, through the `Mailer` as it
is, its words beside the others (`publishing/messages.ts`, `EMAIL.reported`).

- **To whom**: `SCENA_EMAIL_REPLY_TO`, the founder's own address, where replies to the owners'
  emails go already (`publishing/env.ts`, `founder`). No setting of its own: one address of the
  founder's to set, and a second for one person would only be another to keep in step. With no
  email set up, nothing is sent and the server's log says it, with the subject (the page's address
  and the reason's words; nothing of the reporter's).
- **A stranger's words**: what they typed is on its own line (`oneLine`), and the subject names
  only the page's address and the reason's own words in lower case.
- *Since item 12a*: **the reporter's address is not in it.** Sheet T drew a "From:" line with it;
  the Privacy page says "We remove your email address once the report is settled", which the
  database holds (`reports_closed_rule`), and an email would keep the address in the founder's
  mailbox, and in Resend's record of what it sent, after that. Asked, **the founder chose on 8
  December 2026 to leave it out of the email** ("Leave it out of the email";
  [ADR 0017](0017-legal-and-privacy.md)): `EMAIL.reported` takes no address, and /admin's row still
  shows "From …" while the report is open. The reporter's words stay in the email.
- **The count** is the page's open reports, this one included, as /admin's row counts them: "for
  the third time" since the last were closed. The first says no count ("…was reported."), since
  "for the first time" would be untrue of a page whose earlier reports were dismissed. A line with
  nothing to say (no words) is left out.
- **A report is kept whether or not its email goes**: a send that fails is logged ("report: the
  admin was not emailed: Resend answered 500"), without the reporter's address or words; past the
  day's twenty (Decision 11) none is sent, and the log says so, naming nothing.

## Decision 15: the words the sheets do not draw

Put together from the drawn words and the app's own, in `publishing/messages.ts` (`REPORT`,
`ADMIN`, `EMAIL.reported`), and **approved by the founder as built on 7 December 2026**
("Approve"):

| Where | Words | Made from |
|---|---|---|
| Report page, sending | "Sending…" | the sign-in form's |
| Report page, words past the limit (only a request the page did not make) | "1043 characters, the limit is 1000." | the scene validators' sentence |
| Report page, an address that is not one | "Enter an email address, such as name@example.com." | sign-in's |
| Report page, the database not answering | "That could not be done just now, so nothing was sent. Try again in a moment." | the studio's, "sent" for "changed" |
| /admin, how long ago | "under a minute ago", "1 minute ago", "5 minutes ago", "1 hour ago", "2 hours ago", "yesterday", "on 3 December" ("on 30 December 2025" in another year) | the sheet's "2 hours ago" and "yesterday"; "under a minute" is Activation's; the day is `dayOf`'s |
| /admin, a page reported once | "1 report, under a minute ago" | the sheet's "1 report, yesterday" |
| /admin, a tally of one | "1 page" | the sheet's "2 pages" |
| /admin, more than one listed link | "Two links are on Google's list of unsafe sites. Shop: bad.example/login. Blog: worse.example. Its owner can change the links and publish again." | the sheet's sentence, counted as the strip's plurals (Decision 6) |
| /admin, nothing reported / nothing taken down | "No page is reported." / "No page is taken down." | the sheet's note |
| /admin, Take down with no reason | "Choose why the page is taken down." | the report page's "Choose what is wrong with the page." and the choice's "Why it is taken down" |
| /admin, a button that could not do it | "That could not be done just now, so nothing was changed. Try again in a moment." | the studio's, as it is |
| /admin, a section that could not be read | "The reports could not be read just now. Reload the page to try again." / "The pages taken down could not be read just now. …" | Activation's |
| Email 3, the first report; the second, fourth and fifth | "scena.example/pia was reported." / "…, for the second time." | the sheet's "for the third time" |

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
   domain); `SCENA_EMAIL_REPLY_TO`, the founder's address that replies go to, and reports (email 3).
   On the free plan, 100 emails a day: if Supabase Auth's sign-in emails go through the same
   account (ADR 0006, "For a Supabase account", 5), they share it too (Costs and risks). Since item
   25, open and click tracking left off on the sending domain (Resend's default), and the reminders'
   `List-Unsubscribe` headers to be seen signed by its DKIM ([ADR 0026](0026-onboarding-emails.md),
   What the deploy has to set up).
4. Migrations 0013, 0014 and 0015 applied (and, for item 17, 0017; with its token,
   `SCENA_ANALYTICS_API_TOKEN`: [ADR 0018](0018-nightly-rollup.md), What the deploy has to set up).
5. The Worker deployed with item 11b's `/report/{handle}` (ADR 0013), before the first page that
   carries the link is published.

## What item 11b added

The "Report this page" link at the foot of every page published from now on (sheet P, Decision 8),
sent on by the Worker to the report page, with its three states (sheet Q, Decision 9); the
`reports` table and its limits (Decisions 10 and 11); `/admin`'s "Reports" and "Taken down" sections
with "Take down", "Dismiss" and "Allow publishing again" (sheet R, Decision 13), which call
`takeDownFor`, `dismissReports` and `allowPublishing`, the take-down closing the page's reports in
its transaction (Decision 12); and email 3 to the founder (Decision 14). `tools/takedown-checks.ts`
presses /admin's buttons where it called the operations itself.

## What issue 116 adds: /admin's lists cut, its clock times in UTC, and a 404 that is the missing page's own

[Issue 116](https://github.com/ChronosSF/scena/issues/116), 27 December 2026, briefed and reviewed by
the founder's coordinator, with Claude as the implementer. **Approved by Vittoria (founder) on 26
December 2026**: sheet AM, its rules and its words, which are the only new ones: "Showing the latest 20
of 213.", "Show 20 more" (the last press says how many are left: "Show 13 more") and "UTC".

### The two lists

Each shows its latest 20. While it holds more, a line under it says how many are shown of how many, with
the control that brings the next 20 under them; with all of them shown the line goes. The heading's count
is the whole list's. One component draws both (`Cases`, `app/admin/page.tsx`), with the shell's classes
and the theme's button, and no style of its own.

- **How many are shown is in the address**, each list by itself: `/admin?days=30&reports=40&down=60`
  (`app/admin/lists.ts`). The control is a link to the address with 20 more, and Activation's ranges are
  links that keep both numbers, so all of it works without JavaScript. With it, the page stays where it
  is and the address takes the place of the one before in the browser's history: a reload, or Back from
  another page, shows the same rows, and Back never takes rows away.
- **A number that is not one of these** (20, 40, 60 and so on to 1,000) is answered as the nearest that
  is: 20 for one below it or for no number. **1,000 is the most shown at once**, forty-nine presses, so
  that an address typed by hand cannot ask for a page too long to draw. A list longer than that, shown
  that far, keeps its line and has no control. The sheet does not draw this; no one gets there by pressing.
- **The database is asked for what is shown and the count, in one question a list** (`openReports` and
  `pagesTakenDown` take a limit; `packages/db`, `latest.ts`): the rows and the count are of one moment,
  so the line and the heading cannot disagree. `openReports` read every open report there was and kept
  one a page in the app; the database does that now.

### Clock times

"24 December, 03:02 UTC, by the nightly check": the day, the year and the time are UTC's wherever the
server is (`dayAndTime` with a time zone, as the emails' `dayOf` and `timeOf` had). It is the one clock
time on /admin. How long ago a report came ("3 hours ago", "yesterday", "on 3 December") says no zone.

### The 404

**/admin answers anyone but the admin with the response an address with nothing at it has, whole**: the
same status, the same headers in the same order, the same bytes. Before, the page called `notFound()`,
for which Next.js 16 sends its error shell and has the browser draw the page.

- **The proxy asks who it is**, at /admin alone (`proxy.ts`): `whoIsAsking`, loaded when that address is
  asked for, so no other request has the database in front of it. Someone who is not the admin, or a
  database or a Supabase Auth that cannot say, is not let in. The page asks again itself, first, whatever
  is in front of it, and so does the buttons' action: an opening of /admin costs one more question of
  Supabase Auth and one more read of a row.
- **It says so by a header on the request, and Next.js's own rewrites do the rest** (`nothing-here.ts`,
  read by `next.config.ts`): a request with the header goes to an address no route answers, before the
  routes are looked at. The header is the proxy's word alone: one that a request arrives with is taken
  off before the proxy decides, and the rewrite looks for it at `/admin` and `/nightly` only, so sending
  it changes no answer.
- **Every address no route answers is rewritten to that same address.** Next.js tells a request for a
  page's data alone (`RSC: 1`) where it was rewritten to, in a header; without this, that header would
  be on /admin's answer and on no missing page's.
- **The nightly job's address goes the same way** (Decision 4). The proxy had sent others on from there
  by a rewrite of its own, which Next.js names in the response: `x-middleware-rewrite:
  /nightly/nothing-here`, on every answer. One way of hiding an address, and that header is gone.
- **`/favicon.ico` is the app's icon** (asked for by the founder on 27 December 2026), by a third rewrite, tried
  before the one to where nothing is: `/icon.svg`'s own route answers, so there is one drawing, with its type
  (`image/svg+xml`) and its caching (asked about each time). It is for who asks without a page's `<link>`,
  which still names `icon.svg`: a client that reads no page, and Chrome on a page whose head is empty as its
  load ends. The proxy is not in front of it, as it is not of `/icon.svg`: whoever asks, and with whatever
  header, the answer is the same. The proxy does run at an address that only begins as a file's does
  (`/icon.svgx`, `/_next/staticx`), whose "Page not found" so carries the page policy, as it did not before.
  On a page with no icon link, Chrome 159 and Firefox 162 ask for `/favicon.ico` and take the SVG for the
  page's icon (tried, headless). Safari was not tried: it asks too (ADR 0013, "What issue 117 adds"), and says
  it takes an SVG for an icon from version 26 on (WebKit's notes on Safari 26.0).

What differs between two responses, whatever is at the two addresses, and so is left out when they are
compared:

| | Why |
|---|---|
| The policy's nonce, in the header and on each script | Made for the request (`csp.ts`) |
| The address itself, in the page's data | Next.js writes the address asked for into it |
| `Date` | When it was sent |
| An id in an answer of a page's data alone | Next.js makes one for each such answer |

**A button pressed by someone who is not the admin any more** (the flag taken off, or signed out, since
the page was opened) is a press at an address that knows no action. Next.js's client throws, and
`app/admin/error.tsx` loads the page again, which is "Page not found", as before. Without JavaScript the
answer is Next.js's own line of plain text, "Server Action unavailable.", as at any missing address.
A tab open since before a deploy that changed the action does the same: /admin is loaded again, and the
button is there to press again.

**What still tells, and is left:**

- **Time.** For someone signed in, /admin's 404 comes after a question to Supabase Auth and one to the
  database, and a missing page's does not. For anyone signed out neither is asked.
- **`/sign-in?next=/admin`** keeps `/admin` as the way back, where an address that is not on its list
  becomes `/studio` ([ADR 0006](0006-sign-in.md)): the form's hidden field says that the list has it, and
  to someone signed in the page's button says "Go to admin".

**To check once deployed**, since nothing here has run on Vercel: that its routing applies the rewrites to
a header the proxy sets, as `next start` does and Next.js's order of routes says ("proxy", then
`beforeFiles`). Ask for `/admin` and for `/nadmi`, signed out, and compare. If it does not, both addresses
are still closed, by the page's own question and the job's, and can be told apart as before.

### Considered and not taken

- **A rewrite by the proxy to a missing address**, as the job's was: named in the response.
- **One route for /admin and every missing address** (`app/[...path]`), which would answer both alike by
  calling `notFound()`: every missing address would get the error shell, drawn by script, for the sake of one.
- **The proxy answering with the missing page's response, asked of the app itself**: a request of the
  server's to itself, and headers and an address to put right by hand.
- **Pages of twenty with numbers** ("2 of 11"): the sheet has the next come under those shown.

### Checks

`pnpm test`: `packages/db/test/db.test.ts` (each list cut, a page a row however many its reports, the
count of the whole, asked for more than there are, one question each with its limit, a list of none);
`apps/web/test/admin.test.ts` (the proxy's word at /admin for each who asks and each method, at the
job's address, and at no other, where no one is asked who they are; its header taken off a request that
arrives with it; the two rewrites lead to one address no route answers, and `/favicon.ico`'s to the icon; the
address's numbers, and the address made from them); `apps/web/test/report.test.ts` (the new words; UTC on a
server a day ahead of it). `pnpm verify:web` (`tools/admin-list-checks.ts`, in the group "takedown", where
/admin's lists are): the responses compared whole, twelve ways of asking for each of three who are not the
admin, and the job's address the same ways; the proxy's header sent with a request, changing nothing;
`/favicon.ico` answered as `/icon.svg` is (`tools/takedown-checks.ts`); twenty in
each list and no line; 48 and 53, the line at 1440 and 375 px, light and dark, axe; every clock time;
the presses to the end, the rows staying where they are on the screen; Back, a reload, another range, a
row's button; odd numbers; and 1,012 pages. `tools/sign-in-checks.ts`: /admin opening in the request
that renews its admin's session.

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
- *Item 11b:* **the link straight to the app's report page**, as the sheet's source wrote it
  (`https://app.scena.example/report/pia`): every page would name the app's origin for good
  (Decision 8).
- *Item 11b:* **the link as part of the page document**, set by `asPublished` as the badge is: a
  field every comparison of the work, the studio's and the database's, would have to leave out, for
  a link no plan turns off. The publish's own render option (`card`) already says "this is a
  publish".
- *Item 11b:* **a limit for each visitor**, by the address of their computer: it would keep
  something of the visitor, which the report page does not (Decision 9). The founder may want one,
  or a CAPTCHA, if floods come (Open questions).
- *Item 11b:* **closing the reports after the take-down, in a statement of its own**: a page could
  be held while its reports were still open, if the second failed.
- *Item 11b:* **the nightly check's take-down closing the reports too** (Decision 12).
- *Item 11b:* **email 3 only for a page's first report**: the sheet counts them ("for the third
  time"), and twenty a day is the most it can cost.
- *Item 11b:* **a report past the day's twenty thanked and not kept**, as first built: the founder
  chose to keep it and send no email ("Keep it, no email", Decision 11), so a flood cannot hide a
  true report.
- *Item 11b:* **a column for whether a report was emailed**: /admin lists every open report
  whether or not its email went, and the count of the day's emails is the day's reports.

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
  (ADR 0008): it never was anyone's page at its address. Reports are of published pages, and /admin
  takes down only a page reported (item 11b), so the admin cannot make one now; "Taken down" leaves
  out a page with no address.
- **Two runs that start in the same moment** each ask Web Risk about the pages due then.
- *Item 11b:* **A flood of reports fills /admin** (Decision 11): past the day's twenty each report
  is kept and listed, unemailed, so a flood across many pages is as many rows on /admin, and the
  founder learns of it there, not by email. The table stays bounded: five open reports on a live
  page at most, a sixth thanked and not kept; dismissing or taking down a page empties its share.
- *Item 11b:* **Pages published before item 11b have no "Report this page"** until published again
  (Decision 8).
- *Item 11b:* **The report page is a database read for anyone who asks** (`/report/<handle>`),
  bots included, cheap (one indexed row) and with no write but a report; the link is `nofollow`.
- *Item 11b:* **Resend's free plan is shared** by every email the app sends: reports take at most a
  fifth of its day; if Supabase Auth's sign-in emails are sent through the same account, they count
  against the same 100 a day, and the founder should move to a paid plan before there are many
  people (Open questions).
- *Item 11b:* **/admin's moments are UTC's**, not the founder's; since issue 116 they say so.
- *Item 11b:* **"Taken down" keeps every page taken down**: a page whose owner never publishes again
  stays there. Since issue 116 it shows its latest 20, and more at a press.
- *Item 11b:* **"Page not found" from a page that asks first** (the report page; /admin too, until
  issue 116) is drawn by the browser from the page's data: without JavaScript the browser shows the
  title alone, under the 404.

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
settings; the secret and the route; the job's time, Web Risk failing, a scene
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

*Item 11b.* `pnpm test`: `packages/db/test/db.test.ts` (a report kept and what the table keeps, its
reasons; only a live page, an address a page has left and a held page among the refused; what is
refused before the database is asked, and the database's own rules for the words, the address and a
closed report; the page's limit, a dismissed page gathering again; the day's twenty emailed and the
ones past them kept, open and listed but not emailed, closed reports counted for the day, one older
than the day not; three at once for one place; a take-down while a report is on its way; the admin's
take-down closing the page's reports in its transaction and another page's left open with its
address, the check's leaving them, pressed again; dismissing what was seen and not what came after,
another page's left open, its entry, pressed again; what /admin reads, in its order, a held page with
no address left out; the reports going with their page; row-level security on the table);
`packages/renderer/test/render.test.ts` (the link at publish alone, with and without the badge, none
for a handle that is not one, none in any other render, the budget); `apps/edge/test/worker.test.ts`
(`/report/{handle}` sent on, anything else under it no page, no KV read); `apps/web/test/report.test.ts`
(the words of sheets Q, R and email 3 to the letter, email 3 without the reporter's address since
item 12a (Decision 14), and the undrawn ones; a report's rules with
stand-ins: what is kept, each problem said with its field and what was sent kept, gone, past the
page's limit thanked and not kept, past the day's emails kept and nobody emailed, email 3 failing or
not set up, the database failing, nothing of the reporter's in a log; /admin's buttons: anyone else
asked first and refused before anything is read, no reason, each button, what cannot be done, and
every answer carrying the reason sent); `apps/web/test/takedown.test.ts` (on Postgres with the
stand-ins: a report and email 3, anyone else changing nothing, Take down at the edge with email 2
once and the reports closed, pressed again, a held page not reportable, allowed again, reported again
and dismissed, and past the day's twenty emails a report kept, listed and not emailed); `apps/web/test/pipeline.test.ts` (the link in what a publish uploads, and at a new
address); `test/boundary.test.ts` (the new client components, the decisions kept from the browser).
`pnpm verify:edge`: `/report/{handle}` and what is not. `pnpm verify:web` (`tools/takedown-checks.ts`,
which now presses /admin's buttons): the link at the foot of a published page at 375 px light and
dark, followed through the Worker to the report page; the report page at 375 and 1440 px, light and
dark; sent with no reason, a warning, as sign-in says its own; an address that is not one, an error
under the field, with the reason chosen still chosen; sent, "Thank you", email 3 at the stand-in, and
back to the page; no cookie; without JavaScript, both, and what was sent shown again; "Page not
found" for an address with no live page; /admin's sections at 1440 px light and dark and at 375 px; a
report of phishing with "Phishing or a scam" chosen already and Take down not dimmed; Take down with
no reason, the choice left at none; a press that fails, the reason chosen still chosen; each button
pressed by someone who is not the admin, changing nothing; Take down in one tab (the page down at the
edge, email 2 once, the reports closed, the page under "Taken down", its owner's strip and Publish
off) and again in another; Dismiss without JavaScript; Allow publishing again, and the page published;
each section listing what the database has. `pnpm verify:studio`, after the theme's tokens for the
tool's control height and for a control that is off took the place of their numbers: every picture
as it was.

## Open questions

- ~~The plural words and the dialog's sentence for a tab that had not heard of a hold.~~ Approved by
  the founder on 7 December 2026 (Decision 6).
- ~~Who runs the job each night.~~ Vercel's Cron, the founder's choice of 7 December 2026 (Decision
  4; What the deploy has to set up, 2).
- The cost of the lookups past Google's free allowance (Costs and risks): told to the founder, not
  asked.
- Whether an account whose page the admin takes down more than once should be suspended (out of
  scope here).
- ~~*Item 11b:* the words the sheets do not draw (Decision 15).~~ Approved by the founder on
  7 December 2026 ("Approve").
- ~~*Item 11b:* a report past the day's twenty.~~ Kept and listed, not emailed: the founder's
  choice of 7 December 2026, "Keep it, no email" (Decision 11).
- *Item 11b:* a limit by visitor, or a CAPTCHA, should floods of reports come (Decision 11).
- ~~*Item 11b:* /admin's moments in the founder's own time zone rather than the server's.~~ In UTC, which
  they say: sheet AM, approved by the founder on 26 December 2026 (issue 116).
- *Item 11b:* Resend's plan before there are many people, if sign-in's emails share the account.
