// @scena/scene/card: what each curated face's link preview image is drawn with
// (docs/adr/0015-link-preview-image.md), beside the typefaces' own data (constants.ts) and keyed by
// the face. Only the card's code reaches it (the renderer's card.ts, the publish function, the
// tools and the tests), which is why it is a module of its own and not in @scena/scene's index:
// the studio, the web app's pages and the edge Worker load the typefaces and need none of this.
import { faceSlug, lettersOf, type Face, type Typeface } from "./constants.ts";

/**
 * A face's file for its page's link preview image: the whole face at one weight, every script it
 * has in one static TrueType file, from Google Fonts as the woff2 files are. The rasteriser that
 * draws the image at publish reads neither woff2 nor a variable file's weights, and sets a line
 * whole in one file. Named by cardFile, and never served: the image is drawn from them on the
 * server, and no page asks for them.
 */
export interface CardFile {
  weight: number;
  /** The SHA-256 of its bytes; its first eight digits are in its name (cardFile). */
  sha256: string;
}

/** What a face's link preview image is drawn with. `pnpm typefaces` makes the numbers from the files. */
export interface CardFace {
  /** One file for each of the face's `weights`. */
  files: readonly CardFile[];
  /** The characters its files have (each has the same), from the space on, as a unicode-range list. */
  letters: string;
  /**
   * The x-height of its regular file, in ems: running text is set at the size that gives it
   * Shantell's (TEXT_X_HEIGHT), as font-size-adjust sets a page's. Not the default face's, whose
   * running text is not adjusted.
   */
  xHeight?: number;
  /**
   * The pairs of letters its files join into one glyph unless something stops them (their optional
   * ligatures, OpenType's liga and clig): a browser joins none in letter-spaced text, which the
   * page's name is, and the image keeps them apart there too.
   */
  joins: readonly string[];
  /** Of those, the pairs the rasteriser sets one on top of the other (a ligature it places wrongly), which the image keeps apart in every text. */
  apart?: readonly string[];
}

