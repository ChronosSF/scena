// Stripe's events (billing/webhook.ts; docs/adr/0022-webhooks.md), tested without a database and
// without the network, as billing/pro.ts is (test/billing.test.ts): the signature to the letter of
// Stripe's pages on webhooks; the route's answers in their order; each of the five handlers, and each
// way it refuses; an event sent twice, two in the wrong order; the seven days after a failed renewal
// on a clock the test moves, with the email to the letter of sheet AE and the line due back; the
// thank-you once whichever write came first; Pro's part of the nightly job; what a page is published
// with on Free and on Pro. The row is kept in memory by packages/db's own rules (planChange,
// graceAfter, payingAt), Stripe by a stand-in of the app's client. And, at the end, the stand-in for
// Stripe (tools/outside.ts) sending its events, signed, to a server of this test's own: the bytes as
// they come, which a parsed copy would not sign. On Postgres, the row's rules are
// packages/db/test/billing.test.ts's; in Chrome, tools/webhook-checks.ts.
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { graceAfter, payingAt, type Noted, type Subscription } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { planChange } from "../../../packages/db/src/billing.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { GRACE_MS, offersPro, planOf, planShown } from "../account/plan.ts";
import { readBillingConfig } from "../billing/config.ts";
import { BADGE, paymentFailedEmail, PLAN, WEBHOOK_PATH } from "../billing/messages.ts";
import { plansNightly, type PlansQueries } from "../billing/nightly.ts";
import { returnFrom, startPayment } from "../billing/pro.ts";
import { eventIn, STRIPE_VERSION, StripeError, stripeOf, type Invoice, type Session, type Stripe, type StripeSubscription } from "../billing/stripe.ts";
import { BODY_MAX, received, signedBy, TOLERANCE_S, type EventQueries } from "../billing/webhook.ts";
import type { Email } from "../publishing/outside.ts";
import { asPublished } from "../publishing/rules.ts";
import { clone, OTHER, USER } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
const logged = (spy: ReturnType<typeof quiet>) => spy.mock.calls.map((c) => String(c[0]));

const SECRET = "whsec_madeUp01", YEAR = "price_Year1", MONTH = "price_Month1", SITE = "https://app.scena.example";
const DAY = 86_400_000;
/** The day the tests' renewal fails, 12 December 2026 at 10:00 UTC, as sheet AE writes it. */
const T0 = Date.UTC(2026, 11, 12, 10);

