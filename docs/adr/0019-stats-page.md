# 0019. The stats page: a published page's views and clicks for its owner, the days counted from the database and the rest from Analytics Engine

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare.
- **Date:** 11 December 2026
- **Deciders:** Vittoria (founder), who approved sheets Y, Z, AA and AB on 11 December 2026
  ("Approve", to "Approve the stats page's design (sheets Y to AB)?"), and what this page shows that
  the sheets did not draw, the same day ("Approve", to "Approve what item 18 shows that the sheets
  did not draw?"; the other answer offered was "Change something"): the words of Decision 10, the
  sites of Decision 6, the Privacy page's new sentence and the differences from sheet AB (Decision
  11; What the founder was shown, below); with Claude as the implementer.
- **Scope:** [issue 33](https://github.com/ChronosSF/scena/issues/33), plan §2.6 and §10: `/stats`,
  the way to it from the studio's top bar, the plan that says what an account may see, and the
  checks, all local. Not part of it: billing and anything that sells Pro (items 20 to 23), the
  accuracy check with fifty clicks by hand (issue 34), the field performance beacon (issue 35), a
  limit on how often beacons are taken, the app's home.

## Context

Since item 16 each view and followed link of a published page is a data point in Analytics Engine
([ADR 0013](0013-edge-worker.md), Decision 14), kept three months; since item 17 the nightly job
keeps each day's counts of a page in `page_stats_daily`, by link, device and referrer's host, and
notes in `page_stats_days` the days it has counted for every page ([ADR 0018](0018-nightly-rollup.md)).
Nothing read either. The plan wants an owner to see their page's views and clicks: seven days on
Free, 30 and 90 on Pro with where visitors came from and their screens; the founder's sheets add the
countries, which only Analytics Engine has. Every account is on Free until billing is built.

## Decision 1: where each day's numbers come from, and the seam

A day of the range is read from the database or from the SQL API, never both (`stats/read.ts`,
`countsOf`):

- **The seam** is the first day of the range the rollup has not noted in `page_stats_days`: today
  always (a day is counted once it has been over for two hours), yesterday before the night's run,
  and a day the job missed. **Every day before the seam is the database's**, each noted, so counted
  whole for every page. **The seam and every day after it, to today, are the SQL API's**, noted or
  not: a day noted after a missed one is read from the SQL API too. That keeps the SQL API's part one
  span of days, so that a list over many days (the links, the sites, the screens) is asked of each
  source for days the other does not hold, with no day in a list's answer to filter by.
- The set of noted days is read once, before either source is asked, and each source is then asked
  for its days by their bounds: a day the rollup notes while the page is being read is still the
  SQL API's for that page, and never the database's as well.
- **No view is counted twice at the seam:** a point that comes after its day was counted (Analytics
  Engine writes a point a little after its beacon) is not in the database, and the SQL API is not
  asked for that day; the day shows what the rollup counted, as the nightly runs keep it. The test
  puts such a point and does not find it (`apps/web/test/stats-page.test.ts`; `tools/stats-checks.ts`).
- **The countries** are the SQL API's alone, over the whole range (Decision 7).
- The range's days are in UTC, by the server's clock (`dayOf(Date.now())`), as Analytics Engine
  stamps its points and the rollup counts them; "A day runs from midnight to midnight, UTC" says so.

## Decision 2: when the SQL API cannot be read

It fails (any error, an answer that is not rows, a row the Worker does not write: Decision 4's
rules), or the server has no token for it (a local server, `counting()` null): **sheet AA's warning
line** ("Today's counts could not be read just now. The days before are as they were counted."), in
the theme's warning colour with its triangle, above the two numbers, and **the days the database
holds**. The SQL API's days (the seam to today) are not known, not nought: the two numbers add up
the database's days; "Today so far" says "–"; the chart's lines stop at the last day the database
holds (no hollow point, no dotted stretch), with a dot at their ends; with no day of the range known
(none counted yet, as on every server until the token is set and the nightly job has run), the two
numbers say "–" too, not nought; the table says "–" for each day not known; the links and, on Pro, the sites and screens are the database's days alone; the
countries, the SQL API's alone, say they could not be read. The reason goes to the server's log
("stats: the counts from Analytics Engine could not be read: Analytics Engine answered 503"), and
no page, account or address is in it. "No views yet" is never said then: it cannot be told.

## Decision 3: the plan, and the gate

- **One function says an account's plan:** `planOf` (`apps/web/account/plan.ts`). It said Free for
  everyone until billing; since item 20 it reads the account's subscription, as the server last read
  it from Stripe ([ADR 0021](0021-pro.md), Decision 2), and nothing else of it changed.
- **Pro was reachable by the checks alone, until item 20:** the server's `SCENA_PRO_ACCOUNTS`, email
  addresses, named the accounts on Pro, for `tools/verify-web.ts` and `pnpm shots`. **The variable
  went with item 20** (12 December 2026): an account is on Pro because of its subscription, and the
  checks give theirs one, a row as the way back from Stripe writes it (`tools/takedown-checks.ts`,
  for the stats page's checks) or a payment at the stand-in for Stripe (`tools/pro-checks.ts`,
  `pnpm shots`). Nothing a browser or a signed-in person sends is read for the plan: no query
  parameter, no cookie, no header; the module is refused in the browser's bundle
  (`test/boundary.test.ts`).
- **The gate** (`rangeFor`, `listsOf` in `stats/read.ts`): the range comes from the address
  (`?days=`), first held to its three values by equality (`rangeOf`, `/admin`'s, with seven as the
  default), never used as it came; **Free gets seven days whatever it asks for**, and its lists are
  the links alone. **Nothing is asked of the database or the SQL API for a list that is not shown**:
  on Free, no query names a referrer, a device or a country. The address can name no list.

## Decision 4: whose numbers, and the SQL API's queries

- **Only the signed-in account's own page.** The page is the one `getPageByUser` finds for the
  session's account (`statsQueries().page`): nothing of the address names an account, a page or a
  handle. A page that is not live (never published, unpublished, taken down, or with no address)
  is sheet AA's "Your page is not published yet", and nothing of the counts is asked for it.
- **Every query names that page's id alone**, in the database's (`countsByDay`, `countsBy`,
  `hasCounts` in `packages/db/src/stats.ts`) and in the SQL API's (`index1 IN ('<id>')`).
- **The SQL API's queries are built as the rollup's are**, by the WHERE `analytics.ts` holds for
  both (lifted out of `rollup.ts`, whose queries are unchanged to the letter): the dataset and each
  column from the edge's contract (`DATASET`, `blobColumn`, never a column's place by hand), the days
  written by the app and held to `YYYY-MM-DD` and the calendar, the page's id to the UUID rule; a
  count is `SUM(_sample_interval)`, never `count()`. As sent, for a page, its days from the seam to
  today:

  ```sql
  SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS day, blob2 AS kind, SUM(_sample_interval) AS total
  FROM scena_beacons
  WHERE timestamp >= toDateTime('2026-12-11 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-12 00:00:00', 'Etc/UTC')
    AND index1 IN ('<page id>')
  GROUP BY day, kind FORMAT JSON

  SELECT blob3 AS slot, SUM(_sample_interval) AS total FROM scena_beacons
  WHERE <the same> AND blob2 = 'click' GROUP BY slot ORDER BY total DESC, slot LIMIT 100 FORMAT JSON
  ```

  and on Pro the same list by `blob4 AS referrer` and by `blob5 AS device` (each `blob2 = 'view'`),
  and by `blob6 AS country` over the whole range (each sent on one line). `formatDateTime(<datetime>,
  <format>, <timezone>)` and `=` are in Cloudflare's SQL reference for Analytics Engine (its "Date and
  time functions" and "Operators" pages, read on 11 December 2026); the stand-in (`tools/outside.ts`)
  was taught those two and the two new column names, each answered with its meaning, and refuses any
  other format, zone or comparison.
