// What billing asks of Stripe, on the wire, from a Node function, by fetch, as publishing asks its
// services (publishing/outside.ts): no SDK. Stripe's API as its reference says it (docs.stripe.com/api,
// read on 12 December 2026): HTTPS to the API's address, the secret key as a bearer token, the API's
// version pinned (Stripe-Version), a POST's body form-encoded with nested parameters in brackets
// (line_items[0][price]) and an Idempotency-Key that makes a retry answer as the first did, and an
// error as a 4xx or 5xx with an error object. Seven requests:
//
// - GET /v1/prices/{id}: a price, held to the page's before a payment is started (pro.ts);
// - POST /v1/checkout/sessions: a payment page for a subscription (mode=subscription), one price,
//   tax worked out by Stripe Tax (automatic_tax[enabled]=true), the account's id as the reference;
// - GET /v1/checkout/sessions/{id}?expand[]=subscription: a payment page read back, its subscription
//   in it, on the way back from it and at Stripe's event of it (webhook.ts);
// - GET /v1/subscriptions/{id}: a subscription read again, on the way back from Stripe's billing
//   page and at Stripe's events of it;
// - GET /v1/invoices/{id}: an invoice read again at Stripe's events of it, for its subscription
//   (item 21, docs/adr/0022-webhooks.md);
// - POST /v1/billing_portal/sessions: Stripe's page for the card, the invoices and cancelling;
// - DELETE /v1/customers/{id}: a deleted account's customer, which cancels its subscriptions at once.
//
// Every answer is held to its shape before anything of it is used, and anything else is a failure:
// an id to its prefix and letters, a status to Stripe's words, and an address a browser is sent to
// to the hosts of Stripe's own pages (hostedPage). An error says that Stripe failed and how (its
// status, and the error's type and code when they are words), never the key, the address asked or
// anything sent: the key is in one header of each request, and in no address, log, error or answer.
// The checks send these to a local stand-in that answers as the reference says (tools/outside.ts).
// docs/adr/0021-pro.md

import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from "@scena/db";
import { asked, WAIT_MS } from "../publishing/outside.ts";
import { PRICE, type BillingConfig } from "./config.ts";
import type { Every } from "./messages.ts";

/** The version of Stripe's API these requests and the shapes below are written to (its reference's current one on 12 December 2026). */
export const STRIPE_VERSION = "2026-11-18.endive";

/** Ids of Stripe's objects, each its prefix and then letters and digits alone: one way to match, so linear. Held before an id is used, put into a path or kept. */
export const IDS = {
  session: /^cs_(?:test|live)_[A-Za-z0-9]{1,255}$/,
  customer: /^cus_[A-Za-z0-9]{1,255}$/,
  subscription: /^sub_[A-Za-z0-9]{1,255}$/,
  price: PRICE,
  portal: /^bps_[A-Za-z0-9]{1,255}$/,
  invoice: /^in_[A-Za-z0-9]{1,255}$/,
  event: /^evt_[A-Za-z0-9]{1,255}$/,
} as const;
const isId = (kind: keyof typeof IDS, v: unknown): v is string => typeof v === "string" && IDS[kind].test(v);

/** A price, as a payment is checked against (pro.ts, priceHolds). */
export interface Price { id: string; active: boolean; currency: string; amount: number; every: string; count: number; tax: string; recurring: boolean }

/** A subscription, as the row keeps it (packages/db, billing.ts): the price it is for stands for the plan and how often. */
export interface StripeSubscription { id: string; customer: string; status: SubscriptionStatus; paidUntil: Date; cancelling: boolean; price: string }

/** A payment page read back: whose (the reference), what it was for, how far it went, and its subscription once there is one. */
export interface Session {
  id: string; mode: string; status: "open" | "complete" | "expired"; paid: "paid" | "unpaid" | "no_payment_required";
  reference: string | null; customer: string | null; subscription: StripeSubscription | null;
}

/**
 * An invoice, as Stripe's events of one are handled (webhook.ts): its customer and its subscription
 * (since version 2025-03-31 at parent.subscription_details.subscription), which is read again; what
 * the subscription's status says is the rule, not the invoice's.
 */
export interface Invoice { id: string; customer: string; subscription: string | null }

/** A payment page to make: the price, the account's id as the reference, its customer at Stripe when it has one (or its address), and the two ways back. */
export interface Checkout { price: string; reference: string; customer: string | null; email: string; success: string; cancel: string }

/** What billing asks of Stripe. */
export interface Stripe {
  price(id: string): Promise<Price>;
  /** The payment page's id and the address of Stripe's page for it, one of its hosts'. `key`: the Idempotency-Key, the same for a retry of the same press. */
  checkout(c: Checkout, key: string): Promise<{ id: string; url: string }>;
  session(id: string): Promise<Session>;
  subscription(id: string): Promise<StripeSubscription>;
  invoice(id: string): Promise<Invoice>;
  /** The address of Stripe's billing page for the customer, one of its hosts', and back to `back` from it. */
  portal(customer: string, back: string, key: string): Promise<{ url: string }>;
  /** Deletes the customer at Stripe, which cancels its subscriptions at once; one Stripe no longer has is done. */
  deleteCustomer(id: string): Promise<void>;
}

