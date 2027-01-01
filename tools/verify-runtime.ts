// Drives the built demo-desk.html (opened from file://) in headless Chrome to check every
// branch of the page runtime's boil control (development plan section 8.2): capability
// gate, lite mode, slow-frame fallback, Save-Data, reduced motion, offscreen, hidden tab
// and the 45 s idle pause. Then demo-frames.html for frame-flip animation (ADR 0002): frames
// flip, hold frame 1 for reduced motion and Save-Data, and pause with the boil. Then a page rendered
// for publishing, served with its typefaces from one origin (tools/typeface-checks.ts), and its
// accessibility (axe in every palette and state, the keyboard alone, Chrome's accessibility tree,
// reduced motion: docs/research/a11y-m2.md); the link preview image against sheet K as Chrome
// draws the sheet's card (tools/card-checks.ts); and a published page's beacons, its view, its
// clicks and its load's times, taken by the server where it is served, and what sends none (plan
// §6.4, §9.2). Run `pnpm build` first.
//
// Nothing here is decided by how busy the machine is (docs/adr/0029-checks-side-by-side.md). The
// runtime's gate times frames by the page's own clock; the pages that check what it then does are
// given one that moves on by the same time at every frame (`frame`), and what a seed change really
// costs is measured in processor time (workPerChange).
//   pnpm verify:runtime          its groups side by side (tools/side-by-side.ts)
//   pnpm verify:runtime boil     one of them
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { renderPage, type RenderOptions } from "@scena/renderer";
import type { PageDocument } from "@scena/scene";
import { CLICK_PATH, TIMES_PATH, VIEW_PATH } from "@scena/scene/beacon";
import { DESK_SCENE, PIA_PAGE, framesDemo } from "@scena/scenes";
import { notPlaced } from "@scena/scenes/testing";
import { LOOKS, axe, axOf, keys, look, tree, type AxeFinding } from "./a11y.ts";
import { launch, repoRoot, sleep, type Page } from "./cdp.ts";
import { answerAway, drawingInFrame, hide, input, lcpSeen, settled } from "./checks.ts";
import { serve, typefaceChecks } from "./typeface-checks.ts";
import { cardChecks } from "./card-checks.ts";
import { sideBySide } from "./side-by-side.ts";

const distPath = (f: string) => join(dirname(fileURLToPath(import.meta.url)), "..", "apps/studio/dist", f);
const dist = (f: string) => pathToFileURL(distPath(f)).href;
const url = dist("demo-desk.html"), framesUrl = dist("demo-frames.html");
// the first process goes no further than this call; from here on, this is one group's
const { group, check, end } = await sideBySide(["boil", "a11y", "published"]);
const chrome = await launch({ fileAccess: false });
if (group === "a11y") {
  await a11yChecks(); // docs/research/a11y-m2.md
  await chrome.close();
  await end();
}
if (group === "published") {
  await typefaceChecks({ chrome, check }); // a published page's typefaces, from its own origin
  await cardChecks({ chrome, check }); // the link preview image against sheet K, as Chrome draws the sheet's card
  await beaconChecks(); // a published page's beacons and its load's times (plan §6.4, §9.2)
  await chrome.close();
  await end();
}

// From here on, the group "boil".
interface State { boil?: string; ms?: string; lite?: string; octaves: string; seed: string }
const STATE = `(() => { const d = document.documentElement.dataset, t = [...document.querySelectorAll("filter.boil feTurbulence")];
  return { boil: d.boil, ms: d.boilMs, lite: d.lite, octaves: t[0].getAttribute("numOctaves"), seed: t[0].getAttribute("seed") }; })()`;

/**
 * `frame`: how long each frame takes by the page's own clock, whatever it takes on this machine; or,
 * with `slowFrames`, the machine's own clock, each frame kept busy that long by the page.
 */
interface Fresh { cores?: number; memory?: number; saveData?: boolean; reduce?: string; frame?: number; slowFrames?: number; clock?: boolean; height?: number; page?: string }
async function fresh({ cores, memory, saveData, reduce = "no-preference", frame = 16.7, slowFrames, clock, height = 812, page: target = url }: Fresh = {}): Promise<Page> {
  const page = await chrome.newPage();
  await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height, deviceScaleFactor: 2, mobile: true });
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce }] });
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (cores) await page.send("Emulation.setHardwareConcurrencyOverride", { hardwareConcurrency: cores });
  let pre = "";
  if (memory) pre += `Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => ${memory} });`;
  if (saveData) pre += `Object.defineProperty(Navigator.prototype, "connection", { get: () => ({ saveData: true }) });`;
  if (slowFrames) pre += `{ const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => raf((t) => { const end = performance.now() + ${slowFrames}; while (performance.now() < end); cb(t); }); }`;
  // the callbacks of one frame are given one time, as the browser gives them one
  else pre += `{ const raf = window.requestAnimationFrame.bind(window); let at = 0, last = -1; window.requestAnimationFrame = (cb) => raf((t) => { if (t !== last) { last = t; at += ${frame}; } cb(at); }); performance.now = () => at; }`;
  if (clock) pre += `{ const now = Date.now.bind(Date); let skew = 0; Date.now = () => now() + skew; window.__advance = (ms) => { skew += ms; }; }`;
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: pre });
  await page.goto(target, 0);
  // the gate has decided: a page still timing its frames, or waiting to time them again, says so
  await settled(() => page.eval<string | undefined>(`document.documentElement.dataset.boil`), (b) => !!b && b !== "measuring", 15_000);
  return page;
}
/** Every seed the drawing is drawn with over `ms`, and on until there are `want` of them, or five seconds have passed. */
const seedsOver = async (page: Page, ms: number, want = 0) => {
  const seen = new Set<string>(), from = Date.now();
  for (let past = 0; past < ms || (seen.size < want && past < 5000); past = Date.now() - from) { seen.add((await page.eval<State>(STATE)).seed); await sleep(50); }
  return [...seen].sort();
};
/** The page's state once the boil is as `boil` says, or as it is after five seconds. */
const boilIs = (page: Page, boil: string) => settled(() => page.eval<State>(STATE), (s) => s.boil === boil);

