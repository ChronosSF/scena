// renderPage(scene, page, opts) -> { html, warnings }
// A pure function: no DOM, no network, no clock. The studio calls renderParts() for its
// live canvas and renderPage() for preview and export; Node calls renderPage() in tests,
// tools and (later) the publish step. Art is data, behaviour is the platform: boil, lift,
// ring, panel, fallback list, dark mode and reduced motion all come from here, for
// built-in scenes and uploads alike.

import {
  ADDRESS_PREFIX, FRAMES, MAT_SHAPE, STATUS_TEXT, STATUS_WORD, fontFile, fragmentProblem, hasSubset, isHandle, isSafeRasterUrl, isUploadedBackground, notPlacedIds, publicUrl, safeHref, safeId,
  type Asset, type BBox, type CommissionStatus, type FramePlay, type Layer, type LinkContent, type Palette, type PageDocument, type Part,
  type ProceduralAsset, type SceneDocument, type Slot, type When,
} from "@scena/scene";
import { esc, jsonForScript, num, plain } from "./escape.ts";
import { noticeCss, pageCss, pageFace, fontsHref, fontsSource } from "./css.ts";
import { bboxOf, layerBBox, scaleOf, transformAttr, hotspotGeometry, type HotspotGeometry } from "./geometry.ts";
import { RUNTIME_JS, RUNTIME_SHA256 } from "./runtime.generated.ts";

const WHEN_CLASS: Partial<Record<When, string>> = { idle: "w-idle", selected: "w-sel", "theme:dark": "w-dark", "theme:light": "w-light" };

export interface RenderOptions {
  /** Links show a toast instead of navigating (demo pages, studio preview). */
  demo?: boolean;
  /** Studio canvas: every drawing gets data-layer and is focusable; no hit layer. */
  editor?: boolean;
  /** Slot id to render in the selected state, with the panel filled. */
  selected?: string;
  /**
   * Prefix for element and filter ids (the studio canvas uses "ed-"). Use letters, digits, "-"
   * and "_" only: any other character is written as "_", with a warning, so the ids in the
   * markup would no longer be the ones the caller expects, and two prefixes could become one.
   */
  idPrefix?: string;
  /** Studio: blob: URLs for rasters instead of data: URLs. */
  assetHref?: (asset: Asset) => string;
  /** CSS root for renderParts (".stage" in the studio); ":root" by default. */
  scope?: string;
  /**
   * Studio canvas and preview only: animate even when the viewer's OS asks for reduced
   * motion, so a presenter can show the boil. Never used for export.
   */
  forceMotion?: boolean;
  /**
   * The studio's Preview only: when a drawing is activated, the runtime posts its slot id to the
   * frame's parent, so the studio can bring up that link's form; and a page rendered with a
   * drawing `selected` keeps its place as it loads: where it was last scrolled to, or its open
   * panel in view right after a tap. Never used for export, the scene picker's cards or a
   * published page, which post nothing and never scroll themselves.
   */
  editorPreview?: boolean;
  /**
   * Where the curated typefaces' files are served from, ending in "/": a path on the page's own
   * origin ("/fonts/", a published page) or an absolute address (the web app's studio, whose
   * frames have no origin of their own). The page then asks nothing of any other origin: the
   * @font-face rules of its face with its fallback face, a preload of its files, and a policy
   * that names that origin alone for fonts. Without it the page links its face from Google
   * Fonts, as the single-file studio and the pages it exports do (ADR 0012).
   */
  fonts?: string;
  /**
   * A publish only: the address of the page's link preview image (renderOg), which the publish
   * function made and uploaded beside the page. The page then names it, and itself, to link
   * previews (cardTags), says that it has no icon (NO_ICON), has a description when it has none of
   * its own (PUBLISHED_DESCRIPTION), and has "Report this page" and "Privacy" in its foot, after the
   * badge; every other render (the studio's Preview, the demo, an export) is as it was without it.
   */
  card?: string;
  /**
   * A publish only: the id of the page and the id of the revision it is stored under (the publish
   * function's, apps/web/publishing/decide.ts). The page's runtime then sends a view and its clicks
   * with them to its own origin (@scena/scene/beacon, plan §6.4), and its policy allows that origin
   * for them and nothing else. Every other render (the studio's canvas and Preview, the scene
   * picker's cards, the demo pages, an export, the web app's studio) carries neither, sends nothing,
   * and is as it was without it.
   */
  ids?: { page: string; revision: string };
}

/** The link preview image (renderOg, card.ts): Open Graph's large card, 1.91 to 1, in PNG. */
export const CARD = { width: 1200, height: 630, type: "image/png" } as const;

/** Per-link data the runtime reads from <script type="application/json" id="sd">. */
export interface RuntimeLink {
  /** title */ t: string;
  /** description */ d: string;
  /** button text */ c: string;
  /** safe href, or "" */ u: string;
  /** status line */ s?: string;
  /** status code */ sc?: CommissionStatus;
  /** demo toast */ m?: string;
}

export interface RuntimeData {
  links: Record<string, RuntimeLink>;
  boil: { s: number[]; i: number } | null;
  motion: PageDocument["motion"];
  demo: boolean;
  force?: 1;
  /** RenderOptions.editorPreview: absent from every other page */
  ed?: 1;
  /** RenderOptions.ids, the page's and its revision's, which its beacons carry: absent from every other page */
  p?: string;
  r?: string;
}

export interface RenderedParts {
  css: string;
  header: string;
  svg: string;
  panel: string;
  list: string;
  foot: string;
  /** JSON for the runtime, already escaped for a script element. */
  data: string;
  rootAttrs: { theme: "" | "light" | "dark"; motion: "" | "reduced" | "off" };
  palette: Palette;
  warnings: string[];
}

interface Ctx {
  scene: SceneDocument;
  page: PageDocument | undefined;
  opts: RenderOptions;
  P: string;
  warnings: string[];
}

export interface ResolvedLink {
  enabled: boolean;
  title: string;
  description: string;
  cta: string;
  url: string;
  status: LinkContent["status"];
  statusNote: string;
  listLabel: string;
}

