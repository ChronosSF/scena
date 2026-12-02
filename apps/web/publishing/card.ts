// The page's link preview image, made at publish (docs/adr/0015-link-preview-image.md): the
// renderer's SVG of it (renderOg) drawn into a PNG of 1200 x 630 by resvg (@resvg/resvg-js), with
// the repository's own font files for the card (CardFace in @scena/scene/card: static TrueType, the
// whole face at a weight in one file, since resvg 0.34 reads neither woff2 nor a variable file's
// weights) and no system font. The text is fitted by the same rasteriser and the same files: each
// text is measured as it is drawn, so its lines are broken by the letters the image will have.

import { Resvg } from "@resvg/resvg-js";
import { join } from "node:path";
import { esc } from "@scena/renderer";
import { renderOg, type CardMeasure, type CardSet } from "@scena/renderer/card";
import { DEFAULT_TYPEFACE, TYPEFACES, type PageDocument, type SceneDocument } from "@scena/scene";
import { cardFace, cardFile } from "@scena/scene/card";

// a text is measured at this size, and its width divided by it: the rasteriser sets text by its
// outlines, unhinted, so a width grows with the size exactly
const AT = 1000;

/**
 * How wide the rasteriser sets a text, in ems, from the face's file for its weight alone: where an
 * "H" set after it and a space ends, less where the space and the H end alone. The H's own right
 * edge is straight, so the box resvg gives of what it drew ends where the H does; the space keeps
 * the text's last letter from being kerned against the H, which a browser's measure of the text
 * alone has not (half a pixel at 34 px, otherwise). Spaces are kept as they are (xml:space), and
 * the letter-spacing is the set's.
 */
export function cardMeasure(fonts: string): CardMeasure {
  const ends = (text: string, set: CardSet) => {
    const file = cardFace(set.face).files.find((f) => f.weight === set.weight);
    if (!file) throw new Error(`${set.face.family} has no file for the link preview image at ${set.weight}`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><text x="0" y="${AT}" xml:space="preserve" font-family="${esc(set.face.family)}" font-weight="${set.weight}" font-size="${AT}" letter-spacing="${set.spacing * AT}">${esc(text)} H</text></svg>`;
    const box = new Resvg(svg, { font: { fontFiles: [join(fonts, cardFile(set.face, file))], loadSystemFonts: false, defaultFontFamily: set.face.family } }).getBBox();
    if (!box) throw new Error(`${set.face.family} drew nothing of a text for the link preview image`);
    return box.x + box.width;
  };
  const alone = new Map<string, number>();
  return (text, set) => {
    const key = `${set.face.family} ${set.weight} ${set.spacing}`;
    if (!alone.has(key)) alone.set(key, ends("", set));
    return (ends(text, set) - alone.get(key)!) / AT;
  };
}

/** Every card file in `fonts`: the image names each text's face and weight, and draws each letter from the file it is measured with. */
const files = (fonts: string) => TYPEFACES.flatMap((face) => cardFace(face).files.map((file) => join(fonts, cardFile(face, file))));

/** The page's link preview image as published, a PNG, drawn from the card files in `fonts` (the repository's fonts/). */
export async function drawCard(scene: SceneDocument, page: PageDocument, fonts: string): Promise<Uint8Array<ArrayBuffer>> {
  const svg = renderOg(scene, page, cardMeasure(fonts));
  const image = new Resvg(svg, { font: { fontFiles: files(fonts), loadSystemFonts: false, defaultFontFamily: DEFAULT_TYPEFACE.family } }).render();
  return new Uint8Array(image.asPng());
}
