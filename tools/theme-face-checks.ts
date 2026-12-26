// The theme's typeface, Inter, as the web app serves it to its own pages: from its own files at
// /fonts/, as it serves the curated faces' (docs/adr/0012-self-hosted-typefaces.md), and from no
// other origin. Each page is opened cold, in a browser of its own, with Inter's Latin file held
// back at the browser until the page has painted, then let go. The page asks nothing of any origin
// but the app's own; its text is drawn in the fallback face (a system face sized to Inter) and then
// in Inter, at weights Inter's files have; and the layout shift when Inter arrives, summed as
// Lighthouse sums it, stays under the plan's budget (§8.1, BUDGET.cls). The same page without the fallback face,
// its rule taken out of the document, is measured beside it, for comparison. And in the studio's top
// bar nothing moves by more than 3 px as Inter arrives (sheet AL): on the empty canvas of a first
// visit here, and signed in from tools/account-checks.ts (barStaysChecks). Run by tools/verify-web.ts.
import { fontFaces } from "@scena/renderer";
import { fontFile } from "@scena/scene";
import { THEME_FACE, THEME_LATIN } from "@scena/studio/fonts";
import type { Browser, Page } from "./cdp.ts";
import { BUDGET, changeDocument, facesOf, isFace, originOf, settled } from "./checks.ts";
import { SHIFTS, TWO_FRAMES, fits, heldOver, noSystemFace, systemFace, widthHeld } from "./typeface-checks.ts";

type Check = (label: string, ok: boolean, detail?: unknown) => void;

const INTER_FILES = THEME_FACE.files.map((f) => fontFile(THEME_FACE, f));
/** The fallback face's rule as the layout writes it, the last of the theme's face's rules: the control takes it out, and a machine without its system face has it over what stands in for that. */
const RULES = fontFaces(THEME_FACE, "/fonts/");
const FALLBACK_RULE = RULES.slice(RULES.lastIndexOf("@font-face"));

interface Place {
  name: string;
  path: string;
  /** what is on screen once the page has painted what it shows first */
  ready: string;
  /** an element whose text is the interface's */
  text: string;
  /** what holds the elements whose places are read before Inter arrives and after */
  still?: string;
}
const STUDIO: Place = { name: "the studio", path: "/studio", ready: `[data-ui="more"]`, text: ".empty-title", still: ".bar" };
/** The studio as someone signed in has it whose page the account keeps, once it says Saved. */
const SIGNED_IN: Place = { ...STUDIO, ready: `.bar:has([data-ui="publish"]) [data-saving="saved"]`, text: '[data-ui="export"] span' };
/** How far anything in the studio's top bar may move as Inter arrives, in px (sheet AL). */
const BAR_MOVES = 3;
const HOME: Place = { name: "the landing page", path: "/", ready: "main h1", text: "main h1" };
const SIGN_IN: Place = { name: "the sign-in page", path: "/sign-in", ready: "#email", text: `label[for="email"]` };

/** The weights the interface's text is set in: of every element with text of its own, or a field, in the theme's face. */
const WEIGHTS = `(family) => [...new Set([...document.querySelectorAll("body *")]
  .filter((el) => el.matches("input, textarea, button") || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
  .map((el) => getComputedStyle(el)).filter((s) => s.fontFamily.replace(/"/g, "").startsWith(family + ",")).map((s) => Number(s.fontWeight)))].sort((a, b) => a - b)`;

/** Each element in `within`, by a name for it, and where its left and top edges are. */
const PLACES = `(within) => [...document.querySelectorAll(within + " *")].filter((e) => !e.ownerSVGElement).map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.ui || e.className || e.tagName, r.left, r.top]; })`;
type Places = [string, number, number][];
/** What moved furthest, and how far, in px: null where nothing was read, or not the same elements. */
const furthest = (before: Places, after: Places): { by: number; what: string } | null => (!before.length || before.map(([n]) => n).join() !== after.map(([n]) => n).join() ? null
  : before.map(([what, x, y], i) => ({ by: +Math.max(Math.abs(after[i]![1] - x), Math.abs(after[i]![2] - y)).toFixed(2), what: String(what) })).reduce((a, b) => (b.by > a.by ? b : a)));

interface Loaded {
  /** the faces the place's text was drawn in while Inter's file was held, and once it arrived */
  held: string[];
  arrived: string[];
  /** the shift from Inter's arrival on, and the page's whole, as Lighthouse sums them */
  shift: number;
  cls: number;
  shifts: unknown[];
  /** how wide the fallback face sets the sample, over Inter itself (widthHeld) */
  width: number;
  weights: number[];
  /** the requests to any other origin; Inter's files asked of this one, by name; the console's errors */
  elsewhere: string[];
  inter: string[];
  errors: string[];
  /** what moved furthest of the place's `still` as Inter arrived */
  moved: ReturnType<typeof furthest>;
  /** whether the document that arrived had the fallback face's rule, to be changed; true when nothing was to change */
  taken: boolean;
}

