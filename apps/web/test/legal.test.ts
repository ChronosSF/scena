// The Privacy and Terms pages (docs/adr/0017-legal-and-privacy.md): their words to the letter of the
// approved drafts (tools/out/approved-design, legal-privacy.md and legal-terms.md, without the note
// at the top of each, the words in brackets given), as the one piece that draws them lays them out,
// so that a later change to either is a deliberate one, made here as well; the operator's three
// details, said in brackets while they are missing and listed by `pnpm legal`, and said as given
// once they are; the example hosts the texts still name, which `pnpm legal` lists too, and its one
// line; and the shell's footer under every app page. The pages in a browser, and the
// links to them: tools/legal-checks.ts.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(() => { vi.doUnmock("../legal/operator.ts"); vi.resetModules(); });

type Props = { children?: ReactNode; href?: string };
const kids = (n: ReactNode): ReactNode[] => (Array.isArray(n) ? n : n === undefined || n === null || n === false ? [] : [n]);
/** An element's words, as a reader reads them. */
const textOf = (n: ReactNode): string => (typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(textOf).join("")
  : isValidElement<Props>(n) ? textOf(n.props.children) : "");

/**
 * What a page shows, as its draft is written: the title, the date's line, "In short" and its list,
 * each heading, paragraph and list. Read from the elements the page is made of, the shell's and
 * fragments' children followed, never from markup.
 */
function asDraft(n: ReactNode, summary = false): string[] {
  if (Array.isArray(n)) return n.flatMap((c) => asDraft(c, summary));
  if (!isValidElement<Props>(n)) return [];
  const { type, props } = n as ReactElement<Props>;
  if (type === "h1") return [`# ${textOf(props.children)}`];
  if (type === "h2") return [summary ? `**${textOf(props.children)}**` : `## ${textOf(props.children)}`];
  if (type === "p") return [textOf(props.children)];
  if (type === "ul") return [kids(props.children).flat().map((li) => `- ${textOf(li)}`).join("\n")];
  // a box that starts with a heading is "In short"
  if (type === "div") return asDraft(props.children, isValidElement(kids(props.children)[0]) && (kids(props.children)[0] as ReactElement).type === "h2");
  return asDraft(props.children, summary);
}

async function page(name: "PRIVACY" | "TERMS"): Promise<string> {
  const { LegalPage } = await import("../app/_ui/LegalPage.tsx");
  const texts = await import("../legal/texts.ts");
  return asDraft(LegalPage({ text: texts[name] })).join("\n\n");
}

/** The operator's details as given, for the rest of the test (the module is read again after it). */
async function given(operator: { name: string; postalAddress: string; privacyEmail: string }) {
  vi.resetModules();
  vi.doMock("../legal/operator.ts", () => ({ OPERATOR: operator }));
}

