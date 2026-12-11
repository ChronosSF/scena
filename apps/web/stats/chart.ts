// The chart of the stats page (sheets Y, Z and AA; tools/out/approved-design/make-stats.ts, which
// drew them): views and clicks by day as two lines on one scale, worked out here as numbers for an
// SVG the server draws (app/stats/Chart.tsx), and for the readout the pointer and the arrow keys
// bring up (app/stats/Readout.tsx). Its margins, its ticks, the lines, the dots, today's hollow dot
// and dotted stretch and the names at the lines' ends are the sheet's. Two widths: the wide card's
// (576, the card's 640 less its padding) and a phone's (303), each with its own ticks, so that the
// type stays at the sheet's size instead of being scaled with the drawing. docs/adr/0019-stats-page.md

import type { Day } from "./read.ts";

/** The chart's two widths, and how often a day is named under each, by the range. */
export const WIDTHS = { wide: 576, narrow: 303 } as const;
const EVERY: Record<keyof typeof WIDTHS, Record<number, number>> = { wide: { 7: 1, 30: 7, 90: 21 }, narrow: { 7: 2, 30: 14, 90: 42 } };

const H = 188, LEFT = 34, RIGHT = 58, TOP = 12, BOTTOM = 28;
/** The least room between the two names at the lines' ends, so that one never sits on the other. */
const NAME_GAP = 14;
/** On a range of more days than this, a day has no dot of its own; the readout finds it (sheet Z). */
const FEW = 10;

export type Series = "views" | "clicks";
interface Plot {
  w: number;
  h: number;
  /** The plot's edges: its left and right, where the scale's lines run (the scale's numbers left of them), its top and its base line. */
  left: number;
  right: number;
  top: number;
  base: number;
  grid: { y: number; label: string }[];
  ticks: { x: number; label: string }[];
  /** The faint wash under the views' line, as a polygon's points; null with no day known. */
  wash: string | null;
  lines: { series: Series; solid: string | null; open: string | null; dots: { x: number; y: number; today: boolean }[]; name: { x: number; y: number } | null }[];
  /** Each day's place across, and its two points where it is known: what the readout reads. */
  at: { x: number; views: number | null; clicks: number | null }[];
}

const r = (v: number) => Math.round(v * 10) / 10;

/** The days named under a chart of `count` days: every `every`th from the first, and the last (today), none too near it. */
export function tickDays(count: number, every: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count - 1; i += every) if (count - 1 - i >= every / 2) out.push(i);
  return [...out, count - 1];
}

/** A step for the scale's lines: 1, 2 or 5 times a power of ten, 10 at least, so that the largest count needs four at most. */
export function stepFor(most: number): number {
  for (let p = 10; ; p *= 10) for (const m of [1, 2, 5]) if (most / (m * p) <= 4) return m * p;
}

/**
 * The chart of `days` (the first first, today last) at `width`, the days named by `label` under it
 * and the scale's numbers by `number`. The known days are the range's first ones (a day the SQL API
 * could not give is today, and the days back to the seam): the lines stop at the last of them. With
 * today known, its point is hollow and its stretch dotted, since the day is not over.
 */
export function plot(days: readonly Day[], width: keyof typeof WIDTHS, label: (i: number) => string, number: (v: number) => string): Plot {
  const w = WIDTHS[width], count = days.length, last = count - 1;
  const plotW = w - LEFT - RIGHT, plotH = H - TOP - BOTTOM, base = TOP + plotH;
  const known = days.filter((d) => d.known).length;
  const most = Math.max(1, ...days.filter((d) => d.known).flatMap((d) => [d.views, d.clicks]));
  const step = stepFor(most), scale = Math.ceil(most / step) * step;
  const x = (i: number) => r(LEFT + (i * plotW) / last), y = (v: number) => r(TOP + plotH - (v / scale) * plotH);

  const grid: Plot["grid"] = [];
  for (let v = 0; v <= scale; v += step) grid.push({ y: y(v), label: number(v) });
  const ticks = tickDays(count, EVERY[width][count] ?? Math.ceil(count / 4)).map((i) => ({ x: x(i), label: label(i) }));
  const points = (series: Series, from: number, to: number) => days.slice(from, to + 1).map((d, k) => `${x(from + k)},${y(d[series])}`).join(" ");

  const end = known - 1, todayKnown = known === count;
  const names = { views: end >= 0 ? y(days[end]!.views) : 0, clicks: end >= 0 ? y(days[end]!.clicks) : 0 };
  // the names at the lines' ends, NAME_GAP apart at least: the higher line's name moved up
  if (Math.abs(names.views - names.clicks) < NAME_GAP) {
    const [up, down]: Series[] = names.views <= names.clicks ? ["views", "clicks"] : ["clicks", "views"];
    names[up] = Math.max(TOP, names[down] - NAME_GAP);
    names[down] = names[up] + NAME_GAP;
  }
  const lines = (["views", "clicks"] as const).map((series) => {
    if (end < 0) return { series, solid: null, open: null, dots: [], name: null };
    // the line stops a day short of today; a dotted stretch reaches today's count, still being made
    const solidTo = todayKnown && end > 0 ? end - 1 : end;
    const dots = days.slice(0, known).flatMap((d, i) => (i === end || count <= FEW ? [{ x: x(i), y: y(d[series]), today: todayKnown && i === last }] : []));
    return {
      series,
      solid: solidTo > 0 ? points(series, 0, solidTo) : null,
      open: todayKnown && end > 0 ? points(series, end - 1, end) : null,
      dots,
      name: { x: r(x(end) + 10), y: r(names[series] + 4) },
    };
  });
  return {
    w, h: H, left: LEFT, right: w - RIGHT, top: TOP, base, grid, ticks, lines,
    wash: end < 0 ? null : `${x(0)},${base} ${points("views", 0, end)} ${x(end)},${base}`,
    at: days.map((d, i) => ({ x: x(i), views: d.known ? y(d.views) : null, clicks: d.known ? y(d.clicks) : null })),
  };
}
