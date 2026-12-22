// A page rendered for publishing, with its typefaces served by us (docs/adr/0012-self-hosted-
// typefaces.md). A local server serves it and the files in fonts/ from one origin, as the Worker
// will (item 9). The page asks nothing of any other origin and shows its name in its own face;
// and with that face's file held back until the page has painted, then let go, the text changes
// face without moving the page: the layout shifts, summed as Lighthouse sums them (CLS, in
// session windows), stay under the plan's budget (§8.1, BUDGET.cls), and the fallback face sets text as
// wide as the face does. On Linux, which ships neither Arial nor Verdana, the text is held in what stands
// in for them, with the numbers that ship (STAND_INS). The same page without its fallback face in
// the stack is measured beside it, for comparison. A page whose text is Latin asks for its Latin
// file alone; one with a Polish name and a Bulgarian bio asks for the Latin Extended and Cyrillic
// files as well, and is drawn in its face alone where the face has those letters. Run by
// tools/verify-runtime.ts, with the published page's other checks.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { renderPage } from "@scena/renderer";
import { DEFAULT_TYPEFACE, TYPEFACES, faceFont, faceSlug, fontFile, type Face, type PageDocument, type Subset, type Typeface } from "@scena/scene";
import { CLICK_PATH, TIMES_PATH, VIEW_PATH } from "@scena/scene/beacon";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import type { Browser, Page } from "./cdp.ts";
import { BUDGET, facesOf, isFace, originOf, settled } from "./checks.ts";
import { FONTS_DIR, SAMPLE } from "./typefaces.ts";

type Check = (label: string, ok: boolean, detail?: unknown) => void;

/** The desk and Pia's page (or another) in a curated face, rendered for publishing: its typefaces from its own origin. */
function published(face: Typeface, page: PageDocument = PIA_PAGE): string {
  const scene = structuredClone(DESK_SCENE);
  scene.theme.font = faceFont(face);
  return renderPage(scene, page, { fonts: "/fonts/" }).html;
}

/** Pia's page with a Polish name and a Bulgarian bio: a page that asks for more of its face's files than any other (pnpm budget measures it too). */
export const LETTERED: PageDocument = { ...PIA_PAGE, profile: { ...PIA_PAGE.profile, displayName: "Zofia Łęcka-Szczęsna", bio: "Илюстрации за деца и книги." } };

/** The same names, whatever their order. */
const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** A face's files of the given subsets, by name. */
const named = (face: Typeface, subsets: Subset[]) => face.files.filter((f) => subsets.includes(f.subset)).map((f) => fontFile(face, f));

/** A beacon as the server took it: its path, the type it was sent as, its body as it came, and when it arrived (Date.now()). */
export interface Arrived { path: string; type: string; body: string; at: number }

/**
 * The server: the pages at /p/<name>, and the table's files at /fonts/<name>, each of which can
 * be held back until it is let go. Nothing it is asked for is written into a path: the files are
 * read once, by the names the table gives them. The beacons a page sends (plan §6.4, and its times) are taken at
 * their paths, as the Worker takes them, and kept as they came, in `beacons`. The link preview
 * image's look check (card-checks.ts) serves its compositions of sheet K by it too.
 */
export async function serve(pages: Map<string, string>) {
  const files = new Map(TYPEFACES.flatMap((face) => face.files.map((f) => [fontFile(face, f), readFileSync(join(FONTS_DIR, fontFile(face, f)))] as const)));
  const held = new Map<string, Promise<void>>();
  const asked = new Set<string>();
  const beacons: Arrived[] = [];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url || "/", "http://localhost").pathname;
    const page = /^\/p\/([a-z-]+)$/.exec(path)?.[1];
    const font = /^\/fonts\/([^/]+)$/.exec(path)?.[1];
    if (req.method === "POST" && (path === VIEW_PATH || path === CLICK_PATH || path === TIMES_PATH)) {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      beacons.push({ path, type: req.headers["content-type"] ?? "", body: Buffer.concat(chunks).toString(), at: Date.now() });
      res.writeHead(204, { "Cache-Control": "no-store" }).end();
    } else if (page && pages.has(page)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(pages.get(page));
    } else if (font && files.has(font)) {
      asked.add(font);
      await held.get(font);
      // not kept: each measurement asks for the file again, and is held again
      res.writeHead(200, { "Content-Type": "font/woff2", "Cache-Control": "no-store" });
      res.end(files.get(font));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    beacons,
    /** Holds a face's Latin files back until `release`; `asked` says whether the page has asked for each yet. */
    hold(face: Typeface) {
      const names = named(face, ["latin"]);
      let release = () => {};
      const until = new Promise<void>((done) => { release = done; });
      for (const n of names) { asked.delete(n); held.set(n, until); }
      return { asked: () => names.every((n) => asked.has(n)), release: () => { for (const n of names) held.delete(n); release(); } };
    },
    // Chrome may keep a connection open that never asks anything (one it opened ahead of need), which
    // would keep close() waiting for ever: every connection still open is ended with it
    close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }),
  };
}