// legal-privacy.md, as approved with its five corrections on 8 December 2026, and its two sentences on the download changed the same
// day (item 12b, "Add two, say the third"): without the note at its top, "[date]" given, and the line on where each company keeps
// the data left out until the accounts exist; with the sentence on what a published page counts added on 9 December 2026 (item 15)
// and approved by the founder on 10 December 2026 ("Approve"); and, for item 16 on 10 December 2026, that sentence and the one on
// the servers that deliver the page changed for the country, Cloudflare's line changed for the counts it keeps, and the line on how
// long they are kept added, approved by the founder the same day ("Approve"); and, for item 17 on 11 December 2026, that line
// changed for each day's totals kept after the counts, with the date, approved by the founder the same day ("Approve"); and, for
// item 18 on 11 December 2026, "The page's owner sees these counts added up: …" added, the date the same, approved by the founder the same day ("Approve");
// and, for item 19b on 11 December 2026 (a page's two times), "It also times how long it took to appear …" added and "and times" put
// into three lines ("the counts' totals" for "its totals"), the date the same, approved by the founder the same day ("Approve", sheet AC);
// and, for item 20 (Pro) on 12 December 2026, the sheet AD table's three places (paying and what is kept, Stripe's paragraph under the
// list, the plan and Stripe's records in how long), the date that day, approved by the founder with the sheet the same day ("Approve");
// and "To open that page we give Stripe your email address.", added in item 20's review that day, approved by the founder the same day ("Approve");
// and, for item 21 the same day, "Stripe tells us when a payment goes through or fails; if one fails, we email you.", the date the same,
// approved by the founder with sheet AE ("Approve"); and, for item 22 on 15 December 2026, sheet AF's three places (the record and the domain given
// to Cloudflare, Cloudflare's part at one's own domain, the domain's name held after a deletion), the date that day, approved by the founder
// with sheet AF the same day ("Approve"); and, for item 23b on 16 December 2026, sheet AG's two sentences after "…if one fails, we email you."
// (the list kept until it is left, and the one question with its answer), the date that day, approved by the founder with sheet AG the same day ("Approve");
// and, for item 25 on 17 December 2026, sheet AI's three sentences after the one question's (the welcome and "Your page is live", the two
// reminders, the link that stops them and the question), the date that day, approved by the founder with sheet AI the same day ("Approve")
const PRIVACY_DRAFT = `# Privacy

Last updated on 17 December 2026.

**In short**

- A published page sets no cookies and keeps nothing about who visits it.
- For an account we keep your email address, your page, and the few things signing in needs.
- You can download your data, or delete your account, at any time from your account page.

## Who is responsible

Scena is run by [name of the person or company, and its postal address]. For anything about your data, write to [the address privacy requests go to].

## Visitors of a published page

A page at scena.example sets no cookies, stores nothing in your browser, and does not record your IP address or anything else that could tell you from another visitor. It does count how often it is seen and which of its links are followed, noting with each only the country you are in and, with each view, the site you came from (not the page you were on) and the rough size of your screen: a phone's, a tablet's or larger. The page's owner sees these counts added up: by day, and by link, site, size of screen and country. It also times how long it took to appear and how long it took to respond to you, and sends us those two times with nothing else about you; only we see them. It loads nothing from other companies. The servers that deliver the page see your IP address while they answer, as every web server does, and work out your country from it; we do not keep the address.

If you report a page, we keep what you type: the reason, your words and, if you give one, your email address. The page's owner never sees them. We remove your email address once the report is settled.

## People with an account

We keep your email address, the page you make, each version you publish, and a record of what you did when (published, unpublished, changed your page's address, connected or removed a domain). If you connect your own domain, we keep its name and give it to Cloudflare, which shows your page there and gets the certificate for it.

You sign in with a link or a code sent to your address, or with Google, which then tells us your email address and the name on your Google account. Cookies on app.scena.example sign you in and keep you signed in. They are the only cookies we set. Each time you sign in, our sign-in service notes the IP address and the browser you signed in from.

When you publish, and once a day while your page is published, we send the web addresses of your links to Google's Web Risk service, to check that they are safe. Nothing else about you or your page goes with them.

If your page is taken down, we email you to say why. If you buy Pro, you pay on Stripe's page: we never see your card's number. To open that page we give Stripe your email address. We keep which plan you are on, until when it is paid, and Stripe's reference for you. Stripe tells us when a payment goes through or fails; if one fails, we email you. If you ask to be told when your own drawings can be published, we keep that with your account until you leave the list. Once your page has been online for 30 days, we email you one question about Scena; if you answer, we keep your answer with your account. When you make an account we email you a welcome, and when your page is first published we email you where it is and how to share it. If your page is not published a day after you made your account, and again after three days, we email you a reminder. Each reminder has a link that stops the reminders and the one question; we keep that you stopped them with your account.

## What the app counts

To see whether Scena is easy to start with, the app counts how many browsers arrive from a page's "Made with Scena" link, open the app, start a page, sign up and publish. For that it keeps a random number in your browser's storage on app.scena.example. It is not a cookie, it is never sent to a published page, and by itself it says nothing about you. Once you sign up, these steps are linked to your account until you delete it.

## Who else handles the data

These companies work for us, under contract, and may not use your data for anything of their own:

- Supabase: the database and sign-in.
- Vercel: runs the app.
- Cloudflare: delivers published pages, at your own domain too, stores their files and keeps their counts and times.
- Resend: sends our emails.
- Google: checks links (Web Risk), and signs you in if you choose "Continue with Google".

Stripe takes the payments for Pro and works out the VAT. To prevent fraud and to keep the records the law asks of it, Stripe also uses what you give it as its own privacy policy says.

## How long we keep it

- Your account, your plan and your page: until you delete your account. Stripe keeps the records of what you paid for as long as tax law requires.
- After you delete it: your page's address and your domain's name are held for 30 days, so that nobody else can take them at once. The record of what was done stays, without saying who did it.
- A published page's counts and times: three months; the counts' totals for each day, without the country, until its owner deletes their account.
- A reporter's email address: until the report is settled.

## Your rights

From your account page you can download what we keep about you and delete your account. The file does not hold what the sign-in service notes when you sign in; write to us for that. You change your page in the studio. For anything else (correcting your email address, objecting to something we do, asking a question), write to us.

We keep your data because we need it to run your account and your page, and, for the safety checks and the counts and times above, because we have a legitimate interest in keeping the service safe and working. If you think we handle your data wrongly, you can complain to the data protection authority where you live; in Italy that is the Garante per la protezione dei dati personali.

## Changes to this page

When this page changes, the date at its top changes. If a change matters to you, we email you before it takes effect.`;

