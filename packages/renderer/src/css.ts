// Page CSS, generated from the scene's theme and effects. Derived line by line from
// the prototype's stylesheet. The same function styles the published page (root
// ":root") and the studio canvas (root ".stage"), which is why every class rule
// carries the scope prefix S.

import { DEFAULT_TYPEFACE, FRAMES, LETTERING, SUBSETS, TEXT_X_HEIGHT, fontFile, isUploadedBackground, parseColor, typeface, type Face, type FontSpec, type FramePlay, type Palette, type PaletteMode, type Role, type SceneDocument, type Typeface } from "@scena/scene";
import { num } from "./escape.ts";

export interface CssOptions {
  /** Root selector that carries the custom properties: ":root" for a page, ".stage" in the studio. */
  root?: string;
  /** Selector that gets the page background and font: "body" for a page. */
  body?: string;
  /** Prefix for every class rule, with a trailing space (".stage "), or "" for a page. */
  scope?: string;
  /** Studio canvas: decoration stays selectable. */
  editor?: boolean;
  demo?: boolean;
  /** Studio canvas and preview only: keep transitions even under prefers-reduced-motion. */
  forceMotion?: boolean;
  /** Where the typefaces' files are served from (RenderOptions.fonts): the page's face and its fallback face are written here. */
  fonts?: string;
}

/** The curated face a scene's page is set in (ADR 0003); the default one for a family the list does not have. */
export const pageFace = (scene: SceneDocument): Typeface => typeface(scene.theme?.font?.family) ?? DEFAULT_TYPEFACE;

// A path ("/fonts/") or an http(s) address with one, ending in "/", in plain characters: it is
// written into CSS, into an attribute and into the policy, so nothing else is taken.
const FONTS_BASE = /^(https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d+)?)?\/(?:[A-Za-z0-9._~-]+\/)*$/;

/**
 * What a page's policy names for its typefaces' files at `base`: its own origin ('self') for a
 * path, or the origin of an address. A base that is neither is refused (FONTS_BASE).
 */
export function fontsSource(base: string): string {
  const m = FONTS_BASE.exec(base);
  if (!m) throw new Error(`the typefaces' files cannot be served from ${JSON.stringify(base)}: give a path or an http(s) address ending in "/"`);
  return m[1] ?? "'self'";
}

/** The fallback face's own family name: the stack names it right after the real face. */
const fallbackFamily = (face: Face) => `${face.family} Fallback`;

/**
 * The @font-face rules of a face whose files are served from `base` (ADR 0012): a page's curated
 * face, or the theme's, which the web app's layout writes with these for its own pages. One per
 * file, with its subset's unicode-range, so the browser fetches a file only for text that has its
 * letters, and font-display swap, so the text shows at once and changes face when the file
 * arrives; and the fallback face it shows in until then: a system face Windows, macOS and iOS
 * all ship, scaled and given the real face's ascent, descent and line gap (fallbackFace), so
 * the text keeps its lines and its box when the real face comes in. The fallback face has the
 * ranges of the face's own files and no other: it holds the place of the letters the face will
 * draw, and every other letter goes on down the stack, as it did before there was one.
 */
export function fontFaces(face: Face, base: string): string {
  fontsSource(base); // it goes into url() below: refused unless it is a plain path or address
  const fb = face.fallbackFace;
  const ranges = [...new Set(face.files.map((f) => f.subset))].map((s) => SUBSETS[s]).join(", ");
  return face.files.map((f) => `@font-face{font-family:"${face.family}";src:url("${base}${fontFile(face, f)}") format("woff2");font-weight:${typeof f.weight === "number" ? f.weight : f.weight.join(" ")};font-display:swap;unicode-range:${SUBSETS[f.subset]}}`).join("") +
    `@font-face{font-family:"${fallbackFamily(face)}";src:local("${fb.local}");size-adjust:${num(fb.size)}%;ascent-override:${num(fb.ascent)}%;descent-override:${num(fb.descent)}%;line-gap-override:${num(fb.lineGap)}%;unicode-range:${ranges}}`;
}

