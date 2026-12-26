# 0022. What follows the payment: Stripe's events, the seven days after a failed renewal, the owner's choice of "Made with Scena", and the line back when Pro ends

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, **no Stripe account exists**, and nothing here has reached Stripe's API: it is built and
  checked against the local stand-in for Stripe ([ADR 0021](0021-pro.md), Decision 12), which now
  sends its events too.
- **Date:** 12 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AE on 12 December 2026 ("Approve", to
  "Approve sheet AE: the switch, the failed-payment email and their words?"): the studio's "Made with
  Scena" row, the email when a renewal's payment fails, "Your plan" after the seven days, the Privacy
  page's sentence, and with it sheet AD's frame "A payment failed (item 21): seven more days" and the
  Terms' sentence approved with sheet AD; what approving it decided is in the sheet's list (on Pro
  the line stays until the owner switches it off, in the studio, and the change goes out with
  Publish; when Pro ends the line comes back by itself; one email of ours for a failed payment;
  after the seven days "Update your card" alone, never a second subscription beside an unpaid one;
  the two legal sentences); and, on 15 December 2026, the words and states the sheets do not draw
  ("Approve", to "Approve item 21's undrawn words and states?"; What the founder was asked). Claude
  as the implementer.
- **Scope:** [issue 37](https://github.com/ChronosSF/scena/issues/37) (plan §7.2, §2.7 and §10), with
  the badge switch of [issue 39](https://github.com/ChronosSF/scena/issues/39). It closes ADR 0021's
  Costs and risks: **Pro can be sold only once this is in.** Not part of it: custom domains and their
  14 days (item 22), the palettes (item 27), an email when Pro ends or a payment goes through, an
  admin's page of payments, refunds, USD, trials, coupons, and the Stripe account itself (What waits
  for the Stripe account, below and in ADR 0021's list).

## Context

Until now the app learnt of a payment only when the browser came back from Stripe's page (ADR 0021,
Decision 5), and a row was read again only on the way back from Stripe's pages or at a press. Stripe
tells an endpoint what happened by POSTing events to it. Its public pages on webhooks were read on 12
December 2026 (never its API, and there is no Stripe CLI here): an event is signed with the
endpoint's signing secret (`Stripe-Signature`: `t`, the Unix seconds, and one or more `v1`, the
HMAC-SHA256 in hex of `t`, a full stop and the body as sent; other entries ignored), delivery counts
any 2xx as done and anything else as a failure, retried with growing waits for up to three days in
live mode, events can come more than once and in any order, and Stripe advises remembering each
event's id and reading the object from the API for its state now. What those pages left unsaid is
listed in What waits for the Stripe account, to be checked against a real test-mode account.

## Decision 1: an event is a pointer, not the truth

The row stays "written only from what Stripe answered" (ADR 0021, Decision 1). Once the signature
holds, the body gives the event's id (`evt_…`), its type, whether it is of live mode, and the id of
the object it is about (`data.object.id`), held to that object's shape (`billing/stripe.ts`,
`eventIn`: `cs_test_`/`cs_live_` for a payment page, `sub_` for a subscription, `in_` for an invoice);
**nothing else of the body is read**, and that object is read again from Stripe with the pinned
version (`2026-11-18.endive`): a payment page with its subscription (the way back's own request,
`session`), a subscription (`subscription`, as `readSubscription` reads one), and, new, an invoice
(`GET /v1/invoices/{id}`, `invoice`: its customer and its subscription at
`parent.subscription_details.subscription`, as versions from 2025-03-31 put it; the subscription is
read again, and its status is the rule). Read again, an event
sent twice, two in the wrong order and one whose body is in another version's shape all end in what
Stripe says now. The mode and the type are read because they decide whether anything is asked at all;
they are signed with the rest of the body.

## Decision 2: the route

