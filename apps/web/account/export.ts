// "Download my data" (sheet X, approved by the founder on 8 December 2026, the take-downs and the
// steps added by the founder's answer that day, "Add two, say the third"): one JSON file with what
// the database keeps of the signed-in account (packages/db, accountExport), in the shape the sheet
// draws: when it was made; the account (since item 23b with whether it is on the list and its one
// question, since item 25 with the emails of its first days and whether it stopped the reminders);
// its page, with the draft as last saved and every version
// published, and, since item 17, its counts of each day; what the account did when, with the take-downs of its page; and the steps the app
// counted as the account's. What the sign-in service notes at each sign-in is not in it, as the
// Privacy page says. What it leaves out, and why, is held by a test that walks the schema
// (test/account.test.ts) and said in docs/adr/0017-legal-and-privacy.md. This file is given who is
// asking and the query rather than a session and a database, so that its rules are tested without
// them, as delete.ts is.
//
// For the signed-in account alone: who is asking comes from the session, and nothing sent names an
// account. Its route takes a POST (app/account/export/route.ts), which the session cookie goes with
// only from the app's own pages (SameSite=Lax, auth/cookie.ts).

import { isHandle } from "@scena/scene";
import { OTHERS, type AccountExport } from "@scena/db";
import { at } from "../address/messages.ts";
import { COUNTS } from "./messages.ts";
import { QUESTION } from "../gate/messages.ts";
import { SUBJECT } from "../onboard/messages.ts";
import { whatFailed, type Asking } from "../drafts/save.ts";

/** A moment as the export writes it: ISO 8601, in UTC, to the second, as sheet X draws it. */
const moment = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

/** The file's contents, as sheet X draws them, from what the database keeps (`data`), made at `made`. */
export function exportOf(data: AccountExport, made: Date) {
  const { account, page } = data;
  return {
    exported: moment(made),
    account: {
      email: account.email,
      created: moment(account.createdAt),
      lastSeen: account.lastSeenAt ? moment(account.lastSeenAt) : null,
      // the name Google gave, kept as the Privacy page says, when there is one
      ...(account.displayName ? { name: account.displayName } : {}),
      // Its plan (since item 20; "your account and its plan", sheet AD): the subscription as last read
      // from Stripe, in the file's own words, or null for an account that never paid. "renews" is the
      // account page's word for a subscription not cancelled; Stripe's two references, as the Privacy
      // page says they are kept; a failed payment's grace (item 21) when there is one.
      plan: account.plan && {
        name: account.plan.plan, every: account.plan.every, status: account.plan.status, paidUntil: moment(account.plan.paidUntil), renews: !account.plan.cancelling,
        ...(account.plan.graceUntil ? { graceUntil: moment(account.plan.graceUntil) } : {}),
        stripeCustomer: account.plan.customer, stripeSubscription: account.plan.subscription,
      },
      // Since item 23b (sheet AG: "the file gains whether you are on the list and your answer, under
      // 'your account'"; the keys not drawn, approved on 16 December 2026,
      // docs/adr/0024-gate-numbers.md): since when the account is on the list of people waiting to
      // publish their own drawings, or null; and its one question, when it was sent (null while on its
      // way), its answer in the page's words and when, or null for an account never asked.
      list: account.waitingSince ? { joined: moment(account.waitingSince) } : null,
      question: account.question && {
        sent: account.question.sentAt ? moment(account.question.sentAt) : null,
        answer: account.question.answer ? QUESTION.answers[account.question.answer].toLowerCase() : null,
        answered: account.question.answeredAt ? moment(account.question.answeredAt) : null,
      },
      // Since item 25 (sheet AI: "the file gains when each of these emails was sent and whether you
      // stopped them, under 'your account'"; the keys not drawn, told the founder with the undrawn words
      // she approved on 17 December 2026, docs/adr/0026-onboarding-emails.md):
      // each email of the account's first days that went, by its subject, and when; and when it
      // stopped the reminders, or null.
      emails: { sent: account.emails.map((e) => ({ email: SUBJECT[e.kind], at: moment(e.sentAt) })), stopped: account.emailsStoppedAt ? moment(account.emailsStoppedAt) : null },
    },
    page: page && {
      address: page.handle ? at(page.handle) : null,
      status: page.status,
      draft: page.draft,
      published: page.revisions.map((r) => ({ number: r.number, at: moment(r.publishedAt), document: r.document })),
      // Each day's counts (since item 17; the keys and the words for the rest approved by the founder
      // on 11 December 2026, docs/adr/0017-legal-and-privacy.md, Decision 16): a view's by its device and the site
      // it came from (none, or the day's other sites together), a click's by its link (or the day's
      // other links together); the day in UTC.
      counts: page.counts.map((c) => (c.slotId === ""
        ? { day: c.day, views: c.count, device: c.device, from: c.referrerHost === OTHERS ? COUNTS.otherSites : c.referrerHost || null }
        : { day: c.day, clicks: c.count, link: c.slotId === OTHERS ? COUNTS.otherLinks : c.slotId })),
      // Its own domains (since item 22; docs/adr/0023-domains.md, Decision 12): the one connected, and
      // those it holds after a removal or the 14 days, each as its row keeps it: what Cloudflare last
      // said of its name and of its certificate, and when; when it last went live; the day it is to be
      // disconnected, and until when it is held, when there is one.
      domains: page.domains.map((d) => ({
        name: d.hostname, connected: moment(d.connectedAt), ...(d.liveSince ? { liveSince: moment(d.liveSince) } : {}),
        status: d.status, certificate: d.sslStatus, checked: d.checkedAt ? moment(d.checkedAt) : null,
        ...(d.disconnectAt ? { disconnects: moment(d.disconnectAt) } : {}), ...(d.heldUntil ? { heldUntil: moment(d.heldUntil) } : {}),
      })),
    },
    // each entry's details (the addresses of a change, a publish's version, a take-down's reason or links) when it has any
    activity: data.activity.map((a) => ({ at: moment(a.at), what: a.action, ...(Object.keys(a.meta).length ? { details: a.meta } : {}) })),
    // the steps the app counts as the account's, without the browser's random number
    steps: data.steps.map((s) => ({ at: moment(s.at), step: s.step })),
  };
}