/** Stripe's error, by its status and, when they are words, the error's type and code: nothing of what was asked. */
export class StripeError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(status: number, code: string | null, type: string | null) {
    super(`Stripe answered ${status}${type ? ` (${type}${code ? `, ${code}` : ""})` : ""}`);
    this.status = status;
    this.code = code;
  }
}
const WORD = /^[a-z_]{1,64}$/;
const word = (v: unknown): string | null => (typeof v === "string" && WORD.test(v) ? v : null);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null);
/** An answer held to its shape, or a failure that says what it was not. */
function held<T>(what: string, v: T | null): T {
  if (v === null) throw new Error(`Stripe answered with something that is not ${what}`);
  return v;
}

/**
 * The address Stripe answered, to send a browser to, or null when it is not one of Stripe's pages
 * (`pages`: Stripe's two hosts, or the stand-in's own): parsed, its origin compared with each by
 * equality, and the address made again from that origin, so that nothing but one of them can come
 * out. An answer naming any other host is a failure, not a redirect.
 */
export function hostedPage(url: unknown, pages: readonly string[]): string | null {
  if (typeof url !== "string") return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const origin = pages.find((p) => p === u.origin);
  if (!origin || u.username || u.password) return null;
  return `${origin}${u.pathname}${u.search}${u.hash}`;
}

function subscriptionIn(v: unknown): StripeSubscription | null {
  const s = obj(v), item = obj(s?.items), items = Array.isArray(item?.data) ? item.data : null, first = obj(items?.[0]), price = obj(first?.price);
  const end = first?.current_period_end, status = s?.status;
  if (!s || s.object !== "subscription" || !isId("subscription", s.id) || !isId("customer", s.customer) || items?.length !== 1 || !isId("price", price?.id)) return null;
  if (typeof status !== "string" || !(SUBSCRIPTION_STATUSES as readonly string[]).includes(status) || typeof s.cancel_at_period_end !== "boolean" || !Number.isSafeInteger(end) || (end as number) <= 0) return null;
  // the end of the time paid for is on the item, not on the subscription (the API's reference)
  return { id: s.id, customer: s.customer, status: status as SubscriptionStatus, paidUntil: new Date((end as number) * 1000), cancelling: s.cancel_at_period_end, price: price!.id as string };
}

