// @scena/scene: the scene format. Types, constants, validation, migration and the budget lint.
// Pure TypeScript with no DOM and no Node APIs, so it runs in the studio, at publish time and in tests.

export type * from "./types.ts";
export * from "./constants.ts";
export { parseColor, isColor, luminance, contrast, near, over, type Rgba } from "./color.ts";
export { FRAGMENT_ATTRIBUTES, FRAGMENT_ELEMENTS, PAGE_IDS, fragmentProblem, isSafeId, isSafeRasterUrl, safeHref, safeId } from "./safety.ts";
export { migrate, documentKind, validateScene, validatePage, parseScene, parsePage } from "./validate.ts";
export { canonicalJson } from "./canonical.ts";
export { canTurnOff, defaultLink, notPlacedIds, offeredPalettes, slotOrder } from "./slots.ts";
export { placeLink, rebind, removeNotPlaced, switchScene, type Switched } from "./rebind.ts";
export { ADDRESS_PREFIX, HANDLE_HOLD_DAYS, HANDLE_MAX, HANDLE_PATTERN, HANDLE_RULE, isHandle, publicUrl, suggestHandle } from "./handle.ts";
export { lintScene, lintPage, assetNodeCount, partAssets, layerAssets, sceneAssetIds, isUploadedBackground } from "./lint.ts";
