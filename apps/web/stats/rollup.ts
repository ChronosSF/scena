// The nightly rollup (plan §5 and §6.4, issue 32): each day's data points in Analytics Engine
// (the edge Worker's, one a beacon: apps/edge/src/worker.ts), grouped by page, link, device and
// referrer's host by the SQL API itself, and kept in page_stats_daily (packages/db, stats.ts) after
// the points have gone (three months). The nightly job's third part (app/nightly/route.ts), after the
// links and the deletions, with the time they leave; or one day, named, by the same route and secret.
// This file is given the database's queries and the SQL API rather than a database and the network,
// so that each rule is tested without them (test/stats.test.ts), as publishing/takedown.ts is.
// docs/adr/0018-nightly-rollup.md
//
// - **Which days.** Each day is counted once it has been over for ROLLUP.lateMs, by which time
//   Analytics Engine has every point of it, and then noted as counted. A run counts every day not
//   noted yet among the ROLLUP.backDays latest, the oldest first: a night the job did not run is
//   counted the next night, and a day whose points are nearest to going is counted first.
// - **What a count is.** A day's counts are set, never added to: a page's rows of the day are replaced
//   whole by what the SQL API has now (setDayCounts), so a day counted again holds the same, and a
//   row an earlier count wrote that this one does not find is gone. A count is the sum of the points'
//   _sample_interval, never how many points: Analytics Engine keeps one point for many when many come
//   for one page at once.
// - **Which pages.** Only pages that exist, every one ever published (pagesCounted), named in the
//   query by their ids, ROLLUP.pagesAQuery at a time: a point whose id names no page is never asked
//   for, and the database keeps no row of a page that is not there.
// - **A bound.** Anyone can post beacons for a page's ids, with any well-formed referrer and any
//   slot, so how many groups a page's day has is in a stranger's hands. A day keeps a page's
//   ROLLUP.kept largest groups of views (by device and referrer) and of clicks (by link), and counts
//   the rest together (OTHERS), by device for the views; and one answer holds ROLLUP.rowsAQuery
//   groups of its pages at most, the largest. The totals by page, kind and device are asked for on
//   their own, so that what is not kept by name is still counted, and a day's totals are whole.
// - **Instagram's and TikTok's views are always kept by name** (item 23b): Gate 1's "Still in a
//   bio" looks for a view from one of their hosts (view.ts, BIO_HOSTS), and a stranger's flood of
//   made-up referrers must not fold one into OTHERS. They are asked for on their own too (bioQuery),
//   a page's eight hosts and three devices at most, and kept beside the ROLLUP.kept largest, never
//   counted among them. docs/adr/0024-gate-numbers.md, Decision 1
// - **The query's text** is ours alone: the dataset's name and the columns from the edge's contract
//   (DATASET, BLOBS by place), the day and the pages' ids held to their shapes. Nothing the dataset
//   holds goes into it; what it answers is held to the rules the Worker wrote it by before it is kept.

import { OTHERS, type DayCount } from "@scena/db";
import { DATASET, blobColumn, isHost } from "@scena/edge/contract";
import { isSafeId } from "@scena/scene";
import { whatFailed } from "../drafts/save.ts";
import type { AskAnalytics } from "../publishing/outside.ts";
import { DAY_MS, DEVICES, PAGES_A_QUERY, countOf, dayOf, daysOf, where } from "./analytics.ts";
import { BIO_HOSTS } from "./view.ts";

// the hosts are this repository's constants, written into a query as they are: each held to the referrer's rule first
if (!BIO_HOSTS.every((h) => h !== "" && isHost(h))) throw new Error("BIO_HOSTS holds something that is not a host");
const BIO = new Set(BIO_HOSTS);

