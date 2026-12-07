// The link preview image against its design, sheet K (docs/adr/0015-link-preview-image.md): the
// PNG the publish function draws (apps/web/publishing/card.ts, resvg with the static card files),
// and the same card as Chrome draws it from the sheet's own composition (the page's real CSS and
// its woff2 files, as tools/out/approved-design/make-serve.ts composed sheet K, at full size, with
// the name at the size the card chose and the scene still). Run by tools/verify-runtime.ts.
//
// Chrome is the reference for where each line breaks and where each letter is: the card's lines
// must be Chrome's. Then the two pictures are compared region by region (the name, the bio, the
// address, the scene, each the box Chrome lays it out in, a few pixels round it), in a canvas: the
// mean difference of a pixel's channels, the share of pixels that differ by more than a quarter of
// the range in any channel, how far the ink is moved and how much of it there is (LOOK). The
// tolerance allows what two rasterisers do differently at the edge of a glyph or a stroke, and not
// a letter moved: a control, the same card with its text column 3 px to the right, must fail it.
// Both pictures, and their difference, are kept in tools/out/ for each of three cards: Pia's page,
// a long name in another palette (sheet K's second card), and a Polish name with a Bulgarian bio.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { esc, renderParts } from "@scena/renderer";
import { ZWNJ, renderOg } from "@scena/renderer/card";
import { ADDRESS_PREFIX, DEFAULT_TYPEFACE, type PageDocument, type SceneDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { cardMeasure, drawCard } from "../apps/web/publishing/card.ts";
import { repoRoot, type Browser } from "./cdp.ts";
import { settled } from "./checks.ts";
import { TWO_FRAMES, serve } from "./typeface-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";

type Check = (label: string, ok: boolean, detail?: unknown) => void;

/**
 * How far two pictures of the same card may differ in a region: the mean difference of a pixel's
 * channels (0 to 255), the share of pixels off by more than 64 in any, how far the ink is moved
 * (its column and row profiles lined up, in px), and how much more or less ink there is. Measured
 * here on 2 December 2026, the three cards' worst were 1.48, 0.76%, 0.14 px and 1.6%: what two
 * rasterisers do differently at an edge (resvg draws unhinted, Chrome hints). These allow two to
 * three times that, for another machine's antialiasing (CI's Linux), and fail the control, a text
 * column 3 px out of place, three times over.
 */
const LOOK = { mean: 4, off: 0.03, offset: 1, ink: 0.05 } as const;

const out = join(repoRoot, "tools", "out");
mkdirSync(out, { recursive: true });
const pia: PageDocument = { ...structuredClone(PIA_PAGE), handle: "pia" };
const CARDS: { name: string; page: PageDocument }[] = [
  { name: "pia", page: pia },
  { name: "long-name", page: { ...pia, handle: "alessandra-montefiori", profile: { displayName: "Alessandra Montefiori", bio: "Linocuts and letterpress from a garage in Bologna." }, theme: { palette: "forest-tangerine", mode: "auto" } } },
  { name: "polish-bulgarian", page: { ...pia, handle: "zofia-lecka", profile: { displayName: "Zofia Łęcka-Szczęsna", bio: "Илюстрации за деца и книги. Рисувам с туш и акварел." } } },
];

/** The scene still, as the card draws it and as the sheet's note asks: no boil (the desk has no frames). */
const still = (scene: SceneDocument): SceneDocument => ({ ...scene, effects: { ...scene.effects, boil: { ...scene.effects.boil, enabled: false } } });

/**
 * Sheet K's card as make-serve.ts composed it, at full size: the page's own CSS, the sheet's
 * measures, the name at `size`. The bio and the address are drawn in a layer of their own, which
 * changes nothing of their layout and has Chrome antialias their letters in grey, as an image's
 * are, rather than with the coloured fringes it gives text on a screen (LCD antialiasing; the
 * tilted name has none already).
 */
function composition(page: PageDocument, size: number, fonts: string, shift = 0): string {
  const p = renderParts(still(DESK_SCENE), { ...page, motion: "off", theme: { ...page.theme, mode: "light" } }, { scope: ".pg", idPrefix: "pg-", fonts });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><style>
html,body{margin:0;background:#fff}
${p.css}
.pg.og{position:relative;width:1200px;height:630px;overflow:hidden;padding:0}
.pg.og .left{position:absolute;left:${72 + shift}px;top:76px;width:540px}
.pg.og .name{font-size:${size}px;text-shadow:5px 5px 0 var(--accent1)}
.pg.og .bio{max-width:none;width:500px;margin:44px 0 0;font-size:34px;line-height:1.35}
.pg.og .addr{position:absolute;left:72px;bottom:60px;margin:0;font-size:28px;font-weight:600;color:var(--line)}
.pg.og .addr span{color:var(--muted);font-weight:400}
.pg.og .art{position:absolute;right:56px;top:56px;width:471px;height:518px}
.pg.og .art svg{display:block;width:100%;height:100%}
.pg.og .bio,.pg.og .addr{will-change:transform}
</style></head><body><div class="pg og" data-theme="light">
<div class="left"><h1 class="name">${esc(page.profile.displayName)}</h1><p class="bio">${esc(page.profile.bio)}</p></div>
<p class="addr"><span>${esc(ADDRESS_PREFIX)}</span>${esc(page.handle)}</p>
<div class="art">${p.svg}</div>
</div></body></html>`;
}

/** Each line of an element as Chrome breaks it, its tilt taken off for the reading: the letters grouped by the line box they are in. */
const LINES = `(selector) => {
  const el = document.querySelector(selector); const tilt = el.style.transform; el.style.transform = "none";
  const lines = []; let top = null;
  for (const node of [...el.childNodes].filter((n) => n.nodeType === 3)) for (let i = 0; i < node.length; i++) {
    const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1);
    const box = r.getClientRects()[0]; if (!box) continue;
    if (top === null || Math.abs(box.top - top) > 4) { lines.push(""); top = box.top; }
    lines[lines.length - 1] += node.data[i];
  }
  el.style.transform = tilt;
  return lines.map((l) => l.trim());
}`;

/** The regions, as Chrome lays the card out: each element's box, a few pixels round it, the name's with its shadow. */
const REGIONS = `() => {
  const box = (sel, more) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left - 8, r.top - 8, r.right + 8 + more, r.bottom + 8 + more].map(Math.round); };
  return { name: box(".name", 5), bio: box(".bio", 0), address: box(".addr", 0), scene: box(".art", 0) };
}`;

/** Two pictures compared in a canvas, region by region; and their difference, as a picture. */
const COMPARE = `async (a, b, regions) => {
  const load = (src) => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = fail; i.src = src; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const pixels = (img) => { const c = document.createElement("canvas"); c.width = 1200; c.height = 630; const x = c.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, 1200, 630).data; };
  const pa = pixels(ia), pb = pixels(ib);
  // how far the first profile is moved against the second: the whole shift that lines them up
  // best, then the tenth of a pixel a parabola through its neighbours puts the best at
  const shift = (a, b) => {
    const err = (s) => { let e = 0; for (let i = 6; i < a.length - 6; i++) e += Math.abs(a[i] - b[i - s]); return e; };
    let best = 0;
    for (let s = -5; s <= 5; s++) if (err(s) < err(best)) best = s;
    const [l, m, r] = [err(best - 1), err(best), err(best + 1)];
    return +(best + (l + r - 2 * m ? (l - r) / (2 * (l + r - 2 * m)) : 0)).toFixed(2);
  };
  const out = {};
  for (const [name, [x0, y0, x1, y1]] of Object.entries(regions)) {
    const X0 = Math.max(0, x0), Y0 = Math.max(0, y0), X1 = Math.min(1200, x1), Y1 = Math.min(630, y1);
    // the paper is the region's corner, the same in both; a pixel's ink is how far it is from it
    const c = (Y0 * 1200 + X0) * 4, paper = [pa[c], pa[c + 1], pa[c + 2]];
    const ink = (p, i) => (Math.abs(p[i] - paper[0]) + Math.abs(p[i + 1] - paper[1]) + Math.abs(p[i + 2] - paper[2])) / 3;
    let sum = 0, off = 0, n = 0;
    const cols = { a: new Array(X1 - X0).fill(0), b: new Array(X1 - X0).fill(0) }, rows = { a: new Array(Y1 - Y0).fill(0), b: new Array(Y1 - Y0).fill(0) };
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const i = (y * 1200 + x) * 4, d = [0, 1, 2].map((k) => Math.abs(pa[i + k] - pb[i + k]));
      sum += (d[0] + d[1] + d[2]) / 3; if (Math.max(...d) > 64) off++; n++;
      const ka = ink(pa, i), kb = ink(pb, i);
      cols.a[x - X0] += ka; cols.b[x - X0] += kb; rows.a[y - Y0] += ka; rows.b[y - Y0] += kb;
    }
    const total = (v) => v.reduce((s, k) => s + k, 0);
    out[name] = { mean: +(sum / n).toFixed(2), off: +(off / n).toFixed(4), dx: shift(cols.a, cols.b), dy: shift(rows.a, rows.b), ink: +(total(cols.a) / total(cols.b)).toFixed(3), pixels: n };
  }
  const c = document.createElement("canvas"); c.width = 1200; c.height = 630; const x = c.getContext("2d"); const diff = x.createImageData(1200, 630);
  for (let i = 0; i < pa.length; i += 4) { const d = Math.min(255, 3 * Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]))); diff.data[i] = 255; diff.data[i + 1] = diff.data[i + 2] = 255 - d; diff.data[i + 3] = 255; }
  x.putImageData(diff, 0, 0);
  return { regions: out, diff: c.toDataURL("image/png").slice("data:image/png;base64,".length) };
}`;

type Stats = Record<string, { mean: number; off: number; dx: number; dy: number; ink: number; pixels: number }>;
const within = (s: Stats) => Object.values(s).every((r) => r.mean <= LOOK.mean && r.off <= LOOK.off && Math.abs(r.dx) <= LOOK.offset && Math.abs(r.dy) <= LOOK.offset && Math.abs(r.ink - 1) <= LOOK.ink);
const said = (s: Stats) => Object.entries(s).map(([r, v]) => `${r}: mean ${v.mean}, ${(v.off * 100).toFixed(2)}% off, ink ${v.dx >= 0 ? "+" : ""}${v.dx}/${v.dy >= 0 ? "+" : ""}${v.dy} px, ${v.ink}x`).join("; ");

export async function cardChecks({ chrome, check }: { chrome: Browser; check: Check }): Promise<void> {
  const measure = cardMeasure(FONTS_DIR);
  const pages = new Map<string, string>();
  const made: { name: string; png: Buffer; size: number; lines: { name: string[]; bio: string[] } }[] = [];
  for (const { name, page } of CARDS) {
    const svg = renderOg(DESK_SCENE, page, measure);
    const group = (re: RegExp) => [...(re.exec(svg)?.[1] ?? "").matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!.replaceAll(ZWNJ, ""));
    const size = Number(/<g transform="rotate\([^)]*\)" font-family="[^"]+" font-weight="\d+" font-size="([\d.]+)"/.exec(svg)![1]);
    made.push({ name, png: Buffer.from(await drawCard(DESK_SCENE, page, FONTS_DIR)), size,
      lines: { name: group(/<g fill="[^"]+">((?:<text [^>]*>[^<]*<\/text>)+)<\/g><\/g>/), bio: group(/<g font-family="[^"]+" font-weight="400" font-size="[\d.]+" fill="[^"]+">(.*?)<\/g>/) } });
  }
  const server = await serve(pages);
  try {
    for (const [i, { name, page }] of CARDS.entries()) {
      pages.set(`card-${name}`, composition(page, made[i]!.size, `${server.origin}/fonts/`));
      if (name === "pia") pages.set("card-control", composition(page, made[i]!.size, `${server.origin}/fonts/`, 3));
    }
    const tab = await chrome.newPage();
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
    /** Opens a composition, its faces all there, and draws it: its lines, its regions and its picture. */
    const draw = async (path: string) => {
      await tab.send("Page.navigate", { url: `${server.origin}/p/${path}` });
      await settled(() => tab.call<boolean>(`(path, family) => location.pathname === path && document.readyState === "complete" && document.fonts.status === "loaded" && [...document.fonts].some((f) => f.family === family && f.status === "loaded")`, `/p/${path}`, DEFAULT_TYPEFACE.family).catch(() => false), (ready) => ready, 15_000);
      await tab.call(TWO_FRAMES);
      const lines = { name: await tab.call<string[]>(LINES, ".name"), bio: await tab.call<string[]>(LINES, ".bio") };
      const regions = await tab.call<Record<string, number[]>>(REGIONS);
      return { lines, regions, picture: await tab.screenshot() };
    };
    for (const card of made) {
      const chromeDrew = await draw(`card-${card.name}`);
      const compared = await tab.call<{ regions: Stats; diff: string }>(COMPARE, `data:image/png;base64,${card.png.toString("base64")}`, `data:image/png;base64,${chromeDrew.picture.toString("base64")}`, chromeDrew.regions);
      for (const [suffix, bytes] of [["resvg", card.png], ["chrome", chromeDrew.picture], ["difference", Buffer.from(compared.diff, "base64")]] as const) writeFileSync(join(out, `card-${card.name}-${suffix}.png`), bytes);
      console.log(`NOTE  the card for ${card.name}: name at ${card.size} px; ${said(compared.regions)}`);
      check(`the card for ${card.name} breaks its lines where Chrome breaks the same card from sheet K's composition (name at ${card.size} px: ${JSON.stringify(card.lines.name)}; bio ${JSON.stringify(card.lines.bio)})`,
        JSON.stringify(card.lines) === JSON.stringify(chromeDrew.lines), { card: card.lines, chrome: chromeDrew.lines });
      check(`the card for ${card.name} as resvg draws it looks as Chrome draws sheet K's composition, region by region (the name, the bio, the address, the scene: mean difference under ${LOOK.mean}, under ${LOOK.off * 100}% of pixels off, the ink within ${LOOK.offset} px of Chrome's and within ${LOOK.ink * 100}% of its amount); tools/out/card-${card.name}-{resvg,chrome,difference}.png`,
        within(compared.regions), compared.regions);
    }
    // the control: the composition with its text column 3 px to the right, against Pia's card, is told apart
    const control = await draw("card-control");
    const told = await tab.call<{ regions: Stats; diff: string }>(COMPARE, `data:image/png;base64,${made[0]!.png.toString("base64")}`, `data:image/png;base64,${control.picture.toString("base64")}`, control.regions);
    console.log(`NOTE  the control (the text column 3 px to the right): ${said(told.regions)}`);
    check("the control, Pia's card against sheet K's composition with its text column 3 px to the right, fails the same tolerance: it tells a letter moved from an edge drawn differently",
      !within({ name: told.regions.name!, bio: told.regions.bio! }) && within({ address: told.regions.address!, scene: told.regions.scene! }), told.regions);
    await tab.close();
  } finally {
    await server.close();
  }
}
