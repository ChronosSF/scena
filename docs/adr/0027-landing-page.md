# 0027. The landing page: the desk's sample page, live, in a sandboxed frame the server sends; who is there by the session's cookie alone; its own link preview image drawn once by Chrome

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is deployed.
- **Date:** 17 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AJ on 17 December 2026 ("Approve", to "Approve
  sheet AJ: the landing page?"): the page's parts and their order and nothing else on it; its words,
  a first try for the hallway test (issue 51); the hero the real sample page, live, not a picture or
  a film; one new size in the theme, for the headline alone (40 px on a wide screen, 30 on a phone),
  everything else the theme as it is; prices named with VAT included and no link to /pro; the page's
  own link preview image; the working name and the placeholder address, each changed in one place
  when issue 47 is decided. On 17 December 2026 the founder's coordinator answered three points this
  item raised (below: Decisions 6, 8 and 9). What the sheet does not draw she approved on 18
  December 2026 ("Approve", to "Approve the landing page's undrawn words and cases as built?"; The
  words and states the sheet does not draw, below), not taking the "Skip the live page" link offered
  with it (Decision 2). Claude as the implementer.
- **Scope:** [issue 48](https://github.com/ChronosSF/scena/issues/48), plan §1 ("Landing page"),
  §2.1 (step 1) and §10. Not part of it: the Pinboard and the Shop window; pages by real
  illustrators, quotes, questions and answers, a newsletter form, other languages; a link to /pro;
  the hallway test itself (issue 51); the product's name and domain (issue 47); anything fetched from
  another origin; a cookie banner (there is nothing to consent to); analytics beyond the arrival the
  page already recorded.

## Context

`/` was a placeholder: a title, a sentence and "Open the studio", in the shell's card. Sheet AJ is
the page for someone who has never seen Scena: a bar (the mark and "Scena", "Sign in"); the hero,
its words beside the desk itself, live, in a frame with rounded corners cut under its panel; "How it
works", three steps; "Free, and Pro when you want more", with /pro's own table of the two plans in a
card; a footer (the mark, Terms and Privacy); one column on a phone; its own link preview image; and,
for someone signed in, "Your account" in the bar and "Open the studio" in both buttons.

What was there to reuse: the scene picker's live cards (a scene's card is the published page,
`renderPage` with the scene's sample, in `<iframe sandbox="allow-scripts" srcDoc>`; ADR 0004), the
shell's mark and footer, `NumbersTable` and `PRO` (/pro's table and prices; ADR 0021), `at()`, the
session's cookie (`auth/cookie.ts`; ADR 0006), `Arrival` (the badge's `?from=`; ADR 0014, Decision
12), and the link preview image's drawing code (ADR 0015).

## Decision 1: the live page in the hero

- **Made on the server**, by `renderPage` with the desk's own sample (`BUILT_IN_SCENES`, as the
  picker shows it) and the renderer's `demo` option, so its links say where they would go instead of
  leaving and its foot says "Demo page. The links are placeholders." (`landing/desk.ts`, `deskPage`).
  Its typeface comes from the app's own `/fonts/`, by the app's address where the server knows it
  (`SCENA_SITE_URL`), as the studio's Preview and the picker's cards take theirs, since a sandboxed
  frame made from markup has no origin of its own; a server with no sign-in (this machine's alone, as
  `pnpm budget` starts one) gives the path, which the frame resolves against the page around it. The
  page is the same for every visitor and request: **made once for the server's address, and kept**
  for the life of the process.
- **No code of the studio's loads on the page.** The renderer and the scenes run on the server; the
  page's modules reach neither the studio's package (its index, the editor), nor Supabase Auth, nor
  the database (`apps/web/test/boundary.test.ts`, "the landing page"); the browser asks for none of
  the studio's script files (`tools/landing-checks.ts`).
- **Framed** as the picker's card and the studio's Preview are: `<iframe sandbox="allow-scripts"
  srcDoc>`, never `allow-same-origin`, so the page in it has no origin, no storage and no way to the
  app's cookies or out of the frame; it runs under its own policy and the app's (`csp.ts`, which
  names the runtime by its hash, unchanged). It posts nothing to the page around it and never
  scrolls itself, as a demo page does (`tools/verify-runtime.ts`). Its name, for a screen reader, is
  "Pia Morandi’s page, live, with sample links" (Decision 2).