/**
 * Opens a place cold at `width`, Inter's Latin file held back at the browser (the Fetch domain)
 * until the page has painted, then let go. `rule`: what the document's fallback rule is changed to
 * as it arrives, when it is not to be as it was sent: "" for the control, the text falling back to
 * the stack as before. `someone`: the browser of a person signed in, which is left open, and whose
 * own copy of Inter is not used.
 */
async function load(chrome: Browser, origin: string, place: Place, width: number, rule = FALLBACK_RULE, someone?: string): Promise<Loaded> {
  const context = someone ?? await chrome.newContext();
  const page: Page = await chrome.newPage(context);
  let off = () => {};
  try {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: width < 768 ? 812 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    await page.send("Network.enable");
    if (someone) await page.send("Network.setCacheDisabled", { cacheDisabled: true });
    const held: string[] = [];
    let released = false, taken = rule === FALLBACK_RULE;
    off = page.on("Fetch.requestPaused", (p) => {
      if (p.responseStatusCode === undefined) {
        // Inter's file: held until let go, and any later request for it let through
        if (released) void page.send("Fetch.continueRequest", { requestId: p.requestId }).catch(() => {}); // the page may have gone
        else held.push(p.requestId);
        return;
      }
      // the document: its fallback rule changed, the rest as it was
      void changeDocument(page, p, (html) => { taken = html.includes(FALLBACK_RULE); return html.replace(FALLBACK_RULE, () => rule); })
        .catch(() => {}); // the page may have gone; a document left unanswered fails the check by itself
    });
    await page.send("Fetch.enable", { patterns: [
      { urlPattern: `${origin}/fonts/${THEME_LATIN}`, requestStage: "Request" },
      ...(rule !== FALLBACK_RULE ? [{ urlPattern: `${origin}${place.path}`, resourceType: "Document", requestStage: "Response" }] : []),
    ] });
    await page.send("Page.navigate", { url: origin + place.path });
    // the page has asked for Inter, and its first paint, with the text in it, is done
    await settled(() => Promise.resolve(held.length > 0), (asked) => asked, 15_000);
    // (the selector reaches the page as a value, never written into code that runs there)
    await settled(() => page.call<boolean>(`(ready) => !!document.querySelector(ready) && performance.getEntriesByType("paint").some((e) => e.name === "first-contentful-paint")`, place.ready).catch(() => false), (painted) => painted, 20_000);
    await page.call(TWO_FRAMES);
    const before = await facesOf(page.send, place.text);
    // read until two readings agree: the studio goes on settling for a moment after it has painted
    const places = () => (place.still ? settled(() => page.call<Places>(PLACES, place.still), (now, was) => JSON.stringify(now) === JSON.stringify(was)) : Promise.resolve([]));
    const heldAt = await places();
    const from = await page.call<number>(`() => performance.now()`);
    released = true;
    for (const id of held.splice(0)) await page.send("Fetch.continueRequest", { requestId: id });
    // nothing is loading, and Inter is there (the family reaches the page as a value)
    await settled(() => page.call<boolean>(`(family) => document.fonts.status === "loaded" && [...document.fonts].some((f) => f.family === family && f.status === "loaded")`, THEME_FACE.family).catch(() => false), (done) => done, 15_000);
    await page.call(TWO_FRAMES);
    const arrived = await facesOf(page.send, place.text), moved = furthest(heldAt, await places());
    const after = await page.call<{ cls: number; shifts: unknown[] }>(SHIFTS, from);
    const whole = await page.call<{ cls: number; shifts: unknown[] }>(SHIFTS);
    const weights = await page.call<number[]>(WEIGHTS, THEME_FACE.family);
    // by parsed origin, not by how an address's text begins; data: and blob: are this page's own
    const own = (u: string) => /^(data|blob):$/.test(new URL(u).protocol) || originOf(u) === origin;
    return {
      held: before, arrived, shift: +after.cls.toFixed(4), cls: +whole.cls.toFixed(4), shifts: whole.shifts, width: await widthHeld(page, THEME_FACE), weights, moved, taken,
      elsewhere: page.requests.filter((u) => !own(u)),
      inter: [...new Set(page.requests.filter((u) => originOf(u) === origin && INTER_FILES.includes(new URL(u).pathname.slice(7))).map((u) => new URL(u).pathname.slice(7)))],
      errors: page.logs.filter((l) => /^(error|exception)/i.test(l)),
    };
  } finally {
    off();
    if (someone) await page.close(); else await chrome.closeContext(context);
  }
}

