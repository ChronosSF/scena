// The plan an account is on (plan §7.2 and §10): what it may see of its page's counts
// (stats/read.ts, docs/adr/0019-stats-page.md), whether its published page may leave "Made with
// Scena" off (publishing/rules.ts), what the account page says of it and whether /pro offers it
// (sheets AD and AE). The one place that says it, from the account's subscription as the server last
// read it from Stripe (packages/db, billing.ts), which the server reads and nothing a browser sends
// can name. docs/adr/0021-pro.md, Decision 2; docs/adr/0022-webhooks.md.
//
// Plan §7.2's rule, pro = status in (active, trialing) or grace_until > now, with one condition
// more: a status says Pro only until the end of the time paid for (payingAt). Stripe's events keep
// the row true as time passes (billing/webhook.ts): a renewal moves the end on, an end or a failed
// payment says so. A row that still says "active" after the end of its period has not been told of
// it, and says nothing of now: Free from that end until something reads Stripe again, rather than Pro
// for ever after a cancellation took effect. Server code only (test/boundary.test.ts).

import { ended, payingAt, type Subscription } from "@scena/db";
import { DAY_MS } from "../stats/analytics.ts";

export type Plan = "free" | "pro";

/** How long Pro stays after a renewal's payment first fails, seven days (sheet AD, "What approving this decides", 5): from the moment this server hears of it to the grace's end (billing/webhook.ts), and back again (planShown). */
export const GRACE_MS = 7 * DAY_MS;

/** The plan of the account whose subscription is `sub` (null: it never paid), at `now`. */
export function planOf(sub: Pick<Subscription, "plan" | "status" | "paidUntil" | "graceUntil"> | null, now: number): Plan {
  if (!sub || sub.plan !== "pro") return "free";
  return payingAt(sub, now) || (sub.graceUntil !== null && sub.graceUntil.getTime() > now) ? "pro" : "free";
}

/**
 * Alive at Stripe and not paid for: a payment failed (`past_due`, `unpaid`), the first one not yet
 * confirmed (`incomplete`), or `paused`. Such an account is Free once any grace is over, and is never
 * offered a second subscription beside it: the way back to Pro is to pay what is open
 * (docs/adr/0022-webhooks.md, Decision 8).
 */
export const unsettled = (sub: Pick<Subscription, "status"> | null): boolean => !!sub && !ended(sub.status) && sub.status !== "active" && sub.status !== "trialing";

/** Whether /pro offers Pro, and "Continue to payment" starts a payment: Free, and nothing alive at Stripe waiting to be paid. */
export const offersPro = (sub: Subscription | null, now: number): boolean => planOf(sub, now) === "free" && !unsettled(sub);

/** What the account page's "Your plan" shows (sheets AD and AE), with the days its sentences name. */
export type PlanShown =
  | { kind: "free" }
  | { kind: "pro"; every: Subscription["every"]; renews: Date }
  | { kind: "cancelling"; until: Date }
  /** a renewal's payment failed: Pro until the seven days are over, the day it failed and the day they end */
  | { kind: "grace"; failed: Date; until: Date }
  /** the seven days are over, the payment still open: Free */
  | { kind: "lapsed"; failed: Date; ended: Date }
  /** a payment failed with no grace begun: read on a way back from Stripe's pages before any event of it was heard (the first event begins the grace): Free, the card to update */
  | { kind: "owing" }
  /** the first payment not yet confirmed */
  | { kind: "confirming" }
  | { kind: "paused" };

/** What the account page shows of `sub` at `now`. The day a renewal failed is the grace's end less GRACE_MS: the grace begins when this server hears of it. */
export function planShown(sub: Subscription | null, now: number): PlanShown {
  if (planOf(sub, now) === "pro" && payingAt(sub!, now)) return sub!.cancelling ? { kind: "cancelling", until: sub!.paidUntil } : { kind: "pro", every: sub!.every, renews: sub!.paidUntil };
  if (!sub || !unsettled(sub)) return { kind: "free" };
  if (sub.status === "incomplete") return { kind: "confirming" };
  if (sub.status === "paused") return { kind: "paused" };
  if (!sub.graceUntil) return { kind: "owing" };
  const failed = new Date(sub.graceUntil.getTime() - GRACE_MS);
  return sub.graceUntil.getTime() > now ? { kind: "grace", failed, until: sub.graceUntil } : { kind: "lapsed", failed, ended: sub.graceUntil };
}

/**
 * When Pro ended, for an account a write finds Free at `now`, for what counts from it (its domain's 14
 * days, domains/domains.ts, domainFollows): the seven days' end when they have run out by the clock,
 * the day "Your plan" names (planShown, "lapsed"), however late the write that finds it; otherwise
 * `now`, the moment the write was made (an end Stripe tells of, which its event brings at once).
 */
export function proEndedAt(sub: Subscription | null, now: number): number {
  const shown = planShown(sub, now);
  return shown.kind === "lapsed" ? shown.ended.getTime() : now;
}
