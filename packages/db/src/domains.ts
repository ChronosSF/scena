// A page's own domain (item 22, issue 38): one a page, connected while the page names it
// (pages.domain) and held otherwise, one row a name (schema.ts, domains). What is asked of
// Cloudflare for SaaS, and when, is the web app's (apps/web/domains); this keeps what it answered
// and what was done, each write a transaction that locks the page's row first, as publishing's do
// (revisions.ts), so that a domain's pointer at the edge, told inside it (pages.ts, TellEdge), takes
// turns with a publish's. docs/adr/0023-domains.md
//
// - **Connecting** (connectDomain) takes a name nobody else has or held, or one this page held: its
//   row written or written again, the page pointing at it, one audit entry, and the edge told.
// - **What Cloudflare said** (noteDomainSeen) is kept as its two words and when; the moment it went
//   live with them, once each time it does, with an entry.
// - **Letting go** (releaseDomain), by its owner's "Remove domain" or by the nightly job 14 days after
//   Pro ended: the page points at it no more, and the row is held for the address's own 30 days
//   (HANDLE_HOLD_DAYS); and an account's deletion holds every row of its page (account.ts).
//   Cloudflare's id stays on a held row until the hostname is deleted there (forgotAtCloudflare).
// - **The 14 days** are a day on the connected row (setDisconnectDay), set once and cleared once the
//   account is on Pro again; which plan it is on is the web app's to say.

