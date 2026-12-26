// The checks of tools/verify-web.ts for the stats page (item 18, issue 33; docs/adr/0019-stats-page.md),
// going on from item 17's counts (tools/takedown-checks.ts): the page counted there, its day's view and
// click in the database, is the Free account's here. Against the local stack and the stand-in for the
// SQL API (tools/outside.ts), whose points are what the Worker wrote and what a check gives it; the
// database's days are the nightly job's own, asked for with its secret. Checks wait for state, never
// for time.
//
// What is checked, in order: the way to the page in the studio's top bar, at 1440 px with its word,
// at 1024 px its icon alone, and below that in More, and below 372 px the way to the account page there
// too, followed by the keyboard; the page of an account whose page is not published; the Free account's
// page while the SQL API does not answer (the warning line, the days the database holds), then as it
// is: "the numbers match the rollup" (each day before the seam as the job counted it, today's
// from the SQL API, a point of a day already counted not counted twice), the range held to seven days
// whatever the address asks, the locks, the "With Pro" line, no Pro list and none asked of the SQL API;
// the days as a table and back, with JavaScript and without; the readout by the pointer
// and by the keyboard; a Pro account's page at 7 and 30 days, its three lists, and the readout up at 30 days when Back brings 7 days; no view yet; signed out; at 375 px, at 200% zoom, in dark, with reduced motion and in forced colours; and
// no error logged.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { publicUrl } from "@scena/scene";
import { dayAfter, daysOf } from "../apps/web/stats/analytics.ts";
import { PLAN } from "../apps/web/billing/messages.ts";
import { STATS, n, readoutDay, readoutSaid, tableDay } from "../apps/web/stats/messages.ts";
import { ACCOUNT } from "../apps/web/account/messages.ts";
import { axeLooks, keys, type AxeFinding } from "./a11y.ts";
import type { accountPeople } from "./autosave-checks.ts";
import { TOP_BAR, settled, type TopBar } from "./checks.ts";
import type { Point, StandIns } from "./outside.ts";

type People = ReturnType<typeof accountPeople>;
type Person = Awaited<ReturnType<People["person"]>>;

export interface StatsRun {
  origin: string;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
  h: People;
  stand: StandIns;
  /** The nightly job asked for one day, as Vercel's Cron asks, with the secret. */
  countDay: (day: string) => Promise<Response>;
  /** The Free account of item 17's counts: signed in, its page published, its view and click of `day` counted into the database. */
  free: { person: Person; pageId: string };
  /** The day item 17's check counted. */
  day: string;
  /** An account whose page is published and has nothing counted (takedown-checks.ts's Kim). */
  quiet: { person: Person; handle: string };
  /** Signs in an account, runs `before` while its page is not published, publishes it at `handle`, and gives the account a subscription's row, which makes it Pro (account/plan.ts). */
  publishPro: (handle: string, before: (p: Person) => Promise<void>) => Promise<{ person: Person; pageId: string }>;
}