export function resolvePalette(scene: SceneDocument, page?: PageDocument): Palette {
  const pals = scene.theme?.palettes || [];
  const p = pals.find((x) => x.id === page?.theme?.palette) || pals.find((x) => x.id === scene.theme?.defaultPalette) || pals[0];
  if (!p) throw new Error(`Scene "${scene.id}" has no palettes.`);
  return p;
}

export function slotStatus(slot: Slot | undefined | null, link: Pick<LinkContent, "status"> | undefined | null): CommissionStatus | null {
  if (!slot?.statusAware && !link?.status) return null;
  return link?.status && STATUS_TEXT[link.status] ? link.status : "open";
}

function fillTemplate(tpl: string, vars: Record<"title" | "list" | "label" | "cta", string>): string {
  return String(tpl || "{label}").replace(/\{(title|list|label|cta)\}/g, (_, k: keyof typeof vars) => vars[k] || "").replace(/:\s*$/, "").trim();
}

function linkFor(page: PageDocument | undefined, slot: Slot): ResolvedLink {
  const l = page?.links?.[slot.id];
  const d = slot.defaults || ({} as Partial<Slot["defaults"]>);
  return {
    enabled: l ? l.enabled !== false : true,
    title: l?.title ?? d.title ?? slot.label,
    description: l?.description ?? d.description ?? "",
    cta: l?.cta || d.cta || "Open",
    url: l?.url ?? "",
    status: l?.status, statusNote: l?.statusNote || "",
    listLabel: l?.listLabel || "",
  };
}

/**
 * A link the page shows: its id on the page (its slot's, or notPlacedIds' for a link not placed), which
 * its row, its clicks and whatever is said of it go by; its slot, or null for a link not placed;
 * the link as the page has it (the slot's own wording where it has none), the address it opens
 * after safeHref ("" for none), the words of its row in the plain list, and its commission status.
 */
export interface ShownLink {
  id: string;
  slot: Slot | null;
  link: ResolvedLink;
  href: string;
  list: string;
  status: CommissionStatus | null;
}

/**
 * The links the page shows, in the order of its plain list: each slot with a drawing on the board,
 * unless its link is turned off; the scene's list order first, then the rest in the order of their
 * drawings; then the links not placed that are on, in the page's order, while the page shows its
 * plain list, which is the only place they are (docs/adr/0028-switching-scene.md). renderParts draws
 * the page's links from this, and the publish pipeline asks Safe Browsing about these addresses
 * (apps/web/publishing/rules.ts), so the two cannot disagree.
 */
export function shownLinks(scene: SceneDocument, page: PageDocument | undefined): ShownLink[] {
  const slots = new Map((scene.slots || []).map((s) => [s.id, s]));
  const placed: ShownLink[] = [];
  for (const layer of scene.layers || []) {
    if (layer.type !== "object") continue;
    const slot = slots.get(layer.slotId);
    // a slot drawn twice is one link
    if (!slot || placed.some((p) => p.id === slot.id)) continue;
    const link = linkFor(page, slot);
    if (!link.enabled) continue;
    placed.push({ id: slot.id, slot, link, href: safeHref(link.url), list: link.listLabel || link.title || slot.label, status: slotStatus(slot, link) });
  }
  // the plain list's order: scene order first, then any remaining placed slots
  const order = [...(scene.fallback?.order || [])];
  for (const it of placed) if (!order.includes(it.id)) order.push(it.id);
  const ids = notPlacedIds(scene, page), notPlaced = page?.fallbackList?.show === false ? [] : page?.notPlaced ?? [];
  return [
    ...order.map((id) => placed.find((x) => x.id === id)).filter((x) => x !== undefined),
    ...notPlaced.flatMap((l, i): ShownLink[] => {
      const { origin: _, status, statusNote = "", listLabel = "", ...link } = l;
      return l.enabled ? [{ id: ids[i]!, slot: null, link: { ...link, status, statusNote, listLabel }, href: safeHref(l.url), list: listLabel || l.title, status: slotStatus(null, l) }] : [];
    }),
  ];
}

function demoMessage(href: string): string {
  if (!href) return "This link does not have an address yet.";
  if (href.startsWith("mailto:")) return `Demo only. On a live page this would start an email to ${href.slice(7)}.`;
  return `Demo only. On a live page this would open ${href.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}.`;
}

// ------------------------------------------------------------------ art

function procedural(scene: SceneDocument, asset: ProceduralAsset, P: string): string {
  const W = scene.canvas.width, H = scene.canvas.height;
  const p = asset.params || {};
  const inset = p.inset ?? MAT_SHAPE.inset, rx = p.rx ?? MAT_SHAPE.rx;
  if (asset.generator === "mat") {
    return `<rect class="mat" x="${num(inset)}" y="${num(inset)}" width="${num(W - inset * 2)}" height="${num(H - inset * 2)}" rx="${num(rx)}"/>`;
  }
  if (asset.generator === "grid") {
    const step = p.step || 24, start = p.start ?? 30;
    let s = "";
    for (let x = start; x < W - inset; x += step) s += `<line x1="${num(x)}" x2="${num(x)}" y1="${num(inset)}" y2="${num(H - inset)}"/>`;
    for (let y = start; y < H - inset; y += step) s += `<line y1="${num(y)}" y2="${num(y)}" x1="${num(inset)}" x2="${num(W - inset)}"/>`;
    return `<g class="grid">${s}</g>`;
  }
  if (asset.generator === "dots") {
    const step = p.step || 18, id = `${P}dots-${safeId(asset.id)}`;
    return `<pattern id="${id}" width="${num(step)}" height="${num(step)}" patternUnits="userSpaceOnUse"><circle class="dot" cx="${num(step / 2)}" cy="${num(step / 2)}" r="${num(p.r || 1.6)}"/></pattern>` +
      `<rect x="${num(inset)}" y="${num(inset)}" width="${num(W - inset * 2)}" height="${num(H - inset * 2)}" rx="${num(rx)}" fill="url(#${id})"/>`;
  }
  return "";
}