// legal-terms.md, as approved on 8 December 2026: without the note at its top, "[date]", "[16]" and "[Italian]" given; and, for item 20
// (Pro) on 12 December 2026, "Free and Pro" for "The free plan" and Pro's end in "Ending your account", the date that day, approved by the
// founder with sheet AD the same day ("Approve"); and the sheet's sentence on a failed payment, which item 21 makes true, the date
// staying that day (sheet AE, "Approve"); and, for item 22 on 15 December 2026, the domain's hold in "Your page's address" and its 14 days in
// "Free and Pro", the date that day, approved by the founder with sheet AF the same day ("Approve")
const TERMS_DRAFT = `# Terms

Last updated on 15 December 2026.

**In short**

- Your page and what you put on it are yours.
- Do not use a page to deceive or harm anyone.
- A page that breaks these rules is taken down, and we tell you why.

## What Scena is

Scena is a tool for making an illustrated page of links and publishing it at scena.example. It is run by [name of the person or company, and its postal address].

## Your account

You need an email address of your own, and you must be at least 16 years old. You are responsible for what is done through your account. One account makes one page.

## Your page and what is on it

What you put on your page stays yours. You let us store it, show it at your page's address and deliver it to whoever asks for it, for as long as your page exists; that is all we do with it. You must have the right to use everything you put on your page.

The scenes and drawings Scena gives you stay ours. You may use them on your page and in a page you export.

## What is not allowed

- Pages that try to steal passwords or money, or that link to sites that do.
- Pretending to be someone else.
- Anything illegal or harmful.
- Spam.
- Trying to break the service or to overload it.

## When a page is taken down

Each time you publish, and once a day after that, we check your links against Google's list of unsafe sites. A page with a link on that list is taken down, and we email you which link it was; change the link and you can publish again.

Anyone can report a page. If we find that a page breaks these rules, we take it down and email you the reason; it cannot be published again until we allow it. If you think we were wrong, reply to that email and a person will look at it again.

## Your page's address

Addresses go to whoever asks first. You may not take an address to pass for someone else, and some words are kept back. When you change your address, the old one is held for 30 days. An address that was never published and has not been used for 90 days may go to someone else. On Pro you can connect one domain of your own; it must be yours to use. When you remove it, it is held for 30 days.

## Free and Pro

A free page carries "Made with Scena" at its foot, and stays free. Pro costs €7 a month or €60 a year, VAT included. You pay in advance on Stripe's page, and Pro renews for the same time until you cancel. You can cancel at any time from your account page: Pro then stays until the end of the time you paid for, and nothing more is charged. If you bought Pro less than 14 days ago and have changed your mind, write to us and we return what you paid. If a payment fails, we email you and try again; after 7 days without payment your account goes back to Free. When Pro ends, your page stays online with everything a free page has. A domain of your own keeps working for 14 days more, and is then disconnected. If the price changes, we email you at least 30 days before your next payment.

## If something goes wrong

We work to keep pages online and your work safe, but we cannot promise that the service never stops or never loses anything; keep your own copy of what matters (you can export your page and download your data). As far as the law allows, we are not liable for losses that follow from using Scena. Nothing here takes away rights the law gives you as a consumer.

## Ending your account

You can delete your account at any time from your account page; if you are on Pro, it ends then. We may close an account that keeps breaking these rules, after telling you.

## The law that applies

Italian law applies to these terms. If you are a consumer, you keep the protection of the law of the country where you live.

## Changes to these terms

When these terms change, the date at their top changes. If a change matters to you, we email you before it takes effect.`;

