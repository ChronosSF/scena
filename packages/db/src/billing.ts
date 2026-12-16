// An account's subscription at Stripe, as the web app last read it from Stripe (apps/web/billing):
// one row an account (schema.ts, subscriptions), the record of the plan's changes in the audit log,
// and the events of Stripe's handled (stripe_events). Nothing here asks Stripe, and nothing here is
// written from what a browser sent: the web app writes what Stripe answered, held to its shape first.
// Which plan the row makes the account is the web app's to say (apps/web/account/plan.ts).
// docs/adr/0021-pro.md, docs/adr/0022-webhooks.md

import { and, eq, lt, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { isUuid } from "./result.ts";
import { auditLog, stripeEvents, subscriptionStatus, subscriptions, users } from "./schema.ts";

/** A subscription's statuses, Stripe's words, as the row keeps them: an answer naming another is one the web app cannot read. */
export const SUBSCRIPTION_STATUSES = subscriptionStatus.enumValues;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** What the row keeps, in the words the web app reads it by. */
export interface Subscription {
  /** Stripe's customer for the account (cus_…). */
  customer: string;
  /** Its subscription (sub_…). */
  subscription: string;
  plan: "pro";
  every: "month" | "year";
  status: SubscriptionStatus;
  /** The end of the time paid for. */
  paidUntil: Date;
  /** Cancelled: it ends at paidUntil, and nothing more is charged. */
  cancelling: boolean;
  /** Until when a subscription whose renewal failed stays Pro, or null (docs/adr/0022-webhooks.md, Decision 5). */
  graceUntil: Date | null;
}

const ROW = {
  customer: subscriptions.stripeCustomerId, subscription: subscriptions.stripeSubscriptionId, plan: subscriptions.plan, every: subscriptions.every,
  status: subscriptions.status, paidUntil: subscriptions.currentPeriodEnd, cancelling: subscriptions.cancelAtPeriodEnd, graceUntil: subscriptions.graceUntil,
};

/** The account's subscription as last read from Stripe, or null for an account that never paid. */
export async function subscriptionOf(db: Pick<Database, "select">, userId: string): Promise<Subscription | null> {
  if (!isUuid(userId)) return null;
  const [row] = await db.select(ROW).from(subscriptions).where(eq(subscriptions.userId, userId));
  return row ?? null;
}

/** The account whose row holds subscription `id` (sub_…), or null: the way Stripe's events about a subscription or its invoice find the row. */
export async function accountOfSubscription(db: Pick<Database, "select">, id: string): Promise<string | null> {
  const [row] = await db.select({ userId: subscriptions.userId }).from(subscriptions).where(eq(subscriptions.stripeSubscriptionId, id));
  return row?.userId ?? null;
}

/**
 * Paid for, as far as Stripe says: `active` or `trialing`. The one place the rule is written: the
 * record of a plan's start (planChange), which plan an account is on (apps/web/account/plan.ts),
 * which subscription the way back from a payment page may write (apps/web/billing/pro.ts), and (as
 * PAID, in SQL) /admin's paying customers (gate.ts).
 */
export const PAID: readonly SubscriptionStatus[] = ["active", "trialing"];
export const paidFor = (status: SubscriptionStatus): boolean => PAID.includes(status);
/** Paid for, and the time paid for not over at `now`: a status says nothing of a time it does not cover (apps/web/account/plan.ts; in SQL, gate.ts, payingNow). */
export const payingAt = (sub: Pick<Subscription, "status" | "paidUntil">, now: number): boolean => paidFor(sub.status) && sub.paidUntil.getTime() > now;
/** Ended at Stripe, for good: no grace, and nothing more to pay. */
export const ended = (status: SubscriptionStatus): boolean => status === "canceled" || status === "incomplete_expired";

/**
 * The grace a write of `sub` over the row `before` leaves (noteSubscription): a grace is a renewal's
 * failed payment's alone, so only while Stripe says `past_due` or `unpaid`; then the row's own, as it
 * was, when the row's subscription has one, so that a later failed attempt never moves it; otherwise
 * `asked`, the seven days begun by the first write that finds the failure (any of Stripe's events).
 * None for any other status: paid for, ended, a first payment not yet confirmed (`incomplete`, never
 * seven days of Pro before any was paid) or `paused`; and none kept for a new subscription.
 */
export const graceAfter = (before: Pick<Subscription, "subscription" | "graceUntil"> | null, sub: Pick<Subscription, "subscription" | "status">, asked?: Date): Date | null =>
  sub.status !== "past_due" && sub.status !== "unpaid" ? null : before?.subscription === sub.subscription && before.graceUntil ? before.graceUntil : asked ?? null;

/**
 * The record of what changed (plan §5: "plan changes"), for the audit log: a subscription the row
 * did not have, paid for (`plan.start`, with how often it is paid), or the row's own first paid for
 * once its first payment was confirmed (`plan.start` too); the row's ended at Stripe (`plan.end`); the
 * row's paid for again after a payment had failed (`plan.recover`); a renewal's payment failed and
 * the seven days begun (`plan.payment-failed`, with the day they end, in UTC); cancelled at its
 * period's end (`plan.cancel`, with the day it ends) or that cancellation taken back
 * (`plan.resume`). Nothing of Stripe's references goes into an entry: an entry outlives the account
 * (schema.ts, audit_log), and its target is the plan, not the account. Pro ending when the seven
 * days run out unpaid is the clock's, recorded by the nightly job (recordLapses).
 */
export function planChange(before: Subscription | null, after: Subscription): { action: string; meta: Record<string, unknown> } | null {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (before?.subscription !== after.subscription) return paidFor(after.status) ? { action: "plan.start", meta: { every: after.every } } : null;
  // one that never had its first payment ended, never having been Pro: nothing to record
  if (ended(after.status) && !ended(before.status)) return before.status === "incomplete" ? null : { action: "plan.end", meta: {} };
  if (paidFor(after.status) && !paidFor(before.status)) return before.status === "incomplete" ? { action: "plan.start", meta: { every: after.every } } : { action: "plan.recover", meta: {} };
  if (!before.graceUntil && after.graceUntil) return { action: "plan.payment-failed", meta: { until: day(after.graceUntil) } };
  if (!before.cancelling && after.cancelling) return { action: "plan.cancel", meta: { until: day(after.paidUntil) } };
  if (before.cancelling && !after.cancelling) return { action: "plan.resume", meta: {} };
  return null;
}

/** What a write of the row came to: what was recorded; `kept`, another subscription not written over the row's, which is paid for; `seen`, the event handled already, and nothing done. */
export interface Noted { recorded: string | null; kept: boolean; seen: boolean }

/**
 * Writes what Stripe says of the account's subscription, over what the row said, and the record of
 * the change in the same transaction; two at once take turns on the account's row, so that a change
 * is recorded once. Answers what was recorded (planChange), or null when nothing changed that is
 * recorded.
 *
 * - `event`: the id of Stripe's event this is the work of, written in the same transaction
 *   (stripe_events): an event handled already writes nothing (`seen`), and one whose write fails is
 *   not recorded as handled, so that Stripe's sending it again does it.
 * - Another subscription than the row's is never written over the row's while the row's is paid for
 *   at `now` (two payment pages open at once, both paid): the row is `kept` as it was.
 * - The grace (graceAfter): begun at `grace` when it is asked for, Stripe says `past_due` or `unpaid`
 *   and the row's subscription has none; kept as it was by every other write, so that a later failed
 *   attempt never moves it; and gone once the subscription is in any other status, and for a new
 *   subscription.
 * - `thanked` (the way back's "You are on Pro. Thank you.", thank) is false for a new subscription
 *   and kept for the row's own.
 * - An account that is no more (deleted while Stripe's event of its subscription was on its way, the
 *   deletion ending the subscription at Stripe) has nothing written.
 */
export async function noteSubscription(db: Database, userId: string, sub: Omit<Subscription, "graceUntil">, how: { event?: string; grace?: Date; now?: number } = {}): Promise<Noted> {
  if (!isUuid(userId)) throw new Error("noteSubscription: the account's id is not a uuid");
  return db.transaction(async (tx) => {
    // the account's row is what two writes take turns on, so that the second reads the first's subscription, a row of its own or not
    const [account] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
    if (!account) return { recorded: null, kept: false, seen: false };
    if (how.event && !(await firstTime(tx, how.event))) return { recorded: null, kept: false, seen: true };
    const [before] = await tx.select(ROW).from(subscriptions).where(eq(subscriptions.userId, userId));
    const same = before?.subscription === sub.subscription;
    if (before && !same && payingAt(before, how.now ?? Date.now())) return { recorded: null, kept: true, seen: false };
    const graceUntil = graceAfter(before ?? null, sub, how.grace);
    const values = {
      stripeCustomerId: sub.customer, stripeSubscriptionId: sub.subscription, plan: sub.plan, every: sub.every, status: sub.status,
      currentPeriodEnd: sub.paidUntil, cancelAtPeriodEnd: sub.cancelling, graceUntil,
    };
    await tx.insert(subscriptions).values({ userId, ...values }).onConflictDoUpdate({ target: subscriptions.userId, set: same ? values : { ...values, thanked: false } });
    const change = planChange(before ?? null, { ...sub, graceUntil });
    if (change) await tx.insert(auditLog).values({ userId, action: change.action, target: "plan:pro", meta: change.meta });
    return { recorded: change?.action ?? null, kept: false, seen: false };
  });
}

/** Writes Stripe's event `id` as handled, in `tx`; false when it was already. */
async function firstTime(tx: Pick<Database, "insert">, id: string): Promise<boolean> {
  return (await tx.insert(stripeEvents).values({ id }).onConflictDoNothing().returning({ id: stripeEvents.id })).length === 1;
}

/** Whether Stripe's event `id` was handled already: asked before Stripe is, so that an event sent again asks nothing. */
export async function eventHandled(db: Pick<Database, "select">, id: string): Promise<boolean> {
  return (await db.select({ id: stripeEvents.id }).from(stripeEvents).where(eq(stripeEvents.id, id))).length > 0;
}

/**
 * The way back from a payment page says "You are on Pro. Thank you." once (apps/web/billing/pro.ts,
 * returnFrom), whichever wrote the row first, Stripe's event or the way back: true for the first ask
 * while the row's subscription is `subscription`, false after it, and for any other.
 */
export async function thank(db: Database, userId: string, subscription: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const done = await db.update(subscriptions).set({ thanked: true })
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.stripeSubscriptionId, subscription), eq(subscriptions.thanked, false))).returning({ userId: subscriptions.userId });
  return done.length === 1;
}