/** Stripe-Signature for `body` at `t` (seconds), as Stripe makes it: t, and v1 the HMAC-SHA256 of "t.body" in hex. */
const sign = (body: string | Uint8Array, t: number, secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex")}`;

const SUB = (over: Partial<StripeSubscription> = {}): StripeSubscription => ({ id: "sub_Pia1", customer: "cus_Pia1", status: "active", paidUntil: new Date(T0 + 30 * DAY), cancelling: false, price: YEAR, ...over });
const SESSION = (over: Partial<Session> = {}): Session => ({ id: "cs_test_a1", mode: "subscription", status: "complete", paid: "paid", reference: USER, customer: "cus_Pia1", subscription: SUB(), ...over });
const INVOICE = (over: Partial<Invoice> = {}): Invoice => ({ id: "in_Pia1", customer: "cus_Pia1", subscription: "sub_Pia1", ...over });

/**
 * A world of one account, Pia's: its row kept as packages/db keeps it (noteSubscription's rules, by
 * the functions it is made of), Stripe's objects as Stripe says them now, a clock the test moves, and
 * what was emailed, put back and asked of Stripe.
 */
function world(start = T0) {
  let now = start, events = 0;
  const rows = new Map<string, Subscription & { thanked: boolean }>();
  const handled = new Set<string>(), audit: string[] = [], mail: Email[] = [], lines: string[] = [], asked: string[] = [], follows: string[] = [];
  // whether the account's page has a domain connected (item 22)
  let domain = false;
  const stripe = { sessions: new Map<string, Session>(), subs: new Map<string, StripeSubscription>(), invoices: new Map<string, Invoice>(), down: false };
  const found = <T>(map: Map<string, T>, id: string, what: string): T => {
    asked.push(`${what} ${id}`);
    if (stripe.down) throw new Error("Stripe did not answer (TimeoutError)");
    const o = map.get(id);
    if (!o) throw new StripeError(404, "resource_missing", "invalid_request_error");
    return structuredClone(o);
  };
  const api: Stripe = {
    price: async () => { throw new Error("a price was asked for, which nothing here does"); },
    checkout: async () => { throw new Error("a payment page was made, which nothing here does"); },
    portal: async () => { throw new Error("a billing page was opened, which nothing here does"); },
    deleteCustomer: async () => { throw new Error("a customer was deleted, which nothing here does"); },
    session: async (id) => found(stripe.sessions, id, "session"),
    subscription: async (id) => found(stripe.subs, id, "subscription"),
    invoice: async (id) => found(stripe.invoices, id, "invoice"),
  };
  const shown = (r: Subscription & { thanked?: boolean }): Subscription => { const { thanked: _, ...s } = r; return s; };
  let live: string | null = "pia";
  const q: EventQueries = {
    who: async () => ({ ok: true, account: { id: USER, email: "pia@example.com" } }),
    plan: async (id) => { const r = rows.get(id); return r ? shown(r) : null; },
    // packages/db's noteSubscription, by the rules it is made of: the event first, then the row kept or written, and its record
    note: async (id, sub, how = {}): Promise<Noted> => {
      if (how.event) { if (handled.has(how.event)) return { recorded: null, kept: false, seen: true }; handled.add(how.event); }
      const before = rows.get(id) ?? null, same = before?.subscription === sub.subscription;
      if (before && !same && payingAt(before, how.now ?? now)) return { recorded: null, kept: true, seen: false };
      const graceUntil = graceAfter(before, sub, how.grace);
      const change = planChange(before && shown(before), { ...sub, graceUntil });
      rows.set(id, { ...sub, graceUntil, thanked: same ? before!.thanked : false });
      if (change) audit.push(change.action);
      return { recorded: change?.action ?? null, kept: false, seen: false };
    },
    thank: async (id, subscription) => { const r = rows.get(id); if (!r || r.subscription !== subscription || r.thanked) return false; r.thanked = true; return true; },
    stripe: { api, prices: { year: YEAR, month: MONTH } },
    site: SITE,
    now: () => now,
    signing: { secret: SECRET, live: false },
    handled: async (id) => handled.has(id),
    holder: async (sub) => [...rows].find(([, r]) => r.subscription === sub)?.[0] ?? null,
    exists: async (id) => id === USER || id === OTHER,
    emailOf: async (id) => (id === USER ? "pia@example.com" : null),
    liveAt: async () => live,
    mail: { send: async (e) => { mail.push(e); } },
    lineBack: async (id) => { lines.push(id); },
    // what follows for the domain: the plan, and on Free when Pro ended
    domainFollows: async (id, plan, ended) => { follows.push(plan === "free" ? `${id} free ${new Date(ended).toISOString()}` : `${id} pro`); },
    hasDomain: async () => domain,
  };
  /** An event of `type` pointing at `object`, as Stripe writes one (two spaces, its own order of keys); `over` its other fields. */
  const event = (type: string, object: string, over: Record<string, unknown> = {}) => JSON.stringify({
    id: `evt_T${++events}`, object: "event", api_version: STRIPE_VERSION, created: Math.floor(now / 1000), data: { object: { id: object, object: "whatever the version shapes" } },
    livemode: false, pending_webhooks: 1, request: { id: null, idempotency_key: null }, type, ...over,
  }, null, 2);
  /** The event as the route hands it on, signed now (or as `header` says), and what is done after the answer, done. */
  const deliver = async (body: string, header = sign(body, Math.floor(now / 1000))) => {
    const a = await received(q, header, Buffer.from(body));
    await a.after?.();
    return a.status;
  };
  return {
    q, stripe, rows, handled, audit, mail, lines, asked, follows, event, deliver, withDomain: () => { domain = true; },
    at: (t: number) => { now = t; }, get now() { return now; }, row: () => rows.get(USER) ?? null, plan: () => planOf(rows.get(USER) ?? null, now),
    offline: () => { live = null; },
  };
}

describe("the signature (billing/webhook.ts, signedBy), as Stripe's pages say it", () => {
  const body = Buffer.from('{\n  "id": "evt_T1",\n  "object": "event"\n}'), NOW = T0, t = Math.floor(NOW / 1000);
  test("t, a full stop and the body exactly as received, under the signing secret, HMAC-SHA256 in hex as v1: holds", () => {
    const v1 = createHmac("sha256", SECRET).update(`${t}.${body.toString("utf8")}`).digest("hex");
    expect(v1).toMatch(/^[0-9a-f]{64}$/);
    expect(signedBy(`t=${t},v1=${v1}`, body, SECRET, NOW)).toBe(true);
    // the entries in any order and spacing, others (v0, and any Stripe adds) left alone
    expect(signedBy(` v0=${"ab".repeat(32)} , v1=${v1},t=${t},scheme=x`, body, SECRET, NOW)).toBe(true);
  });
  test("several v1 while a secret is rolled: any one that matches; none that does, or none at all, and nothing holds", () => {
    const right = sign(body, t).split(",v1=")[1]!, old = sign(body, t, "whsec_oldOne01").split(",v1=")[1]!;
    expect(signedBy(`t=${t},v1=${old},v1=${right}`, body, SECRET, NOW)).toBe(true);
    expect(signedBy(`t=${t},v1=${right},v1=${old}`, body, SECRET, NOW)).toBe(true);
    expect(signedBy(`t=${t},v1=${old}`, body, SECRET, NOW)).toBe(false);
    expect(signedBy(`t=${t},v0=${right}`, body, SECRET, NOW)).toBe(false);
    expect(signedBy(`t=${t}`, body, SECRET, NOW)).toBe(false);
  });
  test("the timestamp within five minutes of now, either way: too old, too new, missing, twice or not a number, and nothing holds", () => {
    expect(TOLERANCE_S).toBe(300);
    expect(signedBy(sign(body, t - 300), body, SECRET, NOW)).toBe(true);
    expect(signedBy(sign(body, t - 301), body, SECRET, NOW)).toBe(false);
    expect(signedBy(sign(body, t + 300), body, SECRET, NOW)).toBe(true);
    expect(signedBy(sign(body, t + 301), body, SECRET, NOW)).toBe(false);
    const v1 = sign(body, t).split(",v1=")[1]!;
    for (const header of [`v1=${v1}`, `t=${t},t=${t},v1=${v1}`, `t=${t}x,v1=${v1}`, `t=-${t},v1=${v1}`]) expect(signedBy(header, body, SECRET, NOW), header).toBe(false);
  });
  test("a body changed by one byte, re-serialised, or signed under another secret; no header, an empty one, or one too long: nothing holds", () => {
    const header = sign(body, t);
    const changed = Buffer.from(body); changed[changed.length - 2] = 0x21;
    expect(signedBy(header, changed, SECRET, NOW)).toBe(false);
    expect(signedBy(header, Buffer.from(JSON.stringify(JSON.parse(body.toString("utf8")))), SECRET, NOW)).toBe(false);
    expect(signedBy(header, body, "whsec_madeUp02", NOW)).toBe(false);
    for (const h of [null, "", `${header},${"x=1,".repeat(2000)}`]) expect(signedBy(h, body, SECRET, NOW)).toBe(false);
    // v1 in capitals, or shorter, is not one
    expect(signedBy(header.toUpperCase().replace("T=", "t=").replace("V1=", "v1="), body, SECRET, NOW)).toBe(false);
  });
});

describe("Stripe's event, read as a pointer (billing/stripe.ts, eventIn)", () => {
  test("its id, its mode, one of the five types (the app's own string for it) and its object's id, held to that object's kind; anything else of the body unread", () => {
    const w = world();
    expect(eventIn(w.event("invoice.payment_failed", "in_Pia1"))).toEqual({ id: "evt_T1", live: false, type: "invoice.payment_failed", object: "in_Pia1" });
    expect(eventIn(w.event("customer.subscription.updated", "sub_Pia1", { livemode: true }))).toMatchObject({ live: true, object: "sub_Pia1" });
    expect(eventIn(w.event("customer.created", "cus_Pia1"))).toMatchObject({ type: null, object: null });
    // an object of another kind than the type points at
    expect(eventIn(w.event("checkout.session.completed", "sub_Pia1"))).toMatchObject({ type: "checkout.session.completed", object: null });
    expect(eventIn(w.event("invoice.paid", "in_Pia1/../x"))).toMatchObject({ object: null });
    for (const odd of ["", "[]", "{}", '{"object":"event","id":"evt_1","type":1,"livemode":false}', '{"object":"event","id":"evt_1","type":"invoice.paid"}', '{"object":"evnt","id":"evt_1","type":"invoice.paid","livemode":false}', '{"object":"event","id":"ev_1","type":"invoice.paid","livemode":false}'])
      expect(eventIn(odd), odd).toBeNull();
  });
});

describe("the route's answers, in their order (billing/webhook.ts, received)", () => {
  test("not set up: 503; a signature that does not hold: 400, nothing read or asked; a body that is not an event, or names no object of its kind: 400; the other mode: 200, not handled; another type: 200, not handled; each said in the log but the last, with nothing of the request", async () => {
    const log = quiet();
    const w = world();
    expect(await received({ ...w.q, signing: null }, null, Buffer.from(""))).toEqual({ status: 503 });
    expect(await received({ ...w.q, stripe: null }, null, Buffer.from(""))).toEqual({ status: 503 });
    const body = w.event("invoice.payment_failed", "in_Pia1");
    expect(await w.deliver(body, sign(body, Math.floor(w.now / 1000), "whsec_madeUp02"))).toBe(400);
    expect(await w.deliver(body, sign(body, Math.floor(w.now / 1000) - 600))).toBe(400);
    expect(await w.deliver("not an event")).toBe(400);
    expect(await w.deliver(w.event("invoice.paid", "sub_Pia1"))).toBe(400);
    expect(await w.deliver(w.event("invoice.payment_failed", "in_Pia1", { livemode: true }))).toBe(200);
    expect(await w.deliver(w.event("customer.created", "cus_Pia1"))).toBe(200);
    expect([w.asked, w.handled.size, w.rows.size]).toEqual([[], 0, 0]);
    expect(logged(log)).toEqual([
      "billing: an event came, and billing is not set up on this server", "billing: an event came, and billing is not set up on this server",
      "billing: a request to the events' route was refused: its signature does not hold", "billing: a request to the events' route was refused: its signature does not hold",
      "billing: Stripe's event could not be read", "billing: Stripe's event (invoice.paid) could not be read: it names no object of its kind",
      "billing: an event of live mode was not handled, the key being of test mode",
    ]);
    expect(logged(log).join(" ")).not.toContain(SECRET);
  });

  test("handled before: 200, and nothing asked of Stripe; Stripe or the database not answering: 500, nothing recorded, and handled when it comes again", async () => {
    const log = quiet();
    const w = world();
    w.rows.set(USER, { ...SUB(), subscription: "sub_Pia1", plan: "pro", every: "year", graceUntil: null, thanked: true } as Subscription & { thanked: boolean });
    w.stripe.subs.set("sub_Pia1", SUB({ cancelling: true }));
    const body = w.event("customer.subscription.updated", "sub_Pia1");
    w.stripe.down = true;
    expect(await w.deliver(body)).toBe(500);
    expect([w.handled.size, w.row()?.cancelling]).toEqual([0, false]);
    w.stripe.down = false;
    const broken = { ...w.q, note: async () => { throw new Error("connection refused"); } };
    expect((await received(broken, sign(body, Math.floor(w.now / 1000)), Buffer.from(body))).status).toBe(500);
    expect(await w.deliver(body)).toBe(200);
    expect([w.handled.has("evt_T1"), w.row()?.cancelling, w.audit]).toEqual([true, true, ["plan.cancel"]]);
    w.asked.length = 0;
    expect(await w.deliver(body)).toBe(200);
    expect(w.asked).toEqual([]);
    expect(logged(log)).toEqual([
      "billing: Stripe's event (customer.subscription.updated) was not handled, and Stripe will send it again: Stripe did not answer (TimeoutError)",
      "billing: Stripe's event (customer.subscription.updated) was not handled, and Stripe will send it again: connection refused",
    ]);
  });

  test("the answer is the same whether or not what an event points at is an account's: 200, nothing written", async () => {
    const w = world();
    w.stripe.subs.set("sub_Nobody", SUB({ id: "sub_Nobody", customer: "cus_Nobody" }));
    w.stripe.sessions.set("cs_test_nobody", SESSION({ id: "cs_test_nobody", reference: "8d0c3f5e-0000-4000-8000-000000000000" }));
    w.stripe.invoices.set("in_Nobody", INVOICE({ id: "in_Nobody", subscription: "sub_Nobody" }));
    for (const [type, object] of [["customer.subscription.updated", "sub_Nobody"], ["customer.subscription.deleted", "sub_Nobody"], ["checkout.session.completed", "cs_test_nobody"], ["invoice.paid", "in_Nobody"], ["invoice.payment_failed", "in_Nobody"]] as const)
      expect(await w.deliver(w.event(type, object)), type).toBe(200);
    expect([w.rows.size, w.audit, w.mail, w.lines]).toEqual([0, [], [], []]);
  });
});

describe("the five handlers (billing/webhook.ts), each a rule", () => {
  test("checkout.session.completed: the account is the page's reference, and one that exists; the way back's own rule (paid, its subscription paid for now and its customer's, at a price this server sells Pro at); not yet paid, written waiting for its payment; anything else, nothing", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    expect(await w.deliver(w.event("checkout.session.completed", "cs_test_a1"))).toBe(200);
    expect([w.plan(), w.row()?.subscription, w.audit, w.asked]).toEqual(["pro", "sub_Pia1", ["plan.start"], ["session cs_test_a1"]]);
    // someone that is no account, no reference, another mode, open, not a subscription's, another customer's, ended, at another price: nothing
    const log = quiet();
    const refused: Partial<Session>[] = [{ reference: "8d0c3f5e-0000-4000-8000-000000000000" }, { reference: null }, { reference: "not-a-uuid" }, { mode: "payment" }, { status: "open" }, { status: "expired" },
      { customer: "cus_Other" }, { subscription: null }, { subscription: SUB({ status: "canceled" }) }, { paid: "unpaid", subscription: SUB({ status: "active" }) }, { subscription: SUB({ price: "price_Other" }) }];
    for (const over of refused) {
      const o = world();
      o.stripe.sessions.set("cs_test_a1", SESSION(over));
      expect(await o.deliver(o.event("checkout.session.completed", "cs_test_a1")), JSON.stringify(over)).toBe(over.subscription?.price === "price_Other" ? 500 : 200);
      expect(o.rows.size, JSON.stringify(over)).toBe(0);
    }
    expect(logged(log)).toEqual(["billing: Stripe's event (checkout.session.completed) was not handled, and Stripe will send it again: the payment was for a price this server does not sell Pro at"]);
    // paid, its payment not yet confirmed: written, Free, never a second payment beside it
    const later = world();
    later.stripe.sessions.set("cs_test_a1", SESSION({ paid: "unpaid", subscription: SUB({ status: "incomplete" }) }));
    expect(await later.deliver(later.event("checkout.session.completed", "cs_test_a1"))).toBe(200);
    expect([later.row()?.status, later.plan(), planShown(later.row(), later.now).kind, offersPro(later.row(), later.now), later.audit]).toEqual(["incomplete", "free", "confirming", false, []]);
  });

  test("checkout.session.completed for a second subscription beside the account's, which is paid for: never written over it; said in the log by the account alone; once the account's has ended, it goes over it", async () => {
    const log = quiet();
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    w.stripe.sessions.set("cs_test_b1", SESSION({ id: "cs_test_b1", subscription: SUB({ id: "sub_PiaB" }) }));
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    expect(await w.deliver(w.event("checkout.session.completed", "cs_test_b1"))).toBe(200);
    expect([w.row()?.subscription, w.audit]).toEqual(["sub_Pia1", ["plan.start"]]);
    expect(logged(log)).toEqual([`billing: account ${USER} paid for a second subscription beside its own, which is paid for; it was not written over it, and is to be ended and refunded by hand`]);
    expect(logged(log).join(" ")).not.toMatch(/sub_|cus_|pia@/);
    // the first ended at Stripe: the second, sent again, goes over it
    w.stripe.subs.set("sub_Pia1", SUB({ status: "canceled" }));
    await w.deliver(w.event("customer.subscription.deleted", "sub_Pia1"));
    await w.deliver(w.event("checkout.session.completed", "cs_test_b1"));
    expect([w.row()?.subscription, w.plan(), w.audit]).toEqual(["sub_PiaB", "pro", ["plan.start", "plan.end", "plan.start"]]);
  });

  test("customer.subscription.updated and .deleted: the row whose subscription it is, read again and written: a cancellation, its taking back, a renewal's new end; ended, the line due back after the answer; one that is not the row's, nothing", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.stripe.subs.set("sub_Pia1", SUB({ cancelling: true }));
    await w.deliver(w.event("customer.subscription.updated", "sub_Pia1"));
    w.stripe.subs.set("sub_Pia1", SUB({ paidUntil: new Date(T0 + 395 * DAY) }));
    await w.deliver(w.event("customer.subscription.updated", "sub_Pia1"));
    expect([w.row()?.cancelling, w.row()?.paidUntil, w.audit, w.lines]).toEqual([false, new Date(T0 + 395 * DAY), ["plan.start", "plan.cancel", "plan.resume"], []]);
    // an older subscription of the customer's, or another's: nothing, never over the row's
    w.stripe.subs.set("sub_Old", SUB({ id: "sub_Old", status: "canceled" }));
    await w.deliver(w.event("customer.subscription.deleted", "sub_Old"));
    expect([w.row()?.subscription, w.plan(), w.lines]).toEqual(["sub_Pia1", "pro", []]);
    // the row's ended: Free at once, recorded, and its page's line due back after the answer
    w.stripe.subs.set("sub_Pia1", SUB({ status: "canceled" }));
    expect(await w.deliver(w.event("customer.subscription.deleted", "sub_Pia1"))).toBe(200);
    expect([w.plan(), w.audit.at(-1), w.lines]).toEqual(["free", "plan.end", [USER]]);
  });

  test("invoice.payment_failed: the invoice's subscription, the row's, read again, its status the rule: past_due, the seven days begun, once, and the email after the answer; still active (a payment that went through since), another subscription's, or none: nothing", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.stripe.subs.set("sub_Pia1", SUB({ status: "past_due" }));
    w.stripe.invoices.set("in_Pia1", INVOICE());
    expect(await w.deliver(w.event("invoice.payment_failed", "in_Pia1"))).toBe(200);
    expect([w.row()?.graceUntil, w.audit, w.mail.length, w.asked.slice(-2)]).toEqual([new Date(T0 + GRACE_MS), ["plan.start", "plan.payment-failed"], 1, ["invoice in_Pia1", "subscription sub_Pia1"]]);
    for (const [over, status] of [[{}, "active"], [{ subscription: "sub_Other" }, "past_due"], [{ subscription: null }, "past_due"]] as const) {
      const o = world();
      o.stripe.sessions.set("cs_test_a1", SESSION());
      await o.deliver(o.event("checkout.session.completed", "cs_test_a1"));
      o.stripe.subs.set("sub_Pia1", SUB({ status }));
      o.stripe.subs.set("sub_Other", SUB({ id: "sub_Other", status }));
      o.stripe.invoices.set("in_Pia1", INVOICE(over));
      expect(await o.deliver(o.event("invoice.payment_failed", "in_Pia1")), JSON.stringify(over)).toBe(200);
      expect([o.row()?.status, o.row()?.graceUntil, o.mail, o.lines], JSON.stringify(over)).toEqual(["active", null, [], []]);
    }
  });

  test("a first payment not yet confirmed (incomplete) that fails, and a subscription paused: never given the seven days, no email, nothing recorded; Free, the line due back (nothing for a page that has it)", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION({ paid: "unpaid", subscription: SUB({ status: "incomplete" }) }));
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.stripe.invoices.set("in_Pia1", INVOICE());
    await w.deliver(w.event("invoice.payment_failed", "in_Pia1"));
    await w.deliver(w.event("customer.subscription.updated", "sub_Pia1"));
    expect([w.row()?.status, w.row()?.graceUntil, w.plan(), planShown(w.row(), w.now).kind, w.mail, w.audit]).toEqual(["incomplete", null, "free", "confirming", [], []]);
    const p = world();
    p.stripe.sessions.set("cs_test_a1", SESSION());
    await p.deliver(p.event("checkout.session.completed", "cs_test_a1"));
    p.stripe.subs.set("sub_Pia1", SUB({ status: "paused" }));
    await p.deliver(p.event("customer.subscription.updated", "sub_Pia1"));
    expect([p.row()?.graceUntil, p.plan(), planShown(p.row(), p.now).kind, p.mail, p.audit, p.lines]).toEqual([null, "free", "paused", [], ["plan.start"], [USER]]);
  });

  test("invoice.paid: the row's subscription read again; paid for, the seven days over, recorded; still past_due, the seven days as they were", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.stripe.subs.set("sub_Pia1", SUB({ status: "past_due" }));
    w.stripe.invoices.set("in_Pia1", INVOICE());
    await w.deliver(w.event("invoice.payment_failed", "in_Pia1"));
    expect(w.row()?.graceUntil).toEqual(new Date(T0 + GRACE_MS));
    w.at(T0 + DAY);
    await w.deliver(w.event("invoice.paid", "in_Pia1"));
    expect(w.row()?.graceUntil).toEqual(new Date(T0 + GRACE_MS));
    w.stripe.subs.set("sub_Pia1", SUB());
    await w.deliver(w.event("invoice.paid", "in_Pia1"));
    expect([w.row()?.graceUntil, w.row()?.status, w.audit, w.mail.length]).toEqual([null, "active", ["plan.start", "plan.payment-failed", "plan.recover"], 1]);
  });

  test("an event sent twice changes nothing the second time; two in the wrong order end in what Stripe says now", async () => {
    const w = world();
    w.stripe.sessions.set("cs_test_a1", SESSION());
    const paid = w.event("checkout.session.completed", "cs_test_a1");
    await w.deliver(paid);
    await w.deliver(paid);
    expect(w.audit).toEqual(["plan.start"]);
    // cancelled, then taken back: the two events come the other way round, each read now, taken back
    w.stripe.subs.set("sub_Pia1", SUB({ cancelling: true }));
    const cancelled = w.event("customer.subscription.updated", "sub_Pia1");
    w.stripe.subs.set("sub_Pia1", SUB());
    const resumed = w.event("customer.subscription.updated", "sub_Pia1");
    await w.deliver(resumed);
    await w.deliver(cancelled);
    expect([w.row()?.cancelling, w.audit]).toEqual([false, ["plan.start"]]);
    // a payment failed and was paid: the paid's event first, then the failure's, the subscription active now: no grace, no email
    w.stripe.subs.set("sub_Pia1", SUB());
    w.stripe.invoices.set("in_Pia1", INVOICE());
    await w.deliver(w.event("invoice.paid", "in_Pia1"));
    await w.deliver(w.event("invoice.payment_failed", "in_Pia1"));
    expect([w.row()?.graceUntil, w.mail]).toEqual([null, []]);
  });
});

