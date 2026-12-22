// The stats page (docs/adr/0019-stats-page.md): its words, to the letter of sheets Y, Z, AA and AB;
// the plan (account/plan.ts); the range and its days, and the gate (stats/read.ts): Free sees seven
// days whatever is asked, and nothing is asked for a list it is not shown; which source each day is
// read from, and the seam, where no view is counted twice; the queries as they are sent, built from
// the edge's contract; the answers held to the Worker's rules; whose numbers, and the answers kept
// five minutes by their text; the lists (stats/view.ts): the shares as /admin writes them, the six
// largest sites and the five largest countries with the rest, the links on the page, gone from it,
// and nobody followed; and the chart (stats/chart.ts). The SQL API is the local stand-in
// (tools/outside.ts), which answers from data points as the Worker writes them. With DATABASE_URL,
// the whole of it on Postgres, the database's days counted by the nightly rollup itself: "the
// numbers match the rollup". The page in Chrome is in tools/stats-checks.ts.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { countsBy, countsByDay, daysCounted, getPageByUser, hasCounts, noteDayCounted, OTHERS, pagesCounted, setDayCounts, SUBSCRIPTION_STATUSES, type CountedBy, type Database, type Subscription, type SubscriptionStatus } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { planOf } from "../account/plan.ts";
import { percent } from "../activation/funnel.ts";
import { readCountingConfig } from "../publishing/config.ts";
import { publishedPage } from "../publishing/decide.ts";
import { analyticsOf, type AskAnalytics } from "../publishing/outside.ts";
import { linksShown, sceneOf } from "../publishing/rules.ts";
import { plot, stepFor, tickDays } from "../stats/chart.ts";
import { STATS, readoutDay, readoutSaid, shareOf, tableDay, tickLabel, word } from "../stats/messages.ts";
import { READING, countsOf, daysQuery, listQuery, listsOf, rangeFor, remembering, statsOf, type Counts, type StatsQueries } from "../stats/read.ts";
import { countDays, type CountQueries } from "../stats/rollup.ts";
import { countryRows, factsOf, linkRows, rowsOf, screenRows, siteOf, siteRows, SITES, tableOf } from "../stats/view.ts";
import { point, publishedOn } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const H = 3_600_000, DAY = 24 * H;
/** Friday 11 December 2026, 15:00 UTC: the sheets' today. */
const NOW = Date.UTC(2026, 11, 11, 15);
const at = (day: string, hour = 12) => Date.parse(`${day}T00:00:00Z`) + hour * H;
const days = (from: string, to: string) => { const out: string[] = []; for (let d = Date.parse(`${from}T00:00:00Z`); d <= Date.parse(`${to}T00:00:00Z`); d += DAY) out.push(new Date(d).toISOString().slice(0, 10)); return out; };

/** A row of page_stats_daily, as the database keeps it. */
type Kept = { day: string; slot: string; device: string; referrer: string; count: number };
const kv = (day: string, count: number, referrer = "", device = "phone"): Kept => ({ day, slot: "", device, referrer, count });
const kc = (day: string, count: number, slot: string): Kept => ({ day, slot, device: "", referrer: "", count });

/**
 * The database's queries as packages/db answers them, over `kept` (one page's rows) and the days
 * counted, each call noted in `asked` with the page it names; the SQL API `ask`; the clock at NOW.
 */
function queries(kept: Kept[], counted: string[], ask: AskAnalytics | null, pageId = A) {
  const asked: string[] = [];
  const mine = (id: string, from: string, to: string) => (id === pageId ? kept.filter((r) => r.day >= from && r.day <= to) : []);
  const q: StatsQueries = {
    page: async () => ({ id: pageId, handle: "pia", live: PIA_PAGE }),
    counted: async (first, last) => { asked.push(`counted ${first} ${last}`); return counted.filter((d) => d >= first && d <= last).sort(); },
    byDay: async (id, from, to) => {
      asked.push(`days ${id} ${from} ${to}`);
      const by = new Map<string, { day: string; views: number; clicks: number }>();
      for (const r of mine(id, from, to)) { const d = by.get(r.day) ?? { day: r.day, views: 0, clicks: 0 }; if (r.slot === "") d.views += r.count; else d.clicks += r.count; by.set(r.day, d); }
      return [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    },
    by: async (id, from, to, by: CountedBy, limit) => {
      asked.push(`${by} ${id} ${from} ${to}`);
      const sums = new Map<string, number>();
      for (const r of mine(id, from, to)) {
        if ((by === "link") !== (r.slot !== "")) continue;
        const key = by === "link" ? r.slot : by === "referrer" ? r.referrer : r.device;
        sums.set(key, (sums.get(key) ?? 0) + r.count);
      }
      return [...sums].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1)).slice(0, limit);
    },
    ever: async (id) => { asked.push(`ever ${id}`); return kept.length > 0 && id === pageId; },
    ask: ask && (async (query) => { asked.push(`sql ${query}`); return ask(query); }),
    now: () => NOW,
  };
  return { q, asked };
}

