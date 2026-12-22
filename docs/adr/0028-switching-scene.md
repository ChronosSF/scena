# 0028. Switching scene keeps the links: where each goes, the links with no drawing kept on the page, and what a page remembers so that going back gives it as it was

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 22 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AK on 22 December 2026: the question's two
  forms and the toast; the "Not placed" section of the Links panel, by that name; the form of a link
  not placed, with "Put it on", which swaps with no question, and "Remove this link", for a link not
  placed alone; links not placed last in the plain list, unmarked for visitors; and the rule for
  where the links go. The founder's coordinator, who briefed the item and reviewed it. Claude as the
  implementer, who decided what the sheet leaves open: each such decision is marked **(open)** below.
  Vittoria approved the five differences from the sheet, and the words it does not hold, on 22 December
  2026 (each under its own heading, below).
- **Scope:** [issue 46](https://github.com/ChronosSF/scena/issues/46), plan §2.2. Not part of it: the
  second scene itself (issues 43, 44), without which nobody sees any of this: the picker lists one
  scene, and it is built and checked against the checks' second one (`smallDesk`,
  `packages/scenes/testing`); going from or to a scene of one's own drawings, which asks and replaces
  as it did; the palettes of each plan (item 27).

## Context

Opening another ready-made scene replaced the page: the links, the name and every word typed went,
after a question that said so. The plan (§2.2) has the links matched to the new scene's drawings by
kind, then by order, the rest kept in a "not placed" list, and "nothing is lost"; the issue's "Done
when" is that desk, pinboard, desk loses no link.

A page's links are keyed by its scene's slots (`links`), and everything downstream reads them through
the scene: the renderer draws a link where its slot has a drawing. A link with no slot has nowhere to
be in that.

## Decision 1: the rule, and its corners

`rebind(page, fromScene, toScene)` in `@scena/scene` (`rebind.ts`), pure. As the sheet's table has it:
the links the person changed from what the scene wrote come, on or off; to a drawing of their kind,
the first with the first in the plain list's order; then to the drawings still free, in that order
(but for links that are off, below); the rest are not placed. A word left as the old scene wrote it
becomes the new scene's; a typed one stays. The name, the bio, the mode and the motion are kept, and
the palette where the new scene offers it, else its first. What the table leaves open, and the one
place the rule departs from it:

- **A link not placed is one of the page's links at the next switch (open)**, after the ones on
  drawings: a later scene with a drawing of its kind gets it, by the same rule. So a drawing that is
  free while a link waits that may have it (its own link emptied by hand, say) is taken as the page
  passes through another scene and comes back: the one thing that is not as it was.
- **Where a link was comes before its kind (open).** On a scene the page has been on, each link goes
  first to the drawing it was on there. By kind and order alone, two links of one kind could come back
  exchanged, and a link that had gone to a drawing of another kind could come back on a third.
- **A link that is off never goes to a drawing its scene does not let a page turn off (open).**
  Putting it there would turn on what the person turned off. It waits instead, off: not on the page,
  and "Off" in its row. Put on such a drawing by hand, it comes on.
- **The links that are on take the drawings first, and one that is off never takes a drawing by order
  (open)**, from the founder's coordinator's review of 22 December 2026. An off link hides the drawing
  it has. So the links that are on go by kind and then by order; an off one then has only a drawing of
  its own kind that none of them took, and otherwise waits under Not placed, off. Where a link was comes
  before this, off or on, so that the way back is exact. **This departs from the sheet's row "Then, by
  order", for off links alone**: as drawn, "links still without a drawing take the drawings still without
  a link", on or off, and a desk whose one change is its shop turned off would open as the small desk
  without its notebook. Approved by the founder on 22 December 2026.
- **The scene's words (open).** "As the old scene wrote it" is the slot's own default, title,
  description and button text each by itself, and the plain list's heading. A link not placed has no
  new wording to take, so it keeps the old scene's, noted as such, until a drawing gives it one. A
  word the person typed that happens to be the new drawing's own is noted as theirs, or the way back
  would replace it.
