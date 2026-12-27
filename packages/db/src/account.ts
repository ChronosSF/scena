// An account as its owner sees it on the account page (sheets U and X, approved by the founder on 8
// December 2026): everything the database keeps of it, for the export, and its deletion.
// docs/adr/0017-legal-and-privacy.md
//
// - **The export** (accountExport) reads the account's own, in one snapshot: its profile and its
//   subscription as last read from Stripe (billing.ts), whether it is on the list of people waiting
//   to publish their own drawings and its one question (gate.ts), the emails of its first days and
//   whether it stopped the reminders (onboard.ts), its page
//   with its draft, every revision, its counts of each day and its own domains, the audit entries that name it and
//   the take-downs of its page and their lifting, and the counted steps linked to it. Nothing of
//   anyone else's: no report,
//   whose words are a reporter's, no other entry of the admin's about the page, and nothing of who
//   took it down.
// - **The deletion** is the web app's to order (apps/web/account/delete.ts), around storage, the
//   pointers and Supabase Auth, which are other servers. What the database does of it is two
//   writes, each safe to ask for again: deleteAccount, one transaction that removes the page (its
//   drafts, revisions, reports and counts with it), its question and its emails' rows and its stop,
//   takes it off the list, holds its
//   addresses, takes the addresses and links out
//   of the audit entries' details, and marks the account deleted; then, once the account's sign-in
//   is gone at Supabase Auth, forgetAccount removes the account's row. An account marked deleted is
//   gone to the app (users.ts: no profile to read, none to make, its address free for a new
//   account) and is waiting for that last step, which the nightly job takes for any the request
//   could not finish (accountsBeingDeleted).

import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { migrate, type PageDocument } from "@scena/scene";
import type { Database } from "./client.ts";
import { heldHandle, holdEnds } from "./handles.ts";
import type { AtTheEdge, PageStatus } from "./pages.ts";
import { isUuid, refuse, type Result } from "./result.ts";
import { subscriptionOf, type Subscription } from "./billing.ts";
import { domainsOf, type Domain } from "./domains.ts";
import type { Answer } from "./gate.ts";
import type { EmailKind } from "./onboard.ts";
import { activationSteps, auditLog, domains, handlesHeld, onboardingEmails, pageRevisions, pageStatsDaily, pages, questions, subscriptions, users } from "./schema.ts";
import type { DayCount } from "./stats.ts";

type Reader = Pick<Database, "select">;

/** Everything the database keeps of an account and its page that the export holds (docs/adr/0017-legal-and-privacy.md says what it leaves out, and why). */
export interface AccountExport {
  /**
   * The account, and its subscription as last read from Stripe (billing.ts), or null for an account
   * that never paid; since item 23b (gate.ts), since when it is on the list of people waiting to
   * publish their own drawings, or null, and its one question: when it was sent (null while on its
   * way) and its answer and when, or null for an account never asked. Since item 25 (onboard.ts), the
   * emails of its first days that went, the first first, and when it stopped the reminders, or null.
   */
  account: {
    email: string; displayName: string | null; createdAt: Date; lastSeenAt: Date | null; plan: Subscription | null; waitingSince: Date | null;
    question: { sentAt: Date | null; answer: Answer | null; answeredAt: Date | null } | null;
    emails: { kind: EmailKind; sentAt: Date }[]; emailsStoppedAt: Date | null;
  };
  /** The account's page, or null for an account that has none. */
  page: {
    handle: string | null;
    status: PageStatus;
    /** The draft as last saved. */
    draft: PageDocument;
    /** Every revision its owner's publishes made, the first first: not one the app only rendered again. */
    revisions: { number: number; publishedAt: Date; document: PageDocument }[];
    /** Its counts of each day (stats.ts), the first day first, a day's views before its clicks. */
    counts: (Omit<DayCount, "pageId"> & { day: string })[];
    /** Its own domains (item 22, domains.ts): the one connected, and those it holds, as their rows have them. */
    domains: Omit<Domain, "pageId">[];
  } | null;
  /**
   * What was done, in the order it was written: the audit entries that name the account, and the
   * take-downs of its page and their lifting (`page.take-down`, `page.allow-publishing`), whoever
   * wrote them, with the reason or the links and without whether the check or the admin did it.
   */
  activity: { at: Date; action: string; meta: Record<string, unknown> }[];
  /**
   * The steps the app counts as the account's (activation.ts), the first first: those that name it
   * (its first sign-in from a browser, and a publish), and every other of the browsers it signed in
   * from (its arrival, its first opening and change), which the funnel links to it by that sign-in.
   */
  steps: { at: Date; step: string }[];
}

