# 0020. Speed for visitors: a published page's two times, in a dataset of their own, by the week on /admin

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare.
- **Date:** 11 December 2026
- **Deciders:** Vittoria (founder), who approved sheet AC and its Privacy wording on 11 December 2026
  ("Approve", to "Approve item 19b's design (sheet AC) and its Privacy wording?"), and what the
  section shows that the sheet did not draw, the same day ("Approve", to "Approve what item 19b shows
  that sheet AC did not draw?"; the other answer offered was "Change something"; What the sheet does
  not draw, below); with Claude as the implementer
- **Scope:** [issue 35](https://github.com/ChronosSF/scena/issues/35), plan §9.2 (Gate 1: "p75 LCP
  < 2.5 s and p75 INP < 200 ms from a tiny RUM beacon on real pages") and §6.4: the two times in the
  page's runtime, their beacon, the Worker's rules for it and its data point, the weekly percentiles
  on `/admin`, the Privacy page's four lines, and the checks, all local. Not part of it: telling
  phones from larger screens, or pages from one another, in these numbers; anything on the stats
  page; a rollup of the times into the database; a limit on how often beacons are taken; the
  accuracy check by hand (issue 34).

## Context

Gate 1 wants the field's p75 LCP and INP: how long real visitors waited for a published page to
draw its largest part, and for it to answer a tap or a key. Since item 15 a published page sends a
view and its clicks to its own origin (`@scena/scene/beacon`, [ADR 0013](0013-edge-worker.md),
Decision 13), and since item 16 the Worker writes each to Analytics Engine, the dataset
`scena_beacons` (Decision 14), which the nightly rollup ([ADR 0018](0018-nightly-rollup.md)) and
the stats page ([ADR 0019](0019-stats-page.md)) read. The founder approved sheet AC: a fourth
section on `/admin`, "Speed for visitors", and what a page sends for it: once, as it is left, the
page it is, its largest part's time to draw and its slowest response, and nothing else.

## Decision 1: the times are a dataset of their own, `scena_speed`

The Worker writes a load's times with a second Analytics Engine binding, `SPEED`, to the dataset
`scena_speed` (`SPEED_DATASET`, `@scena/edge/contract`; `wrangler.jsonc`), never to `scena_beacons`.

- **Why.** Every reader of `scena_beacons` holds each row to a view or a click and throws for
  anything else, so that nothing is kept of an answer the Worker did not write: the rollup's
  `groupOf` and `totalOf` (the day is then not counted) and the stats page's `dayRow` (the page then
  says it could not be read). A third kind of point there breaks both unless each of their queries
  names its kinds, which would change the rollup's two queries and the stats page's days query, all
  held to the letter by their tests, for the sake of points none of them wants. A dataset of its own
  leaves every one of those queries as it was, to the letter, and keeps the rule that a reader meets
  only what it can read. It also keeps the times out of the counts' sampling: Analytics Engine
  samples a dataset's points by index when many come for one at once, and a second point for every
  load under the page's index would have made a busy page's views sampled sooner.
- **What it costs.** A second binding (one line of `wrangler.jsonc`); nothing to make, as a
  dataset is made by its first point (What waits for the Cloudflare account); and the same price a
  point as in `scena_beacons`, which it would have been there too.
- **Proved** by `apps/web/test/speed.test.ts` ("the times kept apart from the counts"): a day's rows
  of the rollup and the stats page's days and lists are the same with a load's times of the same
  pages and days written to their own dataset; and with them in the beacons' dataset the rollup
  finds "a group the Worker does not write" and counts nothing of the day. In `pnpm verify:web` the
  counted visit's own times are in the stand-in's dataset of times while item 17's day is counted and
  item 18's stats page is read, whose checks are unchanged. `apps/edge/test/worker.test.ts` holds the
  Worker to `SPEED` for the times and `BEACONS` for nothing else, and `wrangler.jsonc` to the two
  names.

## Decision 2: the beacon

`POST /_/t` (`TIMES_PATH`), on the page's own origin, `{"p":"<page id>","l":<LCP>,"i":<INP>}`
(`Times`), a string of JSON sent as plain text with `navigator.sendBeacon`, as the view and the
click are; `i` left out for a load with no tap or key. The page's id is its own (`RenderOptions.ids`),
and nothing else is in it: no revision, no referrer, no size of screen.

