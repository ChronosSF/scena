// Studio actions: everything the UI can ask for, in one place. Each one goes through
// store.change() so it is undoable and autosaved, and speaks its result.

import {
  LIMITS, documentKind, isSafeRasterUrl, migrate, placeLink, removeNotPlaced, switchScene, validatePage, validateScene,
  type Layer, type NotPlacedLink, type PageDocument, type Part, type SceneDocument, type SlotKind,
} from "@scena/scene";
import { layerCenter, renderPage, scaleOf, translateForCenter, type Point } from "@scena/renderer";
import {
  CANVASES, FIXED_SCENE, addDrawing, addSample as addSampleDoc, builtInDocs, canTurnOff, defaultLink, deskDocs, drawings, freshId, getLayer, hasWork as hasWorkDoc, isBuiltIn, makeClickable, makeDecor,
  linkName, notPlacedAt, notPlacedLinks, offeredPalettes, removeLayer,
  reorder as reorderDoc, round, setCanvas as setCanvasDoc, setKind as setKindDoc, setSurface as setSurfaceDoc, slotOf, slotRows, type NotPlaced, type Surface,
  moveDrawing as moveDrawingDoc, toggleHidden as toggleHiddenDoc,
} from "./model.ts";
import { ingestSvg, resanitizeFragment } from "./ingest/svg.ts";
import { ingestBackground, ingestRaster, isAnimatedImage, sniff } from "./ingest/raster.ts";
import { mergeFills, planFrames, type FramePlan } from "./ingest/frames.ts";
import {
  addBackgroundSample as addBackgroundSampleDoc, isBackground, removeLettering as removeLetteringDoc, setClip, setDarkVariant, setFit, setLettering,
  setLetteringOptions as setLetteringOptionsDoc, setPlacement, setTypeface as setTypefaceDoc, useAsBackground as useAsBackgroundDoc, useAsDrawing as useAsDrawingDoc, type Placement,
} from "./board.ts";
import { BACKGROUND_SAMPLES, currentOf } from "@scena/scenes";
import type { Asset, BackgroundFit, PartRole, RasterAsset, SvgInlineAsset } from "@scena/scene";
import {
  alignVectorFrames, dropUnusedAssets, fpsWords, frameCount, frameRows, frameTiming, mainParts, moveFrame as moveFrameDoc, removeFrame as removeFrameDoc,
  setTiming, writeFrames, type Timing,
} from "./frames.ts";
import { addressOf, blankDocs, store } from "./store.ts";
import { switchQuestion, switchedToast } from "./switching.ts";
import { announce, askFramesChoice, askReplace, closePicker, openPicker, toast } from "./ui.ts";
import { clone, download, kb, prettyName } from "./util.ts";

const st = () => store.getSnapshot();

export function select(id: string | null, focus?: "layer" | "list"): void {
  store.select(id);
  if (id && focus) store.requestFocus(focus, id);
}

/**
 * A drawing was tapped in the preview (preview-message.ts found it in the scene): select it, and
 * bring its link's title to the keyboard. The inspector acts on the focus request. `id` is a
 * selection: a link not placed is brought up the same way (its row in the publish dialog).
 */
export function editLink(id: string): void {
  const { scene, page } = st(), layer = getLayer(scene, id), loose = notPlacedAt(scene, page, id);
  if (!layer && !loose) return;
  store.select(id);
  store.requestFocus("title", id);
  announce(`${loose ? linkName(loose.link) : layer!.name || id} selected. Its link is in the panel.`);
}

/** Puts a link not placed on a slot's drawing, whose own link takes its place under Not placed: one undo step. The drawing is selected, and the inspector, which shows its link now, takes the focus. */
export function putOnDrawing({ link, at }: NotPlaced, slotId: string): void {
  const row = slotRows(st().scene).find((r) => r.slot.id === slotId);
  if (!row) return;
  const name = linkName(link);
  let off: NotPlacedLink | null = null;
  store.change(({ scene, page }) => {
    off = placeLink(page, scene, at, slotId)?.off ?? null;
    return { sel: row.layer.id };
  }, { alone: true });
  store.requestFocus("panel", row.layer.id);
  announce(`${name} is on ${row.slot.label}.${off ? ` ${linkName(off)} is under Not placed.` : ""}`);
}

