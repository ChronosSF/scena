// What billing needs from the environment, checked once, with nothing of Next.js or Node in it so
// that it can be tested (test/billing.test.ts); queries.ts reads process.env through it, and the
// proxy reads where Stripe's pages are from it (paymentPages), for the policy's form-action.
//
// Billing is set up when all four are set: Stripe's secret key, the two prices Pro is sold at, by
// their ids at Stripe, and the signing secret of the endpoint Stripe sends its events to (item 21:
// Pro is sold only where Stripe can tell this server what happened, docs/adr/0022-webhooks.md). None
// of them set: not set up, and a press of "Continue to payment" says payments could not be reached,
// the server's log saying why. Some of them set, a key that is not a secret key, a price that is not
// a price's id, a signing secret that is not one, or an address that is not https: a wrong
// configuration, said in the log by the variables' names, never their values, and no configuration.
// The API's address is Stripe's own by default; a developer's machine and the checks point it at the
// local stand-in (tools/outside.ts), which only plain http on this machine can be, and a live key
// goes to Stripe's own address alone. docs/adr/0021-pro.md

import type { Env } from "../auth/config.ts";
import { address } from "../publishing/config.ts";
import type { Every } from "./messages.ts";

export interface BillingConfig {
  /** Stripe's API (https://api.stripe.com), or the stand-in's on this machine. */
  url: string;
  /** The secret key (sk_test_… or sk_live_…): a bearer token to Stripe, and nothing else. */
  key: string;
  /** The two prices, by their ids at Stripe (price_…). */
  prices: Record<Every, string>;
  /** The signing secret of the endpoint Stripe sends its events to (whsec_…): the key of their signatures' HMAC, and nothing else (webhook.ts). */
  signing: string;
  /** Whether the key is a live one: an event of the other mode is not handled. */
  live: boolean;
  /**
   * The origins of Stripe's own pages, its payment page and its page for billing: where a browser
   * may be sent (stripe.ts, hostedPage), and where a form may lead (csp.ts). Stripe's two for
   * Stripe's API; the stand-in's own for a stand-in.
   */
  pages: readonly string[];
}

/** The variables that must all be set for billing to be set up. */
export const BILLING_VARIABLES = ["SCENA_STRIPE_SECRET_KEY", "SCENA_STRIPE_PRICE_YEAR", "SCENA_STRIPE_PRICE_MONTH", "SCENA_STRIPE_WEBHOOK_SECRET"] as const;

/** Stripe's API, and the hosts of its hosted pages: Checkout's and the Customer Portal's. */
export const STRIPE_API = "https://api.stripe.com";
export const STRIPE_PAGES = ["https://checkout.stripe.com", "https://billing.stripe.com"] as const;

// A secret key: test and sandbox keys begin sk_test_, live ones sk_live_ (Stripe's API reference).
// One way to match, a run of a single class, so linear.
const KEY = /^sk_(?:test|live)_[A-Za-z0-9]{8,255}$/;
/** A price's id at Stripe, here and in an answer (stripe.ts, IDS): written once, in this file, which the proxy imports with nothing of the database. */
export const PRICE = /^price_[A-Za-z0-9]{1,255}$/;
// An endpoint's signing secret, as Stripe's pages on webhooks write it: whsec_, then letters and digits.
const SIGNING = /^whsec_[A-Za-z0-9]{8,255}$/;

/** Billing as the environment sets it up, or null when none of it is set. */
export function readBillingConfig(env: Env): { ok: true; config: BillingConfig } | { ok: false; problems: string[] } | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  if (BILLING_VARIABLES.every((name) => value(name) === "")) return null;
  const problems = BILLING_VARIABLES.filter((name) => value(name) === "").map((name) => `${name} is not set`);
  const key = value("SCENA_STRIPE_SECRET_KEY");
  if (key && !KEY.test(key)) problems.push("SCENA_STRIPE_SECRET_KEY is not a Stripe secret key (sk_test_… or sk_live_…)");
  for (const name of ["SCENA_STRIPE_PRICE_YEAR", "SCENA_STRIPE_PRICE_MONTH"] as const) if (value(name) && !PRICE.test(value(name))) problems.push(`${name} is not a price's id (price_…)`);
  const signing = value("SCENA_STRIPE_WEBHOOK_SECRET");
  if (signing && !SIGNING.test(signing)) problems.push("SCENA_STRIPE_WEBHOOK_SECRET is not an endpoint's signing secret (whsec_…)");
  const url = address("SCENA_STRIPE_URL", value("SCENA_STRIPE_URL") || STRIPE_API, problems);
  const stripes = url === STRIPE_API, live = key.startsWith("sk_live_");
  if (live && !stripes) problems.push(`SCENA_STRIPE_URL must be Stripe's own (${STRIPE_API}) with a live key`);
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    config: { url, key, prices: { year: value("SCENA_STRIPE_PRICE_YEAR"), month: value("SCENA_STRIPE_PRICE_MONTH") }, signing, live, pages: stripes ? STRIPE_PAGES : [new URL(url).origin] },
  };
}

/** Where a form may lead besides this origin (csp.ts): Stripe's pages, where billing is set up; none where it is not. */
export const paymentPages = (env: Env): readonly string[] => { const setup = readBillingConfig(env); return setup?.ok ? setup.config.pages : []; };
