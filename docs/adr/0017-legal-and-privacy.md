# 0017. Legal and privacy: the Privacy and Terms pages, the links to them, what the Privacy page says of the code, and the account page with the export and the deletion


- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare, Google, Resend or Vercel.
- **Date:** 8 December 2026
- **Deciders:** Vittoria (founder), who on 8 December 2026 approved the design (sheets U to X,
  "Approve") and the two texts shown with it; answered that who runs Scena and where privacy
  requests go are given "Later, before launch" ("The pages are built with those three things kept
  in one place and clearly marked as missing; the pull request says they must be filled in before
  the site goes live."); and, once the Privacy text had been checked against the code, approved five
  corrected sentences ("Approve") and chose to leave the reporter's address out of email 3 ("Leave
  it out of the email"); and, once they were built, approved the two pages as built, the browser
  tabs' titles, the brackets for a single missing detail, `pnpm legal`'s line and sign-in's two links
  underlined as well as coloured ("Approve", Decision 9); and, for item 12b the same day, answered
  the download ("Add two, say the third", Decisions 5 and 11), the phone's top bar ("Account icon",
  Decision 10), email 4's time ("Add UTC", Decision 14) and the words the sheets do not draw
  ("Approve", Decision 16); and, for item 15 on 10 December 2026, approved the Privacy page's
  sentence on what a published page counts ("Approve") and decided that a page counts a visit
  whether or not the browser sends Global Privacy Control or Do Not Track ("Count anyway",
  Decision 5's table and the note under it); and, for item 16 the same day, approved the Privacy
  page's new wording, which adds a visitor's country to each count ("Approve", Decision 5's table
  and the note under it); and, for item 17 on 11 December 2026, approved the Privacy page's line
  on how long the counts are kept, the account page's sentence on the file and the download's daily
  counts ("Approve", Decision 5's table and the note under it, Decision 16); and, for item 19b the
  same day, approved with sheet AC the Privacy page's four lines on a page's two times ("Approve",
  Decision 5's table and the note under it); and, for item 20 on 12 December 2026, approved with
  sheet AD the Privacy page's and the Terms' words for Pro, and the account page's sentence on the
  file and its deletion's sentence for an account on Pro ("Approve"; Decision 5's table and the note
  under it, Decisions 11 and 12; [ADR 0021](0021-pro.md)), and the same day the Privacy page's
  sentence on the email address Stripe is given, added in item 20's review, with the export's keys
  for the plan ("Approve", to "Approve item 20's undrawn words and the added Privacy sentence?";
  Decision 5's table, ADR 0021); and, for item 21 the same day, approved with sheet AE the Privacy
  page's sentence on Stripe's telling of payments and the email, and the Terms' sentence on a failed
  payment approved with sheet AD, now true of the code ("Approve"; Decision 5's table and the note
  under it; [ADR 0022](0022-webhooks.md)); with Claude as the implementer
- **Scope:** [issue 27](https://github.com/ChronosSF/scena/issues/27), "Terms, privacy policy,
  cookie-free statement, account export and deletion" (plan §1, "Legal and privacy"; §7.1), in two
  pull requests. The first, item 12a (Decisions 1 to 9): the Privacy and Terms pages (sheet V),
  and the links to them (sheet W, but for the studio's top bar): under every one of the app's
  pages, at sign-in, and at the foot of a published page, with the Worker's redirect; and, from the
  check of the Privacy text against the code, email 3 without the reporter's address. The second,
  item 12b (Decisions 10 to 16, and the table of Decision 5 brought up to date): the account page,
  the studio's link to it, the export, the deletion and its email (sheets U, W and X).

## Context

The plan asks for a privacy policy and terms before launch, a cookie-free statement for published
pages, and an account's export and deletion. The founder approved the design and two texts written
from what the product does today, in plain words, not yet read by a lawyer
(`tools/out/approved-design/legal-privacy.md` and `legal-terms.md`). The texts say things of the
code: a privacy policy that the code contradicts is worse than none. So each sentence of the Privacy
text was checked against the code before the pages were built (Decision 5); five sentences did not
hold, and one thing the code did made a sixth untrue; the founder corrected the five and chose what
the sixth needed (Decision 6).

## Decision 1: one home for each text, and one piece that draws either

`apps/web/legal/texts.ts` holds both: `PRIVACY` and `TERMS`, each a title, the day it was last
changed, "In short" and its three, and the sections, a section's body its paragraphs and lists. A
sentence that names the operator (who runs Scena, where to write) holds a marker in its place,
which the page fills (Decision 3). `apps/web/app/_ui/LegalPage.tsx` draws either in the shell's
wide card; `app/privacy/page.tsx` and `app/terms/page.tsx` are a line each. Each text is its draft
to the letter, without the note at the draft's top (Decision 4 for the words in brackets).

- **Why a module, not the drafts' markdown.** No markdown library (no new dependency), and a reader
  of our own for a subset of it would be code to keep beside the words; a file read at run time is
  one more thing a Next.js server build has to trace and ship. A typed module is compiled with the
  app, and what it can hold (a paragraph, a list, a detail) is all the drawing knows.
- **The hosts are written as the drafts write them**, `scena.example` and `app.scena.example`, not
  taken from `ADDRESS_PREFIX`: a change of host changes what a legal text says, which is to be a
  change of the text, with its date. They are placeholders, as the operator's details are, and
  `pnpm legal` lists them while the texts name them (Decision 3; What the deploy has to set up, 3).
  Taking them from where they are kept was the other way: the public host is `ADDRESS_PREFIX`'s, but
  the app's is configuration (`SCENA_SITE_URL`, the Worker's `APP_ORIGIN`), which a page of no
  sign-in does not have, and the test of the words would then read a host made up of two.
- **Rendered on the server, open to anyone**: no sign-in, no cookie, nothing asked of the database;
  in search indexes (no `noindex`), as a policy is meant to be found.
- **Each page's words are held to the letter** by `apps/web/test/legal.test.ts`, which reads them
  from the elements the page is made of (never from markup) and compares them with the draft
  written out in the test: a later change of either is made in both, deliberately.

## Decision 2: the day each text last changed, kept beside it

`updated: "8 December 2026"` in each text, printed as "Last updated on 8 December 2026." under the
title (the drafts' "[date]"). Words, not a `Date`: the page says a day, the same in every time zone.
The Privacy page's last section promises that the date changes when the page does; nothing in code
enforces it, the test of the words sits beside it.

## Decision 3: the operator's three details, kept for later, and how their absence is seen

`apps/web/legal/operator.ts` is the one place: `OPERATOR = { name, postalAddress, privacyEmail }`,
empty today ("Later, before launch").

- **Said in brackets where missing**, as the drafts say them (`detailWords` in `texts.ts`): both
  of who runs Scena missing, the draft's own "[name of the person or company, and its postal
  address]"; one of the two, that one alone in brackets ("Pia Morandi, [its postal address]");
  where to write, "[the address privacy requests go to]", and once given, the address as a link to
  write to it.
- **Listed in one line by `pnpm legal`** (`tools/legal.ts`), for a person to run before launch:
  `Missing before launch, in apps/web/legal/operator.ts: name of the person or company, its postal
  address, the address privacy requests go to.`, and with it, while either text still names a host
  under `.example` (`hostsIn`, which reads every word the page shows of a text), `Missing before
  launch, in apps/web/legal/texts.ts: the real hosts in place of scena.example and
  app.scena.example.`; "Nothing is missing…" only when neither is (`launchLine`). It exits 0 either
  way: a listing, not a check. No test fails on a detail filled in one way or another (the founder
  asked for none), and the build does not fail on a missing one: previews and every machine build
  with them empty. `apps/web/test/legal.test.ts` holds the line's words and what the scan finds.
- A change of a detail, or of a host, is a change of both texts: their date changes with it.

## Decision 4: the other words in brackets

- **"[date]"**: Decision 2.
- **"[16]" and "[Italian]"** in the Terms: built as 16 and Italian, for the lawyer to confirm (Open
  questions).
- **"[Where each keeps the data, to fill in when the accounts are set up.]"**, the last line of the
  Privacy page's "Who else handles the data": left out of the page until the accounts exist (What the
  deploy has to set up, 2).

## Decision 5: every sentence of the Privacy page, and what in the code holds it

Checked on 8 December 2026, against this branch and the local stack (Supabase's GoTrue v2.197.0),
and brought up to date by item 12b the same day: the sentences about the account page, the export,
the deletion, the hold and the record are now held by the code of Decisions 10 to 15, said in their
rows ("12b"). Nothing is deployed: where a sentence holds only if the deploy leaves a setting as it
is, What the deploy has to set up says which.

| The page says | What holds it |
|---|---|
| A published page sets no cookies and keeps nothing about who visits it (In short); a page at scena.example sets no cookies, stores nothing in your browser | No answer of the Worker sets a cookie: every header is its own (`apps/edge/src/worker.ts`), and `apps/edge/test/worker.test.ts` asserts no `Set-Cookie` on every answer it sees. The page's runtime uses no storage and no cookie (`packages/renderer` names neither); since item 15 it sends its beacons (next rows), to its own origin alone, which a publish's policy allows (`connect-src 'self'`) and every other render's does not (`default-src 'none'`, no `connect-src`). In Chrome: `pnpm verify:edge` (no cookie), `tools/takedown-checks.ts` (the visitor's browser holds no cookie after the page, the report page and the Privacy page). Deploy: 4 |
| …and does not record your IP address or anything else that could tell you from another visitor | The Worker writes one thing: since item 16, for each beacon from a browser, one data point in Analytics Engine, of the page's id, the kind, the link's slot or the referrer's host and the viewport's class, and the country, which it also logs as one line ([ADR 0013](0013-edge-worker.md), Decisions 13 and 14); and since item 19b, for each load's times, one data point of the page's id and the two times alone, in a dataset of their own, logged the same way ([ADR 0020](0020-speed-for-visitors.md), Decision 3); KV and R2 it only reads (`Env`), and since issue 117 a read that fails is one line of its log, of the address's or the file's key, what the failure said and a pointer's age, and nothing of the visitor's. The tag a page is served with since then (`ETag`), which a browser keeps with its copy and sends back to ask whether it is still the page, is the version's, the same for every visitor, compared and kept nowhere ([ADR 0013](0013-edge-worker.md), "What issue 117 adds"). Never the request's address (the Worker does not read it: the country is Cloudflare's `request.cf.country`, and nothing else of `request.cf` is read, which `apps/edge/test/worker.test.ts` holds by watching what is asked of it), its user agent (read to drop a bot's, kept nowhere: the same test), its other headers, the revision, or its body as it came (`pnpm verify:edge`). Analytics Engine stamps each point with the time it was written. A host, one of three classes and a country tell no visitor from another, nor do two times. The page asks nothing of anyone else. Deploy: 4 |
| It does count how often it is seen and which of its links are followed, noting with each only the country you are in and, with each view, the site you came from (not the page you were on) and the rough size of your screen: a phone's, a tablet's or larger (item 15, approved by the founder on 10 December 2026; changed for item 16 on 10 December 2026, "noting with each only the country you are in and, with each view", approved by the founder the same day) | The runtime of a page published since item 15 sends a view once for a load, when it is first shown, and a click for each of its links followed, the panel's button or the plain list's (`packages/renderer/runtime/runtime.ts`; plan §6.4). A view carries the referrer's host alone (`URL.hostname`: no path, no query) and the viewport's class, one of three (`VIEWPORTS` in `@scena/scene/beacon`: under 600 px, under 1024, wider); a click carries the link's slot. Both carry the page's and the revision's ids, and nothing else. `pnpm verify:runtime` (the bodies as the server takes them, the referrer given whole); the demo pages, an export and every other render send nothing. Since item 16 the Worker adds to a view and a click alike the country (`countryOf` in `apps/edge/src/worker.ts`: two capital letters, not `XX`; Cloudflare's `T1` for Tor and anything else, none), and writes each as one data point in Analytics Engine, the revision left out; a known bot's beacon, and one whose user agent is missing or is not a browser's, is written not at all ([ADR 0013](0013-edge-worker.md), Decision 14; `apps/edge/test/worker.test.ts`; `pnpm verify:edge`, which shows headless Chrome's and curl's dropped) |
| The page's owner sees these counts added up: by day, and by link, site, size of screen and country (added for item 18 on 11 December 2026, approved by the founder the same day) | The stats page (`app/stats/page.tsx`; [ADR 0019](0019-stats-page.md)) shows the signed-in account its own page's counts alone, found from the session, never from the address (Decision 4): each day's views and clicks, each link's clicks, and on Pro its views by site, by screen class and by country, over the range; never a visit by itself, a time of day or anything else of a point. Where the counts are kept and how long is the rows below |
| It also times how long it took to appear and how long it took to respond to you, and sends us those two times with nothing else about you; only we see them (added for item 19b on 11 December 2026, approved by the founder the same day with sheet AC, "Approve") | The runtime of a published page measures its largest-contentful-paint and its slowest interaction and sends them once, as the page is first hidden, to its own origin, with the page's id and nothing else (`Times` in `@scena/scene/beacon`: `p`, `l`, `i`; `packages/renderer/runtime/runtime.ts`), the view's gate deciding (a demo, an export, the Preview, a file, no `sendBeacon`: nothing); `pnpm verify:runtime` takes the bodies as sent. The Worker (`beaconOf`, `apps/edge/src/worker.ts`) takes the id and the two times, each held to its rule, drops a bot's, reads nothing of `request.cf` for them, the country included, and writes `{ indexes: [page], doubles: [lcp, inp] }` to `scena_speed` (`apps/edge/test/worker.test.ts`: no country, referrer, device, agent or address in the point or the line, `cf` not read; `pnpm verify:edge`). "Only we see them": `/admin` alone reads them (`stats/speed.ts`), the admin's page, every page's together; the stats page reads `scena_beacons` alone (`stats/read.ts`), and an owner is shown no time ([ADR 0020](0020-speed-for-visitors.md)) |
| It loads nothing from other companies | A publish renders with the typefaces from the page's own origin (`publishing/decide.ts`, `fonts: "/fonts/"`); the page's own policy allows fonts from there, images as `data:`, styles inline and its one script by hash; the Worker's header allows `'self'` alone. `pnpm verify:edge`: no other origin in Chrome. Deploy: 4 |
| The servers that deliver the page see your IP address while they answer…, and work out your country from it; we do not keep the address (changed for item 16 on 10 December 2026, from "; we do not keep it", approved by the founder the same day) | Cloudflare works the country out from the connection before the Worker runs, and gives it as `request.cf.country`; the Worker reads that alone, never the address, and keeps the country in the data point (the two rows above). Cloudflare's own request logs are kept only where a Logpush job or Workers Logs is set up. Deploy: 4 |
| If you report a page, we keep what you type: the reason, your words and, if you give one, your email address | `reports` keeps the reason, the words, the address and when (`packages/db/src/schema.ts`: "Nothing else of a reporter is kept"); `reportFor` keeps only what was typed; the report page sets no cookie (`tools/takedown-checks.ts`); the server's log names no reporter's address or words (`apps/web/test/report.test.ts`) |
| The page's owner never sees them | Nothing an owner is shown reads `reports`: emails 1 and 2 carry the take-down's own reason (`EMAIL.checked`, `EMAIL.held`), and so do the studio's strip and hint; `/admin`, the one reader, is the admin's alone |
| We remove your email address once the report is settled; a reporter's email address: until the report is settled | Closing a report, by a take-down or a dismissal, takes the address out of the row, and the database's rule holds it (`reports_closed_rule`; `packages/db/test/db.test.ts`). **And email 3 no longer carries it** (Decision 6): `EMAIL.reported` takes no address (`report.test.ts`, `takedown.test.ts`, `tools/takedown-checks.ts`). The reporter's words stay in the email, in the founder's mailbox and Resend's record |
| For an account we keep your email address, your page, and the few things signing in needs (In short); we keep your email address, the page you make, each version you publish, and a record of what you did when | `users.email`; `pages.draft`; `page_revisions` and their files in R2 (`p/<page>/<revision>.html`, `.png`); `audit_log`: `handle.choose`, `handle.change`, `handle.release`, `page.publish`, `page.unpublish`, `page.publish-before`, `page.follow-address`. Kept beside them: when the account was made and last seen (`users.created_at`, `last_seen_at`), the name Google gave (next row), the steps the app counts (below), a take-down's record (`pages.taken_down`), and the moments the limits count (`turns`; until issue 115 `publish_attempts`, a publish's alone): a publish's and a check of an address's for ten minutes, a change of address's for 30 days, each removed by that night at the latest, a check's without the address asked about. Supabase Auth keeps the account's sign-in: the address, when it was made and last signed in, each session (next rows). 12b: all of it until the deletion (Decision 12), which removes the sign-in with its sessions (Decision 13). Item 20: also an account's subscription (`subscriptions`, the row below on Pro) and, in `audit_log`, `plan.start`, `plan.cancel` and `plan.resume` ([ADR 0021](0021-pro.md), Decision 10), "a record of what you did when" whose examples in brackets name the page's alone, which stays true; the In short line names neither the plan nor Stripe's reference, as sheet AD left it, which the founder was told. Item 21: also `plan.payment-failed`, `plan.lapse`, `plan.recover`, `plan.end` and `page.follow-plan` ([ADR 0022](0022-webhooks.md), Decision 13), and the page's choice of "Made with Scena" (`hideBadge`), part of "the page you make". Item 22: "…, connected or removed a domain" (added on 15 December 2026, approved by the founder with sheet AF the same day): `domain.connect` and `domain.remove`, by the account, and beside them `domain.live` and `domain.disconnect`, by nobody, about its page, which the export holds as a take-down ([ADR 0023](0023-domains.md), Decision 12). Item 23b: also, for an account that asks, when it joined the list of people waiting to publish their own drawings (`users.waiting_since`), and its one question (`questions`: the key's hash, when sent, the answer and when), which the two sentences after the Stripe row say; the In short line names neither, as sheet AG left it ([ADR 0024](0024-gate-numbers.md)). Item 25: also the emails of an account's first days (`onboarding_emails`: which went and when, a reminder's stop link's key's hash) and when it stopped the reminders (`users.emails_stopped_at`), which the three sentences after the question's say; the In short line names neither, as sheet AI left it ([ADR 0026](0026-onboarding-emails.md)) |
| If you connect your own domain, we keep its name and give it to Cloudflare, which shows your page there and gets the certificate for it (added for item 22 on 15 December 2026, approved by the founder with sheet AF the same day, "Approve") | `domains` keeps the name, the page, Cloudflare's id for its hostname and what Cloudflare last said of it and when, when it was connected and last went live, the day of its 14 days and the end of its hold ([ADR 0023](0023-domains.md), Decision 1); in the export (`page.domains[]`, Decision 12; its keys, which the sheet does not draw, approved by the founder on 16 December 2026, "Approve"). The name goes to Cloudflare's custom hostnames API (`domains/cloudflare.ts`: a create with the name and `ssl` { method "http", type "dv" }, by which Cloudflare validates the name and issues its certificate, and reads, asks again and a delete by Cloudflare's id), nothing else of the account or the page; the Worker serves the page there from `d:{hostname}`. Not seen against Cloudflare (ADR 0023, What waits for the Cloudflare account) |
| You sign in with a link or a code sent to your address, or with Google, which then tells us your email address and the name on your Google account | `auth/actions.ts` (the email's link and code), `app/auth/google` and `app/auth/callback`; `profileFor` (`auth/profile.ts`) keeps Google's `full_name` (or `name`) in `users.display_name` (`test/profile.test.ts`). Supabase Auth keeps what Google sends with the identity: by GoTrue's Google provider, also the picture's address and Google's id for the account. **Not seen here**: Google is off on the local stack (Open questions) |
| Cookies on app.scena.example sign you in and keep you signed in. They are the only cookies we set | Every cookie the app writes goes through one `CookieJar` (`auth/supabase.ts`), from Supabase's client: the session cookie, host-only and HttpOnly (`auth/cookie.ts`), in pieces when long, set at sign-in, renewed in front of a page (`proxy.ts`, `auth/session.ts`), removed at sign-out; and, for Google alone, @supabase/ssr's code verifier (`<session cookie>-code-verifier`), set by `/auth/google`, gone at `/auth/callback`. Nothing else in the app sets one (no `cookies().set`, no `Set-Cookie` but the jar's). A visitor with no session gets none: `tools/legal-checks.ts` (none of the app's pages a visitor opens set one), `tools/takedown-checks.ts` (the report page), `tools/sign-in-checks.ts` (asking for an email sets none; the cookie's attributes). Deploy: 5 |
| Each time you sign in, our sign-in service notes the IP address and the browser you signed in from | Supabase Auth's `auth.sessions` keeps `ip` and `user_agent` for each session: all 3,152 sessions on the local stack have both. Its `auth.audit_log_entries` recorded no address locally (0 of 9,444); whether it notes them again when it renews a session was not seen (Open questions). 12b: the sessions go with the sign-in when the account is deleted (`tools/account-checks.ts`: no user, identity or session left at the stack) |
| When you publish, and once a day while your page is published, we send the web addresses of your links to Google's Web Risk service | At publish (`publishing/decide.ts`, `outside.unsafe(addressesToCheck(…))`) and in the nightly check, once in 20 hours for each live page (`publishing/takedown.ts`, `LINKS_CHECKED_EVERY_HOURS`); a change of address and "the version before" ask nothing ([ADR 0016](0016-abuse-controls.md), Decision 4) |
| Nothing else about you or your page goes with them | One request an address: the threat types and the address in the query, the key in a header (`publishing/outside.ts`); no page, account or handle |
| If your page is taken down, we email you to say why | Email 1 (the nightly check, `takedown.ts`) and email 2 (the admin, `takeDownFor`), with the links or the reason (`EMAIL.checked`, `EMAIL.held`; `test/takedown.test.ts`). Only once Resend is set up: with no key, the log says so and nothing is sent (ADR 0016, Decision 5). Deploy: 6 |
| If you buy Pro, you pay on Stripe's page: we never see your card's number (added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day, "Approve") | "Continue to payment" sends the browser to the address Stripe answered for a payment page, on Stripe's own hosts alone (`billing/stripe.ts`, `hostedPage`), where the card is typed; the app has no field for a card, asks Stripe for nothing that holds one, and holds every answer it reads to a shape with no card in it (the session's status and payment status, the subscription's status, period, price and customer: `billing/stripe.ts`; `test/billing.test.ts`). What the app sends Stripe: the account's email address (`customer_email`, the first time, or its customer's id after), its id as the payment's reference, the price, its own ways back, and Stripe Tax asked for ([ADR 0021](0021-pro.md), Decision 7). Not seen against a real Stripe account (ADR 0021, What waits for the Stripe account) |
| To open that page we give Stripe your email address (added in item 20's review on 12 December 2026, after "…your card's number."; approved by the founder the same day, "Approve") | `billing/stripe.ts`, `checkout`: `customer_email`, the signed-in account's address, with the first payment page an account opens; after it the account's customer at Stripe (`customer`), which Stripe made with that address. The account's id goes with it as the payment's reference (`client_reference_id`), which names nothing of the person; the sentence does not name it (`test/billing.test.ts`, the request to the letter; `tools/pro-checks.ts`, what the stand-in was sent) |
| We keep which plan you are on, until when it is paid, and Stripe's reference for you (the same) | `subscriptions` ([ADR 0021](0021-pro.md), Decision 1): which plan (`plan`, `every`, Stripe's `status`), until when it is paid (`current_period_end`, `cancel_at_period_end`), Stripe's reference for the account (`stripe_customer_id`) and for its subscription (`stripe_subscription_id`, which the account page reads again on the way back from Stripe's billing page: also a reference, "Stripe's reference for you" read as both), and item 21's `grace_until`; nothing else of a payment (no card, no address, no invoice). Written only from Stripe's answers (`packages/db`, `noteSubscription`); in the export ("your account and its plan", Decision 11); gone at the deletion with the customer at Stripe (Decision 12, step 3). Item 21: `grace_until` now written (the seven days after a renewal's failed payment), and beside it `thanked`, whether the way back has said its thanks, the app's own bookkeeping; and, in a table of their own, the ids of Stripe's events handled (`stripe_events`, 30 days), which name no account ([ADR 0022](0022-webhooks.md), Decisions 3, 5, 7) |
| Stripe tells us when a payment goes through or fails; if one fails, we email you (added for item 21 on 12 December 2026 after "…and Stripe's reference for you.", approved by the founder with sheet AE the same day, "Approve") | Stripe's events, signed and checked, read again from Stripe: `checkout.session.completed` and `invoice.paid` (a payment through), `invoice.payment_failed` (failed), and the subscription's own (`billing/webhook.ts`; `app/webhooks/stripe/route.ts`; [ADR 0022](0022-webhooks.md), Decisions 1 to 4). The email: one, when a renewal's payment first fails, to the account's own address through Resend (`mailerOf`), sent by the write that began the seven days, so once (`billing/messages.ts`, `paymentFailedEmail`; `test/webhook.test.ts`; `tools/webhook-checks.ts`, at the stand-in for Resend); with no email service set up, the mailer's line in the log and nothing sent, as the take-downs' emails (Deploy: 6). A first payment that fails on Stripe's page sends nothing: no renewal, and the person is on that page. Not seen against Stripe (ADR 0022, What waits for the Stripe account) |
| If you ask to be told when your own drawings can be published, we keep that with your account until you leave the list (added for item 23b on 16 December 2026 after "…if one fails, we email you.", approved by the founder with sheet AG the same day, "Approve") | Item 23b: `users.waiting_since`, one moment and nothing else: set by "Tell me when it can" in the studio's strip, the signed-in account's own press (`gate/actions.ts`, `joinTheList`, an action that takes no argument, the account the session's; `gate/list.ts`), kept as first set when pressed again, and cleared by "Leave the list", in the strip and in the account page's "Your data" (not drawn, approved by the founder on 16 December 2026, "Approve"), and by the deletion's mark (`deleteAccount`, Decision 12). No address is kept beside the account's own, and no email to the list is built. In the export (`account.list`, Decision 11); `/admin` counts the accounts on it and names none. `packages/db/test/gate.test.ts`, `apps/web/test/gate.test.ts`, `tools/gate-checks.ts` ([ADR 0024](0024-gate-numbers.md), Decisions 2 and 6) |
| Once your page has been online for 30 days, we email you one question about Scena; if you answer, we keep your answer with your account (same) | Item 23b: the nightly job's last part (`gate/question.ts`, `askQuestions`) asks an account whose page was first published 30 days ago or more (its first revision's `published_at`) and is published now, never before asked: its row in `questions` written first, then one email through Resend (`mailerOf`) to the account's own address, 25 a night at most; one row an account, for good, so never asked again; with no email service set up, nobody is asked. The row keeps the SHA-256 of the link's key (the key is in the email alone), when the email went, and the answer and when, given by a press on `/question/<key>` and changed by another (`answerFor`); opening the link records nothing. In the export (`account.question`); removed at the deletion's mark; no entry in `audit_log`; `/admin` counts the answers and the share "very disappointed" and names nobody. Not seen against Resend. A way to refuse it before it is sent is the lawyer's question (issue 112) ([ADR 0024](0024-gate-numbers.md), Decisions 3 to 6). Item 25: not asked of an account that stopped the reminders (`dueForQuestion`; the next row) |
| When you make an account we email you a welcome, and when your page is first published we email you where it is and how to share it. If your page is not published a day after you made your account, and again after three days, we email you a reminder. Each reminder has a link that stops the reminders and the one question; we keep that you stopped them with your account (added for item 25 on 17 December 2026 after "…we keep your answer with your account.", approved by the founder with sheet AI the same day, "Approve") | Item 25: the welcome for the sign-in that made the account alone (`settleSignIn`, `welcome`), "Your page is live" for the publish that wrote the page's first revision alone, with its address (or its domain while one is live) and the dialog's two ways into a bio (`publishFor`, `pageIsLive`), and the two reminders by the nightly job (`remind`): to an account made since this shipped whose page is saved and has no revision at all, from a day old and from three days old, each once, never past seven days, never two within 20 hours, and none once it stopped them (`packages/db/src/onboard.ts`, `dueEmails`, `claimEmail`); each through Resend (`mailerOf`) to the account's own address, its row written first (`onboarding_emails`, no entry in `audit_log`). Each reminder's last link opens `/emails/<key>`, whose press stops them (`stopFor`), and its `List-Unsubscribe` header a mail app's one-click POST does the same (`oneClick`); the account's stop is `users.emails_stopped_at`, kept until the deletion; opening the link records nothing. "And the one question": `dueForQuestion` leaves a stopped account out. In the export (`account.emails`); removed at the deletion's mark. Plain text, no pixel and no link through anyone else's address: nothing tells us whether one was opened (Deploy: 6). Not seen against Resend ([ADR 0026](0026-onboarding-emails.md)) |
| …the app counts how many browsers arrive from a page's "Made with Scena" link, open the app, start a page, sign up and publish | `activation_steps`: `arrived`, `opened`, `changed`, `signed-in`, `published` (`schema.ts`; `activation/visitor.ts`; `notePublished`) |
| For that it keeps a random number in your browser's storage on app.scena.example. It is not a cookie, it is never sent to a published page, and by itself it says nothing about you | `VISITOR_KEY` in the app origin's `localStorage`, a `crypto.randomUUID` (`activation/visitor.ts`, `activation/here.ts`), sent only to the app's own server actions (`activation/actions.ts`); published pages are another origin and read no storage. `activation_steps` keeps no address and no browser (`schema.ts`). Beside it in the same storage, for the studio and not for the counts: the time the work last changed, the "sign in to save" bar hidden for the visit, and the work itself |
| Once you sign up, these steps are linked to your account until you delete it | The `signed-in` and `published` steps name the account, and the funnel links the other steps of a browser to it through that browser's sign-in (`activationFunnel`); the export holds them all as the account's `steps` (Decision 11); `activation_steps.user_id` is `on delete set null` (`schema.ts`). 12b: the deletion removes the account's row once its sign-in is gone (`forgetAccount`, Decision 12; at once, or by the nightly job within a day), and the steps lose its id with it (`packages/db/test/account.test.ts`, "the account's row goes once its sign-in has") |
| Supabase: the database and sign-in. Vercel: runs the app. Cloudflare: delivers published pages, at your own domain too, stores their files and keeps their counts and times (changed for item 16 on 10 December 2026, from "and stores their files", approved by the founder the same day; "and times" added for item 19b on 11 December 2026, approved by the founder the same day; ", at your own domain too" added for item 22 on 15 December 2026, approved by the founder with sheet AF the same day). Resend: sends our emails. Google: checks links (Web Risk), and signs you in if you choose "Continue with Google" | `packages/db` and `auth/` (Supabase); `apps/web` (Vercel, ADR 0016's Cron); `apps/edge`, R2, KV and, since item 16, Analytics Engine, the dataset `scena_beacons`, and since item 19b `scena_speed`, the times' (Cloudflare); `mailerOf` (Resend; since item 23b also the one question's email, [ADR 0024](0024-gate-numbers.md); since item 25 the emails of an account's first days, [ADR 0026](0026-onboarding-emails.md)); `outside.unsafe` and `app/auth/google` (Google). Item 22: Cloudflare for SaaS's custom hostnames (`domains/cloudflare.ts`), the page served at its own domain by the same Worker ([ADR 0023](0023-domains.md), Decisions 3 and 11). The button says "Continue with Google" (`SignInForm.tsx`). No other company is asked anything: the web app's policy names no host (`csp.ts`; `pnpm verify:web`) but, since item 20, Stripe's two pages' as where a form may lead (next row), and every typeface is its own file. "Under contract": Deploy: 7 |
| Stripe takes the payments for Pro and works out the VAT. To prevent fraud and to keep the records the law asks of it, Stripe also uses what you give it as its own privacy policy says (under the list, Stripe not among the companies that may use nothing for their own: added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day, "Approve") | Stripe's hosted Checkout takes the payment; `automatic_tax[enabled]=true` on every payment page asks Stripe Tax to work out the VAT, and the stand-in refuses a page without it ([ADR 0021](0021-pro.md), Decisions 3 and 7; `test/billing.test.ts`). Stripe's own use of what it is given is Stripe's: its privacy policy, not the app's code. The web app's policy lets a form lead to Stripe's two hosts and no other (`csp.ts`, `form-action`), and the server asks Stripe's API at its own address alone (`billing/config.ts`: a live key with any other address is refused). Not seen against Stripe: Stripe Tax's settings are the founder's (ADR 0021, What waits for the Stripe account) |
| Your account, your plan and your page: until you delete your account. Stripe keeps the records of what you paid for as long as tax law requires (", your plan" and the second sentence added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day, "Approve") | Item 20: the plan's row (`subscriptions`) has no expiry; a cancelled or ended subscription's row stays, saying so, until the deletion removes it with the customer at Stripe (Decision 12, step 3; `apps/web/test/account.test.ts`, "an account on Pro deleted"); item 23b: the list's moment and the question's row go at the deletion's mark, before the rest of the account (`packages/db/test/gate.test.ts`); item 25: the emails' rows and the stop likewise (`packages/db/test/onboard.test.ts`); Stripe's records are Stripe's, which deleting a customer leaves to tax law (Stripe's terms, not the app's code; to be read with the lawyer). Nothing deletes either before: no expiry in the code. 12b: the deletion unpublishes the page, removes every file under it (listed, one no row names included), then the page with its drafts, revisions, pointers and reports (and, since item 17, its counts of each day), then the sign-in, then the account (Decision 12; `apps/web/test/account.test.ts`, "deleting a test account leaves no page, file or pointer"; `tools/account-checks.ts`) |
| After you delete it: your page's address and your domain's name are held for 30 days, so that nobody else can take them at once ("and your domain's name are", "them" for "is", "it": item 22, 15 December 2026, approved by the founder with sheet AF the same day) | Item 22: the deletion's transaction holds every `domains` row of the page 30 days from then, or longer as it was, its page's id gone with the page, the name nobody's to connect until then; the nightly job removes the row once the hold is over and its hostname is gone from Cloudflare (`endDomainHolds`; [ADR 0023](0023-domains.md), Decisions 7 and 12; `packages/db/test/domains.test.ts`). 12b: `handles_held` keeps the address `HANDLE_HOLD_DAYS` (30) from the deletion, and an address the page had left until its own hold ends; a claim of either answers "taken" until then, to anyone, the person's own new account included, and the nightly job removes the row once it is over (Decision 12, "Where the hold lives"; `packages/db/test/account.test.ts`, "the hold") |
| A published page's counts and times: three months; the counts' totals for each day, without the country, until its owner deletes their account (added for item 16 on 10 December 2026, "A published page's counts: three months.", approved by the founder the same day; changed for item 17 on 11 December 2026, from "three months." to the rest, worded for a visitor as much as for an owner after the review, approved by the founder the same day; changed for item 19b the same day, "and times" and "the counts' totals" for "its totals", approved by the founder the same day) | Analytics Engine keeps a data point three months (Cloudflare's limits for it), a load's times in `scena_speed` as the counts in `scena_beacons`, and has no way to remove one sooner; nothing reads the times into the database, so nothing keeps them longer ([ADR 0020](0020-speed-for-visitors.md)): a deleted page's points stay until they age out, with its id and nothing of its account's or of any visitor's that tells who ([ADR 0013](0013-edge-worker.md), Decision 14). Since item 17 the nightly job keeps each day's totals in the database, `page_stats_daily`: by page, link, device and referrer's host, and no country ([ADR 0018](0018-nightly-rollup.md), Decision 2); nothing removes them but the page's deletion, which the account's deletion does (`on delete cascade`; `packages/db/test/account.test.ts`, `apps/web/test/account.test.ts`, "deleting a test account leaves no page, file or pointer") |
| The record of what was done stays, without saying who did it | 12b: the audit entries stay; the account's id goes from them with its row (`on delete set null`), and the deletion's transaction takes out of every entry that names the account or is about its page what names its addresses or its links (Decision 12, "The record"; `packages/db/test/account.test.ts`). **Supabase Auth's own record is not the app's**: its audit log names the account by its id (and, on the local stack, which writes it to the database, by its address), and the deletion cannot reach it through the admin API (What the deploy has to set up, 10; Open questions) |
| From your account page you can download what we keep about you and delete your account. The file does not hold what the sign-in service notes when you sign in; write to us for that (and In short's third line, "You can download your data, or delete your account, at any time from your account page"; the Terms' "Ending your account" and "download your data") | 12b: the account page (Decision 10), the export (Decision 11) and the deletion (Decision 12). The three sentences ("what we keep", "your data", and the account page's "One file with what Scena keeps about you") were changed by the founder on 8 December 2026 ("Add two, say the third"), so that no "everything" promises what the file cannot hold: it holds the account (since item 20 with its plan, the account page's "your account and its plan", approved with sheet AD; since item 23b with whether it is on the list and its answer, under "your account", the sentence unchanged as sheet AG says; since item 25 with when each email of its first days was sent and whether it stopped them, under "your account", the sentence unchanged as sheet AI says; Decision 11), its page and versions, its activity with the take-downs of its page, and the steps counted as its own, and leaves out, each with its reason, what Decision 11 lists (a publish's moment for the rate limit, kept ten minutes, among them); what Supabase Auth notes at each sign-in (each session's address and browser, its audit log) is not in it, as the second sentence says, and the operator answers a person who writes for it (`apps/web/test/account.test.ts`, the schema walked; `test/legal.test.ts`, the words) |
| You change your page in the studio. For anything else…, write to us | The studio; the address to write to is the operator's (Decision 3) |
| We keep your data because… (for the safety checks and the counts and times above: "and times" added for item 19b on 11 December 2026, approved by the founder the same day); you can complain to the data protection authority…; the Garante | Law, not code: the lawyer's; the times it names are the row above's. Item 23b: the list, kept because the person asked, and the answer, given by a press, are neither "to run your account and your page" nor the safety checks or the counts: which ground they rest on is the lawyer's (issue 112), with whether one email needs a way to refuse it before it is sent. Item 25: the reminders, and the stop kept with the account, likewise the lawyer's (issue 112); the welcome and "Your page is live" answer what the person has just done |
| When this page changes, the date at its top changes. If a change matters to you, we email you before it takes effect | The date: Decision 2. The email: nothing sends one; it is the founder's to send by hand until something does |

**No sentence is contradicted by the code as it is now.** The five that were (the In short box's
second line, the name Google gives, the sign-in service's note of the address and the browser,
the arrival from a badge, "Sign in with Google" for the button's "Continue with Google") were
corrected by the founder on 8 December 2026; the sixth's cause, email 3's "From:" line, is gone
(Decision 6). Item 12b found two borne out by the app's own data and not by everything around it,
and put them to the founder: "download everything we keep about you", which the founder changed on
8 December 2026 ("Add two, say the third": the take-downs and the counted steps join the file, and
three sentences say what it does not hold, the row above); and "without saying who did it"
(Supabase Auth's own audit log names the account by its id, and by its address where it is written
to the database, as on the local stack), which the founder was told of, and which What the deploy
has to set up, 10, answers as far as the settings can. Item 15 (a published page's beacons, 9
December 2026) added the sentence on what a page counts, and the page's date, which the founder
approved on 10 December 2026 ("Approve"); the In short box's first line, which says a page "keeps
nothing about who visits it", it left as it was, the counts saying nothing of who. The founder
decided the same day that a page counts a visit whether or not the browser sends Global Privacy
Control or Do Not Track ("Count anyway"): the runtime reads neither signal, the Privacy page names
neither, and whether it should is for the lawyer's review
([issue 112](https://github.com/ChronosSF/scena/issues/112)). Item 16 (the counts in Analytics
Engine, 10 December 2026) changed three sentences and added one, each marked in its row: the
country with each count, the servers working it out from the address, which is still not kept,
Cloudflare keeping the counts, and how long; with the page's date. The founder approved them on 10
December 2026 ("Approve", to "Approve the Privacy page's new wording, which adds a visitor's country
to each count?"; the other answer offered was "Drop the country"), told with the question that
nothing planned shows the country yet (`page_stats_daily` has no column for it, the dashboard no
split by it), that on a page with very few visitors the time Analytics Engine stamps on a count,
with its country, could point to a person someone already knows was there, that a deleted page's
counts stay up to three months, and that the "three months" line changes with item 17's nightly
rollup. The In short box's first line stays as it was: a country beside a referrer's host and a
screen's class says roughly where a visit came from, not who made it, nothing in a point ties one
visit to another, and the line holds of what is kept. The Worker still counts whatever signal the
browser sends ("Count anyway"). Item 17 (each day's totals in the database, 11 December 2026)
changed the line on how long the counts are kept, and the page's date: the totals by day are kept
until the page's owner deletes their account (the line is read by visitors as much as by owners, so
it names the owner's account, not "your"), without the country, which the rollup does not keep. The
founder approved it on 11 December 2026 ("Approve", to "Approve item 17's new Privacy line,
account-page sentence and download fields?"; the other answer offered was "Change the wording"),
shown with the question, as old and new, this line with the page's date moving to 11 December 2026,
the account page's sentence on the file and the download's daily counts (Decision 16's last table);
told before it that the daily totals are deleted with the account, where the plan (§7.1) said they
would be anonymised and kept, and that the Privacy line says what is built; and that two of the
drafts had been reworded before they were shown ("until you delete your account" and "its counts for
each day"). The In short box's first line still holds of them: a day's totals by link, screen class
and referrer's host say nothing of who visited; "Supabase: the database and sign-in." already names
who holds them. Item 18 (the stats page, 11 December 2026), where a page's owner sees its counts,
found every sentence still true and one missing: nothing told a visitor that the owner sees them.
One sentence is added after the one on what a page counts, "The page's owner sees these counts added
up: by day, and by link, site, size of screen and country.", the page's date staying 11 December
2026; the founder approved it the same day ("Approve", to "Approve what item 18 shows that the sheets
did not draw?"; the other answer offered was "Change something"), shown it with the stats page's
other new words ([ADR 0019](0019-stats-page.md), What the founder was shown). The In short box's first line
still holds: a day's totals, and a range's by site, screen class and country, say nothing of who.
Item 19b (a page's two times, for Gate 1, 11 December 2026) added one sentence after that one and
put "and times" into three lines (Cloudflare's, how long, the legitimate interest), "the counts'
totals" for "its totals" in the second so that the totals kept stay the counts' alone; the page's date
staying that day. The founder approved the four as shown with sheet AC, old and new, the same day
("Approve", to "Approve item 19b's design (sheet AC) and its Privacy wording?"). Each sentence of the
table was gone through again with the times built: the new one holds (its row); "does not record
your IP address or anything else that could tell you from another visitor" holds, the times'
point being the page's id and two numbers; "noting with each only the country…" is of the counts and
still true, the times carrying no country; "The page's owner sees these counts added up" is still
true and the owner sees no time; Cloudflare's line, how long and the legitimate interest hold as
changed; the rest are untouched by the times. The In short box's first line still holds: two times
of a load say nothing of who it was. Item 20 (Pro, paid for on Stripe's page, 12 December 2026)
changed the three places sheet AD's table names, and the page's date to 12 December 2026, approved
by the founder with the sheet the same day ("Approve", to "Approve sheet AD: Pro's screens, prices
and wording?"): a paragraph under "People with an account" on paying on Stripe's page and what is
kept, Stripe's paragraph under the list of companies, and the plan and Stripe's records in how long
things are kept (their rows). Each sentence of the table was gone through again with Pro built. The
new ones hold, with one thing they did not say: that the app gives Stripe the account's email address
to open its payment page. The review added one sentence for it, "To open that page we give Stripe
your email address.", approved by the founder the same day ("Approve", to "Approve item 20's undrawn
words and the added Privacy sentence?"; its row), the page's date staying 12 December 2026; the
account's id, sent as the payment's reference, names nothing of the person and is not said.
"We keep … a record of what you did when" holds, the record now with the plan's changes, its
examples in brackets the page's. The In short box's second line names neither the plan nor
Stripe's reference, as sheet AD leaves it; told to the founder. "From your account page you can
download what we keep about you" holds, the file holding the plan; the account page's two approved
sentences hold, "your account and its plan" by the export (Decision 11) and "Pro ends at once, and
nothing more is charged." by the deletion's step 3 (Decision 12). The In short box's first line is
about visitors and untouched. The Terms changed with them ("Free and Pro" for "The free plan", and
"Ending your account"), their date to 12 December 2026; the sheet's sentence on a failed payment
("If a payment fails, we email you and try again; after 7 days without payment your account goes
back to Free.") is **item 21's to add**, with the code that makes it true (its webhooks and the
seven days' grace), and is not on the page until then. Item 21 (Stripe's events, the seven days,
12 December 2026) added it to the Terms after "…we return what you paid.", and to the Privacy page
"Stripe tells us when a payment goes through or fails; if one fails, we email you." after "…and
Stripe's reference for you.", both pages' dates staying 12 December 2026, approved by the founder with
sheet AE the same day ("Approve", [ADR 0022](0022-webhooks.md)). Each sentence these touch was gone
through again. The new Privacy sentence holds (its row): the app hears of payments by Stripe's
events, and sends one email of its own when a renewal's payment fails. The Terms' "we email you and
try again" holds of the email (once, when it first fails) and of Stripe, which tries the card again
on its own schedule (the founder's setting, ADR 0022, What waits for the Stripe account, 2); "after 7
days without payment your account goes back to Free" holds of `planOf` (the grace, seven days, then
Free) and of the line (back on the published page within a day, by the nightly job: ADR 0022,
Decision 12). "We keep which plan you are on, until when it is paid, and Stripe's reference for you"
holds, the seven days' end and the thanks' flag being of the plan and the app's own, and the events'
ids naming no account (its row). "a record of what you did when" holds, the plan's new records among
it. "If your page is taken down, we email you to say why" is untouched; "Resend: sends our emails"
holds of the new one. "From your account page you can download what we keep about you" holds: the
file holds the plan with its seven days' end, and leaves out the thanks' flag and the events' ids,
each with its reason (Decision 11). The In short box's lines are untouched.

## Decision 6: email 3 leaves the reporter's address out

The Privacy page says "We remove your email address once the report is settled". The database did
(`reports_closed_rule`), but email 3 (ADR 0016, Decision 14) carried the address to the founder's
mailbox, through Resend, where nothing removes it. Asked, the founder chose on 8 December 2026:
"Leave it out of the email". `EMAIL.reported` takes the reason and the words, not the address (no
parameter nothing uses); `/admin`'s row still shows "From …" while the report is open, and the
founder replies from there. The reporter's words stay in the email. Sheet T's picture in
`docs/design/email-report.png` is the email drawn again from the sheet's source without the line.

## Decision 7: the links, and the Worker's redirect

- **Under every app page** (sheet W): "Terms" and "Privacy" under the shell's card, under the way
  back where a page has one, from the shell itself (`Shell.tsx`): the home page, sign-in, the confirm
  page, `/admin`, the report page, "Page not found", Privacy and Terms. After the card in the tab
  order too, as they are seen. The words and paths are written there, not taken from `texts.ts`: the
  shell is in the browser's bundle with sign-in's and the report page's forms, which would carry
  both texts with them.
- **At sign-in**: "By signing in you agree to the Terms and the Privacy page." in the email's form,
  under its button, for whichever way in follows (Google's under it). The email step only: the code
  step comes after it. A choice in a form is untouched (there is none here).
- **At the foot of a published page**: a third link, "Privacy", after "Report this page", to
  `https://` + `ADDRESS_PREFIX` + `privacy`, written by the renderer where and as the second is
  (`renderParts`, the foot, when the publish's `card` is given), with no `rel`: it is one page, which
  search engines may follow. Unlike the report's, it names nothing of the page, so it is written
  whatever the handle (the badge and the report link absent or not). Every render that is not a
  publish is byte for byte as before: compared against the renderer at the commit below, 1,370 pages
  (every typeface, the options every other render uses, the badge on and off and nine handles, the
  frames demo), all the same and none naming the Privacy page; 228 publishes, each differing by its
  foot line alone, which gains the link after its own (`tools/out/item-12a-evidence/compare.ts`).
  The page's budget holds (`render.test.ts`, 60 KB compressed).
- **The foot's line at 375 px**: one line in each of the six typefaces, light and dark; at 320 px
  Shantell Sans and Fredoka wrap it between "Report this page ·" and "Privacy", never inside a link
  (`tools/out/item-12a-evidence/foot-faces.ts`). `tools/takedown-checks.ts` holds the page it
  publishes to one line a link.
- **The Worker** sends `/privacy` on to the app's `/privacy`, a 302 kept five minutes, as it sends
  `/report/{handle}` ([ADR 0013](0013-edge-worker.md), Decision 2). The path to the letter: `/Privacy`
  and `/privacy/` reach it by the redirect every handle-shaped word has to its lowercase form;
  anything below it is "No page here"; nothing is asked of KV. `privacy` is a reserved handle
  already, so no page is at the address. `/terms` is linked from no published page and has no
  redirect: it stays an address like any other (reserved, so "No page here").
- **Pages published before this change have no "Privacy"** until they are published again: a
  rendered page is never changed, and nothing publishes it again.

## Decision 8: the look, from the theme as it is

No colour, size, radius or shadow of our own (ADR 0009). The rules the drawn pieces needed are the
shell's (`app/_ui/shell.module.css`), where the app pages' layout lives: the footer (`.below`,
`.legal`), the date close under the title (`.title + .note`), "In short" (`.summary`), the sections
(`.prose`), sign-in's agreement (`.agree`), and a link inside a line of text (`.agree a`, `.prose
a`). `/admin`'s section heading (`.heading`, 15 / 22 at 600) moved from `admin.module.css` to the
shell, and both `/admin` and the legal pages use it. **Sign-in's two links are underlined**, where
the sheet draws them in the accent alone: beside the line's own `--ui-text-3` the accent is 1.11 to
1 (light) and 1.34 to 1 (dark), so the colour alone does not tell a link (WCAG's use of colour);
the footer's links are underlined as drawn (`docs/design/app-pages.md`, Decisions we are least sure
of, 5). **The founder approved them underlined as well as coloured on 8 December 2026**
("Approve").

## Decision 9: the words the design does not draw

The first three rows were **approved by the founder as built on 8 December 2026** ("Approve"),
with the two pages as built; the words for the hosts (the last row) came after, from the review.

| Where | Words | Made from |
|---|---|---|
| The browser's tab | "Privacy · Scena", "Terms · Scena" | each page's title, as the other app pages' ("Report a page · Scena") |
| A legal page, one of who runs Scena missing | "[name of the person or company]", "[its postal address]" | the draft's "[name of the person or company, and its postal address]", split |
| `pnpm legal`, the details | "Missing before launch, in apps/web/legal/operator.ts: name of the person or company, its postal address, the address privacy requests go to." | the drafts' bracketed words |
| `pnpm legal`, the hosts (since the review) | "Missing before launch, in apps/web/legal/texts.ts: the real hosts in place of scena.example and app.scena.example." (after the details' sentence, on the same line, when both are missing); and "Nothing is missing in apps/web/legal/operator.ts and apps/web/legal/texts.ts: the pages name who runs Scena and where privacy requests go, and no example host." in place of the approved "Nothing is missing in apps/web/legal/operator.ts: the pages name who runs Scena and where privacy requests go." | the details' sentence, and the approved "Nothing is missing" with the hosts added |

## Decision 10: the account page, and the studio's way to it (item 12b)

- **`/account`** (`app/account/page.tsx`), one of the app's pages in the shell's wide card, for
  whoever is signed in (`currentAccount`); anyone else is sent to `/sign-in?next=/account` and back
  (`/account` joins `auth/return-to.ts`'s list, and sign-in's "You are signed in" says "Go to your
  account" for it). As sheet U draws it: "Your account"; "Signed in as …" with "Sign out" (ghost, at
  the tool's 28 px and 13 px where the pointer is fine, the page's 44 px on a phone); "Your page", the
  address (a link to the page in a new tab while it is live, with the external-link icon; its words
  alone otherwise) and "Published on 7 December" (or "Not published."; "Your page has no address
  yet." with none, or no page), then "Open the studio"; "Your data" and "Download my data"; "Delete
  your account", its sentence (the address and its hold only for a page that has an address) and
  "Delete my account…"; under the card "← Back to the studio" and the footer. Moments are written on
  the server, in its time zone, as /admin's are. Out of search indexes.
- **The pieces are /admin's, from the shell** (`app/_ui/shell.module.css`, as item 12a moved
  `.heading`): `.section` (the hairline over a section), `.apart` (two things on a line, apart),
  `.addr` and `PageAddress` (a page's address), `.tool` (controls at the tool's height where the
  pointer is fine), moved from `admin.module.css` and `admin/page.tsx`, which use them from there;
  and `.acts`, a section's buttons at their own width, each the card's width on a phone, as the
  phone frame draws them. Everything else is the theme's: `.btn`, `.btn-ghost`, `.btn-danger`, the
  field, its message. No colour, size, radius or shadow of its own.
- **"Delete my account…" is a link** to `/account?delete`, drawn as the danger button: the page then
  shows the deletion's form in the section's place (`DeleteForm.tsx`), with JavaScript or without;
  "Keep my account" is a link back to `/account`.
- **The studio's top bar** (sheet W; `app/studio/AccountSlot.tsx`): the address, plain text before,
  is a link to `/account`, "Your account" to a screen reader (its `aria-label`, and its tooltip),
  who is signed in still heard beside it; underlined, in the bar's ghost button. Where the bar is too
  narrow for the address (under 1400 px, `account-wide`), the person icon takes its place, as "Sign
  in" does: one rule more in the studio's stylesheet, beside its widths (`studio.css`: a control
  whose words are `account-wide` shows its icon only where they give way), and the studio's own
  description of the slot says so (`StudioProps.account`). "Sign out" stays, but for two widths
  where the bar had no room for one more control: in Preview from 1180 to 1280 px its words give
  way to its icon (the bar's groups ran together by 5 px), and **on a phone (under 900 px) it gives
  way to the person icon altogether** (the studio's `hide-narrow`; they ran together by 20 px), the
  account page being where it is then, one press away. The founder chose this on 8 December 2026
  ("Account icon"): the person icon stays in the phone's bar, and Sign out is on the account page.
  Since issue 118 (sheet AL, approved by the founder on 26 December 2026) the person icon too leaves
  the bar below 372 px, where More has it, "Your account" (`ACCOUNT.title`, the link's own name), right
  after Stats and by the same way ([ADR 0019](0019-stats-page.md), Decision 11); and the slot and Sign
  out's form have no box of their own (`display: contents`), so that a control that has given way
  leaves no gap: the hidden Sign out's was 4 px of a phone's bar.

## Decision 11: the export, and what it leaves out

**"Download my data"** is a form that posts to `POST /account/export`
(`app/account/export/route.ts`; the decisions in `account/export.ts`), with JavaScript or without:
the session cookie goes with a POST from the app's own pages alone (SameSite=Lax), who is asking
comes from the session and nothing sent names an account. The answer is one JSON file, read in one
snapshot (`accountExport`, a repeatable-read transaction), as sheet X draws it, written for a
person to read (two spaces):

```
{ "exported": "2026-12-08T10:15:00Z",
  "account": { "email", "created", "lastSeen", "name" (Google's, when there is one),
               "plan": { "name", "every", "status", "paidUntil", "renews", "graceUntil" (when there is one),
                         "stripeCustomer", "stripeSubscription" } (since item 20; null for an account that never paid),
               "list": { "joined" } (since item 23b; null when not on it), "question": { "sent", "answer", "answered" } (since item 23b; null for one never asked),
               "emails": { "sent": [ { "email": "Welcome to Scena", "at" }, … ], "stopped" } (since item 25; "stopped" null while not) },
  "page": { "address": "scena.example/pia", "status", "draft": { the page as last saved },
            "published": [ { "number", "at", "document" }, … ],
            "counts": [ { "day", "views", "device", "from" } or { "day", "clicks", "link" }, … ] } (null with no page),
  "activity": [ { "at", "what": "page.publish", "details": { … } }, … ],
  "steps": [ { "at", "step": "signed-in" }, … ] }
```

Moments in UTC to the second, as drawn. **`details`** is the audit entry's own (a change of address's
two addresses, a publish's version), there when it has any: the details say what the address
changes were, which nothing else in the file says. **The activity** is the entries that name the
account and, at the founder's answer of 8 December 2026 ("Add two, say the third"), **the take-downs
of its page and their lifting** (`page.take-down`, `page.allow-publishing` about the page, whoever
wrote them: the nightly check or the admin), in their place by when they were written, with their
details (the admin's reason, or the links the check found, which are the person's own, and the
version that was live) and **nothing of who did it**: the admin's id is the entry's `user_id`, which
the file leaves out, and a take-down's `by` (the check or the admin) is taken out of its details as
it is read. No report and no dismissal of the page's reports: those are the reporters' and the
admin's. **The steps** (`steps`, after the activity, the first first) are the steps the app counts as
the account's, as the funnel links them (`packages/db`, `activationFunnel`): the ones that name it
(its first sign-in from a browser, and its first publish, counted for each browser it signed in
from), and every other step of a browser it signed in
from (its arrival from a badge, its first opening and first change, before the sign-in), which the
funnel links to it through that browser's sign-in, the same browser's opening being what it counts
a person's first visit by. A browser's first sign-in is the one kept, so a browser is one account's
and no other's steps are in the file. The browser's random number is left out (below). **The file's name**
is `scena-<address>-<day>.json` (`scena-pia-2026-12-08.json`), the day in UTC as `exported` has it;
**with no address, `scena-<day>.json`**. The address is the account's own, checked to be a handle
before it reaches the header. `Cache-Control: no-store`. Signed out (a session gone in another tab):
sent to sign in and back; the database failing: back to the account page, which says so.

**"Complete" is held by a test** (`apps/web/test/account.test.ts`, "the export, walked against the
schema"): it reads every column of every table of the public schema from the database, and fails
when one is neither in the file nor named, with its reason, as left out; and checks that what is in
the file is what the database keeps, read by SQL of its own, and nothing of anyone else's. In it:
`users.email`, `display_name`, `created_at`, `last_seen_at`; `pages.handle`, `status`, `draft`;
`page_revisions.number`, `published_at`, `document` (*since issue 121*, not of a version the app only
rendered again, which its owner did not publish: [ADR 0014](0014-publish-pipeline.md)); `audit_log.action`, `created_at`, `meta` (the
entries whose `user_id` is the account's, and the take-downs of its page and their lifting);
`activation_steps.step`, `created_at` (the steps linked to the account); since item 20, every column of
`subscriptions` but `user_id` (`plan`, `every`, `status`, `current_period_end` as `paidUntil`,
`cancel_at_period_end` as `renews`, its opposite, `grace_until`, and Stripe's two references; [ADR
0021](0021-pro.md), Decision 9); since item 23b, `users.waiting_since` (`account.list.joined`) and `questions.sent_at`, `answer` (in the page's words, lower case) and `answered_at` ([ADR 0024](0024-gate-numbers.md), Decision 6); since item 25, `onboarding_emails.kind` (by the email's subject) and `sent_at` of each email that went, and `users.emails_stopped_at` (`account.emails`; [ADR 0026](0026-onboarding-emails.md), Decision 1). **Left out, and why:**

| Left out | Why |
|---|---|
| ids: `users.id`, `pages.id` and `user_id`, `page_revisions.id` and `page_id`, `audit_log.id`, `user_id` and `target`, `activation_steps.user_id`, `subscriptions.user_id` | they name rows, and say nothing of the person; an entry's `user_id` is also who wrote a take-down; an entry's `target` is the page's id, or (item 20) the plan, which its action names |
| `activation_steps.visitor` | the browser's random number, which the browser keeps itself: it names a browser and says nothing of the person; the steps say what was done when |
| `users.locale` | "en" for every account: nothing sets another yet |
| `users.is_admin` | set by hand for the founder's own account; nothing the person did or gave |
| `users.deleted_at` | set only while the account is being deleted, when there is no account to ask |
| `pages.previous_handle`, `handle_changed_at` | the activity's change of address says both, with when |
| `pages.draft_revision`, `published_revision_id`, `closed_through`, `links_checked_at`, `created_at`, `updated_at`; `page_revisions.work`, `html_sha256`, `card`; `replaced_files.*` (issue 121) | the app's own bookkeeping (a save counter, which version is live, how far back "the version before" goes, the nightly check's turn, the row's stamps, a file's hash, whose picture a version's page names, and the files of pages rendered again that are about to be removed); the status says whether a version is live |
| `pages.taken_down` | why a page taken down is not live while it is: the activity's take-down says it, with when, and its lifting |
| `page_revisions.scene_id`, `scene_version`, `published_by` | the document says the first two; the third is always the account |
| `turns.*` (issue 115; `publish_attempts.*` before it) | the moments the limits count ([ADR 0008](0008-handles.md)), each removed once it counts no more, that night at the latest: the activity has every publish and every change of address, with when; a check of an address says when alone, for ten minutes, and not which address |
| `reports.*` | a visitor's report of the page: the reason, their words and their address are theirs, not the owner's |
| `handles_reserved.*`, `handles_held.*` | nobody's: the words no page may take, and a deleted account's address with nothing of whose it was |
| `page_stats_daily.page_id`; `page_stats_days.*` (item 17) | the page's id, as `pages.id`; and the days the nightly rollup has counted for every page, nobody's |
| `subscriptions.thanked`; `stripe_events.*` (item 21) | the app's own bookkeeping, whether the way back from paying has said its thanks; and the ids of Stripe's events handled, kept 30 days so that one sent again changes nothing, nobody's ([ADR 0022](0022-webhooks.md)) |
| `questions.user_id`, `key_sha256` (item 23b) | the account's id, as `users.id`; and the hash of the question's link's key, the app's way to find the row, which says nothing of the person, and with which the file would be a way to answer for them |
| `onboarding_emails.user_id`, `key_sha256`, `claimed_at`, and a row with no `sent_at` (item 25) | the account's id, as `users.id`; the hash of a reminder's stop link's key, as the question's, with which the file would be a way to stop their emails; when an email was about to go, the app's own bookkeeping that keeps it from going twice (when it went is in the file); and an email on its way or not taken, which is no email sent |

Nothing of anyone else's is in it: no report, no entry of another account's, no entry of the
admin's about the page but its take-down and their lifting, nothing of who took it down, and no
step of a browser the account did not sign in from (`apps/web/test/account.test.ts` and
`packages/db/test/account.test.ts`). **Since item 17 the page's counts of each day join it**
(`page.counts`, the first day first, a day's views before its clicks: a view's by its device and the
site it came from, `from` null for none and "other sites" for the day's rest; a click's by its link,
"other links" for the rest; [ADR 0018](0018-nightly-rollup.md), Decision 5), read in the same
snapshot, and the walk names their columns: `page_stats_daily.day`, `slot_id`, `device`,
`referrer_host` and `count` in the file, `page_stats_daily.page_id` left out as an id, and
`page_stats_days.*`, the days the rollup has counted, nobody's. The keys and the two words for the
rest were approved by the founder on 11 December 2026 ("Approve", Decision 16). What it does not hold is Supabase Auth's (the sessions' addresses
and browsers, its audit log): the app reads the sign-in through Supabase Auth's API, which gives
none of it. The Privacy page says so ("The file does not hold what the sign-in service notes when
you sign in; write to us for that"), and the operator answers such a request by hand from the
Supabase project (its `auth.sessions` and audit log).

## Decision 12: the deletion: who asks, its order, and what is true after a stop at each step

**Whoever asks is asked again, first** (`account/delete.ts`, `deleteAccountFor`): the session (as
every action, `whoIsAsking`: Supabase Auth's user, then a live profile), then the address typed,
which must be the account's (as the database compares addresses: whatever the case, the spaces
around it left out); anything else is said under the field (Decision 16) and nothing is touched or
read beyond the account. A form that posts, with JavaScript or without (`account/actions.ts`,
`DeleteForm.tsx`, `noValidate`, so that every answer is said the one way); what was typed is the
field's default, so the field shows it after an answer. Not set up: no secret key (Decision 13), or
a page once published on a server without publishing (its files and pointers are out of reach), and
nothing is begun.

**The order.** Storage, the pointers, Stripe (since item 20) and Supabase Auth are other servers
and can fail; the database is one transaction. Each step can be asked for again:

1. **The page unpublished**, with the operation its owner's Unpublish uses
   (`packages/db`, `unpublishPage`, through `told`, the edge told inside its transaction by the
   teller, as `unpublishFor` has it), for a page that was ever published: its address says
   "Nothing here yet" at once (the Worker keeps what it read a minute), and the address it left
   still leads to it; the database says it is not published, so the app and the address agree
   whatever happens next. In the same transaction **"the version before" ends for every version the
   page has** (`closing`: `closed_through`, as a take-down closes it), since their files go next
   (below, "After a stop"). A page never published has no pointer and no version, and is not
   unpublished.
2. **Every file under the page** in R2 (`p/<page>/`, `pageFiles` in the edge's contract), found by
   listing it (ListObjectsV2, `outside.list`, a thousand keys at most an answer, each key taken only
   when it is under the prefix asked for) and removed eight at a time (DeleteObject, `outside.remove`,
   204 whether or not there was one), each eight waited for whole, so that no removal goes on behind
   the answer; then listed again, until the listing is empty. Each revision's page and image, and any
   file no row names (an upload whose publish failed and whose own removal failed too, ADR 0014,
   Decision 2, or one from before a publish removed its own), for a page never published too. A key
   listed again once removed stops the deletion (storage did not do what it said).
3. **The account's customer at Stripe**, for an account that ever paid (since item 20, [ADR
   0021](0021-pro.md), Decision 8): deleted there (`DELETE /v1/customers/{id}`), which cancels its
   subscription at once, so that nobody is charged by an account that no longer exists; a customer
   Stripe has deleted already is done. Then its row (`subscriptions`, `forgetSubscription`). Stripe
   not answering stops the deletion here, unfinished, as storage not answering does; a server with
   no billing and an account with a customer begins nothing ("not set up"). Asked once: the round a
   publish in between sends back to 1 reads no customer.
4. **The database**, one transaction (`packages/db`, `deleteAccount`): the account's row and its
   page's locked; a revision not read before 1 (a publish from another tab came in between) and
   nothing is written (`moved`): the page is read again, unpublished again, its files listed again,
   and the transaction asked again, three times at most. Then the addresses held, the audit
   entries' details cleared (below), the page deleted with its drafts, revisions and reports (the
   cascades), and the account **marked deleted** (`users.deleted_at`), its row kept; and, inside it,
   before the commit, the pointers taken away, as every operation tells the edge inside its
   transaction (ADR 0014, Decision 3): the address answers "No page here", and an operation of
   another tab that told the edge between 1 and 4 is undone too, in the order the page's operations
   take turns on its row. Since item 22 the page's domains are held 30 days in it, their names taken
   out of their entries, and the domain's pointer is among those taken away ([ADR
   0023](0023-domains.md), Decision 12).
   4b. (item 22) **Its domains' hostnames at Cloudflare** deleted, best effort: what fails is the
   nightly job's, the names held meanwhile.
5. **The sign-in** at Supabase Auth (Decision 13): the user, its identities and sessions.
6. **The account's row** (`forgetAccount`, only a row marked deleted): its publish attempts go with
   it (and a subscription's row, were one left), its audit entries and activation steps lose its id.
7. **The browser's session** (`endSession`, which signing out uses too: signed out at Supabase Auth,
   its cookie removed by the response), **email 4** (Decision 14) by the request whose transaction
   marked the account, and the page after it, which removes the studio's work in this browser
   (Decision 15).

**Why this order.** Unpublished before anything is removed, so that a stop leaves a page the app and
its address both call not published, never one the app calls published at an address that shows
nothing, nor a Publish that points the address at a version whose file is gone. Files before the
rows that name them, so that no file is left with no row that knows of it, and every file under the
page, so that none is left that no row ever named. The Stripe customer after the files and before
the transaction (item 20): a stop at storage or the pointers leaves Pro as it was, and one after it
leaves an account on Free with its page offline, never a deleted account a subscription still
charges. The account marked before its sign-in goes, and
its row removed only after, so that there is never a sign-in with no account, and an account with
no sign-in only as one marked deleted, which the app treats as gone and something removes. Marking
reuses what the schema has had since ADR 0005 for "while the deletion is carried out": `getUser`
answers no profile for it, `createUser` answers `deleted` for its id (sign-in says "This account
has been deleted…"), and its address is free for a new account at once (`users_email_live`).

| It stops at | The account | Its page at the address | Its files and pointers | Its sign-in | What the person sees | Asked for again |
|---|---|---|---|---|---|---|
| Before 1: not signed in, the wrong address, Supabase Auth or the database not answering, not set up | as it was | as it was | as they were | as it was | sign-in; the problem under the field; or its sentence | as for the first time |
| 1: the unpublish fails (the database, or KV inside it) | as it was, signed in, its page as it was (published if it was) | as it was: the edge told again what the database says (`told`) | as they were | as it was | "Your account could not be deleted just now, though your page may be offline already. Try again in a moment." | by the person, from the form or the page: from step 1, done |
| 2: R2 refuses, its listing or a removal | as it was, its page **not published** (the account page says "Not published."; Publish publishes it again) | "Nothing here yet", as the app says | the pointer says no version; some files gone, every one left still under the page, listed next time; no removal still on its way | as it was | the same | the same; a file that is gone answers 204 |
| 3 (item 20): Stripe refuses or does not answer, or the subscription's row is not removed | as at 2, and on Pro as it was; or, once Stripe has deleted the customer, on Free, its row left naming a customer Stripe no longer has | "Nothing here yet" | as at 2 | as it was | the same | the same; a customer Stripe has deleted already is done, then the row |
| 4: a publish from another tab came in between, three times over | as it was | the new version, if its own transaction told the edge after 1 | as at 2, the new version's files gone or there | as it was | the same | the same, from 1 |
| 4: the transaction fails, or KV inside it | rolled back: as at 3 | "Nothing here yet" | as at 2 | as it was | the same | the same |
| 5: Supabase Auth refuses | **marked deleted**: gone to the app (every session reads as signed out, signing in says it is being deleted, the address free for a new account); its row (address, when made and last seen, name) and its entries' and steps' id kept | "No page here" | none | there | the page after it, signed out: for them it is deleted | by the nightly job (`finishDeletions`): the sign-in, then the row; a session still alive asks nothing that reads a profile |
| 6: the row's removal fails | marked deleted, no sign-in | "No page here" | none | gone | the same | by the nightly job: the row |
| 7: the session's end or email 4 fails | gone | "No page here" | none | gone, and every session with it | the page after it; a cookie left behind reads as signed out (no profile), and the proxy removes it once Supabase Auth answers that its session is gone; the email's failure logged | nothing to ask |

**After a stop at 2, 3 or 4**, some versions' files are gone while their rows are still there. Nothing
points the address at one: the page is not published, and Publish uploads the draft as a new
version with its own files. "The version before" could have pointed it at an older version, whose
file may be gone, once the page was live again; the unpublish of step 1 closed it for every version
the page had (`closing`), so the first publish after a stop has no version before it ("no-earlier"),
and the ones after it go back no further than it (`packages/db/test/account.test.ts`; on Postgres
with the stand-ins, `apps/web/test/account.test.ts`, "a stop at each step"). A page live again after
a stop is deleted from step 1 when the person asks again. "Your account could not be deleted just
now, though your page may be offline already" stays true: offline after 1, as it was before.

A stop before 4 has committed can be asked for again by the person, from the form or the page,
since the account is as it was. From 4 on the account is gone to the app and the person cannot ask:
**the nightly job finishes it** (`app/nightly/route.ts`, after the links and the addresses, with
the time they leave, and whatever came of them: on a server with no publishing, and after a links'
part that stopped, since finishing needs neither): every account marked deleted has its sign-in
removed (gone already counts) and then its row, one that fails waiting for the next night; the
route's numbers say how many (`deletions: { finished, waiting, holdsEnded }`), naming none. What
fails is logged by the account's id, never its address.

**Two at once** (two tabs, two presses): the second transaction finds the account marked, writes
nothing, and goes on to steps 5 to 7 (each answers "gone" as done), sending no email. **Another
tab's press after it** (a save, a publish, the export, the deletion again) finds no session: the
studio says so as it says a session that ended (Sign in in its bar), and the account page's two
send the browser to sign in. **A publish in flight** at the moment of the deletion (one that had
asked who it was before): if its transaction commits before the deletion's, 4 finds its version
and goes round again, removing its files; if the deletion's commits first, the publish's finds no
page and refuses, and the publish removes what it uploaded itself, as every publish and render
whose revision is not written does (ADR 0014, Decision 2; `apps/web/test/account.test.ts`, the
deletion committed between a publish's upload and its transaction). Its removal failing, the file
stays under a page that is gone: the one way left for a file no row names, logged.

**What it removes** (sheet X, the issue, plan §7.1): the page from its address at once; every
file under the page, each version's page and image and any no row names; the pointers (the address's, and a left address's that still
leads to it; a left address's pointer whose hold had ended is left as ADR 0013 leaves every one,
saying "No page here", since another page may hold it by now); the page with its drafts, versions
and reports, whoever made them (another page's reports stay); the account and its sign-in, its
sessions and identities; the browser's session; and the studio's work in this browser (Decision
15). **The issue says "no pointer"**, so the address answers the edge's "No page here", where sheet
X's first line has "Nothing here yet" (Open questions). The page's counts of each day (item 17,
`page_stats_daily`) go with the page's row; since item 20 the account's Stripe customer is deleted at
Stripe, which cancels its subscription at once, and its `subscriptions` row with it (step 3; [ADR
0021](0021-pro.md), Decision 8): "Pro ends at once, and nothing more is charged." Stripe keeps the
records of what was paid for as tax law requires, as the Privacy page says; that is Stripe's, not
the app's.

**Where the hold lives.** The page's row goes, so the hold has a table of its own,
`handles_held` (`schema.ts`, migration 0016): an address and until when, and nothing of whose it
was. The page's address is held `HANDLE_HOLD_DAYS` from the deletion, and an address it had left
and still held until that one's own end. A claim reads it after the claimants, in a statement of
its own (`pages.ts`, `heldAfterDeletion`): a claim of the address that waited for the deletion's
lock on the page sees the hold the deletion wrote (`packages/db/test/account.test.ts`, the race),
and answers "taken" to anyone until it ends, the person's own new account included, as a left
address is anyone else's. Then it is free, and the nightly job removes the rows that are over
(`endHolds`), so that nothing of the address is kept past its hold; and, since issue 115, every
account's turns that count no more for a limit (`forgetTurns`). A deleted account's turns go with its
row (`on delete cascade`), as its publish attempts did. A row of an earlier deletion
whose hold is over is written over (the address was taken since, published and deleted again).

**The record.** The audit entries stay, as the Privacy page says. Their account goes with the row
(`on delete set null`), and the transaction takes out of every entry that names the account, or
whose target is its page, what names the page's addresses or its links: a change of address
(`handle.choose`, `handle.change`, `handle.release`) keeps none of its details; the nightly check's
take-down keeps its revision and not the links it found. What was done and when stays: the
publishes with their version, the take-downs with their reason. Another account's entries are not
touched, its own changes of address included. The activation counts stay; their steps name nobody
once the row is gone.

**A page the admin holds** is deleted like any other: the hold on its publishing goes with its row
(`/admin`'s "Taken down" no longer lists it), its reports with it, and its address is held thirty
days like any other's and then free; the admin's own entry of the take-down stays, with its reason.
Nothing of the hold follows the person or the address afterwards (Open questions).

## Decision 13: the sign-in, removed with the secret key

Supabase Auth removes a user only through its admin API, which takes the project's **secret key**
(`sb_secret_…`, or the `service_role` key of an older project); the publishable key cannot. The app
had none (ADR 0006: it refused one), so this is configuration, read where the other server secrets
are: **`SUPABASE_SECRET_KEY`**, read by `auth/config.ts` (`readSecretKey`, which refuses anything
but a secret key) through `auth/env.ts` (`secretKey`, server-only), handed by
`account/queries.ts` (server-only) to one call, `auth/supabase.ts`'s `removeSignIn`: a client of
`@supabase/supabase-js` (a dependency already) with no session, `auth.admin.deleteUser(id)`, a hard
delete; a user already gone (404) is done. The publishable key stays the one every request's client
is made with, and `auth/config.ts` still refuses a secret one there. `test/boundary.test.ts` holds
that nothing a browser loads reaches it, and that it is named by the configuration alone. The local
stack has one (`pnpm stack:env` and `verify:web` give it to the app; `tools/stack.ts`). Without it
the account page's deletion says it is not set up, and the nightly job finishes nothing.

Removing the user removes, in Supabase Auth's own database, its identities, its sessions and their
refresh tokens: every session of the account ends, in every browser. It does not remove Supabase
Auth's **audit log**, which names the user by its id, and which writes a "user deleted" entry of its
own (What the deploy has to set up, 10; Open questions).

## Decision 14: email 4

"Your Scena account was deleted" (sheet X), to the account's address, through the mailer as it is
(`mailerOf`, Resend), plain text, by the request whose transaction marked the account, best effort:
a send that fails is logged without the address, and the deletion stands; with no email set up, the
mailer's own log line and nothing else. "…was deleted on 8 December 2026 at 10:15 UTC." (the
transaction's moment, its day and its time written in UTC whatever the server's time zone, and
saying so: the founder's answer of 8 December 2026, "Add UTC"); "Your page, scena.example/pia, is
offline, … The address is held until 7 January 2027; after that anyone can take it." (the hold the
transaction wrote, its day in UTC too). The day and the time are written by what writes them
everywhere in the app (`day`, `timeOf`), given the zone; the account page's "Published on 7
December" stays in the server's. With no address, that paragraph's first sentence
without the address and the hold (Decision 16). `account/messages.ts`, `deletedEmail`;
`apps/web/test/account.test.ts` holds its words to the letter, and `tools/account-checks.ts` finds it
at the stand-in.

## Decision 15: the work the studio kept in this browser

After a deletion, the studio's work for the deleted page is removed from this browser
(`account/here.ts`, `forgetHere`): the work, the copy set aside and why, when it last changed, and
the record beside it. **The record decides**: it names the account's page the work was made from,
and only when it names the page just deleted is anything removed. A person who signs in turns what
they tried first into their page, or sets it aside for it (ADR 0010), so the try-before-sign-up copy
goes with it; work the record does not name (another account's, or a signed-out visitor's) is left as
it is, and so is the browser's random number for the counts, which is no work.

The deletion sends the browser to `/account/deleted?page=<id>` (the page's random id); the page,
for an id whose page is gone indeed (`getPageById`), removes the work with JavaScript
(`ForgetHere.tsx`) and loads itself afresh, as `/account/deleted?here` when it removed some, which
says so ("The work the studio kept in this browser is removed too."), and as `/account/deleted`
otherwise. Afresh, so that nothing of the studio a document opened before the account page in the
same tab still holds is left in it, and the id leaves the address and the history. Without
JavaScript nothing in the browser's storage can be removed: the page says its first sentence alone.
A studio left open in another tab keeps what it shows; what is typed there afterwards is that tab's
later work, signed out, and is saved in this browser as any signed-out work is. The storage keys are
the studio's own (`@scena/studio/saved`, a module of the keys alone, which the web app reads without
loading the studio) and the web app's (`drafts/messages.ts`, `activation/visitor.ts`).

## Decision 16: the words the design does not draw (item 12b)

Kept where the app keeps its words (`account/messages.ts`; "Go to your account" beside sign-in's
other two, in its page), each put together from the drawn words and the app's own, **approved by
the founder on 8 December 2026 ("Approve")**, with the address of a deleted account answering "No
page here" (Decision 12), the export's `details` and its file's name with no address; and the
export's `steps`, new with the founder's answer on the download that day, as told to the founder:

| Where | Words | Made from |
|---|---|---|
| The browser's tabs | "Your account · Scena", "Your account is deleted · Scena" | the titles, as the other app pages' |
| "Your page", with no address (or no page) | "Your page has no address yet." | sheet U's note |
| "Your page", not live (never published, unpublished, taken down) | "Not published." | sheet U's note; the studio's hint |
| "Delete your account", with no address | the drawn sentence without "Your address, …, is held for 30 days; after that anyone can take it." | drawn |
| The export could not be made | "Your data could not be gathered just now, so nothing was downloaded. Try again in a moment." | the app's "That could not be done just now, so nothing was …" |
| The export's file, with no address | `scena-2026-12-08.json` | the sheet's name, the address left out |
| The export's activity entry's details | `"details"` | the audit entry's own |
| The export's counted steps | `"steps": [ { "at": "…", "step": "signed-in" }, … ]`, after `"activity"`, the first first | the funnel's own names for its steps (`arrived`, `opened`, `changed`, `signed-in`, `published`), and `at` as the activity has it; sheet X as corrected draws it |
| "Delete my account for good", while it goes | "Deleting…" | sign-in's "Sending…" and "Checking…" |
| The deletion stopped before its transaction | "Your account could not be deleted just now, though your page may be offline already. Try again in a moment." | the app's "… could not be … just now. Try again in a moment." and the drawn "Your page goes offline at once" |
| Who is asking could not be told | "That could not be done just now, so nothing was changed. Try again in a moment." | the studio's (`/admin`'s) |
| Not set up | "Deleting an account is not set up on this server, so nothing was changed." | "Publishing is not set up on this server, so nothing was changed." |
| The page after it, with no work kept in this browser | "Your page is offline, and your work and your account are removed from our servers." | drawn, its second sentence left out |
| Email 4, with no address | "Your page is offline, and your work and every version you published are removed from our servers." | drawn, the address and the hold left out |
| Sign-in, signed in already, going to the account page | "Go to your account" | "Go to the studio", "Go to admin" |
| The studio's link to the account page, its tooltip | "Your account" | sheet W's name for a screen reader |

**Item 17, approved by the founder on 11 December 2026** ("Approve", to "Approve item 17's new
Privacy line, account-page sentence and download fields?"; the other answer offered was "Change the
wording"; Decision 5's note says what was shown with the question), kept where the others are
(`account/messages.ts`, `ACCOUNT.dataText` and `COUNTS`; `account/export.ts`), each marked there and in
its test:

| Where | Words | Made from |
|---|---|---|
| The account page, "Your data" | "One file with what Scena keeps about you: your account, your page as you last saved it, each version you published, your page's counts for each day, and what you did when." (was "…, each version you published, and what you did when.") | the approved sentence, the file's new part named as the Privacy page names the counts; "your page's", so that it is not read as each version's counts |
| The export's daily counts | `"counts": [ { "day": "2026-12-10", "views": 12, "device": "phone", "from": "l.instagram.com" }, { "day": "2026-12-10", "clicks": 5, "link": "shop" }, … ]` in `page`, after `published`; `from` null for no referrer | the table's dimensions in the file's plain keys; "device" as the plan says it, "from" as the Privacy page says "the site you came from", "link" as the page's own links are |
| The export, the day's rest | "other sites" (views), "other links" (clicks) | new: the day's views from beyond its 100 largest sites, and its clicks of links beyond its 100 largest, counted together (ADR 0018, Decision 5) |

## What the deploy has to set up

1. **The operator's details** in `apps/web/legal/operator.ts`: who runs Scena (name and postal
   address) and where privacy requests go. With them, the texts' dates. `pnpm legal` lists, in one
   line, the details missing and the example hosts still named (3), and must list nothing.
2. **The Privacy page's line on where each company keeps the data**, once the accounts exist, in
   `PRIVACY`'s "Who else handles the data", with its date.
3. **The hosts the texts name**: `scena.example` and `app.scena.example` (four sentences: three of
   the Privacy page, one of the Terms) are the plan's placeholders, as `ADDRESS_PREFIX`'s and
   `wrangler.jsonc`'s are; the texts change with them, with their dates, and the test of their words
   with them. `pnpm legal` lists them until no text names a host under `.example`.
4. **On Cloudflare's public zone, nothing that sets a cookie, keeps a visitor's request or changes a
   page**: Bot Fight Mode and Super Bot Fight Mode off, and no challenge (they set `__cf_bm` and
   `cf_clearance`); Web Analytics' automatic setup off (it puts Cloudflare's script into every
   page); the Worker's logs off (no `observability` in `wrangler.jsonc`, as today: Workers Logs
   would keep each request's details beside the data points' lines, which hold none) and no Logpush
   job; no Zaraz; Email Address Obfuscation and Rocket Loader off (they rewrite pages and add a
   script). Each would make a sentence of "Visitors of a published page" false.
5. **On Vercel, nothing that sets a cookie**: Skew Protection off (its `__vdpl` cookie), no
   Deployment Protection on production (`_vercel_jwt`); and no Web Analytics or Speed Insights,
   which "What the app counts" does not name.
6. **Resend** set up (ADR 0016), with open and click tracking off on the sending domain, for "we
   email you to say why" and for nothing the page does not say (off is Resend's default for every
   domain, read on 17 December 2026: nothing to switch on; [ADR 0026](0026-onboarding-emails.md),
   What the deploy has to set up).
7. **Each company's data processing terms** accepted (Supabase, Vercel, Cloudflare, Resend, Google
   Cloud for Web Risk), for "under contract, and may not use your data for anything of their own".
8. **The Worker deployed with `/privacy`** ([ADR 0013](0013-edge-worker.md)) before the first page
   with the link is published.
9. **The lawyer's read** of both texts (Open questions).
10. **Item 12b: the deletion's settings.** On Vercel, in the production environment (and in a
    preview that is to delete accounts), the Supabase project's **secret key** as
    `SUPABASE_SECRET_KEY` (Supabase's dashboard, Project Settings → API keys), a server variable,
    never `NEXT_PUBLIC_`; without it the account page says a deletion is not set up. The R2 token
    the pipeline has (Object Read & Write on the bucket) must also **list** the bucket's objects
    (ListObjectsV2, the deletion's step 2) and **delete** them (DeleteObject, the deletion's and a
    failed publish's): Cloudflare's page on R2's tokens says "read, write, and list", and does not
    say delete; both to be tried with the real token before launch, a deletion then a listing of the
    page's prefix that comes back empty. The nightly job (ADR 0016) finishes a deletion that stopped and removes the
    holds that are over: its Cron must be set up. And Supabase Auth's own audit log: on the hosted
    project, Authentication → Audit Logs, "Write audit logs to the database" off, so that the
    project's database keeps no entry naming a deleted account's address (Supabase's log storage
    keeps its entries for the plan's retention); whether that is enough for "without saying who did
    it" is the founder's and the lawyer's (Open questions).
11. **Item 20: Stripe**, for "you pay on Stripe's page", "Stripe … works out the VAT" and "Pro ends
    at once": the account, its prices, Stripe Tax, the billing page's settings and the secret key, as
    [ADR 0021](0021-pro.md), What waits for the Stripe account, lists them; and Stripe's terms read
    with the lawyer for "as its own privacy policy says" and "as long as tax law requires". Item 21:
    the webhook endpoint and its signing secret, the retry schedule and what follows the last try,
    for "Stripe tells us when a payment goes through or fails" and "we email you and try again"
    ([ADR 0022](0022-webhooks.md), What waits for the Stripe account).

## Costs and risks

- **Pages published before this change have no "Privacy"** at their foot (Decision 7).
- **Item 12b: a deletion that stops after its transaction waits for the nightly job** to remove the
  sign-in and the row: for up to a day the account is marked deleted, gone to the app and holding
  only its row (address, when made and last seen, name) and perhaps its sign-in. Without the nightly
  job set up, it waits for good.
- **A deleted page lingers where nothing leads to it**: Cloudflare's edge cache keeps copies of its
  files by their keys until it evicts them, never served (no pointer leads there); a visitor's own
  browser may keep the page itself for its minute, and show it stale for ten while it asks again
  (the Worker's `max-age=60, stale-while-revalidate=600`); and a publish in flight at the deletion's
  moment whose own removal of its upload fails leaves that file under a page that is gone, which
  nothing lists again (Decision 12): logged, and the one file no row names that the deletion cannot
  reach.
- **A deletion that stops leaves the page unpublished**, its address saying "Nothing here yet"
  until the person asks again or publishes; and "the version before" of the versions it had is gone
  for good (Decision 12, "After a stop"). A publish from another tab between its unpublish and its
  files' removal, with storage then failing, leaves that version live with its files perhaps gone
  until the person asks again or publishes again: it needs both tabs and the failure at once.
- **A studio left open in another tab** keeps the deleted account's work on screen; what is typed
  there is saved in this browser as a signed-out visitor's work (Decision 15).
- **Without JavaScript the work kept in this browser stays** after a deletion; the page after it
  then does not say it is removed.
- **The hold does not follow an admin's take-down**: an account whose page the admin held can delete
  it, and thirty days later its address is anyone's, the same person's new account included.
- **The texts are true of the code today, not by construction.** A change that sets a cookie, keeps
  something of a visitor, sends something to a new company or keeps something new of an account
  makes the Privacy page untrue without failing a test; the table above is where to look, and the
  page's checks (no cookie, no other origin) catch the commonest.
- **Settings outside the code can make a sentence false** (What the deploy has to set up, 4 to 7).
- **A published page's foot wraps** on a screen narrower than 375 px in the widest faces, between
  links.
- **Email 3 no longer says who reported**; the founder reads it on `/admin` while the report is
  open, and it is gone once the report is settled, as the page says.

## Checks

`pnpm test`: `apps/web/test/legal.test.ts` (both pages' words to the letter of their drafts, read
from the elements the page is made of; the dates; the operator's details missing, said in brackets
and listed, given and said, one given and another not; the example hosts each text names, a
paragraph's parts included, and none in a text that names none; `pnpm legal`'s line, the details,
the hosts, both and neither; the shell's footer, after the way back and without one); `packages/renderer/test/render.test.ts` ("Privacy" at publish alone, after the badge
and the report link, with either or both absent, in no other render, the budget);
`apps/edge/test/worker.test.ts` (`/privacy` sent on, `/Privacy` and `/privacy/` to it, nothing below
it, `/terms` an address like any other, no KV read, a custom hostname's none, both words reserved);
`apps/web/test/pipeline.test.ts` and the stored `published-pia.html` (the link in what a publish
uploads); `apps/web/test/report.test.ts` and `takedown.test.ts` (email 3 without the reporter's
address); `apps/web/test/styles.test.ts` (the shell's new rules, tokens alone). `pnpm verify:edge`:
`/privacy`, below it and `/terms`. `pnpm verify:web` (`tools/legal-checks.ts`): each page at 1440 and
375 px, light and dark, its words as `texts.ts`, its look, nothing off the side, no other origin, no
error, no cookie, in search indexes; the footer under the home page, sign-in, the confirm page,
`/admin` and an address with nothing at it ("Page not found"), Privacy and Terms, at 1440 and 375 px,
each link followed; sign-in's agreement at 1440 and 375 px, light and dark, each link followed;
`tools/takedown-checks.ts`: a published page's foot with three links at 375 px, light and dark, each
link on one line, "Privacy" followed through the Worker to the app's page with no cookie, the report
page's and the admin's `/admin` footer, email 3 without the address; `tools/sign-in-checks.ts`:
sign-in's keyboard order with the agreement's links and the footer's.

Item 12b. `packages/db/test/account.test.ts`, on Postgres: the export whole and nobody else's (a
report's reporter, an admin's entry, another account), with the admin's take-down of the page and
its lifting and not who did it, and the steps of the browser the account signed in from and of no
other; the deletion's transaction, each removal (the
page, its revisions, the reports of it) and each keeping (the hold of the address and of the one it
left, the entries with no address or link and what was done kept, the account marked), another
account and the admin's entries untouched, asked again (nothing written), the address free for a
new account and the marked one told it was deleted; a revision published between the files'
removal and the transaction (`moved`, nothing written); a throw inside it undoing it all; an account
with no page, and one whose page has no address; the row's removal, only of an account marked, its
entries and steps losing its id; the hold taken for anyone, then free by the database's clock, its
row removed, and written over by a later deletion; a claim waiting on the deletion's lock reading the
hold; the deletion's unpublish closing "the version before" for every version, live or not, and the
owner's own closing nothing. `apps/web/test/account.test.ts`: the account page's words, the form's, the page after it and
email 4 to the letter of sheets U and X (its moments in UTC on a server a day ahead), and the words
they do not draw; the export's shape, `steps` after `activity`, its file's name, who may ask for it; the work kept in this browser removed only for the deleted page's
record; the deletion's order with stand-ins, step by step (the unpublish, closing, the edge told
inside; every file under the page listed and removed, one no row names included), the listing asked
again until empty, a key listed again once removed, a batch with a failing removal waited for
whole, and each place it stops (the unpublish, KV inside it, R2's listing and a removal, the
database, its refusal, a publish in between three times over, Supabase Auth, the row, the session,
the email), each asked for again; a page never published listed and not unpublished; the wrong
address, an empty one, signed out, unavailable, not set up, touching nothing; two at once, one
email; the nightly job's part; and, on Postgres with the stand-ins for R2, KV and Resend, the export
walked against the schema (every column in the file or left out with its reason; what is in it read
again by SQL: the take-downs by the check and the admin and the lifting among the account's own
entries, the steps of its browser before and after its sign-in, and nothing of the admin, a
reporter, another account or any browser's number), a test account deleted leaving no page, file, pointer or row (with 1,001 files no row
names under its page: three listings), the address held, email 4 at the stand-in, another account
untouched, a stop at KV and at R2 (the page unpublished as the app and the address both say, Publish
then with no version before) and at Supabase Auth, each asked for again or finished by the nightly
job, and a publish whose transaction comes after the deletion's removing its own upload.
`apps/web/test/pipeline.test.ts` (R2's ListObjectsV2 and DeleteObject on the wire, signed, a key
outside the prefix and an answer that is no listing refused; a publish's and a render's upload
removed when its revision is not written: half an upload, a refusal, the work live already, a throw,
and kept after a commit whose answer was lost). `apps/web/test/auth.test.ts` (the secret key read,
refused when it is not one), `boundary.test.ts` (read by the configuration alone, on the server),
`takedown.test.ts` (the nightly route's numbers; its deletions' part with no publishing, after a
links' part that stopped, and stopping itself).
`pnpm verify:web` (`tools/account-checks.ts`): the studio's top bar at 1440, 1280 and 375 px,
followed; the account page at 1440 and 375 px, light and dark, its words and look; the export saved
and whole; the form, "Keep my account", a wrong address, then the right one: the page after it,
signed out, the address and the one it left "No page here" at the Worker within the minute, no file
(a file no row named, planted, included) and no pointer at the stand-ins, no row, no sign-in, identity or session at the stack, email 4 at the
stand-in, nothing of the studio's work left in this browser and its random number kept; other tabs'
presses after it; the address signing in again as a new account; without JavaScript, the export and
the deletion of an account whose page has no address; no error logged.

## Considered and not taken

- **The texts as markdown files with a reader of our own**, or a markdown library (Decision 1).
- **The hosts from `ADDRESS_PREFIX`** and the app's configuration (Decision 1): `pnpm legal` lists
  them instead.
- **The details as settings of the deploy** (environment variables): they are words of a legal
  text, dated with it; a setting could change what the page says without its date.
- **A build that fails on a missing detail**: every machine and preview builds without them; the
  founder asked for no test of them.
- **The footer's words from `texts.ts`** (Decision 7).
- **`/terms` sent on by the Worker** as `/privacy` is: no page links to it ("Only what is linked").
- **Sign-in's links in the accent alone**, as drawn (Decision 8).
- **Email 3 keeping the address, and the text saying so**: the founder chose to leave it out
  (Decision 6).
- **Item 12b: the sign-in removed by SQL** (`delete from auth.users`) in the deletion's own
  transaction, on the app's own connection to the same database: one commit for the account and its
  sign-in, no secret key, no in-between state. Not taken: it writes Supabase Auth's tables around
  Supabase Auth, ties a query to its private schema (ADR 0005 kept the schema free of it), and leans
  on a privilege of the `postgres` role on the hosted project that its documentation does not
  promise. The admin API is the supported way, and the order of Decision 12 makes its in-between state
  one the app knows.
- **The account removed before its sign-in, or the sign-in last with nothing marked**: either leaves,
  after a stop, a sign-in with no account or an account with no sign-in that nothing recognises
  (Decision 12).
- **A deletion carried out wholly by the nightly job** after a mark: the person would wait a day for
  "Your page goes offline at once".
- **The page's row kept as a tombstone for the hold**, or the hold in `handles_reserved` with an end:
  the first keeps the page's row, which the sheet says goes; the second mixes the site's own words,
  which the migrations write, with addresses that end.
- **The files removed by the rows that name them** (as first built): a failed publish's upload, and
  a publish's that lost its race with the deletion, stayed for good under a page that is gone. Taken
  in round 1 of the review: the listing by the page's prefix, and each publish removing what it
  uploaded for a revision not written (ADR 0014).
- **The pointers taken away before the files, with no unpublish** (as first built): a stop then left
  a page the app called published at an address that showed nothing, and its Publish could point the
  address at a version whose file was gone (round 1 of the review).
- **Following ListObjectsV2's continuation token** rather than listing again after each removal: a
  token kept between requests for a listing whose keys are being removed; listing again until empty
  reads the same keys and catches a file a publish put up meanwhile.
- **`Clear-Site-Data: "storage"`** on the page after it, which would empty the browser's storage
  without JavaScript: it empties all of it, another account's work and the browser's random number
  included.
- **The deleted page's id kept in the tab's own storage** rather than the address: it would have to
  be written before the answer and cleared after every answer that is not one, and an id left there
  would one day empty the work of an account that was not deleted.

## Open questions

- ~~**Item 17, for the founder**: the Privacy page's line on how long the counts are kept (Decision 5's
  table), and the account page's sentence on the file and the download's daily counts (Decision 16's
  last table).~~ Approved by the founder on 11 December 2026 ("Approve").
- **The lawyer's review** of both texts (issue 27 asks for one): the legal bases, the complaint to
  the Garante, the liability clause, and whether Google as a sign-in provider is one of the companies
  that "work for us, under contract" (it is its own controller of a person's Google account), and
  whether Web Risk's terms let Google use the addresses it is asked about.
- **The age**: 16 is built, from the draft's "[16]".
- **The law**: Italian is built, from the draft's "[Italian]".
- **Who runs Scena and where privacy requests go**: before launch (What the deploy has to set up, 1).
- **The hosts the texts name**: the real ones, before launch (What the deploy has to set up, 3).
- ~~The pages as built, the words of Decision 9, and sign-in's links underlined.~~ Approved by the
  founder on 8 December 2026 ("Approve"); the words for the hosts in `pnpm legal`'s line came after.
- **What Google sends**: by GoTrue's Google provider, Supabase Auth also keeps the picture's address
  and Google's id for the account; not seen here (Google is off on the local stack). The page says
  "your email address and the name on your Google account".
- **Whether Supabase Auth notes the address and the browser again when it renews a session**, not
  only at sign-in: not seen here.
- ~~**12b**: what the audit entries' `meta` keeps of a deleted account's addresses (the handles, and a
  check's take-down's links), against "without saying who did it".~~ Settled by item 12b: the
  deletion takes them out (Decision 12, "The record").
- **Item 12b, for the founder**:
  - ~~**The words of Decision 16**, and the departures from the sheets: the address of a deleted
    account answers "No page here" (the issue's "no pointer"), not sheet X's "Nothing here yet";
    "Sign out" stays beside "Signed in as …" at 375 px, where the phone frame leaves it out (the
    frame ends before the deletion's section and the footer too, and a phone needs a way out); the
    export's activity entries carry their `details`, which the sheet does not draw; "Published on 7
    December" and email 4's time are the server's (UTC on Vercel), not the reader's, and the email
    does not say "UTC"; in the studio's top bar on a phone, "Sign out" gives way to the person icon
    (its account page has it), since the bar has no room for both (Decision 10).~~ Answered by the
    founder on 8 December 2026: the words of Decision 16, "No page here", `details` and the file's
    name with no address, "Approve"; the phone's bar, "Account icon" (Decision 10); email 4's time,
    "Add UTC" (Decision 14), "Published on 7 December" as it is; and the sheets corrected to match
    (sheet X draws `details`, `steps` and the UTC). Sign out beside "Signed in as …" at 375 px was
    in the same list and is built as it was.
  - ~~**"Download everything we keep about you"**: the export leaves out the activation steps and the
    rate limit's moments (Decision 11), and cannot reach what Supabase Auth keeps of the sign-in (each
    session's address and browser, its audit log) while the account lives. The page could say
    "everything this app keeps", or the export could ask Supabase Auth, which needs its admin API
    and gives the sessions' addresses only by SQL.~~ Answered by the founder on 8 December 2026, "Add
    two, say the third": the take-downs and the counted steps join the file (Decision 11), and three
    sentences say what it does not hold (Decision 5).
  - Told to the founder on 8 December 2026, not asked: the secret key the server now holds
    (Decision 13), and the two below.
  - **"Without saying who did it"**: Supabase Auth's own audit log names the account by its id, and,
    where it is written to the database (as on the local stack: every sign-up, sign-in and renewal's
    entry with the address), by its address; the admin API's deletion writes one more, of its own.
    What the deploy has to set up, 10, takes it out of the project's database; Supabase's own log
    storage keeps it for its retention.
  - **The admin's hold and the deletion**: an account whose page the admin took down can delete it,
    and thirty days later its address is anyone's.
