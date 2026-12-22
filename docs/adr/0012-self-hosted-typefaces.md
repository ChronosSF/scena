# 0012. The six typefaces, served by us: their woff2 subsets in the repository, fallback faces with the real faces' metrics, and a published page that asks nothing of another origin

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 30 November 2026
- **Deciders:** Vittoria (founder), who chose on 30 November 2026 where the files come from, then
  to add the Latin Extended and Cyrillic files, then Inter's, with Claude as the implementer
- **Scope:** [issue 23](https://github.com/ChronosSF/scena/issues/23), apart from R2: the files and
  their record, the table, the renderer's `@font-face` output with a fallback face per family, the
  web app serving the files to its studio and Inter to its own pages, and the checks. Not part of
  it: R2 and the Worker (item 9), the pipeline's upload (item 10), subsets beyond Latin, Latin
  Extended and Cyrillic, Lighthouse CI (item 14), the link preview image's lettering (item 8,
  which adds its own files: below).

## Context

The six curated faces (ADR 0003, `TYPEFACES`) came from Google Fonts: a page linked a stylesheet
there, and the studio linked two. The plan wants a published page to ask nothing of any origin but
its own, its font self-hosted, Latin, preloaded, at most 60 KB (§8.1, §8.3), and its layout shift
under 0.05 when the font arrives late. The Worker that will serve pages and `/fonts/` from R2 is
item 9; nothing serves a published page yet.

## Decision 1: the files are in the repository, downloaded from Google

The founder's choice: the woff2 files Google serves today, committed with their source, hashes
and licences, and no new dependency. First the Latin files; then, shown a Polish name whose
letters fell back, the Latin Extended files of every face and the Cyrillic files of the two faces
that have them (Shantell Sans, Caveat). `fonts/` holds the sixteen files, the six `OFL.txt` texts
from `google/fonts` (SIL Open Font License 1.1, none naming a Reserved Font Name) and
`fonts/README.md`, which records each file's URL, the date, its size and its SHA-256, and how the
stylesheet was asked for (as a current Chrome asks, so that it names woff2). Variable families are
one file a subset (Shantell Sans, Caveat, Fredoka), static ones a file a subset and weight (Kalam
400 and 700, Patrick Hand and Instrument Serif 400). Git keeps them byte for byte: `*.woff2` was
binary in `.gitattributes` already, and the licences have LF line endings.

| Face | A Latin page loads | Budget (60 KB) | With Latin Extended letters | And Cyrillic |
|---|---|---|---|---|
| Shantell Sans | 79,292 B | **over, by 17.4 KiB** | + 37,192 = 116,484 B | + 58,676 = 175,160 B |
| Caveat | 74,932 B | **over, by 13.2 KiB** | + 29,472 = 104,404 B | + 77,216 = 181,620 B |
| Patrick Hand | 23,944 B | under | + 20,112 = 44,056 B | no Cyrillic |
| Kalam | 44,480 B (two weights) | under | + 24,292 = 68,772 B | no Cyrillic |
| Fredoka | 29,732 B | under | + 4,576 = 34,308 B | no Cyrillic |
| Instrument Serif | 21,032 B | under | + 11,604 = 32,636 B | no Cyrillic |

A Latin page loads what it did before the second download. The two over budget are left as Google
serves them: subsetting further needs a tool not here. Google sent Shantell Sans and Fredoka from
weight 300, though asked from 400. Considered: pinned npm packages (a dependency; not chosen).

## Decision 2: one table, one name, one range a subset

`TYPEFACES` gains, per face, `files` (each with its subset, its weight or range and its SHA-256)
and `fallbackFace`. `SUBSETS` holds each subset's `unicode-range` once, Google's own, the same for
every family. `fontFile(face, file)` names a file: family, subset, weights and the first eight
digits of its hash (`shantell-sans-latin-ext-400-800-3b0ecff7.woff2`). It is the one name, in the
folder, in the renderer's rules and preloads, in the web app's route and in the checks. A file is
served as immutable for a year, so new bytes have to come with a new name: a test holds every file
to its hash and its name to that hash, and fails on a file in the folder the table does not name.

## Decision 3: a fallback face per family, from the real face's metrics

