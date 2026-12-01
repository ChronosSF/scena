// The faces' files (fonts/, docs/adr/0012-self-hosted-typefaces.md): reads a woff2 file or a
// system face (TrueType or OpenType) far enough to know what it covers and how big its letters
// are, and prints, for each face of FACES, the numbers of its fallback face.
//   pnpm typefaces          the table's numbers, and whether TYPEFACES and THEME_FACE have them
// A fallback face is a system face from the family's own fallback stack, scaled and given the
// real face's ascent, descent and line gap (@font-face size-adjust and the -override
// descriptors), so that text set in it while the real face loads keeps its lines and its box.
// The system faces are read from C:\Windows\Fonts, where the numbers were made; elsewhere the
// script says it cannot make them.
//
// woff2 (https://www.w3.org/TR/WOFF2/) is a table directory and one Brotli stream; Node's zlib
// has Brotli. Only small tables are read (head, hhea, OS/2, cmap, hmtx, name, and fvar, avar and
// HVAR for a variable face's widths at a weight), and glyf, which woff2 transforms, is never
// needed: hmtx keeps its advance widths when transformed.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { fontFile, type Face } from "@scena/scene";
import { FACES } from "@scena/studio/fonts";

/** Where the files are: one folder, beside their licences and the record of where each came from. */
export const FONTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fonts");

/** The woff2 table directory's known tags, by their index (WOFF2, 5.1). */
const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp",
  "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix",
  "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf",
  "Silf", "Glat", "Gloc", "Feat", "Sill"];

const tagAt = (b: Buffer, at: number) => b.toString("latin1", at, at + 4);

/** The tables of a woff2 file, as the decompressed stream has them (a transformed table stays transformed). */
function woff2Tables(file: Buffer): Map<string, { data: Buffer; transformed: boolean }> {
  const numTables = file.readUInt16BE(12), compressed = file.readUInt32BE(20);
  let at = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = file[at++]!;
      v = v * 128 + (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new Error("woff2: a number in the table directory runs on");
  };
  const entries: { tag: string; length: number; transformed: boolean }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = file[at++]!;
    const tag = (flags & 0x3f) === 63 ? (at += 4, tagAt(file, at - 4)) : KNOWN[flags & 0x3f]!;
    const original = base128();
    const version = flags >> 6;
    // glyf and loca are transformed unless their version is 3; any other table only when it is not 0
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    entries.push({ tag, length: transformed ? base128() : original, transformed });
  }
  if (file.readUInt32BE(4) === 0x74746366) throw new Error("woff2: a font collection, which none of ours is");
  const stream = brotliDecompressSync(file.subarray(at, at + compressed));
  const tables = new Map<string, { data: Buffer; transformed: boolean }>();
  let from = 0;
  for (const e of entries) {
    tables.set(e.tag, { data: stream.subarray(from, from + e.length), transformed: e.transformed });
    from += e.length;
  }
  if (from !== stream.length) throw new Error(`woff2: the tables add up to ${from} bytes and the stream holds ${stream.length}`);
  return tables;
}

/** The tables of a TrueType or OpenType file. */
function sfntTables(file: Buffer): Map<string, { data: Buffer; transformed: boolean }> {
  const tables = new Map<string, { data: Buffer; transformed: boolean }>();
  for (let i = 0, n = file.readUInt16BE(4); i < n; i++) {
    const rec = 12 + i * 16;
    tables.set(tagAt(file, rec), { data: file.subarray(file.readUInt32BE(rec + 8), file.readUInt32BE(rec + 8) + file.readUInt32BE(rec + 12)), transformed: false });
  }
  return tables;
}

