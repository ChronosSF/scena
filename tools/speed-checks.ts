// The checks of tools/verify-web.ts for /admin's "Speed for visitors" (item 19b, issue 35; sheet AC;
// docs/adr/0020-speed-for-visitors.md), going on from item 17's counts (tools/takedown-checks.ts): the
// load's times of the page counted there, as the Worker wrote them when the page was hidden, are in
// the stand-in's own dataset for times; the check gives it more, as the Worker writes them, across
// the eight weeks. In Chrome, signed in as the admin. Checks wait for state, never for time.
//
// What is checked, in order: the SQL API failing (Activation's own line, no facts, no table);
// nothing measured in any week (one line, in the tally's style); the visit's times alone, in their
// week; the sheet's numbers, one point a week standing for the week's loads (the facts of the last
// full week with the tick, the eight weeks, "This week, so far" last and quieter, the closing note);
// a target missed (the triangle and the warning colour) and a week with no tap or key ("–" for its
// INP, its target said quietly); at 375 px (the facts one above the other, the table's four columns)
// and in dark; and nothing running off the side.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { SPEED, millis, seconds, weeksAt } from "../apps/web/stats/speed.ts";
import { dayAfter } from "../apps/web/stats/analytics.ts";
import { n, shortDay } from "../apps/web/stats/messages.ts";
import type { Page } from "./cdp.ts";
import { settled } from "./checks.ts";
import type { StandIns, Timing } from "./outside.ts";

export interface SpeedRun {
  origin: string;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
  /** A person signed in as the admin (is_admin, set by hand). */
  admin: { page: Page };
  stand: StandIns;
  /** The load's times of the page item 17 counted, as the Worker wrote them (a line of its log). */
  visited: { indexes: string[]; doubles: number[] };
}

/** The section as the admin sees it: its words and numbers, each fact's mark (a tick, the triangle, or none) and colour, where the facts stand, the table's rows, and whether anything runs off the side. */
interface Seen {
  heading: string; tally: string; none: string; message: string; about: string; closing: string;
  facts: { title: string; value: string; target: string; mark: string; tone: string; top: number }[];
  table: string[][]; lastQuiet: boolean | null; inside: boolean; last: boolean;
}
const SEEN_NOW = `(() => { const s = document.querySelector('[data-ui="speed"]'); if (!s) return null;
  const colour = (v) => { const e = document.createElement("span"); e.style.color = v; s.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
  const warn = colour("var(--ui-warn)"), ok = colour("var(--ui-ok)"), text2 = colour("var(--ui-text-2)");
  const t = (sel) => (s.querySelector(sel) || {}).textContent || "", table = s.querySelector('[data-ui="speed-table"]');
  const row = (sel) => table && table.querySelector(sel + " th");
  return { heading: t("h2"), tally: t('[data-ui="tally"]'), none: t('[data-ui="none"]'), message: t('[data-ui="message"]'), about: t('[data-ui="speed-about"]'), closing: t('[data-ui="speed-closing"]'),
    facts: [...s.querySelectorAll('[data-ui="speed-fact"]')].map((f) => { const line = f.lastElementChild, icon = line.querySelector("svg");
      return { title: f.children[0].textContent, value: f.children[1].textContent, target: line.textContent,
        mark: line.querySelector("svg.lucide-triangle-alert") ? "triangle" : line.querySelector("svg.lucide-check") ? "tick" : icon ? "other" : "none",
        // the theme's field messages, as Activation's facts have them: a target missed in the warning colour, its words and its triangle; one met with its tick in the ok colour, its words in text-2
        tone: getComputedStyle(line).color === warn ? "warn" : icon && getComputedStyle(icon).color === ok && getComputedStyle(line).color === text2 ? "ok" : "quiet", top: Math.round(f.getBoundingClientRect().top) }; }),
    table: table ? [...table.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)) : [],
    lastQuiet: table ? getComputedStyle(row("tbody tr:last-child")).color === text2 && getComputedStyle(row("tbody tr:nth-last-child(2)")).color !== text2 : null,
    inside: document.documentElement.scrollWidth <= innerWidth && [...s.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }),
    last: !s.nextElementSibling || !s.nextElementSibling.matches("section") }; })()`;