`@font-face { font-family: "<face> Fallback"; src: local(<system face>); size-adjust; ascent-override;
descent-override; line-gap-override; unicode-range }`, the range the face's own files' (so it holds
their letters' place alone; others go on down the stack), named in the stack after the real face.
The system face is one Windows, macOS and iOS all ship (a test holds the table to that list): a
page is opened on a phone far more often than on a Windows desktop, and Segoe Print, on Windows
alone, left the others with nothing. For each face it is the one of Trebuchet MS, Arial and
Verdana (Georgia and Times New Roman for the serif) whose largest shift was lowest: Pia's page, a
117-character bio and a 22-character name, each at 375, 412 and 1280 px, the file held back and
let go. A tie went to the one whose scaled "0" is nearer the real face's: it sets the bio's `32ch`.

| Largest shift of the nine | the stack alone | Trebuchet MS | Arial | Verdana | (Segoe Print) | Chosen |
|---|---|---|---|---|---|---|
| Shantell Sans | 0.027 | 0.023 | 0.022 | 0 | 0 | Verdana |
| Caveat | 0.092 | 0.022 | 0 | 0 | 0.024 | Arial |
| Patrick Hand | 0.091 | 0.022 | 0 | 0.0005 | 0.024 | Arial |
| Kalam | 0.028 | 0 | 0.023 | 0.024 | 0.029 | Trebuchet MS |
| Fredoka | 0.023 | 0.022 | 0 | 0 | 0.022 | Arial |

Instrument Serif: the stack alone 0.0011, Georgia 0.0008, Times New Roman 0.0007 (chosen).

- **How the numbers are made.** `pnpm typefaces` (`tools/typefaces.ts`) reads the Latin files
  (Brotli, then `head`, `hhea`, `OS/2`, `cmap`, `hmtx`, and for a variable face `fvar`, `avar` and
  `HVAR`, so that widths are those at 400, the running text's weight, not the default instance's
  300) and the system faces under `C:\Windows\Fonts`, prints the numbers and says whether the
  table has them. `size` is the average width of Next.js's sample of English letters in the real
  face over the system face's; the overrides are the real face's `hhea` values over that size,
  since `size-adjust` scales them too. Chrome measures the same advance widths at 400, 600 and 800.
- **`font-size-adjust` (ADR 0003) and `size-adjust` do not double up.** Running text in the five
  other faces is set to Shantell's x-height, which sizes the fallback face by its own x-height:
  there `size-adjust` is undone, not added to (measured: Pia's bio in Caveat's fallback face is
  293.8 px wide with it and without it, where in Shantell's, with no adjustment, it is 278.7 and
  283.4). It works where the adjustment is off: the name. For running text the system face's own
  proportions decide, which is why measuring chose the bases, not the size numbers alone.
- **One weight.** The fallback face is the system face's regular, emboldened by the browser for
  bold text; the real faces have every weight a page uses (a test reads them), so none is faked.

## Decision 4: where the files are is an input of the renderer

`RenderOptions.fonts`, a path (`"/fonts/"`) or an absolute address ending in `/`. Without it the
page is as it was, byte for byte (parity, the four snapshots and the exported page unchanged). With
it the page has no preconnect and no stylesheet link; one `@font-face` rule per file, each with
its subset's `unicode-range` (so the browser fetches a file only for text with its letters) and
`font-display: swap`, and the fallback face; and a policy of `style-src 'unsafe-inline'; font-src
'self'`, or the address's origin. It preloads its Latin files (Kalam's two, both on the first
paint), and another subset's file only when the page's own text has its letters: the rendered
parts are the renderer's Latin words and what the person typed, so such a letter in them is the
person's. The address is written into CSS, an attribute and the policy, so only a plain path or
http(s) address is taken; anything else throws. `renderParts` writes the same rules into the
studio's parts.

## Decision 5: the web app serves the files; the single-file build and the export do not

