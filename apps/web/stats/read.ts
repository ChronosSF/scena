// The stats page's numbers (plan §2.6 and §10, issue 33; docs/adr/0019-stats-page.md): the signed-in
// account's published page, its views and clicks of each day of the range, its links' clicks and, on
// Pro, its views by site, by screen and by country. This file is given the database's queries and the
// SQL API rather than a database and the network, so that each rule is tested without them
// (test/stats-page.test.ts), as rollup.ts is.
//
// - **Whose numbers.** The page is the one of the account the session names (q.page): nothing of the
//   address names an account, a page or a handle. Every query names that page's id alone, and an
//   answer of the SQL API is kept (remembering) by its query's text, which names it.
// - **Which source a day is read from.** The days the rollup has noted (page_stats_days) are the
//   database's, up to the first one it has not (the seam): today, yesterday before the night's run,
//   a day the job missed. That day and every day after it, to today, are the SQL API's, noted or not,
//   so that a list over many days is asked of each source for days the other does not hold. A day is
//   read from one or the other, never both; and the database holds the days before the seam whole.
// - **The plan and the gate.** Free sees seven days, whatever the address asks, and its links; Pro
//   one of the three ranges, and three lists more. Nothing is asked, of the database or the SQL API,
//   for a list that is not shown (rangeFor, listsOf).
// - **The SQL API's queries** are built as the rollup's are (analytics.ts): the dataset and the
//   columns from the edge's contract, the days written by this file and held to their shape, the page
//   by its id; a count is SUM(_sample_interval); what comes back is held to the rules the Worker wrote
//   it by, and anything else is an answer that could not be read. A list's answer is its largest
//   READING.rowsAQuery groups, the rest counted from the totals, so that a flood of made-up referrers
//   or slots cannot make an answer, or the page, grow with it.
// - **When the SQL API cannot be read** (it fails, or the server has no token for it): the days the
//   database holds, and the others unknown (Counts.live). The reason goes to the server's log, naming
//   nothing but the reason.

import type { CountedBy } from "@scena/db";
import { DATASET, blobColumn, isHost } from "@scena/edge/contract";
import { isSafeId, type PageDocument } from "@scena/scene";
import type { Plan } from "../account/plan.ts";
import { rangeOf, type Range } from "../activation/funnel.ts";
import { whatFailed } from "../drafts/save.ts";
import type { AskAnalytics } from "../publishing/outside.ts";
import { DEVICES, countOf, dayAfter, dayOf, daysOf, isDay, where } from "./analytics.ts";

export const READING = {
  /** How long an answer of the SQL API is kept and given again: the closing note's "five minutes behind". */
  keptMs: 5 * 60_000,
  /** How many of a list's largest groups one answer of the SQL API, or the database, gives by name: what is beyond them is counted with the rest. */
  rowsAQuery: 100,
} as const;

/** The range a plan sees, from what the address asks: Free, seven days whatever is asked; Pro, one of the three, looked up by equality, or seven. */
export const rangeFor = (plan: Plan, asked: unknown): Range => (plan === "pro" ? rangeOf(asked, 7) : 7);

/** The lists beyond the links, each of views: Pro's. */
const PRO_LISTS = ["sites", "screens", "countries"] as const;
export type List = "links" | (typeof PRO_LISTS)[number];
/** The lists a plan is shown beyond the links: none on Free. */
export const listsOf = (plan: Plan): readonly List[] => (plan === "pro" ? PRO_LISTS : []);

/** What each list adds up: the blob of a data point (BLOBS) and the kind of point it counts; and, but the countries, the database's column (packages/db, countsBy). */
const LISTS: Record<List, { blob: "slot" | "referrer" | "device" | "country"; kind: "view" | "click"; kept: CountedBy | null }> = {
  links: { blob: "slot", kind: "click", kept: "link" },
  sites: { blob: "referrer", kind: "view", kept: "referrer" },
  screens: { blob: "device", kind: "view", kept: "device" },
  // the database keeps no country (docs/adr/0018-nightly-rollup.md, Decision 2): the SQL API's alone
  countries: { blob: "country", kind: "view", kept: null },
};

/** The page's views and clicks of each day from `first` to `last`, as one query: by the day in UTC and the kind; a count the sum of the points' _sample_interval. */
export function daysQuery(first: string, last: string, pageId: string): string {
  return [
    `SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS day, ${blobColumn("kind")} AS kind, SUM(_sample_interval) AS total`,
    `FROM ${DATASET}`,
    where(first, last, [pageId]),
    "GROUP BY day, kind",
    "FORMAT JSON",
  ].join(" ");
}