/** Takes a link not placed off the page: one undo step. The focus goes to the row after it, or before it, or to the last of the drawings' links; where there are no rows (the Preview), to the inspector. */
export function removeLink({ link, at, sel }: NotPlaced): void {
  const { scene, page, view } = st(), rows = [...slotRows(scene).map((r) => r.layer.id), ...notPlacedLinks(scene, page).map((l) => l.sel)];
  const i = rows.indexOf(sel), next = rows[i + 1] ?? rows[i - 1];
  store.change((s) => { removeNotPlaced(s.page, at); return { sel: null }; }, { alone: true });
  announce(`Removed ${linkName(link)}.`);
  if (view === "preview" || !next) { store.requestFocus("panel", ""); return; }
  store.set({ tab: "layers" }); // on a phone, where the rows are
  store.requestFocus("list", next);
}

export function toggleClickable(id: string): void {
  const layer = getLayer(st().scene, id);
  if (!layer) return;
  const name = layer.name || id;
  store.change(({ scene, page, stash }) => {
    if (layer.type === "object") {
      const saved = makeDecor(scene, page, id);
      stash[id] = { ...(stash[id] || {}), ...saved };
      announce(`${name} is decoration again. Its link is kept in case you switch back.`);
    } else {
      makeClickable(scene, page, id, stash[id] || {});
      announce(`${name} is clickable. Add a title and a link below.`);
    }
  });
}

export function setKind(slotId: string, kind: SlotKind): void {
  store.change(({ scene, page }) => setKindDoc(scene, page, slotId, kind));
}

export function remove(id: string): void {
  const { scene } = st();
  const layer = getLayer(scene, id);
  if (!layer) return;
  const order = scene.layers.filter((l) => l.type !== "background").map((l) => l.id);
  const i = order.indexOf(id);
  store.change((s) => {
    removeLayer(s.scene, s.page, id);
    delete s.stash[id];
    return s.sel === id ? { sel: null } : {};
  });
  announce(`Deleted ${layer.name || id}.`);
  const next = order[i + 1] || order[i - 1];
  if (next) store.requestFocus("list", next);
}

export function reorder(id: string, dir: 1 | -1): void {
  store.change(({ scene }) => {
    if (!reorderDoc(scene, id, dir)) announce(dir > 0 ? "Already at the front." : "Already at the back.");
  });
}

export function toggleHidden(id: string): void {
  const { scene, page } = st();
  const layer = getLayer(scene, id);
  if (!layer) return;
  // a built-in scene decides which of its links a page may turn off; in a scene of your own, you do
  if (isBuiltIn(scene) && layer.type === "object" && page.links[layer.slotId] && page.links[layer.slotId]!.enabled !== false && !canTurnOff(scene, slotOf(scene, layer))) {
    toast(`${layer.name || id} is part of this scene and stays on the page.`, "error");
    return;
  }
  let hidden = false;
  store.change((s) => { hidden = toggleHiddenDoc(s.scene, s.page, s.stash, id); });
  announce(`${layer.name || id} ${hidden ? "hidden from the page" : "shown on the page"}.`);
}

/** Drag-and-drop or keyboard move in the front-to-back list (0 is the front). */
export function moveDrawing(id: string, frontIndex: number): void {
  store.change(({ scene }) => { moveDrawingDoc(scene, id, frontIndex); });
}

export function renameScene(name: string): void {
  store.change(({ scene }) => { scene.name = name; });
}

export function rotateTo(id: string, deg: number): void {
  store.change(({ scene }) => {
    const layer = getLayer(scene, id);
    if (!layer) return;
    const t = translateForCenter(scene, layer, layerCenter(scene, layer), deg, scaleOf(layer));
    layer.transform = { ...layer.transform!, x: round(t.x), y: round(t.y), rotate: deg };
  });
}

export function scaleTo(id: string, s: number): void {
  const sc = Math.min(20, Math.max(0.03, s));
  store.change(({ scene }) => {
    const layer = getLayer(scene, id);
    if (!layer) return;
    const t = translateForCenter(scene, layer, layerCenter(scene, layer), layer.transform?.rotate || 0, sc);
    layer.transform = { ...layer.transform!, x: round(t.x), y: round(t.y), scale: sc };
  });
}

