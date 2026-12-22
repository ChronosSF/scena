// The landing page's own link preview image (sheet AJ's card): the source Chrome draws it from. One
// file that changes only when the page's words or the desk's drawing do, so it is drawn once, by
// pnpm landing:card (tools/landing-card.ts), in headless Chrome at 1200 x 630, and kept beside this
// as link-preview.png, which the page names in its tags. Chrome and not resvg, which draws a published
// page's card at each publish on a server with no browser (publishing/card.ts): this one is set in
// Inter, which the repository has only as Google's variable woff2 files, and resvg reads neither
// woff2 nor a variable file's weights (docs/adr/0027-landing-page.md, Decision 6).
//
// The source is a document that asks nothing of any server: the sheet's card (`.og` in
// tools/out/approved-design/mock-landing.body.html) at twice its size, in the theme's light colours
// whatever the reader's, from the theme itself; the mark as the app draws it; the page's own words
// (messages.ts); and the desk's drawing as the renderer gives it, still (no boil, so that two
// drawings of it are the same), with its page's own rules. Inter's and the desk's typeface's files
// are in it, from fonts/. Its SHA-256 is kept in link-preview.sha256, which the tool writes as it
// draws, and test/landing.test.ts makes the source again and holds it to that: the image cannot be
// left behind when the words or the drawing change. No pixels are compared between machines.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CARD, esc, fontFaces, num, renderParts } from "@scena/renderer";
import { UNSHOWN, stillScene } from "@scena/renderer/card";
import { THEME_FACE } from "@scena/studio/fonts";
import { MARK, NAME } from "../app/_ui/mark.ts";
import { DESK } from "./desk.ts";
import { CARD_WORDS } from "./messages.ts";

/** The repository's fonts/ and the theme's stylesheet, from here. */
const FONTS = fileURLToPath(new URL("../../../fonts/", import.meta.url));
const THEME = fileURLToPath(new URL("../../../packages/studio/src/theme.css", import.meta.url));
/** Where the image and its source's hash are kept, beside this. */
export const CARD_PNG = fileURLToPath(new URL("./link-preview.png", import.meta.url));
export const CARD_SHA256 = fileURLToPath(new URL("./link-preview.sha256", import.meta.url));

/** A face's rules as a page writes them, each of its files in the document itself: the path they name ("/fonts/…") made a data: address of the file. */
const inline = (css: string) => css.replace(/url\("\/fonts\/([a-z0-9.-]+\.woff2)"\)/g, (_, file: string) => `url("data:font/woff2;base64,${readFileSync(FONTS + file).toString("base64")}")`);

/** The width of the drawing's box in the image: the sheet's 250 px, at twice the size. */
const BOX = 500;

/** The card's own document, for Chrome to draw at CARD's size, device scale 1. */
export function cardSource(): string {
  // the page's own rules for its drawing, scoped to the box it is drawn in, and its typeface's files
  const { css, svg } = renderParts(stillScene(DESK.scene), DESK.sample, { scope: ".still", fonts: "/fonts/" });
  // The box shows the mat, edge to edge, as the sheet's crop of the page does: the scene drawn
  // larger by the mat's inset on each side, which falls outside the box, its corners the mat's own.
  const { width, height } = DESK.scene.canvas, mat = DESK.scene.assets.mat;
  const inset = Number((mat?.kind === "procedural" && mat.params?.inset) || 0), round = Number((mat?.kind === "procedural" && mat.params?.rx) || 0);
  const scale = BOX / (width - 2 * inset);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${readFileSync(THEME, "utf8")}
${inline(fontFaces(THEME_FACE, "/fonts/"))}
${inline(css)}
html, body { width: ${CARD.width}px; height: ${CARD.height}px; overflow: hidden; }
.og { width: ${CARD.width}px; height: ${CARD.height}px; display: grid; grid-template-columns: minmax(0, 1fr) ${BOX}px; gap: 56px; align-items: center; padding: 0 72px; background: var(--ui-workspace); color: var(--ui-text); }
.brand { display: inline-flex; align-items: center; gap: 16px; font-size: 30px; line-height: 44px; font-weight: 600; }
.brand svg { width: 44px; height: 44px; flex: none; }
h1 { margin: 28px 0 16px; font-size: 60px; line-height: 70px; font-weight: 600; letter-spacing: -0.02em; }
p { color: var(--ui-text-2); font-size: 28px; line-height: 40px; }
.still { width: ${BOX}px; height: ${num((height - 2 * inset) * scale)}px; border-radius: ${num(round * scale)}px; overflow: hidden; box-shadow: 0 0 0 2px var(--ui-line); }
.still svg { display: block; width: ${num(width * scale)}px; height: auto; margin: ${num(-inset * scale)}px; }
/* each drawing's colours multiplied within the drawing alone, as on its page, where the boil's filter keeps them so */
.still :is(.art, .lift) { isolation: isolate; }
/* what the page shows only when something happens, hidden as a page's own card hides it: a ring's dash of no length is a dot here */
${UNSHOWN.map((part) => `.still ${part}`).join(", ")} { display: none; }
</style>
</head>
<body>
<div class="og">
<div>
<span class="brand"><svg viewBox="${MARK.viewBox}" aria-hidden="true"><circle cx="${MARK.fill.cx}" cy="${MARK.fill.cy}" r="${MARK.fill.r}" fill="var(--ui-accent)"/><circle cx="${MARK.line.cx}" cy="${MARK.line.cy}" r="${MARK.line.r}" fill="none" stroke="currentColor" stroke-width="${MARK.line.width}"/></svg>${esc(NAME)}</span>
<h1>${esc(CARD_WORDS.title)}</h1>
<p>${esc(CARD_WORDS.text)}</p>
</div>
<div class="still">${svg}</div>
</div>
</body>
</html>
`;
}

/** The SHA-256, in hex, of a source: what link-preview.sha256 keeps of the one the image was drawn from. */
export const sourceHash = (source: string): string => createHash("sha256").update(source).digest("hex");