`POST /webhooks/stripe` (`app/webhooks/stripe/route.ts`, `WEBHOOK_PATH`), the endpoint's address at
Stripe being the app's origin and that. No session guards it, no browser uses it, and it answers in
this order (`billing/webhook.ts`, `received`):

1. **Not set up** (no billing, or no signing secret): 503, said in the log, so that Stripe sends it
   again once the server is.
2. **The body** read as bytes before anything parses it, at most `BODY_MAX` (256 KiB; an event of
   the five is a few kilobytes): a longer one is refused unread, 413.
3. **The signature**: `Stripe-Signature` split at commas and at each entry's first `=` (no regular
   expression that could take a long header two ways; 4,096 characters at most), one `t` of digits
   and every `v1` of 64 lowercase hex digits, others left alone, a second `t` refusing it; the
   HMAC-SHA256 of `t`, `.` and the bytes, under the signing secret, compared with **every** `v1` in
   constant time (`timingSafeEqual`, no early exit), and `t` within **five minutes of now, either
   way** (Stripe's libraries' tolerance; never none). Otherwise 400 with an empty body: the route
   tells nobody who cannot sign anything, and the log says only that a signature did not hold.
4. **The body an event** (`eventIn`): otherwise 400, said in the log.
5. **Its mode the key's** (`livemode` against `sk_live_`/`sk_test_`): otherwise 200, not handled,
   said in the log (with test and live endpoints' secrets apart, only a misconfiguration gets here).
6. **One of the five types**: otherwise 200, not handled; one of them naming no object of its kind,
   400, said.
7. **Handled before** (`stripe_events`, Decision 3): 200, and Stripe is not asked.
8. **Its handler** (Decision 4): Stripe read, the row written with the event's id in one
   transaction: 200; Stripe or the database not answering: 500, nothing recorded, so that Stripe
   sends it again.
9. **After the answer** (`next/server`'s `after`): what is slow and can wait, the email (Decision 6)
   and the line put back on the page (Decision 12), so that Stripe is answered before them; either
   failing is logged and the change stands.

The answer is the same whether or not what an event points at is an account's: the route is no way
to learn whether an account or an id exists. **The fourth variable**, `SCENA_STRIPE_WEBHOOK_SECRET`
(`whsec_` and letters and digits), is read with the other three by `billing/config.ts`, its faults
said by its name and never its value, and **billing is set up only with all four**: a deploy cannot
sell Pro without hearing what happens to it. The secret is the HMAC's key in `billing/webhook.ts`
alone and in no log, error, answer or page (`test/boundary.test.ts`; `pnpm verify:web`: the server's
log and everything a browser was sent). **The proxy** runs in front of the route as in front of every
request: it renews no session (there is no cookie), its policy header is nothing to a request no
browser makes, and it passes the body on as it came, which `pnpm verify:web` holds (the stand-in's
events are written as Stripe writes them, two spaces and its own order of keys, and a parsed copy
written again would not be signed). So nothing else needs to know the path.

## Decision 3: each event once

`stripe_events` (migration 0019): the id of each event handled and when, nothing of an account. It is
written **inside the transaction of the row's write** (`packages/db`, `noteSubscription`, `event`): a
second delivery finds it and writes nothing (`seen`), and a write that fails rolls the id back with
it, so an event recorded as handled always did its work. The route asks first whether the id is
there (`eventHandled`), so that a retry asks nothing of Stripe. An event whose work writes nothing
(it points at no account's subscription) is not recorded: sent again, it is read again and does
nothing again. **Kept 30 days** (`EVENTS_KEPT_DAYS`), longer than Stripe goes on retrying one (three
days) with room for one sent again by hand, and removed by the nightly job (`forgetEvents`); since
every event is read again from Stripe and the grace, the email and the records are each written once
by the state they change, one sent after that changes nothing either.

## Decision 4: the five handlers

Each a rule tested without a database or the network (`test/webhook.test.ts`), as `billing/pro.ts`
is. Every write of a row's subscription asks for the seven days to begin at the moment of hearing,
and the row's rule decides (Decision 5), so that **whichever event first finds a renewal's failure
begins them**: Stripe keeps no order among its events, and the subscription's `past_due` often comes
before the invoice's failure. What follows the answer is **one rule for the five**
(`billing/webhook.ts`, `afterWrite`): the write began the seven days (`plan.payment-failed`), the
email (Decision 6); the row as written makes the account Free (an end, the tries run out after the
seven days, a first payment not confirmed, `paused`), the page's line back (Decision 12), which does
nothing for a page that has it or was never published; a write that was another's (`seen`) or kept
out (`kept`, Decision 9), nothing.

- **`checkout.session.completed`**: the account is the page's `client_reference_id`, which must be
  an account that exists and is not being deleted (`getUser`); the page is held to the way back's own
  rule (`billing/pro.ts`, `sessionRow`, now shared): a subscription's, complete, its subscription its
  customer's, at one of the two prices, and either paid with its subscription paid for now, or not yet
  paid with its subscription waiting for its first payment (`incomplete`, Decision 8). This is what
  makes a person who paid and closed the tab Pro, and gives the deletion a customer to delete.
- **`customer.subscription.updated`** and **`.deleted`**: the row whose subscription it is
  (`accountOfSubscription`), read again and written (`readSubscription`, its customer the row's). A
  subscription that is not a row's (an older one, a second one, someone else's) is never written
  over a row by these; a second subscription is kept out of the row at its start (Decision 9).
- **`invoice.payment_failed`** and **`invoice.paid`**: the invoice read again for its subscription;
  of a row's subscription, that read again and written. The subscription's status is the rule, not
  the invoice's or why it was made: a renewal's failure leaves it `past_due` (the seven days, if no
  event began them), a first payment's leaves it `incomplete` (nothing), a payment leaves it `active`
  (the seven days end).

## Decision 5: the seven days

`grace_until` is set **once**, by the write of whichever of Stripe's events first finds the row's
subscription `past_due` or `unpaid` with no grace on the row, to seven days after **the moment this
server is told of it** (`GRACE_MS`, `account/plan.ts`, the one place the length is written): the
events come within seconds of the failure unless the endpoint was down, when Stripe's retries make
them hours late, in the customer's favour; the email then always promises seven days from when it is
sent. `unpaid` at first sight (the `past_due` before it never heard of) begins them too. **Only those
two statuses** have a grace (`packages/db`, `graceAfter`, the one rule): a first payment not yet
confirmed (`incomplete`) is never given seven days of Pro before anything was paid, and `paused` is
no failure. The pages' own reads of the subscription (the way back from the billing page,
"Continue to payment") and the nightly job's (Decision 12) ask for none: a failure they read first is
`owing` on the account page until the first event begins the seven days and sends the email.
**Never moved by a later attempt**: a write keeps the row's grace while its subscription is the same
and has one. **It ends** when the subscription is in any other status: paid for again (the invoice
paid, or Stripe's subscription event saying `active`), ended at Stripe (`canceled`,
`incomplete_expired`); and for a new subscription. "Your payment on
12 December" is worked out from it, `grace_until` less seven days, rather than kept beside it: one
column, already there. `planOf` reads it as before (Pro while it is ahead). Subscriptions Stripe keeps
trying past it are Free after it, by the clock (Decision 12).

## Decision 6: the email

One, when the seven days begin: **sent by the write that began them** (`recorded` is
`plan.payment-failed`), so once however many times the event comes; to the account's own address,
the one it signs in with, through `mailerOf` as the take-downs' emails go, replies to the address
they name; its words in one place (`billing/messages.ts`, `paymentFailedEmail`), sheet AE's to the
letter, its two days in UTC as email 4's are, the account page's address on the app's origin, and for
an account with no published page the paragraph's last sentence "Nothing in your studio changes.".
**The email service not answering**: as the take-downs do, logged without the address, and the seven
days stand; it is not tried again (the account page says the same thing). Without an email service
set up, the mailer's own line in the server's log names to whom and the subject, as theirs do.

## Decision 7: "You are on Pro. Thank you." once, whichever write came first

A column of the row, `thanked` (migration 0019), false for a new subscription: the way back says the
thanks when the payment page's subscription is the row's (written by it or by the event before it)
and **it is the first to turn `thanked` on** (`packages/db`, `thank`, one conditional update). A reload
finds it on and says nothing; an old page's address, its subscription not the row's, says nothing.
No cookie and no flag in the browser, as before (ADR 0021, Decision 5). Left out of the export as the
app's own bookkeeping.

## Decision 8: no second subscription beside one alive and unpaid

A subscription Stripe says is `past_due`, `unpaid`, `incomplete` or `paused` is alive and not paid
for (`account/plan.ts`, `unsettled`): Free after any grace, and **never offered a second payment**
(`offersPro`): `/pro` leads such an account to its account page, and "Continue to payment" reads the
row's subscription again first (as for a renewal, ADR 0021, Decision 7) and does the same. On the
account page (`planShown`): `past_due` or `unpaid` in the seven days, sheet AD's state; after them,
sheet AE's; with no grace begun (a failure read by one of the pages' own reads or the nightly job
before any event of it), "Update your card" alone; `incomplete`, the way back's drawn "Your payment
is being confirmed. Reload this page in a moment." as news with "Your plan" Free and nothing under it, as sheet AD's frame draws it; `paused`
(nothing here pauses one), "Billing and cancelling" and its note. Once Stripe says `canceled` or
`incomplete_expired`, plain Free with "See Pro". **The row is now written for a payment page complete
and not yet paid** (its subscription `incomplete`), which ADR 0021 chose not to: Stripe's events of
that subscription find their account by it once the payment is confirmed, and its being there is
what keeps a second payment from being offered beside it; `planOf` reads `incomplete` as Free, as
Stripe says.

## Decision 9: two subscriptions for one account

Two payment pages open at once and both paid: the row **keeps the one it has while that one is paid
for now** (`packages/db`, `noteSubscription`, `kept`, which applies to the way back as to the events),
the other is not written over it, and the server's log says so by the account's id alone
(`billing: account … paid for a second subscription beside its own, which is paid for; it was not
written over it, and is to be ended and refunded by hand`). **Nothing here ends it at Stripe**: a
request that stops a customer's subscription is a decision about money, the founder's, as returning
what it charged is; the founder ends it (or cancels it at its period's end) and refunds it by hand in
Stripe's dashboard. Stripe's "limit customers to one subscription" setting (ADR 0021, What waits, 5)
keeps it from happening for a customer Stripe already knows, which since this item is every account
that ever opened a payment page and came back. Once the row's has ended, the other goes over it as a
start.

## Decision 10: the owner's choice of the line

The choice is **the page's own optional field `hideBadge`** (`packages/scene`, `PageDocument`, an EXT
field as `copy` is; the validator takes `true` or no key, never `false`, so that "not chosen" has one
form and a page imported with `false` cannot show "unpublished changes" for ever): absent, the line is
there. So every existing
account starts with the line shown, and a page that never chose stays byte for byte as it was. The
stand-alone studio never writes it (it has no row), and its export is as before. The renderer still
reads `badge` alone. **The choice is part of the person's work**: switching it is a change of the
draft, saved by itself, and the tab then has unpublished changes (`drafts/autosave.ts`, `workOf`
compares without `badge` and with `hideBadge`). **What is published** is `asPublished(draft, address,
plan)` (`publishing/rules.ts`): the badge on Free whatever the draft or the request says, and on Pro
unless the page's choice is off; the plan is the server's (`planNow`, asked at each publish and each
render of "the version before" or a change of address), and a call without it gets Free's badge. On
Free the choice is kept in the page for when the account is on Pro again. **A page live without the
line on a Free account is never pointed at by a browser's step**: "the version before" and a change
of address point at a revision of the work at the address only if it has the badge, and otherwise
render it with it (`packages/db`, `ofWork` with `badge`). The comparison with what is published takes
the plan too (`asWork`): on Pro, the published page's choice is the one it was rendered with, so that
a page whose line came back when Pro ended, its owner on Pro again, has an unpublished change, and the
line goes with the next Publish, as the sheet says.

## Decision 11: the switch in the studio

The host gives the studio what it needs (`StudioProps.badge`, `StudioBadge`, as `StudioAddress`): the
line under the switch, and, held, the link after it; the studio knows nothing of plans, and draws the
row only where it is given one. The web app gives it for a signed-in person whose page the account
keeps (where Publish is), with the plan as the server read it when the studio opened (`studioAccount`,
`signedIn.pro`). `Switch` gains `disabled` and `describedBy`; a disabled switch's track is at
`--ui-off`, the theme's own dimming, and the link is the app's link in a line of text. **The Preview
does not show the line**: it is the demo render, whose foot says "Demo page. The links are
placeholders."; showing the line there would change the demo render, its stored snapshots and parity,
for a picture of a foot the studio's row already says; not cheap, so not done (ADR 0014, Costs and
risks, as the founder left it on 2 December 2026).