/**
 * The most a seed change may cost, in ms of processor time: a quarter of the 150 ms between two of
 * them, which is the plan's "CPU busy < 25 percent while boiling" (§8.1). It is under the 40 ms a frame
 * may take before the runtime's gate stops the boil, which a frame's whole work, one core doing all of
 * it, therefore never reaches.
 */
const WORK_MS = 0.25 * DESK_SCENE.effects.boil.intervalMs;
/**
 * What a seed change costs this page, in ms of processor time: 60 of them, each drawn before the next,
 * on a page as fresh() opens it, its own boil held by reduced motion so that these are the only ones.
 */
async function workPerChange(how: Fresh): Promise<number> {
  const page = await fresh({ ...how, reduce: "reduce" }), N = 60;
  const from = await chrome.cpuTime();
  await page.call(`async (n, seeds) => { const t = [...document.querySelectorAll("filter.boil feTurbulence")];
    for (let i = 0; i < n; i++) { t.forEach((x) => x.setAttribute("seed", String(seeds[i % seeds.length]))); await new Promise((r) => requestAnimationFrame(r)); } }`, N, [2, 7, 13]);
  const work = (await chrome.cpuTime()) - from;
  await page.close();
  return Math.round((work / N) * 10) / 10;
}

// 1. capable device, its frames of 39 ms just under the gate's 40
let p = await fresh({ cores: 8, memory: 8, frame: 39 });
await sleep(1200); // not a wait for something to happen: time for an error that should not come
let s = await p.eval<State>(STATE);
const logs = p.logs.filter((l) => /^(error|exception)/i.test(l));
check("page loads from file:// with a clean console (no CSP violations)", logs.length === 0, logs);
const seeds = await seedsOver(p, 900, 3);
await p.close();
let work = await workPerChange({ cores: 8, memory: 8 });
check(`capable device boils with 2 octaves and 3 seeds, at frames of 39 ms as at any under 40; and a seed change costs it under ${WORK_MS} ms of processor time, a quarter of the time to the next`,
  s.boil === "on" && !s.lite && s.octaves === "2" && Number(s.ms) === 39 && seeds.length === 3 && work > 0 && work < WORK_MS, { ...s, seeds, work });

// 2. lite mode: 4 cores and 4 GB
p = await fresh({ cores: 4, memory: 4, frame: 39 });
s = await p.eval<State>(STATE);
const liteSeeds = await seedsOver(p, 1200, 2);
await p.close();
work = await workPerChange({ cores: 4, memory: 4 });
check(`4 cores + 4 GB starts in lite mode: 1 octave, 2 seeds, at the same frames; and a seed change costs it under ${WORK_MS} ms of processor time too`,
  s.boil === "on" && s.lite === "1" && s.octaves === "1" && liteSeeds.length === 2 && work > 0 && work < WORK_MS, { ...s, seeds: liteSeeds, work });

// 3. slow frames: the gate measures five seed changes, retries once after 2 s, then goes static
p = await fresh({ cores: 8, memory: 8, slowFrames: 55 });
s = await p.eval<State>(STATE);
const staticSeeds = await seedsOver(p, 600);
check("average frame over 40 ms leaves the scene static", s.boil === "static" && Number(s.ms) > 40 && staticSeeds.length === 1, { ...s, seeds: staticSeeds });
await p.close();

// 4. Save-Data
p = await fresh({ saveData: true });
s = await p.eval<State>(STATE);
check("Save-Data disables the boil", s.boil === "static" && !s.ms, s);
await p.close();

// 5. reduced motion
p = await fresh({ reduce: "reduce" });
s = await p.eval<State>(STATE);
check("prefers-reduced-motion keeps lines still", s.boil !== "on" && (await seedsOver(p, 500)).length === 1, s);
await p.close();

// 6. offscreen: scroll the drawing out of view, then back
p = await fresh({ height: 420 });
await p.eval(`window.scrollTo(0, document.body.scrollHeight)`);
const off = await boilIs(p, "paused");
await p.eval(`window.scrollTo(0, 0)`);
const back = await boilIs(p, "on");
check("pauses when the scene scrolls out of view, resumes when back", off.boil === "paused" && back.boil === "on", { off: off.boil, back: back.boil });
await p.close();

// 7. hidden tab
p = await fresh();
await p.send("Emulation.setFocusEmulationEnabled", { enabled: false });
await hide(p, true);
const hid = await boilIs(p, "paused");
await hide(p, false);
const vis = await boilIs(p, "on");
check("pauses while the tab is hidden, resumes when shown", hid.boil === "paused" && vis.boil === "on", { hidden: hid.boil, shown: vis.boil });
await p.close();

// 8. idle for 45 s (clock advanced), then a pointer move
p = await fresh({ clock: true });
await p.eval(`window.__advance(46000)`);
const idle = await boilIs(p, "paused");
await p.eval(`window.dispatchEvent(new PointerEvent("pointermove"))`);
const woke = await boilIs(p, "on");
check("pauses after 45 s without interaction, resumes on pointer", idle.boil === "paused" && woke.boil === "on", { idle: idle.boil, woke: woke.boil });
await p.close();

// ---------------------------------------------------------------- frames (demo-frames.html: the steaming mug)
// which frame each stack shows ("x" when not exactly one), sampled every 60 ms for `ms`
const FRAMES = `[...document.querySelectorAll(".frs")].map((s) => { const on = [...s.children].map((f) => getComputedStyle(f).opacity === "1"); return on.filter(Boolean).length === 1 ? on.indexOf(true) : "x"; }).join("")`;
const framesOver = async (page: Page, ms: number) => { const seen = new Set<string>(); for (let i = 0; i < ms / 60; i++) { seen.add(await page.eval<string>(FRAMES)); await sleep(60); } return [...seen].sort(); };
const fr = (page: Page) => page.eval<string | undefined>(`document.documentElement.dataset.fr`);
/** The frames' state (data-fr) and that of their animation, once the animation's is `state`, or as they are after five seconds: both read at one moment, as the page may pause between two readings. */
const framesAre = (page: Page, state: string) => settled(() => page.eval<{ fr?: string; state?: string }>(`({ fr: document.documentElement.dataset.fr, state: document.querySelector(".fr").getAnimations()[0]?.playState })`), (now) => now.state === state);

