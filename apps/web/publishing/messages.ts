// What the studio says of a signed-in person's published page: the strip under the top bar when
// the work has moved on from what is published, the inspector's "Page address" hint, the More
// menu's items, the three confirmations, and one sentence for each answer. Sentences from fixed
// lists, as in drafts/messages.ts and address/messages.ts; a moment is written by one function,
// in the person's own time zone (dayAndTime), so these are built in the browser. The checks in
// tools/ read them too. docs/adr/0011-page-revisions.md

import { at } from "../address/messages.ts";
import { dayAndTime } from "../drafts/messages.ts";
import type { PublishingAnswer } from "./answer.ts";

/** The strip under the top bar, for a published page whose work has moved on (StudioProps.notice). */
export const STRIP = {
  lead: "You have unpublished changes.",
  text: (address: string, published: number, now: number) => `${at(address)} shows the page as published on ${dayAndTime(published, now)}.`,
  short: "Unpublished changes",
  action: "Revert to last published",
  actionShort: "Revert",
} as const;

/** The hint under the inspector's "Page address" row, in place of "The link you put in your bio.", once the page has an address. */
export const HINT = {
  draft: "Not published yet.",
  unpublished: "Not published.",
  published: (published: number, now: number) => `Published on ${dayAndTime(published, now)}.`,
  changed: (published: number, now: number) => `Published on ${dayAndTime(published, now)}. Your changes since then are not published.`,
} as const;

/** The More menu's items while the page is published; the first only when there is a version before the live one. */
export const MENU = {
  before: "Publish the version before…",
  unpublish: "Unpublish…",
} as const;

/** The three confirmations, in the studio's dialog style (app/studio/PublishingDialog.tsx). */
export const CONFIRM = {
  cancel: "Cancel",
  revert: {
    title: "Go back to the published page?",
    text: (published: number, now: number) => `The studio opens the page as it was published on ${dayAndTime(published, now)}. Your changes since then are set aside in this browser, where you can save them as files, until you discard them.`,
    go: "Revert to last published",
  },
  before: {
    title: "Publish the version before?",
    text: (address: string, before: number, live: number, now: number) => `${at(address)} will show the page as published on ${dayAndTime(before, now)}, in place of the one from ${dayAndTime(live, now)}. What is open in the studio stays as it is.`,
    go: "Publish that version",
  },
  unpublish: {
    title: "Unpublish your page?",
    text: (address: string) => `${at(address)} will show a quiet "nothing here yet" page until you publish again. The address stays yours, and what is open in the studio stays as it is.`,
    go: "Unpublish",
  },
} as const;

/** The first sentence of the studio's dialog for set-aside work, for the changes "Revert to last published" set aside. */
export const REVERTED_ASIDE = "These are the changes you had made since your page was last published, set aside when you went back to the published page.";

/** Said for an answer the person cannot act on but by trying again, whichever the operation. */
const NO = {
  "signed-out": "You are not signed in any more, so nothing was changed. Sign in again to publish.",
  unavailable: "That could not be done just now, so nothing was changed. Try again in a moment.",
} as const;

/** Said when the published page is not the one the person was shown: another tab or device changed it. */
const ELSEWHERE = "What is published changed in another tab or on another device, so nothing was changed. The studio shows what is published now.";

export type Operation = "publish" | "unpublish" | "before";

/** The one sentence said for an operation's answer, on the page at `address`. */
export function said(operation: Operation, answer: PublishingAnswer, address: string, now: number): string {
  if (answer.ok) {
    const p = answer.published;
    switch (operation) {
      case "publish": return answer.changed ? `Your page is published at ${at(address)}.` : "Your page is published as it is already: nothing has changed since.";
      case "unpublish": return answer.changed ? `Your page is unpublished. ${at(address)} stays yours.` : "Your page is not published, so there was nothing to unpublish.";
      case "before": return p.status !== "published" ? ELSEWHERE : `${at(address)} shows the page as published on ${dayAndTime(p.at, now)}${answer.changed ? " now" : " already"}.`;
    }
  }
  switch (answer.reason) {
    case "moved": return operation === "publish" ? "Your page was saved from another tab or device since you looked, so nothing was published." : ELSEWHERE;
    case "no-earlier": return "There is no earlier version to publish, so nothing was changed.";
    case "no-address": return "Your page needs an address before it can be published.";
    case "no-page": return "Your page is not in your account yet, so nothing is published.";
    case "unverified": return "Your email address is not confirmed yet, so your page cannot be published. Sign in with a code sent to it, and it is.";
    default: return NO[answer.reason];
  }
}

/** What "Revert to last published" came to (drafts/autosave.ts, revert). */
export type Reverted = "reverted" | "same" | "moved" | "not-published" | "refused" | "unopenable" | "signed-out" | "unavailable";

/** The one sentence said once "Revert to last published" has an answer; `published` is when the page it went back to was published. */
export function revertSaid(outcome: Reverted, published: number, now: number): string {
  switch (outcome) {
    case "reverted": return `The studio has the page as published on ${dayAndTime(published, now)}. Your changes since then are set aside in this browser: the More menu has them, under Saved work that did not open.`;
    case "same": return "Your page is as published already, so nothing was set aside.";
    case "moved": return "What is published changed in another tab or on another device, so nothing was reverted. The studio shows what is published now.";
    case "not-published": return "Your page is not published any more, so nothing was reverted.";
    case "refused": return "Not reverted: this browser already keeps other work aside, which going back would lose. Download or discard that work first (the More menu, Saved work that did not open), then go back.";
    case "unopenable": return "Not reverted: the published page does not open in this version of the studio. Your work stays as it is.";
    default: return NO[outcome];
  }
}
