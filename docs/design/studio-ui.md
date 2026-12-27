# Studio UI

The studio is a tool around a canvas. The canvas is the user's page, live: header, mat, drawings,
reveal panel and plain list, drawn by the published renderer in the page's riso style (Shantell
Sans, wobbly borders, two-colour palettes). Everything around it is the tool, and it has its own
quiet design so the page carries all the colour and personality.

Principles:

- **Neutral chrome, one accent.** Greys do the structure; a single blue marks selection, focus
  and "on". Primary actions are ink (near-black, or near-white in dark mode), not blue, so the
  accent never competes with the page.
- **Precise, not decorative.** 1 px hairlines, a 4 px grid, three radii, shadows only on things
  that float.
- **The page is never restyled.** Chrome tokens are `--ui-*`; page tokens (`--paper`, `--line`,
  `--accent1` and so on) belong to the renderer and stay inside `.stage`. Shantell Sans never
  appears outside the canvas.

![Desktop, light](studio-light.png)
![Desktop, dark](studio-dark.png)
<img src="studio-375.png" alt="Phone, 375 px" width="300">

The screenshots come from `pnpm shots` (headless Chrome, Pia's desk with the envelope selected;
then the scene picker over it; then, in the web app signed in against the local stack, the
address picker and the inspector's address row; then a visitor's strip under the top bar, and
the question of which version to keep as they sign in).

## Tokens

All tokens are in `packages/studio/src/theme.css` (`@scena/studio/theme.css`), with the base
and the controls (buttons, fields, field messages) the web app's own pages share; `studio.css`
imports it and adds the rest of the chrome. The web app's pages use them at a roomier scale
([app-pages.md](app-pages.md)). The chrome follows the OS light or dark setting through
`prefers-color-scheme`. The page on the canvas follows its own Light, Dark or Auto setting,
independently.

### Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--ui-workspace` | `#F1F1F2` | `#0E0E10` | the area the page floats in |
| `--ui-panel` | `#FFFFFF` | `#18181B` | bar, panels, menus, dialogs |
| `--ui-field` | `#F4F4F5` | `#222226` | text fields, segmented tracks, thumbnails |
| `--ui-line` | `#E6E6E9` | `#2A2A2F` | 1 px hairlines between regions |
| `--ui-control` | `#8E8E97` | `#6E6E79` | borders of interactive controls (3:1 against the panel) |
| `--ui-control-hover` | `#6B6B74` | `#8E8E98` | the same, hovered |
| `--ui-hover`, `--ui-pressed` | ink at 5%, 9% | white at 6%, 10% | row and button states |
| `--ui-text` | `#18181B` | `#F4F4F5` | primary text |
| `--ui-text-2` | `#52525B` | `#A8A8B2` | labels, secondary text |
| `--ui-text-3` | `#6B6B74` | `#8E8E98` | hints, counts, meta |
| `--ui-ink`, `--ui-on-ink` | `#18181B`, `#FFFFFF` | `#F4F4F5`, `#18181B` | primary buttons, the toast |
| `--ui-accent` | `#1F6FEB` | `#1F6FEB` | selection handles, focus ring, switches when on, the selected palette |
| `--ui-accent-text` | `#1A5FD0` | `#78A6FF` | the accent used as text (links, the Link badge) |
| `--ui-accent-soft` | accent at 10% | accent at 22% | selected layer row, badge and drop target fills |
| `--ui-ok`, `--ui-warn`, `--ui-danger` | `#157034`, `#9A4A06`, `#C42B1C` | `#4ADE80`, `#FBBF24`, `#F87171` | budget status, field messages, destructive items |

Why this blue: the page palettes are riso pairs (fluo pink, yellow, lime, teal, violet, orange)
on cream or navy. A clean, slightly cool blue, close to the system selection colour designers
already read as "selected", is the one hue none of them use, so a handle is never mistaken for
art. It keeps at least 3:1 against both workspaces and against the page paper colours (see
below), so the 1 px handles stay visible on any palette.

### Contrast (WCAG 2.2 AA)

Text needs 4.5:1. Control boundaries, focus indicators and icons need 3:1. Measured:

