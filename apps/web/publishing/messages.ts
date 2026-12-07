// What the studio says of a signed-in person's published page: the Publish button's three faces,
// "Your page is live" and "This page cannot be published yet", the strip under the top bar when
// the work has moved on from what is published, the inspector's "Page address" hint, the More
// menu's items, the three confirmations, and one sentence for each answer. Sentences from fixed
// lists, as in drafts/messages.ts and address/messages.ts; a moment is written by one function,
// in the person's own time zone (dayAndTime), so these are built in the browser. The checks in
// tools/ read them too. docs/adr/0011-page-revisions.md, docs/adr/0014-publish-pipeline.md
//
// And what is said of a page taken down for abuse (sheets S and T, approved by the founder on 7
// December 2026): the strip and the hint, and the two emails to its owner, which the server sends
// (takedown.ts). docs/adr/0016-abuse-controls.md

import type { ListedLink, TakeDownReason } from "@scena/db";
import { at } from "../address/messages.ts";
import { dayAndTime, dayOf } from "../drafts/messages.ts";
import type { Down, PublishingAnswer } from "./answer.ts";
import type { Stop } from "./rules.ts";

/** The Publish button in the top bar (StudioProps.publish): one button, one width, three faces. */
export const BUTTON = { publish: "Publish", publishing: "Publishing…", published: "Published" } as const;
export type Face = keyof typeof BUTTON;

/** "Your page is live": after a publish, and from the button's "Published" face. */
export const LIVE = {
  title: "Your page is live",
  text: "Anyone with the address can see it now.",
  label: "Your page's address",
  copy: "Copy",
  copied: "Copied",
  bio: "Put it in your bio",
  steps: [
    { where: "Instagram.", how: "Edit profile, then Links, then Add external link. Paste the address." },
    { where: "TikTok.", how: "Edit profile, then Website. Paste the address." },
  ],
  done: "Done",
  view: "View page",
} as const;

const COUNT = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
const number = (n: number) => COUNT[n - 1] ?? String(n);
const counted = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;

/** An address as a row says it: without https:// and www., nor a slash at its end. */
export const readable = (url: string): string => url.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "");

// a validator's path to a link ("links[\"shop\"].description: …"): the row names the link instead
const LINK_PATH = /^links\["[A-Za-z0-9_-]+"\]\.?/;

/** "This page cannot be published yet": one dialog for everything that stops a publish. */
export const STOPPED = {
  title: "This page cannot be published yet",
  close: "Close",
  /** The sentence under the heading when there are rows: how many links, and whether it is Google's list. */
  lead(stops: readonly Stop[]): string {
    const links = new Set(stops.map((s) => s.slot));
    if (links.has(null)) return "Your page needs something first. Nothing was published.";
    if (stops.every((s) => s.kind === "unsafe")) return `${counted(links.size, "link leads", "links lead")} somewhere Google lists as unsafe. Nothing was published.`;
    return `${counted(links.size, "link needs", "links need")} something first. Nothing was published.`;
  },
  /**
   * Under the rows, once, when any row is a link on Google's list: Google's own advisory, which
   * the terms for Web Risk ask a warning taken from its list to carry (sheet N, approved by the
   * founder on 1 December 2026). docs/adr/0014-publish-pipeline.md
   */
  advisory: "Google cannot guarantee that its list is complete and free of errors: some risky sites may not be on it, and some safe sites may be listed in error.",
  /** Whether the advisory is said: when a row is an unsafe link, whatever the other rows are. */
  advised: (stops: readonly Stop[]): boolean => stops.some((s) => s.kind === "unsafe"),
  /** A row: the link's name, in bold, and what is wrong with it; a rule that names no link, its own words. */
  row(stop: Stop): { name: string | null; text: string } {
    switch (stop.kind) {
      case "no-address": return { name: stop.name, text: " has no address to open." };
      case "no-title": return { name: stop.name, text: " has no title." };
      case "unsafe": return { name: stop.name, text: ` opens ${readable(stop.url)}, which Google lists as unsafe. Change or remove it.` };
      case "rule": return stop.name ? { name: stop.name, text: ` ${stop.problem.replace(LINK_PATH, "")}.` } : { name: null, text: `${stop.problem}.` };
    }
  },
} as const;

/** The strip under the top bar, for a published page whose work has moved on (StudioProps.notice). */
export const STRIP = {
  lead: "You have unpublished changes.",
  text: (address: string, published: number, now: number) => `${at(address)} shows the page as published on ${dayAndTime(published, now)}.`,
  short: "Unpublished changes",
  action: "Revert to last published",
  actionShort: "Revert",
} as const;

/** The four reasons the admin takes a page down for (sheet R), as /admin's choice says them; the strip and the email say them in lower case. */
export const REASONS = { phishing: "Phishing or a scam", impersonation: "Impersonation", illegal: "Illegal or harmful content", spam: "Spam" } as const satisfies Record<TakeDownReason, string>;

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
/** The names of the links, in one phrase: "Shop", "Shop and Blog", "Shop, Blog and Instagram". */
const named = (links: readonly ListedLink[]) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(links.map((l) => l.name));