/** A list of the page's from `first` to `last`, as one query: its points of the list's kind by the list's blob, the largest first, READING.rowsAQuery at most. */
export function listQuery(list: List, first: string, last: string, pageId: string): string {
  const { blob, kind } = LISTS[list];
  return [
    `SELECT ${blobColumn(blob)} AS ${blob}, SUM(_sample_interval) AS total`,
    `FROM ${DATASET}`,
    `${where(first, last, [pageId])} AND ${blobColumn("kind")} = '${kind}'`,
    `GROUP BY ${blob}`,
    `ORDER BY total DESC, ${blob}`,
    `LIMIT ${READING.rowsAQuery}`,
    "FORMAT JSON",
  ].join(" ");
}

/** A row of the days' answer, held to what was asked: a day of those asked for, a kind the Worker writes, a count. */
function dayRow(row: Record<string, unknown>, first: string, last: string): { day: string; kind: "view" | "click"; total: number } {
  const { day, kind } = row;
  if (typeof day !== "string" || !isDay(day) || day < first || day > last) throw new Error("Analytics Engine answered a day that was not asked for");
  if (kind !== "view" && kind !== "click") throw new Error("Analytics Engine answered a kind the Worker does not write");
  return { day, kind, total: countOf(row.total) };
}

/** What the Worker writes in each list's blob: a click's slot; a view's referrer's host or none, its device, its country or none (apps/edge/src/worker.ts, countryOf). */
const WRITES: Record<List, (v: unknown) => boolean> = {
  links: (v) => isSafeId(v),
  sites: (v) => typeof v === "string" && isHost(v),
  screens: (v) => typeof v === "string" && DEVICES.has(v),
  countries: (v) => v === "" || (typeof v === "string" && /^[A-Z]{2}$/.test(v) && v !== "XX"),
};

/** A row of a list's answer, held to the Worker's rules for its blob. */
function listRow(list: List, row: Record<string, unknown>): { key: string; count: number } {
  const key = row[LISTS[list].blob];
  if (typeof key !== "string" || !WRITES[list](key)) throw new Error("Analytics Engine answered a group the Worker does not write");
  return { key, count: countOf(row.total) };
}

/** An answer of the SQL API as the page was given it: rows by the names its query gave its columns. */
type Rows = Record<string, unknown>[];

/**
 * The SQL API, each answer kept for READING.keptMs from when it was asked, by its query's text, and
 * given again for that text alone: the text names the page and its days, so one account's answer is
 * never another's. An answer that fails is not kept. What has outlived its time is let go as a new
 * one is kept. In the server's memory, one process's: a process that has not asked asks.
 */
export function remembering(ask: AskAnalytics, now: () => number, kept = new Map<string, { at: number; rows: Rows }>()): AskAnalytics {
  return async (query) => {
    const at = now(), had = kept.get(query);
    if (had && at - had.at < READING.keptMs) return had.rows;
    const rows = await ask(query);
    for (const [q, k] of kept) if (at - k.at >= READING.keptMs) kept.delete(q);
    kept.set(query, { at, rows });
    return rows;
  };
}

/** What the page needs: the session's page, the database's queries (packages/db), the SQL API, and a clock. */
export interface StatsQueries {
  /** The account's one page: its id, its address, and its document as it is live, or null while none is (packages/db, getPageByUser; publishing/decide.ts, publishedPage). */
  page(userId: string): Promise<{ id: string; handle: string | null; live: PageDocument | null } | null>;
  /** Of the days from the first to the last, those the rollup has counted (packages/db, daysCounted). */
  counted(first: string, last: string): Promise<string[]>;
  /** The page's views and clicks of each day kept (packages/db, countsByDay). */
  byDay(pageId: string, from: string, to: string): Promise<{ day: string; views: number; clicks: number }[]>;
  /** The page's counts kept, added up by a link, a referrer or a device (packages/db, countsBy). */
  by(pageId: string, from: string, to: string, by: CountedBy, limit: number): Promise<{ key: string; count: number }[]>;
  /** Whether any count of the page is kept (packages/db, hasCounts). */
  ever(pageId: string): Promise<boolean>;
  /** Analytics Engine's SQL API, its answers remembered; null where counting is not set up (publishing/config.ts). */
  ask: AskAnalytics | null;
  now(): number;
}

/** A day of the range: its views and clicks, and whether they are known (a day of the SQL API's, when it could not be read, is not). */
export interface Day { day: string; views: number; clicks: number; known: boolean }

/** The range's numbers. */
export interface Counts {
  today: string;
  /** The range's days, the first first. */
  days: Day[];
  /** The first day read from the SQL API: each day before it is the database's, counted by the rollup. */
  seam: string;
  /** Whether the SQL API was read: false when it failed, or the server has no token for it. */
  live: boolean;
  /** The known days' views and clicks. */
  views: number;
  clicks: number;
  /** Each list asked for, by its blob's value (OTHERS the database's rest of a day); null for one the SQL API alone has, and could not give. */
  lists: Partial<Record<List, Map<string, number> | null>>;
}

