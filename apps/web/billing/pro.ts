// Pro, paid for on Stripe's page (sheet AD, approved by the founder on 12 December 2026; issue 36,
// plan §7.2): starting a payment, the way back from Stripe's payment page, the way back from its
// billing page, and the way to it. This file is given who is asking, the account's row and Stripe
// rather than a session, a database and the network, so that each rule is tested without them
// (test/billing.test.ts), as account/delete.ts is. docs/adr/0021-pro.md has the decisions.
//
// - **Starting a payment** is the signed-in account's alone: an account on Pro is sent to its
//   account page, never to a second subscription, its subscription read again from Stripe first
//   when its row reads as Free (a renewal nothing has read), and so is one whose subscription is alive
//   at Stripe and not paid for (item 21: the way back to Pro is to pay what is open, never a second
//   subscription beside it); Stripe's price is held to the page's (PRICES: the
//   amount, in euros, for that interval, tax included) before anyone is sent to pay; the account's
//   customer at Stripe is reused once it has one; Stripe Tax works the VAT out; the account's id is
//   the payment's reference; and a retry of the same press (the same page's press id) asks Stripe
//   with the same Idempotency-Key, so that it answers with the same payment page.
// - **The way back** (the account page, ?checkout=<the payment page's id>) makes the account Pro
//   only if Stripe says that payment page is this account's (its reference is the account's id), is
//   for a subscription, is complete and is paid, and its subscription is paid for now (an old page's
//   address opened again names one that may have ended): sessionRow, which Stripe's event of the page
//   holds it to too (webhook.ts). One complete and not yet paid is "being confirmed", its subscription
//   written as Stripe says it, not paid for, so that Stripe's events find it once it is and no second
//   payment is offered beside it; anything else (someone else's, open, expired, made up, an id of
//   another shape) changes nothing and says nothing. "You are on Pro. Thank you." is said once, by the
//   first way back to find the row's subscription is the page's (packages/db, thank), whichever wrote
//   it first, the way back or Stripe's event, so that a reload does not say it again.
// - **Back from the billing page** (?billing), the subscription is read again, so that a
//   cancellation, or its taking back, shows at once.
// - **A browser is sent only to the address Stripe answered**, and only on one of its pages' hosts
//   (stripe.ts, hostedPage).

import { randomUUID } from "node:crypto";
import { graceAfter, paidFor, type Noted, type Subscription } from "@scena/db";
import { offersPro, planOf } from "../account/plan.ts";
import { whatFailed, type Asking } from "../drafts/save.ts";
import { BACK, PRICES, proPath, type Every } from "./messages.ts";
import { everyOf, IDS, type Price, type Session, type Stripe, type StripeSubscription } from "./stripe.ts";

/** What these need. */
export interface BillingQueries {
  /** Who is asking, from the session (auth/server.ts, whoIsAsking). */
  who(): Promise<Asking<{ id: string; email: string }>>;
  /** The account's row (packages/db, subscriptionOf). */
  plan(userId: string): Promise<Subscription | null>;
  /**
   * Writes what Stripe says of the account's subscription, and the record of its change (packages/db,
   * noteSubscription): with Stripe's event it is the work of, the grace to begin, the moment.
   */
  note(userId: string, sub: Omit<Subscription, "graceUntil">, how?: { event?: string; grace?: Date; now?: number }): Promise<Noted>;
  /** The way back's "You are on Pro. Thank you.": true once while the row's subscription is `subscription` (packages/db, thank). */
  thank(userId: string, subscription: string): Promise<boolean>;
  /** Stripe and the two prices it sells Pro at, as this server has them set up (config.ts), or null where billing is not. */
  stripe: { api: Stripe; prices: Record<Every, string> } | null;
  /** The app's own origin, where Stripe sends a browser back to (auth/config.ts, siteOrigin), or null without sign-in. */
  site: string | null;
  now(): number;
}

/** The choice a form sent: Monthly when it says so, and Yearly for anything else, as the page chooses it first. */
export const everyIn = (form: FormData): Every => (form.get("every") === "month" ? "month" : "year");

/**
 * What is wrong with a price for Pro `every` (none: it is the page's): active, recurring every one
 * `every`, in euros, PRICES[every] cents, tax included in it (Stripe Tax's inclusive behaviour), so
 * that the price shown is the price charged.
 */
