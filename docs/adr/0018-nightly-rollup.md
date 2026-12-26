# 0018. The nightly rollup: each day's counts of a page, from Analytics Engine into `page_stats_daily`, by the app's nightly job

- **Status:** Proposed. It takes effect when the change that adds it is merged; nothing is
  deployed, and nothing here has reached Cloudflare.
- **Date:** 11 December 2026
- **Deciders:** Vittoria (founder), who kept the country in the data point (10 December 2026,
  "Approve"; [ADR 0013](0013-edge-worker.md), Decision 14), and who approved the Privacy page's
  changed line, the account page's sentence on the file and the download's new part on 11 December
  2026 ("Approve"; [ADR 0017](0017-legal-and-privacy.md), Decision 5's note and Decision 16); with
  Claude as the implementer
- **Scope:** [issue 32](https://github.com/ChronosSF/scena/issues/32), "Nightly rollup from
  Analytics Engine into page_stats_daily" (plan §5 and §6.4): the table, the job's part that fills
  it, the manual run for a day, the token it reads with, and the checks, all local. Not part of it:
  the dashboard and its queries (items 18 and 19), a limit on how often beacons are taken, a split by
  country, anything a visitor or an owner sees (but the download's new part, below).

## Context

Since item 16 each view and followed link of a published page is one data point in Analytics
Engine, the dataset `scena_beacons`, its blobs as `BLOBS` orders them (`@scena/edge/contract`), its
one index the page's id. Analytics Engine keeps a point three months and has no way to remove one
sooner. The plan wants a long-term record in Postgres: each day's counts by page, link, device and
referrer's host. There is no Cloudflare account, so the SQL API is reached here by the production
code up to the wire and a local stand-in at the other end (`tools/outside.ts`), as R2, KV, Web Risk
and Resend are.

## Decision 1: it runs in the app's `/nightly`, as its third part

`GET /nightly` (`app/nightly/route.ts`), Vercel's Cron with the cron secret
([ADR 0016](0016-abuse-controls.md), Decision 4): after the links and the deletions, with the time
they leave and whatever came of them, `countDays` (`stats/rollup.ts`). The plan said a Worker cron
at 03:00 UTC, the issue "an authenticated endpoint on the app or the pooler". The app is where
everything it needs already is: the database and its migrations, the nightly job and its secret,
Cloudflare's API address (`SCENA_CLOUDFLARE_API_URL`) and the stand-ins the checks put there, and the
dashboard (item 18) will ask the same SQL API with the same token. The Worker asks nothing of
anything but its bindings and stays so: a cron there would need a database connection from the edge
(Hyperdrive or the pooler, and a database secret in the Worker) and a second scheduler. The plan's
words follow (§4.5, §6.4).

**Its order and its time.** Third, after the links and the deletions. Points stay three months, so a
night's counts can wait for the next night; but not every night. The links' part is built to use
all the time it is given (every live page is due each night, one after another), and once there are
more live pages than one run reaches it would leave nothing to the parts after it, night after
night, until each further day had gone from Analytics Engine uncounted (the deletions that stopped,
item 12b's, had the same fault). So the run's 300 s (`NIGHTLY`) are shared out on one clock, the
route's: **the links' part starts pages during the first 150 s** (`NIGHTLY.linksMs`), and **the
deletions and the counts start work until 270 s** (`NIGHTLY.startMs`), so that 120 s of starts are
always theirs. Why 120 s: a steady night at the plan's scale (10,000 pages ever published) is about
100 SQL API queries, 50 batches, which at half a second a query (a guess: nothing measures it without
the account) is under a minute with the writes, and the rest is room for a missed night's day; a
deletion to finish is rare and takes a second or two. What the links lose: 120 of their 270 s, so at
scale they reach fewer pages each night (ADR 0016, Decision 4: "some hundreds of pages a run"); the
pages not reached are first in the next run's turn, and when a share is still not enough for its
part, `waiting` in the answer and the log says so for that part, the sign that the job must run more
often (hourly, on Pro). *Since item 21* the links' share is first Pro's ends that the clock brings
(the line given back to a page whose account's Pro ended, [ADR 0022](0022-webhooks.md), Decision 12),
a few pages a night, each asking Stripe once (a GET of its subscription, Stripe's few seconds at
most) before its render, which leaves the 120 s kept here as they were. The SQL API is given 10 s a query (`WAIT_MS.analytics`), two queries a batch,
inside the 30 s left after the last start. `nightly()` is handed its mark by the route as the
deletions and the counts are, and the take-downs' queries have no clock of their own. *Since issue
121* the live pages to render again come last of all, with what time every other part leaves
([ADR 0014](0014-publish-pipeline.md)). **Its answer**
gains `counts: { days, waiting }` and its log line "days counted …, still waiting …"; no page, link,
address or account in either. A server with no counting set up runs the other parts, says so in the
log and answers 503, as one with no publishing does; a counts' part that stops answers 500, after the
others.

## Decision 2: the table

`page_stats_daily` (`packages/db/src/schema.ts`, migration `0017_page_stats_daily.sql` by `pnpm
db:generate`): `page_id`, `day` (a `date`, the day in UTC as Analytics Engine stamps its points),
`slot_id`, `device`, `referrer_host`, `count` (a `bigint`), the primary key on the five, row-level
security on and no policy, as every table.

- **`""` for none**, as the data point has it, since a primary key holds no null: a view has no slot
  (a click always has one), a click no device and no referrer. The plan's line said `slot_id` null
  for a view; it says `""` now. Kind is not a column: a row is a view's exactly when its slot is `""`.
  `page_stats_daily_click_rule` holds that a click has neither a device nor a referrer, and
  `page_stats_daily_count_rule` a count of one at least.
- **`OTHERS`, `"*"`** (`packages/db/src/stats.ts`), in a view's referrer or a click's slot, is the
  rest of the day counted together (Decision 5). No host (`isHost`, the contract's) and no slot
  (`isSafeId`) can be it.
- **No country.** The founder kept the country in the data point (10 December 2026); the plan's
  table has five dimensions, and the rollup does not keep it. A countries list, if the founder
  approves one with the dashboard's design (item 18), reads Analytics Engine's three months. So what
  is kept longer than three months has no country in it, which the Privacy page's line says.
- **Rows go with their page** (`on delete cascade`): the deletion of item 12b still leaves nothing
  of the page, its counts included (`packages/db/test/account.test.ts`, `apps/web/test/account.test.ts`,
  "deleting a test account leaves no page, file or pointer"). The plan's "anonymise rollups" (§7.1)
  is not taken: a row with no page would still say a page's day, and nothing would read it.
- **`page_stats_days`**: the days counted for every page (`day`, `counted_at`), nobody's, which tells
  a run what is left to count (Decision 3).

## Decision 3: which days a run counts, and what a second run does

- **A day is counted once it has been over for two hours** (`ROLLUP.lateMs`): Analytics Engine
  writes a point a little after the beacon (Cloudflare's pages give no figure; seconds to minutes is
  what is seen), and the job's run at 03:00 UTC counts the day before. A run counts **every day not
  in `page_stats_days` among the 80 latest that are over** (`ROLLUP.backDays`, `countable`), **the
  oldest first**: a night the job did not run, or several, is counted by the next run that has the
  time, and the day whose points are nearest to going is counted first. Eighty, not ninety: a point
  is kept three months, and a day at that edge may have lost some. A day is noted counted once every
  page of it is; a day begun and not finished, out of time, is not noted, and the next run counts it
  whole.
- **A count sets a day, never adds to it.** A page's rows of the day are replaced whole, in one
  transaction, by what the SQL API has now (`setDayCounts`): so the job run twice leaves the counts
  as they were (the second run finds nothing due; the day named again sets the same rows), and **a
  row an earlier count wrote that a later one does not find is gone**, as a page with nothing that day
  has none. A count that fails writes nothing of its own.
- **Two runs counting one day at once** (Vercel's Cron delivering a run twice, or a day named by
  hand while the night's run is on it) take turns: `setDayCounts` takes an advisory lock on the day
  in its transaction (`pg_advisory_xact_lock`, a class of its own, the day hashed, as `limits.ts`,
  `pages.ts` and `reports.ts` take theirs), so the second replaces what the first wrote instead of
  meeting its rows on the primary key; both go through, and the day holds what one count sets
  (`packages/db/test/db.test.ts`, "two counts of one day at once").
- **A point that comes later than the margin** (an incident at Cloudflare) is not counted by the
  night's runs, the day being noted already; the manual run for that day (Decision 7) takes it while
  the point is kept.
- **Why a table of days, not a fixed window** counted again each night: a window wide enough for a
  missed week asks the SQL API a week's queries every night for days already counted; a window of one
  or two leaves a longer outage to be noticed and run by hand.

## Decision 4: only pages that exist

The query names the pages by their ids (`index1 IN (…)`), 200 at a time (`ROLLUP.pagesAQuery`), and
they are every page ever published (`pagesCounted`: a page's ids are in its published files alone,
and a page unpublished or taken down since may still be seen). So a point whose id names no page is
never asked for: what a stranger posts for made-up ids costs the job nothing. `setDayCounts` keeps a
row only of a page among those named that is still there, holding those (`FOR KEY SHARE`) until the
commit, so that a deletion waits for it and then takes their rows; the foreign key holds the rest. A
page deleted since is not named again, and its points, which Analytics Engine keeps three months, come
back nowhere.

## Decision 5: a bound on what one page can make the table hold

A beacon's referrer is any well-formed host and a click's slot any safe id, and anyone can post
beacons for a page's ids, so how many groups a page's day has is in a stranger's hands.

- **A page's day keeps its 100 largest groups of views (by device and referrer) and its 100 largest
  of clicks (by link) by name** (`ROLLUP.kept`), and counts the rest together: for each device a view
  row with `"*"` for the referrer, and one click row with `"*"` for the slot. **At most 204 rows a
  page a day**, whatever is posted; a real page has a few to a few dozen.
- **One answer holds 10,000 groups of its 200 pages at most, the largest** (`ROLLUP.rowsAQuery`), so
  that a flood on one page cannot make an answer, the app's memory or the run's time grow with it.
- **The totals by page, kind and device are asked for on their own** (four rows a page at most), and
  what the kept groups do not hold of them is the rest. So every count is kept, by name or together,
  and **a day's totals are whole** even when an answer was cut.
- **What the dashboard loses**: the names of a day's referrers and links beyond its 100 largest
  (counted as "other sites" and "other links"); a host in that tail on some days counts less in a
  90-day list of hosts than it had; a flood with counts larger than a real link's clicks can push
  that link into "other links" for the day; and a flood on one page can push the smallest groups of
  the other pages of its batch past the answer's 10,000, which are then counted, for that day, as
  their page's rest. Totals, devices and kinds are never lost.
- **Except Instagram's and TikTok's views (item 23b)**, which Gate 1's "Still in a bio" looks for:
  asked for on their own, a third query a batch (`bioQuery`, their eight hosts and three devices a
  page at most, so no limit), and kept by name beside the 100 largest, never folded into the rest. At
  most 24 rows more a page a day, so 228 ([ADR 0024](0024-gate-numbers.md), Decision 1).

## Decision 6: counting, and the SQL API

**A count is `SUM(_sample_interval)`**, never `count()`: Analytics Engine keeps one point for many
when many come for one index at once, and each point says how many it stands for. A test reads the
query; another feeds the stand-in a point that stands for three and finds three.

**The SQL API**, as Cloudflare's pages say (read on 11 December 2026: "SQL API", "SQL reference":
statements, operators, literals, aggregate and date-time functions; "Sampling"; "Limits"): a `POST`
to `https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql`, the query itself
as the body, a bearer token with *Account Analytics: Read*. The dataset is a table of `timestamp`,
`_sample_interval`, `index1` and `blob1` to `blob20` (and doubles). `SELECT` takes one table or a
subquery (no join, no union), `WHERE`, `GROUP BY` (names or expressions, a column's alias among
them), `HAVING`, `ORDER BY`, `LIMIT` (a number or `ALL`), `OFFSET` and `FORMAT`: `JSON`, the default,
`JSONEachRow` or `TabSeparated`. The JSON answer is an object of `meta` (each column's `name` and
`type`), `data` (the rows, keyed by the columns' names) and `rows`. Strings are single-quoted (the
pages say nothing of escaping one); `IN ('a', 'b')` is documented; `toDateTime('YYYY-MM-DD hh:mm:ss',
'zone')` turns a string into a time, and the default zone is `Etc/UTC`. **What the pages do not
say**: how many rows an answer may hold, how long a query may take, how fast one may ask, how much
later than its write a point can be read, and whether a 64-bit sum is written as a number or as its
digits (ClickHouse, under it, writes its digits). The general SQL API's limits page (another
endpoint) gives a statement 10 KiB at most and says datasets may cap rows and time. So: a query of
200 ids stays under 10 KiB; an answer is held to 10,000 rows by its own `LIMIT` and its totals asked
apart, so that a cap lower than that would lose names, never counts; a count is taken as a number or
its digits; and nothing pages with `OFFSET`, which would ask for the same grouping again for each
page, with read-time sampling free to differ between them.

**The query as it is sent**, for a day and up to 200 pages, the columns named by their place in
`BLOBS` (`blobColumn`), the dataset by `DATASET`, both the contract's:

```sql
SELECT index1 AS page, blob2 AS kind, blob3 AS slot, blob4 AS referrer, blob5 AS device,
       SUM(_sample_interval) AS total
FROM scena_beacons
WHERE timestamp >= toDateTime('2026-12-10 00:00:00', 'Etc/UTC')
  AND timestamp < toDateTime('2026-12-11 00:00:00', 'Etc/UTC')
  AND index1 IN ('<page id>', …)
GROUP BY page, kind, slot, referrer, device
ORDER BY total DESC, page, kind, slot, referrer, device
LIMIT 10000
FORMAT JSON
```

and its totals, `SELECT index1 AS page, blob2 AS kind, blob5 AS device, SUM(_sample_interval) AS
total … GROUP BY page, kind, device FORMAT JSON`, with the same `WHERE` (sent on one line each). The
page is `index1`, the point's one index, which Analytics Engine samples and filters by.

**Nothing the dataset holds goes into a query's text**: the dataset's name and the columns are the
contract's, the day is written by the app and held to `YYYY-MM-DD` and the calendar, and the ids are
the database's, held to the UUID rule; anything else throws before a query is made. (Since item 18
the WHERE, the days and a count's rule are `stats/analytics.ts`'s, which the stats page builds its
queries with too; the rollup's queries are the same to the letter.) What comes back
is held to the rules the Worker wrote it by before it is kept (a page asked for, a count a whole
number, a view with no slot and a device of the three and a host or none, a click with a slot and
neither); anything else fails the day, which waits, and nothing of that answer is kept.

**`DATASET`** is the dataset's one home (`@scena/edge/contract`): `wrangler.jsonc` cannot import it,
and `apps/edge/test/worker.test.ts` holds its one Analytics Engine dataset to it.

## Decision 7: the manual run for a given day

`GET /nightly?day=YYYY-MM-DD`, the same route and the same secret as the night's run: anyone else,
and any other method, gets what an address with nothing at it gets (the proxy and the route both ask
first, as for the night's run), so nothing a browser can reach runs it. It counts that day alone,
again whether or not it was, and answers `{ counts: { days, waiting } }`, its log line naming the
day. The day is taken as one of the days a run may count, over for two hours and 80 days back at
most (`dayNamed`), and what is used from then on, in the query and the log line, is the run's own
string for it, never the request's; any other value is a 400 and nothing is counted; a server that
does not count, a 503. It runs neither the links nor the deletions.

## Decision 8: the token

`SCENA_ANALYTICS_API_TOKEN` (`publishing/config.ts`, `readCountingConfig`; `.env.example`): a token of
its own with *Account Analytics: Read*, on the account publishing names (`SCENA_CLOUDFLARE_ACCOUNT_ID`),
at Cloudflare's API where publishing has it (`SCENA_CLOUDFLARE_API_URL`, which the stand-in takes).
Absent on a server that does not count: that part then says so and the others run. With the token
and no account, or an address that is not https (plain http on this machine alone), it is not set up,
said once in the log by the variables' names (`publishing/env.ts`, `counting`). Read by the
configuration alone, on the server (`test/boundary.test.ts`). Its own token, not publishing's KV
token: reading the analytics is a separate permission, and the dashboard (item 18) needs this one too.

## What the download gains

The plan (§7.1) says the export holds the page's daily stats, and ADR 0017, Decision 11, said they
would join it when they exist. They do: `page.counts` in the file, each day's rows, a view's as
`{ "day", "views", "device", "from" }` (`from` null with no referrer, "other sites" for the rest), a
click's as `{ "day", "clicks", "link" }` ("other links" for the rest), the first day first
(`account/export.ts`; `packages/db`, `accountExport`, in its snapshot). The walk of the schema
(`apps/web/test/account.test.ts`) names the new columns, in the file or left out. The keys, the two
words for the rest and the account page's sentence on what the file holds ("…, each version you
published, your page's counts for each day, and what you did when.") were approved by the founder on
11 December 2026 ("Approve"; [ADR 0017](0017-legal-and-privacy.md), Decision 16).

## What the deploy has to set up

1. **The token**: a Cloudflare API token made as a custom token, *Account → Account Analytics →
   Read*, on the account alone, as `SCENA_ANALYTICS_API_TOKEN` in the Vercel project's production
   environment, a server variable.
2. **Migration 0017** applied.
3. **The nightly job's Cron** (ADR 0016, What the deploy has to set up, 2): `0 3 * * *` counts the
   day before at 03:00 UTC; a schedule that starts earlier than 02:00 UTC counts it a night later.
   While `counts.waiting` comes back above 0 the runs are too short for the days due (a first run
   after the deploy has up to 80 days to look at; each later run, one).

## What waits for the Cloudflare account

"A day's totals match the SQL API" (the issue's first test) cannot be shown without one. After the
first deploy with the token set, and once a day with views has been counted (the morning after):

1. Pick a page with views that day and its id (`select id from pages where handle = '<handle>'`).
2. Ask the SQL API for the day's totals of that page, kind by kind and device by device:
   `curl "https://api.cloudflare.com/client/v4/accounts/<account id>/analytics_engine/sql"
   --header "Authorization: Bearer <token>" --data "SELECT blob2 AS kind, blob5 AS device,
   SUM(_sample_interval) AS total FROM scena_beacons WHERE timestamp >= toDateTime('<day> 00:00:00',
   'Etc/UTC') AND timestamp < toDateTime('<next day> 00:00:00', 'Etc/UTC') AND index1 = '<page id>'
   GROUP BY kind, device FORMAT JSON"`.
3. Ask the database for the same: `select case when slot_id = '' then 'view' else 'click' end as
   kind, device, sum(count) as total from page_stats_daily where page_id = '<page id>' and day =
   '<day>' group by 1, 2`. The two lists are the same, row for row.
4. Run the job for that day by hand (`curl -H "Authorization: Bearer <cron secret>"
   "https://app.scena.example/nightly?day=<day>"`): it answers `{"counts":{"days":1,"waiting":0}}`,
   and step 3 gives the same.
5. While there: whether a sum comes back as a number or as its digits (either is taken), whether an
   answer of 200 pages is under the API's row and time limits (the job's log says "waiting" if not),
   and how long a query takes (the job's log line has the run's seconds).

## Costs and risks

- **Queries**: two a batch of 200 pages a day counted; three since item 23b, asked at once, the
  third for Instagram's and TikTok's views, kept by name whatever else a day holds ([ADR
  0024](0024-gate-numbers.md), Decision 1). At the plan's scale (10,000 pages ever
  published, §6.5) a night is 100 queries (150 since item 23b); how long each takes is not known without the account. A
  first run after a deploy, or after a long outage, has up to 80 days to count and takes as many nights
  as its time allows. Each POST to the SQL API is a read query, the same price whatever it reads
  (Cloudflare's pricing page, 11 December 2026: Workers Paid includes a million a month, then $1 a
  million; not billed yet): some 3,000 a month at that scale (4,500 since item 23b), inside what is included, beside the
  dashboard's own.
- **The links' part gives up 120 s of each run** to the deletions and the counts (Decision 1): at
  scale it reaches fewer pages a night than it would with the whole run, and its `waiting` says when
  the job must run more often.
- **A day too large for one run is never finished**: a day not finished in a run starts again from
  its first batch the next night, so once one day's pages need more than the 120 s share, the pages
  late in id order are never counted and no day is noted again. With two queries of about half a
  second a batch that is past some 20,000 pages ever published (about 110 batches of 200; some 1,200
  if every query took its whole 10 s), twice the plan's scale; then a day would be counted in parts
  across runs, keeping how far it got (the last page id done), or the job run more often.
- **Read-time sampling** (adaptive bit rate): a query over a long range or many indexes may read a
  coarser sample. One day and 200 pages is short; a busy page's counts are its points' sample
  intervals summed either way.
- **The margin is a guess**: two hours after a day's end, by Cloudflare's own silence on how late a
  point may be written. A day counted before its last point arrived keeps that day short until the
  day is named again by hand.
- **The bound's costs** are Decision 5's.
- **A deleted page's points stay in Analytics Engine** until they are three months old
  ([ADR 0013](0013-edge-worker.md), Decision 14); the rollup never brings them back.

## Not built

The dashboard and its queries (items 18 and 19; the stats page, item 18, reads this table for the
days it has noted and Analytics Engine for the rest and for the countries: [ADR 0019](0019-stats-page.md));
a limit on how often beacons are taken (ADR 0013, What the founder has to provide, 9); counting the
current day (the stats page reads Analytics Engine for it); removing old rows of `page_stats_days`
(one a day).

## Checks

`pnpm test`: `apps/web/test/stats.test.ts` (the query to the letter as it is built from the contract,
no `count(`, no column written by place; the day and the ids held to their shapes; the answer held to
the Worker's rules, a count as a number or its digits; the bound, its rest by device, its totals
whole, a page none of whose groups an answer held; which days at 03:00 and at 01:30, the window's
ends, the manual day's; every day due, the oldest first, 200 pages a query, noted once whole; out of
time; a day that fails waiting and the next counted; the settings; the wire, against the stand-in;
the manual run behind the secret, its 400 and 503; and on Postgres with the stand-in: a day's totals
as the SQL API's, page by page, the sample intervals summed, a made-up id kept nowhere, the job run
twice and the day named again unchanged, a point that comes late, a row no longer found gone, the
bound end to end, the SQL API failing); `packages/db/test/db.test.ts` (a day set and not added to,
two counts of one day at once both going through, only pages that exist, a page's rows going with
it, the database's two rules, the pages counted, the days noted, row-level security on both tables); `packages/db/test/account.test.ts` and
`apps/web/test/account.test.ts` (the export's counts and the walk of the schema; the deletion leaving
none); `apps/web/test/takedown.test.ts` (the route's numbers and log line with the counts, each part
whatever came of the others, a server that does not count, the links' share of the run under the
run's own by 120 s at least, and "the links' part uses its share of the run and no more": links
that would fill the run, and the same run finishing a waiting deletion and counting a due day); `apps/edge/test/worker.test.ts` (the
dataset in `wrangler.jsonc` is `DATASET`; `blobColumn`); `test/boundary.test.ts`. `pnpm verify:web`
(`tools/takedown-checks.ts`): a published page opened in Chrome with a visitor's user agent at a
phone's width and one of its links followed; the Worker's two data points, read from its log; the
stand-in given them; the job with the day named refused without the secret, then counting them into
the stack's database, a row each; run again by the day and as the night's run, the rows the same.
