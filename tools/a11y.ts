// What the accessibility pass's checks share (verify-runtime, verify-edge, verify-studio and
// verify-web; docs/research/a11y-m2.md): axe-core, run where a page is, in the page itself or in
// one of its frames, with axe's default rules; the keyboard, pressed as a person presses it, with
// where the focus is as Chrome tells a screen reader, and whether it shows; what Chrome's
// accessibility tree says of the page; and whether every item of an open menu can be pressed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { repoRoot, type Page } from "./cdp.ts";
import { settled } from "./checks.ts";

/** axe's own file, from the package, run in the page as it is. */
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
/** Where each run's results are kept, as axe gave them: on CI they go up with the screenshots when a check fails. */
const KEPT = join(repoRoot, "tools", "out", "axe");

/**
 * The findings left out, each by its rule and the element it is about, with the reason
 * (docs/research/a11y-m2.md, "Left out"). Nothing else is: no rule is switched off.
 */
const LEFT_OUT = [{
  rule: "label-content-name-mismatch",
  // the desk's cat: the only words in its drawing are its snore, asleep, and its purr, awake
  words: ["z z", "prrr"],
  why: "the cat's words are part of its drawing, not a label (WCAG 2.5.3 is about labels); it is named by what it is and its link, \"Cat: …\"",
}];

/** One finding: the rule, how bad axe says it is, and the elements, by the selector axe gives them. */
export interface AxeFinding { rule: string; impact: string | null; nodes: string[] }

/**
 * Runs axe in the page, or in the child frame at `frame` (as frameEval counts them), and keeps what
 * it gave under tools/out/axe, by `where`. Returns its violations, the ones LEFT_OUT names taken
 * out; what axe could not decide ("incomplete") is printed, to be looked at by hand. Frames are
 * not entered from their parent (iframes: false): each is run where its page is.
 */
export async function axe(page: Page, where: string, frame?: number): Promise<AxeFinding[]> {
  const run = <T>(fn: string, ...args: unknown[]) => (frame === undefined ? page.call<T>(fn, ...args) : page.frameCall<T>(frame, fn, ...args));
  if (!(await run<boolean>(`() => typeof axe === "object"`))) {
    if (frame === undefined) await page.eval(AXE); else await page.frameEval(AXE, frame);
  }
  const r = await run<{ raw: any; violations: AxeFinding[]; incomplete: AxeFinding[]; leftOut: AxeFinding[] }>(`async (leftOut) => {
    // What is on its way somewhere (a menu opening, a colour easing to a new scheme) is read once it
    // is there; what loops for ever is read as it is. Asked again until nothing is on its way: with
    // reduced motion every element has a transition of a millisecond (the theme's rule), and as
    // those running end, others begin in the elements below them, of what those inherit (seen:
    // scrollbar-color, twice more). After one wait alone axe can read a colour that has not arrived.
    const onTheWay = () => document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity);
    const arrived = async () => { for (let going = onTheWay(); going.length; going = onTheWay()) await Promise.all(going.map((a) => a.finished.catch(() => {}))); };
    await Promise.race([arrived(), new Promise((done) => setTimeout(done, 5000))]);
    const raw = await axe.run(document, { iframes: false, resultTypes: ["violations", "incomplete"] });
    // the words drawn in the element: a finding is left out only for the rule named, on an element whose every word is one named
    const words = (target) => { const el = target.length === 1 && document.querySelector(target[0]); return el ? [...el.querySelectorAll("text")].map((t) => t.textContent.trim()) : []; };
    const out = (v, n) => leftOut.some((l) => { const w = words(n.target); return l.rule === v.id && w.length > 0 && w.every((x) => l.words.includes(x)); });
    const brief = (list, keep) => list.map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.filter((n) => keep(v, n)).map((n) => n.target.join(" ") + (n.failureSummary ? "  " + n.failureSummary.split("\\n").slice(1).join(" ").trim() : "")) })).filter((v) => v.nodes.length);
    return { raw: { engine: raw.testEngine, url: raw.url, timestamp: raw.timestamp, violations: raw.violations, incomplete: raw.incomplete },
      violations: brief(raw.violations, (v, n) => !out(v, n)), leftOut: brief(raw.violations, out),
      incomplete: raw.incomplete.map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ") + "  " + [...n.any, ...n.all, ...n.none].map((c) => c.message).join(" ")) })) };
  }`, LEFT_OUT);
  mkdirSync(KEPT, { recursive: true });
  writeFileSync(join(KEPT, `${where.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`), JSON.stringify({ where, ...r.raw, leftOut: r.leftOut }, null, 1));
  // each the first time it comes; every one is in the file kept for its run
  for (const i of r.incomplete) for (const n of i.nodes) {
    if (undecided.has(`${i.rule} ${n}`)) continue;
    undecided.add(`${i.rule} ${n}`);
    console.log(`NOTE  axe could not decide (first in ${where}): ${i.rule} on ${n.slice(0, 240)}`);
  }
  return r.violations;
}
const undecided = new Set<string>();