function assetMarkup(ctx: Ctx, asset: Asset | undefined): string {
  if (!asset) return "";
  if (asset.kind === "svg-inline") {
    const why = fragmentProblem(asset.src);
    if (why) { ctx.warnings.push(`asset "${asset.id}" skipped: ${why}`); return ""; }
    return asset.src;
  }
  if (asset.kind === "raster") {
    const href = (ctx.opts.assetHref && ctx.opts.assetHref(asset)) || (isSafeRasterUrl(asset.url) ? asset.url : "");
    if (!href) { ctx.warnings.push(`asset "${asset.id}" skipped: not a PNG or WebP data URL`); return ""; }
    const b = bboxOf(asset)!;
    return `<image href="${esc(href)}" x="${num(b.x)}" y="${num(b.y)}" width="${num(b.w)}" height="${num(b.h)}" preserveAspectRatio="none"/>`;
  }
  if (asset.kind === "procedural") return procedural(ctx.scene, asset, ctx.P);
  return "";
}

function partsOf(layer: Layer): Part[] {
  if (Array.isArray(layer.parts)) return layer.parts;
  return layer.asset ? [{ asset: layer.asset, role: "lines" }] : [];
}

const PLAY_CLASS: Record<FramePlay, string> = { always: "fr-all", hover: "fr-hov", selected: "fr-sel", "once-on-tap": "fr-tap" };

/** A part with two or more frames flips between them (ADR 0002). */
export const isAnimated = (p: Part): boolean => Array.isArray(p.frames) && p.frames.length > 1;

/** Frames per second as the CSS uses it: a whole number from 2 to 12. */
export const framesFps = (p: Part): number => Math.min(FRAMES.maxFps, Math.max(FRAMES.minFps, Math.round(p.fps ?? FRAMES.fps)));

/**
 * The frame stack: every frame is in the page and one shows at a time. CSS decides which
 * (opacity with a steps() animation), so a flip never touches layout and needs no script;
 * the runtime only restarts "once-on-tap" stacks.
 */
function frameStack(ctx: Ctx, p: Part, selected: boolean): string {
  const frames = p.frames!;
  const play = p.play && PLAY_CLASS[p.play] ? p.play : FRAMES.play;
  const cls = ["frs", play === "once-on-tap" ? "fro" : "frl", PLAY_CLASS[play], `n${frames.length}`, `fps${framesFps(p)}`];
  if (play === "once-on-tap" && selected) cls.push("play");
  return `<g class="${cls.join(" ")}">` + frames.map((id) => `<g class="fr">${assetMarkup(ctx, ctx.scene.assets?.[id])}</g>`).join("") + `</g>`;
}

interface PartOut {
  html: string;
  /** drawn outside the boil filter: animated, and not opted in with `boil: true` */
  unfiltered: boolean;
}

function partsList(ctx: Ctx, layer: Layer, status: CommissionStatus | null, selected = false): PartOut[] {
  const s = scaleOf(layer);
  const sc = s !== 1 ? `scale(${num(s)})` : "";
  const off = ctx.scene.effects?.fillOffset || { x: 0, y: 0 };
  const out: PartOut[] = [];
  for (const p of partsOf(layer)) {
    if (p.when && p.when.startsWith("status:") && p.when.slice(7) !== status) continue;
    const animated = isAnimated(p);
    const inner = animated ? frameStack(ctx, p, selected) : assetMarkup(ctx, ctx.scene.assets?.[p.asset]);
    if (!inner) continue;
    const cls: string[] = [];
    if (p.role === "fills") cls.push("fills");
    const when = p.when && WHEN_CLASS[p.when];
    if (when) cls.push(when);
    let tf = p.role === "fills" && (off.x || off.y) ? `translate(${num(off.x)} ${num(off.y)})` : "";
    if (sc) tf = tf ? `${tf} ${sc}` : sc;
    const html = cls.length || tf ? `<g${cls.length ? ` class="${cls.join(" ")}"` : ""}${tf ? ` transform="${tf}"` : ""}>${inner}</g>` : inner;
    out.push({ html, unfiltered: animated && !p.boil });
  }
  return out;
}

function partsMarkup(ctx: Ctx, layer: Layer, status: CommissionStatus | null): string {
  return partsList(ctx, layer, status).map((x) => x.html).join("");
}

/**
 * Parts of a boiling drawing that has frames. Frame-animated parts skip the filter, so the
 * boil re-renders only the still parts; consecutive still parts share one filtered group.
 * Returns null when nothing skips the filter, and the caller filters the whole drawing.
 */
function splitFiltered(parts: PartOut[], tail: string, filterAttr: string): { html: string; filtered: boolean } | null {
  if (!parts.some((x) => x.unfiltered)) return null;
  let html = "", run = "", filtered = false;
  const flush = () => {
    if (!run) return;
    html += `<g${filterAttr}>${run}</g>`;
    filtered = true;
    run = "";
  };
  for (const x of parts) {
    if (x.unfiltered) { flush(); html += x.html; } else run += x.html;
  }
  run += tail;
  flush();
  return { html, filtered };
}

function hasRaster(ctx: Ctx, layer: Layer): boolean {
  return partsOf(layer).some((p) => ctx.scene.assets?.[p.asset]?.kind === "raster");
}

/** Dark mode backing card for raster art: dark lines on a dark mat would vanish. */
function stickerMarkup(ctx: Ctx, layer: Layer): string {
  let b: { x: number; y: number; x1: number; y1: number } | null = null;
  for (const p of partsOf(layer)) {
    const a = ctx.scene.assets?.[p.asset];
    if (a?.kind !== "raster") continue;
    const r = bboxOf(a)!;
    b = b ? { x: Math.min(b.x, r.x), y: Math.min(b.y, r.y), x1: Math.max(b.x1, r.x + r.w), y1: Math.max(b.y1, r.y + r.h) } : { x: r.x, y: r.y, x1: r.x + r.w, y1: r.y + r.h };
  }
  if (!b) return "";
  const s = scaleOf(layer), pad = 6;
  return `<rect class="sticker" x="${num(b.x * s - pad)}" y="${num(b.y * s - pad)}" width="${num((b.x1 - b.x) * s + pad * 2)}" height="${num((b.y1 - b.y) * s + pad * 2)}" rx="8"/>`;
}

