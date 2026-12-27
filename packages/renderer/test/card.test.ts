// The link preview image's SVG (src/card.ts, renderOg) and the tags a published page names it by
// (renderPage's `card`), with a measure of the test's own: every letter half an em, a W a whole
// one, a space a quarter, a zero-width non-joiner nothing. The same rules with the rasteriser's own
// measure and the real files, the snapshot and the PNG: apps/web/test/card.test.ts.
// docs/adr/0015-link-preview-image.md
import { describe, expect, test } from "vitest";
import { DESK_SCENE, PIA_PAGE, framesDemo } from "@scena/scenes";
import { TYPEFACES, faceFont, type PageDocument, type SceneDocument } from "@scena/scene";
import { ZWNJ, renderOg, type CardMeasure } from "../src/card.ts";
import { CARD, renderPage } from "../src/index.ts";

const widthOf = (c: string) => (c === ZWNJ ? 0 : c === "W" ? 1 : c === " " ? 0.25 : 0.5);
const asked: { text: string; family: string; weight: number; spacing: number }[] = [];
const measure: CardMeasure = (text, set) => {
  asked.push({ text, family: set.face.family, weight: set.weight, spacing: set.spacing });
  return [...text].reduce((w, c) => w + widthOf(c), 0);
};

const page = (profile: Partial<PageDocument["profile"]> = {}, over: Partial<PageDocument> = {}): PageDocument =>
  ({ ...structuredClone(PIA_PAGE), handle: "pia", ...over, profile: { ...PIA_PAGE.profile, ...profile } });
const inFace = (family: string): SceneDocument => { const s = structuredClone(DESK_SCENE); s.theme.font = faceFont(TYPEFACES.find((f) => f.family === family)!); return s; };

/** A text group of the card: its face, weight and size, its fill, and its lines with their places. */
interface Group { family: string; weight: number; size: number; fill: string; lines: { x: number; y: number; text: string }[] }
const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function parts(svg: string) {
  const lines = (inner: string) => [...inner.matchAll(/<text x="([\d.]+)" y="([\d.]+)">([^<]*)<\/text>/g)].map((m) => ({ x: +m[1]!, y: +m[2]!, text: unescape(m[3]!) }));
  const name = /<g transform="rotate\(-2 72 ([\d.]+)\)" font-family="([^"]+)" font-weight="(\d+)" font-size="([\d.]+)" letter-spacing="(-?[\d.]+)"><g fill="([^"]+)" transform="translate\(5 5\)">(.*?)<\/g><g fill="([^"]+)">(.*?)<\/g><\/g>/.exec(svg);
  const bio = /<g font-family="([^"]+)" font-weight="(\d+)" font-size="([\d.]+)" fill="([^"]+)">(.*?)<\/g>/.exec(svg);
  const address = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-family="([^"]+)" font-weight="(\d+)" font-size="([\d.]+)" fill="([^"]+)">([^<]*)<\/text>/g)]
    .map((m) => ({ x: +m[1]!, y: +m[2]!, family: m[3]!, weight: +m[4]!, size: +m[5]!, fill: m[6]!, text: unescape(m[7]!) }));
  return {
    name: name ? { family: name[2]!, weight: +name[3]!, size: +name[4]!, spacing: +name[5]!, centre: +name[1]!, shadow: name[6]!, fill: name[8]!, lines: lines(name[9]!), shadowLines: lines(name[7]!) } : null,
    bio: bio ? ({ family: bio[1]!, weight: +bio[2]!, size: +bio[3]!, fill: bio[4]!, lines: lines(bio[5]!) } satisfies Group) : null,
    address,
  };
}
const widthIn = (text: string) => [...text].reduce((w, c) => w + widthOf(c), 0);