- **The web app** serves `/fonts/<name>` (`app/fonts/[file]/route.ts`, `typefaces.ts`): the table's
  names only, with `Content-Type: font/woff2`, `Cache-Control: public, max-age=31536000, immutable`
  and `Access-Control-Allow-Origin: *`; 404 for any other name. The proxy leaves exactly what the
  route answers alone, `/fonts/` and one name: a font gets no policy, renews no session and sets
  no cookie, and a deeper path, the app's 404 page, gets the policy like any document. The build's
  trace takes `fonts/` with the route. Its studio gets `fonts`, the app's own address plus
  `/fonts/` (`StudioProps.fonts`), and writes the six faces' rules, every subset's, into its
  document, in a `<style>` of their own (in the stage's, every change to its CSS made the browser
  load the faces again), for the canvas and the Typeface cards; a file is fetched only when text
  needs it, so the others hold up nothing, and `showMoreFaces` is the single-file build's alone.
  The Preview and the scene cards render their pages with the address: their frames are sandboxed
  and made from markup, so they have an opaque origin and no base address of their own; their
  page's policy names the app's origin, the app's policy, which such a frame also runs under, has
  `'self'`, and the files allow any origin. The sandbox is as it was.
- **Inter, the theme's face** (`THEME_FACE`, `@scena/studio/fonts`: a `Face` no page may name), is
  Google's files too, served to every page of the app: the layout writes their rules (`fontFaces`)
  and preloads the Latin one; `--ui-font` names its fallback face, over Verdana, the base that
  moved the app's pages least (fonts/README.md). The app's policy names no Google host now. The
  theme asks Inter for no features: Google's files, the only ones allowed, have neither `cv11`
  nor `ss01`, which the theme had asked for and which never drew, so the look is unchanged.
- **The single-file build** is unchanged: a file kept and opened from anywhere has no origin to
  fetch `/fonts/` from, so it links Inter and the faces from Google, and its policy names Google.
- **The exported page** is unchanged, Google stylesheet and all: it is a file on someone else's
  host, where no `/fonts/` is. Inlining the face as base64 was the other way (106 KB more for
  Shantell Sans's Latin file alone, and the HTML's budget gone).

## What item 9 serves