describe("the two pages' words (legal/texts.ts), as LegalPage.tsx draws them", () => {
  test("the Privacy page is its draft to the letter, the operator's details in brackets while they are missing", async () => {
    expect(await page("PRIVACY")).toBe(PRIVACY_DRAFT);
  });

  test("the Terms are their draft to the letter, the age and the law given, who runs Scena in brackets while it is missing", async () => {
    expect(await page("TERMS")).toBe(TERMS_DRAFT);
  });

  test("each says when it was last changed: the Privacy page on 17 December 2026, with the onboarding emails (approved by the founder with sheet AI that day); the Terms on 15 December 2026, with one's own domain (sheet AF)", async () => {
    const { PRIVACY, TERMS } = await import("../legal/texts.ts");
    expect([PRIVACY.updated, TERMS.updated]).toEqual(["17 December 2026", "15 December 2026"]);
  });

  test("the Terms say Pro's prices as the pages charge them (billing/messages.ts, PRICES): a change of either is a change of both, with the Terms' date", async () => {
    const { TERMS } = await import("../legal/texts.ts");
    const { PRICES, PRO } = await import("../billing/messages.ts");
    const pro = TERMS.sections.find((s) => s.heading === "Free and Pro")!.body[0] as string;
    expect(pro).toContain(`Pro costs ${PRO.price.month} or ${PRO.price.year}, VAT included.`);
    expect([PRO.price.month, PRO.price.year]).toEqual([`€${PRICES.month / 100} a month`, `€${PRICES.year / 100} a year`]);
  });
});

