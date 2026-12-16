// /admin's "Speed for visitors" (stats/speed.ts; docs/adr/0020-speed-for-visitors.md): its words, to
// the letter of sheet AC; the weeks, in UTC, Monday first; the two queries as they are sent, built
// from the edge's contract; the stand-in's meaning of what they ask (tools/outside.ts), and its
// refusals; the answers held to what the Worker writes; the numbers as the sheet writes them, and a
// target's mark that never disagrees with its number; nothing measured, and nothing to go by; and
// the times kept apart from the counts, so that the nightly rollup and the stats page are as they
// were with a load's times written beside them. The section in Chrome is in tools/speed-checks.ts.
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { DATASET, SPEED_DATASET, TIME_MAX } from "@scena/edge/contract";
import { PIA_PAGE } from "@scena/scenes";
import { memoryStore, startOutside, type StandIns, type Timing } from "../../../tools/outside.ts";
import { GATE, WORDS } from "../activation/funnel.ts";
import { readCountingConfig } from "../publishing/config.ts";
import { analyticsOf, type AskAnalytics } from "../publishing/outside.ts";
import { countsOf, type StatsQueries } from "../stats/read.ts";
import { countBatch } from "../stats/rollup.ts";
import { SPEED, WEEKS, inpQuery, loadsQuery, millis, mondayOf, seconds, speedOf, speedView, weeksAt, type Week } from "../stats/speed.ts";
import { point } from "./stand-ins.ts";

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const H = 3_600_000;
/** Friday 11 December 2026, 15:00 UTC: the sheet's today. */
const NOW = Date.UTC(2026, 11, 11, 15);
const at = (day: string, hour = 12) => Date.parse(`${day}T00:00:00Z`) + hour * H;
/** A load's times as the Worker writes them, written at `when`, standing for `sampleInterval` loads when given. */
const timing = (when: number, lcp: number, inp = 0, sampleInterval?: number, page = A): Timing => ({ at: new Date(when), indexes: [page], doubles: [lcp, inp], ...(sampleInterval ? { sampleInterval } : {}) });

let stand: StandIns, ask: AskAnalytics;
beforeAll(async () => {
  stand = await startOutside(memoryStore().store);
  const setup = readCountingConfig(stand.env);
  if (!setup?.ok) throw new Error("the stand-in's configuration is not one");
  ask = analyticsOf(setup.config);
});
afterAll(async () => { await stand?.close(); });
afterEach(() => { stand.points.length = 0; stand.speed.length = 0; stand.fail.analytics = undefined; });

describe("what is said (stats/speed.ts), to the letter of sheet AC", () => {
  test("the drawn words: the heading, the week beside it, the sentence under it, the two facts and their targets, the table, the closing note, nothing measured, and Activation's own when not read", () => {
    expect(SPEED.title).toBe("Speed for visitors");
    expect([SPEED.week("2026-11-30"), SPEED.week("2026-11-02"), SPEED.week("2026-12-28")]).toEqual(["Week of 30 November", "Week of 2 November", "Week of 28 December"]);
    expect(SPEED.about).toBe("How fast published pages were for the people who opened them. LCP is the time until the largest part of the page is drawn. INP is the slowest response to a tap or a key. Three loads in four were at least this fast.");
    expect([SPEED.lcp, SPEED.inp, SPEED.lcpTarget, SPEED.inpTarget]).toEqual(["LCP, 75th percentile", "INP, 75th percentile", "Gate 1 asks for under 2.5 s", "Gate 1 asks for under 200 ms"]);
    expect(SPEED.table).toEqual({ week: "Week of", loads: "Loads", lcp: "LCP", inp: "INP", now: "This week, so far" });
    expect(SPEED.closing).toBe("A week runs from Monday to Sunday, UTC. Only browsers that can measure these report them, and a load with no tap or key has no INP. Kept for three months.");
    expect(SPEED.nothing).toBe("No page loads measured yet.");
    expect([SPEED.unread, SPEED.none]).toEqual(["The numbers could not be read just now. Reload the page to try again.", "–"]);
    expect([SPEED.unread, SPEED.none]).toEqual([WORDS.failed, WORDS.none]);
    // Gate 1's targets, beside Activation's (plan §9.2)
    expect(GATE).toMatchObject({ share: 0.6, minutes: 15, lcpMs: 2500, inpMs: 200 });
  });

  test("the numbers as the sheet writes them: a time to draw in seconds with one decimal, a time to respond in milliseconds to the nearest ten, each rounded half up from whole milliseconds; a second or more with its thousands", () => {
    expect([1790, 1749, 1750, 1840, 2210, 2620, 950, 12_345, 59_999].map(seconds)).toEqual(["1.8 s", "1.7 s", "1.8 s", "1.8 s", "2.2 s", "2.6 s", "1.0 s", "12.3 s", "60.0 s"]);
    expect([122, 118, 125, 124, 208, 96, 1249, 59_999].map(millis)).toEqual(["120 ms", "120 ms", "130 ms", "120 ms", "210 ms", "100 ms", "1,250 ms", "60,000 ms"]);
  });
});

