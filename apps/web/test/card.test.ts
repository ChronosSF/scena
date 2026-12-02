// The link preview image as the publish function makes it (publishing/card.ts): the renderer's SVG
// fitted by the rasteriser's own measure with the repository's card files, held to a stored
// snapshot for Pia's page; the PNG resvg draws of it, its signature, size and bytes; how long it
// takes; and the fit, checked by what resvg draws: each text where the sheet puts it and inside
// its room, for the longest texts the validators allow in the widest letters of every face, a word
// longer than a line, no bio and the longest handle. And the pairs of letters resvg misplaces in a
// ligature, found by drawing every ligature of every card file. The rules themselves, with a measure
// of the test's own: packages/renderer/test/card.test.ts. docs/adr/0015-link-preview-image.md
import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { CARD_HEADERS } from "@scena/edge/contract";
import { CARD } from "@scena/renderer";
import { ZWNJ, renderOg, type CardSet } from "@scena/renderer/card";
import { DEFAULT_TYPEFACE, LIMITS, TYPEFACES, faceFont, type PageDocument, type SceneDocument, type Typeface } from "@scena/scene";
import { cardFace, cardFile, cardHas } from "@scena/scene/card";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { FONTS_DIR, readFont } from "../../../tools/typefaces.ts";
import { cardMeasure, drawCard } from "../publishing/card.ts";

const measure = cardMeasure(FONTS_DIR);
const pia: PageDocument = { ...structuredClone(PIA_PAGE), handle: "pia", badge: true };
const page = (profile: Partial<PageDocument["profile"]>, over: Partial<PageDocument> = {}): PageDocument => ({ ...pia, ...over, profile: { ...pia.profile, ...profile } });
const inFace = (face: Typeface): SceneDocument => { const s = structuredClone(DESK_SCENE); s.theme.font = faceFont(face); return s; };
const allFiles = TYPEFACES.flatMap((face) => cardFace(face).files.map((f) => `${FONTS_DIR}/${cardFile(face, f)}`));

/** What resvg draws of part of the card, as its box on the card, with every card file and no system font. */
function ink(fragment: string) {
  const box = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">${fragment}</svg>`, { font: { fontFiles: allFiles, loadSystemFonts: false, defaultFontFamily: DEFAULT_TYPEFACE.family } }).getBBox();
  return box ? { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height } : null;
}

/** The card's three texts, as SVG fragments, and each line with the face it is set in. */
function texts(svg: string) {
  const name = /<g transform="rotate[^]*?<\/g><\/g>/.exec(svg)?.[0] ?? "";
  const bio = /<g font-family="[^"]+" font-weight="\d+" font-size="[\d.]+" fill="[^"]+">.*?<\/g>/.exec(svg)?.[0] ?? "";
  const address = [...svg.matchAll(/<text x="[\d.]+" y="[\d.]+" font-family="[^"]+"[^>]*>[^<]*<\/text>/g)].map((m) => m[0]).join("");
  const lines = (fragment: string) => [...fragment.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
  const family = (fragment: string) => /font-family="([^"]+)"/.exec(fragment)?.[1];
  return { name, bio, address, nameLines: lines(name).length / 2, bioLines: lines(bio).length, families: { name: family(name), bio: family(bio), address: family(address) }, all: lines(name + bio + address) };
}

/** The widest letter, of a few known wide ones, in the widest face at its name's weight: the name a validator allows that is hardest to fit. */
const widest = (() => {
  let best = { letter: "W", face: DEFAULT_TYPEFACE, width: 0 };
  for (const face of TYPEFACES) for (const letter of "WMЖШЩЮŒÆ@%") {
    if (!cardHas(face, letter)) continue;
    const width = measure(letter, { face, weight: face.display, spacing: 0 });
    if (width > best.width) best = { letter, face, width };
  }
  return best;
})();