describe("the operator's three details (legal/operator.ts)", () => {
  test("today none is given: the pages say each in brackets, as the drafts do, and `pnpm legal` lists all three", async () => {
    const { OPERATOR } = await import("../legal/operator.ts");
    const { detailWords, missingDetails } = await import("../legal/texts.ts");
    expect(OPERATOR).toEqual({ name: "", postalAddress: "", privacyEmail: "" });
    expect([detailWords("runBy"), detailWords("writeTo")]).toEqual(["[name of the person or company, and its postal address]", "[the address privacy requests go to]"]);
    expect(missingDetails()).toEqual(["name of the person or company", "its postal address", "the address privacy requests go to"]);
  });

  test("the example hosts each text still names are found in every word the page shows of it, a paragraph's parts included, and none in a text that names none", async () => {
    const { PRIVACY, TERMS, hostsIn } = await import("../legal/texts.ts");
    expect(hostsIn(PRIVACY)).toEqual(["scena.example", "app.scena.example"]);
    // the Terms name it in one sentence alone, the one with who runs Scena in it
    expect(hostsIn(TERMS)).toEqual(["scena.example"]);
    const real = { ...TERMS, sections: TERMS.sections.map((s) => ({ ...s, body: s.body.map((b) => (Array.isArray(b) ? b.map((p) => (typeof p === "string" ? p.replace("scena.example", "scena.page") : p)) : b)) })) };
    expect(hostsIn(real)).toEqual([]);
    expect(hostsIn({ ...real, short: ["See links.scena.example, or a-b.example."], sections: [{ heading: "For example", body: [{ list: ["Visit SCENA.EXAMPLE.org, example.com or exampled.example2."] }] }] })).toEqual(["links.scena.example", "a-b.example"]);
  });

  test("`pnpm legal`'s one line: the details missing, the example hosts still named, both, or nothing missing only when neither is", async () => {
    const { PRIVACY, TERMS, hostsIn, launchLine, missingDetails } = await import("../legal/texts.ts");
    const details = "Missing before launch, in apps/web/legal/operator.ts: name of the person or company, its postal address, the address privacy requests go to.";
    const hosts = "Missing before launch, in apps/web/legal/texts.ts: the real hosts in place of scena.example and app.scena.example.";
    // today, as tools/legal.ts asks it
    expect(launchLine(missingDetails(), [...new Set([PRIVACY, TERMS].flatMap(hostsIn))])).toBe(`${details} ${hosts}`);
    expect(launchLine(missingDetails(), [])).toBe(details);
    expect(launchLine([], ["scena.example", "app.scena.example"])).toBe(hosts);
    expect(launchLine(["its postal address"], ["scena.example"])).toBe("Missing before launch, in apps/web/legal/operator.ts: its postal address. Missing before launch, in apps/web/legal/texts.ts: the real hosts in place of scena.example.");
    expect(launchLine([], ["a.example", "b.example", "c.example"])).toContain("in place of a.example, b.example and c.example.");
    expect(launchLine([], [])).toBe("Nothing is missing in apps/web/legal/operator.ts and apps/web/legal/texts.ts: the pages name who runs Scena and where privacy requests go, and no example host.");
  });

  test("given, the pages say them, the address to write to as a link to write to it, and nothing is missing", async () => {
    await given({ name: "Pia Morandi Studio S.r.l.", postalAddress: "Via Roma 1, 00100 Roma, Italia", privacyEmail: "privacy@example.com" });
    const { missingDetails } = await import("../legal/texts.ts");
    expect(missingDetails()).toEqual([]);
    const privacy = await page("PRIVACY"), terms = await page("TERMS");
    expect(privacy).toContain("Scena is run by Pia Morandi Studio S.r.l., Via Roma 1, 00100 Roma, Italia. For anything about your data, write to privacy@example.com.");
    expect(terms).toContain("It is run by Pia Morandi Studio S.r.l., Via Roma 1, 00100 Roma, Italia.");
    expect(`${privacy}${terms}`).not.toContain("[");
    // the address is a link to write to it, and nothing else is
    const { LegalPage } = await import("../app/_ui/LegalPage.tsx");
    const { PRIVACY } = await import("../legal/texts.ts");
    const hrefs: string[] = [];
    const walk = (n: ReactNode): void => { if (Array.isArray(n)) n.forEach(walk); else if (isValidElement<Props>(n)) { if (n.props.href !== undefined && n.type === "a") hrefs.push(n.props.href); walk(n.props.children); } };
    walk(LegalPage({ text: PRIVACY }));
    expect(hrefs).toEqual(["mailto:privacy@example.com"]);
  });

  test("one given and another not: each missing one in brackets on its own, and listed", async () => {
    await given({ name: "Pia Morandi", postalAddress: "  ", privacyEmail: "" });
    const { detailWords, missingDetails } = await import("../legal/texts.ts");
    expect([detailWords("runBy"), detailWords("writeTo")]).toEqual(["Pia Morandi, [its postal address]", "[the address privacy requests go to]"]);
    expect(missingDetails()).toEqual(["its postal address", "the address privacy requests go to"]);
    await given({ name: "", postalAddress: "Via Roma 1, 00100 Roma, Italia", privacyEmail: "privacy@example.com" });
    const again = await import("../legal/texts.ts");
    expect([again.detailWords("runBy"), again.detailWords("writeTo")]).toEqual(["[name of the person or company], Via Roma 1, 00100 Roma, Italia", "privacy@example.com"]);
    expect(again.missingDetails()).toEqual(["name of the person or company"]);
  });
});

describe("the shell's footer (app/_ui/Shell.tsx), under every app page", () => {
  test("Terms and Privacy, to /terms and /privacy, after the way back where a page has one, and alone where it has none", async () => {
    const { Shell } = await import("../app/_ui/Shell.tsx");
    // a link by its address and words; the shell's own pieces (Brand, LegalLinks) followed into what they draw
    const links = (n: ReactNode): [string, string][] => (Array.isArray(n) ? n.flatMap(links) : !isValidElement<Props>(n) ? []
      : n.props.href !== undefined ? [[n.props.href, textOf(n.props.children)], ...links(n.props.children)]
      : typeof n.type === "function" ? links((n.type as (p: Props) => ReactNode)(n.props)) : links(n.props.children));
    expect(links(Shell({ children: null, back: { href: "/studio", words: "Back to the studio" } }))).toEqual([["/studio", "← Back to the studio"], ["/terms", "Terms"], ["/privacy", "Privacy"]]);
    expect(links(Shell({ children: null, wide: true }))).toEqual([["/terms", "Terms"], ["/privacy", "Privacy"]]);
  });
});
