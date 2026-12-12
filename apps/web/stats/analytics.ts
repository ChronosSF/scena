// Analytics Engine's datasets as the app reads them back, for the nightly rollup (rollup.ts), the
// stats page (read.ts) and /admin's speed for visitors (speed.ts, a span of its weeks): the days in
// UTC, as Analytics Engine stamps its points; the WHERE of a query, a span of days and the pages asked
// for, each held to its shape before anything is written into the text; a count as the SQL API writes
// one; and the devices the Worker writes. Lifted out of rollup.ts for item 18, so that both build their
// queries alike. docs/adr/0018-nightly-rollup.md, Decision 6; docs/adr/0019-stats-page.md;
// docs/adr/0020-speed-for-visitors.md

import { isId } from "@scena/edge/contract";
import { VIEWPORTS } from "@scena/scene/beacon";

export const DAY_MS = 86_400_000;
/** How many pages one query names at most: a query stays under 10 KiB, the most Cloudflare's SQL API pages give a statement (those of its general SQL API; Analytics Engine's say none). */
export const PAGES_A_QUERY = 200;

/** A moment's day in UTC, as Analytics Engine stamps its points: YYYY-MM-DD. */
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const startOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);
/** Whether `day` is one as this file writes it: YYYY-MM-DD, a date the calendar has. */
export const isDay = (day: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(startOf(day)) && dayOf(startOf(day)) === day;
/** The day `n` days after `day` (before it, for a negative `n`). */
export const dayAfter = (day: string, n = 1): string => dayOf(startOf(day) + n * DAY_MS);

/** The days from the first to the last, in their order. */
export function daysOf({ first, last }: { first: string; last: string }): string[] {
  const days: string[] = [];
  for (let at = startOf(first); at <= startOf(last); at += DAY_MS) days.push(dayOf(at));
  return days;
}

/**
 * A query's span of time: the days from `first` to `last`, whole, in UTC, each held to its shape (a
 * day of the calendar written YYYY-MM-DD); anything else throws before a query is made. The times'
 * weeks (speed.ts) are such a span, of every page.
 */
export function span(first: string, last: string): string {
  if (!isDay(first) || !isDay(last) || last < first) throw new Error("a day to count must be written YYYY-MM-DD");
  return `timestamp >= toDateTime('${first} 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('${dayAfter(last)} 00:00:00', 'Etc/UTC')`;
}

/**
 * A query's WHERE: the days from `first` to `last` (span), and the pages asked for, each held to its
 * shape (a page's id by the UUID rule, one query's worth); anything else throws before a query is made.
 */
export function where(first: string, last: string, pageIds: readonly string[]): string {
  const days = span(first, last);
  if (pageIds.length === 0 || pageIds.length > PAGES_A_QUERY || !pageIds.every(isId)) throw new Error("the pages to count must be pages' ids, one query's worth");
  return `WHERE ${days} AND index1 IN (${pageIds.map((id) => `'${id}'`).join(", ")})`;
}

/** A count as the SQL API writes one: a whole number, as a number or (a 64-bit one) as its digits. */
export function countOf(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^[0-9]{1,15}$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("Analytics Engine answered a count that is not one");
  return n;
}

/** The devices a view's point may name: the viewport's classes, as the Worker writes them. */
export const DEVICES: ReadonlySet<string> = new Set<string>(VIEWPORTS.map(([name]) => name));
