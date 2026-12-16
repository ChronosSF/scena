// Pro, paid for on Stripe's page (docs/adr/0021-pro.md): the words of /pro and the account page's
// "Your plan" to the letter of sheet AD, and Pro's prices in one place; billing's configuration
// (billing/config.ts), said by the variables' names; each request to Stripe as it is sent, to the
// letter, the key's value aside, and each answer held to its shape (billing/stripe.ts); where a
// browser may be sent (hostedPage); the price held to the page's, starting a payment, the way back
// and its every refusal, the way back from the billing page and the way to it (billing/pro.ts), with
// stand-ins; and the local stand-in for Stripe (tools/outside.ts) answering the app's own requests
// as the reference says, refusing what the app does not send, and its two pages. The plan's rule is
// in test/stats-page.test.ts; the deletion's part in test/account.test.ts; the database's in
// packages/db/test/billing.test.ts; the pages in Chrome in tools/pro-checks.ts.
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Subscription } from "@scena/db";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { paymentPages, readBillingConfig, STRIPE_PAGES } from "../billing/config.ts";
import { BACK, PLAN, PRICES, PRO, PRO_SIGN_IN, proPath } from "../billing/messages.ts";
import { billingPage, everyIn, priceHolds, readAgain, returnFrom, startPayment, type BillingQueries } from "../billing/pro.ts";
import { hostedPage, STRIPE_VERSION, stripeOf, type Price, type Session, type Stripe, type StripeSubscription } from "../billing/stripe.ts";
import { returnPath } from "../auth/return-to.ts";
import { OTHER, USER } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
const logged = (spy: ReturnType<typeof quiet>) => spy.mock.calls.map((c) => String(c[0]));
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };

const KEY = "sk_test_madeUp01", YEAR = "price_Year1", MONTH = "price_Month1", SITE = "https://app.scena.example";
const SIGNING = "whsec_madeUp01";
const ENV = { SCENA_STRIPE_SECRET_KEY: KEY, SCENA_STRIPE_PRICE_YEAR: YEAR, SCENA_STRIPE_PRICE_MONTH: MONTH, SCENA_STRIPE_WEBHOOK_SECRET: SIGNING };

describe("what is said (billing/messages.ts), to the letter of sheet AD", () => {
  test("/pro, Yearly and Monthly, its prices written from PRICES alone, VAT included", () => {
    expect(PRICES).toEqual({ year: 6000, month: 700 });
    expect(PRO).toMatchObject({
      title: "Pro", lead: "Your page stays as it is. Pro adds to it.",
      head: ["", "Free", "Pro"],
      // a row only once what it names is built: the stats (item 20), the foot's line (item 21, sheet AE) and the address with one's own domain (item 22, sheet AF)
      rows: [["Stats", "7 days of views and clicks", "30 and 90 days, with sites, screens and countries"], ["\"Made with Scena\" at the foot", "Always there", "You choose"], ["Address", "scena.example/pia", "Your own domain too"]],
      free: "Dark mode, reduced motion, the plain list of links and commission status are free for everyone.",
      get: "Get Pro", every: { year: "Yearly", month: "Monthly" },
      price: { year: "€60 a year", month: "€7 a month" },
      priceLine: { year: "That is €5 a month. VAT included.", month: "VAT included. Yearly is €60, which is €5 a month." },
      go: "Continue to payment",
      note: "You pay on Stripe's page and come back here. You can cancel at any time from your account page; Pro then stays until the end of the time you paid for.",
      unreached: "Payments could not be reached just now, so nothing was charged. Try again in a moment.",
      back: "Back to your account",
    });
    // not drawn, approved by the founder on 12 December 2026 (docs/adr/0021-pro.md): the tab, and the choice's name for assistive technology
    expect([PRO.tab, PRO.everyLabel]).toEqual(["Pro · Scena", "How often you pay"]);
  });

  test("the account page's \"Your plan\": Free, Pro, cancelled, and the news back from Stripe", () => {
    expect(PLAN).toMatchObject({
      title: "Your plan", free: "Free", pro: "Pro", see: "See Pro", billing: "Billing and cancelling",
      billingNote: "Opens Stripe's page, where you change your card, see your invoices or cancel Pro.",
      thanks: "You are on Pro. Thank you.", confirming: "Your payment is being confirmed. Reload this page in a moment.",
    });
    expect([PLAN.until("12 December 2027"), PLAN.renews("12 December 2027"), PLAN.cancelled("12 December 2027")]).toEqual([
      "Pro until 12 December 2027", "Renews on 12 December 2027", "You cancelled. Your account goes back to Free on 12 December 2027, and nothing more is charged.",
    ]);
    // the sentence on Free names what is built: the stats and the foot's line, as sheet AE draws it; not drawn, approved by the founder on 12 December 2026 (docs/adr/0021-pro.md): the billing page not reached
    // sheet AD's sentence whole since item 22 (sheet AF)
    expect(PLAN.freeText).toBe("Pro adds 30 and 90 days of stats with where your visitors come from, a page without \"Made with Scena\" at its foot, and your own domain.");
    expect(PLAN.billingUnreached).toBe("Payments could not be reached just now, so nothing was changed. Try again in a moment.");
  });

  test("the ways to /pro and back: Yearly first, Monthly by ?monthly, the problem by ?failed; signed out, sign-in and back to /pro; Stripe's ways back to the account page", () => {
    expect([proPath("year"), proPath("month"), proPath("year", true), proPath("month", true)]).toEqual(["/pro", "/pro?monthly", "/pro?failed", "/pro?monthly&failed"]);
    expect([PRO_SIGN_IN, returnPath("/pro")]).toEqual(["/sign-in?next=%2Fpro", "/pro"]);
    expect(BACK).toEqual({ paid: "/account?checkout={CHECKOUT_SESSION_ID}", billing: "/account?billing" });
    // the choice a form sent: Monthly when it says so, and Yearly for anything else
    expect([everyIn(form({ every: "month" })), everyIn(form({ every: "year" })), everyIn(form({ every: "MONTH" })), everyIn(new FormData())]).toEqual(["month", "year", "year", "year"]);
  });
});

