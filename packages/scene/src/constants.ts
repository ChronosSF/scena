import type { AssetKind, BackgroundFit, CommissionStatus, Effect, FontSpec, FramePlay, LayerType, PartRole, Role, SlotKind, When } from "./types.ts";

export const SCHEMA_VERSION = 1 as const;
export const ROLES: readonly Role[] = ["paper", "mat", "card", "grid", "line", "accent1", "accent2", "text", "muted"];
export const KINDS: readonly SlotKind[] = ["portfolio", "shop", "commissions", "social", "newsletter", "contact", "custom"];
export const PART_ROLES: readonly PartRole[] = ["fills", "lines", "text"];
export const WHENS: readonly When[] = ["idle", "selected", "status:open", "status:closed", "status:waitlist", "theme:dark", "theme:light"];
export const STATUSES: readonly CommissionStatus[] = ["open", "closed", "waitlist"];
export const LAYER_TYPES: readonly LayerType[] = ["background", "decor", "foreground", "object"];
export const ASSET_KINDS: readonly AssetKind[] = ["svg-inline", "svg", "raster", "procedural"];
export const EFFECTS: readonly Effect[] = ["boil", "lift", "ring"];
export const FRAME_PLAYS: readonly FramePlay[] = ["always", "hover", "selected", "once-on-tap"];
export const BACKGROUND_FITS: readonly BackgroundFit[] = ["cover", "contain"];

/** The mat's shape: backgrounds clip to it ("Replace the mat"), and fit into it when clipped. */
export const MAT_SHAPE = { inset: 6, rx: 18 } as const;

/** A hand-lettered name's width, as a percentage of the header. */
export const LETTERING = { minWidth: 20, maxWidth: 100, width: 85 } as const;

/**
 * The subsets the curated faces come in, each with the letters it holds: Google Fonts' own
 * unicode-range for it, as its stylesheet gives it for every family (fonts/README.md). A page asks
 * for a subset's file only when its text has one of those letters.
 */
export const SUBSETS = {
  latin: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  "latin-ext": "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
  cyrillic: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116",
} as const;
export type Subset = keyof typeof SUBSETS;

/** A unicode-range list ("U+0000-00FF, U+0131") as a character class: one character in one of its ranges. */
export const lettersOf = (ranges: string): RegExp => new RegExp(`[${ranges.split(", ").map((r) => r.slice(2).split("-").map((n) => `\\u{${n}}`).join("-")).join("")}]`, "u");

// Each subset's letters as a character class, made once from its ranges: the text searched is a
// page's whole markup, drawings included, at every render.
const SUBSET_LETTERS = Object.fromEntries(Object.entries(SUBSETS).map(([subset, ranges]) => [subset, lettersOf(ranges)])) as Record<Subset, RegExp>;

/** Whether a text has a letter of a subset: a character in one of its ranges. */
export const hasSubset = (text: string, subset: Subset): boolean => SUBSET_LETTERS[subset].test(text);

/**
 * A file of a face, in fonts/ (ADR 0012): one of Google Fonts' subsets of it, as woff2. A
 * variable file covers a range of weights, a static one its one weight.
 */
export interface FaceFile {
  subset: Subset;
  weight: number | readonly [number, number];
  /**
   * The SHA-256 of its bytes. Its first eight digits are in its name (fontFile), which is served
   * as immutable for a year: new bytes get a new name, so nothing cached under the old one is
   * taken for them.
   */
  sha256: string;
}

/**
 * The face a family's text is set in while the real one loads: a system face that Windows, macOS
 * and iOS all ship (`local`, by its full name), the one of those that moved the page least when
 * the real face arrived (ADR 0012), scaled by `size` and given the real face's ascent, descent
 * and line gap, all in percent, so that the text keeps its lines and its box when the real face
 * arrives. `pnpm typefaces` (tools/typefaces.ts) makes the numbers from the files.
 */
export interface FallbackFace {
  local: string;
  size: number;
  ascent: number;
  descent: number;
  lineGap: number;
}

/**
 * A face whose files are in fonts/ (ADR 0012): `weights` are the ones its text is set in, `files`
 * its subsets' files, the Latin ones covering every one of those weights, and `fallbackFace` what
 * the text is set in until they arrive. The curated typefaces are faces; so is the theme's own,
 * Inter (THEME_FACE in @scena/studio/fonts), which is not a typeface a page may be set in.
 */
export interface Face {
  family: string;
  weights: readonly number[];
  files: readonly FaceFile[];
  fallbackFace: FallbackFace;
}