// Each curated face's, by its family (TYPEFACES in constants.ts).
const CARD_FACES: Readonly<Record<string, CardFace>> = {
  "Shantell Sans": { files: [{ weight: 400, sha256: "335ce03b4f2e90df95a7e4a383979a817fc4843a33498e8cdb77e692cc740fc4" }, { weight: 600, sha256: "ddf7f271e0648df791c1d427ff1773d9c5cfef5e818fe7664a9cf6373515ef9c" },
    { weight: 800, sha256: "bc87ace80a3a89c3b462a01e651bbb33068fe8bdac30ab988fe2380bb618c9a9" }], joins: ["ff", "fi", "fl", "--", "——", "—-"],
    letters: "U+0020-007E, U+00A0-0148, U+014A-017E, U+018F, U+0192, U+01A0-01A1, U+01AF-01B0, U+01C4-01CE, U+01D3-01D4, U+01E6-01E7, U+01EA-01EB, U+01FA-021B, U+022A-022D, U+0230-0233, U+0237, U+0259, U+02B9-02BA, U+02BC, U+02C6-02C7, U+02D8-02DD, U+0300-0304, U+0306-030C, U+030F, U+0311-0312, U+031B, U+0323-0324, U+0326-0328, U+032E, U+0331, U+0335, U+03A9, U+03C0, U+0400-045F, U+0462-0463, U+046A-046B, U+0472-0475, U+0490-049D, U+04A0-04A5, U+04AA-04AB, U+04AE-04B3, U+04B6-04BB, U+04C0-04C2, U+04CB-04CC, U+04CF-04D9, U+04DC-04DF, U+04E2-04E9, U+04EE-04F9, U+051A-051D, U+0E3F, U+1E80-1E85, U+1E9E, U+1EA0-1EF9, U+2010, U+2013-2014, U+2016, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2032-2033, U+2039-203A, U+2044, U+2052, U+2070, U+2074-2079, U+2080-2089, U+20A1, U+20A4, U+20A6, U+20A8-20AE, U+20B1-20B2, U+20B4-20B5, U+20B8-20BA, U+20BC-20BF, U+2113, U+2116, U+2122, U+2126, U+212E, U+2153-2154, U+215B-215E, U+2190-2199, U+2202, U+2205-2206, U+220F, U+2211-2212, U+2215, U+2219-221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+23F8, U+25A0-25A1, U+25AA-25AB, U+25B2-25B9, U+25BC-25C3, U+25C6-25C7, U+25CA-25CC, U+25CF, U+25E6, U+2661, U+2665, U+2713-2714, U+27E8-27E9, U+E132-E133, U+FB00-FB04" },
  Caveat: { files: [{ weight: 400, sha256: "012f33f9814bf9614973983335c3a375fe267c094e7c09a02a276cd1dcd4180a" }, { weight: 600, sha256: "e5be0a7ef2eb97414937cb70d079c8c9fb2e472cf74eab5b8fe9dfa2f6fb2704" },
    { weight: 700, sha256: "f4365d9874c1b64026aca48786cf835a5decf2c740c06de04dbb05ce8c93ff37" }], xHeight: 0.4, joins: ["ff", "fi", "fl", "ft"],
    letters: "U+0020-007E, U+00A0-017E, U+018F, U+0192, U+01C4-01CC, U+01D4, U+01E5, U+01E7, U+01E9-01EB, U+01EF, U+01F1-01F5, U+01FA-021B, U+021F, U+0237, U+0259, U+0292, U+02BC, U+02C6-02C7, U+02C9, U+02D8-02DD, U+0300-0304, U+0306-0308, U+030A-030C, U+030F, U+0311, U+0323, U+0326-0328, U+0335, U+03BC, U+0400-045F, U+0462-0463, U+046A-046B, U+0472-0475, U+048A-04A5, U+04A8-04FF, U+0510-0513, U+051A-051D, U+0524-0529, U+052E-052F, U+1E0C-1E0D, U+1E24-1E25, U+1E44-1E45, U+1E5A-1E5B, U+1E62-1E63, U+1E6C-1E6D, U+1E80-1E85, U+1E92-1E93, U+1EB8-1EB9, U+1EBC-1EBD, U+1ECA-1ECD, U+1EE4-1EE5, U+1EF2-1EF3, U+1EF8-1EF9, U+2010, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2032-2033, U+2039-203A, U+2044, U+2052, U+2070, U+2074-2079, U+2080-2089, U+20A1, U+20A3-20A4, U+20A6, U+20A9, U+20AC, U+20AE, U+20B4, U+20B8-20BA, U+20BD, U+2116, U+2120, U+2122, U+2153-2154, U+215B-215E, U+2212, U+2215, U+2219, U+2248, U+2260, U+2264-2265, U+27E8-27E9, U+F6C3, U+FB00-FB04" },
  "Patrick Hand": { files: [{ weight: 400, sha256: "8a384204c8ab3e9ed82954d46d8110a66fb5d7acf8f6b64c6f3980c1d0c01993" }], xHeight: 0.467, joins: ["ff", "fi", "fl", "ll"],
    letters: "U+0020-007E, U+00A0-00B4, U+00B6-017F, U+0192, U+01A0-01A1, U+01AF-01B0, U+01CD-01D4, U+01F0, U+01FA-01FF, U+0218-021B, U+0237, U+02BC, U+02C6-02C7, U+02D8-02DD, U+02F3, U+0300-0301, U+0303, U+0309, U+030F, U+031B, U+0323, U+0325-0326, U+03A9, U+03BB-03BC, U+03C0, U+1E00-1E01, U+1E3E-1E3F, U+1E80-1E85, U+1EA0-1EF9, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+2070, U+2074-2079, U+207F, U+20A3-20A4, U+20A7, U+20AB-20AC, U+2122, U+2211-2212, U+221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+25CA, U+2665, U+275B-275E, U+2766-2767" },
  Kalam: { files: [{ weight: 400, sha256: "f20e9de66ca054e1d1376b3c811d2240b1b5ef831474bda9fbbaf28d67e67902" }, { weight: 700, sha256: "7463b42e3630f003f355b3f37e1cf8e2c0b0855374d483aef580ff45fdac3ba4" }], xHeight: 0.526, joins: ["fi", "fl"],
    letters: "U+0020-007E, U+00A0-0107, U+010C-0113, U+0116-011B, U+011E-011F, U+0122-0123, U+012A-012B, U+012E-0131, U+0136-0137, U+0139-013E, U+0141-0148, U+014C-014D, U+0150-015B, U+015E-0165, U+016A-016B, U+016E-0173, U+0178-017E, U+0192, U+0218-021B, U+02BC, U+02C6-02C7, U+02C9, U+02D8-02DD, U+03C0, U+0901-0903, U+0905-090D, U+090F-0911, U+0913-0928, U+092A-0933, U+0935-0939, U+093C-0945, U+0947-0949, U+094B-094D, U+0950, U+0958-095E, U+0960-0970, U+0972, U+200B-200D, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+20A8, U+20AC, U+20B9-20BA, U+20BD, U+2113, U+2122, U+2126, U+212E, U+2202, U+2206, U+220F, U+2211-2212, U+2215, U+2219-221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+25CA, U+25CC, U+FB01-FB02, U+F0001-F0002, U+F01B5-F0402" },
  Fredoka: { files: [{ weight: 400, sha256: "7fe52d17e4c5c80ec74c9b26cb635d593e72cfc30cc189dab7a0babece57e153" }, { weight: 600, sha256: "594cd6463e8eccef94423fba8e0114c137492f6415af4b414b21b73abcb644a8" },
    { weight: 700, sha256: "a7d1d662d6afe2bc7f9ba11dc6247eb06d9587c2210fee04d9edb83d555670c2" }], xHeight: 0.5, joins: ["ff", "fi", "fl", "ft", "jj", "ll", "tt"], apart: ["fi", "fl"],
    letters: "U+0020-007E, U+00A0-00AC, U+00AE-00FF, U+0131, U+0141-0142, U+0152-0153, U+0160-0161, U+0178, U+017D-017E, U+0192, U+02C6-02C7, U+02D8-02DD, U+0300-0304, U+0306-0308, U+030A-030C, U+0327-0328, U+05B0-05BC, U+05BE-05BF, U+05C1-05C2, U+05C7, U+05D0-05EA, U+05F3-05F4, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+20AA, U+20AC, U+2122, U+2212, U+FB01-FB02, U+FB2A-FB36, U+FB38-FB3C, U+FB3E, U+FB40-FB41, U+FB43-FB44, U+FB46-FB4B" },
  "Instrument Serif": { files: [{ weight: 400, sha256: "a99e3db50076202713812ed541feeb23ffeebb61db1fa6b1cf48fe590d37ef18" }], xHeight: 0.51, joins: ["ff", "fi", "fl"],
    letters: "U+0020-007E, U+00A0-00A3, U+00A5, U+00A7-00AB, U+00AE-00B0, U+00B4, U+00B6-00B8, U+00BA-00BB, U+00BF-0107, U+010A-0113, U+0116-011B, U+011E-0123, U+0126-0127, U+012A-012B, U+012E-0133, U+0136-0137, U+0139-013E, U+0141-0148, U+014A-014D, U+0150-015B, U+015E-0161, U+0164-0165, U+016A-017E, U+01CD-01CE, U+0218-021B, U+0237, U+02C6-02C7, U+02D8-02DD, U+0300-0304, U+0306-0308, U+030A-030C, U+0312, U+0326-0328, U+1E80-1E85, U+1E9E, U+1EF2-1EF3, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2030, U+2039-203A, U+20AC, U+2122, U+2212" },
};