/** How the rollup counts. */
export const ROLLUP = {
  /**
   * How long after a day's end it is counted: Analytics Engine writes a point a little after the
   * beacon (Cloudflare does not say how long; seconds to minutes), so two hours leave it whole, and
   * the job's run at 03:00 UTC counts the day before.
   */
  lateMs: 2 * 3_600_000,
  /** How many of the latest days a run looks back over for one not counted: Analytics Engine keeps a point three months, and a day nearer that edge may have lost some. */
  backDays: 80,
  /** How many pages one query names (analytics.ts). */
  pagesAQuery: PAGES_A_QUERY,
  /** How many groups one answer holds at most, the largest first: what is beyond them is counted with the rest. */
  rowsAQuery: 10_000,
  /** How many of a page's day's groups of views, and of clicks, are kept by name, the largest; the rest are counted together (OTHERS). */
  kept: 100,
} as const;

/** The days a run at `now` may count: from the first to the last, the latest being the last that has been over for ROLLUP.lateMs. */
export function countable(now: number): { first: string; last: string } {
  const last = Math.floor((now - ROLLUP.lateMs) / DAY_MS) * DAY_MS - DAY_MS;
  return { first: dayOf(last - (ROLLUP.backDays - 1) * DAY_MS), last: dayOf(last) };
}

/**
 * The day the manual run names, if it is one a run at `now` may count (countable), or null: the
 * run's own string for it, never the one given, so that what reaches a query's text and a log line
 * is what this file wrote.
 */
export const dayNamed = (asked: string, now: number): string | null => daysOf(countable(now)).find((day) => day === asked) ?? null;

/** One of a day's groups as the SQL API answers it, held to the rules the Worker writes a point by. */
interface Group { page: string; kind: "view" | "click"; slot: string; referrer: string; device: string; total: number }

/**
 * The day's groups of `pageIds`, as one query: by the page (the point's one index, which Analytics
 * Engine samples and filters by), the kind, the link's slot, the referrer's host and the device, each
 * column named by its place in BLOBS; each group's count the sum of its points' _sample_interval; the
 * largest first, and no more than ROLLUP.rowsAQuery.
 */
export function groupsQuery(day: string, pageIds: readonly string[]): string {
  return [
    `SELECT index1 AS page, ${blobColumn("kind")} AS kind, ${blobColumn("slot")} AS slot, ${blobColumn("referrer")} AS referrer, ${blobColumn("device")} AS device, SUM(_sample_interval) AS total`,
    `FROM ${DATASET}`,
    where(day, day, pageIds),
    "GROUP BY page, kind, slot, referrer, device",
    "ORDER BY total DESC, page, kind, slot, referrer, device",
    `LIMIT ${ROLLUP.rowsAQuery}`,
    "FORMAT JSON",
  ].join(" ");
}

/**
 * The day's views of `pageIds` from Instagram's and TikTok's hosts (BIO_HOSTS), as groups of the same
 * columns as groupsQuery's: a page's eight hosts and three devices at most, whatever was posted, so
 * no limit; kept by name beside the largest (rowsOf).
 */
export function bioQuery(day: string, pageIds: readonly string[]): string {
  return [
    `SELECT index1 AS page, ${blobColumn("kind")} AS kind, ${blobColumn("slot")} AS slot, ${blobColumn("referrer")} AS referrer, ${blobColumn("device")} AS device, SUM(_sample_interval) AS total`,
    `FROM ${DATASET}`,
    `${where(day, day, pageIds)} AND ${blobColumn("kind")} = 'view' AND ${blobColumn("referrer")} IN (${BIO_HOSTS.map((h) => `'${h}'`).join(", ")})`,
    "GROUP BY page, kind, slot, referrer, device",
    "FORMAT JSON",
  ].join(" ");
}

/** The day's totals of `pageIds`, by page, kind and device: four a page at most, whatever was posted. */
export function totalsQuery(day: string, pageIds: readonly string[]): string {
  return [
    `SELECT index1 AS page, ${blobColumn("kind")} AS kind, ${blobColumn("device")} AS device, SUM(_sample_interval) AS total`,
    `FROM ${DATASET}`,
    where(day, day, pageIds),
    "GROUP BY page, kind, device",
    "FORMAT JSON",
  ].join(" ");
}