const ROLE_VARS: [Role, string][] = [["paper", "paper"], ["mat", "mat"], ["card", "card"], ["grid", "grid"], ["line", "line"],
  ["accent1", "accent1"], ["accent2", "accent2"], ["text", "text"], ["muted", "muted"]];

/** A colour that is safe to print into CSS, or a neutral fallback. */
function col(v: string, fallback = "#808080"): string {
  const c = parseColor(v);
  if (!c) return fallback;
  return c.a === 1 ? String(v).trim() : `rgba(${c.r},${c.g},${c.b},${c.a})`;
}

/** A palette mode's values, by the name of the custom property a page gives each. */
function values(m: PaletteMode): [string, string][] {
  return [...ROLE_VARS.map(([role, name]): [string, string] => [name, col(m[role])]),
    ["blend", m.blend === "multiply" ? "multiply" : "normal"], ["fill-op", num(Math.min(1, Math.max(0, m.fillOpacity ?? 1)))]];
}

function vars(m: PaletteMode): string {
  return values(m).map(([name, value]) => `--${name}:${value}`).join(";");
}

/** The backing card raster art gets in dark mode, in the light colours' card. */
const sticker = (L: PaletteMode) => col(L.card, "#fff");

/**
 * The values a page's custom properties have in its light colours, by name, for what cannot read
 * custom properties (the link preview image, which an image cannot follow into dark mode): the
 * palette's, the sticker's and the font's, which is the face itself.
 */
export function lightValues(scene: SceneDocument, palette: Palette): Record<string, string> {
  return Object.fromEntries([...values(palette.light), ["sticker", sticker(palette.light)], ["font", `"${pageFace(scene).family}"`]]);
}

/**
 * The scene's art: the mat and the grid, the ink, each role's paint, the riso fills, lettering in
 * the drawings and the sticker. `v` writes a value by its custom property's name: on a page the
 * property itself, on the link preview image the value (lightValues).
 */
function artCss(S: string, face: Typeface, v: (name: string) => string): string[] {
  return [
    `${S}.mat{fill:${v("mat")}}`,
    `${S}.grid line{stroke:${v("grid")};stroke-width:1}`,
    `${S}.dot{fill:${v("grid")}}`,
    `${S}.ink{fill:none;stroke:${v("line")};stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}`,
    ["line", "accent1", "accent2", "paper", "mat", "text"].map((r) => `${S}.role-${r}{fill:${v(r)}}${S}.stroke-${r}{stroke:${v(r)}}`).join(""),
    `${S}.fills{mix-blend-mode:${v("blend")};opacity:${v("fill-op")}}`,
    `${S}.art-text{font-family:${v("font")};font-weight:${face.strong};fill:${v("line")};font-size:15px}${S}.art-text.sm{font-size:12.5px}`,
    `${S}.raster>.lift,${S}.raster>.art{mix-blend-mode:${v("blend")}}`,
    `${S}.sticker{display:none;fill:${v("sticker")}}`,
  ];
}

/**
 * The parts a page shows only when something happens, which a still picture of its scene hides: its
 * rings (a dash of no length until a drawing is chosen, which a browser can paint as a dot) and tap
 * areas, a drawing's selected and dark-mode parts, a background's dark base. A page's link preview
 * image (cardCss) and the landing page's (apps/web/landing/card.ts).
 */
export const UNSHOWN = [".ring", ".hits", ".w-sel", ".w-dark", ".bg-base"] as const;

/**
 * The link preview image's stylesheet: the scene's art in its light colours, the values written
 * out, and the parts a page shows only when something happens hidden (UNSHOWN). Plain class rules,
 * which the rasteriser reads: no custom property, no media query.
 */
export function cardCss(scene: SceneDocument, known: Record<string, string>): string {
  return [...artCss("", pageFace(scene), (name) => known[name]!), `${UNSHOWN.join(",")}{display:none}`].join("\n");
}

/**
 * How a page sets its name (its tilt in degrees, its letter-spacing, its line height) and its
 * running text's line height; the link preview image sets them the same.
 */
export const NAME_TILT = -2, NAME_SPACING = "-.01em", NAME_LINE = 1, TEXT_LINE = 1.5;

