// The nightly job's part for Pro (app/nightly/route.ts; docs/adr/0022-webhooks.md, Decisions 12
// and 13): the ends that only the clock brings, which no event of Stripe's says when they come. The
// seven days after a failed renewal running out while Stripe still tries, and a period's end no event
// has told of, make an account Free by its row alone (account/plan.ts, planOf); this part records the
// first (`plan.lapse`, once a grace), and gives back "Made with Scena" to every live page rendered
// without it whose account is no longer on Pro (publishing/decide.ts, followPlanFor), Stripe's events
// having done it at once for every end they told of, or not, if the line's own render failed then.
// And it removes the ids of Stripe's events handled long enough ago (packages/db, forgetEvents).
//
// A row that reads Free while its subscription has not ended may only be late: "active" past its
// period's end before the renewal's event is handled, or the seven days over while the payment's
// event is on its way. So the subscription is read again from Stripe first, the one way
// (pro.ts, readSubscription, which writes what Stripe says, and mends an event lost for good), and
// the line goes back only if the account is Free after it; Stripe not answering, or billing not set
// up on this server, and the page waits for the next run, the reason in the log. A row that has
// ended is not read again: nothing brings it back. The plan is asked here, once a page; followPlanFor
// renders what it is told to. First in the run, within the links' share of it: it is a few pages a
// night, one request to Stripe each at most, and a page with the line missing on Free is what Pro
// ending must never leave for long. The longest wait for the line is so a day from the seven days'
// end, or from the period's, plus a night for each run that could not reach it.

import { ended, type Subscription } from "@scena/db";
import { planOf, proEndedAt, type Plan } from "../account/plan.ts";
import { whatFailed } from "../drafts/save.ts";
import { readSubscription, type BillingQueries } from "./pro.ts";

export interface PlansQueries extends Pick<BillingQueries, "plan" | "note" | "stripe" | "now"> {
  /** Pro ended by the clock, recorded once (packages/db, recordLapses): how many. */
  lapses(): Promise<number>;
  /** The ids of events handled long enough ago removed (packages/db, forgetEvents): how many. */
  forget(): Promise<number>;
  /** The live pages rendered without the badge, of accounts that have a row (packages/db, pagesWithoutBadge). */
  withoutBadge(): Promise<{ id: string; userId: string }[]>;
  /** The page given its badge back (publishing/decide.ts, followPlanFor), or null where publishing is not set up. */
  lineBack: ((userId: string, pageId: string) => Promise<boolean>) | null;
}

/** What the part did: Pro ended by the clock and recorded; pages given their line back; pages it could not reach, ask Stripe about or render, for the next run; events forgotten. */
export interface PlansRun { lapsed: number; lines: number; waiting: number; forgotten: number }

export async function plansNightly(q: PlansQueries, inTime: () => boolean): Promise<PlansRun> {
  const run: PlansRun = { lapsed: await q.lapses(), lines: 0, waiting: 0, forgotten: await q.forget() };
  if (!q.lineBack) return run;
  const pages = await q.withoutBadge();
  for (const [i, page] of pages.entries()) {
    if (!inTime()) { run.waiting += pages.length - i; break; }
    const plan = await planRead(q, page.userId);
    // on Pro, the line is as its owner chose
    if (plan === "pro") continue;
    if (plan !== null && (await q.lineBack(page.userId, page.id))) run.lines++;
    else run.waiting++;
  }
  return run;
}

/**
 * The account's plan for its page's line: its row's when that says Pro or has ended; otherwise
 * Stripe's, read again and written; null when Stripe could not be asked, said in the log. The one door
 * the nightly job reads a plan through (planReadWithEnd, for a domain's 14 days, is this one).
 */
export async function planRead(q: Pick<PlansQueries, "plan" | "note" | "stripe" | "now">, userId: string): Promise<Plan | null> {
  return (await planReadWithEnd(q, userId))?.plan ?? null;
}

/**
 * planRead's, with when Pro ended for an account it finds Free (account/plan.ts, proEndedAt), read from
 * the same row: what the domain's 14 days count from (domains/domains.ts, domainsNightly).
 */
export async function planReadWithEnd(q: Pick<PlansQueries, "plan" | "note" | "stripe" | "now">, userId: string): Promise<{ plan: Plan; ended: number } | null> {
  const row = await q.plan(userId), now = q.now();
  const read = (sub: Subscription | null) => ({ plan: planOf(sub, now), ended: proEndedAt(sub, now) });
  if (!row || planOf(row, now) === "pro" || ended(row.status)) return read(row);
  try {
    if (!q.stripe) throw new Error("billing is not set up on this server");
    return read((await readSubscription(q, q.stripe, userId, row)).row);
  } catch (e) {
    console.error(`nightly: a page's plan could not be read again from Stripe, so its line waits for the next run: ${whatFailed(e)}`);
    return null;
  }
}