## Decision 12: when Pro ends, the line comes back by itself

The published page is a file at the edge, so it is rendered again: **the live work, the same in every
way but the badge**, at the page's address, uploaded and pointed at as a change of address renders the
live page (`packages/db`, `followPlan`; `publishing/decide.ts`, `followPlanFor`): no publish turn, no
Web Risk, the draft and its "unpublished changes" untouched, written as the same work (so no step of
"the version before"), and recorded as `page.follow-plan` with the revision before and after, so the
version history says what happened. A page live with the line, or not live, is left as it is,
nothing written and nothing told to the edge. It asks no plan: **the plan is asked once, by whoever
found the account Free**. (*Since issue 121* this and a change of address are one operation, `followLive` and
`renderedAgain`, whose third reason is the renderer's own change, and the file without the line is removed
by a later night's job: [ADR 0014](0014-publish-pipeline.md), "What issue 121 adds".) **When:** after the answer to any of Stripe's events whose write leaves the
row Free (`planOf`): an end (`customer.subscription.deleted`, or an update to `canceled` or
`incomplete_expired`), the tries run out to `unpaid` after the seven days, any event of the row's
subscription after them; and for an end only the clock brings (the seven days running out while
Stripe still tries, a period's end no event has told of) by the nightly job (`billing/nightly.ts`),
first in its run within the links' share, a few pages a night, over every live page rendered without
the badge whose account has paid. **The nightly job reads Stripe first**: a row that reads Free while
its subscription has not ended may only be late ("active" past its period's end before the
renewal's event is handled, the seven days over while the payment's event is on its way), so the
subscription is read again (`readSubscription`, the one way, which writes what Stripe says and so
mends an event lost for good), and the line goes back only if the account is still Free after it;
Stripe not answering, or billing not set up, and the page waits for the next run (`waiting`, the
reason in the log); a row that has ended is not read again. A render that fails at the event is the
nightly job's too. **The longest wait** for the clock's ends is a day from the seven days' end (the
job's schedule, once a night), and a night more for each run that could not reach it or Stripe;
Stripe's ends are at once (seconds, the event's delivery and a render). The other way, back on Pro,
nothing is rewritten: the line goes again with the owner's next Publish (Decision 10).

## Decision 13: the record of what was done

`audit_log`, target `plan:pro`, with the row in its transaction, nothing of Stripe's references, as
ADR 0021's (`packages/db`, `planChange`, `recordLapses`):

| When | Action | Details |
|---|---|---|
| a renewal's payment failed, the seven days begun | `plan.payment-failed` | `{ "until": "2026-12-19" }`, the day they end, in UTC |
| the seven days over, still unpaid (by the nightly job, once a grace) | `plan.lapse` | `{ "on": "2026-12-19" }` |
| paid for again after a failure | `plan.recover` | `{}` |
| the subscription ended at Stripe (cancelled at its period's end, the tries run out, ended by hand) | `plan.end` | `{}` |
| a first payment not yet confirmed, confirmed | `plan.start` | `{ "every": "year" }`, as any start |
| the page given its line back | `page.follow-plan` | `{ "from": <revision>, "to": <revision> }` |

A subscription that never had its first payment and expired records nothing: it was never Pro. They
appear in the export's activity in their place, as `plan.start` does.

## What the founder was asked

Every word on screen and in the email is sheet AE's or sheet AD's but these, each made from the drawn
words and the app's own. The founder was shown the six rows and what is told, not asked, and
answered **"Approve"** on 15 December 2026, to "Approve item 21's undrawn words and states?":

| Where | Words | Made from |
|---|---|---|
| "Your plan", a payment failed with no grace begun yet (read on the way back from the billing page, at "Continue to payment" or by the nightly job before any of Stripe's events of it; the first event begins the seven days, seconds) | the tally "Free" and "Update your card" alone, no sentence | sheet AE's state after the seven days, its sentence left out: no day to name |
| "Your plan", a subscription `paused` (nothing here pauses one) | the tally "Free", "Billing and cancelling" and its note | sheet AD's Pro state's button and note |
| "Your plan", the first payment not yet confirmed, on any load | "Your payment is being confirmed. Reload this page in a moment." as news, "Free", nothing under it | sheet AD's frame, said on every load where it was said on the way back alone |
| The studio's row, to a screen reader | the switch named "Made with Scena", its line its description | the sheet's note |
| The export's activity | `plan.payment-failed` `{ "until" }`, `plan.lapse` `{ "on" }`, `plan.recover`, `plan.end`, `page.follow-plan` `{ "from", "to" }` | the record's own names (Decision 13) |
| The email's days | in UTC | email 4's choice ("Add UTC"), for days alone; the account page's are the server's (UTC on Vercel) |

**Told, not asked:** the line comes back at once at Stripe's events, and within a day for the clock's
ends, once Stripe confirms the account is Free (Decision 12); a second subscription is not ended by
the app (Decision 9); the Preview does not show the line (Decision 11); "the seven days" count from
when this server hears of the failure, by whichever event comes first, and `unpaid` at first sight
begins them too (Decision 5).

## What waits for the Stripe account

Added to ADR 0021's list (its item 7):

1. **The webhook endpoint**, in test mode first: its address, `https://app.scena.example/webhooks/stripe`
   (the app's own host), listening to exactly the five events (`checkout.session.completed`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
   `invoice.payment_failed`), on the pinned version `2026-11-18.endive` if an endpoint can name one
   (the pages do not settle whether an event's body follows the endpoint's version or the account's;
   nothing here reads the body but ids); its signing secret as `SCENA_STRIPE_WEBHOOK_SECRET` on Vercel,
   a server variable, never `NEXT_PUBLIC_`.
2. **The retry schedule for failed payments** (Smart Retries, or a fixed one): recommended, Stripe's
   default for new accounts (up to 8 tries within 2 weeks), so that Stripe keeps trying after the seven
   days of Pro and the person can still pay what is open.
3. **What happens when the tries run out**: recommended, **cancel the subscription**: Stripe's event
   then ends it, the account page says plain Free with "See Pro" and a new payment is possible. Marking
   it `unpaid`, or leaving it `past_due`, keeps the account on "Update your card" alone for good, with
   no way to buy Pro again but paying what is open (Decision 8).
4. **Stripe's own emails** about a failed payment, if the account sends any (an account setting, by
   the pages read; its name to be seen there): recommended **off**, since ours says it with the days
   the app keeps, and the sheet decided one email of ours; the receipts stay on (ADR 0021, What
   waits, 5).
5. **The Customer Portal** lets a customer with a `past_due` or `unpaid` subscription pay what is open
   and change the card (Stripe's pages say so; to be seen).
6. **"Limit customers to one subscription"**, if the account has it (Decision 9).
7. **The ways to pay on the payment page: cards alone.** A delayed way to pay (a debit that confirms
   days later) completes the payment page unpaid and then sends
   `checkout.session.async_payment_succeeded` or `…_failed`, which are not among the five: with cards
   alone they cannot happen. Which ways the page offers is a setting of the account (the Dashboard's
   payment methods), to be left at cards until those two events are handled.

**To check against a real test-mode account**, each named because the pages did not say it: the
request's time limit as a number (the route answers after Stripe's reads and the database, a few
seconds; the email and the render come after the answer); the retry schedule's steps; whether Stripe
emails the customer itself by default; `data.previous_attributes` (unread here); `GET
/v1/invoices/{id}`'s answer beyond `customer` and
`parent.subscription_details.subscription`; that a renewal's failure makes the subscription `past_due`
and moves its period on, as the stand-in does; that changing the card alone at the portal tries the
open invoice at once (if not, the person pays what is open there); the event's `livemode`; the order
in which `invoice.payment_failed` and `customer.subscription.updated` arrive (either is handled); and
that `Stripe-Signature` carries `v0` and other entries the parser leaves alone. **The check to run
then**: ADR 0021's, and with the endpoint set up: pay and close the tab before the way back (Pro on
the account page); pay and come back (the thanks once); cancel at the portal and do not come back
("Pro until"); with Stripe's test clock, advance past a renewal (the end moved on), and past a renewal
with a card that fails (the account page's seven days, the email once; then pay what is open; then let
the days run out and run the nightly job: the line back; then let the tries run out: plain Free); and
resend an event from the dashboard (nothing changes).

## Costs and risks

- **The clock's ends wait for the nightly job**: a Free page can show no "Made with Scena" for up to a
  day after the seven days end, or after a period ends that no event told of. Without the job set up,
  until the owner publishes. **The job asks Stripe** once for each page without the line whose
  account reads Free and whose subscription has not ended (one GET, within the links' share of the
  run; a few pages a night); Stripe down, those pages wait a night.
- **Between deciding and rendering**: the account found Free (by an event's write or the nightly
  job's read) and a payment written in the second before the render, the line can go back on a page
  of an account on Pro again; it stays until the owner's next Publish, which the studio then shows as
  an unpublished change (Decision 10).
- **A second subscription** is said in the log and left at Stripe for the founder (Decision 9). Once
  the row's own subscription has ended, no event takes the second into the row by itself (an event
  finds a row by its own subscription alone, the second's is no row's, and its payment page's event
  was recorded as handled when it was kept out): the account reads Free while Stripe charges the
  second, until the founder ends and refunds it, as the log line asks.
- **The seven days count from this server's hearing**: an endpoint down for a day gives a day more.
  A failure read first by one of the pages' own reads or the nightly job leaves the account Free
  (`owing`) until the first event of it begins them.
- **An event the app cannot read** (a type of the five whose object is not of its kind) is refused
  with 400, and Stripe retries it for three days and then may disable the endpoint: that is meant to be
  seen in Stripe's dashboard, not swallowed.
- **The email is not tried again** when the email service fails; the account page says the same.
- **The studio's row reads the plan when the studio opens**: an account that becomes Pro or Free while
  the studio is open sees the row as it was until it opens again; what is published is the server's
  plan at the moment of the publish, whatever the row showed.

## Checks

`pnpm test`: `apps/web/test/webhook.test.ts` (the signature to the letter: the string signed, hex,
several `v1`, unknown entries, none, a wrong one, `t` too old and too new, a body changed by a byte or
written again, no header, one too long; `eventIn`; the route's answers in their order; each handler
and each refusal; `incomplete` and `paused` never given a grace; an event twice; two in the wrong
order; the seven days on a clock the test moves: day 0 Pro with the grace and one email, day 6 Pro, day
7 and a moment Free with the line due back, paid on day 3 instead, the tries run out to `canceled` and
to `unpaid` (the line back at the event); the subscription's event first or the invoice's, and
`unpaid` at first sight, each beginning the seven days with one email; the nightly part reading
Stripe first (renewed, ended, paid after the seven days, Stripe down); `planOf`, `planShown` and
`offersPro` over all of it; the email to the letter, both forms; the thank-you once whichever write
came first; `asPublished` on Free and on Pro; the nightly part; and the stand-in's events, signed over
the bytes as sent); `apps/web/test/billing.test.ts` (the fourth variable; `startPayment` for each
status alive and not Pro; the way back writing the unpaid row, the thanks by `thank`, a second
subscription kept out); `apps/web/test/drafts.test.ts` (the switch a change; on Pro, the line back an
unpublished change); `apps/web/test/pipeline.test.ts` (on Postgres: on Pro the line off, Free with it,
Pro ended and the line put back as the same work, recorded; the version before on Free never a
revision without the line); `apps/web/test/legal.test.ts`, `boundary.test.ts`, `account.test.ts` (the
export walked), `takedown.test.ts` (the nightly route's `plans`), `session.test.ts` (the studio's
plan); `packages/db/test/billing.test.ts` (the event once and rolled back with a failed write, the row
kept from a second subscription, the grace once, never moved, ended by a payment, only for `past_due`
and `unpaid`, the thanks once, the lapse once, old ids forgotten); `packages/scene/test/scene.test.ts`
(`hideBadge` true or no key); `packages/studio/test/host.test.ts` (the row). `pnpm verify:web`:
`tools/webhook-checks.ts` (see its header) and `tools/pro-checks.ts`; `pnpm verify:studio` (no row in
the stand-alone studio); `pnpm shots` (the inspector's row on Pro and on Free, "Your plan" in the seven
days and after them).

## Considered and not taken

- **Trusting the event's object** (its status, its period): out of order, twice, or in another
  version's shape, it would write a state Stripe no longer has; a read is one request.
- **Answering before any work** (and doing it all after): a failed read or write after a 200 loses the
  event for good. The essential work is done first; the email and the render after.
- **The seven days begun by `invoice.payment_failed` alone, a renewal's by its `billing_reason`**:
  Stripe keeps no order among its events, and the subscription's `past_due` handled first would
  leave a paying account Free, its stats at 7 days and its line put back, for as long as the
  invoice's event is late; the subscription's status says the same thing, whichever event reads it.
- **The nightly job deciding from the row alone**: a row is late whenever its news is, and the line
  would go back on a paying account's page until its next Publish; one GET a page is cheap.
- **The grace from the invoice's or the event's `created`**: more body read, or a day off for a renewal
  made in the evening; the moment of hearing is exact to within the delivery and never in the past.
- **A column for the failure's day**: worked out from `grace_until` instead.
- **The thanks by a marker in the events' table** (the payment page's id): pruned after 30 days, it
  would thank again; a column of the row is never pruned and resets with a new subscription.
- **The choice as the draft's `badge`**: every existing draft and every page the studio makes has
  `badge: false`, which would read as "line off" on Pro, and the export would carry the plan's badge.
- **The choice as a column of `pages`**: no part of the work, so no "unpublished changes", and a save
  path of its own.
- **Ending a second subscription at Stripe by itself**: a decision about money that is the founder's
  (Decision 9).
- **Putting the line back on every live page without it at the nightly job**: pages a development
  machine published before item 7 have none and no subscription; the job looks only at accounts that
  have paid (`pagesWithoutBadge`).