- **Who sends it.** The view's gate (Decision 13 of ADR 0013): a published page alone, never a demo,
  an export, the studio's Preview or a page opened from a file, and only where `sendBeacon` is, with
  `PerformanceObserver` too. A page that loaded hidden (a tab opened behind another, a page
  prerendered) sends none: its times would be of nobody's wait.
- **LCP.** The last `largest-contentful-paint` entry's `startTime` before the page is first hidden
  (the observer is let go then); the browser itself gives none after the first tap or key. A browser
  that measures no LCP gives none, and then nothing is sent: no LCP, no beacon. Which browsers
  those are was not checked here against their notes; Chrome's is the only one these checks drive.
- **INP.** The longest `event` entry with an `interactionId` (each interaction's longest event is its
  duration, so the longest of them all is the slowest interaction), and the `first-input` entry,
  which a browser gives however quick it was; the others it gives from `durationThreshold` on, here
  16 ms, the least it may ask. That is INP itself for a load of under fifty interactions. Past fifty,
  INP leaves out one in fifty of the slowest and this does not: it is the slowest, above INP by that
  much, and on the side of slower. Keeping the slowest few to leave one in fifty out would cost bytes
  for loads a link-in-bio page rarely has. A tap the browser timed at 0 (answered within 4 ms; it
  rounds to 8) is no INP.
- **When.** Once, at the page's first `visibilitychange` to hidden, which comes as a tab is put
  behind another, the screen is locked, the app is left, a link is followed in the same tab, or the
  tab is closed; the observer is then let go, so a later hiding finds no LCP left and sends nothing.
  `pagehide` adds nothing: a page is hidden before it goes, in the HTML standard's steps for
  unloading a document (seen in Chrome: a link followed sends the times), and a page that sent
  already sends nothing more; listening for it too would cost bytes for no load. A browser that
  did not hide a page as it went would lose that load's times; none was found here. **A page Back restores from the browser's cache runs no script**: its times
  were sent as it was left, and the restore sends none, though a visitor sees it again, at once; the
  numbers leave such returns out, which makes them, if anything, slower than what visitors see. A
  page Back loads again is a load like any other. No work is done on a frame: the browser hands the
  entries over when it has them.
- **Whole milliseconds**, rounded.

## Decision 3: the Worker's rules for it

`beaconOf` stays the one place a request becomes a beacon: the same bot rule (`isBot`), the same
body read no further than `BEACON_BYTES` (512; the longest times are 64), the same answer (204, no
body, `no-store`) whatever was sent, the same write that is not waited for. Then:

- **The page's id** by the database's UUID rule (`isId`). **A time** is whole milliseconds, above
  nothing and under `TIME_MAX`, a minute (`isTime`, the contract's): a page that took longer to draw,
  or a tap that took longer to answer, is not a wait anyone sat through but a machine asleep or a tab
  left loading, and a made-up time cannot be larger. **The INP** is that, or not in the body at all.
  Anything else drops the beacon whole, its LCP with it.
- **The data point**: `{ indexes: [page], doubles: [lcp, inp] }`, the doubles in the order of
  `DOUBLES` (`@scena/edge/contract`; `doubleColumn` names their columns), **0 for no INP**: written so
  rather than left out, since what a double not written reads back as is not said. No blob. **The
  country is not read** for it, nor anything else of `request.cf` or the request: not the referrer,
  the user agent, the address or the device. The line the Worker logs is that point.
- **What is not bounded.** Anyone can post this beacon for any page's id with any times within the
  bounds; a week's p75 moves little for a few made-up points and as far as their number allows for
  many. The bounds hold each value; a limit on how often beacons are taken is a rule on the zone
  ([ADR 0013](0013-edge-worker.md), What the founder has to provide, 9), not built; and the
  section reads every page's times together, so made-up ids count (a query naming only the pages
  that exist would need them all in it, and a percentile cannot be added up across queries).

## Decision 4: the queries, as sent

Two a visit to `/admin`, built from the contract (the dataset by `SPEED_DATASET`, each column by
`doubleColumn`, never a column's place by hand), the span written by the app (`span`, the days held
to `YYYY-MM-DD` and the calendar), for the eight weeks of Decision 5, here at Friday 11 December 2026:

```sql
SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads,
       quantileExactWeighted(0.75)(double1, _sample_interval) AS lcp
FROM scena_speed
WHERE timestamp >= toDateTime('2026-10-19 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-14 00:00:00', 'Etc/UTC')
GROUP BY week FORMAT JSON

SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double2, _sample_interval) AS inp
FROM scena_speed
WHERE <the same> AND double2 > 0
GROUP BY week FORMAT JSON
```