describe("billing's configuration (billing/config.ts)", () => {
  test("none of it set: not set up; all of it: Stripe's API and its two hosts' pages, a stand-in's on this machine with its own origin's", () => {
    expect(readBillingConfig({})).toBeNull();
    expect(paymentPages({})).toEqual([]);
    expect(readBillingConfig(ENV)).toEqual({ ok: true, config: { url: "https://api.stripe.com", key: KEY, prices: { year: YEAR, month: MONTH }, signing: SIGNING, live: false, pages: ["https://checkout.stripe.com", "https://billing.stripe.com"] } });
    expect(STRIPE_PAGES).toEqual(["https://checkout.stripe.com", "https://billing.stripe.com"]);
    expect(paymentPages({ ...ENV, SCENA_STRIPE_URL: "https://api.stripe.com/" })).toEqual(STRIPE_PAGES);
    expect(readBillingConfig({ ...ENV, SCENA_STRIPE_URL: "http://127.0.0.1:53210/stripe" })).toMatchObject({ ok: true, config: { url: "http://127.0.0.1:53210/stripe", pages: ["http://127.0.0.1:53210"] } });
  });

  test("what is wrong is said by the variables' names, never their values", () => {
    const problems = (env: Record<string, string>) => { const r = readBillingConfig(env); return r && !r.ok ? r.problems : r; };
    expect(problems({ SCENA_STRIPE_SECRET_KEY: KEY })).toEqual(["SCENA_STRIPE_PRICE_YEAR is not set", "SCENA_STRIPE_PRICE_MONTH is not set", "SCENA_STRIPE_WEBHOOK_SECRET is not set"]);
    expect(problems({ ...ENV, SCENA_STRIPE_SECRET_KEY: "pk_test_madeUp01" })).toEqual(["SCENA_STRIPE_SECRET_KEY is not a Stripe secret key (sk_test_… or sk_live_…)"]);
    expect(problems({ ...ENV, SCENA_STRIPE_SECRET_KEY: "rk_live_madeUp01" })).toEqual(["SCENA_STRIPE_SECRET_KEY is not a Stripe secret key (sk_test_… or sk_live_…)"]);
    expect(problems({ ...ENV, SCENA_STRIPE_PRICE_MONTH: "prod_Pro" })).toEqual(["SCENA_STRIPE_PRICE_MONTH is not a price's id (price_…)"]);
    // the endpoint's signing secret (item 21): whsec_ and letters and digits, nothing else
    for (const wrong of ["whsec_", "whsec_short", "sk_test_madeUp01", "whsec_madeUp01;x"]) expect(problems({ ...ENV, SCENA_STRIPE_WEBHOOK_SECRET: wrong }), wrong).toEqual(["SCENA_STRIPE_WEBHOOK_SECRET is not an endpoint's signing secret (whsec_…)"]);
    expect(readBillingConfig({ ...ENV, SCENA_STRIPE_SECRET_KEY: "sk_live_madeUp01" })).toMatchObject({ ok: true, config: { live: true, signing: SIGNING } });
    expect(problems({ ...ENV, SCENA_STRIPE_URL: "http://stripe.example" })).toEqual(["SCENA_STRIPE_URL must use https (plain http is accepted for this machine alone)"]);
    // a live key goes to Stripe's own address alone
    expect(problems({ ...ENV, SCENA_STRIPE_SECRET_KEY: "sk_live_madeUp01", SCENA_STRIPE_URL: "http://127.0.0.1:53210/stripe" })).toEqual(["SCENA_STRIPE_URL must be Stripe's own (https://api.stripe.com) with a live key"]);
    // neither key, nor its made-up part, in what is said
    for (const [p, key] of [[problems({ ...ENV, SCENA_STRIPE_SECRET_KEY: "pk_test_madeUp01" }), "pk_test_madeUp01"], [problems({ SCENA_STRIPE_SECRET_KEY: KEY }), KEY], [problems({ ...ENV, SCENA_STRIPE_WEBHOOK_SECRET: "whsec_madeUp01;x" }), "whsec_madeUp01"]] as const) {
      expect(JSON.stringify(p)).not.toContain(key);
      expect(JSON.stringify(p)).not.toContain("madeUp01");
    }
  });
});

describe("where a browser is sent (billing/stripe.ts, hostedPage)", () => {
  test("only to the address Stripe answered on one of its pages' hosts, made again from that host; any other host, a look-alike, a user in it or no address at all is none", () => {
    expect(hostedPage("https://checkout.stripe.com/c/pay/cs_test_a1#fidkdWxOYHwnPyd1blpxYHZxWjA", STRIPE_PAGES)).toBe("https://checkout.stripe.com/c/pay/cs_test_a1#fidkdWxOYHwnPyd1blpxYHZxWjA");
    expect(hostedPage("https://billing.stripe.com/p/session/test_YWNjdF8x", STRIPE_PAGES)).toBe("https://billing.stripe.com/p/session/test_YWNjdF8x");
    expect(hostedPage("https://checkout.stripe.com:443/c/pay/cs_test_a1", STRIPE_PAGES)).toBe("https://checkout.stripe.com/c/pay/cs_test_a1");
    for (const away of ["https://checkout.stripe.com.evil.example/c/pay", "https://evil.example/https://checkout.stripe.com", "http://checkout.stripe.com/c/pay", "https://user@checkout.stripe.com/c/pay",
      "https://checkout.stripe.com:8443/c/pay", "//checkout.stripe.com/c/pay", "/account", "javascript:alert(1)", "https://api.stripe.com/v1", "", null, 42]) expect(hostedPage(away, STRIPE_PAGES), String(away)).toBeNull();
    // the stand-in's own pages, where they are configured, and Stripe's not then
    expect(hostedPage("http://127.0.0.1:53210/stripe/pay/cs_test_1", ["http://127.0.0.1:53210"])).toBe("http://127.0.0.1:53210/stripe/pay/cs_test_1");
    expect(hostedPage("https://checkout.stripe.com/c/pay/cs_test_a1", ["http://127.0.0.1:53210"])).toBeNull();
  });
});

/** What Stripe is sent, as fetch was given it, the key's value aside; each answered with `answers`, in turn. */
function wire(...answers: { status?: number; body: unknown }[]) {
  const sent: { method: string; url: string; headers: Record<string, string>; body: string | null; key: boolean }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const headers = { ...(init.headers as Record<string, string>) };
    const key = headers.Authorization === `Bearer ${KEY}`;
    delete headers.Authorization;
    sent.push({ method: init.method ?? "GET", url, headers, body: typeof init.body === "string" ? init.body : null, key });
    const a = answers.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { "Content-Type": "application/json" } });
  }));
  return sent;
}
const config = readBillingConfig(ENV);
if (!config?.ok) throw new Error("the test's billing is not one");
const api = () => stripeOf(config.config);

const SUB = (over: Record<string, unknown> = {}) => ({
  id: "sub_Pia1", object: "subscription", customer: "cus_Pia1", status: "active", cancel_at_period_end: false,
  items: { object: "list", data: [{ id: "si_1", object: "subscription_item", current_period_end: 1828951200, price: { id: YEAR, object: "price" } }] }, ...over,
});
const SESSION = (over: Record<string, unknown> = {}) => ({
  id: "cs_test_a1", object: "checkout.session", mode: "subscription", status: "complete", payment_status: "paid", client_reference_id: USER, customer: "cus_Pia1", subscription: SUB(), url: null, ...over,
});

