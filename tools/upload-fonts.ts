// Puts the typefaces' files into R2, where the edge Worker serves them at /fonts/<name> to every
// published page (docs/adr/0012-self-hosted-typefaces.md, docs/adr/0013-edge-worker.md): each name
// of the contract's FONT_FILES, from the repository's fonts/, under fontKey(name), with the
// headers it is served with, by the publish pipeline's own code and configuration (the SCENA_R2_*
// variables of .env.example). A file that is there already is never replaced (If-None-Match: *),
// so running it again writes nothing; a name changes with its bytes, so new bytes are a new file.
//   pnpm fonts:upload
// Written for production. Here it has only ever run against the local stand-in (tools/outside.ts),
// in pnpm verify:web; nothing in this repository reaches Cloudflare.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FONT_FILES, FONT_HEADERS, fontKey } from "../apps/edge/src/contract.ts";
import { readPublishConfig } from "../apps/web/publishing/config.ts";
import { outsideOf, type Outside } from "../apps/web/publishing/outside.ts";
import { FONTS_DIR } from "./typefaces.ts";

/** Puts each of FONT_FILES from `dir` into R2 through `outside`, never replacing one that is there; says which were written and which were there. */
export async function uploadFonts(outside: Pick<Outside, "put">, dir = FONTS_DIR): Promise<{ written: string[]; there: string[] }> {
  const written: string[] = [], there: string[] = [];
  for (const name of [...FONT_FILES].sort()) {
    const done = await outside.put(fontKey(name), new Uint8Array(readFileSync(join(dir, name))), FONT_HEADERS["Content-Type"]);
    (done === "written" ? written : there).push(name);
  }
  return { written, there };
}

if (import.meta.main) {
  const setup = readPublishConfig(process.env);
  if (!setup?.ok) {
    console.error(`fonts:upload: publishing is not set up in this environment${setup ? `: ${setup.problems.join("; ")}` : " (the SCENA_ variables of .env.example)"}`);
    process.exit(1);
  }
  const { written, there } = await uploadFonts(outsideOf(setup.config));
  console.log(`fonts:upload: ${written.length} written, ${there.length} there already (never replaced), of ${FONT_FILES.size}`);
  for (const name of written) console.log(`  written  ${fontKey(name)}`);
}
