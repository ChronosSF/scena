// What passes between the browser and the server actions that record its activation steps
// (actions.ts): plain data, shared by both sides. The browser names itself by the random id it
// made (visitor.ts), and nothing else: a sign-in's account is the session's, never one it names.
// docs/adr/0010-try-before-sign-up.md

/**
 * The steps anyone may ask to have recorded: the studio opened in a browser for the first time, the
 * first change there, and the browser's arrival at the app by a published page's badge.
 */
export type VisitStep = "opened" | "changed" | "arrived";

/** A step of a visit, for the browser `visitor`. */
export interface VisitSent {
  visitor: string;
  step: VisitStep;
}

/** The first sign-in from the browser `visitor`, for the account the session is. */
export interface SignInSent {
  visitor: string;
}

/**
 * Recorded, or the browser had the step already. `invalid`: what was sent is not a step of a
 * browser; `signed-out` and `unavailable`: no one is signed in, or it could not be recorded just now.
 */
export type StepAnswer = { ok: true } | { ok: false; reason: "invalid" | "signed-out" | "unavailable" };