describe("each request to Stripe as it is sent (billing/stripe.ts)", () => {
  const HEADERS = { "Stripe-Version": STRIPE_VERSION };
  const FORM = { ...HEADERS, "Content-Type": "application/x-www-form-urlencoded" };

  test("a payment page: a POST of the form, a subscription of one price, the ways back with Stripe's placeholder, the account's id, its address, Stripe Tax on, the press's key; the key in the Authorization header alone", async () => {
    const sent = wire({ body: { id: "cs_test_a1", object: "checkout.session", status: "open", mode: "subscription", url: "https://checkout.stripe.com/c/pay/cs_test_a1#fid" } });
    expect(await api().checkout({ price: YEAR, reference: USER, customer: null, email: "pia@example.com", success: `${SITE}${BACK.paid}`, cancel: `${SITE}/pro` }, "checkout-k1"))
      .toEqual({ id: "cs_test_a1", url: "https://checkout.stripe.com/c/pay/cs_test_a1#fid" });
    expect(sent).toEqual([{ method: "POST", url: "https://api.stripe.com/v1/checkout/sessions", headers: { ...FORM, "Idempotency-Key": "checkout-k1" }, key: true,
      body: "mode=subscription&line_items%5B0%5D%5Bprice%5D=price_Year1&line_items%5B0%5D%5Bquantity%5D=1&success_url=https%3A%2F%2Fapp.scena.example%2Faccount%3Fcheckout%3D%7BCHECKOUT_SESSION_ID%7D"
        + `&cancel_url=https%3A%2F%2Fapp.scena.example%2Fpro&client_reference_id=${USER}&customer_email=pia%40example.com&automatic_tax%5Benabled%5D=true` }]);
    // an account that has a customer at Stripe: that customer, its address saved from the page for the tax, and no address of ours
    const again = wire({ body: { id: "cs_test_a2", object: "checkout.session", status: "open", mode: "subscription", url: "https://checkout.stripe.com/c/pay/cs_test_a2" } });
    await api().checkout({ price: MONTH, reference: USER, customer: "cus_Pia1", email: "pia@example.com", success: `${SITE}${BACK.paid}`, cancel: `${SITE}/pro?monthly` }, "checkout-k2");
    expect([...new URLSearchParams(again[0]!.body!)]).toEqual([["mode", "subscription"], ["line_items[0][price]", MONTH], ["line_items[0][quantity]", "1"], ["success_url", `${SITE}/account?checkout={CHECKOUT_SESSION_ID}`],
      ["cancel_url", `${SITE}/pro?monthly`], ["client_reference_id", USER], ["customer", "cus_Pia1"], ["customer_update[address]", "auto"], ["automatic_tax[enabled]", "true"]]);
  });

  test("reading back: a payment page with its subscription expanded, a subscription, a price, each a GET with nothing but the key and the version; the billing page, a POST; a customer deleted, a DELETE; no key in any address", async () => {
    const sent = wire({ body: SESSION() }, { body: SUB() }, { body: { id: YEAR, object: "price", active: true, currency: "eur", unit_amount: 6000, tax_behavior: "inclusive", type: "recurring", recurring: { interval: "year", interval_count: 1 } } },
      { body: { id: "bps_1", object: "billing_portal.session", url: "https://billing.stripe.com/p/session/test_1" } }, { body: { id: "cus_Pia1", object: "customer", deleted: true } });
    await api().session("cs_test_a1");
    await api().subscription("sub_Pia1");
    await api().price(YEAR);
    await api().portal("cus_Pia1", `${SITE}${BACK.billing}`, "portal-k1");
    await api().deleteCustomer("cus_Pia1");
    expect(sent).toEqual([
      { method: "GET", url: "https://api.stripe.com/v1/checkout/sessions/cs_test_a1?expand%5B%5D=subscription", headers: HEADERS, body: null, key: true },
      { method: "GET", url: "https://api.stripe.com/v1/subscriptions/sub_Pia1", headers: HEADERS, body: null, key: true },
      { method: "GET", url: "https://api.stripe.com/v1/prices/price_Year1", headers: HEADERS, body: null, key: true },
      { method: "POST", url: "https://api.stripe.com/v1/billing_portal/sessions", headers: { ...FORM, "Idempotency-Key": "portal-k1" }, body: "customer=cus_Pia1&return_url=https%3A%2F%2Fapp.scena.example%2Faccount%3Fbilling", key: true },
      { method: "DELETE", url: "https://api.stripe.com/v1/customers/cus_Pia1", headers: HEADERS, body: null, key: true },
    ]);
    expect(JSON.stringify(sent)).not.toContain(KEY);
  });

  test("an id is held to its shape before it goes into a path: nothing is asked for one of another shape", async () => {
    const sent = wire();
    for (const odd of ["cs_test_a1/../../v1/customers", "cs_test_a1?expand[]=customer", "cus_1", "sub_Pia1#", "../prices/price_1", ""]) {
      await expect(api().session(odd), odd).rejects.toThrow(/not a session's id/);
    }
    await expect(api().subscription("cs_test_a1")).rejects.toThrow(/not a subscription's id/);
    await expect(api().deleteCustomer("cus_1/../x")).rejects.toThrow(/not a customer's id/);
    expect(sent).toEqual([]);
  });

  test("each answer held to its shape, anything else a failure; Stripe's errors said by their status, type and code alone; a customer Stripe no longer has is done; no answer, said as such", async () => {
    const shapes: [() => Promise<unknown>, unknown][] = [
      [() => api().session("cs_test_a1"), SESSION({ id: "cs_test_other" })],
      [() => api().session("cs_test_a1"), SESSION({ status: "paid" })],
      [() => api().session("cs_test_a1"), SESSION({ subscription: "sub_Pia1" })],
      [() => api().session("cs_test_a1"), SESSION({ subscription: SUB({ status: "almost" }) })],
      [() => api().session("cs_test_a1"), SESSION({ subscription: SUB({ items: { object: "list", data: [] } }) })],
      [() => api().session("cs_test_a1"), SESSION({ customer: "someone" })],
      [() => api().subscription("sub_Pia1"), SUB({ id: "sub_Other" })],
      [() => api().subscription("sub_Pia1"), { ...SUB(), items: { data: [{ current_period_end: "soon", price: { id: YEAR } }] } }],
      [() => api().price(YEAR), { id: YEAR, object: "price", unit_amount: "6000" }],
      [() => api().checkout({ price: YEAR, reference: USER, customer: null, email: "a@b.c", success: "s", cancel: "c" }, "k"), { id: "cs_test_a1", object: "checkout.session", status: "complete", mode: "subscription", url: "https://checkout.stripe.com/c/pay/x" }],
      // a payment page on a host that is not one of Stripe's pages: a failure, not a redirect
      [() => api().checkout({ price: YEAR, reference: USER, customer: null, email: "a@b.c", success: "s", cancel: "c" }, "k"), { id: "cs_test_a1", object: "checkout.session", status: "open", mode: "subscription", url: "https://checkout.stripe.com.evil.example/pay" }],
      [() => api().portal("cus_Pia1", "r", "k"), { id: "bps_1", object: "billing_portal.session", url: "https://evil.example/billing" }],
      [() => api().deleteCustomer("cus_Pia1"), { id: "cus_Pia1", object: "customer" }],
      [() => api().price(YEAR), "not an object"],
    ];
    for (const [ask, body] of shapes) {
      wire({ body });
      await expect(ask(), JSON.stringify(body).slice(0, 120)).rejects.toThrow(/^Stripe answered with something that is not /);
    }
    wire({ status: 402, body: { error: { type: "card_error", code: "card_declined", message: "Your card was declined: 4242", param: "card" } } });
    await expect(api().price(YEAR)).rejects.toThrow(/^Stripe answered 402 \(card_error, card_declined\)$/);
    wire({ status: 400, body: { error: { type: "invalid_request_error; DROP", code: "Look\nhere", message: "No such price: 'price_Year1'" } } });
    await expect(api().price(YEAR)).rejects.toThrow(/^Stripe answered 400$/);
    wire({ status: 503, body: "<html>" });
    await expect(api().subscription("sub_Pia1")).rejects.toThrow(/^Stripe answered 503$/);
    // deleted already: done; any other 404 is not
    wire({ status: 404, body: { error: { type: "invalid_request_error", code: "resource_missing", message: "No such customer: 'cus_Pia1'" } } });
    await expect(api().deleteCustomer("cus_Pia1")).resolves.toBeUndefined();
    wire({ status: 404, body: { error: { type: "invalid_request_error", message: "Unrecognized request URL" } } });
    await expect(api().deleteCustomer("cus_Pia1")).rejects.toThrow(/^Stripe answered 404 \(invalid_request_error\)$/);
    vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new Error(`connect ECONNREFUSED; Bearer ${KEY}`), { name: "TypeError" }); }));
    await expect(api().price(YEAR)).rejects.toThrow(/^Stripe did not answer \(TypeError\)$/);
  });

  test("each request is given a few seconds, and no more: one that never answers fails, by the time it was given", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => { signals.push(init.signal ?? undefined); throw new DOMException("timed out", "TimeoutError"); }));
    await expect(api().session("cs_test_a1")).rejects.toThrow(/^Stripe did not answer \(TimeoutError\)$/);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });
});