export function moveTo(id: string, axis: "x" | "y", v: number): void {
  store.change(({ scene }) => {
    const layer = getLayer(scene, id);
    if (layer?.transform) layer.transform = { ...layer.transform, [axis]: v };
  });
}

export const setSurface = (s: Surface) => store.change(({ scene }) => setSurfaceDoc(scene, s));

export function setCanvas(id: string): void {
  const c = CANVASES.find((x) => x.id === id);
  if (c) store.change(({ scene }) => setCanvasDoc(scene, c.w, c.h));
}

export function addSample(key: string): void {
  let name = "";
  let id = "";
  store.change(({ scene, stash }) => {
    const { layer } = addSampleDoc(scene, key);
    stash[layer.id] = { sample: key };
    name = layer.name || key;
    id = layer.id;
    return { sel: layer.id };
  });
  toast(`Added ${name}. Make it clickable to give it a link.`);
  store.requestFocus("layer", id);
}

export function undo(): void { if (store.undo()) toast("Undone."); }
export function redo(): void { if (store.redo()) toast("Redone."); }

export function startBlank(): void {
  store.checkpoint();
  store.change(() => blankDocs(), { noHistory: true });
  toast("Started over with an empty canvas.");
}

/** Whether opening another scene would replace something of the user's (model.ts, hasWork). */
const hasWork = (): boolean => hasWorkDoc(st().scene, st().page);

/**
 * Opening a scene replaces the one on the canvas, and autosave follows within a moment, so
 * when there is work there the studio asks first. `ask: false` is for a caller that already has
 * (the Start over dialog).
 */
export async function openDesk(o: { ask?: boolean } = {}): Promise<void> {
  if (o.ask !== false && hasWork() && !(await askReplace("Pia's finished desk"))) return;
  store.checkpoint();
  store.change(() => ({ ...deskDocs(), sel: null, stash: {} }), { noHistory: true });
  toast("Opened Pia's desk. It is the same scene format your drawings use.");
}

/**
 * A ready-made scene, chosen in the picker: its drawings are fixed, and its page is new, made
 * from the scene's own wording, to be filled in. Over another ready-made scene whose page has
 * something typed, that page goes along instead: its links on the new drawings, the rest not placed
 * (@scena/scene, rebind.ts; docs/adr/0028-switching-scene.md). It opens in the editor whatever view
 * the picker was opened from, and the picker closes. Resolves false, with the picker still open,
 * when there was work on the canvas and the user chose to stay with it.
 */
export async function openBuiltIn(builtIn: SceneDocument): Promise<boolean> {
  const work = hasWork();
  const going = () => { const { scene, page } = st(); return work && isBuiltIn(scene) ? switchScene(page, scene, builtIn) : null; };
  let comes = going();
  // more than a page keeps (LIMITS), as one put together by hand and imported may: none is dropped, so it is not opened
  if (comes && comes.notPlaced.length > LIMITS.notPlaced) {
    toast(`${builtIn.name} would leave ${comes.notPlaced.length} links not placed, and a page keeps ${LIMITS.notPlaced} at most. Remove some first.`, "error");
    return false;
  }
  if (work && !(await askReplace(builtIn.name, comes && switchQuestion(comes)))) return false;
  comes = going(); // the page as it is now: a host may have given it an address, or opened its own, while the question stood
  store.change(() => ({ ...builtInDocs(builtIn), ...(comes ? { page: comes.page } : {}), sel: null, stash: {} }), { alone: true });
  store.set({ view: "edit", tab: "layers", playFrames: true, frameAt: 0 });
  closePicker();
  toast(switchedToast(builtIn.name, comes));
  return true;
}

/**
 * The scene picker, opened by a host as the studio opens (the web app, from its landing page's
 * "Start with a scene"), and only over the empty start: no drawing on the canvas, nothing of the
 * person's on the page (hasWork), and no work of theirs set aside in this browser. Anywhere else the
 * studio opens as it would have, so that the picker never comes up over someone's work. Says
 * whether it opened.
 */
export function openPickerAtStart(): boolean {
  if (drawings(st().scene).length || hasWork() || st().setAside) return false;
  openPicker();
  return true;
}

/** True, with a word to the user, when the open scene is built-in and so takes no drawings. */
export function refusesDrawings(): boolean {
  if (!isBuiltIn(st().scene)) return false;
  toast(FIXED_SCENE, "error");
  return true;
}

