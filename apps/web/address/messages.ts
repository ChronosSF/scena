// What the address picker and the inspector's address row say: sentences from fixed lists, as in
// drafts/messages.ts and auth/messages.ts. Each case of the picker's status line has a sentence
// of its own, and the rule's is the scene package's own (HANDLE_RULE), as is the hold's length.
// The checks in tools/ read these too, and the key the picker's "Not now" is kept under, which
// is here so that they read it without the studio's code. docs/adr/0008-handles.md

import { ADDRESS_PREFIX, HANDLE_HOLD_DAYS, HANDLE_RULE } from "@scena/scene";
import type { CheckAnswer, ClaimAnswer } from "./answer.ts";

/** Where this browser notes that the picker was put off (picker.ts, putOff). */
export const LATER_KEY = "scena-web/v1/address-later";

/** An address as a person reads it. */
export const at = (address: string): string => ADDRESS_PREFIX + address;

/**
 * An address as a browser opens it and a person pastes it: the page's own address on the public
 * host, which is ADDRESS_PREFIX's, the one place the site's host is set (docs/adr/0008-handles.md),
 * always https, as the scene package writes it for a published page's own tags too. Made from the
 * checked handle, never from a request.
 */
export { publicUrl } from "@scena/scene";

/**
 * A day, in the person's own time zone (the browser's) and in the words the app writes in:
 * "27 December 2026". The day a hold ends is the day it ends where the person is. `timeZone`, for
 * words that say their zone (email 4, in UTC: account/messages.ts).
 */
export const day = (date: Date, timeZone?: string): string => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", ...(timeZone ? { timeZone } : {}) }).format(date);

/**
 * The first day that is whole from `moment` on, where the person is, as `day` has it: the day after
 * the one the moment falls in, or that day when the moment is its midnight. For words that say on
 * which day something can be done again, so that it can be at any hour of the day they name.
 */
export function wholeDayFrom(moment: Date): Date {
  const start = new Date(moment.getFullYear(), moment.getMonth(), moment.getDate());
  return start < moment ? new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + 1) : start;
}

/** What the status line under the field says, by the kind of answer, for the address it is about. */
export const LINE = {
  /** While the field is empty, as a quiet hint; and for an address against it. */
  rule: `${HANDLE_RULE}.`,
  checking: (address: string) => `Checking ${at(address)}…`,
  free: (address: string) => `${at(address)} is free.`,
  yours: (address: string) => `${at(address)} is your page's address already.`,
  held: (address: string, until: Date) => `${at(address)} is still yours, until ${day(until)}.`,
  reserved: (address: string) => `${at(address)} is kept for the site itself.`,
  taken: (address: string) => `${at(address)} is taken.`,
  "signed-out": "You are not signed in any more, so no address can be chosen here. Sign in again to choose one.",
  /** The check could not be answered; it is asked again by itself (picker.ts). */
  unavailable: "The address could not be checked just now. It is checked again in a moment.",
  /** The claim could not be made; the person tries again. */
  "not-claimed": "Your page's address could not be saved just now. Try again in a moment.",
  /** The check was one too many for now; it is not asked again by itself (picker.ts). */
  limited: "Many addresses have been checked in a short while, so this one was not. Try again in a few minutes.",
  /** The change was one too many for now; `again` is when the page has one again, and the day named is the first on which it has one all day. */
  "not-changed": (again: Date) => `Your page's address has been changed many times lately, so it was not changed. You can change it again on ${day(wholeDayFrom(again))}.`,
  "no-page": "Your page is not in your account yet, so it cannot have an address. Try again once the studio says Saved.",
} as const;

/** After a refusal, before the free ones near it. */
export const FREE_LEAD = "These are free:";

/** The status line's sentence for an answer to the check about `address`. */
export function checkSentence(address: string, answer: CheckAnswer): string {
  if (answer.ok) return answer.state === "held" ? LINE.held(address, answer.until) : LINE[answer.state](address);
  if (!("free" in answer)) return LINE[answer.reason];
  const sentence = answer.reason === "invalid" ? LINE.rule : LINE[answer.reason](address);
  return answer.free.length ? `${sentence} ${FREE_LEAD}` : sentence;
}

/** The status line's sentence for a claim of `address` that was not made. */
export function claimSentence(address: string, answer: Extract<ClaimAnswer, { ok: false }>): string {
  switch (answer.reason) {
    case "invalid": return LINE.rule;
    case "reserved": case "taken": return LINE[answer.reason](address);
    case "unavailable": return LINE["not-claimed"];
    case "limited": return LINE["not-changed"](answer.again);
    default: return LINE[answer.reason];
  }
}

/** Said once the page has its address, and what the one it left does now. */
export function claimed(answer: Pick<Extract<ClaimAnswer, { ok: true }>, "address" | "held">): string {
  const now = `Your page is at ${at(answer.address)} now.`;
  return answer.held ? `${now} ${at(answer.held.address)} leads to it, and stays yours, until ${day(answer.held.until)}.` : now;
}

/** The picker: a first address, or a change of the one the page has. */
export const DIALOG = {
  first: { title: "Choose your page's address", text: "This is the link you put in your bio. You can change it later.", label: "Address", close: "Not now", take: "Use this address" },
  change: { title: "Change your page's address", text: (current: string) => `Your page is at ${at(current)} now.`, label: "New address", close: "Cancel", take: "Change address" },
  /** What happens to the address the page leaves, after it in bold. */
  note: ` will lead to the new address for ${HANDLE_HOLD_DAYS} days, and stays yours for that long. After that someone else can take it.`,
} as const;

/** The inspector's "Page address" row (StudioProps.address). Under an address its hint says whether the page is published (publishing/messages.ts, HINT). */
export const ROW = {
  none: "No address yet",
  noneHint: "Your page needs one before it can be published.",
  signedOut: "Sign in to choose one",
  own: "Not in your account",
  ownHint: "A page on your own drawings stays in this browser. A page on a ready-made scene can have an address.",
  choose: "Choose",
  change: "Change",
  signIn: "Sign in",
} as const;