/** Status sign for commission slots whose art has no status parts of its own. */
function autoTagMarkup(ctx: Ctx, layer: Layer, status: CommissionStatus | null): string {
  if (!status || partsOf(layer).some((p) => p.when && p.when.startsWith("status:"))) return "";
  const b = layerBBox(ctx.scene, layer, status);
  if (!b) return "";
  const s = scaleOf(layer), word = STATUS_WORD[status];
  const w = 18 + word.length * 7.4, h = 23;
  const x = (b.x + b.w) * s - w * 0.75, y = b.y * s - h * 0.55;
  const off = ctx.scene.effects?.fillOffset || { x: 0, y: 0 };
  const fill = status === "open" ? "role-accent2" : status === "waitlist" ? "role-accent1" : "";
  return `<g class="autotag" transform="translate(${num(x)} ${num(y)}) rotate(7)">` +
    (fill ? `<g class="fills" transform="translate(${num(off.x)} ${num(off.y)})"><rect class="${fill}" width="${num(w)}" height="${h}" rx="5"/></g>` : "") +
    `<rect class="ink" width="${num(w)}" height="${h}" rx="5"/><text class="art-text sm${fill ? " on-accent" : ""}" x="${num(w / 2)}" y="16" text-anchor="middle">${word}</text></g>`;
}

function editorHit(ctx: Ctx, layer: Layer, status: CommissionStatus | null = null): string {
  const b = layerBBox(ctx.scene, layer, status);
  if (!b) return "";
  const s = scaleOf(layer);
  return `<rect class="ed-hit" x="${num(b.x * s)}" y="${num(b.y * s)}" width="${num(b.w * s)}" height="${num(b.h * s)}"/>`;
}

function ringMarkup(g: HotspotGeometry | null, cls: "ring" | "hit", extra = ""): string {
  if (!g) return "";
  if (g.shape === "ellipse") {
    const rot = g.rotate ? ` transform="${extra}rotate(${num(g.rotate)} ${num(g.cx)} ${num(g.cy)})"` : extra ? ` transform="${extra.trim()}"` : "";
    return `<ellipse class="${cls}"${cls === "ring" ? ' pathLength="1"' : ""} cx="${num(g.cx)}" cy="${num(g.cy)}" rx="${num(g.rx)}" ry="${num(g.ry)}"${rot}/>`;
  }
  const sc = g.scale !== 1 ? `scale(${num(g.scale)})` : "";
  const tf = (extra + sc).trim();
  return `<path class="${cls}"${cls === "ring" ? ' pathLength="1" vector-effect="non-scaling-stroke"' : ""} d="${esc(g.d)}"${tf ? ` transform="${tf}"` : ""}/>`;
}

// ------------------------------------------------------------------ backgrounds and lettering (ADR 0003)

/** The board a fitted background fills: the mat's box when clipped to it, else the canvas. */
function board(scene: SceneDocument, clip: boolean) {
  const W = scene.canvas.width, H = scene.canvas.height, i = clip ? MAT_SHAPE.inset : 0;
  return { x: i, y: i, w: W - i * 2, h: H - i * 2 };
}

/** translate + scale that fits a box into the board ("cover" fills it, "contain" shows all of it), centred. */
export function fitTransform(scene: SceneDocument, b: { x: number; y: number; w: number; h: number }, fit: "cover" | "contain", clip: boolean): { x: number; y: number; s: number } {
  const T = board(scene, clip);
  const s = (fit === "cover" ? Math.max : Math.min)(T.w / (b.w || 1), T.h / (b.h || 1));
  return { x: T.x + T.w / 2 - (b.x + b.w / 2) * s, y: T.y + T.h / 2 - (b.y + b.h / 2) * s, s };
}

/**
 * An uploaded background: fitted to the board (or placed by its transform), optionally
 * clipped to the mat's rounded shape. Never boiled, never tappable. In dark mode it shows
 * its dark variant; a raster without one is multiplied onto the dark mat at the palette's
 * fill opacity, so a light paper texture turns into dark paper rather than glowing.
 */
function backgroundMarkup(ctx: Ctx, layer: Layer, clipId: string): string {
  const scene = ctx.scene;
  // background layers are art layers: drop the placement here, it is applied around the art below
  const still: Layer = { id: layer.id, type: "background", ...(layer.asset ? { asset: layer.asset } : {}), ...(layer.parts ? { parts: layer.parts } : {}) };
  const one = (asset: string | undefined, cls: string): string => {
    const l: Layer = asset ? { id: layer.id, type: "background", asset } : still;
    const b = layerBBox(scene, l);
    const art = partsList(ctx, l, null).map((x) => x.html).join("");
    if (!art || !b) return "";
    const raster = hasRaster(ctx, l);
    // dark mode for a raster without a variant: a mat-coloured base under the image, multiplied onto it
    const inner = raster && !layer.assetDark
      ? `<rect class="bg-base" x="${num(b.x)}" y="${num(b.y)}" width="${num(b.w)}" height="${num(b.h)}"/><g class="bgr">${art}</g>`
      : art;
    let tf: string;
    if (layer.fit) {
      const f = fitTransform(scene, b, layer.fit, !!layer.clip);
      tf = `translate(${num(f.x)} ${num(f.y)}) scale(${Math.round(f.s * 10000) / 10000})`; // 4 decimals: the board is 400 units, a pixel matters
    } else {
      tf = transformAttr(layer.transform);
      const s = scaleOf(layer);
      if (s !== 1) tf = `${tf} scale(${num(s)})`.trim();
    }
    return `<g${cls ? ` class="${cls}"` : ""}${tf ? ` transform="${tf}"` : ""}>${inner}</g>`;
  };
  const body = layer.assetDark ? one(layer.asset, "w-light") + one(layer.assetDark, "w-dark") : one(undefined, "");
  if (!body) return "";
  return `<g class="bg" aria-hidden="true"${layer.clip ? ` clip-path="url(#${clipId})"` : ""}>${body}</g>`;
}