/**
 * The strip under the top bar while the page is taken down (sheet S): its first sentence, in bold,
 * and the rest. With more than one listed link they are all named, counted as STOPPED counts them.
 */
export const DOWN = {
  lead: (down: Down, now: number) => `Your page was taken down on ${dayOf(down.at, now)}${down.by === "check" ? "." : " and cannot be published:"}`,
  text(down: Down): string {
    if (down.by === "admin") return `${lower(REASONS[down.reason])}. If this is a mistake, reply to the email we sent you.`;
    const one = down.links.length === 1;
    return `${one ? "Its link" : "Its links"} ${named(down.links)} ${one ? "opens" : "open"} somewhere Google lists as unsafe. Change or remove the ${one ? "link" : "links"}, then publish again.`;
  },
} as const;

/**
 * Text kept on its line: a line break, or any other control character, in a person's words (a
 * link's name, an address) becomes a space, so that nothing they typed starts a line of its own in
 * an email, nor ends its subject.
 */
export const oneLine = (text: string): string => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ");

/** Where Google's own advisory is, after its sentence, in an email (Web Risk's terms ask a warning taken from its list to say whose it is). */
const ADVISED_BY = "Advisory provided by Google: https://cloud.google.com/web-risk/docs/advisory";

/** The two emails to a page's owner (sheet T), in plain text: paragraphs apart by an empty line. */
export const EMAIL = {
  /** Email 1: after the nightly check took the page at `address` down for `links`, the ones Web Risk listed. */
  checked(address: string, links: readonly ListedLink[]): { subject: string; text: string } {
    const one = links.length === 1;
    return {
      subject: "Your Scena page was taken down: a link is listed as unsafe",
      text: [
        "Hello,",
        `Your page ${at(address)} was taken down today, because ${one ? "one of its links opens an address" : `${lower(number(links.length))} of its links open addresses`} that Google lists as unsafe:`,
        links.map((l) => `  ${oneLine(l.name)}: ${oneLine(l.url)}`).join("\n"),
        `Nothing in your studio has changed. Change or remove the ${one ? "link" : "links"}, press Publish, and your page is back at its address.`,
        // the dialog's own sentence (sheet N), one home for both
        `${STOPPED.advisory} ${ADVISED_BY}`,
        `If you think the ${one ? "link is" : "links are"} listed by mistake, reply to this email.`,
        "Scena",
      ].join("\n\n"),
    };
  },
  /** Email 2: after the admin took the page at `address` down for `reason`. */
  held: (address: string, reason: TakeDownReason): { subject: string; text: string } => ({
    subject: "Your Scena page was taken down",
    text: [
      "Hello,",
      `Your page ${at(address)} was taken down today, because it breaks our rules: ${lower(REASONS[reason])}.`,
      "It cannot be published again for now. Your work is still in your studio.",
      "If you think this is a mistake, reply to this email and tell us why. A person reads every reply.",
      "Scena",
    ].join("\n\n"),
  }),
} as const;

/** The hint under the inspector's "Page address" row, in place of "The link you put in your bio.", once the page has an address. */
export const HINT = {
  draft: "Not published yet.",
  unpublished: "Not published.",
  /** In place of "Not published." while the page is taken down (sheet S). */
  down: (down: number, now: number) => `Taken down on ${dayOf(down, now)}.`,
  published: (published: number, now: number) => `Published on ${dayAndTime(published, now)}.`,
  changed: (published: number, now: number) => `Published on ${dayAndTime(published, now)}. Your changes since then are not published.`,
} as const;

/** The More menu's items while the page is published; "Publish the version before…" only when there is one. */
export const MENU = {
  view: "View published page",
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
  offline: "There was no connection, so this may not have gone through. Try again once you are back online.",
  unsaved: "Your latest changes are not in your account yet, so nothing was published. Try again once the studio says Saved.",
  "not-set-up": "Publishing is not set up on this server, so nothing was changed.",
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
    // a tab that had not heard yet: the strip's own words, which its answer brings up behind the dialog
    case "held": return answer.published.status !== "published" && answer.published.down ? `${DOWN.lead(answer.published.down, now)} ${DOWN.text(answer.published.down)}` : NO.unavailable;
    case "no-earlier": return "There is no earlier version to publish, so nothing was changed.";
    case "no-address": return "Your page needs an address before it can be published.";
    case "stopped": return STOPPED.lead(answer.stops);
    // the page, not the person: a change of address publishes the page again by itself, and so may
    // the version before, each taking a turn as a publish does (packages/db, limits.ts)
    case "limited": return "Your page has been published many times in a short while, so nothing was published. Try again in a few minutes.";
    case "unchecked": return "Your links could not be checked just now, so nothing was published. Try again in a moment.";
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
