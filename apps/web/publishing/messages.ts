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
// (takedown.ts); and of a page reported (sheets Q and R, and email 3): the report page, /admin's
// "Reports" and "Taken down", and the email to the admin (reports.ts). The words the sheets do not
// draw are here too, each put together from drawn words and the app's own, and approved by the
// founder as built on 7 December 2026 ("Approve"). docs/adr/0016-abuse-controls.md

import type { ListedLink, ReportReason, TakeDownReason } from "@scena/db";
import { capital, listed, numberWord } from "@scena/studio/words";
import { at, publicUrl } from "../address/messages.ts";
import { SEND } from "../auth/messages.ts";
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
  /** The link as a message shows it (sheet AH, approved by the founder on 16 December 2026): its heading, and the sentence under the card. */
  sent: "How it looks in a message",
  sentText: "Most apps show your address like this when you send it. The picture is drawn from your page each time you publish.",
  bio: "Put it in your bio",
  steps: [
    { where: "Instagram.", how: "Edit profile, then Links, then Add external link. Paste the address." },
    { where: "TikTok.", how: "Edit profile, then Website. Paste the address." },
  ],
  done: "Done",
  view: "View page",
} as const;

/**
 * The address "Your page is live" hands over, the dialog's and the email's (item 25): the page's own
 * domain while the server last heard it is live there too (sheet AF), else its public address; made
 * from the account's checked handle and what the server said of its page, never from anything typed.
 */
export const handedOver = (address: string, domain: string | null): string => (domain ? `https://${domain}` : publicUrl(address));

/** Said for an answer the person cannot act on but by trying again, whichever the operation (said, revertSaid; and /admin's actions). */
const NO = {
  "signed-out": "You are not signed in any more, so nothing was changed. Sign in again to publish.",
  unavailable: "That could not be done just now, so nothing was changed. Try again in a moment.",
  offline: "There was no connection, so this may not have gone through. Try again once you are back online.",
  unsaved: "Your latest changes are not in your account yet, so nothing was published. Try again once the studio says Saved.",
  "not-set-up": "Publishing is not set up on this server, so nothing was changed.",
} as const;

// in words up to eight, as these sentences have been said since they were approved
const number = (n: number) => capital(numberWord(n, 8));
const counted = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;

/** An address as a row says it: without https:// and www., nor a slash at its end. */
export const readable = (url: string): string => url.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "");

// a validator's path to a link ("links[\"shop\"].description: …"): the row names the link instead
const LINK_PATH = /^(?:links\["[A-Za-z0-9_-]+"\]|notPlaced\[\d+\])\.?/;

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

/**
 * The strip under the top bar while the page is taken down (sheet S): its first sentence, in bold,
 * and the rest. With more than one listed link they are all named, counted as STOPPED counts them.
 */