/** A character's glyph, from the cmap's Unicode subtable (format 12 or 4). */
function glyphMap(cmap: Buffer): (code: number) => number {
  const records = Array.from({ length: cmap.readUInt16BE(2) }, (_, i) => ({ platform: cmap.readUInt16BE(4 + i * 8), encoding: cmap.readUInt16BE(6 + i * 8), offset: cmap.readUInt32BE(8 + i * 8) }));
  const pick = records.find((r) => r.platform === 3 && r.encoding === 10) || records.find((r) => r.platform === 3 && r.encoding === 1) || records.find((r) => r.platform === 0);
  if (!pick) throw new Error("cmap: no Unicode subtable");
  const t = cmap.subarray(pick.offset);
  const format = t.readUInt16BE(0);
  if (format === 12) {
    const groups = Array.from({ length: t.readUInt32BE(12) }, (_, i) => [t.readUInt32BE(16 + i * 12), t.readUInt32BE(20 + i * 12), t.readUInt32BE(24 + i * 12)] as const);
    return (code) => { const g = groups.find(([s, e]) => code >= s && code <= e); return g ? g[2] + code - g[0] : 0; };
  }
  if (format === 4) {
    const segs = t.readUInt16BE(6) / 2, ends = 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    return (code) => {
      for (let i = 0; i < segs; i++) {
        if (code > t.readUInt16BE(ends + i * 2)) continue;
        const start = t.readUInt16BE(starts + i * 2);
        if (code < start) return 0;
        const delta = t.readInt16BE(deltas + i * 2), range = t.readUInt16BE(ranges + i * 2);
        if (!range) return (code + delta) & 0xffff;
        const g = t.readUInt16BE(ranges + i * 2 + range + (code - start) * 2);
        return g ? (g + delta) & 0xffff : 0;
      }
      return 0;
    };
  }
  throw new Error(`cmap: format ${format}, which this does not read`);
}

/**
 * A name from the name table (Windows, Unicode), by its id: 1 family, 4 full name. The English
 * (United States) one, which is what a browser's local() is given here; any other where it has none.
 */
function nameOf(name: Buffer, id: number): string {
  const strings = name.readUInt16BE(4);
  const found = Array.from({ length: name.readUInt16BE(2) }, (_, i) => 6 + i * 12)
    .filter((r) => name.readUInt16BE(r) === 3 && name.readUInt16BE(r + 6) === id)
    .sort((a, b) => Number(name.readUInt16BE(b + 4) === 0x409) - Number(name.readUInt16BE(a + 4) === 0x409));
  if (!found.length) return "";
  const r = found[0]!, at = strings + name.readUInt16BE(r + 10);
  return Buffer.from(name.subarray(at, at + name.readUInt16BE(r + 8))).swap16().toString("utf16le");
}

type Axis = { tag: string; min: number; default: number; max: number };
const f2dot14 = (b: Buffer, at: number) => b.readInt16BE(at) / 16384;

/**
 * How much a glyph's advance width moves at a weight, in a variable font: its HVAR deltas, at the
 * weight's normalised position (OpenType's own rule, with avar's remapping when there is one).
 * The default instance's widths are in hmtx; Shantell Sans's and Fredoka's default is 300, and
 * running text is set at 400.
 */
function widthDeltas(hvar: Buffer, avar: Buffer | undefined, axes: Axis[], weight: number): (glyph: number) => number {
  const coords = axes.map((a, i) => {
    const v = a.tag === "wght" ? Math.min(a.max, Math.max(a.min, weight)) : a.default;
    let n = v < a.default ? (v - a.default) / (a.default - a.min) : v > a.default ? (v - a.default) / (a.max - a.default) : 0;
    if (avar) {
      // each axis's segment map is a list of (from, to) pairs, in order: n is moved along it
      let at = 8;
      for (let k = 0; k < i; k++) at += 2 + avar.readUInt16BE(at) * 4;
      const pairs = Array.from({ length: avar.readUInt16BE(at) }, (_, k) => [f2dot14(avar, at + 2 + k * 4), f2dot14(avar, at + 4 + k * 4)] as const);
      const j = pairs.findIndex(([from]) => from >= n);
      if (j === 0) n = pairs[0]![1];
      else if (j > 0) { const [f0, t0] = pairs[j - 1]!, [f1, t1] = pairs[j]!; n = t0 + ((n - f0) / (f1 - f0)) * (t1 - t0); }
    }
    return n;
  });
  const store = hvar.readUInt32BE(4), map = hvar.readUInt32BE(8);
  const regions = store + hvar.readUInt32BE(store + 2), axisCount = hvar.readUInt16BE(regions);
  const scalar = (r: number) => coords.reduce((product, c, k) => {
    const at = regions + 4 + (r * axisCount + k) * 6, start = f2dot14(hvar, at), peak = f2dot14(hvar, at + 2), end = f2dot14(hvar, at + 4);
    if (peak === 0 || start > peak || peak > end || (start < 0 && end > 0)) return product;
    if (c === peak) return product;
    if (c <= start || c >= end) return 0;
    return product * (c < peak ? (c - start) / (peak - start) : (end - c) / (end - peak));
  }, 1);
  return (glyph) => {
    let outer = 0, inner = glyph;
    if (map) {
      // the glyph's entry in the delta-set index map: an outer and an inner index, packed
      const format = hvar[map + 1]!, count = hvar[map] === 0 ? hvar.readUInt16BE(map + 2) : hvar.readUInt32BE(map + 2);
      const size = ((format >> 4) & 3) + 1, innerBits = (format & 15) + 1, at = map + (hvar[map] === 0 ? 4 : 6) + Math.min(glyph, count - 1) * size;
      const entry = hvar.readUIntBE(at, size);
      outer = entry >> innerBits; inner = entry & ((1 << innerBits) - 1);
    }
    const data = store + hvar.readUInt32BE(store + 8 + outer * 4);
    const items = hvar.readUInt16BE(data), words = hvar.readUInt16BE(data + 2), regionCount = hvar.readUInt16BE(data + 4);
    if (inner >= items) return 0;
    const long = !!(words & 0x8000), wordCount = words & 0x7fff;
    const rowSize = long ? wordCount * 4 + (regionCount - wordCount) * 2 : wordCount * 2 + (regionCount - wordCount);
    let at = data + 6 + regionCount * 2 + inner * rowSize, delta = 0;
    for (let j = 0; j < regionCount; j++) {
      const big = j < wordCount;
      const d = long ? (big ? hvar.readInt32BE(at) : hvar.readInt16BE(at)) : (big ? hvar.readInt16BE(at) : hvar.readInt8(at));
      at += long ? (big ? 4 : 2) : (big ? 2 : 1);
      delta += d * scalar(hvar.readUInt16BE(data + 6 + j * 2));
    }
    return delta;
  };
}