/** The stats page as a person sees it: its words and numbers, each part where the sheets put it, and whether anything runs off the side. */
interface Seen {
  title: string; lead: string; address: { text: string; href: string | null; target: string | null } | null; state: string;
  range: { tag: string; text: string; current: boolean; href: string | null }[];
  unread: { text: string; warn: boolean; triangle: boolean; beforeFacts: boolean } | null;
  facts: string[][];
  chart: { name: string; focusable: boolean; width: number; hollow: number; names: string[] } | null;
  table: string[][];
  under: string; switched: { text: string; href: string | null } | null;
  lists: Record<string, { tally: string; rows: string[][]; none: string } | null>;
  pro: string; seePro: string | null; closing: string; noViews: { heading: string; text: string; href: string | null; target: string | null } | null; notPublished: string; studio: string | null;
  back: string; inside: boolean;
}
const SEEN_NOW = `(() => { const q = (s) => document.querySelector(s), t = (s) => (q(s) || {}).textContent || "", main = q("main"); if (!main) return null;
  const shown = (e) => !!e && e.getClientRects().length > 0;
  const probe = document.createElement("span"); probe.style.color = "var(--ui-warn)"; main.append(probe); const warn = getComputedStyle(probe).color; probe.remove();
  const unread = q('[data-ui="stats-unread"]'), facts = q('[data-ui="stats-views"]'), chart = [...document.querySelectorAll('[data-ui="stats-chart"]')].find(shown);
  const list = (id) => { const s = q('[data-ui="stats-' + id + '"]'); return s ? { tally: (s.querySelector("h2 + span") || {}).textContent || "", rows: [...s.querySelectorAll("li")].map((li) => [...li.children].map((c) => c.textContent)), none: (s.querySelector('[data-ui="stats-none"]') || {}).textContent || "" } : null; };
  const a = q('[data-ui="stats-address"]'), sw = q('[data-ui="stats-switch"]'), open = q('[data-ui="stats-open-page"]'), empty = q('[data-ui="stats-no-views"]');
  return { title: t("h1"), lead: t("h1 + p"), address: a ? { text: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target") } : null, state: t('[data-ui="stats-state"]'),
    range: [...document.querySelectorAll('[data-ui="stats-range"] > *')].map((e) => ({ tag: e.tagName.toLowerCase(), text: e.textContent, current: e.getAttribute("aria-current") === "true", href: e.getAttribute("href") })),
    unread: unread ? { text: unread.textContent, warn: getComputedStyle(unread).color === warn, triangle: !!unread.querySelector("svg.lucide-triangle-alert"), beforeFacts: !!facts && !!(unread.compareDocumentPosition(facts) & 4) } : null,
    facts: [...document.querySelectorAll('[data-ui="stats-views"], [data-ui="stats-clicks"]')].map((f) => [...f.children].map((c) => c.textContent)),
    chart: chart ? { name: chart.getAttribute("aria-label") || "", focusable: chart.tabIndex === 0, width: Math.round(chart.getBoundingClientRect().width), hollow: chart.querySelectorAll('circle[r="4.5"]').length,
      names: [...chart.querySelectorAll("text")].map((x) => x.textContent).filter((x) => x === "Views" || x === "Clicks") } : null,
    table: [...document.querySelectorAll('[data-ui="stats-table"] tr')].map((r) => [...r.children].map((c) => c.textContent)),
    under: t('[data-ui="stats-switch"]') ? sw.parentElement.querySelector("p").textContent : "", switched: sw ? { text: sw.textContent, href: sw.getAttribute("href") } : null,
    lists: { links: list("links"), sites: list("sites"), screens: list("screens"), countries: list("countries") },
    pro: t('[data-ui="stats-pro"]'), seePro: (q('[data-ui="stats-see-pro"]') || { getAttribute: () => null }).getAttribute("href"), closing: t('[data-ui="stats-closing"]'),
    noViews: empty ? { heading: t('[data-ui="stats-no-views"] h2'), text: t('[data-ui="stats-no-views"] p'), href: open && open.getAttribute("href"), target: open && open.getAttribute("target") } : null,
    notPublished: t('[data-ui="stats-not-published"]'), studio: (q('[data-ui="stats-open-studio"]') || { getAttribute: () => null }).getAttribute("href"),
    back: t("main > div:last-child a"),
    inside: document.documentElement.scrollWidth <= innerWidth && [...main.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) }; })()`;

/** The Stats link in the top bar, as a person sees it, and whether the account page's is there; and More's items. */
interface StatsBar extends TopBar { shown: boolean; person: boolean; icon: boolean; words: string; name: string; href: string }
const BAR_NOW = `(() => { const s = document.querySelector('[data-ui="stats-link"]'), shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
  return { ...${TOP_BAR}, shown: shown(s), person: shown(document.querySelector('[data-ui="account-link"]')), icon: shown(s && s.querySelector("svg")), words: shown(s && s.querySelector("span")) ? s.querySelector("span").textContent : "", name: s ? s.getAttribute("aria-label") : "", href: s ? s.getAttribute("href") : "" }; })()`;
const MORE_NOW = `[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.dataset.ui + " " + i.textContent)`;