// ------------------------------------------------------------------ files

/**
 * Ingest dropped or picked SVG and PNG files through the sanitiser and the raster pipeline.
 * Several drawings at once may be the frames of one animation, so the studio asks; an
 * animated PNG or WebP on its own becomes a frame-animated drawing.
 */
export async function addFiles(files: File[], at?: Point | null): Promise<void> {
  if (refusesDrawings()) return;
  const kinds = await Promise.all(files.map(async (f) => {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const t = sniff(bytes);
    return { t, animated: isAnimatedImage(bytes, t) };
  }));
  const drawable = kinds.every((k) => k.t === "svg" || k.t === "png" || k.t === "webp");
  const oneKind = kinds.every((k) => (k.t === "svg") === (kinds[0]!.t === "svg"));
  if (files.length > 1 && drawable && oneKind) {
    const choice = await askFramesChoice(files.length);
    if (!choice) return;
    if (choice === "frames") return addAnimatedDrawing(files, at);
  } else if (files.length === 1 && kinds[0]!.animated) {
    return addAnimatedDrawing(files, at);
  }
  return addSeparately(files, at);
}

async function addSeparately(files: File[], at?: Point | null): Promise<void> {
  let pos = at || null;
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = sniff(bytes);
      const base = file.name.replace(/\.[^.]+$/, "");
      const id = freshId(st().scene, base || "drawing");
      const name = prettyName(base);
      let msg: string;
      if (type === "svg") {
        const r = await ingestSvg(new TextDecoder().decode(bytes), { prefix: id, name: file.name });
        store.change(({ scene }) => { addDrawing(scene, { id, name, assets: r.assets, parts: r.parts, at: pos }); return { sel: id }; });
        const bits = [r.report.recoloured.length ? `recoloured to the palette${r.report.split ? ", fills printed off-register" : ""}` : "kept its own colours"];
        if (r.report.removed.length) bits.push(`removed ${r.report.removed.join(", ")}`);
        msg = `Added ${name}: ${r.report.nodes} shapes, ${bits.join("; ")}.`;
      } else {
        const r = await ingestRaster(bytes, { id, name: file.name });
        rasterSources.set(id, file); // kept for this session: "Use as background" re-reads it at full size
        store.change(({ scene }) => { addDrawing(scene, { id, name, assets: [r.asset], parts: [{ asset: id, role: "lines" }], at: pos }); return { sel: id }; });
        msg = `Added ${name}: ${r.report.trimmed ? `trimmed the empty canvas, ${r.report.original} to ${r.report.final}` : r.report.final}, ${kb(r.report.outBytes)}.`;
      }
      toast(msg);
      if (pos) pos = { x: pos.x + 24, y: pos.y + 24 };
    } catch (err) {
      toast(`${file.name} was not added. ${(err as Error).message}`, "error");
    }
  }
}

// ------------------------------------------------------------------ frames (ADR 0002)

/** Hands out asset ids not used in the scene or earlier in the same batch. */
function idMaker(scene: SceneDocument): (base: string) => string {
  const taken = new Set<string>();
  return (base) => {
    let n = 1, id = freshId(scene, `${base}${n}`);
    while (taken.has(id)) id = freshId(scene, `${base}${++n}`);
    taken.add(id);
    return id;
  };
}

/** Applies a frame plan to a drawing: assets in, padded assets replaced, rows written, boxes aligned. */
function applyPlan(scene: SceneDocument, layer: Layer, plan: FramePlan, timing: Timing): void {
  for (const a of plan.replace) scene.assets[a.id] = a;
  for (const a of plan.add) scene.assets[a.id] = a;
  const main = (layer.parts || []).filter((p) => !p.when);
  if (main.length !== plan.roles.length || main.some((p, j) => p.role !== plan.roles[j])) {
    // the drawing's main parts change shape (fills folded into lines): rebuild them, keep the state parts
    const keep = (layer.parts || []).filter((p) => p.when);
    layer.parts = [...plan.roles.map((role, j): Part => ({ asset: plan.rows[0]![j]!, role })), ...keep];
    delete layer.asset;
  }
  writeFrames(layer, plan.rows, timing);
  alignVectorFrames(scene, layer);
  dropUnusedAssets(scene);
}