`GET /fonts/<name>` on every hostname it serves pages on (custom domains too: a page asks for
`/fonts/…` on its own origin), for exactly the names `fontFile()` gives for `TYPEFACES` (sixteen
today, and never Inter's), from `fonts/<name>` in the repository, as uploaded by item 10: the
bytes unchanged, `Content-Type: font/woff2`, `Cache-Control: public, max-age=31536000, immutable`,
`Access-Control-Allow-Origin: *`, no cookie; a 404 for any other name. The policy the Worker sends
with a page has to allow `font-src 'self'`, as the page's own does. Item 10 renders with
`renderPage(scene, page, { fonts: "/fonts/" })` and uploads the files under their names, never
replacing one. The check in `tools/typeface-checks.ts` serves a page the way item 9 will.

Built by item 9 as written ([ADR 0013](0013-edge-worker.md), Decision 8), with three details: the
files are in R2 under `fonts/<name>` (`fontKey`) and pass through the edge cache; the headers are
one constant, `FONT_HEADERS`, now in the contract between the pipeline and the Worker
(`@scena/edge/contract`), which the web app's route imports instead of keeping its own; and any
other name is a plain-text 404 kept five minutes. `pnpm verify:edge` serves a page from the Worker
itself, its typeface from `/fonts/` there.

## What item 8 adds: the link preview image's files

The link preview image is drawn at publish by resvg, which reads neither woff2 nor a variable
file's weights ([ADR 0015](0015-link-preview-image.md)). So each face also has, in `fonts/`, one
static TrueType file at each of its `weights`, every script it has in one file: thirteen, 3,179,692
bytes, downloaded from Google Fonts on 2 December 2026 with the founder's yes and recorded in
`fonts/README.md` under the licences already here. Their data is beside the faces' own, in a module
of its own keyed by the face, `@scena/scene/card` (`CardFace`, by `cardFace()`: the files and their
hashes, named by `cardFile()`; the letters they have; the x-height running text is scaled by; the
pairs they join; the pairs resvg misplaces), which `pnpm typefaces` makes from the files and checks.
Only the card's code reaches it, so the studio, the web app's pages and the Worker, which load
`TYPEFACES`, carry none of it. They are never served: not in `FONT_FILES`,
not by the web app's route, not by the Worker; the publish function reads them from `fonts/`, whose
whole folder the build's trace takes with the studio's route (and, as before, with the fonts'
route, which serves none of them). Pages keep their woff2 files.

## Checks

- `pnpm test`: `packages/renderer/test/typefaces.test.ts` (the record's sizes and hashes, each
  file's hash, its name with its subset, the weights read from it, its subset's letters and no
  other's, nothing else in the folder, each licence, each fallback face on a face all three
  systems ship; a page with `fonts`: no other origin, a rule and a range per file, the policy, the
  preloads for Latin text, for a Polish name and for a Bulgarian bio, Kalam's two weights, an
  absolute address, refused addresses, no word of fonts as before), Inter's files with the rest;
  `packages/studio/test/fonts.test.ts` (Inter's table); `apps/web/test/typefaces.test.ts` (the
  route's answers, the theme's stack, and the proxy: a file left alone, a deeper path not).
- `pnpm verify:runtime` (`tools/typeface-checks.ts`): pages rendered for publishing, served with
  their files from one local origin, at 375 px. Pia's, in Shantell Sans and in Caveat (the largest
  size factor): no request elsewhere, the Latin file alone, the name in its own face; the file held
  back until the page has painted (in the fallback face), then let go: CLS under 0.05, with the
  same page without the fallback face measured beside it. Chrome marks the first shifts after the
  check's emulated screen as following input; no input is given, so all count, as Lighthouse
  counts them. On Linux, which ships neither Arial nor Verdana (CI's runner), the page is held in what
  stands in for them, with the same numbers, since [ADR 0029](0029-checks-side-by-side.md), Decision 4;
  a machine with neither prints the shift and skips that check. And a Polish name with a Bulgarian bio: in Shantell Sans, the three files and nothing else, both drawn in
  Shantell Sans alone; in Patrick Hand, two files, and the bio falls back to the stack.
- `pnpm verify:web`: the files' headers, hashes and 404s, and the app's 404 page under the policy
  below `/fonts/`; no host in the policy, and Inter's rules and preload once in each page; the
  Typeface cards (with a Latin name, and with "Łukasz Šimek" in each card's own face alone, and in
  Inter in the field, as a Bulgarian name is, a Greek one past Verdana), a scene card, the canvas
  and the Preview drawing the name in its own face from the app's files, under a page policy that
  names the app's origin for fonts; four changes to the canvas's CSS (the motion switch) load no
  face again; the app's pages cold, Inter held back then let go (`tools/theme-face-checks.ts`).
- By hand, the studio's Preview (rendered again at every edit), eight edits each in Shantell Sans,
  Caveat, Patrick Hand and Fredoka at 1440 px: in the web app no edit moved anything; in the
  single-file build, Google Fonts as before, every edit in Caveat and Patrick Hand moved the whole
  page 56 px (0.066), and in Shantell Sans moved the text 3 to 9 px (0.002).

## Costs and risks

- **Shantell Sans and Caveat are over the 60 KB budget** (Decision 1), and a page with Latin
  Extended or Cyrillic letters loads more again.
- **Letters still outside the files** fall back, letter by letter, to the stack: Cyrillic in
  Patrick Hand, Kalam, Fredoka and Instrument Serif; most of Latin Extended in Fredoka (it has Ł ł
  Š š Ž ž Ÿ alone); Vietnamese, Greek and extended Cyrillic in every face, and in Inter, whose files
  for them were not downloaded: the system's face in the web app, Google's Inter in the single file.
- **A fallback face works only where its system face is**: Windows, macOS and iOS (macOS's and
  iOS's copies not measured, nor a real iPhone or Mac). Android and Linux fall back as before.
- **Not every shift goes.** Nine contents and widths were measured per face; a bio or a name that
  breaks differently in the fallback face still moves the page, and under `font-size-adjust` only
  the base's own proportions decide that for running text.
- **A preload may go unused** where another subset's letter is only in a label no one sees.
- The app fetches the faces from a route, not a CDN; Next.js adds its own `Vary` header.

## Open questions

- **The two faces over budget.** Static instances would be three files for Shantell Sans (400,
  600 and 800), all on the first paint, and were not downloaded to compare; a subset of the Latin
  subset (fewer symbols and accented letters) needs a subsetting tool.