/** A curated face's card: its files, letters, x-height and pairs. */
export function cardFace(face: Typeface): CardFace {
  const card = CARD_FACES[face.family];
  if (!card) throw new Error(`${face.family} has no files for the link preview image`);
  return card;
}

// Each face's card letters as a character class, made when first asked for: the table's ranges
// are six large classes, and a publish asks for one or two.
const LETTERS = new Map<string, RegExp>();
const lettersFor = (face: Typeface): RegExp => {
  const letters = LETTERS.get(face.family) ?? lettersOf(cardFace(face).letters);
  LETTERS.set(face.family, letters);
  return letters;
};

/**
 * Whether a face's link preview files draw a character: they have it, or every character it is
 * made of (its canonical decomposition, "ę" as "e" and a combining ogonek), which the shaper puts
 * together as it does on a page.
 */
export function cardHas(face: Typeface, char: string): boolean {
  const letters = lettersFor(face);
  return letters.test(char) || [...char.normalize("NFD")].every((c) => letters.test(c));
}

/** A face's file for its link preview image, as fonts/ has it: the family, the weight and the first eight digits of its hash. */
export const cardFile = (face: Face, file: CardFile): string => `${faceSlug(face)}-${file.weight}-${file.sha256.slice(0, 8)}.ttf`;
