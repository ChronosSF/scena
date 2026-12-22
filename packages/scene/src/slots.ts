// What a scene has room for and leaves to its pages, read one way by the studio, which fills a page
// in, and by rebind.ts, which moves a page from one scene to another.

import type { LinkContent, PageDocument, Palette, SceneDocument, Slot } from "./types.ts";

/** A scene's slots in the order of its plain list: the ones it names there, then any it leaves out. */
export const slotOrder = (scene: SceneDocument): Slot[] =>
  [...new Set([...scene.fallback.order, ...scene.slots.map((s) => s.id)])].map((id) => scene.slots.find((s) => s.id === id)).filter((s) => s !== undefined);

/**
 * What a link starts as: on, worded as the slot's author worded it, and without an address.
 * A link that is on needs a title, and a scene may leave the default empty, so the slot's
 * label stands in (as it does in the renderer).
 */
export function defaultLink(slot: Slot): LinkContent {
  return {
    enabled: true, title: slot.defaults.title || slot.label, description: slot.defaults.description, cta: slot.defaults.cta, url: "",
    ...(slot.statusAware ? { status: "open" as const, statusNote: "" } : {}),
  };
}

/** The palettes a page on this scene may pick from. */
export const offeredPalettes = (scene: SceneDocument): Palette[] => {
  const ids = scene.editable.palettes;
  return ids === "all" ? scene.theme.palettes : scene.theme.palettes.filter((p) => ids.includes(p.id));
};

/** Whether a page may turn this slot off: the scene has to allow it, and the slot has to be optional. */
export const canTurnOff = (scene: SceneDocument, slot: Slot | undefined): boolean => !!slot && scene.editable.allowDisableSlots && slot.optional;

/**
 * The id each link not placed has on the page, in their order: a drawing's link goes by its slot's,
 * and these by the slot they were first on, which their clicks were counted under, with a number
 * after it where a slot of the scene, or a link before it, has that id. Worked out and not stored, so
 * that a slot added to a scene later never meets a page that has its id already.
 */
export function notPlacedIds(scene: SceneDocument, page: PageDocument | undefined): string[] {
  const taken = new Set((scene.slots || []).map((s) => s.id));
  return (page?.notPlaced ?? []).map(({ origin }) => {
    let id = origin.slot;
    for (let n = 2; taken.has(id); n++) id = `${origin.slot.slice(0, 60)}-${n}`;
    taken.add(id);
    return id;
  });
}