| Pair | Light | Dark |
|---|---|---|
| text on panel, workspace, field | 17.7, 15.7, 16.1 | 16.1, 17.5, 14.4 |
| text-2 on panel, field | 7.7, 7.0 | 7.5, 6.7 |
| text-3 on panel, field, workspace | 5.3, 4.8, 4.7 | 5.5, 4.9, 5.9 |
| accent-text on panel, on accent-soft | 5.9, 5.1 | 7.3, 5.9 |
| text on a selected row (accent-soft) | 15.6 | 12.9 |
| white on accent (switch knob) | 4.6 | 4.6 |
| on-ink on ink (primary button, toast) | 17.7 | 16.1 |
| ok, warn, danger on panel | 6.2, 6.3, 5.7 | 10.2, 10.6, 6.4 |
| control border on panel (non-text) | 3.3 | 3.5 |
| focus ring (accent) on panel, workspace | 4.6, 4.1 | 3.8, 4.2 |
| danger icon in the toast | 9.3 | 5.2 |
| accent-text on workspace (the app pages' way back) | 5.2 | 8.0 |
| accent-text, danger on field (the app pages' message icons) | 5.3, 5.2 | 6.6, 5.7 |
| ok on panel (a field message that says something good: the address picker's "is free") | 6.2 | 10.2 |

Disabled controls (Undo with nothing to undo, a menu item that cannot apply) are exempt and drawn
faded, at 35% to 45% opacity. The accent also keeps 3.2:1 or more against every page paper and
mat colour in all five palettes, light and dark, so the handles read on any page.

### Type

Inter (400, 500, 600), from the web app's own files (`fonts/`, ADR 0012), and from Google Fonts in
the single-file build, falling back to the system UI stack offline, with its own a and digits: no
stylistic set or alternate letter is asked for. Numbers in fields and readouts use tabular
figures.

| Token | Size / line height | Use |
|---|---|---|
| `--ui-xs` | 11 / 16 | badges, menu labels, the frame label |
| `--ui-sm` | 12 / 16 | hints, meta, counts, the budget pill |
| `--ui-md` | 13 / 20 | the base: controls, fields, rows; section titles at 600 |
| `--ui-lg` | 15 / 22 | dialog and empty-state titles, at 600 |
| `--ui-xl` | 24 / 30 | page titles on the app's own pages, at 600 (the page scale) |
| `--ui-display` | 40 / 46; 30 / 36 on a phone (480 px and under) | the landing page's headline alone, at 600 (sheet AJ). Set by the landing page's own stylesheet (`apps/web/app/landing.module.css`), not by `theme.css`, so the studio, which carries the theme, does not carry it ([ADR 0027](../adr/0027-landing-page.md), Decision 5) |

Weights: 400 for text, 500 for controls and labels that need weight, 600 for titles. No other sizes.

### Space, lines, radii, elevation

- Spacing is a 4 px scale: `--ui-1` 4, `--ui-2` 8, `--ui-3` 12, `--ui-4` 16, `--ui-5` 20,
  `--ui-6` 24, `--ui-8` 32. Panels are inset 16 px, rows 8 px.
- Lines: 1 px `--ui-line` between regions, 1 px `--ui-control` around controls.
- Radii: 4 (badges, thumbnails, knobs), 6 (controls, rows), 8 (cards, menus, popovers, the page).
  Dialogs use 12 (`--ui-r-xl`), as does the card of the app's own pages; the phone frame uses its
  own device radius.
- Controls are `--ui-h-control` high: the tool's 28 px (`--ui-h-tool`), and 40 px at the app pages'
  scale (`--ui-h-page`), which sets it; a row that wants the tool's controls at the page scale sets
  it back to `--ui-h-tool` (/admin's reported pages). The bar is 48 px, and a host's strip under it
  40 px (`--ui-h-note`); the Layers panel is 256 px and the Inspector 296 px.
- A control that is off (a disabled button, Publish while the admin holds the page, a menu item
  that cannot be chosen, "Take down" before a reason is chosen) is drawn at `--ui-off`, 45%.
- Shadows only on floating surfaces: `--ui-shadow-pop` for menus, popovers, the toast, the zoom
  control and the selection toolbar, and `--ui-shadow-page` for the page and the device frame.

### Icons

[Lucide](https://lucide.dev) through `lucide-react` 1.70.0, stroke 1.75, 16 px in controls and
14 px in dense places. An icon always sits next to a visible label, or carries an `aria-label`
and a tooltip. The product mark is two offset circles, an outline and an accent fill, a nod to
riso misregistration.

### Motion

`--ui-ease` is `cubic-bezier(0.2, 0, 0, 1)`, a quick ease-out. `--ui-fast` (120 ms) is for hover
and press, `--ui-base` (160 ms) for menus, popovers, dialogs and the toast. Nothing in the chrome
moves on its own. With reduced motion, every chrome transition drops to 1 ms.

The page's own boil is separate: it follows the page's Motion setting and the OS. When the OS
reduces motion, the studio shows an "Animate" switch on the canvas; it applies to the canvas and
the preview only, never to the export.

## Layout

```
+---------------------------------- bar, 48 -----------------------------------+
| (o) Studio / Scene name  undo redo | [Edit|Preview] | * Within budget  ok  Import  [Export]  ... |
+-----------+-----------------------------------------------+------------------+
| Layers    | workspace                                     | Inspector        |
| 256       |   scena.example/pia               400 x 440   | 296              |
| Upload    |   +-------------------+                       | Placement        |
| Samples   |   |  the page (live)  |                       | Link             |
| drop zone |   +-------------------+                       | Commissions      |
| colours   |                     [- 100% + | Fit 100%]     | Tap area         |
| rows      |                                               | (or the Page)    |
+-----------+-----------------------------------------------+------------------+
```

- **Top bar.** The product mark and "Studio", then the scene name as an inline text field, then
  Undo and Redo. Edit/Preview is a segmented control in the exact centre; in Preview it gains the
  device (phone or full width) and page-appearance controls, on a wide screen only. On the right:
  - the budget pill, a status dot and a summary that opens the checks in a popover;
  - the autosave indicator, a quiet check, or a warning when the work is too big for browser
    storage. In the web app, for a signed-in person, it says where the work is in words from
    the app ("Saving…", "Saved", "Offline, retrying", "Changed elsewhere", "Saved in this
    browser"), beside a cloud with a check, a cloud with an arrow or a warning; the words show
    from 1180 px, the icon at every width, phones included, and the whole sentence is its
    tooltip. "Saving…" and "Saved" keep each other's room, so the bar does not move at every
    save, and are not read out; the warnings are, through the studio's live region
    ([ADR 0007](../adr/0007-server-autosave.md));
  - Import, and Export (the one primary button);
  - an overflow menu with Import, "Choose a ready-made scene…" (the scene picker), "Open Pia's
    finished desk" and "Start over…". When saved work
    could not be opened it also has "Saved work that did not open…": a dialog that gives the
    reasons, offers the work as files in the export dialog's rows, and can discard it. The same
    dialog opens by itself once, on the load where the work was set aside. In the web app it
    also holds the version the person did not keep when asked which to keep (see "Trying the
    studio first" below), and its first sentence then says which one it is; the question has
    told them, so it does not open by itself then.

  **What gives way, and at which width** (`studio.css`; the narrowest phones are sheet AL, approved
  by the founder on 26 December 2026). Nothing is made smaller and nothing changes places: what the
  bar has no room for leaves it, and a control that leaves it for the More menu has the same icon and
  words there.

  | Below | What gives way |
  |---|---|
  | 1400 px | the account's address, to the person icon |
  | 1280 px, in Preview alone | the words of Sign in, Sign out and, with Publish in the bar, Export, to their icons (Stats has its word in Edit alone) |
  | 1180 px | the words of Stats, Sign in, Sign out and the save indicator, to their icons; in Preview Import's |
  | 1024 px | Stats, to More |
  | 900 px | "Studio", the scene's name and Import; the other words but Publish's, to their icons; Sign out, which the account page has; with Publish in the bar, Export, to More, and the budget's dot |
  | 372 px | the person icon, to More, as "Your account", right after Stats |
  | 344 px | the product mark, a picture and no control |

  The groups are then 8 px apart or more, the bar's own gap on a phone, down to 312 px signed in with
  Publish and to 298 px signed out, in Edit and in Preview (measured signed in: 9.9 px on each side of
  Edit and Preview at 375 px, 18.4 at 360, 10.4 at 344, 12.4 at 320; signed out 32.5, 25, 17 and 19).
  The checks hold it at those four widths, with a press on the middle of every control.

  **As Inter arrives nothing in the bar moves by more than 3 px** (sheet AL). The scene's name field
  has a width in px, by the length of the name (134 px for "My drawings"), and the account's address a
  cap in px (151), each what it was in Inter by the typeface's own letters, so that both have it from
  the start. "Studio", "Preview" and Publish have from the start the room they take in Inter: most words
  are up to 2 px wider in Inter than in the fallback face, and across the bar that adds up, to 6.6 px at
  Edit and Preview without these three. Once Inter is there the bar is drawn as it was.

  **Four differences from sheet AL**, each approved by the founder as built on 26 December 2026:

  - the three reserved widths, "Studio", "Preview" and Publish's: with the name field and the address
    alone, which are all the sheet has, a signed-in person's bar still moved by 6.6 px;
  - the name field's width follows the length of the name, where the sheet has 134 px for any name,
    which would have cut the longer ones;
  - at 375 px 9.9 px on each side of Edit and Preview, where the sheet has 12: the 4 px the hidden Sign
    out left are shared between the two sides;
  - below 372 px 2 px more on each side than the sheet has, and 312 px the narrowest width with 8 px
    between the groups, where it has 316: the emptied account slot leaves no gap either.

  The most anything moves is 2.8 px of the 3, signed in on the desk from 1280 px, measured with DejaVu
  Sans standing in for Verdana ([ADR 0029](../adr/0029-checks-side-by-side.md), Decision 4). Two more
  reserved widths, "/" and "Sign out", would have made it 2.3 px; the founder was offered them the same
  day and declined.
- **Layers.** Upload, a Samples menu with thumbnails of Pia's sketches, and a dashed drop target.
  Under them, "Paint in three colours" shows the three sentinel swatches as a compact row; it
  opens a popover that maps each swatch to the palette colour it becomes.

  The rows run front to back. Each has a thumbnail rendered by the page renderer, the name, a
  frames badge with the frame count for animated drawings, a Link badge for clickable drawings,
  and, on hover or selection, a visibility toggle and a menu (forward, back, "Use as
  background", "Use as name lettering", delete). Rows reorder by dragging; the pointer is
  captured only after 5 px, so clicks still select. On the keyboard, Alt+Up and Alt+Down reorder,
  Up and Down move between rows, and Delete removes.

  Under the drawings, a **Background** group ([ADR 0003](../adr/0003-board-type-lettering.md))
  lists uploaded backgrounds apart, since they sit under every drawing and do not reorder with
  them. Each row shows "Replaces mat" or "Over mat" and has a menu with "Use as drawing" and
  Delete. The group ends in a dashed "Add a background" target (choose or drop a paper, a scan,
  a drawn desk), and the whole group accepts dropped files. The Samples menu has a "Backgrounds"
  part with the drawn desk top.
- **Workspace.** A neutral surface with the page floating at fit-to-width. On a desktop, Fit also
  keeps the header and the drawing in view, and never goes above 100%, so PNGs stay sharp.
  - A frame label shows the address and the canvas size.
  - The zoom control (minus, readout, plus, Fit, 100%) floats bottom right.
  - Ctrl or Cmd with the wheel, or a pinch, zooms. Shift+1 fits and Shift+0 is 100%.
  - Pressing the empty workspace clears the selection.
- **Selection.** A 1 px accent box with four square corner knobs (resize about the centre) and a
  round knob on a stalk (rotate). The handles stay the same size on screen at any zoom, and so do
  their hit areas: 40 px across, as before the redesign. A small upright toolbar (forward, back,
  delete) floats under the rotated box.
- **Inspector, drawing selected.**
  - A header: thumbnail, name, what the drawing is, order and delete.
  - Placement: X, Y, rotation and size as numeric fields. Drag a field's icon or letter to scrub.
  - Frames (see below).
  - Link: a switch makes the drawing clickable. Then kind, title, description, button text, URL
    with inline validation, and the wording in the plain list.
  - Commissions: status and note, for commission links.
  - Tap area.
  - Use as: "Background" and "Name lettering" buttons.
- **Inspector, background selected.**
  - A header: thumbnail, name, and what it is ("Background · WebP · 600×660 · 5 KB").
  - Background:
    - Placement, a segmented control: Replace the mat, Over the mat.
    - Fit, a segmented control: Cover, Contain.
    - "Clip to the mat's shape", a switch.
  - Dark mode: a dark variant with its own drop target and Remove. Without a variant, one line
    says what happens: a raster is multiplied onto the dark mat; a sentinel-painted SVG
    recolours.
  - "Use as drawing".
  - Backgrounds get no handles on the canvas; they are set here.
- **Inspector, nothing selected.** The Page:
  - Profile: name, bio and the page's address. In the single-file build, and in the web app on
    a server with no sign-in, "Page address" is a text field ("Also the export file name."). In
    the web app with sign-in it is a row (see "The page's address" below).
  - Name lettering: a drop target, then a preview on a field-coloured card, the file row with
    Remove, a width slider and a "Tilt like the typed name" switch.
  - Typeface: six cards in a radio group. Each card shows the page's name in that face, at its
    name size, with the face and a two-word note under it. The chosen one gets the accent
    outline, like a palette chip.
  - Palette swatches, light or dark, motion, canvas surface and size, the words around the
    drawing, and the keyboard shortcuts.
- **Empty state.** A card centred on the empty mat: "Add your first drawing", with Upload and Add
  a sample, and under them one quiet line for the other way to a page: "Choose a ready-made
  scene", which opens the scene picker. It is chrome, so it sits outside the page's CSS and does
  not scale with the zoom.
- **Scene picker** (the plan's section 2.2). A dialog, "Choose a scene", with one card per
  ready-made scene. It is as wide as its cards, up to three in a row; on a phone it takes the
  whole screen, one card to a row.

  <img src="studio-picker.png" alt="The scene picker, with the one scene that ships" width="560">

  - A card's head has the scene's name, who it was drawn for ("Drawn for illustrators", from
    the scene's `audience`), and the one primary button, "Use this scene".
  - Under it, what the scene has room for, in plain words: "5 links: Portfolio, Shop,
    Commissions, Social, Newsletter". The words are the slots' kinds, in the order of the plain
    list; a slot of the kind "custom" is listed by its label. The card of the scene that is
    open says "Open now".
  - Then the scene itself, not a picture of it: the published page with the scene's sample
    content, in a sandboxed frame, as in Preview. The lines boil, and a tap on a drawing opens
    its panel; links say where they would go instead of leaving. The frame is a phone's screen
    (375 × 667) scaled to the card, so the panel a tap opens is in view under the drawing.
    On a narrow screen, where the cards are one to a row, the page in the frame does not scroll:
    a swipe that starts on it moves the list of cards.
    Until the page paints, the frame is the colour of the page's paper.
  - Choosing a card opens the scene in the links-only mode, in Edit, with a new page made from
    the scene's own wording, and closes the picker. If there is work on the canvas it asks
    first (see "Opening another scene"); the picker stays open behind the question.
  - Keyboard. The heading takes the focus when the picker opens, not the first button, so a
    key held on the way in cannot choose a scene. Tab goes to Close, then through each card:
    its button first, then the page in its frame, drawing by drawing. Escape, Close or a press
    outside closes it, and the focus returns to where the picker was opened from.
  - The cards come from a list (`BUILT_IN_SCENES` in `@scena/scenes`); the picker names no
    scene. The README's "Adding a ready-made scene" says which files a new one touches.
- **The page's address** (the web app, signed in; [ADR 0008](../adr/0008-handles.md)). The
  address is the account's, so the studio shows it and does not edit it: a host that gives
  pages their addresses hands it in (`StudioProps.address`), with the row's words and its control.

  <img src="studio-address-row.png" alt="The inspector's Profile with the page's address and Change" width="300">

  - **The row**, in Profile, under "Page address": the address (`scena.example/` in
    `--ui-text-3`, then the handle) and a Change button; a long address is cut short with an
    ellipsis, and the button keeps its room. Its hint says whether the page is published (see "A
    published page" below); while it is, the address is a link that opens the live page in a new
    tab, the external-link icon after it in `--ui-text-3`, underlined on hover
    (`StudioAddress.href`). With no
    address yet, "No address yet" in `--ui-text-3` and Choose, with the hint "Your page needs one
    before it can be published." Signed out, "Sign in to choose one" and a Sign in link, with the
    same hint. On drawings of one's own, which the account does not keep, "Not in your account",
    no control, and "A page on your own drawings stays in this browser. A page on a ready-made
    scene can have an address." The row is a group named by its label, described by the address
    and the hint.
  - **"Made with Scena"** (sheet AE, item 21; [ADR 0022](../adr/0022-webhooks.md)): where the host
    publishes the page (`StudioProps.badge`; the web app, for a signed-in person whose page the
    account keeps), the last row of the page settings' "Words", a switch row as the others
    (`.switch-row`): "Made with Scena", and under it the host's line. On Pro a switch, on as it
    starts, "The line at the foot of your page."; switching it off is a change of the page
    (`hideBadge`), saved and then unpublished like any other, and the line goes with the next
    Publish. On Free it is held on and unavailable (`disabled`, at `--ui-off`), whatever the page
    keeps, which stays for when it is Pro again, and its line is "Always there on Free. See Pro",
    "See Pro" a link to `/pro` drawn as the app's links in a line of text are (the accent at 500,
    underlined, kept whole on its line). To a screen reader a switch named "Made with Scena", its
    state, unavailable on Free, the line its description. The single-file build has no such row.
    The Preview stays the demo render, whose foot is "Demo page. The links are placeholders.":
    it does not show the line ([ADR 0014](../adr/0014-publish-pipeline.md), Costs and risks).

    <img src="studio-badge-pro.png" alt="Words, its last row Made with Scena, a switch that is on, and The line at the foot of your page." width="300">
    <img src="studio-badge-free.png" alt="The same row on Free: the switch on and dimmed, Always there on Free. See Pro" width="300">

  - **What else shows it**: the frame label, the Preview's address bar, the Page panel's head and
    the export's file names show the address the host gives, or none (and "page.html") when it
    says there is none; the draft carries it, through undo, redo and other work, and with the
    next save into this browser (taking it in is no edit, so a tab that is only open writes
    nothing for it).
  - **The picker**, a dialog over the studio in its own dialog style (the web app's, with the
    studio's `Dialog` and `Button` and the theme's field, field messages and message block, at
    the studio's scale). It opens by itself once after sign-in when the page has no address
    (not over the question of which version to keep, but once it is answered; Not now, Escape or
    a press outside put it off in this browser), and from the row's button.

    <img src="studio-address.png" alt="The address picker, with an address that is taken and three free ones" width="560">

    - "Choose your page's address", "This is the link you put in your bio. You can change it
      later.", one field labelled "Address" with `scena.example/` inside it before what is typed
      and the count out of 30, the status line, then "Not now" and the primary "Use this
      address". Changing it: "Change your page's address", "Your page is at scena.example/pia
      now.", "New address", a news block saying the old address leads to the new one for 30 days
      and stays theirs for that long, and "Cancel" and "Change address".
    - The field starts from the name on the page as an address. Letters are lowercased as they
      are typed, with the caret left where it was, and what is typed is asked about 400 ms after
      the last key; a check with no answer is asked again by itself, after the autosave's waits.
    - The status line says each case in a sentence of its own, with an icon as well as colour:
      the rule as a quiet hint while the field is empty (`.field-hint`); checking (a loader, in
      `--ui-text-2`); free, already yours, and still yours until a day in the person's own time
      zone (a check, the icon in `--ui-ok`: `.field-msg.ok`); against the rule (the rule's own
      sentence), kept for the site, and taken (the alert, in `--ui-danger`, the field's border
      too); not signed in any more, could not be checked just now, and, since issue 115, too many
      checks or changes for now (the warning triangle, in `--ui-warn`). An address that cannot be taken is followed by "These are free:" and up to
      three free ones as the theme's buttons at 24 px (`--ui-h-control` set on their row); one
      pressed fills the field and asks at once.
    - The primary button works only while the line says the address can be taken, and not
      while it says the address is the page's already; the line describes it and the field. The line is not a live region: each settled answer is said
      once, in the dialog's own live region.
    - The focus goes into the field when it opens, and back to the row's button when it closes.
      On a phone or a tablet (below 900 px) it sits at the top of the screen, 16 px down, so the
      field, the line and the buttons stay above the on-screen keyboard.
- **Trying the studio first** (the web app on a server with sign-in;
  [ADR 0010](../adr/0010-try-before-sign-up.md)). A visitor edits before giving an email.
  - **The strip.** For a visitor who is not signed in, once the work in this browser has
    changed since the account last had it (never before the first change, and not after signing
    out with everything saved), a strip under the top bar
    (`StudioProps.notice`): the bar's own `--ui-panel` and `--ui-line` hairline, 40 px, no
    accent and no shadow. The cloud with a stroke through it in `--ui-text-3`, "Your page is
    saved in this browser only." in `--ui-text` at 500, then "Sign in to keep it in your
    account and publish it." in `--ui-text-2`, on one line from 900 px; an outline button,
    "Sign in to save and publish", a link the router follows in this document as the top bar's
    is; and an X ("Hide") that hides it until the next visit (the tab's session). On a phone,
    "In this browser only", "Sign in to save" and the X. The studio draws it; its words and its
    link are the host's.

    <img src="studio-try-bar.png" alt="The studio with the strip under its top bar" width="560">

  - It takes a row of the layout, so what is under it moves down 40 px as it comes and back as
    it goes (the Preview's device and window are 40 px shorter, so they still fit; the toast
    drops in under it). So it comes, and goes, only at a moment the person is not in the middle
    of something: not while a pointer is down (a drawing dragged, a number scrubbed) nor while the
    focus is in a field that takes text; then as the pointer comes up or the focus leaves the
    field. It takes no focus and has no field, so no phone raises its keyboard for it. It is
    reached by Tab just after the top bar, and said once, politely, in the studio's live region
    as it appears, never at a change. Every strip is a region of its own, named by its first
    sentence (item 23b), as everything else in the studio is in a landmark.
  - **On drawings of one's own** (sheet AG, item 23b; [ADR 0024](../adr/0024-gate-numbers.md)),
    where no page can be published yet, the strip offers the list of people waiting to publish
    their own drawings: the same strip, a bell for its icon, its words wrapping where they need to.
    Not signed in, once they have changed something, in the sign-in strip's place: "A page on your
    own drawings cannot be published yet. Sign in and we can email you when it can." and "Sign
    in", back to the studio. Signed in: "… We can email you when it can." and "Tell me when it
    can", once each opening until they have joined, and only once the work holds something of the
    person's own (the studio's own rule, `hasWork`: a drawing, a background or a lettered name of
    theirs, words they typed), never on an untouched empty canvas; after the press, a check,
    "You are on the list. We will email … when a page on your own drawings can be published." and
    "Leave the list" (a ghost button). Each has its X, for that opening (the visitor's for the
    visit, as the sign-in strip's). On a ready-made scene nothing of it. On a phone its words wrap,
    to four lines for the offer and five for the joined form, with no shorter wording. What the sheet
    does not draw of it (the offer waiting for work of one's own, the offer again after a leave, a
    press that did not go through said as a toast, the strip as a region named by its first
    sentence, its wrapping on a phone) the founder approved on 16 December 2026 ([ADR
    0024](../adr/0024-gate-numbers.md), The words and states the sheet does not draw). The pictures
    have a sample drawing on the canvas and a name typed.

    <img src="studio-list-sign-in.png" alt="Not signed in, on drawings of their own: the list's strip in the sign-in strip's place" width="560">
    <img src="studio-list-offer.png" alt="Signed in, on drawings of their own: the offer, Tell me when it can" width="560">
    <img src="studio-list-joined.png" alt="After the press: You are on the list, and Leave the list" width="560">
  - **The question.** After sign-in, or at any opening, when the account has a page and this
    browser other work on it: "Which version do you want to keep?", "Your account has a page,
    and this browser has other work on it.", then two of the export dialog's choice rows, "The
    page in your account" (a cloud) and "The work in this browser" (a laptop), each with the
    name on the page, how many of its links are on (as the Links list counts them) and when it
    was saved or changed, in the person's own time zone;
    under them, in `--ui-text-3` at 12 / 16, "The other one is set aside in this browser, where
    you can save it as files, until you discard it."; and one button, "Decide later". The web
    app's own dialog, with the studio's `Dialog` and `Button`.

    <img src="studio-try-question.png" alt="Which version do you want to keep, over the studio" width="560">

  - Behind it the account's page is open and the browser's work already set aside, which is
    what "Decide later", Escape and a press outside leave. "The work in this browser" brings
    that work back and sets the account's page aside in its place (`StudioControl.swap`). The
    heading takes the focus as it opens, as the scene picker's does, so a key held on the way
    in cannot choose. The address picker never opens over it: it comes once the question is
    answered. Not asked when the work here holds nothing of the person's, nor when a copy is
    already set aside (the account's page then does not open, as before).
  - **Whose account.** When the account has no page yet, the work in this browser becomes its
    page without a question, and the toast says so once: "This page is now saved to your
    account, pia@piamorandi.it."
- **Publish** (the web app, signed in, on a page the account keeps; sheet G and the upper row of
  sheet I; [ADR 0014](../adr/0014-publish-pipeline.md)). One button in the top bar after Export
  (`StudioProps.publish`), one width across its three faces, so nothing in the bar moves: the globe
  and "Publish", the bar's one primary, while the page is not published or the work has changed
  since; the same, dimmed, "Publishing…" while it publishes (`aria-disabled`, so the focus stays);
  an outline "Published" with a check in `--ui-ok` while the work is what is live, which opens
  "Your page is live". Export becomes an ordinary button (in Preview from 900 to 1279 px, its icon
  alone, as Import's is up to 1180 px, since Preview's centre holds two more controls); on a phone
  it goes into the More menu,
  after Import, and Publish keeps its word without its icon (the middle face, too, says "Publish",
  dimmed, and the budget's dot leaves the bar: the phone's bar has room for a button as wide as
  "Published", beside Undo and Redo, and no more). With no address yet, Publish opens the
  address picker first and goes on once the page has one. Signed out, or on drawings of one's own,
  there is no Publish, and Export is the primary, as before.
  - **"Your page is live"**: the heading taking the focus, "Anyone with the address can see it
    now.", the address in the theme's field with `scena.example/` in `--ui-text-3` and Copy beside
    it (which says "Copied" in its place for two seconds, its width kept), then, under a hairline,
    **"How it looks in a message"** (sheet AH, item 24, approved on 16 December 2026): a card on the
    field's ground with the theme's hairline and large radius, the page's link preview image at
    1200 by 630 (the file the publish drew, on the workspace's ground while it loads, its room kept),
    and under it the page's name (`--ui-md`, 500, `--ui-text`), its description (`--ui-sm`,
    `--ui-text-2`) and the site (`--ui-text-3`), each on one line and cut with an ellipsis; under the
    card, in `--ui-sm` and `--ui-text-3`, "Most apps show your address like this when you send it.
    The picture is drawn from your page each time you publish." With a domain of one's own live the
    line under the picture names it. Without the picture the section leaves. Then "Put it in your
    bio" and the two steps for Instagram and TikTok under a hairline, then Done and the primary View
    page, a link to the address in a new tab. Where the screen is shorter than the dialog (a phone,
    375 by 667) it scrolls whole, Done and View page at its foot, as the studio's other dialogs do
    (the browser's own rule for a modal dialog; the sheet's buttons "staying at its foot" pin
    nothing), and on a phone the dialog keeps its present sizes. A screen reader hears the picture
    as the page's own words for link previews (`og:image:alt`), then the three lines. These, which
    the sheet does not draw, the founder approved as built on 17 December 2026 ("Approve", to
    "Approve the share panel's eight undrawn things as built?"). [ADR
    0015](../adr/0015-link-preview-image.md), "What item 24 adds".

    <img src="studio-share-light.png" alt="Your page is live with How it looks in a message: the link preview image, the page's name, its description and scena.example under it" width="560">
    <img src="studio-share-dark.png" alt="The same, dark" width="560">
    <img src="studio-share-375.png" alt="The same on a phone, 375 px" width="300">
    <img src="studio-share-domain.png" alt="The same with a domain of one's own live: the field and the line under the picture name the domain" width="560">
  - **"This page cannot be published yet"**: one dialog for everything that stops a publish. A
    sentence of how many links need something first (or that one leads somewhere Google lists as
    unsafe), then a row for each cause, a bordered row with the alert in `--ui-danger`, the link's
    name at 500, what is wrong, and a chevron; pressing one closes the dialog and brings that link
    up, the focus in its title. When a row is a link on Google's list, Google's advisory follows
    the rows once, 10 px under the last, in `--ui-sm` and `--ui-text-2`: "Google cannot guarantee
    that its list is complete and free of errors: some risky sites may not be on it, and some
    safe sites may be listed in error." (sheet N, approved on 1 December 2026; the terms for Web
    Risk ask for it, ADR 0014). Too many publishes, no connection, and the rest are its sentence
    alone, with no rows. Close.
  - **The More menu** gains "View published page" (an arrow out of a box) before "Publish the
    version before…" and "Unpublish…".
- **A published page** (the web app, signed in; [ADR 0011](../adr/0011-page-revisions.md)). What
  follows from the page being published. Nothing here is the studio's own but the strip's drawing
  and the menu's place: the words and the controls are the host's.
  - **The strip.** While the work open differs from the page live at its address (compared without
    the address, which is the account's, so work typed back to the published text is the same
    again), the strip of "Trying the studio first", through the same seam: the bar's `--ui-panel`
    and hairline, 40 px, no accent, no shadow, **and no X**: it says how things are, and goes when
    the work is what is published again. A pen in `--ui-text-3`, "You have unpublished changes."
    in `--ui-text` at 500, then "scena.example/pia shows the page as published on 24 November,
    14:02." in `--ui-text-2`, the address a link to the live page in `--ui-text`, underlined,
    opening a new tab (`StudioNotice.link`), and one outline
    button, "Revert to last published" with the history icon. On a phone, "Unpublished changes"
    and "Revert", with no icon; and "Revert", with no icon, beside both sentences from 900 to
    1093 px, where the whole sentence with a 30-character address and the longest date does not
    fit beside the long words (the founder's choice: the button gives way, not the sentence;
    [ADR 0011](../adr/0011-page-revisions.md), Costs). It comes **and goes** at a quiet moment, as
    the sign-in bar comes: never under a pointer that is down nor while the focus is in a field
    that takes text, since either way the page moves 40 px. Said once, politely, as it appears. It
    never shows with the sign-in bar, which is a signed-out person's. At 900 px a 30-character
    address with a date of another year can still cut the end of the second sentence with an
    ellipsis; the first is always whole.

    <img src="studio-publish-strip.png" alt="The studio with the unpublished-changes strip under its top bar" width="560">

  - **The address row's hint**, in place of "The link you put in your bio.": "Not published yet.",
    "Published on 24 November, 14:02.", or "Published on 24 November, 14:02. Your changes since then
    are not published."; after the page is taken down, "Not published." The address as a link to
    the live page comes with the pipeline.

    <img src="studio-publish-row.png" alt="The inspector's Profile, the address with its hint that the changes are not published" width="300">

  - **The More menu**, while the page is published: after the studio's own items, a group of the
    host's (`StudioProps.menu`), "Publish the version before…" (the history icon) when there is
    one, and "Unpublish…" (an eye struck through); then "Start over…" as before.

    <img src="studio-publish-menu.png" alt="The More menu with Publish the version before and Unpublish" width="560">

  - **The confirmations**, in the studio's dialog style (the web app's, with the studio's `Dialog`
    and `Button`), each naming what the person was shown as they asked, the heading taking the
    focus: "Go back to the published page?" (the changes since are set aside in this browser, where
    the More menu's "Saved work that did not open" has them; Cancel, and the primary "Revert to last
    published"); "Publish the version before?" (which version in place of which; what is open stays
    as it is, so the strip then shows; Cancel, and the primary "Publish that version"); and
    "Unpublish your page?" (Cancel, and "Unpublish" in the danger colour on the word only, as
    "Start over"). What happened is said once, as a toast and in the live region; what did not, in
    the warning tone, with why. None opens over the question of which version to keep, the address
    picker, or another dialog. As one closes the focus goes back to what opened it, or to the More
    button when that has gone (Revert's strip), never to the page's top.

    <img src="studio-publish-revert.png" alt="Go back to the published page, over the studio" width="560">

  - **Dates** are the person's own time zone's, in British English ("24 November, 14:02", with the
    year when it is not this one).
- **A page taken down** (the web app, signed in; sheet S, approved by the founder on 7 December
  2026; [ADR 0016](../adr/0016-abuse-controls.md)). By the nightly check, when Google lists one of
  its links as unsafe; or by the admin, for one of four reasons, which holds publishing until the
  admin allows it again.
  - **The strip**, through the same seam as the others, on the account's page: the bar's
    `--ui-panel` and hairline, no accent, no shadow, **no X and no control**; the warning triangle
    in `--ui-warn` (`StudioNotice.tone`); "Your page was taken down on 7 December." in `--ui-text` at
    500, then "Its link Shop opens somewhere Google lists as unsafe. Change or remove the link, then
    publish again." in `--ui-text-2`; or, the admin's, "Your page was taken down on 6 December and
    cannot be published:" and "phishing or a scam. If this is a mistake, reply to the email we sent
    you." With more than one listed link they are all named in the one sentence ("Its links Shop
    and Blog open…", "…remove the links…"). **It has no few words for a phone**: all of it shows at
    every width, wrapped onto as many lines as it takes, the strip 40 px at the least and 6 px above
    and below its words; what is placed under the bar and the strip (the Preview's device and window,
    the toast) starts where it ends. It comes and goes at a quiet moment, as the others do, and stays
    until the page is published again (the check's) or allowed again (the admin's), after a reload,
    after Back and Forward, and in another tab at its next answer from the server.

    <img src="studio-takedown-light.png" alt="The studio with each strip of a page taken down, and the address row's hint" width="560">
    <img src="studio-takedown-dark.png" alt="The same, dark" width="560">

  - **Publish** is as for a page not published; while the admin holds the page it is off: dimmed
    as "Publishing…" is, `aria-disabled` so the focus stays, and pressing it does nothing. A tab
    that had not heard sends its publish, and "This page cannot be published yet" says the strip's
    sentence.
  - **The address row's hint**: "Taken down on 7 December." where it would say "Not published."
  - **The emails** to the page's owner (sheet T, emails 1 and 2): plain text, from Scena, replies to
    the founder's address. The paragraph about Google's list is the dialog's own sentence (sheet N).

    <img src="email-takedown.png" alt="The two emails to a page's owner, after the nightly check and after the admin" width="560">

  - A visitor to the address sees "Nothing here yet", as after an unpublish: nothing says the page
    was taken down. Everything else in the studio works as before: the work is kept, saved and
    exported, and the address can be changed.
- **Links-only mode** (a scene with `license: "builtin"`; the plan's phase 1). The scene is
  filled in, not designed, so the tool takes away everything that changes a drawing and keeps
  the same places for what is left:
  - The left panel is **Links**, with a "Ready-made" badge: the scene's slots in the order of
    the plain list, each with its drawing's thumbnail, the eye toggle where the scene lets the
    link be turned off, and a short note for what is still to do ("No address", "Off"). No
    upload, samples, reordering or delete.
  - **Not placed** (sheet AK; [ADR 0028](../adr/0028-switching-scene.md)): under those rows, while
    the page has links that came from another scene and have no drawing in this one. The same rows,
    in the plain list's order, each named by the link's title with what it is for beside it
    ("Shop"), or "Off" or "No address" as above; where a drawing's thumbnail would be, an empty box
    with a link's sign (`.layer-thumb.none`). A note under them says that visitors find them in the
    plain list, while one of them is on, or that they do not, while the plain list is off.
  - The canvas is drawn as the published page, not as an editor canvas: the tap areas are the
    real ones and decorations cannot be picked. A press or Enter on an object selects it, and
    the page's own ring and panel show the selection. There are no handles and no toolbar, and
    the keys that move, turn, resize, delete or reorder do nothing. A dropped file is refused
    with a toast that says why. On a phone a swipe that starts on the drawing scrolls the page.
  - The inspector with an object selected is the **link's form**: the slot's label and kind as
    a heading (not a field), an on/off switch in the section head, then title, description,
    button text, URL and the plain-list wording, and the commission status and note where the
    slot has them. With nothing selected it is the Page without Lettering, Typeface, Canvas and
    Keyboard, with the palettes the scene offers, and a closing "Scene" note that says whose
    drawing it is and what can be changed.
  - A link not placed has the same form without a drawing: its title as the heading, "Shop link ·
    Not placed"; **"Put it on"**, the scene's drawings to choose from; title, description and URL in
    the same fields (no button text, which a line in the plain list has no place for; the plain-list
    wording when it has one; the commission status and note when it has them); and **"Remove this
    link"**, in the danger colour. "Put it on" is drawn as a select and is a menu (`button.select`):
    choosing puts the link there at once, and an arrow key on a closed `<select>` would choose on
    the way. The link that was on the drawing takes its place under Not placed. Both are one step to
    undo. After a put the inspector shows the drawing's form and has the focus; after a removal the
    next row of the panel has it.
  - The scene name in the bar is text, not a field.
  - On a phone the tabs read Links, and Link or Page, and a link's row opens its form.

  The mode is entered by choosing a scene in the scene picker. The scene opens with a new page
  made from its slots' own wording, not the sample page the picker showed it with; or, over another
  ready-made scene with something typed, with that page (see "Opening another scene").
- **Fields the page depends on.** A link needs a title, a page needs a name, and an address
  has to be one. Each of these fields keeps what was typed and says what is wrong under it,
  while the document holds something valid: the last title or name, or no address at all (a
  link never keeps pointing at an address that is being replaced). A link that comes back on
  without a title takes its slot's.
- **Saving.** Autosave checks the documents first. Work that would not open again is not
  written over work that does: the indicator in the bar turns to a warning that says so, and the
  last saved work stays. Work saved under older rules is brought in line when it is opened, so
  it is not turned away for something the studio itself allowed. A save waits 350 ms after a
  change, and goes at once if the page goes away or out of sight first (`pagehide`, and
  `visibilitychange` to hidden), so a change made just before a reload or a closed tab is kept.
- **Opening another scene.** A scene chosen in the picker and "Open Pia's finished desk"
  replace what is on the canvas, so when there is work there (a drawing, a background,
  lettering, or words typed on the page) a small dialog asks first, with Cancel and "Open it".
  On an empty, untouched canvas they open at once. The drawings of a ready-made scene are not
  the user's work: with nothing typed on its page, going on to another scene asks nothing, so
  scenes can be tried one after another.
  **From one ready-made scene to another** (sheet AK; [ADR 0028](../adr/0028-switching-scene.md))
  nothing typed is replaced: the name, the words, the colours and the links come along. The same
  dialog says so, naming the links that go on the new scene's drawings and the ones that have none
  there, or that each has one; the toast counts them ("Opened Small desk. 3 links are on its
  drawings; 2 are under Not placed."). Going back gives the page as it was. Undo brings back the
  earlier scene and its page.
- **Frames** ([ADR 0002](../adr/0002-frame-animation.md)). A collapsible section under Placement.
  - Before a drawing has frames, the section shows one line of explanation and a dashed "Add
    frames" target. Choose files, or drop them on the section.
  - With frames, it shows a strip of 52 px frame thumbnails, numbered, ending in a dashed add
    tile that is also a drop target.
  - Clicking a frame holds the canvas on it. While the section is open, the other frames show
    at 20% behind it (the onion skin), to check registration. The held frame gets an accent
    outline, the same as a selected palette chip.
  - On the keyboard, Left and Right choose a frame, Alt with an arrow reorders, and Delete
    removes. The strip is one tab stop.
  - A small toolbar under the strip says "Playing" or "Frame 2 of 3", with move-earlier,
    move-later and remove buttons.
  - Then: a Speed slider from 2 to 12 fps, with the readout in animators' words ("6 fps, on
    twos"); "Plays" (Always, On hover, While selected, Once on tap; decorations get Always only,
    with a hint to turn on Link); and two switches with one-line hints, "Play on the canvas" and
    "Boil the frames too".
  - A closing note gives the shared box, so the author knows the frames line up. The
    description line in the header says the same ("3 frames at 6 fps in one 72×104 box").
- **Several drawings at once.** Dropping or choosing two or more drawings of one kind opens a
  small dialog: "Add 3 drawings". It has two large choices in the style of the export rows, "One
  drawing with 3 frames" (film icon) and "3 separate drawings" (copy icon), and Cancel. An
  animated PNG or WebP skips the question: it becomes frames.
- **Preview** (the plan's section 2.3). The exact exported page runs in a sandboxed iframe, and
  the inspector stays beside it, where it is in Edit; the Layers or Links panel goes away.

  ```
  +---------------------------------- bar, 48 -----------------------------------+
  |                  [Edit|Preview] [phone|full] [appearance]          [Export]  |
  +-----------------------------------------------------------+------------------+
  | workspace                                                 | Inspector        |
  |                    +----------------+                     | 296              |
  |                    | the page, live |                     | the tapped       |
  |                    | (sandboxed)    |                     | link's form,     |
  |                    +----------------+                     | Title focused    |
  +-----------------------------------------------------------+------------------+
  ```

  - The page sits in a phone frame (375 px wide) or in a browser window with the page address.
    Taps inside it work as on the published page: the panel opens under the drawing, and a link
    says where it would go instead of leaving.
  - A tap on a drawing, or Enter or Space on it, also selects it in the studio. The inspector
    shows its link's form (the links-only mode's form, or a drawing's Link section in a scene of
    one's own), brings the Title field into view and puts the focus in it. The scroll is smooth,
    and instant with reduced motion. The same words are said in the polite live region as for a
    drawing picked on the canvas: "Envelope selected. Its link is in the panel."
  - What is typed reaches the page a moment later, and shows where it was tapped. An edit
    renders the page again and the frame reloads; after a tap, the page is rendered with that
    drawing selected, so it comes back with the same panel open and the new words in it. The
    form keeps the focus throughout. A tap alone does not reload the frame: the page is rendered
    again only when the documents change (the store's `docRev`), never for the selection. A
    change of device or of screen width puts a new frame in the document, so the page is
    rendered again for that too, with the selection as it then is. The Preview opens as a
    visitor first sees the page, with nothing selected, and forgets the tapped drawing as soon
    as the selection changes any other way.
  - The page keeps its place through those reloads. The first one after a tap brings the open
    panel into view. After that the page comes back where it was last scrolled to, by itself or
    by the person: someone who has scrolled on to the plain list to watch its wording change
    stays there. A frame keeps its name when its document is replaced, and the page notes its
    scroll position in it.
  - With a drawing selected, the inspector starts with **Page settings** (a ghost button with a
    left arrow), and the drawing's name beside it. The row stays at the top of the panel while
    the form scrolls under it, so the way back and the name of the drawing are in view after a
    tap has scrolled the form to the Title. The button clears the selection, and the panel takes
    the focus at its top, not the Name field, so a phone's keyboard does not come up for a
    change of panel. It is there in Preview at every width: on a phone the page fills its pane
    edge to edge and there are no tabs, and on a wide screen the other way, a press with the
    main button on the workspace around the page (as on the canvas), is for a pointer only.
  - How the page says which drawing was tapped. Only the Preview renders the page with
    `editorPreview`, which adds `"ed":1` to its runtime data. The runtime's code for it is one
    block behind that flag: it posts `{ type: "scena:tap", slot: "<slot id>" }` to its parent
    when a drawing is activated, and it keeps the page's place, without animation, when the page
    arrives selected. An exported page, a published page and the picker's cards post
    nothing and never scroll themselves. The frame shows documents a person supplied, so the
    studio acts on a message only when it comes from the Preview frame's own window, from the
    opaque origin such a frame has (`"null"`), in exactly that shape, and names a slot of the
    open scene that has a drawing (`tappedObject` in `src/preview-message.ts`). What it then uses
    is the scene's own slot, never the message's text.
- **Phone, below 900 px.** One column:
  - the bar, then the canvas;
  - a tab bar: Layers, and Drawing or Page;
  - the active panel as a bottom sheet, 44% of the height.

  Picking a drawing on the canvas switches to its settings; picking it in the list stays in the
  list. Fit is width-only and the page scrolls. Labels in the bar collapse to icons, which keep
  their accessible names; what leaves the bar on the narrowest phones is under "Top bar", above.
  There is no horizontal scrolling down to 320 px.

  In Preview there are no tabs. The page is pinned on top, at the screen's own width with no
  device around it, in a pane 40% of the height, and the inspector scrolls under it. The page
  scrolls inside its pane. The Device control is not shown: the screen is the phone. A tap on a
  drawing puts its Title field at the top of the form, just under the Page settings row, which
  stays in view with the drawing's name. The focus raises the on-screen keyboard, which on a
  phone covers roughly the bottom 40% of the screen, so the field and the page above it stay in
  view: on a 375 × 812 screen the field ends at about 473 px. The pane is 40% and not the 44%
  the sheet has in Edit because that row takes its height from the form. The drawing and its
  panel are usually below the pane's fold, so the first edit after a tap brings the open panel
  into view, and the page then stays where it is scrolled to rather than starting at its top.
  Page settings is the way back to the page's own settings.

## Components

Thin wrappers in `packages/studio/src/components/ui.tsx`, so every surface looks and behaves the same:

- `Button` (default outline, `primary` ink, `ghost`, `danger`) and `IconButton` (28 or 24 px,
  always with a tooltip and an accessible name).
- `Segmented`: native radios in a `radiogroup`, so the arrow keys work. The selected item is a
  raised chip in the panel colour with a control-coloured border. Its rule (`.seg`) is the
  theme's, so the app's pages draw a choice of links with it too (`/admin`'s range).
- `Switch`: a native checkbox with `role="switch"`, named by its label and described by the line
  under it where a row has one. One that cannot be changed (the "Made with Scena" row on Free) is
  `disabled`: its track at the theme's dimming (`--ui-off`), as an unavailable button is.
- `TextField`, `SelectField` and `NumberField`, with counters and inline messages. Errors and
  warnings carry an icon as well as colour. In a `NumberField`, the prefix icon or letter scrubs
  by dragging, and Enter or blur commits.
- `Menu`, `Popover` and `Tip`: Radix primitives styled with the tokens above.
- Dialogs are native `<dialog>` elements; the browser provides the focus trap, Escape and the
  backdrop. `Dialog` and `Button` are exported for a host's own dialog over the studio (the web
  app's address picker), so that it is the studio's.
- The theme's message block (`.message`, theme.css): news or a problem in a bordered block on
  `--ui-field`, with the information circle in `--ui-accent-text` or the alert in
  `--ui-danger`, at 12 / 16 here and 13 / 20 at the app pages' scale. The app pages' notices
  and the address picker's note are this one block.
- `FramesSection` (`components/FramesSection.tsx`) and the frames-or-separate dialog reuse
  these pieces: the drop target, the export dialog's choice rows, the switch rows, and the
  accent outline for "this one is chosen".
- The toast drops in under the bar and is visual only. The same message goes to a polite live
  region, once.

Focus is a 2 px accent outline with a 2 px offset on everything (`:focus-visible`), inset on list
rows and on the inspector, which takes it when what it shows has changed under it. Skip links to the canvas and the inspector come first in the tab order.

## Dependencies

| Package | Version | Why |
|---|---|---|
| `lucide-react` | 1.70.0 | One consistent, open-licensed icon family with a light stroke that suits Inter; tree-shaken to the icons used. |
| `@radix-ui/react-dropdown-menu` | 2.2.1 | Menus need roving focus, typeahead, Escape, focus return and collision-aware placement; doing that well by hand is a project of its own. |
| `@radix-ui/react-popover` | 1.3.1 | The budget checks and the colour help: focus management, dismissal and placement. |
| `@radix-ui/react-tooltip` | 1.4.1 | Tooltips on hover and on keyboard focus, with a shared delay, for every icon button. |

All four are headless (they bring no styles) and are pinned to exact versions. There is no CSS
framework: the chrome is two hand-written stylesheets on custom properties, the theme and the
studio's own ([ADR 0009](../adr/0009-one-theme.md)).

## Decisions we are least sure of

1. **Blue as the accent.** It is the safest selection colour next to any riso palette, and it
   reads as a tool rather than a brand. A brand colour, or the page's own accent, would make the
   studio feel more like the product but would clash with some palettes. Worth testing with
   illustrators.
2. **Fit never goes above 100%.** That keeps PNG drawings sharp and shows the page at its true
   size, but on a large monitor the page sits small in the workspace until you zoom in.
3. **The picker's frames are in the tab order.** A card's page can be tried by keyboard as it
   can by touch, which is the point of a live card, but it puts every drawing and link of one
   card between its button and the next card's: about a dozen presses of Tab per scene. With
   three scenes that is tolerable; with a shelf of them the cards would want arrow keys, or
   frames that are entered on purpose. Also, while the focus is inside a frame, Escape goes to
   the page in it and does not close the picker.
4. **A scene's links are listed by kind.** "Portfolio, Shop, Commissions" says what a scene is
   for; the slots' labels ("Sketchbook, Framed print, Envelope") say what is drawn, which the
   card already shows. A scene with several slots of one kind reads "Social ×2".
5. **Hide means "not published".** Visibility uses fields the format already has. A hidden link
   is turned off, so the renderer leaves it out. A hidden decoration gets opacity 0 and still
   ships in the file, so it still counts toward the page weight. Showing it again restores its
   previous opacity from the studio's stash, which is not exported. This needs no format change.
6. **Every tap in the preview brings up the form.** It is what the plan asks, and it makes the
   preview the quickest way to a link. But a tap that was only meant to try the page also moves
   the focus, and on a phone it raises the keyboard. If that gets in the way, the next step is a
   tap that selects and a second tap, or a button in the page's panel, that focuses.
7. **The form is on the right in Preview.** The plan says form on the left, preview on the
   right. The inspector is on the right in Edit, so it stays there: switching views does not
   move the form. On a phone the plan's order holds: the page on top, the form under it.
8. **The preview reloads on every edit.** The page is rendered again and the frame reloads after
   each pause in typing. After a tap it is rendered with that drawing selected and keeps its
   place, so what is typed shows where it was tapped, but the reload itself remains: the boil
   starts over and a once-on-tap animation plays again. A page with nothing selected still
   starts at its top after an edit. Updating the page in place, by message, would avoid all of
   that, but it would make the frame trust more of what the studio sends, and the preview would
   no longer be the exported file. The frame is only rendered again when the documents change
   or a new frame takes its place, and a tap alone never reloads it.
