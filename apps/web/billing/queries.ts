// Billing as this server has it: the session, the account's row in the database, and Stripe with
// the secret key and the two prices, read from the environment once (config.ts) and said once in
// the server's log by the variables' names when they are wrong. Here, and not in actions.ts, which
// as a "use server" file may export only actions, because the account page and /pro read the row and
// the way back from Stripe as they render, and the deletion deletes the customer (account/queries.ts).
// Server code only: nothing a browser loads may import this file (test/boundary.test.ts), the key
// being here. docs/adr/0021-pro.md

import "server-only";
import { noteSubscription, subscriptionOf } from "@scena/db";
import { planOf, type Plan } from "../account/plan.ts";
import { database } from "../auth/db.ts";
import { authConfig } from "../auth/env.ts";
import { whoIsAsking } from "../auth/server.ts";
import { readBillingConfig } from "./config.ts";
import type { BillingQueries } from "./pro.ts";
import { stripeOf } from "./stripe.ts";

let stripe: BillingQueries["stripe"] | undefined;

/** Stripe as the environment sets it up, with the prices Pro is sold at; or null, said once in the log when the configuration is wrong. */
export function billing(): BillingQueries["stripe"] {
  if (stripe === undefined) {
    const setup = readBillingConfig(process.env);
    if (setup && !setup.ok) console.error(`billing: not set up on this server: ${setup.problems.join("; ")}`);
    stripe = setup?.ok ? { api: stripeOf(setup.config), prices: setup.config.prices } : null;
  }
  return stripe;
}

/** The plan the account is on now, from its row alone: the stats page's and /pro's, which read nothing else of billing. */
export const planNow = async (userId: string): Promise<Plan> => planOf(await subscriptionOf(database(), userId), Date.now());

export const billingQueries = (): BillingQueries => {
  // a configuration that is wrong is said where sign-in reads it (auth/server.ts)
  let site: string | null = null;
  try { site = authConfig()?.siteOrigin ?? null; } catch { /* as with none */ }
  return {
    who: whoIsAsking,
    plan: (id) => subscriptionOf(database(), id),
    note: (id, sub) => noteSubscription(database(), id, sub),
    stripe: billing(),
    site,
    now: () => Date.now(),
  };
};