/** The mat's rounded shape, for clipped backgrounds. */
function matClip(scene: SceneDocument, id: string): string {
  const b = board(scene, true);
  return `<clipPath id="${id}"><rect x="${num(b.x)}" y="${num(b.y)}" width="${num(b.w)}" height="${num(b.h)}" rx="${num(MAT_SHAPE.rx)}"/></clipPath>`;
}

/**
 * The h1 with a hand-lettered name: the drawing shows, the typed name stays in the h1 for
 * screen readers (visually hidden) and in <title>. Vector lettering painted with the sentinel
 * colours recolours with the palette and gets the riso shadow: a <use> of the same art in
 * accent1, offset like the typed name's text-shadow, so the drawing is in the page once.
 * Raster lettering gets the dark-mode paper sticker instead.
 */
function letteredName(ctx: Ctx, name: string): string | null {
  const lt = ctx.scene.header?.lettering;
  const a = lt ? ctx.scene.assets?.[lt.asset] : undefined;
  if (!lt || !a || (a.kind !== "svg-inline" && a.kind !== "raster")) return null;
  const art = assetMarkup(ctx, a);
  if (!art) return null;
  const b = bboxOf(a)!;
  const vb = `${num(b.x)} ${num(b.y)} ${num(b.w)} ${num(b.h)}`;
  const svg = (cls: string, inner: string) => `<svg class="${cls}" viewBox="${vb}" focusable="false">${inner}</svg>`;
  let drawn: string;
  if (a.kind === "raster") {
    const pad = Math.max(b.w, b.h) * 0.03;
    drawn = svg("lt", `<rect class="sticker" x="${num(b.x - pad)}" y="${num(b.y - pad)}" width="${num(b.w + pad * 2)}" height="${num(b.h + pad * 2)}" rx="${num(pad * 2)}"/>${art}`);
  } else {
    const artId = `${ctx.P}lt-art`;
    drawn = (a.colorRoles?.length ? svg("lt lt-sh", `<use href="#${artId}"/>`) : "") + svg("lt", `<g id="${artId}">${art}</g>`);
  }
  const cls = ["name", "lettered"];
  if (lt.tilt === false) cls.push("flat");
  return `<h1 class="${cls.join(" ")}"><span class="vh">${esc(name)}</span><span class="lettering" aria-hidden="true">${drawn}</span></h1>`;
}

// ------------------------------------------------------------------ parts

/**
 * Everything renderPage needs, as separate strings, so the studio canvas can reuse
 * the exact markup without the document shell or the runtime.
 */
