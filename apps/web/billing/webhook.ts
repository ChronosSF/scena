// Stripe's events (plan §7.2, issue 37; docs/adr/0022-webhooks.md): what Stripe tells this server
// happened, so that an account's plan is true without the browser coming back. The route
// (app/webhooks/stripe/route.ts) reads the request's body as bytes and hands them here with the
// Stripe-Signature header; this file is given those and the queries rather than a request, a
// database and the network, so that every rule is tested without them (test/webhook.test.ts), as
// pro.ts is.
//
// In this order, each answered without doing anything more when it does not hold:
//
// 1. Billing set up on this server, with the endpoint's signing secret (config.ts): otherwise 503.
// 2. The signature (signedBy): Stripe's HMAC-SHA256 of the timestamp, a full stop and the body
//    exactly as received, under the signing secret, compared in constant time with every v1 the
//    header has, and the timestamp within five minutes of now, either way. Otherwise 400, with
//    nothing in the answer: the route is open to anyone, and says nothing to who cannot sign.
// 3. The body an event (stripe.ts, eventIn): otherwise 400, and said in the log.
// 4. Its mode the key's (an event of live mode for a live key, of test mode for a test key):
//    otherwise 200, not handled, and said in the log.
// 5. Its type one of the five (stripe.ts, EVENT_TYPES): otherwise 200, not handled.
// 6. Handled before (packages/db, eventHandled): 200, and nothing asked of Stripe.
// 7. Its object read again from Stripe, by its id alone, and the row written from what Stripe answers
//    now, the event's id in the same transaction: 200; Stripe or the database not answering, 500,
//    and nothing recorded, so that Stripe sends it again. An event is a pointer, never the truth: read
//    again, an event sent twice, two in the wrong order or one in another version's shape all end
//    in what Stripe says now. The answer is the same whether or not what it points at is an account's.
//    Whichever event's write first finds the row's subscription `past_due` or `unpaid` with no grace
//    begins the seven days (packages/db, graceAfter): Stripe keeps no order among its events.
// 8. After the answer (the route's `after`), what is slow and can wait, by what the write came to
//    (afterWrite, one rule for the five): the email when the write began the seven days, and the
//    page's "Made with Scena" back when the row as written makes the account Free; and the account's
//    domain following the plan (item 22): its 14 days begun on Free, their day cleared on Pro. Any of
//    them failing is logged, and the change stands; the nightly job puts the line back, and begins or
//    ends the 14 days, where this could not (nightly.ts, domains/domains.ts).

import { createHmac, timingSafeEqual } from "node:crypto";
import type { Noted, Subscription } from "@scena/db";
import { ACCOUNT_PATH } from "../account/answer.ts";
import { GRACE_MS, planOf, proEndedAt, type Plan } from "../account/plan.ts";
import { whatFailed } from "../drafts/save.ts";
import type { Mailer } from "../publishing/outside.ts";
import { paymentFailedEmail } from "./messages.ts";
import { noteSession, readSubscription, sessionRow, type BillingQueries } from "./pro.ts";
import { eventIn, type EventType } from "./stripe.ts";

/** How far a signature's timestamp may be from now, either way, in seconds: Stripe's libraries' five minutes. */
export const TOLERANCE_S = 300;
/** The most of a body read, in bytes: an event of the five, its object as Stripe made it, is a few kilobytes. */
export const BODY_MAX = 256 * 1024;
/** The most of a Stripe-Signature header looked at: a timestamp, and a few signatures while a secret is rolled. */
const HEADER_MAX = 4096;
const HEX64 = /^[0-9a-f]{64}$/;
const DIGITS = /^[0-9]{1,12}$/;

/**
 * Whether the Stripe-Signature `header` signs `body`, the bytes as received, with `secret`, at `now`
 * (ms), as Stripe's pages on webhooks say: comma-separated entries, `t` the Unix seconds and one or
 * more `v1`, others (v0, and any Stripe adds) left alone; signed is `t`, ".", and the body; each `v1`
 * the HMAC-SHA256 of it in hex. Every v1 is compared, in constant time, whichever matches; a header
 * with two timestamps is none. Read by splitting at "," and the first "=", no expression that could
 * take a long header two ways.
 */
