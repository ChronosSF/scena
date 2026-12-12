// The plan an account is on (plan §7.2 and §10): what it may see of its page's counts
// (stats/read.ts, docs/adr/0019-stats-page.md), what the account page says of it and whether /pro
// offers it (sheet AD). The one place that says it, from the account's subscription as the server
// last read it from Stripe (packages/db, billing.ts), which the server reads and nothing a browser
// sends can name. docs/adr/0021-pro.md, Decision 2.
//
// Plan §7.2's rule, pro = status in (active, trialing) or grace_until > now, with one condition
// more: a status says Pro only until the end of the time paid for. Nothing keeps a row true as time
// passes until item 21's webhooks: a row is read again from Stripe only on the way back from its
// pages (billing/pro.ts). A row that says "active" after the end of its period says nothing of now:
// a renewal moves the end on, and without a webhook to say so, the account is on Free from that end
// until something reads Stripe again, rather than on Pro for ever after a cancellation took effect.
// Server code only (test/boundary.test.ts).

import { paidFor, type Subscription } from "@scena/db";

export type Plan = "free" | "pro";

/** The plan of the account whose subscription is `sub` (null: it never paid), at `now`. */
export function planOf(sub: Pick<Subscription, "plan" | "status" | "paidUntil" | "graceUntil"> | null, now: number): Plan {
  if (!sub || sub.plan !== "pro") return "free";
  const paying = paidFor(sub.status) && sub.paidUntil.getTime() > now;
  return paying || (sub.graceUntil !== null && sub.graceUntil.getTime() > now) ? "pro" : "free";
}
