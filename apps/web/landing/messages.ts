// What the landing page says (sheet AJ, approved by the founder on 17 December 2026, "Approve";
// tools/out/approved-design/mock-landing.body.html), each drawn word to the letter, under the
// working name and the placeholder address: the name as the app's pages draw it beside the mark
// (app/_ui/mark.ts), the address as the app writes one (at(), ADDRESS_PREFIX), so that each changes
// in one place when they are chosen (issue 47). What
// Pro costs and the table of the two plans are /pro's own (billing/messages.ts, PRO), so the two
// pages cannot say different things. The words are a first try for the hallway test (issue 51),
// meant to change with what people say. The words the sheet does not draw are marked "not drawn":
// the founder was shown them with the page's other undrawn cases and approved them as built on 18
// December 2026 ("Approve", to "Approve the landing page's undrawn words and cases as built?";
// docs/adr/0027-landing-page.md lists them). The checks in tools/ read these too.

import { at } from "../address/messages.ts";
import { NAME } from "../app/_ui/mark.ts";
import { PRO } from "../billing/messages.ts";

const TITLE = "Your link in bio, as a drawing.";
const LEAD = `${NAME} turns the page behind your Instagram or TikTok link into an illustrated desk. Every drawing on it opens one of your links.`;

export const LANDING = {
  /** not drawn, approved as built: the browser's tab, and the page's title for a search engine and a link preview: the name and the headline */
  tab: `${NAME} · ${TITLE.slice(0, -1)}`,
  /** not drawn, approved as built: the page's description for a search engine and a link preview, the hero's own sentence */
  description: LEAD,
  /** The bar's link: to sign in, or, for someone signed in, to their account page. */
  signIn: "Sign in",
  account: "Your account",
  for: "For illustrators and makers",
  title: TITLE,
  lead: LEAD,
  /** Both buttons: to a visitor, and to someone signed in. */
  start: "Start with a scene",
  open: "Open the studio",
  free: "Free to make and to publish. No account needed to try it.",
  /** not drawn, approved as built: the frame's name, for a screen reader, from the sample page's own name */
  frame: (name: string) => `${name}’s page, live, with sample links`,
  real: "This is a real page. Tap anything on the desk.",
  how: "How it works",
  steps: [
    { title: "Start with a scene", text: "Open the desk and make it yours: your name, your colours, your words." },
    { title: "Give each drawing a link", text: "The sketchbook, the framed print, the envelope, the pencil cup and the cat each open one of your links." },
    { title: "Publish it", text: `Choose your address, ${at("yourname")}, and put it in your Instagram or TikTok bio.` },
  ],
  pro: "Free, and Pro when you want more",
  proText: `Your page is free to make, to publish and to keep. Pro adds to it for ${PRO.price.year} or ${PRO.price.month}, VAT included.`,
  /** The table of the two plans and its line: /pro's own. */
  plans: { head: PRO.head, rows: PRO.rows, free: PRO.free },
} as const;

/** The page's own link preview image (link-preview.png, drawn by pnpm landing:card from card.ts): its words. */
export const CARD_WORDS = {
  title: LANDING.title,
  text: "An illustrated page for your links. Every drawing opens one of them.",
  /** not drawn, approved as built: what the image shows, for whoever cannot see it */
  alt: `${NAME}. ${LANDING.title} An illustrated page for your links. Every drawing opens one of them. Beside the words, the drawn desk: a sketchbook, a framed print, an envelope, a pencil cup and a sleeping cat.`,
} as const;