describe("the price, held to the page's (billing/pro.ts, priceHolds)", () => {
  const price = (over: Partial<Price> = {}): Price => ({ id: YEAR, active: true, currency: "eur", amount: 6000, every: "year", count: 1, tax: "inclusive", recurring: true, ...over });
  test("the page's: active, every one year or month, in euros, the page's cents, tax included; anything else is said, each thing wrong", () => {
    expect(priceHolds(price(), "year")).toEqual([]);
    expect(priceHolds(price({ amount: 700, every: "month" }), "month")).toEqual([]);
    expect(priceHolds(price({ amount: 5999 }), "year")).toEqual(["it is not 6000 cents"]);
    expect(priceHolds(price({ tax: "exclusive" }), "year")).toEqual(["its tax is not included"]);
    expect(priceHolds(price({ tax: "unspecified" }), "year")).toEqual(["its tax is not included"]);
    expect(priceHolds(price({ currency: "usd" }), "year")).toEqual(["it is not in euros"]);
    expect(priceHolds(price({ count: 2 }), "year")).toEqual(["it is not every year"]);
    expect(priceHolds(price(), "month")).toEqual(["it is not every month", "it is not 700 cents"]);
    expect(priceHolds(price({ recurring: false }), "year")).toEqual(["it is not every year"]);
    expect(priceHolds(price({ active: false }), "year")).toEqual(["it is not active"]);
  });
});

const PRO_ROW: Subscription = { customer: "cus_Pia1", subscription: "sub_Pia1", plan: "pro", every: "year", status: "active", paidUntil: new Date(Date.now() + 86_400_000 * 300), cancelling: false, graceUntil: null };
const STRIPE_SUB: StripeSubscription = { id: "sub_Pia1", customer: "cus_Pia1", status: "active", paidUntil: new Date(Date.UTC(2027, 11, 12, 10, 15)), cancelling: false, price: YEAR };

/** The queries with stand-ins: each call written down, Stripe's as `stripe` says. */
function billing(over: Partial<BillingQueries> = {}, stripe: Partial<Stripe> = {}) {
  const calls: string[] = [];
  const api: Stripe = {
    price: async (id) => { calls.push(`price ${id}`); return { id, active: true, currency: "eur", amount: id === YEAR ? 6000 : 700, every: id === YEAR ? "year" : "month", count: 1, tax: "inclusive", recurring: true }; },
    checkout: async (c, key) => { calls.push(`checkout ${JSON.stringify(c)} ${key}`); return { id: "cs_test_a1", url: "https://checkout.stripe.com/c/pay/cs_test_a1" }; },
    session: async (id) => { calls.push(`session ${id}`); return { id, mode: "subscription", status: "complete", paid: "paid", reference: USER, customer: "cus_Pia1", subscription: STRIPE_SUB } satisfies Session; },
    subscription: async (id) => { calls.push(`subscription ${id}`); return { ...STRIPE_SUB, id }; },
    portal: async (customer, back, key) => { calls.push(`portal ${customer} ${back} ${key.replace(/[0-9a-f-]{36}$/, "<random>")}`); return { url: "https://billing.stripe.com/p/session/test_1" }; },
    invoice: async (id) => { calls.push(`invoice ${id}`); return { id, customer: "cus_Pia1", subscription: "sub_Pia1", status: "paid", reason: "subscription_cycle" }; },
    deleteCustomer: async () => { throw new Error("a customer was deleted, which nothing here does"); },
    ...stripe,
  };
  const q: BillingQueries = {
    who: async () => { calls.push("who"); return { ok: true, account: { id: USER, email: "pia@example.com" } }; },
    plan: async (id) => { calls.push(`plan ${id}`); return null; },
    note: async (id, sub) => { calls.push(`note ${id} ${sub.subscription} ${sub.status} ${sub.every} ${sub.cancelling}`); return { recorded: "plan.start", kept: false, seen: false }; },
    thank: async (id, subscription) => { calls.push(`thank ${id} ${subscription}`); return true; },
    stripe: { api, prices: { year: YEAR, month: MONTH } },
    site: SITE,
    now: () => Date.now(),
    ...over,
  };
  return { q, calls };
}
const PRESS = "0b7e7dee-87b4-4a43-9a9a-6f1c0b2d9a12";