- **What comes back is held to the Worker's rules** before it is used: a day of those asked for, a
  kind of the two, a click's slot by `isSafeId`, a referrer's host by `isHost` or none, a device of
  the three, a country of two capital letters but `XX` or none (as `countryOf` in the Worker writes
  it), a count a whole number. Anything else is an answer that could not be read (Decision 2).
- **A list's answer is bounded:** the hundred largest groups (`READING.rowsAQuery`); the database's
  likewise. What a list does not name is counted from the totals of the days as the rest ("Other
  links", "Other sites", "Other countries"), so that a flood of made-up referrers or slots cannot make
  an answer, or the page, grow with it; the totals stay whole.
- **The cache** (Decision 9) is keyed by the query's text, which names the page and its days: one
  account's answer is never another's.

## Decision 5: a link's name, and "A link no longer on the page"

A link is named by **the page as it is live**: the live revision's document, its links as the
published page shows them (`linksShown`, the renderer's own list, as publishing's rules read it),
each by the name its owner knows it by (its title, or the drawing's own word). A slot that is not
among them (a link taken off the page, or a slot a stranger made up) is **"A link no longer on the
page"**, said without a name, since the page has none for it: a stranger's slot is never a row's
words. More than one such slot is counted together as one row, **"Links no longer on the page"**
(Decision 10), rather than several rows saying the same words. "Other links" is the rollup's
rest of a day past its hundred largest (`OTHERS`) and what an answer held beyond its own; a link on
the page nobody followed is listed last, in the page's order, with no bar and no share. The links'
order: the busiest first; of two alike, the page's order, then a link no longer on the page; then
"Other links"; then the links nobody followed.

## Decision 6: the sites shown by name

A short list in code (`SITES`, `apps/web/stats/view.ts`), each with the hosts it stands for, a web
host as a browser names it or an app as Chrome on Android names the one a page was opened from:

| Site | Hosts |
|---|---|
| Instagram | `instagram.com`, `www.instagram.com`, `l.instagram.com`, `com.instagram.android` |
| TikTok | `tiktok.com`, `www.tiktok.com`, `m.tiktok.com`, `com.zhiliaoapp.musically` |
| Facebook | `facebook.com`, `www.facebook.com`, `m.facebook.com`, `l.facebook.com`, `lm.facebook.com`, `com.facebook.katana` |
| Threads | `threads.net`, `www.threads.net`, `l.threads.net`, `threads.com`, `www.threads.com`, `l.threads.com`, `com.instagram.barcelona` |
| YouTube | `youtube.com`, `www.youtube.com`, `m.youtube.com`, `com.google.android.youtube` |

Each is a site whose visits come under more than one host, which would otherwise split it. Any other
host is shown as its address, without a leading `www.` (so `www.pinterest.com` and `pinterest.com`
are one row); `t.co` and `pinterest.com` stay addresses, as sheet Z draws them. A view that named no
site is "Direct or unknown". The six largest are named, then "Other sites" for the rest, last
whatever its size, the database's `OTHERS` among it. The founder approved this list on 11 December
2026 ("Approve").

## Decision 7: countries

From the SQL API alone, over the range, views only: the daily totals keep no country (ADR 0018,
Decision 2), so the list never reaches further back than Analytics Engine's three months, which is
also the longest range. A view with no country (`""`: Tor, unknown, or none given) counts with
"Other countries". The names are English, from the platform (`Intl.DisplayNames(["en"], { type:
"region" })`), no table of our own. The five largest, then "Other countries", last. Its rest is the
range's views (the database's and the SQL API's) less the five: a point of a day already counted
that came late is in the countries and not in the day, so the shares can, rarely, not add up exactly.

## Decision 8: the chart without JavaScript, the table, and the readout

- **The chart is SVG the server draws** (`app/stats/Chart.tsx`, from `stats/chart.ts`'s numbers),
  as sheet Y draws it: its margins, its scale (1, 2 or 5 times a power of ten, four lines at most),
  its days under it, the two lines in the theme's two inks, the wash, the dots (one a day on a week,
  none on a longer range), today's point hollow and its stretch dotted, each line named at its end
  (the names kept 14 px apart). It is drawn twice, at the wide card's 576 px and a phone's 303 px,
  each with its own days named, and a container query shows the one that fits (`stats.module.css`),
  so that its type stays at the sheet's size.
- **The table**: "Show the days as a table" is a link to the same page with `?table`, which the
  server draws in the chart's place, and "Show the chart" the way back, as the account page's
  `?delete` opens its form: both ways work without JavaScript, and with it the router keeps the link
  in place, the focus on it. Its rows are named by their days (`th scope="row"`).
- **The readout** (`app/stats/Readout.tsx`) is the one piece that needs JavaScript: the pointer,
  or the arrow keys once the chart has the focus (Home, End; Escape puts it away), finds the day:
  a hairline, its two points, and one readout of its views and its clicks, each with a short stroke
  of its line. The chart takes the focus only once the script has run, and is named for a screen
  reader by its words (Decision 10); what the arrow keys reach is said in a polite live region.
  Everything the readout says is in the table too.

## Decision 9: caching for five minutes, and what "five minutes behind" rests on

Next.js 16's own documentation (`node_modules/next/dist/docs`, read on 11 December 2026) offers
three ways, none of which keeps the closing note true: `fetch` with `cache: 'force-cache'` and
`next.revalidate` caches a POST by its URL, method, headers and body, and `unstable_cache` a
function's answer, but time-based revalidation is stale-while-revalidate: the first request after the
time has passed is given the old answer while a new one is fetched, so a page opened after an hour's
quiet would show counts an hour old; and `'use cache'` with `cacheLife` (whose `expire` would bound
it) needs Cache Components (`cacheComponents: true`), which changes how every page of the app is
rendered, the nonce of the policy among them. So the page keeps **each answer of the SQL API in the
server's memory for five minutes from when it was asked, by its query's text** (`remembering`,
`READING.keptMs`), and asks again after that; an answer that fails is not kept, and one past its
time is let go as a new one is kept. **"Today's counts can be five minutes behind" rests on that
five minutes, and on how soon Analytics Engine can be read after a beacon**, which Cloudflare does
not say (seconds to a minute or two, as ADR 0018 found): so "five minutes" is the cache's part,
and a point written a little late can add to it. The database is not cached: it is the night's,
and quick. Each server process keeps its own: on Vercel, an instance that has not asked asks.

## Decision 10: numbers, and the words the sheets do not draw

The numbers: a count with its thousands as the sheets have them (`1,284`, `en-GB`); a share as
`/admin` writes it (`percent`: whole percents, a share above nothing never 0%, "<1%"), its part held
to its whole, so that a list asked apart from the days (the countries) never reads above 100%; a row with
none has no bar and no share; the days in UTC by the server's clock. Each word the sheets draw is in
`stats/messages.ts`, to the letter (`test/stats-page.test.ts`). These the sheets do not draw, each
marked "not drawn" there, were approved by the founder on 11 December 2026 ("Approve"; What the
founder was shown, below):

| Where | Words | Made from |
|---|---|---|
| The browser's tab | "Stats · Scena" | the title, as the other app pages' |
| The chart, to a screen reader | "Views and clicks by day. The arrow keys read one day at a time." | sheet Y's markup ("Views and clicks by day") and what the keys do |
| A locked range, to a screen reader | "30 days, with Pro", "90 days, with Pro" | the drawn words and the lock's meaning |
| The top bar's link, its name and tooltip where its word gives way | "Stats" | the drawn word, so that speech input finds it by what is seen |
| More, where the top bar has no room for it | "Stats", with the chart's icon | the drawn word and icon |
| The readout, said as the arrow keys reach a day | "Tuesday 8 December: 236 views, 66 clicks"; "Today, so far: 96 views, 21 clicks" | the readout's words, the table's "Today, so far" |
| The readout's day on a month or more | "Tue 8 Dec" | the table's day, since the axis names few days |
| A count of one | "1 view", "1 click" (the tally and the readout) | the drawn "342 clicks" |
| Nothing to go by (today not read; a click-through of no views) | "–" | `/admin`'s |
| More than one link no longer on the page | "Links no longer on the page" | the drawn "A link no longer on the page" |
| A list with nothing in the range (Links with no link shown and no click; a Pro list) | "None in these days." | the tally's style |
| The countries not read | "The countries could not be read just now." | the warning line's "could not be read just now" |
| Sign-in, signed in already, on its way to the stats page | "Go to your stats" | "Go to your account" |

## Decision 11: the way to it from the studio, and the shared pieces

- **"Stats" in the studio's top bar**, beside the account's address, for whoever is signed in
  (`AccountSlot.tsx`): the chart icon (Lucide's `chart-column`, the sheet's drawing's nearest) with
  its word where Sign out has its own, its icon alone where those give way. **The bar has no room for
  it below 1024 px** (measured with a signed-in person's bar: its icon ran the groups together by
  18 px at 900 px and by 24 px on a phone), so there it is an item of More, "Stats", which the
  router follows inside the document as the bar's link does (`MountedStudio.tsx`); and in Preview,
  whose centre holds two more controls, it is its icon alone (its word, beside the save indicator's
  longest words, ran the groups together by 42 px at 1280 px and 27 px at 1440 px). The widths are
  the studio's (`studio.css`, `account-ample`), as the account slot's are; nothing else in the bar
  moved, at any width. These two differences from sheet AB (More below 1024 px, the icon alone in
  Preview) were approved by the founder on 11 December 2026 ("Approve"). Since issue 118 the person
  icon gives way the same way below 372 px (`account-phone`; sheet AL, approved by the founder on 26
  December 2026): `IN_MORE` (`AccountSlot.tsx`) names each link that does, once for the bar and for
  More, with its class and its width. The width is written twice, in `studio.css` for the bar and there
  for More; the checks open More on each side of both widths.
- **The pieces `/admin` and this page share have one home**, the shell (`app/_ui/shell.module.css`,
  `Shell.tsx`): a section's head and tally, the rows of counts (`CountRows`), the facts (`Fact`), and
  since item 19b the days as a table (`.days`), which `/admin`'s weeks of speed draw too
  ([ADR 0020](0020-speed-for-visitors.md)); on a
  phone `/admin`'s facts still stand one above the other (`.stack`), their lines being sentences,
  while the stats page's stand side by side, as sheet Y draws them. In forced colours a row's bar is
  drawn in the text's colour (`CanvasText`), where the window's colour would leave it unseen.

## What the Privacy page says

[ADR 0017](0017-legal-and-privacy.md), Decision 5, holds every sentence of the Privacy page and what
makes it true. With this page an owner now sees their page's counts, by link, site and screen size,
and on Pro by country, added up by day or over the range. Every sentence is still true: the page
notes what it says it notes, keeps it where and as long as it says, and nothing is kept that was not.
One was missing: nothing told a visitor that the page's owner sees the counts. A sentence is added
under "Visitors of a published page", "The page's owner sees these counts added up: by day, and by
link, site, size of screen and country.", the page's date staying 11 December 2026, approved by the
founder the same day ("Approve"; Decision 5's row, `apps/web/legal/texts.ts`, `test/legal.test.ts`).

## What the founder was shown

On 11 December 2026 the founder answered "Approve" to "Approve what item 18 shows that the sheets
did not draw?" (the other answer offered was "Change something"). Shown with the question: the words
of Decision 10, as a table of where and what; the sites shown by name (Decision 6), each with its web
hosts and its Android app's name, any other site as its address without "www.", t.co and
pinterest.com staying addresses as sheet Z draws them; the Privacy page's new sentence (above); the
two differences from sheet AB (Decision 11: Stats an item of More below 1024 px, measured 18 px over
at 900 px and 24 px on a phone; its icon alone in Preview), and, named as smaller, the share column at
`/admin`'s 130 px where the mock had 112, the day table spanning the card, and the readout as a box
left of the hairline in the chart's right half. Told, not asked: a page that is not live shows no
counts, even one that was live before; Pro was then the server's `SCENA_PRO_ACCOUNTS` for the checks
alone, unset on a deploy (the variable went with item 20, Decision 3); until the Cloudflare account and its token exist every owner sees the warning
line; the screen readers, Safari, Firefox and Cloudflare's real SQL API are not verified. With it,
five pictures: the page on Free, on Pro and at 375 px, and the studio's top bar at 1440 and 375 px.

## Costs and risks

- **Queries**: two of the SQL API for a Free page's view, five for a Pro one, each kept five minutes
  by the server that asked; a read query is the same price whatever it reads (ADR 0018's costs). The
  database's: three or five small ones.
- **A day the job missed makes the SQL API's span longer**, to the seam: at worst, a range none of
  whose days were counted (a new deploy), every day of it, as one query each list; Analytics Engine
  may then read a coarser sample (ADR 0018, read-time sampling), and the sums of sample intervals
  stand for it.
- **A deleted page's counts**: none shown, the page being gone with the account.
- ~~**Pro by a variable** is a door for the checks~~: gone with item 20; Pro is a subscription
  ([ADR 0021](0021-pro.md)).
- **A page that is not live shows no counts**, even one that was live before (unpublished, taken
  down): "Your page is not published yet." The sheet draws that one state; an owner who unpublished
  sees their counts again once they publish.

## Checks

`pnpm test`: `apps/web/test/stats-page.test.ts` (the words; the plan; the range and the gate; which
source a day is read from and the seam, after and before the night's run, a missed day, none
counted; the SQL API failing or not set up; the queries to the letter, no `count(`, no blob by
place; the stand-in's meaning of each addition and its refusals; the answers held to the Worker's
rules; whose numbers, the cache shared; the cache's five minutes; the rows, the links, the sites, the
screens, the countries, the facts, the table; the chart; and on Postgres, the night's rollup
counting the stand-in's points and the page showing them, a late point not counted twice);
`packages/db/test/db.test.ts` (the three reads); `test/stats.test.ts` (the rollup unchanged);
`test/boundary.test.ts`, `test/auth.test.ts`. `pnpm verify:web`: `tools/stats-checks.ts` (from item
17's counts, in Chrome: the top bar, not published, the SQL API failing, the numbers against the
rollup's, the gate, the table both ways with and without JavaScript, the readout by the pointer and
the keyboard, 375 px, 200% zoom, dark, forced colours, reduced motion, Pro's three lists, axe on
Pro, the readout up at 30 days when Back brings 7 days (the router keeps its state; a day it held
that the seven do not is none), no views yet, signed out) and `tools/a11y-web-checks.ts` (axe on the page and its table at 1440
and 375 px, light and dark; the page by the keyboard alone). `pnpm shots`: the page in light, dark,
at 375 px, and on Pro.

## Not built

Billing (items 20 to 23; since item 20 the "With Pro" line has its "See Pro", to `/pro`, sheet AD,
[ADR 0021](0021-pro.md)); counts of a page that is not live;
clicks by device (a click carries none, ADR 0013, Decision 14); an export of the stats as a file
(the account's download has the daily counts already).