import { and, asc, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { HANDLE_HOLD_DAYS } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { notFound, type TellEdge } from "./pages.ts";
import { brokenUnique, isUuid, refuse, type Result } from "./result.ts";
import { domains, pages } from "./schema.ts";

type Reader = Pick<Database, "select">;

/** A domain's row, in the words the web app reads it by (schema.ts, domains). */
export type Domain = typeof domains.$inferSelect;

/**
 * What Cloudflare's two words say of a custom hostname, the one reading of them: `live`, validated and
 * its certificate issued (both `active`, Cloudflare's "live with TLS"); `found`, validated and the
 * certificate not yet (or not, a validation that timed out: a check asks again); `gone`, its name no
 * longer pointing at Cloudflare (`moved`), or the hostname deleted there; `refused`, blocked; and
 * `waiting`, pending, or any word its pages do not explain (the web app says those in its log).
 */
export type Seen = "live" | "found" | "waiting" | "gone" | "refused";

const FOUND = new Set(["active", "active_redeploying"]);
const GONE = new Set(["moved", "pending_deletion", "deleted"]);
const REFUSED = new Set(["blocked", "pending_blocked"]);
const WAITING = new Set(["pending", "pending_migration", "pending_provisioned", "provisioned"]);

export function seenAs(status: string | null, ssl: string | null): Seen {
  if (status !== null && FOUND.has(status)) return ssl === "active" ? "live" : "found";
  if (status !== null && REFUSED.has(status)) return "refused";
  if (status !== null && GONE.has(status)) return "gone";
  return "waiting";
}

/** Whether a hostname's status is one this reading names (seenAs), rather than one taken as waiting for want of a meaning. */
export const explained = (status: string): boolean => FOUND.has(status) || GONE.has(status) || REFUSED.has(status) || WAITING.has(status);

/** The page's rows: the one it is connected to first, then those it holds, the latest let go first. */
export async function domainsOf(db: Reader, pageId: string): Promise<Domain[]> {
  if (!isUuid(pageId)) return [];
  return db.select().from(domains).where(eq(domains.pageId, pageId)).orderBy(sql`${domains.heldUntil} is not null`, desc(domains.heldUntil), asc(domains.hostname));
}

/** A name's row, connected or held, or null. */
export async function domainNamed(db: Reader, hostname: string): Promise<Domain | null> {
  const [row] = await db.select().from(domains).where(eq(domains.hostname, hostname));
  return row ?? null;
}

/** The end of a hold that begins now, by the database's clock: an address's own HANDLE_HOLD_DAYS (handles.ts, holdEnds). */
const heldFromNow = sql`now() + make_interval(days => ${HANDLE_HOLD_DAYS}::int)`;

// The first of the two numbers that name a domain's lock (the second is the name's hash), apart from
// the handles' and the publishes' (pages.ts, limits.ts) and from everything else in the database.
const DOMAIN_LOCKS = 0x646f6d61; // "doma"

/** What Cloudflare answered for the hostname a connect made or found: its id and its two words. */
export interface AtCloudflare {
  cloudflareId: string;
  status: string | null;
  sslStatus: string | null;
}

/**
 * Connects `hostname` to the person's page, with the custom hostname Cloudflare made or had for it
 * (`at`): refused when the page has a domain already (`exists`), and when the name is another page's,
 * connected or held while its hold lasts, or a deleted account's held (`taken`). A name this page holds
 * is connected again, its row as new; one whose hold is over is anyone's. The page then points at it,
 * one audit entry is written (`domain.connect`), and `tell` is told what the page's addresses show,
 * its domain among them, inside the transaction. Connects of one name take turns, so that two at
 * once cannot both take it.
 */
export async function connectDomain(db: Database, input: { pageId: string; userId: string; hostname: string; at: AtCloudflare }, tell?: TellEdge): Promise<Result<{ domain: Domain }>> {
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${DOMAIN_LOCKS}, hashtext(${input.hostname}))`);
      const [page] = await tx.select().from(pages).where(and(eq(pages.id, input.pageId), eq(pages.userId, input.userId))).for("update");
      if (!page) return notFound();
      if (page.domain !== null) return refuse("exists", "the page has a domain already; nothing was connected");
      const [had] = await tx.select({ pageId: domains.pageId, held: sql<boolean>`${domains.heldUntil} > now()` }).from(domains).where(eq(domains.hostname, input.hostname));
      // connected (held is null), or held for someone else while the hold lasts
      if (had && had.pageId !== page.id && had.held !== false) return refuse("taken", "the domain is another page's, or held; nothing was connected");
      const values = { pageId: page.id, ...input.at, checkedAt: sql`now()`, connectedAt: sql`now()`, liveSince: null, disconnectAt: null, heldUntil: null };
      const [row] = await tx.insert(domains).values({ hostname: input.hostname, ...values }).onConflictDoUpdate({ target: domains.hostname, set: values }).returning();
      await tx.update(pages).set({ domain: input.hostname }).where(eq(pages.id, page.id));
      await writeAudit(tx, { userId: input.userId, action: "domain.connect", target: `page:${page.id}`, meta: { domain: input.hostname } });
      await tell?.({ ...page, domain: input.hostname });
      return { ok: true, domain: row! };
    });
  } catch (e) {
    if (brokenUnique(e)) return refuse("taken", "the domain is another page's; nothing was connected");
    throw e;
  }
}

/**
 * What Cloudflare said of a connected domain's hostname (`seen`), kept as its two words and when,
 * only while the row is still connected with that hostname's id: a read that crossed a removal or a
 * connect again writes nothing. When the two words say live and the row's last ones did not, the
 * moment is kept ("Since …") with an entry, `domain.live`, by nobody (Cloudflare did it). `renewed`:
 * the hostname of that id was gone at Cloudflare, and this one was made or found in its place. The
 * row as it is after, or null when nothing was written.
 */
export async function noteDomainSeen(db: Database, seen: { hostname: string; cloudflareId: string; status: string | null; sslStatus: string | null; renewed?: string }): Promise<Domain | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(domains)
      .where(and(eq(domains.hostname, seen.hostname), eq(domains.cloudflareId, seen.cloudflareId), isNull(domains.heldUntil))).for("update");
    if (!row || row.pageId === null) return null;
    const wentLive = seenAs(seen.status, seen.sslStatus) === "live" && seenAs(row.status, row.sslStatus) !== "live";
    const [after] = await tx.update(domains)
      .set({ status: seen.status, sslStatus: seen.sslStatus, checkedAt: sql`now()`, ...(seen.renewed ? { cloudflareId: seen.renewed } : {}), ...(wentLive ? { liveSince: sql`now()` } : {}) })
      .where(eq(domains.hostname, row.hostname)).returning();
    if (wentLive) await writeAudit(tx, { userId: null, action: "domain.live", target: `page:${row.pageId}`, meta: { domain: row.hostname } });
    return after!;
  });
}

/**
 * Lets the page's domain `hostname` go: the page points at it no more, and its row is held for
 * HANDLE_HOLD_DAYS from now (heldFromNow), for this page alone to connect again; Cloudflare's id stays on
 * it until the hostname is deleted there (forgotAtCloudflare). By its owner ("Remove domain",
 * `userId`), the day of the 14 days cleared and `domain.remove` written; or by the nightly job
 * (`userId` null), only once the row's day has come by the database's clock, the day kept (the
 * section says "Disconnected" by it), and `domain.disconnect` written, by nobody. `tell` is told what
 * the page's addresses show now, inside the transaction, whether this changed anything or not, so
 * that asking again forgets the domain's pointer again (the web app forgets it there). `changed`
 * false when the page did not point at it (let go already), or the job found its day not come.
 */
export async function releaseDomain(db: Database, input: { pageId: string; userId: string | null; hostname: string }, tell?: TellEdge): Promise<Result<{ changed: boolean }>> {
  if (!isUuid(input.pageId) || (input.userId !== null && !isUuid(input.userId))) return notFound();
  return db.transaction(async (tx) => {
    const [page] = await tx.select().from(pages)
      .where(and(eq(pages.id, input.pageId), input.userId === null ? undefined : eq(pages.userId, input.userId))).for("update");
    if (!page) return notFound();
    const job = input.userId === null;
    const [row] = page.domain === input.hostname
      ? await tx.select({ due: sql<boolean>`${domains.disconnectAt} <= now()` }).from(domains).where(eq(domains.hostname, input.hostname)).for("update")
      : [];
    if (!row || (job && row.due !== true)) {
      await tell?.(page);
      return { ok: true, changed: false };
    }
    await tx.update(pages).set({ domain: null }).where(eq(pages.id, page.id));
    await tx.update(domains).set({ heldUntil: heldFromNow, ...(job ? {} : { disconnectAt: null }) }).where(eq(domains.hostname, input.hostname));
    await writeAudit(tx, job
      ? { userId: null, action: "domain.disconnect", target: `page:${page.id}`, meta: { domain: input.hostname } }
      : { userId: input.userId, action: "domain.remove", target: `page:${page.id}`, meta: { domain: input.hostname } });
    await tell?.({ ...page, domain: null });
    return { ok: true, changed: true };
  });
}

/** The hostname `cloudflareId` of a held row is deleted at Cloudflare: its id goes from the row, so that nothing asks there again. */
export async function forgotAtCloudflare(db: Database, hostname: string, cloudflareId: string): Promise<void> {
  await db.update(domains).set({ cloudflareId: null }).where(and(eq(domains.hostname, hostname), eq(domains.cloudflareId, cloudflareId), isNotNull(domains.heldUntil)));
}

/** The held rows whose hostname is still to be deleted at Cloudflare (a removal, a disconnection or a deletion whose request to Cloudflare failed): the nightly job's. */
export async function domainsToForget(db: Reader): Promise<{ hostname: string; cloudflareId: string }[]> {
  const rows = await db.select({ hostname: domains.hostname, cloudflareId: domains.cloudflareId }).from(domains)
    .where(and(isNotNull(domains.heldUntil), isNotNull(domains.cloudflareId))).orderBy(asc(domains.heldUntil));
  return rows.map((r) => ({ hostname: r.hostname, cloudflareId: r.cloudflareId! }));
}

/** Removes the rows whose hold is over, by the database's clock, once their hostname is gone from Cloudflare: those names are anyone's. Answers how many. */
export async function endDomainHolds(db: Database): Promise<number> {
  const ended = await db.delete(domains).where(and(lte(domains.heldUntil, sql`now()`), isNull(domains.cloudflareId))).returning({ hostname: domains.hostname });
  return ended.length;
}

/** Every connected domain, with its page's account, the longest unread first: for the nightly job. */
export async function connectedDomains(db: Reader): Promise<(Domain & { userId: string })[]> {
  const rows = await db.select({ domain: domains, userId: pages.userId }).from(domains).innerJoin(pages, eq(pages.domain, domains.hostname))
    .orderBy(sql`${domains.checkedAt} asc nulls first`, asc(domains.hostname));
  return rows.map((r) => ({ ...r.domain, userId: r.userId }));
}

/**
 * The 14 days begun: the day the account's connected domain is disconnected set to `at`, once, by the
 * first write to find it unset, so that whichever of Stripe's events or the nightly job finds the
 * account Free first sets it, and the others write nothing. The row when this write set it, or null.
 */
export async function setDisconnectDay(db: Database, userId: string, at: Date): Promise<Domain | null> {
  if (!isUuid(userId)) return null;
  const [row] = await db.update(domains).set({ disconnectAt: at })
    .where(and(isNull(domains.disconnectAt), isNull(domains.heldUntil), eq(domains.hostname, sql`(select ${pages.domain} from ${pages} where ${pages.userId} = ${userId})`))).returning();
  return row ?? null;
}

/** The account is on Pro again: its connected domain's day cleared. Answers whether there was one. */
export async function clearDisconnectDay(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const rows = await db.update(domains).set({ disconnectAt: null })
    .where(and(isNotNull(domains.disconnectAt), isNull(domains.heldUntil), eq(domains.hostname, sql`(select ${pages.domain} from ${pages} where ${pages.userId} = ${userId})`))).returning({ hostname: domains.hostname });
  return rows.length > 0;
}