describe("what is said (stats/messages.ts), to the letter of sheets Y, Z, AA and AB", () => {
  test("the drawn words, and the days as the chart, the table and the readout write them", () => {
    expect([STATS.title, STATS.published, STATS.range(7), STATS.range(30), STATS.range(90), STATS.views, STATS.clicks, STATS.today("96"), STATS.clickThrough("27%")])
      .toEqual(["Stats", "Published", "7 days", "30 days", "90 days", "Views", "Clicks", "Today so far: 96", "Click-through: 27%"]);
    expect(STATS.under).toBe("Counts come from the page itself, without cookies. Expect them to be 5 to 10 percent lower than Instagram's own link clicks.");
    expect([STATS.showTable, STATS.showChart, STATS.links, STATS.sites, STATS.screens, STATS.countries, STATS.clicksTally(342), STATS.viewsTally(5680), STATS.share(139, 342, "clicks"), STATS.share(2499, 5680, "views")])
      .toEqual(["Show the days as a table", "Show the chart", "Links", "Where visitors came from", "Screens", "Countries", "342 clicks", "5,680 views", "41% of clicks", "44% of views"]);
    expect(`${STATS.pro}${STATS.proText}`).toBe("With Pro: 30 and 90 days, where your visitors come from, their screens and their countries.");
    expect(STATS.closing).toBe("A day runs from midnight to midnight, UTC. Today's counts can be five minutes behind.");
    expect([STATS.noViews, STATS.noViewsText, STATS.openPage, STATS.notPublished, STATS.openStudio, STATS.back]).toEqual(["No views yet",
      "Your page counts a view each time someone opens it, and a click each time they follow one of its links. It sets no cookies, and bots are not counted. A view shows here within five minutes.",
      "Open your page", "Your page is not published yet. Once it is, its views and clicks show here.", "Open the studio", "Back to the studio"]);
    expect([STATS.removed, STATS.otherLinks, STATS.direct, STATS.otherSites, STATS.otherCountries, STATS.screen.phone, STATS.screen.tablet, STATS.screen.wider, STATS.bar])
      .toEqual(["A link no longer on the page", "Other links", "Direct or unknown", "Other sites", "Other countries", "Phone", "Tablet", "Larger", "Stats"]);
    expect(STATS.unread).toBe("Today's counts could not be read just now. The days before are as they were counted.");
    expect([STATS.table.day, STATS.table.views, STATS.table.clicks, tableDay("2026-12-05", "2026-12-11"), tableDay("2026-12-11", "2026-12-11")]).toEqual(["Day", "Views", "Clicks", "Sat 5 Dec", "Today, so far"]);
    expect(["2026-12-05", "2026-12-10", "2026-12-11"].map((d) => tickLabel(d, "2026-12-11", 7))).toEqual(["Sat 5", "Thu 10", "Today"]);
    expect(["2026-11-12", "2026-12-03", "2026-12-11"].map((d) => tickLabel(d, "2026-12-11", 30))).toEqual(["12 Nov", "3 Dec", "Today"]);
    expect(readoutDay("2026-12-08", "2026-12-11", 7)).toBe("Tue 8");
    // a thousand with its comma, as the sheets have them
    expect(STATS.viewsTally(1284)).toBe("1,284 views");
  });

  test("the words the sheets do not draw, as the founder approved them on 11 December 2026 (docs/adr/0019-stats-page.md, Decision 10)", () => {
    expect([STATS.tab, STATS.locked, STATS.none, STATS.chart, STATS.removedMany, STATS.noneInRange, STATS.countriesUnread, STATS.clicksTally(1), STATS.viewsTally(1)])
      .toEqual(["Stats · Scena", ", with Pro", "–", "Views and clicks by day. The arrow keys read one day at a time.", "Links no longer on the page", "None in these days.",
        "The countries could not be read just now.", "1 click", "1 view"]);
    expect(readoutDay("2026-12-08", "2026-12-11", 30)).toBe("Tue 8 Dec");
    // the word of a count, the one rule the tallies, the readout and what it says use
    expect([word(1, "view"), word(2, "view"), word(0, "click"), word(1, "click")]).toEqual(["view", "views", "clicks", "click"]);
    expect([readoutSaid("2026-12-08", "2026-12-11", 236, 66), readoutSaid("2026-12-11", "2026-12-11", 1, 1)]).toEqual(["Tuesday 8 December: 236 views, 66 clicks", "Today, so far: 1 view, 1 click"]);
  });
});

describe("the plan (account/plan.ts)", () => {
  // since item 20 the account's subscription, as the server last read it from Stripe (docs/adr/0021-pro.md, Decision 2)
  const NOW = Date.UTC(2026, 11, 12, 10, 0), DAY = 86_400_000;
  const row = (status: SubscriptionStatus, over: Partial<Pick<Subscription, "paidUntil" | "graceUntil">> = {}) => ({ plan: "pro" as const, status, paidUntil: new Date(NOW + 365 * DAY), graceUntil: null, ...over });

  test("an account with no row is on Free; with one, on Pro while Stripe says it is active or trialing, until the end of the time paid for; every other status is Free", () => {
    expect(planOf(null, NOW)).toBe("free");
    expect(Object.fromEntries(SUBSCRIPTION_STATUSES.map((s) => [s, planOf(row(s), NOW)]))).toEqual({
      incomplete: "free", incomplete_expired: "free", trialing: "pro", active: "pro", past_due: "free", unpaid: "free", canceled: "free", paused: "free",
    });
    // a row nothing read again since its period ended says nothing of now: Free from that end, to the millisecond
    expect([planOf(row("active", { paidUntil: new Date(NOW + 1) }), NOW), planOf(row("active", { paidUntil: new Date(NOW) }), NOW), planOf(row("trialing", { paidUntil: new Date(NOW - DAY) }), NOW)]).toEqual(["pro", "free", "free"]);
  });

  test("a failed payment's grace (item 21) keeps Pro until it ends, whatever the status says", () => {
    for (const s of SUBSCRIPTION_STATUSES) expect(planOf(row(s, { paidUntil: new Date(NOW - DAY), graceUntil: new Date(NOW + DAY) }), NOW), s).toBe("pro");
    expect(planOf(row("past_due", { graceUntil: new Date(NOW) }), NOW)).toBe("free");
    expect(planOf(row("past_due", { graceUntil: new Date(NOW - 1) }), NOW)).toBe("free");
  });
});

let stand: StandIns, ask: AskAnalytics;
beforeAll(async () => {
  stand = await startOutside(memoryStore().store);
  const setup = readCountingConfig(stand.env);
  if (!setup?.ok) throw new Error("the stand-in's configuration is not one");
  ask = analyticsOf(setup.config);
}, 60_000);
afterAll(async () => { await stand?.close(); });
afterEach(() => { stand.points.length = 0; stand.fail.analytics = undefined; });