/** The widths and schemes every surface is run at: a laptop's and a phone's, light and dark. */
export const LOOKS = [{ width: 1440, dark: false }, { width: 1440, dark: true }, { width: 375, dark: false }, { width: 375, dark: true }] as const;

/**
 * Puts the page at one of LOOKS, with reduced motion asked for or not, and gives it two frames and
 * a turn to take it: what listens to a media query is told in a frame (the studio, whose panels
 * become tabs under 900 px and whose Preview makes its frame again), and what it then changes is
 * drawn in the next. A page that draws no frame (one behind another), or is on its way to another
 * address, is not waited for. A phone's scale is left at 1, for the frames in the page (Page.send, cdp.ts).
 */
export async function look(page: Page, { width, dark }: { width: number; dark: boolean }, reduce = true): Promise<void> {
  await page.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height: 812, deviceScaleFactor: 1, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
  await page.call(`() => Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))), new Promise((done) => setTimeout(done, 1000))])`).catch(() => {});
}

/** The element with the focus as a person meets it: its role and name as Chrome's accessibility tree has them, and whether it shows that it has the focus. */
export interface Focused { tag: string; role: string; name: string; shown: boolean; ui: string; /** the child frame it is in, as frameEval counts them, read from the page */ frame?: number }

const KEYS: Record<string, { code: string; vk: number; text?: string }> = {
  Tab: { code: "Tab", vk: 9 }, Enter: { code: "Enter", vk: 13, text: "\r" }, " ": { code: "Space", vk: 32, text: " " }, Escape: { code: "Escape", vk: 27 },
  ArrowDown: { code: "ArrowDown", vk: 40 }, ArrowUp: { code: "ArrowUp", vk: 38 }, ArrowLeft: { code: "ArrowLeft", vk: 37 }, ArrowRight: { code: "ArrowRight", vk: 39 },
  // the studio's keys for the drawing that has the focus: plus and minus resize, the brackets turn it
  "+": { code: "Equal", vk: 187, text: "+" }, "]": { code: "BracketRight", vk: 221, text: "]" },
};

/**
 * Whether the element with the focus shows it: its look (and that of what draws its focus for it:
 * the control after a hidden radio, the box around a bare field, a drawing's ring) with the focus,
 * and without it, differ, each read once a script that draws the focus (a menu's item) has drawn
 * it and transitions have been run to their end. The focus is given back as it was. A drawing on
 * the studio's canvas is chosen when it takes the focus, and the canvas draws the focus as the
 * chosen drawing's box (studio.css, the selection overlay): that box, around it, is what shows it.
 */
const SHOWN = `async () => {
  const el = document.activeElement;
  if (!el || el === document.body || !el.matches(":focus-visible")) return false;
  if (el.matches("#stage [data-layer]")) return !!window.sceneStudio && sceneStudio.store.getSnapshot().sel === el.getAttribute("data-layer") && !!document.querySelector("#stage .ov .ov-box");
  const drawn = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const parts = () => [el, el.nextElementSibling, el.parentElement, el.querySelector(":scope > .ring")].filter(Boolean);
  const read = async () => { await drawn(); document.getAnimations().forEach((a) => a.finish()); return JSON.stringify(parts().map((p) => { const s = getComputedStyle(p);
    return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.strokeDashoffset, s.stroke, s.borderColor, s.backgroundColor, s.textDecorationLine]; })); };
  const focused = await read();
  el.blur();
  const blurred = await read();
  // given back, unless the page has put the focus somewhere else meanwhile (a form's answer moving it to its problem)
  if (document.activeElement === document.body) el.focus();
  await drawn();
  return focused !== blurred;
}`;

/** One node of Chrome's accessibility tree, as a screen reader is given it: its role, its name, and its properties (live, atomic, level, pressed…). */
export interface AxNode { role: string; name: string; props: Record<string, string> }

