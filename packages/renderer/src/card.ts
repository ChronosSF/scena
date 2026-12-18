// renderOg(scene, page, measure) -> the page's link preview image, as one SVG of 1200 x 630 that a
// rasteriser draws without a browser (docs/adr/0015-link-preview-image.md). Sheet K, approved on
// 30 November 2026, is the design: the page's own paper, lettering and palette, always in its light
// colours (an image cannot follow the reader's dark mode); on the left the name as on the page,
// with its shadow and tilt, the bio under it (three lines at most, then an ellipsis) and the
// address at the bottom; on the right the scene as it is drawn, still, in its mat. No badge and no
// mark of Scena's: the card is the person's.
//
// SVG does not wrap text, and the renderer has no font files: the text is fitted by `measure`,
// which its caller gives (the publish function measures with the rasteriser that draws the image,
// and the very files it draws with), so the lines are broken by the letters that will be drawn.
// The rasteriser reads plain class rules and no custom property, so the colours are written out
// (cardCss); and it sets a line whole in one file, so a text is set in a face whose files have every
// letter of it (setIn).
//
// It is @scena/renderer/card, not in the package's index: only the publish function draws an image
// (and the tool that draws the landing page's own, which takes the scene still from here,
// stillScene), and the studio and the edge Worker, which render pages, load none of it or of the
// faces' card data (@scena/scene/card).

import { ADDRESS_PREFIX, TEXT_X_HEIGHT, TYPEFACES, type PageDocument, type SceneDocument, type Typeface } from "@scena/scene";
import { cardFace, cardHas } from "@scena/scene/card";
import { NAME_LINE, NAME_SPACING, NAME_TILT, TEXT_LINE, cardCss, lightValues, pageFace } from "./css.ts";
import { esc, num, plain } from "./escape.ts";
import { CARD, renderParts, resolvePalette } from "./render.ts";

// what a still picture of a scene hides, for the landing page's image too (apps/web/landing/card.ts)
export { UNSHOWN } from "./css.ts";

/**
 * Sheet K's measures, at 1200 x 630 (tools/out/approved-design/make-serve.ts, card()): the text
 * column; the name's size and its shadow's offset, right and down; the bio's gap under the name,
 * size, line height, width and lines; the address's size and its distance from the bottom; the
 * scene's box, from the top and the right.
 */
const SHEET = {
  left: 72, top: 76, column: 540,
  name: 104, shadow: 5,
  bioGap: 44, bio: 34, bioLine: 1.35, bioWidth: 500, bioLines: 3,
  address: 28, bottom: 60,
  art: { right: 56, top: 56, width: 471, height: 518 },
} as const;

/** How a text of the image is set: its face, one of the weights of the face's card files, and its letter-spacing in ems. */
export interface CardSet {
  face: Typeface;
  weight: number;
  spacing: number;
}

/** How wide `text` is when set as `set` says, in ems (at a font size of 1), as the rasteriser that draws the image sets it. */
export type CardMeasure = (text: string, set: CardSet) => number;

/** A face's file for a weight, as a browser picks one: that weight, else above 500 the next heavier first, else the next lighter first. */
function weightOf(face: Typeface, weight: number): number {
  const all = cardFace(face).files.map((f) => f.weight), heavier = all.filter((w) => w > weight).sort((a, b) => a - b), lighter = all.filter((w) => w < weight).sort((a, b) => b - a);
  return all.includes(weight) ? weight : (weight > 500 ? [...heavier, ...lighter] : [...lighter, ...heavier])[0]!;
}

/**
 * A face's ascent and descent in ems: its own, which its fallback face's overrides were made from
 * by dividing by the fallback face's size (tools/typefaces.ts, fallbackNumbers).
 */
const ems = (face: Typeface) => ({ ascent: (face.fallbackFace.ascent * face.fallbackFace.size) / 1e4, descent: (face.fallbackFace.descent * face.fallbackFace.size) / 1e4 });

/**
 * Where a line's baseline is in its line box of `height`, for text `size` big, as Chrome lays the
 * line out, which drew sheet K: the face's ascent and descent at that size, each to a whole pixel,
 * centred in the box, the half of what is left over above them to a whole pixel, down (Blink's
 * FontHeight::AddLeading). Measured against Chrome's own baselines in tools/card-checks.ts.
 */
function baseline(face: Typeface, size: number, height: number): number {
  const m = ems(face), ascent = Math.round(m.ascent * size), descent = Math.round(m.descent * size);
  return Math.floor((height - ascent - descent) / 2) + ascent;
}

/** How running text is scaled in a face: to Shantell's x-height, as font-size-adjust scales it on a page; the default face is not adjusted. */
const adjust = (face: Typeface) => { const x = cardFace(face).xHeight; return x ? TEXT_X_HEIGHT / x : 1; };

/**
 * A text of the image and the face it is set in: the page's face when its files have every letter
 * of it; else the first curated face whose files have them all; else the face that has the most,
 * and the letters it lacks are left out. A letter no face has (an emoji, Chinese) is left out
 * whatever the face: the rasteriser would draw it as a box. On a page a browser falls back letter
 * by letter; the rasteriser sets a line whole in one file, so the whole text changes face.
 */