/** The page's font stack; with `fallbackFace`, that face (fontFaces) comes right after the real one. */
export function fontStack(font: FontSpec | undefined, fallbackFace?: Typeface): string {
  const fam = String(font?.family || "Shantell Sans").replace(/[^\w \-]/g, "");
  const fb = String(font?.fallback || "sans-serif").replace(/[^\w \-",']/g, "");
  return `"${fam}", ${fallbackFace ? `"${fallbackFamily(fallbackFace)}", ` : ""}${fb}`;
}

export function fontsHref(font: FontSpec | undefined): string {
  const fam = String(font?.family || "Shantell Sans").replace(/[^\w \-]/g, "").trim().replace(/ +/g, "+");
  const weights = (font?.weights || [400, 600, 800]).filter((w) => Number.isInteger(w) && w >= 100 && w <= 900).sort((a, b) => a - b);
  return `https://fonts.googleapis.com/css2?family=${fam}:wght@${weights.join(";")}&display=swap`;
}

export function pageCss(scene: SceneDocument, palette: Palette, o: CssOptions = {}): string {
  const R = o.root || ":root";
  const B = o.body || "body";
  const S = o.scope || "";
  const page = R === ":root";
  const lift = scene.effects?.lift || { dx: -1, dy: -4, ms: 180 };
  const ring = scene.effects?.ring || { strokeWidth: 3.5, drawMs: 550 };
  const L = palette.light, D = palette.dark;
  const dark = (sel: string) => `@media (prefers-color-scheme:dark){${R}:not([data-theme="light"]) ${sel}}${R}[data-theme="dark"] ${sel}`;
  // the curated face sets the name's size and the display and emphasis weights (ADR 0003)
  const face = pageFace(scene);

  return [
    // the face's own files, where they are served from (ADR 0012); without, the document links them
    o.fonts !== undefined ? fontFaces(face, o.fonts) : "",
    `${R}{color-scheme:light;${vars(L)};--sticker:${sticker(L)};--font:${fontStack(scene.theme?.font, o.fonts !== undefined ? face : undefined)};box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}`,
    `@media (prefers-color-scheme:dark){${R}:not([data-theme="light"]){color-scheme:dark;${vars(D)}}}`,
    `${R}[data-theme="dark"]{color-scheme:dark;${vars(D)}}`,
    `${S}*,${S}*::before,${S}*::after{box-sizing:inherit}`,
    page ? `html{scroll-padding-top:env(safe-area-inset-top,0px)}` : "",
    `${B}{margin:0;background:var(--paper);color:var(--text);font-family:var(--font);font-size:1rem;line-height:${TEXT_LINE}}`,
    `${S}.page{max-width:30rem;margin:0 auto;padding:2rem 1.25rem 3rem}`,
    // header
    `${S}.name{margin:0;font-size:clamp(${num(2.6 * face.size)}rem,${num(12 * face.size)}vw,${num(3.5 * face.size)}rem);font-weight:${face.display};line-height:${NAME_LINE};letter-spacing:${NAME_SPACING};color:var(--line);text-shadow:3px 3px 0 var(--accent1);transform:rotate(${NAME_TILT}deg);transform-origin:left center;overflow-wrap:break-word}`,
    `${S}.bio{margin:.9rem 0 0;max-width:32ch;color:var(--muted);font-size:1.05rem}`,
    // scene
    `${S}.desk{margin:1.5rem -.5rem 0}`,
    `${S}.desk svg{display:block;width:100%;height:auto;overflow:visible}`,
    ...artCss(S, face, (name) => `var(--${name})`),
    dark(`.sticker{display:inline}`), dark(`.art-text.on-accent{fill:var(--paper)}`),
    o.editor ? "" : `${S}.decor,${S}.bg{pointer-events:none}`,
    `${S}.hit{fill:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}`,
    `${S}.ed-hit{fill:transparent}`,
    // objects
    `${S}.obj{cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent}`,
    `${S}.obj .lift{transition:transform ${num(lift.ms)}ms ease;transform-box:fill-box;transform-origin:center}`,
    `${S}.obj:hover .lift,${S}.obj.hov .lift,${S}.obj.selected .lift{transform:translate(${num(lift.dx)}px,${num(lift.dy)}px)}`,
    `${S}.ring{fill:none;stroke:var(--accent1);stroke-width:${num(ring.strokeWidth)};stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset ${num(ring.drawMs)}ms ease}`,
    `${S}.obj.selected .ring{stroke-dashoffset:0}${S}.obj.noring.selected .ring{stroke-dashoffset:1}`,
    `${S}.obj:focus-visible .ring{stroke-dashoffset:0;stroke:var(--line);stroke-dasharray:.02 .014}`,
    // part conditions
    `${S}.w-sel{display:none}${S}.obj.selected .w-sel{display:inline}${S}.obj.selected .w-idle{display:none}`,
    `${S}.w-dark{display:none}`,
    dark(`.w-dark{display:inline}`), dark(`.w-light{display:none}`),
    // tag panel
    `${S}.tag{margin-top:1rem;min-height:10rem;padding:1.1rem 1.2rem 1.2rem;background:var(--card);border:2px solid var(--line);border-radius:255px 18px 225px 18px/18px 225px 18px 255px}`,
    `${S}.hint{margin:0;color:var(--muted);font-size:1.1rem}`,
    `${S}.tag h2{margin:0;font-size:1.45rem;font-weight:${face.display};line-height:1.2;color:var(--line)}`,
    `${S}.stat{margin:.35rem 0 0;font-weight:${face.strong};font-size:.95rem}`,
    `${S}.stat::before{content:"";display:inline-block;width:.8em;height:.8em;margin-right:.45em;border:2px solid var(--line);border-radius:50%;vertical-align:-.08em}`,
    `${S}.stat.s-open::before{background:var(--accent2)}${S}.stat.s-waitlist::before{background:var(--accent1)}`,
    `${S}.tag p.desc{margin:.35rem 0 1rem;max-width:36ch}`,
    `${S}.btn{display:inline-block;padding:.6rem 1.1rem;background:var(--line);color:var(--paper);font-family:var(--font);font-weight:${face.display};font-size:1rem;text-decoration:none;border:0;border-radius:12px 4px 14px 5px;box-shadow:4px 4px 0 var(--accent1);cursor:pointer;transition:transform .12s ease,box-shadow .12s ease}`,
    `${S}.btn:hover{transform:translate(-1px,-1px);box-shadow:5px 5px 0 var(--accent1)}`,
    `${S}.btn:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--accent1)}`,
    // in the ink, as a drawing's own focus ring is: accent1 is under 3:1 on light paper in every palette (docs/research/a11y-m2.md)
    `${S}.btn:focus-visible,${S}.links a:focus-visible,${S}.foot a:focus-visible{outline:3px dashed var(--line);outline-offset:4px}`,
    // plain list
    `${S}.links-h{margin:2.25rem 0 .25rem;font-size:1.1rem;font-weight:${face.strong};color:var(--muted)}`,
    `${S}.links ul{list-style:none;margin:0;padding:0}`,
    `${S}.links a{display:block;padding:.75rem .1rem;border-bottom:2px dashed var(--grid);color:var(--text);font-weight:${face.strong};font-size:1.1rem;text-decoration:none}`,
    `${S}.links a:hover{color:var(--line);text-decoration:underline;text-decoration-color:var(--accent1);text-decoration-thickness:3px;text-underline-offset:4px}`,
    `${S}.links .ls{font-weight:400;color:var(--muted);font-size:.95rem}`,
    `${S}.foot{margin:2rem 0 0;color:var(--muted);font-size:.9rem}${S}.foot a{color:inherit}`,
    page ? `.toast{position:fixed;left:50%;bottom:calc(1rem + env(safe-area-inset-bottom,0px));transform:translate(-50%,1rem);width:min(26rem,calc(100% - 2rem));padding:.75rem 1rem;background:var(--line);color:var(--paper);border-radius:14px 6px 16px 6px;box-shadow:4px 4px 0 var(--accent1);font-weight:600;opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease}.toast.show{opacity:1;transform:translate(-50%,0)}` : "",
    o.forceMotion ? "" : `@media (prefers-reduced-motion:reduce){${S}.obj .lift,${S}.ring,${S}.btn${page ? ",.toast" : ""}{transition:none}}`,
    `${R}[data-motion="off"] .lift,${R}[data-motion="off"] .ring,${R}[data-motion="off"] .btn{transition:none}`,
    frameCss(scene, R, S, !!o.forceMotion),
    typefaceCss(face, B, S),
    boardCss(scene, S, dark),
    letteringCss(scene, S),
  ].filter(Boolean).join("\n");
}

/**
 * A notice's layout (renderNotice), after the page's own rules: the drawing first, at the size
 * the approved design drew it, a little into the left margin as the name's tilt is; the heading at
 * the smallest size a page's name takes; the sentence a little narrower than a bio, with room
 * before the button; a little more air above it all on a wider screen.
 */
export function noticeCss(face: Typeface): string {
  return `.page{padding-top:3rem}@media (min-width:40rem){.page{padding-top:3.5rem}}` +
    `.lone{width:13rem;margin:0 0 1.75rem -.25rem}.lone svg{display:block;width:100%;height:auto;overflow:visible}` +
    `.name{font-size:${num(2.6 * face.size)}rem}.bio{max-width:30ch;margin:1.3rem 0 1.75rem}`;
}

/**
 * Running text in a curated face other than Shantell Sans keeps Shantell's x-height, so a
 * small-eyed face like Caveat stays readable; the name has its own size factor, and lettering
 * inside drawings keeps the size it was drawn at (ADR 0003). Shantell needs nothing.
 */
function typefaceCss(face: Typeface, B: string, S: string): string {
  if (face.family === DEFAULT_TYPEFACE.family) return "";
  return `${B}{font-size-adjust:${TEXT_X_HEIGHT}}${S}.name,${S}.art-text{font-size-adjust:none}`;
}

/** Uploaded backgrounds: a raster without a dark variant is multiplied onto the dark mat. */
function boardCss(scene: SceneDocument, S: string, dark: (sel: string) => string): string {
  if (!(scene.layers || []).some((l) => isUploadedBackground(scene, l))) return "";
  return `${S}.bg-base{display:none;fill:var(--mat)}` + dark(`.bg-base{display:inline}`) + dark(`.bgr{mix-blend-mode:multiply;opacity:var(--fill-op)}`);
}

/** The hand-lettered name: sized by its width, capped in height, and its riso shadow. */
function letteringCss(scene: SceneDocument, S: string): string {
  const lt = scene.header?.lettering;
  const a = lt ? scene.assets?.[lt.asset] : undefined;
  if (!lt || !a) return "";
  const b = a.bbox || { w: a.width, h: a.height };
  const ratio = (b.w || 1) / (b.h || 1);
  const off = scene.effects?.fillOffset || { x: 3, y: 3 };
  const width = Math.min(LETTERING.maxWidth, Math.max(LETTERING.minWidth, lt.maxWidth ?? LETTERING.width));
  return `${S}.name.lettered{text-shadow:none}${S}.name.flat{transform:none}` +
    `${S}.vh{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}` +
    // as wide as asked, but never taller than 7.5rem
    `${S}.lettering{display:grid;width:min(${num(width)}%,${num(7.5 * ratio)}rem)}` +
    // the ink copy is positioned so it paints over the transformed shadow
    `${S}.lt{grid-area:1/1;display:block;width:100%;height:auto;overflow:visible;position:relative}` +
    `${S}.lt-sh{transform:translate(${num(off.x)}px,${num(off.y)}px);--line:var(--accent1);--accent2:var(--accent1);--text:var(--accent1);--paper:var(--accent1);--mat:var(--accent1)}`;
}

/** The frame stacks a scene uses: frame counts per play mode, and frame rates. */
function frameUse(scene: SceneDocument): { loops: Map<number, Set<FramePlay>>; once: Set<number>; fps: Set<number> } {
  const loops = new Map<number, Set<FramePlay>>(), once = new Set<number>(), fps = new Set<number>();
  for (const l of scene.layers || []) {
    for (const p of Array.isArray(l.parts) ? l.parts : []) {
      if (!Array.isArray(p.frames) || p.frames.length < 2) continue;
      const n = p.frames.length, play = p.play || FRAMES.play;
      fps.add(Math.min(FRAMES.maxFps, Math.max(FRAMES.minFps, Math.round(p.fps ?? FRAMES.fps))));
      if (play === "once-on-tap") once.add(n);
      else (loops.get(n) || loops.set(n, new Set()).get(n)!).add(play);
    }
  }
  return { loops, once, fps };
}

/**
 * Frame-flip animation (ADR 0002), only for scenes that use it. Frame 1 shows by default;
 * playing stacks flip opacity with steps(), timed by --fd (ms per frame). Loops offset each
 * frame with a negative delay so the cycle is seamless and starts on frame 1; "once-on-tap" delays each frame by
 * its position and holds the last. Reduced motion, page motion "off", Save-Data and the
 * studio's hold all show frame 1; the runtime pauses stacks with the boil.
 */
function frameCss(scene: SceneDocument, R: string, S: string, forceMotion: boolean): string {
  const { loops, once, fps } = frameUse(scene);
  if (!loops.size && !once.size) return "";
  const pct = (n: number) => `${+(100 / n).toFixed(3)}%`;
  const active: Record<Exclude<FramePlay, "once-on-tap">, (n: number) => string[]> = {
    always: (n) => [`${S}.fr-all.n${n}>.fr`],
    hover: (n) => [`${S}.obj:hover .fr-hov.n${n}>.fr`, `${S}.obj.hov .fr-hov.n${n}>.fr`, `${S}.obj:focus-visible .fr-hov.n${n}>.fr`],
    selected: (n) => [`${S}.obj.selected .fr-sel.n${n}>.fr`],
  };
  const out: string[] = [`${S}.fr{opacity:0}${S}.fr:first-child{opacity:1}`];
  out.push([...fps].sort((a, b) => a - b).map((f) => `${S}.fps${f}{--fd:${Math.round(1000 / f)}ms}`).join(""));
  const maxLoop = Math.max(0, ...loops.keys()), maxOnce = Math.max(0, ...once);
  for (const [n, plays] of [...loops].sort((a, b) => a[0] - b[0])) {
    const sel = [...plays].flatMap((p) => active[p as keyof typeof active](n));
    out.push(`@keyframes fr${n}{0%{opacity:1}${pct(n)},to{opacity:0}}` +
      `${sel.join(",")}{animation-name:fr${n};animation-duration:calc(var(--fd)*${n});animation-timing-function:step-end;animation-iteration-count:infinite}`);
  }
  if (maxLoop) {
    // Each frame's window is offset by half a frame, so the cycle starts in the middle of
    // frame 1 and no frame boundary falls on time 0, the moment of the first paint.
    let d = "";
    for (let k = 1; k <= maxLoop; k++) d += `${S}.frl>.fr:nth-last-child(${k}){animation-delay:calc(var(--fd)*-${k}.5)}`;
    out.push(d);
  }
  if (maxOnce) {
    let d = "@keyframes frw{0%{opacity:1}to{opacity:0}}@keyframes frh{0%,to{opacity:1}}" +
      `${S}.obj.selected .fro.play>.fr{animation-name:frw;animation-duration:var(--fd);animation-timing-function:step-end;animation-fill-mode:forwards}` +
      `${S}.obj.selected .fro.play>.fr:last-child{animation-name:frh}`;
    for (let k = 2; k <= maxOnce; k++) d += `${S}.fro>.fr:nth-child(${k}){animation-delay:calc(var(--fd)*${k - 1})}`;
    out.push(d);
  }
  if (!forceMotion) out.push(`@media (prefers-reduced-motion:reduce){${S}.fr{animation:none!important}}`);
  out.push(`${R}[data-motion="off"] .fr,${R}[data-fr="off"] .fr{animation:none!important}` +
    `${R}[data-motion="reduced"] .fr-all>.fr{animation:none!important}` +
    `${R}[data-fr="paused"] .fr{animation-play-state:paused!important}`);
  return out.join("\n");
}
