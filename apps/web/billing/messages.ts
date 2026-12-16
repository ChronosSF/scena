// What /pro and the account page's "Your plan" say (sheet AD, approved by the founder on 12 December
// 2026, "Approve"; tools/out/approved-design/mock-pro.body.html), and what follows the payment (sheet
// AE, approved the same day: the studio's "Made with Scena" row, the email when a renewal's payment
// fails, "Your plan" after the seven days; mock-pro-after.body.html), and, with sheet AF (approved on
// 15 December 2026), the table's address row, the email when Pro ends for an account with a live
// domain and the failed payment's sentence on a domain: sentences from fixed lists, as
// in account/messages.ts, each drawn word to the letter; Pro's prices, which every price the app
// says or asks Stripe for is written from, in one place; and the addresses of /pro, of the ways
// back from Stripe's pages and of the route Stripe sends its events to, plain data a browser's module
// may read. A day is written as the app writes one (address/messages.ts, day; drafts/messages.ts,
// dayOf), on the server, in its time zone, as the account page's other moments are, and in the email
// in UTC, as email 4's are. The words the sheets do not draw are marked "not drawn": item 20's are
// approved by the founder on 12 December 2026 ("Approve"; docs/adr/0021-pro.md, What the founder was
// asked, lists them); item 21's on 15 December 2026 ("Approve", to "Approve item 21's undrawn words
// and states?"; docs/adr/0022-webhooks.md, What the founder was asked, lists them); item 22's on 16
// December 2026 ("Approve", to "Approve item 22's undrawn words and states?";
// docs/adr/0023-domains.md, What the founder was asked, lists them). The checks in tools/ read these
// too.

import { at } from "../address/messages.ts";
import { KEPT_DAYS } from "../domains/messages.ts";
import { dayOf } from "../drafts/messages.ts";

/** How often Pro is paid for: Stripe's recurring.interval. */
export type Every = "year" | "month";

/**
 * Pro's prices, in euro cents, VAT included (sheet AD, "What approving this decides", 1): what the
 * pages say, and what a payment is refused unless Stripe's price is (pro.ts, priceHolds). The Terms
 * say them too, in words dated with the text (legal/texts.ts); a test holds the two the same.
 */
export const PRICES: Record<Every, number> = { year: 6000, month: 700 };

/** Where anyone not signed in is sent from /pro, and back to it once they are (auth/return-to.ts). */
export const PRO_SIGN_IN = "/sign-in?next=%2Fpro";
/** /pro with the choice made, and with the problem said (`failed`): Yearly at /pro, Monthly at /pro?monthly, as the choice's links are. */
export const proPath = (every: Every, failed = false): string => `/pro${every === "month" ? "?monthly" : ""}${failed ? `${every === "month" ? "&" : "?"}failed` : ""}`;
/**
 * Where Stripe sends a browser back to, on this app's origin (billing/pro.ts): the account page with
 * the payment page's id in place of Stripe's literal {CHECKOUT_SESSION_ID}, or told it comes from
 * the billing page; and, left without paying, /pro as it was (proPath). The stand-in for Stripe
 * takes these and no other (tools/outside.ts).
 */
export const BACK = { paid: "/account?checkout={CHECKOUT_SESSION_ID}", billing: "/account?billing" } as const;
/** The route Stripe sends its events to (app/webhooks/stripe/route.ts), the endpoint's address at Stripe being the app's origin and this. */
export const WEBHOOK_PATH = "/webhooks/stripe";

/** Whole euros, as the sheet writes them: "€60". */
const euros = (cents: number): string => `€${cents / 100}`;
/** What the year comes to a month: "€5". */
const yearMonthly = euros(PRICES.year / 12);

/** /pro (sheet AD, "See Pro"). */
export const PRO = {
  title: "Pro",
  /** not drawn: the browser's tab, as the other app pages' ("Stats · Scena") */
  tab: "Pro · Scena",
  lead: "Your page stays as it is. Pro adds to it.",
  /**
   * The table of the two plans, a row only once what it names is built (sheet AD, "What it is made
   * of"): the stats (item 20), "Made with Scena" at the foot (item 21, sheet AE) and the address, with
   * one's own domain (item 22, sheet AF). The address in it is the sheet's example, written as the app
   * writes one.
   */
  head: ["", "Free", "Pro"],
  rows: [["Stats", "7 days of views and clicks", "30 and 90 days, with sites, screens and countries"], ["\"Made with Scena\" at the foot", "Always there", "You choose"], ["Address", at("pia"), "Your own domain too"]],
  free: "Dark mode, reduced motion, the plain list of links and commission status are free for everyone.",
  get: "Get Pro",
  /** The choice, Yearly first (sheet AD, "What approving this decides", 2). */
  every: { year: "Yearly", month: "Monthly" } as Record<Every, string>,
  /** not drawn: the choice's name for assistive technology, as /admin's range is named "Range" */
  everyLabel: "How often you pay",
  price: { year: `${euros(PRICES.year)} a year`, month: `${euros(PRICES.month)} a month` } as Record<Every, string>,
  priceLine: { year: `That is ${yearMonthly} a month. VAT included.`, month: `VAT included. Yearly is ${euros(PRICES.year)}, which is ${yearMonthly} a month.` } as Record<Every, string>,
  go: "Continue to payment",
  note: "You pay on Stripe's page and come back here. You can cancel at any time from your account page; Pro then stays until the end of the time you paid for.",
  /** Stripe could not be reached (or this server has no billing set up): on /pro, after the button. */
  unreached: "Payments could not be reached just now, so nothing was charged. Try again in a moment.",
  back: "Back to your account",
} as const;