export const DOWN = {
  lead: (down: Down, now: number) => `Your page was taken down on ${dayOf(down.at, now)}${down.by === "check" ? "." : " and cannot be published:"}`,
  text(down: Down): string {
    if (down.by === "admin") return `${lower(REASONS[down.reason])}. If this is a mistake, reply to the email we sent you.`;
    const one = down.links.length === 1;
    return `${one ? "Its link" : "Its links"} ${listed(down.links.map((l) => l.name))} ${one ? "opens" : "open"} somewhere Google lists as unsafe. Change or remove the ${one ? "link" : "links"}, then publish again.`;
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
  /**
   * Email 3: to the admin, once the report of the page at `address` is kept, the page's `open`th
   * open report; `admin` is /admin's address. What the reporter typed is a stranger's words: on
   * their line, and nothing of them in the subject, which names the page and the reason alone. The
   * reporter's email address is never in it: the database lets it go once the report is settled,
   * and an email would keep it in a mailbox after that (the founder's choice of 8 December 2026,
   * docs/adr/0017-legal-and-privacy.md); /admin shows it while the report is open. The first
   * report of a page says no count: one dismissed before it would make "the first time" untrue. A
   * line with nothing to say (no words) is left out.
   */
  reported(address: string, report: { reason: ReportReason; text: string }, open: number, admin: string): { subject: string; text: string } {
    return {
      subject: `Report: ${at(address)} (${lower(REPORTED[report.reason])})`,
      text: [
        `${at(address)} was reported${open > 1 ? `, for the ${ORDINAL[open - 1]} time` : ""}.`,
        [
          `What is wrong: ${REPORTED[report.reason]}`,
          ...(report.text ? [`What to look at: "${oneLine(report.text)}"`] : []),
        ].join("\n"),
        `Take it down or dismiss the report:\n${admin}`,
      ].join("\n\n"),
    };
  },
} as const;

/** How many times a page was reported, as email 3 counts its open reports (packages/db, REPORT_LIMIT.open is the most there can be). */
const ORDINAL = ["first", "second", "third", "fourth", "fifth"];

/** The four things a visitor can say is wrong with a page (sheet Q), as its choice says them; /admin's row and email 3 say them too. */
export const REPORTED = {
  phishing: "It tries to steal passwords or money",
  impersonation: "It pretends to be someone else",
  illegal: "It shows something illegal or harmful",
  other: "Something else",
} as const satisfies Record<ReportReason, string>;

/** The report page (sheet Q), its form, and what it says once sent. */
export const REPORT = {
  title: "Report a page",
  /** "You are reporting", the address after it, then ".". */
  lead: "You are reporting",
  what: "What is wrong with it?",
  choose: "Choose one",
  look: "What should we look at? (optional)",
  lookPlaceholder: "Which link, and what it asks for",
  /** The counter of the words typed, as the studio's fields count them, with the room the sheet gives it. */
  count: (n: number, max: number) => `${n} / ${max}`,
  email: "Your email address (optional)",
  emailPlaceholder: "you@example.com",
  emailHint: "Only so that we can ask you about this report. The page's owner never sees it.",
  send: "Send report",
  /** The sign-in form's word while its request is on its way. */
  sending: "Sending…",
  noReason: "Choose what is wrong with the page.",
  /** Words past the limit, which only a request the page did not make can send: the validators' own sentence. */
  tooLong: (n: number, max: number) => `${n} characters, the limit is ${max}.`,
  /** An address that is not one: sign-in's sentence. */
  badEmail: SEND.invalid,
  /** The report could not be kept just now (the database did not answer): the studio's sentence for it, for a report. */
  failed: "That could not be done just now, so nothing was sent. Try again in a moment.",
  thanks: "Thank you",
  thanksText: "We look at every report, usually within a day. A page that breaks the rules is taken down.",
  back: (address: string) => `Back to ${at(address)}`,
} as const;

/** How long ago a moment was, as /admin's rows say it: by the minute, then the hour, then "yesterday", then the day. */
function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000), hours = Math.floor(minutes / 60);
  if (minutes < 1) return "under a minute ago";
  if (hours < 1) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return new Date(at).toDateString() === yesterday.toDateString() ? "yesterday" : `on ${dayOf(at, now)}`;
}

/** /admin's two sections (sheet R; cut, and in UTC, by sheet AM): the pages reported, and the pages taken down. */
export const ADMIN = {
  reports: "Reports",
  takenDown: "Taken down",
  /** A section's tally. */
  pages: (n: number) => `${n} ${n === 1 ? "page" : "pages"}`,
  /** Under a section that holds more than it shows: how many it shows, and its control, by how many more that brings. */
  showing: (n: number, of: number) => `Showing the latest ${n} of ${of}.`,
  more: (n: number) => `Show ${n} more`,
  noReports: "No page is reported.",
  noneDown: "No page is taken down.",
  /** How many open reports a page has, and when the latest came. */
  reported: (n: number, latest: number, now: number) => (n === 1 ? `1 report, ${ago(latest, now)}` : `${n} reports, the latest ${ago(latest, now)}`),
  /** The latest report: its reason, in bold; the reporter's words, in quotes; who sent it. */
  reason: (reason: ReportReason) => `${REPORTED[reason]}.`,
  quoted: (text: string) => `"${text}"`,
  from: (email: string) => `From ${email}`,
  /** The take-down's choice before one is chosen, and its name for assistive technology. */
  chooseWhy: "Why it is taken down",
  takeDown: "Take down",
  dismiss: "Dismiss",
  noReason: "Choose why the page is taken down.",
  /** When a page was taken down, in UTC, which it says, and by which of the two. */
  when: (down: Down, now: number) => `${dayAndTime(down.at, now, "UTC")} UTC, ${down.by === "check" ? "by the nightly check" : "by you"}`,
  /** Why, in bold; and what follows it. */
  because: (down: Down) => (down.by === "admin" ? `${REASONS[down.reason]}.` : down.links.length === 1 ? "A link is on Google's list of unsafe sites." : `${number(down.links.length)} links are on Google's list of unsafe sites.`),
  after(down: Down): string {
    if (down.by === "admin") return "It cannot be published until you allow it.";
    const one = down.links.length === 1;
    return [...down.links.map((l) => `${l.name}: ${readable(l.url)}.`), `Its owner can change the ${one ? "link" : "links"} and publish again.`].join(" ");
  },
  allow: "Allow publishing again",
  /** An action that could not be done just now: the studio's sentence. */
  failed: NO.unavailable,
  /** A section that could not be read: the Activation section's sentence, for each. */
  unreadReports: "The reports could not be read just now. Reload the page to try again.",
  unreadDown: "The pages taken down could not be read just now. Reload the page to try again.",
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