describe("the range and its days, and the gate (stats/read.ts)", () => {
  test("the range is held to its three values before it is used: Free sees seven days whatever the address asks; Pro the one asked for, by equality, or seven", () => {
    for (const asked of ["7", "30", "90", undefined, "", "30 ", "030", "30.0", "1000", "30' OR '1", ["30"], 30]) expect(rangeFor("free", asked), String(asked)).toBe(7);
    expect(["7", "30", "90"].map((d) => rangeFor("pro", d))).toEqual([7, 30, 90]);
    for (const asked of [undefined, "", "30 ", "030", "1000", "-30", "30abc", "30' OR '1", ["90"], 90]) expect(rangeFor("pro", asked), String(asked)).toBe(7);
    expect([listsOf("free"), listsOf("pro")]).toEqual([[], ["sites", "screens", "countries"]]);
  });

  test("a range is its days to today in UTC, by the server's clock: 7, 30 or 90 of them, today last", async () => {
    for (const [range, first] of [[7, "2026-12-05"], [30, "2026-11-12"], [90, "2026-09-13"]] as const) {
      const c = await countsOf(queries([], [], ask).q, A, range, []);
      expect([c.days.length, c.days[0]!.day, c.days.at(-1)!.day, c.today]).toEqual([range, first, "2026-12-11", "2026-12-11"]);
    }
    // a minute before midnight UTC and a minute after: the day changes there, wherever the server is
    const late = queries([], [], ask), early = queries([], [], ask);
    late.q.now = () => Date.UTC(2026, 11, 11, 23, 59); early.q.now = () => Date.UTC(2026, 11, 12, 0, 1);
    expect([(await countsOf(late.q, A, 7, [])).today, (await countsOf(early.q, A, 7, [])).today]).toEqual(["2026-12-11", "2026-12-12"]);
  });

  test("the gate: Free, asked for 30 days or a Pro list, gets seven days and its links, and nothing is asked of the database or the SQL API for a list it is not shown; Pro is asked for each", async () => {
    const counted = days("2026-09-01", "2026-12-10");
    const free = queries([kv("2026-12-09", 3, "l.instagram.com")], counted, ask);
    const seen = await statsOf(free.q, { id: "u" }, "free", "30");
    expect(seen.kind === "counted" && [seen.range, seen.plan, Object.keys(seen.counts.lists)]).toEqual([7, "free", ["links"]]);
    expect(free.asked.filter((a) => /^(referrer|device) |blob4|blob5|blob6/.test(a))).toEqual([]);
    expect(free.asked.filter((a) => a.startsWith("sql ")).length).toBe(2);
    const pro = queries([kv("2026-12-09", 3, "l.instagram.com")], counted, ask);
    const proSeen = await statsOf(pro.q, { id: "u" }, "pro", "30");
    expect(proSeen.kind === "counted" && [proSeen.range, Object.keys(proSeen.counts.lists)]).toEqual([30, ["links", "sites", "screens", "countries"]]);
    expect(pro.asked.filter((a) => /^(referrer|device) /.test(a)).length).toBe(2);
    expect(pro.asked.filter((a) => /AS (referrer|device|country),/.test(a)).length).toBe(3);
  });
});