/** A row of an answer, as a group of one of the pages asked for, held to the Worker's rules for a point: a view has no slot, a device and a referrer's host or none; a click a slot and neither. Throws for anything else, so that nothing is kept of an answer that is not what the Worker wrote. */
function groupOf(row: Record<string, unknown>, asked: ReadonlySet<string>): Group {
  const { page, kind, slot, referrer, device } = row;
  if (typeof page !== "string" || !asked.has(page)) throw new Error("Analytics Engine answered a page that was not asked for");
  const total = countOf(row.total);
  if (kind === "view" && slot === "" && typeof device === "string" && DEVICES.has(device) && typeof referrer === "string" && isHost(referrer)) return { page, kind, slot, referrer, device, total };
  if (kind === "click" && isSafeId(slot) && device === "" && referrer === "") return { page, kind, slot, referrer, device, total };
  throw new Error("Analytics Engine answered a group the Worker does not write");
}

/** A row of the totals' answer, held to the same rules: a view's total by its device, a click's with none. */
function totalOf(row: Record<string, unknown>, asked: ReadonlySet<string>): Pick<Group, "page" | "kind" | "device" | "total"> {
  const { page, kind, device } = row;
  if (typeof page !== "string" || !asked.has(page)) throw new Error("Analytics Engine answered a page that was not asked for");
  const total = countOf(row.total);
  if ((kind === "view" && typeof device === "string" && DEVICES.has(device)) || (kind === "click" && device === "")) return { page, kind, device, total };
  throw new Error("Analytics Engine answered a total the Worker does not write");
}

const keyOf = (g: Pick<Group, "kind" | "device">) => `${g.kind} ${g.device}`;
/** The order groups are kept in: the largest first, then by what they are, so that a count is the same however the answer was ordered. */
const larger = (a: Group, b: Group) => b.total - a.total || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0)
  || (a.referrer < b.referrer ? -1 : a.referrer > b.referrer ? 1 : 0) || (a.device < b.device ? -1 : a.device > b.device ? 1 : 0);

/**
 * A page's rows of the day, from its groups and its totals by kind and device: its views from
 * Instagram's and TikTok's hosts by name, whatever else; its ROLLUP.kept largest other groups of
 * views, and of clicks, by name; and, for each kind and device, what its totals hold beyond them,
 * counted together under OTHERS (in a view's referrer, a click's slot).
 */
function rowsOf(pageId: string, groups: readonly Group[], totals: ReadonlyMap<string, number>): DayCount[] {
  const rows: DayCount[] = [], left = new Map(totals), taken = { view: 0, click: 0 };
  for (const g of [...groups].sort(larger)) {
    if (!(g.kind === "view" && BIO.has(g.referrer)) && taken[g.kind]++ >= ROLLUP.kept) continue;
    rows.push({ pageId, slotId: g.slot, device: g.device, referrerHost: g.referrer, count: g.total });
    left.set(keyOf(g), (left.get(keyOf(g)) ?? 0) - g.total);
  }
  for (const [key, count] of left) {
    const [kind, device = ""] = key.split(" ");
    if (count > 0) rows.push({ pageId, slotId: kind === "view" ? "" : OTHERS, device, referrerHost: kind === "view" ? OTHERS : "", count });
  }
  return rows;
}

