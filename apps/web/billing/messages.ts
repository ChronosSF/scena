// What /pro and the account page's "Your plan" say (sheet AD, approved by the founder on 12 December
// 2026, "Approve"; tools/out/approved-design/mock-pro.body.html): sentences from fixed lists, as in
// account/messages.ts, each drawn word to the letter; Pro's prices, which every price the app
// says or asks Stripe for is written from, in one place; and the addresses of /pro and of the ways
// back from Stripe's pages, plain data a browser's module may read. A day is written as the app writes one
// (address/messages.ts, day), on the server, in its time zone, as the account page's other moments
// are. The words the sheet does not draw are marked "not drawn": each is made from drawn words and
// the app's own, approved by the founder on 12 December 2026 ("Approve"; docs/adr/0021-pro.md, What
// the founder was asked, lists them). The checks in tools/ read these too.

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
   * of"): with item 20 the stats alone. "Made with Scena" at the foot joins with item 21, the address
   * with item 22: ["\"Made with Scena\" at the foot", "Always there", "You choose"], ["Address",
   * "scena.example/pia", "Your own domain too"].
   */
  head: ["", "Free", "Pro"],
  rows: [["Stats", "7 days of views and clicks", "30 and 90 days, with sites, screens and countries"]],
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
  /**
   * not drawn: the sheet's sentence names only what is built (sheet AD, "A row is in the table only
   * once what it names is built"), so with item 20 the stats alone. It grows to the drawn "Pro adds
   * 30 and 90 days of stats with where your visitors come from, a page without "Made with Scena" at
   * its foot, and your own domain." as items 21 and 22 land.
   */
  freeText: "Pro adds 30 and 90 days of stats with where your visitors come from.",
  see: "See Pro",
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
