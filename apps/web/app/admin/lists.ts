// How much of itself /admin shows, as its address carries it, so that a reload, or Back from another
// page, shows the same: Activation's range (activation/funnel.ts, rangeOf), and how many of each of
// its two lists, "Reports" and "Taken down": the latest 20 at first and 20 more at a press (sheet AM,
// docs/adr/0016-abuse-controls.md, "What issue 116 adds").

import type { Range } from "../../activation/funnel.ts";

/** How many of a list are shown at first, and how many more a press brings. */
export const STEP = 20;

/** The most of a list shown at once, whatever the address asks for: forty-nine presses. */
export const MOST = 1000;

/** How many of a list to show for what the address says: the nearest of 20, 40, 60 and so on to MOST, and 20 for what is no number. */
export function shownOf(asked: unknown): number {
  const n = Math.round(Number(asked) / STEP) * STEP;
  return Number.isNaN(n) ? STEP : Math.min(Math.max(n, STEP), MOST);
}

export interface Shown { days: Range; reports: number; down: number }

/** /admin's address, showing that much: a list that shows its first 20 is not named. */
export function adminAt({ days, reports, down }: Shown): string {
  const asked = new URLSearchParams({ days: String(days) });
  for (const [list, n] of Object.entries({ reports, down })) if (n > STEP) asked.set(list, String(n));
  return `/admin?${asked}`;
}