p = await fresh({ page: framesUrl, cores: 8, memory: 8 });
const flogs = p.logs.filter((l) => /^(error|exception)/i.test(l));
const flips = await framesOver(p, 900);
check("frames page: clean console, frames flip and only one shows at a time", !flogs.length && (await fr(p)) === "on" && flips.length >= 2 && flips.every((x) => /^\d+$/.test(x)), { logs: flogs, fr: await fr(p), seen: flips });
await p.close();

p = await fresh({ page: framesUrl, saveData: true });
check("Save-Data holds frame 1", (await fr(p)) === "off" && (await framesOver(p, 600)).join() === "0", { fr: await fr(p) });
await p.close();

p = await fresh({ page: framesUrl, reduce: "reduce" });
check("prefers-reduced-motion holds frame 1", (await framesOver(p, 600)).join() === "0", { fr: await fr(p) });
await p.close();

p = await fresh({ page: framesUrl });
await p.send("Emulation.setFocusEmulationEnabled", { enabled: false });
await hide(p, true);
const fHidden = await framesAre(p, "paused");
await hide(p, false);
const fShown = await framesAre(p, "running");
check("frames pause with the boil while the tab is hidden, and resume", fHidden.fr === "paused" && fHidden.state === "paused" && fShown.fr === "on" && fShown.state === "running", { hidden: fHidden, shown: fShown });
await p.close();

p = await fresh({ page: framesUrl, clock: true });
await p.eval(`window.__advance(46000)`);
const fIdle = (await framesAre(p, "paused")).fr;
await p.eval(`window.dispatchEvent(new PointerEvent("pointermove"))`);
const fWoke = (await framesAre(p, "running")).fr;
check("frames pause after 45 s without interaction, and resume on pointer", fIdle === "paused" && fWoke === "on", { idle: fIdle, woke: fWoke });
await p.close();

// ---------------------------------------------------------------- a published page in a frame says nothing to its parent
// The studio's Preview renders the page with editorPreview, and then its runtime tells the studio
// which drawing was tapped (issue 14). A page rendered without it, as the built demo page and every
// published page are, posts nothing, whoever frames it. The page rendered with it is the control:
// a tap in that frame reaches the parent, so the silence of the other means something.
const published = readFileSync(distPath("demo-desk.html"), "utf8");
/** A page that frames the given documents side by side, each in a sandboxed srcdoc frame of `height`; returns each frame's index. */
async function framing(pages: Record<string, string>, height: number): Promise<{ page: Page; index: Record<string, number> }> {
  const page = await chrome.newPage();
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 860, deviceScaleFactor: 1, mobile: false });
  await page.goto("data:text/html,<!DOCTYPE html><title>A page that frames others</title>", 300);
  const index: Record<string, number> = {};
  for (const [name, html] of Object.entries(pages)) {
    const before = page.frameCount();
    // the documents reach the page as values (page.call); every message from each frame is kept, whatever it is
    await page.call(`(name, html, height) => new Promise((done) => {
      window.__heard = window.__heard || {};
      window.__heard[name] = [];
      document.body.style.cssText = "margin:0;display:flex";
      const f = document.createElement("iframe");
      f.id = name;
      f.setAttribute("sandbox", "allow-scripts");
      f.style.cssText = "width:375px;height:" + height + "px;border:0;flex:none";
      addEventListener("message", (e) => { if (e.source === f.contentWindow) window.__heard[name].push(e.data); });
      f.addEventListener("load", () => done(true), { once: true });
      f.srcdoc = html;
      document.body.append(f);
    })`, name, html, height);
    for (let i = 0; i < 30 && page.frameCount() === before; i++) await sleep(100);
    index[name] = page.frameCount() - 1;
  }
  await sleep(800);
  return { page, index };
}
const framedPages = { published, preview: renderPage(DESK_SCENE, PIA_PAGE, { demo: true, editorPreview: true }).html };
const { page: framer, index: frameIndex } = await framing(framedPages, 812);
p = framer;
for (const name of Object.keys(framedPages)) {
  const box = await p.call<[number, number]>(`(id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y]; }`, name);
  const at = (await drawingInFrame(p, "commissions", { index: frameIndex[name], scroll: false }))!;
  await p.click(box[0] + at[0], box[1] + at[1]);
  await sleep(300);
}
await sleep(800);
const heard = await p.eval<Record<string, unknown[]>>(`window.__heard`);
const opened = await Promise.all(Object.keys(framedPages).map((name) => p.frameEval<string>(`[...document.querySelectorAll('.obj[aria-pressed="true"]')].map((o) => o.getAttribute("data-k")).join()`, frameIndex[name])));
const embedLogs = p.logs.filter((l) => /^(error|exception)/i.test(l) && !/fonts\.g/.test(l));
check("a published page in a frame posts nothing to its parent when a drawing is tapped; the studio preview's page posts its slot id alone",
  opened.every((k) => k === "commissions") && heard.published?.length === 0 && JSON.stringify(heard.preview) === JSON.stringify([{ type: "scena:tap", slot: "commissions" }]) && !embedLogs.length,
  { opened, heard, logs: embedLogs });
await p.close();

// The runtime reads its data from the element just before its own script, and not by that
// element's id. A drawing is markup in the same page, earlier in it, so an id in a drawing would
// be the one a lookup by id finds. The renderer leaves such a drawing out; this page is made by
// hand, the demo page with one more element in its drawing, to check the runtime on its own.
const figureAt = published.indexOf('<figure class="desk">'), drawingAt = published.indexOf(">", published.indexOf("<svg", figureAt)) + 1;
const otherData = JSON.stringify({ links: Object.fromEntries(DESK_SCENE.slots.map((s) => [s.id, { t: "Not the page's", d: "", c: "", u: "https://elsewhere.example/" }])), boil: null, motion: "auto", demo: true });
const shadowed = published.slice(0, drawingAt) + `<text id="sd" opacity="0">${otherData}</text>` + published.slice(drawingAt);
const { page: shadowFrames, index: shadowIndex } = await framing({ published, shadowed }, 812);
p = shadowFrames;
const PANEL_SAYS = `({ byId: document.getElementById("sd").tagName, title: document.getElementById("tt").textContent, goesTo: document.getElementById("tbtn").getAttribute("href"), open: !document.getElementById("tb").hidden })`;
const says: Record<string, any> = {};
for (const name of ["published", "shadowed"]) {
  const box = await p.call<[number, number]>(`(id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y]; }`, name);
  const at = (await drawingInFrame(p, "commissions", { index: shadowIndex[name], scroll: false }))!;
  await p.click(box[0] + at[0], box[1] + at[1]);
  says[name] = await settled(() => p.frameEval<any>(PANEL_SAYS, shadowIndex[name]), (s) => s.open);
}
check("the runtime reads the page's own data, by its place: an element in the drawing with the data block's id changes nothing",
  figureAt > 0 && says.published.byId === "SCRIPT" && says.shadowed.byId === "text" && says.published.open && says.shadowed.open
  && says.published.title !== "" && says.shadowed.title === says.published.title && says.shadowed.goesTo === says.published.goesTo && says.published.goesTo !== "#", says);