describe("starting a payment (billing/pro.ts, startPayment)", () => {
  test("the signed-in account's: its plan read, Stripe's price held to the page's, then its payment page, the account's id the reference, Stripe's address to go to; the same press, the same key", async () => {
    const { q, calls } = billing();
    expect(await startPayment(q, form({ every: "year", press: PRESS }))).toEqual({ go: "https://checkout.stripe.com/c/pay/cs_test_a1" });
    expect(calls).toEqual(["who", `plan ${USER}`, `price ${YEAR}`,
      `checkout ${JSON.stringify({ price: YEAR, reference: USER, customer: null, email: "pia@example.com", success: `${SITE}/account?checkout={CHECKOUT_SESSION_ID}`, cancel: `${SITE}/pro` })} checkout-${USER}-${PRESS}`]);
    // Monthly, by an account that paid before and whose subscription Stripe says ended: its customer reused, never a second
    const before = billing({ plan: async () => ({ ...PRO_ROW, status: "canceled" }) }, { subscription: async (id) => ({ ...STRIPE_SUB, id, status: "canceled" }) });
    await startPayment(before.q, form({ every: "month", press: PRESS }));
    expect(before.calls.find((c) => c.startsWith("checkout"))).toBe(`checkout ${JSON.stringify({ price: MONTH, reference: USER, customer: "cus_Pia1", email: "pia@example.com", success: `${SITE}/account?checkout={CHECKOUT_SESSION_ID}`, cancel: `${SITE}/pro?monthly` })} checkout-${USER}-${PRESS}`);
    // a press with no id of its own, or one that is not one: a key of its own, never what was sent
    const odd = billing();
    await startPayment(odd.q, form({ every: "year", press: "x\r\nIdempotency-Key: y" }));
    expect(odd.calls.at(-1)).toMatch(new RegExp(`} checkout-${USER}-[0-9a-f-]{36}$`));
  });

  test("an account on Pro gets no second subscription: the account page, and nothing asked of Stripe; one cancelled is on Pro until its end too", async () => {
    // and one whose renewal failed, in its seven days (item 21)
    for (const row of [PRO_ROW, { ...PRO_ROW, cancelling: true }, { ...PRO_ROW, status: "trialing" as const }, { ...PRO_ROW, status: "past_due" as const, graceUntil: new Date(Date.now() + 86_400_000) }]) {
      const { q, calls } = billing({ plan: async () => row });
      expect(await startPayment(q, form({ every: "year", press: PRESS }))).toBe("pro");
      expect(calls).toEqual(["who"]);
    }
  });

  test("a row that reads as Free is read again from Stripe first: renewed there, written with its end moved on, and the account page, no payment page asked for; ended there, written, and a payment page for the same customer; Stripe failing on the read, nothing started", async () => {
    // the row past its end: a renewal Stripe made and nothing has read
    const past: Subscription = { ...PRO_ROW, paidUntil: new Date(Date.now() - 86_400_000) };
    const written: Omit<Subscription, "graceUntil">[] = [];
    const renewed = billing({ plan: async () => past, note: async (_, sub) => { written.push(sub); return { recorded: null, kept: false, seen: false }; } });
    expect(await startPayment(renewed.q, form({ every: "year", press: PRESS }))).toBe("pro");
    expect(renewed.calls).toEqual(["who", "subscription sub_Pia1"]);
    expect(written).toEqual([{ customer: "cus_Pia1", subscription: "sub_Pia1", plan: "pro", every: "year", status: "active", paidUntil: STRIPE_SUB.paidUntil, cancelling: false }]);
    // ended at Stripe: written as ended, and a payment page for the account's own customer
    const ended = billing({ plan: async () => past }, { subscription: async (id) => ({ ...STRIPE_SUB, id, status: "canceled", paidUntil: past.paidUntil }) });
    expect(await startPayment(ended.q, form({ every: "year", press: PRESS }))).toEqual({ go: "https://checkout.stripe.com/c/pay/cs_test_a1" });
    expect(ended.calls.map((c) => c.split(" ")[0])).toEqual(["who", "note", "price", "checkout"]);
    expect(ended.calls[1]).toBe(`note ${USER} sub_Pia1 canceled year false`);
    expect(ended.calls.at(-1)).toContain('"customer":"cus_Pia1"');
    // Stripe not answering the read, or answering with another customer's: nothing asked after it
    const log = quiet();
    for (const subscription of [async () => { throw new Error("Stripe did not answer (TimeoutError)"); }, async (id: string) => ({ ...STRIPE_SUB, id, customer: "cus_Other" })]) {
      const down = billing({ plan: async () => past }, { subscription });
      expect(await startPayment(down.q, form({ every: "year", press: PRESS }))).toBe("failed");
      expect(down.calls).toEqual(["who"]);
    }
    expect(logged(log)).toEqual(["billing: no payment was started: Stripe did not answer (TimeoutError)",
      "billing: no payment was started: the subscription is not the account's, or at a price this server does not sell Pro at"]);
  });

  test("a subscription alive at Stripe and not paid for (past_due, unpaid, incomplete, paused), its seven days over or none: read again, and the account page, never a second subscription beside it; ended there (canceled, incomplete_expired), a payment page for the same customer (item 21)", async () => {
    for (const status of ["past_due", "unpaid", "incomplete", "paused"] as const) {
      const row: Subscription = { ...PRO_ROW, status, graceUntil: status === "past_due" || status === "unpaid" ? new Date(Date.now() - 1) : null };
      const { q, calls } = billing({ plan: async () => row }, { subscription: async (id) => ({ ...STRIPE_SUB, id, status }) });
      expect(await startPayment(q, form({ every: "year", press: PRESS })), status).toBe("pro");
      // read again (the stand-in's read, given here, says nothing of itself), written, and nothing more asked
      expect(calls, status).toEqual(["who", `note ${USER} sub_Pia1 ${status} year false`]);
    }
    for (const status of ["canceled", "incomplete_expired"] as const) {
      const { q, calls } = billing({ plan: async () => ({ ...PRO_ROW, status, graceUntil: new Date(Date.now() - 1) }) }, { subscription: async (id) => ({ ...STRIPE_SUB, id, status }) });
      expect(await startPayment(q, form({ every: "year", press: PRESS })), status).toEqual({ go: "https://checkout.stripe.com/c/pay/cs_test_a1" });
      expect(calls.at(-1), status).toContain('"customer":"cus_Pia1"');
    }
  });

  test("a price that is not the page's: refused, nobody sent to pay, the reason in the log", async () => {
    const log = quiet();
    for (const wrong of [{ amount: 6500 }, { tax: "exclusive" }, { currency: "usd" }, { every: "month" }]) {
      const { q, calls } = billing({}, { price: async (id) => ({ id, active: true, currency: "eur", amount: 6000, every: "year", count: 1, tax: "inclusive", recurring: true, ...wrong }) });
      expect(await startPayment(q, form({ every: "year", press: PRESS }))).toBe("failed");
      expect(calls.some((c) => c.startsWith("checkout"))).toBe(false);
    }
    expect(logged(log)).toEqual([
      "billing: no payment was started: the price for every year is not the page's: it is not 6000 cents",
      "billing: no payment was started: the price for every year is not the page's: its tax is not included",
      "billing: no payment was started: the price for every year is not the page's: it is not in euros",
      "billing: no payment was started: the price for every year is not the page's: it is not every year",
    ]);
  });

  test("nobody signed in: sign-in; Supabase Auth not answering, Stripe failing or not set up: said, the reason in the log, which names no account", async () => {
    expect(await startPayment(billing({ who: async () => ({ ok: false, reason: "signed-out" }) }).q, form({}))).toBe("signed-out");
    expect(await startPayment(billing({ who: async () => ({ ok: false, reason: "unavailable" }) }).q, form({}))).toBe("failed");
    const log = quiet();
    expect(await startPayment(billing({ stripe: null }).q, form({}))).toBe("failed");
    expect(await startPayment(billing({ site: null }).q, form({}))).toBe("failed");
    expect(await startPayment(billing({}, { checkout: async () => { throw new Error("Stripe answered with something that is not one of Stripe's pages"); } }).q, form({}))).toBe("failed");
    expect(await startPayment(billing({}, { price: async () => { throw new Error("Stripe did not answer (TimeoutError)"); } }).q, form({}))).toBe("failed");
    expect(logged(log)).toEqual([
      "billing: no payment was started: billing is not set up on this server", "billing: no payment was started: billing is not set up on this server",
      "billing: no payment was started: Stripe answered with something that is not one of Stripe's pages", "billing: no payment was started: Stripe did not answer (TimeoutError)",
    ]);
    expect(logged(log).join(" ")).not.toMatch(new RegExp(`${USER}|pia@`));
  });
});