export interface FontInfo {
  family: string;
  fullName: string;
  unitsPerEm: number;
  /** hhea's, which is what browsers lay a line out with on macOS and Linux, and what fallback metrics are usually made from */
  ascent: number;
  descent: number;
  lineGap: number;
  /** OS/2's: the weight of a static face, and whether the font asks for its typographic metrics */
  weightClass: number;
  useTypoMetrics: boolean;
  /** The variation axes of a variable font, with their range and default. */
  axes: Axis[];
  /** A character's advance width at a weight (a variable font's; a static face has one), in font units; 0 when the font has no glyph for it. */
  advance: (char: string, weight?: number) => number;
  has: (char: string) => boolean;
}

/** What a font file says of itself (woff2, TrueType or OpenType). */
export function readFont(file: Buffer): FontInfo {
  const tables = tagAt(file, 0) === "wOF2" ? woff2Tables(file) : sfntTables(file);
  const table = (tag: string) => { const t = tables.get(tag); if (!t) throw new Error(`no ${tag} table`); return t; };
  const head = table("head").data, hhea = table("hhea").data, os2 = table("OS/2").data, hmtx = table("hmtx");
  const metricsCount = hhea.readUInt16BE(34);
  // a transformed hmtx starts with a byte of flags; its advance widths are kept either way (WOFF2, 5.4)
  const widths = hmtx.data.subarray(hmtx.transformed ? 1 : 0);
  const advanceOf = (glyph: number) => (glyph ? widths.readUInt16BE(Math.min(glyph, metricsCount - 1) * (hmtx.transformed ? 2 : 4)) : 0);
  const glyph = glyphMap(table("cmap").data);
  const fvar = tables.get("fvar")?.data;
  const axes = !fvar ? [] : Array.from({ length: fvar.readUInt16BE(8) }, (_, i) => {
    const a = fvar.readUInt16BE(4) + i * fvar.readUInt16BE(10);
    return { tag: tagAt(fvar, a), min: fvar.readInt32BE(a + 4) / 65536, default: fvar.readInt32BE(a + 8) / 65536, max: fvar.readInt32BE(a + 12) / 65536 };
  });
  const name = table("name").data, hvar = tables.get("HVAR")?.data;
  const deltas = new Map<number, (glyph: number) => number>();
  const deltaAt = (weight: number) => {
    if (!hvar) return () => 0;
    if (!deltas.has(weight)) deltas.set(weight, widthDeltas(hvar, tables.get("avar")?.data, axes, weight));
    return deltas.get(weight)!;
  };
  return {
    family: nameOf(name, 16) || nameOf(name, 1), fullName: nameOf(name, 4),
    unitsPerEm: head.readUInt16BE(18), ascent: hhea.readInt16BE(4), descent: hhea.readInt16BE(6), lineGap: hhea.readInt16BE(8),
    weightClass: os2.readUInt16BE(4), useTypoMetrics: !!(os2.readUInt16BE(62) & 0x80), axes,
    advance: (c, weight = 400) => {
      const g = glyph(c.codePointAt(0)!);
      return g ? advanceOf(g) + deltaAt(weight)(g) : 0;
    },
    has: (c) => glyph(c.codePointAt(0)!) !== 0,
  };
}

