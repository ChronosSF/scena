// A visitor's report of a published page, and what the admin does about it (plan §6.6; sheets Q
// and R and email 3, approved by the founder on 7 December 2026). This file is given the queries of
// @scena/db, the take-downs' and a mailer rather than a session, a database and the network, so
// that each rule is tested without them (test/report.test.ts), as decide.ts and takedown.ts are.
// docs/adr/0016-abuse-controls.md
//
// - **A report** (reportFor), from the report page's form (app/report/[handle]), which anyone may
//   send: what it sends is checked again here as if there had been no form, and only a page live at
//   its address is reported. Nothing of the visitor is kept but what they typed. A report kept is
//   emailed to the founder (email 3), with their words and never their address, best effort: a
//   send that fails is logged, without the reporter's address or words, and the report stands.
//   Past the page's limit of open reports (packages/db, REPORT_LIMIT) nothing is kept; past the
//   day's emails a report is kept and not emailed; either way the visitor is thanked all the same.
// - **/admin's three buttons** (adminFor): who pressed is asked first, and anyone but the admin is
//   answered as /admin answers them. "Take down" is takeDownFor (which emails the page's owner, and
//   whose transaction closes the page's reports), "Dismiss" closes the reports the admin saw, "Allow
//   publishing again" is allowPublishing. Pressed twice, or in two tabs, the second changes nothing.

import { REPORT_TEXT_MAX, type Published as Done, type ReportReason, type Result, type TakeDownReason } from "@scena/db";
import { isHandle } from "@scena/scene";
import { field, isEmail } from "../auth/sign-in-state.ts";
import { whatFailed } from "../drafts/save.ts";
import { UNSENT, type AdminState, type ReportState } from "./answer.ts";
import { ADMIN, EMAIL, REASONS, REPORT, REPORTED } from "./messages.ts";
import type { Mailer } from "./outside.ts";
import { takeDownFor, type TakeDownQueries } from "./takedown.ts";

export interface ReportQueries {
  /** Keeps a report of the page live at `handle` (packages/db, fileReport). */
  file(input: { handle: string; reason: ReportReason; text: string; email: string | null }): Promise<Result<{ filed: { pageId: string; handle: string; open: number; email: boolean } | null }>>;
  mail: Mailer;
  /** Where email 3 goes: the founder's own address (env.ts, founder), or null where email is not set up. */
  founder: string | null;
  /** /admin's address on this app, which email 3 ends with. */
  admin: string;
}

// the four of each kind are the keys of their words (messages.ts), which name every one the database has
const isReason = (v: string): v is ReportReason => Object.hasOwn(REPORTED, v);
const isTakeDownReason = (v: string): v is TakeDownReason => Object.hasOwn(REASONS, v);
const SENT: ReportState = { ...UNSENT, sent: true };

/**
 * The report page's form, sent: the address, which of the four things is wrong, the visitor's words
 * (line breaks as one character each, as the field counts them) and the address they gave, each
 * checked again. "gone" when no page is live at the address (none there, or taken down meanwhile):
 * the caller answers as for an address with nothing at it. Otherwise sent, unless a problem the
 * visitor can mend, said with the field it is about and what they sent, which the form keeps.
 */
export async function reportFor(q: ReportQueries, form: FormData): Promise<ReportState | "gone"> {
  const handle = field(form, "handle");
  const sent = { reason: field(form, "reason"), text: field(form, "text").replace(/\r\n?/g, "\n").trim(), email: field(form, "email").trim() };
  if (!isHandle(handle)) return "gone";
  const again = (problem: string, about: ReportState["field"]): ReportState => ({ ...UNSENT, ...sent, problem, field: about });
  if (!isReason(sent.reason)) return again(REPORT.noReason, "reason");
  if (sent.text.length > REPORT_TEXT_MAX) return again(REPORT.tooLong(sent.text.length, REPORT_TEXT_MAX), "text");
  if (sent.email && !isEmail(sent.email)) return again(REPORT.badEmail, "email");
  const report = { reason: sent.reason, text: sent.text, email: sent.email || null };
  let done: Awaited<ReturnType<ReportQueries["file"]>>;
  try {
    done = await q.file({ handle, ...report });
  } catch (e) {
    console.error(`report: it could not be kept: ${whatFailed(e)}`);
    return again(REPORT.failed, null);
  }
  if (!done.ok) {
    if (done.reason === "not-found") return "gone";
    console.error(`report: it was refused (${done.reason}): ${done.problems.join("; ")}`);
    return again(REPORT.failed, null);
  }
  if (done.filed === null) {
    console.warn("report: the page has its most open reports, so it was not kept and nobody was emailed");
    return SENT;
  }
  if (!done.filed.email) {
    console.warn("report: kept, and not emailed: the day's emails of reports were sent already");
    return SENT;
  }
  const email = EMAIL.reported(done.filed.handle, { reason: report.reason, text: report.text }, done.filed.open, q.admin);
  if (q.founder === null) console.warn(`email: not set up on this server, so nothing was sent to the admin: "${email.subject}"`);
  else await q.mail.send({ to: q.founder, ...email }).catch((e: unknown) => console.error(`report: the admin was not emailed: ${whatFailed(e)}`));
  return SENT;
}

export interface AdminQueries extends TakeDownQueries {
  /** The account of whoever is asking when it is the admin's (as /admin asks: currentAccount().profile.isAdmin), or null for anyone else. */
  admin(): Promise<string | null>;
  /** packages/db, dismissReports. */
  dismiss(input: { pageId: string; adminId: string; through: number }): Promise<Result<{ changed: boolean }>>;
  /** packages/db, allowPublishing. */
  allow(input: { pageId: string; adminId: string }): Promise<Done>;
}

/**
 * One of /admin's buttons, pressed: "take-down" (with a reason), "dismiss" (with the latest report
 * the admin saw) or "allow", for the page it names. "not-admin" for anyone but the admin, asked
 * before anything sent is read. Done, or why not: no reason chosen for a take-down, or it could
 * not be done just now (the reason in the server's log). A page that is gone since the admin
 * looked (its account deleted) has nothing left to act on, and is done. Every answer carries the
 * take-down's reason as it was sent, which the row's choice shows again.
 */
export async function adminFor(q: AdminQueries, form: FormData): Promise<AdminState | "not-admin"> {
  const adminId = await q.admin();
  if (adminId === null) return "not-admin";
  const intent = field(form, "intent"), pageId = field(form, "page"), reason = field(form, "reason");
  const answer = (problem: string | null, about: AdminState["field"] = null): AdminState => ({ problem, field: about, reason });
  let done: Result<object>;
  try {
    if (intent === "take-down") {
      if (!isTakeDownReason(reason)) return answer(ADMIN.noReason, "reason");
      done = await takeDownFor(q, { adminId, pageId, reason });
    } else if (intent === "dismiss") done = await q.dismiss({ pageId, adminId, through: Number(field(form, "through")) });
    else if (intent === "allow") done = await q.allow({ pageId, adminId });
    else return answer(ADMIN.failed);
  } catch (e) {
    console.error(`admin: ${intent} could not be done: ${whatFailed(e)}`);
    return answer(ADMIN.failed);
  }
  if (!done.ok && done.reason !== "not-found") {
    console.error(`admin: ${intent} was refused (${done.reason}): ${done.problems.join("; ")}`);
    return answer(ADMIN.failed);
  }
  return answer(null);
}
