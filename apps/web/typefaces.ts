// The faces' files, as this app serves them at /fonts/<name> (app/fonts/[file]/route.ts): the
// curated typefaces' to its studio (the canvas, the Typeface cards, and the pages in the Preview
// and the scene picker's cards: StudioProps.fonts), and the theme's, Inter, to every page of its
// own (app/layout.tsx). The files are the repository's fonts/, named by the table (FACES, which
// is TYPEFACES and THEME_FACE, and fontFile); the Worker will serve the curated ones at the same
// paths to published pages, and never Inter's (docs/adr/0012-self-hosted-typefaces.md).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fontFile } from "@scena/scene";
import { FACES } from "@scena/studio/fonts";

/** The table's files, by the name each is served under. Nothing else is served. */
const FILES = new Map(FACES.flatMap((face) => face.files.map((file) => [fontFile(face, file), { face, file }] as const)));

/**
 * What a file's answer carries. Its name changes with its bytes, so any cache may keep it for a
 * year without asking again. A sandboxed frame (the Preview, a scene card) has an opaque origin,
 * so its fetch of a font, which is always a cross-origin request in CORS mode, needs any origin
 * allowed; no cookie goes with it, and none is wanted.
 */
export const FONT_HEADERS = {
  "Content-Type": "font/woff2",
  "Cache-Control": "public, max-age=31536000, immutable",
  "Access-Control-Allow-Origin": "*",
} as const;

/** The answer for /fonts/`name`, from the files in `dir`: a 404 for any name the table does not give. */
export async function fontResponse(name: string, dir: string): Promise<Response> {
  const known = FILES.get(name);
  if (!known) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // the path is the table's name for the file, never what was asked for
  return new Response(await readFile(join(dir, fontFile(known.face, known.file))), { headers: FONT_HEADERS });
}
