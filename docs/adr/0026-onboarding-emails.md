# 0026. The emails of an account's first days: a welcome, two reminders to publish with a way to stop them, and "Your page is live"

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Resend: every email is built and checked against the local
  stand-in (`tools/outside.ts`), as the take-downs', Pro's and the one question's were.
- **Date:** 17 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AI on 17 December 2026 ("Approve", to
  "Approve sheet AI: the onboarding emails?"): the four emails and their words; two reminders and
  never a third, the nights after one day and after three, only to an account with a saved page it
  has never published; each reminder ending with a link to a page that stops them with one press, no
  setting on the account page; stopping them also stopping the one question (a change to item 23b);
  the Privacy page's three sentences. What the sheet does not draw she approved on 17 December 2026
  ("Approve", to "Approve the onboarding emails' nine undrawn words and cases as built?"; The words and
  states the sheet does not draw, below). Claude as the implementer.
- **Scope:** [issue 49](https://github.com/ChronosSF/scena/issues/49), plan §9.1 (M5). Not part of
  it: an "Emails" setting on the account page; email with pictures or markup; a reminder for a
  published page with changes not yet published; the email for the list of people waiting to publish
  their own drawings; a queue (the nightly job is the schedule); anything at Resend (no account).

## Context

Sheet AI asks for four emails of ours in the product's voice: a welcome when an account is made, two
reminders to an account whose page is saved and not published (a day on and three days on, each with
a way to stop them), and "Your page is live" at the first publish. The one question of item 23b
([ADR 0024](0024-gate-numbers.md)) is the shape: an email of ours, claimed before it is sent, a link
with a random key of its own whose hash alone the database keeps, and a page that records by a press
alone. This item reuses its pieces: the key's three functions (`link-key.ts`, moved out of
`gate/question.ts` so that both take them), the claim–send–take-back order of `askQuestions`, the
nightly job's shares of the run, `Mailer`, `oneLine`, the shell's card, `Message`, and the question's
page and form (whose title-and-lead cards are now one piece, `app/_ui/Said.tsx`, for both pages).

## Decision 1: what is kept, and where (migration 0022)

- **`onboarding_emails`**: one row an account and email, for good, its primary key the account's id
  and the email's kind (`welcome`, `reminder-1`, `reminder-2`, `live`): when it was claimed
  (`claimed_at`, written with the row, before the email goes), when it went (`sent_at`, null while it
  is on its way, or for a welcome the email service did not take), and, for a reminder alone, the
  **SHA-256 of its stop link's key** (`key_sha256`, unique; a check holds it to a hash's shape and to
  the reminders, so no other row has one). The key itself is 128 random bits, 32 lowercase hex
  digits in the email's link, kept nowhere else, as the question's is (ADR 0024, Decision 3).
- **`users.emails_stopped_at`**: when the account stopped the reminders, or null; one fact of the
  account's own, as `users.waiting_since` is. Never cleared but by the deletion.
- **Not** a column on `users` for each email: a row says which email, when claimed and when sent, and
  the key's hash where there is one, in one place for all four.
- No entry in `audit_log`: the Privacy page names what the record holds, and this is not in it.
- **The deletion's transaction** removes the account's rows and its stop at the mark
  (`deleteAccount`), so that a stop link works no more from then and nothing outlives the mark.