/**
 * The nightly job's record of Pro ended by the clock (apps/web/billing/nightly.ts): for each
 * subscription whose seven days are over while it is still not paid for, `plan.lapse` with the day
 * they ended, in UTC, once for that day; one statement, and asked again it writes nothing more.
 * Answers how many it wrote.
 */
export async function recordLapses(db: Database): Promise<number> {
  const written = await db.execute(sql`insert into ${auditLog} (user_id, action, target, meta)
    select s.user_id, 'plan.lapse', 'plan:pro', jsonb_build_object('on', to_char(s.grace_until at time zone 'UTC', 'YYYY-MM-DD'))
    from ${subscriptions} s where s.grace_until < now()
    and not exists (select 1 from ${auditLog} a where a.user_id = s.user_id and a.action = 'plan.lapse' and a.meta->>'on' = to_char(s.grace_until at time zone 'UTC', 'YYYY-MM-DD'))
    returning id`);
  return [...written].length;
}

/** How long a handled event's id is kept: longer than Stripe goes on sending one (three days), with room for one sent again by hand. */
export const EVENTS_KEPT_DAYS = 30;

/** Removes the ids of events handled more than EVENTS_KEPT_DAYS ago (the nightly job). Answers how many. */
export async function forgetEvents(db: Database): Promise<number> {
  return (await db.delete(stripeEvents).where(lt(stripeEvents.handledAt, sql`now() - make_interval(days => ${EVENTS_KEPT_DAYS}::int)`)).returning({ id: stripeEvents.id })).length;
}

/** Removes the account's row, once its Stripe customer is deleted (apps/web/account/delete.ts). Answers whether there was one. */
export async function forgetSubscription(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const gone = await db.delete(subscriptions).where(eq(subscriptions.userId, userId)).returning({ userId: subscriptions.userId });
  return gone.length > 0;
}
