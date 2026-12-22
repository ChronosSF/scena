// The theme's typeface, Inter, as the web app serves it to its own pages: from its own files at
// /fonts/, as it serves the curated faces' (docs/adr/0012-self-hosted-typefaces.md), and from no
// other origin. Each page is opened cold, in a browser of its own, with Inter's Latin file held
// back at the browser until the page has painted, then let go. The page asks nothing of any origin
// but the app's own; its text is drawn in the fallback face (a system face sized to Inter) and then
// in Inter, at weights Inter's files have; and the layout shift when Inter arrives, summed as
// Lighthouse sums it, stays under the plan's budget (§8.1, BUDGET.cls). The same page without the fallback face,
// its rule taken out of the document, is measured beside it, for comparison. Run by
// tools/verify-web.ts.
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
}
const STUDIO: Place = { name: "the studio", path: "/studio", ready: `[data-ui="more"]`, text: ".empty-title" };
const HOME: Place = { name: "the landing page", path: "/", ready: "main h1", text: "main h1" };
const SIGN_IN: Place = { name: "the sign-in page", path: "/sign-in", ready: "#email", text: `label[for="email"]` };

/** The weights the interface's text is set in: of every element with text of its own, or a field, in the theme's face. */
const WEIGHTS = `(family) => [...new Set([...document.querySelectorAll("body *")]
  .filter((el) => el.matches("input, textarea, button") || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
  .map((el) => getComputedStyle(el)).filter((s) => s.fontFamily.replace(/"/g, "").startsWith(family + ",")).map((s) => Number(s.fontWeight)))].sort((a, b) => a - b)`;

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
  /** whether the document that arrived had the fallback face's rule, to be changed; true when nothing was to change */
  taken: boolean;
}

/**
 * Opens a place cold at `width`, Inter's Latin file held back at the browser (the Fetch domain)
 * until the page has painted, then let go. `rule`: what the document's fallback rule is changed to
 * as it arrives, when it is not to be as it was sent: "" for the control, the text falling back to
 * the stack as before.
 */
async function load(chrome: Browser, origin: string, place: Place, width: number, rule = FALLBACK_RULE): Promise<Loaded> {
  const context = await chrome.newContext();
  let off = () => {};
  try {
    const page: Page = await chrome.newPage(context);
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: width < 768 ? 812 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    await page.send("Network.enable");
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
    const from = await page.call<number>(`() => performance.now()`);
    released = true;
    for (const id of held.splice(0)) await page.send("Fetch.continueRequest", { requestId: id });
    // nothing is loading, and Inter is there (the family reaches the page as a value)
    await settled(() => page.call<boolean>(`(family) => document.fonts.status === "loaded" && [...document.fonts].some((f) => f.family === family && f.status === "loaded")`, THEME_FACE.family).catch(() => false), (done) => done, 15_000);
    await page.call(TWO_FRAMES);
    const arrived = await facesOf(page.send, place.text);
    const after = await page.call<{ cls: number; shifts: unknown[] }>(SHIFTS, from);
    const whole = await page.call<{ cls: number; shifts: unknown[] }>(SHIFTS);
    const weights = await page.call<number[]>(WEIGHTS, THEME_FACE.family);
    // by parsed origin, not by how an address's text begins; data: and blob: are this page's own
    const own = (u: string) => /^(data|blob):$/.test(new URL(u).protocol) || originOf(u) === origin;
    return {
      held: before, arrived, shift: +after.cls.toFixed(4), cls: +whole.cls.toFixed(4), shifts: whole.shifts, width: await widthHeld(page, THEME_FACE), weights, taken,
      elsewhere: page.requests.filter((u) => !own(u)),
      inter: [...new Set(page.requests.filter((u) => originOf(u) === origin && INTER_FILES.includes(new URL(u).pathname.slice(7))).map((u) => new URL(u).pathname.slice(7)))],
      errors: page.logs.filter((l) => /^(error|exception)/i.test(l)),
    };
  } finally {
    off();
    await chrome.closeContext(context);
  }
}

export async function themeFaceChecks({ chrome, origin, signIn, check }: { chrome: Browser; origin: string; signIn: boolean; check: Check }): Promise<void> {
  // The system face the text is held in here. With none, it is held in the machine's own face, which
  // is not ours to measure: the shift is printed, and neither it nor the held face is checked.
  const local = await systemFace(chrome, THEME_FACE);
  const rule = local ? heldOver(FALLBACK_RULE, THEME_FACE, local) : FALLBACK_RULE;
  for (const place of [STUDIO, HOME, ...(signIn ? [SIGN_IN] : [])]) {
    const widths: Record<string, unknown> = {};
    let ok = true;
    for (const width of [375, 1440]) {
      const r = await load(chrome, origin, place, width);
      // The page as it is served, and, where its fallback face's system face is not here, once more over
      // what stands in for that: a document changed on its way is a stranger's to Chrome, which then
      // refuses the landing page's framed desk its typeface from this machine, so what the page asks
      // for and logs is read of the first alone.
      const held = rule === FALLBACK_RULE ? r : await load(chrome, origin, place, width, rule);
      const bare = await load(chrome, origin, place, width, "");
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
  }
}