/**
 * The curated typefaces (ADR 0003). The renderer builds a font URL from the family, so a scene
 * may only name one of these. `weights` are the ones a page asks for; `display` and `strong` are
 * the weights the page uses for the name, headings and buttons, and for emphasis; `size` scales
 * the name so it fills the header the same way whatever the face's proportions (measured against
 * Shantell Sans at 800: about halfway between matching its width and matching its cap height).
 */
export interface Typeface extends Face {
  /** what it is like, for the studio */
  note: string;
  display: number;
  strong: number;
  size: number;
  fallback: string;
}
export const TYPEFACES: readonly Typeface[] = [
  { family: "Shantell Sans", note: "Marker, the default", weights: [400, 600, 800], display: 800, strong: 600, size: 1, fallback: `"Chalkboard SE", "Comic Neue", "Segoe Print", "Trebuchet MS", sans-serif`,
    files: [{ subset: "latin", weight: [400, 800], sha256: "f15631aba9746668ad895821c72db5825759fe0bddaa4da1e7ea33d0dc2d5477" },
      { subset: "latin-ext", weight: [400, 800], sha256: "3b0ecff7fe287e170571e7cdce06da4099bed00e3fba7209a3840a280ffa79e4" },
      { subset: "cyrillic", weight: [400, 800], sha256: "8d4fcae6f8af2fc468dc359089387d4e1096a398217f7b91aa6127e8a2f40794" }],
    fallbackFace: { local: "Verdana", size: 98.29, ascent: 103.78, descent: 32.56, lineGap: 0 } },
  { family: "Caveat", note: "Quick pen", weights: [400, 600, 700], display: 700, strong: 600, size: 1.25, fallback: `"Segoe Print", "Bradley Hand", cursive`,
    files: [{ subset: "latin", weight: [400, 700], sha256: "891951df5e8b5b0f0bc760d31375405e795c666b5add70437de12d4a6482b33f" },
      { subset: "latin-ext", weight: [400, 700], sha256: "f626b95c1efa95cf6b7c9b043d3bbe8862b6abbe5f55a082102f33f7de2fd4f9" },
      { subset: "cyrillic", weight: [400, 700], sha256: "6276a2f5a5554c16b422f00f114773a8d4013a81df18a338f7c216d80103c9af" }],
    fallbackFace: { local: "Arial", size: 74.77, ascent: 128.4, descent: 40.12, lineGap: 0 } },
  { family: "Patrick Hand", note: "Felt-tip capitals", weights: [400], display: 400, strong: 400, size: 1.25, fallback: `"Segoe Print", "Comic Neue", sans-serif`,
    files: [{ subset: "latin", weight: 400, sha256: "ac5bc9033b2572bf84d39f7150c1634e37ed16e8dbee632d6d0bceac0bbf0199" },
      { subset: "latin-ext", weight: 400, sha256: "c16846bad9501534b8402172c18f87e927146c4e63af2942f1fa8ad8ba7e6e70" }],
    fallbackFace: { local: "Arial", size: 81.53, ascent: 127.81, descent: 38.27, lineGap: 0 } },
  { family: "Kalam", note: "Pencil", weights: [400, 700], display: 700, strong: 700, size: 1.1, fallback: `"Segoe Print", "Bradley Hand", cursive`,
    files: [{ subset: "latin", weight: 400, sha256: "954410601a823f37e219f7930b7446f86afa15621326a7078d56fb9c910135cb" },
      { subset: "latin", weight: 700, sha256: "252063af6ade8b9a744cde4ddad0fc21ea53b8ba711eed121a0c2e8610ea9c93" },
      { subset: "latin-ext", weight: 400, sha256: "1099e56781c48f97dc66c8df2039a640ded07742acd4c6f2c9dc6350c3e3f324" },
      { subset: "latin-ext", weight: 700, sha256: "1fc176f6b1fbc091d4321ef2c9b683a6f512f645b9f22c460c2e2f3d298fcf74" }],
    fallbackFace: { local: "Trebuchet MS", size: 93.84, ascent: 113.27, descent: 56.58, lineGap: 0 } },
  { family: "Fredoka", note: "Rounded, friendly", weights: [400, 600, 700], display: 700, strong: 600, size: 1.1, fallback: `"Trebuchet MS", "Arial Rounded MT Bold", sans-serif`,
    files: [{ subset: "latin", weight: [400, 700], sha256: "99d6c78e043710d4f83ed90716779798b7b04eb690f73e0ad0e8f32d1f0e98c2" },
      { subset: "latin-ext", weight: [400, 700], sha256: "18a1723c878c0d8acc2e45a108fd62fbb976e408337804afa2908982fac13e2a" }],
    fallbackFace: { local: "Arial", size: 102.4, ascent: 95.12, descent: 23.05, lineGap: 0 } },
  { family: "Instrument Serif", note: "Editorial serif, for contrast", weights: [400], display: 400, strong: 400, size: 1.25, fallback: `Georgia, "Times New Roman", serif`,
    files: [{ subset: "latin", weight: 400, sha256: "5eb09b5ac0e28b67c2f041c8ba6d244604ca0c0980d65912ab2d47fed84ddc31" },
      { subset: "latin-ext", weight: 400, sha256: "290e6267dd833bf5f899eba4c29ad0a9b09dbe53f6075b18af38057159e1ff20" }],
    fallbackFace: { local: "Times New Roman", size: 83.99, ascent: 117.87, descent: 36.91, lineGap: 0 } },
];
export const DEFAULT_TYPEFACE = TYPEFACES[0]!;
/** The font a scene names for a curated face: its family, the weights a page asks for, and its fallback stack. */
export const faceFont = (face: Typeface): FontSpec => ({ family: face.family, weights: [...face.weights], fallback: face.fallback });
/** A face's family as its files and its licence in fonts/ spell it: "shantell-sans". */
export const faceSlug = (face: Face): string => face.family.toLowerCase().replace(/ /g, "-");
/**
 * A face file's name, as fonts/ has it and /fonts/ serves it: the family, the subset, the
 * weights it covers and the first eight digits of its hash, so the name changes with the bytes.
 */