/**
 * The entries about a page that are its owner's to know of though another wrote them: a take-down of
 * it, and its lifting; and (item 22) its domain going live, which Cloudflare did, and its domain
 * disconnected by the nightly job, 14 days after Pro ended (domains.ts).
 */
const ABOUT_THE_PAGE = ["page.take-down", "page.allow-publishing", "domain.live", "domain.disconnect"];

/** A page's columns that say what its addresses show (pages.ts, AtTheEdge), as the deletion reads them. */
const AT_THE_EDGE = {
  id: pages.id, handle: pages.handle, previousHandle: pages.previousHandle, handleChangedAt: pages.handleChangedAt, domain: pages.domain,
  status: pages.status, publishedRevisionId: pages.publishedRevisionId,
};

/**
 * What the export holds of a live account, read in one snapshot so that a save or a publish in
 * between cannot make it half one and half the other; null for an account that does not exist or
 * is marked deleted. Stored documents are brought up to the current schema as they are read, as
 * every other read of them is.
 */
export async function accountExport(db: Database, userId: string): Promise<AccountExport | null> {
  if (!isUuid(userId)) return null;
  return db.transaction(async (tx) => {
    const [account] = await tx.select({ email: users.email, displayName: users.displayName, createdAt: users.createdAt, lastSeenAt: users.lastSeenAt, waitingSince: users.waitingSince, emailsStoppedAt: users.emailsStoppedAt })
      .from(users).where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!account) return null;
    const plan = await subscriptionOf(tx, userId);
    const [question] = await tx.select({ sentAt: questions.sentAt, answer: questions.answer, answeredAt: questions.answeredAt }).from(questions).where(eq(questions.userId, userId));
    // the emails that went: a row not sent (on its way, or a welcome the service did not take) is no email sent
    const emails = (await tx.select({ kind: onboardingEmails.kind, sentAt: onboardingEmails.sentAt }).from(onboardingEmails)
      .where(and(eq(onboardingEmails.userId, userId), isNotNull(onboardingEmails.sentAt))).orderBy(asc(onboardingEmails.sentAt), asc(onboardingEmails.kind)))
      .map((e) => ({ kind: e.kind, sentAt: e.sentAt! }));
    const [page] = await tx.select({ id: pages.id, handle: pages.handle, status: pages.status, draft: pages.draft }).from(pages).where(eq(pages.userId, userId));
    // not one that is an earlier one's document over again, the same publish: the app rendered it again, and its owner published nothing (revisions.ts, followRenderer)
    const revisions = page
      ? await tx.select({ number: pageRevisions.number, publishedAt: pageRevisions.publishedAt, document: pageRevisions.document }).from(pageRevisions)
        .where(and(eq(pageRevisions.pageId, page.id), sql`not exists (select 1 from page_revisions e where e.page_id = ${pageRevisions.pageId} and e.number < ${pageRevisions.number}
          and coalesce(e.work, e.number) = ${pageRevisions.work} and e.document = ${pageRevisions.document})`)).orderBy(asc(pageRevisions.number))
      : [];
    const s = pageStatsDaily;
    const counts = page
      ? await tx.select({ day: s.day, slotId: s.slotId, device: s.device, referrerHost: s.referrerHost, count: s.count }).from(s)
        .where(eq(s.pageId, page.id)).orderBy(asc(s.day), asc(s.slotId), asc(s.device), asc(s.referrerHost))
      : [];
    const owned = page ? (await domainsOf(tx, page.id)).map(({ pageId: _, ...d }) => d) : [];
    // a take-down's `by` says whether the nightly check or the admin took the page down: who did it, which the file leaves out
    const activity = await tx.select({ at: auditLog.createdAt, action: auditLog.action, meta: sql`case when ${auditLog.action} = 'page.take-down' then ${auditLog.meta} - 'by' else ${auditLog.meta} end`.mapWith(auditLog.meta) })
      .from(auditLog)
      .where(or(eq(auditLog.userId, userId), page ? and(eq(auditLog.target, `page:${page.id}`), inArray(auditLog.action, ABOUT_THE_PAGE)) : undefined))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id));
    // the browsers the account signed in from: a browser's first sign-in is the one kept, so each names one account
    const browsers = tx.select({ visitor: activationSteps.visitor }).from(activationSteps).where(and(eq(activationSteps.step, "signed-in"), eq(activationSteps.userId, userId)));
    const steps = await tx.select({ at: activationSteps.createdAt, step: activationSteps.step }).from(activationSteps)
      .where(or(eq(activationSteps.userId, userId), inArray(activationSteps.visitor, browsers)))
      .orderBy(asc(activationSteps.createdAt), asc(activationSteps.step));
    return {
      account: { ...account, plan, question: question ?? null, emails },
      page: page ? { handle: page.handle, status: page.status, draft: migrate(page.draft, "page"), revisions: revisions.map((r) => ({ ...r, document: migrate(r.document, "page") })), counts, domains: owned } : null,
      activity,
      steps,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/**
 * What an account's deletion has to remove outside the database, read before anything is touched:
 * the account's address (`email`), and whether it is marked deleted already (a deletion that
 * stopped after its transaction, with its sign-in and its row left: `marked`); and its page, if it
 * has one, as what its addresses show (AtTheEdge) and its revisions' ids, which name its files in
 * storage; and its customer at Stripe (`customer`, cus_…), for an account that ever paid, which is
 * deleted there before the account is (billing.ts). The account whatever its state, and null for none.
 */
export interface ToDelete {
  email: string;
  marked: boolean;
  page: (AtTheEdge & { revisions: string[] }) | null;
  customer: string | null;
}

export async function accountToDelete(db: Reader, userId: string): Promise<ToDelete | null> {
  if (!isUuid(userId)) return null;
  const [account] = await db.select({ email: users.email, deletedAt: users.deletedAt, customer: subscriptions.stripeCustomerId }).from(users)
    .leftJoin(subscriptions, eq(subscriptions.userId, users.id)).where(eq(users.id, userId));
  if (!account) return null;
  const [page] = await db.select(AT_THE_EDGE).from(pages).where(eq(pages.userId, userId));
  const revisions = page ? (await db.select({ id: pageRevisions.id }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id)).orderBy(asc(pageRevisions.number))).map((r) => r.id) : [];
  return { email: account.email, marked: account.deletedAt !== null, page: page ? { ...page, revisions } : null, customer: account.customer };
}

