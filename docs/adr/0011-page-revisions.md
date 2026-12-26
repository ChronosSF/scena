# 0011. Page revisions: publish, unpublish and the version before, and what the studio shows of them

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 30 November 2026
- **Deciders:** Vittoria (founder), who approved the design on 30 November 2026, with Claude as the
  implementer
- **Scope:** [issue 20](https://github.com/ChronosSF/scena/issues/20): `page_revisions`,
  `pages.published_revision_id`, the three operations and their server actions, and what the
  studio shows of a published page: the unpublished-changes strip (issue 15's last line), "Revert
  to last published", the More menu's "Publish the version before…" and "Unpublish…", their
  confirmations, and the address row's hint. Not part of it: the Publish button, "Your page is
  live", "View published page", validation, Safe Browsing, rendering, R2 and KV (milestone M2's
  item 10, which calls the publish operation); the Worker (item 9); a list of revisions.

## Context

The plan has publishing write an immutable revision and point the page at it (§2.4, §5; steps 3
and 7 of §6.1). ADR 0005 left `published_revision_id`, ADR 0007 (Decision 10) the bar, ADR 0008
that publishing needs an address, ADR 0010 `notePublished`. Nothing serves a page yet, so nothing
here says a page is live where a visitor could look.

## Decision 1: the table, and what it leaves for the pipeline

`page_revisions` (migration `0008_page_revisions.sql`, by `pnpm db:generate`): `id` (random uuid:
it goes into the public file names, §6.1), `page_id` (cascade with the page), `number` (1, 2, 3…
per page, unique with the page: the order "the version before" goes by, as a counter does not lie
where two publishes in one moment or a clock moved back would make `published_at` lie; *since item
8b*, the order of the person's publishes is `work`, below),
`scene_id` and `scene_version` (from the document's own `scene`), `document` (the draft, typed
`CheckedDraft`), `published_at`, `published_by`. Row-level security on, no policy, unexported.
`pages.published_revision_id` is nullable, with a foreign key on `(id, published_revision_id)` to
`(page_id, id)`, so a page can point at none of another page's revisions, and a check that a page
is `published` exactly while it points at one.

**`html_sha256`, `r2_key` and `og_r2_key` are not there** (item 10 added `html_sha256`, and left
the other two out: [ADR 0014](0014-publish-pipeline.md), Decision 9). A row is never changed (Decision 2),
so a column added now could never be filled in for the rows written before the pipeline exists:
nullable, it would say "a revision may have no HTML" for good, a thing the schema could not back
(ADR 0005 kept `published_revision_id` out for the same reason). *Since issue 121* a revision also has
`card`, whose link preview image its page names when not its own (null for every row before it, and right
for them), and is not always a publish: the app writes one when it renders the live page again
([ADR 0014](0014-publish-pipeline.md), "What issue 121 adds"). The keys follow from the ids
(`p/{pageId}/{revisionId}.html`), and the hash's shape is the pipeline's to choose. Item 10 adds
them, filled as the row is written. No revision exists in production before then: nothing in the
built app calls the publish action, which is not among the build's server actions (Decision 4).

**`published_by` has no foreign key**: a set-null when the account goes would update a row nothing
may update. In phase 1 the publisher is the page's owner, whose page and revisions go with them.

## Decision 2: immutable in the database

`0009_revisions_immutable.sql`, by hand (drizzle-kit writes no triggers): a trigger refuses every
`UPDATE` of `page_revisions`, every `DELETE` while the row's page exists, and `TRUNCATE`. A delete
whose page is gone is its page's cascade, as when an account is deleted, and goes through. A
trigger holds for every role, the tables' owner included, which row-level security does not limit.
What still gets past it: a migration that drops or disables it, and a superuser's
`session_replication_role = replica`. The function runs with an empty `search_path`.

## Decision 3: three operations, one transaction and one audit entry each

`publishPage`, `unpublishPage` and `publishVersionBefore` (`packages/db/src/revisions.ts`) lock the
page's row first (`FOR UPDATE`), read the rest in a statement of their own once it is held, and
write `page.publish` `{ revision, number }`, `page.unpublish` `{ revision }` or
`page.publish-before` `{ from, to }` in the same transaction. **An operation asked for what is so
already changes nothing, writes nothing and no audit entry**, and answers `changed: false` with
what is published, as a change of address to the address the page has does (ADR 0008). A refusal
writes nothing. New refusals: `moved`, `no-address`, `no-earlier`.

- **Publish is given the draft revision the person was looking at.** The draft is copied from the
  row, under the lock, only when the row is at that revision; otherwise `moved` (another tab or
  device saved since, or this tab's own save has not been taken). No draft other than the one the
  person saw is published. A page with no address: `no-address`. One whose live revision has the
  draft's document (jsonb equality, the handle included) changes nothing. *Since item 7*: the
  revision is the draft with the badge the publish gives it (`badge`, the account's plan's, never
  the draft's), and that is what is compared ([ADR 0014](0014-publish-pipeline.md), Decision 12).
- **Unpublish** takes the pointer away and sets `unpublished`; revisions and address stay. A page
  not published changes nothing, and one never published stays `draft`, so that its address is
  released as an unused one's is (ADR 0008, Decision 5).
- **The version before** is given the revision the person saw live (`from`) and points at the
  highest number below the live one. Asked twice in a row (a second press, a second tab), the
  second finds the page showing the version before `from` already: nothing changes. Asked again
  once that is live, it goes one further back. With nothing before: `no-earlier`. **After an
  unpublish there is no version before**: it is relative to what is live; the page comes back
  with Publish. Another revision live than `from`: `moved`.
- *Since item 8b* ([ADR 0015](0015-link-preview-image.md), "What item 8b adds"): a change of
  address renders the live work again at the new address, as a revision of its own, and "the
  version before" walks back by `work` (migration 0012), which of the person's publishes a
  revision's work is: its own number for a publish, the work's for a revision rendered again or
  published again as the same work (only its address differing). So the walk is what the person
  published, in the order they published it, whatever addresses the page has had; it goes to the
  greatest work below the live one's, at the page's address, rendering it there first when it was
  published at another (a publish turn, and `limited` with none left). The same request twice
  still changes nothing, and another tab is still told `moved`.
- *Since item 11a* ([ADR 0016](0016-abuse-controls.md), Decision 2): **a take-down for abuse ends
  "the version before" for everything published until then** (`pages.closed_through`, migration
  0014): no work published up to it is gone back to, by the menu or by the operation, which says
  there is nothing earlier (`no-earlier`); what is published after it is walked as ever.

## Decision 4: server actions, in the manner of drafts and address

`apps/web/publishing/actions.ts` (`publishPage`, `unpublishPage`, `publishVersionBefore`), with the
decisions in `decide.ts`: who is asking first, nothing sent read before; the page from the
session's account alone; answers are plain data (`answer.ts`) with one sentence each
(`messages.ts`, `said`). **Publish needs an email address the person has shown is theirs** (plan
§6.6), read from the account `whoIsAsking` returns; `verifiedAccount()`, which nothing called and
which read Supabase Auth's silence as signed out, is gone. **A publish that changed something
records the "published" activation step** (`notePublished`); a failure there goes to the log and
the publish stands.

## Decision 5: the published state reaches the tab as the address does

`Published` (`publishing/answer.ts`): never published, unpublished, or the live revision's id,
time and page document, with the revision before it. It comes with the studio route
(`AccountPage.published`) and in every answer that says the address: a save's, a look's, a
claim's, and each operation's. It is said one way, from the page's row the caller has just read
(`publicationOf` in the package, `publishedPage` in the app): **while the row names no live
revision nothing is asked**, and otherwise one statement reads that revision, still only of the
page's owner, and one the revision before. Each reads it **before its write**: a read that fails
then writes nothing, and the browser's next try is no save that replaced its own. A refusal that
says the page moved reads the row again after the refusal. The tab takes it in
(`AccountAutosave.hear`) whatever else it is doing; **taking it in writes nothing in this
browser**, and moves nothing of the autosave: unpublishing and pointing back change no draft, so
their answers carry no draft revision for a tab to take as its own (the address picker's trap).

## Decision 6: the comparison is the tab's, at each change, without a request

The work open differs from what is published when its `workOf` (canonical JSON without the handle,
ADR 0008's precedent) is not the live page's: the address is the account's and no change of the
person's, and work typed back to the published text is the same again. *Since item 7*, without
the badge too: every page the account publishes carries it, whatever the work says, and the studio
has no control for it ([ADR 0014](0014-publish-pipeline.md), Decision 12). Worked out at each change
of the studio (`changed`, `saved`, `open`), asking the server nothing; listeners are told only
when the answer flips. Not for work that is not the account's page: drawings of one's own, or a
tab that has stopped saving to the account (signed out, or the account's page held out by a copy
already kept aside); a tab from before a deploy still holds it and is compared. **A newer version
of a ready-made scene is no change**: the page pins its scene by id and version, and neither page
document changes, so the strip says nothing; the live page keeps the version it was published
with until a publish. A change the new scene forces into the page (a dropped palette) shows. *Since
item 23c* ([ADR 0025](0025-scene-versions.md), Decision 5): the studio pins work it opens on a newer
version to that version, so the work open does change, by the version alone, and the comparison
(`workOf`) leaves the version out, as it leaves out the handle and the badge.

## Decision 7: Revert to last published

From the strip, after its confirmation: the tab waits for a save on its way, then asks the server
what is live (one request, not per change). It goes back only to the revision the person was
shown (`moved` otherwise), not when nothing is live (`not-published`), and not over work that is
that revision already (`same`). The live page opens with `StudioControl.replace` (with the work's
own badge, since item 7: the live page's is the plan's), which sets the
work aside with the studio's own mechanism, with its own first sentence for the set-aside dialog;
the autosave sends it as any work (the last write wins, and says so). **With a copy already kept
the studio refuses**, nothing is lost or written over, and the person is told why, in the
warning tone. A published page this studio would not open is not opened. It is no publishing
operation: no audit entry.

## Decision 8: what the studio shows, through its seams

- **The strip** is item 4's (`StudioProps.notice`): `onHide` is now optional, and without it there
  is no X. It comes **and goes** at a quiet moment (`useShownQuietly` now keeps the host's last
  notice until then): going moves the page 40 px as much as coming. A strip of other news (another
  first sentence) is said again as it appears. The sign-in bar is a signed-out person's, this one a
  signed-in person's: never together.
- **The More menu** had no seam: **`StudioProps.menu`** (`StudioMenuItem`) adds the host's items as
  a group between the studio's and "Start over". The handout asked for the seams that exist; this
  one did not, and the design needs the items.
- **The row's hint** is the host's `address.hint`: "Not published yet.", "Published on…", "Published
  on… Your changes since then are not published.", and **"Not published." after an unpublish**,
  which the design does not draw.
- **The confirmations** (`app/studio/PublishingDialog.tsx`) are the studio's `Dialog` and `Button`,
  naming what the person was shown as they asked; the heading takes the focus. One dialog at a
  time: none opens while the question of which version to keep, the address picker, or another
  confirmation is open. As one closes, the focus goes back to what opened it or, when that went
  with what the dialog did (Revert's strip), to the More button, as does a strip that goes with
  the focus in it (the sign-in bar's X): never to the page's top.
- **Dates** come from one function (`dayAndTime` in `drafts/messages.ts`, which the question's
  `moment` now uses too), in the person's time zone and en-GB words.

## Decision 9: an old copy of the route

Back and Forward bring the studio's route back as the server first sent it, and no draft revision
can tell its published state is old: publishing moves none. The studio, opened again for the same
account in the same document, starts from what this document heard last (memory, not storage)
and asks the server at once, as when the tab is looked at again. A first opening, as after signing
in, asks nothing more: the server has just read for it.

## Considered and not taken

- **The pipeline's columns nullable now** (Decision 1). **A hash of the published work** in every
  answer instead of the document: an async digest at each change, and Revert needs the document.
- **The comparison on the server**: a request per change, or a strip two seconds late.
- **Revert as a server operation** that writes the draft: a fourth write path, and the work here
  would not be set aside.
- **`published_at` for the order**: see `number`. **The audit log for "what was live before"**:
  reading the log for behaviour.

## Costs and risks

- **Every answer carries what is published**: no query while nothing is live (every page until
  item 10); while a revision is live, two more per save, look and claim, and its page document.
- **Publishing stamps `updated_at`**, so the question of which version to keep says a page "saved"
  at its last publish. The release reads it as a write; a published page is never released anyway.
- **A change of address after publishing** changes no comparison: the strip says nothing, and the
  live page keeps the old handle in its document until a publish. Item 10's. *Since item 8b*: the
  change renders the live work again at the new address, so the live page names it; only when that
  render cannot be done (no turn left, an upload that fails) does it keep the old one, until a
  publish of a change (the studio offers no publish of the same work, nor a claim of the address the
  page has), or until the nightly job retries it, which it does since item 11a, by the founder's
  decision of 7 December 2026 ([ADR 0015](0015-link-preview-image.md), "What item 8b adds";
  [ADR 0016](0016-abuse-controls.md)).
- **Two messages at once**: when Revert finds another device's save, "Changed elsewhere" and the
  revert's sentence are said together, and the live region says the last; the save then says it
  replaced the other version.
- **On laptop windows near 900 px** the strip's second sentence ended in an ellipsis with a long
  address. **Settled** (the founder's answer, 1 December 2026: "Shorter button"): below a width the
  strip's button says "Revert", with no icon, as it does on a phone, by the same two class names
  (`hide-narrow`, `show-narrow`) under a wider media query of the host's
  (`app/studio/publish.module.css`). The width is measured: the whole sentence with the longest
  date the strip can show ("30 September 2025, 04:44", another year's, in the theme's Inter) and a
  30-character address of ordinary letters needs 1093.2 px beside "Revert to last published" and
  965.6 px beside "Revert", so the button says "Revert" from 900 to 1093 px. With that address and
  date the sentence is whole from 966 px; at 900 px, where it cannot fit beside either button, its
  date is still cut, its first sentence whole and the whole of it said. An address of 30 of the
  widest letter ("m") needs 1257 px beside the long words and 1130 beside "Revert"; with it the
  date is cut below 1130 px, and between 1094 and 1257 px beside the long words. With an address
  of 12 characters the whole sentence fits from 900 px. `tools/publish-checks.ts` checks both.
- **A fresh visit to the studio by the home page's link** shows what this document heard last until
  the server's answer, which may be older than the route when another device changed it meanwhile.
- **Revisions are never removed** while the page lives: a row per publish, up to 64 KB each, and,
  since item 8b, one per work rendered again at an address it had not been rendered at (going back
  to an address the page held points at the revision there): at most works times addresses.

## Open questions

- How long revisions are kept, and whether a person may choose among them.
- ~~Where item 10 renders and uploads.~~ Settled by [ADR 0014](0014-publish-pipeline.md),
  Decision 1: before the transaction, with the revision's id made beforehand (`publishPage`'s
  `made`), and the row written whole with it and the HTML's hash (`html_sha256`, Decision 9 there);
  the pointers are written inside the transaction, under the page's lock, by every operation
  here (`TellEdge`).
- Whether "Revert to last published" should be in the audit log.
- ~~Whether "Not published." is the founder's words for a page taken down.~~ Confirmed by the
  founder on 1 December 2026, over "Not published yet.". So is "Publish the version before" as it
  is: it goes by the order of publishing, one step further back at each press.
- ~~What gives way in the strip near 900 px.~~ The button's words (Costs, above).

## Checks

The pull request lists the tests, the browser checks (`tools/publish-checks.ts`) and each guard
taken out, with what caught it.
