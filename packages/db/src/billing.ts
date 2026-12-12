// An account's subscription at Stripe, as the web app last read it from Stripe (apps/web/billing):
// one row an account (schema.ts, subscriptions), and the record of the plan's changes in the audit
// log. Nothing here asks Stripe, and nothing here is written from what a browser sent: the web app
// writes what Stripe answered, held to its shape first. Which plan the row makes the account is the
// web app's to say (apps/web/account/plan.ts). docs/adr/0021-pro.md

import { eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { isUuid } from "./result.ts";
import { auditLog, subscriptionStatus, subscriptions, users } from "./schema.ts";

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
  /** Until when a subscription whose payment failed stays Pro (item 21), or null. */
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

/**
 * Paid for, as far as Stripe says: `active` or `trialing`. The one place the rule is written: the
 * record of a plan's start (planChange), which plan an account is on (apps/web/account/plan.ts), and
 * which subscription the way back from a payment page may write (apps/web/billing/pro.ts).
 */
export const paidFor = (status: SubscriptionStatus): boolean => status === "active" || status === "trialing";

/**
 * The record of what changed (plan §5: "plan changes"), for the audit log: a subscription the row
 * did not have, paid for (`plan.start`, with how often it is paid); the same one cancelled at its
 * period's end (`plan.cancel`, with the day it ends, in UTC) or that cancellation taken back
 * (`plan.resume`). Nothing of Stripe's references goes into an entry: an entry outlives the account
 * (schema.ts, audit_log), and its target is the plan, not the account. None for anything else: a
 * status Stripe changes by itself is item 21's webhooks' to record.
 */
export function planChange(before: Subscription | null, after: Subscription): { action: string; meta: Record<string, unknown> } | null {
  if (before?.subscription !== after.subscription) return paidFor(after.status) ? { action: "plan.start", meta: { every: after.every } } : null;
  if (!before.cancelling && after.cancelling) return { action: "plan.cancel", meta: { until: after.paidUntil.toISOString().slice(0, 10) } };
  if (before.cancelling && !after.cancelling) return { action: "plan.resume", meta: {} };
  return null;
}

/**
 * Writes what Stripe says of the account's subscription, over what the row said, and the record of
 * the change in the same transaction; two at once take turns on the account's row, so that a change
 * is recorded once. Answers what was recorded (planChange), or null when nothing changed that is
 * recorded. Item 21's grace is kept as it was.
 */
export async function noteSubscription(db: Database, userId: string, sub: Omit<Subscription, "graceUntil">): Promise<{ recorded: string | null }> {
  if (!isUuid(userId)) throw new Error("noteSubscription: the account's id is not a uuid");
  return db.transaction(async (tx) => {
    // the account's row is what two writes take turns on, so that the second reads the first's subscription, a row of its own or not
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
    const [before] = await tx.select(ROW).from(subscriptions).where(eq(subscriptions.userId, userId));
    const values = {
      stripeCustomerId: sub.customer, stripeSubscriptionId: sub.subscription, plan: sub.plan, every: sub.every, status: sub.status,
      currentPeriodEnd: sub.paidUntil, cancelAtPeriodEnd: sub.cancelling,
    };
    await tx.insert(subscriptions).values({ userId, ...values }).onConflictDoUpdate({ target: subscriptions.userId, set: values });
    const change = planChange(before ?? null, { ...sub, graceUntil: before?.graceUntil ?? null });
    if (change) await tx.insert(auditLog).values({ userId, action: change.action, target: "plan:pro", meta: change.meta });
    return { recorded: change?.action ?? null };
  });
}

/** Removes the account's row, once its Stripe customer is deleted (apps/web/account/delete.ts). Answers whether there was one. */
export async function forgetSubscription(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const gone = await db.delete(subscriptions).where(eq(subscriptions.userId, userId)).returning({ userId: subscriptions.userId });
  return gone.length > 0;
}