describe("the card (renderOg)", () => {
  const pia = renderOg(DESK_SCENE, page(), measure);
  const light = DESK_SCENE.theme.palettes[0]!.light;

  test("one SVG of 1200 x 630 that stands alone: the page's light colours written out, no custom property, no media query, nothing of the page's stylesheet or script", () => {
    expect(pia.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 1200 630">`)).toBe(true);
    expect(pia).not.toMatch(/var\(|@media|@font-face|<script|--[a-z]/);
    expect(pia).toContain(`<rect width="1200" height="630" fill="${light.paper}"/>`);
    expect(pia).toContain(`.mat{fill:${light.mat}}`);
    expect(pia).toContain(`.ink{fill:none;stroke:${light.line};stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}`);
    expect(pia).toContain(`.fills{mix-blend-mode:multiply;opacity:1}`);
    // the parts a page shows only when something happens are hidden
    expect(pia).toContain(".ring,.hits,.w-sel,.w-dark,.bg-base{display:none}");
    const p = parts(pia);
    expect([p.name!.fill, p.name!.shadow, p.bio!.fill, p.address[0]!.fill, p.address[1]!.fill]).toEqual([light.line, light.accent1, light.muted, light.muted, light.line]);
    // the light colours whatever the page asks for: an image cannot follow the reader's dark mode
    expect(renderOg(DESK_SCENE, page({}, { theme: { palette: "riso-pink-yellow", mode: "dark" } }), measure)).toBe(pia);
    // another palette's own
    expect(renderOg(DESK_SCENE, page({}, { theme: { palette: "forest-tangerine", mode: "auto" } }), measure)).toContain(`fill="${DESK_SCENE.theme.palettes[1]!.light.paper}"`);
  });

  test("the scene as it is drawn, still: in its box at the right, no boil filter, each frame sequence at its first frame", () => {
    expect(pia).toContain(`<svg x="673" y="56" width="471" height="518" viewBox="0 0 400 440"`);
    expect(pia).not.toMatch(/<filter|feTurbulence|filter="url/);
    const f = framesDemo(), art = (id: string) => (f.scene.assets[id] as { src: string }).src;
    const still = renderOg(f.scene, { ...f.page, handle: "pia" }, measure);
    expect(still).toContain(art("mug-lines-1"));
    expect(still).not.toContain(art("mug-lines-2"));
    expect(still).not.toContain(art("mug-lines-3"));
    expect(still).not.toContain('class="frs');
  });

  test("the name as on the page, its tilt and its shadow: at the sheet's 104 px on one or two lines, from 76 px down and 72 px in, its letter-spacing the page's", () => {
    const n = parts(pia).name!;
    expect([n.family, n.weight, n.size, n.spacing]).toEqual(["Shantell Sans", 800, 104, -1.04]);
    expect(n.lines.map((l) => l.text)).toEqual(["Pia", "Morandi"]);
    expect(n.shadowLines).toEqual(n.lines);
    // its box: two lines of 104 from 76; its baselines where Chrome puts them in sheet K's composition (tools/card-checks.ts):
    // Shantell's ascent and descent at 104 px, 106 and 33, centred in 104, the leftover's half floored, -18
    expect(n.centre).toBe(76 + 104);
    expect(n.lines.map((l) => [l.x, l.y])).toEqual([[72, 164], [72, 268]]);
    expect(parts(renderOg(DESK_SCENE, page({ displayName: "Pia" }), measure)).name!.lines.map((l) => l.text)).toEqual(["Pia"]);
  });

  test("a name too long for two lines at that size is set smaller, the largest size at which it takes two, never cut: the longest a name may be, in its widest letters", () => {
    for (const name of ["Alessandra Montefiori della Rovere", "W".repeat(40), `${"W".repeat(19)} ${"W".repeat(20)}`, "Ann Bea Cid Dov Eli Fay Gus Hal Ivy Jo"]) {
      const n = parts(renderOg(DESK_SCENE, page({ displayName: name }), measure)).name!;
      expect(n.size, name).toBeLessThan(104);
      expect(n.lines.length, name).toBeLessThanOrEqual(2);
      for (const l of n.lines) expect(widthIn(l.text) * n.size, `${name}: ${l.text}`).toBeLessThanOrEqual(540);
      // every letter is there: nothing cut
      expect(n.lines.map((l) => l.text).join("").replaceAll(ZWNJ, "").replace(/ /g, ""), name).toBe(name.replace(/ /g, ""));
    }
    expect(parts(renderOg(DESK_SCENE, page({ displayName: "W".repeat(40) }), measure)).name!.size).toBe(Math.floor(540 / 20));
  });

  test("the name's lines are measured whole before they are taken: kerning across a space that makes a line wider than its words' widths sets the name smaller", () => {
    // as this measure has it, "b C" is kerned 4 ems apart; "Ab Cd" is 2.25 ems by its words and spaces, 6.25 whole
    const kerned: CardMeasure = (text, set) => measure(text, set) + (text.includes("b C") ? 4 : 0);
    const n = parts(renderOg(DESK_SCENE, page({ displayName: "Ab Cd" }), kerned)).name!;
    expect([n.size, n.lines.map((l) => l.text)]).toEqual([Math.floor(540 / 6.25), ["Ab Cd"]]);
  });

  test("a word longer than a line is broken inside it, where the line is full; a hyphened word breaks after its hyphen first", () => {
    // 500 px at 34 px is 14.7 ems: 29 letters at half an em; the third line's 29 give way to the ellipsis by one
    const bio = parts(renderOg(DESK_SCENE, page({ bio: `A ${"w".repeat(60)} word.` }), measure)).bio!;
    expect(bio.lines.map((l) => l.text)).toEqual(["A", "w".repeat(29), `${"w".repeat(28)}…`]);
    const short = parts(renderOg(DESK_SCENE, page({ bio: `${"w".repeat(40)} ok` }), measure)).bio!;
    expect(short.lines.map((l) => l.text)).toEqual(["w".repeat(29), `${"w".repeat(11)} ok`]);
    const name = parts(renderOg(DESK_SCENE, page({ displayName: "Zofia Łęcka-Szczęsna" }), measure)).name!;
    expect(name.lines.map((l) => l.text.replaceAll(ZWNJ, ""))).toEqual(["Zofia Łęcka-", "Szczęsna"]);
  });

  test("the bio 44 px under the name at 34 px, 1.35 a line, 500 px wide, in the muted colour: three lines at most, then an ellipsis with as many of the letters as leave it room", () => {
    const b = parts(pia).bio!;
    expect([b.family, b.weight, b.size]).toEqual(["Shantell Sans", 400, 34]);
    // with this measure's widths (the real ones break it as sheet K does: apps/web/test/card.test.ts)
    expect(b.lines.map((l) => l.text)).toEqual(["Illustrator in Turin. Picture", "books, plants, and one orange", "cat."]);
    // from 328, 45.9 a line; at 34 px, an ascent of 35 and a descent of 11 in 45.9, the leftover's half floored, -1 (Chrome: 362 and 407.89)
    expect(b.lines.map((l) => l.y)).toEqual([362, 407.9, 453.8]);
    const long = parts(renderOg(DESK_SCENE, page({ bio: "x".repeat(29) + " " + "y".repeat(29) + " " + "z".repeat(29) + " end" }), measure)).bio!;
    expect(long.lines.map((l) => l.text)).toEqual(["x".repeat(29), "y".repeat(29), `${"z".repeat(28)}…`]);
    for (const l of long.lines) expect(widthIn(l.text) * 34).toBeLessThanOrEqual(500);
    // a name of one line brings the bio up with it
    expect(parts(renderOg(DESK_SCENE, page({ displayName: "Pia" }), measure)).bio!.lines[0]!.y).toBe(362 - 104);
  });

  test("running text in a face other than Shantell Sans is set at the size that gives it Shantell's x-height, as a page's font-size-adjust sets it, its lines as far apart as before; the name is not", () => {
    // Caveat's x-height is 0.4 of its size, Shantell's 0.51: 34 px of bio is drawn at 43.35, 28 px of address at 35.7
    const caveat = parts(renderOg(inFace("Caveat"), page(), measure));
    expect([caveat.name!.size, caveat.bio!.size, caveat.address[0]!.size, caveat.address[1]!.size]).toEqual([104, 43.35, 35.7, 35.7]);
    expect(caveat.bio!.lines[1]!.y - caveat.bio!.lines[0]!.y).toBeCloseTo(45.9, 5);
    const shantell = parts(pia);
    expect([shantell.bio!.size, shantell.address[0]!.size]).toEqual([34, 28]);
  });

  test("a page with no bio has the name and the address alone; a name with nothing to draw leaves the bio at the top", () => {
    const none = parts(renderOg(DESK_SCENE, page({ bio: "" }), measure));
    expect([none.bio, none.name!.lines.length, none.address.length]).toEqual([null, 2, 2]);
    expect(parts(renderOg(DESK_SCENE, page({ bio: " \n\t " }), measure)).bio).toBeNull();
    const nameless = parts(renderOg(DESK_SCENE, page({ displayName: "🌸🌸 🌸", bio: "Ink and paper." }), measure));
    expect(nameless.name).toBeNull();
    expect(nameless.bio!.lines[0]!.y).toBe(76 + 34);
  });

  test("the address at the bottom, 72 px in and 60 px up, at 28 px: the host in the muted colour, the handle in the line colour at 600, whole; set smaller when it would run past the column", () => {
    const [host, handle] = parts(pia).address;
    expect([host!.text, host!.weight, host!.size, host!.x, handle!.text, handle!.weight, handle!.size]).toEqual(["scena.example/", 400, 28, 72, "pia", 600, 28]);
    expect(handle!.x).toBe(72 + widthIn("scena.example/") * 28);
    // its line box's foot is 60 px up, 1.5 a line: from 528, at 28 px an ascent of 29 and a descent of 9 in 42, 2 above (Chrome: 559)
    expect(host!.y).toBe(559);
    const long = parts(renderOg(DESK_SCENE, page({}, { handle: "w".repeat(30) }), measure)).address;
    expect(long[1]!.text).toBe("w".repeat(30));
    expect(long[0]!.size).toBeLessThan(28);
    expect((widthIn("scena.example/") + widthIn("w".repeat(30))) * long[0]!.size).toBeLessThanOrEqual(540);
  });

  test("text a person typed is escaped for XML: a name of </text><script> is text, and so is a bio with quotes and ampersands", () => {
    const svg = renderOg(DESK_SCENE, page({ displayName: "</text><script>", bio: `"Tom" & 'Jerry' <b>` }), measure);
    expect(svg).not.toMatch(/<script|<b>/);
    expect(svg).toContain("&lt;/text&gt;&lt;sc");
    const p = parts(svg);
    expect(p.name!.lines.map((l) => l.text).join("")).toBe("</text><script>");
    expect(p.bio!.lines.map((l) => l.text).join(" ")).toBe(`"Tom" & 'Jerry' <b>`);
  });

  test("letters a face lacks: the text is set whole in the first face whose files have them all; letters no face has are left out, never drawn as boxes", () => {
    // Patrick Hand has no Cyrillic: the Bulgarian bio is set in Shantell Sans, the name stays in Patrick Hand
    const p = parts(renderOg(inFace("Patrick Hand"), page({ displayName: "Zofia Łęcka", bio: "Илюстрации за деца." }), measure));
    expect([p.name!.family, p.bio!.family, p.address[0]!.family]).toEqual(["Patrick Hand", "Shantell Sans", "Patrick Hand"]);
    // Caveat has them: it stays
    expect(parts(renderOg(inFace("Caveat"), page({ bio: "Илюстрации за деца." }), measure)).bio!.family).toBe("Caveat");
    // Hebrew is Fredoka's alone among the six
    expect(parts(renderOg(DESK_SCENE, page({ bio: "שלום" }), measure)).bio!.family).toBe("Fredoka");
    // an emoji and Chinese are left out, and the spaces they leave close up
    expect(parts(renderOg(DESK_SCENE, page({ displayName: "Pia 🌸 Morandi 王" }), measure)).name!.lines.map((l) => l.text)).toEqual(["Pia", "Morandi"]);
    // "ę" is drawn as "e" and a combining ogonek by a face that has those and not it (Fredoka)
    expect(parts(renderOg(inFace("Fredoka"), page({ displayName: "Łęcka" }), measure)).name!.family).toBe("Fredoka");
  });

  test("pairs kept apart: in the name, which is letter-spaced, every pair its face joins, as a browser joins none there; elsewhere only the pairs the rasteriser misplaces", () => {
    // by a zero-width non-joiner, one character and that one: an empty string would keep nothing apart
    expect([...ZWNJ].map((c) => c.codePointAt(0))).toEqual([0x200c]);
    const shantell = parts(renderOg(DESK_SCENE, page({ displayName: "Sofia", bio: "Sofia flies." }), measure));
    expect(shantell.name!.lines[0]!.text).toBe(`Sof${ZWNJ}ia`);
    expect(shantell.bio!.lines[0]!.text).toBe("Sofia flies.");
    const fredoka = parts(renderOg(inFace("Fredoka"), page({ displayName: "Sofia", bio: "Sofia flies, ffi." }, { handle: "fiona-fl" }), measure));
    expect(fredoka.bio!.lines[0]!.text).toBe(`Sof${ZWNJ}ia f${ZWNJ}lies, ff${ZWNJ}i.`);
    expect(fredoka.address[1]!.text).toBe(`f${ZWNJ}iona-f${ZWNJ}l`);
    // and each text is measured as it is drawn, with its pairs apart
    expect(asked.some((a) => a.text === `Sof${ZWNJ}ia` && a.family === "Fredoka" && a.spacing === -0.01)).toBe(true);
  });
});

describe("the tags (renderPage's card)", () => {
  const image = "https://scena.example/pia/0b5c8e4e-6d2a-4d5c-9f4e-3a2b1c0d9e8f.png";

  test("only a page rendered for publishing with its image's address names it: every other render is without", () => {
    for (const opts of [{}, { fonts: "/fonts/" }, { demo: true }]) expect(renderPage(DESK_SCENE, page(), opts).html, JSON.stringify(opts)).not.toMatch(/og:image|og:url|og:type|twitter:/);
    const html = renderPage(DESK_SCENE, page(), { fonts: "/fonts/", card: image }).html;
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain(`<meta property="og:description" content="Illustrator in Turin. Picture books, plants, and one orange cat.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://scena.example/pia">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Pia Morandi, scena.example/pia. Illustrator in Turin. Picture books, plants, and one orange cat. With the page&#39;s drawing, Illustrator&#39;s desk.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image:alt" content="Pia Morandi, scena.example/pia. Illustrator in Turin. Picture books, plants, and one orange cat. With the page&#39;s drawing, Illustrator&#39;s desk.">
<link rel="icon" href="data:,">
<meta name="theme-color"`);
    // within the first few kilobytes, where a link preview's crawler reads (WhatsApp: the head within 300 KB)
    expect(html.indexOf("og:image")).toBeLessThan(2000);
  });

  test("what a person typed is escaped in them, and the alt text says what the image shows, within X's 420 characters", () => {
    const html = renderPage(DESK_SCENE, page({ displayName: `"><script>x</script>`, bio: "W".repeat(120) }, { handle: `a"b` }), { card: `https://scena.example/a"b/x.png` }).html;
    expect(html).not.toMatch(/<script>x/);
    expect(html).toContain(`<meta property="og:url" content="https://scena.example/a&quot;b">`);
    expect(html).toContain(`<meta property="og:image" content="https://scena.example/a&quot;b/x.png">`);
    const alt = /<meta property="og:image:alt" content="([^"]*)">/.exec(html)![1]!;
    expect(alt.startsWith("&quot;&gt;&lt;script&gt;x&lt;/script&gt;, scena.example/a&quot;b.")).toBe(true);
    const longest = renderPage(DESK_SCENE, page({ displayName: "W".repeat(40), bio: "W".repeat(120) }, { handle: "a".repeat(30) }), { card: image }).html;
    expect(unescape(/<meta name="twitter:image:alt" content="([^"]*)">/.exec(longest)![1]!).length).toBeLessThanOrEqual(420);
  });

  test("a published page always has a description: its own, else its bio, else the founder's sentence, to the letter; the sentence only for a publish, and only when both are empty; the image shows no bio for it", () => {
    const tags = (html: string) => [/<meta name="description" content="([^"]*)">/.exec(html)?.[1] ?? null, /<meta property="og:description" content="([^"]*)">/.exec(html)?.[1] ?? null];
    const bare = page({ bio: "" }, { seo: {} });
    expect(tags(renderPage(DESK_SCENE, bare, { fonts: "/fonts/", card: image }).html)).toEqual(["An illustrated page of links.", "An illustrated page of links."]);
    expect(tags(renderPage(DESK_SCENE, page(), { card: image }).html)).toEqual(["Illustrator in Turin. Picture books, plants, and one orange cat.", "Illustrator in Turin. Picture books, plants, and one orange cat."]);
    expect(tags(renderPage(DESK_SCENE, { ...bare, seo: { description: "Prints & picture books." } }, { card: image }).html)).toEqual(["Prints &amp; picture books.", "Prints &amp; picture books."]);
    // every other render of a page with neither has no description, as before
    for (const opts of [{}, { fonts: "/fonts/" }, { demo: true }]) expect(tags(renderPage(DESK_SCENE, bare, opts).html), JSON.stringify(opts)).toEqual([null, null]);
    // and its image shows no bio
    expect(parts(renderOg(DESK_SCENE, bare, measure)).bio).toBeNull();
  });
});