const planSummary = (plan: FramePlan) => (plan.notes.length ? `; ${plan.notes.join("; ")}` : "");

/** Several files as the frames of one new drawing, frame 1 first (in the order given). */
export async function addAnimatedDrawing(files: File[], at?: Point | null): Promise<void> {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const base = sorted[0]!.name.replace(/\.[^.]+$/, "").replace(/[-_ ]?\d+$/, "") || "drawing";
  try {
    const scene0 = st().scene;
    const id = freshId(scene0, base);
    const plan = await planFrames(scene0, null, sorted, idMaker(scene0), id);
    const name = prettyName(base);
    store.change(({ scene }) => {
      const parts: Part[] = plan.roles.map((role, j) => ({ asset: plan.rows[0]![j]!, role }));
      const layer = addDrawing(scene, { id, name, assets: plan.add, parts, at });
      applyPlan(scene, layer, plan, { ...frameTiming(layer), ...(plan.fps ? { fps: plan.fps } : {}) });
      return { sel: id, frameAt: 0, playFrames: true };
    });
    const layer = getLayer(st().scene, id)!;
    toast(`Added ${name} with ${frameCount(layer)} frames at ${fpsWords(frameTiming(layer).fps)}${planSummary(plan)}.`);
  } catch (err) {
    toast(`Those frames were not added. ${(err as Error).message}`, "error");
  }
}

/** Appends frames to a drawing (the Frames section's upload and drop). */
export async function addFrames(layerId: string, files: File[]): Promise<void> {
  const layer0 = getLayer(st().scene, layerId);
  if (!layer0 || !files.length) return;
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  try {
    const scene0 = st().scene;
    const plan = await planFrames(scene0, layer0, sorted, idMaker(scene0), layerId);
    store.change(({ scene }) => {
      const layer = getLayer(scene, layerId);
      if (!layer) return;
      applyPlan(scene, layer, plan, { ...frameTiming(layer), ...(plan.fps && frameCount(layer) < 2 ? { fps: plan.fps } : {}) });
    });
    const n = frameCount(getLayer(st().scene, layerId)!);
    toast(`Added ${plan.added} frame${plan.added === 1 ? "" : "s"}: ${n} in all${planSummary(plan)}.`);
  } catch (err) {
    toast(`No frames were added. ${(err as Error).message}`, "error");
  }
}

export function moveFrame(layerId: string, from: number, to: number): void {
  let moved = false;
  store.change(({ scene }) => { const l = getLayer(scene, layerId); if (l) moved = moveFrameDoc(l, from, to); });
  if (moved) {
    store.set({ frameAt: to });
    announce(`Frame ${from + 1} is now frame ${to + 1}.`);
  }
}

export function removeFrame(layerId: string, k: number): void {
  let left = 0;
  store.change(({ scene }) => {
    const l = getLayer(scene, layerId);
    if (l && removeFrameDoc(scene, l, k)) left = frameCount(l);
  });
  if (!left) return;
  store.set({ frameAt: Math.min(k, left - 1) });
  announce(left > 1 ? `Removed frame ${k + 1}; ${left} frames left.` : "Removed the frame; the drawing is still again.");
}

export function setFrameTiming(layerId: string, patch: Partial<Timing>): void {
  store.change(({ scene }) => { const l = getLayer(scene, layerId); if (l) setTiming(l, patch); });
}

/** Animate on the canvas, or hold frame `at` (and show the onion skin while the Frames section is open). */
export function showFrame(at: number | null): void {
  if (at === null) store.set({ playFrames: true });
  else store.set({ playFrames: false, frameAt: at });
}

// ------------------------------------------------------------------ board and header (ADR 0003)

/** The original files of raster drawings added this session, by asset id. */
const rasterSources = new Map<string, File>();

const PLACEMENT_WORDS: Record<Placement, string> = { replace: "replacing the mat", over: "over the mat" };

/**
 * Ingests one file as background art: a raster untrimmed at board size (WebP), an SVG as usual.
 * `all` is the art as one asset (an SVG's fills and lines merged), for dark variants.
 */
