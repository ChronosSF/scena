// GET /fonts/<name>: one of the curated typefaces' files, for the studio, or the theme's, for
// every page (typefaces.ts says what is served and with which headers). The proxy leaves these
// requests alone (proxy.ts): a font is not a document, and never renews a session or carries a
// policy.

import { join } from "node:path";
import { fontResponse } from "../../../typefaces.ts";

// Next.js runs in apps/web; the files are the repository's fonts/. The build's trace follows this
// address and takes the folder with the route (.next/server/app/fonts/[file]/route.js.nft.json).
const FONTS_DIR = join(process.cwd(), "..", "..", "fonts");

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  return fontResponse((await params).file, FONTS_DIR);
}