export function priceHolds(p: Price, every: Every): string[] {
  return [
    ...(p.active ? [] : ["it is not active"]),
    ...(p.recurring && p.every === every && p.count === 1 ? [] : [`it is not every ${every}`]),
    ...(p.currency === "eur" ? [] : ["it is not in euros"]),
    ...(p.amount === PRICES[every] ? [] : [`it is not ${PRICES[every]} cents`]),
    ...(p.tax === "inclusive" ? [] : ["its tax is not included"]),
  ];
}

/** A subscription of Stripe's as the row keeps it, or null for one at a price this server does not sell Pro at. */
function asRow(s: StripeSubscription, prices: Record<Every, string>): Omit<Subscription, "graceUntil"> | null {
  const every = everyOf(s.price, prices);
  return every ? { customer: s.customer, subscription: s.id, plan: "pro", every, status: s.status, paidUntil: s.paidUntil, cancelling: s.cancelling } : null;
}

/**
 * The account's subscription (`row`'s) read again from Stripe and written as Stripe says it now
 * (`how`: Stripe's event it is the work of, the grace to begin): the row as it is after, and what the
 * write came to. Throws when Stripe does not answer, or answers with a subscription that is not the
 * account's customer's or at a price this server does not sell Pro at; each caller says what that
 * means for it (readAgain, startPayment, Stripe's events in webhook.ts).
 */
export async function readSubscription(q: Pick<BillingQueries, "note">, stripe: NonNullable<BillingQueries["stripe"]>, userId: string, row: Subscription, how: { event?: string; grace?: Date; now?: number } = {}): Promise<{ row: Subscription; noted: Noted }> {
  const s = await stripe.api.subscription(row.subscription);
  const again = s.customer === row.customer ? asRow(s, stripe.prices) : null;
  if (!again) throw new Error("the subscription is not the account's, or at a price this server does not sell Pro at");
  const noted = await q.note(userId, again, how);
  return { row: { ...again, graceUntil: graceAfter(row, again, how.grace) }, noted };
}

/**
 * The subscription a payment page made, as the row keeps it, when the page is complete: paid, and
 * its subscription paid for now (an old page's address may name one ended since); or not yet paid,
 * and its subscription waiting for its first payment (`incomplete`). Its subscription must be the
 * page's customer's. Null for anything else; throws for one at a price this server does not sell Pro
 * at. The one rule for the way back (returnFrom) and Stripe's event of the page (webhook.ts); whose
 * page it is, each holds to its own (the session's account, an account that exists).
 */
export function sessionRow(s: Session, prices: Record<Every, string>): Omit<Subscription, "graceUntil"> | null {
  const sub = s.subscription;
  if (s.mode !== "subscription" || s.status !== "complete" || !sub || sub.customer !== s.customer) return null;
  if (s.paid === "paid" ? !paidFor(sub.status) : s.paid !== "unpaid" || sub.status !== "incomplete") return null;
  const row = asRow(sub, prices);
  if (!row) throw new Error("the payment was for a price this server does not sell Pro at");
  return row;
}

/** A payment page's subscription written for the account; another beside the account's, paid for, is kept out of the row and said in the log, by the account's id alone, for the founder to end and refund by hand (docs/adr/0022-webhooks.md, Decision 9). */
export async function noteSession(q: Pick<BillingQueries, "note">, userId: string, row: Omit<Subscription, "graceUntil">, how: { event?: string; now?: number } = {}): Promise<Noted> {
  const noted = await q.note(userId, row, how);
  if (noted.kept) console.error(`billing: account ${userId} paid for a second subscription beside its own, which is paid for; it was not written over it, and is to be ended and refunded by hand`);
  return noted;
}

/** A press id, as /pro gives each page it draws: the same for a retry of the same press. */
const PRESS = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What a press of "Continue to payment" came to: Stripe's page to go to; nobody signed in; an account on Pro already; or a failure (said on /pro, the reason in the log). */
export type Started = { go: string } | "signed-out" | "pro" | "failed";

