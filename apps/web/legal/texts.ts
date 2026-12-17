// The Privacy and Terms pages' words: one home for each text, drawn by app/_ui/LegalPage.tsx at
// /privacy and /terms (sheet V). Each is its draft to the letter (tools/out/approved-design,
// legal-privacy.md and legal-terms.md, approved by the founder on 8 December 2026, the Privacy
// draft with the five sentences corrected that day, and its two on the download after item 12b's
// export, "Add two, say the third"), without the note at its top; the words in
// brackets are given: the date the text last changed (`updated`, beside it), the age (16) and the
// law (Italian), which a lawyer is to read; who runs Scena and where privacy requests go are the
// operator's details (operator.ts), said in brackets while they are missing. The Privacy draft's
// line on where each company keeps the data is left out until the accounts exist. The hosts are
// the drafts' examples (scena.example, app.scena.example), written as they are and listed by
// `pnpm legal` until the real ones replace them. The pages as built, the words a missing detail
// is said with here and `pnpm legal`'s line for the details were approved by the founder on 8
// December 2026 ("Approve"); its words for the hosts came after (docs/adr/0017-legal-and-privacy.md,
// Decision 9). The Privacy text's sentence on what a published page counts (item 15, the page's
// beacons) was added on 9 December 2026 and approved by the founder on 10 December 2026
// ("Approve"). For item 16 (the counts kept in Cloudflare's Analytics Engine, with the country),
// three sentences were changed and one added on 10 December 2026, and approved by the founder the
// same day ("Approve"): what a page notes with its counts, that the servers work out the country,
// Cloudflare's part, and how long the counts are kept. For item 17 (each day's totals kept in the
// database after the counts are gone), the line on how long the counts are kept was changed on 11
// December 2026, with the date, and approved by the founder the same day ("Approve"). For item 18
// (the stats page, where an owner sees the counts), one sentence was added on 11 December 2026, the
// date staying that day, and approved by the founder the same day ("Approve"). For item 19b (a
// published page's two times, for Gate 1's speed), one sentence was added and three lines changed on
// 11 December 2026, the date staying that day, approved by the founder the same day with sheet AC
// ("Approve", to "Approve item 19b's design (sheet AC) and its Privacy wording?"). For item 20 (Pro,
// paid for on Stripe's page), the founder approved with sheet AD on 12 December 2026 ("Approve") the
// words of both texts in the sheet's table: on the Privacy page, a paragraph added on paying and what
// is kept, Stripe's paragraph under the list of companies, and the plan and Stripe's records in how
// long things are kept; in the Terms, "Free and Pro" for "The free plan" (without its sentence on a
// failed payment, which item 21 adds with the code that makes it true) and Pro's end with the
// account; each text's date the day of the approval. In item 20's review the same day one sentence
// was added on the Privacy page, that Stripe is given the email address to open its page, approved by
// the founder the same day ("Approve", to "Approve item 20's undrawn words and the added Privacy
// sentence?"), the date staying that day. For item 22 (a domain of one's own), the founder approved
// with sheet AF on 15 December 2026 ("Approve") the words of both texts in the sheet's table: in the
// Terms, the domain's 14 days in "Free and Pro" and its hold in "Your page's address"; on the
// Privacy page, the record and the domain given to Cloudflare, Cloudflare's part, and the domain's
// hold after a deletion; each text's date the day of the approval. For item 25 (the onboarding
// emails), the founder approved with sheet AI on 17 December 2026 ("Approve") three sentences on the
// Privacy page, after the one question's, and its date the same day. A sentence that changes here changes its test (test/legal.test.ts) and its date, and every sentence of the
// Privacy text is to be true of the code: docs/adr/0017-legal-and-privacy.md has the table.

import { OPERATOR, type Operator } from "./operator.ts";

/** One of the operator's details, where a sentence names it: who runs Scena, or where to write about one's data. */
export interface Detail { detail: "runBy" | "writeTo" }
/** A paragraph, or an item of a list: its words, with the operator's details where the draft has them in brackets. */
export type Words = string | readonly (string | Detail)[];
/** A section's part: a paragraph, or a list. */
export type Block = Words | { list: readonly Words[] };