describe("the seven days after a renewal fails, on a clock the test moves (issue 37)", () => {
  /** Pia on Pro yearly, published at scena.example/pia; her renewal fails on 12 December 2026 at 10:00 UTC. */
  async function failed() {
    const w = world(T0 - 365 * DAY);
    w.stripe.sessions.set("cs_test_a1", SESSION({ subscription: SUB({ paidUntil: new Date(T0) }) }));
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.at(T0);
    w.stripe.subs.set("sub_Pia1", SUB({ status: "past_due", paidUntil: new Date(T0 + 365 * DAY) }));
    w.stripe.invoices.set("in_Pia1", INVOICE());
    // as Stripe sends them: the subscription now past_due, and the invoice's failed payment
    await w.deliver(w.event("customer.subscription.updated", "sub_Pia1"));
    const failure = w.event("invoice.payment_failed", "in_Pia1");
    expect(await w.deliver(failure)).toBe(200);
    return { w, failure };
  }
  /** Pro's part of the nightly job over Pia's page, published without the line, with the world's row and Stripe. */
  const nightly = (w: ReturnType<typeof world>): PlansQueries => ({ ...w.q, lapses: async () => 0, forget: async () => 0, withoutBadge: async () => [{ id: "page-1", userId: USER }], lineBack: async (u) => { w.lines.push(u); return true; } });

  test("day 0: Pro, with the seven days, and one email, to the letter of sheet AE; sent twice, nothing more; a second failed attempt moves nothing", async () => {
    const { w, failure } = await failed();
    expect([w.plan(), w.row()?.graceUntil, w.audit]).toEqual(["pro", new Date(T0 + GRACE_MS), ["plan.start", "plan.payment-failed"]]);
    expect(planShown(w.row(), w.now)).toEqual({ kind: "grace", failed: new Date(T0), until: new Date(T0 + 7 * DAY) });
    expect(w.mail).toEqual([{ to: "pia@example.com", ...paymentFailedEmail({ failed: new Date(T0), until: new Date(T0 + 7 * DAY), account: `${SITE}/account`, page: "pia", domain: false, now: T0 }) }]);
    expect(w.mail[0]).toEqual({ to: "pia@example.com", subject: "Your payment for Scena Pro did not go through", text: [
      "Hello,", "Your payment for Scena Pro on 12 December did not go through.",
      "Pro stays on until 19 December. To keep it, update your card before then:\nhttps://app.scena.example/account",
      "If nothing is paid by then, your account goes back to Free: \"Made with Scena\" returns to the foot of your page, and your stats go back to the last 7 days. Your page stays online at scena.example/pia, and nothing in your studio changes.",
      "If you have a question, reply to this email.", "Scena",
    ].join("\n\n") });
    await w.deliver(failure);
    w.at(T0 + 3 * DAY);
    await w.deliver(w.event("invoice.payment_failed", "in_Pia1"));
    expect([w.mail.length, w.row()?.graceUntil, w.audit.length]).toEqual([1, new Date(T0 + 7 * DAY), 2]);
  });

  test("day 6: Pro; day 7 and a moment: Free, \"after the seven days\", no second payment offered, the line due back by the nightly job, which records the end once", async () => {
    const { w } = await failed();
    w.at(T0 + 6 * DAY);
    expect([w.plan(), planShown(w.row(), w.now).kind, offersPro(w.row(), w.now)]).toEqual(["pro", "grace", false]);
    expect(await plansNightly(nightly(w), () => true)).toEqual({ lapsed: 0, lines: 0, waiting: 0, forgotten: 0 });
    w.at(T0 + 7 * DAY + 1);
    expect([w.plan(), planShown(w.row(), w.now), offersPro(w.row(), w.now)]).toEqual(["free", { kind: "lapsed", failed: new Date(T0), ended: new Date(T0 + 7 * DAY) }, false]);
    expect(await plansNightly(nightly(w), () => true)).toEqual({ lapsed: 0, lines: 1, waiting: 0, forgotten: 0 });
    expect(w.lines).toEqual([USER]);
    // "Continue to payment" reads the subscription again, past_due still: the account page, nothing started
    expect(await startPayment(w.q, new FormData())).toBe("pro");
  });

  test("paid on day 3 instead: Pro, the seven days gone, recorded; the tries running out instead, to canceled: plain Free, \"See Pro\" again, the line back at the event; to unpaid after the seven days: Free, no second payment, the line due back at the event", async () => {
    const paid = await failed();
    paid.w.at(T0 + 3 * DAY);
    paid.w.stripe.subs.set("sub_Pia1", SUB({ paidUntil: new Date(T0 + 365 * DAY) }));
    await paid.w.deliver(paid.w.event("invoice.paid", "in_Pia1"));
    paid.w.at(T0 + 8 * DAY);
    expect([paid.w.plan(), paid.w.row()?.graceUntil, planShown(paid.w.row(), paid.w.now).kind, paid.w.audit.at(-1)]).toEqual(["pro", null, "pro", "plan.recover"]);

    const gaveUp = await failed();
    gaveUp.w.at(T0 + 14 * DAY);
    gaveUp.w.stripe.subs.set("sub_Pia1", SUB({ status: "canceled", paidUntil: new Date(T0 + 365 * DAY) }));
    await gaveUp.w.deliver(gaveUp.w.event("customer.subscription.deleted", "sub_Pia1"));
    expect([gaveUp.w.plan(), gaveUp.w.row()?.graceUntil, planShown(gaveUp.w.row(), gaveUp.w.now).kind, offersPro(gaveUp.w.row(), gaveUp.w.now), gaveUp.w.lines, gaveUp.w.audit.at(-1)]).toEqual(["free", null, "free", true, [USER], "plan.end"]);

    const unpaid = await failed();
    unpaid.w.at(T0 + 14 * DAY);
    unpaid.w.stripe.subs.set("sub_Pia1", SUB({ status: "unpaid", paidUntil: new Date(T0 + 365 * DAY) }));
    await unpaid.w.deliver(unpaid.w.event("customer.subscription.updated", "sub_Pia1"));
    expect([unpaid.w.plan(), planShown(unpaid.w.row(), unpaid.w.now).kind, offersPro(unpaid.w.row(), unpaid.w.now), unpaid.w.lines, unpaid.w.mail.length]).toEqual(["free", "lapsed", false, [USER], 1]);
  });

  test("the account's domain follows every write (item 22): on Pro, Pro; found Free after the seven days ran out, however late the event, Pro ended at their end, the day \"Your plan\" names; an end Stripe tells of, at its event", async () => {
    const unpaid = await failed();
    expect(unpaid.w.follows).toEqual([`${USER} pro`, `${USER} pro`, `${USER} pro`]);
    unpaid.w.at(T0 + 9 * DAY);
    unpaid.w.stripe.subs.set("sub_Pia1", SUB({ status: "unpaid", paidUntil: new Date(T0 + 365 * DAY) }));
    await unpaid.w.deliver(unpaid.w.event("customer.subscription.updated", "sub_Pia1"));
    expect([unpaid.w.follows.at(-1), planShown(unpaid.w.row(), unpaid.w.now)]).toEqual([`${USER} free ${new Date(T0 + 7 * DAY).toISOString()}`, { kind: "lapsed", failed: new Date(T0), ended: new Date(T0 + 7 * DAY) }]);
    const gaveUp = await failed();
    gaveUp.w.at(T0 + 9 * DAY);
    gaveUp.w.stripe.subs.set("sub_Pia1", SUB({ status: "canceled", paidUntil: new Date(T0 + 365 * DAY) }));
    await gaveUp.w.deliver(gaveUp.w.event("customer.subscription.deleted", "sub_Pia1"));
    expect(gaveUp.w.follows.at(-1)).toBe(`${USER} free ${new Date(T0 + 9 * DAY).toISOString()}`);
  });

  test("the seven days begin at whichever event first finds the renewal failed, Stripe keeping no order: the subscription's first or the invoice's first, Pro with the seven days after it, recorded once, one email in all; unpaid at first sight, the same", async () => {
    for (const first of ["customer.subscription.updated", "invoice.payment_failed"]) {
      const w = world(T0 - 365 * DAY);
      w.stripe.sessions.set("cs_test_a1", SESSION({ subscription: SUB({ paidUntil: new Date(T0) }) }));
      await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
      w.at(T0);
      w.stripe.subs.set("sub_Pia1", SUB({ status: "past_due", paidUntil: new Date(T0 + 365 * DAY) }));
      w.stripe.invoices.set("in_Pia1", INVOICE());
      const ofSub = w.event("customer.subscription.updated", "sub_Pia1"), ofInvoice = w.event("invoice.payment_failed", "in_Pia1");
      await w.deliver(first === "invoice.payment_failed" ? ofInvoice : ofSub);
      expect([w.plan(), w.row()?.graceUntil, planShown(w.row(), w.now).kind, w.audit, w.mail.length, w.lines], first).toEqual(["pro", new Date(T0 + GRACE_MS), "grace", ["plan.start", "plan.payment-failed"], 1, []]);
      w.at(T0 + 60_000);
      await w.deliver(first === "invoice.payment_failed" ? ofSub : ofInvoice);
      expect([w.row()?.graceUntil, w.audit, w.mail.length], first).toEqual([new Date(T0 + GRACE_MS), ["plan.start", "plan.payment-failed"], 1]);
    }
    // the past_due never heard of (both its events lost), and the tries run out: unpaid, first seen now
    const w = world(T0 - 365 * DAY);
    w.stripe.sessions.set("cs_test_a1", SESSION({ subscription: SUB({ paidUntil: new Date(T0) }) }));
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.at(T0 + 20 * DAY);
    w.stripe.subs.set("sub_Pia1", SUB({ status: "unpaid", paidUntil: new Date(T0 + 365 * DAY) }));
    await w.deliver(w.event("customer.subscription.updated", "sub_Pia1"));
    expect([w.plan(), w.row()?.graceUntil, w.audit, w.mail.length, w.lines]).toEqual(["pro", new Date(T0 + 20 * DAY + GRACE_MS), ["plan.start", "plan.payment-failed"], 1, []]);
  });

  test("the nightly job reads Stripe again before it gives a line back, for a row that reads Free and has not ended: renewed, the row moved on and no line; ended at Stripe, the line back; the seven days over and paid, Pro again, recorded, no line; Stripe not answering or billing not set up, the page waits, nothing changed; a row that has ended, or reads Pro, is not read again", async () => {
    const run = (w: ReturnType<typeof world>, over: Partial<PlansQueries> = {}) => plansNightly({ ...nightly(w), ...over }, () => true);
    /** Pia on Pro, her period over on 12 December and nothing heard of its renewal yet. */
    const late = async () => {
      const w = world(T0 - 365 * DAY);
      w.stripe.sessions.set("cs_test_a1", SESSION({ subscription: SUB({ paidUntil: new Date(T0) }) }));
      await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
      w.at(T0 + DAY);
      return w;
    };
    const renewed = await late();
    renewed.stripe.subs.set("sub_Pia1", SUB({ paidUntil: new Date(T0 + 365 * DAY) }));
    expect(renewed.plan()).toBe("free");
    expect(await run(renewed)).toEqual({ lapsed: 0, lines: 0, waiting: 0, forgotten: 0 });
    expect([renewed.plan(), renewed.row()?.paidUntil, renewed.lines, renewed.audit]).toEqual(["pro", new Date(T0 + 365 * DAY), [], ["plan.start"]]);
    const asked = renewed.asked.length;
    await run(renewed);
    expect(renewed.asked.length).toBe(asked);

    const gone = await late();
    gone.stripe.subs.set("sub_Pia1", SUB({ status: "canceled" }));
    expect(await run(gone)).toEqual({ lapsed: 0, lines: 1, waiting: 0, forgotten: 0 });
    expect([gone.plan(), gone.lines, gone.audit]).toEqual(["free", [USER], ["plan.start", "plan.end"]]);

    const { w: paid } = await failed();
    paid.at(T0 + 8 * DAY);
    paid.stripe.subs.set("sub_Pia1", SUB({ paidUntil: new Date(T0 + 365 * DAY) }));
    expect(await run(paid)).toEqual({ lapsed: 0, lines: 0, waiting: 0, forgotten: 0 });
    expect([paid.plan(), paid.row()?.graceUntil, paid.audit.at(-1), paid.lines]).toEqual(["pro", null, "plan.recover", []]);

    const log = quiet();
    const { w: down } = await failed();
    down.at(T0 + 8 * DAY);
    down.stripe.down = true;
    const before = down.row();
    expect(await run(down)).toEqual({ lapsed: 0, lines: 0, waiting: 1, forgotten: 0 });
    expect(await run(down, { stripe: null })).toEqual({ lapsed: 0, lines: 0, waiting: 1, forgotten: 0 });
    expect([down.row(), down.lines, down.audit]).toEqual([before, [], ["plan.start", "plan.payment-failed"]]);
    expect(logged(log)).toEqual([
      "nightly: a page's plan could not be read again from Stripe, so its line waits for the next run: Stripe did not answer (TimeoutError)",
      "nightly: a page's plan could not be read again from Stripe, so its line waits for the next run: billing is not set up on this server",
    ]);
    // ended in the row: not read again, the line back
    down.rows.set(USER, { ...down.rows.get(USER)!, status: "canceled", graceUntil: null });
    const n = down.asked.length;
    expect(await run(down)).toEqual({ lapsed: 0, lines: 1, waiting: 0, forgotten: 0 });
    expect([down.asked.length - n, down.lines]).toEqual([0, [USER]]);
  });

  test("the email for an account with no published page: the paragraph's last sentence \"Nothing in your studio changes.\"; its address gone, or the email service failing: logged without the address, the seven days standing", async () => {
    const w = world(T0 - 365 * DAY);
    w.offline();
    w.stripe.sessions.set("cs_test_a1", SESSION({ subscription: SUB({ paidUntil: new Date(T0) }) }));
    await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
    w.at(T0);
    w.stripe.subs.set("sub_Pia1", SUB({ status: "past_due" }));
    w.stripe.invoices.set("in_Pia1", INVOICE());
    await w.deliver(w.event("invoice.payment_failed", "in_Pia1"));
    expect(w.mail[0]?.text.split("\n\n")[3]).toBe("If nothing is paid by then, your account goes back to Free: \"Made with Scena\" returns to the foot of your page, and your stats go back to the last 7 days. Nothing in your studio changes.");
    const log = quiet();
    for (const over of [{ emailOf: async () => null }, { mail: { send: async () => { throw new Error("Resend answered 503"); } } }] as Partial<EventQueries>[]) {
      const o = world(T0);
      o.rows.set(USER, { ...SUB(), subscription: "sub_Pia1", plan: "pro", every: "year", graceUntil: null, thanked: true } as Subscription & { thanked: boolean });
      o.stripe.subs.set("sub_Pia1", SUB({ status: "past_due" }));
      o.stripe.invoices.set("in_Pia1", INVOICE());
      const body = o.event("invoice.payment_failed", "in_Pia1"), a = await received({ ...o.q, ...over }, sign(body, Math.floor(T0 / 1000)), Buffer.from(body));
      await a.after?.();
      expect([a.status, o.row()?.graceUntil]).toEqual([200, new Date(T0 + 7 * DAY)]);
    }
    expect(logged(log)).toEqual(["billing: the account has no address any more, so nobody was emailed of its failed payment", "billing: the account was not emailed of its failed payment: Resend answered 503"]);
    expect(logged(log).join(" ")).not.toContain("pia@");
  });
});

