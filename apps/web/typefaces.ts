// The faces' files, as this app serves them at /fonts/<name> (app/fonts/[file]/route.ts): the
// curated typefaces' to its studio (the canvas, the Typeface cards, and the pages in the Preview
// and the scene picker's cards: StudioProps.fonts), and the theme's, Inter, to every page of its
// own (app/layout.tsx). The files are the repository's fonts/, named by the table (FACES, which
// is TYPEFACES and THEME_FACE, and fontFile); the Worker serves the curated ones at the same
// paths to published pages, and never Inter's, with the same headers (FONT_HEADERS, in the
// contract between the publish pipeline and the Worker; docs/adr/0012-self-hosted-typefaces.md).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { FONT_HEADERS } from "@scena/edge/contract";
import { fontFile } from "@scena/scene";
import { FACES } from "@scena/studio/fonts";

/**
 * The repository's fonts/, as this server finds it: Next.js runs in apps/web. The build's trace
 * follows this address and takes the folder with each route that reads it: the fonts' route
 * (.next/server/app/fonts/[file]/route.js.nft.json), and the studio's, whose publish draws the
 * link preview image from the folder's card files (publishing/card.ts).
 */
export const FONTS_DIR = join(process.cwd(), "..", "..", "fonts");

/** The table's files, by the name each is served under. Nothing else is served. */
const FILES = new Map(FACES.flatMap((face) => face.files.map((file) => [fontFile(face, file), { face, file }] as const)));

/** The answer for /fonts/`name`, from the files in `dir`: a 404 for any name the table does not give. */
export async function fontResponse(name: string, dir: string): Promise<Response> {
  const known = FILES.get(name);
  if (!known) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // the path is the table's name for the file, never what was asked for
  return new Response(await readFile(join(dir, fontFile(known.face, known.file))), { headers: FONT_HEADERS });
}