(each sent on one line). A week's loads are the sum of the sample intervals, never `count()`; each
percentile weights each point by its sample interval, as Analytics Engine keeps one point for many;
the INP is over the loads that had a tap or a key alone.

- **What was read, and when.** Cloudflare's SQL reference for Analytics Engine, on 11 December 2026,
  through its pages alone: "Date and time functions" (`toStartOfWeek(<datetime>)`, rounding down to
  the start of the week, Monday first, with the example of Wednesday 29 October 2025 giving Monday 27
  October, written `2025-10-27 00:00:00`; `toStartOfInterval` lists no WEEK), "Aggregate functions"
  (`quantileExactWeighted(q)(column, weight)`, its own example `quantileExactWeighted(0.5)(double1,
  _sample_interval)`, and `quantileWeighted`, the older spelling), and "Statements" (the default time
  zone `Etc/UTC`; `GROUP BY` an alias or an expression; `WHERE double1 > 4`). Nothing says how a
  week's start is written in a JSON answer, nor what a double not written reads back as.
- **Why `toStartOfWeek`, and not one query a week.** Its page says it is Monday first, and with no
  time zone of its own it works in the default one, `Etc/UTC`, as Analytics Engine stamps its points:
  so it is the app's week, Monday to Sunday in UTC, in two queries where one a week would be sixteen.
  The span around it is the app's own Mondays. **And it is held to that**: each week an answer gives
  must be one of the eight Mondays asked for, written as the reference's example writes the time
  (`2026-11-30 00:00:00`) or as the day alone; a Sunday, or any other, is an answer that could not be
  read, so that a SQL API whose weeks began elsewhere would show "could not be read", never weeks one
  day off.
- **The answers held to what the Worker writes** (`speedOf`, `stats/speed.ts`): a week asked for,
  once; a count a whole number above nothing, as a number or its digits; a percentile a time the
  Worker keeps (`isTime`), as a number or its digits. Anything else throws, and the section says the
  numbers could not be read; the reason goes to the server's log, "admin: the speed for visitors
  could not be read: …", naming nothing else. An INP for a week with no load (a point written between
  the two queries) is not shown.
