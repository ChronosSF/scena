// The account's queries as this server has them: the session, the database's own (packages/db,
// account.ts), the world outside and email as publishing has them set up (publishing/env.ts),
// Supabase Auth's admin API with the secret key (auth/env.ts), and Stripe as billing has it set up
// (billing/queries.ts). Here, and not in actions.ts, which as
// a "use server" file may export only actions, because the export's route and the nightly job need
// them too. Server code only. docs/adr/0017-legal-and-privacy.md

import "server-only";
import { accountExport, accountsBeingDeleted, accountToDelete, deleteAccount, endHolds, forgetAccount, forgetSubscription, forgetTurns, unpublishPage } from "@scena/db";
import { database } from "../auth/db.ts";
import { authConfig, secretKey } from "../auth/env.ts";
import { endSession, whoIsAsking } from "../auth/server.ts";
import { removeSignIn } from "../auth/supabase.ts";
import { billing } from "../billing/queries.ts";
import { dropAtCloudflare } from "../domains/domains.ts";
import { domainQueries } from "../domains/queries.ts";
import { emailing, publishingOutside } from "../publishing/env.ts";
import type { DeleteQueries, FinishingQueries, FinishQueries } from "./delete.ts";
import type { ExportQueries } from "./export.ts";

/** The sign-in's removal and the account's row's, where this server has sign-in and the secret key. */
function finishing(): FinishQueries {
  // a configuration that is wrong is said where sign-in reads it (auth/server.ts), and removes nothing here
  let config: ReturnType<typeof authConfig> = null;
  try { config = authConfig(); } catch { /* as with none */ }
  const key = secretKey();
  return {
    removeSignIn: config && key ? (id) => removeSignIn(config, key, id) : null,
    forgetAccount: (id) => forgetAccount(database(), id),
  };
}

/** The account's customer deleted at Stripe, which cancels its subscription at once, and then its row: where this server has billing. */
function endingBilling(): DeleteQueries["endBilling"] {
  const stripe = billing();
  return stripe ? async (userId, customer) => { await stripe.api.deleteCustomer(customer); await forgetSubscription(database(), userId); } : null;
}

export const deleteQueries = (): DeleteQueries => ({
  ...finishing(),
  who: whoIsAsking,
  toDelete: (id) => accountToDelete(database(), id),
  unpublish: (input, tell) => unpublishPage(database(), input, tell),
  remove: (input, forget) => deleteAccount(database(), input, forget),
  outside: publishingOutside(),
  endBilling: endingBilling(),
  signOut: endSession,
  mail: emailing(),
  dropDomains: (rows) => dropAtCloudflare(domainQueries(), rows),
});

export const finishingQueries = (): FinishingQueries => ({
  ...finishing(),
  beingDeleted: () => accountsBeingDeleted(database()),
  endHolds: () => endHolds(database()),
  forgetTurns: () => forgetTurns(database()),
});

export const exportQueries = (): ExportQueries => ({
  who: whoIsAsking,
  read: (id) => accountExport(database(), id),
  now: () => new Date(),
});
