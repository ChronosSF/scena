// A page's links when its scene changes (plan §2.2, issue 46), and a link not placed put on a
// drawing by hand. The founder's rule (sheet AK), with what it left open decided in
// docs/adr/0028-switching-scene.md:
// - the links that come are the ones the person changed from what the scene wrote, on or off;
// - each goes where it was, in a scene the page has been on; then, for the links that are on, to a
//   drawing of its kind, and then to any still free; all in the plain list's order. The rest are kept
//   whole on the page, not placed. A link that is off hides the drawing it has, so it has only one of
//   its own kind that no link still on took, and never one its scene does not let a page turn off;
// - a word left as the old scene wrote it becomes the new scene's; a typed one stays;
// - going back gives the page as it was. For that a link keeps where it was (LinkOrigin); a page
//   that went to one scene and came back, nothing moved by hand, is to the letter the document it was.
//
// Pure: rebind and switchScene leave what they are given alone. placeLink and removeNotPlaced change
// the page in hand, as the studio's own operations do (packages/studio, model.ts).

import { canonicalJson } from "./canonical.ts";
import { LIMITS } from "./constants.ts";
import { canTurnOff, defaultLink, offeredPalettes, slotOrder } from "./slots.ts";
import type { LinkContent, NotPlacedLink, PageDocument, SceneDocument, Slot } from "./types.ts";

type Words = Slot["defaults"];
const WORDS = ["title", "description", "cta"] as const;
const only = (words: Partial<Words>, keep: (w: keyof Words) => boolean): Partial<Words> => Object.fromEntries(WORDS.filter(keep).map((w) => [w, words[w]]));

/** Whether a link holds anything of the person's: it differs from what the scene wrote, or says that a word that reads as the scene's is typed (LinkOrigin, wrote). */
const isTheirs = ({ origin, ...link }: LinkContent, slot: Slot): boolean => {
  const own = { ...defaultLink(slot), status: "open", statusNote: "" }; // "open" is what a drawing with a sign says of a link with no status, too
  return !!origin?.wrote || canonicalJson({ ...own, ...link }) !== canonicalJson(own);
};

/** A link off its drawing (`slot`; null for one not placed, or on no drawing of its scene), with its words that are a scene's noted. */
function lift(link: LinkContent, slot: Slot | null, id = slot?.id ?? ""): NotPlacedLink {
  const { origin, ...rest } = link, wrote: Partial<Words> = origin?.wrote ?? (slot ? defaultLink(slot) : {});
  return { ...rest, origin: { slot: origin?.slot ?? id, kind: origin?.kind ?? slot?.kind ?? "custom", was: origin?.was ?? [], wrote: only(wrote, (w) => wrote[w] === link[w]) } };
}

/** The link on the drawing of `slot`: the words a scene wrote become this one's. It keeps its origin only while that says what the drawing does not. */
function settle({ origin, ...link }: NotPlacedLink, slot: Slot): LinkContent {
  const { wrote = {}, ...from } = origin, own = defaultLink(slot);
  const scenes = (w: keyof Words) => wrote[w] === link[w];
  const next: LinkContent = { ...link, ...only(own, scenes) };
  // a typed word that reads as the drawing's own would pass for the scene's from here on
  if (WORDS.some((w) => !scenes(w) && link[w] === own[w])) return { ...next, origin: { ...from, wrote: only(own, scenes) } };
  return from.was.length || from.kind !== slot.kind ? { ...next, origin: from } : next;
}

/** The page with `links` as its links not placed: no key when there are none. */
function withNotPlaced(page: PageDocument, links: NotPlacedLink[]): PageDocument {
  if (links.length) page.notPlaced = links; else delete page.notPlaced;
  return page;
}

/** A page moved to another scene, and the links that came: the ones on its drawings, as they were worded before, and the ones not placed (the page's own list), each in the order it had. */
export interface Switched {
  page: PageDocument;
  placed: NotPlacedLink[];
  notPlaced: NotPlacedLink[];
}

