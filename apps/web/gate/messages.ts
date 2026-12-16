// What a person reads of item 23b (sheet AG, approved by the founder on 16 December 2026): the
// studio's strip that offers the list of people waiting to publish their own drawings, and the page
// the one question's link opens. Every word is the sheet's, to the letter, but those marked "not
// drawn": each is put together from the sheet's words and the app's own, and the founder approved
// them on 16 December 2026 ("Approve", to "Approve item 23b's undrawn words and states?";
// docs/adr/0024-gate-numbers.md, The words and states the sheet does not draw). No import of the
// database: the studio's strip and the question's form are in the browser. /admin's words are in
// numbers.ts, the email's in question.ts.

import type { Answer } from "@scena/db";

/** The studio's strip on a page of one's own drawings (sheet AG), and the account page's line for someone on the list. */
export const LIST = {
  lead: "A page on your own drawings cannot be published yet.",
  /** Signed in: the offer and its button. */
  text: "We can email you when it can.",
  join: "Tell me when it can",
  /** After the press: on the list, with the account's own address, and the way off it (quiet). */
  joined: "You are on the list.",
  joinedText: (email: string) => `We will email ${email} when a page on your own drawings can be published.`,
  leave: "Leave the list",
  /** Not signed in, once they have changed something, in the sign-in strip's place. */
  signInText: "Sign in and we can email you when it can.",
  signIn: "Sign in",
  /** not drawn (approved on 16 December 2026): the press did not go through (the server did not answer, or the session had ended), said as the studio says its problems */
  joinFailed: "You could not be put on the list just now. Try again in a moment.",
  leaveFailed: "You could not be taken off the list just now. Try again in a moment.",
} as const;

/** The page the email's link opens (sheet AG). */
export const QUESTION = {
  title: "How would you feel if you could no longer use Scena?",
  /** The three buttons, one under another, in this order. */
  answers: { very: "Very disappointed", somewhat: "Somewhat disappointed", not: "Not disappointed" } satisfies Record<Answer, string>,
  thanks: "Thank you.",
  /** After a press: the answer named in lower case. */
  answered: (answer: Answer) => `Your answer: ${QUESTION.answers[answer].toLowerCase()}. Opening the link again lets you change it.`,
  /** A link that is not one, or whose account is gone. */
  gone: "This link does not work any more.",
  goneText: "There is nothing to do: thank you all the same.",
  /** The email's subject; and, not drawn (approved on 16 December 2026), the page's name in the browser's tab, whatever it shows */
  subject: "One question about Scena",
  /** not drawn (approved on 16 December 2026): a press that could not be recorded just now (the database did not answer), above the buttons, said as the app says its problems */
  failed: "Your answer could not be recorded just now. Try again in a moment.",
} as const;
