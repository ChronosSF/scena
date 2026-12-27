// The faces' files as the web app serves them at /fonts/<name> (typefaces.ts, the route
// app/fonts/[file]/route.ts): the curated typefaces' and the theme's, Inter; and the proxy leaving
// those requests alone. What a browser makes of them, in the studio's sandboxed Preview and on the
// app's own pages, is checked by tools/verify-web.ts.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { TYPEFACES, fontFile } from "@scena/scene";
import { cardFace, cardFile } from "@scena/scene/card";
import { FACES, THEME_FACE } from "@scena/studio/fonts";
import { FONT_HEADERS } from "@scena/edge/contract";
import { fontResponse } from "../typefaces.ts";
import { config } from "../proxy.ts";

const FONTS = fileURLToPath(new URL("../../../fonts", import.meta.url));

describe("/fonts/<name>", () => {
  test("serves each of the table's files, Inter's included, its bytes as hashed, immutable for a year and to any origin", async () => {
    expect(FACES).toContain(THEME_FACE);
    for (const face of FACES) for (const file of face.files) {
      const r = await fontResponse(fontFile(face, file), FONTS);
      expect(r.status).toBe(200);
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" });
      expect(createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex")).toBe(file.sha256);
    }
    expect(FONT_HEADERS["Cache-Control"]).toBe("public, max-age=31536000, immutable");
  });

  test("answers 404 for any name the table does not give, whatever is in the folder: the link preview image's files are the publish function's alone", async () => {
    const shantell = TYPEFACES[0]!, file = shantell.files[0]!;
    const cards = TYPEFACES.flatMap((face) => cardFace(face).files.map((f) => cardFile(face, f)));
    expect(cards).toHaveLength(13);
    const asked = [
      fontFile(shantell, { ...file, sha256: "0".repeat(64) }), // the same face under another hash
      fontFile(THEME_FACE, { ...THEME_FACE.files[0]!, sha256: "0".repeat(64) }),
      "shantell-sans-latin.woff2", "README.md", "shantell-sans-OFL.txt", "inter-OFL.txt", "../package.json", "..%2Fpackage.json", "", join(FONTS, fontFile(shantell, file)),
      ...cards,
    ];
    for (const name of asked) {
      const r = await fontResponse(name, FONTS);
      expect(r.status, name).toBe(404);
      expect(r.headers.get("cache-control"), name).toBeNull();
    }
  });
});

describe("the theme's face on the app's pages", () => {
  test("the theme's stack names Inter's fallback face right after Inter, so the text is set in it until Inter arrives", () => {
    const theme = readFileSync(fileURLToPath(new URL("../../../packages/studio/src/theme.css", import.meta.url)), "utf8");
    expect(/--ui-font:\s*([^;]+);/.exec(theme)?.[1]).toMatch(new RegExp(`^"${THEME_FACE.family}", "${THEME_FACE.family} Fallback", `));
  });
});

describe("the proxy", () => {
  // the matcher is a regular expression after its leading slash, as path-to-regexp reads one in parentheses
  const runs = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

  test("leaves the faces' files alone, Inter's included: they never get the policy, a session's renewal or a cookie", () => {
    for (const face of FACES) for (const file of face.files) expect(runs(`/fonts/${fontFile(face, file)}`)).toBe(false);
    // and still runs in front of every document, those whose path begins the same way included:
    // a path deeper than one name after /fonts/ is the app's 404 page, not the route's answer
    for (const path of ["/", "/studio", "/sign-in", "/fonts", "/fontsx/a", "/admin", "/fonts/a/b", "/fonts/a/b.woff2", `/fonts/x/${fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!)}`,
      `/fonts/inter/${fontFile(THEME_FACE, THEME_FACE.files[0]!)}`]) {
      expect(runs(path), path).toBe(true);
    }
  });

  test("leaves the icon alone at both its addresses, and the build's files and Next.js's own address for images", () => {
    for (const path of ["/icon.svg", "/favicon.ico", "/_next/static/x.js", "/_next/static/chunks/a.b.js", "/_next/image"]) expect(runs(path), path).toBe(false);
  });

  test("runs in front of an address that only begins as one of those does: it is the app's 404 page, a document, which has to carry the policy", () => {
    for (const path of ["/icon.svgx", "/icon.svg/foo", "/icon", "/favicon.icon", "/favicon.ico/x", "/_next/static", "/_next/staticx", "/_next/static.html", "/_next/image/x", "/_next/imagex", "/_next", "/_next/x"]) {
      expect(runs(path), path).toBe(true);
    }
  });
});
