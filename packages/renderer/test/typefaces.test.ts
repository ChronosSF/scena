// The faces' files (fonts/), the table that names them (TYPEFACES, and the theme's face, Inter,
// with them in FACES), and a page rendered with its typefaces served by us.
// docs/adr/0012-self-hosted-typefaces.md
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import * as scene from "@scena/scene";
import { DEFAULT_TYPEFACE, SUBSETS, TYPEFACES, faceFont, faceSlug, fontFile, hasSubset, type FaceFile, type PageDocument, type SceneDocument, type Subset, type Typeface } from "@scena/scene";
import { cardFace, cardFile, cardHas } from "@scena/scene/card";
import { FACES } from "@scena/studio/fonts";
import * as renderer from "../src/index.ts";
import { fontFaces, renderPage, renderParts } from "../src/index.ts";
import { FONTS_DIR, readFont, weightsOf } from "../../../tools/typefaces.ts";

const bytes = (name: string) => readFileSync(join(FONTS_DIR, name));
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const files = FACES.flatMap((face) => face.files.map((file) => ({ face, file, name: fontFile(face, file) })));
/** The link preview image's files (ADR 0015): the curated faces', never Inter's. */
const cards = TYPEFACES.flatMap((face) => cardFace(face).files.map((file) => ({ face, file, name: cardFile(face, file) })));
const range = (w: FaceFile["weight"]): readonly [number, number] => (typeof w === "number" ? [w, w] : w);
/** The desk in a curated face, as the studio sets one (board.ts, setTypeface). */
const inFace = (face: Typeface): SceneDocument => {
  const s = structuredClone(DESK_SCENE);
  s.theme.font = faceFont(face);
  return s;
};
const byFamily = (family: string) => TYPEFACES.find((f) => f.family === family)!;
/** Pia's page with a Polish name and, if asked, a Bulgarian bio. */
const lettered = (bio = false): PageDocument => {
  const p = structuredClone(PIA_PAGE);
  p.profile.displayName = "Zofia Łęcka-Szczęsna";
  if (bio) p.profile.bio = "Илюстрации за деца и книги.";
  return p;
};
/** The files a page preloads, by name. */
const preloads = (html: string) => [...html.matchAll(/<link rel="preload" href="\/fonts\/([^"]+)"/g)].map((m) => m[1]!);

