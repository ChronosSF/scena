// Item 25's queries as this server has them: the database's (packages/db, onboard.ts), the email
// service and the app's origin. Server code only (test/boundary.test.ts).
// docs/adr/0026-onboarding-emails.md

import "server-only";
import { claimEmail, dueEmails, emailSent, emailsByKey, stopEmails, unclaimEmail } from "@scena/db";
import { database, emailOf } from "../auth/db.ts";
import { newKey } from "../link-key.ts";
import { emailingWithLinks } from "../publishing/env.ts";
import type { LiveQueries, RemindQueries, StopQueries } from "./emails.ts";

/**
 * Sending, with the account's own address; or, on a server with no email service or no origin of its
 * own for the links, why none can be sent there (none is, rather than one written as sent that went
 * nowhere, as the question's, gate/queries.ts).
 */
export function remindQueries(): { q: LiveQueries & RemindQueries } | { why: string } {
  const ready = emailingWithLinks();
  if ("why" in ready) return ready;
  return { q: {
    claim: (row) => claimEmail(database(), row),
    sent: (row) => emailSent(database(), row),
    unclaim: (row) => unclaimEmail(database(), row),
    due: (limit) => dueEmails(database(), limit),
    emailOf, newKey, ...ready,
  } };
}

/** The same for a sign-in's welcome and a publish's "Your page is live", where a server that sends none says nothing at each. */
export const sendQueries = (): (LiveQueries & RemindQueries) | null => { const r = remindQueries(); return "q" in r ? r.q : null; };

export const stopQueries = (): StopQueries => ({ find: (keySha256) => emailsByKey(database(), keySha256), stop: (keySha256) => stopEmails(database(), keySha256) });
