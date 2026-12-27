// What visitors report of published pages (plan §6.6, "Report this page"): one row a report, from
// the web app's report page, open until the admin takes the page down (revisions.ts, takePageDown,
// which closes them in its transaction) or dismisses them (dismissReports). Only a page live at its
// address can be reported, only so many of a page's are kept open, and only so many a day are
// emailed to the founder (limits.ts, REPORT_LIMIT). What is kept of a reporter is what they typed:
// the reason, their words and, while the report is open, the email address they gave.
// docs/adr/0016-abuse-controls.md

import { and, desc, eq, isNotNull, isNull, lte, max, or, sql } from "drizzle-orm";
import { isHandle } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { latestOf, WHOLE, type Latest } from "./latest.ts";
import { REPORT_LIMIT } from "./limits.ts";
import { notFound } from "./pages.ts";
import { isUuid, refuse, type Result } from "./result.ts";
import { pages, reports } from "./schema.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The four things a visitor can say is wrong with a page; their words are the web app's (publishing/messages.ts, REPORTED). */
export const REPORT_REASONS = ["phishing", "impersonation", "illegal", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** The most a visitor's own words may be, in characters, as the report page's field counts them; the database holds it too (reports_text_rule). */
export const REPORT_TEXT_MAX = 1000;

/** One report, as /admin shows it. */
export interface Report {
  id: number;
  reason: ReportReason;
  /** What the visitor typed, "" for nothing. */
  text: string;
  /** The address the visitor gave, while the report is open; null for none. */
  email: string | null;
  at: Date;
}

/** A page with open reports: its address, whether it is live, how many reports are open, and the latest of them. */
export interface Reported {
  pageId: string;
  handle: string;
  live: boolean;
  open: number;
  latest: Report;
}

// The first of the two numbers that name the reports' one lock, apart from the publish locks and
// the handles' (limits.ts, pages.ts) and from everything else in the database.
const REPORT_LOCKS = 0x7265706f; // "repo"

const isReason = (v: unknown): v is ReportReason => REPORT_REASONS.includes(v as ReportReason);

/**
 * Keeps a visitor's report of the page live at `handle`: one at a time, under one lock, so that two
 * at once cannot both take a limit's last place, and with the page held as it is meanwhile (a
 * take-down waits for it, or it sees the page taken down). Answers the page, how many of its
 * reports are open now, this one included, and whether it is to be emailed (`email`: fewer than
 * the day's emails were kept in the hours before it, limits.ts, REPORT_LIMIT; a report past them is
 * kept all the same, and listed on /admin). `filed` null when the page has its most open reports
 * already, and nothing is kept; `not-found` when no page is live at the address (none there, one
 * not published or taken down, an address a page has left). A refusal writes nothing.
 */
export async function fileReport(db: Database, input: { handle: string; reason: ReportReason; text: string; email: string | null }): Promise<Result<{ filed: { pageId: string; handle: string; open: number; email: boolean } | null }>> {
  const problems: string[] = [];
  if (!isReason(input.reason)) problems.push(`reason: one of ${REPORT_REASONS.join(", ")}`);
  if (typeof input.text !== "string" || input.text.length > REPORT_TEXT_MAX) problems.push(`text: ${REPORT_TEXT_MAX} characters at most`);
  if (input.email !== null && !(typeof input.email === "string" && input.email.length >= 3 && input.email.length <= 254)) problems.push("email: an address of 3 to 254 characters, or none");
  if (problems.length) return refuse("invalid", ...problems);
  if (!isHandle(input.handle)) return notFound();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${REPORT_LOCKS}, 0)`);
    const [page] = await tx.select({ id: pages.id, handle: pages.handle }).from(pages)
      .where(and(eq(pages.handle, input.handle), isNotNull(pages.publishedRevisionId))).for("share");
    if (!page) return notFound();
    const since = sql`now() - make_interval(hours => ${REPORT_LIMIT.hours}::int)`;
    const open = and(eq(reports.pageId, page.id), isNull(reports.closedAt));
    const [n] = await tx.select({
      open: sql<number>`count(*) filter (where ${open})`.mapWith(Number),
      lately: sql<number>`count(*) filter (where ${reports.reportedAt} > ${since})`.mapWith(Number),
    }).from(reports).where(or(open, sql`${reports.reportedAt} > ${since}`));
    if (n!.open >= REPORT_LIMIT.open) return { ok: true, filed: null };
    await tx.insert(reports).values({ pageId: page.id, reason: input.reason, text: input.text, email: input.email });
    return { ok: true, filed: { pageId: page.id, handle: page.handle!, open: n!.open + 1, email: n!.lately < REPORT_LIMIT.emails } };
  });
}

/**
 * Closes every open report of the page, as `as`, in the transaction given: when and how are
 * written, and the reporter's email address goes. Answers how many it closed. A dismissal closes
 * only up to `through`, the latest report the admin saw.
 */
export async function closeReports(tx: Pick<Tx, "update">, pageId: string, as: "taken-down" | "dismissed", through?: number): Promise<number> {
  const closed = await tx.update(reports).set({ closedAt: sql`now()`, closedAs: as, email: null })
    .where(and(eq(reports.pageId, pageId), isNull(reports.closedAt), through === undefined ? undefined : lte(reports.id, through)))
    .returning({ id: reports.id });
  return closed.length;
}

/**
 * The admin dismisses the open reports of a page they saw, up to `through`, the latest of them
 * then: they are closed as dismissed, the reporters' addresses go, and nothing else changes; one
 * audit entry, `page.dismiss-reports`, by the admin, with how many. A report that came after the
 * admin looked stays open. Asked again, nothing is open to close: no change, and no entry.
 */
export async function dismissReports(db: Database, input: { pageId: string; adminId: string; through: number }): Promise<Result<{ changed: boolean }>> {
  if (!isUuid(input.adminId) || !(Number.isSafeInteger(input.through) && input.through >= 1)) return refuse("invalid", "the admin's account, an id, and the latest report seen, a whole number from 1");
  if (!isUuid(input.pageId)) return notFound();
  return db.transaction(async (tx) => {
    const closed = await closeReports(tx, input.pageId, "dismissed", input.through);
    if (closed === 0) return { ok: true, changed: false };
    await writeAudit(tx, { userId: input.adminId, action: "page.dismiss-reports", target: `page:${input.pageId}`, meta: { reports: closed } });
    return { ok: true, changed: true };
  });
}

/** The pages with open reports, the most recently reported first, `limit` of them at most, each with the latest of its reports (/admin's "Reports"); and how many such pages there are. */
export async function openReports(db: Pick<Database, "select">, limit: number): Promise<Latest<Reported>> {
  // a page a row: its latest report, and how many are open
  const latest = db.select({ id: max(reports.id).as("latest"), open: sql<number>`count(*)`.mapWith(Number).as("open"), whole: WHOLE.as("whole") }).from(reports)
    .where(isNull(reports.closedAt)).groupBy(reports.pageId).orderBy(desc(max(reports.id))).limit(limit).as("listed");
  const rows = await db.select({
    report: { id: reports.id, reason: reports.reason, text: reports.text, email: reports.email, at: reports.reportedAt },
    pageId: reports.pageId, handle: pages.handle, live: sql<boolean>`${pages.publishedRevisionId} is not null`, open: latest.open, whole: latest.whole,
  }).from(latest).innerJoin(reports, eq(reports.id, latest.id)).innerJoin(pages, eq(pages.id, reports.pageId)).orderBy(desc(reports.id));
  // a page once published keeps its address (handles.ts), and only a page published can be reported
  return latestOf(rows, (r) => ({ pageId: r.pageId, handle: r.handle!, live: r.live, open: r.open, latest: r.report }));
}