/** The account page's "Your plan" (sheet AD), between "Your page" and "Your data". */
export const PLAN = {
  title: "Your plan",
  free: "Free",
  pro: "Pro",
  /** Cancelled: the tally, until the day the time paid for ends. */
  until: (day: string) => `Pro until ${day}`,
  /** The sentence names only what is built (sheet AD, "A row is in the table only once what it names is built"): since item 22, sheet AD's whole. */
  freeText: "Pro adds 30 and 90 days of stats with where your visitors come from, a page without \"Made with Scena\" at its foot, and your own domain.",
  see: "See Pro",
  /** A renewal's payment failed (sheets AD and AE): the problem, during the seven days and after them, and the one button, which opens Stripe's billing page as "Billing and cancelling" does. */
  failed: (failed: string, until: string) => `Your payment on ${failed} did not go through. Pro stays until ${until}; update your card before then.`,
  lapsed: (failed: string, ended: string) => `Your payment on ${failed} did not go through, and Pro ended on ${ended}. Update your card to get it back.`,
  update: "Update your card",
  renews: (day: string) => `Renews on ${day}`,
  billing: "Billing and cancelling",
  billingNote: "Opens Stripe's page, where you change your card, see your invoices or cancel Pro.",
  cancelled: (day: string) => `You cancelled. Your account goes back to Free on ${day}, and nothing more is charged.`,
  /** Back from Stripe's page, paid: once, as news. */
  thanks: "You are on Pro. Thank you.",
  /** Back from Stripe's page, the session complete and its payment not yet paid. */
  confirming: "Your payment is being confirmed. Reload this page in a moment.",
  /** not drawn: "Billing and cancelling" pressed, and Stripe not reached; the drawn sentence, with nothing changed rather than charged */
  billingUnreached: "Payments could not be reached just now, so nothing was changed. Try again in a moment.",
} as const;

/**
 * The studio's "Made with Scena" row, the last of the inspector's "Words" (sheet AE), in the host's
 * words, the studio knowing nothing of plans (StudioProps.badge): the line under the switch on Pro,
 * and on Free, the switch held on, the line and its link to /pro.
 */
export const BADGE = { pro: "The line at the foot of your page.", free: "Always there on Free.", see: "See Pro", to: "/pro" } as const;

/** The time zone the email writes its days in, whatever the server's, as email 4 does (account/messages.ts). */
const EMAIL_ZONE = "UTC";

/**
 * The email when a renewal's payment first fails (sheet AE), plain text, paragraphs apart by an empty
 * line, as the take-downs' are: the day it failed and the day the seven days end, in UTC; the account
 * page's address (`account`, on the app's own origin); for an account with a domain connected, that it
 * keeps working for its 14 days after them (sheet AF); and, for a page that is published, its address.
 */
export function paymentFailedEmail(p: { failed: Date; until: Date; account: string; page: string | null; domain: boolean; now: number }): { subject: string; text: string } {
  const day = (d: Date) => dayOf(d.getTime(), p.now, EMAIL_ZONE);
  return {
    subject: "Your payment for Scena Pro did not go through",
    text: [
      "Hello,",
      `Your payment for Scena Pro on ${day(p.failed)} did not go through.`,
      `Pro stays on until ${day(p.until)}. To keep it, update your card before then:\n${p.account}`,
      `If nothing is paid by then, your account goes back to Free: "Made with Scena" returns to the foot of your page, and your stats go back to the last 7 days. ${p.domain ? `Your domain keeps working for ${KEPT_DAYS} days after that. ` : ""}${p.page ? `Your page stays online at ${at(p.page)}, and nothing in your studio changes.` : "Nothing in your studio changes."}`,
      "If you have a question, reply to this email.",
      "Scena",
    ].join("\n\n"),
  };
}

/**
 * The email when Pro ends for an account whose domain is live (sheet AF), sent once, by the write that
 * set the day it is disconnected (domains/domains.ts, domainFollows), plain text as the others: the
 * domain, the day Pro ended and the day the domain is disconnected, in UTC; /pro on the app's own
 * origin (`pro`); and, for a page that is published, its address (not drawn without one: the sentence
 * the failed payment's email ends that paragraph with, "Nothing in your studio changes.", approved by
 * the founder on 16 December 2026).
 */
export function domainEndsEmail(p: { domain: string; ended: Date; until: Date; pro: string; page: string | null; now: number }): { subject: string; text: string } {
  const day = (d: Date) => dayOf(d.getTime(), p.now, EMAIL_ZONE);
  return {
    subject: `Your domain ${p.domain} works until ${day(p.until)}`,
    text: [
      "Hello,",
      `Pro ended on your account on ${day(p.ended)}.`,
      `Your page is still shown at ${p.domain} until ${day(p.until)}. To keep your domain, get Pro back before then:\n${p.pro}`,
      `After ${day(p.until)} your domain is disconnected. ${p.page ? `Your page stays online at ${at(p.page)}, and nothing in your studio changes.` : "Nothing in your studio changes."}`,
      "If you have a question, reply to this email.",
      "Scena",
    ].join("\n\n"),
  };
}