type Send = (method: string, params?: unknown) => Promise<any>;
const sender = (page: Page, frame?: number): Send => (method, params) => (frame === undefined ? page.send(method, params) : page.frameSend(method, params, frame));
const axNode = (n: any): AxNode => ({ role: n?.role?.value ?? "", name: n?.name?.value ?? "",
  props: Object.fromEntries((n?.properties || []).map((p: any) => [p.name, String(p.value?.value)])) });
/** The node of a DOM node, by its backend id, as Chrome's accessibility tree has it. */
const axOfNode = async (send: Send, backendNodeId: number) => axNode((await send("Accessibility.getPartialAXTree", { backendNodeId, fetchRelatives: false })).nodes[0]);

/** The first element that matches `selector`, in the page (or the frame), as Chrome's accessibility tree has it; null when nothing matches. */
export async function axOf(page: Page, selector: string, frame?: number): Promise<AxNode | null> {
  const send = sender(page, frame);
  await send("DOM.enable");
  const { root } = await send("DOM.getDocument", { depth: 0 });
  // the selector goes as a value of the protocol, never into code that runs in the page
  const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) return null;
  return axOfNode(send, (await send("DOM.describeNode", { nodeId })).node.backendNodeId);
}

/** Chrome's accessibility tree of the page (or the frame), without the nodes it ignores. */
export async function tree(page: Page, frame?: number): Promise<AxNode[]> {
  const send = sender(page, frame);
  await send("Accessibility.enable");
  return (await send("Accessibility.getFullAXTree")).nodes.filter((n: any) => !n.ignored).map(axNode);
}

/** The keyboard on a page, with what has the focus read in the page, or in its child frame at `frame` (as frameEval counts them). */
export function keys(page: Page, frame?: number) {
  const send = sender(page, frame);
  /** A key pressed and let go, with Shift held when asked; the keys go to the page, which gives them to the frame with the focus. */
  async function press(key: keyof typeof KEYS, shift = false) {
    const k = KEYS[key]!;
    const common = { key, code: k.code, windowsVirtualKeyCode: k.vk, modifiers: shift ? 8 : 0 };
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...common, ...(k.text ? { text: k.text } : {}) });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...common });
  }
  /** Text typed a key at a time: into the field with the focus, or a choice's first letters into a list. */
  async function type(text: string) {
    for (const ch of text) {
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
    }
  }
  /**
   * The element with the focus: what Chrome would tell a screen reader of it, and whether it shows
   * that it has the focus. In a frame (the studio's Preview, a card of the scene picker), the one in
   * the frame that has the focus, with `frame` its index.
   */
  async function focused(): Promise<Focused> {
    const { result } = await send("Runtime.evaluate", { expression: "document.activeElement" });
    const { node } = await send("DOM.describeNode", { objectId: result.objectId });
    void send("Runtime.releaseObject", { objectId: result.objectId }).catch(() => {});
    if (frame === undefined && node.nodeName === "IFRAME") {
      for (let i = 0; i < page.frameCount(); i++) {
        if (!(await page.frameCall<boolean>(i, `() => document.hasFocus() && document.activeElement !== document.body`).catch(() => false))) continue;
        return { ...(await keys(page, i).focused()), frame: i };
      }
    }
    const ax = await axOfNode(send, node.backendNodeId);
    const call = <T>(fn: string) => (frame === undefined ? page.call<T>(fn) : page.frameCall<T>(frame, fn));
    const ui = await call<string>(`() => { const a = document.activeElement; return (a.dataset && (a.dataset.ui || a.dataset.k)) || a.id || ""; }`);
    return { tag: node.nodeName.toLowerCase(), role: ax.role, name: ax.name, shown: await call<boolean>(SHOWN), ui };
  }
  /**
   * What has the focus once it has come to rest after a key. On its way into a frame's page or out
   * of one (a page in a process of its own), the focus is for a moment on the body, or on the
   * frame's element with nothing in the frame focused yet. Either reading is taken again, for a
   * second at most, and stands if it is still so: the focus has left the page, or the frame has
   * nothing to give it to. A walk that read the body in that moment ended at the frame's door.
   */
  const atRest = () => settled(focused, (f) => f.tag !== "body" && f.tag !== "iframe", 1000);
  /**
   * Tab, and Tab again, from where the focus is, until it leaves the page (or comes back to where it
   * started), at most `max` times: each stop as `focused` says it, at rest.
   */
  async function walk(max = 150): Promise<Focused[]> {
    const stops: Focused[] = [];
    const id = (f: Focused) => `${f.tag} ${f.ui} ${f.role} ${f.name}`;
    for (let i = 0; i < max; i++) {
      await press("Tab");
      const f = await atRest();
      if (f.tag === "body" || (stops.length > 1 && id(f) === id(stops[0]!))) break;
      stops.push(f);
    }
    return stops;
  }
  /** Tab (or Shift+Tab) until the control `to` (by its data-ui, data-k or id), or the one `to` says yes to, has the focus: what has it then. */
  async function tabTo(to: string | ((f: Focused) => boolean), back = false): Promise<Focused> {
    const is = typeof to === "string" ? (f: Focused) => f.ui === to : to;
    let f = await focused();
    for (let i = 0; i < 80 && !is(f); i++) { await press("Tab", back); f = await atRest(); }
    return f;
  }
  return { press, type, focused, walk, tabTo };
}

