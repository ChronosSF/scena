# 0024. Gate 1's numbers: "Pages and Pro" on /admin, the list of people waiting to publish their own drawings, and one question by email

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Resend: the email is built and checked against the local
  stand-in (`tools/outside.ts`), as the take-downs' and Pro's were.
- **Date:** 16 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AG on 16 December 2026 ("Approve", to
  "Approve sheet AG: Gate 1's numbers, the waitlist and the one question?"): `/admin`'s "Pages and
  Pro" with its six facts and their words, the pilot counted by hand; the list offered in the studio
  to people working on their own drawings, joining it needing an account; one email of ours with one
  question, 30 days after first publishing, answered by a button on a page and never by opening the
  link, never asked again; the Privacy page's two sentences. What the sheet does not draw she
  approved on 16 December 2026 ("Approve", to "Approve item 23b's undrawn words and states?"; The
  words and states the sheet does not draw, below). Claude as the implementer.
- **Scope:** [issue 55](https://github.com/ChronosSF/scena/issues/55), plan §9.2 and §6.4. Not part
  of it: the email that tells the list own drawings can be published; a reminder of the question, or
  a way to refuse it before it is sent (the lawyer's review, issue 112, is asked whether one email
  needs one); the pilot's numbers; the Van Westendorp price survey (plan §10); a chart of any of
  these over time.

## Context

Gate 1 (plan §9.2) decides whether phase 2 is built, and each of its signals needs a live number
before launch. Activation ([ADR 0010](0010-try-before-sign-up.md)) and speed in the field ([ADR
0020](0020-speed-for-visitors.md)) are on `/admin`. The rest are numbers of what the app already
keeps (pages, their revisions, each day's counts, subscriptions), and two things nothing kept yet: who
wants to publish their own drawings, and how people would feel without Scena.

## Decision 1: each fact's rule, written once

The rules are SQL in one place, `packages/db/src/gate.ts`, which `/admin` and the question's due
list both read, by the database's clock as the activation funnel reads its steps; the targets are
`GATE` (`apps/web/activation/funnel.ts`), beside Activation's and speed's; the words and the marks
are `apps/web/gate/numbers.ts` (`pagesView`), plain TypeScript.

- **"Online for 30 days"** (`ONLINE_DAYS`, `onlineSince`): **first published 30 days ago or more,
  and published now.** "First published" is the page's first revision's `published_at`
  (`page_revisions`, number 1): a row that is never changed and goes only with its page (migration
  0009), so neither a later publish, an unpublish nor a change of address moves it. "Published now"
  is a revision live (`published_revision_id`), which a page unpublished by its owner and a page taken
  down (by the nightly check or the admin) have not: neither is online. A page unpublished and
  published again is online again, counted from its first publish, as the sheet says ("An account
  that publishes later gets it 30 days after that" is of an account that first publishes later).
- **Published pages**: published now.
- **Still in a bio**: of the pages online for 30 days, those with **one view or more whose
  referrer's host is Instagram's or TikTok's, on one of the 7 latest days the nightly rollup has
  counted** (`BIO_DAYS`, `page_stats_days`). The hosts are one list, `BIO_HOSTS` (`stats/view.ts`):
  the stats page's own Instagram and TikTok (`SITES`, [ADR 0019](0019-stats-page.md), Decision 6),
  their web hosts and their Android apps as Chrome names the app a page was opened from:
  `instagram.com`, `www.instagram.com`, `l.instagram.com`, `com.instagram.android`, `tiktok.com`,
  `www.tiktok.com`, `m.tiktok.com`, `com.zhiliaoapp.musically`. Compared whole (`in`), as the beacon
  keeps a host (`URL.hostname`, lowercased by the Worker): `xl.instagram.com` and
  `l.instagram.com.example` are not theirs. The 7 latest days counted, not the 7 days before today:
  today is never counted yet, and a night the job missed then makes the window no shorter; if counting
  stops, the window stays where it stopped, which the job's log says. **What can make this number
  too low:**
  - **A view that carries no referrer** (`""`): an app's own browser that sends none, a link opened
    from a copy. **None of it can be ruled out**: the beacon keeps nothing else that tells where a
    visitor came from (the Worker reads the user agent only to drop a bot's and keeps it nowhere,
    [ADR 0013](0013-edge-worker.md), Decision 14), by design. What it can cost is not known without
    real traffic; once there is some, the share of a page's views with no referrer on pages whose
    owners say their link is in their bio is the measure, read by hand from the stats page.
  - **A referrer folded into `OTHERS`** ([ADR 0018](0018-nightly-rollup.md), Decision 5): a day kept
    a page's 100 largest groups of views by name, and an answer 10,000 groups of its 200 pages, so a
    stranger's flood of made-up referrers could fold a real view from Instagram into the rest. **It
    could, and it is mended:** the rollup asks for Instagram's and TikTok's views on their own, a third
    query a batch (`bioQuery`: 8 hosts and 3 devices a page at most, so no limit), and keeps them by
    name beside the 100 largest, never counted among them (`rowsOf`). **The cost**: one query more a
    batch of 200 pages a day counted, asked at once with the other two, so a batch takes one query's
    time; 150 queries a night at the plan's scale where there were 100 (4,500 a month, inside Workers
    Paid's million); at most 24 rows more a page a day, 228 where there were 204; and the stats page's
    "Instagram" and "TikTok" rows hold those views by name where a flood would have put them in "Other
    sites". `test/stats.test.ts` floods a page with 150 referrers larger than the one view from
    Instagram, which the groups' answer does not hold at all, and finds that view kept.
  - Also too low, not mended: a host of theirs not on the list (a new link shim); and the share is of
    pages whose views were counted, so a page whose bio link is followed only from a browser that sends
    no beacon (no script) is not seen.
- **On Pro** and **Paying customers**: **paid for now**, `payingAt`'s rule in SQL (`payingNow`): a
  status of `PAID` (`active`, `trialing`, the one list in `billing.ts`) and the time paid for not
  over, plan Pro. **The seven days after a failed payment are not counted** (they are Pro for the
  account, `planOf`, and are not paid for), nor a period that ended without its event, nor an end at
  Stripe. "On Pro" is over the pages online for 30 days, "Paying customers" over live accounts.
- **Waiting**: the live accounts on the list (Decision 2).
- **Would be very disappointed**: `very` over all answers of live accounts (an account's row goes at
  its deletion's mark), shown from the first answer; **met or missed only from 30 answers**, quiet
  below; with none, "None yet" (not drawn; approved on 16 December 2026).
- **A mark never disagrees with its number**, the page's one rule for a share, as speed's marks
  have it ([ADR 0020](0020-speed-for-visitors.md), Decision 6): a share meets its target when the
  whole percent shown does (`reaches`, beside `percent` in `activation/funnel.ts`), so "40%" is never
  shown missed and "39%" never met (119 of 300 is 39.67%, shown 40%, met). Activation's share is judged
  so too since this item (179 of 300 sign-ups, 59.67%, shown "60%", is met; it was missed by the raw
  ratio), and every target share is written one way (`pc`: "60%", "40%", "5%").
- **Nothing to go by**: no page online for 30 days, "None yet" and "No page has been online for 30
  days." quietly, for both shares; a number that could not be read (the query failed): the section says
  Activation's sentence, as the others do, and the reason goes to the server's log.
- **What a load of `/admin` adds: one query** (`gateNumbers`: the counts as subselects of one
  statement), indexed throughout: the pages live, each page's first revision by
  `page_revisions_page_number`, a page's counts of the 7 days by `page_stats_daily`'s primary key.
  Timed on Postgres 17 with 10,000 published pages, 3,000 online for 30 days, 466,662 rows of counts
  over 14 days counted, 600 paying, 400 waiting and 1,000 answers: 155 to 213 ms, five loads, on this
  machine while other projects' work ran (`tools/out/item-23b-evidence/scale.log`). `/admin` is the
  admin's alone, and asks afresh each time.

## Decision 2: the list

- **Where**: `users.waiting_since`, the account's own, one fact and when; null for an account not on
  it. Nothing else is kept: the address is the account's own (the sheet's "the address is the
  account's"), read when there is something to send.
- **Written by the account's own press alone**: "Tell me when it can" and "Leave the list" are server
  actions that take no argument (`gate/actions.ts`, `joinTheList`, `leaveTheList`), the account the
  session's (`gate/list.ts`, `listFor`), so nothing a browser sends names another account
  (`tools/gate-checks.ts` sends the join again by hand with another account's id in its body: the
  session's account is put on the list, never the one named). Joining twice keeps the first moment.
- **The strip** (`MountedStudio.tsx`, `listBar`, the studio's own notice): shown when the studio is
  open on drawings of one's own, `readyMade` false (`AccountAutosave.getKept`: no ready-made scene as
  it ships), **once the work holds something of the person's own**, by the studio's own rule for that
  (`hasWork`, `packages/studio/src/model.ts`, the one that decides whether opening a scene would
  replace something: a drawing, a background or a lettered name of theirs, words they typed), which
  the package now exports, read as the studio opens, at each change and at each save in this browser;
  for a person signed in when the studio opened. **Not on an untouched empty canvas** (fix round 1,
  16 December 2026): the studio's first screen for an account with no work in the browser, where
  nobody is working on drawings of their own yet, and a curious press would be counted in the number
  Gate 1 asks 50 of; the sheet draws the offer "on a page of their own drawings", and its visitor's
  form waits for a change. The offer comes as soon as the first drawing (or a background, a lettered
  name, a word typed) is there, and at an opening on work that holds one. **The offer** to someone not on the list, whatever was closed before, once
  each opening; **the joined form** after the press, with the account's own address; **none** for
  someone on the list as the studio opened, and once its X is pressed, for that opening alone. "Leave
  the list" in the joined form takes them off it and the offer is there again. What this document last
  heard is kept for the studio opening again in it (`thisDocument.listed`), so that Back to an old copy
  of the route does not offer the list to someone who joined since. On a ready-made scene nothing: no
  strip, no mention. **A limit, not mended:** that memory wins over the route's props, so someone who
  joins in the studio, leaves the list on the account page and comes back to the studio in the same
  document (by the app's links, not a reload) is shown no offer until the page is loaded again; telling
  an old copy of the route from a newer one would need the moment of each, which neither carries.
- **Not signed in**: on drawings of their own, once they have changed something, the sheet's third
  form takes the sign-in strip's place (`listSignInBar`), as it comes and goes (its X hides it for the
  visit, as the sign-in strip's does); its "Sign in" comes back to the studio, where the offer then is
  (on the same drawings: the account keeps no page on them, so they stay open). Which drawings are
  open is known only once the studio has said (`onOpen`), so a visitor's strip, the sign-in strip's
  too, comes a frame after the studio opens rather than with it, at the first quiet moment as before;
  someone who signs out in place has their autosave's last word for it.
- **The way off it once the strip is closed**, which the Privacy page promises ("until you leave the
  list") and the sheet does not draw: **a line in the account page's "Your data", for someone on the
  list alone**, the strip's two sentences, "You are on the list. We will email pia@example.com when a
  page on your own drawings can be published.", and "Leave the list" (quiet), a form that posts, with
  JavaScript or without (`leaveTheListHere`), back to the account page. Approved by the founder on
  16 December 2026, with the other undrawn words (below).

## Decision 3: the question's row

`questions`, one row an account and for good (the primary key is the account's id): the **SHA-256 of
the link's key**, when the email went (null while it is on its way), the answer (`very`, `somewhat`,
`not`) and when, a check holding the two together. **The key is 128 random bits** (`randomBytes(16)`,
32 lowercase hex digits in the link), kept nowhere but in the email: **hashed**, so that the table, a
backup or a copy of the database holds no link that answers for anyone; a fast hash is enough for a
key of 128 random bits (nobody guesses one, so nothing is to be slowed), and it is unique, which a
salt would only make harder to look up. What a request carries is held to the key's shape before it
is hashed or asked about. No entry in `audit_log`: the Privacy page lists what the record holds, and
this is not in it. The row goes with its account, and before that at the deletion's mark (Decision 6).

## Decision 4: who is asked, and when

**The nightly job's last part** (`gate/question.ts`, `askQuestions`; `app/nightly/route.ts`), after
the counts (and, since item 25, the reminders), within the time they leave (`NIGHTLY.startMs`): the
live accounts whose page is online for 30 days and that have no row (`dueForQuestion`), and, since
item 25 (sheet AI, decision 4, approved by the founder on 17 December 2026), **that have not stopped
the reminders** (`users.emails_stopped_at`; an account asked already keeps its page and its answer;
[ADR 0026](0026-onboarding-emails.md), Decision 8), the page first published longest ago first,
**25 a night at most** (`ASKED_A_NIGHT`): the first night after this ships asks 25, however many are
due, and the rest the nights after (300 pages due at once take 12 nights), well under Resend's
documented 10 requests a second per team, the sends one after another.

**The order, so that nobody is asked twice and nobody is skipped for good when the email service
fails:**

1. The row is written first (`claimQuestion`), with the new key's hash and no time sent: one row an
   account, `on conflict do nothing`, so of two runs at once (Vercel's Cron delivering one twice)
   only the one whose write it was sends. Another's write found first: nothing sent.
2. The email (`mailerOf`), to the account's own address, the link on the app's origin.
3. Taken: the time it went is written on this run's row (`questionSent`).
4. Not taken (Resend answered an error, or nothing in 5 s): this run's row is taken back
   (`unclaimQuestion`, its own key's, still unsent), and the account is due again the next night.

| It stops at | What is left | Asked |
|---|---|---|
| 1 fails (the database) | nothing written, nothing sent | the next night |
| 2 fails, and 4 goes | no row | the next night, once |
| 2 fails, and 4 fails too (the database) | a row with no time sent, logged | **never** (it may have gone): skipped, needing the email service and the database to fail at once |
| The run is cut between 1 and 2 (the platform's limit, a deploy, a crash) | a row with no time sent, no email gone, nothing logged | **never**: skipped, as `dueForQuestion` never returns an account with a row; not mended (no column for it): the run starts no account it has not the time for (`inTime`), so this needs the process to end between two statements |
| 2 goes, and 3 fails | a row with no time sent, logged | never again: asked once |
| 2 goes in fact, its answer lost (5 s passed) | the row taken back | **again, the next night**: the one way someone is asked twice, chosen over skipping everyone whose send timed out |
| The run's time is up | nothing written for the accounts not reached | the next night |

**Two ways an account is skipped for good**, both needing the run to stop between two of its own
steps, rows 3 and 4 of the table: the email service and the database failing at once, or the run cut
after the row is written and before the email goes. **No email service set up** (`emailingWithLinks`,
null), **or no address of the app's own for the link** (no sign-in): nobody is asked, the log says
which (`askQueries`), rather than every account due marked asked with nothing sent (the mailer that
sends nothing answers as if it had).
The log names no account and no address: how many were asked, not taken, still waiting.

## Decision 5: the page

`/question/<key>` (`app/question/[key]`), one of the app's own pages in the shell's card. **Opening
it shows the question and records nothing**: the page reads the row (`questionAsked`), never writes;
a mail program or a link preview that opens the link answers nothing. **A press posts a form** (the
three buttons are its submits, each with its answer), with JavaScript or without, to a server action
(`answerTheQuestion`, `answerFor`) that records or changes the answer, and the page says "Thank you."
and the answer given, the focus on it. **Every key that does not work, of whatever kind** (not of the
key's shape, no row, an account gone or marked deleted), and every key on a server with no database,
**is the one card**, "This link does not work any more." and "There is nothing to do: thank you all
the same.", the same for every one, so that the page says nothing of which. It is drawn by the page
itself, status 200, and **not by Next.js's 404**: a page's `notFound()` is answered with an error
document that only JavaScript draws (seen on this app's report page too, below), and this card is
drawn without it. No sign-in, no session read, no cookie set (the proxy renews a signed-in person's
session on any page, as everywhere), kept out of search indexes. **The answer given before is not
marked** when the link is opened again: the three buttons as at first, nothing to approve.

## Decision 6: the export, the deletion, the record

The export has both under the account (`account/export.ts`): `"list": { "joined": "…" }` or null, and
`"question": { "sent": "…", "answer": "very disappointed", "answered": "…" }` or null, the answer in
the page's words in lower case; the key's hash is left out with its reason ([ADR
0017](0017-legal-and-privacy.md), Decision 11; `test/account.test.ts`, the schema walked). The
deletion's transaction removes the question's row and takes the account off the list at its mark
(`deleteAccount`), so neither outlives the mark nor is counted on `/admin`. No entry in `audit_log`.

## Decision 7: the pieces, as they are

`/admin`'s facts are `Fact` and `Target` as they are, `Fact` with the one new quiet line (`of`, sheet
AG's `.of`), drawn as the shell's `.note` (the third text colour at the tally's size, the sheet's
values). The page's three buttons are the theme's `.btn` at the page's scale, one under another at
the card's width (`.answers`, the sheet's, in `shell.module.css`). The strip is the studio's notice
(`StudioNotice`), Lucide's bell and check; the email the others' frame.

**The studio's strip is now a region of its own** (`NoticeBar.tsx`: a `section` named by its first
sentence), as everything else in the studio is in a landmark: axe found the list's strips outside
one, and the sign-in strip, the unpublished changes' and the take-down's with them, which no check had
run axe over. A screen reader's landmarks now list the strip by its first sentence.

## The words and states the sheet does not draw

Every word on screen, in the email and in the export is sheet AG's but these, each made from the
sheet's words and the app's own. The founder was shown them on 16 December 2026, as the rows below,
with pictures (`docs/design/studio-list-offer.png`, the offer and the joined form at 375 px and the
account page's line, from `tools/out/item-23b-evidence/`) and what is told, not asked, and answered
**"Approve"** on 16 December 2026, to "Approve item 23b's undrawn words and states?". The answer
changed nothing: every word and state is as it was shown.

| Where | Words or state | Made from |
|---|---|---|
| The account page, "Your data", for someone on the list | "You are on the list. We will email pia@example.com when a page on your own drawings can be published." and "Leave the list" (quiet); gone once left | the strip's joined form, word for word |
| The account page, leaving failed | "You could not be taken off the list just now. Try again in a moment." | the app's "… could not be … just now. Try again in a moment." |
| The studio, joining or leaving failed (a toast, in the warning tone) | "You could not be put on the list just now. Try again in a moment.", "You could not be taken off the list just now. Try again in a moment." | the same |
| The question's page, a press not recorded (the database) | "Your answer could not be recorded just now. Try again in a moment.", above the buttons | the same |
| The question's page, in the browser's tab | "One question about Scena" | the email's subject |
| "Would be very disappointed", no answer at all | "None yet", the target quietly | the sheet's "None yet" |
| The export | `"list": { "joined" }`, `"question": { "sent", "answer", "answered" }`, the answer in lower case | the sheet's "whether you are on the list and your answer" |
| The strip on the empty canvas, signed in | none until the work holds something of the person's own (fix round 1); then the offer | the studio's own rule for work (`hasWork`), the sheet's "on a page of their own drawings" |
| The strip after "Leave the list" | the offer again | the sheet's offer |
| Every strip of the studio, to a screen reader | a region named by its first sentence | the strip's own words |
| The strip on a phone | its words wrapping to four lines (the offer) and five (the joined form), the address broken at a hyphen; no shorter wording | the studio's strip, which wraps where it needs to |
| A link that does not work | the same card for every reason, with the footer's Terms and Privacy | the sheet's card; every app page's footer (sheet W) |
| Activation's mark on `/admin` | met or missed as the percent shown is ("60%" met at 59.67%) | the page's one rule for a share (Decision 1) |

**Told, not asked:** "Still in a bio" tends to read low (no referrer, other apps; Costs and risks);
what stays for the lawyer (issue 112: the legal ground of the list and of the answer, and the one
email that cannot be refused first); a run cut between a row's write and its email (Decision 4); the
strip's icon in the third text colour (below).

## Where the pictures differ from the sheet

- The card of a link that does not work has the footer's Terms and Privacy, as every app page has
  (sheet W); the sheet's frame leaves them out.
- The strip's icon is in the third text colour, as every strip of the studio is; the sheet's mock
  draws it in the second.
- `/admin`'s pictures are the whole section in the wide card at 1024 px, as speed's are; the sheet's
  frame is 640 px wide.

## Costs and risks

- **Email**: up to 25 a night, each once, to Resend; the first nights after this ships while every
  page online for 30 days waits its turn. Resend's own daily and monthly quotas are the founder's
  plan's.
- **The window of "Still in a bio"** is the 7 latest days counted, so a rollup that stops leaves it
  where it stopped; the job's log says "days counted".
- **A key in an address** is in every log of a request (Vercel's): a link's key is as good as the
  person's press for that one answer, and nothing else.
- **A run cut between a row's write and its email** skips that account for good (Decision 4's
  table): rare, and named rather than mended.
- **The studio's memory of the list** outlives a leave on the account page until a reload (Decision 2).
- **Next.js's 404 for a page's `notFound()`** is an error document drawn only by JavaScript: the
  report page's for an address with no page live shows nothing without JavaScript (found here, not
  mended: not this item's).

## Checks

`packages/db/test/gate.test.ts` (each rule at its edges on Postgres: 29 and 30 days, unpublished,
taken down, published again, a listed host and others, no referrer, a click, a day not counted and the
eighth; Pro paid for, trialing, in its seven days, over, ended; the list by the account's id alone;
who is due; the row once, two runs at once, taken back; the answer recorded and changed; the export
and the deletion); `apps/web/test/gate.test.ts` (the six facts to the letter, each target at its
edge, a share as shown, nothing to go by; the list; the email to the letter; the key; the nightly part
with the email service failing, a row not taken back, the night's limit, two runs at once, the run's
time; the page's three answers, a key of every kind, a press not recorded; on Postgres, a night end to
end); `test/activation.test.ts` (Activation's share judged as shown, at its edge); `test/takedown.test.ts`
(the job's answer and log, and why nobody was asked); `test/stats.test.ts` (the third query and the flood); `test/account.test.ts`;
`test/legal.test.ts`; `test/boundary.test.ts`. `pnpm verify:web`: `tools/gate-checks.ts` (the list
in the studio, joined and left by the pointer and the keyboard, closed, the account page's way off it,
the join sent again by hand, an untouched empty canvas with no strip until a drawing is added, a
ready-made scene; then, on a server and a database of its own, `/admin`
with the sheet's numbers at 1440 and 375 px and dark, "None yet", not read; the nightly job at the
stand-in for Resend; the link opened, pressed, changed by the keyboard and without JavaScript; links
that do not work; axe on each state). `pnpm shots`: the section, the strip's forms with a drawing on the
canvas (and, into the evidence alone, the offer and the joined form at 375 px), the question's page
and its "Thank you.".