/** "Continue to payment" (/pro's form): the payment page at Stripe for the plan chosen. */
export async function startPayment(q: BillingQueries, form: FormData): Promise<Started> {
  const asking = await q.who();
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : "failed";
  const { id, email } = asking.account, every = everyIn(form);
  try {
    const row = await q.plan(id);
    if (planOf(row, q.now()) === "pro") return "pro";
    if (!q.stripe || !q.site) throw new Error("billing is not set up on this server");
    // An account that paid before and reads as Free: its subscription read again first, since a
    // renewal or an end Stripe's event has not yet told of leaves the row as it was, and Pro after it
    // goes to the account page, never to a second subscription; and so does one alive at Stripe and
    // not paid for (past_due, unpaid, incomplete, paused), whose way back is to pay what is open.
    // Stripe not answering starts nothing.
    if (row && !offersPro((await readSubscription(q, q.stripe, id, row)).row, q.now())) return "pro";
    const priceId = q.stripe.prices[every];
    const wrong = priceHolds(await q.stripe.api.price(priceId), every);
    if (wrong.length) throw new Error(`the price for every ${every} is not the page's: ${wrong.join("; ")}`);
    const press = form.get("press");
    const { url } = await q.stripe.api.checkout({
      price: priceId, reference: id, customer: row?.customer ?? null, email,
      success: `${q.site}${BACK.paid}`, cancel: `${q.site}${proPath(every)}`,
    }, `checkout-${id}-${typeof press === "string" && PRESS.test(press) ? press : randomUUID()}`);
    return { go: url };
  } catch (e) {
    console.error(`billing: no payment was started: ${whatFailed(e)}`);
    return "failed";
  }
}

/** What the account page says on the way back from Stripe's payment page: Pro, started by this request; the payment being confirmed; or nothing. */
export type Returned = "pro" | "confirming" | null;

/**
 * The way back from Stripe's payment page (`asked`: the address's ?checkout): the account made Pro
 * only if the payment page is this account's and sessionRow holds (complete and paid, at one of the
 * prices this server sells Pro at, and its subscription paid for now: an old page's address opened
 * again, its subscription ended since, never writes it over the account's live one); complete and
 * not yet paid, "being confirmed", its subscription written as not yet paid for; anything else,
 * nothing. "You are on Pro. Thank you." once, whoever wrote the row first (thank). Stripe not
 * answering is as nothing: the page is drawn as it would be without the answer, and the reason goes
 * to the log, which names no id.
 */
export async function returnFrom(q: BillingQueries, account: { id: string }, asked: unknown): Promise<Returned> {
  // held to its shape before it is put into a path; one of another shape is not asked about
  if (!q.stripe || typeof asked !== "string" || !IDS.session.test(asked)) return null;
  try {
    const s = await q.stripe.api.session(asked);
    if (s.reference !== account.id || s.mode !== "subscription" || s.status !== "complete") return null;
    const row = sessionRow(s, q.stripe.prices);
    if (s.paid === "unpaid") {
      if (row) await noteSession(q, account.id, row, { now: q.now() });
      return "confirming";
    }
    if (!row) return null;
    await noteSession(q, account.id, row, { now: q.now() });
    return (await q.thank(account.id, row.subscription)) ? "pro" : null;
  } catch (e) {
    console.error(`billing: the way back from Stripe's payment page could not be read: ${whatFailed(e)}`);
    return null;
  }
}

/** Back from Stripe's billing page: the account's subscription read again, and written, so that what was done there shows at once. Stripe not answering leaves the row as it was. */
export async function readAgain(q: BillingQueries, account: { id: string }): Promise<void> {
  try {
    const row = await q.plan(account.id);
    if (row && q.stripe) await readSubscription(q, q.stripe, account.id, row);
  } catch (e) {
    console.error(`billing: the subscription could not be read again: ${whatFailed(e)}`);
  }
}

/** "Billing and cancelling" (the account page's form): Stripe's billing page for the account's customer; nobody signed in; or a failure, said on the account page. */
export async function billingPage(q: BillingQueries): Promise<{ go: string } | "signed-out" | "failed"> {
  const asking = await q.who();
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : "failed";
  try {
    const row = await q.plan(asking.account.id);
    if (!row) throw new Error("the account has no customer at Stripe");
    if (!q.stripe || !q.site) throw new Error("billing is not set up on this server");
    return { go: (await q.stripe.api.portal(row.customer, `${q.site}${BACK.billing}`, `portal-${randomUUID()}`)).url };
  } catch (e) {
    console.error(`billing: Stripe's billing page could not be opened: ${whatFailed(e)}`);
    return "failed";
  }
}