await p.close();

// After an edit the studio renders its preview with the tapped drawing selected, and that page,
// with no place of its own to go back to yet, brings its open panel into view as it loads, in a
// pane too short to show it (tools/verify-studio.ts checks the place it keeps after that). Only the editor
// flag does that: the same page rendered selected without it stays at its top, as does the demo
// page. All three are in frames as short as the studio's pinned preview on a phone.
const scrolling = { published, selected: renderPage(DESK_SCENE, PIA_PAGE, { demo: true, selected: "commissions" }).html,
  preview: renderPage(DESK_SCENE, PIA_PAGE, { demo: true, selected: "commissions", editorPreview: true }).html };
const { page: shortFrames, index: shortIndex } = await framing(scrolling, 325);
p = shortFrames;
await sleep(1200); // the typeface arrives, and the editor's page puts its panel back in view once more
const PLACE = `({ scrolled: Math.round(scrollY), panel: (() => { const r = document.querySelector(".tag").getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; })(),
  open: !document.getElementById("tb").hidden, title: document.getElementById("tt").textContent })`;
const placed = Object.fromEntries(await Promise.all(Object.keys(scrolling).map(async (name) => [name, await p.frameEval<any>(PLACE, shortIndex[name])])));
const inView = (f: any) => f.panel[0] >= 0 && f.panel[1] <= f.panel[2];
check("only the studio preview's page scrolls itself, to its open panel; a page without the editor flag stays at its top, selected or not",
  placed.published.scrolled === 0 && !placed.published.open && placed.selected.scrolled === 0 && placed.selected.open && !inView(placed.selected)
  && placed.preview.scrolled > 0 && placed.preview.open && placed.preview.title === "Envelope" && inView(placed.preview), placed);
await p.close();

await chrome.close();
await end();

/**
 * A published page's view, clicks and load's times, as Chrome sends them and a local server takes
 * them where the page is served (tools/verify-edge.ts has the Worker's side, under the Worker's
 * policy). Each is counted where it arrives, never in the page: one sent as a navigation begins may
 * never show to the page that sent it. The page's links lead to an address under .invalid, which
 * Chrome is answered for here, as it is for every other https address (answerAway), so nothing goes
 * out. What must send nothing (the demo pages as built, a demo render that carries ids, the studio's
 * Preview as it renders it, a publish's render without ids, the published page opened from a file,
 * and in a browser with no sendBeacon), and what must send nothing more (a page hidden again, a page
 * loaded hidden), is followed by one more load of the published page, in a browser that measures no
 * time so that it sends its view alone: that view is then the next thing the server takes, so
 * nothing came before it.
 */