async function backgroundArt(file: File, id: string): Promise<{ assets: Asset[]; parts?: { asset: string; role: PartRole }[]; all: Asset; raster: boolean; note: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (sniff(bytes) === "svg") {
    const r = await ingestSvg(new TextDecoder().decode(bytes), { prefix: id, name: file.name });
    return { assets: r.assets, parts: r.parts, all: r.all, raster: false, note: r.report.recoloured.length ? "recoloured to the palette" : "its own colours" };
  }
  const r = await ingestBackground(bytes, { id, name: file.name, canvas: st().scene.canvas });
  return { assets: [r.asset], all: r.asset, raster: true, note: `${r.report.final} ${r.report.format}, ${kb(r.report.outBytes)}` };
}

/** Files dropped on, or chosen in, the Background group. A raster replaces the mat; a drawn SVG goes over it. */
export async function addBackgrounds(files: File[]): Promise<void> {
  for (const file of files) {
    try {
      const base = file.name.replace(/\.[^.]+$/, "") || "background";
      const id = freshId(st().scene, base);
      const art = await backgroundArt(file, id);
      const placement: Placement = art.raster ? "replace" : "over";
      store.change(({ scene, stash }) => {
        for (const a of art.assets) scene.assets[a.id] = a;
        scene.layers.push({ id, type: "background", name: prettyName(base), ...(art.parts ? { parts: art.parts } : { asset: art.assets[0]!.id }) });
        setPlacement(scene, stash, id, placement);
        return { sel: id };
      });
      toast(`Added ${prettyName(base)} as the background, ${PLACEMENT_WORDS[placement]}: ${art.note}.`);
    } catch (err) {
      toast(`${file.name} was not added. ${(err as Error).message}`, "error");
    }
  }
}

export function addBackgroundSample(key: string): void {
  const sample = BACKGROUND_SAMPLES.find((b) => b.key === key);
  if (!sample) return;
  store.change(({ scene, stash }) => ({ sel: addBackgroundSampleDoc(scene, stash, key) }));
  toast(`Added ${sample.name} as the background, ${PLACEMENT_WORDS.over}.`);
}

/** A drawing becomes the background. A raster added this session is re-read at board size first. */
export async function useAsBackground(layerId: string, placement?: Placement): Promise<void> {
  const layer = getLayer(st().scene, layerId);
  if (!layer || isBackground(st().scene, layer)) return;
  const main = mainParts(layer);
  const only = main.length === 1 ? st().scene.assets[main[0]!.asset] : undefined;
  const raster = only?.kind === "raster";
  let fresh: RasterAsset | null = null;
  const src = only && rasterSources.get(only.id);
  if (src) {
    try { fresh = (await ingestBackground(new Uint8Array(await src.arrayBuffer()), { id: only.id, name: src.name, canvas: st().scene.canvas })).asset; } catch { fresh = null; }
  }
  const where = placement || (raster ? "replace" : "over");
  store.change(({ scene, page, stash }) => {
    if (fresh) scene.assets[fresh.id] = fresh;
    useAsBackgroundDoc(scene, page, stash, layerId, where);
    return { sel: layerId };
  });
  toast(`${layer.name || layerId} is the background now, ${PLACEMENT_WORDS[where]}. "Use as drawing" puts it back.`);
}

export function useAsDrawing(layerId: string): void {
  const layer = getLayer(st().scene, layerId);
  store.change(({ scene, stash }) => { useAsDrawingDoc(scene, stash, layerId); return { sel: layerId }; });
  announce(`${layer?.name || layerId} is a drawing again.`);
}

export const setBackgroundPlacement = (id: string, p: Placement) => store.change(({ scene, stash }) => setPlacement(scene, stash, id, p));
export const setBackgroundFit = (id: string, fit: BackgroundFit) => store.change(({ scene }) => setFit(scene, id, fit));
export const setBackgroundClip = (id: string, clip: boolean) => store.change(({ scene }) => setClip(scene, id, clip));