export function renderParts(scene: SceneDocument, page: PageDocument | undefined, opts: RenderOptions = {}): RenderedParts {
  const P = safeId(opts.idPrefix || ""); // written into id attributes and url(#...) as it is, and callers build it from layer ids
  const ctx: Ctx = { scene, page, opts, P, warnings: [] };
  if (P !== (opts.idPrefix || "")) ctx.warnings.push(`idPrefix ${JSON.stringify(opts.idPrefix)} was written as "${P}": use letters, digits, - and _ only`);
  const palette = resolvePalette(scene, page);
  const editor = !!opts.editor;
  const boil = scene.effects?.boil;
  const boilOn = !!(boil && boil.enabled);
  const perObject = boilOn && boil.scope !== "scene";
  const shown = shownLinks(scene, page);
  const shownBy = new Map(shown.flatMap((s) => (s.slot ? [[s.id, { ...s, slot: s.slot }] as const] : [])));
  const name = page?.profile?.displayName || "";

  const filters: string[] = [];
  const filterDef = (id: string) => `<filter id="${id}" class="boil" x="-10%" y="-10%" width="120%" height="120%">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${String(+Number(boil.baseFrequency).toFixed(4))}" numOctaves="${num(boil.octaves)}" seed="${num(boil.seeds[0])}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="${num(boil.displacement)}" xChannelSelector="R" yChannelSelector="G"/></filter>`;

  const links: Record<string, RuntimeLink> = {};
  const layersOut: string[] = [];
  const hits: string[] = [];
  const clipId = `${P}bg-clip`;
  let clipped = false;
  let firstNonBg = -1;

  for (const layer of scene.layers || []) {
    const lid = safeId(layer.id);
    if (layer.type === "background") {
      if (isUploadedBackground(scene, layer)) {
        if (layer.clip) clipped = true;
        layersOut.push(backgroundMarkup(ctx, layer, clipId));
      } else layersOut.push(partsMarkup(ctx, layer, null));
      continue;
    }
    if (firstNonBg < 0) firstNonBg = layersOut.length;
    const effects = layer.effects || [];
    const boils = perObject && effects.includes("boil");
    const fid = `${P}b-${lid}`;
    let filterAttr = boils ? ` filter="url(#${fid})"` : "";
    const tf = transformAttr(layer.transform);
    const tfAttr = tf ? ` transform="${tf}"` : "";
    const raster = hasRaster(ctx, layer);

    if (layer.type !== "object") {
      const op = layer.opacity !== undefined && layer.opacity !== 1 ? ` opacity="${num(layer.opacity)}"` : "";
      const label = layer.name || layer.id;
      const attrs = editor
        ? ` data-layer="${esc(layer.id)}" role="button" tabindex="0" aria-label="${esc(`Drawing: ${label}`)}"`
        : ` aria-hidden="true"`;
      const parts = partsList(ctx, layer, null);
      const split = boils ? splitFiltered(parts, "", filterAttr) : null;
      if (boils && (!split || split.filtered)) filters.push(filterDef(fid));
      if (split) filterAttr = "";
      const inner = (editor ? editorHit(ctx, layer) : "") + (raster ? stickerMarkup(ctx, layer) : "") + (split ? split.html : parts.map((x) => x.html).join(""));
      const art = boils || raster || editor ? `<g class="art"${filterAttr}>${inner}</g>` : inner;
      layersOut.push(`<g class="decor${raster ? " raster" : ""}"${attrs}${tfAttr}${op}>${art}</g>`);
      continue;
    }

    const it = shownBy.get(layer.slotId);
    if (!it) continue;
    const { slot, link, href, list, status } = it;
    const statusText = status ? STATUS_TEXT[status] + (link.statusNote ? ` · ${link.statusNote}` : "") : "";
    const rl: RuntimeLink = { t: link.title || slot.label, d: link.description, c: link.cta, u: href, s: statusText || undefined, sc: status || undefined };
    if (opts.demo) rl.m = demoMessage(href);
    links[slot.id] = rl;

    const selected = opts.selected === slot.id;
    const cls = ["obj"];
    if (raster) cls.push("raster");
    if (!effects.includes("ring")) cls.push("noring");
    if (selected) cls.push("selected");
    const geom = hotspotGeometry(scene, layer, status);
    const parts = partsList(ctx, layer, status, selected);
    const tag = autoTagMarkup(ctx, layer, status);
    // A drawing that shows its status (the renderer's sign, or the scene's own parts for that
    // status) says it in its name too, in the word the sign shows, so that what a person sees on
    // it is in what is heard and what speech input answers to (WCAG 2.5.3).
    const sign = status && (tag || partsOf(layer).some((p) => p.when === `status:${status}`)) ? STATUS_WORD[status] : "";
    const a11y = fillTemplate(slot.a11yLabel, { title: link.title, list, label: slot.label, cta: link.cta }) + (sign ? `, ${sign}` : "");
    const split = boils ? splitFiltered(parts, tag, filterAttr) : null;
    if (boils && (!split || split.filtered)) filters.push(filterDef(fid));
    if (split) filterAttr = "";
    const inner = (editor ? editorHit(ctx, layer, status) : "") + (raster ? stickerMarkup(ctx, layer) : "") + (split ? split.html : parts.map((x) => x.html).join("") + tag);
    layersOut.push(
      `<g class="${cls.join(" ")}" data-k="${esc(slot.id)}"${editor ? ` data-layer="${esc(layer.id)}"` : ""} role="button" tabindex="0" aria-pressed="${selected}" aria-label="${esc(a11y)}"${tfAttr}>` +
      `<g class="${effects.includes("lift") ? "lift" : "art"}"${filterAttr}>${inner}</g>` +
      ringMarkup(geom, "ring") + `</g>`);
    if (!editor && geom) hits.push(ringMarkup(geom, "hit", tf ? tf + " " : "").replace("<ellipse ", `<ellipse data-k="${esc(slot.id)}" `).replace("<path ", `<path data-k="${esc(slot.id)}" `));
  }

  // A link not placed has a row in the plain list and no panel: the runtime reads its entry for a
  // click on the row (its beacon, a demo's words), and no words that are nowhere on the page go out.
  for (const it of shown) if (!it.slot) links[it.id] = { t: it.list, d: "", c: "", u: it.href, ...(opts.demo ? { m: demoMessage(it.href) } : {}) };

  if (boilOn && !perObject) filters.push(filterDef(`${P}boil`));
  if (hits.length) {
    const at = firstNonBg < 0 ? layersOut.length : firstNonBg;
    layersOut.splice(at, 0, `<g class="hits" aria-hidden="true">${hits.join("")}</g>`);
  }
  let body = layersOut.join("\n");
  if (boilOn && !perObject) {
    const at = firstNonBg < 0 ? layersOut.length : firstNonBg;
    body = layersOut.slice(0, at).join("\n") + `\n<g class="scene" filter="url(#${P}boil)">\n` + layersOut.slice(at).join("\n") + "\n</g>";
  }

  const hint = page?.copy?.hint || scene.copy?.hint || "Tap anything in the picture.";
  const sceneLabel = page?.copy?.sceneLabel || scene.copy?.sceneLabel || `${name ? name + "’s" : "An"} illustrated page. Each drawing opens a link.`;
  const W = scene.canvas.width, H = scene.canvas.height;

  const svg = `<svg viewBox="0 0 ${num(W)} ${num(H)}" role="group" aria-label="${esc(sceneLabel)}">\n` +
    (filters.length || clipped ? `<defs>${clipped ? matClip(scene, clipId) : ""}${filters.join("")}</defs>\n` : "") + body + `\n</svg>`;

  const h1 = letteredName(ctx, name) || `<h1 class="name">${esc(name)}</h1>`;
  const header = `<header>\n${h1}\n` + (page?.profile?.bio ? `<p class="bio">${esc(page.profile.bio)}</p>\n` : "") + `</header>`;

  const sel = opts.selected ? links[opts.selected] : undefined;
  const panel = `<section class="tag" aria-live="polite">\n` +
    `<p class="hint" id="${P}hint"${sel ? " hidden" : ""}>${esc(hint)}</p>\n` +
    `<div id="${P}tb"${sel ? "" : " hidden"}>\n` +
    `<h2 id="${P}tt">${sel ? esc(sel.t) : ""}</h2>\n` +
    `<p class="stat${sel?.sc ? ` s-${sel.sc}` : ""}" id="${P}ts"${sel?.s ? "" : " hidden"}>${sel?.s ? esc(sel.s) : ""}</p>\n` +
    `<p class="desc" id="${P}tx">${sel ? esc(sel.d) : ""}</p>\n` +
    `<a class="btn" id="${P}tbtn" href="${sel ? esc(sel.u || "#") : "#"}"${sel ? ` data-k="${esc(opts.selected)}"` : ""}>${sel ? esc(sel.c) : ""}</a>\n` +
    `</div>\n</section>`;

  const showList = page?.fallbackList?.show !== false && shown.length > 0;
  const heading = page?.fallbackList?.heading || scene.fallback?.heading || "All links";
  const list = showList ? `<nav class="links" aria-labelledby="${P}links-h">\n<h2 class="links-h" id="${P}links-h">${esc(heading)}</h2>\n<ul>\n` +
    shown.map((it) => `<li><a href="${esc(it.href || "#")}" data-k="${esc(it.id)}">${esc(it.list)}${it.status ? ` <span class="ls">· ${STATUS_WORD[it.status]}</span>` : ""}</a></li>`).join("\n") +
    `\n</ul>\n</nav>` : "";

  let foot = "";
  if (opts.demo) foot = `<p class="foot">Demo page. The links are placeholders.</p>`;
  else {
    const own = [
      // The badge leads to the landing page, at the public host's own "/" (ADDRESS_PREFIX, the one
      // place the host is written), with the page's address: encodeURIComponent leaves nothing in
      // it that means anything in a query or in a quoted attribute.
      ...(page?.badge ? [`<a href="https://${ADDRESS_PREFIX}?from=${encodeURIComponent(page.handle || "")}">Made with Scena</a>`] : []),
      // A publish's page only (card): the report page for its address, on the public host, which
      // sends it on to the app; only for a handle the handle rule passed, written as the badge's is.
      ...(opts.card !== undefined && isHandle(page?.handle) ? [`<a href="https://${ADDRESS_PREFIX}report/${encodeURIComponent(page.handle)}" rel="nofollow">Report this page</a>`] : []),
      // A publish's page only (card): the app's Privacy page, by way of the public host, which sends
      // it on, as it does the report page; the same for every page, so it names nothing of the page's.
      ...(opts.card !== undefined ? [`<a href="https://${ADDRESS_PREFIX}privacy">Privacy</a>`] : []),
    ];
    if (own.length) foot = `<p class="foot">${own.join(" · ")}</p>`;
  }

  const runtimeData: RuntimeData = {
    links,
    boil: boilOn ? { s: boil.seeds, i: boil.intervalMs } : null,
    motion: page?.motion || "auto",
    demo: !!opts.demo,
    ...(opts.forceMotion ? { force: 1 as const } : {}),
    ...(opts.editorPreview ? { ed: 1 as const } : {}),
    ...(opts.ids ? { p: opts.ids.page, r: opts.ids.revision } : {}),
  };
  const data = jsonForScript(runtimeData);

  const mode = page?.theme?.mode;
  const rootAttrs: RenderedParts["rootAttrs"] = {
    theme: mode === "light" || mode === "dark" ? mode : "",
    motion: page?.motion === "reduced" || page?.motion === "off" ? page.motion : "",
  };
  const css = pageCss(scene, palette, { root: opts.scope || ":root", body: opts.scope || "body", scope: opts.scope ? opts.scope + " " : "", editor, demo: opts.demo, forceMotion: !!opts.forceMotion, fonts: opts.fonts });

  return { css, header, svg, panel, list, foot, data, rootAttrs, palette, warnings: ctx.warnings };
}

