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

import { and, count, eq, lt, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { brokenReference, isUuid } from "./result.ts";
import { publishAttempts } from "./schema.ts";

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

// The first of the two numbers that name an account's publish lock (the second is its id's hash),
// apart from the handles' (pages.ts, HANDLE_LOCKS) and from everything else in the database.
const PUBLISH_LOCKS = 0x7075626c; // "publ"

/**
 * Notes a publish of the account's, when it may publish now, and answers whether it may. The
 * account's publishes are counted and noted one at a time (an advisory lock on the account), so
 * two at once cannot both take the last one. Its attempts older than the window go as this one
 * is noted. An account that does not exist may not.
 */
export async function takePublishTurn(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${PUBLISH_LOCKS}, hashtext(${userId}))`);
      const since = sql`now() - make_interval(mins => ${PUBLISH_LIMIT.minutes}::int)`;
      await tx.delete(publishAttempts).where(and(eq(publishAttempts.userId, userId), lt(publishAttempts.at, since)));
      const [had] = await tx.select({ n: count() }).from(publishAttempts).where(eq(publishAttempts.userId, userId));
      if (had!.n >= PUBLISH_LIMIT.publishes) return false;
      await tx.insert(publishAttempts).values({ userId });
      return true;
    });
  } catch (e) {
    if (brokenReference(e)) return false;
    throw e;
  }
}