describe("the way back from Stripe's payment page (billing/pro.ts, returnFrom)", () => {
  const session = (over: Partial<Session>) => async (id: string): Promise<Session> => ({ id, mode: "subscription", status: "complete", paid: "paid", reference: USER, customer: "cus_Pia1", subscription: STRIPE_SUB, ...over });

  test("this account's payment page, for a subscription, complete and paid: the subscription written as the row keeps it, and \"You are on Pro\" once, by the first way back to find it the row's, whoever wrote it (item 21: Stripe's event often writes first)", async () => {
    const { q, calls } = billing();
    expect(await returnFrom(q, { id: USER }, "cs_test_a1")).toBe("pro");
    expect(calls).toEqual(["session cs_test_a1", `note ${USER} sub_Pia1 active year false`, `thank ${USER} sub_Pia1`]);
    // the event wrote first: this write records nothing, and the thank-you is said all the same
    expect(await returnFrom(billing({ note: async () => ({ recorded: null, kept: false, seen: false }) }).q, { id: USER }, "cs_test_a1")).toBe("pro");
    // a reload: written again, thanked already, nothing said
    expect(await returnFrom(billing({ note: async () => ({ recorded: null, kept: false, seen: false }), thank: async () => false }).q, { id: USER }, "cs_test_a1")).toBeNull();
    // a second subscription beside the account's, paid for: kept out of the row, not thanked for, said in the log by the account alone
    const log = quiet();
    const second = billing({ note: async () => ({ recorded: null, kept: true, seen: false }), thank: async () => false });
    expect(await returnFrom(second.q, { id: USER }, "cs_test_a1")).toBeNull();
    expect(logged(log)).toEqual([`billing: account ${USER} paid for a second subscription beside its own, which is paid for; it was not written over it, and is to be ended and refunded by hand`]);
  });

  test("an old payment page's address opened again, its subscription ended since: bought (A), ended, bought again (B), the row holds B; A's page names A, ended: nothing written over B, nothing said; nor for one Stripe says is not paid for now", async () => {
    const B: Subscription = { ...PRO_ROW, subscription: "sub_PiaB" };
    for (const status of ["canceled", "incomplete_expired", "past_due", "unpaid", "incomplete", "paused"] as const) {
      const { q, calls } = billing({ plan: async () => B }, { session: session({ subscription: { ...STRIPE_SUB, id: "sub_PiaA", status } }) });
      expect(await returnFrom(q, { id: USER }, "cs_test_A1"), status).toBeNull();
      expect(calls.filter((c) => c.startsWith("note")), status).toEqual([]);
    }
  });

  test("complete and not yet paid: \"being confirmed\", its subscription written as Stripe says it, waiting for its first payment (item 21: Stripe's events find it once it is paid, and no second payment is offered beside it); one that is anything else, nothing written", async () => {
    const { q, calls } = billing({}, { session: session({ paid: "unpaid", subscription: { ...STRIPE_SUB, status: "incomplete" } }) });
    expect(await returnFrom(q, { id: USER }, "cs_test_a1")).toBe("confirming");
    expect(calls.filter((c) => c.startsWith("note") || c.startsWith("thank"))).toEqual([`note ${USER} sub_Pia1 incomplete year false`]);
    for (const status of ["active", "past_due", "canceled"] as const) {
      const other = billing({}, { session: session({ paid: "unpaid", subscription: { ...STRIPE_SUB, status } }) });
      expect(await returnFrom(other.q, { id: USER }, "cs_test_a1"), status).toBe("confirming");
      expect(other.calls.filter((c) => c.startsWith("note")), status).toEqual([]);
    }
  });

  test("someone else's, another mode, open, expired, no payment needed, no subscription or another customer's: nothing written and nothing said", async () => {
    for (const over of [{ reference: OTHER }, { reference: null }, { mode: "payment" }, { status: "open" as const }, { status: "expired" as const }, { paid: "no_payment_required" as const },
      { subscription: null }, { customer: "cus_Other" }, { status: "open" as const, paid: "unpaid" as const }, { reference: OTHER, paid: "unpaid" as const }]) {
      const { q, calls } = billing({}, { session: session(over) });
      expect(await returnFrom(q, { id: USER }, "cs_test_a1"), JSON.stringify(over)).toBeNull();
      expect(calls.filter((c) => c.startsWith("note"))).toEqual([]);
    }
  });

  test("an id of another shape, or none: not asked about; Stripe not answering, or a price this server does not sell Pro at: nothing, the reason in the log with no id", async () => {
    for (const odd of ["cs_test_a1/../../customers/cus_Pia1", "cs_test_", "cs_live_a1;b", "sub_Pia1", "", undefined, ["cs_test_a1"]]) {
      const { q, calls } = billing();
      expect(await returnFrom(q, { id: USER }, odd), String(odd)).toBeNull();
      expect(calls).toEqual([]);
    }
    expect(await returnFrom(billing({ stripe: null }).q, { id: USER }, "cs_test_a1")).toBeNull();
    const log = quiet();
    expect(await returnFrom(billing({}, { session: async () => { throw new Error("Stripe did not answer (TimeoutError)"); } }).q, { id: USER }, "cs_test_a1")).toBeNull();
    const elsewhere = billing({}, { session: session({ subscription: { ...STRIPE_SUB, price: "price_Other" } }) });
    expect(await returnFrom(elsewhere.q, { id: USER }, "cs_test_a1")).toBeNull();
    expect(elsewhere.calls.filter((c) => c.startsWith("note"))).toEqual([]);
    expect(logged(log)).toEqual(["billing: the way back from Stripe's payment page could not be read: Stripe did not answer (TimeoutError)",
      "billing: the way back from Stripe's payment page could not be read: the payment was for a price this server does not sell Pro at"]);
  });
});

