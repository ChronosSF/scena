# The typefaces' files

The six faces a page may be set in (`TYPEFACES` in `packages/scene/src/constants.ts`), as the
Latin, Latin Extended and Cyrillic subsets Google Fonts serves (Cyrillic where the face has it:
Shantell Sans and Caveat), in woff2, with each family's licence; and Inter, the face of the
studio and of the web app's own pages (`THEME_FACE` in `packages/studio/src/fonts.ts`), in the
same three subsets, which no page may be set in. Why they are here, and how they are served, is
[ADR 0012](../docs/adr/0012-self-hosted-typefaces.md).

- **Names.** A file is named by `fontFile()`: family, subset, the weights it covers, and the
  first eight digits of its SHA-256. It is served as immutable for a year, so new bytes must come
  with a new name, and the table's `sha256` with them. `packages/renderer/test/typefaces.test.ts`
  holds each file to its hash, its name and the weights the table says it covers.
- **Where they came from.** Downloaded with `curl` on 30 November 2026: the Latin files at 14:47
  UTC, and the Latin Extended and Cyrillic files at 17:23 UTC, once the founder had said yes to
  them, from the addresses the same stylesheet (kept from the first download) named. The
  stylesheet was asked for as a current Chrome on Windows asks (its User-Agent), so that it names
  woff2 files:
  `https://fonts.googleapis.com/css2?family=Shantell+Sans:wght@400..800&family=Caveat:wght@400..700&family=Patrick+Hand&family=Kalam:wght@400;700&family=Fredoka:wght@400..700&family=Instrument+Serif&display=swap`.
  Each file below is the one its `/* latin */`, `/* latin-ext */` or `/* cyrillic */` block
  named, for its family and weight; no other subset was taken (not cyrillic-ext, vietnamese,
  devanagari or hebrew). Each subset's `unicode-range` from that stylesheet is the table's
  `SUBSETS`, the same for every family. The
  licences are each family's `OFL.txt` from the `google/fonts` repository, as downloaded. Git
  keeps every file here byte for byte: `*.woff2` is binary (`.gitattributes`), and the licences
  have LF line endings already.