export async function statsChecks({ origin, check, out, h, stand, countDay, free, day, quiet, publishPro }: StatsRun): Promise<void> {
  const seen = (p: Person) => p.page.eval<Seen | null>(SEEN_NOW);
  const today = new Date().toISOString().slice(0, 10), first = dayAfter(today, -6), week = daysOf({ first, last: today });
  const at = (d: string, hour = 12) => new Date(`${d}T${String(hour).padStart(2, "0")}:00:00Z`);
  const viewPoint = (pageId: string, d: string, referrer: string, device: string, country: string, n = 1, hour = 12): Point =>
    ({ at: at(d, hour), indexes: [pageId], blobs: [pageId, "view", "", referrer, device, country], ...(n > 1 ? { sampleInterval: n } : {}) });
  const clickPoint = (pageId: string, d: string, slot: string, n = 1): Point => ({ at: at(d, 13), indexes: [pageId], blobs: [pageId, "click", slot, "", "", "US"], ...(n > 1 ? { sampleInterval: n } : {}) });
  /** The page at `path`, once its title is there (and `ok` says yes to it). */
  const open = async (p: Person, path: string, ok: (s: Seen | null) => boolean = (s) => !!s?.title) => { await p.page.goto(`${origin}${path}`); return settled(() => seen(p), ok, 10_000); };
  const queriesSince = (from: number) => stand.seen.slice(from).filter((s) => s.service === "analytics").map((s) => s.body);
  /** Each day of the week, as the database holds it before the seam (the first day the rollup has not noted) and as the stand-in's points have it from there: what the page must show. */
  async function truth(pageId: string) {
    const noted = new Set((await h.sql<{ day: string }[]>`select day::text from page_stats_days where day between ${first} and ${today}`).map((r) => r.day));
    const seam = week.find((d) => !noted.has(d)) ?? dayAfter(today);
    const kept = await h.sql<{ day: string; views: number; clicks: number }[]>`select day::text, coalesce(sum(count) filter (where slot_id = ''), 0)::int as views, coalesce(sum(count) filter (where slot_id <> ''), 0)::int as clicks
      from page_stats_daily where page_id = ${pageId} and day >= ${first} and day < ${seam} group by day`;
    const each = new Map(week.map((d) => [d, { views: 0, clicks: 0 }]));
    for (const r of kept) each.set(r.day, { views: r.views, clicks: r.clicks });
    for (const pt of stand.points.filter((x) => x.indexes[0] === pageId)) {
      const d = pt.at.toISOString().slice(0, 10), e = each.get(d);
      if (!e || d < seam) continue;
      if (pt.blobs[1] === "view") e.views += pt.sampleInterval ?? 1; else e.clicks += pt.sampleInterval ?? 1;
    }
    return { seam, each };
  }

  // ── the Pro account: the top bar, and its page before it is published ─────────────────────
  const proHandle = `st-pro-${Date.now().toString(36)}`;
  let bar: Record<string, unknown> = {}, notPublished: { seen: Seen | null; asked: number } | null = null;
  const pro = await publishPro(proHandle, async (p) => {
    const widths: Record<number, StatsBar> = {}, more: Record<number, string[]> = {};
    const reached = (path: string) => settled(() => p.page.eval<string>(`location.pathname`).catch(() => ""), (at) => at === path, 10_000);
    const onMore = () => settled(() => p.page.eval<string[]>(MORE_NOW), (items) => items.length > 0);
    // where the bar has no room for one of the two, More has it: on each side of the two widths, and on the phones between them
    for (const width of [1440, 1024, 1023, 375, 372, 371, 360]) {
      await p.page.send("Emulation.setDeviceMetricsOverride", { width, height: width < 900 ? 812 : 900, deviceScaleFactor: 1, mobile: width < 900 });
      widths[width] = await settled(() => p.page.eval<StatsBar>(BAR_NOW), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
      await p.keys.clickOn('[data-ui="more"]');
      more[width] = await onMore();
      await p.keys.keyWith("Escape", "Escape", 0, 27);
      await settled(() => p.page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (gone) => gone, 3000);
    }
    // the account page by the keyboard alone, from More, which has the focus back as its menu closes; then the stats page, by a press
    await p.keys.pressEnter();
    await onMore();
    const focusOn = () => p.page.eval<string>(`document.activeElement?.dataset.ui || ""`);
    for (let i = 0; i < more[360]!.length && (await focusOn()) !== "menu-account"; i++) await p.keys.keyWith("ArrowDown", "ArrowDown", 0, 40);
    const byKeys = await focusOn();
    await p.keys.pressEnter();
    const viaKeys = await reached("/account");
    await p.page.goto(`${origin}/studio`);
    await h.studioReady(p);
    await p.keys.clickOn('[data-ui="more"]');
    await onMore();
    await p.keys.clickOn('[role="menu"] [data-ui="menu-stats"]');
    const viaMore = await reached("/stats");
    await p.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const asked = stand.seen.length;
    const s = await settled(() => seen(p), (x) => !!x?.notPublished, 10_000);
    notPublished = { seen: s, asked: queriesSince(asked).length };
    bar = { widths, more, byKeys, viaKeys, viaMore };
    await p.page.goto(`${origin}/studio`);
    await h.studioReady(p);
    await p.keys.clickOn('[data-ui="stats-link"]');
    bar.viaBar = await reached("/stats");
    await p.page.goto(`${origin}/studio`);
    await h.studioReady(p);
  });
  const w = bar.widths as Record<number, StatsBar>, inMore = bar.more as Record<number, string[]>, all = [1440, 1024, 1023, 375, 372, 371, 360];
  const statsItem = `menu-stats ${STATS.bar}`, accountItem = `menu-account ${ACCOUNT.title}`;
  check("the studio's top bar, signed in: \"Stats\" with its icon and its word at 1440 px, its icon alone at 1024 px, named \"Stats\" at both, leading to /stats; below 1024 px, where the bar has no room for it, an item of More that leads there; the bar's groups apart at each",
    w[1440]!.shown && w[1440]!.icon && w[1440]!.words === STATS.bar && w[1024]!.shown && w[1024]!.icon && w[1024]!.words === ""
    && [1440, 1024].every((x) => w[x]!.name === STATS.bar && w[x]!.href === "/stats") && all.every((x) => w[x]!.apart && w[x]!.over <= 0)
    && all.every((x) => w[x]!.shown === x >= 1024 && inMore[x]!.includes(statsItem) === x < 1024) && bar.viaMore === "/stats" && bar.viaBar === "/stats", bar);
  check("the way to the account page, the person icon in the bar down to 372 px, is \"Your account\" in More on a narrower phone and nowhere wider, right after Stats: reached by the arrow keys and followed with Enter",
    all.every((x) => w[x]!.person === x >= 372 && inMore[x]!.includes(accountItem) === x < 372) && [371, 360].every((x) => inMore[x]!.indexOf(accountItem) === inMore[x]!.indexOf(statsItem) + 1)
    && bar.byKeys === "menu-account" && bar.viaKeys === "/account", { more: inMore[360], byKeys: bar.byKeys, viaKeys: bar.viaKeys });
  const np = notPublished as { seen: Seen | null; asked: number } | null;
  check("an account whose page is not published: \"Stats\", \"Your page is not published yet. Once it is, its views and clicks show here.\" and \"Open the studio\" (primary, to the studio); the way back; nothing asked of the SQL API",
    np?.seen?.title === STATS.title && np.seen.notPublished === STATS.notPublished && np.seen.studio === "/studio" && np.seen.back.includes(STATS.back) && np.seen.facts.length === 0 && np.asked === 0, np);

  // ── the points: the Pro page's of `day`, counted by the job; then each page's of today ────
  stand.points.push(
    viewPoint(pro.pageId, day, "l.instagram.com", "phone", "IT", 3), viewPoint(pro.pageId, day, "com.instagram.android", "phone", "US"), viewPoint(pro.pageId, day, "", "wider", ""),
    clickPoint(pro.pageId, day, "shop", 2), clickPoint(pro.pageId, day, "gone-link"));
  const counted = await countDay(day);
  check("the nightly job, the day named, counts the Pro page's points of that day", counted.status === 200, counted.status);
  // a point Analytics Engine writes after the day was counted: the page must not count it
  const late = viewPoint(free.pageId, day, "", "phone", "IT", 1, 20);
  stand.points.push(
    viewPoint(free.pageId, today, "l.instagram.com", "phone", "IT", 1, 0), viewPoint(free.pageId, today, "", "tablet", "DE", 1, 0), clickPoint(free.pageId, today, "newsletter"),
    viewPoint(pro.pageId, today, "t.co", "tablet", "IT", 2, 0), clickPoint(pro.pageId, today, "newsletter"));
  const fromFree = await truth(free.pageId);
  stand.points.push(late);

  // ── Free, while the SQL API does not answer ──────────────────────────────────────────────
  const fp = free.person;
  await fp.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  stand.fail.analytics = 503;
  const failing = await open(fp, "/stats", (s) => !!s?.facts.length);
  stand.fail.analytics = undefined;
  const knownViews = week.filter((d) => d < fromFree.seam).reduce((s, d) => s + fromFree.each.get(d)!.views, 0);
  check("the SQL API not answering: sheet AA's warning line, in the warning colour with the triangle, above the two numbers; the numbers of the days the database holds, today's \"–\"; the table's days from the seam \"–\"",
    failing?.unread?.text === STATS.unread && failing.unread.warn && failing.unread.triangle && failing.unread.beforeFacts
    && JSON.stringify(failing.facts[0]) === JSON.stringify([STATS.views, n(knownViews), STATS.today(STATS.none)]), { unread: failing?.unread, facts: failing?.facts, seam: fromFree.seam });

  // ── Free, as it is: the numbers match the rollup ────────────────────────────────────────────
  const asked = stand.seen.length;
  const freeSeen = await open(fp, "/stats", (s) => !!s?.facts.length && !s.unread);
  const views = [...fromFree.each.values()].reduce((s, e) => s + e.views, 0), clicks = [...fromFree.each.values()].reduce((s, e) => s + e.clicks, 0);
  const todays = fromFree.each.get(today)!;
  await fp.keys.clickOn('[data-ui="stats-switch"]');
  const asTable = await settled(() => seen(fp), (s) => !!s && s.table.length === 8, 10_000);
  const rowsWanted = [[STATS.table.day, STATS.table.views, STATS.table.clicks], ...week.map((d) => [tableDay(d, today), n(fromFree.each.get(d)!.views), n(fromFree.each.get(d)!.clicks)])];
  check("the numbers match the rollup: each day before the seam as the nightly job counted it into the database, today's from the SQL API, given to the stand-in, and a point of a day already counted not counted twice; the two facts, today so far and the click-through",
    !!freeSeen && !freeSeen.unread && JSON.stringify(freeSeen.facts) === JSON.stringify([[STATS.views, n(views), STATS.today(n(todays.views))], [STATS.clicks, n(clicks), STATS.clickThrough(views ? `${Math.round((clicks / views) * 100)}%` : STATS.none)]])
    && fromFree.each.get(day)!.views === 1 && todays.views === 2 && todays.clicks === 1 && JSON.stringify(asTable?.table) === JSON.stringify(rowsWanted) && fromFree.seam > day,
    { facts: freeSeen?.facts, table: asTable?.table, wanted: rowsWanted, seam: fromFree.seam, day });
  const sent = queriesSince(asked);
  check("Free at 7 days, as sheet Y draws it: the address and \"Published\", 7 days current, 30 and 90 days locked (no link, \", with Pro\" to a screen reader), the chart with today's two hollow points and each line named, the note, Links with the clicks' tally, the \"With Pro\" line and its \"See Pro\", to /pro (sheet AD), the closing note; no Pro list, and none asked of the SQL API: only the days and the links, from the seam",
    !!freeSeen?.address && freeSeen.title === STATS.title && freeSeen.address.href === publicUrl(freeSeen.address.text.replace("scena.example/", "")) && freeSeen.address.target === "_blank" && freeSeen.state === STATS.published
    && JSON.stringify(freeSeen.range.map((r) => [r.tag, r.text, r.current])) === JSON.stringify([["a", "7 days", true], ["span", `30 days${STATS.locked}`, false], ["span", `90 days${STATS.locked}`, false]])
    && freeSeen.chart?.name === STATS.chart && freeSeen.chart.hollow === 2 && freeSeen.chart.names.join(" ") === "Views Clicks" && freeSeen.under === STATS.under && freeSeen.switched?.text === STATS.showTable
    && freeSeen.lists.links?.tally === STATS.clicksTally(clicks) && !freeSeen.lists.sites && !freeSeen.lists.screens && !freeSeen.lists.countries
    && freeSeen.pro === `${STATS.pro}${STATS.proText} ${PLAN.see}` && freeSeen.seePro === "/pro" && freeSeen.closing === STATS.closing && freeSeen.back.includes(STATS.back) && freeSeen.inside
    && sent.length === 2 && sent.every((q) => q.includes(`toDateTime('${fromFree.seam} 00:00:00'`) && q.includes(free.pageId) && !/blob4|blob5|blob6/.test(q)),
    { range: freeSeen?.range, chart: freeSeen?.chart, links: freeSeen?.lists.links, pro: freeSeen?.pro, sent });
  // the address asks for more: the gate holds; a Pro list's name in the address, nothing
  const sinceGate = stand.seen.length;
  const gated: { path: string; current?: string[]; facts?: string[][]; lists: boolean }[] = [];
  for (const path of ["/stats?days=30", "/stats?days=90", "/stats?days=30&lists=countries", "/stats?days=7%27%20OR%20%271"]) {
    const s = await open(fp, path, (x) => !!x?.facts.length);
    gated.push({ path, current: s?.range.filter((r) => r.current).map((r) => r.text), facts: s?.facts, lists: !!(s?.lists.sites || s?.lists.countries) });
  }
  check("Free, its address asking for 30 or 90 days or a Pro list: seven days, the same numbers, no Pro list, and nothing more asked of the SQL API than the days and the links",
    gated.every((g) => JSON.stringify(g.current) === JSON.stringify(["7 days"]) && JSON.stringify(g.facts) === JSON.stringify(freeSeen?.facts) && !g.lists)
    && queriesSince(sinceGate).every((q) => !/blob4|blob5|blob6/.test(q)), gated);

  // ── the days as a table and back: by the keyboard, and without JavaScript ─────────────────
  await open(fp, "/stats");
  const k = keys(fp.page);
  await k.tabTo("stats-switch");
  await k.press("Enter");
  const tableByKeys = await settled(async () => ({ s: await seen(fp), focus: await k.focused() }), (x) => !!x.s && x.s.table.length === 8, 10_000);
  await k.press("Enter");
  const chartByKeys = await settled(async () => ({ s: await seen(fp), focus: await k.focused() }), (x) => !!x.s?.chart && x.s.table.length === 0, 10_000);
  await fp.page.send("Emulation.setScriptExecutionDisabled", { value: true });
  const noScript = await open(fp, "/stats?days=7&table", (s) => !!s && s.table.length === 8);
  await fp.keys.clickOn('[data-ui="stats-switch"]');
  const noScriptBack = await settled(() => seen(fp), (s) => !!s?.chart && s.table.length === 0, 10_000);
  await fp.page.send("Emulation.setScriptExecutionDisabled", { value: false });
  check("\"Show the days as a table\": the chart gives way to the table, and the link reads \"Show the chart\"; pressed again, the chart; by the keyboard, the focus staying on the link both ways; and without JavaScript, by the address (?table), both ways; without JavaScript the chart takes no focus",
    tableByKeys.s?.switched?.text === STATS.showChart && !tableByKeys.s.chart && tableByKeys.focus.ui === "stats-switch" && chartByKeys.s?.switched?.text === STATS.showTable && chartByKeys.focus.ui === "stats-switch"
    && noScript?.switched?.text === STATS.showChart && noScript.switched.href === "/stats?days=7" && !!noScriptBack?.chart && noScriptBack.chart.focusable === false,
    { table: tableByKeys.s?.switched, focus: [tableByKeys.focus.ui, chartByKeys.focus.ui], noScript: noScript?.switched, back: noScriptBack?.chart });

  // ── the readout, by the pointer and by the keyboard ────────────────────────────────────────
  await open(fp, "/stats", (s) => !!s?.chart?.focusable);
  const twoBack = week[4]!, yesterday = week[5]!;
  const READOUT = `(() => { const r = [...document.querySelectorAll('[data-ui="stats-readout"]')].find((e) => e.getClientRects().length); return r ? [...r.children].map((c) => c.textContent) : null; })()`;
  const dayAt = await fp.page.call<[number, number]>(`(i) => { const c = [...document.querySelectorAll('[data-ui="stats-chart"]')].find((e) => e.getClientRects().length), svg = c.querySelector("svg"), b = svg.getBoundingClientRect(), w = svg.viewBox.baseVal.width;
    return [b.left + ((34 + (i * (w - 92)) / 6) / w) * b.width, b.top + b.height / 2]; }`, 4);
  await fp.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dayAt[0], y: dayAt[1] });
  const byPointer = await settled(() => fp.page.eval<string[] | null>(READOUT), (r) => !!r, 5000);
  await fp.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  const gone = await settled(() => fp.page.eval<string[] | null>(READOUT), (r) => !r, 5000);
  const wantAt = (d: string) => [readoutDay(d, today, 7), STATS.viewsTally(fromFree.each.get(d)!.views), STATS.clicksTally(fromFree.each.get(d)!.clicks)];
  await k.tabTo("stats-chart");
  const onFocus = await settled(() => fp.page.eval<string[] | null>(READOUT), (r) => !!r, 5000);
  await k.press("ArrowLeft");
  const left = await settled(async () => ({ r: await fp.page.eval<string[] | null>(READOUT), said: await fp.page.eval<string>(`[...document.querySelectorAll('[data-ui="stats-said"]')].map((e) => e.textContent).join("")`) }),
    (x) => JSON.stringify(x.r) === JSON.stringify(wantAt(yesterday)), 5000);
  const chartFocus = await k.focused();
  await k.press("Escape");
  const escaped = await settled(() => fp.page.eval<string[] | null>(READOUT), (r) => !r, 5000);
  check("the readout (sheet AA): under the pointer, the day it is over, its views and its clicks; gone when the pointer leaves; by the keyboard, the chart takes the focus (named, showing it) with today's, the arrow keys go from day to day and each is said to a screen reader; Escape puts it away",
    JSON.stringify(byPointer) === JSON.stringify(wantAt(twoBack)) && gone === null && JSON.stringify(onFocus) === JSON.stringify(wantAt(today))
    && JSON.stringify(left.r) === JSON.stringify(wantAt(yesterday)) && left.said === readoutSaid(yesterday, today, fromFree.each.get(yesterday)!.views, fromFree.each.get(yesterday)!.clicks)
    && chartFocus.ui === "stats-chart" && chartFocus.name === STATS.chart && chartFocus.shown && escaped === null,
    { byPointer, onFocus, left, focus: chartFocus, want: [wantAt(twoBack), wantAt(today)] });

  // ── at 375 px, at 200% zoom, in dark, with reduced motion and in forced colours ────────────
  const looks: Record<string, unknown> = {};
  for (const [name, width, dark] of [["375", 375, false], ["375-dark", 375, true], ["640", 640, false], ["1440-dark", 1440, true]] as const) {
    await fp.page.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height: 812, deviceScaleFactor: 2, mobile: width === 375 } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await fp.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    const s = await settled(() => seen(fp), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    const facts = await fp.page.eval<number[]>(`[...document.querySelectorAll('[data-ui="stats-views"], [data-ui="stats-clicks"]')].map((f) => Math.round(f.getBoundingClientRect().top))`);
    looks[name] = { inside: s?.inside, chart: s?.chart?.width, side: facts.length === 2 && facts[0] === facts[1] };
    const height = await fp.page.eval<number>(`document.documentElement.scrollHeight`);
    await fp.page.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height, deviceScaleFactor: 2, mobile: width === 375 } : { width, height, deviceScaleFactor: 1, mobile: false });
    writeFileSync(join(out, `web-stats-${name}.png`), await fp.page.screenshot());
  }
  // in forced colours the lines are told apart by their names, and today's point is still hollow
  await fp.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await fp.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }, { name: "forced-colors", value: "active" }] });
  const forced = await settled(() => fp.page.eval<{ names: string[]; hollow: boolean; bar: boolean; moving: number[] }>(`(() => { const c = [...document.querySelectorAll('[data-ui="stats-chart"]')].find((e) => e.getClientRects().length);
    const dot = c.querySelector('circle[r="4.5"]'), s = getComputedStyle(dot), bar = document.querySelector('[data-ui="stats-links-row"] span[aria-hidden] > span');
    return { names: [...c.querySelectorAll("text")].map((x) => x.textContent).filter((x) => x === "Views" || x === "Clicks"), hollow: s.fill !== s.stroke,
      bar: !!bar && getComputedStyle(bar).backgroundColor !== getComputedStyle(bar.parentElement).backgroundColor, moving: document.getAnimations().map((a) => a.effect.getComputedTiming().duration) }; })()`),
    (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
  writeFileSync(join(out, "web-stats-forced.png"), await fp.page.screenshot());
  await fp.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
  check("at 375 px (light and dark), at 640 px (a 1280 px window at 200%) and at 1440 px in dark: nothing runs off the side, the phone's chart in a phone's width and the two facts side by side, as sheet Y draws them; in forced colours the two lines named at their ends, today's point hollow and a link's bar drawn; with reduced motion nothing animates",
    Object.values(looks).every((l: any) => l.inside && l.side) && (looks["375"] as any).chart === 303 && (looks["1440-dark"] as any).chart === 576
    && forced.names.join(" ") === "Views Clicks" && forced.hollow && forced.bar && forced.moving.every((d) => d <= 1), { looks, forced });

  // ── Pro, at 7 and 30 days, with its three lists ─────────────────────────────────────────────
  const pp = pro.person;
  await pp.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const fromPro = await truth(pro.pageId);
  const proWeek = await open(pp, "/stats", (s) => !!s?.facts.length);
  await pp.keys.clickOn('[data-ui="range-30"]');
  const proMonth = await settled(() => seen(pp), (s) => !!s && s.range.find((r) => r.current)?.text === "30 days" && !!s.lists.countries, 10_000);
  const proViews = [...fromPro.each.values()].reduce((s, e) => s + e.views, 0);
  writeFileSync(join(out, "web-stats-pro.png"), await pp.page.screenshot());
  const rows = (s: Seen | null, id: string) => s?.lists[id]?.rows.map((r) => `${r[0]} ${r[2]}`) ?? [];
  check("Pro, as sheet Z draws it: the three ranges, each a link, 7 days current, then 30 by pressing it; no \"With Pro\" line; where visitors came from (Instagram's two hosts as one, \"Direct or unknown\", t.co by its address), its tally of views; screens, the three in order; countries, in English, a view with no country with \"Other countries\"; a link no longer on the page without a name; the numbers the rollup's and the SQL API's",
    !!proWeek && proWeek.range.every((r) => r.tag === "a") && proWeek.range.find((r) => r.current)?.text === "7 days" && proWeek.pro === "" && !!proMonth && proMonth.pro === ""
    && proMonth.facts[0]?.[1] === n(proViews) && proMonth.lists.sites?.tally === STATS.viewsTally(proViews)
    && JSON.stringify(rows(proMonth, "sites")) === JSON.stringify(["Instagram 4", "t.co 2", `${STATS.direct} 1`])
    && JSON.stringify(rows(proMonth, "screens")) === JSON.stringify(["Phone 4", "Tablet 2", "Larger 1"])
    && JSON.stringify(rows(proMonth, "countries")) === JSON.stringify(["Italy 5", "United States 1", `${STATS.otherCountries} 1`])
    && rows(proMonth, "links").includes(`${STATS.removed} 1`) && proMonth.inside,
    { week: proWeek?.range, facts: proMonth?.facts, sites: rows(proMonth, "sites"), screens: rows(proMonth, "screens"), countries: rows(proMonth, "countries"), links: rows(proMonth, "links"), seam: fromPro.seam });
  const found: Record<string, AxeFinding[]> = {};
  await axeLooks(pp.page, "web stats pro 30 days", found);
  check("axe finds nothing on the Pro page at 30 days, at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);

  // The readout up at 30 days on a day past the first week, then Back to 7 days: the router keeps the
  // readout's state when only the address's query changes, and the day it held is not among the seven.
  const weekTicks = week.map((d) => readoutDay(d, today, 7));
  async function backTo7(raise: () => Promise<void>) {
    await open(pp, "/stats", (s) => !!s?.chart?.focusable);
    await pp.keys.clickOn('[data-ui="range-30"]');
    await settled(() => seen(pp), (s) => s?.range.find((r) => r.current)?.text === "30 days" && !!s.chart?.focusable, 10_000);
    await raise();
    const up = await settled(() => pp.page.eval<string[] | null>(READOUT), (r) => !!r, 5000);
    const from = pp.page.logs.length;
    await pp.page.eval(`history.back()`);
    const after = await settled(() => seen(pp).catch(() => null), (s) => s?.range.find((r) => r.current)?.text === "7 days" && !!s.chart, 10_000);
    const shown = await pp.page.eval<string[] | null>(READOUT).catch(() => null);
    return { up, current: after?.range.find((r) => r.current)?.text, chart: !!after?.chart, facts: after?.facts.length ?? 0, shown,
      errors: pp.page.logs.slice(from).filter((l) => /^(error|exception|console\.error)/i.test(l)) };
  }
  const pointerBack = await backTo7(async () => {
    const at = await pp.page.call<[number, number]>(`(i) => { const c = [...document.querySelectorAll('[data-ui="stats-chart"]')].find((e) => e.getClientRects().length), svg = c.querySelector("svg"), b = svg.getBoundingClientRect(), w = svg.viewBox.baseVal.width;
      return [b.left + ((34 + (i * (w - 92)) / 29) / w) * b.width, b.top + b.height / 2]; }`, 20);
    await pp.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
  });
  await pp.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  const focusBack = await backTo7(async () => { await keys(pp.page).tabTo("stats-chart"); });
  check("the readout up at 30 days on a day past the first week, by the pointer and by the focus, then Back to 7 days: the 7-day page, its chart and its numbers, no readout of a day that is not among the seven, and nothing logged as an error",
    [pointerBack, focusBack].every((b) => !!b.up && b.current === "7 days" && b.chart && b.facts === 2 && (b.shown === null || weekTicks.includes(b.shown[0]!)) && b.errors.length === 0),
    { pointerBack, focusBack });

  // ── no view yet, and signed out ────────────────────────────────────────────────────────────
  const empty = await open(quiet.person, "/stats", (s) => !!s?.noViews);
  check("a published page with no view counted yet (sheet AA): \"No views yet\", its sentence, and \"Open your page\", to the page in a new tab; no range, no number",
    empty?.noViews?.heading === STATS.noViews && empty.noViews.text === STATS.noViewsText && empty.noViews.href === publicUrl(quiet.handle) && empty.noViews.target === "_blank"
    && empty.range.length === 0 && empty.facts.length === 0 && empty.state === STATS.published, empty?.noViews);
  const visitor = await h.person();
  await visitor.page.goto(`${origin}/stats`);
  const sentTo = await settled(() => visitor.page.eval<string>(`location.pathname + location.search`).catch(() => ""), (u) => u.startsWith("/sign-in"), 10_000);
  check("signed out, /stats sends the visitor to sign in, and back to it", sentTo === "/sign-in?next=%2Fstats", sentTo);
}