/**
 * The file's name: scena-<address>-<day>.json (scena-pia-2026-12-08.json), the day it was made in UTC,
 * as its "exported" says it; scena-<day>.json for an account whose page has no address. The address
 * is the account's own, checked to be one (a handle is lowercase letters, digits and hyphens), so
 * that nothing else can reach a header.
 */
export function exportName(handle: string | null, made: Date): string {
  const day = moment(made).slice(0, 10);
  return handle !== null && isHandle(handle) ? `scena-${handle}-${day}.json` : `scena-${day}.json`;
}

/** What the export needs: who is asking, and what the database keeps of them. */
export interface ExportQueries {
  /** Who is asking, from the session (auth/server.ts, whoIsAsking). */
  who(): Promise<Asking>;
  /** packages/db, accountExport. */
  read(userId: string): Promise<AccountExport | null>;
  now(): Date;
}

/** The file, by its name and its text; or no one signed in; or it could not be made just now (the reason in the server's log). */
export type ExportAnswer = { name: string; text: string } | "signed-out" | "failed";

/** The signed-in account's export, as a file of JSON a person can read. */
export async function exportFor(q: ExportQueries): Promise<ExportAnswer> {
  const asking = await q.who();
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : "failed";
  try {
    const data = await q.read(asking.account.id);
    // marked deleted since the session was read, in another tab
    if (!data) return "signed-out";
    const made = q.now();
    return { name: exportName(data.page?.handle ?? null, made), text: `${JSON.stringify(exportOf(data, made), null, 2)}\n` };
  } catch (e) {
    console.error(`account: the export could not be made: ${whatFailed(e)}`);
    return "failed";
  }
}