/** What the page shows: a page that is not live; one with no count kept at all yet; or the range's numbers. */
type StatsView =
  | { kind: "not-published" }
  | { kind: "no-views"; handle: string }
  | { kind: "counted"; handle: string; plan: Plan; range: Range; page: PageDocument; counts: Counts };

/**
 * The stats page of the signed-in `account`, on `plan`, for the range the address asks (`asked`, as
 * it came): its own page alone, found from its id; nothing asked of the counts for a page that is
 * not live; and "no views yet" only when nothing at all is counted of the page, the SQL API read.
 */
export async function statsOf(q: StatsQueries, account: { id: string }, plan: Plan, asked: unknown): Promise<StatsView> {
  const page = await q.page(account.id);
  if (!page?.handle || !page.live) return { kind: "not-published" };
  const range = rangeFor(plan, asked);
  const counts = await countsOf(q, page.id, range, listsOf(plan));
  if (counts.live && counts.views === 0 && counts.clicks === 0 && !(await q.ever(page.id))) return { kind: "no-views", handle: page.handle };
  return { kind: "counted", handle: page.handle, plan, range, page: page.live, counts };
}

/** The page's numbers over the `range` days to today (in UTC, by the server's clock): the links', and `lists`'. */
export async function countsOf(q: StatsQueries, pageId: string, range: Range, lists: readonly List[]): Promise<Counts> {
  const today = dayOf(q.now()), first = dayAfter(today, 1 - range), all = daysOf({ first, last: today });
  const noted = new Set(await q.counted(first, today));
  const seam = all.find((d) => !noted.has(d)) ?? dayAfter(today);
  const asked: List[] = ["links", ...lists];

  // the database, for the days before the seam
  const kept = async () => {
    if (seam <= first) return { days: [], lists: new Map<List, { key: string; count: number }[]>() };
    const last = dayAfter(seam, -1), withKept = asked.filter((l) => LISTS[l].kept !== null);
    const [days, ...found] = await Promise.all([q.byDay(pageId, first, last), ...withKept.map((l) => q.by(pageId, first, last, LISTS[l].kept!, READING.rowsAQuery))]);
    return { days: days as { day: string; views: number; clicks: number }[], lists: new Map(withKept.map((l, i) => [l, found[i]!])) };
  };
  // the SQL API, for the seam and every day after it; and the countries, which it alone has, over the range
  const live = async () => {
    if (!q.ask) return null;
    const ask = q.ask, open = seam <= today;
    try {
      const [days, ...found] = await Promise.all([
        open ? ask(daysQuery(seam, today, pageId)) : [],
        ...asked.map((l) => (LISTS[l].kept === null ? ask(listQuery(l, first, today, pageId)) : open ? ask(listQuery(l, seam, today, pageId)) : [])),
      ]);
      return { days: days!.map((r) => dayRow(r, seam, today)), lists: new Map(asked.map((l, i) => [l, found[i]!.map((r) => listRow(l, r))])) };
    } catch (e) {
      console.error(`stats: the counts from Analytics Engine could not be read: ${whatFailed(e)}`);
      return null;
    }
  };
  const [fromDb, fromApi] = await Promise.all([kept(), live()]);

  const each = new Map<string, { views: number; clicks: number }>(fromDb.days.map((d) => [d.day, { views: d.views, clicks: d.clicks }]));
  for (const r of fromApi?.days ?? []) {
    const d = each.get(r.day) ?? { views: 0, clicks: 0 };
    if (r.kind === "view") d.views += r.total; else d.clicks += r.total;
    each.set(r.day, d);
  }
  const days = all.map((day): Day => ({ day, views: each.get(day)?.views ?? 0, clicks: each.get(day)?.clicks ?? 0, known: day < seam || !!fromApi }));

  const counted: Counts["lists"] = {};
  for (const l of asked) {
    if (LISTS[l].kept === null && !fromApi) { counted[l] = null; continue; }
    const by = new Map<string, number>();
    for (const r of [...(fromDb.lists.get(l) ?? []), ...(fromApi?.lists.get(l) ?? [])]) by.set(r.key, (by.get(r.key) ?? 0) + r.count);
    counted[l] = by;
  }
  const sum = (k: "views" | "clicks") => days.reduce((s, d) => s + (d.known ? d[k] : 0), 0);
  return { today, days, seam, live: !!fromApi, views: sum("views"), clicks: sum("clicks"), lists: counted };
}