describe("the card for Pia's page", () => {
  test("snapshot: the SVG, as the rasteriser's own measure fits it", async () => {
    const svg = renderOg(DESK_SCENE, pia, measure);
    // sheet K's: the name on two lines at 104 px, the bio on three, as Chrome breaks them
    const t = texts(svg);
    expect([t.nameLines, t.bioLines, t.all.slice(4, 7)]).toEqual([2, 3, ["Illustrator in Turin. Picture", "books, plants, and one", "orange cat."]]);
    await expect(svg).toMatchFileSnapshot("./__snapshots__/card-pia.svg");
  });

  test("the PNG: its signature, 1200 x 630 in its header, the same bytes each time, and under the smallest limit a link preview documents (WhatsApp's 600 KB)", async () => {
    const png = Buffer.from(await drawCard(DESK_SCENE, pia, FONTS_DIR));
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect([png.toString("latin1", 12, 16), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(["IHDR", CARD.width, CARD.height]);
    expect(png.length).toBeLessThan(600_000);
    expect(Buffer.from(await drawCard(DESK_SCENE, pia, FONTS_DIR)).equals(png)).toBe(true);
    // what the page's tags say of it is what the Worker serves it as
    expect(CARD.type).toBe(CARD_HEADERS["Content-Type"]);
  });

  // The claim is what the card costs, not what a busy machine adds to it: each card is made whole
  // three times over (drawCard afresh, its measures included) and the quickest of the three is held
  // to the second, so a run slowed by other work running beside it (the rest of the suite, a CI
  // runner's neighbours) does not decide it, and a card that is slow every time still fails. The
  // time given to the test itself is the runner's, for the six makings, not the claim.
  test("made in under a second on this machine, start to end: every text measured, the SVG written, resvg's drawing and the PNG encoded; for Pia's page and for the hardest to fit, the best of three whole makings of each", async () => {
    const hardest = page({ displayName: widest.letter.repeat(LIMITS.displayName), bio: widest.letter.repeat(LIMITS.bio) }, { handle: "m".repeat(30) });
    for (const [what, scene, p] of [["Pia's", DESK_SCENE, pia], ["the hardest", inFace(widest.face), hardest]] as const) {
      const took: number[] = [];
      for (let run = 0; run < 3; run++) {
        const started = performance.now();
        await drawCard(scene, p, FONTS_DIR);
        took.push(performance.now() - started);
      }
      const best = Math.min(...took);
      process.stdout.write(`card.test.ts: ${what} card made in ${Math.round(best)} ms at best of ${took.map((t) => Math.round(t)).join(", ")}\n`);
      expect(best, what).toBeLessThan(1000);
    }
  }, 30_000);
});

describe("the text fits, by what resvg draws", () => {
  // each of these as each face sets it: the sheet's rooms are the column (540 px from 72), the bio's
  // 500, three lines; the scene's box starts at 673; the shadow is 5 px right, the tilt 2 degrees
  const cases: [string, Partial<PageDocument["profile"]>, Partial<PageDocument>][] = [
    ["the longest name in the widest letters", { displayName: widest.letter.repeat(LIMITS.displayName) }, {}],
    ["the longest name in words", { displayName: "Alessandra Montefiori di San Lorenzo" }, {}],
    ["the longest bio in the widest letters", { bio: widest.letter.repeat(LIMITS.bio) }, {}],
    ["the longest bio in words", { bio: "Illustrator in Turin. Picture books, plants, and one orange cat. Commissions open for spring; prints in the shop now." }, {}],
    ["a word longer than a line", { displayName: "Supercalifragilisticexpialidocious", bio: `Hello ${"x".repeat(70)} there` }, {}],
    ["no bio", { bio: "" }, {}],
    ["a handle of 30 characters, the widest", {}, { handle: "m".repeat(30) }],
    ["a Polish name and a Bulgarian bio", { displayName: "Zofia Łęcka-Szczęsna", bio: "Илюстрации за деца и книги. Рисувам с туш и акварел, най-вече котки и растения." }, {}],
  ];
  for (const face of TYPEFACES) for (const [what, profile, over] of cases) {
    test(`${face.family}: ${what}`, () => {
      const svg = renderOg(inFace(face), page(profile, over), measure);
      const t = texts(svg);
      const name = ink(t.name), bio = t.bio ? ink(t.bio) : null, address = ink(t.address)!;
      // the name: two lines at most, in the column but for its shadow and a letter's overhang, never into the scene, on the card
      expect(t.nameLines).toBeGreaterThan(0);
      expect(t.nameLines).toBeLessThanOrEqual(2);
      expect(name!.left).toBeGreaterThan(72 - 12);
      expect(name!.right).toBeLessThan(72 + 540 + 5 + 12);
      expect(name!.top).toBeGreaterThan(0);
      // the bio: three lines at most, in its 500 px, under the name and above the address
      if (profile.bio === "") expect(t.bio).toBe("");
      else {
        expect(t.bioLines).toBeGreaterThan(0);
        expect(t.bioLines).toBeLessThanOrEqual(3);
        expect(bio!.right).toBeLessThan(72 + 500 + 12);
        expect(bio!.top).toBeGreaterThan(name!.bottom - 12);
        expect(bio!.bottom).toBeLessThan(address.top);
      }
      // the address, whole, in the column, its foot 60 px from the card's
      expect(address.right).toBeLessThan(72 + 540 + 4);
      expect(address.bottom).toBeLessThan(630 - 60 + 12);
      expect(t.all.join("")).toContain(over.handle ?? "pia");
      // every letter drawn is one its text's face draws: never a box
      for (const [part, fragment] of [["name", t.name], ["bio", t.bio], ["address", t.address]] as const) {
        const family = t.families[part];
        if (!family) continue;
        const set = TYPEFACES.find((f) => f.family === family)!;
        const letters = [...texts(fragment).all.join("").replaceAll(ZWNJ, "").replace(/&[a-z#0-9]+;/g, "")];
        expect(letters.filter((c) => !cardHas(set, c)), `${part} in ${family}`).toEqual([]);
      }
    });
  }

  test("letters no face has are not drawn as boxes: a name wholly of them leaves the card without a name, and the rest of the card as it is", async () => {
    const svg = renderOg(DESK_SCENE, page({ displayName: "🌸🌸 王小明" }), measure);
    expect(texts(svg).name).toBe("");
    expect(texts(svg).bioLines).toBe(3);
    // and resvg draws it all the same
    expect((await drawCard(DESK_SCENE, page({ displayName: "🌸🌸 王小明" }), FONTS_DIR)).length).toBeGreaterThan(50_000);
  });

  test("a name of </text><script> is drawn as those letters: the SVG is well formed and resvg draws it", async () => {
    const svg = renderOg(DESK_SCENE, page({ displayName: "</text><script>", bio: `"Tom" & 'Jerry'` }), measure);
    expect(svg).not.toContain("<script");
    expect(ink(texts(svg).name)).not.toBeNull();
    expect((await drawCard(DESK_SCENE, page({ displayName: "</text><script>" }), FONTS_DIR)).length).toBeGreaterThan(50_000);
  });
});

describe("ligatures, as resvg sets them", () => {
  // Every ligature each card file makes by default of letters (tools/typefaces.ts, ligatures),
  // drawn by resvg: it is set at its own advance, or its first two letters are a pair the image
  // keeps apart (CardFace.apart), with which its letters are set at theirs. Runs longer than three
  // (Shantell Sans joins up to fifty hyphens) are runs of a pair that is checked. Then each pair kept
  // apart has to be one resvg misplaces still: when resvg mends it, this says so.
  const TOLERANCE = 0.02; // in ems: kerning against the space after the text; a misplaced ligature is off by a whole letter (0.25 em and more)
  const misplaced = new Map<string, Set<string>>();
  for (const face of TYPEFACES) for (const file of cardFace(face).files) {
    const set: CardSet = { face, weight: file.weight, spacing: 0 };
    test(`${face.family} ${file.weight}: each ligature is set right, or kept apart`, () => {
      const ligatures = readFont(readFileSync(`${FONTS_DIR}/${cardFile(face, file)}`)).ligatures().filter((l) => [...l.text].length <= 3);
      expect(ligatures.length).toBeGreaterThan(0);
      for (const l of ligatures) {
        const drawn = measure(l.text, set);
        if (Math.abs(drawn - l.advance / 1000) <= TOLERANCE) continue;
        const pair = [...l.text].slice(0, 2).join("");
        if ([...l.text].length === 2) misplaced.set(face.family, (misplaced.get(face.family) ?? new Set()).add(pair));
        expect(cardFace(face).apart ?? [], `${face.family} ${file.weight} sets ${JSON.stringify(l.text)} at ${drawn.toFixed(3)} em, not its ${l.advance / 1000}`).toContain(pair);
        const apart = [...l.text].join(ZWNJ), letters = [...l.text].reduce((w, c) => w + measure(c, set), 0);
        expect(Math.abs(measure(apart, set) - letters), `${face.family} ${file.weight} ${l.text} kept apart`).toBeLessThanOrEqual(TOLERANCE);
      }
    });
  }
  test("each pair kept apart is one resvg misplaces still", () => {
    for (const face of TYPEFACES) expect([...(misplaced.get(face.family) ?? [])].sort(), face.family).toEqual([...(cardFace(face).apart ?? [])].sort());
  });
});