- **The frame is in the HTML the server sends; its page goes into it once the landing page is laid
  out** (`app/LiveFrame.tsx`, a client component of a few lines, which sets `srcdoc` as it mounts).
  Built first with `srcdoc` in the HTML, as the brief asked, the frame's page started as the parser
  met the frame, before the stylesheet that sizes it had come, and laid out in a frame of no size;
  as the frame took its size, everything in it moved: a layout shift inside the frame of 0.07 to 0.6
  in Chrome here, which a phone's Cumulative Layout Shift counts (Lighthouse read 0.280 on the page;
  the page's own observer, which sees no frame's shifts, read 0). `loading="lazy"` did not hold it
  back. Set once the page is laid out, the frame's page lays out once, at its size, and the shift is
  0, inside and out. **It carries the page once, too**: a `srcdoc` attribute carried it a second time
  beside the data Next.js writes into the page for React, which a client component's prop is in
  anyway (Decision 8 says what each cost). The price: the frame shows its panel colour until the
  page's script has run (on Lighthouse's phone, about a second), and a browser with no script shows
  the box empty.
- **What scrolls: nothing, for a person, at any width.** The frame is `scrolling="no"` always: no
  scrollbar (a real window on Windows drew a classic one down the frame's right edge, in the frame's
  page's light colours on the dark page, where the checks' headless Chrome hides scrollbars), and a
  wheel or a swipe over the frame always moves the landing page. The scene picker's answer (the card
  scrolls on a wide screen) did not suit this page, which is itself the thing the wheel moves. The
  focus still brings what the keyboard reaches into view. **Given up:** on a wide screen the plain
  list and the page's foot ("Demo page. The links are placeholders.") under the frame's foot are
  reached by the keyboard alone, no longer by the wheel.
