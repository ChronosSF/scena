# 0025. A ready-made scene that changes: its version, and work saved on an earlier one

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 16 December 2026
- **Deciders:** Claude as the implementer, on the coordinator's brief for item 23c. Vittoria (founder)
  approved the one thing a person hears that changes, the cat's name for a screen reader, on 17
  December 2026 ("Approve", to "Approve the cat's screen-reader name, "Cat: …"?"; What a person hears,
  below); nothing a person sees changes.
- **Scope:** [issue 125](https://github.com/ChronosSF/scena/issues/125): the rule for a ready-made
  scene's version, what a page and a published revision record of it, work saved in a browser on an
  earlier version, and the rule's first use, the cat's name. Not part of it: the palettes (issue 45),
  new scenes (43, 44), switching a page's scene (46), publishing live pages again after a scene
  changes (121), where a scene of a person's own is stored on the server (65), any new word or screen.

## Context

The desk is the only ready-made scene, and it had not changed since the web app could save to an
account. [ADR 0005](0005-database-package.md) left "Scene versions will need a rule", and the plan's
§3.7 has semver and a slot map for scenes in general, with a prompt that offers a page a new version:
nothing said what a ready-made scene's change does to the work people have on it.

One thing was known to break, read from the code: the studio keeps a copy of the scene in the browser
with the work, and the web app saves to the account only while that copy is a ready-made scene as it
ships (`onReadyMadeScene`, a comparison of the whole scene). **Reproduced before this change, in
headless Chrome against the local stack:** a person signed in, chose the desk at 1.0.0, typed a title
of their own and saw "Saved" (the account's draft at revision 1, on 1.0.0). The desk was then changed
(the cat's name, 1.0.1) and the app built again. The same browser, its storage and session kept,
opened the studio on the old copy (1.0.0, "{title} the cat: {list}"); the indicator said "Saved in this
browser", with the tip for drawings of one's own; Publish was gone and Export was the primary; the strip
for drawings of one's own offered "Tell me when it can"; a new title was saved in the browser and none
of it was sent (no save in 4 s, the account's draft still at revision 1 with the old title); no dialog.

## Decision 1: what moves a ready-made scene's version, and by how much

A ready-made scene's `version` is semver, moved by what its change does to the pages filled in on it:

- **Patch** (1.0.0 to 1.0.1): nothing a page fills in changes, and there is nothing new to fill in.
  Words a page does not write (a slot's `a11yLabel` and `label`, the scene's `name`, `copy` and a slot's
  `defaults`, which only new pages take), a drawing retouched (its art, its place, its tap area), an
  effect's numbers, a palette's colours with its id kept.
- **Minor** (1.0.x to 1.1.0): something a page can newly fill in or choose, and nothing a page filled in
  goes: an optional slot added, a palette offered, a part added. A page valid on the earlier version
  is valid on this one as it is. Where the addition shows on pages that have not filled it in (the
  renderer draws a slot a page has no link for, with the slot's own wording and no address), the change
  that adds it says what those pages show before it ships.
- **Major** (1.x to 2.0.0): something a page filled in is gone or renamed: a slot taken out or its id
  changed, a palette dropped or renamed, a slot that may no longer be turned off. A page valid on the
  earlier version may not be on this one. As the plan's §3.7 has it, a major ships with what moves its
  pages (a slot map, a palette's successor), written with it. That move has to cover the three places
  that go by the scene's id alone, whatever version a page names: the web app's `pinned`, which pins the
  account's page and the published one to the version it ships, and the server's `checkDraft` and
  `sceneOf`, which check and render against it. Only the studio's loading holds a major back
  (`currentOf`).

**Work saved on an earlier version crosses a patch or a minor by itself** (Decision 4), with no prompt
and no word: the plan's "A new version of this scene is available" is for a scene a person bought
(phase 3), whose versions are stored; a ready-made scene is the app's own, and its pages are checked and
rendered against the one version the app ships (Decision 2). **A major is never crossed by itself**:
work on an earlier major stays on its copy, as a scene the person changed does (Decision 3), until the
major ships with its move. `currentOf` refuses an earlier major whatever its fingerprint.

**The palettes (issue 45) under this rule.** Their colours retouched for contrast, with their ids: a
patch. A sixth palette offered: a minor. Two for Free and six for Pro: the plan's rule (item 27,
`publishing/rules.ts`), not the scene's; the scene does not change. A palette dropped or renamed: a
major. ADR 0005's open line is what that would do without a move: a page that uses a palette the scene
no longer has fails `validatePage` against the scene as it ships, so the server refuses its drafts and
stops its publish, and the studio's `reconcile` would put the scene's default palette in its place as
it opens, with no word. So a palette is not dropped from a ready-made scene: it keeps its id with new
colours (a patch), or the palettes' item ships a major with a migration to a named successor and a
sentence for the person, drawn first. This item builds neither.

The cat's name is the rule's first use: words for a screen reader, a patch, 1.0.0 to 1.0.1.

## Decision 2: what a page and a published revision record

- **A page pins `{ id, version }`: the version of its ready-made scene it was last saved on in a
  studio.** The studio pins a new page to the scene it is made on (`blankPage`, `pageFor`), a page
  imported or moved onto a scene to that scene (`importFiles`), and work it opens on a newer version to
  that version (Decision 4). The web app pins the account's page and the published one, as the studio
  opens them, to the version it ships (`autosave.ts`, `pinned`). **The account's draft takes the new
  version with the next save of the work**: the version alone is no change (Decision 5), and nothing is
  sent for it.
- **A revision keeps `scene_id` and `scene_version` from its document**: the version its draft was last
  saved on. **The server finds a ready-made scene by id alone**, to check a draft (`checkDraft`) and to
  render and check a publish (`sceneOf`), and renders with the version it ships; the version is a record,
  never asked. So a draft saved before a change and published after it with no save between is rendered
  on the new version and records the earlier one, and a revision rendered again at a new address or with
  the badge put back is the same work and keeps its document's version.
- **A published page is a file at the edge: it keeps the scene it was rendered with until it is
  published again.** Every page published before this change keeps the cat's old name; "Publish the
  version before" points the address back at a revision's file as it was rendered. Nothing publishes live
  pages again after a scene changes (issue 121). **Superseded by the founder's decision of 26 December 2026**
  ("every night as built", issue 121), told that it ends what this says: the nightly job renders again
  every live page this server would render otherwise ([ADR 0014](0014-publish-pipeline.md), "What issue 121 adds"), so a patch or a minor reaches live pages
  within a day, as it reaches drafts, with no word to their owners; the version a revision records stays its
  document's. So the change that ships a minor whose addition shows on pages that have not filled it in
  (Decision 1) says what live pages show, not drafts alone; and a major's move has to cover them before it
  ships, since they are rendered through `sceneOf`, one of the three places named there.

## Decision 3: an earlier version told from a changed copy, by its content

`SHIPPED` (`packages/scenes/src/index.ts`, the package both apps read) lists every version of each
ready-made scene that has shipped, by id and version: the SHA-256, in hex, of the scene's canonical JSON
as it shipped (`fingerprint`), 64 digits beside the word, plainly a content hash. The desk's two lines
are about 150 bytes where the earlier scene whole would be 25 KB. A line is added with each change to a
ready-made scene and never changed or taken out.

`currentOf(scene)` is the ready-made scene a copy is, as this build ships it, when the copy is
untouched: as it ships now (canonical JSON equal), or as it shipped at an earlier version of the same
major (its fingerprint the one listed). Otherwise null, and **a copy that is not recognised is never
replaced**: one the person changed, one made a scene of their own ("Open Pia's finished desk": the same
id, licence `private`), a version this build does not know, an earlier major.

**Made without waiting**: the studio opens saved work as it loads, in its store's constructor, before
anything can wait, and the browser's own digest (`crypto.subtle`) answers only later. So the SHA-256 is
written in TypeScript (`src/sha256.ts`, about 60 lines, the UTF-8 included, since the package is plain
ECMAScript), held to Node's on texts of every length around a block's end. It runs once per opening,
and only for a copy whose licence is `builtin`, whose id is a ready-made scene's and whose version is
an earlier one listed.

**What a wrong match would cost**: a copy that is not the earlier version as it shipped would be replaced
by the scene as it ships, and whatever differs in it lost from the work, unsaid. **Why it cannot happen
by accident**: a copy is compared only when its licence is `builtin` (a copy made one's own never is),
its id a ready-made scene's and its version a listed one, and it then has to hash to the 256 bits listed
for that version, which a copy that differs by one character does not. The studio does not let a
`builtin` copy change (its store undoes such a change), so one that differs came in by a file imported
by hand. The comparison decides only what opens of the person's own work, in their own browser.

`packages/scenes/test/versions.test.ts` holds each scene as it ships to the line listed for its
version: a change that does not move the version, or a version with no line, fails, and says the line
to add. `firstDesk()` (`packages/scenes/testing`) is the desk of 1.0.0 put back from the current one by
undoing each change since; the test holds it to 1.0.0's fingerprint, so the checks plant the old desk
itself with no second copy of it kept. A change to the desk adds its undoing there.

## Decision 4: where the rule runs: the studio's own loading

The studio moves the work, so that **both apps** have it: its store's reading of saved work
(`readSaved`, which `openSaved` and choosing set-aside work back, `swapForHost`, go through) and its
import of a scene file (`importFiles`). An earlier version, untouched, is replaced by a copy of the scene
as it ships, and the page is pinned to it; nothing else of the page changes, nor the selection or the
stash. An import of a recognised scene takes its drawings from this build and does not clean the file's:
found here, cleaning the desk's own drawings (`resanitizeFragment`) changed their text, so a file of the
desk exported and imported again was no longer the desk as it ships, and was saved in the browser alone.
Nothing is written at loading: the next save writes the work as it is open. The standalone studio
has no account, but its work would otherwise keep the old copy, and its old name for a screen reader,
for good. In the web app alone the rule would also come late: its autosave opens after the studio has
loaded the work and drawn it, and could only replace it then, through `replace`, which sets aside what it
replaces.

The web app's part is its comparisons: `onReadyMadeScene` reads `currentOf` (the scene as it ships now;
a scene replaced on loading is a new object, so no answer cached for the old copy stands for it), and
Decision 5.

## Decision 5: the version alone is no change

`workOf`, the autosave's one comparison of the person's work, leaves out the page's scene version, as it
leaves out the handle and the badge: the version moves when the studio opens the work on a newer one,
which the person did not do. So it never asks which version to keep (`whichOpens`), never shows the
unpublished-changes strip, and "Revert to last published" finds nothing to go back to over work that is
the live page but for it ([ADR 0011](0011-page-revisions.md), Decision 6, said so; now the code does).
What the tab knows the account has (`acked`) is the account's page pinned as the studio opens it, so
nothing is sent for the version alone either. The server's own comparison of a publish with the live
revision is of whole documents: a draft that differs from it by the version alone is a new revision,
rendered on the scene as it ships, and only a change of the person's offers Publish, as before.

## Each case

| Case | What happens | Held by |
|---|---|---|
| Work here on 1.0.0, signed in, opened after the change (the issue's) | opens on 1.0.1 with every change of the person's; "Saved"; nothing sent until the next edit, which goes on 1.0.1; no question | `drafts.test.ts`; `scene-version-checks.ts`; `repro.ts` in the evidence |
| The same signed out, then signing in | opens on 1.0.1 signed out, as for anyone; signing in: with no page in the account its first save makes one on 1.0.1, and over the account's page from before the change it is the same work, so no question unless the person typed something else | `drafts.test.ts` (whichOpens) |
| The account's draft on 1.0.0, a browser with nothing saved | the account's page opens on 1.0.1, pinned to it; "Saved"; nothing sent | `drafts.test.ts` |
| `whichOpens` and the question | the version alone never raises it, with or without a record | `drafts.test.ts`; `scene-version-checks.ts` (no dialog) |
| The strip on a page published with 1.0.0 | no strip for the version alone; a change of the person's shows it | `drafts.test.ts`; `scene-version-checks.ts` |
| "Publish the version before" to a revision recorded with 1.0.0 | the address shows that revision's file, rendered on 1.0.0; nothing compares versions | `db.test.ts` |
| Work set aside, and the stash | set-aside work on 1.0.0 opens on 1.0.1 when chosen back, its selection and stash with it; the stash is kept as it is | `store.test.ts` |
| A file exported on 1.0.0, imported after | the scene file opens as the desk of 1.0.1, the page pinned to it, its words kept | `verify-studio.ts` |
| A tab left open across the deploy; another device (A, B, A) | A still holds 1.0.0 and its old build: its saves are refused as from before a deploy, "Reload to save" (ADR 0007), its work recorded; were they taken, the server would check them against 1.0.1 by id and keep them pinned 1.0.0. B, on 1.0.1, opens the account's page as the same work, saves on 1.0.1. A, loaded again, moves its work to 1.0.1; with nothing typed since it opens B's version quietly, with something typed it asks which to keep, as two devices always have | `drafts.test.ts` (whichOpens) |
| A deploy rolled back | a browser that saved the newer version meets a build that does not know it: its copy is not recognised, so it stays, "Saved in this browser" with the strip for drawings of one's own, until the newer build is deployed again, when its copy is the one that ships and its record sends what was typed meanwhile. The server takes drafts pinned to the newer version by id. Not mended: recognising a version a build has never seen would mean replacing a copy it cannot vouch for | `versions.test.ts`; `drafts.test.ts` |

## What a person hears (approved by the founder)

- **The cat's name for a screen reader** is `"Cat: {list}"`, as the other four drawings' are
  ("Sketchbook: {list}"), where it was `"{title} the cat: {list}"`. On Pia's sample page: "Cat: Monthly
  letter" (was "Biscotto the cat: Monthly letter"). With the desk's own wording, a new page's: "Cat: The
  cat" (was "The cat the cat: The cat"). With a link titled "Newsletter" and no plain-list wording: "Cat:
  Newsletter" (was "Newsletter the cat: Newsletter"). Spoken on a published page, and on the studio's
  canvas and in its Preview.
- Pages published before this change keep the old name until they are published again (*superseded by
  the founder's decision of 26 December 2026*, issue 121: until the nightly job renders them again).
- No word, screen or dialog is added or changed. A person with work saved on 1.0.0 sees after the
  change what they saw before it ("Saved", Publish), where without this item they would have seen
  "Saved in this browser" and the strip for drawings of one's own.

**The founder's answer.** Vittoria was shown, on 16 December 2026, the three names above, before and
after (Pia's sample page, a new page with the desk's own titles, a link titled "Newsletter"), and was
told, not asked, that the name is shaped like the other four drawings', that pages published before keep
the old name until they are published again, and that no word, screen or dialog is added. To "Approve
the cat's screen-reader name, "Cat: …"?" she answered **"Approve"** on 17 December 2026. The name is
`"Cat: {list}"`, as built.

## Costs and risks

- **A line to add by hand** with each change to a ready-made scene, and its undoing in `firstDesk`; the
  test says both.
- **A major waits for its move**: work on an earlier major stays on its copy, saved in this browser alone.
- **`scene_version` is the draft's, not the file's** (Decision 2).
- **A deploy rolled back** leaves browsers that saved the newer version saving in the browser alone until
  it goes forward again (Each case).
- **The studio's bundle** carries the SHA-256 (1.9 KB minified, 1.1 KB compressed, measured alone with
  esbuild) and the list; the published page's runtime does not change.
- **Saved work keeps its old copy in the browser's storage** until the next save: the move is made again,
  the same, at each opening until then.

## Checks

`packages/scenes/test/versions.test.ts` (the SHA-256 against Node's; each scene as it ships listed under
its version; the list's lines; `firstDesk` as 1.0.0's fingerprint; `currentOf` on the scene as it ships,
an earlier version, a copy changed by a drawing, a word or its name, a copy made one's own, an unknown
version, another scene and an earlier major); `packages/studio/test/store.test.ts` (saved work on 1.0.0
opened on 1.0.1 with its selection and stash, nothing written; a changed copy and one made one's own kept;
set-aside work chosen back); `apps/web/test/drafts.test.ts` (`whichOpens` with the version alone;
`onReadyMadeScene`; the autosave's opening in the issue's case and on an empty browser; the strip; Revert);
`packages/db/test/rules.test.ts` and `db.test.ts` (a draft on 1.0.0 taken by id; revisions recording the
version, the version before going back to one recorded with 1.0.0); `packages/renderer/test/render.test.ts`
(the cat's name on the sample page and with the desk's own wording). `pnpm verify:web`:
`tools/scene-version-checks.ts`. `pnpm verify:studio`: `versionChecks`. `pnpm parity`: the cat's name, a
third change named with its reason.