- **The palette comes back (open)**: the one the new scene does not offer is kept beside (`theme.wanted`)
  and is the page's again on a scene that offers it, unless the person has chosen another.
- **A link for a drawing its own scene does not have (open)**, which an import can leave in a page, on
  no page and in no panel, comes too, as a link of no kind ("Custom"): seen, for once, and named in the
  question.
- **A link with nothing typed in it brings nothing (open)**, also when it had come from another scene:
  "open" with no note, on a commission link, is what the drawing says by itself.
- **The same scene chosen again (open)** asks and opens as any other, and changes nothing.

`packages/scene/test/rebind.test.ts` holds the table and each corner, and 300 pages edited at random
through eight switches among four scenes each (40,000 were run once): no address lost, every page
valid, every way back the page as it was but for the one thing named above.

## Decision 2: the format

Three optional additions to `PageDocument`, schema version 1 as before:

| Field | What it is |
|---|---|
| `notPlaced?: Link[]` | the links with no drawing in the page's scene, in the order the plain list has them: the same link (`LinkContent`), held to the same limits by the same check, with its `origin`. No key when there are none, never an empty list |
| `links[…].origin?` | on a link that came from another scene: the slot it was first on (`slot`), what it is for (`kind`), where it was in each scene before (`was`, eight at most), and which of its words are a scene's (`wrote`), where the drawing does not tell |
| `theme.wanted?` | the palette the person had, while this scene does not offer it |

- **Optional fields, and no new schema version**, as `hideBadge` was added (ADR 0022): §3.7's migrations
  are for a document that has to be rewritten, and none does. A page without the fields is valid and
  means what it meant. Nothing writes them but a switch and what follows one, so every stored page,
  draft and revision is the text it was; the renderer gives the same bytes for them (the snapshots,
  `pnpm parity`), and the page's script is unchanged, by its hash.
- **A list on the page, not links under made-up slots.** `links` stays what it is, keyed by the scene's
  slots; a key no slot has is, today, a link nobody sees.
- **What a link was is on the link**, so that it goes with it through a swap and goes with it when it is
  removed: the page keeps no copy of what it was, and a removed address is gone from it.
- **A page that went to one scene and came back is to the letter the document it was**, nothing kept:
  what its links would remember is dropped when the rule alone makes the page they come from. Otherwise
  it is kept, so that a link moved by hand on one scene is there again after a look at another.
- **At most 16** links not placed (`LIMITS.notPlaced`), twice the most a scene has room for. A page
  hardly comes near it: a switch and a swap keep the number of links, and one is added only on a drawing
  left free. An imported page can, and a scene that would leave more is then not opened, with a
  sentence, rather than any being dropped **(open)**.
- **Their ids are worked out, not stored** (`notPlacedIds`): the slot it was first on, which its clicks
  were counted under, with a number after it where a slot of the scene, or a link before it, has that id
  ("shop-2"). A slot a scene gets later (a minor, ADR 0025) then never makes a page invalid.
- **An older build** (a deploy rolled back) opens such a page, keeps the fields through its edits, since
  the validators let a field they do not know through, and shows and publishes the page without those
  links until the newer build is back.

## Decision 3: every place that reads a page's links

The renderer's `shownLinks` is the one list of the links a page shows: the plain list is drawn from
it, and the publish pipeline asks about its addresses, so that the two cannot disagree. A link not
placed is in it, last, while it is on and the page shows its plain list. **So wherever a visitor can
follow it, it is treated as any link**:

