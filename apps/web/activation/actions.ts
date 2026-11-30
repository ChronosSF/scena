"use server";
// The server actions that record a browser's activation steps (visitor.ts sends them). Each is a
// POST to the studio's own page, which Next.js accepts only from this origin, and each takes what
// it is sent as if anyone had sent it: noteVisit is anyone's, and noteSignIn names the account
// the session is, never one it was sent. The decisions are in note.ts; this file gives them the
// session and the database. docs/adr/0010-try-before-sign-up.md

import { noteStep } from "@scena/db";
import { database } from "../auth/db.ts";
import { authConfig } from "../auth/env.ts";
import { whoIsAsking } from "../auth/server.ts";
import type { StepAnswer } from "./answer.ts";
import { signInStep, visitStep, type StepQueries } from "./note.ts";

const queries = (): StepQueries => ({ who: whoIsAsking, note: (input) => noteStep(database(), input) });

/** A server with no sign-in has no database to record in (the studio sends nothing there), nor one that is set up wrongly. */
function recording(): boolean {
  try { return !!authConfig(); } catch { return false; }
}
const OFF: StepAnswer = { ok: false, reason: "unavailable" };

/** Records the first opening of the studio, or the first change, for the browser that sent its id (a VisitSent). */
export async function noteVisit(sent: unknown): Promise<StepAnswer> {
  return recording() ? visitStep(queries(), sent) : OFF;
}

/** Records the first sign-in from the browser that sent its id (a SignInSent), for the signed-in person. */
export async function noteSignIn(sent: unknown): Promise<StepAnswer> {
  return recording() ? signInStep(queries(), sent) : OFF;
}
