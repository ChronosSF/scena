// The stylesheets for the typefaces that come from Google Fonts. The theme's own face, Inter,
// comes from there in both apps (docs/adr/0012-self-hosted-typefaces.md leaves it there). The six
// curated faces a page may use come from there in the single-file build alone, which has no
// origin of its own to serve files from: it links the first set in its document and calls
// showMoreFaces() (more-faces.ts) once the studio is on screen. The web app serves those six
// itself (StudioProps.fonts). Constants only: a server or a build script reads these without a DOM.

const INTER = "family=Inter:wght@400;500;600";

/** The theme's face alone: the web app links it in every page, ahead of first paint. */
export const THEME_FACE_HREF = `https://fonts.googleapis.com/css2?${INTER}&display=swap`;

/** The single-file build: the theme's face, and the default face of a page. Linked by the document, ahead of first paint. */
export const FIRST_FACES_HREF = `https://fonts.googleapis.com/css2?${INTER}&family=Shantell+Sans:wght@400;600;800&display=swap`;

/** The single-file build: the other curated faces. Only the Typeface cards preview them, so they must not hold up first paint. */
export const MORE_FACES_HREF = "https://fonts.googleapis.com/css2?family=Caveat:wght@400;600;700&family=Patrick+Hand&family=Kalam:wght@400;700&family=Fredoka:wght@400;600;700&family=Instrument+Serif&display=swap";
