# 0029. The browser checks run side by side, wait for nothing they need not, and give one answer whatever the machine is doing

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 22 December 2026
- **Deciders:** the founder's coordinator, who briefed the item (the two CI jobs keep their names and
  get no third; no check weakened, removed or passed by asking less of it; nothing installed on the
  runner that needs a licence accepted) and reviews it. Claude as the implementer, who decided the
  rest. Nothing here is seen by a visitor or by a person using the app, so nothing was put to Vittoria
  (founder).
- **Scope:** [issue 122](https://github.com/ChronosSF/scena/issues/122): how `pnpm verify:web`,
  `verify:studio`, `verify:runtime` and `verify:edge` run, in CI and by hand; the two frame-time
  checks; the six layout-shift checks Linux skipped; the pointer headless Chrome reports. Not part of
  it: anything the app does, and the performance budget (`pnpm budget`).

## Context

CI's browser job took 39 minutes, 30 of them `pnpm verify:web`: one browser going through sixteen
groups of checks in a row, on one server and one database. The runner's own log of 22 December 2026
and a run on the development machine agree to the second (1,774 s and 1,762 s), since hardly any of it
is work:

| `pnpm verify:web`, on the development machine | Of 1,762 s |
|---|---|
| Waiting for the edge Worker to read a pointer again, up to a minute each time | about 345 s |
| Waiting for Chrome to answer the pointer's move in a tab behind another, five seconds each time | about 190 s |
| The rest: real input, saves two seconds after the last key, sign-in emails five seconds apart, time given to what should not come | about 1,230 s |

All that kept under half a processor busy. Two checks of `verify:runtime` timed frames by the clock,
and failed on a warm or busy machine with nothing in the runtime changed. Six checks of a layout
shift, in three scripts, printed SKIP on Linux, CI included, for want of Verdana and Arial.

## Decision 1: a script's groups run side by side, each a process with everything of its own

`tools/side-by-side.ts`, for every verify script with more than one group. A script calls
`sideBySide` with its groups' names before it starts anything; in the first process that starts the
script again once for each, and never returns; in a group's process it says which group it is.

- **A process, not a tab or a lane in one process.** A group has a Chrome, a web server, a database,
  an edge Worker with its KV and R2, and stand-ins of its own, and module state no other group can
  reach. What they share is the local Supabase stack: Auth, where each signs in accounts no other has
  (`runMark`), and the mail catcher.
- **A database of its own for each group of `verify:web`**, made and removed by the database tests' own
  helper (`packages/db/test/database.ts`), so that no group's nightly job, funnel or count meets
  another's rows. The two groups that read Supabase Auth's own tables, `sign-in` and `account`, run on
  the stack's database, where those are. So a run also leaves nothing of the app's behind but theirs.
- **Its lines come as they are written**, with the group's name after the first word
  (`PASS  [pipeline] …`), not kept to the group's end: a run that is cut off has said where it was. The
  end says how many passed, failed and were skipped, how long each group took, and every failure again.
- **A group that throws, or is stopped, is a failure of its own**, and what it started goes with it:
  Chrome, which a check that threw used to leave running, included.
- **Some of the groups by name**: `pnpm verify:web pipeline domains`.
- **How many at once**: two more than the machine has processors, ten at most (`AT_ONCE`), the longest
  first. On four processors `verify:web` took 251 s six at once, 203 s eight at once and 181 s ten at
  once. Six keep half of the four busy, and the checks are meant to be steady before they are quick.
  On Windows a third as many as it has processors, and a person can set the number for one run ("What a
  Windows machine showed", below).
- **A group may run alone**, after the rest: `twins`, the one check whose answer was found to turn on the
  machine being quiet (Open, below), with its assertions as they were.
- **What looked across the groups still does.** The three checks of the web server's log (why a payment
  failed, Stripe's events, domains, and no key in any) read every group's server's log together, after
  all have ended. Two checks turned out to lean on a group before them, and now bring what they need:
  `/admin`'s speed table for the accessibility checks, and five other people's live pages for the
  nightly job that takes one page down, where it now also holds that it took that one alone.

Not chosen: a matrix or more jobs in CI, since master's rules name the two jobs; several browsers in
one process, which share its one thread, its module state and the one `fetch` the local Worker's
guard replaces; Vitest for the browser checks, a rewrite of all of them.

## Decision 2: the checks do not wait out the Worker's minute twice

The edge Worker keeps a pointer for 60 seconds ([ADR 0013](0013-edge-worker.md), Decision 3), and ships
so. `SHORTER_POINTER_MS`, a variable no deployed configuration has, makes it less, never more: anything
that is not a number between nothing and the minute is the minute (`apps/edge/test/worker.test.ts`). The
Worker of `verify:web` keeps a pointer for two seconds, and its watches give up half a minute after
that. **That it is a minute as shipped, to the moment, stays `verify:edge`'s**, which waits it out in real
time on the Worker as it ships, while its checks in Chrome go on.

**A press in a tab behind another is not waited for.** Chrome answers a pointer's move with the next frame
it draws, and draws none for a tab that is hidden: it then answered after exactly 5,000 ms, at every
press. The press itself is taken at once, and takes the move with it, in order; `click`
(`tools/cdp.ts`) now waits a tenth of a second for the move, a few frames, and presses. The page gets the
same events in the same order.

The other sleeps are as they were. In the web checks nearly all give something that should not come the time
to, and say so; the studio's are pauses after a press, and were left.

## Decision 3: the boil's checks ask what the runtime decides, and what a seed change costs, apart

The page's runtime times five frames and stops the boil when they average over 40 ms (plan §8.2). The two
checks read that average, so they measured how long this machine kept a page waiting.

- **What the gate decides** is checked with frames whose length the check says: the page's
  `performance.now` moves on by 39 ms a frame, whatever the machine takes. At 39 ms, just under the
  limit, a capable device boils with two octaves and three seeds, and one with 4 cores and 4 GB in lite
  mode. The check of the other side is as it was: frames really kept busy for 55 ms leave the scene
  still. The other checks of the boil control have frames of 16.7 ms the same way, and wait for the state
  they are about to assert where they slept.
- **What a seed change costs** is the processor time that the page's processes and the one that draws for
  them used for 60 of them (`SystemInfo.getProcessInfo`, on every thread), the filter's drawing included.
  Time spent waiting for a processor is not in it. **The limit is 37.5 ms**: the plan's "CPU busy < 25
  percent while boiling" (§8.1) of the 150 ms between two changes. It is a number the plan had and nothing
  held, it is under the gate's 40, and it is asked of more: all the work of a change end to end, where a
  frame's interval passes 40 ms only when one stage of its drawing does. The plan's is for a cheap phone,
  and this machine is no phone: it holds that the boil has not become many times dearer, as the old one did,
  and says nothing of how a phone takes it.

Measured on the development machine: 5 to 7 ms a change alone, 7 to 8.2 in six full runs beside the
other groups, and up to 8.5 with every processor taken; with sixteen octaves of noise in place of two,
10 to 11. With Chrome's processes stopped for 70 ms in every 85, as on a machine that has no time for
them, the old lite check failed in two runs of three and the new ones passed in all, at 7 to 8 ms. With
the runtime's limit set to 30 ms, both fail.

Not chosen: a higher limit, or trying again until it passes, which hide a slow page too; moving the checks to
the Lighthouse run, whose timings are simulated from a load and say nothing of a boil.

## Decision 4: on Linux, stand-ins for Arial and Verdana, with the numbers that ship

A fallback face is a system face with a size and line metrics of ours
([ADR 0012](0012-self-hosted-typefaces.md), Decision 3). Linux ships neither Arial nor Verdana, and
Microsoft's own package of them asks for a licence to be accepted, so the checks hold the page's text in
a face that is there, with only the system face's name changed (`STAND_INS`, `tools/typeface-checks.ts`):

| For | Stands in | How near |
|---|---|---|
| Arial | Liberation Sans, which Chrome's own package for Linux needs | drawn to Arial's widths, letter for letter: `pnpm typefaces`' method gives the table's own numbers over it, to the hundredth, for each of the three faces over Arial |
| Verdana | DejaVu Sans, on the runner's image and most desktops | 0.4% narrower: a size of 98.68 where the table has 98.29 for Shantell Sans, 94.2 where it has 93.83 for Inter |

Each of the six checks now runs in CI, and asks one thing more: that the fallback face sets the sample its size
was made from as wide as the face itself, letter by letter, within half a percent; a size 1% off in the
table fails it. On CI a machine with neither face is a failure, not a skip.

- **What they prove**: the text shows in the fallback face while its own is on its way, and then in its
  own; the numbers that ship make a face of Arial's or Verdana's widths as wide as ours; and the page
  then moves less than 0.05. For Arial that is as good as Arial.
- **What they do not**: that Verdana itself, letter by letter, breaks a line where DejaVu Sans does, nor
  what Windows' or a Mac's own drawing of either does. Run on Windows, the checks hold the real ones,
  as before. Trebuchet MS (Kalam) and Times New Roman (Instrument Serif) were not checked in a browser
  before and are not now.

## Decision 5: headless Chrome has a mouse

Headless Chrome on Linux reports no pointer at all (`pointer: none`), so no rule under
`(pointer: fine)` applied on the runner, and a check of what one does had to allow both answers. The
protocol cannot emulate it (`Emulation.setEmulatedMedia` takes `pointer` and changes nothing).
Chrome's own switch for its engine's settings can: `launch` starts it with a fine pointer that hovers, as
a desktop has, and emulated touch is a coarse one all the same. The account page's sizes are now held to
a desktop's alone.

## What it comes to

In seconds. The runner's are its last run before this change, of 22 December 2026 (the studio's step
had fifteen checks fewer then); the development machine's before is of the commit this is built on, and its
after is given twice, the second time held to four of its processors, two cores and their siblings, as a
runner has them:

| Step | The runner, before | Development machine, before | After, twelve processors | After, four |
|---|---|---|---|---|
| Checkout, install, the local stack | 61 | | | |
| Build, parity, Chrome's version | 15 | 5 | 4 | 6 |
| `verify:runtime` | 74 | 66 | 25 | 26 |
| `verify:studio` | 210 | 239 | 112 | 113 |
| `verify:web` | 1,774 | 1,762 | 157 | 254 |
| `verify:edge` | 64 | 63 | 63 | 63 |
| `pnpm budget`, not touched | 139 | | 134 | |
| The job | 2,342 (39 minutes) | | | |

Put together, 61, 15, 139 and the last column's 456 are about 670 seconds: **eleven to twelve minutes**, with
some for a runner's first, slow start of Chrome. It rests on the runner being as quick as four processors here,
which its log bears out where work decides (axe over five palettes: 7.3 s here, 7.7 there) and where waiting
does (the table). **The runner's own number is the one to read**, in the first run of the pull request.

The same checks, by name: every label was compared with those of the run before. Two of the runtime's say
more than they did (Decision 3), three of the web's and the three that were skipped hold the fallback face too
(Decision 4), and seven say "the time the isolate keeps a pointer" for "the isolate's minute".

## What a Windows machine showed

Added on 1 January 2027. The checks had run side by side on Linux alone. On a Windows 11 laptop (six
cores, twelve processors, 32 GB, some 11 GB of it free beside Docker Desktop and a browser), `verify:web` at
ten at once lost seven of its nineteen groups and a check. Whole runs, with what the machine had left read
every two seconds:

| At once | Whole | Seconds | Processors busy | Of the time, all of them | Memory left, at the least |
|---|---|---|---|---|---|
| 10 | none of two, 3 or 4 groups lost | | 76 to 77% | 41 to 47% | 0.5 GB |
| 8 | none of two, 3 groups lost, or 1 check | 303 | 67 to 74% | 17 to 28% | 0.5 GB |
| 6 | one of four, 3 groups lost, or 1 check | 338 to 346 | 60 to 63% | 9 to 11% | 2.1 GB |
| 4 | both of two | 468, 469 | 45% | 1% | 4.2 GB |

- **Processors run short first, and memory with them at eight and ten.** Nothing else did: Postgres had 71 of its
  hundred connections in use at the most, the disk was idle four fifths of the time. A group here
  keeps one and a quarter processors busy, not a third of one: at six at once, of 7.3 busy, Chrome had
  2.9 and node and workerd 1.1; the antivirus had 0.7, Docker's virtual machine 0.7 and Windows itself 0.4.
- **So on Windows a third as many groups run as there are processors**, ten at most as elsewhere (`AT_ONCE`):
  the half left free that Decision 1 asks for. On Linux, CI included, nothing changes.
  `SCENA_CHECKS_AT_ONCE` sets another number for one run, for a machine the rule does not fit.
- **The same for `pnpm test`** (`vitest.config.ts`). Two tests ran out of their five seconds, and others
  did in later runs with the database. They were waiting for a processor: alone they took 0.7 and 1.4 s, among
  eleven files at once 2.5 to 5.5, among four under 2. The whole run takes as long at four as at eleven. No test was
  given more time.
- **Three checks raced the clock**, two of them against a page that goes by its frames, of which a busy Chrome
  was seen to draw none for 1.7 s. They were mended, since fewer groups only made them rarer, by waiting for
  the thing itself and not by a longer time:
  - A choice from the studio's More menu was pressed 250 ms after More, where its item was before the
    menu was in place. Every group lost before this was mended was lost so, at ten, eight and six alike. All
    such choices now wait for the item to stand still (`chooseFromMore`, `tools/checks.ts`), as the pipeline's
    did. At ten it was not enough: in three groups the menu had not come in five seconds.
  - Where the studio's parts are was taken as settled after two equal readings, both from before the
    page had drawn its new width. Two frames are now waited for first (`drawn`), as the accessibility checks did.
  - Sign-in's check of an email refused for coming within five seconds of another had four steps between the
    two, which took 2.3 s at six and at eight at once, and once more than five at ten. The first now goes right
    before the second.
- **One check could fail on any machine**, and did once here with three groups at work: `verify:runtime` read the
  steaming mug's state and its animation's in two calls, and the page paused between them. It reads both in one.

A check that reads what a frame has yet to bring can still fail on a machine busier than these runs left it
(at six, an easing read before it had begun): fewer at once is the answer to that, not a longer wait.

## Costs and risks

- **The groups share the stack's Postgres and its hundred connections.** Twelve at once were seen to use
  81; ten is what `AT_ONCE` allows.
- **A group that needs what another left** fails when it runs alone, as `/admin`'s speed table did, or passes
  having seen less, as the nightly job did with one page in place of six: found by reading the two runs' logs
  beside each other, which is worth doing whenever a group is moved.
- **The faster the checks, the sooner they meet the app's own limits**: ten publishes in ten minutes stopped
  the domains' checks once they no longer waited, and they now give the turns back, as the pipeline's did.
- **The longest group decides the time**, 135 s today. The next items' checks go into a group of their own, or
  into a short one.
- **DejaVu Sans is the runner's image's to keep.** Without it the shift checks fail there and say why.

## Open

- **Two tabs opened at once can be counted as two visitors**, found here and not mended: not this item's. The
  app makes a browser's id under a lock, so that the second tab finds the first's
  ([ADR 0010](0010-try-before-sign-up.md)); but `localStorage` reaches another tab's process by a way of its
  own, which the lock does not wait for. On a quiet machine 40 pairs of tabs were 40 visitors; on four
  processors kept busy, 24 pairs were 33. The ids agree a moment later, so the check, which reads them
  then, saw it once in 24. It runs alone until the app is mended (`twinChecks`, `tools/try-checks.ts`).
- **The scene picker walked by the keyboard in headless Chrome** goes round inside a card's page once it has
  been through it, the studio's document saying the focus is nowhere. The check passes, by way of some
  thirty reads of a second each. Whether a person's Chrome does it was not looked at.