// ------------------------------------------------------------------ page

/**
 * What a published page with no description of its own and no bio says of itself, in its
 * description and to link previews, which WhatsApp's documentation asks to be there and not empty:
 * the founder's words, to the letter (2 December 2026). docs/adr/0015-link-preview-image.md
 */
const PUBLISHED_DESCRIPTION = "An illustrated page of links.";

/**
 * What a page says of itself, the one rule renderPage writes into its title, its description and
 * og:title and og:description: its own title, else its name, else the scene's; its own description,
 * else its bio, else, for a publish (`published`), PUBLISHED_DESCRIPTION. The web app's "Your page
 * is live" shows a published page's two lines by it (docs/adr/0015-link-preview-image.md, item 24).
 */
export function pageWords(scene: SceneDocument, page: PageDocument, published: boolean): { title: string; description: string } {
  return {
    title: page?.seo?.title || page?.profile?.displayName || scene.name,
    description: page?.seo?.description || page?.profile?.bio || (published ? PUBLISHED_DESCRIPTION : ""),
  };
}

/**
 * The words for whoever cannot see a page's link preview image, which a publish gives in
 * og:image:alt and twitter:image:alt (cardTags), and the web app's "Your page is live" gives its
 * picture: what the image shows, the name, the address, the bio and the drawing.
 */
export const cardAlt = (scene: SceneDocument, page: PageDocument): string =>
  [`${plain(page.profile?.displayName || "")}, ${ADDRESS_PREFIX}${page.handle}.`, plain(page.profile?.bio || ""), `With the page's drawing, ${scene.name}.`].filter(Boolean).join(" ");

/**
 * What a page published with its link preview image at `image` says of itself to a link preview,
 * beside the og:title and og:description every page has: its kind and its address, the image with
 * its type, size and words for whoever cannot see it (cardAlt), and the large card for X.
 */
function cardTags(scene: SceneDocument, page: PageDocument, image: string): string {
  const alt = cardAlt(scene, page);
  return [
    `<meta property="og:type" content="website">`,
    `<meta property="og:url" content="${esc(publicUrl(page.handle))}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:type" content="${CARD.type}">`,
    `<meta property="og:image:width" content="${CARD.width}">`,
    `<meta property="og:image:height" content="${CARD.height}">`,
    `<meta property="og:image:alt" content="${esc(alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:image:alt" content="${esc(alt)}">`,
  ].map((tag) => `${tag}\n`).join("");
}

/**
 * A published page has no icon, and says so: a browser that is told of none looks for /favicon.ico at
 * the page's host, where nothing is. (The page's own policy refuses it that already, in the browsers
 * known; the page does not rest on that.) An address that holds nothing is an icon's all the same,
 * where an empty href is none. Not in any other render: an exported page is on its owner's site, which
 * may have an icon of its own. docs/adr/0013-edge-worker.md, "What issue 117 adds"
 */
const NO_ICON = `<link rel="icon" href="data:,">\n`;

/**
 * The document around a page's body: its policy, which names `script` (a source, such as the
 * runtime's hash) for scripts, its title, its palette's colours for the browser, its typeface and
 * its CSS. `own` is the text the page shows, for the typeface's subsets; `tags`, what a publish
 * adds, for link previews (cardTags) and that it has no icon (NO_ICON); `beacons`, a publish's page,
 * whose policy lets it send its beacons to its own origin, where every other page may send nothing
 * anywhere.
 */