export interface LegalText {
  /** The page's title, and its name in the browser's tab. */
  title: string;
  /** The day the text last changed, as the page says it ("Last updated on …"). */
  updated: string;
  /** "In short": the three things that matter most. */
  short: readonly string[];
  sections: readonly { heading: string; body: readonly Block[] }[];
}

const RUN_BY: Detail = { detail: "runBy" }, WRITE_TO: Detail = { detail: "writeTo" };

export const PRIVACY: LegalText = {
  title: "Privacy",
  // changed for item 17 from "10 December 2026", with the line on the counts below, approved by the founder on 11 December 2026 ("Approve");
  // for item 20 (Pro) from "11 December 2026", with the three places below, approved by the founder with sheet AD on 12 December 2026 ("Approve");
  // for item 22 (a domain of one's own) from "12 December 2026", with the three places below, approved by the founder with sheet AF on 15 December 2026 ("Approve");
  // for item 23b (Gate 1's list and question) from "15 December 2026", with the two sentences below, approved by the founder with sheet AG on 16 December 2026 ("Approve");
  // for item 25 (the onboarding emails) from "16 December 2026", with the three sentences below, approved by the founder with sheet AI on 17 December 2026 ("Approve")
  updated: "17 December 2026",
  short: [
    "A published page sets no cookies and keeps nothing about who visits it.",
    "For an account we keep your email address, your page, and the few things signing in needs.",
    "You can download your data, or delete your account, at any time from your account page.",
  ],
  sections: [
    { heading: "Who is responsible", body: [
      ["Scena is run by ", RUN_BY, ". For anything about your data, write to ", WRITE_TO, "."],
    ] },
    { heading: "Visitors of a published page", body: [
      // "The page's owner sees these counts added up: …" added for item 18 (the stats page) on 11 December 2026, approved by the founder the same day ("Approve");
      // "It also times how long it took to appear …" added for item 19b (a page's two times) the same day, approved by the founder the same day ("Approve", sheet AC)
      "A page at scena.example sets no cookies, stores nothing in your browser, and does not record your IP address or anything else that could tell you from another visitor. It does count how often it is seen and which of its links are followed, noting with each only the country you are in and, with each view, the site you came from (not the page you were on) and the rough size of your screen: a phone's, a tablet's or larger. The page's owner sees these counts added up: by day, and by link, site, size of screen and country. It also times how long it took to appear and how long it took to respond to you, and sends us those two times with nothing else about you; only we see them. It loads nothing from other companies. The servers that deliver the page see your IP address while they answer, as every web server does, and work out your country from it; we do not keep the address.",
      "If you report a page, we keep what you type: the reason, your words and, if you give one, your email address. The page's owner never sees them. We remove your email address once the report is settled.",
    ] },
    { heading: "People with an account", body: [
      // ", connected or removed a domain" and the sentence on one's own domain added for item 22 on 15 December 2026, approved by the founder with sheet AF the same day ("Approve")
      "We keep your email address, the page you make, each version you publish, and a record of what you did when (published, unpublished, changed your page's address, connected or removed a domain). If you connect your own domain, we keep its name and give it to Cloudflare, which shows your page there and gets the certificate for it.",
      "You sign in with a link or a code sent to your address, or with Google, which then tells us your email address and the name on your Google account. Cookies on app.scena.example sign you in and keep you signed in. They are the only cookies we set. Each time you sign in, our sign-in service notes the IP address and the browser you signed in from.",
      "When you publish, and once a day while your page is published, we send the web addresses of your links to Google's Web Risk service, to check that they are safe. Nothing else about you or your page goes with them.",
      // "If you buy Pro, …" added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day ("Approve");
      // "To open that page we give Stripe your email address." added in item 20's review the same day, approved by the founder the
      // same day ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 5's table); "Stripe tells us when a payment goes through or
      // fails; if one fails, we email you." added for item 21 the same day, approved by the founder with sheet AE ("Approve");
      // "If you ask to be told when your own drawings can be published, …" and "Once your page has been online for 30 days, …"
      // added for item 23b on 16 December 2026, approved by the founder with sheet AG the same day ("Approve"); "When you make an account …",
      // "If your page is not published …" and "Each reminder has a link …" added for item 25 on 17 December 2026, approved by the founder with sheet AI the same day ("Approve")
      "If your page is taken down, we email you to say why. If you buy Pro, you pay on Stripe's page: we never see your card's number. To open that page we give Stripe your email address. We keep which plan you are on, until when it is paid, and Stripe's reference for you. Stripe tells us when a payment goes through or fails; if one fails, we email you. If you ask to be told when your own drawings can be published, we keep that with your account until you leave the list. Once your page has been online for 30 days, we email you one question about Scena; if you answer, we keep your answer with your account. When you make an account we email you a welcome, and when your page is first published we email you where it is and how to share it. If your page is not published a day after you made your account, and again after three days, we email you a reminder. Each reminder has a link that stops the reminders and the one question; we keep that you stopped them with your account.",
    ] },
    { heading: "What the app counts", body: [
      `To see whether Scena is easy to start with, the app counts how many browsers arrive from a page's "Made with Scena" link, open the app, start a page, sign up and publish. For that it keeps a random number in your browser's storage on app.scena.example. It is not a cookie, it is never sent to a published page, and by itself it says nothing about you. Once you sign up, these steps are linked to your account until you delete it.`,
    ] },
    { heading: "Who else handles the data", body: [
      "These companies work for us, under contract, and may not use your data for anything of their own:",
      { list: [
        "Supabase: the database and sign-in.",
        "Vercel: runs the app.",
        // "and times" added for item 19b on 11 December 2026, approved by the founder the same day ("Approve", sheet AC);
        // ", at your own domain too" added for item 22 on 15 December 2026, approved by the founder with sheet AF the same day ("Approve")
        "Cloudflare: delivers published pages, at your own domain too, stores their files and keeps their counts and times.",
        "Resend: sends our emails.",
        `Google: checks links (Web Risk), and signs you in if you choose "Continue with Google".`,
      ] },
      // under the list, Stripe not among the companies that may use nothing for their own: added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day ("Approve")
      "Stripe takes the payments for Pro and works out the VAT. To prevent fraud and to keep the records the law asks of it, Stripe also uses what you give it as its own privacy policy says.",
    ] },
    { heading: "How long we keep it", body: [
      { list: [
        // ", your plan" and the sentence on Stripe's records added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day ("Approve")
        "Your account, your plan and your page: until you delete your account. Stripe keeps the records of what you paid for as long as tax law requires.",
        // "and your domain's name are" and "them" for "is" and "it" changed for item 22 on 15 December 2026, approved by the founder with sheet AF the same day ("Approve")
        "After you delete it: your page's address and your domain's name are held for 30 days, so that nobody else can take them at once. The record of what was done stays, without saying who did it.",
        // changed for item 17 from "A published page's counts: three months.", approved by the founder on 11 December 2026 ("Approve");
        // for item 19b the same day, "and times" and "the counts' totals" (from "its totals"), approved by the founder the same day ("Approve", sheet AC)
        "A published page's counts and times: three months; the counts' totals for each day, without the country, until its owner deletes their account.",
        "A reporter's email address: until the report is settled.",
      ] },
    ] },
    { heading: "Your rights", body: [
      "From your account page you can download what we keep about you and delete your account. The file does not hold what the sign-in service notes when you sign in; write to us for that. You change your page in the studio. For anything else (correcting your email address, objecting to something we do, asking a question), write to us.",
      // "and times" added for item 19b on 11 December 2026, approved by the founder the same day ("Approve", sheet AC)
      "We keep your data because we need it to run your account and your page, and, for the safety checks and the counts and times above, because we have a legitimate interest in keeping the service safe and working. If you think we handle your data wrongly, you can complain to the data protection authority where you live; in Italy that is the Garante per la protezione dei dati personali.",
    ] },
    { heading: "Changes to this page", body: [
      "When this page changes, the date at its top changes. If a change matters to you, we email you before it takes effect.",
    ] },
  ],
};