describe("the weeks (stats/speed.ts)", () => {
  test("a week runs from Monday to Sunday in UTC: each day's Monday, across a month's end and a year's", () => {
    expect(["2026-11-30", "2026-12-01", "2026-12-04", "2026-12-06", "2026-12-07", "2027-01-01", "2027-01-03", "2027-01-04"].map(mondayOf))
      .toEqual(["2026-11-30", "2026-11-30", "2026-11-30", "2026-11-30", "2026-12-07", "2026-12-28", "2026-12-28", "2027-01-04"]);
  });

  test("the eight latest weeks by their Mondays, the oldest first, this week last, by the server's clock in UTC: a second before Monday's midnight and at it", () => {
    expect(weeksAt(NOW)).toEqual(["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
    expect(WEEKS).toBe(8);
    expect([weeksAt(Date.UTC(2026, 11, 6, 23, 59, 59)).at(-1), weeksAt(Date.UTC(2026, 11, 7)).at(-1)]).toEqual(["2026-11-30", "2026-12-07"]);
  });
});

describe("the queries as they are sent (stats/speed.ts)", () => {
  const SPAN = "WHERE timestamp >= toDateTime('2026-10-19 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-14 00:00:00', 'Etc/UTC')";
  test("the loads and the LCP by the week: toStartOfWeek, the loads the sum of _sample_interval, the 75th percentile weighted by it, from the times' own dataset, within the app's own Mondays; the INP the same, over the loads with an INP above nothing alone", () => {
    expect(loadsQuery(weeksAt(NOW))).toBe(`SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads, quantileExactWeighted(0.75)(double1, _sample_interval) AS lcp FROM scena_speed ${SPAN} GROUP BY week FORMAT JSON`);
    expect(inpQuery(weeksAt(NOW))).toBe(`SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double2, _sample_interval) AS inp FROM scena_speed ${SPAN} AND double2 > 0 GROUP BY week FORMAT JSON`);
    expect([SPEED_DATASET, DATASET]).toEqual(["scena_speed", "scena_beacons"]);
  });

  test("never count(), every quantile weighted by _sample_interval, and no column named by its place written by hand: speed.ts takes each from DOUBLES", () => {
    const source = readFileSync(new URL("../stats/speed.ts", import.meta.url), "utf8");
    expect(source.match(/\bdouble\d/g)).toBeNull();
    expect(source).not.toMatch(/count\(/i);
    for (const q of [loadsQuery(weeksAt(NOW)), inpQuery(weeksAt(NOW))]) {
      expect(q).not.toMatch(/count\(/i);
      expect(q.match(/quantile\w*\([^)]*\)\([^)]*\)/g)!.every((call) => /^quantileExactWeighted\(0\.75\)\(double[12], _sample_interval\)$/.test(call))).toBe(true);
    }
    expect(loadsQuery(weeksAt(NOW))).toContain("SUM(_sample_interval) AS loads");
  });

  test("the weeks are held to their shape before anything is written into the text: no query is made of one that is not a day of the calendar", () => {
    for (const weeks of [["2026-12-1"], ["2026-12-07' OR 1=1 --"], ["2026-02-30"], [""]]) for (const query of [loadsQuery, inpQuery]) expect(() => query(weeks), weeks[0]).toThrow();
    expect(() => loadsQuery(["2026-02-30"])).toThrow("a day to count must be written YYYY-MM-DD");
  });
});

describe("the stand-in for the SQL API (tools/outside.ts): what each new word means, and what it refuses", () => {
  test("toStartOfWeek(timestamp) is the Monday of the point's week in UTC, as the reference writes its time; the sum of the sample intervals; quantileExactWeighted, as ClickHouse works it out: the values in order, the first whose weights so far reach three quarters of them, rounded up; double2 > 0", async () => {
    stand.speed.push(
      // Sunday 6 December, a second before midnight UTC: the week of 30 November
      timing(Date.UTC(2026, 11, 6, 23, 59, 59), 100, 40), timing(at("2026-12-01"), 200), timing(at("2026-12-02"), 300, 80), timing(at("2026-12-03"), 400, 160),
      // Monday 7 December at midnight: this week; one point standing for three loads of 100 ms beside one of 900
      timing(Date.UTC(2026, 11, 7), 100, 0, 3), timing(at("2026-12-08"), 900, 0, 1),
    );
    const weeks = weeksAt(NOW), sorted = (rows: Record<string, unknown>[]) => [...rows].sort((a, b) => String(a.week).localeCompare(String(b.week)));
    expect(sorted(await ask(loadsQuery(weeks)))).toEqual([{ week: "2026-11-30 00:00:00", loads: "4", lcp: 300 }, { week: "2026-12-07 00:00:00", loads: "4", lcp: 100 }]);
    // over the loads with an INP alone: 40, 80, 160, the third of three reaching 3 of 3 × 0.75, rounded up
    expect(await ask(inpQuery(weeks))).toEqual([{ week: "2026-11-30 00:00:00", inp: 160 }]);
    // the points of the beacons' dataset are not the times', nor the other way about
    stand.points.push(point(at("2026-12-08"), { page: A, kind: "view", device: "phone" }));
    expect((await ask(loadsQuery(weeks))).length).toBe(2);
  });

  test("refused, as a query the stand-in does not take: a quantile not weighted, or weighted by anything but _sample_interval, another quantile, a week another way, a double compared but by >, a double the points do not have, or the times asked of the beacons' dataset", async () => {
    stand.speed.push(timing(at("2026-12-08"), 900, 120));
    stand.points.push(point(at("2026-12-08"), { page: A, kind: "view", device: "phone" }));
    const W = "WHERE timestamp >= toDateTime('2026-10-19 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-14 00:00:00', 'Etc/UTC')";
    for (const query of [
      `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double1) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double1, double2) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileExact(0.75)(double1) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantile(0.75)(double1) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(1.5)(double1, _sample_interval) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileWeighted(0.75, double1, _sample_interval) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp, 1) AS week, SUM(_sample_interval) AS loads FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toMonday(timestamp) AS week, SUM(_sample_interval) AS loads FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads FROM scena_speed ${W} AND double2 >= 0 GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads FROM scena_speed ${W} AND blob2 > 0 GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double3, _sample_interval) AS lcp FROM scena_speed ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, quantileExactWeighted(0.75)(double1, _sample_interval) AS lcp FROM scena_beacons ${W} GROUP BY week FORMAT JSON`,
      `SELECT toStartOfWeek(timestamp) AS week, SUM(_sample_interval) AS loads FROM scena_times ${W} GROUP BY week FORMAT JSON`,
    ]) expect(await ask(query).then(() => "", (e: Error) => e.message), query).toBe("Analytics Engine answered 400");
  });
});

describe("the answers, held to what the Worker writes (stats/speed.ts, speedOf)", () => {
  /** A SQL API that answers the loads' query with `loads` and the INP's with `inps`. */
  const answering = (loads: Record<string, unknown>[], inps: Record<string, unknown>[] = []): AskAnalytics => async (query) => (query.includes(" AS inp ") ? inps : loads);

  test("a week the SQL API does not answer has no load; one with loads and no INP has none; an INP of a week with no load is not shown; each week asked for once, its Monday as a time or a day", async () => {
    const weeks = await speedOf(answering([{ week: "2026-11-30 00:00:00", loads: "1204", lcp: 1790 }, { week: "2026-12-07", loads: 412, lcp: "1730" }], [{ week: "2026-11-30 00:00:00", inp: 122 }, { week: "2026-11-23 00:00:00", inp: 131 }]), NOW);
    expect(weeks.map((w) => [w.monday, w.loads, w.lcp, w.inp])).toEqual([
      ["2026-10-19", 0, null, null], ["2026-10-26", 0, null, null], ["2026-11-02", 0, null, null], ["2026-11-09", 0, null, null], ["2026-11-16", 0, null, null], ["2026-11-23", 0, null, null],
      ["2026-11-30", 1204, 1790, 122], ["2026-12-07", 412, 1730, null],
    ]);
  });

  test("anything the Worker does not write is an answer that could not be read: a week not asked for (a Sunday, one before the eight, a time not midnight, another form), a week twice, a count that is not one, a time of nothing, a minute or more, not whole, or not a number", async () => {
    const good = { week: "2026-11-30 00:00:00", loads: "3", lcp: 1790 };
    const wrong: [Record<string, unknown>[], Record<string, unknown>[]][] = [
      [[{ ...good, week: "2026-11-29 00:00:00" }], []], [[{ ...good, week: "2026-10-12 00:00:00" }], []], [[{ ...good, week: "2026-11-30 01:00:00" }], []], [[{ ...good, week: "2026-11-30T00:00:00Z" }], []], [[{ ...good, week: 1764460800 }], []],
      [[good, good], []], [[good], [{ week: good.week, inp: 120 }, { week: good.week, inp: 130 }]],
      [[{ ...good, loads: 0 }], []], [[{ ...good, loads: "1.5" }], []], [[{ ...good, loads: "-3" }], []],
      [[{ ...good, lcp: 0 }], []], [[{ ...good, lcp: TIME_MAX }], []], [[{ ...good, lcp: 1790.5 }], []], [[{ ...good, lcp: "1,790" }], []], [[{ ...good, lcp: null }], []],
      [[good], [{ week: good.week, inp: 0 }]], [[good], [{ week: good.week, inp: "abc" }]],
    ];
    for (const [loads, inps] of wrong) await expect(speedOf(answering(loads, inps), NOW), JSON.stringify([loads, inps])).rejects.toThrow(/^Analytics Engine answered /);
    // and the SQL API failing, as the stand-in fails
    stand.fail.analytics = 503;
    await expect(speedOf(ask, NOW)).rejects.toThrow("Analytics Engine answered 503");
  });

  test("end to end through the stand-in: the sheet's numbers, from points of every page together, a point standing for several loads", async () => {
    stand.speed.push(
      timing(at("2026-11-30"), 1790, 122, 900), timing(at("2026-12-02"), 1200, 0, 200, B), timing(at("2026-12-04"), 2100, 90, 104),
      timing(at("2026-12-08"), 1730, 112, 412),
    );
    const view = speedView(await speedOf(ask, NOW));
    if (view.kind !== "weeks") throw new Error(view.kind);
    expect(view.week).toBe("Week of 30 November");
    expect(view.facts).toEqual([
      { title: SPEED.lcp, value: "1.8 s", target: SPEED.lcpTarget, met: true },
      { title: SPEED.inp, value: "120 ms", target: SPEED.inpTarget, met: true },
    ]);
    expect(view.rows.map((r) => [r.week, r.loads, r.lcp, r.inp])).toEqual([
      ["19 Oct", "–", "–", "–"], ["26 Oct", "–", "–", "–"], ["2 Nov", "–", "–", "–"], ["9 Nov", "–", "–", "–"], ["16 Nov", "–", "–", "–"], ["23 Nov", "–", "–", "–"],
      ["30 Nov", "1,204", "1.8 s", "120 ms"], [SPEED.table.now, "412", "1.7 s", "110 ms"],
    ]);
  });
});

describe("what the section shows (stats/speed.ts, speedView)", () => {
  const week = (monday: string, loads: number, lcp: number | null, inp: number | null): Week => ({ monday, loads, lcp, inp });
  const weeksWith = (last: Week, now = week("2026-12-07", 0, null, null)) => [...weeksAt(NOW).slice(0, 6).map((m) => week(m, 0, null, null)), last, now];

  test("nothing measured in any of the eight weeks: one line, no facts, no table", () => {
    expect(speedView(weeksAt(NOW).map((m) => week(m, 0, null, null)))).toEqual({ kind: "nothing" });
  });

  test("nothing in the last full week but this one: the facts' week named, each \"–\" with its target said quietly; a week with loads and no tap or key, \"–\" for its INP", () => {
    const quiet = speedView(weeksWith(week("2026-11-30", 0, null, null), week("2026-12-07", 3, 1500, 90)));
    if (quiet.kind !== "weeks") throw new Error(quiet.kind);
    expect([quiet.week, quiet.facts]).toEqual(["Week of 30 November", [
      { title: SPEED.lcp, value: "–", target: SPEED.lcpTarget, met: null }, { title: SPEED.inp, value: "–", target: SPEED.inpTarget, met: null },
    ]]);
    expect(quiet.rows.slice(-2).map((r) => [r.loads, r.lcp, r.inp])).toEqual([["–", "–", "–"], ["3", "1.5 s", "90 ms"]]);
    const untapped = speedView(weeksWith(week("2026-11-30", 40, 1900, null)));
    if (untapped.kind !== "weeks") throw new Error(untapped.kind);
    expect([untapped.facts[1].value, untapped.facts[1].met, untapped.rows[6]!.inp]).toEqual(["–", null, "–"]);
  });

  test("a target's mark never disagrees with the number shown: met when the number as shown is under the target, at the edges and at every millisecond to five seconds", () => {
    const facts = (lcp: number, inp: number) => { const v = speedView(weeksWith(week("2026-11-30", 1, lcp, inp))); if (v.kind !== "weeks") throw new Error(v.kind); return v.facts; };
    const marks = (pairs: [number, number][]) => pairs.map(([lcp, inp]) => facts(lcp, inp).map((f) => [f.value, f.met]));
    expect(marks([[2449, 194], [2450, 195], [2460, 199], [2549, 204], [2551, 205], [1, 1]])).toEqual([
      [["2.4 s", true], ["190 ms", true]], [["2.5 s", false], ["200 ms", false]], [["2.5 s", false], ["200 ms", false]],
      [["2.5 s", false], ["200 ms", false]], [["2.6 s", false], ["210 ms", false]], [["0.0 s", true], ["0 ms", true]],
    ]);
    for (let ms = 1; ms <= 5000; ms++) {
      const [lcp, inp] = facts(ms, ms);
      expect(lcp.met, `${ms} ms: ${lcp.value}`).toBe(parseFloat(lcp.value) < 2.5);
      expect(inp.met, `${ms} ms: ${inp.value}`).toBe(Number(inp.value.replace(/[^0-9]/g, "")) < 200);
    }
  });
});

describe("the times kept apart from the counts (Decision 1): the nightly rollup and the stats page as they were, with a load's times beside them", () => {
  test("a day's rows of the rollup, and the stats page's days and lists, are the same with the times of the same pages and days written to their own dataset; the times in the beacons' dataset would not be read at all", async () => {
    stand.points.push(
      point(at("2026-12-10", 8), { page: A, kind: "view", referrer: "l.instagram.com", device: "phone" }, 3), point(at("2026-12-10", 9), { page: A, kind: "click", slot: "shop" }, 2),
      point(at("2026-12-11", 9), { page: A, kind: "view", referrer: "t.co", device: "tablet", country: "DE" }), point(at("2026-12-11", 10), { page: A, kind: "click", slot: "newsletter" }),
    );
    const q: StatsQueries = {
      page: async () => ({ id: A, handle: "pia", live: PIA_PAGE }), counted: async () => [], byDay: async () => [], by: async () => [], ever: async () => false, ask, now: () => NOW,
    };
    const read = async () => ({ rollup: await countBatch(ask, "2026-12-10", [A, B]), page: await countsOf(q, A, 7, ["sites", "screens", "countries"]) });
    const before = await read();
    stand.speed.push(timing(at("2026-12-10", 8), 1790, 120, 3), timing(at("2026-12-10", 9), 2400), timing(at("2026-12-11", 9), 1500, 80, 1, B));
    expect(await read()).toEqual(before);
    expect(before.rollup.length).toBeGreaterThan(0);
    expect(before.page.views).toBe(4);
    // were the times written to the beacons' dataset, the rollup would find a group the Worker does not write, and count nothing of the day
    stand.points.push(...(stand.speed as unknown as typeof stand.points));
    await expect(countBatch(ask, "2026-12-10", [A, B])).rejects.toThrow("Analytics Engine answered a group the Worker does not write");
  });
});
