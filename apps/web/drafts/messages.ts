// What the studio's save indicator says for a signed-in person, and what they are told when a
// save to their account does not go as it should: sentences from fixed lists, as in
// auth/messages.ts. A refusal's problems are the scene package's validators' own messages
// (packages/db, checkDraft), shown after the sentence that introduces them.
//
// The words are always true. Only "saved" says the work is in the account, and it is shown
// only once the server has said so for the work that is open; every other state says where
// the work is (this browser) and what happens next. docs/adr/0007-server-autosave.md

/**
 * Where this browser keeps the record beside the studio's saved work (autosave.ts, InStep): here,
 * as the address picker's key is in address/messages.ts, so that what reads it without the
 * autosave's code can (the page after an account's deletion, account/here.ts).
 */
export const RECORD_KEY = "scena-web/v1/account-draft";

/**
 * The studio's SaveWords (packages/studio/src/host.ts), written out here so that this list has
 * no import of the studio, and the checks in tools/ can read it. autosave.ts hands these to the
 * studio, so a difference between the two fails the type check there.
 */
interface SaveWords {
  state: string;
  tone: "done" | "local" | "busy" | "warn";
  short: string;
  tip: string;
  room?: readonly string[];
}

// The two routine words take turns with every save, so each keeps the other's room: the
// indicator is as wide for both, and the top bar does not move.
const ROUTINE = ["Saving…", "Saved"] as const;

/** The save indicator's words, by state. `state` is what the checks read (data-saving). */
export const WORDS = {
  saving: { state: "saving", tone: "busy", short: "Saving…", tip: "Saving to your account…", room: ROUTINE },
  saved: { state: "saved", tone: "done", short: "Saved", tip: "Saved to your account.", room: ROUTINE },
  offline: {
    state: "offline", tone: "warn", short: "Offline, retrying",
    tip: "Not saved to your account yet: the studio cannot reach the server. Your work is saved in this browser, and the studio keeps trying.",
  },
  retrying: {
    state: "retrying", tone: "warn", short: "Not saved, retrying",
    tip: "Not saved to your account yet: the server could not save it just now. Your work is saved in this browser, and the studio keeps trying.",
  },
  "own-scene": {
    state: "own-scene", tone: "local", short: "Saved in this browser",
    tip: "Saved in this browser only. A page on your own drawings is not saved to your account yet; a page on a ready-made scene is.",
  },
  "signed-out": {
    state: "signed-out", tone: "local", short: "Saved in this browser",
    tip: "Saved in this browser only: you are not signed in any more, so it is not saved to your account. Sign in again to save it there.",
  },
  behind: {
    state: "behind", tone: "warn", short: "Changed elsewhere",
    tip: "This page was saved from another tab or device, and that version is the one in your account now. This tab does not have its changes. If you edit here, this tab's version replaces it; reload to work on the saved one.",
  },
  outdated: {
    state: "outdated", tone: "warn", short: "Reload to save",
    tip: "Not saved to your account: the studio was updated while this tab was open, and this tab can no longer save there. Your work is saved in this browser. Reload the page, and it is saved to your account again.",
  },
  "held-aside": {
    state: "held", tone: "warn", short: "Not saved",
    tip: "Not saved to your account: your account has another version of this page, and this browser already keeps other work aside, which opening it would lose. Download or discard that work (the More menu, \"Saved work that did not open\"), then reload.",
  },
  "held-unopenable": {
    state: "held", tone: "warn", short: "Not saved",
    tip: "Not saved to your account: your account's version of this page does not open in this version of the studio, so nothing is saved over it. Your work is saved in this browser.",
  },
} as const satisfies Record<string, SaveWords>;

export type WordsKey = keyof typeof WORDS;

/** The lead of the indicator's sentence when the server refused the draft; the problems follow it. */
export const REFUSED_LEAD = "Not saved to your account: the server did not accept this version. Your work is saved in this browser. Change this, and it is saved again:";

/** The indicator when the server refused the draft, with the validators' messages after the lead. */
export function refusedWords(problems: readonly string[]): SaveWords {
  return { state: "refused", tone: "warn", short: "Not saved", tip: [REFUSED_LEAD, ...problems].join(" ") };
}

/**
 * Said once, as a toast and in the studio's live region, when it happens. The indicator itself
 * is not a live region (packages/studio, TopBar.tsx), so every state that warns is said here as
 * it begins, and the routine ones ("Saving…", "Saved", "Saved in this browser") are not said.
 */