/**
 * What stands in for the system face a fallback face is over, on a machine that has none: Linux
 * ships neither Arial nor Verdana. Liberation Sans, which Chrome's own package for Linux needs, was
 * drawn to Arial's widths, letter for letter; DejaVu Sans, which the runner's image and most desktops
 * have, is 0.4% narrower than Verdana (docs/adr/0029-checks-side-by-side.md). A page is held in it with
 * the numbers it ships with, only the system face's name changed (`heldOver`), and holds() measures
 * that those numbers fit it.
 */
const STAND_INS: Record<string, string> = { Arial: "Liberation Sans", Verdana: "DejaVu Sans" };

/**
 * The system face `face`'s fallback face is over on this machine: its own where there is one, as there
 * is on Windows (which is then held to it, whatever a probe says), or what stands in for it; null where
 * there is neither.
 */
export async function systemFace(chrome: Browser, face: Face): Promise<string | null> {
  const own = face.fallbackFace.local, other = STAND_INS[own];
  if (process.platform === "win32") return own;
  const here = await facesHere(chrome, other ? [own, other] : [own]);
  return here.has(own) ? own : other && here.has(other) ? other : null;
}

/** A document, or CSS, with `face`'s fallback face over the system face `local` instead of its own, its numbers as they are. */
export const heldOver = (html: string, face: Face, local: string) => html.replaceAll(`src:local("${face.fallbackFace.local}")`, `src:local("${local}")`);

/** Says that a page's shift is not checked, there being no system face to hold its text in: a skip, but a failure on CI, whose image has the stand-ins. */
export function noSystemFace(check: Check, what: string, face: Face, measured: unknown): void {
  const why = `${what}: ${face.family}'s fallback face stands on ${face.fallbackFace.local}, and this machine has neither that nor what stands in for it, so the held face and the shift are not checked`;
  if (process.env.CI) check(why, false, measured); else console.log(`SKIP  ${why}  ${JSON.stringify(measured)}`);
}

/**
 * How wide the fallback face sets the sample its size was made from (tools/typefaces.ts), over how
 * wide the face itself sets it, letter by letter, so that no pair is moved closer or joined: 1 where
 * its numbers fit the system face it is over. To be called in the page with the family and SAMPLE
 * once both faces are there.
 */
const WIDTH = `(family, sample) => { const c = document.createElement("canvas").getContext("2d");
  const wide = (f) => { c.font = '400 100px "' + f + '"'; return [...sample].reduce((sum, letter) => sum + c.measureText(letter).width, 0); };
  return Math.round((wide(family + " Fallback") / wide(family)) * 10000) / 10000; }`;
export const widthHeld = (page: Page, face: Face) => page.call<number>(WIDTH, face.family, SAMPLE);
/** Whether a fallback face's numbers fit the system face it is over: its text as wide as the face's own, within half a percent. */
export const fits = (width: number) => Math.abs(width - 1) <= 0.005;

const inFace = (names: string[], family: string) => names.some((n) => isFace(n, family));

/** Two frames, so that whatever the last change laid out has been painted (and its shifts recorded). */
export const TWO_FRAMES = `() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`;

/**
 * The layout shifts the page recorded, summed as Lighthouse sums them: in session windows of
 * shifts less than a second apart and at most five seconds long, the largest window. Every shift
 * counts, or, given a time (performance.now()), every one from then on. No input is given here,
 * and Chrome marks the shifts that come soon after the check's emulated phone screen is applied as
 * if they followed input; Lighthouse, which emulates the same way, counts those too. Each shift's
 * elements are kept, to say what moved.
 */