describe("the files, and the table that names them", () => {
  test("each file the table names is in fonts/ with the bytes it hashes, and its name changes with them", () => {
    // the six faces' sixteen, and Inter's three
    expect(files).toHaveLength(19);
    for (const { file, name } of files) {
      const hash = sha256(bytes(name));
      expect(hash, name).toBe(file.sha256);
      // served as immutable for a year: another file under this name would never be fetched
      expect(name, name).toMatch(new RegExp(`-${hash.slice(0, 8)}\\.woff2$`));
    }
    expect(new Set(files.map((f) => f.name)).size).toBe(files.length);
  });

  test("fonts/README.md records every file in the folder as it is, by its size and its SHA-256", () => {
    const record = readFileSync(join(FONTS_DIR, "README.md"), "utf8");
    const rows = [...record.matchAll(/^\| `([^`]+)`[^|]*\|(?:[^|]*\|)? ([\d,]+) \| `([0-9a-f]{64})` \|/gm)].map((m) => ({ name: m[1]!, size: Number(m[2]!.replace(/,/g, "")), hash: m[3]! }));
    const there = readdirSync(FONTS_DIR).filter((f) => f !== "README.md").sort();
    expect(rows.map((r) => r.name).sort()).toEqual(there);
    // as downloaded, byte for byte: the files are binary (.gitattributes), and the licences have LF line endings already
    for (const r of rows) expect({ name: r.name, size: bytes(r.name).length, hash: sha256(bytes(r.name)) }).toEqual({ name: r.name, size: r.size, hash: r.hash });
  });

  test("fonts/ holds those files and no other, and each family's licence", () => {
    const there = readdirSync(FONTS_DIR);
    expect(there.filter((f) => f.endsWith(".woff2")).sort()).toEqual(files.map((f) => f.name).sort());
    expect(there.filter((f) => f.endsWith(".ttf")).sort()).toEqual(cards.map((f) => f.name).sort());
    expect(there.filter((f) => !/\.(woff2|ttf)$/.test(f) && !f.endsWith("-OFL.txt")).sort()).toEqual(["README.md"]);
    for (const face of FACES) {
      const licence = readFileSync(join(FONTS_DIR, `${faceSlug(face)}-OFL.txt`), "latin1");
      expect(licence, face.family).toContain("SIL OPEN FONT LICENSE Version 1.1");
      expect(licence.split("\n")[0], face.family).toMatch(/^Copyright/);
    }
  });

  test("every weight a page or the interface uses is in a file that has it, so the browser fakes none", () => {
    for (const face of FACES) {
      // each file covers at least the weights the table says it does (a variable file its range, a static one its weight)
      for (const f of face.files) {
        const [low, high] = weightsOf(readFont(bytes(fontFile(face, f))));
        expect(low, fontFile(face, f)).toBeLessThanOrEqual(range(f.weight)[0]);
        expect(high, fontFile(face, f)).toBeGreaterThanOrEqual(range(f.weight)[1]);
      }
      // and the table's files cover each weight the text is set in: running text, the face's
      // weights (Inter's: 400, 500 and 600), and a page's emphasis and name
      const typeface = TYPEFACES.find((t) => t === face);
      for (const w of new Set([400, ...face.weights, ...(typeface ? [typeface.strong, typeface.display] : [])])) {
        expect(face.files.some((f) => f.subset === "latin" && range(f.weight)[0] <= w && w <= range(f.weight)[1]), `${face.family} at ${w}`).toBe(true);
      }
      // and each other subset comes in the Latin file's weights
      for (const f of face.files) expect(face.files.some((l) => l.subset === "latin" && String(l.weight) === String(f.weight)), fontFile(face, f)).toBe(true);
    }
  });

  test("each file is its family's subset, its name says which, and it has that subset's letters and no other's", () => {
    // Fredoka's own letters are Latin core: of Latin Extended it has Ł ł Š š Ž ž Ÿ alone
    const letters: Record<Subset, string> = { latin: "AZaz09éüßçñ€", "latin-ext": "ŁłŠšŽž", cyrillic: "июящѝБ" };
    const wider = "ąęćńśźżčřěğşő";
    for (const { face, file, name } of files) {
      const font = readFont(bytes(name));
      // a variable file is named by its default instance ("Shantell Sans Light")
      expect(font.family === face.family || font.family.startsWith(`${face.family} `), `${name}: ${font.family}`).toBe(true);
      expect(name, name).toMatch(new RegExp(`^${faceSlug(face)}-${file.subset}-\\d`));
      for (const [subset, sample] of Object.entries(letters) as [Subset, string][]) {
        // the samples are the subsets' own letters, by Google's ranges
        expect([...sample].every((c) => hasSubset(c, subset)), subset).toBe(true);
        for (const c of subset === file.subset ? sample : sample.replace(/[A-Za-z0-9]/g, "")) expect(font.has(c), `${name} has ${c}`).toBe(subset === file.subset);
      }
      if (file.subset === "latin-ext" && face.family !== "Fredoka") for (const c of wider) expect(font.has(c), `${name} has ${c}`).toBe(true);
    }
  });

  test("every face has a Latin Extended file, and Shantell Sans and Caveat a Cyrillic one: Google has no other", () => {
    expect(TYPEFACES.map((f) => [f.family, [...new Set(f.files.map((x) => x.subset))].join(" ")])).toEqual([
      ["Shantell Sans", "latin latin-ext cyrillic"], ["Caveat", "latin latin-ext cyrillic"], ["Patrick Hand", "latin latin-ext"],
      ["Kalam", "latin latin-ext"], ["Fredoka", "latin latin-ext"], ["Instrument Serif", "latin latin-ext"],
    ]);
  });

  test("the link preview image's files: one for each weight of each face, with the bytes it hashes, its name changing with them", () => {
    // Shantell Sans, Caveat and Fredoka three weights each, Kalam two, Patrick Hand and Instrument Serif one
    expect(cards).toHaveLength(13);
    for (const face of TYPEFACES) expect(cardFace(face).files.map((f) => f.weight), face.family).toEqual([...face.weights]);
    for (const { file, name } of cards) {
      const hash = sha256(bytes(name));
      expect(hash, name).toBe(file.sha256);
      expect(name, name).toMatch(new RegExp(`-${file.weight}-${hash.slice(0, 8)}\\.ttf$`));
    }
  });

  test("each of them is what the rasteriser can read and the table says it is: TrueType outlines, a static face of its family at its weight, with the letters, x-height and joined pairs the table gives it", () => {
    for (const face of TYPEFACES) {
      const card = cardFace(face);
      const read = card.files.map((f) => ({ f, font: readFont(bytes(cardFile(face, f))), raw: bytes(cardFile(face, f)) }));
      for (const { f, font, raw } of read) {
        const name = cardFile(face, f);
        // a TrueType file (not woff2, not CFF), its outlines in glyf, no variation axes
        expect([raw.readUInt32BE(0), raw.includes(Buffer.from("glyf")), font.axes.length], name).toEqual([0x00010000, true, 0]);
        expect([font.family, font.weightClass], name).toEqual([face.family, f.weight]);
        // the same letters at every weight, and the table's
        expect(font.letters(), name).toBe(card.letters);
        // the pairs it joins by default unless stopped, which a letter-spaced name keeps apart
        const pairs = new Set(font.ligatures().filter((l) => l.optional).flatMap((l) => [...l.text].slice(1).map((c, i) => [...l.text][i]! + c)));
        expect([...pairs].sort(), name).toEqual([...card.joins].sort());
      }
      // the pairs the rasteriser misplaces are some of those (apps/web/test/card.test.ts finds them)
      for (const pair of card.apart ?? []) expect(card.joins, `${face.family} ${pair}`).toContain(pair);
      // running text is set to Shantell's x-height as a page's is: the regular file's, but in the default face, which is not adjusted
      const regular = read.find((r) => r.f.weight === 400)!.font;
      expect(card.xHeight, face.family).toBe(face === DEFAULT_TYPEFACE ? undefined : regular.xHeight / regular.unitsPerEm);
      // the ascent and descent the card lays a line out with are the files' own (its fallback face's, made from the woff2 files)
      for (const { font } of read) {
        expect(Math.abs((face.fallbackFace.ascent * face.fallbackFace.size) / 1e4 - font.ascent / font.unitsPerEm), face.family).toBeLessThan(0.001);
        expect(Math.abs((face.fallbackFace.descent * face.fallbackFace.size) / 1e4 + font.descent / font.unitsPerEm), face.family).toBeLessThan(0.001);
      }
    }
  });

  test("a face's card letters are drawn by its files: a letter they have, or one made of letters they have (ę of e and an ogonek), and nothing else", () => {
    const fredoka = byFamily("Fredoka"), shantell = DEFAULT_TYPEFACE, patrick = byFamily("Patrick Hand");
    expect(["a", "Ł", "ę", "é", "ש"].map((c) => cardHas(fredoka, c))).toEqual([true, true, true, true, true]);
    expect(["ą".normalize("NFD").length, cardHas(fredoka, "Ж"), cardHas(fredoka, "🌸"), cardHas(fredoka, "王")]).toEqual([2, false, false, false]);
    expect(["Ж", "ễ", "€"].map((c) => cardHas(shantell, c))).toEqual([true, true, true]);
    expect(cardHas(patrick, "Ж")).toBe(false);
  });

  test("the card's data is a module of its own (@scena/scene/card): the typefaces that the studio, the pages and the edge Worker load carry none of it", () => {
    expect(TYPEFACES.filter((face) => "card" in face).map((face) => face.family)).toEqual([]);
    expect(Object.keys(scene).filter((name) => /card/i.test(name))).toEqual([]);
    // nor does the renderer's index, which both load: the image is @scena/renderer/card's
    expect(["renderOg", "ZWNJ"].filter((name) => name in renderer)).toEqual([]);
  });

  test("each fallback face stands on a system face that Windows, macOS and iOS all ship", () => {
    // a face on one system only (Segoe Print is Windows's) leaves the others' visitors without one
    const SHIPPED_EVERYWHERE = ["Arial", "Georgia", "Times New Roman", "Trebuchet MS", "Verdana"];
    for (const face of FACES) {
      expect(SHIPPED_EVERYWHERE, face.family).toContain(face.fallbackFace.local);
      expect(face.fallbackFace.size, face.family).toBeGreaterThan(50);
      expect(face.fallbackFace.size, face.family).toBeLessThan(150);
    }
  });
});

describe("a page told where its typefaces are served from", () => {
  const html = renderPage(DESK_SCENE, PIA_PAGE, { fonts: "/fonts/" }).html;
  const shantell = TYPEFACES[0]!;
  const file = fontFile(shantell, shantell.files[0]!);

  test("names no other origin: no stylesheet and no preconnect, and a policy that takes fonts from its own origin alone", () => {
    expect(html).not.toMatch(/googleapis|gstatic|preconnect|rel="stylesheet"/);
    // nothing the page loads is on another host (its links to Pia's sites are links, not loads)
    expect([...html.matchAll(/<link [^>]*>/g)].map((m) => m[0]).filter((l) => /href="https?:/.test(l))).toEqual([]);
    expect(html).not.toMatch(/url\("?https?:/);
    const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)![1]!;
    expect(policy.split("; ").filter((d) => /^(style|font)-src /.test(d))).toEqual(["style-src 'unsafe-inline'", "font-src 'self'"]);
  });

  test("preloads the file its first paint sets the text in, and writes each file's face with swap and its subset's range, and its fallback face", () => {
    expect(html).toContain(`<link rel="preload" href="/fonts/${file}" as="font" type="font/woff2" crossorigin>`);
    for (const f of shantell.files) {
      expect(html).toContain(`@font-face{font-family:"Shantell Sans";src:url("/fonts/${fontFile(shantell, f)}") format("woff2");font-weight:400 800;font-display:swap;unicode-range:${SUBSETS[f.subset]}}`);
    }
    const fb = shantell.fallbackFace;
    expect(html).toContain(`@font-face{font-family:"Shantell Sans Fallback";src:local("${fb.local}");size-adjust:${fb.size}%;ascent-override:${fb.ascent}%;descent-override:${fb.descent}%;line-gap-override:${fb.lineGap}%;unicode-range:${SUBSETS.latin}, ${SUBSETS["latin-ext"]}, ${SUBSETS.cyrillic}}`);
    // the stack names the fallback face right after the real one, and the system faces after it
    expect(html).toContain(`--font:"Shantell Sans", "Shantell Sans Fallback", "Chalkboard SE",`);
    // the page's own face only: a rule per file, and the fallback face's, every one with a range
    expect(html.match(/@font-face/g)).toHaveLength(shantell.files.length + 1);
    expect(html.match(/unicode-range:/g)).toHaveLength(shantell.files.length + 1);
  });

  test("the fallback face holds the place of the face's own letters alone: other letters go on down the stack", () => {
    // its range is that of the face's files, each subset once (Kalam has two files of each)
    const fallbackRange = (face: Typeface) => /"[^"]+ Fallback";[^}]*unicode-range:([^}]*)}/.exec(fontFaces(face, "/fonts/"))![1]!;
    for (const face of TYPEFACES) expect(fallbackRange(face), face.family).toBe([...new Set(face.files.map((f) => f.subset))].map((s) => SUBSETS[s]).join(", "));
    expect(fallbackRange(byFamily("Kalam"))).toBe(`${SUBSETS.latin}, ${SUBSETS["latin-ext"]}`);
    // so a Greek or Vietnamese letter, which no face has a file for, and a Cyrillic one in a face
    // without Cyrillic, are drawn by the stack after it, as they were before there was a fallback face
    const covers = (range: string, c: string) => range.split(", ").some((r) => {
      const [from, to = from] = r.slice(2).split("-").map((h) => parseInt(h, 16));
      return c.codePointAt(0)! >= from! && c.codePointAt(0)! <= to!;
    });
    for (const c of "Ελένη ễ") if (c !== " ") expect(covers(fallbackRange(DEFAULT_TYPEFACE), c), c).toBe(false);
    expect(covers(fallbackRange(byFamily("Patrick Hand")), "И")).toBe(false);
    expect(covers(fallbackRange(DEFAULT_TYPEFACE), "И")).toBe(true);
    expect(covers(fallbackRange(DEFAULT_TYPEFACE), "a")).toBe(true);
  });

  test("a page whose text is Latin preloads its Latin files alone: Kalam's regular for the text, its bold for the name", () => {
    const kalam = byFamily("Kalam");
    const page = renderPage(inFace(kalam), PIA_PAGE, { fonts: "/fonts/" }).html;
    expect(preloads(page)).toEqual(kalam.files.filter((f) => f.subset === "latin").map((f) => fontFile(kalam, f)));
    expect(page).toContain(`src:url("/fonts/${fontFile(kalam, kalam.files[1]!)}") format("woff2");font-weight:700;`);
    expect(page).not.toContain("Shantell");
    expect(preloads(html)).toEqual([file]);
  });

  test("a page whose own text has another subset's letters preloads that subset's file too, where the face has one", () => {
    const names = (face: Typeface, subsets: Subset[]) => face.files.filter((f) => subsets.includes(f.subset)).map((f) => fontFile(face, f));
    // a Polish name: Latin and Latin Extended; with a Bulgarian bio, Cyrillic as well
    expect(preloads(renderPage(DESK_SCENE, lettered(), { fonts: "/fonts/" }).html)).toEqual(names(shantell, ["latin", "latin-ext"]));
    expect(preloads(renderPage(DESK_SCENE, lettered(true), { fonts: "/fonts/" }).html)).toEqual(names(shantell, ["latin", "latin-ext", "cyrillic"]));
    // Patrick Hand has no Cyrillic: the bio's letters fall back, and nothing more is preloaded
    const patrick = byFamily("Patrick Hand");
    expect(preloads(renderPage(inFace(patrick), lettered(true), { fonts: "/fonts/" }).html)).toEqual(names(patrick, ["latin", "latin-ext"]));
    // Kalam's two weights, in each subset the page has letters of
    const kalam = byFamily("Kalam");
    expect(preloads(renderPage(inFace(kalam), lettered(), { fonts: "/fonts/" }).html)).toEqual(names(kalam, ["latin", "latin-ext"]));
  });

  test("an address on another origin is the one the policy names for fonts", () => {
    const framed = renderPage(DESK_SCENE, PIA_PAGE, { fonts: "http://localhost:3190/fonts/" }).html;
    expect(framed).toContain("font-src http://localhost:3190;");
    expect(framed).toContain(`<link rel="preload" href="http://localhost:3190/fonts/${file}"`);
    expect(framed).toContain(`src:url("http://localhost:3190/fonts/${file}")`);
  });

  test("an address that is not a plain path or http(s) address is refused, since it is written into CSS, an attribute and the policy", () => {
    for (const bad of ["", "fonts/", "/fonts", "//evil.example/fonts/", "javascript:alert(1)/", "/fo nts/", '/fonts/"/', "/fonts/)/", "https://a.example/fonts/; script-src *", "https://a.example;/"]) {
      expect(() => renderPage(DESK_SCENE, PIA_PAGE, { fonts: bad }), bad).toThrow(/cannot be served from/);
    }
    for (const good of ["/", "/fonts/", "https://app.scena.example/fonts/", "http://127.0.0.1:3190/fonts/", "http://[::1]:3190/fonts/"]) {
      expect(() => renderPage(DESK_SCENE, PIA_PAGE, { fonts: good }), good).not.toThrow();
    }
  });

  test("the studio's parts carry the page's face too, and a page with no word of fonts is as it was", () => {
    expect(renderParts(DESK_SCENE, PIA_PAGE, { fonts: "/fonts/", scope: ".stage" }).css).toContain('@font-face{font-family:"Shantell Sans"');
    const plain = renderPage(DESK_SCENE, PIA_PAGE).html;
    expect(plain).toContain('<link href="https://fonts.googleapis.com/css2?family=Shantell+Sans:wght@400;600;800&amp;display=swap" rel="stylesheet">');
    expect(plain).not.toMatch(/@font-face|Fallback|rel="preload"/);
    expect(renderParts(DESK_SCENE, PIA_PAGE).css).not.toContain("@font-face");
  });
});