describe("the billing page, and back from it (billing/pro.ts, billingPage and readAgain)", () => {
  test("\"Billing and cancelling\": Stripe's billing page for the account's own customer, back to the account page; an account that never paid, or Stripe failing: said", async () => {
    const { q, calls } = billing({ plan: async () => PRO_ROW });
    expect(await billingPage(q)).toEqual({ go: "https://billing.stripe.com/p/session/test_1" });
    expect(calls).toEqual(["who", `portal cus_Pia1 ${SITE}/account?billing portal-<random>`]);
    expect(await billingPage(billing({ who: async () => ({ ok: false, reason: "signed-out" }) }).q)).toBe("signed-out");
    const log = quiet();
    expect(await billingPage(billing().q)).toBe("failed");
    expect(await billingPage(billing({ plan: async () => PRO_ROW }, { portal: async () => { throw new Error("Stripe answered 500 (api_error)"); } }).q)).toBe("failed");
    expect(logged(log)).toEqual(["billing: Stripe's billing page could not be opened: the account has no customer at Stripe", "billing: Stripe's billing page could not be opened: Stripe answered 500 (api_error)"]);
  });

  test("back from it: the subscription read again and written, so that a cancellation or its taking back shows at once; one that is not the account's, or Stripe failing, leaves the row as it was", async () => {
    const { q, calls } = billing({ plan: async () => PRO_ROW }, { subscription: async (id) => ({ ...STRIPE_SUB, id, cancelling: true }) });
    await readAgain(q, { id: USER });
    expect(calls).toEqual([`note ${USER} sub_Pia1 active year true`]);
    const none = billing();
    await readAgain(none.q, { id: USER });
    expect(none.calls).toEqual([`plan ${USER}`]);
    const log = quiet();
    const another = billing({ plan: async () => PRO_ROW }, { subscription: async (id) => ({ ...STRIPE_SUB, id, customer: "cus_Other" }) });
    await readAgain(another.q, { id: USER });
    const down = billing({ plan: async () => PRO_ROW }, { subscription: async () => { throw new Error("Stripe did not answer (TimeoutError)"); } });
    await readAgain(down.q, { id: USER });
    expect([...another.calls, ...down.calls].filter((c) => c.startsWith("note"))).toEqual([]);
    expect(logged(log)).toEqual(["billing: the subscription could not be read again: the subscription is not the account's, or at a price this server does not sell Pro at", "billing: the subscription could not be read again: Stripe did not answer (TimeoutError)"]);
  });
});

