// The emails of an account's first days (item 25, sheet AI, approved by the founder on 17 December
// 2026; issue 49): who is sent which, when, once, and how the reminders are stopped. This file is
// given the database's queries, a mailer and the app's origin rather than a database and the
// network, so that each rule is tested without them (test/onboard.test.ts), as gate/question.ts is,
// whose shape this is. docs/adr/0026-onboarding-emails.md
//
// - **The welcome** (welcome), for the sign-in that made the account alone, and **"Your page is
//   live"** (pageIsLive), for the publish that wrote the page's first revision alone: each run after
//   that answer has gone (Next.js's after: auth/server.ts, publishing/queries.ts), so that neither a
//   sign-in nor a publish fails, or waits, for an email; whatever fails is logged, without the address.
// - **The reminders** (remind), the nightly job's part: the accounts due (@scena/db, dueEmails, whose
//   rule is the database's), SENT_A_NIGHT at most, each with a stop link of its own and the headers
//   of a mail app's own "Unsubscribe"; and a welcome the email service did not take, once more.
// - **Every email is claimed first** (once): its row written, then the email, then when it went; not
//   taken, the row taken back and the email due again by its rule, or, for the welcome, left unsent
//   for the nightly job to send again within the account's first day. Of two claims at once, one sends.
// - **The stop**: opening the link reads (stopAsked); a press (stopFor) and a mail app's one-click
//   POST (oneClick) write, by the link's key alone. Every key that does not work is answered the same.

import { isReminder, type Due, type EmailRow } from "@scena/db";
import type { Settled } from "../auth/profile.ts";
import { field } from "../auth/sign-in-state.ts";
import { whatFailed } from "../drafts/save.ts";
import { isKey, keyHashOf } from "../link-key.ts";
import type { Email, Mailer } from "../publishing/outside.ts";
import { STOP_ASKED, STOP_GONE, STOPPED, type StopState } from "./answer.ts";
import { firstReminderEmail, liveEmail, secondReminderEmail, STOP, welcomeEmail } from "./messages.ts";

/** How many emails one night sends at most, the rest the nights after: well inside Resend's 10 requests a second, sent one after another. */
export const SENT_A_NIGHT = 100;

/** The stop page on the app's origin, /emails/<key>; and under it the address a mail app's own "Unsubscribe" posts to, /emails/<key>/stop (a page and a route cannot share one). */
export const STOP_PATH = "/emails";
export const ONE_CLICK = "/stop";

/** What sending one email needs: its row's three writes (packages/db: claimEmail, emailSent, unclaimEmail), the email service, and the app's own origin. */
export interface SendQueries {
  claim(row: EmailRow): Promise<boolean>;
  sent(row: EmailRow): Promise<void>;
  unclaim(row: EmailRow): Promise<boolean>;
  mail: Mailer;
  site: string;
}

/** What "Your page is live" needs besides: the account's own address (auth/db.ts, emailOf), null for none. */
export interface LiveQueries extends SendQueries { emailOf(userId: string): Promise<string | null> }

/** What the nightly part needs besides: the emails due (packages/db, dueEmails), and the stop link's key's maker. */
export interface RemindQueries extends SendQueries {
  due(limit: number): Promise<Due[]>;
  newKey(): string;
}

/**
 * One email, claimed first: its row written, then the email, then when it went. Not taken (the
 * service answered an error, or nothing in its time), the row is taken back, so that the email is due
 * again as its rule says; or, `keep`, left unsent (the welcome). "mine" false: another claim had it,
 * or its rule does not hold now, and nothing was sent. `failed` is the log's line, which names no one.
 */
async function once(q: SendQueries, row: EmailRow, email: Email, failed: string, keep = false): Promise<"sent" | "failed" | "not-mine"> {
  if (!(await q.claim(row))) return "not-mine";
  try {
    await q.mail.send(email);
  } catch (e) {
    console.error(`${failed}: ${whatFailed(e)}`);
    if (!keep) await q.unclaim(row).catch((u: unknown) => console.error(`emails: an email's row could not be taken back, so it is not sent again: ${whatFailed(u)}`));
    return "failed";
  }
  await q.sent(row).catch((e: unknown) => console.error(`emails: an email went, and when was not written: ${whatFailed(e)}`));
  return "sent";
}

/**
 * The welcome (email 1), for the sign-in that made the account (`created`) and no other, to its own
 * address; on a server with no email service, or no address of its own (`q` null), none, and no row.
 * Run after the sign-in's answer: it never throws.
 */
export async function welcome(q: SendQueries | null, settled: Settled): Promise<void> {
  if (!q || !settled.ok || !settled.created) return;
  try {
    await once(q, { userId: settled.profile.id, kind: "welcome", keySha256: null }, { to: settled.profile.email, ...welcomeEmail(q.site) },
      "emails: a welcome was not sent, and the nightly job sends it again within the account's first day", true);
  } catch (e) {
    console.error(`emails: a welcome could not be claimed, so none is sent: ${whatFailed(e)}`);
  }
}