describe("\"You are on Pro. Thank you.\" once, whichever write came first", () => {
  test("Stripe's event first, then the way back: said; the way back first, then the event: said; a reload, either way: nothing", async () => {
    for (const eventFirst of [true, false]) {
      const w = world();
      w.stripe.sessions.set("cs_test_a1", SESSION());
      if (eventFirst) await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
      expect(await returnFrom(w.q, { id: USER }, "cs_test_a1"), String(eventFirst)).toBe("pro");
      if (!eventFirst) await w.deliver(w.event("checkout.session.completed", "cs_test_a1"));
      expect(await returnFrom(w.q, { id: USER }, "cs_test_a1"), String(eventFirst)).toBeNull();
      expect(w.audit, String(eventFirst)).toEqual(["plan.start"]);
    }
  });
});

describe("what a page is published with (publishing/rules.ts, asPublished), and the studio's row's words", () => {
  test("on Free, the badge whatever the page's choice says; on Pro, as the owner chose; the plan not given, Free's; the choice kept in the page either way", () => {
    const off = { ...clone(PIA_PAGE), hideBadge: true as const }, on = clone(PIA_PAGE);
    expect([asPublished(off, "pia", "free").badge, asPublished(off, "pia").badge, asPublished(on, "pia", "free").badge]).toEqual([true, true, true]);
    expect([asPublished(off, "pia", "pro").badge, asPublished(on, "pia", "pro").badge]).toEqual([false, true]);
    expect(asPublished(off, "pia", "free").hideBadge).toBe(true);
    // a browser's badge of the draft is never what decides
    expect(asPublished({ ...on, badge: false }, "pia", "free").badge).toBe(true);
    expect(BADGE).toEqual({ pro: "The line at the foot of your page.", free: "Always there on Free.", see: "See Pro", to: "/pro" });
    expect([PLAN.update, PLAN.failed("12 December", "19 December"), PLAN.lapsed("12 December", "19 December")]).toEqual(["Update your card",
      "Your payment on 12 December did not go through. Pro stays until 19 December; update your card before then.",
      "Your payment on 12 December did not go through, and Pro ended on 19 December. Update your card to get it back."]);
  });
});

