// Billing as this server has it: the session, the account's row in the database, and Stripe with
// the secret key, the two prices and the endpoint's signing secret, read from the environment once
// (config.ts) and said once in the server's log by the variables' names when they are wrong. Here,
// and not in actions.ts, which as a "use server" file may export only actions, because the account
// page and /pro read the row and the way back from Stripe as they render, the deletion deletes the
// customer (account/queries.ts), Stripe's events come to a route of their own
// (app/webhooks/stripe/route.ts) and the nightly job goes through Pro's ends (app/nightly/route.ts).
// Server code only: nothing a browser loads may import this file (test/boundary.test.ts), the key
// and the signing secret being here. docs/adr/0021-pro.md, docs/adr/0022-webhooks.md

import "server-only";
import { accountOfSubscription, eventHandled, forgetEvents, getPageByUser, getUser, noteSubscription, pagesWithoutBadge, recordLapses, subscriptionOf, thank } from "@scena/db";
import { database } from "../auth/db.ts";
import { authConfig } from "../auth/env.ts";
import { whoIsAsking } from "../auth/server.ts";
import { emailing } from "../publishing/env.ts";
import { readBillingConfig } from "./config.ts";
import type { PlansQueries } from "./nightly.ts";
import type { BillingQueries } from "./pro.ts";
import { stripeOf } from "./stripe.ts";
import type { EventQueries } from "./webhook.ts";

let stripe: BillingQueries["stripe"] | undefined;
let signing: EventQueries["signing"] | undefined;

/** Stripe as the environment sets it up, with the prices Pro is sold at; or null, said once in the log when the configuration is wrong. */
export function billing(): BillingQueries["stripe"] {
  if (stripe === undefined) {
    const setup = readBillingConfig(process.env);
    if (setup && !setup.ok) console.error(`billing: not set up on this server: ${setup.problems.join("; ")}`);
    stripe = setup?.ok ? { api: stripeOf(setup.config), prices: setup.config.prices } : null;
    signing = setup?.ok ? { secret: setup.config.signing, live: setup.config.live } : null;
  }
  return stripe;
}

export const billingQueries = (): BillingQueries => {
  // a configuration that is wrong is said where sign-in reads it (auth/server.ts)
  let site: string | null = null;
  try { site = authConfig()?.siteOrigin ?? null; } catch { /* as with none */ }
  return {
    who: whoIsAsking,
    plan: (id) => subscriptionOf(database(), id),
    note: (id, sub, how) => noteSubscription(database(), id, sub, how),
    thank: (id, subscription) => thank(database(), id, subscription),
    stripe: billing(),
    site,
    now: () => Date.now(),
  };
};

/** For Stripe's events: billing's queries, the signing secret, and `lineBack`, the account's page given its badge back (the route's, from publishing). */
export const eventQueries = (lineBack: EventQueries["lineBack"]): EventQueries => {
  // billingQueries reads the configuration (billing), the signing secret with it
  const q = billingQueries();
  return {
    ...q,
    signing: signing ?? null,
    handled: (id) => eventHandled(database(), id),
    holder: (subscription) => accountOfSubscription(database(), subscription),
    exists: async (id) => (await getUser(database(), id)) !== null,
    emailOf: async (id) => (await getUser(database(), id))?.email ?? null,
    liveAt: async (id) => { const page = await getPageByUser(database(), id); return page?.status === "published" ? page.handle : null; },
    mail: emailing(),
    lineBack,
  };
};

/** For the nightly job's part for Pro (nightly.ts): billing's queries, to read a subscription again from Stripe; `lineBack` the publishing's, or null where it is not set up. */
export const plansQueries = (lineBack: PlansQueries["lineBack"]): PlansQueries => ({
  ...billingQueries(),
  lapses: () => recordLapses(database()),
  forget: () => forgetEvents(database()),
  withoutBadge: () => pagesWithoutBadge(database()),
  lineBack,
});