function setIn(text: string, own: Typeface): { face: Typeface; text: string } {
  const letters = [...plain(text)], faces = [own, ...TYPEFACES.filter((f) => f !== own)];
  const has = faces.map((f) => letters.filter((c) => cardHas(f, c)).length);
  const face = faces[has.indexOf(Math.max(...has))]!;
  return { face, text: plain(letters.filter((c) => cardHas(face, c)).join("")) };
}

/** The zero-width non-joiner, made from its code point: written as itself it cannot be seen, and an editor that drops it leaves no trace in a diff. */
export const ZWNJ = String.fromCodePoint(0x200c);
/**
 * The text with each of `pairs` kept apart by a zero-width non-joiner, which stops a ligature,
 * draws nothing and leaves kerning be: in the name, every pair the face joins (CardFace.joins), as
 * a browser joins none in letter-spaced text; elsewhere, the pairs the rasteriser would set one on
 * top of the other (CardFace.apart).
 */
const apart = (text: string, pairs: readonly string[] = []) => pairs.reduce((t, pair) => t.split(pair).join([...pair].join(ZWNJ)), text);

const GRAPHEMES = new Intl.Segmenter("en", { granularity: "grapheme" });
const graphemes = (text: string) => [...GRAPHEMES.segment(text)].map((s) => s.segment);

/** A measure of one set, each text measured once. */
function measured(measure: CardMeasure, set: CardSet): (text: string) => number {
  const known = new Map<string, number>();
  return (text) => {
    let w = known.get(text);
    if (w === undefined) known.set(text, (w = measure(text, set)));
    return w;
  };
}

// Where a browser may break inside a word: after a hyphen or an en dash before a letter.
const HYPHENED = /(?<=[-‐–])(?=\p{L})/u;

/** A text's pieces, each with what comes before it: a space between words, nothing between the pieces of a hyphened word. */
const piecesOf = (text: string) => text.split(" ").flatMap((word, i) => word.split(HYPHENED).map((piece, j) => ({ piece, glue: i && !j ? " " : "" })));

/**
 * A text broken into lines `room` ems wide, by `width` of a line: between words and after a
 * hyphen, and inside a word only where it is wider than a line alone, at the last letter that
 * fits, as a page's overflow-wrap breaks it. `em` measures a piece, a letter and a part of a piece:
 * a part is found by its letters' widths, each letter measured once, then measured whole and made
 * shorter while it is wider than the line (a kerned pair can make it so).
 */