- **Inter** came the same way on 30 November 2026 at 18:27 UTC, once the founder had said yes to
  it, from the stylesheet
  `https://fonts.googleapis.com/css2?family=Inter:wght@400..600&display=swap`, asked for (as
  the first one was) with the User-Agent
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36`.
  Its `latin`, `latin-ext` and `cyrillic` blocks, each `font-weight: 400 600` and with the same
  ranges as `SUBSETS`, named the three files below; not its cyrillic-ext, greek, greek-ext or
  vietnamese ones. Each file is variable from 100 to 900, the whole of Inter's range. So Greek,
  Vietnamese and extended Cyrillic letters typed into the web app's fields are no longer Inter, as
  they were when Google served the theme's stylesheet: they fall to the system's interface face
  after Inter in the stack. The single-file build still takes them from Google.
- **The fallback faces' numbers** in the table (`fallbackFace`) are made from these files and
  from the system faces under `C:\Windows\Fonts` by `pnpm typefaces` (`tools/typefaces.ts`),
  which prints them and says whether the table has them. It reads each Latin file's `head`,
  `hhea`, `OS/2`, `cmap` and `hmtx`, and for a variable face `fvar`, `avar` and `HVAR`, so that
  widths are those of the regular weight (400) the running text is set in: `size` is the real face's average
  letter width over the system face's, on Next.js's own sample of English letters
  (`aaabcdeeeefghiijklmnnoopqrrssttuvwxyz` and six spaces), and the ascent, descent and line gap
  are the real face's `hhea` values divided by that size, since `size-adjust` scales them too.
  Inter's base was chosen as the page faces' were, by the largest layout shift when its Latin file
  was held back and let go, in the web app's production build: the studio empty and with Pia's
  desk, the sign-in page and the home page, each at 375, 412, 1280 and 1440 px. The stack alone
  (Segoe UI here) 0.009, Arial 0.0069, Times New Roman 0.0069, Georgia 0.0017, Trebuchet MS 0.0007,
  Verdana 0.0001 (chosen).

| File | Weights | Bytes | SHA-256 | From |
|---|---|---|---|---|
| `shantell-sans-latin-400-800-f15631ab.woff2` | variable, 300 to 800 (asked for 400 to 800) | 79,292 | `f15631aba9746668ad895821c72db5825759fe0bddaa4da1e7ea33d0dc2d5477` | `https://fonts.gstatic.com/s/shantellsans/v13/FeVvS0pCoLIo-lcdY7kjvNoQqWVWB0qWpl29ajppTuUTu_kJKmHesPOL-maYi4xZeHCNQ09eBlmv8ws8PQ.woff2` |
| `caveat-latin-400-700-891951df.woff2` | variable, 400 to 700 | 74,932 | `891951df5e8b5b0f0bc760d31375405e795c666b5add70437de12d4a6482b33f` | `https://fonts.gstatic.com/s/caveat/v23/Wnz6HAc5bAfYB2Q7ZjYY.woff2` |
| `patrick-hand-latin-400-ac5bc903.woff2` | 400 | 23,944 | `ac5bc9033b2572bf84d39f7150c1634e37ed16e8dbee632d6d0bceac0bbf0199` | `https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYe8XsLL.woff2` |
| `kalam-latin-400-95441060.woff2` | 400 | 22,336 | `954410601a823f37e219f7930b7446f86afa15621326a7078d56fb9c910135cb` | `https://fonts.gstatic.com/s/kalam/v18/YA9dr0Wd4kDdMthROCc.woff2` |
| `kalam-latin-700-252063af.woff2` | 700 | 22,144 | `252063af6ade8b9a744cde4ddad0fc21ea53b8ba711eed121a0c2e8610ea9c93` | `https://fonts.gstatic.com/s/kalam/v18/YA9Qr0Wd4kDdMtDqHTLMkiQ.woff2` |
| `fredoka-latin-400-700-99d6c78e.woff2` | variable, 300 to 700 (asked for 400 to 700) | 29,732 | `99d6c78e043710d4f83ed90716779798b7b04eb690f73e0ad0e8f32d1f0e98c2` | `https://fonts.gstatic.com/s/fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89U.woff2` |
| `instrument-serif-latin-400-5eb09b5a.woff2` | 400 | 21,032 | `5eb09b5ac0e28b67c2f041c8ba6d244604ca0c0980d65912ab2d47fed84ddc31` | `https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjg.woff2` |
| `shantell-sans-latin-ext-400-800-3b0ecff7.woff2` | variable, 300 to 800 (asked for 400 to 800) | 37,192 | `3b0ecff7fe287e170571e7cdce06da4099bed00e3fba7209a3840a280ffa79e4` | `https://fonts.gstatic.com/s/shantellsans/v13/FeVvS0pCoLIo-lcdY7kjvNoQqWVWB0qWpl29ajppTuUTu_kJKmHesPOL-maYi4xZeHCNQ09eBlmv8wU8PXVh.woff2` |
| `shantell-sans-cyrillic-400-800-8d4fcae6.woff2` | variable, 300 to 800 (asked for 400 to 800) | 58,676 | `8d4fcae6f8af2fc468dc359089387d4e1096a398217f7b91aa6127e8a2f40794` | `https://fonts.gstatic.com/s/shantellsans/v13/FeVvS0pCoLIo-lcdY7kjvNoQqWVWB0qWpl29ajppTuUTu_kJKmHesPOL-maYi4xZeHCNQ09eBlmv8w88PXVh.woff2` |
| `caveat-latin-ext-400-700-f626b95c.woff2` | variable, 400 to 700 | 29,472 | `f626b95c1efa95cf6b7c9b043d3bbe8862b6abbe5f55a082102f33f7de2fd4f9` | `https://fonts.gstatic.com/s/caveat/v23/Wnz6HAc5bAfYB2Q7aDYYmg8.woff2` |
| `caveat-cyrillic-400-700-6276a2f5.woff2` | variable, 400 to 700 | 77,216 | `6276a2f5a5554c16b422f00f114773a8d4013a81df18a338f7c216d80103c9af` | `https://fonts.gstatic.com/s/caveat/v23/Wnz6HAc5bAfYB2Q7YjYYmg8.woff2` |
| `patrick-hand-latin-ext-400-c16846ba.woff2` | 400 | 20,112 | `c16846bad9501534b8402172c18f87e927146c4e63af2942f1fa8ad8ba7e6e70` | `https://fonts.gstatic.com/s/patrickhand/v25/LDI1apSQOAYtSuYWp8ZhfYe8UMLLq7s.woff2` |
| `kalam-latin-ext-400-1099e567.woff2` | 400 | 12,140 | `1099e56781c48f97dc66c8df2039a640ded07742acd4c6f2c9dc6350c3e3f324` | `https://fonts.gstatic.com/s/kalam/v18/YA9dr0Wd4kDdMthfOCfzsw.woff2` |
| `kalam-latin-ext-700-1fc176f6.woff2` | 700 | 12,152 | `1fc176f6b1fbc091d4321ef2c9b683a6f512f645b9f22c460c2e2f3d298fcf74` | `https://fonts.gstatic.com/s/kalam/v18/YA9Qr0Wd4kDdMtDqHTLCkiQ4tg.woff2` |
| `fredoka-latin-ext-400-700-18a1723c.woff2` | variable, 300 to 700 (asked for 400 to 700) | 4,576 | `18a1723c878c0d8acc2e45a108fd62fbb976e408337804afa2908982fac13e2a` | `https://fonts.gstatic.com/s/fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWg89XyHw.woff2` |
| `instrument-serif-latin-ext-400-290e6267.woff2` | 400 | 11,604 | `290e6267dd833bf5f899eba4c29ad0a9b09dbe53f6075b18af38057159e1ff20` | `https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zsTjmbI.woff2` |
| `inter-latin-400-600-3100e775.woff2` | variable, 100 to 900 (asked for 400 to 600) | 48,256 | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` | `https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2` |
| `inter-latin-ext-400-600-34b9c504.woff2` | variable, 100 to 900 (asked for 400 to 600) | 85,068 | `34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956` | `https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7SUc.woff2` |
| `inter-cyrillic-400-600-71d5ee93.woff2` | variable, 100 to 900 (asked for 400 to 600) | 18,748 | `71d5ee93cc1e9f1d520a3a8b66456de18c7879d8df09d57fcd2eaff75fef0075` | `https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7SUc.woff2` |

Fredoka's Latin Extended file is small because Fredoka itself has few of those letters: of
Latin Extended-A it has Ł ł Š š Ž ž and Ÿ alone, so the others fall back in it.

| Licence | Bytes | SHA-256 | From |
|---|---|---|---|
| `shantell-sans-OFL.txt` (SIL Open Font License 1.1) | 4,397 | `ebfce7d104d597c385b71e9fbf8f0e2034e73320f857086105dc265b82c05caa` | `https://raw.githubusercontent.com/google/fonts/main/ofl/shantellsans/OFL.txt` |
| `caveat-OFL.txt` (SIL Open Font License 1.1) | 4,385 | `1f9d81d094273d82f3898a1ee8b598a717d050ecbf5ff7bede105b704880157b` | `https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/OFL.txt` |
| `patrick-hand-OFL.txt` (SIL Open Font License 1.1) | 4,376 | `377f4f9c19e935228552478eb68cc2ed82910988a60ba60e2ac73b09f32d02d1` | `https://raw.githubusercontent.com/google/fonts/main/ofl/patrickhand/OFL.txt` |
| `kalam-OFL.txt` (SIL Open Font License 1.1) | 4,373 | `f62ef357d3a1c3d27edd35a6e1ba350e8a8d13499797964eeadefbf0b3b15d1f` | `https://raw.githubusercontent.com/google/fonts/main/ofl/kalam/OFL.txt` |
| `fredoka-OFL.txt` (SIL Open Font License 1.1) | 4,388 | `5c9e7eee5c6b25f4b05b8d53b2e470ea4962f9ced742d044a98f7d95d1375bab` | `https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/OFL.txt` |
| `instrument-serif-OFL.txt` (SIL Open Font License 1.1) | 4,405 | `129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521` | `https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentserif/OFL.txt` |
| `inter-OFL.txt` (SIL Open Font License 1.1) | 4,377 | `5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57` | `https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt` |

The OFL lets the faces be used, embedded, served and redistributed with any software, modified
or not, as long as each goes with its copyright line and licence (which is why each is here
beside its file) and none is sold on its own. None of the seven names a Reserved Font Name after
its copyright line, so Google's subsets keep the faces' own names.