/** A dark-mode variant of a background: the same kind of art as the background itself. */
export async function addDarkVariant(layerId: string, file: File): Promise<void> {
  const scene0 = st().scene;
  const layer = getLayer(scene0, layerId);
  const base = layer?.asset ? scene0.assets[layer.asset] : undefined;
  if (!layer || !base) { toast("A dark variant needs a background made of one image.", "error"); return; }
  try {
    const id = freshId(scene0, `${layerId}-dark`);
    const art = await backgroundArt(file, id);
    if (art.raster !== (base.kind === "raster")) throw new Error(`the background is ${base.kind === "raster" ? "a PNG" : "an SVG"}; its dark variant has to be too.`);
    const asset = art.all;
    store.change(({ scene }) => { scene.assets[asset.id] = asset; setDarkVariant(scene, layerId, asset.id); });
    toast(`Added a dark-mode variant: ${art.note}.`);
  } catch (err) {
    toast(`The dark variant was not added. ${(err as Error).message}`, "error");
  }
}
export const removeDarkVariant = (id: string) => store.change(({ scene }) => setDarkVariant(scene, id, null));

/** The hand-lettered name from a file: an SVG (recoloured with the palette) or a PNG. */
export async function setLetteringFile(file: File): Promise<void> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = freshId(st().scene, "name-lettering");
    let asset: Asset, note: string;
    if (sniff(bytes) === "svg") {
      const r = await ingestSvg(new TextDecoder().decode(bytes), { prefix: id, name: file.name });
      asset = r.all.id === id ? r.all : { ...r.all, id };
      note = r.report.recoloured.length ? "recoloured to the palette, with the riso shadow" : "in its own colours";
    } else {
      const r = await ingestRaster(bytes, { id, name: file.name });
      asset = r.asset;
      note = `${r.report.final} PNG, on a paper sticker in dark mode`;
    }
    store.change(({ scene }) => { scene.assets[asset.id] = asset; setLettering(scene, asset.id); });
    toast(`Your lettered name is in the header: ${note}. The typed name stays for screen readers and the page title.`);
  } catch (err) {
    toast(`${file.name} was not used. ${(err as Error).message}`, "error");
  }
}

/** A drawing on the canvas becomes the lettered name (frame 1, fills folded into the lines). */
export async function useAsLettering(layerId: string): Promise<void> {
  const scene0 = st().scene;
  const layer = getLayer(scene0, layerId);
  if (!layer) return;
  const parts = mainParts(layer);
  const ids = frameRows(layer)[0] ?? []; // frame 1 of every main part
  const assets = ids.map((id) => scene0.assets[id]).filter((a): a is Asset => !!a && (a.kind === "svg-inline" || a.kind === "raster"));
  if (!assets.length || (assets.length > 1 && assets.some((a) => a.kind === "raster"))) { toast("This drawing cannot be used as lettering.", "error"); return; }
  // one image is used as it is; an ingested SVG's fills and lines are folded into one
  let merged: Asset | null = null;
  if (assets.length > 1) {
    const byRole = (role: PartRole) => scene0.assets[ids[parts.findIndex((p) => p.role === role)] || ""] as SvgInlineAsset | undefined;
    const fills = byRole("fills"), lines = byRole("lines");
    if (!fills || !lines) { toast("This drawing cannot be used as lettering.", "error"); return; }
    merged = await mergeFills(fills, lines, freshId(scene0, "name-lettering"));
  }
  const assetId = merged ? merged.id : assets[0]!.id;
  store.change((s) => {
    if (merged) s.scene.assets[merged.id] = merged;
    setLettering(s.scene, assetId); // before the layer goes, so the asset survives the clean-up
    removeLayer(s.scene, s.page, layerId);
    delete s.stash[layerId];
    return { sel: null };
  });
  toast(`${layer.name || layerId} is your lettered name now, in the header.`);
}

export const removeLettering = () => { store.change(({ scene }) => removeLetteringDoc(scene)); announce("Lettering removed; the typed name shows again."); };
export const setLetteringOptions = (o: { maxWidth?: number; tilt?: boolean }) => store.change(({ scene }) => setLetteringOptionsDoc(scene, o));

export function setTypeface(family: string): void {
  store.change(({ scene }) => { setTypefaceDoc(scene, family); });
  announce(`Typeface: ${family}.`);
}

