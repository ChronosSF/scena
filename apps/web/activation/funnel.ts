// What /admin's Activation section says (docs/design/app-pages.md): the four steps from a visit to
// a publish over the range chosen, each with its count, its share of the step before and a bar,
// and Gate 1's two facts beside their targets (plan §9.2). Plain TypeScript, so that every
// number is tested without a page (test/activation.test.ts), with nothing recorded and with
// nothing published, as until publishing is built: no division by zero, no "NaN", no bar wider
// than its track. The numbers are @scena/db's (activationFunnel). docs/adr/0010-try-before-sign-up.md

import type { Activation } from "@scena/db";

/** The ranges to choose from, in days; the first page shows the middle one. */
export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];

/** The range a query string asks for, looked up in the list by equality: anything else is `otherwise`, 30 days for /admin (the stats page's is 7). */
export const rangeOf = (asked: unknown, otherwise: Range = 30): Range => RANGES.find((d) => String(d) === asked) ?? otherwise;

/** Gate 1's targets (plan §9.2): Activation's two, and the two of "Speed for visitors" (stats/speed.ts), p75 LCP and INP in milliseconds. */
export const GATE = { share: 0.6, minutes: 15, lcpMs: 2500, inpMs: 200 } as const;

export const WORDS = {
  title: "Activation",
  range: (days: Range) => `${days} days`,
  rangeLabel: "Range",
  steps: ["Opened the studio", "Changed something", "Signed in", "Published"],
  /** What each step's share is of: the step before it. */
  of: ["visits", "drafts", "sign-ins"],
  shareTitle: "Sign-ups that publish",
  shareTarget: `Gate 1 asks for ${GATE.share * 100}% or more`,
  shareNone: "No one signed up in this range.",
  timeTitle: "Median time, first visit to publish",
  timeTarget: `Gate 1 asks for under ${GATE.minutes} minutes`,
  timeNone: "No one who signed up in this range has published.",
  /** The value of a fact with nothing to go by. */
  none: "–",
  failed: "The numbers could not be read just now. Reload the page to try again.",
} as const;

/** A share as a whole percentage; a share above nothing reads as "<1%", never as 0. */
export function percent(part: number, whole: number): string {
  const p = (part / whole) * 100;
  return p > 0 && p < 0.5 ? "<1%" : `${Math.round(p)}%`;
}

/** A time to publish in the words of the page: "under a minute", "17 min", "2 h 5 min", "3 days". */
export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `${Math.round(minutes / (24 * 60))} days`;
}

export interface Row { label: string; count: number; share: string | null; width: number }
/** A fact, its value, and its target: met, not met, or nothing to go by (`none` says why). */
export interface Fact { title: string; value: string; target: string; met: boolean | null }

/** What the section shows for these numbers. */
export function funnelView(a: Activation): { rows: Row[]; facts: [Fact, Fact] } {
  const counts = [a.visits.opened, a.visits.changed, a.visits.signedIn, a.visits.published];
  // each step counts the visits that took every step before it (activationFunnel), so none is
  // more than the first, and a bar is never wider than its track; Math.min keeps that so
  const rows = counts.map((count, i): Row => ({
    label: WORDS.steps[i]!,
    count,
    share: i === 0 || counts[i - 1] === 0 ? null : `${percent(count, counts[i - 1]!)} of ${WORDS.of[i - 1]}`,
    width: counts[0] === 0 ? 0 : Math.min(100, (count / counts[0]!) * 100),
  }));
  const share: Fact = a.signUps === 0
    ? { title: WORDS.shareTitle, value: WORDS.none, target: WORDS.shareNone, met: null }
    : { title: WORDS.shareTitle, value: percent(a.published, a.signUps), target: WORDS.shareTarget, met: a.published / a.signUps >= GATE.share };
  const time: Fact = a.medianToPublish === null
    ? { title: WORDS.timeTitle, value: WORDS.none, target: WORDS.timeNone, met: null }
    : { title: WORDS.timeTitle, value: duration(a.medianToPublish), target: WORDS.timeTarget, met: a.medianToPublish < GATE.minutes * 60 };
  return { rows, facts: [share, time] };
}