export const NOTICES = {
  offline: WORDS.offline.tip,
  retrying: WORDS.retrying.tip,
  outdated: WORDS.outdated.tip,
  "held-aside": WORDS["held-aside"].tip,
  "held-unopenable": WORDS["held-unopenable"].tip,
  replaced: "Saved to your account. It replaced a version saved from another tab or device, which this tab did not have.",
  behind: "This page was just saved from another tab or device, and this tab does not have those changes. Reload to work on the saved version; if you edit here, this tab's version replaces it.",
  "signed-out": "You are not signed in any more, so your work is saved in this browser only. Sign in again to save it to your account.",
  /**
   * The first sentence of the studio's dialog for work set aside (the More menu), when the
   * account's page opened in its place: the person was asked which to keep, and kept the
   * account's or decided later (KEEP).
   */
  "set-aside": "This is the work that was in this browser when the page in your account opened in its place.",
  /** The same, when the person chose the work in this browser, and the account's page was set aside for it. */
  kept: "This is the page that was in your account: you chose to keep the work in this browser in its place.",
  /** The work set aside could not be opened when it was chosen (another tab discarded it, say). */
  "not-kept": "The work that was in this browser could not be opened, so the page in your account stays open. If it is still kept here, the More menu has it: Saved work that did not open.",
  /** Said once, at the first save that makes the account's page from work that was in this browser at sign-in. */
  made: (email: string) => `This page is now saved to your account, ${email}.`,
} as const;

/** The strip under the studio's top bar for a visitor who is not signed in, once they have changed something. */
export const BAR = {
  lead: "Your page is saved in this browser only.",
  text: "Sign in to keep it in your account and publish it.",
  short: "In this browser only",
  action: "Sign in to save and publish",
  actionShort: "Sign in to save",
} as const;

/** The question of which version to keep, when the account has a page and this browser other work on it. */
export const KEEP = {
  title: "Which version do you want to keep?",
  text: "Your account has a page, and this browser has other work on it.",
  account: "The page in your account",
  here: "The work in this browser",
  note: "The other one is set aside in this browser, where you can save it as files, until you discard it.",
  later: "Decide later",
} as const;

/** A moment's time of day, "14:02", in the time zone it is written in, or in `timeZone`; the one way the app writes one (email 4 says when an account was deleted with it, in UTC). */
export const timeOf = (d: Date, timeZone?: string): string => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) }).format(d);

/**
 * A day, in the person's own time zone (the browser's) or `timeZone`, and in the words the app writes
 * in: "24 November", or "24 November 2025" in a year other than this one (publishing/messages.ts says
 * when a page was taken down with it; billing/messages.ts, a failed payment's email, in UTC).
 */
export function dayOf(at: number, now: number, timeZone?: string): string {
  const zone = timeZone ? { timeZone } : {}, year = (t: number) => new Intl.DateTimeFormat("en-GB", { year: "numeric", ...zone }).format(t);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(year(at) === year(now) ? {} : { year: "numeric" }), ...zone }).format(at);
}

/**
 * A moment with its day, as dayOf says the day: "24 November, 14:02", or "24 November 2025, 14:02"
 * in a year other than this one; in the person's own time zone, or in `timeZone`. The one way the
 * studio's host writes a moment (publishing/messages.ts says when a page was published with it, and
 * /admin when one was taken down, in UTC).
 */
export function dayAndTime(at: number, now: number, timeZone?: string): string {
  return `${dayOf(at, now, timeZone)}, ${timeOf(new Date(at), timeZone)}`;
}

/** A moment as the question says it: "today, 10:41", or as dayAndTime says it on any other day. */
export function moment(at: number, now: number): string {
  const d = new Date(at);
  return d.toDateString() === new Date(now).toDateString() ? `today, ${timeOf(d)}` : dayAndTime(at, now);
}

/** One version's line under its choice: the name on the page, its links, and when it was saved or changed, where that is known. */
export function versionLine(v: { name: string; links: number; at: number | null }, done: "saved" | "changed", now: number): string {
  const links = v.links === 0 ? "no links" : v.links === 1 ? "1 link" : `${v.links} links`;
  return [v.name, links, ...(v.at === null ? [] : [`${done} ${moment(v.at, now)}`])].join(" · ");
}

/** What is said when the server refused the draft: the validators' messages, after a fixed sentence. */
export const refusedNotice = (problems: readonly string[]): string => ["Not saved to your account.", ...problems].join(" ");
