// /admin's "Speed for visitors" (sheet AC, approved by the founder on 11 December 2026; plan §9.2,
// Gate 1; issue 35): how fast published pages were for the people who opened them, by the week,
// from the two times each load sends as it is first hidden (packages/renderer/runtime/runtime.ts),
// which the edge Worker writes to a dataset of their own (SPEED_DATASET, @scena/edge/contract). The
// weeks, the two queries as they are sent to the SQL API, the answers held to what the Worker
// writes, and what the section shows, each drawn word to the letter of
// tools/out/approved-design/mock-perf.body.html. Plain TypeScript, so that each rule is tested
// without a page (test/speed.test.ts). docs/adr/0020-speed-for-visitors.md
//
// - **The weeks.** The eight latest in UTC, Monday to Sunday, this one last; the facts are the last
//   full week's. Asked for by Analytics Engine's toStartOfWeek (Monday first, its reference says),
//   inside the app's own Mondays, and each week it answers held to one of those.
// - **What a number is.** The 75th percentile of a week's points, each weighted by its
//   _sample_interval (quantileExactWeighted), as Analytics Engine keeps one point for many; a week's
//   loads the sum of the sample intervals, never the number of points; INP over the loads that had a tap or a key
//   alone (the Worker writes 0 for a load with none). Every page's loads together, whatever page they
//   name: nothing tells pages, or screens, apart here.
// - **A mark never disagrees with its number.** A target is met when the number as shown is under
//   it: "2.5 s" is not under 2.5 s, whatever the milliseconds behind it.

import { SPEED_DATASET, doubleColumn, isTime } from "@scena/edge/contract";
import { GATE, WORDS, type Fact } from "../activation/funnel.ts";
import type { AskAnalytics } from "../publishing/outside.ts";
import { countOf, dayAfter, dayOf, span } from "./analytics.ts";
import { date, n, shortDay } from "./messages.ts";

/** A time to draw, in tenths of a second, rounded half up from whole milliseconds: what "1.8 s" shows. */
const tenths = (ms: number) => Math.round(ms / 100);
/** A time to respond, in tens of milliseconds, rounded half up: what "120 ms" shows. */
const tens = (ms: number) => Math.round(ms / 10);
/** A time to draw as the sheet writes it: seconds, with one decimal ("1.8 s"). */
export const seconds = (ms: number): string => `${Math.floor(tenths(ms) / 10)}.${tenths(ms) % 10} s`;
/** A time to respond as the sheet writes it: milliseconds, to the nearest ten ("120 ms"); a second or more with its thousands ("1,250 ms"), which the sheet does not draw and the founder approved on 11 December 2026 ("Approve"). */
export const millis = (ms: number): string => `${n(tens(ms) * 10)} ms`;

const LONG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export const SPEED = {
  title: "Speed for visitors",
  /** The facts' week, beside the heading. */
  week: (monday: string) => `Week of ${LONG.format(date(monday))}`,
  about: "How fast published pages were for the people who opened them. LCP is the time until the largest part of the page is drawn. INP is the slowest response to a tap or a key. Three loads in four were at least this fast.",
  lcp: "LCP, 75th percentile",
  inp: "INP, 75th percentile",
  lcpTarget: `Gate 1 asks for under ${seconds(GATE.lcpMs)}`,
  inpTarget: `Gate 1 asks for under ${millis(GATE.inpMs)}`,
  table: { week: "Week of", loads: "Loads", lcp: "LCP", inp: "INP", now: "This week, so far" },
  closing: "A week runs from Monday to Sunday, UTC. Only browsers that can measure these report them, and a load with no tap or key has no INP. Kept for three months.",
  /** Nothing measured in any of the weeks, in the tally's style. */
  nothing: "No page loads measured yet.",
  /** Activation's own, as Message draws it: the SQL API failed, or the server has no token for it. */
  unread: WORDS.failed,
  /** A number there is nothing to go by for, Activation's. */
  none: WORDS.none,
} as const;

/** How many weeks the section shows: the eight latest, this one last. */
export const WEEKS = 8;
/** The 75th percentile, as the queries ask for it: three loads in four at least this fast. */
const P75 = 0.75;

/** The Monday of `day`'s week in UTC: a week runs from Monday to Sunday. */
export const mondayOf = (day: string): string => dayAfter(day, -((date(day).getUTCDay() + 6) % 7));

/** The weeks shown at `now`, by their Mondays: the eight latest in UTC, the oldest first, this week last. */
export function weeksAt(now: number): string[] {
  const monday = mondayOf(dayOf(now));
  return Array.from({ length: WEEKS }, (_, k) => dayAfter(monday, 7 * (k + 1 - WEEKS)));
}

/** The span of the weeks, from the first Monday to the Sunday after the last, in the app's own days (analytics.ts, span). */
const weeksSpan = (weeks: readonly string[]) => span(weeks[0]!, dayAfter(weeks.at(-1)!, 6));

/**
 * The weeks' loads and LCP, as one query: by the week (toStartOfWeek, Monday first, in UTC, as
 * Analytics Engine stamps its points), the loads the sum of the points' _sample_interval, the LCP the
 * 75th percentile of the first double, each point weighted by its _sample_interval; the columns
 * named by their places in DOUBLES, the dataset by SPEED_DATASET.
 */