/** Sheet AC's sample weeks (tools/out/approved-design/make-perf.ts), the oldest first, this week last: each week's loads, its p75 LCP and its p75 INP, in milliseconds. */
export const SAMPLE_WEEKS = [[96, 2210, 208], [311, 2390, 184], [640, 2620, 141], [873, 2080, 152], [986, 1840, 118], [1117, 1910, 131], [1204, 1790, 122], [412, 1730, 112]] as const;

/** The one point of `page` that stands for the week of `monday`: on its Wednesday at noon, `loads` loads with these two times, as the Worker writes a load's (its percentiles are those times). */
export const weekPoint = (page: string, monday: string, loads: number, lcp: number, inp: number): Timing =>
  ({ at: new Date(`${dayAfter(monday, 2)}T12:00:00Z`), indexes: [page], doubles: [lcp, inp], sampleInterval: loads });

export async function speedChecks({ origin, check, out, admin, stand, visited }: SpeedRun): Promise<void> {
  const p = admin.page;
  const seen = () => p.eval<Seen | null>(SEEN_NOW);
  /** /admin opened afresh, once its section says what `ok` waits for. */
  const open = async (ok: (s: Seen | null) => boolean) => { await p.goto(`${origin}/admin`); return settled(seen, ok, 10_000); };
  /** The section's picture, the whole page tall. */
  const shot = async (name: string, width: number) => {
    const height = await p.eval<number>(`document.documentElement.scrollHeight`);
    await p.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height, deviceScaleFactor: 2, mobile: true } : { width, height, deviceScaleFactor: 1, mobile: false });
    await p.call(`() => document.querySelector('[data-ui="speed"]').scrollIntoView({ block: "start" })`);
    writeFileSync(join(out, `web-admin-speed-${name}.png`), await p.screenshot());
  };
  const at = (width: number, dark = false) => Promise.all([
    p.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false }),
    p.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }),
  ]);
  await at(1440);
  const visit = [...stand.speed];
  const weeks = weeksAt(Date.now()), page = visited.indexes[0]!;
  const week = (monday: string, loads: number, lcp: number, inp: number) => weekPoint(page, monday, loads, lcp, inp);
  const set = (points: Timing[]) => { stand.speed.length = 0; stand.speed.push(...points); };

  // ── the SQL API failing: Activation's own line ───────────────────────────────────────────────
  stand.fail.analytics = 503;
  const failing = await open((s) => !!s?.message);
  stand.fail.analytics = undefined;
  check("/admin with the SQL API failing: \"Speed for visitors\", last, with Activation's own \"The numbers could not be read just now. Reload the page to try again.\" as Message draws it; no week beside the heading, no facts, no table",
    failing?.heading === SPEED.title && failing.message === SPEED.unread && failing.tally === "" && failing.facts.length === 0 && failing.table.length === 0 && failing.last, failing);

  // ── nothing measured in any of the eight weeks ───────────────────────────────────────────────
  set([]);
  const nothing = await open((s) => !!s?.none);
  check("nothing measured in any of the eight weeks: \"No page loads measured yet.\" in the tally's style, and nothing else: no week beside the heading, no sentence, no facts, no table, no note",
    nothing?.none === SPEED.nothing && nothing.tally === "" && nothing.about === "" && nothing.facts.length === 0 && nothing.table.length === 0 && nothing.closing === "", nothing);

  // ── the visit's own times, in their week ────────────────────────────────────────────────────
  set(visit);
  const alone = await open((s) => !!s?.table.length);
  const visitWeek = weeks.findIndex((m, i) => visit[0]!.at.toISOString().slice(0, 10) >= m && (i === weeks.length - 1 || visit[0]!.at.toISOString().slice(0, 10) < weeks[i + 1]!));
  const [lcp, inp] = visited.doubles as [number, number], row = alone?.table[visitWeek + 1];
  check("the visit's times alone, as the Worker wrote them: in their week's row, one load, its LCP in seconds and its INP in milliseconds (\"–\" for none); every other week \"–\" in each cell",
    visitWeek >= 0 && JSON.stringify(row?.slice(1)) === JSON.stringify(["1", seconds(lcp), inp ? millis(inp) : SPEED.none])
    && !!alone && alone.table.slice(1).every((r, i) => i === visitWeek || r.slice(1).every((c) => c === SPEED.none)), { row, visitWeek, table: alone?.table });

  // ── the sheet's numbers: one point a week, standing for the week's loads ──────────────────────
  set(SAMPLE_WEEKS.map(([loads, l, i], k) => week(weeks[k]!, loads, l, i)));
  const full = await open((s) => !!s?.table.length && s.facts.length === 2);
  const rows = (s: Seen | null) => s?.table ?? [];
  const label = (k: number) => (k === weeks.length - 1 ? SPEED.table.now : shortDay(weeks[k]!));
  const wanted = [[SPEED.table.week, SPEED.table.loads, SPEED.table.lcp, SPEED.table.inp], ...SAMPLE_WEEKS.map(([loads, l, i], k) => [label(k), n(loads), seconds(l), millis(i)])];
  check("the sheet's numbers (AC): \"Speed for visitors\" with \"Week of …\", the last full week, beside it; the sentence under it; LCP and INP of that week, \"1.8 s\" and \"120 ms\", each with Gate 1's target and its tick in the ok colour, as Activation's facts have it; the eight weeks, the oldest first, \"This week, so far\" last and quieter; the closing note; last on /admin",
    full?.heading === SPEED.title && full.tally === SPEED.week(weeks[6]!) && full.about === SPEED.about && full.closing === SPEED.closing && full.last
    && JSON.stringify(full.facts.map((f) => [f.title, f.value, f.target, f.mark, f.tone])) === JSON.stringify([[SPEED.lcp, "1.8 s", SPEED.lcpTarget, "tick", "ok"], [SPEED.inp, "120 ms", SPEED.inpTarget, "tick", "ok"]])
    && JSON.stringify(rows(full)) === JSON.stringify(wanted) && full.lastQuiet === true && full.inside, { facts: full?.facts, table: full?.table, wanted, tally: full?.tally, lastQuiet: full?.lastQuiet });
  for (const dark of [false, true]) { await at(1440, dark); await settled(seen, (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000); await shot(`1440-${dark ? "dark" : "light"}`, 1440); }
  const phones: Record<string, Seen | null> = {};
  for (const dark of [false, true]) {
    await at(375, dark);
    phones[dark ? "dark" : "light"] = await settled(seen, (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 3000);
    await shot(`375-${dark ? "dark" : "light"}`, 375);
  }
  await at(1440);
  check("at 375 px, light and dark: the two facts one above the other, the table with its four columns in every row, and nothing running off the side",
    Object.values(phones).every((s) => !!s && s.facts.length === 2 && s.facts[1]!.top > s.facts[0]!.top && s.table.every((r) => r.length === 4) && s.inside),
    Object.fromEntries(Object.entries(phones).map(([k, s]) => [k, { tops: s?.facts.map((f) => f.top), cells: s?.table.map((r) => r.length), inside: s?.inside }])));

  // ── a target missed, and a week with no tap or key ────────────────────────────────────────────
  set(SAMPLE_WEEKS.map(([loads, l, i], k) => (k === 6 ? week(weeks[k]!, 640, 2620, 141) : week(weeks[k]!, loads, l, i))));
  const missed = await open((s) => s?.facts[0]?.value === "2.6 s");
  await shot("missed", 1440);
  await at(1440);
  set(SAMPLE_WEEKS.map(([loads, l, i], k) => (k === 6 ? week(weeks[k]!, 873, 2460, 0) : week(weeks[k]!, loads, l, i))));
  const untapped = await open((s) => s?.facts[0]?.value === "2.5 s");
  check("a target missed (sheet AC's second frame): \"2.6 s\" with the triangle and Gate 1's target in the warning colour, \"140 ms\" with the tick; a raw 2,460 ms is \"2.5 s\" and missed too; a week whose loads had no tap or key: \"–\" for its INP, its target said quietly, with no mark, and \"–\" in its row",
    JSON.stringify(missed?.facts.map((f) => [f.value, f.mark, f.tone])) === JSON.stringify([["2.6 s", "triangle", "warn"], ["140 ms", "tick", "ok"]])
    && JSON.stringify(untapped?.facts.map((f) => [f.value, f.target, f.mark, f.tone])) === JSON.stringify([["2.5 s", SPEED.lcpTarget, "triangle", "warn"], [SPEED.none, SPEED.inpTarget, "none", "quiet"]])
    && untapped!.table[7]?.[3] === SPEED.none, { missed: missed?.facts, untapped: untapped?.facts, row: untapped?.table[7] });

  // the sheet's numbers and the visit's left in place, for the accessibility pass (tools/a11y-web-checks.ts)
  set([...visit, ...SAMPLE_WEEKS.map(([loads, l, i], k) => week(weeks[k]!, loads, l, i))]);
}