/** The weights a file covers: its wght axis, or the one weight of a static face. */
export const weightsOf = (f: FontInfo): [number, number] => {
  const wght = f.axes.find((a) => a.tag === "wght");
  return wght ? [wght.min, wght.max] : [f.weightClass, f.weightClass];
};

/**
 * Average letter width, in ems: the advance widths of a sample of English text, weighted roughly
 * by how often each letter is used, with its spaces. It is the sample Next.js's own font
 * fallbacks are made from (next/font), so the method is a known one.
 */
const SAMPLE = "aaabcdeeeefghiijklmnnoopqrrssttuvwxyz      ";
const averageWidth = (f: FontInfo): number => [...SAMPLE].reduce((sum, c) => sum + f.advance(c), 0) / SAMPLE.length / f.unitsPerEm;

/** The fallback face's numbers for a face, over a system face: percentages, as the descriptors take them. */
function fallbackNumbers(real: FontInfo, local: FontInfo): { size: number; ascent: number; descent: number; lineGap: number } {
  const size = averageWidth(real) / averageWidth(local);
  // size-adjust scales the overrides too, so each is given as what it should be after that
  const pct = (units: number) => Math.round((Math.abs(units) / real.unitsPerEm / size) * 10000) / 100;
  return { size: Math.round(size * 10000) / 100, ascent: pct(real.ascent), descent: pct(real.descent), lineGap: pct(real.lineGap) };
}

/** The file a face's metrics are made from: its Latin file with the regular weight, which the running text uses. */
function regularFile(face: Face): string {
  const f = face.files.find((x) => x.subset === "latin" && (Array.isArray(x.weight) ? x.weight[0] <= 400 && x.weight[1] >= 400 : x.weight === 400));
  if (!f) throw new Error(`${face.family} has no file with the regular weight`);
  return fontFile(face, f);
}

const SYSTEM_FONTS = "C:\\Windows\\Fonts";

/** The system faces of this machine, by their full name. */
function systemFaces(): Map<string, string> {
  const found = new Map<string, string>();
  for (const f of readdirSync(SYSTEM_FONTS)) {
    if (!/\.(ttf|otf)$/i.test(f)) continue;
    try { found.set(readFont(readFileSync(join(SYSTEM_FONTS, f))).fullName, f); } catch { /* a face this does not read is not one of ours */ }
  }
  return found;
}

function main(): void {
  let faces: Map<string, string>;
  try { faces = systemFaces(); } catch {
    console.error(`typefaces: the system faces are read from ${SYSTEM_FONTS}, which is not here; the numbers were made on Windows.`);
    process.exit(1);
  }
  let differs = 0;
  for (const face of FACES) {
    const real = readFont(readFileSync(join(FONTS_DIR, regularFile(face))));
    const file = faces.get(face.fallbackFace.local);
    if (!file) {
      console.log(`${face.family}: ${face.fallbackFace.local} is not among this machine's faces`);
      differs++;
      continue;
    }
    const local = readFont(readFileSync(join(SYSTEM_FONTS, file)));
    const n = fallbackNumbers(real, local);
    const made = { local: face.fallbackFace.local, ...n };
    const same = JSON.stringify(made) === JSON.stringify(face.fallbackFace);
    if (!same) differs++;
    const axes = real.axes.map((a) => `${a.tag} ${a.min}..${a.max}, default ${a.default}`).join("; ") || `static, ${real.weightClass}`;
    console.log(`${face.family} (${axes}; ${real.unitsPerEm} units, hhea ${real.ascent}/${real.descent}/${real.lineGap}${real.useTypoMetrics ? ", typographic metrics asked for" : ""}; ` +
      `average width ${averageWidth(real).toFixed(4)} em) over ${local.fullName} (${file}, ${averageWidth(local).toFixed(4)} em)`);
    console.log(`  fallbackFace: ${JSON.stringify(made).replace(/"(\w+)":/g, "$1: ")}${same ? "" : "   <- the table has " + JSON.stringify(face.fallbackFace)}`);
  }
  console.log(differs ? `\n${differs} face(s) differ from the table` : "\nTYPEFACES and THEME_FACE have these numbers");
  process.exit(differs ? 1 : 0);
}

if (import.meta.main) main();
