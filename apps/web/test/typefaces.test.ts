// The curated typefaces' files as the web app serves them at /fonts/<name> (typefaces.ts, the
// route app/fonts/[file]/route.ts), and the proxy leaving those requests alone. What a browser
// makes of them, in the studio's sandboxed Preview, is checked by tools/verify-web.ts.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { TYPEFACES, fontFile } from "@scena/scene";
import { FONT_HEADERS, fontResponse } from "../typefaces.ts";
import { config } from "../proxy.ts";

const FONTS = fileURLToPath(new URL("../../../fonts", import.meta.url));

describe("/fonts/<name>", () => {
  test("serves each of the table's files, its bytes as hashed, immutable for a year and to any origin", async () => {
    for (const face of TYPEFACES) for (const file of face.files) {
      const r = await fontResponse(fontFile(face, file), FONTS);
      expect(r.status).toBe(200);
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" });
      expect(createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex")).toBe(file.sha256);
    }
    expect(FONT_HEADERS["Cache-Control"]).toBe("public, max-age=31536000, immutable");
  });

  test("answers 404 for any name the table does not give, whatever is in the folder", async () => {
    const shantell = TYPEFACES[0]!, file = shantell.files[0]!;
    const asked = [
      fontFile(shantell, { ...file, sha256: "0".repeat(64) }), // the same face under another hash
      "shantell-sans-latin.woff2", "README.md", "shantell-sans-OFL.txt", "../package.json", "..%2Fpackage.json", "", join(FONTS, fontFile(shantell, file)),
    ];
    for (const name of asked) {
      const r = await fontResponse(name, FONTS);
      expect(r.status, name).toBe(404);
      expect(r.headers.get("cache-control"), name).toBeNull();
    }
  });
});

describe("the proxy", () => {
  // the matcher is a regular expression after its leading slash, as path-to-regexp reads one in parentheses
  const runs = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

  test("leaves the typefaces' files alone: they never get the policy, a session's renewal or a cookie", () => {
    for (const face of TYPEFACES) for (const file of face.files) expect(runs(`/fonts/${fontFile(face, file)}`)).toBe(false);
    // and still runs in front of every document, those whose path begins the same way included:
    // a path deeper than one name after /fonts/ is the app's 404 page, not the route's answer
    for (const path of ["/", "/studio", "/sign-in", "/fonts", "/fontsx/a", "/admin", "/fonts/a/b", "/fonts/a/b.woff2", `/fonts/x/${fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!)}`]) {
      expect(runs(path), path).toBe(true);
    }
  });
});