describe("Pro's part of the nightly job (billing/nightly.ts)", () => {
  test("records the clock's ends and forgets old events; gives the line back to each page rendered without it whose account is not on Pro, within its share of the run; a render that fails waits for the next run", async () => {
    const pages = [{ id: "p1", userId: "u-pro" }, { id: "p2", userId: "u-free" }, { id: "p3", userId: "u-fails" }, { id: "p4", userId: "u-late" }];
    let clock = 0;
    const back: string[] = [];
    const row = (status: Subscription["status"]): Subscription => ({ customer: "cus_X1", subscription: "sub_X1", plan: "pro", every: "year", status, paidUntil: new Date(T0 + DAY), graceUntil: null, cancelling: false });
    const q: PlansQueries = {
      lapses: async () => 2, forget: async () => 5, withoutBadge: async () => pages, plan: async (u) => row(u === "u-pro" ? "active" : "canceled"),
      note: async () => { throw new Error("a row was written, which nothing here does"); }, stripe: null, now: () => T0,
      lineBack: async (u, p) => { clock++; back.push(p); return u !== "u-fails"; },
    };
    expect(await plansNightly(q, () => clock < 2)).toEqual({ lapsed: 2, lines: 1, waiting: 2, forgotten: 5 });
    expect(back).toEqual(["p2", "p3"]);
    // no publishing: the records and the forgetting all the same, no page asked about
    expect(await plansNightly({ ...q, lineBack: null, withoutBadge: async () => { throw new Error("asked"); } }, () => true)).toEqual({ lapsed: 2, lines: 0, waiting: 0, forgotten: 5 });
  });
});

