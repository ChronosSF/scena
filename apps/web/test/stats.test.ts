// The nightly rollup (stats/rollup.ts; docs/adr/0018-nightly-rollup.md): the query as it is built
// from the edge's contract, the answer held to the Worker's rules, the bound, which days a run
// counts, and its time, with a stand-in for the SQL API; its settings (publishing/config.ts); the
// SQL API on the wire (publishing/outside.ts, analyticsOf); and the route's manual run for a day.
// With DATABASE_URL, the whole of it on Postgres with the local stand-in for the SQL API
// (tools/outside.ts), which answers from data points written as the Worker writes them: a day's
// totals as the points say, the job run twice leaving them as they were, a point that comes late, a
// row no longer found, a page that does not exist, the bound, a count that is the points' sample
// intervals, and the SQL API failing. The database's own rules are in packages/db/test/db.test.ts;
// the end to end, from Chrome through the Worker, in tools/takedown-checks.ts.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { daysCounted, noteDayCounted, OTHERS, pagesCounted, setDayCounts, type Database, type DayCount } from "@scena/db";
import { DATASET } from "@scena/edge/contract";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { readCountingConfig } from "../publishing/config.ts";
import { analyticsOf, type AskAnalytics } from "../publishing/outside.ts";
import { ROLLUP, bioQuery, countBatch, countDays, countable, dayNamed, groupsQuery, totalsQuery, type CountQueries } from "../stats/rollup.ts";
import { point, publishedOn } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const H = 3_600_000, DAY = 24 * H;
/** 11 December 2026 at 03:00 UTC, when the job runs. */
const NIGHT = Date.UTC(2026, 11, 11, 3);