describe("the stand-in for Stripe (tools/outside.ts), as the app asks it", () => {
  let stand: StandIns;
  beforeAll(async () => { stand = await startOutside(memoryStore().store); });
  afterAll(async () => { await stand?.close(); });
  afterEach(() => { stand.fail.stripe = undefined; });
  const local = () => { const c = readBillingConfig(stand.env); if (!c?.ok) throw new Error("the stand-in's billing is not one"); return c.config; };
  const way = { success: `${SITE}${BACK.paid}`, cancel: `${SITE}${proPath("year")}` };
  /** A request as the app would not send it: the stand-in's answer, its status and its error. */
  const raw = async (method: string, path: string, { body, headers = {} }: { body?: string; headers?: Record<string, string> } = {}) => {
    const r = await fetch(`${local().url}${path}`, { method, body, headers: { Authorization: `Bearer ${local().key}`, "Stripe-Version": STRIPE_VERSION, ...(body ? { "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `raw-${Math.random()}` } : {}), ...headers } });
    return { status: r.status, error: ((await r.json()) as { error?: { type: string; code?: string; param?: string } }).error };
  };

  test("its configuration is billing's, on this machine, its key made up at its start, its two prices the page's; and the app's own client goes through it from a payment page to Pro, its pages its own", async () => {
    const c = local();
    expect(c.key).toMatch(/^sk_test_[0-9a-f]{32}$/);
    expect(c.pages).toEqual([stand.origin]);
    const stripe = stripeOf(c);
    for (const every of ["year", "month"] as const) expect(priceHolds(await stripe.price(c.prices[every]), every)).toEqual([]);
    const { id, url } = await stripe.checkout({ price: c.prices.year, reference: USER, customer: null, email: "pia@example.com", ...way }, "k-1");
    expect(url).toBe(`${stand.origin}/stripe/pay/${id}`);
    expect(await stripe.session(id)).toMatchObject({ status: "open", paid: "unpaid", reference: USER, customer: null, subscription: null });
    stand.stripe.settle(id, "pay");
    const paid = await stripe.session(id);
    expect(paid).toMatchObject({ status: "complete", paid: "paid", reference: USER, subscription: { status: "active", cancelling: false, price: c.prices.year } });
    // its first item ends a year on
    const year = new Date(); year.setUTCFullYear(year.getUTCFullYear() + 1);
    expect(Math.abs(paid.subscription!.paidUntil.getTime() - year.getTime())).toBeLessThan(60_000);
    // its billing page: cancelled at the period's end, and taken back
    const { url: billingUrl } = await stripe.portal(paid.customer!, `${SITE}${BACK.billing}`, "k-2");
    stand.stripe.bill(billingUrl.split("/").at(-1)!, "cancel");
    expect(await stripe.subscription(paid.subscription!.id)).toMatchObject({ cancelling: true });
    stand.stripe.bill(billingUrl.split("/").at(-1)!, "resume");
    expect(await stripe.subscription(paid.subscription!.id)).toMatchObject({ cancelling: false });
    // the customer reused for the next payment page, and deleted: its subscription cancelled at once, and asked again, done
    await stripe.checkout({ price: c.prices.month, reference: USER, customer: paid.customer, email: "pia@example.com", success: way.success, cancel: `${SITE}${proPath("month")}` }, "k-3");
    await stripe.deleteCustomer(paid.customer!);
    expect(await stripe.subscription(paid.subscription!.id)).toMatchObject({ status: "canceled" });
    await expect(stripe.deleteCustomer(paid.customer!)).resolves.toBeUndefined();
    // nothing it kept of what it was sent holds the key
    expect(JSON.stringify(stand.seen)).not.toContain(c.key);
  });

  test("paid with the payment not yet confirmed: complete, unpaid, its subscription incomplete; left: open as it was", async () => {
    const stripe = stripeOf(local());
    const later = await stripe.checkout({ price: local().prices.month, reference: USER, customer: null, email: "pia@example.com", ...way }, "k-later");
    stand.stripe.settle(later.id, "later");
    expect(await stripe.session(later.id)).toMatchObject({ status: "complete", paid: "unpaid", subscription: { status: "incomplete" } });
    const left = await stripe.checkout({ price: local().prices.month, reference: USER, customer: null, email: "pia@example.com", ...way }, "k-left");
    stand.stripe.settle(left.id, "leave");
    expect(await stripe.session(left.id)).toMatchObject({ status: "open", paid: "unpaid", subscription: null });
  });

  test("an Idempotency-Key: the same key and body, the first answer again; another body, an idempotency_error", async () => {
    const stripe = stripeOf(local()), c = { price: local().prices.year, reference: USER, customer: null, email: "pia@example.com", ...way };
    const first = await stripe.checkout(c, "k-same");
    expect(await stripe.checkout(c, "k-same")).toEqual(first);
    await expect(stripe.checkout({ ...c, price: local().prices.month }, "k-same")).rejects.toThrow(/^Stripe answered 400 \(idempotency_error\)$/);
  });

  test("refuses what the app does not send, in Stripe's shape: no key or another, another version, a POST with no Idempotency-Key, an unknown parameter, a parameter twice, no Stripe Tax, a customer and an address, none, another way back", async () => {
    const pay = (over: Record<string, string | null> = {}) => new URLSearchParams(Object.entries({
      mode: "subscription", "line_items[0][price]": local().prices.year, "line_items[0][quantity]": "1", success_url: way.success, cancel_url: way.cancel,
      client_reference_id: USER, customer_email: "pia@example.com", "automatic_tax[enabled]": "true", ...over,
    }).filter((e): e is [string, string] => e[1] !== null)).toString();
    expect((await raw("POST", "/v1/checkout/sessions", { body: pay() })).status).toBe(200);
    const refused = async (over: Record<string, string | null>) => (await raw("POST", "/v1/checkout/sessions", { body: pay(over) })).error;
    expect(await refused({ "automatic_tax[enabled]": null })).toMatchObject({ type: "invalid_request_error", param: "automatic_tax[enabled]" });
    expect(await refused({ "automatic_tax[enabled]": "false" })).toMatchObject({ param: "automatic_tax[enabled]" });
    expect(await refused({ metadata: "x" })).toMatchObject({ type: "invalid_request_error", code: "parameter_unknown" });
    expect(await refused({ mode: "payment" })).toMatchObject({ param: "mode" });
    expect(await refused({ "line_items[0][quantity]": "2" })).toMatchObject({ param: "line_items[0][quantity]" });
    expect(await refused({ "line_items[0][price]": "price_Other" })).toMatchObject({ code: "resource_missing", param: "line_items[0][price]" });
    expect(await refused({ customer: "cus_Nobody", customer_email: null, "customer_update[address]": "auto" })).toMatchObject({ code: "resource_missing", param: "customer" });
    expect(await refused({ customer: "cus_Nobody" })).toMatchObject({ param: "customer_email" });
    expect(await refused({ customer_email: null })).toMatchObject({ param: "customer" });
    expect(await refused({ success_url: `${SITE}/account?checkout=cs_test_x` })).toMatchObject({ param: "success_url" });
    expect(await refused({ success_url: `${SITE}/elsewhere?checkout={CHECKOUT_SESSION_ID}` })).toMatchObject({ param: "success_url" });
    expect(await refused({ cancel_url: `${SITE}/account` })).toMatchObject({ param: "cancel_url" });
    expect(await refused({ client_reference_id: "x".repeat(201) })).toMatchObject({ param: "client_reference_id" });
    expect(await refused({ "customer_update[address]": "auto" })).toMatchObject({ param: "customer_update[address]" });
    expect((await raw("POST", "/v1/checkout/sessions", { body: `${pay()}&mode=subscription` })).error).toMatchObject({ type: "invalid_request_error" });
    expect((await raw("POST", "/v1/checkout/sessions", { body: pay(), headers: { Authorization: "Bearer sk_test_notTheOne" } })).status).toBe(401);
    expect((await raw("POST", "/v1/checkout/sessions", { body: pay(), headers: { "Stripe-Version": "2025-01-27.acacia" } })).status).toBe(400);
    expect((await raw("POST", "/v1/checkout/sessions", { body: pay(), headers: { "Idempotency-Key": "" } })).error).toMatchObject({ type: "invalid_request_error" });
    expect((await raw("GET", "/v1/checkout/sessions/cs_test_nope")).error).toMatchObject({ code: "resource_missing" });
    expect((await raw("GET", `/v1/prices/${local().prices.year}?expand[]=product`)).error).toMatchObject({ code: "parameter_unknown" });
    expect((await raw("GET", "/v1/customers/cus_Nobody")).status).toBe(404);
    expect((await raw("DELETE", "/v1/customers/cus_Nobody")).error).toMatchObject({ code: "resource_missing" });
    expect((await raw("POST", "/v1/billing_portal/sessions", { body: `customer=cus_Nobody&return_url=${encodeURIComponent(`${SITE}${BACK.billing}`)}` })).error).toMatchObject({ code: "resource_missing" });
  });

  test("asked to fail: an error in Stripe's shape, or no answer at all (the app's own few seconds end that: above)", async () => {
    stand.fail.stripe = 503;
    await expect(stripeOf(local()).price(local().prices.year)).rejects.toThrow(/^Stripe answered 503 \(api_error\)$/);
    stand.fail.stripe = "hang";
    await expect(fetch(`${local().url}/v1/prices/${local().prices.year}`, { headers: { Authorization: `Bearer ${local().key}`, "Stripe-Version": STRIPE_VERSION }, signal: AbortSignal.timeout(300) })).rejects.toThrow();
  });

  test("its pages, for a browser: what they are, buttons and no field to type into; with no app given, they send nobody anywhere", async () => {
    const stripe = stripeOf(local());
    const { url } = await stripe.checkout({ price: local().prices.year, reference: USER, customer: null, email: "pia@example.com", ...way }, "k-page");
    const page = await (await fetch(url)).text();
    expect(page).toContain("<h1>A stand-in for Stripe's payment page, for local checks</h1>");
    expect([...page.matchAll(/<button[^>]*value="([a-z]+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]])).toEqual([["pay", "Pay"], ["later", "Pay, the payment not yet confirmed"], ["leave", "Leave without paying"]]);
    expect(page).not.toMatch(/<input|<textarea|<select|contenteditable/);
    const done = await fetch(url, { method: "POST", body: "do=pay", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    expect([done.status, done.headers.get("location")]).toEqual([200, null]);
    expect(stand.stripe.sessions.get(url.split("/").at(-1)!)).toMatchObject({ status: "complete", payment_status: "paid" });
  });
});