/** Import scene and/or page JSON. Returns the problems found; nothing changes unless there are none. */
export async function importFiles(files: File[]): Promise<string[]> {
  let scene: SceneDocument | null = null, page: PageDocument | null = null;
  const problems: string[] = [];
  for (const f of files) {
    try {
      const doc: unknown = JSON.parse(await f.text());
      const kind = documentKind(doc);
      if (!kind) { problems.push(`${f.name}: not a scene or page file.`); continue; }
      if (kind === "scene") scene = migrate(doc, "scene"); else page = migrate(doc, "page");
    } catch (e) {
      problems.push(`${f.name}: ${(e as Error).message}`);
    }
  }
  if (scene) {
    // A ready-made scene's file as it ships, or as it shipped at an earlier version, untouched, is
    // that scene as it ships now, as saved work is (store.ts, readSaved): its drawings are the app's
    // own, taken from this build and not from the file, and cleaning them would make a copy that is
    // no longer the scene as it ships. The page is pinned to it below. docs/adr/0025-scene-versions.md
    const now = currentOf(scene);
    if (now) scene = clone(now);
    else {
      for (const a of Object.values(scene.assets || {})) {
        try {
          if (a.kind === "svg-inline") a.src = resanitizeFragment(a.src);
          if (a.kind === "raster" && !isSafeRasterUrl(a.url)) throw new Error("raster is not a PNG or WebP data URL");
        } catch (e) {
          problems.push(`asset "${a.id}" was rejected: ${(e as Error).message}`);
        }
      }
    }
    problems.push(...validateScene(scene).map((e) => `scene: ${e}`));
  }
  if (page) problems.push(...validatePage(page).map((e) => `page: ${e}`));
  if (!scene && !page && !problems.length) problems.push("No files were read.");
  if (problems.length) return problems;
  // The pair is put together first and checked as a pair, so nothing changes unless it holds.
  const nextScene = scene || st().scene;
  const nextPage = page || clone(st().page);
  if (scene && !page) {
    // the page in hand moves to the new scene: it gets the scene's slots, and keeps to what the scene allows
    for (const sl of scene.slots) {
      const l = nextPage.links[sl.id];
      if (!l) nextPage.links[sl.id] = defaultLink(sl);
      else if (l.enabled === false && !canTurnOff(scene, sl)) { l.enabled = true; if (!l.title.trim()) l.title = sl.defaults.title || sl.label; }
    }
  }
  const offered = offeredPalettes(nextScene);
  if (!offered.some((p) => p.id === nextPage.theme.palette)) nextPage.theme.palette = (offered.find((p) => p.id === nextScene.theme.defaultPalette) || offered[0] || nextScene.theme.palettes[0]!).id;
  nextPage.scene = { id: nextScene.id, version: nextScene.version };
  const mismatch = validatePage(nextPage, nextScene).map((e) => `page: ${e}`);
  if (mismatch.length) return mismatch;
  store.change(() => ({ scene: nextScene, page: nextPage, sel: null, stash: {} }));
  toast(`Imported ${[scene && "scene", page && "page"].filter(Boolean).join(" and ")}.`);
  return [];
}

/** What the exported files are named after: the page's address, or "page" for a page that has none (StudioProps.address). */
export const fileBase = () => addressOf(st()) || "page";

export function downloadPage(): void {
  const { scene, page } = st();
  download(`${fileBase()}.html`, renderPage(scene, page).html, "text/html");
  announce("Page downloaded.");
}
export function downloadScene(): void {
  const { scene } = st();
  download(`${scene.id}.scene.json`, JSON.stringify(scene, null, 2), "application/json");
}
export function downloadPageData(): void {
  download(`${fileBase()}.page.json`, JSON.stringify(st().page, null, 2), "application/json");
}

/**
 * Saved work that did not open (store.ts, openSaved), handed back as a file that can be
 * corrected and imported. The names are fixed: the documents' own ids are not checked.
 */
export function downloadSetAside(part: "scene" | "page"): void {
  const work = store.setAsideWork();
  if (!work) return;
  const doc = part === "scene" ? work.scene : work.page;
  if (doc && typeof doc === "object") download(`set-aside.${part}.json`, JSON.stringify(doc, null, 2), "application/json");
  else download("set-aside-work.txt", work.raw);
}
export function discardSetAside(): void {
  store.discardSetAside();
  toast("Discarded the saved work that did not open.");
}

/** Canvas coordinates of a screen point over the stage, or null. */
export function canvasPoint(clientX: number, clientY: number): Point | null {
  const svg = document.querySelector<SVGSVGElement>("#stage .st-svg svg");
  const m = svg?.getScreenCTM();
  if (!m) return null;
  const pt = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  return { x: pt.x, y: pt.y };
}