function wrap(text: string, room: number, width: (line: string) => number, em: (text: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const { piece, glue } of piecesOf(text)) {
    const tried = line ? `${line}${glue}${piece}` : piece;
    if (width(tried) <= room) { line = tried; continue; }
    if (line) lines.push(line);
    const g = graphemes(piece);
    let from = 0;
    for (let w = em(piece); w > room;) {
      let to = from, sum = 0;
      while (to < g.length && sum + em(g[to]!) <= room) sum += em(g[to++]!);
      // at least one letter a line, however narrow the room
      to = Math.max(to, from + 1);
      while (to > from + 1 && em(g.slice(from, to).join("")) > room) to--;
      lines.push(g.slice(from, to).join(""));
      from = to;
      w = g.slice(from).reduce((s, c) => s + em(c), 0);
    }
    line = g.slice(from).join("");
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The name, as on the page, at the sheet's size when it takes two lines at most; else the largest
 * whole size below that at which it does, broken as wrap breaks it: set smaller, never cut. Its
 * width is found by its pieces' and spaces', each measured once whatever the size, then each line
 * it is broken into is measured whole.
 */
function fitName(name: string, set: CardSet, measure: CardMeasure): { size: number; lines: string[] } {
  const em = measured(measure, set), space = em(" ");
  const sum = (line: string) => piecesOf(line).reduce((w, { piece, glue }) => w + em(piece) + (glue ? space : 0), 0);
  let size: number = SHEET.name, lines: string[] = [];
  for (; size > 1; size--) {
    const room = SHEET.column / size;
    lines = wrap(name, room, sum, em);
    if (lines.length <= 2 && lines.every((l) => em(l) <= room)) break;
  }
  return { size, lines };
}

/** The bio, at the sheet's size and width, three lines at most: past them the third ends in an ellipsis, as many of its letters as leave it room. */
function fitBio(bio: string, set: CardSet, size: number, measure: CardMeasure): string[] {
  const em = measured(measure, set), room = SHEET.bioWidth / size;
  const lines = wrap(bio, room, em, em);
  if (lines.length <= SHEET.bioLines) return lines;
  let last = graphemes(lines[SHEET.bioLines - 1]!);
  const cut = () => `${last.join("").trimEnd()}…`;
  while (last.length && em(cut()) > room) last = last.slice(0, -1);
  return [...lines.slice(0, SHEET.bioLines - 1), cut()];
}

/** Text elements, one a line, `lead` apart from the first baseline at `y`. */
const texts = (lines: string[], x: number, y: number, lead: number) => lines.map((l, i) => `<text x="${num(x)}" y="${num(y + i * lead)}">${esc(l)}</text>`).join("");
const font = (set: CardSet, size: number) => `font-family="${esc(set.face.family)}" font-weight="${set.weight}" font-size="${num(size)}"`;

/**
 * A scene as a picture of it is drawn: still, its boil off and each part's frames left out, so that
 * a part draws its `asset`, which is frame 1 by the format's rule ("so readers without frame support
 * show a still drawing"), and two drawings of it are the same: a page's link preview image, and the
 * landing page's (apps/web/landing/card.ts).
 */
export const stillScene = (scene: SceneDocument): SceneDocument => ({
  ...scene,
  effects: { ...scene.effects, boil: { ...scene.effects.boil, enabled: false } },
  layers: scene.layers.map((l) => (l.parts ? { ...l, parts: l.parts.map((p) => ({ ...p, frames: undefined })) } : l)),
});

/**
 * The page's link preview image as an SVG of 1200 x 630 (CARD), from what the page is rendered
 * from: its palette in its light colours, its typeface, its name, bio and address, and its scene,
 * still (no boil, each frame sequence at its first frame). Text a person typed is escaped.
 */
export function renderOg(scene: SceneDocument, page: PageDocument, measure: CardMeasure): string {
  const own = pageFace(scene), v = lightValues(scene, resolvePalette(scene, page));
  const parts: string[] = [];

  // the name: its tilt about the left of its box's middle, as a page's (transform-origin: left
  // center), its shadow under it within the tilt, as text-shadow is drawn
  const name = setIn(page.profile?.displayName || "", own);
  let below: number = SHEET.top;
  if (name.text) {
    const set: CardSet = { face: name.face, weight: weightOf(name.face, name.face.display), spacing: parseFloat(NAME_SPACING) };
    const { size, lines } = fitName(apart(name.text, cardFace(name.face).joins), set, measure);
    const box = size * NAME_LINE, y = SHEET.top + baseline(name.face, size, box);
    parts.push(`<g transform="rotate(${NAME_TILT} ${SHEET.left} ${num(SHEET.top + (lines.length * box) / 2)})" ${font(set, size)} letter-spacing="${num(set.spacing * size)}">` +
      `<g fill="${esc(v.accent1!)}" transform="translate(${SHEET.shadow} ${SHEET.shadow})">${texts(lines, SHEET.left, y, box)}</g>` +
      `<g fill="${esc(v.line!)}">${texts(lines, SHEET.left, y, box)}</g></g>`);
    below = SHEET.top + lines.length * box + SHEET.bioGap;
  }

  // the bio, in the palette's muted colour; a page sets its line height by the size it asks for,
  // and its letters by the size font-size-adjust gives them
  const bio = setIn(page.profile?.bio || "", own);
  if (bio.text) {
    const set: CardSet = { face: bio.face, weight: weightOf(bio.face, 400), spacing: 0 };
    const size = SHEET.bio * adjust(bio.face), lead = SHEET.bio * SHEET.bioLine;
    parts.push(`<g ${font(set, size)} fill="${esc(v.muted!)}">${texts(fitBio(apart(bio.text, cardFace(bio.face).apart), set, size, measure), SHEET.left, below + baseline(bio.face, size, lead), lead)}</g>`);
  }

  // the address, whole: the host in the muted colour, the handle in the line colour at 600, set
  // smaller when it would run past the text column; its line box's foot 60 px up
  const host: CardSet = { face: own, weight: 400, spacing: 0 }, handle: CardSet = { face: own, weight: weightOf(own, 600), spacing: 0 };
  const at = apart(page.handle, cardFace(own).apart), hostW = measure(ADDRESS_PREFIX, host), handleW = measure(at, handle);
  const asked = SHEET.address * adjust(own), size = Math.min(asked, Math.floor((SHEET.column / (hostW + handleW)) * 100) / 100);
  const box = (TEXT_LINE * size) / adjust(own), y = CARD.height - SHEET.bottom - box + baseline(own, size, box);
  parts.push(`<text x="${SHEET.left}" y="${num(y)}" ${font(host, size)} fill="${esc(v.muted!)}">${esc(ADDRESS_PREFIX)}</text>` +
    `<text x="${num(SHEET.left + hostW * size)}" y="${num(y)}" ${font(handle, size)} fill="${esc(v.line!)}">${esc(at)}</text>`);

  // the scene, still, in its box as a page's svg fills one (meet, centred), its art in plain rules
  const { svg } = renderParts(stillScene(scene), page);
  const { art } = SHEET;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}">
<style>
${cardCss(scene, v)}
</style>
<rect width="${CARD.width}" height="${CARD.height}" fill="${esc(v.paper!)}"/>
${parts.join("\n")}
<svg x="${CARD.width - art.right - art.width}" y="${art.top}" width="${art.width}" height="${art.height}" ${svg.slice("<svg ".length)}
</svg>
`;
}