/** The rows of `day` for `pageIds`, one query's worth of pages: their groups, the largest by name, their views from Instagram and TikTok, and their totals, from the SQL API. */
export async function countBatch(ask: AskAnalytics, day: string, pageIds: readonly string[]): Promise<DayCount[]> {
  const asked = new Set(pageIds);
  const groups = new Map<string, Map<string, Group>>(), totals = new Map<string, Map<string, number>>();
  // the three asked at once, so that a batch takes one query's time at most (publishing/takedown.ts, NIGHTLY)
  const [largest, bio, all] = await Promise.all([ask(groupsQuery(day, pageIds)), ask(bioQuery(day, pageIds)), ask(totalsQuery(day, pageIds))]);
  // a group in both answers is one group: the two queries read the same points
  for (const row of [...largest, ...bio]) {
    const g = groupOf(row, asked), page = groups.get(g.page) ?? new Map<string, Group>();
    page.set(JSON.stringify([g.kind, g.slot, g.referrer, g.device]), g);
    groups.set(g.page, page);
  }
  for (const row of all) {
    const t = totalOf(row, asked), page = totals.get(t.page) ?? new Map<string, number>();
    page.set(keyOf(t), (page.get(keyOf(t)) ?? 0) + t.total);
    totals.set(t.page, page);
  }
  return [...new Set([...groups.keys(), ...totals.keys()])].flatMap((page) => rowsOf(page, [...(groups.get(page)?.values() ?? [])], totals.get(page) ?? new Map()));
}

/** What the counts' part needs: the database's queries, Analytics Engine's SQL API, and a clock. */
export interface CountQueries {
  /** The pages that could have counts, every one ever published (packages/db, pagesCounted). */
  pages(): Promise<string[]>;
  /** Of the days from the first to the last, those counted already (packages/db, daysCounted). */
  counted(first: string, last: string): Promise<string[]>;
  /** Sets a day's counts of some pages, their rows of the day replaced (packages/db, setDayCounts). */
  set(input: { day: string; pageIds: readonly string[]; rows: readonly DayCount[] }): Promise<number>;
  /** Notes a day as counted for every page (packages/db, noteDayCounted). */
  done(day: string): Promise<void>;
  /** Analytics Engine's SQL API (publishing/outside.ts, analyticsOf), or null where counting is not set up (publishing/config.ts). */
  ask: AskAnalytics | null;
  now(): number;
}

/** What the counts' part did, in numbers: days counted for every page, and days due that wait for the next run (not reached in time, or that could not be read or written). */
export interface Counted {
  days: number;
  waiting: number;
}

/** The days a run counts at `now`: those it may count (countable) and not counted yet, the oldest first. */
async function daysDue(q: Pick<CountQueries, "counted">, now: number): Promise<string[]> {
  const window = countable(now), done = new Set(await q.counted(window.first, window.last));
  return daysOf(window).filter((day) => !done.has(day));
}

/**
 * The counts' part of a run: each day due (or the one `day` named, counted again whether or not it
 * was), every page that could have counts, one query's worth at a time, while there is time
 * (`inTime`); a day is noted as counted once every page of it is. A day that could not be read or
 * written is logged, naming nothing but the day, and waits for the next run, which counts it whole;
 * what was set of it stands, and is set again then.
 */
export async function countDays(q: CountQueries, ask: AskAnalytics, inTime: () => boolean, day?: string): Promise<Counted> {
  const run: Counted = { days: 0, waiting: 0 };
  const days = day === undefined ? await daysDue(q, q.now()) : [day];
  if (days.length === 0) return run;
  const pageIds = await q.pages();
  for (const [i, d] of days.entries()) {
    if (!inTime()) { run.waiting += days.length - i; break; }
    try {
      let whole = true;
      for (let at = 0; at < pageIds.length; at += ROLLUP.pagesAQuery) {
        if (!inTime()) { whole = false; break; }
        const batch = pageIds.slice(at, at + ROLLUP.pagesAQuery);
        await q.set({ day: d, pageIds: batch, rows: await countBatch(ask, d, batch) });
      }
      if (whole) { await q.done(d); run.days++; } else run.waiting++;
    } catch (e) {
      run.waiting++;
      console.error(`nightly: the counts of ${d} could not be made, and wait for the next run: ${whatFailed(e)}`);
    }
  }
  return run;
}
