// @scena/renderer: renderPage(scene, page, opts) -> self-contained HTML.
// Pure TypeScript: no DOM, no network, no clock (enforced by this package's tsconfig).

export { CARD, cardAlt, pageWords, renderPage, renderNotice, renderParts, shownLinks, resolvePalette, slotStatus, isAnimated, framesFps, fitTransform, type Notice, type RenderOptions, type RenderedParts, type ResolvedLink, type RuntimeData, type RuntimeLink, type ShownLink } from "./render.ts";
export { pageCss, fontStack, fontsHref, fontFaces, type CssOptions } from "./css.ts";
export { esc, jsonForScript, num } from "./escape.ts";
export {
  bboxOf, layerBBox, scaleOf, transformAttr, jitter, hotspotGeometry, layerToCanvas, layerCenter, translateForCenter,
  type Point, type HotspotGeometry,
} from "./geometry.ts";
export { RUNTIME_JS, RUNTIME_SHA256 } from "./runtime.generated.ts";
