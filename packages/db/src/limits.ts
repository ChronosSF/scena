// How often an account may publish (plan §6.6): every publish that gets as far as asking Google's
// Web Risk and writing to Cloudflare counts, whatever comes of it, including one that finds
// the page published already and only tells the edge again. A publish the checks of the page
// itself stop (a link with no address) asks nothing outside and does not count. A render of the
// live page at its address that nobody pressed Publish for counts as a publish: after a change of
// address, or for "the version before" when the work it goes back to was published at another
// address, each a drawing and two uploads. Taking a page down is never limited, and neither are a
// change of address and a step back that only move a pointer: taking a page down must always be
// possible, and a change of address with no turn left still goes through, its page left live as it
// was.
// docs/adr/0014-publish-pipeline.md
//
// How often an account's page may change its address, and how many addresses the picker may ask about
// for it. docs/adr/0008-handles.md
//
// The three are counted in one way: each turn an account takes is a row (`turns`), and one is refused
// while as many as its limit are in the window before it (turnAgainAt).
//
// And how many reports of a published page are kept open, and how many reports a day are emailed
// (reports.ts), against a flood of them: the report page asks no one to sign in, and keeps nothing
// of a visitor to count them by. docs/adr/0016-abuse-controls.md

import { and, count, eq, lt, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { brokenReference, isUuid } from "./result.ts";
import { turns } from "./schema.ts";

/**
 * At most `publishes` in any `minutes`, per account. A person publishes once, sees the page,
 * fixes a word and publishes again, seconds or minutes apart: ten in ten minutes leaves them
 * room, and a visitor sees a new publish only a minute or two after it anyway (the Worker keeps a
 * pointer a minute, KV as long). An account used to rotate phishing links gets one publish a
 * minute at most, each one checked; and its Web Risk lookups, one for each address its links
 * open, stay far within the project's quota and its free allowance, so that one account cannot
 * spend everyone's.
 */
export const PUBLISH_LIMIT = { publishes: 10, minutes: 10 } as const;

/**
 * At most `changes` of a page's address in any `days`, and at most `checks` of an address in any
 * `minutes`, per account (approved by the founder on 26 December 2026).
 *
 * - **Five changes in thirty days.** A person fixing a typo, or settling on a name, uses two or
 *   three. A first address is no change, nor is a claim of the address the page has; going back to
 *   the one it left is, since back and forth is how one page keeps two addresses.
 * - **Sixty checks in ten minutes.** Someone choosing with care makes twenty to forty, one each time
 *   their keys stop. Every check counts, one against the handle rule too: the free addresses near it
 *   that it answers with are read for it, and are part of the one check.
 */
export const ADDRESS_LIMIT = { changes: 5, days: 30, checks: 60, minutes: 10 } as const;

/**
 * At most `open` open reports of one page are kept, and at most `emails` reports in any `hours`,
 * for the whole app, are emailed to the founder (email 3). Past the page's, a report is not kept;
 * past the day's, it is kept and listed on /admin, and nobody is emailed (the founder's choice, 7
 * December 2026: "Keep it, no email"). Either way the visitor is thanked, so that a flood learns
 * nothing of it.
 *
 * - **Five open a page.** /admin shows a page's latest report and how many are open: five already
 *   say that many people see something wrong, and the admin acts on the page, not on each report.
 *   So the open reports are five a live page at most, and a flood across many pages shows as many
 *   rows on /admin.
 * - **Twenty emails a day.** Email 3 goes through the email service that also tells a page's owner
 *   it was taken down. On Resend's free plan, 100 emails a day and 3,000 a month (read on 7
 *   December 2026), twenty a day leave four fifths of each for the owners' emails, which reports
 *   must never crowd out; on its paid plans, which have no daily limit, they are a sliver of the
 *   month's. A report is emailed when fewer than twenty were kept in the hours before it, the ones
 *   not emailed counted too, so no column says which were.
 */
export const REPORT_LIMIT = { open: 5, emails: 20, hours: 24 } as const;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Kind = (typeof turns.$inferSelect)["kind"];

const LIMITS: Record<Kind, { most: number; minutes: number }> = {
  publish: { most: PUBLISH_LIMIT.publishes, minutes: PUBLISH_LIMIT.minutes },
  "address-change": { most: ADDRESS_LIMIT.changes, minutes: ADDRESS_LIMIT.days * 24 * 60 },
  "address-check": { most: ADDRESS_LIMIT.checks, minutes: ADDRESS_LIMIT.minutes },
};
// in minutes, a length of time the same in every time zone, where Postgres's days are the calendar's
const windowOf = (kind: Kind) => sql`make_interval(mins => ${LIMITS[kind].minutes}::int)`;
/** The turns of a kind that count no more. */
const past = (kind: Kind) => and(eq(turns.kind, kind), lt(turns.at, sql`now() - ${windowOf(kind)}`));

// The first of the two numbers that name an account's lock on its turns of a kind (the second is the
// hash of the two), apart from the handles' (pages.ts, HANDLE_LOCKS) and from everything else in the
// database.
const TURN_LOCKS = 0x7475726e; // "turn"

/**
 * Null while the account has a turn of the kind left, and otherwise when it has one again: when the
 * oldest that counts leaves the window. The account's turns of a kind are counted and noted one at a
 * time (an advisory lock, held until the caller's transaction ends), so that two at once cannot both
 * take the last one: a turn is noted (noteTurn) in the transaction that asked here. Its turns of the
 * kind that are older than the window go.
 */
export async function turnAgainAt(tx: Tx, userId: string, kind: Kind): Promise<Date | null> {
  await tx.execute(sql`select pg_advisory_xact_lock(${TURN_LOCKS}, hashtext(${`${kind} ${userId}`}))`);
  await tx.delete(turns).where(and(eq(turns.userId, userId), past(kind)));
  const [had] = await tx.select({ n: count(), again: sql`min(${turns.at}) + ${windowOf(kind)}`.mapWith(turns.at) }).from(turns)
    .where(and(eq(turns.userId, userId), eq(turns.kind, kind)));
  return had!.n >= LIMITS[kind].most ? had!.again : null;
}

/** Notes a turn of the account's, once turnAgainAt has said that it has one, in the same transaction. */
export async function noteTurn(tx: Tx, userId: string, kind: Kind): Promise<void> {
  await tx.insert(turns).values({ userId, kind });
}

/** Takes a turn of the kind, noted at once whatever comes of what it is for, and answers whether there was one. An account that does not exist has none. */
async function takeTurn(db: Database, userId: string, kind: Kind): Promise<boolean> {
  if (!isUuid(userId)) return false;
  try {
    return await db.transaction(async (tx) => {
      if (await turnAgainAt(tx, userId, kind)) return false;
      await noteTurn(tx, userId, kind);
      return true;
    });
  } catch (e) {
    if (brokenReference(e)) return false;
    throw e;
  }
}

/** Notes a publish of the account's, when it may publish now, and answers whether it may. */
export const takePublishTurn = (db: Database, userId: string): Promise<boolean> => takeTurn(db, userId, "publish");

/** Notes a check of an address for the account, when it may ask now, and answers whether it may. */
export const takeCheckTurn = (db: Database, userId: string): Promise<boolean> => takeTurn(db, userId, "address-check");

/** Removes the turns that count no more, of accounts that have taken none of their kind since (the nightly job). */
export async function forgetTurns(db: Database): Promise<void> {
  for (const kind of Object.keys(LIMITS) as Kind[]) await db.delete(turns).where(past(kind));
}