describe("the query, as it is built from the edge's contract (stats/rollup.ts)", () => {
  test("the day's groups: by the page (the one index), the kind, the slot, the referrer and the device, each column by its place in BLOBS; a count the sum of _sample_interval; the largest first, ten thousand at most; the day's bounds in UTC; the pages by their ids", () => {
    expect(groupsQuery("2026-12-10", [A, B])).toBe("SELECT index1 AS page, blob2 AS kind, blob3 AS slot, blob4 AS referrer, blob5 AS device, SUM(_sample_interval) AS total FROM scena_beacons"
      + ` WHERE timestamp >= toDateTime('2026-12-10 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-11 00:00:00', 'Etc/UTC') AND index1 IN ('${A}', '${B}')`
      + " GROUP BY page, kind, slot, referrer, device ORDER BY total DESC, page, kind, slot, referrer, device LIMIT 10000 FORMAT JSON");
    expect(totalsQuery("2026-12-31", [A])).toBe("SELECT index1 AS page, blob2 AS kind, blob5 AS device, SUM(_sample_interval) AS total FROM scena_beacons"
      + ` WHERE timestamp >= toDateTime('2026-12-31 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2027-01-01 00:00:00', 'Etc/UTC') AND index1 IN ('${A}')`
      + " GROUP BY page, kind, device FORMAT JSON");
    expect(DATASET).toBe("scena_beacons");
    // never count(): Analytics Engine keeps one point for many when many come for one page at once
    for (const q of [groupsQuery("2026-12-10", [A]), totalsQuery("2026-12-10", [A])]) expect(q).not.toMatch(/count\(/i);
  });

  test("no column is named by its place written by hand: the rollup takes each from BLOBS", () => {
    const source = readFileSync(new URL("../stats/rollup.ts", import.meta.url), "utf8");
    expect(source.match(/\bblob\d/g)).toBeNull();
    expect(source).toMatch(/blobColumn\("referrer"\)/);
  });

  test("the day and the pages are held to their shapes before anything is written into the text: a day of the calendar written YYYY-MM-DD, and one query's worth of pages' ids", () => {
    for (const day of ["2026-12-1", "2026-02-30", "2026-12-10' OR 1=1 --", "", "10/12/2026", "2026-12-10T00:00:00Z"]) expect(() => groupsQuery(day, [A]), day).toThrow("a day to count must be written YYYY-MM-DD");
    for (const ids of [[], [`${A}') OR ('1`], ["not-an-id"], [A.toUpperCase()], Array.from({ length: ROLLUP.pagesAQuery + 1 }, () => randomUUID())]) expect(() => totalsQuery("2026-12-10", ids)).toThrow("the pages to count must be pages' ids");
    expect(groupsQuery("2026-12-10", Array.from({ length: ROLLUP.pagesAQuery }, () => randomUUID())).length).toBeLessThan(10 * 1024);
  });
});

/** A stand-in for the SQL API that answers each query from `groups` and `totals` (and Instagram's and TikTok's views from `bio`, or none), and keeps the queries it was asked. */
function asking(groups: Record<string, unknown>[], totals: Record<string, unknown>[], bio: Record<string, unknown>[] = []) {
  const asked: string[] = [];
  const ask: AskAnalytics = async (query) => { asked.push(query); return query.includes("blob4 IN (") ? bio : query.includes("GROUP BY page, kind, slot") ? groups : totals; };
  return { ask, asked };
}
const g = (page: string, kind: string, slot: string, referrer: string, device: string, total: number | string) => ({ page, kind, slot, referrer, device, total });
const t = (page: string, kind: string, device: string, total: number | string) => ({ page, kind, device, total });

describe("the answer, held to the Worker's rules, and the bound (stats/rollup.ts, countBatch)", () => {
  test("each group a row of the table; a view with no slot, a click with no device or referrer; a count as a number or as its digits; the totals' rest counted together, by device for the views", async () => {
    const { ask, asked } = asking(
      [g(A, "view", "", "l.instagram.com", "phone", "12"), g(A, "click", "shop", "", "", 5), g(A, "view", "", "", "wider", 2), g(B, "view", "", "", "tablet", 1)],
      // the totals hold more than the groups named (one answer's limit, or points written between the two queries): the rest is kept, counted together
      [t(A, "view", "phone", "12"), t(A, "view", "wider", 3), t(A, "click", "", 6), t(B, "view", "tablet", 1)],
    );
    const rows = await countBatch(ask, "2026-12-10", [A, B]);
    expect(asked).toEqual([groupsQuery("2026-12-10", [A, B]), bioQuery("2026-12-10", [A, B]), totalsQuery("2026-12-10", [A, B])]);
    expect(rows).toEqual<DayCount[]>([
      { pageId: A, slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 12 },
      { pageId: A, slotId: "shop", device: "", referrerHost: "", count: 5 },
      { pageId: A, slotId: "", device: "wider", referrerHost: "", count: 2 },
      { pageId: A, slotId: "", device: "wider", referrerHost: OTHERS, count: 1 },
      { pageId: A, slotId: OTHERS, device: "", referrerHost: "", count: 1 },
      { pageId: B, slotId: "", device: "tablet", referrerHost: "", count: 1 },
    ]);
  });

  test("the bound: a page's day keeps its hundred largest groups of views and of clicks by name, whatever a stranger posted, and counts the rest together, by device for the views; its totals stay whole; a page none of whose groups an answer holds is counted all the same", async () => {
    // 150 referrers at a phone's width and 20 at a tablet's, each seen once but the first ten; 130 slots clicked once each but one
    const groups = [
      ...Array.from({ length: 150 }, (_, i) => g(A, "view", "", `site-${String(i).padStart(3, "0")}.example`, "phone", i < 10 ? 50 - i : 1)),
      ...Array.from({ length: 20 }, (_, i) => g(A, "view", "", `tab-${i}.example`, "tablet", 1)),
      ...Array.from({ length: 130 }, (_, i) => g(A, "click", `made-up-${i}`, "", "", i === 0 ? 9 : 1)),
    ];
    const totals = [t(A, "view", "phone", 140 + 455), t(A, "view", "tablet", 20), t(A, "click", "", 129 + 9), t(B, "view", "wider", 4), t(B, "click", "", 2)];
    const rows = await countBatch(asking(groups, totals).ask, "2026-12-10", [A, B]);
    const ofA = rows.filter((r) => r.pageId === A), views = ofA.filter((r) => r.slotId === ""), clicks = ofA.filter((r) => r.slotId !== "");
    expect([views.filter((r) => r.referrerHost !== OTHERS).length, clicks.filter((r) => r.slotId !== OTHERS).length]).toEqual([ROLLUP.kept, ROLLUP.kept]);
    // the largest kept by name: the ten seen most, and the busiest link
    expect(views.slice(0, 10).map((r) => r.count)).toEqual([50, 49, 48, 47, 46, 45, 44, 43, 42, 41]);
    expect(clicks[0]).toEqual({ pageId: A, slotId: "made-up-0", device: "", referrerHost: "", count: 9 });
    // the rest together: a row for each device, and one for the clicks
    expect(ofA.filter((r) => r.referrerHost === OTHERS || r.slotId === OTHERS)).toEqual([
      { pageId: A, slotId: "", device: "phone", referrerHost: OTHERS, count: 595 - views.filter((r) => r.device === "phone" && r.referrerHost !== OTHERS).reduce((n, r) => n + r.count, 0) },
      { pageId: A, slotId: "", device: "tablet", referrerHost: OTHERS, count: 20 - views.filter((r) => r.device === "tablet" && r.referrerHost !== OTHERS).reduce((n, r) => n + r.count, 0) },
      { pageId: A, slotId: OTHERS, device: "", referrerHost: "", count: 30 },
    ]);
    // whole: the rows of each kind and device add up to its total
    const sum = (rs: DayCount[]) => rs.reduce((n, r) => n + r.count, 0);
    expect([sum(views.filter((r) => r.device === "phone")), sum(views.filter((r) => r.device === "tablet")), sum(clicks)]).toEqual([595, 20, 138]);
    expect(ofA.length).toBeLessThanOrEqual(2 * ROLLUP.kept + VIEWPORTS_AND_CLICKS);
    // B, beyond what the answer held: counted all the same, together
    expect(rows.filter((r) => r.pageId === B)).toEqual([{ pageId: B, slotId: "", device: "wider", referrerHost: OTHERS, count: 4 }, { pageId: B, slotId: OTHERS, device: "", referrerHost: "", count: 2 }]);
  });

  test("Instagram's and TikTok's views are kept by name whatever a stranger posted (item 23b): asked for on their own, kept beside the hundred largest and never folded into the rest, one row a host and device; a group in both answers is one row", async () => {
    // a stranger's 150 made-up referrers, each larger than the one view from Instagram's link, which the groups' answer does not hold at all (past its limit)
    const flood = Array.from({ length: 150 }, (_, i) => g(A, "view", "", `flood-${String(i).padStart(3, "0")}.example`, "phone", 5));
    const bio = [g(A, "view", "", "l.instagram.com", "phone", 1), g(A, "view", "", "com.zhiliaoapp.musically", "tablet", 2), g(A, "view", "", "tiktok.com", "phone", 5)];
    // TikTok's own host is in both answers: one row of it
    const rows = await countBatch(asking([...flood, bio[2]!], [t(A, "view", "phone", 150 * 5 + 1 + 5), t(A, "view", "tablet", 2)], bio).ask, "2026-12-10", [A]);
    const named = (host: string) => rows.filter((r) => r.referrerHost === host);
    expect([named("l.instagram.com"), named("com.zhiliaoapp.musically"), named("tiktok.com")]).toEqual([
      [{ pageId: A, slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 1 }],
      [{ pageId: A, slotId: "", device: "tablet", referrerHost: "com.zhiliaoapp.musically", count: 2 }],
      [{ pageId: A, slotId: "", device: "phone", referrerHost: "tiktok.com", count: 5 }],
    ]);
    // the hundred largest of the rest by name, the others together: the day stays whole
    expect(rows.filter((r) => r.referrerHost.startsWith("flood-")).length).toBe(ROLLUP.kept);
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(150 * 5 + 1 + 5 + 2);
    expect(bioQuery("2026-12-10", [A])).toBe("SELECT index1 AS page, blob2 AS kind, blob3 AS slot, blob4 AS referrer, blob5 AS device, SUM(_sample_interval) AS total FROM scena_beacons"
      + ` WHERE timestamp >= toDateTime('2026-12-10 00:00:00', 'Etc/UTC') AND timestamp < toDateTime('2026-12-11 00:00:00', 'Etc/UTC') AND index1 IN ('${A}')`
      + " AND blob2 = 'view' AND blob4 IN ('instagram.com', 'www.instagram.com', 'l.instagram.com', 'com.instagram.android', 'tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'com.zhiliaoapp.musically')"
      + " GROUP BY page, kind, slot, referrer, device FORMAT JSON");
    // its answer is held to the same rules as the others'
    await expect(countBatch(asking([], [], [g(A, "view", "", "Not A Host", "phone", 1)]).ask, "2026-12-10", [A])).rejects.toThrow(/^Analytics Engine answered/);
  });

  test("an answer that is not what the Worker writes is kept nowhere: a page not asked for, a count that is not one, a view with a slot, a click with a device or a referrer, a host that is not one, a device the Worker has not, a column missing", async () => {
    const wrong = [
      [g(randomUUID(), "view", "", "", "phone", 1)], [g(A, "view", "", "", "phone", 0)], [g(A, "view", "", "", "phone", "1.5")], [g(A, "view", "", "", "phone", -3)], [g(A, "view", "", "", "phone", "12345678901234567")],
      [g(A, "view", "shop", "", "phone", 1)], [g(A, "click", "shop", "", "phone", 1)], [g(A, "click", "shop", "x.example", "", 1)], [g(A, "click", "", "", "", 1)], [g(A, "click", "*", "", "", 1)],
      [g(A, "view", "", "Not A Host", "phone", 1)], [g(A, "view", "", "*", "phone", 1)], [g(A, "view", "", "", "desktop", 1)], [g(A, "visit", "", "", "phone", 1)], [{ page: A, kind: "view", device: "phone", total: 1 }],
    ];
    for (const groups of wrong) await expect(countBatch(asking(groups, []).ask, "2026-12-10", [A]), JSON.stringify(groups)).rejects.toThrow(/^Analytics Engine answered/);
    for (const totals of [[t(A, "view", "", 1)], [t(A, "click", "phone", 1)], [t(B, "view", "phone", 1)]]) await expect(countBatch(asking([], totals).ask, "2026-12-10", [A]), JSON.stringify(totals)).rejects.toThrow(/^Analytics Engine answered/);
  });
});
/** At most a row more than the kept groups for each of the three devices, and one for the clicks. */
const VIEWPORTS_AND_CLICKS = 4;

describe("which days a run counts, and its time (stats/rollup.ts, countDays)", () => {
  test("a day is counted once it has been over for two hours: at 03:00 UTC the day before; at 01:30 not yet; eighty days back at most; the manual run's day is one of these, of the calendar", () => {
    expect(countable(NIGHT)).toEqual({ first: "2026-09-22", last: "2026-12-10" });
    expect(countable(Date.UTC(2026, 11, 11, 1, 30))).toEqual({ first: "2026-09-21", last: "2026-12-09" });
    expect(countable(Date.UTC(2026, 11, 11, 2))).toEqual({ first: "2026-09-22", last: "2026-12-10" });
    expect(["2026-12-10", "2026-09-22", "2026-11-01"].map((d) => dayNamed(d, NIGHT))).toEqual(["2026-12-10", "2026-09-22", "2026-11-01"]);
    expect(["2026-12-11", "2026-09-21", "2026-12-1", "2026-02-30", "2027-01-01", "yesterday", "", "2026-12-10 ", "2026-12-10\nnightly: forged"].map((d) => dayNamed(d, NIGHT))).toEqual(Array(9).fill(null));
    expect(dayNamed("2026-12-10", Date.UTC(2026, 11, 11, 1, 59))).toBeNull();
  });

  /** A run's queries over `pages`, on a clock, with the days counted; what it set and noted. */
  function run(pages: string[], counted: string[] = [], over: Partial<CountQueries> = {}) {
    const set: { day: string; pages: number }[] = [], done: string[] = [];
    let pagesRead = 0;
    const q: CountQueries = {
      pages: async () => { pagesRead++; return pages; },
      counted: async (first, last) => counted.filter((d) => d >= first && d <= last),
      set: async (input) => { set.push({ day: input.day, pages: input.pageIds.length }); return input.rows.length; },
      done: async (day) => { done.push(day); },
      ask: asking([], []).ask, now: () => NIGHT, ...over,
    };
    return { q, set, done, pagesRead: () => pagesRead };
  }

  test("every day not counted among the eighty latest, the oldest first: a night the job did not run is counted the next; each day's pages two hundred to a query; a day noted once every page of it is", async () => {
    const pages = Array.from({ length: 450 }, () => randomUUID()).sort();
    const all = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2026, 8, 22) + i * DAY).toISOString().slice(0, 10));
    // every day counted but the last three: the job missed two nights
    const r = run(pages, all.slice(0, 77));
    expect(await countDays(r.q, r.q.ask!, () => true)).toEqual({ days: 3, waiting: 0 });
    expect(r.done).toEqual(["2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(r.set).toEqual(["2026-12-08", "2026-12-09", "2026-12-10"].flatMap((day) => [{ day, pages: 200 }, { day, pages: 200 }, { day, pages: 50 }]));
    // run again at once: nothing due, and not even the pages read
    const again = run(pages, all);
    expect([await countDays(again.q, again.q.ask!, () => true), again.set, again.pagesRead()]).toEqual([{ days: 0, waiting: 0 }, [], 0]);
    // the day named (the manual run), counted again though it was
    const named = run(pages, all);
    expect(await countDays(named.q, named.q.ask!, () => true, "2026-12-01")).toEqual({ days: 1, waiting: 0 });
    expect([named.done, named.set.length]).toEqual([["2026-12-01"], 3]);
  });

  test("out of time: a day begun and not finished is not noted, and it and the days after it wait for the next run, which counts it whole", async () => {
    const pages = Array.from({ length: 450 }, () => randomUUID());
    let asks = 0;
    const r = run(pages, [], { set: async (input) => { asks++; return input.rows.length; } });
    // time for four batches: the first day whole (three), then one of the second's
    expect(await countDays(r.q, r.q.ask!, () => asks < 4)).toEqual({ days: 1, waiting: 79 });
    expect(r.done).toEqual(["2026-09-22"]);
  });

  test("a day that cannot be read or written (the SQL API failing, an answer that is no count) waits, logged by its day alone; the days after it are counted", async () => {
    const log = quiet();
    const pages = [A, B];
    const failing: AskAnalytics = async (query) => { if (query.includes(">= toDateTime('2026-12-09 00:00:00'")) throw new Error("Analytics Engine answered 503"); return []; };
    const r = run(pages, Array.from({ length: 77 }, (_, i) => new Date(Date.UTC(2026, 8, 22) + i * DAY).toISOString().slice(0, 10)), { ask: failing });
    expect(await countDays(r.q, failing, () => true)).toEqual({ days: 2, waiting: 1 });
    expect(r.done).toEqual(["2026-12-08", "2026-12-10"]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["nightly: the counts of 2026-12-09 could not be made, and wait for the next run: Analytics Engine answered 503"]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(A);
  });
});

describe("counting's settings (publishing/config.ts) and the SQL API on the wire (publishing/outside.ts)", () => {
  test("no token is a server that does not count; a token on publishing's account, at Cloudflare's API or the address given; a token with no account, or an address that is not https, is not set up, said by name", () => {
    expect(readCountingConfig({ SCENA_CLOUDFLARE_ACCOUNT_ID: "acc123" })).toBeNull();
    expect(readCountingConfig({ SCENA_ANALYTICS_API_TOKEN: " tok ", SCENA_CLOUDFLARE_ACCOUNT_ID: "acc123" })).toEqual({ ok: true, config: { url: "https://api.cloudflare.com/client/v4/accounts/acc123/analytics_engine/sql", token: "tok" } });
    expect(readCountingConfig({ SCENA_ANALYTICS_API_TOKEN: "tok", SCENA_CLOUDFLARE_ACCOUNT_ID: "acc123", SCENA_CLOUDFLARE_API_URL: "http://127.0.0.1:9/client/v4/" })).toEqual({ ok: true, config: { url: "http://127.0.0.1:9/client/v4/accounts/acc123/analytics_engine/sql", token: "tok" } });
    expect(readCountingConfig({ SCENA_ANALYTICS_API_TOKEN: "tok" })).toEqual({ ok: false, problems: ["SCENA_CLOUDFLARE_ACCOUNT_ID is not set"] });
    expect(readCountingConfig({ SCENA_ANALYTICS_API_TOKEN: "tok", SCENA_CLOUDFLARE_ACCOUNT_ID: "acc/../x", SCENA_CLOUDFLARE_API_URL: "http://api.cloudflare.com/client/v4" })).toEqual({ ok: false, problems: [
      "SCENA_CLOUDFLARE_ACCOUNT_ID has characters an id or a bucket name does not", "SCENA_CLOUDFLARE_API_URL must use https (plain http is accepted for this machine alone)"] });
  });

  test("one POST of the query, the token as a bearer token, to the account's analytics_engine/sql; its rows; a status, no answer, or an answer with no rows, an error naming the service and the status alone, never the query or the token", async () => {
    const stand = await startOutside(memoryStore().store);
    try {
      const setup = readCountingConfig(stand.env);
      if (!setup?.ok) throw new Error("the stand-in's configuration is not one");
      const ask = analyticsOf(setup.config), query = totalsQuery("2026-12-10", [A]);
      stand.points.push(point(Date.UTC(2026, 11, 10, 12), { page: A, kind: "view", device: "phone" }));
      expect(await ask(query)).toEqual([{ page: A, kind: "view", device: "phone", total: "1" }]);
      const [sent] = stand.seen.filter((s) => s.service === "analytics");
      expect([sent!.method, sent!.path, sent!.headers.authorization, sent!.body]).toEqual(["POST", `/client/v4/accounts/${stand.env.SCENA_CLOUDFLARE_ACCOUNT_ID}/analytics_engine/sql`, `Bearer ${stand.env.SCENA_ANALYTICS_API_TOKEN}`, query]);
      stand.fail.analytics = 503;
      const failed = await ask(query).then(() => "", (e: Error) => e.message);
      expect(failed).toBe("Analytics Engine answered 503");
      stand.fail.analytics = undefined;
      expect(await analyticsOf({ ...setup.config, token: "not-it" })(query).then(() => "", (e: Error) => e.message)).toBe("Analytics Engine answered 403");
      // a query the stand-in does not take (as the API would not): no rows
      expect(await ask("SELECT count() AS n FROM other_dataset FORMAT JSON").then(() => "", (e: Error) => e.message)).toBe("Analytics Engine answered 400");
      expect(await analyticsOf({ url: "http://127.0.0.1:9/sql", token: "t" })(query).then(() => "", (e: Error) => e.message)).toMatch(/^Analytics Engine did not answer \(/);
    } finally {
      await stand.close();
    }
  });
});

describe("the manual run for a day: the same route, the same secret, the day named (app/nightly/route.ts)", () => {
  test("asked without the secret it is an address with nothing at it, and counts nothing; with it, the day named alone, counted again, its numbers in the answer and the log; a day that cannot be counted is a 400; a server that does not count, a 503", async () => {
    const SECRET = `the-job's-secret-${randomUUID()}`;
    const counted: string[] = [];
    let ask: AskAnalytics | null = async () => [];
    const q = () => ({ pages: async () => [A], counted: async () => [], set: async (input: { day: string }) => { counted.push(input.day); return 0; }, done: async () => {}, ask, now: () => NIGHT }) as CountQueries;
    let others = 0;
    vi.doMock("server-only", () => ({}));
    vi.doMock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } }));
    vi.doMock("../publishing/queries.ts", () => ({ takeDownQueries: () => { others++; return {}; } }));
    vi.doMock("../account/queries.ts", () => ({ finishingQueries: () => { others++; return {}; } }));
    vi.doMock("../stats/queries.ts", () => ({ countQueries: q }));
    const log = vi.spyOn(console, "log").mockImplementation(() => {}), error = quiet();
    try {
      vi.resetModules();
      const route = await import("../app/nightly/route.ts");
      vi.stubEnv("CRON_SECRET", SECRET);
      const asks = (day: string, authorization?: string) => route.GET(new Request(`http://app.example/nightly?day=${encodeURIComponent(day)}`, { headers: authorization ? { authorization } : {} })).then((r) => r, (e: Error) => e.message);
      expect([await asks("2026-12-10"), await asks("2026-12-10", "Bearer wrong"), await asks("2026-12-10", SECRET)]).toEqual(Array(3).fill("NEXT_HTTP_ERROR_FALLBACK;404"));
      expect(counted).toEqual([]);
      const answer = await asks("2026-12-10", `Bearer ${SECRET}`) as Response;
      expect([answer.status, await answer.json(), counted, others]).toEqual([200, { counts: { days: 1, waiting: 0 } }, ["2026-12-10"], 0]);
      expect(String(log.mock.calls.at(-1)?.[0])).toMatch(/^nightly: the day named, 2026-12-10: days counted 1, still waiting 0; in \d+\.\d s$/);
      for (const day of ["2026-12-11", "2026-09-21", "2026-12-10' OR '1", ""]) expect((await asks(day, `Bearer ${SECRET}`) as Response).status, day).toBe(400);
      expect(counted).toEqual(["2026-12-10"]);
      ask = null;
      expect((await asks("2026-12-10", `Bearer ${SECRET}`) as Response).status).toBe(503);
      expect(error.mock.calls.map((c) => String(c[0]))).toEqual([...Array(4).fill("nightly: the day named is not one that can be counted"), "nightly: counting is not set up on this server, so no day was counted"]);
      expect(JSON.stringify([log.mock.calls, error.mock.calls])).not.toContain(SECRET);
    } finally {
      for (const name of ["server-only", "next/navigation", "../publishing/queries.ts", "../account/queries.ts", "../stats/queries.ts"]) vi.doUnmock(name);
    }
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/stats.test.ts: the rollup's tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the rollup on Postgres, with the stand-in for the SQL API answering from the Worker's data points (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database, stand: StandIns, ask: AskAnalytics;
  beforeAll(async () => {
    t = await createTestDatabase(); db = t.db; await migrate(db);
    stand = await startOutside(memoryStore().store);
    const setup = readCountingConfig(stand.env);
    if (!setup?.ok) throw new Error("the stand-in's configuration is not one");
    ask = analyticsOf(setup.config);
  }, 60_000);
  afterAll(async () => { await stand?.close(); await t?.drop(); }, 60_000);
  afterEach(() => { stand.points.length = 0; stand.fail.analytics = undefined; });

  /** A page published once, as the rollup finds it. */
  const published = async () => (await publishedOn(db)).pageId;
  /** The run's queries on this database and the stand-in, on a clock. */
  const queries = (now = NIGHT): CountQueries => ({
    pages: () => pagesCounted(db), counted: (first, last) => daysCounted(db, first, last), set: (input) => setDayCounts(db, input), done: (day) => noteDayCounted(db, day), ask, now: () => now,
  });
  const rowsOf = async (pageId: string) => [...await db.$client<{ day: string; slot: string; device: string; referrer: string; count: number }[]>`
    select day::text, slot_id as slot, device, referrer_host as referrer, count::int from page_stats_daily where page_id = ${pageId} order by day, slot_id, device, referrer_host`];
  const D10 = Date.UTC(2026, 11, 10), D9 = Date.UTC(2026, 11, 9);

  test("a day's totals are the SQL API's, page by page, the sample intervals summed; a point whose id names no page is kept nowhere; run twice, the counts are unchanged; a point that comes after the day was counted waits for the day named again", async () => {
    const pia = await published(), kim = await published(), nobody = randomUUID();
    stand.points.push(
      point(D10 + 1 * H, { page: pia, kind: "view", referrer: "l.instagram.com", device: "phone" }),
      point(D10 + 2 * H, { page: pia, kind: "view", referrer: "l.instagram.com", device: "phone" }, 3),
      point(D10 + 3 * H, { page: pia, kind: "view", device: "wider" }),
      point(D10 + 4 * H, { page: pia, kind: "click", slot: "shop" }, 5),
      point(D10 + 23 * H + 59 * 60_000, { page: kim, kind: "click", slot: "newsletter" }),
      // the day before, and the day after (today): other days
      point(D9 + 12 * H, { page: pia, kind: "view", device: "phone" }),
      point(D10 + DAY + H, { page: pia, kind: "view", device: "phone" }),
      // an id no page has, and a bot's word in a slot the Worker would never have let through is not here: the dataset holds what the Worker wrote
      point(D10 + 5 * H, { page: nobody, kind: "view", device: "phone" }),
    );
    // the window's earlier days counted already, as after a night's run: the 9th and 10th are due
    for (let d = Date.UTC(2026, 8, 22); d < D9; d += DAY) await noteDayCounted(db, new Date(d).toISOString().slice(0, 10));
    expect(await countDays(queries(), ask, () => true)).toEqual({ days: 2, waiting: 0 });
    const piaRows = [
      { day: "2026-12-09", slot: "", device: "phone", referrer: "", count: 1 },
      { day: "2026-12-10", slot: "", device: "phone", referrer: "l.instagram.com", count: 4 },
      { day: "2026-12-10", slot: "", device: "wider", referrer: "", count: 1 },
      { day: "2026-12-10", slot: "shop", device: "", referrer: "", count: 5 },
    ];
    expect([await rowsOf(pia), await rowsOf(kim)]).toEqual([piaRows, [{ day: "2026-12-10", slot: "newsletter", device: "", referrer: "", count: 1 }]]);
    expect(await db.$client`select 1 from page_stats_daily where page_id = ${nobody}`).toHaveLength(0);
    // a day's totals, page by page and kind by kind, as the SQL API says them
    for (const page of [pia, kim]) {
      const fromApi = await ask(totalsQuery("2026-12-10", [page]));
      const fromTable = await db.$client<{ kind: string; device: string; total: string }[]>`select case when slot_id = '' then 'view' else 'click' end as kind, device, sum(count)::text as total
        from page_stats_daily where page_id = ${page} and day = '2026-12-10' group by 1, 2`;
      const asKey = (r: Record<string, unknown>) => `${r.kind} ${r.device} ${r.total}`;
      expect(fromTable.map(asKey).sort()).toEqual(fromApi.map(asKey).sort());
    }
    // run again: nothing due, nothing changed; the day named again: the same rows, set again
    expect(await countDays(queries(), ask, () => true)).toEqual({ days: 0, waiting: 0 });
    expect(await countDays(queries(), ask, () => true, "2026-12-10")).toEqual({ days: 1, waiting: 0 });
    expect(await rowsOf(pia)).toEqual(piaRows);
    // a point Analytics Engine writes after the day was counted: the night's run leaves the day as it was; the day named takes it
    stand.points.push(point(D10 + 23 * H, { page: pia, kind: "view", device: "wider" }));
    await countDays(queries(NIGHT + DAY), ask, () => true);
    expect((await rowsOf(pia)).find((r) => r.day === "2026-12-10" && r.device === "wider")!.count).toBe(1);
    await countDays(queries(NIGHT + DAY), ask, () => true, "2026-12-10");
    expect((await rowsOf(pia)).find((r) => r.day === "2026-12-10" && r.device === "wider")!.count).toBe(2);
  });

  test("a row an earlier count wrote and a later one no longer finds is gone; the bound end to end, the rest counted together and the day's total whole; the SQL API failing writes nothing and leaves the day to wait", async () => {
    const pia = await published();
    for (let i = 0; i < 130; i++) stand.points.push(point(D10 + i * 60_000, { page: pia, kind: "view", referrer: `r${i}.example`, device: "tablet" }, i === 0 ? 7 : undefined));
    await countDays(queries(), ask, () => true, "2026-12-10");
    const bounded = await rowsOf(pia);
    expect([bounded.length, bounded.filter((r) => r.count === 1).length, bounded.find((r) => r.referrer === OTHERS)?.count, bounded.reduce((s, r) => s + r.count, 0)]).toEqual([ROLLUP.kept + 1, ROLLUP.kept - 1, 30, 136]);
    expect(bounded.find((r) => r.referrer === "r0.example")?.count).toBe(7);
    // the points of the day as they are now hold none of those referrers' views but the first's (a count earlier made of what was then there)
    stand.points.splice(1);
    await countDays(queries(), ask, () => true, "2026-12-10");
    expect(await rowsOf(pia)).toEqual([{ day: "2026-12-10", slot: "", device: "tablet", referrer: "r0.example", count: 7 }]);
    // the SQL API failing: nothing set, the day not noted, the rows as they were
    const log = quiet();
    stand.points.push(point(D10 + 2 * H, { page: pia, kind: "click", slot: "shop" }));
    stand.fail.analytics = 500;
    expect(await countDays(queries(Date.UTC(2026, 11, 20, 3)), ask, () => true, "2026-12-10")).toEqual({ days: 0, waiting: 1 });
    expect(await rowsOf(pia)).toEqual([{ day: "2026-12-10", slot: "", device: "tablet", referrer: "r0.example", count: 7 }]);
    expect(String(log.mock.calls[0]?.[0])).toBe("nightly: the counts of 2026-12-10 could not be made, and wait for the next run: Analytics Engine answered 500");
  });
});