/** `remember`: whether the links keep where they were, on `from` and before it; without, the page is as if it had never been on another scene. */
function move(page: PageDocument, from: SceneDocument, to: SceneDocument, remember: boolean): Switched {
  const drawn = new Set(from.slots.map((s) => s.id));
  const coming = [
    ...slotOrder(from).flatMap((slot) => { const l = page.links[slot.id]; return l && isTheirs(l, slot) ? [{ link: lift(l, slot), at: slot.id as string | number | null }] : []; }),
    // a link for a drawing the scene does not have, as an import can leave one: on no page and in no panel until now
    ...Object.entries(page.links).flatMap(([id, l]) => (drawn.has(id) ? [] : [{ link: lift(l, null, id), at: null }])),
    ...(page.notPlaced ?? []).map((l, at) => ({ link: lift(l, null), at })),
  ].map(({ link, at }) => {
    const { was, wrote } = link.origin, here = at === null ? [] : [{ scene: from.id, at, ...(typeof at === "number" ? { wrote } : {}) }];
    if (from.id === to.id) return { link, home: here[0] };
    link.origin.was = remember ? [...was.filter((w) => w.scene !== to.id), ...here].slice(-LIMITS.scenesRemembered) : [];
    return { link, home: was.find((w) => w.scene === to.id) };
  });

  const slots = slotOrder(to), placed = new Map<string, NotPlacedLink>(), left = new Set(coming);
  const give = (goes: (c: (typeof coming)[number], slot: Slot) => boolean) => {
    for (const c of left) {
      const slot = slots.find((s) => !placed.has(s.id) && goes(c, s) && (c.link.enabled || canTurnOff(to, s)));
      if (slot) { placed.set(slot.id, c.link); left.delete(c); }
    }
  };
  const ofItsKind: Parameters<typeof give>[0] = (c, slot) => c.link.origin.kind === slot.kind;
  give((c, slot) => c.home?.at === slot.id);
  give((c, slot) => c.link.enabled && ofItsKind(c, slot));
  give((c) => c.link.enabled);
  give(ofItsKind); // the ones that are off: any other drawing left is better seen than hidden
  // the ones that were not placed in this scene before, in the order they had here, then the others
  const place = (c: (typeof coming)[number]) => (typeof c.home?.at === "number" ? c.home.at : LIMITS.notPlaced);
  const notPlaced = [...left].sort((a, b) => place(a) - place(b)).map(({ link, home }): NotPlacedLink => {
    // no drawing words it here: what is still a scene's in it reads as it did here before
    const words = only({ ...link.origin.wrote, ...home?.wrote }, (w) => link.origin.wrote?.[w] !== undefined);
    return { ...link, ...words, origin: { ...link.origin, wrote: words } };
  });

  const { wanted = page.theme.palette, ...theme } = page.theme, offered = offeredPalettes(to);
  const { heading } = page.fallbackList;
  const next: PageDocument = {
    ...page,
    scene: { id: to.id, version: to.version },
    theme: offered.some((p) => p.id === wanted) ? { ...theme, palette: wanted } : { ...theme, palette: (offered[0] ?? to.theme.palettes[0]!).id, wanted },
    links: Object.fromEntries(to.slots.map((s) => { const l = placed.get(s.id); return [s.id, l ? settle(l, s) : defaultLink(s)]; })),
    ...(heading !== undefined && heading === from.fallback.heading ? { fallbackList: { ...page.fallbackList, heading: to.fallback.heading } } : {}),
  };
  return { page: withNotPlaced(next, notPlaced), placed: coming.filter((c) => !left.has(c)).map((c) => c.link), notPlaced };
}

/** The page of `from` moved to `to`, with the links that came (Switched), for whoever has to name them. */
export function switchScene(page: PageDocument, from: SceneDocument, to: SceneDocument): Switched {
  const now = JSON.parse(JSON.stringify(page)) as PageDocument;
  // Back on the scene it began on, with nothing to remember: every link on a drawing of its own kind,
  // and the rule alone, from there, making the page it comes from. Then nothing is remembered.
  const plain = move(now, from, to, false).page;
  const began = !plain.notPlaced && !Object.values(plain.links).some((l) => l.origin);
  return move(now, from, to, !(began && canonicalJson(move(plain, to, from, true).page) === canonicalJson(now)));
}

/** The page of `fromScene` as a page of `toScene`: its links on the new scene's drawings by the rule above, the rest not placed, and its name, words and colours kept. */
export const rebind = (page: PageDocument, fromScene: SceneDocument, toScene: SceneDocument): PageDocument => switchScene(page, fromScene, toScene).page;

/**
 * Puts the link at `at` among the links not placed on the drawing of `slotId`. The link that was
 * there takes its place among them, when there is anything of the person's in it, and is returned as
 * `off`. A link that is off comes on where the scene does not let the drawing be turned off. Null,
 * with nothing changed, when the page has no such link or the scene no such slot.
 */
export function placeLink(page: PageDocument, scene: SceneDocument, at: number, slotId: string): { off: NotPlacedLink | null } | null {
  const links = page.notPlaced ?? [], link = links[at], slot = scene.slots.find((s) => s.id === slotId);
  if (!link || !slot) return null;
  const was = page.links[slotId], off = was && isTheirs(was, slot) ? lift(was, slot) : null;
  page.links[slotId] = settle(link.enabled || canTurnOff(scene, slot) ? link : { ...link, enabled: true, title: link.title.trim() ? link.title : defaultLink(slot).title }, slot);
  links.splice(at, 1, ...(off ? [off] : []));
  withNotPlaced(page, links);
  return { off };
}

/** Takes the link at `at` among the links not placed off the page. */
export function removeNotPlaced(page: PageDocument, at: number): void {
  withNotPlaced(page, (page.notPlaced ?? []).filter((_, i) => i !== at));
}
