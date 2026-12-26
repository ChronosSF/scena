# 0015. The link preview image: the renderer's SVG fitted by the rasteriser's own measure, drawn at publish with static font files, under the page's address by its revision

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare or Google.
- **Date:** 2 December 2026
- **Deciders:** Vittoria (founder), who approved the design on 30 November 2026 (sheet K) and on
  2 December 2026 chose where the image's lettering comes from ("Download the 13 files"), with
  Claude as the implementer
- **Scope:** [issue 24](https://github.com/ChronosSF/scena/issues/24): `renderOg` in
  `@scena/renderer`, the PNG made in the publish function with `@resvg/resvg-js` and uploaded beside
  the page, the Worker's route for it, and the tags a published page names it by. Not part of it: a
  preview of the card in the studio ("Your page is live" has none, and none is designed), custom
  domains (M4: the image's address is on the public host), a static image per scene (the plan's
  cut, not needed), the nightly recheck and take-down by an admin (item 11,
  [ADR 0016](0016-abuse-controls.md)).

## Context

Link previews in iMessage, WhatsApp, Slack and X are how most visitors first see a page. Sheet K is
the design: 1200 x 630, the page's own paper, lettering and palette in its light colours (an image
cannot follow the reader's dark mode); on the left the name as on the page, with its shadow and
tilt, the bio under it (three lines at most, then an ellipsis) and the address at the bottom; on
the right the scene as it is drawn, still, in its mat; no badge and no mark of Scena's.
`tools/out/approved-design/make-serve.ts` composed the sheet with the page's real CSS, and its
`card()` has every measure.

The issue names the rasteriser, `@resvg/resvg-js`. Its current release, 2.6.2 (26 March 2024; the
2.7.0 alphas of January 2026 too), is resvg 0.34.0 (May 2023). Tried here before anything was built
(`tools/out/item-8-evidence/resvg-probe/`), with the pages read on 2 December 2026 (the resvg-js
README, CHANGELOG, `Cargo.toml` and `index.d.ts`; resvg's CHANGELOG, `docs/unsupported.md`,
`docs/svg2-changelog.md` and README; simplecss's README and its selector types on docs.rs):

- **woff2 does not load in Node**: each of our files is "malformed font" to its font database, and
  nothing is drawn. The README's WOFF2 is the browser build's (`@resvg/resvg-wasm`, `fontBuffers`).
- **A variable face is drawn at its default instance whatever the weight**: resvg reads
  `font-weight` into a variable font's axis from 0.48.0 (July 2026), not in 0.34. Bahnschrift drew
  the same at 300, 400 and 700. Shantell Sans's default is 300, its name 800.
- **A letter the chosen file lacks sends the whole text element to another font**, not that letter
  alone, and where no file has it the rasteriser draws a box.
- Its CSS is simplecss's: class, type, id, attribute, universal, descendant, child and adjacent
  selectors and `:first-child`; no custom property, `@media` skipped. `mix-blend-mode` is drawn (the
  riso overlap came out as on the page), and so are nested `<svg>`, rotated text, a background's
  dot pattern, the clip to the mat and PNG drawings (looked at in the card of a studio export that
  has each). **A WebP drawing is not drawn**: resvg 0.34 has no WebP decoder, and leaves the image
  blank without an error (Open questions).

So the founder was asked how the card should get its lettering, and chose Google Fonts' own static
TrueType files, one for each face and weight, the whole face in one file.

## Decision 1: the card's fonts are thirteen static TrueType files, beside the typefaces' own

`fonts/` holds them (`shantell-sans-800-bc87ace8.ttf`: the face, the weight, the start of the
hash), downloaded on 2 December 2026 and recorded in `fonts/README.md`; `.gitattributes` marks
`*.ttf` binary. They are the image's alone: not in `FONT_FILES`, not served by the web app's
`/fonts/` or the Worker, named by no page. Their licences are the families' `OFL.txt`, there already.

Their data is beside the typefaces' own, keyed by the face, in a module of its own,
`@scena/scene/card` (`packages/scene/src/card.ts`): `cardFace(face)` gives a `CardFace`, its `files`
(weight and SHA-256, named by `cardFile`), the `letters` they have (a unicode-range list, the same
at every weight), the `xHeight` running text is scaled by (Decision 3), the pairs of letters it
`joins` by default (its optional ligatures), and the pairs resvg misplaces, `apart` (Decision 3).
It is not in `@scena/scene`'s index, and its letter classes are made when first asked for: the
studio, the web app's pages and the Worker load `TYPEFACES`, and only the card's code (the
renderer's `card.ts`, the publish function, the tools and the tests) reaches this (in `TYPEFACES`,
it was in the studio's single-file build, 620,912 bytes then and 614,707 once moved out, and in
the web app's client chunks, which now hold none of the files' hashes). `pnpm
typefaces` makes these from the files and says whether the table has them;
`packages/renderer/test/typefaces.test.ts` holds each file to its hash, name, family, weight,
letters, x-height and joined pairs. `cardHas(face, char)` says whether a face's files draw a
character: they have it, or each character of its canonical decomposition, which the shaper puts
together (Fredoka has no "ę" but has "e" and the combining ogonek).

## Decision 2: `renderOg(scene, page, measure)` writes one SVG that stands alone

`packages/renderer/src/card.ts`, which is `@scena/renderer/card` and not in the renderer's index,
for the same reason as the faces' card data. From what the page is rendered from: the palette's light colours
(`lightValues`, the values a page's custom properties take), the scene's face, the name, bio and
address, and the scene's drawing.

- **The scene** is `renderParts`'s own markup of the scene with its boil off and each part's frames
  left out, so that a part draws its `asset`, which is frame 1 by the format's rule ("so readers
  without frame support show a still drawing"). It sits in a nested `<svg>` in the sheet's box
  (471 x 518, 56 px from the top and the right), which fills it as a page's does.
- **Its stylesheet** (`cardCss`) is the page's art rules (the mat, the grid, the ink, each role's
  paint, the riso fills, lettering in drawings, the sticker), written by the same function as the
  page's (`artCss`, `css.ts`) with the values in place of the custom properties, and one rule of
  the card's own: what a page shows only when something happens is hidden (the rings, the tap
  areas, a drawing's selected and dark-mode parts, a background's dark base). Every other render is
  byte for byte what it was (Decision 7).
- **The name** is two text elements a line (its shadow, 5 px right and down in the first accent
  colour, then the name in the line colour), turned by the page's tilt about the left of its box's
  middle; its letter-spacing is the page's. Then the bio in the muted colour, then the address: the
  host in the muted colour, the handle in the line colour at 600, as two text elements side by
  side (resvg 0.34 is known to lose text when one element uses two fonts).
- What came from a person is escaped for XML (`esc`): a name of `</text><script>` is those letters.

## Decision 3: the text is fitted by the rasteriser that draws it

SVG does not wrap text, and the renderer has no font files. Its caller gives it a measure:
`CardMeasure`, how wide a text is in ems as a face, weight and letter-spacing set it. The publish
function's (`cardMeasure`, `apps/web/publishing/card.ts`) asks resvg itself, with the face's file
for that weight alone: the text set with a space and an "H" after it, where the H ends, less where
the space and the H end alone (the H's right edge is straight; the space keeps the text's last
letter from being kerned against the H, which was half a pixel at 34 px). Its widths are Chrome's,
measured against the same files: 27 texts at three sizes and weights, within 0.01 px.

Why this and not the others: numbers kept beside the typefaces would be every letter's width (800
and more letters in thirteen files) and still no kerning or ligature; reading the files' tables in
the web app would be a second font reader beside `tools/typefaces.ts`'s, and still not resvg's own
shaping. The measure costs two to three milliseconds a text; a card takes 17 for Pia's page and 26
for the hardest there is, each text measured once.

