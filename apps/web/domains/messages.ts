// What the account page's "Your own domain" says (sheet AF, approved by the founder on 15 December
// 2026, "Approve", to "Approve sheet AF: your own domain, its email and its words?";
// tools/out/approved-design/mock-domain.body.html), each drawn word to the letter: sentences from
// fixed lists, as in account/messages.ts, the domain's own name and the page's address put in where
// the sheet has links.yourname.com and scena.example/pia. A day is written as the app writes one
// (drafts/messages.ts, dayOf), on the server, as the account page's other moments are. The email when
// Pro ends is billing/messages.ts's, beside the other Pro email. The words the sheet does not draw are
// marked "not drawn": each is put together from drawn words, and the founder approved them on 16
// December 2026 ("Approve", to "Approve item 22's undrawn words and states?"; docs/adr/0023-domains.md,
// What the founder was asked). The checks in tools/ read these too.

import { HANDLE_HOLD_DAYS } from "@scena/scene";

/** How long a domain keeps working once its account is no longer on Pro (plan §7.3; sheet AF, "When Pro ends"). */
export const KEPT_DAYS = 14;
/** How long the record is waited for before the section says it is not found (sheet AF, "Not found after 2 days"). */
export const NOT_FOUND_DAYS = 2;
/** How often the account page asks Cloudflare again while it is open and a domain is not live (sheet AF: "every 30 seconds"). */
export const WATCH_MS = 30_000;

export const DOMAIN = {
  title: "Your own domain",
  lead: "Show your page at a name of your own.",
  label: "Domain",
  placeholder: "links.yourname.com",
  connect: "Connect",
  hint: "Such as links.yourname.com or www.yourname.com.",
  /** The field's message, each in its case (sheet AF, "A name it will not take", and its note). */
  invalid: "That is not a domain name. One looks like links.yourname.com.",
  taken: "That domain is connected to another page, or was until recently.",
  ours: "That is one of Scena's own addresses.",
  failed: "The domain could not be connected just now. Try again in a moment.",
  /** The tally, by the state the section is in. */
  tally: {
    waiting: "Waiting for the record", almost: "Almost ready", live: "Live", notFound: "Not found", gone: "Not connected", disconnected: "Disconnected",
    /** not drawn (approved on 16 December 2026): Cloudflare has blocked the name */
    refused: "Not allowed",
  },
  liveUntil: (day: string) => `Live until ${day}`,
  /** The words after the domain's name, which the sheet sets in the text's colour at 500. */
  needs: " needs one record. Add it where your domain's DNS is kept, usually where you bought the domain.",
  record: { type: "Type", name: "Name", target: "Target", cname: "CNAME" },
  /** The note under the record, from the name's parts (domains/name.ts, partsOf); for a bare domain, which has no first part, its second sentence alone (not drawn; approved on 16 December 2026). */
  note: (p: { first: string | null; bare: string; www: string }) =>
    `${p.first ? `Some providers ask for the name without your domain: ${p.first}. ` : ""}A bare domain (${p.bare}) works only where the provider can point it at a name; if yours cannot, connect ${p.www}.`,
  waiting: "The record is not there yet. We check every 30 seconds while this page is open.",
  https: "The secure connection (https) follows by itself.",
  found: (domain: string) => `The record for ${domain} is there.`,
  setting: "The secure connection (https) is being set up. This takes a few minutes.",
  check: "Check now",
  remove: "Remove domain",
  since: (day: string) => `Since ${day}`,
  both: (domain: string, address: string) => `Your page is at ${domain} and at ${address}.`,
  notFound: (domain: string) => `We have checked for ${NOT_FOUND_DAYS} days and the record for ${domain} is not there. Look at it at your DNS provider, then check again.`,
  gone: (domain: string) => `${domain} no longer points to Scena, so your page is not shown there. Put the record back, or remove the domain.`,
  /** "Remove domain" pressed: the section asks once more, in its place. */
  ask: (domain: string) => `Remove ${domain}?`,
  askText: (address: string) => `Your page stops being shown there at once, and stays at ${address}. Delete the record at your DNS provider too. Nobody else can connect this domain for ${HANDLE_HOLD_DAYS} days.`,
  keep: "Keep it",
  /** Pro has ended, the domain in its 14 days. */
  ended: (ended: string, until: string) => `Pro ended on ${ended}. Your domain keeps working until ${until}; get Pro back before then to keep it.`,
  /** After the 14 days, while the name is held. */
  disconnected: (domain: string, on: string, address: string, until: string) =>
    `${domain} was disconnected on ${on}, ${KEPT_DAYS} days after Pro ended. Your page is at ${address}. Until ${until} nobody else can connect this domain.`,
  again: "Connect again",
  /** not drawn (approved on 16 December 2026): Cloudflare has blocked the name, the problem in the section, "Remove domain" alone under it */
  refused: (domain: string) => `${domain} cannot be shown with Scena. Remove it to connect another domain.`,
  /** not drawn (approved on 16 December 2026): "Remove domain" asked once more and pressed, and the database or the pointers did not answer; the field's last sentence, for this */
  removeFailed: "The domain could not be removed just now. Try again in a moment.",
} as const;
