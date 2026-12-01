// The theme's face, Inter (src/fonts.ts, THEME_FACE). Its files are held to their hashes, names,
// weights, subsets, licence and fallback face with the curated faces' (packages/renderer/test/
// typefaces.test.ts, over FACES), and what is in them by apps/web/test/typefaces.test.ts; here,
// what the table says of it. docs/adr/0012-self-hosted-typefaces.md
import { describe, expect, test } from "vitest";
import { DESK_SCENE } from "@scena/scenes";
import { TYPEFACES, typeface, validateScene } from "@scena/scene";
import { FIRST_FACES_HREF, THEME_FACE } from "../src/fonts.ts";

describe("the theme's face", () => {
  test("is no typeface a page may be set in: no Typeface card shows it, and a scene that names it is refused", () => {
    expect(TYPEFACES.map((f) => f.family)).not.toContain(THEME_FACE.family);
    expect(typeface(THEME_FACE.family)).toBeUndefined();
    const scene = structuredClone(DESK_SCENE);
    scene.theme.font = { family: THEME_FACE.family, weights: [...THEME_FACE.weights], fallback: "sans-serif" };
    expect(validateScene(scene).join(" ")).toMatch(/"Inter" is not one of the curated typefaces/);
  });

  test("comes in Latin, Latin Extended and Cyrillic, each file covering the weights the theme's text is set in", () => {
    expect(THEME_FACE.files.map((f) => f.subset)).toEqual(["latin", "latin-ext", "cyrillic"]);
    expect(THEME_FACE.weights).toEqual([400, 500, 600]);
    for (const f of THEME_FACE.files) expect(f.weight).toEqual([400, 600]);
  });

  test("the single-file build takes it from Google Fonts at the same weights, as it did", () => {
    expect(FIRST_FACES_HREF).toBe("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Shantell+Sans:wght@400;600;800&display=swap");
  });
});