The rules, each held by a test with this measure (`apps/web/test/card.test.ts`, every face and
case) and with one of the test's own (`packages/renderer/test/card.test.ts`):

- **Where a line breaks**: between words, after a hyphen or an en dash before a letter, and inside a
  word only where it is wider than a line alone, at the last letter that fits, as the page's
  `overflow-wrap` breaks it. A word is broken by its letters' widths and then measured whole.
- **The name** is at the sheet's 104 px when it takes two lines at most; else at the largest whole
  size below that at which it does: set smaller, never cut. No floor: forty of the widest letter
  there is (Shantell Sans's Œ, 1.227 em at 800) come out at 22 px. Sheet K drew "Alessandra
  Montefiori" at 84 px by hand; the rule sets it at 89, the largest size at which "Alessandra" fits
  the 540 px column. A long single word is broken as the page breaks it ("Supercalifragilistic…"
  at 61 px in Shantell Sans, on two lines).
- **The bio**: at 34 px, 1.35 a line, 500 px wide, 44 px under the name; past three lines the
  third keeps as many of its letters as leave room for "…". No bio, no bio; a name with nothing to
  draw (Decision 3's letters) is left out, and the bio starts where it would have.
- **The address** is whole: at 28 px, and smaller when it would run past the text column, 540 px
  (sheet K's own longest, "scena.example/alessandra-montefiori", is 523 px). Thirty "m"s come out at
  15.8 px in Shantell Sans.
- **Baselines** are where Chrome puts them, which drew sheet K: the face's ascent and descent at the
  size each to a whole pixel, centred in the line box, the leftover's half floored (Blink's
  `FontHeight::AddLeading`). Measured: 164, 362, 407.9 and 559 px, Chrome's to a hundredth.
- **Running text in a face other than Shantell Sans** (the bio and the address) is set at the size
  that gives it Shantell's x-height, as the page's `font-size-adjust` sets it; the name is not.
- **Weights** are the face's own files': the handle's 600 is the next heavier where a face has no
  600 (Kalam's 700), else the next lighter (Patrick Hand's and Instrument Serif's 400), as a
  browser picks.
- **Letters a face lacks**: a text (the name, the bio) whose letters the page's face does not all
  have is set whole in the first curated face whose files have them all, since resvg sets a line
  in one file (a Bulgarian bio on a Patrick Hand page is in Shantell Sans; Hebrew is Fredoka's
  alone). Letters no face has (an emoji, Chinese) are left out, never drawn as boxes, and the spaces
  they leave close up. A name wholly of them leaves the card without a name. Where no face has all
  of a text's letters, the face with the most draws it and the rest are left out.
- **Ligatures**: the page's name is letter-spaced, and a browser makes no optional ligature in
  letter-spaced text ("Montefiori" is 587.92 px in Chrome, 588.95 in resvg with Shantell's "fi",
  587.91 without). The card keeps every pair its face joins apart in the name, with a zero-width
  non-joiner, which stops the ligature, draws nothing and leaves kerning be. Elsewhere ligatures
  are made, except where resvg misplaces one: every ligature of every card file drawn and set
  against its own advance found only Fredoka's "fi" and "fl", at all three weights, drawn with the
  next letter on top of them (0.378 em for 0.592). Those two are kept apart in every text of a
  Fredoka card; the test fails if another face or pair goes wrong, or if resvg mends these. The
  non-joiner is `ZWNJ`, made from its code point (U+200C) and nowhere written as itself, which no
  one could see; a test holds it to that one character.

## Decision 4: the PNG, drawn at publish

`drawCard(scene, page, fonts)`: `renderOg` with `cardMeasure`, then resvg with the thirteen files
and no system font (`loadSystemFonts: false`). Each text names its face and weight, and each
letter drawn is one its file has, so nothing falls back. Pia's card is 117,547 bytes; the cards
tried were 103 to 132 KB, under WhatsApp's documented 600 KB, the smallest limit of the four
(Decision 6). The same page gives the same bytes. **Time**: measured by `card.test.ts`, start to
end (every text measured, the SVG written, resvg's drawing and the PNG encoded): 85 to 150 ms for
Pia's card and 140 to 210 ms for the hardest (forty Œ, a bio of 120, a handle of 30 "m"s) alone,
and the test holds each under 1000 ms as the best of three whole makings: under the whole suite's
load one making has taken 585 ms, and other work beside a run (a CI runner's neighbours) is not
what the claim is about, while a card slow every time still fails it.

## Decision 5: uploaded beside the page, before the transaction

In `upload` (`publishing/decide.ts`), after the page is rendered with the image's address: the
image drawn, then the two objects put at once and both waited for, the image under `cardKey`
(`p/{pageId}/{revisionId}.png`, the contract's, beside `pageKey`) with `image/png`, by the same
`put` (the immutable cache header, never replacing). A publish whose image cannot be drawn uploads
nothing; one whose image or page R2 refuses writes no revision and points at nothing, and says
what any failed upload says ("That could not be done just now"); whichever of the two went up is
removed again (item 12b; ADR 0014, Decision 2). A publish that finds the page live draws and uploads nothing, and "the
version before" points at a revision whose image is there already. `og_r2_key` (ADR 0014,
Decision 9) is not a column: the key follows from the two ids, as the page's does.

## Decision 6: served under the page's address, by its revision

`https://scena.example/{handle}/{revisionId}.png` (`cardPath`, made by the pipeline from
`publicUrl`). The handle makes it the page's own address and lets the Worker ask the page's pointer
(`h:{handle}`), so that the image goes when the page does and follows it when it moves; the
revision makes every publish a new address, which link previews, keeping an image by its address
for a long time, fetch afresh, and the address never changes for a revision.

The Worker (`cardOf`, `apps/edge/src/worker.ts`): only a path that is a handle and a revision's id
to the letter (`/pia/<uuid>.png`, lowercase) is an image; anything else is what it was. The handle's
pointer, kept a minute like a page's, must be a published page's; then the object is
`cardKey(pointer.pageId, revisionId)`: that page's own image of that revision, the live one or one
before (a preview made from last month's tags still finds its image while the page is published),
and nothing of another page's, whatever revision is asked. *Since issue 121* a page rendered again at its
address goes on naming the image it had while that image comes out the same (`page_revisions.card`;
[ADR 0014](0014-publish-pipeline.md), "What issue 121 adds"). Unpublished, an address released with
nothing at it, no pointer: a plain 404, within the isolate's minute of the pointer's change. Served
through the edge cache, keyed by the object, with `CARD_HEADERS`: `image/png`, `nosniff`, a year,
immutable. On a custom hostname, which has its page at "/" alone, there is no image.

**An address the page left** sends the image on as it sends the page on, by the same code (`left`,
ADR 0013, Decision 6): while the hold lasts, `/{old}/{revisionId}.png` is a 302 with `no-store` to
`/{new}/{revisionId}.png`, the same revision's image at the page's address now, which answers as
above; once the hold has ended, what the page gets there ("No page here"). The live page's tags
were written when it was published, at the address it left, so this keeps its previews' image
while the old address is held.

## Decision 7: the tags, written for a publish alone

`RenderOptions.card`, the image's address, which only the pipeline gives. With it the page's
`<head>`, after `og:title` and `og:description`, says `og:type` (website), `og:url` (`publicUrl`,
now the scene package's, which the web app re-exports), `og:image` with `og:image:type`,
`og:image:width` and `og:image:height`, `og:image:alt`, and `twitter:card` (`summary_large_image`)
with `twitter:image:alt`. The alt text is what the image shows: the name, the address, the bio and
the drawing's name, within X's 420 characters. Every other render (the demo, the studio's Preview,
the Export, the Worker's two pages, parity, the stored snapshots) is byte for byte as before: 987
renders compared with HEAD's renderer (`tools/out/item-8-evidence/compare.ts`), and the publish's
own page differs by the nine tags alone (`apps/web/test/__snapshots__/published-pia.html`).

What each service is documented to need, read on 2 December 2026:

- **The Open Graph protocol** (ogp.me): `og:title`, `og:type`, `og:image` and `og:url` are
  required; a page with `og:image` "should specify og:image:alt"; type, width and height are the
  image's structured properties.
- **iMessage** (Apple's TN3156, "Create rich previews for Messages"): `og:title` and `og:image`,
  the image at least 900 px wide (under 150 it may be shown as an icon), the tags on the page itself
  (no script, no meta redirect; server redirects are followed), guidelines of 1 MB for the page and
  10 MB for what it names; a `twitter:card` for social posts. It also says to avoid text in preview
  images, since they are shown at many sizes: sheet K is the founder's choice.
- **WhatsApp** (Meta's "Link previews" for the WhatsApp Business Platform): `og:title`,
  `og:description` and `og:url` in the `<head>` and not empty, within the first 300 KB of the HTML;
  `og:image` an absolute address, under 600 KB, 300 px wide or more, 4:1 at most. The tags are in
  the page's first two kilobytes; a page with no bio and no description of its own had no
  `og:description`, and since item 8b has the founder's sentence ("What item 8b adds").
- **Slack** ("Slackbot" and "Unfurling links in messages"): reads Open Graph and X's card tags, as
  little of the page as it can (with range requests), keeps what it read about 30 minutes, does not
  read `robots.txt`; it documents no image limit.
- **X**: its cards documentation (developer.x.com) answered every fetch with 402 and docs.x.com has
  no cards page, so it was not read. `twitter:card` is written because Apple's note asks for it too;
  `twitter:image:alt` because whether X reads `og:image:alt` could not be confirmed.

## Decision 8: the dependency

`@resvg/resvg-js` 2.6.2, exactly, in `apps/web` (MPL-2.0). `pnpm install` adds it and, of its
twelve optional platform packages, the one for the machine (here `@resvg/resvg-js-win32-x64-msvc`,
a 4.5 MB binary; Vercel's Linux takes `-linux-x64-gnu`, 4.4 MB). Neither has an install script, and
neither depends on anything; its loader picks the binary by `process.platform` and `arch` (on Linux
it reads glibc from `process.report`, which Node has). The lockfile moves for these thirteen
entries alone; `pnpm audit` finds nothing. Next.js is told to leave it out of its bundle
(`serverExternalPackages` in `next.config.ts`: it is not on Next's own list), so it is required
from `node_modules` at run time, and the build's trace of the studio's route, whose server action
publishes, takes the package, its binary and `fonts/` (`FONTS_DIR`, `apps/web/typefaces.ts`, the
address the fonts' route reads too).

## Checks

- `pnpm test`: `packages/renderer/test/card.test.ts` (the rules, with a measure of the test's own:
  the colours written out, no custom property or media query, the scene still, the name's size,
  lines, shadow, tilt and baselines, the longest name, a word longer than a line, a hyphen, the
  bio's three lines and ellipsis, no bio, no name, the address shrunk, escaping, letters a face
  lacks, the pairs kept apart; the tags only with `card`, escaped, the alt within 420);
  `apps/web/test/card.test.ts` (the snapshot of Pia's SVG, `__snapshots__/card-pia.svg`; the PNG's
  signature, its 1200 x 630 header, its size and its bytes again; the time, the best of three
  whole makings; eight hard cases in each face, checked by the box resvg draws of each text;
  letters no face has; ligatures); `packages/renderer/test/typefaces.test.ts` (the files, and the
  card's data kept out of `@scena/scene`'s and the renderer's indexes);
  `apps/web/test/pipeline.test.ts` (the image named, drawn, uploaded beside the page with its type,
  the order on the wire; an image that cannot be made; either upload failing; nothing drawn for a
  no-op or the version before; a publish's time, the best of three accounts' first publishes);
  `apps/edge/test/worker.test.ts` (the route: the live revision and one before, the headers, a
  `HEAD`, the cache, gone within the minute when the page is taken down or nothing is at its
  address, sent on from an address the page left while it is held and then what the page is
  there, another page's revision, paths not to the letter, a custom hostname; the card files
  never served); `apps/web/test/typefaces.test.ts`; `apps/web/test/boundary.test.ts` (the
  rasteriser never reaches a browser).
- `pnpm verify:runtime` (`tools/card-checks.ts`): three cards (Pia's page; a long name in another
  palette, sheet K's second card; a Polish name with a Bulgarian bio) drawn by resvg beside the same
  cards as Chrome draws sheet K's composition with the page's CSS and woff2 files: each line broken
  where Chrome breaks it, and region by region (the name, the bio, the address, the scene) the mean
  difference of a pixel's channels, the share of pixels off by more than 64, how far the ink is
  moved and how much there is, against a tolerance a control (the text column 3 px out) fails.
  Pictures in `tools/out/card-*-{resvg,chrome,difference}.png`.
- `pnpm verify:edge`: the route in workerd, and the image at an address left, during its hold and
  after. `pnpm verify:web` (`tools/pipeline-checks.ts`): a publish from the editor, the tags in
  Chrome, the image at their address with the Worker's headers and the bytes the function drew;
  another at a republish, the one before still answering; the version before's own; after a
  change of address (item 8b), the page published again at the new address, named in its tags and
  its badge's link, its image there, the old address's page and image sent on, the studio as it
  was, after Back and Forward too, "the version before" serving the earlier work at the new address
  and then none, and back at a held address the work's revision there; a page with no bio and one
  with a bio, each with its description; gone with the page at an unpublish, and back at the next
  publish.

## Costs and risks

- **resvg 0.34 is three years old** and resvg-js has not moved to a newer resvg; a newer one would
  read woff2 and variable faces and fall back letter by letter, and the thirteen files could go.
- **3.2 MB more in the repository and in the publish function**, with a 4.4 MB binary; none of it,
  nor the faces' card data, in the studio's or the pages' bundles.
- **Each publish draws and uploads an image**, about 120 KB, even when only a link changed (the
  card shows no link): its address must change with the revision. Objects no row names are
  removed by the request that uploaded them, and by the account's deletion (item 12b; ADR 0014,
  Decision 2).
- **An older revision's image stays reachable at its address while the page is published**, as the
  issue asks: a name or bio changed since is still in that image, for whoever has its address (it
  was in the page's tags; the revision is a random UUID). Link previews keep their own copies
  anyway.
- **After a change of address** the live page's tags still named the image at the address it was
  published at, as its badge's link did, until the next publish. *Since item 8b* the change renders
  the live page again at the new address ("What item 8b adds"); only when that cannot be done (no
  publish turn left, a failed upload) do the old tags stay, the image sent on with the page while
  the old address is held (Decision 6), and none shown after it until a publish of a change, or the
  nightly job, which retries it (the founder's decision of 7 December 2026; built in item 11a,
  [ADR 0016](0016-abuse-controls.md)).
- **What resvg draws is not quite Chrome's**: unhinted and in grey, against Chrome's hinted text;
  region by region the cards differ by 1.5 at most in a pixel's mean (0 to 255), 0.8% of pixels at
  most, the ink within 0.14 px. Fredoka's "fi" and "fl" are drawn as two letters, not its ligature.
- **The browsers' rules are Chrome's**: line breaks (spaces, hyphens, en dashes, and inside a word
  only where it must), the baselines' rounding and the ligatures of letter-spaced text are what
  Chrome does, which drew sheet K. Safari or Firefox may break or place a line a pixel apart.
- **Faces no published page uses yet** (every ready-made scene is in Shantell Sans) are fitted and
  checked, and their x-height scaling is the woff2 regular file's, which is a little off for a bold
  handle (Kalam's 700 has a larger x-height than its 400).

## What item 8b adds: a description for every published page, and a published page that follows its address

Two answers of the founder's, on 2 December 2026, built in the pull request after this one's (Refs
#24).

**The description.** A page with no `seo.description` and no bio had no description, and
WhatsApp's documentation asks for `og:description`, not empty. The founder's words, to the letter:
"An illustrated page of links." It is `PUBLISHED_DESCRIPTION` in `packages/renderer/src/render.ts`,
beside the other words a published page says (the badge's, the alt text's), written into the two
tags the page already has from its description (`<meta name="description">` and `og:description`)
only for a publish (a render given `card`) and only when both are empty. Every other render is byte
for byte as before, and so is the publish of a page with a bio or a description: 1419 renders
compared with HEAD's renderer, 108 of them publishes (`tools/out/item-8b-evidence/compare.ts`). The
image does not change: a page with no bio shows none.

**A published page follows its address** ("Publish again by itself"). After a change of address,
the live page named its old address in `og:url`, `og:image` and the badge's link, and its image
showed it; once the old address's hold ended, its image's address was dead. Now, once a claim has
gone through (`changeHandle`, its own transaction, as before), the claim asks the pipeline to make
the page that is live live at its address (`address/choose.ts`, `follow`; `publishing/decide.ts`,
`followAddressFor`; `packages/db`, `followAddress`):

- The database decides, under the page's lock: nothing live, or live at its address already, is
  nothing to do; a revision of the live work already at the address (an address the page went back
  to) is pointed at as it is, with no turn; otherwise it answers which revision to render there
  (`render`), and nothing changes.
- The pipeline then takes a publish turn, renders that revision's document as the account publishes
  it at the address (`asPublished`, the one place a plan is asked), draws its card, and uploads both
  under a new id (`upload`, as a publish does); then one transaction writes it as a new revision,
  the same work as the live one (`work`, below) with the date the person published it, points the
  page at it, tells the edge inside (`told`), and writes an entry of its own,
  `page.follow-address` (the person changed an address and pressed no Publish). The transaction
  checks what the render assumed: the page is still at the address it was rendered for, and the
  same work is live; otherwise it writes nothing (`moved`), and whatever got in between takes care
  of itself.
- It is no publish by the person: no "published" step, Web Risk is not asked again (the same links,
  checked when they were published), the email address's verification and the page's rules are
  not asked again (a rule tightened since must not hold up a change of address), and the draft is
  not touched beyond the claim.
- It never undoes the claim: no turn left, an image that cannot be drawn, an upload that fails, a
  scene this server does not have, or publishing not set up, and the page stays live as it was, the
  reason in the server's log, the Worker sending the address it left on for the hold. The claim's
  answer says what is published after it; the tab hears the same work, so no strip, Published, no
  dialog.
- After a render that failed, the page keeps its old address in its tags, its badge's link and its
  image until the next publish of a change, which renders at the page's address; nothing tells the
  person. The server mends it too when asked to claim the address the page has, or to publish the
  same work (the publish of the same work is that work, below), but the studio offers neither: the
  picker does not take the address the page has, and the button of a page whose work is live says
  Published. The retry with nobody pressing anything is the nightly job's, by the founder's
  decision of 7 December 2026 ("Leave the retry to the nightly job"): since item 11a it renders
  each live page that is not at its address there, through `followAddressFor` as it is, a publish
  turn for each, and with none left the page waits for the next night
  ([ADR 0016](0016-abuse-controls.md), Decision 4).
- The entry, for a step back as for a follow, is `{ from, to }`: the revision `to` names says the
  address it is at.

**"The version before" stays the order of the person's publishes.** A revision rendered again at a
new address is the same work at another address, and must never be a step of the walk; nor is a
publish of the same work after a render that failed (only the address differs from the live one).
Migration 0012 adds `page_revisions.work`: its own number for a publish, the work's for those two.
"The version before" is the greatest work below the live one's: its revision at the page's
address, pointed at as it is, or, when that work was published at another address, rendered at this
one first (a publish turn; `limited`, and nothing changed, with none left, whose words became "Your
page has been published many times in a short while…" since the page, not the person, may have
been published again by a change of address). The documents alone could not do it: A rendered again
at a new address cannot be told from A published again by the person after B, and the two walk
differently. Rows written before 0012 are publishes of their own: `work` is null for them, read as
their own number, and its check holds only for rows written since (`NOT VALID`, as 0010's).

## What item 24 adds: the picture in "Your page is live"

[Issue 50](https://github.com/ChronosSF/scena/issues/50), sheet AH (approved by the founder on 16
December 2026): "Your page is live" (ADR 0014, Decision 10) gains "How it looks in a message", between
the address and "Put it in your bio": the image a publish drew and R2 keeps for the revision live,
and under it the page's name, its description and the site, each on one line; then the sentence
"Most apps show your address like this when you send it. The picture is drawn from your page each
time you publish." One picture stands for every app; nothing imitates iMessage's, WhatsApp's or
Instagram's frame.

**Where the picture comes from: R2, read by the app, served at its own origin.** Three ways were
weighed. From the public host, as a message app fetches it: the app's policy would have to name
another origin for images, and nothing on a development machine can load anything from
`scena.example`, so no check could ever show the section with its picture. Drawn again by the app
from what is published: no new request, but after a deploy that changes how a card is drawn it
would show a picture no message shows, and it costs a drawing each time the dialog opens. Read
from R2 and served by a route of this app's (chosen): it is the stored file, byte for byte, and the
policy does not change (`img-src 'self' data: blob:`, held by `test/csp.test.ts`).

- **The read.** `Outside.get` (`publishing/outside.ts`): R2's GetObject at the object's address,
  signed as DeleteObject is (its empty payload's hash in `X-Amz-Content-Sha256`), R2's 5 s
  (`WAIT_MS.r2`) for the answer and its bytes. 200 is the bytes; 404 with `NoSuchKey` is "none";
  anything else (another 404 among them) throws, saying the status and never the key. The stand-in
  (`tools/outside.ts`) checks its signature as it checks the others and answers `NoSuchKey` for a
  key with no object.
- **The route.** `GET /studio/card/<revision>` (`app/studio/card/[revision]/route.ts`; its address
  `liveCardPath`, `publishing/answer.ts`), deciding in `liveCardFor` (`publishing/decide.ts`). Who
  is asking comes from the session, first; then the address's part is held to an id's shape
  (`isId`) and compared, by equality, with the live revision's id of the session's own page (*since
  issue 121*, the id of the revision whose image it names, `Published.card`, its own but for a page
  rendered again); the key is made of the database's own ids, never of what the address
  carried. It answers the bytes with `CARD_HEADERS`' type and `nosniff`, and `Cache-Control:
  private, max-age=3600` (`LIVE_CARD_HEADERS`): this browser keeps it, never a shared cache.
  Everything else is the app's ordinary "nothing here" (`notFound()`, an empty 404), the same for
  each: nobody signed in, or Supabase Auth not able to say; no page; a page not published or taken
  down; a made-up id, another account's revision, an earlier revision of one's own, anything that is
  no id (none of these asks R2 anything); publishing not set up; R2 failing; the file not there. The
  last two are logged once ("publishing: the live page's link preview image could not be read: …",
  "… is not in R2"). The proxy runs in front of it, as in front of any request that needs the
  session, and may renew one.
- **What a browser keeps.** The picture is its owner's, in their own browser, for an hour. A
  signed-out person on the same browser who has its address (it is in no history, only in the
  cache, and its revision is a random UUID) could still see it there for what is left of that
  hour; nothing else of the account. While the page is published the same picture is public anyway,
  at the public host. A publish is a new address, so the hour never shows an old picture for a new
  revision.
- **The request.** Made only once the dialog is open (the section is rendered with it), with
  `referrerpolicy="no-referrer"`, the session's cookie being the one thing it needs. The picture has
  its room from the start (`width` and `height`, and `aspect-ratio: 1200 / 630` on the workspace's
  ground), so its arrival moves neither the focus on the heading, the scroll nor the dialog's height;
  it is no stop for the Tab key.
- **The three lines.** The name and the description are the page's own as its published tags have
  them, by the renderer's one rule, exported for it: `pageWords(scene, page, published)` in
  `packages/renderer/src/render.ts`, which `renderPage` takes its title and description from (its
  own title, else its name, else the scene's; its own description, else its bio, else, published,
  `PUBLISHED_DESCRIPTION`). They are read from what is published (`Published.page`, the revision's
  document), never from the work open. The third is the site: the public host
  (`new URL(publicUrl(address)).host`, `scena.example`), or the domain while one is live
  (`Published.domain`, ADR 0023). Each is written as text.
- **For a screen reader**, the picture says what the page gives link previews (`og:image:alt`):
  `cardAlt(scene, page)`, the one rule `cardTags` writes, exported. In order a reader hears the
  heading, the picture's words (the name and the address, the bio, the drawing's name), then the
  three lines (the name again, the description, the site), then the sentence. The founder was
  shown it with the repetition said, and with the other choice (the picture silent for a reader,
  the three lines read), and kept it as built (below).
- **The picture not there** (the route answers nothing, or it does not load), or a page on a scene
  this build does not have: the section leaves, and the dialog is as it was before item 24. Sheet AH
  draws no such state; the founder approved it as built (below).
- **With a domain live** the field and the line under the picture name the domain; the picture is
  the same file, with the Scena address drawn in it (the domain drawn into the picture is an item of
  its own).
- **Where the build differs from sheet AH's phone frame.** The sheet says the dialog scrolls on a
  short screen "its two buttons staying at its foot, as the studio's other dialogs do"; no studio
  dialog pins a foot, and on a 375 by 667 screen the whole dialog scrolls within the screen (the
  browser's own rule for a modal dialog, which no style of the studio's overrides), Done and View
  page reached by scrolling about 44 px. And the frame draws taller controls, Done and View page
  sharing the width; the dialog keeps its present sizes on a phone (a 28 px field and buttons, Done
  and View page at the right), nothing else in it changing.
- **Copy on the account page** (`CopyBeside`, `app/_ui/CopyButton.tsx`): the small Copy beside the
  address while it shows the page, and beside a live domain while the page is published; none while
  the address shows nothing. On a phone it is the page's 44 px and goes under the address. Each is
  described, to a screen reader, by the address it copies ("Copy", then the address), so that two on
  the page are told apart.

**What the founder was shown, and answered.** On 17 December 2026 the founder was shown eight things
sheet AH does not draw, with their pictures (the dialog as built, the dialog without its picture, the
375 by 667 screen before and after scrolling, the account page at 375 px, the live domain with
Copy), and answered "Approve" to "Approve the share panel's eight undrawn things as built?": the
section left out when the picture cannot be read; what a screen reader says for the picture (its
`og:image:alt`, then the three lines, the name and the bio heard twice; kept as built, the picture's
words being what the page gives a messaging app to read out); each small Copy described by the
address it copies (added after the review, as asked); Copy beside a live domain; no Copy while the
page is not published; the small Copy 44 px tall and under the address on a phone; the whole dialog
scrolling on a 375 by 667 screen (kept as built: pinning the buttons would be a new rule for every
studio dialog); the dialog keeping its present sizes on a phone.

Not part of it: the phone's own "Share…" sheet, a QR code, a preview of the picture before a
publish, pictures of Instagram's or TikTok's screens (the issue asked for screenshots; the founder
chose words).

Checks: `apps/web/test/pipeline.test.ts` (GetObject on the wire, failing and not answering; the
route's every case; the two lines against the stored page's `og:title` and `og:description` for a
page with its own title and description, one with a bio alone and one with neither, and the
picture's words against its `og:image:alt`); `apps/web/test/csp.test.ts` (images from this origin
alone); `pnpm verify:web` (`tools/pipeline-checks.ts`: the section, the picture held on its way and
then come, its bytes against R2's file at a first publish, a second and from "Published", no
referrer, the keyboard's stops, the picture missing, another file put in its place, the route with
another account's session and with none, 375 px light and dark, a 375 by 667 screen;
`tools/domain-checks.ts`: the line under the picture naming the domain).

## Open questions

- ~~A preview of the card in the studio's "Your page is live" (not designed).~~ Sheet AH, built in
  item 24 ("What item 24 adds").
- ~~WhatsApp asks for an `og:description` that is not empty.~~ The founder's sentence ("What item 8b
  adds").
- ~~What to do for a published page whose address changes.~~ Published again by itself ("What item
  8b adds").
- ~~A page whose render at its new address failed keeps its old address in its tags until a
  publish of a change.~~ The nightly job retries it, by the founder's decision of 7 December 2026
  (item 11a, [ADR 0016](0016-abuse-controls.md)).
- Apple advises against text in preview images; sheet K is text and a drawing.
- A drawing or background a person gave as WebP (the studio takes PNG and WebP) is missing from
  the card. Without a dependency, the nearest mends are the studio keeping such files as PNG, or the
  card leaving the scene out; neither is this item's to choose.
- A page whose name is hand-lettered (the studio's lettering) shows that drawing in place of the
  name; the card sets the typed name in the page's face, since sheet K draws no lettered card.