export function loadsQuery(weeks: readonly string[]): string {
  return [
    `SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads, quantileExactWeighted(${P75})(${doubleColumn("lcp")}, _sample_interval) AS lcp`,
    `FROM ${SPEED_DATASET}`,
    `WHERE ${weeksSpan(weeks)}`,
    "GROUP BY week",
    "FORMAT JSON",
  ].join(" ");
}

/** The weeks' INP, as one query: the 75th percentile of the second double, weighted the same, over the loads that had a tap or a key alone (an INP above nothing: the Worker writes 0 for none). */
export function inpQuery(weeks: readonly string[]): string {
  return [
    `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(${P75})(${doubleColumn("inp")}, _sample_interval) AS inp`,
    `FROM ${SPEED_DATASET}`,
    `WHERE ${weeksSpan(weeks)} AND ${doubleColumn("inp")} > 0`,
    "GROUP BY week",
    "FORMAT JSON",
  ].join(" ");
}

/** A row's week: one of the Mondays asked for, as the SQL API writes toStartOfWeek's time ("2026-11-30 00:00:00", its reference's own form), or as that day alone. */
function weekOf(v: unknown, asked: ReadonlySet<string>): string {
  if (typeof v === "string" && asked.has(v.slice(0, 10)) && (v.length === 10 || v.slice(10) === " 00:00:00")) return v.slice(0, 10);
  throw new Error("Analytics Engine answered a week that was not asked for");
}

/** A percentile of times as the SQL API answers it: one of the times the Worker keeps (isTime), as a number or its digits. */
function timeOf(v: unknown): number {
  const t = typeof v === "string" && /^[0-9]{1,5}$/.test(v) ? Number(v) : v;
  if (!isTime(t)) throw new Error("Analytics Engine answered a time that is not one");
  return t;
}

/** A week: its Monday, its loads, and the 75th percentile of each time, null where it has none. */
export interface Week { monday: string; loads: number; lcp: number | null; inp: number | null }

/**
 * The weeks at `now`, from the SQL API: two queries, each answer held to what the Worker writes (a
 * week asked for, once; a count; a time it keeps), anything else thrown, so that nothing of an
 * answer that is not one is shown. A week with no load is none, whatever the second answer says of
 * it (a point written between the two queries).
 */
export async function speedOf(ask: AskAnalytics, now: number): Promise<Week[]> {
  const weeks = weeksAt(now), asked = new Set(weeks);
  const [loads, inps] = await Promise.all([ask(loadsQuery(weeks)), ask(inpQuery(weeks))]);
  const each = new Map<string, Week>(weeks.map((monday) => [monday, { monday, loads: 0, lcp: null, inp: null }]));
  for (const row of loads) {
    const w = each.get(weekOf(row.week, asked))!;
    if (w.loads) throw new Error("Analytics Engine answered a week twice");
    w.loads = countOf(row.loads);
    w.lcp = timeOf(row.lcp);
  }
  for (const row of inps) {
    const w = each.get(weekOf(row.week, asked))!;
    if (w.inp !== null) throw new Error("Analytics Engine answered a week twice");
    w.inp = timeOf(row.inp);
  }
  return weeks.map((monday) => { const w = each.get(monday)!; return w.loads ? w : { ...w, inp: null }; });
}

/** A target, and whether a time is under it as both are shown: the same rounding on each side, so that the mark never disagrees with the number. */
const under = (ms: number, target: number, shown: (ms: number) => number) => shown(ms) < shown(target);

/** A fact of the last full week: its time as the sheet writes it and Gate 1's target, met or not; with nothing to go by, "–" and the target said quietly. */
function factOf(title: string, ms: number | null, target: string, gate: number, as: (ms: number) => string, shown: (ms: number) => number): Fact {
  return ms === null ? { title, value: SPEED.none, target, met: null } : { title, value: as(ms), target, met: under(ms, gate, shown) };
}

/** What the section shows: nothing measured in any of the weeks; or the last full week's two facts and the weeks as a table. */
export type SpeedView =
  | { kind: "nothing" }
  | { kind: "weeks"; week: string; facts: [Fact, Fact]; rows: { week: string; loads: string; lcp: string; inp: string }[] };

/** The section of `weeks` (speedOf's, the oldest first, this week last). */
export function speedView(weeks: readonly Week[]): SpeedView {
  if (weeks.every((w) => w.loads === 0)) return { kind: "nothing" };
  const last = weeks.at(-2)!, dash = (v: number | null, as: (v: number) => string) => (v === null ? SPEED.none : as(v));
  return {
    kind: "weeks",
    week: SPEED.week(last.monday),
    facts: [factOf(SPEED.lcp, last.lcp, SPEED.lcpTarget, GATE.lcpMs, seconds, tenths), factOf(SPEED.inp, last.inp, SPEED.inpTarget, GATE.inpMs, millis, tens)],
    rows: weeks.map((w, i) => ({
      week: i === weeks.length - 1 ? SPEED.table.now : shortDay(w.monday),
      loads: w.loads ? n(w.loads) : SPEED.none, lcp: dash(w.lcp, seconds), inp: dash(w.inp, millis),
    })),
  };
}
