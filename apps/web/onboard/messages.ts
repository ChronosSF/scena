// What a person reads of item 25 (sheet AI, approved by the founder on 17 December 2026; issue 49):
// the four emails of an account's first days, and the page a reminder's last link opens. Every word
// is the sheet's, to the letter, but those marked "not drawn", which the founder was shown with the
// other undrawn cases and approved on 17 December 2026 ("Approve", to "Approve the onboarding emails'
// nine undrawn words and cases as built?"; docs/adr/0026-onboarding-emails.md, The words and states
// the sheet does not draw). Each email is plain text, paragraphs
// apart by an empty line, as every email of ours is, and every address in it is made from the app's
// own origin (`site`) and the page's checked address, never from anything a request carried. No
// import of the database: the stop page's form is in the browser. Who is sent which, and when, is
// emails.ts's. docs/adr/0026-onboarding-emails.md

import type { EmailKind } from "@scena/db";
import type { ReturnPath } from "../auth/return-to.ts";
import { QUESTION } from "../gate/messages.ts";
import { handedOver, LIVE } from "../publishing/messages.ts";

/** Each email's subject, which the export names it by too. */
export const SUBJECT = {
  welcome: "Welcome to Scena",
  "reminder-1": "Your page is not published yet",
  "reminder-2": "Your page is still waiting",
  live: "Your page is live",
} as const satisfies Record<EmailKind, string>;

/** An address of the app's own: the studio, the stats page. */
const on = (site: string, path: ReturnPath) => `${site}${path}`;
/** An email: its subject, and its paragraphs. */
const email = (kind: EmailKind, ...paragraphs: string[]) => ({ subject: SUBJECT[kind], text: paragraphs.join("\n\n") });
/** The two reminders' last lines, after "Scena": the link to the page that stops them. */
const stopLine = (stop: string) => `To stop these emails:\n${stop}`;

/** Email 1, when an account is made. */
export const welcomeEmail = (site: string) => email("welcome",
  "Hello,",
  "Your Scena account is ready. There is no password to remember: you sign in with a link we email you, or with Google.",
  `Your page is made in the studio:\n${on(site, "/studio")}`,
  "Give each drawing a link, then press Publish and choose your page's address. From then on, anyone with the address can see your page.",
  "If you have a question, reply to this email.",
  "Scena");

/** Email 2, the first reminder, a day on; `stop`, its stop link. */
export const firstReminderEmail = (site: string, stop: string) => email("reminder-1",
  "Hello,",
  `Your page is saved in your studio, and nobody else can see it yet:\n${on(site, "/studio")}`,
  "To put it online, press Publish and choose its address. If a drawing still needs its link, the studio shows you which.",
  "You can go on changing your page afterwards. Each change goes out when you press Publish again.",
  "Scena",
  stopLine(stop));

/** Email 3, the second and last reminder, three days on; `stop`, its stop link. */
export const secondReminderEmail = (site: string, stop: string) => email("reminder-2",
  "Hello,",
  `Your page is still in your studio, not yet online:\n${on(site, "/studio")}`,
  "It does not have to be finished. Once each drawing has its link you can publish, and change anything later.",
  "If something is in the way, reply to this email and tell us what.",
  "This is the last reminder. Your work stays saved.",
  "Scena",
  stopLine(stop));

/**
 * Email 4, "Your page is live", at the first publish: the address the dialog hands over (the page's
 * own domain while it is live there too), the dialog's two ways into a bio (LIVE.steps, one place for
 * both), the email's own sentence on the link in a message, and the stats page.
 */
export const liveEmail = (site: string, live: { address: string; domain: string | null }) => email("live",
  "Hello,",
  `Your page is online:\n${handedOver(live.address, live.domain)}`,
  `${LIVE.bio}:`,
  ...LIVE.steps.map((s) => `${s.where} ${s.how}`),
  "When you send the address in a message, most apps show a picture of your page with it. The picture is drawn from your page each time you publish.",
  `Your stats page shows how often your page is viewed and which links are followed:\n${on(site, "/stats")}`,
  "Scena");

/** The page a reminder's last link opens, with no sign-in. */
export const STOP = {
  title: "Stop these emails?",
  text: "Scena will send you no more reminders or questions. You still get the emails your account needs: sign-in links, and anything about a payment or your page being taken down.",
  stop: "Stop these emails",
  /** After the press, and whenever the link is opened again. */
  stopped: "You will get no more of these emails.",
  stoppedText: "The emails your account needs still come.",
  /** A link that is not one, or whose account is gone: the question's own sentence, and the sheet's under it. */
  gone: QUESTION.gone,
  goneText: "If emails you do not want still come, reply to one and tell us.",
  /** not drawn (approved on 17 December 2026): the page's name in the browser's tab, whatever it shows, as the app's pages are named ("Stats · Scena") */
  tab: "Stop these emails · Scena",
  /** not drawn (approved on 17 December 2026): a press that could not be recorded just now (the database did not answer), above the button, said as the app says its problems */
  failed: "These emails could not be stopped just now. Try again in a moment.",
} as const;