export function signedBy(header: string | null, body: Uint8Array, secret: string, now: number): boolean {
  if (!header || header.length > HEADER_MAX) return false;
  let t: string | null = null;
  const v1: Buffer[] = [];
  for (const entry of header.split(",")) {
    const at = entry.indexOf("=");
    if (at < 0) continue;
    const key = entry.slice(0, at).trim(), value = entry.slice(at + 1).trim();
    if (key === "t") { if (t !== null || !DIGITS.test(value)) return false; t = value; }
    else if (key === "v1" && HEX64.test(value)) v1.push(Buffer.from(value, "hex"));
  }
  if (t === null || v1.length === 0 || Math.abs(now / 1000 - Number(t)) > TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${t}.`).update(body).digest();
  let matched = false;
  for (const v of v1) matched = timingSafeEqual(v, expected) || matched;
  return matched;
}

/** What Stripe's events need beyond what a payment's ways back do. */
export interface EventQueries extends BillingQueries {
  /** The endpoint's signing secret and whether the key is a live one (config.ts), or null where billing is not set up. */
  signing: { secret: string; live: boolean } | null;
  /** Whether Stripe's event was handled already (packages/db, eventHandled). */
  handled(event: string): Promise<boolean>;
  /** The account whose row holds the subscription (packages/db, accountOfSubscription). */
  holder(subscription: string): Promise<string | null>;
  /** Whether `userId` is an account that exists, not being deleted (packages/db, getUser). */
  exists(userId: string): Promise<boolean>;
  /** The account's own address, the one it signs in with, or null when it has none any more. */
  emailOf(userId: string): Promise<string | null>;
  /** The account's page's address while the page is published, or null. */
  liveAt(userId: string): Promise<string | null>;
  mail: Mailer;
  /** The account's page given its badge back, the account being Free (publishing/decide.ts, followPlanFor), where publishing is set up; nothing for a page that has it. */
  lineBack(userId: string): Promise<void>;
  /** What follows the plan for the account's domain (domains/domains.ts, domainFollows): on Free its 14 days begun from `ended`, when Pro ended (account/plan.ts, proEndedAt), once, with their email; on Pro their day cleared. */
  domainFollows(userId: string, plan: Plan, ended: number): Promise<void>;
  /** Whether the account's page has a domain connected (item 22): the failed payment's email then says it keeps working for its 14 days. */
  hasDomain(userId: string): Promise<boolean>;
}

/** The answer's status, and what is done after it has gone. */
export interface Answered { status: number; after?: () => Promise<void> }

type After = (() => Promise<void>) | undefined;
type Handler = (q: EventQueries, stripe: NonNullable<EventQueries["stripe"]>, event: { id: string; object: string }) => Promise<After>;
/** A handler's write: whose row, the row as it is after, what the write came to, and when. */
interface Written { userId: string; row: Subscription; noted: Noted; now: number }

/**
 * The row whose subscription is `subscription` read again from Stripe and written (pro.ts,
 * readSubscription), with the seven days asked to begin now: graceAfter gives them only to a
 * subscription `past_due` or `unpaid` whose row has none, so that the first event to find the failure
 * begins them, whichever it is. Null when no row has it.
 */
async function rowAgain(q: EventQueries, stripe: NonNullable<EventQueries["stripe"]>, subscription: string, event: string): Promise<Written | null> {
  const userId = await q.holder(subscription);
  const row = userId ? await q.plan(userId) : null;
  if (!userId || row?.subscription !== subscription) return null;
  const now = q.now();
  return { userId, now, ...(await readSubscription(q, stripe, userId, row, { event, grace: new Date(now + GRACE_MS), now })) };
}

/**
 * What is done after the answer, by what a handler's write came to, the one rule for the five: the
 * write began the seven days (`plan.payment-failed`), the email, once; the row as written makes the
 * account Free (an end, the tries run out after the seven days, a first payment not confirmed), the
 * page's "Made with Scena" back, which does nothing for a page that has it. And for the account's
 * domain (item 22), whatever the plan the row makes: on Free its 14 days begun by the first write to
 * find it so, from when Pro ended (the seven days' end when they ran out, otherwise this write's
 * moment: account/plan.ts, proEndedAt), with their email, and on Pro their day cleared, each nothing
 * for an account with no domain. Nothing when the write was another's (`seen`) or kept out (`kept`).
 */
function afterWrite(q: EventQueries, done: Written | null): After {
  if (!done || done.noted.seen || done.noted.kept) return undefined;
  const { userId, row, now } = done, until = row.graceUntil, plan = planOf(row, now);
  const domain = () => q.domainFollows(userId, plan, proEndedAt(row, now)).catch((e: unknown) => { console.error(`billing: the domain did not follow the plan: ${whatFailed(e)}`); });
  if (done.noted.recorded === "plan.payment-failed" && until) return async () => { await emailOwner(q, userId, now, until); await domain(); };
  if (plan === "free") return async () => { await q.lineBack(userId).catch((e: unknown) => { console.error(`billing: the page was not given its badge back: ${whatFailed(e)}`); }); await domain(); };
  return domain;
}

/** A subscription's, or an invoice's subscription's, event: the row's read again and written, and what follows it. */
const subscriptionNow: Handler = async (q, stripe, e) => afterWrite(q, await rowAgain(q, stripe, e.object, e.id));
const invoiceNow: Handler = async (q, stripe, e) => {
  const invoice = await stripe.api.invoice(e.object);
  return invoice.subscription ? afterWrite(q, await rowAgain(q, stripe, invoice.subscription, e.id)) : undefined;
};

/** The five, each a rule (docs/adr/0022-webhooks.md, Decision 4). */
const HANDLERS: Record<EventType, Handler> = {
  // A payment page completed: the account is its reference, which must be an account that exists,
  // and the page is held to the way back's own rule (pro.ts, sessionRow): what makes a person who
  // paid and closed the tab Pro, and gives the deletion a customer to delete. Its subscription is
  // paid for or waits for its first payment, never in a grace (graceAfter).
  "checkout.session.completed": async (q, stripe, e) => {
    const s = await stripe.api.session(e.object);
    if (!s.reference || !(await q.exists(s.reference))) return undefined;
    const row = sessionRow(s, stripe.prices);
    if (!row) return undefined;
    const now = q.now();
    return afterWrite(q, { userId: s.reference, row: { ...row, graceUntil: null }, noted: await noteSession(q, s.reference, row, { event: e.id, now }), now });
  },
  "customer.subscription.updated": subscriptionNow,
  "customer.subscription.deleted": subscriptionNow,
  // A payment failed, or went through: the invoice's subscription, if it is the row's, read again.
  // Its status is the rule: a renewal's failure leaves it past_due (the seven days, if no event began
  // them), a first payment's leaves it incomplete (nothing), a payment leaves it active (they end).
  "invoice.payment_failed": invoiceNow,
  "invoice.paid": invoiceNow,
};

/** The email when a renewal's payment first fails (sheet AE), to the account's own address, as the take-downs' go (publishing/takedown.ts): best effort, logged without the address, the grace standing. */
async function emailOwner(q: EventQueries, userId: string, failed: number, until: Date): Promise<void> {
  try {
    const to = await q.emailOf(userId);
    if (to === null) { console.error("billing: the account has no address any more, so nobody was emailed of its failed payment"); return; }
    if (!q.site) throw new Error("this server has no address of its own to send the account to");
    await q.mail.send({ to, ...paymentFailedEmail({ failed: new Date(failed), until, account: `${q.site}${ACCOUNT_PATH}`, page: await q.liveAt(userId), domain: await q.hasDomain(userId), now: q.now() }) });
  } catch (e) {
    console.error(`billing: the account was not emailed of its failed payment: ${whatFailed(e)}`);
  }
}

/** A request to the events' route: its Stripe-Signature header and its body as received. */
export async function received(q: EventQueries, signature: string | null, body: Uint8Array): Promise<Answered> {
  const stripe = q.stripe, signing = q.signing;
  if (!stripe || !signing) { console.error("billing: an event came, and billing is not set up on this server"); return { status: 503 }; }
  if (!signedBy(signature, body, signing.secret, q.now())) { console.error("billing: a request to the events' route was refused: its signature does not hold"); return { status: 400 }; }
  const event = eventIn(Buffer.from(body).toString("utf8"));
  if (!event) { console.error("billing: Stripe's event could not be read"); return { status: 400 }; }
  if (event.live !== signing.live) { console.error(`billing: an event of ${event.live ? "live" : "test"} mode was not handled, the key being of ${signing.live ? "live" : "test"} mode`); return { status: 200 }; }
  if (!event.type) return { status: 200 };
  if (!event.object) { console.error(`billing: Stripe's event (${event.type}) could not be read: it names no object of its kind`); return { status: 400 }; }
  try {
    if (await q.handled(event.id)) return { status: 200 };
    const after = await HANDLERS[event.type](q, stripe, { id: event.id, object: event.object });
    return after ? { status: 200, after } : { status: 200 };
  } catch (e) {
    console.error(`billing: Stripe's event (${event.type}) was not handled, and Stripe will send it again: ${whatFailed(e)}`);
    return { status: 500 };
  }
}
