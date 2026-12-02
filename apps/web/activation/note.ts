// What the server actions that record a browser's activation steps decide (actions.ts). This file
// is given who is asking and the database package's query rather than a session and a database,
// so that each decision is tested with stand-ins (test/activation.test.ts), as drafts/save.ts is.
//
// - The first two steps, and an arrival by a page's badge, are anyone's: a visitor who has not
//   signed in has no session to give. So nothing sent is trusted beyond its shape, a uuid and one
//   of three words (@scena/db checks both before it asks the database). Their rows name no
//   account, and no session is read for them.
// - A sign-in is the session's: who is asking is read first, before anything sent, and its row
//   names that account and no other. Without a session nothing is written.
// - What stops the first two from being used to fill the table or skew the funnel, and what
//   does not: docs/adr/0010-try-before-sign-up.md.

import type { BrowserStep, Result } from "@scena/db";
import { isObject, whatFailed, type Asking } from "../drafts/save.ts";
import type { StepAnswer, VisitStep } from "./answer.ts";

/** What the decisions need: who is asking, and noteStep of @scena/db on the app's database. */
export interface StepQueries {
  who(): Promise<Asking>;
  note(input: { visitor: string; step: BrowserStep; userId: string | null }): Promise<Result<{ noted: boolean }>>;
}

const VISIT_STEPS: readonly unknown[] = ["opened", "changed", "arrived"] satisfies VisitStep[];

/** Records the first opening of the studio, the first change, or an arrival by a badge, for the browser that sent it: anyone may ask. */
export async function visitStep(q: Pick<StepQueries, "note">, sent: unknown): Promise<StepAnswer> {
  const visitor = isObject(sent) ? sent.visitor : undefined, step = isObject(sent) ? sent.step : undefined;
  if (typeof visitor !== "string" || !VISIT_STEPS.includes(step)) return { ok: false, reason: "invalid" };
  return noted(q, { visitor, step: step as VisitStep, userId: null });
}

/** Records the first sign-in from the browser that sent it, for the account the session is. */
export async function signInStep(q: StepQueries, sent: unknown): Promise<StepAnswer> {
  // First, and before anything sent is read: without a session nothing is written.
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  const visitor = isObject(sent) ? sent.visitor : undefined;
  if (typeof visitor !== "string") return { ok: false, reason: "invalid" };
  return noted(q, { visitor, step: "signed-in", userId: asking.account.id });
}

async function noted(q: Pick<StepQueries, "note">, input: Parameters<StepQueries["note"]>[0]): Promise<StepAnswer> {
  try {
    const written = await q.note(input);
    // the browser had the step already: recorded all the same, as far as it needs to know
    if (written.ok) return { ok: true };
    if (written.reason === "invalid") return { ok: false, reason: "invalid" };
    // the account went away between the session's read and the write
    console.error(`activation: the step was not recorded (${written.reason}): ${written.problems.join("; ")}`);
  } catch (e) {
    console.error(`activation: the step could not be recorded: ${whatFailed(e)}`);
  }
  return { ok: false, reason: "unavailable" };
}
