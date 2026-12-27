// The latest of a list, and how many the whole of it holds, read in one question: /admin's "Reports"
// (reports.ts, openReports) and "Taken down" (revisions.ts, pagesTakenDown), which show so many of
// each and say of how many. docs/adr/0016-abuse-controls.md

import { sql } from "drizzle-orm";

export interface Latest<T> {
  /** The latest first, as many as were asked for. */
  rows: T[];
  /** How many the whole list holds. */
  total: number;
}

/** Beside each row a query with a limit answers: how many it would answer without one. */
export const WHOLE = sql<number>`count(*) over ()`.mapWith(Number);

/** What such a query (its `whole` the column above) answers; none at all is a list of none. */
export const latestOf = <R extends { whole: number }, T>(rows: readonly R[], as: (row: R) => T): Latest<T> => ({ rows: rows.map(as), total: rows[0]?.whole ?? 0 });
