# 0017. Legal and privacy: the Privacy and Terms pages, the links to them, and what the Privacy page says of the code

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
  underlined as well as coloured ("Approve", Decision 9); with Claude as the implementer
- **Scope:** [issue 27](https://github.com/ChronosSF/scena/issues/27), "Terms, privacy policy,
  cookie-free statement, account export and deletion" (plan §1, "Legal and privacy"; §7.1), in two
  pull requests. The first, item 12a (this record as it stands): the Privacy and Terms pages (sheet
  V), and the links to them (sheet W, but for the studio's top bar): under every one of the app's
  pages, at sign-in, and at the foot of a published page, with the Worker's redirect; and, from the
  check of the Privacy text against the code, email 3 without the reporter's address. The second,
  item 12b, adds to this record: the account page, the studio's link to it, the export, the
  deletion and its email (sheets U and X).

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

Checked on 8 December 2026, against this branch and the local stack (Supabase's GoTrue v2.197.0).
"12b" marks what item 12b brings; until it lands the page speaks of an account page this tree does
not have (Costs and risks). Nothing is deployed: where a sentence holds only if the deploy leaves a
setting as it is, What the deploy has to set up says which.

| The page says | What holds it |
|---|---|
| A published page sets no cookies and keeps nothing about who visits it (In short); a page at scena.example sets no cookies, stores nothing in your browser | No answer of the Worker sets a cookie: every header is its own (`apps/edge/src/worker.ts`), and `apps/edge/test/worker.test.ts` asserts no `Set-Cookie` on every answer it sees. The page's runtime uses no storage, no cookie and no request (`packages/renderer` names none of them), and its policy (`default-src 'none'`, no `connect-src`) lets it send nothing. In Chrome: `pnpm verify:edge` (no cookie), `tools/takedown-checks.ts` (the visitor's browser holds no cookie after the page, the report page and the Privacy page). Deploy: 4 |
| …and does not record your IP address or anything else that could tell you from another visitor | The Worker writes nothing: its bindings are reads (`Env`: KV and R2 `get` alone), it logs nothing (no `console` in `apps/edge/src`), and the page asks nothing of anyone. Deploy: 4 |
| It loads nothing from other companies | A publish renders with the typefaces from the page's own origin (`publishing/decide.ts`, `fonts: "/fonts/"`); the page's own policy allows fonts from there, images as `data:`, styles inline and its one script by hash; the Worker's header allows `'self'` alone. `pnpm verify:edge`: no other origin in Chrome. Deploy: 4 |
| The servers that deliver the page see your IP address while they answer…; we do not keep it | As above for the Worker. Cloudflare's own request logs are kept only where a Logpush job or Workers Logs is set up. Deploy: 4 |
| If you report a page, we keep what you type: the reason, your words and, if you give one, your email address | `reports` keeps the reason, the words, the address and when (`packages/db/src/schema.ts`: "Nothing else of a reporter is kept"); `reportFor` keeps only what was typed; the report page sets no cookie (`tools/takedown-checks.ts`); the server's log names no reporter's address or words (`apps/web/test/report.test.ts`) |
| The page's owner never sees them | Nothing an owner is shown reads `reports`: emails 1 and 2 carry the take-down's own reason (`EMAIL.checked`, `EMAIL.held`), and so do the studio's strip and hint; `/admin`, the one reader, is the admin's alone |
| We remove your email address once the report is settled; a reporter's email address: until the report is settled | Closing a report, by a take-down or a dismissal, takes the address out of the row, and the database's rule holds it (`reports_closed_rule`; `packages/db/test/db.test.ts`). **And email 3 no longer carries it** (Decision 6): `EMAIL.reported` takes no address (`report.test.ts`, `takedown.test.ts`, `tools/takedown-checks.ts`). The reporter's words stay in the email, in the founder's mailbox and Resend's record |
| For an account we keep your email address, your page, and the few things signing in needs (In short); we keep your email address, the page you make, each version you publish, and a record of what you did when | `users.email`; `pages.draft`; `page_revisions` and their files in R2 (`p/<page>/<revision>.html`, `.png`); `audit_log`: `handle.choose`, `handle.change`, `handle.release`, `page.publish`, `page.unpublish`, `page.publish-before`, `page.follow-address`. Kept beside them: when the account was made and last seen (`users.created_at`, `last_seen_at`), the name Google gave (next row), the steps the app counts (below), a take-down's record (`pages.taken_down`), and a publish's moment for the rate limit, for ten minutes (`publish_attempts`). Supabase Auth keeps the account's sign-in: the address, when it was made and last signed in, each session (next rows) |
| You sign in with a link or a code sent to your address, or with Google, which then tells us your email address and the name on your Google account | `auth/actions.ts` (the email's link and code), `app/auth/google` and `app/auth/callback`; `profileFor` (`auth/profile.ts`) keeps Google's `full_name` (or `name`) in `users.display_name` (`test/profile.test.ts`). Supabase Auth keeps what Google sends with the identity: by GoTrue's Google provider, also the picture's address and Google's id for the account. **Not seen here**: Google is off on the local stack (Open questions) |
| Cookies on app.scena.example sign you in and keep you signed in. They are the only cookies we set | Every cookie the app writes goes through one `CookieJar` (`auth/supabase.ts`), from Supabase's client: the session cookie, host-only and HttpOnly (`auth/cookie.ts`), in pieces when long, set at sign-in, renewed in front of a page (`proxy.ts`, `auth/session.ts`), removed at sign-out; and, for Google alone, @supabase/ssr's code verifier (`<session cookie>-code-verifier`), set by `/auth/google`, gone at `/auth/callback`. Nothing else in the app sets one (no `cookies().set`, no `Set-Cookie` but the jar's). A visitor with no session gets none: `tools/legal-checks.ts` (none of the app's pages a visitor opens set one), `tools/takedown-checks.ts` (the report page), `tools/sign-in-checks.ts` (asking for an email sets none; the cookie's attributes). Deploy: 5 |
| Each time you sign in, our sign-in service notes the IP address and the browser you signed in from | Supabase Auth's `auth.sessions` keeps `ip` and `user_agent` for each session: all 3,152 sessions on the local stack have both. Its `auth.audit_log_entries` recorded no address locally (0 of 9,444); whether it notes them again when it renews a session was not seen (Open questions) |
| When you publish, and once a day while your page is published, we send the web addresses of your links to Google's Web Risk service | At publish (`publishing/decide.ts`, `outside.unsafe(addressesToCheck(…))`) and in the nightly check, once in 20 hours for each live page (`publishing/takedown.ts`, `LINKS_CHECKED_EVERY_HOURS`); a change of address and "the version before" ask nothing ([ADR 0016](0016-abuse-controls.md), Decision 4) |
| Nothing else about you or your page goes with them | One request an address: the threat types and the address in the query, the key in a header (`publishing/outside.ts`); no page, account or handle |
| If your page is taken down, we email you to say why | Email 1 (the nightly check, `takedown.ts`) and email 2 (the admin, `takeDownFor`), with the links or the reason (`EMAIL.checked`, `EMAIL.held`; `test/takedown.test.ts`). Only once Resend is set up: with no key, the log says so and nothing is sent (ADR 0016, Decision 5). Deploy: 6 |
| …the app counts how many browsers arrive from a page's "Made with Scena" link, open the app, start a page, sign up and publish | `activation_steps`: `arrived`, `opened`, `changed`, `signed-in`, `published` (`schema.ts`; `activation/visitor.ts`; `notePublished`) |
| For that it keeps a random number in your browser's storage on app.scena.example. It is not a cookie, it is never sent to a published page, and by itself it says nothing about you | `VISITOR_KEY` in the app origin's `localStorage`, a `crypto.randomUUID` (`activation/visitor.ts`, `activation/here.ts`), sent only to the app's own server actions (`activation/actions.ts`); published pages are another origin and read no storage. `activation_steps` keeps no address and no browser (`schema.ts`). Beside it in the same storage, for the studio and not for the counts: the time the work last changed, the "sign in to save" bar hidden for the visit, and the work itself |
| Once you sign up, these steps are linked to your account until you delete it | The `signed-in` and `published` steps name the account; `activation_steps.user_id` is `on delete set null` (`schema.ts`). The deletion: 12b |
| Supabase: the database and sign-in. Vercel: runs the app. Cloudflare: delivers published pages and stores their files. Resend: sends our emails. Google: checks links (Web Risk), and signs you in if you choose "Continue with Google" | `packages/db` and `auth/` (Supabase); `apps/web` (Vercel, ADR 0016's Cron); `apps/edge`, R2 and KV (Cloudflare); `mailerOf` (Resend); `outside.unsafe` and `app/auth/google` (Google). The button says "Continue with Google" (`SignInForm.tsx`). No other company is asked anything: the web app's policy names no host (`csp.ts`; `pnpm verify:web`), and every typeface is its own file. "Under contract": Deploy: 7 |
| Your account and your page: until you delete your account | Nothing deletes either before: no expiry in the code. The deletion: 12b |
| After you delete it: your page's address is held for 30 days… The record of what was done stays, without saying who did it | A left address is held `HANDLE_HOLD_DAYS` (30, `packages/scene`); `audit_log.user_id` is `on delete set null`. **But the entries' `meta` keeps the page's addresses** (`handle.*`: the handles; a check's take-down: its links' names and addresses), and a handle is often a person's name: 12b's to settle (Open questions). The deletion's hold: 12b |
| From your account page you can download everything… and delete your account (and In short's third line) | 12b |
| You change your page in the studio. For anything else…, write to us | The studio; the address to write to is the operator's (Decision 3) |
| We keep your data because…; you can complain to the data protection authority…; the Garante | Law, not code: the lawyer's |
| When this page changes, the date at its top changes. If a change matters to you, we email you before it takes effect | The date: Decision 2. The email: nothing sends one; it is the founder's to send by hand until something does |

**No sentence is contradicted by the code as it is now.** The five that were (the In short box's
second line, the name Google gives, the sign-in service's note of the address and the browser,
the arrival from a badge, "Sign in with Google" for the button's "Continue with Google") were
corrected by the founder on 8 December 2026; the sixth's cause, email 3's "From:" line, is gone
(Decision 6).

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
   page); the Worker's logs off (no `observability` in `wrangler.jsonc`, as today) and no Logpush
   job; no Zaraz; Email Address Obfuscation and Rocket Loader off (they rewrite pages and add a
   script). Each would make a sentence of "Visitors of a published page" false.
5. **On Vercel, nothing that sets a cookie**: Skew Protection off (its `__vdpl` cookie), no
   Deployment Protection on production (`_vercel_jwt`); and no Web Analytics or Speed Insights,
   which "What the app counts" does not name.
6. **Resend** set up (ADR 0016), with open and click tracking off on the sending domain, for "we
   email you to say why" and for nothing the page does not say.
7. **Each company's data processing terms** accepted (Supabase, Vercel, Cloudflare, Resend, Google
   Cloud for Web Risk), for "under contract, and may not use your data for anything of their own".
8. **The Worker deployed with `/privacy`** ([ADR 0013](0013-edge-worker.md)) before the first page
   with the link is published.
9. **The lawyer's read** of both texts (Open questions).

## Costs and risks

- **The Privacy page speaks of an account page that item 12b brings**: In short's third line and
  "Your rights" say a person can download everything and delete their account from it, and this tree
  has neither. 12b follows on top of this branch and nothing is deployed; the pull request says so.
- **Pages published before this change have no "Privacy"** at their foot (Decision 7).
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

## Open questions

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
- **12b**: what the audit entries' `meta` keeps of a deleted account's addresses (the handles, and a
  check's take-down's links), against "without saying who did it".