describe("the stand-in for Stripe's events (tools/outside.ts), as the app receives them", () => {
  let stand: StandIns, app: Server, origin = "";
  const got: { header: string | undefined; body: Buffer; type: string | undefined }[] = [];
  beforeAll(async () => {
    app = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => { got.push({ header: req.headers["stripe-signature"] as string | undefined, body: Buffer.concat(chunks), type: req.headers["content-type"] }); res.writeHead(req.url === WEBHOOK_PATH ? 200 : 404).end(); });
    });
    await new Promise<void>((done) => app.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
    stand = await startOutside(memoryStore().store, origin);
  });
  afterAll(async () => { await stand?.close(); await new Promise((done) => app?.close(done)); });

  test("its signing secret made up at its start, in billing's configuration; each event posted to the app's route as Stripe writes it, signed over the bytes as sent, which a parsed copy would not be; a v0 beside v1, left alone", async () => {
    const c = readBillingConfig(stand.env);
    if (!c?.ok) throw new Error("the stand-in's billing is not one");
    expect(c.config.signing).toMatch(/^whsec_[0-9a-f]{32}$/);
    const stripe = stripeOf(c.config);
    const { id } = await stripe.checkout({ price: c.config.prices.year, reference: USER, customer: null, email: "pia@example.com", success: `${origin}/account?checkout={CHECKOUT_SESSION_ID}`, cancel: `${origin}/pro` }, "k-events");
    await stand.stripe.settle(id, "pay");
    expect(stand.stripe.events.map((e) => [e.type, e.answer])).toEqual([["checkout.session.completed", 200], ["invoice.paid", 200]]);
    const now = Date.now();
    for (const g of got) {
      expect(g.type).toBe("application/json; charset=utf-8");
      expect(signedBy(g.header ?? null, g.body, c.config.signing, now)).toBe(true);
      expect(g.header).toMatch(/^t=\d+,v1=[0-9a-f]{64},v0=[0-9a-f]{64}$/);
      // Stripe's own writing of it: a copy parsed and written again is not the bytes signed
      expect(signedBy(g.header ?? null, Buffer.from(JSON.stringify(JSON.parse(g.body.toString("utf8")))), c.config.signing, now)).toBe(false);
    }
    // sent at once, as Stripe sends them: in whichever order they arrive
    const read = got.map((g) => eventIn(g.body.toString("utf8")));
    const paid = read.find((e) => e?.type === "checkout.session.completed"), invoice = read.find((e) => e?.type === "invoice.paid");
    expect(paid).toMatchObject({ type: "checkout.session.completed", object: id, live: false });
    // its invoice read back by the app's client: its customer, and its subscription where version 2025-03-31 on puts it
    expect(await stripe.invoice(invoice!.object!)).toEqual({ id: invoice!.object, customer: (await stripe.session(id)).customer, subscription: (await stripe.session(id)).subscription!.id });
    // forged on a check's say-so: a wrong signature, an old one, the other mode
    const sub = (await stripe.session(id)).subscription!.id;
    for (const forged of [{ wrongSignature: true }, { age: 600 }, { live: true }]) await stand.stripe.send("customer.subscription.updated", sub, forged);
    const [wrong, old, other] = got.slice(-3);
    expect([signedBy(wrong!.header ?? null, wrong!.body, c.config.signing, Date.now()), signedBy(old!.header ?? null, old!.body, c.config.signing, Date.now()), eventIn(other!.body.toString("utf8"))?.live]).toEqual([false, false, true]);
    // a renewal that fails, tried again, paid at the billing page; and an event sent again, the same id and body
    await stand.stripe.renew(sub, false);
    await stand.stripe.retry(sub);
    expect((await stripe.subscription(sub)).status).toBe("past_due");
    const failed = stand.stripe.events.filter((e) => e.type === "invoice.payment_failed");
    expect(failed.length).toBe(2);
    expect(await stripe.invoice(failed[0]!.object)).toMatchObject({ subscription: sub });
    const again = await stand.stripe.resend(failed[0]!.id);
    expect([again.answer, eventIn(got.at(-1)!.body.toString("utf8"))?.id]).toEqual([200, failed[0]!.id]);
    expect(JSON.stringify(stand.seen)).not.toContain(c.config.signing);
    expect(BODY_MAX).toBeGreaterThan(Math.max(...got.map((g) => g.body.length)) * 10);
  });
});