export const fontFile = (face: Face, file: FaceFile): string =>
  `${faceSlug(face)}-${file.subset}-${typeof file.weight === "number" ? file.weight : file.weight.join("-")}-${file.sha256.slice(0, 8)}.woff2`;
/** Shantell Sans's x-height; other faces set their running text to it (font-size-adjust). */
export const TEXT_X_HEIGHT = 0.51;
export const typeface = (family: string | undefined): Typeface | undefined => TYPEFACES.find((t) => t.family === family);
/** Frame-flip animation defaults and hard limits (the budget is in LIMITS). */
export const FRAMES = { fps: 6, minFps: 2, maxFps: 12, min: 2, max: 12, play: "always" } as const;

export const STATUS_TEXT: Record<CommissionStatus, string> = { open: "Open for commissions", closed: "Commissions closed", waitlist: "Waitlist only" };
export const STATUS_WORD: Record<CommissionStatus, string> = { open: "open", closed: "closed", waitlist: "waitlist" };

/** Art class vocabulary. role-* set fill, stroke-* set stroke, ink is the scene pen, art-text is lettering. */
export const ART_CLASSES: readonly string[] = ["ink", "art-text", "sm", "on-accent",
  "role-line", "role-accent1", "role-accent2", "role-paper", "role-mat", "role-text",
  "stroke-line", "stroke-accent1", "stroke-accent2", "stroke-paper", "stroke-mat", "stroke-text"];

export const LIMITS = {
  nodes: 400,
  clickable: 8,
  assets: 24,
  sceneBytes: 10 * 1024 * 1024,
  svgBytes: 1024 * 1024,
  rasterBytes: 4 * 1024 * 1024,
  contrast: 4.5,
  displayName: 40,
  bio: 120,
  description: 140,
  /**
   * links a page keeps that have no drawing in its scene: twice the most a scene has room for
   * (clickable), so that a page with every one of them full, addresses of a thousand characters
   * among it, is within the largest draft an account keeps (packages/db, DRAFT_MAX_BYTES)
   */
  notPlaced: 16,
  /** the scenes a link remembers where it was in (LinkOrigin, was) */
  scenesRemembered: 8,
  /** frames per animated part: warn above framesSoft, error above frames */
  framesSoft: 4,
  frames: 6,
  /** drawings looping all the time ("always") */
  alwaysPlaying: 4,
  /** an uploaded background (asset and dark variant): warn above, error above */
  backgroundBytesSoft: 150 * 1024,
  backgroundBytes: 300 * 1024,
  /** raster backgrounds are stored at this many pixels per canvas unit (a 400-unit board at 3x) */
  pxPerUnit: 3,
  /** a hand-lettered name: warn above, error above */
  letteringBytesSoft: 60 * 1024,
  letteringBytes: 150 * 1024,
  /**
   * a published page's HTML, its CSS, drawings and runtime inline, gzipped: the plan's budget
   * (§8.1), which the studio's page budget shows and pnpm budget (tools/budget.ts) holds
   */
  pageGzipBytes: 60 * 1024,
} as const;