export const TERMS: LegalText = {
  title: "Terms",
  // for item 20 (Pro) from "8 December 2026", with "Free and Pro" and "Ending your account", approved by the founder with sheet AD on 12 December 2026 ("Approve");
  // for item 22 (a domain of one's own) from "12 December 2026", with "Your page's address" and "Free and Pro", approved by the founder with sheet AF on 15 December 2026 ("Approve")
  updated: "15 December 2026",
  short: [
    "Your page and what you put on it are yours.",
    "Do not use a page to deceive or harm anyone.",
    "A page that breaks these rules is taken down, and we tell you why.",
  ],
  sections: [
    { heading: "What Scena is", body: [
      ["Scena is a tool for making an illustrated page of links and publishing it at scena.example. It is run by ", RUN_BY, "."],
    ] },
    { heading: "Your account", body: [
      "You need an email address of your own, and you must be at least 16 years old. You are responsible for what is done through your account. One account makes one page.",
    ] },
    { heading: "Your page and what is on it", body: [
      "What you put on your page stays yours. You let us store it, show it at your page's address and deliver it to whoever asks for it, for as long as your page exists; that is all we do with it. You must have the right to use everything you put on your page.",
      "The scenes and drawings Scena gives you stay ours. You may use them on your page and in a page you export.",
    ] },
    { heading: "What is not allowed", body: [
      { list: [
        "Pages that try to steal passwords or money, or that link to sites that do.",
        "Pretending to be someone else.",
        "Anything illegal or harmful.",
        "Spam.",
        "Trying to break the service or to overload it.",
      ] },
    ] },
    { heading: "When a page is taken down", body: [
      "Each time you publish, and once a day after that, we check your links against Google's list of unsafe sites. A page with a link on that list is taken down, and we email you which link it was; change the link and you can publish again.",
      "Anyone can report a page. If we find that a page breaks these rules, we take it down and email you the reason; it cannot be published again until we allow it. If you think we were wrong, reply to that email and a person will look at it again.",
    ] },
    { heading: "Your page's address", body: [
      // "On Pro you can connect …" added for item 22 on 15 December 2026, approved by the founder with sheet AF the same day ("Approve")
      "Addresses go to whoever asks first. You may not take an address to pass for someone else, and some words are kept back. When you change your address, the old one is held for 30 days. An address that was never published and has not been used for 90 days may go to someone else. On Pro you can connect one domain of your own; it must be yours to use. When you remove it, it is held for 30 days.",
    ] },
    // "Free and Pro", for "The free plan", for item 20 on 12 December 2026, approved by the founder with sheet AD the same day ("Approve"). The
    // prices are PRICES' (billing/messages.ts), in words dated with the text; test/legal.test.ts holds the two the same. The sheet's
    // sentence on a failed payment ("If a payment fails, we email you and try again; after 7 days without payment your account goes
    // back to Free.") added for item 21 the same day, which makes it true (billing/webhook.ts), after "…we return what you paid.",
    // approved with sheet AD and again with sheet AE ("Approve"). "A domain of your own keeps working …" added for item 22 on 15
    // December 2026 after "…everything a free page has.", approved by the founder with sheet AF the same day ("Approve")
    { heading: "Free and Pro", body: [
      `A free page carries "Made with Scena" at its foot, and stays free. Pro costs €7 a month or €60 a year, VAT included. You pay in advance on Stripe's page, and Pro renews for the same time until you cancel. You can cancel at any time from your account page: Pro then stays until the end of the time you paid for, and nothing more is charged. If you bought Pro less than 14 days ago and have changed your mind, write to us and we return what you paid. If a payment fails, we email you and try again; after 7 days without payment your account goes back to Free. When Pro ends, your page stays online with everything a free page has. A domain of your own keeps working for 14 days more, and is then disconnected. If the price changes, we email you at least 30 days before your next payment.`,
    ] },
    { heading: "If something goes wrong", body: [
      "We work to keep pages online and your work safe, but we cannot promise that the service never stops or never loses anything; keep your own copy of what matters (you can export your page and download your data). As far as the law allows, we are not liable for losses that follow from using Scena. Nothing here takes away rights the law gives you as a consumer.",
    ] },
    { heading: "Ending your account", body: [
      // "; if you are on Pro, it ends then" added for item 20 on 12 December 2026, approved by the founder with sheet AD the same day ("Approve")
      "You can delete your account at any time from your account page; if you are on Pro, it ends then. We may close an account that keeps breaking these rules, after telling you.",
    ] },
    { heading: "The law that applies", body: [
      "Italian law applies to these terms. If you are a consumer, you keep the protection of the law of the country where you live.",
    ] },
    { heading: "Changes to these terms", body: [
      "When these terms change, the date at their top changes. If a change matters to you, we email you before it takes effect.",
    ] },
  ],
};