/**
 * "Your page is live" (email 4), once an account, whatever came before: for the publish that wrote
 * the page's first revision (publishing/decide.ts), with the address the dialog hands over. Run after
 * the publish's answer: it never throws. Not taken, it is let go: no publish asks again.
 */
export async function pageIsLive(q: LiveQueries | null, userId: string, live: { address: string; domain: string | null }): Promise<void> {
  if (!q) return;
  try {
    const to = await q.emailOf(userId);
    if (to !== null) await once(q, { userId, kind: "live", keySha256: null }, { to, ...liveEmail(q.site, live) }, "emails: \"Your page is live\" was not sent, and is not sent again");
  } catch (e) {
    console.error(`emails: "Your page is live" could not be claimed, so it is not sent: ${whatFailed(e)}`);
  }
}

/**
 * A mail app's own "Unsubscribe" (RFC 8058), on the reminders alone: the one-click address on the
 * app's own origin, with the key, which the mail provider posts to with no session; and that it may.
 */
export const unsubscribeHeaders = (stop: string): Record<string, string> => ({ "List-Unsubscribe": `<${stop}${ONE_CLICK}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });

/** What the part did: welcomes sent again; reminders sent; emails the service did not take; emails due and not reached in time. */
export interface RemindedRun { welcomed: number; reminded: number; failed: number; waiting: number }

/** The nightly job's part: each email due, while there is time, sent once (the header says how). Its log names no account and no address. */
export async function remind(q: RemindQueries, inTime: () => boolean): Promise<RemindedRun> {
  const run: RemindedRun = { welcomed: 0, reminded: 0, failed: 0, waiting: 0 };
  const due = await q.due(SENT_A_NIGHT);
  for (const [i, d] of due.entries()) {
    if (!inTime()) { run.waiting += due.length - i; break; }
    let row: EmailRow, email: Email;
    if (isReminder(d.kind)) {
      const key = q.newKey(), stop = `${q.site}${STOP_PATH}/${key}`;
      row = { userId: d.userId, kind: d.kind, keySha256: keyHashOf(key) };
      email = { to: d.email, ...(d.kind === "reminder-1" ? firstReminderEmail : secondReminderEmail)(q.site, stop), headers: unsubscribeHeaders(stop) };
    } else {
      row = { userId: d.userId, kind: d.kind, keySha256: null };
      email = { to: d.email, ...welcomeEmail(q.site) };
    }
    const sent = await once(q, row, email, isReminder(d.kind) ? "nightly: a reminder was not sent, and is due again" : "nightly: a welcome was not sent again, and is let go", d.kind === "welcome");
    if (sent === "failed") run.failed++;
    else if (sent === "sent") run[d.kind === "welcome" ? "welcomed" : "reminded"]++;
  }
  return run;
}

/** What the stop page and the one-click address need: the account a key's SHA-256 names and whether it stopped (packages/db, emailsByKey), and the stop (stopEmails). */
export interface StopQueries {
  find(keySha256: string): Promise<{ found: false } | { found: true; stopped: boolean }>;
  stop(keySha256: string): Promise<boolean>;
}

/** What the page shows as it opens, from the key its address carried: the question, or the emails stopped already, or a link that does not work. Nothing is written. */
export async function stopAsked(q: Pick<StopQueries, "find">, key: unknown): Promise<StopState> {
  if (!isKey(key)) return STOP_GONE;
  const found = await q.find(keyHashOf(key));
  return !found.found ? STOP_GONE : found.stopped ? STOPPED : STOP_ASKED;
}

/** The stop, by a key as a request carried it, held to its shape first: whether a live account's emails are stopped now; null when it could not be recorded (the reason in the log). */
async function stopBy(q: Pick<StopQueries, "stop">, key: unknown): Promise<boolean | null> {
  if (!isKey(key)) return false;
  try {
    return await q.stop(keyHashOf(key));
  } catch (e) {
    console.error(`emails: a stop could not be recorded: ${whatFailed(e)}`);
    return null;
  }
}

/** A press of "Stop these emails", as the form posts it: stopped; a link that does not work, whatever the reason; or the question again, with the problem. */
export async function stopFor(q: Pick<StopQueries, "stop">, form: FormData): Promise<StopState> {
  const stopped = await stopBy(q, field(form, "key"));
  return stopped === null ? { kind: "asked", problem: STOP.failed } : stopped ? STOPPED : STOP_GONE;
}

/**
 * A mail app's own "Unsubscribe": a POST to the one-click address, from the mail provider's server,
 * with no session and no cookie, which stops the emails as the press does, by the key alone; its body
 * is not read (the key is what stops them). The same answer for every key, and never a redirect
 * (RFC 8058): 200 and nothing in it; 503 when the stop could not be recorded.
 */
export async function oneClick(q: Pick<StopQueries, "stop">, key: unknown): Promise<number> {
  return (await stopBy(q, key)) === null ? 503 : 200;
}
