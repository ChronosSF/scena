// What the account page says (sheet U), what its deletion asks and answers, the page after it, and
// email 4 (sheet X), approved by the founder on 8 December 2026: sentences from fixed lists, as in
// publishing/messages.ts. A day is written as the app writes days (dayOf, day), a time of day as it
// writes one (timeOf); the page's are written on the server, in its time zone, as /admin's are, and
// email 4's in UTC, which it says ("Add UTC", the founder, 8 December 2026). The words the sheets
// do not draw are here too, each put together from drawn words and the app's own, approved by the
// founder the same day ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 16, lists them). The
// checks in tools/ read these too.

import { HANDLE_HOLD_DAYS } from "@scena/scene";
import { at, day } from "../address/messages.ts";
import { dayOf, timeOf } from "../drafts/messages.ts";
import { ADMIN } from "../publishing/messages.ts";

/** The account page (sheet U), as it opens. */
export const ACCOUNT = {
  title: "Your account",
  /** "Signed in as", the address after it, then ".". */
  signedIn: "Signed in as",
  page: "Your page",
  /** Under the address, once the page has one: whether it is live, and since when. */
  published: (published: number, now: number) => `Published on ${dayOf(published, now)}`,
  notPublished: "Not published.",
  /** In place of the address, while the page has none (or there is no page yet). */
  noAddress: "Your page has no address yet.",
  studio: "Open the studio",
  data: "Your data",
  // "your page's counts for each day" added for item 17 on 11 December 2026, the file holding them now,
  // approved by the founder the same day ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 16);
  // "and its plan" added for item 20, the file holding the account's subscription, approved by the
  // founder with sheet AD on 12 December 2026 ("Approve")
  dataText: "One file with what Scena keeps about you: your account and its plan, your page as you last saved it, each version you published, your page's counts for each day, and what you did when.",
  download: "Download my data",
  /** The export could not be made just now (the database did not answer): the studio's sentence for it, for the file. */
  exportFailed: "Your data could not be gathered just now, so nothing was downloaded. Try again in a moment.",
  remove: "Delete your account",
  /**
   * What a deletion does; the address and its hold only for a page that has an address; for an
   * account on Pro, that Pro ends with it (sheet AD, approved by the founder on 12 December 2026); and
   * for a page with a domain connected, that it goes offline there too and the domain is held with the
   * address (sheet AF, approved on 15 December 2026).
   */
  removeText: (address: string | null, pro = false, domain: string | null = null) => [
    domain ? `Your page goes offline at once, at ${domain} too.` : "Your page goes offline at once.",
    ...(pro ? ["Pro ends at once, and nothing more is charged."] : []),
    "Your work, every version you published and your account are removed from our servers, and you are signed out.",
    ...(address ? [domain
      ? `Your address, ${at(address)}, and your domain are held for ${HANDLE_HOLD_DAYS} days; after that anyone can take them.`
      : `Your address, ${at(address)}, is held for ${HANDLE_HOLD_DAYS} days; after that anyone can take it.`] : []),
    "This cannot be undone.",
  ].join(" "),
  removeOpen: "Delete my account…",
  back: "Back to the studio",
} as const;

/**
 * The export's words for a page's counts of a day beyond the largest kept (packages/db, OTHERS): the
 * views from the day's other sites together, the clicks of its other links together. Added for
 * item 17 on 11 December 2026, with the file's `counts`, and approved by the founder the same day
 * ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 16).
 */
export const COUNTS = { otherSites: "other sites", otherLinks: "other links" } as const;

/** "Delete my account…" pressed: the section asks once more (sheet U). */
export const DELETE = {
  label: "To delete it, type this account's email address",
  go: "Delete my account for good",
  /** While the deletion is on its way: the sign-in form's word for its own, for this one. */
  going: "Deleting…",
  keep: "Keep my account",
  /** Anything typed that is not the account's address, an empty field included. */
  wrong: "That is not this account's address.",
  /** It stopped before the account was deleted (storage, the pointers or the database did not answer); the page may be offline already. */
  unfinished: "Your account could not be deleted just now, though your page may be offline already. Try again in a moment.",
  /** Who is asking could not be told (Supabase Auth or the database did not answer): the studio's sentence. */
  unavailable: ADMIN.failed,
  /** This server cannot remove a sign-in (no secret key), or the files and pointers of a page that was published (no publishing): publishing's sentence for it. */
  notSetUp: "Deleting an account is not set up on this server, so nothing was changed.",
} as const;

/** The page after a deletion (sheet U, "After deleting"). */
export const DELETED = {
  title: "Your account is deleted",
  text: "Your page is offline, and your work and your account are removed from our servers.",
  /** After it, when the studio's work in this browser was the account's, and is removed. */
  here: "The work the studio kept in this browser is removed too.",
  /** The way back, under the card: the home page. */
  back: "Scena",
} as const;

/** The time zone email 4 writes its moments in, whatever the server's, and names after the time. */
const EMAIL_ZONE = "UTC";

/**
 * Email 4 (sheet X), to the deleted account's address, once its deletion has gone through: when, in
 * UTC, which it says; the page's address and the day its hold ends, in UTC too, for a page that had
 * an address; and where to answer. In plain text, paragraphs apart by an empty line, as the others.
 */
export function deletedEmail(email: string, deleted: Date, held: { handle: string; until: Date } | null): { subject: string; text: string } {
  return {
    subject: "Your Scena account was deleted",
    text: [
      `Your Scena account for ${email} was deleted on ${day(deleted, EMAIL_ZONE)} at ${timeOf(deleted, EMAIL_ZONE)} ${EMAIL_ZONE}.`,
      held
        ? `Your page, ${at(held.handle)}, is offline, and your work and every version you published are removed from our servers. The address is held until ${day(held.until, EMAIL_ZONE)}; after that anyone can take it.`
        : "Your page is offline, and your work and every version you published are removed from our servers.",
      "If this was not you, reply to this email.",
      "Scena",
    ].join("\n\n"),
  };
}