/**
 * What deleteAccount did: removed the page and marked the account (`changed`), or found the account
 * marked already (a deletion asked for again, or two at once), nothing written; `at`, when the
 * account was marked, by the database's clock; and the page's address held, until when, when it had
 * one and this marked it; and the hostnames of its domains still at Cloudflare, held by this (item 22),
 * for the caller to delete there (apps/web/domains), the nightly job doing it where that fails.
 */
export type Deleted = Result<{ changed: boolean; at: Date; held: { handle: string; until: Date } | null; atCloudflare: { hostname: string; cloudflareId: string }[] }>;

/**
 * The deletion's transaction (docs/adr/0017-legal-and-privacy.md has its order): the account's row
 * and its page's are locked, and the page's revisions read. `seen` is the revisions read before the
 * page was unpublished and its files removed (accountToDelete): one more since (a publish from
 * another tab came in between) and nothing is written (`moved`), for the caller to unpublish the
 * page and remove its files again and ask again, so that no file is left with no row that knows of
 * it. Then, in one commit:
 *
 * - the page's address is held for HANDLE_HOLD_DAYS from now, and an address it left for as long as
 *   that one is still held for it, in handles_held, for nobody to take until then (pages.ts);
 * - its domains (item 22), the one connected and any it holds, are held for HANDLE_HOLD_DAYS from now,
 *   or as long as they were already, and are nobody's once the page goes (domains.ts);
 * - the audit entries that name the account, or are about its page, keep what was done and when but
 *   nothing that names the page's addresses or its links: a change of address keeps none of its
 *   details, a domain's entries not its name, and the nightly check's take-down keeps its revision
 *   but not the links it found;
 * - the page goes, and with it its draft, its revisions, the reports of it and its counts of each day;
 * - the account's one question (item 23b, gate.ts), asked or answered, goes, and the account leaves
 *   the list of people waiting to publish their own drawings: neither is kept past the mark, nor
 *   counted on /admin; and (item 25, onboard.ts) its emails' rows go, with their stop links' keys'
 *   hashes, and its stop: a link of a reminder works no more;
 * - the account is marked deleted, its row kept until its sign-in is gone (forgetAccount).
 *
 * `forget`, when given, is called inside the transaction with the page as it was locked, after the
 * writes and before the commit, as an operation tells the edge (pages.ts, TellEdge): what its
 * addresses showed ("Nothing here yet", the page unpublished) is taken away at the edge, in the
 * order the page's operations took turns on its row, and a throw undoes the deletion. A page the admin took down goes like any other: the hold of
 * its publishing goes with its row, and its address is held as any other's.
 */