/**
 * The system face the text is held in here, and the fallback face's rule over it. With none, it is held
 * in the machine's own face, which is not ours to measure: what is measured is printed, and neither the
 * shift nor the held face is checked.
 */
async function heldHere(chrome: Browser): Promise<{ local: string | null; rule: string }> {
  const local = await systemFace(chrome, THEME_FACE);
  return { local, rule: local ? heldOver(FALLBACK_RULE, THEME_FACE, local) : FALLBACK_RULE };
}

/** The studio's top bar as Inter arrives, by what moved furthest at each width (sheet AL). */
function barStays(check: Check, who: string, local: string | null, moved: Record<string, Loaded["moved"]>): void {
  if (!local) return noSystemFace(check, `the studio's top bar, ${who}`, THEME_FACE, moved);
  check(`the studio's top bar, ${who}, Inter's Latin file held back until it has painted and then let go: from the fallback face (${local}) to Inter nothing in it moves by more than ${BAR_MOVES} px`,
    Object.values(moved).every((m) => !!m && m.by <= BAR_MOVES), moved);
}

/** The same for someone signed in, whose page the account keeps and whose links are filled in, in the browser of theirs `someone`: at 1440 px, where the bar has the most words, the account's address among them. */
export async function barStaysChecks({ chrome, origin, check, someone }: { chrome: Browser; origin: string; check: Check; someone: string }): Promise<void> {
  const { local, rule } = await heldHere(chrome), r = await load(chrome, origin, SIGNED_IN, 1440, rule, someone);
  const inFace = (names: string[], family: string) => names.length > 0 && names.every((n) => isFace(n, family));
  barStays(check, "signed in", local, { 1440: r.taken && (!local || inFace(r.held, local)) && inFace(r.arrived, THEME_FACE.family) ? r.moved : null });
}

export async function themeFaceChecks({ chrome, origin, signIn, check }: { chrome: Browser; origin: string; signIn: boolean; check: Check }): Promise<void> {
  const { local, rule } = await heldHere(chrome);
  for (const place of [STUDIO, HOME, ...(signIn ? [SIGN_IN] : [])]) {
    const widths: Record<string, unknown> = {}, moved: Record<string, Loaded["moved"]> = {};
    let ok = true;
    for (const width of [375, 1440]) {
      const r = await load(chrome, origin, place, width);
      // The page as it is served, and, where its fallback face's system face is not here, once more over
      // what stands in for that: a document changed on its way is a stranger's to Chrome, which then
      // refuses the landing page's framed desk its typeface from this machine, so what the page asks
      // for and logs is read of the first alone.
      const held = rule === FALLBACK_RULE ? r : await load(chrome, origin, place, width, rule);
      const bare = await load(chrome, origin, place, width, "");
      moved[width] = held.moved;
      // Latin text asks for Inter's Latin file alone: each rule has its subset's range
      ok &&= r.elsewhere.length === 0 && r.inter.join() === THEME_LATIN && r.errors.length === 0
        && r.arrived.length > 0 && r.arrived.every((n) => isFace(n, THEME_FACE.family))
        && r.weights.length > 0 && r.weights.every((w) => THEME_FACE.weights.includes(w)) && held.taken && bare.taken
        && (!local || (held.held.length > 0 && held.held.every((n) => isFace(n, local)) && held.arrived.every((n) => isFace(n, THEME_FACE.family)) && fits(held.width) && held.shift < BUDGET.cls));
      widths[width] = { shift: held.shift, withoutFallbackFace: bare.shift, cls: held.cls, width: held.width, held: held.held, arrived: r.arrived, weights: r.weights,
        elsewhere: r.elsewhere, inter: r.inter, errors: r.errors, ...(held.shift >= BUDGET.cls || held.cls >= BUDGET.cls ? { shifts: held.shifts } : {}) };
    }
    if (!local) noSystemFace(check, place.name, THEME_FACE, widths);
    check(`${place.name}, cold, Inter's Latin file held back until it has painted and then let go, at 375 and 1440 px: nothing asked of any origin but this one, and of Inter's files the Latin one alone; the text ${local ? `in the fallback face (${local}), as wide as Inter within half a percent, and ` : ""}then in Inter, at weights Inter's files have${local ? `; the layout shift as Inter arrives under ${BUDGET.cls}` : ""}`,
      ok, widths);
    if (place.still) barStays(check, "on the empty canvas of a first visit", local, moved);
  }
}