- **The stand-in** (`tools/outside.ts`) was taught exactly these: `toStartOfWeek(timestamp)`, the
  Monday of the point's week in UTC, written `YYYY-MM-DD 00:00:00`; `quantileExactWeighted(q)(doubleN,
  _sample_interval)`, as ClickHouse, under Analytics Engine, works it out (the values in order, the
  first at which the weights so far reach q of their whole, rounded up), answered as a number;
  `double1` to `double20`, compared by `>` with a number, a double the point does not have refused;
  the names `week`, `loads`, `lcp` and `inp`; and the second dataset by its name. It refuses a
  quantile not weighted, or weighted by anything else, any other quantile, `toStartOfWeek` with a
  mode, `toMonday`, a double compared otherwise, and the times asked of `scena_beacons`.

## Decision 5: which weeks

The eight latest in UTC, Monday to Sunday, the oldest first, this week last ("This week, so far",
quieter, as the stats page writes today), by the server's clock (`weeksAt`); the facts are the last
full week's, named beside the heading ("Week of 30 November"). A week changes at Monday's midnight
UTC, wherever the server is. Eight weeks are under Analytics Engine's three months.

## Decision 6: the mark never disagrees with the number

A target is met when the number **as shown** is under it: the LCP's tenths of a second, and the
INP's tens of milliseconds, each rounded half up from whole milliseconds, against Gate 1's own
(`GATE.lcpMs` 2,500, `GATE.inpMs` 200, beside Activation's two in `activation/funnel.ts`). So a raw
2,460 ms, shown "2.5 s", is not under "2.5 s" and has the triangle; 2,449 ms is "2.4 s" and has the
tick; 195 ms is "200 ms" and missed; 194 ms is "190 ms" and met. Rounding is by whole numbers
(`Math.round(ms / 100)`), never `toFixed`, whose halves fall either way. The test holds the mark to
the number at every millisecond to five seconds.

The mark is Activation's own (`Target` in `app/admin/page.tsx`): a target met has its words in the
secondary text colour with only the tick green, one missed its words and its triangle in the warning
colour, and one with nothing to go by its words quietly, with no mark. The sheet drew a met target's
words green too; the founder approved the difference on 11 December 2026 ("Approve"; below).

## Decision 7: `/admin` asks afresh

`/admin` asks the SQL API at each visit, through `counting()`, and does not keep its answers
(`remembering`, which the stats page uses, is not). The admin alone opens it, a few times a day:
two read queries a visit are nothing beside the million a month Workers Paid includes; the section
promises nothing about being minutes behind, and "This week, so far" then is; and a kept answer
would show a fault mended, or a state changed, only five minutes later. (The checks also see each
state at once, which a kept answer would not let them.)

## Decision 8: the runtime's size

4,561 B minified, from 4,037 B: the block costs 524 B, within the 5,120 B budget, 559 B to spare.
Given up to keep it small: no count of interactions (past fifty, the slowest, not INP; Decision 2);
no `pagehide`; no LCP for a page restored from the browser's cache (web-vitals' soft restores); no
attribution (which element was largest, which event was slow); no `activationStart` for a
prerendered page, which sends nothing instead; one observer for the three entry types, and the
observer let go to send once, rather than a flag. `pnpm budget` holds as it did, the README's sizes
written from the run (`pnpm budget --write`), each page 0.5 KB larger by the runtime; its timings
are still those of 10 December 2026, the runs since having been made while other projects' jobs held
the machine (Lighthouse's CPU benchmark 1,009 and 1,736 against 2,536), and an A/B under one load
showing the two runtimes alike within its noise.

## What the sheet does not draw

Everything the sheet draws is in `stats/speed.ts` to the letter (`SPEED`; `test/speed.test.ts`).
These it does not; the founder approved the first three on 11 December 2026 ("Approve", to "Approve
what item 19b shows that sheet AC did not draw?"; the other answer offered was "Change something"),
shown them as they are here in the message before the question:

| Where | Words | Made from |
|---|---|---|
| A met target | its words in the secondary text colour, only the tick green (the sheet drew the words green too) | Activation's facts (`Target`), as they are (Decision 6) |
| An INP of a second or more | "1,250 ms" | the sheet's milliseconds to the nearest ten, with the thousands as the app writes a count |
| The section to a screen reader | its heading, "Speed for visitors", level 2; the table named by its column headers ("Week of", "Loads", "LCP", "INP") and its rows by their weeks ("30 Nov", …, "This week, so far"); no caption | the stats page's table, which has none |
| A tick or the triangle, to a screen reader | nothing: the icons are hidden, and the target's words are said; met or not is said by the colour and the icon alone | Activation's facts, as they are. Told to the founder with the question, not asked; logged as an issue of its own, not this item's |
| The server's log, when not read | "admin: the speed for visitors could not be read: <the reason>" | `/admin`'s other sections' lines. Not shown to the founder: no visitor or owner reads it |

## What the Privacy page says

Four lines, approved by the founder with the sheet on 11 December 2026 ("Approve"), the page's date
staying that day ([ADR 0017](0017-legal-and-privacy.md), Decision 5's table, where each is held
to the code): what a page now notes ("It also times how long it took to appear and how long it took
to respond to you, and sends us those two times with nothing else about you; only we see them."),
Cloudflare's line ("… keeps their counts and times."), how long ("A published page's counts and
times: three months; the counts' totals for each day, …") and the legitimate interest ("… the
counts and times above …").

## What waits for the Cloudflare account

1. **Nothing to make**: `scena_speed` is made by the Worker's first point, as `scena_beacons` was;
   the token of [ADR 0013](0013-edge-worker.md)'s list (6) may need nothing more for a second
   binding, which was not tried.
2. **Check the weeks.** After the first deploy, open a published page in a browser, tap a drawing,
   switch to another tab; then ask the SQL API, with the reading token
   (`SCENA_ANALYTICS_API_TOKEN`): `SELECT timestamp, index1, double1, double2, _sample_interval FROM
   scena_speed WHERE timestamp > NOW() - INTERVAL '1' HOUR FORMAT JSON` shows the point; and
   `SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads FROM scena_speed GROUP BY
   week FORMAT JSON` shows how a week is written: `YYYY-MM-DD 00:00:00` or the day alone, both
   taken, and a Monday. If it is a Sunday, `/admin` says the numbers could not be read; the queries
   then move to one a week by the app's own Mondays.
3. **Whether a percentile comes back as a number or its digits** (either is taken).

## Costs and risks

- **Made-up times** (Decision 3): bounded each, not in number.
- **Two read queries a visit to `/admin`**; one more data point a load (Workers Paid includes 10
  million a month, then $0.25 a million, and the counts use those already: at the plan's 30 million
  loads a month, about $7.50 more).
- **Every page and every screen together**: a slow phone's loads and a laptop's are one number, by
  the founder's choice (the sheet: telling them apart would mean sending the screen's size).
- **The numbers lean slow**: past fifty interactions the slowest is sent, not INP; returns from the
  browser's cache are left out; a load hidden before it drew its largest part sends nothing. And a
  load whose every tap was answered within 4 ms counts as one with no INP.
- **Browsers that cannot measure send nothing**, or no INP; the closing note says so. Which ones,
  and from which versions, was not checked against their notes.
- **The week's start is the reference's word** (Decision 4), held to a Monday asked for.
- **What a page sends as it is left** is seen arriving at a local server (`pnpm verify:runtime`), and
  through the Worker only once the page is hidden first (`pnpm verify:edge`). One run of the Worker's
  check that let the page be left instead logged no point; the cause is the harness, not the page or
  the Worker. A probe (`tools/out/item-19b-evidence/unload-agent.log`, 12 December 2026) served the
  published page from a server of its own that keeps each beacon's `user-agent`, opened it in
  headless Chrome with a visitor's agent put in place by DevTools (`Emulation.setUserAgentOverride`,
  as the check does), tapped a drawing and followed a link: the view and the click carried the agent
  put in place, and the times, sent as the page went, carried headless Chrome's own,
  `HeadlessChrome/158`, which the Worker drops as a bot's, rightly. Hidden before it was left, the
  same page's times carried the agent put in place. DevTools' agent is the page's, and a beacon sent
  as the page goes outlives it; a real browser has one agent for everything it sends. Covering the
  leaving case in `pnpm verify:edge` would need an agent for the whole browser (a flag at launch),
  which the same run's headless check must not have; it is left as it is.

## Checks

`pnpm test`: `apps/edge/test/worker.test.ts` (a load's times on either host, the point to the letter,
no country and nothing of `cf` read, nothing of the request in the point or the line, the other keys
of the body left out; the bounds, each way, and a view's or a click's body at the times' path and the
times' at theirs; bots; the write not waited for, failing or missing, and never to `BEACONS`; the two
datasets in `wrangler.jsonc`); `packages/renderer/test/render.test.ts` (the runtime in step with its
source, under its budget, and holding the times' path and entry types); `apps/web/test/speed.test.ts`
(the words; the weeks; the queries to the letter, no `count(`, every quantile weighted, no column by
place; the stand-in's meaning of each new word, and its refusals; the answers held to their shapes;
the formats; the marks at their edges and at every millisecond to five seconds; nothing measured,
nothing to go by; the rollup and the stats page as they were with times beside them);
`apps/web/test/legal.test.ts` (the four lines). `pnpm verify:runtime`: a published page sends its
times once, at its first hiding, with its own LCP and no INP before any tap; hidden and shown again,
and left, nothing more; left by a link after slow taps, an INP of 80 ms or more; left by a key;
loaded hidden, none; and nothing from the demo pages, a demo render with ids, the studio's Preview, a
render without ids, a file, or a browser with no `sendBeacon`. `pnpm verify:edge`: the times as curl
sends them, from Milan, one point with no country; what is not times, and curl's and no agent's,
nothing; from Chrome with a visitor's agent, once, under both policies; headless Chrome's, nothing.
`pnpm verify:web` (`tools/speed-checks.ts`, `tools/takedown-checks.ts`, `tools/a11y-web-checks.ts`):
the counted visit's times written once and given to the stand-in, the day counted and the stats page
read with them there; `/admin`'s section not read, with nothing measured, with the visit's times
alone, with the sheet's numbers, a target missed, a week with no tap or key, at 375 px and in dark;
axe on `/admin` at 1440 and 375 px, light and dark; the section to the keyboard and a screen reader.
`pnpm shots`: `docs/design/app-admin-speed-light.png`, `-dark.png`, `-375.png`.

## Not built

Telling phones, pages or countries apart in these numbers; the stats page's own speed; a rollup of
the times into the database (they go with Analytics Engine's three months); a limit on how often
beacons are taken; CLS, TTFB or any other measure; web-vitals' library (no dependency).
