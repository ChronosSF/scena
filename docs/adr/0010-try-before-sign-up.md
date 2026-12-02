# 0010. Try before sign-up: a strip that says the work is in this browser, a question at sign-in, and four steps counted

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 30 November 2026
- **Deciders:** Vittoria (founder), who approved the design on 27 November 2026, with Claude as
  the implementer
- **Scope:** [issue 16](https://github.com/ChronosSF/scena/issues/16): the "sign in to save and
  publish" strip, the question of which version to keep at sign-in, the toast that says whose
  account the work went into, the four activation steps and the funnel in `/admin`. Not part of
  it: publishing itself and the unpublished-changes bar (M2), a limit on requests per visitor,
  emails, the Gate 1 survey and retention (issue 55), account deletion (issue 27).

## Context

The plan (§2.1) lets a visitor edit before giving an email, and §9.2 (Gate 1) asks that 60% of
sign-ups publish, with a median time from first visit to publish under 15 minutes. ADR 0006 left
"anything that saves work into the account should say whose it is first" to this issue; ADR 0007
(Decision 6) opened the account's page over other work and set that work aside without asking,
"asking which to keep is issue 16". The studio keeps one draft per browser, under one key.

## Decision 1: the strip is the studio's, its words and its link the host's

`StudioProps.notice` (`StudioNotice` in `host.ts`): an icon, a first sentence, the rest, a
phone's few words, the host's control, and `onHide` (and, since ADR 0014, `link`: words of the
rest that are a link, which the studio draws, opening a new tab). The studio draws the strip in its own style
(`NoticeBar.tsx`), as a row of the layout under the top bar, with its own X (`IconButton`,
"Hide"); the single-file build leaves the prop out and its layout is as it was. The web app gives
it (`MountedStudio.tsx`) on a server with sign-in, to a person who is not signed in, once the
work in this browser has changed since the account last had it, until they hide it for the tab's
session. Its link is a
`next/link`, as the top bar's "Sign in" is, so a pending save still runs on the way out.

"Has changed" is this browser's, and means **changed since the account last had this work**: the
time of the last change is kept (`activation/visitor.ts`), and a signed-in tab clears it when the
account has the work open here, from its own save's answer with nothing unsent or as its studio
opens on the account's page (`Browser.accountHas`), never from news of another tab. So the strip
never says "in this browser only" of work the account has: not after signing out in place, nor on
coming back signed out, until the next change. A visitor who comes back to work only the browser
has sees it as the studio opens, where nothing moves. The host hears of changes through
`StudioProps.saving` with its words left null, the seam ADR 0007 made: no new callback. Considered: `notice` as a node the host draws whole (its
X would be a bare button without the studio's tooltip, and the layout the host's to guess);
a strip over the workspace (it would cover the page); a row kept empty before the first change.

## Decision 2: the strip comes at a quiet moment, and moves the page 40 px

A row of its own covers nothing, so what is under it moves down 40 px as it comes and back as it
goes. The row is always in the grid and empty without a strip; what is above the workspace
(`--ui-h-above`, the bar's height or the bar's and the strip's) places the Preview's device and
window, 40 px shorter so that they still fit, and the toast, which drops under it. So it comes only when no pointer is down (a number scrubbed in the inspector
changes the page while the pointer is held) and the focus is not in a field that takes text: then
as the pointer comes up or the focus leaves the field (`useShownQuietly`). It takes no focus and
holds no field, so no phone raises its keyboard for it. Said once, politely, in the studio's own
live region as it appears. A drawing dragged on the canvas commits its change as it is let go,
so the strip comes after the drop either way.

## Decision 3: the question, after the account's page has opened

Every opening `whichOpens` answers "account" (work the account's page differs from, that the
record does not vouch for) now asks. **The account's page opens first and the work here is set
aside with the studio's own mechanism (`replace`), then the question is asked**: that is exactly
what "Decide later", Escape and a press outside leave, a tab closed meanwhile loses nothing, and
nothing here differs from the account, so nothing is sent while it is open, with no hold to keep.
"The page in your account" leaves it so. "The work in this browser" brings that work back and sets
the account's page aside in its place (`StudioControl.swap`, new, with its selection and stash),
and the studio's save of it sends it at once from the account's revision. Whichever is kept, the
other is in the More menu's "Saved work that did not open…" with a first sentence that says which
it is (`NOTICES["set-aside"]`, `NOTICES.kept`); the question has told the person, so the studio no
longer opens that dialog by itself after a host's `replace` (`asideN` is gone).

It is asked only when `replace` set something aside: not when the work here holds nothing of the
person's, nor when a copy is already kept (the account's page then does not open, as ADR 0007
has it). It is not asked again: the record then describes what is open. A person who signs out,
edits and signs in again is asked: the browser cannot tell their edits from someone else's on a
shared computer. The address picker opens once it is answered, never over it.

## Decision 4: whose account, said once

With no page in the account, the work that was in this browser as the person signed in becomes
its page without a question, and the first save that makes it says "This page is now saved to your
account, <address>." (`making` in `autosave.ts`), once. Not for an old copy of the route from
before the page was made, nor for drawings of one's own, which do not go.

## Decision 5: four steps, one row per browser and step

`activation_steps` (migration `0007_activation_steps.sql`): `visitor` (uuid), `step` (`opened`,
`changed`, `signed-in`, `published`), `user_id` (set null when the account goes, so the record
outlives it, as the audit log's does) and `created_at`; primary key (visitor, step), so asking
twice records once; row-level security on; unexported, written by `noteStep` and `notePublished`,
which check their input before the database is asked. No address, no user agent; only a sign-in
and a publish name the account.

- `opened`: the studio's first opening in the browser, signed in or not. `changed`: its first
  change. Both anyone's (`noteVisit`), with no account and no session read.
- `signed-in`: the first sign-in from that browser, sent when the studio opens signed in
  (`noteSignIn`), for the session's account, read first; never one named in the request.
- `published`: `notePublished(db, userId)` for M2's publish step, which writes the step for every
  browser the account has signed in from, so a visit counts whichever device published. Nothing
  calls it yet.
- *Since item 7*, kept the same way and no step of the funnel: `arrived`, the browser came to the
  app's home page by a published page's badge, anyone's, naming no account and not the page
  ([ADR 0014](0014-publish-pipeline.md), Decision 12).

## Decision 6: the browser's id is random, kept in its storage, and is the draft id

`crypto.randomUUID()`, kept under `scena-web/v1/visitor` in `localStorage` on the app's origin,
with the steps the server has recorded, so each is sent until it is and then no more (one try per
page load). Two tabs opened at once make one id between them under a Web Lock (`alone`). A browser
that refuses its storage makes none and sends nothing: an id it could not keep would be a new visit
at every load. **It is also the plan's "draft id"**: a browser keeps one draft, the studio's saved
work under one key, so one id names both; the draft is never sent with it (a save finds the account
from the session). Nothing of this is on the public pages.

## Decision 7: what the anyone-callable action lets through

What stops it: Next.js accepts the POST only with this origin; it takes a uuid and one of two words,
nothing else is read or stored; one row per browser and step; a sign-in needs a session and records
that session's account; a publish is not an action. So forged rows can inflate "Opened" and
"Changed" and lower the shares after them, but add no sign-in, no sign-up and no publish.

What does not: a script that makes up ids and calls it in a loop writes two rows per id without
bound, each an insert, and skews the first two counts at will. What I would do: a limit per client
address at the edge (Vercel's firewall or Cloudflare's rate limiting), the limit ADR 0006 already
asks for sign-in; failing that, a count per hashed address and hour in Postgres.

## Decision 8: what the funnel counts

By the database's clock, over the last 7, 30 or 90 days (`activationFunnel`):

- **The four rows** are the visits whose studio first opened in the range, and how many went on
  to each step **with every step before it** (a sign-in after a change, a publish after both), so
  no row exceeds the one before, no share is over 100% and no bar is wider than its track.
- **Sign-ups that publish** is per account: those whose first sign-in from any browser was in the
  range, and the share of them that have published.
- **Median time, first visit to publish**: for those that published, from the earliest opening of
  any browser they signed in from to their first publish; none when none has.
- With nothing recorded, every count is 0, a share of nothing is not shown, and a fact with
  nothing to go by reads "–" with the reason (`activation/funnel.ts`).

## Decision 9: a waiting save goes as the page goes away

Found here: the studio saved 350 ms after a change and never on the way out, so a change made just
before a reload, a typed address or a closed tab was lost (three runs of three, choosing the desk
and leaving at once, came back to the work from before), while the visitor's change time was
already written. The store now saves at once on `pagehide`, and on `visibilitychange` to hidden
(a phone may end a tab it has put away without a word), **only when a save is waiting** (`flush`):
a tab that has only heard of something has none, and still writes nothing. The single-file build
gets it too; ADR 0007's "a reload within 350 ms loses that keystroke" no longer holds.

## Decision 10: two pieces moved into the theme

The segmented control (`.seg`) moved from `studio.css` to `theme.css` with a variant for links
(`aria-current`), for `/admin`'s range; its rules are the same, in the same order relative to
everything that touches them. `Shell` takes `wide` (640 px) for a card of numbers.

## Costs and risks

- **The page moves 40 px** as the strip comes and goes (never under a pointer or while typing).
- **The first two steps can be inflated** by anyone (Decision 7).
- **A browser's first sign-in is a "Signed in" of the funnel**, a person's second browser too;
  sign-ups are counted per account, so the two numbers can differ.
- **A browser that signs in after the account's first publish** gets its published step only at
  a later publish.
- **A deleted account's steps lose its id**: the funnel still counts them, the facts no longer.
- **Not counted:** a browser that refuses storage. A private window or cleared storage is a new
  visit.
- **A browser records one sign-in, the first account's.** A second person who signs up in the
  same browser is in none of the account numbers, and `notePublished` finds no row to mark for them.
- **The steps are server actions, and Next.js sends those one at a time**: the first save after
  sign-in and the address picker's first check wait behind `opened`, `changed` and `signed-in`
  (the last asks Supabase Auth who is signed in).
- **One set-aside copy**: a second question needs the first copy discarded; with one kept, the
  account's page does not open and nothing is asked (ADR 0007).
- **The browser's change time is written at every change**, a small write per keystroke; work from
  before this change has none, and its row in the question says no time.
- **The first-change step** is sent again at an opening only while the change time is kept: one
  whose answer never came, for work the account has since taken, is not recorded.
- **One request to Supabase Auth per browser** for its sign-in step.

## Open questions

- The limit per visitor (Decision 7), and whether the founder wants visits counted only once a
  change is made, which a forged id cannot fake more cheaply than a real one.
- Whether "The page in your account" should do more than "Decide later" (they leave the same).
- M2: landing on the publish step after sign-in, and calling `notePublished`.

## Checks

The pull request lists the tests, the browser checks (`tools/try-checks.ts`) and each guard taken
out, with what caught it.