/** The stops of a walk that are not named, or do not show that they have the focus, as lines to read. */
export function unclear(stops: Focused[]): string[] {
  return stops.filter((f) => !f.name.trim() || !f.shown).map((f) => `${f.tag}[${f.ui}] ${f.role} "${f.name}"${f.shown ? "" : " (focus not shown)"}`);
}

/**
 * axe at each of LOOKS, in the page and, when `frame` gives one, in that frame, where its page is
 * (once its runtime has run); what it finds goes into `found`, by state and look. Each look is read
 * once what it changes has settled (the layout, the frames a narrow screen makes again, each
 * attached to Chrome a moment after it is made). Back at 1440 px, light, after, and settled there
 * the same, its frame's runtime run: what comes next (a walk by the keyboard into that frame) meets
 * the page at rest.
 */
export async function axeLooks(page: Page, where: string, found: Record<string, AxeFinding[]>, frame?: () => number): Promise<void> {
  const settledAt = async () => {
    await settled(() => page.eval<string>(`innerWidth + " " + document.documentElement.scrollWidth + " " + document.querySelectorAll("iframe").length`), (now, before) => now === before, 3000);
    if (frame) await settled(() => Promise.resolve(page.frameCount()), (now, before) => now > 0 && now === before, 5000);
  };
  // The frame at `f` once Chrome has attached it, which comes a moment after its element is made (a
  // scene card's, in a process of its own, was seen to come later than settledAt waits), and its
  // page's runtime has run; false when it is not there to be read.
  const ran = async (f: number) => {
    if (!(await settled(() => Promise.resolve(page.frameCount() > f), (there) => there, 10_000))) return false;
    await page.frameCall(f, `async () => { for (let i = 0; i < 50 && !document.documentElement.dataset.boil; i++) await new Promise((r) => setTimeout(r, 100)); }`);
    return true;
  };
  for (const l of LOOKS) {
    await look(page, l);
    const at = `${where} ${l.width} ${l.dark ? "dark" : "light"}`;
    await settledAt();
    const v = await axe(page, at);
    if (v.length) found[at] = v;
    if (!frame) continue;
    const f = frame();
    // a frame that never came is a finding of its own, not the end of the run
    if (!(await ran(f))) { found[`${at} frame`] = [{ rule: "the frame's page was not there to be read", impact: null, nodes: [`frame ${f}; ${page.frameCount()} attached`] }]; continue; }
    const fv = await axe(page, `${at} frame`, f);
    if (fv.length) found[`${at} frame`] = fv;
  }
  await look(page, LOOKS[0]);
  await settledAt();
  if (frame) await ran(frame());
}

/**
 * The items of the open menu that cannot be pressed, or are not whole: what the page has at an
 * item's centre, and just inside the middle of each of its edges (a row cut in half by a clipped
 * list still has its centre), is the item or something in it; or the item is named, with what is
 * there instead (the zoom bar, a panel; nothing, off the screen). The studio's lists do not
 * scroll: an item is where it is drawn, and nothing is scrolled to find it, which would move the
 * list with its button.
 */
export const UNPRESSABLE = `() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].flatMap((item) => {
  const r = item.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const points = [[cx, cy], [cx, r.top + 2], [cx, r.bottom - 2], [r.left + 2, cy], [r.right - 2, cy]];
  for (const [x, y] of points) {
    const at = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
    if (at && item.contains(at)) continue;
    // the item's own words, without those of a drawing in its picture (the cat's "z z")
    const words = item.cloneNode(true);
    words.querySelectorAll("svg").forEach((s) => s.remove());
    const name = words.textContent.trim();
    const there = at && at.closest("[class]");
    return [name + " (" + (there ? there.tagName.toLowerCase() + "." + [...there.classList].join(".") : at ? at.tagName.toLowerCase() : "off the screen") + ")"];
  }
  return [];
})`;