/** What each of the operator's details is, in the drafts' own words: in brackets on the pages while it is missing, and in `pnpm legal`'s line. */
const WHAT: Record<keyof Operator, string> = {
  name: "name of the person or company",
  postalAddress: "its postal address",
  privacyEmail: "the address privacy requests go to",
};

/**
 * A detail as the pages say it: who runs Scena, the name and the postal address; where to write,
 * the address. What is missing is said in brackets, as the drafts say it: both of the first two
 * at once in the draft's own words.
 */
export function detailWords(d: Detail["detail"]): string {
  const given = (k: keyof Operator) => OPERATOR[k].trim();
  const said = (k: keyof Operator) => given(k) || `[${WHAT[k]}]`;
  if (d === "writeTo") return said("privacyEmail");
  return given("name") || given("postalAddress") ? `${said("name")}, ${said("postalAddress")}` : `[${WHAT.name}, and ${WHAT.postalAddress}]`;
}

/** The operator's details still to be given, by what they are, for `pnpm legal` (tools/legal.ts). */
export const missingDetails = (): string[] => (Object.keys(WHAT) as (keyof Operator)[]).filter((k) => !OPERATOR[k].trim()).map((k) => WHAT[k]);

/** A host under `.example`, the plan's placeholders' top-level domain: a name of letters, digits and hyphens before each dot. */
const EXAMPLE_HOST = /(?:[a-z0-9-]+\.)+example\b/g;

