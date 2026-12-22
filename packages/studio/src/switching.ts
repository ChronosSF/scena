// What the studio says as a page goes from one ready-made scene to another with its links (sheet
// AK, frames 1 to 4; the forms the sheet does not draw are named in docs/adr/0028-switching-scene.md):
// the question before, the toast after, and the note under the links not placed. Where the links go is the format's rule (@scena/scene,
// rebind.ts); this only counts and names them.

import type { PageDocument, Switched } from "@scena/scene";
import { capital, linkName, listed, numberWord } from "./words.ts";

/** Links by their names; more than four, by the first two and how many more there are. */
const named = (links: Switched["placed"]): string => {
  const names = links.map(linkName);
  return names.length > 4 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : listed(names);
};

/** Whether visitors find any of the links not placed in the plain list: one that is off is not in it, so with none on it is not said that they do. */
const inTheList = (page: PageDocument): boolean => page.fallbackList.show && !!page.notPlaced?.some((l) => l.enabled);

/** The question's paragraphs, under "Open Small desk?". */
export function switchQuestion({ page, placed, notPlaced }: Switched): string[] {
  const comes = "Your name, words, colours and links come with you.";
  const off = [...placed, ...notPlaced].filter((l) => !l.enabled);
  const stays = off.length ? [`${named(off)} ${off.length === 1 ? "stays" : "stay"} off.`] : [];
  if (!notPlaced.length) {
    const fits = placed.length > 1 ? [`Each of your ${numberWord(placed.length)} links goes on one of its drawings.`] : placed.length ? ["Your link goes on one of its drawings."] : [];
    return [[comes, ...fits, ...stays].join(" ")];
  }
  const one = notPlaced.length === 1;
  const where = inTheList(page) ? [one ? "It stays on your page in the plain list until you give it a drawing." : "They stay on your page in the plain list until you give them a drawing."]
    : page.fallbackList.show ? [] : [`Visitors do not see ${one ? "it" : "them"}: the plain list is off.`];
  return [
    comes,
    ...(placed.length ? [`${capital(numberWord(placed.length))} ${placed.length === 1 ? "link goes" : "links go"} on its drawings: ${named(placed)}.`] : []),
    [`${capital(numberWord(notPlaced.length))}${placed.length ? "" : one ? " link" : " links"} ${one ? "has" : "have"} no drawing there: ${named(notPlaced)}.`, ...where, ...stays].join(" "),
  ];
}

/** The note under the links not placed, in the panel. */
export const notPlacedNote = (page: PageDocument): string => [
  "These links have no drawing in this scene.",
  ...(inTheList(page) ? ["Visitors find them in the plain list."] : page.fallbackList.show ? [] : ["Visitors do not see them: the plain list is off."]),
  "Open one to give it a drawing.",
].join(" ");

/** The toast once the scene is open: with the links that came, or null for a new page. */
export function switchedToast(scene: string, comes: Switched | null): string {
  const on = comes?.placed.length ?? 0, off = comes?.notPlaced.length ?? 0, links = (n: number) => `${n} ${n === 1 ? "link" : "links"}`;
  if (off) return on ? `Opened ${scene}. ${links(on)} ${on === 1 ? "is" : "are"} on its drawings; ${off} ${off === 1 ? "is" : "are"} under Not placed.` : `Opened ${scene}. ${links(off)} ${off === 1 ? "is" : "are"} under Not placed.`;
  return on ? `Opened ${scene} with your ${on === 1 ? "link" : links(on)}.` : `Opened ${scene}. Choose a drawing to give it your link.`;
}