function documentOf(scene: SceneDocument, p: RenderedParts, d: { title: string; desc: string; script: string; own: string; fonts: string | undefined; tags?: string; beacons?: boolean }, body: string): string {
  // The face's files, where they are served from, and the only place fonts may come from. The
  // first paint sets the page's text in its Latin files, which are preloaded; and in another
  // subset's file only when the page's own text has its letters. The renderer's own words are
  // Latin, so such a letter in the parts is the person's, and a file the page has no letter of is
  // neither preloaded nor fetched. Without `fonts`, Google Fonts' stylesheet.
  const face = pageFace(scene);
  const fonts = d.fonts !== undefined
    ? { links: face.files.filter((f) => f.subset === "latin" || hasSubset(d.own, f.subset))
      .map((f) => `<link rel="preload" href="${esc(d.fonts + fontFile(face, f))}" as="font" type="font/woff2" crossorigin>`).join("\n"),
      styleSrc: "'unsafe-inline'", fontSrc: fontsSource(d.fonts) }
    : { links: `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${esc(fontsHref(scene.theme?.font))}" rel="stylesheet">`,
      styleSrc: "'unsafe-inline' https://fonts.googleapis.com", fontSrc: "https://fonts.gstatic.com" };
  const csp = `default-src 'none'; script-src ${d.script}; style-src ${fonts.styleSrc}; font-src ${fonts.fontSrc}; img-src data:; ${d.beacons ? "connect-src 'self'; " : ""}base-uri 'none'; form-action 'none'`;
  const rootAttrs = (p.rootAttrs.theme ? ` data-theme="${p.rootAttrs.theme}"` : "") + (p.rootAttrs.motion ? ` data-motion="${p.rootAttrs.motion}"` : "");
  const L = p.palette.light, D = p.palette.dark;
  return `<!DOCTYPE html>
<html lang="en"${rootAttrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${esc(d.title)}</title>
${d.desc ? `<meta name="description" content="${esc(d.desc)}">\n` : ""}<meta property="og:title" content="${esc(d.title)}">
${d.desc ? `<meta property="og:description" content="${esc(d.desc)}">\n` : ""}${d.tags ?? ""}<meta name="theme-color" content="${esc(L.paper)}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${esc(D.paper)}" media="(prefers-color-scheme: dark)">
${fonts.links}
<style>
${p.css}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** The complete, self-contained published page. */
export function renderPage(scene: SceneDocument, page: PageDocument, opts: RenderOptions = {}): { html: string; warnings: string[] } {
  const p = renderParts(scene, page, { ...opts, scope: undefined, editor: false });
  // a publish's page always has a description; every other render keeps to the page's own
  const { title, description: desc } = pageWords(scene, page, opts.card !== undefined);
  const own = p.header + p.svg + p.panel + p.list + p.foot;
  const tags = opts.card === undefined ? undefined : cardTags(scene, page, opts.card) + NO_ICON;
  const html = documentOf(scene, p, { title, desc, script: `'sha256-${RUNTIME_SHA256}'`, own, fonts: opts.fonts, tags, beacons: !!opts.ids }, `<main class="page">
${p.header}
<figure class="desk">
${p.svg}
</figure>
${p.panel}
${p.list}
${p.foot}
</main>
${opts.demo ? `<div class="toast" id="toast" role="status"></div>\n` : ""}<script type="application/json" id="sd">${p.data}</script>
<script>${RUNTIME_JS}</script>`);
  return { html, warnings: p.warnings };
}

/**
 * A page of the site's own in the look of a scene's page, such as the edge's "No page here":
 * one of the scene's drawings, still, a heading set as a page's name, a sentence, the page's
 * button for the one thing to do, and a foot line. The scene's own palette, light or dark by
 * the reader's system, and no script. It shows nothing of a person's.
 */
export interface Notice {
  heading: string;
  text: string;
  /** What the button says, and where it leads: an http(s) address (anything else leads nowhere). */
  button: { label: string; href: string };
  foot: string;
  /**
   * The drawing: a layer of the scene, drawn as decoration (it opens nothing, and the parts it
   * shows when selected stay hidden), and the box of the board around it that is shown, in the
   * scene's units. The drawing may reach past the box.
   */
  drawing: { layer: string; box: BBox };
}

/** A Notice as a complete, self-contained page, its typeface from `fonts` (RenderOptions.fonts). */
export function renderNotice(scene: SceneDocument, notice: Notice, opts: Pick<RenderOptions, "fonts"> = {}): string {
  const layer = scene.layers.find((l) => l.id === notice.drawing.layer);
  if (!layer) throw new Error(`Scene "${scene.id}" has no layer "${notice.drawing.layer}".`);
  const { box } = notice.drawing, t = layer.transform || { x: 0, y: 0 };
  // The scene with that one drawing, as decoration, on a board the size of the box: the drawing
  // is moved by the box's corner, so the board's top left is the box's.
  const lone: SceneDocument = {
    ...scene,
    canvas: { width: box.w, height: box.h },
    layers: [{ id: layer.id, type: "decor", transform: { ...t, x: t.x - box.x, y: t.y - box.y },
      ...(layer.effects ? { effects: layer.effects } : {}), ...(layer.parts ? { parts: layer.parts } : {}), ...(layer.asset ? { asset: layer.asset } : {}) }],
    slots: [],
    // what the drawing is called, not what the scene's page says of its drawings (it is hidden from screen readers anyway)
    copy: { sceneLabel: layer.name || layer.id },
  };
  const p = renderParts(lone, undefined, { fonts: opts.fonts });
  const href = safeHref(notice.button.href) || "#";
  const own = `${notice.heading} ${notice.text} ${notice.button.label} ${notice.foot}`;
  return documentOf(lone, { ...p, css: p.css + "\n" + noticeCss(pageFace(scene)) }, { title: notice.heading, desc: "", script: "'none'", own, fonts: opts.fonts }, `<main class="page">
<div class="lone" aria-hidden="true">${p.svg}</div>
<h1 class="name">${esc(notice.heading)}</h1>
<p class="bio">${esc(notice.text)}</p>
<a class="btn" href="${esc(href)}">${esc(notice.button.label)}</a>
<p class="foot">${esc(notice.foot)}</p>
</main>`);
}
