"use server";
// Item 25's server action: a press of "Stop these emails" on the page a reminder's link opens, a POST
// to that page, which Next.js accepts only from this origin; it needs no session, its key being what it
// names. The decision is in emails.ts; this file gives it the database (queries.ts).
// docs/adr/0026-onboarding-emails.md

import type { StopState } from "./answer.ts";
import { stopFor } from "./emails.ts";
import { stopQueries } from "./queries.ts";

/** A press of the stop page's one button. */
export async function stopTheEmails(_: StopState, form: FormData): Promise<StopState> {
  return stopFor(stopQueries(), form);
}