export function stripeOf(config: Pick<BillingConfig, "url" | "key" | "pages">): Stripe {
  async function ask(method: "GET" | "POST" | "DELETE", path: string, { form, key, query }: { form?: [string, string][]; key?: string; query?: URLSearchParams } = {}): Promise<unknown> {
    const res = await asked("Stripe", () => fetch(`${config.url}${path}${query ? `?${query}` : ""}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.key}`, "Stripe-Version": STRIPE_VERSION,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
      signal: AbortSignal.timeout(WAIT_MS.stripe),
    }));
    const answer: unknown = await res.json().catch(() => null);
    if (!res.ok) { const e = obj(obj(answer)?.error); throw new StripeError(res.status, word(e?.code), word(e?.type)); }
    return answer;
  }
  /** An id held to its shape before it goes into a path. */
  const path = (kind: keyof typeof IDS, id: string) => { if (!isId(kind, id)) throw new Error(`not a ${kind}'s id`); return id; };
  /** An answer's page held to Stripe's hosts. */
  const page = (v: unknown) => held("one of Stripe's pages", hostedPage(v, config.pages));

  return {
    async price(id) {
      const p = obj(await ask("GET", `/v1/prices/${path("price", id)}`)), r = obj(p?.recurring);
      return held("a price", p && p.object === "price" && p.id === id && typeof p.active === "boolean" && typeof p.currency === "string" && Number.isSafeInteger(p.unit_amount)
        && typeof p.tax_behavior === "string" && typeof p.type === "string"
        ? { id, active: p.active, currency: p.currency, amount: p.unit_amount as number, every: String(r?.interval ?? ""), count: Number(r?.interval_count ?? 0), tax: p.tax_behavior, recurring: p.type === "recurring" && !!r }
        : null);
    },

    async checkout(c, key) {
      const form: [string, string][] = [
        ["mode", "subscription"],
        ["line_items[0][price]", c.price], ["line_items[0][quantity]", "1"],
        // Stripe puts the session's id in place of the literal {CHECKOUT_SESSION_ID}
        ["success_url", c.success], ["cancel_url", c.cancel],
        ["client_reference_id", c.reference],
        // an account's customer reused, never a second; its address saved from what Stripe Tax asks for on the page
        ...(c.customer ? [["customer", c.customer], ["customer_update[address]", "auto"]] as [string, string][] : [["customer_email", c.email]] as [string, string][]),
        ["automatic_tax[enabled]", "true"],
      ];
      const s = obj(await ask("POST", "/v1/checkout/sessions", { form, key }));
      return held("an open payment page", s && s.object === "checkout.session" && isId("session", s.id) && s.status === "open" && s.mode === "subscription" ? { id: s.id, url: page(s.url) } : null);
    },

    async session(id) {
      const s = obj(await ask("GET", `/v1/checkout/sessions/${path("session", id)}`, { query: new URLSearchParams([["expand[]", "subscription"]]) }));
      const status = s?.status, paid = s?.payment_status, ref = s?.client_reference_id, customer = s?.customer, sub = s?.subscription;
      const subscription = sub === null || sub === undefined ? null : subscriptionIn(sub);
      return held("a payment page", s && s.object === "checkout.session" && s.id === id && typeof s.mode === "string"
        && (status === "open" || status === "complete" || status === "expired") && (paid === "paid" || paid === "unpaid" || paid === "no_payment_required")
        && (ref === null || typeof ref === "string") && (customer === null || isId("customer", customer)) && (subscription !== null || sub === null || sub === undefined)
        ? { id, mode: s.mode, status, paid, reference: ref, customer: customer ?? null, subscription } : null);
    },

    async subscription(id) {
      const s = subscriptionIn(await ask("GET", `/v1/subscriptions/${path("subscription", id)}`));
      return held("a subscription", s && s.id === id ? s : null);
    },

    async invoice(id) {
      const i = obj(await ask("GET", `/v1/invoices/${path("invoice", id)}`)), sub = obj(obj(i?.parent)?.subscription_details)?.subscription;
      return held("an invoice", i && i.object === "invoice" && i.id === id && isId("customer", i.customer) && (sub === null || sub === undefined || isId("subscription", sub))
        ? { id, customer: i.customer as string, subscription: (sub as string | null | undefined) ?? null } : null);
    },

    async portal(customer, back, key) {
      const s = obj(await ask("POST", "/v1/billing_portal/sessions", { form: [["customer", path("customer", customer)], ["return_url", back]], key }));
      return held("a billing page", s && s.object === "billing_portal.session" && isId("portal", s.id) ? { url: page(s.url) } : null);
    },

    async deleteCustomer(id) {
      let answer: Json | null;
      try {
        answer = obj(await ask("DELETE", `/v1/customers/${path("customer", id)}`));
      } catch (e) {
        // a customer Stripe does not have (deleted already, by a deletion asked for again) is done
        if (e instanceof StripeError && e.status === 404 && e.code === "resource_missing") return;
        throw e;
      }
      held("a deleted customer", answer && answer.object === "customer" && answer.id === id && answer.deleted === true ? answer : null);
    },
  };
}

/** How often a price of `prices` is paid (`every`), or null for a price that is not one of them. */
export const everyOf = (price: string, prices: Record<Every, string>): Every | null => (price === prices.year ? "year" : price === prices.month ? "month" : null);

/**
 * The types of Stripe's events this server handles (plan §7.2), each a pointer to one object, whose
 * id's kind is given: the object is read again from Stripe (webhook.ts), never taken from the event.
 */
export const EVENT_TYPES = {
  "checkout.session.completed": "session",
  "customer.subscription.updated": "subscription",
  "customer.subscription.deleted": "subscription",
  "invoice.paid": "invoice",
  "invoice.payment_failed": "invoice",
} as const satisfies Record<string, keyof typeof IDS>;
export type EventType = keyof typeof EVENT_TYPES;

/**
 * An event of Stripe's, as a pointer (webhook.ts): its id, whether it is of live mode, and, for a
 * type of EVENT_TYPES, the type (this file's own string for it, never the body's) and the id of the
 * object it is about, held to that object's shape; `type` null for any other type, which is not
 * handled. Nothing else of the body is read: the object as it was when the event was made, in
 * whichever version's shape, says nothing of now. Null for a body that is not an event.
 */
export function eventIn(body: string): { id: string; live: boolean; type: EventType | null; object: string | null } | null {
  let e: unknown;
  try { e = JSON.parse(body); } catch { return null; }
  const o = obj(e), thing = obj(obj(o?.data)?.object);
  if (!o || o.object !== "event" || !isId("event", o.id) || typeof o.type !== "string" || typeof o.livemode !== "boolean") return null;
  const type = (Object.keys(EVENT_TYPES) as EventType[]).find((t) => t === o.type) ?? null;
  return { id: o.id as string, live: o.livemode, type, object: type && isId(EVENT_TYPES[type], thing?.id) ? thing!.id as string : null };
}