export const SHIFTS = `(from) => {
  const po = new PerformanceObserver(() => {});
  po.observe({ type: "layout-shift", buffered: true });
  const entries = po.takeRecords().filter((e) => !(e.startTime < from));
  po.disconnect();
  let cls = 0, run = 0, first = -Infinity, last = -Infinity;
  for (const e of entries) {
    if (e.startTime - last < 1000 && e.startTime - first < 5000) run += e.value; else { run = e.value; first = e.startTime; }
    last = e.startTime;
    cls = Math.max(cls, run);
  }
  const what = (s) => (s.node ? s.node.nodeName + (typeof s.node.className === "string" && s.node.className ? "." + s.node.className.split(" ")[0] : "") : "?") +
    " " + Math.round(s.previousRect.y) + "->" + Math.round(s.currentRect.y);
  return { cls, shifts: entries.map((e) => ({ value: +e.value.toFixed(4), moved: e.sources.map(what) })) };
}`;

interface Loaded {
  /** the faces the name was drawn in while its file was held (none when nothing was), and once it arrived; the bio's */
  held: string[];
  arrived: string[];
  bio: string[];
  cls: number;
  shifts: unknown[];
  /** how wide the fallback face sets the sample, over the face itself (widthHeld) */
  width: number;
  /** every request the page made, the typefaces' files among them by name, and the console's errors */
  requests: string[];
  fonts: string[];
  errors: string[];
}

/**
 * Opens a page on a phone's screen. With `hold`, its face's Latin files are held back until it has
 * painted, then let go; without, they come at once.
 */
async function load(chrome: Browser, server: Awaited<ReturnType<typeof serve>>, name: string, face: Typeface, hold = true): Promise<Loaded> {
  const page = await chrome.newPage();
  await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await page.send("Network.enable");
  const held = hold ? server.hold(face) : null;
  await page.send("Page.navigate", { url: `${server.origin}/p/${name}` });
  // the page is there and has asked for its face, and its first paint, with the text in it, is done
  if (held) await settled(() => Promise.resolve(held.asked()), (asked) => asked, 15_000);
  // (the path and the family reach the page as values, never written into code that runs there)
  await settled(() => page.call<boolean>(`(path) => location.pathname === path && performance.getEntriesByType("paint").some((e) => e.name === "first-contentful-paint")`, `/p/${name}`).catch(() => false), (painted) => painted, 15_000);
  await page.call(TWO_FRAMES);
  const before = held ? await facesOf(page.send, "h1.name") : [];
  held?.release();
  // every file the text needs has come: nothing is loading, and the face is there
  await settled(() => page.call<boolean>(`(family) => document.fonts.status === "loaded" && [...document.fonts].some((f) => f.family === family && f.status === "loaded")`, face.family), (done) => done, 15_000);
  await page.call(TWO_FRAMES);
  const arrived = await facesOf(page.send, "h1.name"), bio = await facesOf(page.send, "p.bio");
  const { cls, shifts } = await page.call<{ cls: number; shifts: unknown[] }>(SHIFTS);
  const fonts = page.requests.filter((u) => originOf(u) === server.origin && /^\/fonts\/[^/]+$/.test(new URL(u).pathname)).map((u) => new URL(u).pathname.slice(7));
  const result = { held: before, arrived, bio, cls, shifts, width: await widthHeld(page, face), requests: [...page.requests], fonts, errors: page.logs.filter((l) => /^(error|exception)/i.test(l)) };
  await page.close();
  return result;
}

