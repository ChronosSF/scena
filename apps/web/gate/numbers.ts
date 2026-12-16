// /admin's "Pages and Pro" (sheet AG, approved by the founder on 16 December 2026; plan §9.2, Gate
// 1; issue 55): the six facts Gate 1 asks of the pages that are online, of who pays and of what people
// say, each with its target met or missed as /admin's others are, from @scena/db's numbers
// (gateNumbers, one query, where each rule is written). Every word is the sheet's, to the letter, but
// those marked "not drawn", which the founder approved on 16 December 2026. Plain TypeScript, so that each fact is tested without a page
// (test/gate.test.ts). docs/adr/0024-gate-numbers.md
//
// - **A share** is `percent`'s, Activation's, with what it is a share of under it (the sheet's quiet
//   line); with nothing to go by (no page online for 30 days), "None yet" and why, quietly.
// - **A mark never disagrees with its number** (activation/funnel.ts, reaches), as speed's do and
//   Activation's: a share meets its target when the whole percent shown does, so "40%" is never
//   shown missed.
// - **The answers' share** is shown from the first answer, and met or missed only from GATE.answers.

import { BIO_DAYS, ONLINE_DAYS, type GateNumbers } from "@scena/db";
import { GATE, WORDS, pc, percent, reaches, type Fact } from "../activation/funnel.ts";
import { n } from "../stats/messages.ts";

export const PAGES = {
  title: "Pages and Pro",
  tally: "Today",
  about: "What Gate 1 asks of the pages that are online, of who pays, and of what people say. Activation is above and speed below.",
  note: "The pilot with eight illustrators is counted by hand.",
  published: { title: "Published pages", target: `Gate 1 asks for ${GATE.published} or more` },
  inBio: {
    title: "Still in a bio", target: `Gate 1 asks for ${pc(GATE.inBio)} or more`,
    of: (part: number, whole: number) => `${n(part)} of ${n(whole)} pages online for ${ONLINE_DAYS} days had Instagram or TikTok visits in the last ${BIO_DAYS} days`,
  },
  onPro: { title: "On Pro", target: `Gate 1 asks for ${pc(GATE.onPro)} or more`, of: (part: number, whole: number) => `${n(part)} of ${n(whole)} pages online for ${ONLINE_DAYS} days` },
  paying: { title: "Paying customers", target: `Gate 1 asks for ${GATE.paying} or more` },
  waiting: { title: "Waiting to publish their own drawings", target: `Gate 1 asks for ${GATE.waiting} or more` },
  very: {
    title: "Would be very disappointed without Scena", target: `Gate 1 asks for ${pc(GATE.very)} or more, of ${GATE.answers} answers or more`,
    of: (part: number, whole: number) => `${n(part)} of ${n(whole)} answers`,
  },
  /** Nothing to go by: the value, and (for the two shares of the pages online) why. */
  noneYet: "None yet",
  noneOnline: `No page has been online for ${ONLINE_DAYS} days.`,
  /** The numbers could not be read: Activation's sentence, as Message draws it. */
  unread: WORDS.failed,
} as const;

/** A count against its target. */
const count = (w: { title: string; target: string }, value: number, target: number): Fact => ({ title: w.title, value: n(value), target: w.target, met: value >= target });

/** A share of the pages online for 30 days; with none online, "None yet" and why, neither met nor missed. */
const ofOnline = (w: { title: string; target: string; of: (part: number, whole: number) => string }, part: number, whole: number, target: number): Fact =>
  whole === 0 ? { title: w.title, value: PAGES.noneYet, target: PAGES.noneOnline, met: null } : { title: w.title, value: percent(part, whole), of: w.of(part, whole), target: w.target, met: reaches(part, whole, target) };

/** The section's six facts, in the sheet's order. */
export function pagesView(g: GateNumbers): Fact[] {
  const { very } = PAGES;
  return [
    count(PAGES.published, g.published, GATE.published),
    ofOnline(PAGES.inBio, g.inBio, g.online, GATE.inBio),
    ofOnline(PAGES.onPro, g.onPro, g.online, GATE.onPro),
    count(PAGES.paying, g.paying, GATE.paying),
    count(PAGES.waiting, g.waiting, GATE.waiting),
    // not drawn (approved on 16 December 2026): no answer at all, "None yet" and the target, quietly
    g.answers === 0 ? { title: very.title, value: PAGES.noneYet, target: very.target, met: null }
      : { title: very.title, value: percent(g.very, g.answers), of: very.of(g.very, g.answers), target: very.target, met: g.answers >= GATE.answers ? reaches(g.very, g.answers, GATE.very) : null },
  ];
}