- **The export** gains, under the account, `"emails": { "sent": [{ "email": "Welcome to Scena",
  "at": "…" }, …], "stopped": "…" | null }`: each email that went, named by its subject, the first
  first, and when the account stopped them. A row with no time sent (on its way, or a welcome not
  taken) is no email sent, and is not in it. Left out, each with its reason in the schema walk
  (`test/account.test.ts`): the account's id, the key's hash (with which the file would be a way to
  stop their emails), and `claimed_at` (the app's own bookkeeping; when an email went is in the file).

## Decision 2: each email claimed, then sent, and what each failure leaves

Every email goes through one function, `once` (`onboard/emails.ts`), as `askQuestions` does for the
question: **the row is written first** (`claimEmail`, in a transaction that holds the account's row
`for no key update`, so that claims for one account take turns), **then the email**, through
`mailerOf` with its 5 s, **then when it went** (`emailSent`, on this claim's row: its key's, or for
the two with no key, the account's unsent row of that kind). Of two claims at once only the one whose
write it was sends: two sign-ins, two publishes, two runs of the nightly job (Vercel's Cron
delivering one twice) each send one email.

| It stops at | Welcome | A reminder | "Your page is live" |
|---|---|---|---|
| The claim fails (the database) | nothing written or sent; logged; **no reminders either** (Decision 4) | the nightly part stops, answers 500; the next night | nothing; logged; never sent |
| The email is not taken (an error, or nothing in 5 s) | **the row kept, unsent**; logged without the address; the nightly job sends it again within the account's first day, once (Decision 3) | the row taken back (`unclaimEmail`, its own key's, unsent); due again the next night, as its rule then says | the row taken back; let go: no publish asks again |
| The email went in fact, its answer lost (5 s passed) | as not taken: the nightly job may send it a second time (the one way a welcome comes twice) | as not taken: due again, the one way a reminder comes twice | as not taken: let go, once |
| Taking it back fails (the database) | (not taken back) | a row with no time sent, logged; never sent again | a row with no time sent, logged; never sent again |
| The email went, and its time is not written | a row with no time sent; logged; the nightly job may send it again in the day (10 minutes on) | sent once; its row says claimed, not sent | sent once |
| The process is cut between claim and email (a deploy, the platform's limit) | a row with no time sent: the nightly job sends it in the day | a row with no time sent: that reminder never goes; not mended, as the question's (ADR 0024, Decision 4) | never sent |
| The account is deleted between claim and email | the deletion removes the row at its mark; the email to the address read before **still goes**, once; nothing is left | the same: one reminder after the deletion at worst | the same |

**No email service set up** (`emailingWithLinks`, `publishing/env.ts`, which the question's
`askQueries` takes now too), **or no address of the app's own for the links** (no sign-in): none of
the four is sent, and no row is written, rather than every account marked as sent with nothing gone
(the mailer that sends nothing answers as if it had). The nightly job's log says why; a sign-in and a
publish say nothing (a server with no email service says so once, as it starts).

**What is logged** names no account, no address and no key: a failure by what failed ("emails: a
welcome was not sent, and the nightly job sends it again within the account's first day: Resend
answered 503"), and the night's numbers ("welcomes sent again 0, reminders sent 3, not taken by the
email service 0, still waiting 0"), which the job's answer holds too (`emails`).

## Decision 3: the welcome

- **Sent for the sign-in that made the profile** (`settleProfile`'s `created: true`) and for no other:
  `settleSignIn` (`auth/server.ts`, which every way of signing in goes through: the code, the email's
  link, Google's way back) hands `welcome` to Next.js's `after`, which runs it **once the sign-in's
  answer has gone**. A sign-in neither fails nor waits for it: the email's 5 s run after the person is
  in the studio, and whatever fails is logged. Two sign-ins at once: only one has `created: true`
  (`createUser` answers the other `exists`), and the claim would hold it besides.
- **Not taken, it is sent again once by the nightly job, within the account's first day**
  (`WELCOME_AGAIN_DAYS`, 1), and not before 10 minutes after its claim (`WELCOME_AGAIN_MINUTES`), past
  any send still on its way. The claim moves the row's `claimed_at` on (`on conflict do update … where
  sent_at is null and claimed_at <= now() - 10 minutes`), so that of two runs one sends; with the job
  once a night, the account's first day holds one such night. Not taken then either, it is let go.
  Sent first, the welcome is there by the time the first reminder could be.
- **Its row is the mark of an account made since this shipped**, which the reminders go by
  (Decision 5): no date is written into the code. Accounts made before have no row, and get no welcome
  and no reminders, as the sheet says. An account whose welcome could not even be claimed (the
  database failing at its sign-in) is as one made before: named, not mended.
- Someone working on their own drawings gets the same welcome, as the sheet says.

## Decision 4: "Your page is live"

- **Sent for the publish that wrote the page's revision number 1** (`publishFor`, `done.changed` and
  `publication.live.number === 1`), once an account (its row), whatever came before: a reminder, a stop
  (the stop page says the reminders and the questions stop, and this is neither), or an earlier
  failure. Only a publish writes a page's first revision (the other writes that make a revision need
  one there already), and a page has one first revision for good, so a publish pressed twice, a
  publish again with a change, or an account that published before this shipped (its first revision
  long written) sends nothing.
- **A publish neither fails nor waits for it**: `publishFor` tells the queries (`firstPublished`,
  void), whose server implementation hands `pageIsLive` to `after`; it reads the account's address
  (`emailOf`), claims and sends, and never throws.
- **It gives the address the dialog hands over** (`handedOver`, `publishing/messages.ts`, now the
  dialog's and the email's one rule): the page's own domain while the server last heard it is live
  there too (`publication.domain`, sheet AF), else its public address (`publicUrl`); the dialog's two
  ways into a bio from `LIVE.steps` (and `LIVE.bio` with a colon, as the sheet writes it); the
  email's own sentence on the link in a message; and the stats page on the app's own origin.

## Decision 5: the reminders, as built, case by case

The nightly job's part (`remind`, `onboard/emails.ts`; `app/nightly/route.ts`), after the counts
and before the question, within the time they leave (`NIGHTLY.startMs`), **100 emails a night at
most** (`SENT_A_NIGHT`): the welcomes to send again first (their day is short), then the reminders
due, **the accounts made longest ago first**; one after another, well under Resend's documented 10
requests a second per team. What it does not reach waits for the next night. The rule is SQL written
once (`packages/db/src/onboard.ts`: `byAge` and `remindable`), read by the night's list
(`dueEmails`) and **asked again by each claim as it writes** (`claimEmail`), by the database's clock:

| Case | As built |
|---|---|
| Which accounts | **Made since this shipped**: those with the welcome's row (Decision 3) |
| "A page saved to it that has never been published" | a row in `pages` (the account's one page) with **no revision at all**; a page published once and unpublished since is not one |
| Nothing saved (signed in and left; own drawings, which the account does not keep) | none |
| The first | the account **at least a day old and under three** (`REMINDER_DAYS.first`) |
| The second | **at least three days old** (`REMINDER_DAYS.second`) |
| An account past three days that never had the first (its page first saved late, or the job did not run) | **the second alone**: the email due is the one the sheet's table names for the account's age, and the second's words ("still waiting", "the last reminder") stay true without the first; the first's would leave the account with no last reminder |
| Each | **once**: one row an account and email, for good |
| Never two in one night | no reminder while another was claimed within **20 hours** (`REMINDERS_APART_HOURS`), however often the job is asked; so at most one each night |
| Never a third | two kinds, each once |
| The end | an account **more than seven days old gets none** (`REMINDER_DAYS.last`), so that a job that was down for a week sends nothing stale |
| Stopped | none (`users.emails_stopped_at`) |
| Deleted (marked) | none; its rows went at the mark |
| Published since the list was read | the claim asks again and writes nothing (Decision 2): **the worst case**, a publish that commits after the claim and before the email goes (milliseconds, the email's own send) gets one reminder just after its first publish, beside "Your page is live" |

So the first arrives between one and two days after the account was made, and the second between
three and four (a day later where the 20 hours put it past the night), as the sheet says; publishing
at any time ends them.

## Decision 6: the stop

- **The page**: `/emails/<key>` (`app/emails/[key]/page.tsx`), one of the app's own pages in the
  shell's card, as the question's is: no sign-in, no session read, no cookie set, out of search
  indexes. **Opening it reads and never writes** (`stopAsked`: "Stop these emails?" and one button;
  "You will get no more of these emails." once stopped). **The press writes**: a form posted to a
  server action (`stopTheEmails`, `stopFor`), with JavaScript or without, and the card says so, the
  focus on its heading. **Every key that does not work** (not of the key's shape, no reminder's, an
  account gone or marked deleted), and every key on a server with no database, is the one card,
  "This link does not work any more." (the question's own sentence, one constant, `STOP.gone =
  QUESTION.gone`) and the sheet's sentence under it, drawn by the server, the same for every one.
- **Stopping is for the account**: either reminder's key stops it, before and after; pressed again,
  or opened again, it says stopped; its first moment is kept.
- **The keys** are made as the question's are (`newKey`, `keyHashOf`, `isKey`, moved to
  `apps/web/link-key.ts` for both). What a request carries is held to the key's shape before it is
  hashed or asked about.

## Decision 7: a mail app's own "Unsubscribe"

- **The two reminders carry `List-Unsubscribe: <https://…/emails/<key>/stop>` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`** (`unsubscribeHeaders`), and no other email
  carries a header of its own. `Email` gains `headers`, which `mailerOf` sends as Send email's
  `headers` (an object of names and values) only when an email has them; the stand-in takes it as
  that, each value one line, and keeps it (`Mail.headers`).
- **The addresses**: a page and a route cannot share one in Next.js, so the page is `/emails/<key>`
  (the email's last link) and the route under it is `/emails/<key>/stop` (the header's).
  - **POST** there (`app/emails/[key]/stop/route.ts`, `oneClick`), as a mail provider sends it when
    "Unsubscribe" is pressed: no cookie, no session, no `Origin` of ours. It stops the emails as the
    press does, **by the key alone, and does nothing else**; its body is not read (RFC 8058 asks the
    receiver to send `List-Unsubscribe=One-Click` in it, and the sender nothing about it: the key is
    what stops them). **200 and nothing in the answer for every key**, whether it works or not, and
    **never a redirect** (RFC 8058); 503 when the stop could not be recorded.
  - **GET** there, a mail program opening the header's address as a link: **303 to the stop page**
    for a key of the key's shape (which reads and writes nothing); anything else the app's "Page not
    found". Resend's page on unsubscribing asks that a GET show the usual page; RFC 8058 leaves GET as
    RFC 2369 had it, a page with a step to confirm.
- **The proxy (`proxy.ts`) is not changed.** It already lets every request through to its route, the
  nightly job's address alone excepted; a request that brings no session cookie is not renewed and
  gets no cookie; the policy header it adds to the answer is nothing to a request no browser makes.
  Next.js's own check of a POST's origin is for server actions alone, and a route handler has none.

## Decision 8: the one question follows the stop

An account that stopped the reminders is not due the question (`dueForQuestion`: `emails_stopped_at
is null`), the sheet's decision 4. An account asked already keeps its page and its answer: its link
still works, and the stop changes nothing of it. [ADR 0024](0024-gate-numbers.md), Decision 4, gains
the line.

## Decision 9: the words, and where they are

Every word is sheet AI's, to the letter (`test/onboard.test.ts` holds each email's every line, with a
domain and without, and the page's words), but those listed below. Each email is a function beside its
words that answers `{ subject, text }` (`onboard/messages.ts`: `welcomeEmail`, `firstReminderEmail`,
`secondReminderEmail`, `liveEmail`), as the others are; their subjects are one table, `SUBJECT`, which
the export names them by too; the page's words are one object, `STOP`, as `QUESTION` is. Every
address in them is made from the app's own origin (`appOrigin`) and the page's checked handle or the
domain the server last heard is live, never from anything a request carried.

## Decision 10: privacy, the export and the deletion

The Privacy page gains the sheet's three sentences after the question's, in "People with an
account", and its date moves to 17 December 2026 (`legal/texts.ts`, `test/legal.test.ts`). The account
page's "Your data" sentence is unchanged; the file gains the emails under "your account" (Decision 1).
[ADR 0017](0017-legal-and-privacy.md)'s table gains each sentence and what holds it. No other legal
sentence is made untrue by this item: the Terms name no email of these; "If a change matters to you,
we email you before it takes effect" is the founder's to send by hand, as before; which ground the
reminders and the stop rest on is the lawyer's (issue 112), with the question's.

## The words and states the sheet does not draw

Every word on screen, in the emails and in the export is sheet AI's but these, each made from the
sheet's words and the app's own. The founder was shown them on 17 December 2026, as the nine below,
with the pictures of the stop page (the question, after the press, a link that does not work, and on
a phone), and answered **"Approve"** the same day, to "Approve the onboarding emails' nine undrawn
words and cases as built?". The answer changed nothing: every word and case is as it was shown.

| | Words or case, as built | Made from |
|---|---|---|
| 1 | The stop page's name in the browser's tab: "Stop these emails · Scena" | the app's pages' tab names ("Stats · Scena", "Pro · Scena") and the sheet's button |
| 2 | A press that cannot be recorded (the database): "These emails could not be stopped just now. Try again in a moment.", above the button, in the app's problem block | the app's "… could not be … just now. Try again in a moment." (the question's) |
| 3 | A late start: an account past three days that never got the first reminder (its page first saved late, or the job did not run) gets the second alone, "This is the last reminder." included | the sheet's table, by the account's age (Decision 5) |
| 4 | An end: an account more than seven days old gets no reminder, so that a job that was down for a week sends nothing stale | Decision 5 |
| 5 | A refused welcome: the nightly job sends it once, up to a day late, with the same words | Decision 3 |
| 6 | Stopped, then published: an account that stopped the reminders still gets "Your page is live" at its first publish (the stop page promises no more reminders or questions, and this is neither) | the sheet's "Once an account, whatever came before" |
| 7 | Unpublished again: a page published once and unpublished since gets no reminder | the sheet's "a page saved to it that has never been published" (Decision 5) |
| 8 | "Your page is live" with a domain of one's own live at the first publish: "Your page is online:" then `https://links.yourname.com` | the sheet's note, the dialog's rule (`handedOver`) |
| 9 | The card of a link that does not work has the footer's Terms and Privacy, as every app page has (sheet W) | the sheet draws them under the other two cards and not this one |

**Told with them, as built, with nothing to decide:** after the press the focus goes to "You will get
no more of these emails.", so that a screen reader says it with the sentence under it (the question's
"Thank you." does the same); the address a mail app's own "Unsubscribe" uses leads to the stop page
when it is opened as a link; the downloaded file gains `"emails": { "sent": [{ "email": "<subject>",
"at": "…" }], "stopped": "…" or null }` under the account. **Told too:** the welcome's approved words
say "or with Google", which is wrong only on a server where Google sign-in is switched off, and the
sheet's words were left as they are; `deleted_at` taken out of the reminders' rule alone is caught
by no check (Checks); a reminder can arrive a moment after a first publish made in the same moment
(Decision 5); nothing has met real Resend.

## Where the pictures differ from the sheet

- The card of a link that does not work has the footer's Terms and Privacy, as the question's has
  (ADR 0024); the sheet's frame leaves them out.

## What the deploy has to set up

Nothing of this is done here: there is no Resend account.

1. **A sending domain at Resend**, verified by its DNS records (SPF and DKIM; Resend's dashboard gives
   them), the one `SCENA_EMAIL_FROM` names, and the variables there already are
   ([ADR 0016](0016-abuse-controls.md), What the deploy has to set up, 3).
2. **Open and click tracking left off for that domain.** Resend's documentation (read on 17 December
   2026) says both are off by default for every domain, and come on only when they are switched on
   for the domain, with a tracking subdomain and its record: nothing to switch, and nothing to switch
   on. The sheet promises that nothing tells us whether an email was opened or a link followed; open
   tracking would be a pixel in an HTML email (these are plain text), and click tracking would send
   every link through Resend's tracking address.
3. **The two headers signed by DKIM.** RFC 8058 asks that both `List-Unsubscribe` and
   `List-Unsubscribe-Post` be covered by a valid DKIM signature (`h=`), or a receiver offers no
   one-click. Resend signs what it sends; whether its signature covers a custom header is not said on
   the pages read: to be seen in the first real reminder's raw message (`DKIM-Signature: … h=…`), and
   in Gmail's "Unsubscribe" beside the sender.
4. **The nightly job's Cron** as it is (ADR 0016): the reminders are a part of it.
5. **Migration 0022** applied.

## Costs and risks

- **Email**: a welcome and "Your page is live" for each account, as it comes; up to two reminders an
  account with a saved page it does not publish; 100 a night at most from the job. Resend's own daily
  and monthly quotas are the founder's plan's; on the free plan sign-in's emails may share them (ADR
  0016).
- **A key in an address** is in every log of a request (Vercel's): a link's key stops that account's
  reminders and the question, and does nothing else; it tells nothing of the account.
- **One email twice** where the service took it and its answer was lost, a reminder or a welcome
  (Decision 2); **one reminder after a first publish or a deletion** in the moment between a claim and
  its email (Decision 2, 5).
- **No reminders** for an account whose welcome's row could not be written at its sign-in (Decision 3).

## Checks

`packages/db/test/onboard.test.ts` (who is due at the edges of a day, three and seven, the oldest
first, the limit; not without the welcome's row, a page, a page never published, or stopped or
deleted; each once, 20 hours apart, the second alone past three days, never a third; the claim asking
the rule again against a publish, a stop and a deletion, and one of two at once; the welcome sent
again once within its day; "Your page is live" once, stopped or not; a claim's own row sent or taken
back; the stop by either key, its first moment, a key that does not work; the question not due after
it; the export and the deletion); `apps/web/test/onboard.test.ts` (the four emails to the letter, with
a domain and without; the page's words; the welcome for `created` alone, once, kept and logged when the
service fails or does not answer, never throwing, and the sign-in settled before it runs; "Your page is
live" once, taken back, never throwing; the nightly part, two runs at once, failures, the limit, the
time; the headers at the stand-in on the two reminders and no other; the stop by a press and by the
one-click POST and not by opening, every key that does not work alike; on Postgres, a night end to
end); `test/publishing.test.ts` ("Your page is live" asked for by revision 1 alone, and the publish not
waiting); `test/takedown.test.ts` (the job's answer and log, why none was sent, a part that stops);
`test/account.test.ts`, `test/legal.test.ts`, `test/boundary.test.ts`, `packages/db/test/db.test.ts`.
`pnpm verify:web`: `tools/onboard-checks.ts`, on a server and a database of its own, with publishing:
the welcome once; the job, asked twice at once, the first reminder a day on, the second three days on,
then nothing; the link opened (nothing written), the one-click address as a link, a press by the
keyboard, opened again, the three states at 1440 and 375 px light and dark with axe, no second; a mail
app's one-click POST; a press without JavaScript; the links that do not work; "Your page is live" once,
no reminder after it, nothing at a second publish; a sign-in while Resend refuses, and the welcome sent
by the job; no email naming an address, the headers on the reminders alone, and the log. `pnpm shots`:
the stop page asked (light, dark, 375 px), stopped and gone.

**Caught by no check:** `u.deleted_at is null` taken out of the reminders' rule alone. A deletion's
own transaction removes the account's page and its welcome's row at its mark, without either of
which no reminder is due, and the claim holds a live account's row alone: an account marked deleted
with its rows still there is a state the app cannot reach. The condition stays, as the rule's own
word for it; no check is written for a state nothing makes.