export async function deleteAccount(db: Database, input: { userId: string; seen: readonly string[] }, forget?: (page: AtTheEdge) => Promise<void>): Promise<Deleted> {
  if (!isUuid(input.userId)) return refuse("not-found", "There is no such account.");
  return db.transaction(async (tx): Promise<Deleted> => {
    const [account] = await tx.select({ deletedAt: users.deletedAt, now: sql`now()`.mapWith(users.createdAt) }).from(users).where(eq(users.id, input.userId)).for("update");
    if (!account) return refuse("not-found", "There is no such account.");
    if (account.deletedAt) return { ok: true, changed: false, at: account.deletedAt, held: null, atCloudflare: [] };
    const [page] = await tx.select(AT_THE_EDGE).from(pages).where(eq(pages.userId, input.userId)).for("update");
    const now = account.now;
    let held: { handle: string; until: Date } | null = null;
    let atCloudflare: { hostname: string; cloudflareId: string }[] = [];
    if (page) {
      const seen = new Set(input.seen);
      const revisions = await tx.select({ id: pageRevisions.id }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id));
      if (revisions.some((r) => !seen.has(r.id))) return refuse("moved", "the page was published since its files were removed; nothing was deleted");
      const holds: { handle: string; heldUntil: Date }[] = [];
      if (page.handle !== null) {
        held = { handle: page.handle, until: holdEnds(now) };
        holds.push({ handle: held.handle, heldUntil: held.until });
      }
      const left = heldHandle(page, now);
      if (left) holds.push({ handle: left.handle, heldUntil: left.until });
      // a row an earlier deletion left for the same address, its hold over, is written over
      if (holds.length) await tx.insert(handlesHeld).values(holds).onConflictDoUpdate({ target: handlesHeld.handle, set: { heldUntil: sql`greatest(${handlesHeld.heldUntil}, excluded.held_until)` } });
      // its domains held as a removed one is, from now (one held longer already keeps its end); the
      // page's row goes below, and with it the page's own (pages.domain) and each row's page
      const domainHeld = holdEnds(now);
      atCloudflare = (await tx.update(domains).set({ heldUntil: sql`greatest(${domains.heldUntil}, ${domainHeld.toISOString()}::timestamptz)`, disconnectAt: null })
        .where(eq(domains.pageId, page.id)).returning({ hostname: domains.hostname, cloudflareId: domains.cloudflareId }))
        .flatMap((r) => (r.cloudflareId ? [{ hostname: r.hostname, cloudflareId: r.cloudflareId }] : []));
    }
    // What the entries keep of an address or a link: a change of address names the two, a domain's
    // entry its name, and the nightly check's take-down the links it found, each with its name and
    // where it opens.
    const about = or(eq(auditLog.userId, input.userId), page ? eq(auditLog.target, `page:${page.id}`) : undefined);
    await tx.update(auditLog)
      .set({ meta: sql`case when ${auditLog.action} like 'handle.%' then ${auditLog.meta} - array['from', 'to', 'handle'] when ${auditLog.action} like 'domain.%' then ${auditLog.meta} - 'domain' else ${auditLog.meta} - 'links' end` })
      .where(and(about, or(sql`${auditLog.action} like 'handle.%'`, sql`${auditLog.action} like 'domain.%'`, sql`jsonb_exists(${auditLog.meta}, 'links')`)));
    if (page) await tx.delete(pages).where(eq(pages.id, page.id));
    await tx.delete(questions).where(eq(questions.userId, input.userId));
    await tx.delete(onboardingEmails).where(eq(onboardingEmails.userId, input.userId));
    await tx.update(users).set({ deletedAt: now, waitingSince: null, emailsStoppedAt: null }).where(eq(users.id, input.userId));
    if (page) await forget?.(page);
    return { ok: true, changed: true, at: now, held, atCloudflare };
  });
}

/**
 * Removes the row of an account marked deleted, once its sign-in is gone at Supabase Auth: its
 * turns (limits.ts) go with it, and its audit entries and activation steps lose its id. A live
 * account is never removed here. Answers whether a row was removed.
 */
export async function forgetAccount(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const gone = await db.delete(users).where(and(eq(users.id, userId), isNotNull(users.deletedAt))).returning({ id: users.id });
  return gone.length > 0;
}

/** The accounts marked deleted and not removed yet, the longest waiting first: for the nightly job to finish (apps/web/account/delete.ts). */
export async function accountsBeingDeleted(db: Reader): Promise<string[]> {
  const rows = await db.select({ id: users.id }).from(users).where(isNotNull(users.deletedAt)).orderBy(asc(users.deletedAt), asc(users.id));
  return rows.map((r) => r.id);
}

/** Removes the holds that are over, by the database's clock: those addresses are free already, and nothing of them is kept past it. Answers how many. */
export async function endHolds(db: Database): Promise<number> {
  const ended = await db.delete(handlesHeld).where(lte(handlesHeld.heldUntil, sql`now()`)).returning({ handle: handlesHeld.handle });
  return ended.length;
}