/**
 * The example hosts a text still names (`scena.example`, `app.scena.example`): placeholders, as the
 * operator's details are, which the real hosts replace before launch, with the text's date. Read
 * from every word the page shows of it, in order, each once.
 */
export function hostsIn(text: LegalText): string[] {
  const words = [text.title, text.updated, ...text.short, ...text.sections.flatMap((s) => [s.heading, ...s.body.flatMap((b) => (typeof b === "object" && "list" in b ? b.list : [b]))])]
    .flatMap((w) => (typeof w === "string" ? [w] : w.filter((part): part is string => typeof part === "string")));
  return [...new Set(words.flatMap((w) => w.match(EXAMPLE_HOST) ?? []))];
}

/**
 * `pnpm legal`'s one line (tools/legal.ts): the operator's details still missing, and the example
 * hosts the texts still name; "Nothing is missing…" only when neither is.
 */
export function launchLine(missing: readonly string[], hosts: readonly string[]): string {
  const said = [
    ...(missing.length ? [`Missing before launch, in apps/web/legal/operator.ts: ${missing.join(", ")}.`] : []),
    // the list said as the app says its lists (publishing/messages.ts, the links Google lists)
    ...(hosts.length ? [`Missing before launch, in apps/web/legal/texts.ts: the real hosts in place of ${new Intl.ListFormat("en-GB", { type: "conjunction" }).format(hosts)}.`] : []),
  ];
  return said.length ? said.join(" ") : "Nothing is missing in apps/web/legal/operator.ts and apps/web/legal/texts.ts: the pages name who runs Scena and where privacy requests go, and no example host.";
}
