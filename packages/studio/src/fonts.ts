// The theme's own face, Inter, and the stylesheets for the typefaces that come from Google Fonts.
// The web app serves Inter's files itself, as it does the six curated faces' (ADR 0012); its
// layout writes the theme's face from THEME_FACE. The single-file build has no origin of its own
// to serve files from, so it takes Inter and the six from Google Fonts: it links the first set in
// its document and calls showMoreFaces() (more-faces.ts) once the studio is on screen. Constants
// only: a server or a build script reads these without a DOM.
import { TYPEFACES, fontFile, type Face } from "@scena/scene";

/**
 * Inter, the face of the studio's chrome and of the web app's own pages (--ui-font in
 * theme.css), at the weights they use: Google Fonts' Latin, Latin Extended and Cyrillic files of
 * it, in fonts/ beside the curated faces' (fonts/README.md), and the fallback face the interface
 * is set in until they arrive. It is not one of TYPEFACES: no scene may name it, no Typeface card
 * shows it, and no published page or the Worker is told of it.
 */
export const THEME_FACE: Face = {
  family: "Inter", weights: [400, 500, 600],
  files: [{ subset: "latin", weight: [400, 600], sha256: "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62" },
    { subset: "latin-ext", weight: [400, 600], sha256: "34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956" },
    { subset: "cyrillic", weight: [400, 600], sha256: "71d5ee93cc1e9f1d520a3a8b66456de18c7879d8df09d57fcd2eaff75fef0075" }],
  fallbackFace: { local: "Verdana", size: 93.83, ascent: 103.25, descent: 25.71, lineGap: 0 },
};

/** Inter's Latin file, by its name in fonts/: every page of the web app has Latin text, so its layout preloads this one. */
export const THEME_LATIN = fontFile(THEME_FACE, THEME_FACE.files.find((f) => f.subset === "latin")!);

/**
 * Every face whose files are in fonts/, as the web app serves them at /fonts/: the six a page
 * may be set in, and the theme's. `pnpm typefaces` and the tests read the folder by this list.
 */
export const FACES: readonly Face[] = [...TYPEFACES, THEME_FACE];

const INTER = `family=Inter:wght@${THEME_FACE.weights.join(";")}`;

/** The single-file build: the theme's face, and the default face of a page. Linked by the document, ahead of first paint. */
export const FIRST_FACES_HREF = `https://fonts.googleapis.com/css2?${INTER}&family=Shantell+Sans:wght@400;600;800&display=swap`;

/** The single-file build: the other curated faces. Only the Typeface cards preview them, so they must not hold up first paint. */
export const MORE_FACES_HREF = "https://fonts.googleapis.com/css2?family=Caveat:wght@400;600;700&family=Patrick+Hand&family=Kalam:wght@400;700&family=Fredoka:wght@400;600;700&family=Instrument+Serif&display=swap";