| Place | A link not placed |
|---|---|
| The published page (`renderer/render.ts`) | a line in the plain list, as any, its address through `safeHref`; an entry in the page's data for the script, for its click's beacon, with no word that is nowhere on the page. Its description, button text and note are not sent |
| The plain list off | not on the page, not in its data, not asked about, stops nothing |
| What stops a publish (`publishing/rules.ts`) | needs a title and an address, as any link the page shows; its row in "This page cannot be published yet" opens its form |
| Web Risk, at a publish and each night (`rules.ts`, `takedown.ts`) | **asked about**; listed, it stops the publish, or takes the page down and is named to its owner |
| Clicks (the page's script, the Worker, the nightly count) | counted under its id; the Worker takes any id of the format's shape, so nothing changes there |
| The stats page | its row, by its title. Its clicks from before the switch are under the same id, unless the scene has a drawing of that id |
| The link preview image | nothing: it draws no list |
| The account's draft (`packages/db`, `draft.ts`) | validated with the page, refused with its path (`notPlaced[0].url: …`), stored in the draft's JSON and in each revision; "Download my data" has both whole |
| The autosave (`drafts/autosave.ts`) | saved and compared as the rest of the page. What a page keeps of its earlier scenes (`origin`, `wanted`) is saved, and is **no change of the person's**: it never asks which version to keep nor says "You have unpublished changes" |
| "Which version to keep" | counted among each version's links |
| The studio's saved work, undo, export and import | in the page, so in all of them; an import onto another scene keeps them |
| The page's checks (`lintPage`) | named among the links with no address |

A page rendered again with nobody pressing Publish (a change of address, Pro ended) is its revision's
document, links not placed included.

## Decision 4: the studio

- **The question** is the dialog that was there, with its sentences (`switching.ts`), and the page is
  worked out again when it is answered, since a host may have given it an address meanwhile.
- **"Put it on" is a menu drawn as a select (open).** Its choice acts at once, as the sheet has it; on a
  closed `<select>` an arrow key or a letter chooses (on Windows and Linux), so the keyboard would have swapped on the way to
  the drawing it wanted. The menu is the studio's own: Enter opens it, the arrows move, Enter chooses.
- **The focus (open)**: after a put, the inspector, which now shows the drawing's form, at its top and
  not in a field, which would raise a phone's keyboard; after a removal, the next row, or the one
  before, on a phone with the Links tab brought back. Each is said in the live region.
- **One step to undo each (open)**: the switch, a put and a removal share theirs with nothing typed a
  moment before or after (the store's `alone`), where edits within 0.7 s are otherwise one step.
- **The fields are a drawing's link's own**, the same components: they are given where the link is, on a
  slot or in the list. A link with a wording of its own for the plain list has that field too **(open;
  not drawn)**: it is what visitors read, and changing the title alone would change nothing on the page.
- **A commission link shows its status wherever it is (open)**: on a drawing with no sign of its own
  the renderer draws one, as it does for any link with a status, and the form offers it there.
- **In a scene of one's own the section shows too (open)**, in the Layers panel: a page imported there can
  bring links not placed, and a link on the page has to be somewhere its owner can see it.

## Where the studio differs from the sheet (approved by the founder on 22 December 2026)

1. **"Put it on" is a menu**, drawn as the sheet's select (Decision 4).
2. **The form of a link not placed has "Wording in the plain list"** when the link has one (Decision 4;
   row 12 below).
3. **"Not placed" shows in the Layers panel too**, in a scene of one's own drawings (Decision 4).
4. **A link that is off never takes a drawing by order** (Decision 1).
5. **Two of the sheet's sentences are left out when none of the links not placed is on**, since they
   would not be true (row 16 below).

## Words the sheet does not hold (approved by the founder on 22 December 2026)

Rows 1 to 15 are the wordings; row 16 is the fifth difference above, which adds none.

| | Where | Words |
|---|---|---|
| 1 | the question, one link, every link fitting | "Your name, words, colours and links come with you. Your link goes on one of its drawings." |
| 2 | the question, no link changed | "Your name, words, colours and links come with you." alone |
| 3 | the question, one link on a drawing; one with none | "One link goes on its drawings: Sketchbook."; "One has no drawing there: Prints. It stays on your page in the plain list until you give it a drawing." |
| 4 | the question, no link on a drawing | "Two links have no drawing there: …" ("One link has …") |
| 5 | the question, the plain list off | "Two have no drawing there: Prints and Instagram. Visitors do not see them: the plain list is off." (the panel's own words; "it" for one) |
| 6 | the question, a link that is off | after the rest: "Instagram stays off." ("Prints and Instagram stay off.") |
| 7 | the toast, one link | "Opened Small desk. 1 link is on its drawings; 1 is under Not placed."; "Opened Illustrator's desk with your link." |
| 8 | the toast, no link on a drawing; none at all | "Opened Small desk. 2 links are under Not placed."; today's "Opened Small desk. Choose a drawing to give it your link." |
| 9 | the panel's note, the plain list off | the sheet's sentence between its two others: "These links have no drawing in this scene. Visitors do not see them: the plain list is off. Open one to give it a drawing." |
| 10 | a row, in place of its kind | "Off" and "No address", as a drawing's row says them |
| 11 | the form's line under the title, off | "Shop link · Not placed · Off" |
| 12 | the form, a link with a wording of its own | the field "Wording in the plain list", with its hint, as on a drawing's link |
| 13 | a screen reader, after a put | "Prints is on Notebook. Sketchbook is under Not placed." (the second sentence when one came off) |
| 14 | a screen reader, after a removal | "Removed Prints." |
| 15 | a toast, for a page past the limit (an imported one, as good as always) | "Small desk would leave 18 links not placed, and a page keeps 16 at most. Remove some first." |
| 16 | the question and the panel's note, none of the links not placed on | the sheet's words without the sentence that would not be true: "One link has no drawing there: Framed print. Framed print stays off." (no "It stays on your page in the plain list until you give it a drawing."); "These links have no drawing in this scene. Open one to give it a drawing." (no "Visitors find them in the plain list."). With one of them on, both are said as drawn |

"Custom" is said of a link that was on a drawing of no kind ("Custom link · Not placed"), as the form of
such a drawing says already.

## Costs and risks

- **A link with no status on a drawing that has a sign says "open".** The desk's envelope is drawn with a
  flag, and the renderer says "open" for any link on it with no status: so Prints, put on the envelope by
  order (as when the commissions are turned off) or by hand, is "Prints · open". It did before for a link typed there; the rule now can bring one.
  Its form has the status, to close it, and no way to say none. Not mended here: it is the renderer's
  rule for existing pages.
- **A link titled as its drawing is.** With the title left as "Sketchbook", the desk's word, the question
  names the link "Sketchbook" and the small desk then calls it "Notebook", as the sheet's rule for words
  has it; taken off that drawing by hand it waits as "Notebook".
- **Clicks are counted by slot**, so a link that moves to a drawing of another id starts again there, and
  its earlier clicks are "A link no longer on the page", as after any change of links.
- **The studio's build** carries the rule and the two forms; the published page's script does not change.

## Checks

`packages/scene/test/rebind.test.ts`; `packages/studio/test/switching.test.ts` (the sentences to the
letter, the switch, a put and a removal each one step, the selection, an import);
`packages/renderer/test/render.test.ts` (the lines, their order, off, the list off, addresses and
escaping); `packages/db/test/rules.test.ts`; `apps/web/test/pipeline.test.ts` (what stops a publish, the
addresses asked about, a publish end to end, a listed link), `takedown.test.ts`, `stats-page.test.ts`,
`drafts.test.ts` and `account.test.ts`. `pnpm verify:studio`: `switchChecks`, at 1440 and 375 px, by
mouse and keyboard, and axe and the menu in each look (`a11yChecks`). `pnpm verify:runtime`: a click on
its line sends its beacon. `pnpm verify:web`: a page with a link not placed saved to the account, stopped
by Google's list, and published, its line last in the list (`tools/pipeline-checks.ts`).