export async function typefaceChecks({ chrome, check }: { chrome: Browser; check: Check }): Promise<void> {
  // the default face, and the one whose name is set largest (the first, of those with the largest size factor)
  const largest = TYPEFACES.reduce((a, b) => (b.size > a.size ? b : a));
  const faces = [DEFAULT_TYPEFACE, largest];
  const pages = new Map<string, string>(), over = new Map<Typeface, string | null>();
  for (const face of faces) {
    const local = await systemFace(chrome, face);
    over.set(face, local);
    pages.set(faceSlug(face), local ? heldOver(published(face), face, local) : published(face));
    // the control: the same page, its stack without the fallback face, as the text fell back before
    pages.set(`${faceSlug(face)}-unmatched`, published(face).split(`"${face.family} Fallback", `).join(""));
  }
  // Shantell Sans has Latin Extended and Cyrillic files; Patrick Hand has no Cyrillic
  const patrick = TYPEFACES.find((f) => f.family === "Patrick Hand")!;
  for (const face of [DEFAULT_TYPEFACE, patrick]) pages.set(`${faceSlug(face)}-lettered`, published(face, LETTERED));
  const server = await serve(pages);
  // by parsed origin, not by how an address's text begins
  const elsewhere = (r: Loaded) => r.requests.filter((u) => new URL(u).protocol !== "data:" && originOf(u) !== server.origin);
  try {
    for (const face of faces) {
      const r = await load(chrome, server, faceSlug(face), face);
      check(`a page in ${face.family}, rendered for publishing, asks nothing of any origin but its own and for its Latin file alone, and shows its name in its own face`,
        elsewhere(r).length === 0 && same(r.fonts, named(face, ["latin"])) && inFace(r.arrived, face.family) && r.errors.length === 0,
        { requests: r.requests.map((u) => u.replace(server.origin, "")), name: r.arrived, errors: r.errors });
      const unmatched = await load(chrome, server, `${faceSlug(face)}-unmatched`, face);
      const measured = { cls: +r.cls.toFixed(4), width: r.width, withoutFallbackFace: +unmatched.cls.toFixed(4), held: r.held, shifts: r.shifts, unmatchedShifts: unmatched.shifts };
      const local = over.get(face);
      if (!local) {
        noSystemFace(check, "a page rendered for publishing", face, measured);
        continue;
      }
      check(`${face.family}'s file held back, then let go: the name shows in the fallback face (${local}), as wide as its own within half a percent, and then its own, and the layout shift is under ${BUDGET.cls}`,
        inFace(r.held, local) && !inFace(r.held, face.family) && inFace(r.arrived, face.family) && fits(r.width) && r.cls < BUDGET.cls, measured);
    }
    // A Polish name and a Bulgarian bio. Shantell Sans has both subsets: the page asks for the three
    // files, preloaded or not, and nothing else, and draws the name and the bio in Shantell Sans alone.
    const s = await load(chrome, server, `${faceSlug(DEFAULT_TYPEFACE)}-lettered`, DEFAULT_TYPEFACE, false);
    const only = (faces: string[], family: string) => faces.length > 0 && faces.every((n) => isFace(n, family));
    check("a page in Shantell Sans with a Polish name and a Bulgarian bio asks for its Latin, Latin Extended and Cyrillic files and nothing else, and draws both in Shantell Sans alone",
      elsewhere(s).length === 0 && same(s.fonts, named(DEFAULT_TYPEFACE, ["latin", "latin-ext", "cyrillic"])) && only(s.arrived, DEFAULT_TYPEFACE.family) && only(s.bio, DEFAULT_TYPEFACE.family) && s.errors.length === 0,
      { fonts: s.fonts, name: s.arrived, bio: s.bio, errors: s.errors });
    // Patrick Hand has no Cyrillic: the name is in its face alone, and the bio's letters fall back,
    // as they should, past its fallback face, which holds the place of Patrick Hand's own letters
    // alone, to the family's stack. The protocol names a local() face by its system face, so this
    // is told on Windows, where the stack's Segoe Print has the Cyrillic and the fallback face's
    // Arial must not draw it; elsewhere the system's own sans-serif may be Arial itself.
    const p = await load(chrome, server, `${faceSlug(patrick)}-lettered`, patrick, false);
    check("the same page in Patrick Hand asks for its Latin and Latin Extended files alone: the name is in Patrick Hand, and the Bulgarian bio falls back to the family's stack, not to its fallback face, there being no Cyrillic",
      elsewhere(p).length === 0 && same(p.fonts, named(patrick, ["latin", "latin-ext"])) && only(p.arrived, patrick.family) && inFace(p.bio, patrick.family) && !only(p.bio, patrick.family)
      && (process.platform !== "win32" || !inFace(p.bio, patrick.fallbackFace.local)) && p.errors.length === 0,
      { fonts: p.fonts, name: p.arrived, bio: p.bio, errors: p.errors });
  } finally {
    await server.close();
  }
}

/** Which of the given system faces this machine has: text set in one, or else in monospace, is drawn in it. */
async function facesHere(chrome: Browser, families: string[]): Promise<Set<string>> {
  const page = await chrome.newPage();
  const found = new Set<string>();
  for (const family of families) {
    // the family reaches the page as a value, never written into code that runs there; the probe is laid out before it is asked about
    await page.call(`(family) => { const s = document.createElement("span"); s.id = "probe"; s.textContent = "Probe"; s.style.fontFamily = JSON.stringify(family) + ", monospace"; document.body.replaceChildren(s); s.getBoundingClientRect(); }`, family);
    if ((await facesOf(page.send, "#probe")).some((n) => isFace(n, family))) found.add(family);
  }
  await page.close();
  return found;
}