async function beaconChecks() {
  const ids = { page: randomUUID(), revision: randomUUID() }, AWAY = "https://away.invalid";
  const page: PageDocument = { ...PIA_PAGE, badge: true, links: Object.fromEntries(Object.entries(PIA_PAGE.links).map(([k, l]) => [k, { ...l, url: `${AWAY}/${k}` }])), notPlaced: [notPlaced("Zines", "zines", "shop", { url: `${AWAY}/zines` })] };
  const publish: RenderOptions = { fonts: "/fonts/", card: "https://scena.example/pia/card.png" };
  const published = renderPage(DESK_SCENE, page, { ...publish, ids }).html;
  const server = await serve(new Map([["published", published], ["unpublished", renderPage(DESK_SCENE, page, publish).html], ["demo-ids", renderPage(DESK_SCENE, page, { demo: true, ids }).html],
    ["preview", renderPage(DESK_SCENE, page, { demo: true, editorPreview: true }).html],
    ["demo-desk", readFileSync(distPath("demo-desk.html"), "utf8")], ["demo-frames", readFileSync(distPath("demo-frames.html"), "utf8")]]));
  const at = (name: string) => `${server.origin}/p/${name}`;
  /** What the server has taken since `from`, each body read as JSON where it is JSON. */
  const since = (from: number) => server.beacons.slice(from).map((b) => { let body: unknown = b.body; try { body = JSON.parse(b.body); } catch { /* kept as it came */ } return { ...b, body: body as Record<string, string> }; });
  const until = (from: number, done: (taken: ReturnType<typeof since>) => boolean) => settled(() => Promise.resolve(since(from)), done, 10_000);
  const view = (ref: string, w: string) => JSON.stringify({ p: ids.page, r: ids.revision, ref, w }), click = (s: string) => JSON.stringify({ p: ids.page, s });
  type Taken = ReturnType<typeof since>[number];
  const isTimes = (b: Taken) => b.path === TIMES_PATH, counts = (t: Taken[]) => t.filter((b) => !isTimes(b));
  /** A load's times as the page sent them: its page, an LCP of whole milliseconds above nothing and under a minute, and an INP so too, or none. */
  const timesOf = (b: Taken | undefined) => {
    const t = b?.body as unknown as { p?: unknown; l?: unknown; i?: unknown } | undefined, time = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 60_000;
    return !!t && b!.type === "text/plain;charset=UTF-8" && t.p === ids.page && time(t.l) && ("i" in t ? time(t.i) : true) && Object.keys(t).every((k) => ["p", "l", "i"].includes(k)) ? { l: t.l as number, i: t.i as number | undefined } : null;
  };
  /** Loaded hidden until window.__show(), as a tab opened behind another; and a browser with beacons switched off (Firefox's beacon.enabled). */
  const HIDDEN = `Object.defineProperty(document, "hidden", { configurable: true, get: () => !window.__shown }); window.__show = () => { window.__shown = true; document.dispatchEvent(new Event("visibilitychange")); };`;
  const NO_BEACON = `delete Navigator.prototype.sendBeacon;`;
  /** A browser that measures no time: the page sends its view and its clicks, and no times (the last load after what must send nothing). */
  const NO_TIMES = `delete window.PerformanceObserver;`;
  /** Each press of the pointer kept busy 80 ms by the page's own work, so that the load's taps are slow enough to be measured, whatever the machine. */
  const SLOW_TAP = `addEventListener("pointerdown", () => { const end = performance.now() + 80; while (performance.now() < end); }, true);`;
  /** One more load of the published page, its times not measured: what the server has taken since `from`, once that load's view has arrived. */
  const lastLoad = async (from: number) => {
    const isView = (b: Taken) => JSON.stringify(b.body) === view("", "phone"), before = since(from).filter(isView).length;
    const p = await open(at("published"), { before: NO_TIMES });
    const taken = await until(from, (t) => t.filter(isView).length > before);
    await p.close();
    return taken;
  };
  /** A page of the server, or a file, at a width, with a referrer given whole, and `before` run before its own script; once its runtime has run. */
  async function open(url: string, { width = 375, referrer, before }: { width?: number; referrer?: string; before?: string } = {}) {
    const p = await chrome.newPage();
    await p.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await p.send("Network.enable");
    // where the links lead, the foot's, and the demo pages' Google Fonts
    await answerAway(p);
    if (before) await p.send("Page.addScriptToEvaluateOnNewDocument", { source: before });
    await p.send("Page.navigate", { url, ...(referrer ? { referrer, referrerPolicy: "unsafeUrl" } : {}) });
    await settled(() => p.call<boolean>(`(href) => location.href === href && !!document.documentElement.dataset.boil`, url).catch(() => false), (ran) => ran, 15_000);
    return p;
  }
  /** Where the page is once a navigation it began has ended: `href`, or wherever it is after ten seconds. */
  const arrived = (p: Page, href: string) => settled(() => p.call<string>(`() => location.href`).catch(() => ""), (now) => now === href, 10_000);
  /** A press of a mouse button on the first element that matches, with modifiers (2 Ctrl), as a person presses it. */
  async function press(p: Page, selector: string, button: "left" | "middle" | "right", modifiers = 0) {
    const [x, y] = (await input(p).center(selector))!;
    await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons: { left: 1, right: 2, middle: 4 }[button], clickCount: 1, modifiers });
    await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: 1, modifiers });
  }
  const errorsOf = (p: Page) => p.logs.filter((l) => /^(error|exception)/i.test(l));

  try {
    // a phone, from another site: its referrer given whole, with a path and a query
    const fromA = server.beacons.length, instagram = "https://l.instagram.com/?u=https%3A%2F%2Fscena.example%2Fpia&e=AT0x";
    let p = await open(at("published"), { referrer: instagram });
    const given = await p.call<string>(`() => document.referrer`);
    await until(fromA, (t) => t.length > 0);
    const lcp = await lcpSeen(p);
    // hidden, before any tap or key, as a tab put behind another: the load's times go, with no INP
    await hide(p, true);
    const hiddenOnce = await until(fromA, (t) => t.some(isTimes));
    // shown, hidden and shown again: nothing more; one more load's view is the next thing taken
    for (const hidden of [false, true, false]) await hide(p, hidden);
    const toggled = await lastLoad(fromA);
    // the panel's button: the drawing tapped, then the button followed, the page left
    const fromA2 = server.beacons.length;
    const drawing = (await p.call<[number, number]>(`(slot) => { const o = [...document.querySelectorAll(".obj")].find((x) => x.getAttribute("data-k") === slot); o.scrollIntoView({ block: "center" }); const r = o.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, "portfolio"));
    await p.click(drawing[0], drawing[1]);
    await settled(() => p.call<boolean>(`() => !document.getElementById("tb").hidden`), (open) => open);
    await press(p, "#tbtn", "left");
    const buttonTo = await arrived(p, `${AWAY}/portfolio`);
    await until(fromA2, (t) => t.some((b) => b.path === CLICK_PATH));
    const aErrors = errorsOf(p);
    await p.close();
    const left = await lastLoad(fromA2);
    const a = since(fromA), firstTimes = timesOf(hiddenOnce.find(isTimes));
    check("a published page, served, sends one view as it loads: its page's and its revision's ids, the referrer's host alone (the page was given the whole address, with its path and query) and a phone's class, one string of JSON sent as plain text; none more when it is hidden and shown again; the panel's button followed sends the click with its link's slot, and the browser arrives where the link leads; no error, so its own policy let it send",
      given === instagram && JSON.stringify(counts(a).map((b) => [b.path, b.type, JSON.stringify(b.body)])) === JSON.stringify([[VIEW_PATH, "text/plain;charset=UTF-8", view("l.instagram.com", "phone")], [VIEW_PATH, "text/plain;charset=UTF-8", view("", "phone")], [CLICK_PATH, "text/plain;charset=UTF-8", click("portfolio")], [VIEW_PATH, "text/plain;charset=UTF-8", view("", "phone")]])
      && buttonTo === `${AWAY}/portfolio` && aErrors.length === 0, { given, sent: a.map((b) => `${b.path} ${b.type} ${JSON.stringify(b.body)}`), at: buttonTo, errors: aErrors });
    check("a published page sends its load's times once, as it is first hidden: its page, and its largest part's time to draw in whole milliseconds, the page's own LCP, as plain text; with no INP, since nothing was tapped or pressed before; hidden and shown again, and then left by a link followed, it sends no more (the view of one more load is the next thing taken each time)",
      !!firstTimes && firstTimes.i === undefined && Math.abs(firstTimes.l - lcp) <= 1 && toggled.filter(isTimes).length === 1 && JSON.stringify(toggled.at(-1)!.body) === view("", "phone")
      && left.filter(isTimes).length === 0 && JSON.stringify(left.at(-1)!.body) === view("", "phone"),
      { lcp, times: hiddenOnce.filter(isTimes).map((b) => b.body), afterToggles: toggled.map((b) => `${b.path} ${JSON.stringify(b.body)}`), afterLeaving: left.map((b) => `${b.path} ${JSON.stringify(b.body)}`) });

    // a laptop, from nowhere: the middle button and Ctrl, each a new tab; the right button and the foot's link; a link of the list followed
    const fromB = server.beacons.length;
    p = await open(at("published"), { width: 1440, before: SLOW_TAP });
    await until(fromB, (t) => t.length > 0);
    // pressed once it has drawn its largest part, so that the load has an LCP to send (lcpSeen)
    await lcpSeen(p);
    // the check's own, after the page's: the new tabs and the foot's page are not opened, so that this page stays where it is
    await p.call(`() => { addEventListener("auxclick", (e) => e.preventDefault()); addEventListener("click", (e) => { if (e.ctrlKey || e.target.closest(".foot")) e.preventDefault(); }); }`);
    await press(p, 'nav.links a[data-k="social"]', "middle");
    await until(fromB, (t) => t.some((b) => b.body.s === "social"));
    // a link not placed, whose line in the list is all there is of it on the page (docs/adr/0028-switching-scene.md)
    await press(p, 'nav.links a[data-k="zines"]', "middle");
    await until(fromB, (t) => t.some((b) => b.body.s === "zines"));
    await press(p, 'nav.links a[data-k="commissions"]', "left", 2);
    await until(fromB, (t) => t.some((b) => b.body.s === "commissions"));
    await press(p, 'nav.links a[data-k="portfolio"]', "right");
    await press(p, '.foot a[href$="/privacy"]', "left");
    await press(p, 'nav.links a[data-k="shop"]', "left");
    const listTo = await arrived(p, `${AWAY}/shop`);
    // the page left: its load's times go as it is hidden, after its last click
    const b = await until(fromB, (t) => t.some((x) => x.body.s === "shop") && t.some(isTimes));
    await p.close();
    check("at a laptop's width with no referrer the view says \"wider\" and no host; the middle button and Ctrl each send the link's click (each opens it in a new tab), a link not placed on a drawing among them; the right button and the foot's \"Privacy\" send nothing; a link of the plain list followed sends its click, and the browser arrives there",
      JSON.stringify(counts(b).map((x) => JSON.stringify(x.body))) === JSON.stringify([view("", "wider"), click("social"), click("zines"), click("commissions"), click("shop")]) && listTo === `${AWAY}/shop`,
      { sent: b.map((x) => `${x.path} ${JSON.stringify(x.body)}`), at: listTo });
    const tapped = timesOf(b.find(isTimes));
    check("a page left by a link followed, after taps and presses (each kept busy 80 ms by the page's own work), sends its load's times once as it goes: its LCP, and its slowest response to a tap or a key, its INP, of 80 ms or more, each in whole milliseconds",
      b.filter(isTimes).length === 1 && !!tapped && tapped.i !== undefined && tapped.i >= 80, b.filter(isTimes).map((x) => x.body));

    // a tablet, from the page's own host; Enter on a link of the list
    const fromC = server.beacons.length;
    p = await open(at("published"), { width: 800, referrer: `${at("unpublished")}?from=x` });
    await until(fromC, (t) => t.length > 0);
    // once it has drawn its largest part: a key pressed before that ends the browser's LCP with none, and so no times (lcpSeen)
    await lcpSeen(p);
    await p.call(`() => document.querySelector('nav.links a[data-k="newsletter"]').focus()`);
    await keys(p).press("Enter");
    const keyTo = await arrived(p, `${AWAY}/newsletter`);
    const c = await until(fromC, (t) => t.some((x) => x.path === CLICK_PATH) && t.some(isTimes));
    await p.close();
    check("at a tablet's width, from a page of its own host, the view says \"tablet\" and that host, as it is; Enter on a link of the list sends its click as a press does, and the browser arrives there; the load's times go once as it is left",
      JSON.stringify(counts(c).map((x) => JSON.stringify(x.body))) === JSON.stringify([view(new URL(server.origin).hostname, "tablet"), click("newsletter")]) && keyTo === `${AWAY}/newsletter` && c.filter(isTimes).length === 1 && !!timesOf(c.find(isTimes)),
      { sent: c.map((x) => `${x.path} ${JSON.stringify(x.body)}`), at: keyTo });

    // loaded hidden (a tab opened behind another, a page prerendered), then shown
    const fromD = server.beacons.length;
    p = await open(at("published"), { before: HIDDEN });
    const shownAt = Date.now();
    await p.call(`() => window.__show()`);
    await until(fromD, (t) => t.length > 0);
    // and hidden again: its times would not be a visitor's wait, so none go
    await hide(p, true);
    const d = await lastLoad(fromD);
    await p.close();
    check("a page loaded hidden sends no view while it is hidden: its one view arrives once it is shown; hidden again, it sends no times (the view of one more load is the next thing taken)",
      d.length === 2 && JSON.stringify(d[0]!.body) === view("", "phone") && d[0]!.at >= shownAt && JSON.stringify(d[1]!.body) === view("", "phone"), { sent: d.map((x) => `${x.path} ${JSON.stringify(x.body)}`), afterShown: d.map((x) => x.at - shownAt) });

    // what sends nothing, followed by one more load of the published page
    const fromN = server.beacons.length, nothing: Record<string, { toast?: boolean; stayed?: boolean; panel?: boolean; at?: string; asked?: string[]; errors?: string[] }> = {};
    for (const name of ["demo-desk", "demo-frames", "demo-ids", "preview"]) {
      p = await open(at(name));
      await press(p, "nav.links a[data-k]", "left");
      nothing[name] = { toast: await settled(() => p.call<boolean>(`() => document.getElementById("toast").classList.contains("show")`), (shown) => shown), stayed: (await p.call<string>(`() => location.href`)) === at(name) };
      // hidden, as a tab put behind another: no times either
      await hide(p, true);
      await p.close();
    }
    p = await open(at("unpublished"));
    await press(p, 'nav.links a[data-k="shop"]', "left");
    nothing.unpublished = { at: await arrived(p, `${AWAY}/shop`) };
    await p.close();
    const file = join(repoRoot, "tools", "out", "beacons-published.html"); // (card-checks.ts made the folder)
    writeFileSync(file, published);
    p = await open(pathToFileURL(file).href);
    await press(p, 'nav.links a[data-k="shop"]', "left");
    // (a file has no /fonts/ beside it, nor an origin to ask: the typeface's files fail to load, which is left out of the errors)
    nothing.file = { at: await arrived(p, `${AWAY}/shop`), asked: p.requests.filter((u) => /^\/_\//.test(new URL(u).pathname)), errors: errorsOf(p).filter((l) => !l.includes("/fonts/") && !/Failed to load resource/.test(l)) };
    await p.close();
    // the published page in a browser with beacons switched off: its panel opens, its link is followed, and nothing throws
    p = await open(at("published"), { before: NO_BEACON });
    const offPanel = await p.call<boolean>(`() => { document.querySelector('.obj[data-k="shop"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); return !document.getElementById("tb").hidden && typeof navigator.sendBeacon === "undefined"; }`);
    await press(p, 'nav.links a[data-k="shop"]', "left");
    nothing.off = { panel: offPanel, at: await arrived(p, `${AWAY}/shop`), errors: errorsOf(p) };
    await p.close();
    const n = await lastLoad(fromN);
    check("nothing is sent, no view, no click and no times, by the demo pages as built nor by a demo render that carries ids nor by the studio's Preview as it renders a page (a link shows its toast, and the page stays; hidden, nothing), nor by a publish's render without ids, nor by the published page opened from a file (no request to /_/, no error), nor by it in a browser with no sendBeacon (its panel opens, no error); each followed link arrives; the next thing the server takes is the view of the published page loaded after them",
      ["demo-desk", "demo-frames", "demo-ids", "preview"].every((k) => nothing[k]!.toast && nothing[k]!.stayed) && nothing.unpublished!.at === `${AWAY}/shop` && nothing.file!.at === `${AWAY}/shop` && nothing.file!.asked!.length === 0 && nothing.file!.errors!.length === 0
      && nothing.off!.panel === true && nothing.off!.at === `${AWAY}/shop` && nothing.off!.errors!.length === 0
      && n.length === 1 && JSON.stringify(n[0]!.body) === view("", "phone"), { nothing, then: n.map((x) => `${x.path} ${JSON.stringify(x.body)}`) });
  } finally {
    await server.close();
  }
}

/**
 * The published page's accessibility (docs/research/a11y-m2.md): the desk and the frames demo as
 * publishing renders them (their typefaces at /fonts/, a link preview image, the badge, so the foot
 * has its three links), served with the typefaces from one origin, in every palette. axe at a
 * laptop's width and a phone's, light and dark, with motion and with reduced motion, the panel
 * closed and then opened; the keyboard alone, as a person presses it; the page as Chrome gives it
 * to a screen reader; and nothing moving where reduced motion is asked for.
 */
async function a11yChecks() {
  const frames = framesDemo();
  const scenes = { desk: { scene: DESK_SCENE, page: PIA_PAGE }, frames } as const;
  const asPublished = (kind: keyof typeof scenes, palette: string) => {
    const { scene, page } = scenes[kind];
    return renderPage(scene, { ...page, badge: true, theme: { ...page.theme, palette } }, { fonts: "/fonts/", card: "https://scena.example/pia/card.png" }).html;
  };
  const pages = new Map(Object.keys(scenes).flatMap((kind) => scenes[kind as keyof typeof scenes].scene.theme.palettes.map((p) => [`${kind}-${p.id}`, asPublished(kind as keyof typeof scenes, p.id)] as const)));
  const server = await serve(pages);
  /** A page of `server`, its runtime run. */
  const open = async (name: string, reduce: boolean) => {
    const p = await chrome.newPage();
    await look(p, LOOKS[0], reduce);
    await p.goto(`${server.origin}/p/${name}`, 0);
    await settled(() => p.eval<boolean>(`!!document.documentElement.dataset.boil`), (ran) => ran);
    return p;
  };
  /** The envelope's panel, opened as a tap opens it; the runtime's own events, not the keyboard's (that is checked below). */
  const openPanel = (p: Page) => p.call(`() => document.querySelector('.obj[data-k="commissions"]').dispatchEvent(new MouseEvent("click", { bubbles: true }))`);

  // axe, every state: a check for each scene, with motion and with reduced motion
  for (const kind of Object.keys(scenes) as (keyof typeof scenes)[]) for (const reduce of [false, true]) {
    const found: Record<string, AxeFinding[]> = {};
    for (const palette of scenes[kind].scene.theme.palettes) {
      const p = await open(`${kind}-${palette.id}`, reduce);
      for (const panel of ["closed", "open"]) {
        if (panel === "open") await openPanel(p);
        for (const l of LOOKS) {
          await look(p, l, reduce);
          const where = `page ${kind} ${palette.id} ${l.width} ${l.dark ? "dark" : "light"} ${panel}${reduce ? " reduced" : ""}`;
          const v = await axe(p, where);
          if (v.length) found[where] = v;
        }
      }
      await p.close();
    }
    check(`axe finds nothing on the published ${kind === "desk" ? "desk" : "frames demo"}, in all ${scenes[kind].scene.theme.palettes.length} palettes, at 1440 and 375 px, light and dark, its panel closed and open, ${reduce ? "with reduced motion" : "with motion"}`,
      Object.keys(found).length === 0, found);
  }

  // the keyboard alone: Tab through the page, Enter and Space on each drawing, Escape
  const p = await open("desk-riso-pink-yellow", false);
  await look(p, LOOKS[2], false);
  const k = keys(p);
  const page = await p.call<{ objects: string[]; slots: string[]; list: { k: string; name: string; href: string }[]; foot: string[] }>(`() => ({
    objects: [...document.querySelectorAll(".obj")].map((o) => o.getAttribute("aria-label")), slots: [...document.querySelectorAll(".obj")].map((o) => o.dataset.k),
    list: [...document.querySelectorAll("nav.links a")].map((a) => ({ k: a.dataset.k, name: a.textContent, href: a.getAttribute("href") })),
    foot: [...document.querySelectorAll(".foot a")].map((a) => a.textContent) })`);
  const walk = await k.walk();
  const expected = [...page.objects.map((name) => ["button", name]), ...page.list.map((l) => ["link", l.name]), ...page.foot.map((name) => ["link", name])];
  check("the keyboard: Tab goes through the page in the order it reads, every drawing by its name as a button, then each link of the plain list and of the foot, each showing where the focus is; after the last the focus leaves the page, nothing holds it",
    JSON.stringify(walk.map((f) => [f.role, f.name])) === JSON.stringify(expected) && walk.every((f) => f.shown) && page.objects.length === 5 && page.list.length === 5 && page.foot.length === 3,
    { walk: walk.map((f) => `${f.role} "${f.name}"${f.shown ? "" : " (focus not shown)"}`), expected: expected.length });
  // back to the first drawing; each opens with Enter, and the next with Space, and its panel is the live region's words
  await k.press("Tab");
  const PANEL = `() => { const t = document.querySelector(".tag"); return { pressed: [...document.querySelectorAll('.obj[aria-pressed="true"]')].map((o) => o.dataset.k).join(),
    focus: document.activeElement.dataset.k || "", said: t.textContent.replace(/\\s+/g, " ").trim(), title: document.getElementById("tt").textContent, cta: document.getElementById("tbtn").textContent,
    href: document.getElementById("tbtn").getAttribute("href"), open: !document.getElementById("tb").hidden }; }`;
  const opened: { key: string; pressed: string; focus: string; said: string; title: string; cta: string; href: string | null; open: boolean }[] = [];
  for (let i = 0; i < page.objects.length; i++) {
    if (i > 0) await k.press("Tab");
    const key = i % 2 ? " " : "Enter";
    await k.press(key);
    opened.push({ key: key === " " ? "Space" : key, ...(await p.call<Omit<(typeof opened)[number], "key">>(PANEL)) });
  }
  const region = await axOf(p, ".tag");
  const links = new Map(page.list.map((l) => [l.k, l.href]));
  check("the keyboard: each drawing opens its panel with Enter and with Space, the focus staying on it; the panel is a polite live region and says the link's title and button; the plain list leads where each drawing's panel does",
    JSON.stringify(opened.map((o) => o.pressed)) === JSON.stringify(page.slots) && opened.every((o) => o.open && o.focus === o.pressed && o.title !== "" && o.said.includes(o.title) && o.said.includes(o.cta) && links.get(o.pressed) === o.href)
    && region?.props.live === "polite" && opened.some((o) => o.key === "Space") && opened.some((o) => o.key === "Enter"),
    { opened, region });
  // Escape: nothing opens over the page, so it closes nothing; the focus and the panel stay as they were
  const beforeEscape = await p.call<(typeof opened)[number]>(PANEL);
  await k.press("Escape");
  const afterEscape = await p.call<(typeof opened)[number]>(PANEL);
  check("the keyboard: Escape on the page changes nothing (nothing opens over it: the panel is part of the page), and the focus stays where it was",
    JSON.stringify(afterEscape) === JSON.stringify(beforeEscape) && (await k.focused()).role === "button", { beforeEscape, afterEscape });

  // the page as Chrome gives it to a screen reader: its language and title, the drawings, the live region, the headings, the list and its links
  const ax = await tree(p);
  const dom = await p.call<{ lang: string; title: string; h1: string; scene: string; listHeading: string }>(`() => ({ lang: document.documentElement.lang, title: document.title,
    h1: document.querySelector("h1").textContent, scene: document.querySelector(".desk svg").getAttribute("aria-label"), listHeading: document.querySelector(".links-h").textContent })`);
  // (the tree is not given in the page's order: what is in it is compared, sorted)
  const role = (r: string) => ax.filter((n) => n.role === r);
  const same = (a: unknown[], b: unknown[]) => JSON.stringify(a.map((x) => JSON.stringify(x)).sort()) === JSON.stringify(b.map((x) => JSON.stringify(x)).sort());
  const nav = role("navigation");
  check("Chrome's accessibility tree of the page: English, by its title; one heading 1, the name; the drawing a named group of five buttons, each by its label with its pressed state (the open one pressed); the panel a polite live region with its heading 2; the plain list a navigation named by its heading, with a link for each drawing; the foot's three links",
    dom.lang === "en" && role("RootWebArea")[0]?.name === dom.title
    && same(role("heading").map((h) => [h.props.level, h.name]), [["1", dom.h1], ["2", opened.at(-1)!.title], ["2", dom.listHeading]])
    && role("group").some((g) => g.name === dom.scene)
    && same(role("button").map((b) => [b.name, b.props.pressed]), page.objects.map((name, i) => [name, String(i === page.objects.length - 1)]))
    && region?.props.live === "polite" && region.props.atomic !== "true"
    && nav.length === 1 && nav[0]!.name === dom.listHeading
    && same(role("link").map((l) => l.name), [opened.at(-1)!.cta, ...page.list.map((l) => l.name), ...page.foot]),
    { lang: dom.lang, title: [role("RootWebArea")[0]?.name, dom.title], headings: role("heading").map((h) => `${h.props.level} ${h.name}`), buttons: role("button").map((b) => `${b.name} ${b.props.pressed}`),
      region: region?.props, nav: nav.map((n) => n.name), links: role("link").map((l) => l.name) });
  await p.close();

  // reduced motion: nothing moves or fades on the page, a drawing chosen and the pointer over another, its frames held;
  // with motion, the same page draws its ring and lifts its drawing, which shows the check can see it
  const moving: Record<string, { running: number; boil?: string; fr?: string }> = {};
  for (const reduce of [false, true]) {
    const m = await open("frames-riso-pink-yellow", reduce);
    await look(m, LOOKS[2], reduce);
    // the mug, whose frames flip, tapped; then the pointer over the cat
    const centre = (sel: string) => m.call<[number, number]>(`(sel) => { const o = document.querySelector(sel); o.scrollIntoView({ block: "center" }); const r = o.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, sel);
    const mug = await centre(".obj:has(.frs)");
    await m.click(mug[0], mug[1]);
    const cat = await centre('.obj[data-k="newsletter"]');
    await m.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cat[0], y: cat[1] });
    moving[reduce ? "reduced" : "motion"] = await m.call(`() => ({ running: document.getAnimations().filter((a) => a.playState === "running").length, boil: document.documentElement.dataset.boil, fr: document.documentElement.dataset.fr })`);
    await m.close();
  }
  check("reduced motion on the page: with the mug tapped and the pointer over the cat, nothing runs (no ring drawn on, no lift, no frame flipped, no boil); with motion the same page has its animations running",
    moving.reduced!.running === 0 && moving.reduced!.boil !== "on" && moving.motion!.running > 0, moving);
  await server.close();
}
