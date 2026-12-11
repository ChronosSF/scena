// Each day's counts of a page (page_stats_daily), which the nightly rollup writes from Analytics
// Engine (apps/web/stats/rollup.ts), and the days it has counted (page_stats_days).
// docs/adr/0018-nightly-rollup.md
//
// - A day's counts are set, never added to: each time a day is counted, the rows of the pages it was
//   counted for are replaced whole, in one transaction, by what Analytics Engine has now; a row an
//   earlier count wrote that this one does not find is gone. So a day counted twice holds what it
//   held after the first, and a count that stops writes nothing of its own.
// - Only pages that exist are kept: rows of a page that is not there (an id no page has, or a page
//   deleted since the run read its list) are not written, and a deletion takes a page's rows with it.

import { and, asc, between, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { isUuid } from "./result.ts";
import { pageStatsDaily, pageStatsDays, pages } from "./schema.ts";

type Reader = Pick<Database, "select">;

/**
 * In place of a referrer's host or a link's slot: the rest of a page's views or clicks of the day,
 * beyond the largest that are kept, counted together. No host and no slot can be it.
 */
export const OTHERS = "*";

/** A page's count of the day for one link (a click's slot, "" for a view), device and referrer's host ("" for none). */
export interface DayCount {
  pageId: string;
  slotId: string;
  device: string;
  referrerHost: string;
  count: number;
}

/**
 * The pages that could have counts, by id, in their order: every page ever published, since a page's
 * ids are in its published files alone (an unpublished or taken-down page's still are, in browsers
 * and wherever its file was seen).
 */
export async function pagesCounted(db: Reader): Promise<string[]> {
  const rows = await db.select({ id: pages.id }).from(pages).where(ne(pages.status, "draft")).orderBy(asc(pages.id));
  return rows.map((r) => r.id);
}

/** Of the days given (YYYY-MM-DD), those already counted. */
export async function daysCounted(db: Reader, from: string, to: string): Promise<string[]> {
  const rows = await db.select({ day: pageStatsDays.day }).from(pageStatsDays).where(between(pageStatsDays.day, from, to)).orderBy(asc(pageStatsDays.day));
  return rows.map((r) => r.day);
}

/** How many rows one statement writes: a page's day is a couple of hundred rows at most, a run's batch tens of thousands. */
const AT_ONCE = 5000;

// The first of the two numbers that name a day's count lock (the second is the day's hash), apart
// from the publish locks, the handles' and the reports' (limits.ts, pages.ts, reports.ts) and from
// everything else in the database.
const COUNT_LOCKS = 0x636f756e; // "coun"

/**
 * Sets `day`'s counts of `pageIds`: their rows of the day are replaced by `rows`, in one transaction.
 * A row of a page not among them, or of one that is not there (deleted since the list was read), is
 * not written; the pages that are there are held (FOR KEY SHARE) until the commit, so that a deletion
 * waits for it and then takes their rows with them. A day is set by one transaction at a time (an
 * advisory lock on the day), so that two runs counting it at once (Vercel's Cron delivering a run
 * twice, or the day named by hand while the night's run is on it) both go through, one after the
 * other, rather than the second's rows meeting the first's. Answers how many rows were written.
 */
export async function setDayCounts(db: Database, input: { day: string; pageIds: readonly string[]; rows: readonly DayCount[] }): Promise<number> {
  const asked = input.pageIds.filter(isUuid);
  if (asked.length === 0) return 0;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${COUNT_LOCKS}, hashtext(${input.day}))`);
    const there = new Set((await tx.select({ id: pages.id }).from(pages).where(inArray(pages.id, asked)).for("key share")).map((r) => r.id));
    await tx.delete(pageStatsDaily).where(and(eq(pageStatsDaily.day, input.day), inArray(pageStatsDaily.pageId, asked)));
    const kept = input.rows.filter((r) => there.has(r.pageId)).map((r) => ({ ...r, day: input.day }));
    for (let i = 0; i < kept.length; i += AT_ONCE) await tx.insert(pageStatsDaily).values(kept.slice(i, i + AT_ONCE));
    return kept.length;
  });
}

/** Notes that `day` has been counted for every page; counted again, when. */
export async function noteDayCounted(db: Database, day: string): Promise<void> {
  await db.insert(pageStatsDays).values({ day }).onConflictDoUpdate({ target: pageStatsDays.day, set: { countedAt: sql`now()` } });
}

// What the stats page reads of one page (apps/web/stats/read.ts; docs/adr/0019-stats-page.md): its
// counts of the days from one day to another, both in, added up. A view's row is one whose slot is
// "", a click's one with a slot; OTHERS comes back as it is kept, for the reader to count as the rest.

const daily = pageStatsDaily;
const ofPage = (pageId: string, from: string, to: string) => and(eq(daily.pageId, pageId), between(daily.day, from, to));

/** A page's views and clicks of each day from `from` to `to` (YYYY-MM-DD), the first first; a day with neither is not there. */
export async function countsByDay(db: Reader, pageId: string, from: string, to: string): Promise<{ day: string; views: number; clicks: number }[]> {
  const views = sql<number>`coalesce(sum(${daily.count}) filter (where ${daily.slotId} = ''), 0)`.mapWith(Number);
  const clicks = sql<number>`coalesce(sum(${daily.count}) filter (where ${daily.slotId} <> ''), 0)`.mapWith(Number);
  return db.select({ day: daily.day, views, clicks }).from(daily).where(ofPage(pageId, from, to)).groupBy(daily.day).orderBy(asc(daily.day));
}

/** What a page's counts are added up by: its clicks by their link's slot, or its views by their referrer's host or their device. */
export type CountedBy = "link" | "referrer" | "device";

/** A page's counts from `from` to `to`, added up by `by`: the largest first (then by what they are), `limit` at most. */
export async function countsBy(db: Reader, pageId: string, from: string, to: string, by: CountedBy, limit: number): Promise<{ key: string; count: number }[]> {
  const key = by === "link" ? daily.slotId : by === "referrer" ? daily.referrerHost : daily.device;
  const count = sql<number>`sum(${daily.count})`.mapWith(Number);
  return db.select({ key, count }).from(daily).where(and(ofPage(pageId, from, to), by === "link" ? ne(daily.slotId, "") : eq(daily.slotId, "")))
    .groupBy(key).orderBy(desc(count), asc(key)).limit(limit);
}

/** Whether any count of a page is kept, of any day. */
export async function hasCounts(db: Reader, pageId: string): Promise<boolean> {
  return (await db.select({ one: sql`1` }).from(daily).where(eq(daily.pageId, pageId)).limit(1)).length > 0;
}