- **Sized from the start, tall enough for every tap, cut in a gap at rest**: in the HTML the server
  sends, in a box of its own (`landing.module.css`, `.view` and `.frame`): 380 px wide, or the
  column's width where that is less (343 px at 375). It is tall enough at that width for the sample
  page's tallest open panel (the envelope's) with its button whole inside it, since nothing can
  bring a tapped drawing's button into view; and at rest its foot falls in the gap under the plain
  list's heading, "Or skip the desk", which shows whole, so the page is seen to go on, and the cut
  is not a line jammed against the edge (the heading's descenders were cut at 792 px). The page's
  height there grows with its width (its scene keeps its shape), and the heading's place with it.
  Measured with its own typeface at every frame width from 276 to 380 px, and every 4 px from 240:
  from 326 px up the height is `351px + 119.5cqi` of its own box (761 px at 343, 805 at 380), its
  foot 7.7 px or more under the heading's box, 7.4 px or more above the first link's words (whose
  box starts with 12 px of empty padding: the gap between the two boxes is 4 px), and 18.6 px or
  more under the envelope's button:

  | Frame width | Heading's foot | First link's words start | Frame's foot | Envelope's button ends |
  |---|---|---|---|---|
  | 326 px | 732.9 | 749.9 | 740.6 | 722 |
  | 343 px (a 375 px screen) | 751.6 | 768.6 | 760.9 | 741 |
  | 380 px | 796.3 | 813.3 | 805.1 | 785 |

  Under 326 px (a screen under 358 px: a 320 or a 340 px phone, a folded phone's outer screen), the
  header and the envelope's words take lines more by steps, at six widths between 240 and 325, and
  one height, 808 px, holds the button from 240 px; following the heading there would need a rule
  for each step. At a 288 px frame (a 320 px phone) the frame shows at rest the heading and the first
  link's words whole ("Portfolio"), 9 px under them, its dashed line under the foot. A browser that
  knows no container units gets 805 px. Nothing moves as the frame's page or the typefaces arrive:
  the frame's box at the first paint is its box at rest, and the layout shift is 0 at 375 and 1440
  px (`tools/landing-checks.ts`), which also holds the cut in the heading's gap at rest at 375, 1024
  and 1440 px, and taps each drawing at 320, 375 and 1440 px and holds its button whole in the frame.
- **Light, dark and less motion** follow the visitor's own setting, as on any page: the frame's
  page reads the same media queries (Chrome gives a frame the colour scheme of the page around it),
  its lines boil unless less motion is asked for or the device is too slow (the runtime's own gate),
  and it pauses when the tab is hidden, as every page does.

## Decision 2: by the keyboard and for a screen reader

The order, by Tab alone, as built (checked in `tools/landing-checks.ts`):

1. "Sign in" (or "Your account");
2. "Start with a scene" (or "Open the studio");
3. into the frame's page: its five drawings, "Pencil cup: Instagram", "Framed print: Print shop",
   "Sketchbook: Portfolio", "Cat: Monthly letter", "Envelope: Commissions, open"; then its plain
   list's five links, "Portfolio", "Print shop", "Commissions · open", "Instagram", "Monthly letter"
   (the panel's button is a stop only once a drawing has filled it);
4. out again: the second "Start with a scene", then Terms and Privacy, then out of the page.

Shift+Tab goes back in from below, to the plain list's last link. Nothing traps the focus, and every
stop shows it. A screen reader is told the frame as "Pia Morandi’s page, live, with sample links"
(the iframe's title), then the page in it as a published page tells it (its name as a heading, the
drawings as buttons named by what they are and their link, the panel as a polite live region, the
plain list as navigation, "Demo page. The links are placeholders."); the three steps are a list of
three, their numbers drawn for the eye and hidden from it.

**Ten stops through the frame** before the rest of the page is long for someone who wants to get
past it. Proposed as the smallest remedy: a "Skip the live page" link before the frame, shown when
it takes the focus, as the studio's "Skip to the canvas" is. It was put to the founder on 18
December 2026, as the second answer to the undrawn words and cases ("Approve, add skip link"), with
her coordinator's advice to ship without it and add it if the hallway test (issue 51) asks for it;
she answered "Approve": **not taken for now, and not built.**

## Decision 3: signed in or not, by the session's cookie alone

The page asks no one who is there (`landing/landing.ts`, `cookieSaysSignedIn`): a request with the
session's cookie, or a piece of it (`auth/cookie.ts`, `holdsSession`, which `auth/server.ts` and
`auth/session.ts` now take too), is someone signed in; anything else, a server with no sign-in, or
one set up wrongly, is no one. Someone signed in gets "Your account" in the bar (to `/account`) and
"Open the studio" in both buttons (to `/studio`, plainly). **A cookie that has gone stale** shows the
same, and its "Open the studio" then leads to a studio that offers to sign in: harmless. The proxy
in front of every page (`proxy.ts`) still renews a session whose access token has run out, as it
does for every document; the page itself asks Supabase Auth and the database nothing.

## Decision 4: the words, in one place

`apps/web/landing/messages.ts`, to the letter of the sheet: the name as the app's pages draw it
beside the mark (`app/_ui/mark.ts`, `NAME`, now one place for `Brand` and the landing page), the
address in step 3 as the app writes one (`at("yourname")`), the prices in the sentence from
`PRO.price`, and the table and its line from `PRO.head`, `PRO.rows` and `PRO.free`, drawn by
`NumbersTable`: nothing typed twice (`apps/web/test/landing.test.ts` holds the file to having none of
those words). The mark and its name (`Brand`) and the footer's two links (`LegalLinks`) are pieces of
`Shell.tsx` of their own, which the landing page takes.

## Decision 5: one new size

`--ui-display`, 40 / 46 px, and 30 / 36 at 480 px and under, at 600, for the headline alone. It is set
by the landing page's own stylesheet (`app/landing.module.css`), the smallest place the app's
stylesheets and `styles.test` take, and not in `theme.css`: the theme is the studio's too, and the
standalone studio's build stays byte for byte as it was. `docs/design/studio-ui.md` (Type) lists it,
for the headline alone. Everything else on the page is the theme's tokens: its spacing (with
`calc()` of them where the sheet's 56 and 64 px are not one), radii, shadows, text sizes and
colours; `landing.test.ts` holds the stylesheet to font sizes that are tokens alone, and
`tools/landing-checks.ts` each part to its token at three widths, light and dark.

## Decision 6: the page's own link preview image, drawn once by Chrome

The brief asked for resvg, as a published page's card is drawn (ADR 0015). The image is set in
Inter, and the repository has Inter only as Google's variable woff2 files, which resvg 0.34 cannot
read (neither woff2 nor a variable file's weights; tried: it draws no text). The founder's
coordinator chose, on 17 December 2026, to draw it in headless Chrome, with a way to hold it that
compares no pixels, and to download nothing:

- **One file**, `apps/web/landing/link-preview.png`, 1200 by 630, committed. `pnpm landing:card`
  (`tools/landing-card.ts`) writes its source (`landing/card.ts`, `cardSource`): the sheet's card
  (`.og`) at twice its size, in the theme's light colours whatever the reader's (`theme.css` itself,
  emulated light), the mark as the app draws it, the page's words (`CARD_WORDS`), and the desk's
  drawing as the renderer gives it, still (`stillScene`, now `renderOg`'s and this one's: no boil,
  each part at its first frame, so that two drawings are the same), scoped with its page's own rules,
  the mat edge to edge as the sheet's crop has it, each drawing's colours multiplied within the
  drawing as on its page, and what a page shows only when something happens hidden as a page's own
  card hides it (`UNSHOWN`, one list in the renderer for both: the rings, whose dash of no length
  Chrome painted as a pink dot beside five drawings, the tap areas, a drawing's selected and
  dark-mode parts, a background's dark base); Inter's and Shantell Sans's woff2 files inside it as
  `data:` addresses, so it asks nothing of any server. Chrome draws it at device scale 1 (`local`:
  nothing leaves the machine); three runs here gave the same bytes. The file is 99,511 bytes.
- **It cannot go stale unseen**: the tool writes the source's SHA-256 into `link-preview.sha256`
  beside the image, and `landing.test.ts` makes the source again from today's words, drawing, theme
  and font files and holds its hash to that, and the file to a PNG of 1200 by 630 (`pngSize`, now in
  `tools/checks.ts` for both its users). No pixels are compared between machines: Chrome here and on
  CI's Linux do not draw the same bytes.
- **Why Chrome here and resvg for the pages' cards**: this image is one file that changes only when
  the page's words or the desk's drawing change, drawn by a person's run of a tool; a published
  page's card is drawn at each publish, in a function on a server with no browser, from words people
  type, in the six page faces whose static TrueType files resvg reads.
- **Served** as the build's own file: `app/page.tsx` imports it, so Next.js serves it at
  `/_next/static/media/link-preview.<hash>.png`, named by its content and cacheable for a year, on
  the app's own origin, outside the proxy (it gets no policy and never renews a session).
- **The tags**, through Next.js's metadata (`landingMetadata`): the canonical address (Decision 7),
  `og:title`, `og:description`, `og:type` (website), `og:url` (the app's `/`), `og:image` with `og:image:type`, `og:image:width`,
  `og:image:height` and `og:image:alt`, and X's large card (`twitter:card` `summary_large_image`,
  `twitter:image`, `twitter:image:alt`), every address on the app's origin (`SCENA_SITE_URL`); on a
  server that does not know its origin (no sign-in) there is no address to name, and those are left
  out.
- Compared once with Chrome's drawing of the sheet's card: `tools/out/item-26-evidence/card-sheet.png`
  beside `card-drawn.png` (`card-side-by-side.png`). The words, the mark and the box sit where the
  sheet puts them; the sheet's crop of the page is a little tighter, and its lines wobble (it is a
  picture of the page boiling).

## Decision 7: the page's name, its description, and search engines

Not drawn; made from the sheet's own words and approved by the founder as built on 18 December 2026
(The words and states the sheet does not draw, 1, 2 and 13): the tab "Scena · Your link in bio,
as a drawing" (the name, as the app's tabs end, and the headline), which is `og:title` too; the
description, for a search engine and `og:description`, the hero's own sentence. **The page may be
indexed**: nothing says otherwise (no `robots` tag, no `X-Robots-Tag`, no `robots.txt` in the app);
the app's other pages that must not be (sign-in, the account, /pro, /admin, the stats page, the
report page, "Page not found") each say `noindex` themselves, as before. **One address for it**:
every published page's badge leads here with one of its own (`/?from=<handle>`), the same page at
each, so the page names its canonical address, the app's `/` (`<link rel="canonical">`, on the app's
origin, as the other tags; none without an origin).

## Decision 8: the budget

The plan's 150 KB is a published page's (§8.1), and every page of the app carries Next.js's
framework and Inter; agreed with the founder's coordinator on 17 December 2026. `pnpm budget` now
measures the landing page as a visitor first gets it, from the web app's build with no sign-in,
through the same compression as the pages (text and script gzipped at 9), five Lighthouse runs, and
holds it to the plan's three timings and to limits of its own (`LANDING` in `tools/budget.ts`):

| | Measured on 18 December 2026 (five runs) | Held to |
|---|---|---|
| Largest Contentful Paint | 1.41 s (1.40 to 1.43), the hero's sentence | under 1.8 s, the plan's |
| Cumulative Layout Shift | 0.000 in every run | under 0.05, the plan's |
| Total Blocking Time | 81 ms (66 to 168 over three runs of five) | under 200 ms, the plan's |
| Transfer, first view | 281.5 KB | at or under 300 KB |
| of it, script | 137.5 KB | at or under 150 KB |

What each part costs, as sent: Next.js's framework and the page's own script 137.5 KB (the framework's
shared files are about 131 of it, the same on every page of the app); Inter 47.1 KB; the HTML 13.1 KB,
the frame's page in it; the stylesheets 6.1 KB; the icon 0.2 KB; and the frame's page's typeface,
Shantell Sans, 77.4 KB. **The frame's page costs about 86 KB**: Shantell Sans, and about 9 KB of the
HTML. Built first with `srcdoc` in the HTML, the page was there twice, and the HTML was 22.0 KB: the
second copy cost 8.9 KB after compression, and its layout shift 0.280 (Decision 1); carried once, the
HTML is 13.1 KB and the shift 0. The limits are the measure with 18.5 KB and 12.5 KB to spare: the
HTML's nonce moves its size by a few bytes at each request, and a change to the framework or the
page's words moves the rest; a page that grows past them comes back here. Lighthouse sees what the page
asks itself and not what its frame asks in a process of its own, so the transfer is what the
compression in front sent, the frame's typeface with it. The landing page's line goes into the run's
tables (`tools/out/budget/tables.md`, CI's summary), not into README.md, whose sizes are the
published pages' to the byte. On CI the measure adds a server's start and five Lighthouse loads,
about 40 seconds.

## Decision 9: "Start with a scene" opens the studio's scene picker, over the empty start alone

`/studio?scenes` (the word is `START_WORD`, a word no person reads, in `landing/start.ts`, a module
of its own, so that the studio's script carries it and none of the landing page's words). The web
app's `MountedStudio`
opens the picker as the studio opens, through `openPickerAtStart`, which `@scena/studio` exports: the
studio opens it only over its empty start (no drawing on the canvas, nothing of the person's on the
page, `hasWork`, and no work of theirs set aside in this browser), and the host only for an account
with no page; then the word leaves the address (`history.replaceState`), so that a reload, or Back and
Forward, open the studio as it is. It leaves once the route's head has come, which Next.js sends
after the page: taken out at once, when the studio had been open earlier in the tab, Chrome asked
for `/favicon.ico`, which the app did not have, and logged its 404 (seen in `verify:web`; since 27
December 2026 it is answered with the app's icon, [ADR 0016](0016-abuse-controls.md), "The 404"). Nobody
is asked to sign in first. Both links are `prefetch={false}`: the studio's route, and its code, are
asked for only when it is opened. The standalone studio does not use the export, and its build is
byte for byte what it was.

## The words and states the sheet does not draw

Every word on the page is sheet AJ's but these, each made from the sheet's words and the app's own.
The founder was shown them on 18 December 2026, as the thirteen below, with the four pictures
(`docs/design/app-landing-light.png`, `-dark.png`, `-375.png` and `-card.png`), and answered
**"Approve"** the same day, to "Approve the landing page's undrawn words and cases as built?". The
second answer offered, "Approve, add skip link", was not chosen (Decision 2). Told with them, with
nothing to decide: that the link preview image is drawn once by headless Chrome and kept in the
repository, nothing downloaded (Decision 6); and the budget (Decision 8). The answer changed
nothing: every word and case is as it was shown. The thirteen, as they were put:

| | As put to the founder | As built |
|---|---|---|
| 1 | Browser tab and link preview title: "Scena · Your link in bio, as a drawing". | `LANDING.tab`, the tab and `og:title`; the name, as the app's tabs end ("Pro · Scena"), and the headline |
| 2 | Description for search engines and link previews: the hero's sentence. | `LANDING.description`, the description and `og:description` |
| 3 | The frame's name for a screen reader: "Pia Morandi’s page, live, with sample links". | `LANDING.frame`, from the picker's card's ("Desk, live, with a sample page") and the sample's own name |
| 4 | The link preview image's description for whoever cannot see it: "Scena. Your link in bio, as a drawing. An illustrated page for your links. Every drawing opens one of them. Beside the words, the drawn desk: a sketchbook, a framed print, an envelope, a pencil cup and a sleeping cat." | `CARD_WORDS.alt`, `og:image:alt` and `twitter:image:alt` |
| 5 | The frame is taller: 805 px on a wide screen (the sheet has 738) and 761 px on a 375 px phone (the sheet has 668). Every tapped drawing's panel and button fit inside it. At rest the heading "Or skip the desk" shows under the empty panel. | Decision 1; 808 px for a frame under 326 px (costs and risks) |
| 6 | It never scrolls. The wheel or a swipe over it moves the landing page. The plain list and the "Demo page" line at the foot of the page inside are reached by the keyboard alone. | Decision 1 |
| 7 | It is an empty box in the panel colour until the page's script has run (about a second on a slow phone), and it stays empty with scripts off. | Decision 1 |
| 8 | At 1024 px the page is two columns, as at 1440. From 481 to 800 px it is one column, with the frame 380 px wide and centred. | the checks' pictures at 1024, `tools/out/web-landing-1024-*.png`; between 481 and 800 px the steps three in a row |
| 9 | Four places follow the theme, not the drawing: the hero's sentence is 15 px (drawn 17); the buttons are 40 px high on a wide screen (drawn 44); the frame's corners are 12 px (drawn 20 and 16); the phone's table is the /pro page's own. | Where the pictures differ from the sheet |
| 10 | Keyboard order: Sign in, Start with a scene, the frame's five drawings and five links, the second Start with a scene, Terms, Privacy. | Decision 2, with what a screen reader is told |
| 11 | "Start with a scene" never opens the scene picker over someone's own work; the studio opens as it is. | Decision 9; the founder's coordinator's rule |
| 12 | "Free to make and to publish. No account needed to try it." stays under the button for someone signed in. | the sheet's signed-in frame draws the bar and the buttons alone |
| 13 | Search engines may index the page. It names one address as its own, so every badge's link counts as the same page. | Decision 7 |

Not put to her, as the app's own ways: "Sign in" leads to `/sign-in`, which comes back to the
studio, and "Your account" to `/account`.

## Where the pictures differ from the sheet

- **The hero's sentence** is the page scale's 15 / 22, not the sheet's 17 / 26, and **the buttons**
  the page's 40 px (44 on a phone or a touch screen), not 44 on a wide screen: the sheet's two slips
  against its own decision 4, as the founder was told. The sentence takes two lines at 1440 px where
  the sheet's took three.
- **The frame's corners** are the dialogs' and the cards' 12 px (`--ui-r-xl`), not the sheet's 20 px
  (16 on a phone), which is no radius of the theme.
- **The frame** is 805 px tall at 380 (the sheet's 738), 761 at 343 (the sheet's 668, which cut a
  phone's page above its panel): by the rule in Decision 1, under the button of the tallest panel a
  tap opens, and at rest in the gap under the plain list's heading, which the sheet cut off and
  which shows whole. The hero is 67 px taller on a wide screen than the sheet's.
- **The bar** is 64 px, **the bands' room** 56 px and **the step's circle** 28 px, as drawn, made of
  the theme's spacing and its tool height (`calc()` of tokens); the circle is drawn as the mark is,
  in SVG, since its round shape is no radius of the theme.
- **The table on a phone** is /pro's own, its rows' names at /pro's 24 % of the width (the sheet drew
  30 %), so that the two pages cannot differ.
- **The link preview image**: the sheet's card is a crop of a picture of the page as it boiled; the
  image is the desk still (its lines do not wobble), the mat edge to edge as the crop has it, a
  little less tightly cropped (Decision 6).

## Costs and risks

- **The page carries Next.js's framework** (about 131 KB of script), as every page of the app does,
  for a page that runs little of its own: an arrival's record, and the frame's page put in.
- **The frame's page waits for the page's script**: empty, in its panel colour, until it has run, and
  empty without it (Decision 1).
- **The frame's height is measured, not derived**: it holds the sample page's tallest panel, and
  its cut at rest, as the desk's words, its typeface and the page's layout are today. A change to
  any of them can put a tapped drawing's button under the frame's foot, where nothing brings it
  into view, or the cut across the heading or a link; `tools/landing-checks.ts` taps every drawing
  at 320, 375 and 1440 px, and holds the cut at rest at 375, 1024 and 1440, and fails then. Another
  browser that set the page's lines a few px apart from Chrome's would move the cut within its gap,
  which has 7.4 px or more on each side.
- **Under a frame of 326 px** (a screen under 358 px) one height of 808 px holds every button from
  240 px, and at rest shows the heading and some of the plain list: at 288 px (a 320 px phone) the
  first link's words whole, the cut 9 px under them, above its dashed line; but at frames of 297 to
  310 px (screens of 329 to 342) it crosses the first link's words, and at 252 to 268 and 315 to 325
  (screens of 284 to 300 and 347 to 357) the second's. Following the heading there would need a rule
  for each of the header's and the envelope's steps; one height more, 788 px from 311 to 325 px,
  would clear the second range, and no one height clears 240 to 310.
- **The image is drawn by a person's run of a tool**, not by a build: `pnpm test` fails until it is
  run after a change to what it draws.
- **Ten stops by the keyboard through the frame** (Decision 2).
- **Not verified**: whether the rings' dash of no length paints a dot on the page itself at device
  scale 2, as it did in the image in headless Chrome at scale 1; the image hides the rings, and the
  page's rules are the renderer's, untouched here.

## Checks

- `pnpm test`: `apps/web/test/landing.test.ts` (the words to the letter; the table and its line
  `PRO`'s own, and none of the prices, the table's words, the address or the name typed in the
  landing's words; the undrawn words; the frame's page the desk's sample as a demo, made once, with
  no link that leaves and no ids; who is signed in by the cookie alone; the tags, and none without an
  origin, the canonical address among them; the headline's size the page's own token, every other
  size a token; the image a PNG of 1200 by 630, drawn from today's source, which asks nothing of any
  server and hides the rings); `apps/web/test/boundary.test.ts`
  ("the landing page": its modules reach neither the studio's code, nor Supabase Auth or the
  session's modules, nor the database, and the walk finds each when it is there);
  `packages/studio/test/picker.test.ts` (`openPickerAtStart` over the empty start alone: not over a
  ready-made scene, words typed on the empty canvas, drawings of one's own, or work set aside);
  `apps/web/test/csp.test.ts` unchanged; the card's own tests with `stillScene` (the snapshot of
  Pia's card, byte for byte).
- `pnpm verify:web` (`tools/landing-checks.ts`, and the home page's checks of `tools/verify-web.ts`,
  rewritten for the landing page): every point of the brief's list, at 1440, 1024 and 375 px, light and
  dark; at 320, 375 and 1440 px each of the five drawings tapped, its button whole in the frame, and
  the wheel over the frame moving the landing page; checked once with Chrome's CPU slowed three
  times, and on a server with no sign-in. Put back, the height before this one (`346px + 117.3cqi`,
  792 px at 380, the heading's descenders cut) fails the looks at every width, the frame's foot
  4.3 px into the heading's box at 380 and 3.6 px at 343; the frame's first height fails the taps (three
  panels' buttons under its foot at 375 px, the framed print's, the envelope's and the cat's; the
  envelope's and the cat's at 1440) and the
  press of the envelope's button; the frame scrolling again fails what the server sends, the looks
  at every width, and the wheel.
- `pnpm budget`: Decision 8.
- `pnpm shots`: `docs/design/app-landing-{light,dark,375,card}.png`.
