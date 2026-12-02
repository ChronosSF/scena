// The activation steps, for Gate 1 (plan §9.2): the studio opened in a browser for the first time,
// the first change there, the first sign-in from that browser, and a publish. A browser stands for
// itself by a random id it made and keeps in its own storage (`visitor`); the web app sends the
// first three, and the publish step (milestone M2) calls notePublished. One row per browser and
// step at most, so asking twice records once. docs/adr/0010-try-before-sign-up.md
//
// Kept the same way, and no step of the funnel: a browser's arrival at the app by a published
// page's badge (`arrived`), for badge-driven arrivals and sign-ups (plan §2.5; milestone M6).
//
// The funnel in /admin reads them (activationFunnel): the visits whose studio first opened in a
// range, and how far each went; and, for the accounts that signed up in it, the share that
// published and the median time from their first visit to their first publish.

import { sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { brokenReference, isUuid, refuse, type Result } from "./result.ts";
import { activationSteps } from "./schema.ts";

export type ActivationStep = (typeof activationSteps.$inferSelect)["step"];
/** The steps a browser asks to have recorded. A publish is recorded by the publish step itself (notePublished). */
export type BrowserStep = Exclude<ActivationStep, "published">;
const BROWSER_STEPS: readonly string[] = ["opened", "changed", "signed-in", "arrived"] satisfies BrowserStep[];

/**
 * Records a browser's step, once. "opened", "changed" and "arrived" are anyone's and name no
 * account; "signed-in" names the account that signed in, which the caller takes from the session.
 * Answers whether this wrote the row: false when the browser had that step already, whatever
 * account a later call names (the first sign-in from a browser is the one kept).
 */
export async function noteStep(db: Database, input: { visitor: string; step: BrowserStep; userId?: string | null }): Promise<Result<{ noted: boolean }>> {
  const userId = input.userId ?? null;
  const problems: string[] = [];
  if (!isUuid(input.visitor)) problems.push("visitor: expected the id the browser made (a uuid)");
  if (!BROWSER_STEPS.includes(input.step)) problems.push("step: expected opened, changed, signed-in or arrived");
  else if (input.step === "signed-in" ? !isUuid(userId) : userId !== null) problems.push("userId: a sign-in names its account, and only a sign-in does");
  if (problems.length) return refuse("invalid", ...problems);
  try {
    const rows = await db.insert(activationSteps).values({ visitor: input.visitor, step: input.step, userId })
      .onConflictDoNothing().returning({ visitor: activationSteps.visitor });
    return { ok: true, noted: rows.length > 0 };
  } catch (e) {
    if (brokenReference(e)) return refuse("not-found", "There is no such account.");
    throw e;
  }
}

/**
 * For the publish step (milestone M2), once a publish of the account's page has gone through: a
 * "published" step for each browser the person has signed in from, so that a visit counts as one
 * that led to a publish whichever of their devices published. A browser that has one already
 * keeps it: the first publish is the one Gate 1 times. Answers how many it wrote.
 */
export async function notePublished(db: Database, userId: string): Promise<number> {
  if (!isUuid(userId)) return 0;
  const rows = await db.execute(sql`insert into ${activationSteps} (visitor, step, user_id)
    select visitor, 'published', user_id from ${activationSteps} where step = 'signed-in' and user_id = ${userId}
    on conflict do nothing returning visitor`);
  return [...rows].length;
}

/** What /admin shows for a range of days, read at the database's clock. */
export interface Activation {
  /**
   * The browsers whose studio first opened in the range, and how many of them went on to each
   * step, each counted with every step before it: a sign-in after a change, a publish after both.
   */
  visits: { opened: number; changed: number; signedIn: number; published: number };
  /** The accounts whose first sign-in from any browser was in the range, and how many of them have published since. */
  signUps: number;
  published: number;
  /**
   * The median time from such an account's first visit (the earliest opening of a browser it
   * signed in from) to its first publish, in seconds, over those that published; null when none has.
   */
  medianToPublish: number | null;
}

/** The longest range asked about: a year. */
const MAX_DAYS = 366;

/** The funnel over the last `days` days, by the database's clock, the clock the steps were written with. */
export async function activationFunnel(db: Database, input: { days: number }): Promise<Activation> {
  const { days } = input;
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`days: expected a whole number of days from 1 to ${MAX_DAYS}`);
  const since = sql`now() - make_interval(days => ${days}::int)`;
  const [visits] = [...await db.execute(sql`
    with visits as (
      select exists (select 1 from ${activationSteps} c where c.visitor = o.visitor and c.step = 'changed') as changed,
        exists (select 1 from ${activationSteps} s where s.visitor = o.visitor and s.step = 'signed-in') as signed_in,
        exists (select 1 from ${activationSteps} p where p.visitor = o.visitor and p.step = 'published') as published
      from ${activationSteps} o where o.step = 'opened' and o.created_at >= ${since}
    )
    select count(*)::int as opened, count(*) filter (where changed)::int as changed,
      count(*) filter (where changed and signed_in)::int as signed_in,
      count(*) filter (where changed and signed_in and published)::int as published
    from visits`)] as { opened: number; changed: number; signed_in: number; published: number }[];
  const [accounts] = [...await db.execute(sql`
    with sign_ups as (
      select user_id from ${activationSteps} where step = 'signed-in' and user_id is not null group by user_id having min(created_at) >= ${since}
    ), firsts as (
      select (select min(p.created_at) from ${activationSteps} p where p.step = 'published' and p.user_id = u.user_id) as published,
        (select min(o.created_at) from ${activationSteps} o join ${activationSteps} b on b.visitor = o.visitor and b.step = 'signed-in' and b.user_id = u.user_id
          where o.step = 'opened') as visited
      from sign_ups u
    )
    select count(*)::int as sign_ups, count(published)::int as published,
      (percentile_cont(0.5) within group (order by extract(epoch from published - visited)) filter (where published is not null and visited is not null))::float8 as median
    from firsts`)] as { sign_ups: number; published: number; median: number | null }[];
  return {
    visits: { opened: visits!.opened, changed: visits!.changed, signedIn: visits!.signed_in, published: visits!.published },
    signUps: accounts!.sign_ups,
    published: accounts!.published,
    medianToPublish: accounts!.median,
  };
}
