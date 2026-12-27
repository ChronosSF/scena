# App pages

The web app's own pages (the landing page, sign-in at both of its steps, the confirm page behind the email's link,
`/admin`, the report page, "Page not found", the Privacy and Terms pages,
the account page with the page after a deletion, the stats page, and `/pro`) are drawn with the studio's design system
([studio-ui.md](studio-ui.md)): its tokens, its type and its controls, at a roomier scale for pages
a person reads and fills in. The pages to come (the dashboard, billing) start from here. [ADR 0009](../adr/0009-one-theme.md) records why there is one theme and no
second styling system.

Principles:

- **One theme.** The tokens, the base and the controls the studio and the pages share are in
  `packages/studio/src/theme.css` (`@scena/studio/theme.css`). The web app's root layout loads
  it, and Inter, for every page; the studio's stylesheet imports it. A stylesheet of the web app
  holds layout and tokens, never a colour, a font stack or a radius of its own.
- **The same look as the studio's chrome.** Inter at 400, 500 and 600, `--ui-workspace`
  behind the page, text in `--ui-text`, `--ui-text-2` and `--ui-text-3`, hairlines in
  `--ui-line`, control borders in `--ui-control`, and the accent focus ring. Dark follows the OS.
- **Ink for the primary action, blue for focus and links.** The primary button is the studio's
  `btn btn-primary`; a secondary one is its outline `btn`. Links are `--ui-accent-text`.
- **Said with an icon as well as colour**, as the studio's field messages are.
- **The words stay the words.** A change of look never changes what a page says.

![Sign-in, light](app-sign-in-light.png)
![Sign-in at the code step, dark](app-sign-in-dark.png)
<img src="app-sign-in-375.png" alt="Sign-in on a phone, 375 px, with a problem under the code field" width="300">

The screenshots come from `pnpm shots`, from the web app's build with the local stack's sign-in:
the email step in light, the code step as it arrives in dark, and a code of the wrong shape on
a phone; and `/admin`, with whatever the local stack has recorded, and its speed for visitors with
sheet AC's sample weeks; the account page with "Your plan", `/pro` light, dark and on a phone, and
the account page on Pro after paying at the stand-in for Stripe's page (sheet AD).

## The page scale

Inside `.page-scale` (theme.css) the studio's controls are the same rules at a larger size. The
scope sets the control height and the base type, and steps labels and field messages up one size:

| | The studio (the tool) | The page scale |
|---|---|---|
| Controls | `--ui-h-control`: `--ui-h-tool`, 28 px | `--ui-h-page`, 40 px; 44 px on a phone or a touch screen |
| Text | `--ui-md`, 13 / 20 | `--ui-lg`, 15 / 22 |
| Titles | `--ui-lg` at 600 (dialogs) | `--ui-xl`, 24 / 30 at 600 |
| Field labels | `--ui-sm` at 500 in `--ui-text-2` | `--ui-md` at 500 in `--ui-text` |
| Field hints and messages | `--ui-sm`, 14 px icon | `--ui-md`, 16 px icon |
| A field's inner padding (a field, a choice, a text area) | 8 px | 12 px; a text area's lines at 15 / 22 |
| A field's counter | while the field has the focus, or near its limit | always |

On a phone or a touch screen a field's type is 16 px, under which iOS zooms into the field; a
field with a larger size of its own (the code, at 20 px) keeps it. A choice with nothing chosen yet
(its first option, with no value, says what to choose) reads as a placeholder, in `--ui-text-3`, at
both scales.

## The shell

`Shell` (`apps/web/app/_ui/Shell.tsx`) frames every one of these pages:

- the product mark and "Scena", above one card in the middle of the window;
- the card: `--ui-panel`, radius `--ui-r-xl` (12, the dialogs'), `--ui-shadow-page`, 400 px at
  most (640 for a page of numbers, of text or of sections, `Shell wide`: `/admin`, Privacy and
  Terms, the account page), 32 px
  inside and 20 px between its parts; on a phone (480 px and under), 20 px inside and 16 between,
  with 16 px gutters;
- in the card, the title (`--ui-xl`), the lead in `--ui-text-2` close under it, then the page's
  content: a form at 12 px between its parts, full-width buttons, two buttons side by side a
  step smaller (one above the other where they do not fit), "or" between two ways in, and a
  closing note in `--ui-text-3`;
- under the card, where a page has one, the way back: a link in `--ui-accent-text` with an
  arrow;
- and under that, on every page, the footer (sheet W, item 12a): "Terms" and "Privacy", to `/terms`
  and `/privacy`, at 13 / 20 in `--ui-text-3`, underlined (2 px under the text), 12 px apart,
  centred, 24 px under the card or 12 px under the way back. The way back and the footer come
  after the card in the tab order too, as they are seen.

The mark and its name (`Brand`) and the footer's two links (`LegalLinks`) are pieces of their own in
`Shell.tsx`, which the landing page takes as they are.

## The landing page

Sheet AJ, approved by the founder on 17 December 2026 ([ADR 0027](../adr/0027-landing-page.md)): the
app's own address, for someone who has never seen Scena, and the first of these pages that is not one
card in the middle of the window. Its words are `apps/web/landing/messages.ts`.

<img src="app-landing-light.png" alt="The landing page at 1440 px, light: the bar, the hero with the desk's page live in its frame, how it works, free and Pro with /pro's table, the footer" width="560">
<img src="app-landing-dark.png" alt="The same, dark, the page in the frame dark with it" width="560">
<img src="app-landing-375.png" alt="The same on a phone, 375 px: one column, the desk under the words at the column's width, the buttons as wide as the column" width="300">
<img src="app-landing-card.png" alt="Its own link preview image, 1200 by 630: the mark and Scena, the headline, its sentence, and the desk's drawing at the right" width="560">

- One column, 1040 px at most, 32 px gutters (16 on a phone): the bar, the hero, two bands each under
  a hairline in `--ui-line`, and the footer under one too.
- **The bar**: `Brand` at the page scale's 15 / 22 at 600; "Sign in" (or "Your account" for someone
  whose session's cookie is there) at 13 / 20 at 500 in `--ui-text-2`, underlined on hover; 64 px
  high, 56 on a phone.
- **The hero**, the words beside the frame (380 px) 48 px apart, down to 801 px; under 801 px one
  column, the frame under the words, centred: "For illustrators and makers" at 13 / 20 at 500 in
  `--ui-text-3`; the headline at `--ui-display` (40 / 46, 30 / 36 on a phone) at 600, -0.02em;
  the sentence at the page scale's 15 / 22 in `--ui-text-2`; the primary button at the page's
  height, 40 px (44 on a phone or a touch screen), as wide as the column on a phone; the note under
  it at 13 / 20 in `--ui-text-3`.
- **The frame**: the desk's sample page, live, in a box of `--ui-panel` with `--ui-r-xl` and
  `--ui-shadow-page`, 380 px wide or the column's width, and tall enough at that width for the
  tallest panel a tap opens (the envelope's) with its button whole in it; at rest its foot falls in
  the gap under the plain list's heading, "Or skip the desk", which shows whole under the empty
  panel, 7 px or more above the first link's words (805 px at 380, 761 at 343; 808 for any frame
  under 326 px, which at rest shows some of the list). The page in it never scrolls, at any width: the wheel or a
  swipe over it moves the landing page, and on a wide screen its plain list and its foot are reached
  by the keyboard alone. "This is a real page. Tap anything on the desk." under it at 13 / 20 in
  `--ui-text-3`. It follows light and dark with the page around it.
- **How it works**: `--ui-xl` at 600; three steps in a row (one under another on a phone), each a
  circle of `--ui-h-tool` (28 px) drawn in `--ui-control` with its number at 13 / 20 at 600 in
  `--ui-text-2`, a heading at 15 / 22 at 600 and its sentence in `--ui-text-2`.
- **Free, and Pro when you want more**: the heading and the sentence (its prices /pro's) in a column
  of 300 px, the button under them; beside them, in the shell's card look (`--ui-panel`, `--ui-r-xl`,
  `--ui-shadow-page`, 20 / 24 px inside, 16 on a phone), /pro's own table (`NumbersTable`, `PRO`) and
  its line under a hairline at 13 / 20 in `--ui-text-3`. Under 801 px the card under the sentence and
  the button under the card.
- **The footer**: `Brand` at 13 / 20 in `--ui-text-3`, and `LegalLinks` at the right (under it on a
  phone), as every app page has them.

The pictures are `pnpm shots`', from the web app's build with the local stack's sign-in, to a
visitor: the whole page at 1440 px in light and dark, and on a phone; and the image `pnpm
landing:card` drew. What the sheet does not draw (the tab's name, the description, the frame's name
and the image's words; the frame's height, that it never scrolls and is empty until its script has
run; the page at 1024 px and from 481 to 800 px; the four places that follow the theme; the order by
the keyboard; "Start with a scene" never over someone's work; the note for someone signed in; the
page's address for search engines) the founder was shown with these four pictures, as thirteen
undrawn words and cases, and approved on 18 December 2026 ("Approve", to "Approve the landing page's
undrawn words and cases as built?"; ADR 0027, The words and states the sheet does not draw). The
"Skip the live page" link offered with them was not taken for now, and is not built.

## /admin: Activation

For whoever has the admin flag, the four steps from a visit to a publish, for Gate 1 (plan §9.2;
[ADR 0010](../adr/0010-try-before-sign-up.md)), in the wide card under "Signed in as …":

<img src="app-admin.png" alt="/admin with the activation funnel and Gate 1's two facts" width="560">

- A hairline, then "Activation" (`--ui-lg` at 600) and the range: 7, 30 or 90 days, the theme's
  segmented control (`.seg`) as three links, the current one `aria-current`, its words a step up
  at the page scale (13 px). 30 days when the address names no other.
- Four rows at 13 / 20: "Opened the studio", "Changed something", "Signed in", "Published", each
  with a bar on an 8 px track in `--ui-field` (radius 4), the bar in `--ui-text-2`, never the
  accent, as wide as its count is of the first's; the count at 500 in tabular figures; and its
  share of the step before in `--ui-text-3` at 12 / 16 ("65% of visits", "45% of drafts",
  "61% of sign-ins"). A share of nothing is not shown; a share above nothing never reads 0%.
  "Published" stays at 0 until publishing is built (milestone M2).
- Two facts, each in a box with a `--ui-line` border and radius 8: its name in `--ui-text-2`,
  its value at `--ui-xl` 600 in tabular figures, and Gate 1's target in the theme's field
  message, with an icon as well as colour: the check in `--ui-ok` when it is met, the warning
  triangle and the words in `--ui-warn` when not, and a quiet hint, with "–" for the value,
  when there is nothing to go by. "Sign-ups that publish" (60% or more) and "Median time, first
  visit to publish" (under 15 minutes).
- On a phone a row's name and numbers share a line and its bar goes under them, and the facts
  stand one above the other. The numbers could not be read: the news block says so.

## /admin: Speed for visitors

Sheet AC, approved by the founder on 11 December 2026 ([ADR 0020](../adr/0020-speed-for-visitors.md)):
a section, last, under Activation (and since item 23b under Pages and Pro): how fast published pages were for the people who opened
them, by the week (Gate 1: p75 LCP under 2.5 s, p75 INP under 200 ms). Nothing new in the theme but
one rule: the shell's section, heading and tally, `Fact` with Activation's target, and the stats
page's table of days, which now lives in the shell for both (`.days`).

<img src="app-admin-speed-light.png" alt="/admin's Speed for visitors with sheet AC's sample weeks" width="560">
<img src="app-admin-speed-dark.png" alt="The same, dark" width="560">
<img src="app-admin-speed-375.png" alt="The same on a phone, 375 px" width="300">

- "Speed for visitors" and, beside it in the tally's style, the last full week ("Week of 30
  November"); under the heading one sentence of what the numbers are, the section's one new rule
  (`.about`: the lead's `--ui-text-2` at the tally's 13 / 20).
- Two facts, the last full week's: "LCP, 75th percentile" in seconds with one decimal ("1.8 s"),
  "INP, 75th percentile" in milliseconds to the nearest ten ("120 ms"), each with Gate 1's target
  ("Gate 1 asks for under 2.5 s", "… under 200 ms") as Activation's facts have theirs: the check in
  `--ui-ok` with the words in `--ui-text-2` (the sheet drew the words green too; the founder approved
  Activation's way on 11 December 2026), the triangle and the words in `--ui-warn`, a quiet hint and
  "–" with nothing to go by. A mark is the number's as shown: "2.5 s" is not under 2.5 s. On a phone
  they stand one above the other.
- The eight latest weeks as the stats page's table, the oldest first: "Week of", "Loads", "LCP",
  "INP", each week's Monday ("19 Oct"), "This week, so far" last in `--ui-text-2`; "–" in each cell
  of a week with no load, and for the INP of a week whose loads had no tap or key. The table keeps
  its four columns on a phone.
- "A week runs from Monday to Sunday, UTC. …" under it, at 13 / 20 in `--ui-text-3`.
- Nothing measured in any of the weeks: "No page loads measured yet." in the tally's style, and
  nothing else. The numbers could not be read (the SQL API failing, or no token for it, as on every
  server until the Cloudflare account exists): Activation's own news block.
- Only the admin sees it; a page's owner does not.

## /admin: Pages and Pro

Sheet AG, approved by the founder on 16 December 2026 ([ADR 0024](../adr/0024-gate-numbers.md)):
a section between Activation and Speed for visitors, with the rest of Gate 1's numbers (plan §9.2).
Nothing new in the theme but one line: the shell's section, heading and tally, and `Fact` with
Activation's target, `Fact` gaining the sheet's quiet line under a share's value (`of`, drawn as the
shell's `.note`: `--ui-text-3` at 13 / 20). The pictures are the sheet's numbers, put into a database
of their own (`tools/design-shots.ts`).

<img src="app-admin-pages-light.png" alt="/admin's Pages and Pro with sheet AG's numbers: six facts, three met and three missed" width="560">
<img src="app-admin-pages-dark.png" alt="The same, dark" width="560">
<img src="app-admin-pages-375.png" alt="The same on a phone, 375 px" width="300">

- "Pages and Pro" and "Today" in the tally's style; one sentence of what Gate 1 asks (`.about`);
  six facts, two a row, one above the other on a phone: "Published pages", "Still in a bio", "On
  Pro", "Paying customers", "Waiting to publish their own drawings", "Would be very disappointed
  without Scena", each with Gate 1's target as Activation's facts have theirs (the check in
  `--ui-ok`, the triangle in `--ui-warn`); the three shares with what they are a share of under the
  value ("57 of 150 pages online for 30 days had Instagram or TikTok visits in the last 7 days");
  "The pilot with eight illustrators is counted by hand." under them, as speed's closing note.
- A share is met as it is shown, in whole percents, as speed's marks are and, since this item,
  Activation's.
- Nothing to go by: no page online for 30 days, "None yet" and "No page has been online for 30 days."
  quietly for the two shares of the pages online; fewer than 30 answers, the share and its line, the
  target quietly; no answer at all, "None yet" (not drawn; approved by the founder on 16 December
  2026, with the other undrawn words of item 23b). The numbers could not be read: Activation's
  own news block.

## The one question's page

Sheet AG ([ADR 0024](../adr/0024-gate-numbers.md)): `/question/<key>`, the page the one question's
email links to, in the shell's card, no sign-in. The question as the card's title, and its three
answers as the theme's buttons at the page's scale, one under another at the card's width, their
words at the start (`.answers`, the sheet's, in the shell's stylesheet). A press: "Thank you." and the
answer given, in lower case. A link that does not work, whatever the reason: "This link does not
work any more." and "There is nothing to do: thank you all the same.", with the footer as every app
page has it (the sheet's frame leaves it out). What the sheet does not draw here (the footer, the
tab's name "One question about Scena", and "Your answer could not be recorded just now. Try again in
a moment." above the buttons when a press is not recorded) the founder approved on 16 December 2026
(ADR 0024, The words and states the sheet does not draw).

<img src="app-question.png" alt="The question's page: How would you feel if you could no longer use Scena? and its three buttons" width="420">
<img src="app-question-thanks.png" alt="After a press: Thank you. Your answer: very disappointed." width="420">
<img src="app-question-gone.png" alt="A link that does not work any more" width="420">

## The page that stops the reminders, and the four emails

Sheet AI ([ADR 0026](../adr/0026-onboarding-emails.md)): `/emails/<key>`, the page each reminder's
last link opens, in the shell's card, no sign-in, as the question's page is. "Stop these emails?" as
the card's title, its sentence as the lead, and one button, "Stop these emails", the theme's button at
the page's scale at the card's width, its words at the start (the question's `.answers`). Opening the
page records nothing; the press does, and the card says "You will get no more of these emails." and
"The emails your account needs still come.", the focus on its title; opened again, the same. A link
that does not work, whatever the reason: "This link does not work any more." (the question's own
sentence) and "If emails you do not want still come, reply to one and tell us.", with the footer as
every app page has it (the sheet's frame leaves it out). What the sheet does not draw here (the
footer under that card, the tab's name "Stop these emails · Scena", and "These emails could not be
stopped just now. Try again in a moment." above the button when a press is not recorded) the founder
was shown with these pictures, among the item's nine undrawn words and cases, and approved on 17
December 2026 ("Approve", to "Approve the onboarding emails' nine undrawn words and cases as built?";
ADR 0026, The words and states the sheet does not draw).

<img src="app-emails-stop.png" alt="The stop page: Stop these emails?, its sentence and its one button" width="420">
<img src="app-emails-stop-dark.png" alt="The same, dark" width="420">
<img src="app-emails-stop-375.png" alt="The same on a phone, 375 px" width="240">
<img src="app-emails-stopped.png" alt="After the press: You will get no more of these emails." width="420">
<img src="app-emails-gone.png" alt="A link that does not work any more, with the sentence to reply" width="420">

The four emails are plain text, paragraphs apart by an empty line, as every email of ours is; their
words, to the letter (`onboard/messages.ts`), with the sheet's example addresses:

- **1. Welcome to Scena**, when an account is made: "Hello," / "Your Scena account is ready. There is
  no password to remember: you sign in with a link we email you, or with Google." / "Your page is
  made in the studio:" and the studio's address / "Give each drawing a link, then press Publish and
  choose your page's address. From then on, anyone with the address can see your page." / "If you
  have a question, reply to this email." / "Scena".
- **2. Your page is not published yet**, a day on: "Hello," / "Your page is saved in your studio, and
  nobody else can see it yet:" and the studio's address / "To put it online, press Publish and choose
  its address. If a drawing still needs its link, the studio shows you which." / "You can go on
  changing your page afterwards. Each change goes out when you press Publish again." / "Scena" / "To
  stop these emails:" and the stop page's address.
- **3. Your page is still waiting**, three days on: "Hello," / "Your page is still in your studio, not
  yet online:" and the studio's address / "It does not have to be finished. Once each drawing has its
  link you can publish, and change anything later." / "If something is in the way, reply to this email
  and tell us what." / "This is the last reminder. Your work stays saved." / "Scena" / "To stop these
  emails:" and the stop page's address.
- **4. Your page is live**, at the first publish: "Hello," / "Your page is online:" and the page's
  address (its own domain while that is live, as the dialog hands it over) / "Put it in your bio:" /
  "Instagram. Edit profile, then Links, then Add external link. Paste the address." / "TikTok. Edit
  profile, then Website. Paste the address." / "When you send the address in a message, most apps show
  a picture of your page with it. The picture is drawn from your page each time you publish." / "Your
  stats page shows how often your page is viewed and which links are followed:" and the stats page's
  address / "Scena".

## /admin: Reports and Taken down

Sheet R, approved by the founder on 7 December 2026 ([ADR 0016](../adr/0016-abuse-controls.md)):
two sections above Activation, each a hairline, its heading and, when it lists any, a tally in
`--ui-text-3` ("2 pages"); with none, one line in the same style ("No page is reported.", "No page
is taken down."). Cut by sheet AM, approved by the founder on 26 December 2026 (issue 116).

<img src="app-admin-reports-light.png" alt="/admin with a page reported and a page taken down, as approved" width="560">
<img src="app-admin-reports-dark.png" alt="The same, dark" width="560">

- **A row**: a box with a `--ui-line` border, radius 8, 12 px inside and 8 between its parts, at
  13 / 20. On its first line the page's address at 500, underlined (a link that opens the page in a
  new tab, with the external-link icon in `--ui-text-3`, while it is live; its words alone when not),
  and when, at 12 / 16 in `--ui-text-3`; under it what was said in `--ui-text-2`, its first sentence
  at 500 in `--ui-text`. A stranger's words and a long address wrap anywhere.
- **Reports**: each page with open reports, the most recently reported first: "3 reports, the latest
  2 hours ago", the latest report's reason in bold, its words in quotes, "From" and its address. Then
  the theme's choice of the four take-down reasons, "Why it is taken down" until one is chosen ("Phishing
  or a scam" already for a report of phishing), "Take down" (the danger button, dimmed as a button
  that is off is until a reason is chosen) and "Dismiss" (ghost). The row's controls are the tool's
  28 px and 13 px where the pointer is fine; a phone or a touch screen keeps the page's 44 px.
- **More than twenty**: each section shows its latest 20, and under them, 20 px below as the section's
  parts are, one line: "Showing the latest 20 of 213." in the tally's style, and at its end "Show 20
  more", the outline button at the row's controls' height ("Show 13 more" when 13 are left); on a phone
  with no room for both, the button under the words. The next come under those shown and the page stays
  where it is; with all of them shown the line goes. The tally is the whole list's.
- **Taken down**: each page taken down, the latest first: "7 December, 03:10 UTC, by the nightly check"
  or "…, by you"; why ("A link is on Google's list of unsafe sites." with the link's name and
  address, or the reason) and what follows; for the admin's own, "Allow publishing again" (outline).
- **The buttons**: one press, no confirmation; forms that post, with JavaScript or without. "Take
  down" with no reason chosen says "Choose why the page is taken down." under the choice, in the
  warning colour with the triangle, as the report page says its own. Whatever the answer, the
  choice shows the reason that was sent, "Why it is taken down" included.
- **Email 3**, to the founder when a page is reported (sheet T): plain text, from Scena. The
  reporter's words are on their own line, and nothing of them is in the subject. Their address is
  not in it: the founder chose on 8 December 2026 to leave it out ("Leave it out of the email"), so
  that it goes from everywhere once the report is settled, as the Privacy page says
  ([ADR 0017](../adr/0017-legal-and-privacy.md)); /admin's row shows it while the report is open.
  The picture is sheet T's email drawn again from its source without the "From:" line.

  <img src="email-report.png" alt="Email 3: a page reported, without the reporter's address" width="360">

## The report page

Sheet Q ([ADR 0016](../adr/0016-abuse-controls.md)): `/report/<handle>`, where "Report this page"
at the foot of a published page leads (sheet P: beside the badge, in the foot's own style, written
at publish alone). One of the app's pages in the shell, open to anyone, with no sign-in and no
cookie; an address with no page live at it is "Page not found".

<img src="report-link-light.png" alt="Report this page at the foot of a published page, light, dark, and with no badge" width="560">
<img src="app-report-light.png" alt="The report page: as it opens, sent with no reason chosen, after sending, and on a phone" width="560">
<img src="app-report-dark.png" alt="The same, dark" width="560">

- "Report a page", "You are reporting scena.example/pia."; then the form, its fields 12 px apart
  and 12 px above the full-width primary button "Send report": the theme's choice ("What is wrong
  with it?", four, "Choose one" read as a placeholder), its text area ("What should we look at?
  (optional)", three lines, "Which link, and what it asks for", its counter "0 / 1000" beside the
  label) and its field ("Your email address (optional)", with its hint under it).
- Sent with no reason chosen: "Choose what is wrong with the page." under the choice, in
  `--ui-warn` with the warning triangle, as the sheet draws it; said to assistive technology as the
  sign-in page says its own (the live region, the choice marked invalid and pointing at it). An
  address that is not one, or words past the limit, are problems with a field, said as sign-in says
  them (`field-msg error`, the field's border in `--ui-danger`). Whatever the answer, the form shows
  what was sent: the choice, the words and the address.
- Sent: "Thank you", its sentence in `--ui-text-2`, and "Back to scena.example/pia" in the way
  back's style, inside the card, to the page's address.

## The Privacy and Terms pages

Sheet V, approved by the founder on 8 December 2026 ([ADR 0017](../adr/0017-legal-and-privacy.md)):
`/privacy` and `/terms`, two of the app's pages in the shell's wide card, open to anyone, with no
sign-in, no cookie and nothing asked of the database. One piece draws either (`LegalPage.tsx`);
the words are `apps/web/legal/texts.ts`'s, each its approved draft to the letter. The sheet shows the
top of the Privacy page, with the sentences the founder corrected on 8 December 2026 (and the In
short box's third line as item 12b's export changed it the same day, "You can download your data,
or delete your account, at any time from your account page."); the page has the whole text. The
founder approved the two pages as built the same day.

<img src="app-legal-light.png" alt="The Privacy page from its top, as approved" width="560">
<img src="app-legal-dark.png" alt="The same, dark" width="560">

- The title; "Last updated on 8 December 2026." at 13 / 20 in `--ui-text-3`, 8 px under it (4 on a
  phone); "In short" at 600 over its three in a box of `--ui-field`, a `--ui-line` hairline, radius
  8, 12 by 16 px inside, the list 20 px in and 4 px apart, in `--ui-text`.
- Then the sections: each heading at /admin's 15 / 22 in 600 (the shell's `.heading`, which /admin's
  sections now use too), 20 px above it; the paragraphs and lists at the page's 15 / 22 in
  `--ui-text-2`, 12 px apart. No table of contents: each page is a few screens.
- Who runs Scena and where privacy requests go are given before launch: until then the page says
  each in brackets, as the drafts do ("[name of the person or company, and its postal address]",
  "[the address privacy requests go to]"); the address, once given, is a link to write to it, in
  `--ui-accent-text` and underlined.
- **Sign-in's agreement** (sheet W): "By signing in you agree to the Terms and the Privacy page.",
  12 px under the email's button, centred, at 13 / 20 in `--ui-text-3`, its two words links in
  `--ui-accent-text`, underlined (Decisions we are least sure of, 5). On the email step only: the
  code step comes after it.

  <img src="app-legal-sign-in-light.png" alt="Sign-in with the agreement under its button and the footer under the card" width="360">
  <img src="app-legal-sign-in-dark.png" alt="The same, dark" width="360">
- **A published page's foot** (sheet W): "Privacy" after "Report this page", in the foot's own style,
  to `scena.example/privacy`, which the Worker sends on to this page; written at publish alone, as
  the other two are. At 375 px it is one line in each of the six typefaces; on a narrower screen a
  wide face wraps it between two links, never inside one.

  <img src="legal-link.png" alt="A published page's foot with its three links" width="420">

## The account page

Sheets U, W and X, approved by the founder on 8 December 2026 ([ADR 0017](../adr/0017-legal-and-privacy.md),
Decisions 10 to 16): `/account`, one of the app's pages in the shell's wide card, for whoever is
signed in; anyone else is sent to sign in and back. The pieces are /admin's, from the shell: a
section under a hairline (`.section`) with its heading (`.heading`), a page's address
(`PageAddress`), two things on a line apart (`.apart`); the buttons and the field are the theme's.

<img src="app-account-light.png" alt="The account page as it opens, the deletion asking once more with a wrong address, the page after it, and on a phone, as approved" width="560">
<img src="app-account-dark.png" alt="The same, dark" width="560">

- "Your account"; "Signed in as …" in `--ui-text-2`, and "Sign out" on its line, a ghost button at
  the tool's 28 px and 13 px where the pointer is fine (the page's 44 px on a phone or a touch
  screen, under the sentence where the line has no room for both).
- **Your page**: the address at 500, underlined, a link to the page in a new tab with the
  external-link icon in `--ui-text-3` while it is live, its words alone otherwise; while it is live,
  **Copy** beside it (sheet AH, item 24, approved on 16 December 2026): the one Copy of the dialog
  after Publish, at the size of the text it stands in (the theme's button with `--ui-md` type and a
  14 px icon, at the tool's 28 px where the pointer is fine, the page's 44 px on a phone or a touch
  screen, as Sign out; under the address, which stays whole on its line, where the two do not fit on
  one, as on a phone), copying the address as a browser opens it (`https://…`), described to a
  screen reader by the address it copies ("Copy", then the address), "Copied" in its
  place for a moment, and with the clipboard refused the address selected; none while the address
  shows nothing. What the sheet does not draw of it (the small Copy on a phone, none while
  unpublished, the description, and the same beside a live domain) the founder approved as built on
  17 December 2026 ("Approve", to "Approve the share panel's eight undrawn things as built?"). "Published on 7
  December" (or "Not published.") at 13 / 20 in `--ui-text-3` on the same line, under it on a phone;
  "Your page has no address yet." in the address's place when it has none. Then "Open the studio"
  (outline).

  <img src="app-account-copy.png" alt="Your page: the address with Copy beside it, and when it was published" width="420">
- **Your data**: its sentence in `--ui-text-2` ("One file with what Scena keeps about you: …", as
  the founder changed it on 8 December 2026), and "Download my data" (outline), which saves one
  JSON file (sheet X): `scena-pia-2026-12-08.json`, `scena-2026-12-08.json` with no address. It
  holds the account, the page and its versions, the activity with the take-downs of the page and
  their lifting, and the steps the app counted as the account's (`steps`).
- **Delete your account**: its sentence (the address and its hold only for a page that has one), and
  "Delete my account…" (the danger button), which opens in the section's place the field "To delete
  it, type this account's email address", "Delete my account for good" (danger) and "Keep my
  account" (ghost). Anything typed that is not the account's address is said under the field as
  sign-in says its own (`field-msg error`, the field outlined in `--ui-danger`), what was typed kept.
- A section's buttons are at their own width, side by side, and each the card's width on a phone
  (`.acts`), as the phone frame draws them. Under the card, "← Back to the studio" and the footer.
- **After deleting**: "Your account is deleted" in the shell's card, its sentence, and "The work the
  studio kept in this browser is removed too." when there was any; "← Scena", to the home page.
- **The studio's top bar** (sheet W): the address is the link to the account page, underlined, in the
  bar's ghost button, "Your account" to a screen reader; under 1400 px the person icon takes its
  place, as "Sign in"'s words give way to it. "Sign out" stays beside it, its words giving way to its
  icon in Preview up to 1280 px; on a phone the bar has room for one of the two, and Sign out gives
  way to the person icon, the account page having it: the founder's choice on 8 December 2026
  ("Account icon"). Below 372 px the person icon is an item of More, "Your account", after Stats
  (sheet AL, approved by the founder on 26 December 2026).

  <img src="studio-account-link.png" alt="The studio's top bar with the address as the link to the account page" width="420">

- **What the export holds, what a deletion removes, and email 4** (sheet X):

  <img src="account-export-deletion-light.png" alt="The export's file, a deletion's removals and keepings, and email 4" width="560">
  <img src="account-export-deletion-dark.png" alt="The same, dark" width="560">

  A deleted account's address answers the edge's "No page here", as the issue asks that no pointer
  be left; email 4 writes its moments in UTC and says so ("…at 10:15 UTC."). The sheet as corrected
  on 8 December 2026 draws both, and the file's `details` and `steps`; the founder approved the
  words the sheets do not draw the same day ([ADR 0017](../adr/0017-legal-and-privacy.md), Decision 16).

## Pro: "Your plan" and /pro

Sheet AD, approved by the founder on 12 December 2026 ([ADR 0021](../adr/0021-pro.md)): the account
page's **"Your plan"**, between "Your page" and "Your data", and **`/pro`**, one of the app's pages in
the shell's wide card, "← Back to your account" under it. Stripe's own pages (the payment page, the
billing page) are Stripe's to draw; the checks press a local stand-in's, buttons and no field.

<img src="app-account-plan.png" alt="The account page on Free, with Your plan: Free, its sentence and See Pro" width="560">
<img src="app-account-plan-pro.png" alt="The account page back from paying: You are on Pro. Thank you., and Your plan on Pro, its price, the day it renews, Billing and cancelling and its note" width="560">

- **"Your plan"**: a section's heading with its tally (`.head`, `.tally`). On Free, "Free", one
  sentence and "See Pro" (outline), a link to `/pro`; the sentence names what is built (with item 21
  the stats and a page without "Made with Scena", sheet AE) and grows with item 22, as the sheet's
  table does. On Pro, "Pro", the
  price at 500 in the text's colour (`.who`) with "Renews on 12 December 2027" on its line in
  `--ui-text-3` (`.apart`, `.note`), "Billing and cancelling" (outline, a form that posts) and its
  note. Cancelled, the tally "Pro until 12 December 2027", the drawn sentence and the button. Back
  from Stripe's page, "You are on Pro. Thank you." (once) or "Your payment is being confirmed.
  Reload this page in a moment." as news, under the signed-in line, where the page says its news.
  For an account on Pro, the deletion's sentence adds "Pro ends at once, and nothing more is
  charged."
- **A renewal's payment that failed** (sheets AD and AE, item 21; [ADR 0022](../adr/0022-webhooks.md)):
  in its seven days, the tally "Pro", the problem (the shell's `Message`, under the heading, as the
  sheet puts it) "Your payment on 12 December did not go through. Pro stays until 19 December;
  update your card before then.", and "Update your card" alone (outline, a form that posts to
  Stripe's billing page, as "Billing and cancelling" does). After them, still unpaid, the tally
  "Free", "Your payment on 12 December did not go through, and Pro ended on 19 December. Update your
  card to get it back.", and "Update your card" alone: no "See Pro", and `/pro` leads to the account
  page, so that no second subscription is started beside the unpaid one. Once Stripe gives the
  payment up, plain Free with "See Pro" again. The first payment not yet confirmed says the way
  back's "Your payment is being confirmed. Reload this page in a moment." as news on every load until
  it is, the tally "Free" and nothing under it, as sheet AD's frame draws it. The days are the
  server's, as the page's other days are.

<img src="app-account-plan-failed.png" alt="Your plan on Pro with the problem: your payment did not go through, Pro stays until a week on, and Update your card" width="560">
<img src="app-account-plan-lapsed.png" alt="Your plan on Free after the seven days: your payment did not go through and Pro ended, Update your card alone" width="560">

- **Your own domain** (sheet AF, item 22; [ADR 0023](../adr/0023-domains.md)): between "Your page"
  and "Your plan", on Pro, and for an account whose Pro has ended while its domain is in its 14 days
  or held after them. Its pieces are the page's own (`.head` and `.tally`, `.acts`, `Message`, the
  domain a link as "Your page" has its address); the field with "Connect" beside it is the dialog
  after Publish's (`controls.module.css`, `.beside`), and "Copy" is that dialog's one control
  (`CopyButton.tsx`). New, in the theme's tokens: the record (`.rec`), a row a part, its value in the
  theme's mono (`--ui-mono`, which `test/styles.test.ts` now lets a `font-family` name), Copy at 30 px
  where the pointer is fine and the page's height on a phone; and the two lines of progress
  (`.steps`), the clock in text-3 and a line done with its check in `--ui-ok`. None yet: the
  sentence, the field (placeholder links.yourname.com) and the hint, or a refused name's sentence in
  the hint's place, in the warning colour with its triangle. Connected: "Waiting for the record", the
  record (Type, Name, Target), the note worked out from the name, the two lines, "Check now" and
  "Remove domain" (quiet); "Not found" two days on, and "Not connected" once it was live, each the
  problem above the record; "Almost ready", the record's line done; "Live", the domain a link with
  the small Copy beside it while the page is published, as "Your page" has it (sheet AH's note, item
  24; not drawn, approved by the founder as built on 17 December 2026), "Since 15 December", and
  where the page is. "Remove domain" asks once more in the section's place, its
  heading the question, "Remove domain" the danger button and "Keep it". Pro ended: "Live until 2
  January", the problem, "See Pro" (or "Update your card" while a payment is open) and "Remove
  domain"; after the 14 days, "Disconnected" with its sentence and "See Pro", or "Connect again" back
  on Pro. The states the sheet does not draw (a name Cloudflare has blocked, "Not allowed" with
  "Remove domain" alone; Pro ended while the domain is not live, its own tally with the 14 days'
  problem) and their words the founder approved on 16 December 2026 ("Approve"; ADR 0023, What the
  founder was asked). The pictures are the section alone, its days fixed ones (the sheet's).

<img src="app-account-domain.png" alt="Your own domain on Pro, none yet: the sentence, the Domain field with Connect beside it, and the hint" width="420">
<img src="app-account-domain-refused.png" alt="A name it will not take: That is not a domain name. One looks like links.yourname.com, under the field in the warning colour" width="420">
<img src="app-account-domain-waiting.png" alt="Connected: Waiting for the record, the record to add with Copy for its name and target, the note, the two lines, Check now and Remove domain" width="420">
<img src="app-account-domain-waiting-dark.png" alt="The same, dark" width="420">
<img src="app-account-domain-waiting-375.png" alt="The same on a phone" width="280">
<img src="app-account-domain-almost.png" alt="Almost ready: the record is there, the secure connection being set up" width="420">
<img src="app-account-domain-live.png" alt="Live: the domain a link with Copy beside it, Since 15 December, where the page is, Remove domain" width="420">
<img src="app-account-domain-not-found.png" alt="Not found: the problem after two days, the record again, Check now and Remove domain" width="420">
<img src="app-account-domain-gone.png" alt="Not connected: the domain no longer points to Scena, the record again, Check now and Remove domain" width="420">
<img src="app-account-domain-remove.png" alt="Remove links.yourname.com?, what it does, Remove domain and Keep it" width="420">
<img src="app-account-domain-ending.png" alt="Pro ended: Live until 2 January, the domain a link with Copy beside it, the problem, See Pro and Remove domain" width="420">
<img src="app-account-domain-disconnected.png" alt="Disconnected: when, and until when nobody else can connect it, See Pro" width="420">

<img src="app-pro-light.png" alt="/pro: the table of the two plans, what is free for everyone, Get Pro with Yearly chosen, €60 a year and its line, Continue to payment and the note" width="560">
<img src="app-pro-dark.png" alt="The same, dark" width="560">
<img src="app-pro-375.png" alt="/pro on a phone" width="280">

- **`/pro`**: "Pro" and its lead; **the table of the two plans**, the shell's table of numbers with
  words in its cells (`NumbersTable` with `words`: `.days.words`, set left and from the top, the
  rows' names in `--ui-text-2` at a third of the width, no row quieter; on a phone the names at a
  quarter and the cells closer), a row only once what it names is built (Stats, and since item 21
  "Made with Scena" at the foot, "Always there" and "You choose"); what
  is free for everyone in the sentence's rule (`.about`). Under a hairline, "Get Pro" with **the
  choice** on its line, the theme's segmented control as links (Yearly at `/pro`, first; Monthly at
  `/pro?monthly`), named "How often you pay"; **the price**, a fact's number at the title's size
  (`.value`) with its line under it (`.about`, the two in `.price`); "Continue to payment", the page's
  one dark button (each the card's width on a phone); the note (`.note`). Stripe not reached: the
  drawn sentence as a problem under the lead.
- **The stats page's line on Free** gains "See Pro", a link to `/pro` in the accent at 500 after
  its sentence, as drawn, and underlined, as the app's other links in a line of text are (the sheet
  draws it without; the founder approved it so on 12 December 2026, "Approve", with the words the
  sheet does not draw, ADR 0021).

## The stats page

Sheets Y, Z, AA and AB, approved by the founder on 11 December 2026 ([ADR 0019](../adr/0019-stats-page.md)):
`/stats`, one of the app's pages in the shell's wide card, for whoever is signed in, their own
published page's views and clicks; anyone else is sent to sign in and back. The pieces are
`/admin`'s, which now live in the shell for both (`shell.module.css`, `CountRows`, `Fact`): the
segmented range, the two facts, the rows of a name, a neutral bar, a count and its share. The chart
is the one new piece.

<img src="app-stats-light.png" alt="The stats page on Free, a week, with the sheets' sample numbers" width="560">
<img src="app-stats-dark.png" alt="The same, dark" width="560">
<img src="app-stats-375.png" alt="The same on a phone, 375 px" width="300">
<img src="app-stats-pro.png" alt="The stats page on Pro, at 30 days, with its three lists" width="560">

- "Stats"; the page's address (a link to it in a new tab, with its icon) and "Published" in
  `--ui-text-3`, and on the same line the range: "7 days", "30 days", "90 days" as links, the current
  one `aria-current`; on Free the two longer ones quiet in `--ui-text-3` with a 12 px lock, no link
  ("30 days, with Pro" to a screen reader). The range goes under the address where the line has no
  room for both.
- Two facts side by side, at every width (on a phone too, as sheet Y draws them; `/admin`'s stand
  one above the other there): "Views" with "Today so far: 96", "Clicks" with "Click-through: 27%",
  the lines at 12 / 16 in `--ui-text-3`.
- **The chart**: views and clicks by day on one scale, the scale's lines in `--ui-line` and its
  numbers and the days under it at 11 px in `--ui-text-3`; clicks in `--ui-text`, views in
  `--ui-text-3` with a wash of it at 10% under them, both 2 px, never the accent; a dot on each day
  of a week (5 px, ringed in the panel's colour), none on a longer range; today's point hollow and
  its stretch dotted, since the day is not over; each line named at its end at 12 px 500 in
  `--ui-text-2`. Drawn at the card's 576 px, and at a phone's 303 px with fewer days named, the one
  that fits shown, so that its type is never scaled. Under the pointer, or with the arrow keys once it
  has the focus, a hairline in `--ui-control`, the day's two points larger, and a readout in a box
  of the panel with a `--ui-line` hairline, radius 8 and the pop shadow: the day in 11 px
  `--ui-text-3`, then each number at 600 with a short stroke of its line and its word.
- Under the chart, "Counts come from the page itself…" at 13 / 20 in `--ui-text-3`, and "Show the
  days as a table", a link on a line of its own in `--ui-accent-text` at 500 (underlined on hover,
  as the way back is), which shows the days as a table in the chart's place (its rows in hairlines,
  today's "Today, so far" in `--ui-text-2`) and reads "Show the chart".
- Each list a section under a hairline, its heading at 15 / 22 600 and its tally in `--ui-text-3`:
  Links ("342 clicks"), and on Pro where visitors came from ("5,680 views"), Screens and Countries.
  A name the app gives a row that is no one thing ("Other sites", "Direct or unknown", "A link no
  longer on the page") is in `--ui-text-2`; a link nobody followed has no bar and no share. On a
  phone a row's name and numbers share a line, its bar under them, as `/admin`'s.
- On Free, "With Pro: 30 and 90 days, …" in a box of `--ui-field`, radius 8, 12 px inside, a 14 px
  lock in `--ui-text-3`, "With Pro:" at 500 in `--ui-text`; no button until billing is built.
- "A day runs from midnight to midnight, UTC. …" closes the card, at 13 / 20 in `--ui-text-3`.
- **The SQL API not read**: "Today's counts could not be read just now. …" above the two numbers,
  the theme's warning line (`field-msg warn`, the triangle); "–" for what is not known.
- **No views yet**: under a hairline, "No views yet", its sentence in `--ui-text-2` and "Open your
  page" (outline, with the external-link icon). **Not published**: its sentence in `--ui-text-2`
  and "Open the studio" (primary).
- **The way to it** (sheet AB): "Stats" with the chart's icon in the studio's top bar, beside the
  account's address, its word where Sign out has its own and its icon alone where those give way,
  and in Preview; below 1024 px the bar has no room for it, and it is an item of More.

## What is said

- **News and problems** go in one block: `--ui-field` behind, a `--ui-line` border, radius 6,
  13 / 20 text in `--ui-text`, and an icon: the information circle in `--ui-accent-text` for
  news, the alert circle in `--ui-danger` for a problem. It sits in a live region that is in the
  page from the start (`Message`), and takes no room while it is empty. The block is the
  theme's (`.message`), one rule at both scales: the address picker over the studio uses it at
  12 / 16 for its note ([studio-ui.md](studio-ui.md)).
- **A problem with one field** is shown under that field in the studio's field-message style
  (`field-msg error`, the alert icon), and the field's border turns `--ui-danger`
  (`aria-invalid`). The live region still says the sentence, unseen, once; the field's
  `aria-describedby` points to it. Something left to choose (the report page's reason, /admin's
  take-down reason) is a warning, as sheets Q and R draw it: `field-msg warn`, the warning
  triangle, said the same way.

## Contrast

These pages add three pairs to the studio's table (in [studio-ui.md](studio-ui.md)):

| Pair | Light | Dark |
|---|---|---|
| accent-text on workspace (the way back) | 5.2 | 8.0 |
| accent-text on field (the news icon) | 5.3 | 6.6 |
| danger on field (the problem icon) | 5.2 | 5.7 |

Every other pair on them is one the studio already measures: text, text-2 and text-3 on the
panel, text on the field, danger on the panel (a field's problem, and its border as a control
boundary), on-ink on ink, the control border on the panel, and the focus ring on the panel and
the workspace. The legal pages and their links add none: the footer is text-3 on the workspace
(4.7, 5.9), "In short" text on the field, sign-in's two links accent-text on the panel.

## Decisions we are least sure of

1. **44 px controls on a phone.** The approved design has 40 px controls everywhere. A phone
   gets 44, the touch target the sign-in checks already held the email field to; the rest of
   the page is as drawn.
2. **One icon for all news.** The design draws an envelope beside "Check your email"; the news
   block uses the information circle for every piece of news, since the same block also says
   "You have signed out".
3. **The landing page's sentence and button at the theme's sizes** (item 26). Sheet AJ drew the
   hero's sentence at 17 / 26 and its button 44 px high on a wide screen, against its own decision
   that the headline's is the one new size: they are the page scale's 15 / 22 and 40 px (44 on a
   phone or a touch screen), as the founder was told, and approved as built on 18 December 2026
   among the page's undrawn cases. (The home placeholder's "Scena" twice, which was this entry,
   went with the placeholder.)
4. **/admin's facts.** The approved sheet drew their values at 20 px, which is no size of the
   type scale; they are at `--ui-xl` (24 / 30). It coloured a target's words green or amber; the
   target is the theme's field message, with the check or the warning triangle as well as the
   colour, as everything here says what it means with an icon too. Their names and targets are
   at the page scale's 13 px where the sheet drew 12.
5. **Sign-in's two links are underlined.** Sheet W draws "Terms" and "Privacy" in the agreement in
   the accent alone. Beside the line's own text-3 the accent is 1.1 to 1 (light) and 1.3 to 1 (dark),
   too near to tell a link by its colour, so they are underlined, as the footer's are; a legal
   page's address to write to too. The founder approved them so on 8 December 2026 ("Approve").
6. **"Sign out" on the account page at 375 px.** Sheet U's phone frame draws "Signed in as …" alone;
   the frame also ends before the deletion's section and the footer, and a phone needs a way out, so
   "Sign out" stays, at the page's 44 px, under the sentence where they do not fit on one line.