describe("which source a day is read from, and the seam (stats/read.ts)", () => {
  // the database holds 12 views a day for the days counted; the SQL API's points are 100 a day (sampled), for every day: which source a day came from shows in its number
  const kept = days("2026-12-01", "2026-12-10").flatMap((d) => [kv(d, 12, "l.instagram.com"), kc(d, 2, "shop")]);
  const everyDay = () => stand.points.push(...days("2026-12-01", "2026-12-11").flatMap((d) => [point(at(d), { page: A, kind: "view", device: "tablet" }, 100), point(at(d, 13), { page: A, kind: "click", slot: "shop" }, 7)]));
  const sql = (asked: string[]) => asked.filter((a) => a.startsWith("sql ")).map((a) => /toDateTime\('([\d-]+) 00:00:00', 'Etc\/UTC'\) AND timestamp < toDateTime\('([\d-]+)/.exec(a)!.slice(1).join(" to "));

  test("after the night's run: every day before today the database's, as the rollup noted them; today the SQL API's", async () => {
    everyDay();
    const { q, asked } = queries(kept, days("2026-11-01", "2026-12-10"), ask);
    const c = await countsOf(q, A, 7, []);
    expect([c.seam, c.live, c.days.map((d) => d.views)]).toEqual(["2026-12-11", true, [12, 12, 12, 12, 12, 12, 100]]);
    expect(asked.filter((a) => a.startsWith("days ") || a.startsWith("link "))).toEqual([`days ${A} 2026-12-05 2026-12-10`, `link ${A} 2026-12-05 2026-12-10`]);
    expect(sql(asked)).toEqual(["2026-12-11 to 2026-12-12", "2026-12-11 to 2026-12-12"]);
    // the seam: no view counted twice; the links the same
    expect([c.views, c.clicks, c.lists.links?.get("shop")]).toEqual([6 * 12 + 100, 6 * 2 + 7, 6 * 2 + 7]);
  });

  test("before the night's run, yesterday is the SQL API's too; a day the job missed is, and every day after it, noted or not, so that a list is asked of each source for days the other does not hold", async () => {
    everyDay();
    const before = queries(kept, days("2026-11-01", "2026-12-09"), ask);
    const c1 = await countsOf(before.q, A, 7, []);
    expect([c1.seam, c1.days.map((d) => d.views), sql(before.asked)]).toEqual(["2026-12-10", [12, 12, 12, 12, 12, 100, 100], ["2026-12-10 to 2026-12-12", "2026-12-10 to 2026-12-12"]]);
    const missed = queries(kept, days("2026-11-01", "2026-12-10").filter((d) => d !== "2026-12-07"), ask);
    const c2 = await countsOf(missed.q, A, 7, []);
    expect([c2.seam, c2.days.map((d) => d.views), c2.clicks]).toEqual(["2026-12-07", [12, 12, 100, 100, 100, 100, 100], 2 * 2 + 5 * 7]);
    expect(missed.asked.filter((a) => a.startsWith("days "))).toEqual([`days ${A} 2026-12-05 2026-12-06`]);
    // none counted (a server whose nightly job has not run): every day the SQL API's, and the database not asked
    const none = queries(kept, [], ask);
    const c3 = await countsOf(none.q, A, 7, []);
    expect([c3.seam, c3.views, none.asked.filter((a) => a.startsWith("days ") || a.startsWith("link "))]).toEqual(["2026-12-05", 700, []]);
  });

  test("the SQL API failing, or not set up: the days the database holds, the others not known; the reason logged, naming no page", async () => {
    everyDay();
    const log = quiet();
    stand.fail.analytics = 503;
    const failing = await countsOf(queries(kept, days("2026-11-01", "2026-12-09"), ask).q, A, 7, ["countries"]);
    expect([failing.live, failing.days.map((d) => d.known), failing.views, failing.clicks, failing.lists.countries, failing.lists.links?.get("shop")])
      .toEqual([false, [true, true, true, true, true, false, false], 60, 10, null, 10]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["stats: the counts from Analytics Engine could not be read: Analytics Engine answered 503"]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(A);
    const unset = await countsOf(queries(kept, days("2026-11-01", "2026-12-10"), null).q, A, 7, []);
    expect([unset.live, unset.days.at(-1)!.known, unset.views]).toEqual([false, false, 72]);
    // a page with nothing kept and the SQL API not read is not "no views yet": that cannot be told
    stand.fail.analytics = 503;
    expect((await statsOf(queries([], [], ask).q, { id: "u" }, "free", undefined)).kind).toBe("counted");
  });
});

describe("the queries as they are sent (stats/read.ts)", () => {
  test("by the day in UTC and the kind; a list by its blob, of its kind of point, the largest first, a hundred at most; each column by its place in BLOBS, a count the sum of _sample_interval, the days and the page held to their shapes", () => {
    const W = `WHERE timestamp >= toDateTime('2026-12-10 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-12 00:00:00', 'Etc/UTC') AND index1 IN ('${A}')`;
    expect(daysQuery("2026-12-10", "2026-12-11", A)).toBe(`SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS day, blob2 AS kind, SUM(_sample_interval) AS total FROM scena_beacons ${W} GROUP BY day, kind FORMAT JSON`);
    expect(listQuery("links", "2026-12-10", "2026-12-11", A)).toBe(`SELECT blob3 AS slot, SUM(_sample_interval) AS total FROM scena_beacons ${W} AND blob2 = 'click' GROUP BY slot ORDER BY total DESC, slot LIMIT 100 FORMAT JSON`);
    expect(listQuery("sites", "2026-12-10", "2026-12-11", A)).toBe(`SELECT blob4 AS referrer, SUM(_sample_interval) AS total FROM scena_beacons ${W} AND blob2 = 'view' GROUP BY referrer ORDER BY total DESC, referrer LIMIT 100 FORMAT JSON`);
    expect(listQuery("screens", "2026-12-10", "2026-12-11", A)).toContain("SELECT blob5 AS device, SUM(_sample_interval) AS total");
    expect(listQuery("countries", "2026-12-10", "2026-12-11", A)).toContain("SELECT blob6 AS country, SUM(_sample_interval) AS total");
    expect(READING.rowsAQuery).toBe(100);
    for (const day of ["2026-12-1", "2026-02-30", "2026-12-10' OR 1=1 --", ""]) expect(() => daysQuery(day, "2026-12-11", A), day).toThrow("a day to count must be written YYYY-MM-DD");
    expect(() => daysQuery("2026-12-11", "2026-12-10", A)).toThrow("a day to count must be written YYYY-MM-DD");
    for (const id of [`${A}') OR ('1`, "not-an-id", A.toUpperCase(), ""]) expect(() => listQuery("links", "2026-12-10", "2026-12-11", id)).toThrow("the pages to count must be pages' ids");
  });

  test("never count(), and no column named by its place written by hand: read.ts takes each from BLOBS", () => {
    const source = readFileSync(new URL("../stats/read.ts", import.meta.url), "utf8");
    expect(source.match(/\bblob\d/g)).toBeNull();
    expect(source).not.toMatch(/count\(/i);
    for (const q of [daysQuery("2026-12-10", "2026-12-11", A), ...(["links", "sites", "screens", "countries"] as const).map((l) => listQuery(l, "2026-12-10", "2026-12-11", A))]) expect(q).toMatch(/SUM\(_sample_interval\) AS total/);
  });

  test("the stand-in answers each as its meaning is: a point's day in UTC, a kind by its string, the sample intervals summed; and refuses what it does not know", async () => {
    stand.points.push(point(Date.UTC(2026, 11, 10, 23, 59), { page: A, kind: "view", referrer: "t.co" }, 4), point(Date.UTC(2026, 11, 11, 0, 0), { page: A, kind: "view" }),
      point(Date.UTC(2026, 11, 11, 9), { page: A, kind: "click", slot: "shop" }, 2), point(Date.UTC(2026, 11, 11, 9), { page: B, kind: "view" }));
    const sorted = (rows: Record<string, unknown>[]) => rows.map((r) => JSON.stringify(r)).sort();
    expect(sorted(await ask(daysQuery("2026-12-10", "2026-12-11", A)))).toEqual(sorted([{ day: "2026-12-10", kind: "view", total: "4" }, { day: "2026-12-11", kind: "view", total: "1" }, { day: "2026-12-11", kind: "click", total: "2" }]));
    expect(await ask(listQuery("sites", "2026-12-10", "2026-12-11", A))).toEqual([{ referrer: "t.co", total: "4" }, { referrer: "", total: "1" }]);
    expect(await ask(listQuery("countries", "2026-12-11", "2026-12-11", A))).toEqual([{ country: "IT", total: "1" }]);
    for (const query of ["SELECT formatDateTime(timestamp, '%d/%m', 'Etc/UTC') AS day, SUM(_sample_interval) AS total FROM scena_beacons GROUP BY day FORMAT JSON",
      "SELECT formatDateTime(timestamp, '%Y-%m-%d') AS day, SUM(_sample_interval) AS total FROM scena_beacons GROUP BY day FORMAT JSON",
      `SELECT blob4 AS referrer, SUM(_sample_interval) AS total FROM scena_beacons WHERE blob2 != 'view' GROUP BY referrer FORMAT JSON`,
      `SELECT blob4 AS site, SUM(_sample_interval) AS total FROM scena_beacons GROUP BY site FORMAT JSON`]) expect(await ask(query).then(() => "", (e: Error) => e.message), query).toBe("Analytics Engine answered 400");
  });
});

describe("the answers, held to the Worker's rules (stats/read.ts)", () => {
  test("a day not asked for, a kind, a slot, a host, a device or a country the Worker does not write, or a count that is not one: the SQL API's part is not read, and nothing of it is shown", async () => {
    const wrong: [string, Record<string, unknown>][] = [
      ["day", { day: "2026-12-04", kind: "view", total: 1 }], ["day", { day: "2026-12-1", kind: "view", total: 1 }], ["day", { day: "2026-12-11", kind: "visit", total: 1 }], ["day", { day: "2026-12-11", kind: "view", total: 0 }],
      ["slot", { slot: "*", total: 1 }], ["slot", { slot: "<b>x</b>", total: 1 }], ["slot", { slot: "", total: 1 }], ["referrer", { referrer: "Not A Host", total: 1 }], ["referrer", { referrer: "*", total: 1 }],
      ["device", { device: "desktop", total: 1 }], ["country", { country: "XX", total: 1 }], ["country", { country: "it", total: 1 }], ["country", { country: "ITA", total: 1 }], ["country", { country: "IT", total: "1.5" }],
    ];
    const log = quiet();
    for (const [column, row] of wrong) {
      const answer: AskAnalytics = async (query) => (query.includes(` AS ${column},`) ? [row] : []);
      const c = await countsOf(queries([kv("2026-12-05", 9)], days("2026-12-01", "2026-12-07"), answer).q, A, 7, ["sites", "screens", "countries"]);
      expect([c.live, c.views, c.lists.countries], JSON.stringify(row)).toEqual([false, 9, null]);
    }
    expect(log.mock.calls.every((c) => /^stats: the counts from Analytics Engine could not be read: Analytics Engine answered /.test(String(c[0])))).toBe(true);
  });
});

describe("whose numbers (stats/read.ts, statsOf)", () => {
  test("the signed-in account's own page alone, found from its id: every query names it and no other, and an answer kept for one is never another's; a page that is not live asks nothing of the counts", async () => {
    stand.points.push(point(at("2026-12-11"), { page: A, kind: "view", device: "phone" }, 5), point(at("2026-12-11"), { page: B, kind: "view", device: "wider" }, 9));
    const pages: Record<string, { id: string; handle: string | null; live: typeof PIA_PAGE | null }> = { "user-a": { id: A, handle: "pia", live: PIA_PAGE }, "user-b": { id: B, handle: "kim", live: PIA_PAGE } };
    const kept = remembering(ask, () => NOW);
    const forA = queries([], days("2026-11-01", "2026-12-10"), kept, A), forB = queries([], days("2026-11-01", "2026-12-10"), kept, B);
    forA.q.page = forB.q.page = async (userId) => pages[userId] ?? null;
    const a = await statsOf(forA.q, { id: "user-a" }, "pro", "30"), b = await statsOf(forB.q, { id: "user-b" }, "pro", "30");
    expect([a.kind === "counted" && [a.handle, a.counts.views], b.kind === "counted" && [b.handle, b.counts.views]]).toEqual([["pia", 5], ["kim", 9]]);
    for (const [asked, own, other] of [[forA.asked, A, B], [forB.asked, B, A]] as const) {
      expect(asked.filter((x) => !x.startsWith("counted ")).every((x) => x.includes(own) && !x.includes(other)), own).toBe(true);
    }
    // the page that is not live: nothing of the counts asked
    const off = queries([], [], ask);
    off.q.page = async () => ({ id: A, handle: "pia", live: null });
    expect(await statsOf(off.q, { id: "user-a" }, "pro", "30")).toEqual({ kind: "not-published" });
    off.q.page = async () => ({ id: A, handle: null, live: PIA_PAGE });
    expect(await statsOf(off.q, { id: "user-a" }, "free", undefined)).toEqual({ kind: "not-published" });
    off.q.page = async () => null;
    expect(await statsOf(off.q, { id: "user-a" }, "free", undefined)).toEqual({ kind: "not-published" });
    expect(off.asked).toEqual([]);
  });

  test("no view yet: a live page with nothing in the range, the SQL API read, and nothing kept of any day; one with counts kept before the range is not", async () => {
    expect(await statsOf(queries([], [], ask).q, { id: "u" }, "free", undefined)).toEqual({ kind: "no-views", handle: "pia" });
    expect((await statsOf(queries([kv("2026-10-01", 3)], days("2026-09-01", "2026-12-10"), ask).q, { id: "u" }, "free", undefined)).kind).toBe("counted");
  });
});

describe("the SQL API's answers kept five minutes (stats/read.ts, remembering)", () => {
  test("by the query's text alone, for five minutes from when it was asked; one that fails is not kept; one past its time is let go", async () => {
    let clock = NOW, calls = 0, failing = false;
    const answer: AskAnalytics = async (query) => { calls++; if (failing) throw new Error("Analytics Engine answered 500"); return [{ q: query, n: calls }]; };
    const kept = new Map(), asked = remembering(answer, () => clock, kept);
    expect([await asked("one"), await asked("one"), await asked("two")]).toEqual([[{ q: "one", n: 1 }], [{ q: "one", n: 1 }], [{ q: "two", n: 2 }]]);
    clock += READING.keptMs - 1;
    expect(await asked("one")).toEqual([{ q: "one", n: 1 }]);
    clock += 1;
    expect(await asked("one")).toEqual([{ q: "one", n: 3 }]);
    // "two" had outlived its time: let go as "one" was kept again
    expect([...kept.keys()]).toEqual(["one"]);
    failing = true;
    clock += READING.keptMs;
    await expect(asked("three")).rejects.toThrow("answered 500");
    failing = false;
    expect(await asked("three")).toEqual([{ q: "three", n: 5 }]);
    expect(READING.keptMs).toBe(300_000);
  });
});

describe("the lists (stats/view.ts)", () => {
  test("a row's bar is as wide as its count is of the largest, a sliver at least; its share of the whole as /admin writes it, never 0% above nothing; a row of nothing has no bar and no share", () => {
    expect(rowsOf([{ label: "a", count: 139 }, { label: "b", count: 3 }, { label: "c", count: 0 }], 342, "clicks")).toEqual([
      { label: "a", quiet: false, count: 139, share: "41% of clicks", width: 100 }, { label: "b", quiet: false, count: 3, share: "1% of clicks", width: (3 / 139) * 100 },
      { label: "c", quiet: false, count: 0, share: "", width: 0 }]);
    expect(rowsOf([{ label: "a", count: 1000 }, { label: "b", count: 1 }], 1001, "views").map((r) => [r.share, r.width])).toEqual([["100% of views", 100], ["<1% of views", 1]]);
    expect(percent(1, 300)).toBe("<1%");
    // a part above its whole (the countries asked apart from the days, a point or two more): 100%, never more
    expect([shareOf(42, 40, "views"), shareOf(40, 40, "views"), shareOf(0, 40, "views"), shareOf(3, 0, "views")]).toEqual(["100% of views", "100% of views", "", ""]);
    expect(rowsOf([], 0, "views")).toEqual([]);
    expect(rowsOf([{ label: "a", count: 0 }], 0, "views")).toEqual([{ label: "a", quiet: false, count: 0, share: "", width: 0 }]);
  });

  test("the links (sheets Y and AA): the page's own, by their names, the busiest first; a link no longer on the page without a name; the rest as \"Other links\"; then the links nobody followed, in the page's order", () => {
    const onPage = linksShown(sceneOf(PIA_PAGE)!, PIA_PAGE);
    expect(onPage.map((l) => `${l.slot}:${l.name}`)).toEqual(["portfolio:Sketchbook", "shop:Framed print", "commissions:Envelope", "social:Pencil cup", "newsletter:Biscotto"]);
    const rows = linkRows(onPage, new Map([["shop", 139], ["commissions", 82], ["gone-link", 12], [OTHERS, 2], ["newsletter", 0]]), 139 + 82 + 12 + 3);
    expect(rows.map((r) => [r.label, r.quiet, r.count, r.share, r.width > 0])).toEqual([
      ["Framed print", false, 139, "59% of clicks", true], ["Envelope", false, 82, "35% of clicks", true], [STATS.removed, true, 12, "5% of clicks", true],
      [STATS.otherLinks, true, 3, "1% of clicks", true], ["Sketchbook", false, 0, "", false], ["Pencil cup", false, 0, "", false], ["Biscotto", false, 0, "", false]]);
    // two links gone: counted together; nothing beyond them: no "Other links"
    expect(linkRows(onPage, new Map([["gone-a", 2], ["gone-b", 3], ["shop", 4]]), 9).slice(0, 2).map((r) => [r.label, r.count])).toEqual([["Links no longer on the page", 5], ["Framed print", 4]]);
    expect(linkRows(onPage, new Map(), 0).every((r) => r.count === 0 && r.share === "" && r.width === 0)).toBe(true);
    // a link not placed has its row, by the id its clicks come under, and so does each the page lists (docs/adr/0028-switching-scene.md)
    const more = linksShown(sceneOf(PIA_PAGE)!, piaWithMore());
    expect(linkRows(more, new Map([["shop", 4], ["shop-2", 9], ["murals", 1]]), 14).slice(0, 3).map((r) => [r.label, r.count])).toEqual([["Zines", 9], ["Framed print", 4], ["Murals", 1]]);
    // a slot a stranger posted is never a row's words
    expect(JSON.stringify(linkRows(onPage, new Map([["made-up-slot", 5]]), 5))).not.toContain("made-up-slot");
  });

  test("where visitors came from (sheet Z): the sites we know by name, every host of each one; \"Direct or unknown\" for none; any other by its address, without \"www.\"; the six largest, then \"Other sites\", last, the database's rest among them", () => {
    expect(SITES.map((s) => s.name)).toEqual(["Instagram", "TikTok", "Facebook", "Threads", "YouTube"]);
    expect(["l.instagram.com", "com.instagram.android", "www.tiktok.com", "", "t.co", "www.pinterest.com", "pinterest.com"].map((h) => siteOf(h).label))
      .toEqual(["Instagram", "Instagram", "TikTok", "Direct or unknown", "t.co", "pinterest.com", "pinterest.com"]);
    const views = new Map([["l.instagram.com", 2000], ["com.instagram.android", 499], ["", 1306], ["www.tiktok.com", 852], ["t.co", 398], ["pinterest.com", 200], ["www.pinterest.com", 84],
      ["a.example", 150], ["b.example", 100], [OTHERS, 91]]);
    const rows = siteRows(views, 5680);
    expect(rows.map((r) => [r.label, r.quiet, r.count, r.share])).toEqual([
      ["Instagram", false, 2499, "44% of views"], ["Direct or unknown", true, 1306, "23% of views"], ["TikTok", false, 852, "15% of views"], ["t.co", false, 398, "7% of views"],
      ["pinterest.com", false, 284, "5% of views"], ["a.example", false, 150, "3% of views"], ["Other sites", true, 191, "3% of views"]]);
    expect(siteRows(new Map(), 0)).toEqual([]);
  });

  test("screens (sheet Z): phone, tablet and larger, in that order, none left out; countries: the five largest by their English names, then \"Other countries\", a view with no country among them", () => {
    expect(screenRows(new Map([["wider", 1023], ["phone", 4430]]), 5453).map((r) => [r.label, r.count, r.share])).toEqual([["Phone", 4430, "81% of views"], ["Tablet", 0, ""], ["Larger", 1023, "19% of views"]]);
    const countries = countryRows(new Map([["IT", 1761], ["US", 1250], ["DE", 625], ["FR", 454], ["GB", 398], ["ES", 300], ["", 892]]), 5680);
    expect(countries.map((r) => [r.label, r.count])).toEqual([["Italy", 1761], ["United States", 1250], ["Germany", 625], ["France", 454], ["United Kingdom", 398], ["Other countries", 1192]]);
    expect(countries.at(-1)!.quiet).toBe(true);
  });

  test("the facts and the table: \"–\" where there is nothing to go by (today not read; no view to divide by), never NaN", () => {
    const c = (views: number[], clicks: number[], known = true): Counts => ({ today: "2026-12-11", seam: "2026-12-11", live: known, views: views.reduce((a, b) => a + b, 0), clicks: clicks.reduce((a, b) => a + b, 0), lists: {},
      days: days("2026-12-05", "2026-12-11").map((day, i) => ({ day, views: views[i]!, clicks: clicks[i]!, known: known || i < 6 })) });
    expect(factsOf(c([148, 171, 203, 236, 189, 241, 96], [38, 45, 57, 66, 49, 66, 21]))).toEqual({ views: "1,284", today: "96", clicks: "342", clickThrough: "27%" });
    expect(factsOf(c([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 1]))).toEqual({ views: "0", today: "0", clicks: "1", clickThrough: "–" });
    const unread = c([1, 2, 3, 4, 5, 6, 0], [0, 0, 0, 0, 0, 0, 0], false);
    expect(factsOf({ ...unread, views: 21 })).toEqual({ views: "21", today: "–", clicks: "0", clickThrough: "0%" });
    expect(tableOf(unread).at(-1)).toEqual({ day: "Today, so far", views: "–", clicks: "–" });
    expect(tableOf(unread)[0]).toEqual({ day: "Sat 5 Dec", views: "1", clicks: "0" });
    // no day of the range known (the SQL API not read, and no day counted yet: a server with no token): "–" for both, not nought
    const none = c([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], false);
    expect(factsOf({ ...none, days: none.days.map((d) => ({ ...d, known: false })) })).toEqual({ views: "–", today: "–", clicks: "–", clickThrough: "–" });
  });

  test("a list with no row (the links of a page that shows none and has no click in the range, a Pro list with nothing): its one line, or nothing in the rows' place; never an empty element", async () => {
    const { List } = await import("../app/stats/List.tsx");
    const elements = (node: ReactNode): ReactElement<{ children?: ReactNode }>[] => (Array.isArray(node) ? node.flatMap(elements)
      : isValidElement<{ children?: ReactNode }>(node) ? [node, ...elements(node.props.children)] : []);
    const text = (node: ReactNode): string => (typeof node === "string" || typeof node === "number" ? String(node) : Array.isArray(node) ? node.map(text).join("")
      : isValidElement<{ children?: ReactNode }>(node) ? text(node.props.children) : "");
    const withLine = elements(List({ id: "links", title: STATS.links, tally: STATS.clicksTally(0), rows: [], none: STATS.noneInRange }));
    expect(withLine.filter((e) => e.type === "p").map(text)).toEqual([STATS.noneInRange]);
    const without = elements(List({ id: "screens", title: STATS.screens, rows: [] }));
    expect([without.filter((e) => e.type === "p").length, without.filter((e) => typeof e.type === "string" && !["section", "div", "h2"].includes(e.type) && text(e) === "").length]).toEqual([0, 0]);
    expect(withLine.every((e) => text(e) !== "")).toBe(true);
  });
});

describe("the chart (stats/chart.ts)", () => {
  const known = (views: number[], clicks: number[], unknownFrom = views.length) => views.map((v, i) => ({ day: `d${i}`, views: v, clicks: clicks[i]!, known: i < unknownFrom }));
  const label = (i: number) => `day ${i}`, num = (v: number) => String(v);

  test("the days named under it, wide and on a phone, as the sheets have them; the scale's step", () => {
    expect([tickDays(7, 1), tickDays(7, 2), tickDays(30, 7), tickDays(30, 14), tickDays(90, 21), tickDays(90, 42)])
      .toEqual([[0, 1, 2, 3, 4, 5, 6], [0, 2, 4, 6], [0, 7, 14, 21, 29], [0, 14, 29], [0, 21, 42, 63, 89], [0, 42, 89]]);
    expect([1, 40, 41, 241, 381, 2000, 20_001, 250_000].map(stepFor)).toEqual([10, 10, 20, 100, 100, 500, 10_000, 100_000]);
  });

  test("a week (sheet Y): a dot on each day, today's hollow and its stretch dotted; the wash under the views; each line named at its end, the names never on one another", () => {
    const p = plot(known([148, 171, 203, 236, 189, 241, 96], [38, 45, 57, 66, 49, 66, 21]), "wide", label, num);
    expect([p.w, p.h, p.grid.map((g) => g.label), p.ticks.length]).toEqual([576, 188, ["0", "100", "200", "300"], 7]);
    for (const l of p.lines) {
      expect(l.dots.length).toBe(7);
      expect(l.dots.filter((d) => d.today)).toEqual([l.dots[6]]);
      expect(l.solid!.split(" ").length).toBe(6);
      expect(l.open!.split(" ").length).toBe(2);
    }
    expect(p.wash).toMatch(/^34,160 /);
    const same = plot(known([1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1]), "narrow", label, num);
    const [views, clicks] = same.lines;
    expect([same.w, Math.abs(views!.name!.y - clicks!.name!.y) >= 14, views!.name!.y < clicks!.name!.y]).toEqual([303, true, true]);
    expect(JSON.stringify([p, same])).not.toMatch(/NaN|Infinity|undefined/);
  });

  test("a month (sheet Z): no dot but today's; the days the SQL API could not give left off, the lines ending at the last day known, with no hollow dot; nothing at all known, no line", () => {
    const month = plot(known(Array(30).fill(5), Array(30).fill(1)), "wide", label, num);
    expect(month.lines.map((l) => l.dots.length)).toEqual([1, 1]);
    const cut = plot(known([3, 4, 5, 6, 7, 8, 9], [1, 1, 1, 1, 1, 1, 1], 5), "wide", label, num);
    expect(cut.lines.map((l) => [l.solid!.split(" ").length, l.open, l.dots.map((d) => d.today)])).toEqual([[5, null, [false, false, false, false, false]], [5, null, [false, false, false, false, false]]]);
    expect([cut.at[5]!.views, cut.at[6]!.clicks]).toEqual([null, null]);
    const none = plot(known([0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], 0), "wide", label, num);
    expect([none.wash, none.lines.map((l) => [l.solid, l.open, l.dots.length, l.name])]).toEqual([null, [[null, null, 0, null], [null, null, 0, null]]]);
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/stats-page.test.ts: the stats page's tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the stats page on Postgres, its days before today counted by the nightly rollup from the stand-in's points (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  /** The page's queries on this database and the stand-in, as stats/queries.ts makes them, on the clock. */
  const real = (now = NOW): StatsQueries => ({
    page: async (userId) => { const p = await getPageByUser(db, userId); if (!p) return null; const pub = await publishedPage(db, p); return { id: p.id, handle: p.handle, live: pub.status === "published" ? pub.page : null }; },
    counted: (first, last) => daysCounted(db, first, last), byDay: (pageId, from, to) => countsByDay(db, pageId, from, to),
    by: (pageId, from, to, by, limit) => countsBy(db, pageId, from, to, by, limit), ever: (pageId) => hasCounts(db, pageId), ask, now: () => now,
  });
  const rollup = (now: number): CountQueries => ({
    pages: () => pagesCounted(db), counted: (first, last) => daysCounted(db, first, last), set: (input) => setDayCounts(db, input), done: (day) => noteDayCounted(db, day), ask, now: () => now,
  });

  test("the numbers match the rollup: each day before today as the nightly job counted it into page_stats_daily, today's from the SQL API; a point that comes after its day was counted is not counted twice; Free's links, and Pro's sites, screens and countries", async () => {
    const pia = await publishedOn(db, "stats"), kim = await publishedOn(db, "stats");
    stand.points.push(
      point(at("2026-12-09", 8), { page: pia.pageId, kind: "view", referrer: "l.instagram.com", device: "phone", country: "IT" }, 3),
      point(at("2026-12-09", 9), { page: pia.pageId, kind: "view", referrer: "com.instagram.android", device: "phone", country: "US" }),
      point(at("2026-12-09", 10), { page: pia.pageId, kind: "click", slot: "shop" }, 2),
      point(at("2026-12-10", 8), { page: pia.pageId, kind: "view", device: "wider", country: "" }),
      point(at("2026-12-10", 9), { page: pia.pageId, kind: "click", slot: "gone-link" }),
      point(at("2026-12-10", 9), { page: kim.pageId, kind: "view", device: "tablet" }, 50),
      // today: the SQL API's
      point(at("2026-12-11", 9), { page: pia.pageId, kind: "view", referrer: "t.co", device: "tablet", country: "IT" }, 2),
      point(at("2026-12-11", 10), { page: pia.pageId, kind: "click", slot: "newsletter" }),
    );
    // the window's earlier days counted already, as after the nights before; the night's run at 03:00 on the 11th counts the 9th and the 10th
    await db.$client`insert into page_stats_days (day) select d::date from generate_series('2026-09-22'::date, '2026-12-08'::date, interval '1 day') d`;
    expect(await countDays(rollup(Date.UTC(2026, 11, 11, 3)), ask, () => true)).toEqual({ days: 2, waiting: 0 });
    const fromTable = await db.$client<{ day: string; views: number; clicks: number }[]>`select day::text, coalesce(sum(count) filter (where slot_id = ''), 0)::int as views,
      coalesce(sum(count) filter (where slot_id <> ''), 0)::int as clicks from page_stats_daily where page_id = ${pia.pageId} group by day order by day`;
    expect([...fromTable]).toEqual([{ day: "2026-12-09", views: 4, clicks: 2 }, { day: "2026-12-10", views: 1, clicks: 1 }]);
    // a point Analytics Engine writes after its day was counted: the database's day stands
    stand.points.push(point(at("2026-12-10", 22), { page: pia.pageId, kind: "view", device: "phone" }, 40));

    const free = await statsOf(real(), { id: pia.userId }, "free", "90");
    if (free.kind !== "counted") throw new Error(free.kind);
    const shown = Object.fromEntries(free.counts.days.filter((d) => d.views || d.clicks).map((d) => [d.day, [d.views, d.clicks]]));
    expect([free.range, free.counts.seam, shown, free.counts.views, free.counts.clicks]).toEqual([7, "2026-12-11", { "2026-12-09": [4, 2], "2026-12-10": [1, 1], "2026-12-11": [2, 1] }, 7, 4]);
    for (const row of fromTable) expect(shown[row.day]).toEqual([row.views, row.clicks]);
    expect(Object.keys(free.counts.lists)).toEqual(["links"]);
    expect(linkRows(linksShown(sceneOf(free.page)!, free.page), free.counts.lists.links!, free.counts.clicks).map((r) => [r.label, r.count]).slice(0, 4))
      .toEqual([["Framed print", 2], ["Biscotto", 1], [STATS.removed, 1], ["Sketchbook", 0]]);

    const pro = await statsOf(real(), { id: pia.userId }, "pro", "30");
    if (pro.kind !== "counted") throw new Error(pro.kind);
    expect([pro.range, pro.counts.views]).toEqual([30, 7]);
    expect(siteRows(pro.counts.lists.sites!, pro.counts.views).map((r) => [r.label, r.count])).toEqual([["Instagram", 4], ["t.co", 2], ["Direct or unknown", 1]]);
    expect(screenRows(pro.counts.lists.screens!, pro.counts.views).map((r) => r.count)).toEqual([4, 2, 1]);
    // the countries are the SQL API's alone, over the range: the late point (Italy, its 40) among them, and a view with no country with the rest
    expect(countryRows(pro.counts.lists.countries!, pro.counts.views).map((r) => [r.label, r.count])).toEqual([["Italy", 45], ["United States", 1]]);
    // kim's page: its own numbers, none of pia's
    const k = await statsOf(real(), { id: kim.userId }, "free", undefined);
    expect(k.kind === "counted" && [k.counts.views, k.counts.clicks]).toEqual([50, 0]);
  }, 30_000);

  test("no view yet, and a page that is not live: as sheet AA draws them, from the database", async () => {
    const fresh = await publishedOn(db, "stats");
    expect(await statsOf(real(), { id: fresh.userId }, "free", undefined)).toEqual({ kind: "no-views", handle: fresh.handle });
    expect(await statsOf(real(), { id: randomUUID() }, "free", undefined)).toEqual({ kind: "not-published" });
  });
});
