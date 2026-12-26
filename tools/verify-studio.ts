// End-to-end check of the studio in headless Chrome, through real browser input:
// mouse clicks and drags (Input.dispatchMouseEvent), the file chooser (DOM.setFileInputFiles),
// the keyboard, and a tap inside the sandboxed preview frame. Then its accessibility: axe in each
// state, the keyboard alone, reduced motion (a11yChecks, docs/research/a11y-m2.md). Then work saved
// on an earlier version of the ready-made desk (versionChecks, docs/adr/0025-scene-versions.md). Last,
// a page going from one ready-made scene to another with its links (switchChecks, docs/adr/0028-switching-scene.md).
//   node tools/verify-studio.ts                the static build, opened from file:// (run pnpm build first)
//   node tools/verify-studio.ts http://localhost:5173/   the dev server
//   node tools/verify-studio.ts a11y           one of its groups, which run side by side (tools/side-by-side.ts)
// Screenshots go to tools/out/.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { canonicalJson, rebind, type PageDocument } from "@scena/scene";
import { BUILT_IN_SCENES, DESK_SCENE, PIA_PAGE, SHIPPED, fingerprint } from "@scena/scenes";
import { firstDesk, smallDesk } from "@scena/scenes/testing";
import { FIRST_FACES_HREF, MORE_FACES_HREF } from "@scena/studio/fonts";
import { LOOKS, UNPRESSABLE, axOf, axe, axeLooks, keys, look, unclear, type AxeFinding } from "./a11y.ts";
import { fixture, launch, sleep } from "./cdp.ts";
import { BUDGET, PHONES, TOP_BAR, dataBlock, deskWithBoard, drawingInFrame, emptyWorkspace, fitsPhone, input, settled, type TopBar } from "./checks.ts";
import { givenAddress, sideBySide } from "./side-by-side.ts";
import { TWO_FRAMES } from "./typeface-checks.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "tools", "out");
mkdirSync(out, { recursive: true });
const target = givenAddress() || pathToFileURL(join(root, "apps/studio/dist/index.html")).href;

// "studio" is this file from "boot clean" on; each other group is the function of its name. The first
// process goes no further than this call; from here on, this is one group's.
const { group, check, end } = await sideBySide(["studio", "a11y", "scenes"]);

const chrome = await launch({ fileAccess: false });
const page = await chrome.newPage();
await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });

const { center, clickOn, keyWith, typeInto } = input(page);
const state = () => page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return { layers: s.scene.layers.map((l) => l.id + ":" + l.type), sel: s.sel, links: s.page.links, palette: s.page.theme.palette, mode: s.page.theme.mode, view: s.view }; })()`);
const layer = (id: string) => page.eval<any>(`sceneStudio.store.getSnapshot().scene.layers.find((l) => l.id === ${JSON.stringify(id)})`);
const ALT = 1, CTRL = 2, SHIFT = 8;
/** Enter as a keyboard sends it: with its character, which is what presses a focused button. */
async function pressEnter() {
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await sleep(250);
}
const pressTab = (modifiers = 0) => keyWith("Tab", "Tab", modifiers, 9);
const setFiles = (selector: string, files: string[]) => page.setFiles(selector, files);

// The scene picker (issue 12). The build offers the scenes that ship. To show that the picker
// depends on none of them, it is also given a second scene that is only a test fixture.
const shipped = BUILT_IN_SCENES.map((e) => e.scene);
const second = smallDesk();
// The page is handed this list as a value (page.call): data from here is never written into code that runs there.
const twoScenes = [...BUILT_IN_SCENES, second];
/** The open picker: where the focus is, and what each card says. null when it is closed. */
const PICKER = `(() => { const d = document.querySelector("dialog.picker[open]"); if (!d) return null; const a = document.activeElement;
  const named = (el) => (el.getAttribute("aria-labelledby") || "").split(" ").map((id) => (document.getElementById(id) || {}).textContent).join(" ");
  return { focus: (a.dataset && a.dataset.ui) || a.id || a.tagName, focusScene: ((a.closest && a.closest("[data-scene]")) || { dataset: {} }).dataset.scene || "",
    cards: [...d.querySelectorAll("[data-scene]")].map((c) => { const f = c.querySelector("iframe"); return { id: c.dataset.scene, name: c.querySelector("h3").textContent,
      audience: (c.querySelector('[data-ui="scene-audience"]') || {}).textContent || "", slots: c.querySelector('[data-ui="scene-slots"]').textContent,
      count: (c.querySelector('[data-ui="scene-count"]') || {}).textContent || "",
      use: named(c.querySelector('[data-ui="scene-use"]')), sandbox: f.getAttribute("sandbox"), current: !!c.querySelector('[data-ui="scene-current"]') }; }) }; })()`;
interface PickerState { focus: string; focusScene: string; cards: { id: string; name: string; audience: string; slots: string; count: string; use: string; sandbox: string | null; current: boolean }[] }
const picker = () => page.eval<PickerState | null>(PICKER);
/** What is open in the studio now, as the links-only mode shows it. */
const OPENED = `(() => { const s = sceneStudio.store.getSnapshot(); return { picker: !!document.querySelector("dialog.picker[open]"), asked: (document.querySelector("dialog[open] #replace-h") || {}).textContent || "",
  id: s.scene.id, license: s.scene.license, view: s.view, panel: document.getElementById("panel-layers").getAttribute("aria-label"), name: (document.querySelector('[data-ui="scene-name"]') || {}).textContent,
  rows: [...document.querySelectorAll("[data-link-row]")].map((r) => r.getAttribute("data-link-row")).join(","), titles: Object.values(s.page.links).map((l) => l.title).join("|"),
  urls: Object.values(s.page.links).map((l) => l.url).join(""), palette: s.page.theme.palette, heading: s.page.fallbackList.heading, palettes: document.querySelectorAll('#inspector input[name="palette"]').length,
  toast: (document.getElementById("toast") || {}).textContent || "", errs: [...sceneStudio.validateScene(s.scene), ...sceneStudio.validatePage(s.page, s.scene)] }; })()`;
const defaultTitles = (scene: (typeof shipped)[number]) => scene.slots.map((s) => s.defaults.title || s.label).join("|");
/**
 * Intercepts download links so their files can be read back with `downloads()`. It keeps the Blob
 * behind each blob: URL and reads that, because the build's Content Security Policy does not let
 * the page fetch a blob: URL (the studio never does).
 */
const hookDownloads = () => page.eval(`(() => {
  window.__dl = {};
  const blobs = new Map(), make = URL.createObjectURL;
  URL.createObjectURL = function (b) { const u = make.call(URL, b); if (b instanceof Blob) blobs.set(u, b); return u; };
  const orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return orig.call(this);
    const blob = blobs.get(this.href);
    window.__dl[this.download] = blob ? blob.text() : Promise.reject(new Error("the download is not a Blob the page made: " + this.href.slice(0, 40)));
  };
})()`);
const downloads = () => page.eval<Record<string, string>>(`(async () => { const o = {}; for (const [k, v] of Object.entries(window.__dl)) o[k] = await v; return o; })()`);

const others: Record<string, () => Promise<void>> = { a11y: a11yChecks, scenes: async () => { await versionChecks(); await switchChecks(); } };
if (others[group]) {
  await page.goto(target, 1200);
  await others[group]();
  await chrome.close();
  await end();
}

// boot clean
await page.goto(target, 1200);
await page.eval(`localStorage.clear()`);
await page.goto(target, 1500);
check("studio boots", await page.eval(`!!window.sceneStudio && !!document.querySelector("#stage .st-svg svg")`), target);
// the build writes the typeface links from the addresses the studio names (vite.config.ts); the
// second set carries the id the studio looks for when it switches it on
const faces = await page.eval<{ first: (string | null)[]; more: string | null }>(`({ first: [...document.head.querySelectorAll('link[rel="stylesheet"]:not([id])')].map((l) => l.getAttribute("href")),
  more: document.getElementById("more-faces") && document.getElementById("more-faces").getAttribute("href") })`);
check("the document links the typefaces the studio names", faces.first.includes(FIRST_FACES_HREF) && faces.more === MORE_FACES_HREF, { first: faces.first.length, more: !!faces.more });

// The scene's name in the bar: as wide as the name is long, in px and not by the typeface, so that
// nothing beside it moves as Inter arrives (sheet AL).
const nameWide = (name: string, face = "") => page.call<number>(`async (name, face) => { const e = document.querySelector(".name-input"); e.style.fontFamily = face;
  sceneStudio.store.change(({ scene }) => { scene.name = name; }, { noHistory: true }); await (${TWO_FRAMES})(); return Math.round(e.getBoundingClientRect().width); }`, name, face);
const nameWidths = [await nameWide("Nib"), await nameWide("A drawing of a very long name"), await nameWide("My drawings", "monospace"), await nameWide("My drawings")];
check("the scene's name in the top bar is 134 px wide for \"My drawings\", whatever the typeface, narrower for a shorter name and 185 px at the most", nameWidths.join() === "78,185,134,134", nameWidths);

// samples
check("empty state offers upload and samples", await page.eval(`!!document.querySelector('[data-ui="empty"]')`));

// the other way to a page: the empty state opens the scene picker, and with nothing on the
// canvas the chosen scene opens at once, as a new page with the scene's own wording
await clickOn('[data-ui="empty-scenes"]');
await sleep(400);
const fromEmpty = await picker();
await clickOn(`dialog.picker [data-scene="${shipped[0]!.id}"] [data-ui="scene-use"]`);
await sleep(400);
const atOnce = await page.eval<any>(OPENED);
check("the empty state opens the scene picker, and on an untouched canvas the chosen scene opens at once with its defaults",
  fromEmpty?.cards.map((c) => c.id).join() === shipped.map((sc) => sc.id).join() && atOnce.asked === "" && atOnce.picker === false && atOnce.id === shipped[0]!.id && atOnce.license === "builtin"
  && atOnce.view === "edit" && atOnce.panel === "Links" && atOnce.titles === defaultTitles(shipped[0]!) && atOnce.urls === "" && atOnce.errs.length === 0,
  { listed: fromEmpty?.cards.map((c) => c.id), opened: atOnce.id, titles: atOnce.titles });
// no account behind it: the page settings' "Words" has no "Made with Scena" row (item 21, the web app's alone), and the page keeps no such choice
await page.eval(`sceneStudio.store.select(null)`);
const words = await page.eval<{ words: boolean; row: boolean; hide: unknown }>(`({ words: [...document.querySelectorAll("#inspector .section-title")].some((t) => t.textContent === "Words"),
  row: !!document.querySelector('[data-ui="badge-row"]'), hide: sceneStudio.store.getSnapshot().page.hideBadge })`);
check("the stand-alone studio has no \"Made with Scena\" row in its page settings' \"Words\", and its page keeps no such choice", words.words && !words.row && words.hide === undefined, words);
await clickOn('[data-ui="more"]');
await clickOn('[data-ui="menu-reset"]');
await clickOn('dialog[open] [data-ui="reset-blank"]');
await sleep(300);
const afterMenuDialog = await page.eval<string>(`document.activeElement.getAttribute("data-ui") || document.activeElement.tagName`);
check("a dialog opened from a menu returns the focus to the menu's button when it closes", afterMenuDialog === "more", afterMenuDialog);
await clickOn('[data-ui="samples"]');
await clickOn('[data-sample="cat"]');
await clickOn('[data-ui="samples"]');
await clickOn('[data-sample="envelope"]');
let s = await state();
check("two sample drawings added from the samples menu", s.layers.join(",") === "mat:background,grid:background,cat:decor,envelope:decor", s.layers);

// layer order: drag a row in the Layers panel, then Alt+arrow on the focused row
const catRow = await center('[data-layer-row="cat"]');
const envRow = await center('[data-layer-row="envelope"]');
await page.drag(catRow!, [envRow![0], envRow![1] - 14], 10);
await sleep(300);
s = await state();
check("dragging a layer row reorders the drawings", s.layers.join(",") === "mat:background,grid:background,envelope:decor,cat:decor", s.layers);
await page.eval(`document.querySelector('[data-layer-button="cat"]').focus()`);
await keyWith("ArrowDown", "ArrowDown", ALT, 40);
s = await state();
check("Alt+Down on a layer row sends it back", s.layers.join(",") === "mat:background,grid:background,cat:decor,envelope:decor", s.layers);

// visibility: hiding a decoration keeps it in the scene but not on the page
await clickOn('[data-layer-row="cat"] [data-ui="visibility"]');
const hiddenOp = (await layer("cat")).opacity;
await clickOn('[data-layer-row="cat"] [data-ui="visibility"]');
const shownOp = (await layer("cat")).opacity;
check("visibility toggle hides and shows a drawing", hiddenOp === 0 && shownOp !== 0, { hiddenOp, shownOp });
await clickOn('[data-layer-button="envelope"]');

// clickable + commission status, by real clicks
await clickOn("#clickable");
s = await state();
check("envelope made clickable as a commissions link", s.layers.includes("envelope:object") && s.links.commissions?.status === "open", s.links.commissions);
await clickOn('input[name][value="waitlist"] + span');
s = await state();
const flag = await page.eval<string>(`[...document.querySelectorAll("#stage .st-svg text")].map((t) => t.textContent).join("|")`);
check("commission status switched to waitlist, flag redrawn", s.links.commissions?.status === "waitlist" && flag.includes("waitlist"), flag);

// uploads through the real file chooser
await setFiles("#file", [fixture("teapot-sentinel.svg"), fixture("plant-procreate.png")]);
await sleep(2500);
s = await state();
const ann = await page.eval<string>(`document.getElementById("announce").textContent`);
check("SVG and PNG uploaded through the file input", s.layers.includes("teapot-sentinel:decor") && s.layers.includes("plant-procreate:decor"), ann);
const teapot = await page.eval<any>(`Object.values(sceneStudio.store.getSnapshot().scene.assets).filter((a) => a.id.startsWith("teapot")).map((a) => ({ id: a.id, roles: a.colorRoles }))`);
check("sentinel colours recoloured, fills split for riso", teapot.length === 2 && teapot.every((a: any) => a.roles.includes("line")), teapot);
const plant = await page.eval<any>(`(() => { const a = sceneStudio.store.getSnapshot().scene.assets["plant-procreate"]; return { w: a.width, h: a.height, kind: a.kind }; })()`);
check("PNG trimmed to the drawing", plant.kind === "raster" && plant.w === 525 && plant.h === 770, plant);

// direct manipulation with the mouse on the plant
await clickOn('[data-layer-button="plant-procreate"]');
const t0 = (await layer("plant-procreate")).transform;
const p = await center('#stage [data-layer="plant-procreate"]');
await page.drag(p!, [p![0] + 60, p![1] - 40]);
await sleep(300);
const t1 = (await layer("plant-procreate")).transform;
check("drag moves the drawing", Math.abs(t1.x - t0.x) > 20 && Math.abs(t1.y - t0.y) > 10, { t0, t1 });
const scaleKnob = await center('#stage .ov .ov-h.se .ov-knob');
await page.drag(scaleKnob!, [scaleKnob![0] + 30, scaleKnob![1] + 30]);
await sleep(300);
const t2 = (await layer("plant-procreate")).transform;
check("corner handle resizes", (t2.scale ?? 1) > (t1.scale ?? 1), { before: t1.scale, after: t2.scale });
const rotKnob = await center('#stage .ov [data-h="rotate"] .ov-knob');
await page.drag(rotKnob!, [rotKnob![0] + 60, rotKnob![1] + 10]);
await sleep(300);
const t3 = (await layer("plant-procreate")).transform;
check("rotate handle rotates", Math.abs(t3.rotate || 0) > 5, { rotate: t3.rotate });

// undo and redo with the keyboard (focus on the canvas, not a text field)
await page.eval(`document.querySelector('#stage [data-layer="plant-procreate"]').focus()`);
await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 });
await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 });
await sleep(300);
const tu = (await layer("plant-procreate")).transform;
check("Ctrl+Z undoes the rotation", (tu.rotate || 0) === (t2.rotate || 0), { rotate: tu.rotate });
await clickOn('[data-ui="redo"]');
const tr = (await layer("plant-procreate")).transform;
check("Redo restores it", tr.rotate === t3.rotate, { rotate: tr.rotate });

// keyboard nudges on the focused drawing
await clickOn('[data-layer-button="plant-procreate"]');
await page.eval(`document.querySelector('#stage [data-layer="plant-procreate"]').focus()`);
const before = (await layer("plant-procreate")).transform;
await page.key("ArrowRight", "ArrowRight");
await page.key("ArrowRight", "ArrowRight");
await sleep(200);
const after = (await layer("plant-procreate")).transform;
check("arrow keys nudge the focused drawing", Math.round((after.x - before.x) * 10) / 10 === 4, { before: before.x, after: after.x });

// hostile SVG, dropped onto the canvas with a real drag and drop: it lands where it was dropped
const dropAt = await page.eval<[number, number]>(`(() => { const r = document.querySelector("#stage .desk").getBoundingClientRect(); return [r.x + r.width * 0.3, r.y + r.height * 0.3]; })()`);
const dragData = { items: [], files: [fixture("malicious.svg")], dragOperationsMask: 1 };
// The file is parsed into an inert document before the sanitiser reads it. Its inline handlers
// can never run there, but Chrome 158 still holds them to the build's Content Security Policy as
// they are parsed and logs each refusal (159 does not): allowed in this step, and only in this
// step. That the policy refuses them is asked further down, where they could run.
const hostileFrom = page.logs.length;
for (const type of ["dragEnter", "dragOver", "drop"]) await page.send("Input.dispatchDragEvent", { type, x: dropAt[0], y: dropAt[1], data: dragData });
await sleep(1200);
const hostileTo = page.logs.length;
const HANDLER_REFUSED = /inline event handler.*Content Security Policy/i;
const landed = await page.eval<[number, number] | null>(`(() => { const el = document.querySelector('#stage [data-layer="malicious"]'); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
check("a file dropped on the canvas lands where it was dropped", !!landed && Math.hypot(landed[0] - dropAt[0], landed[1] - dropAt[1]) < 40, { dropAt, landed });
const evil = await page.eval<string>(`Object.values(sceneStudio.store.getSnapshot().scene.assets).filter((a) => a.id.startsWith("malicious")).map((a) => a.src).join(" ")`);
check("hostile SVG sanitised", evil.length > 0 && !/script|onclick|onload|evil\.example|javascript:|foreignObject|<image/i.test(evil), evil.slice(0, 80) + "…");

// the floating toolbar under the selection
await clickOn('[data-layer-button="plant-procreate"]');
const orderBefore = (await state()).layers.indexOf("plant-procreate:decor");
await clickOn('#stage .ov-tools [data-act="back"]');
const orderAfter = (await state()).layers.indexOf("plant-procreate:decor");
check("selection toolbar sends the drawing back", orderAfter === orderBefore - 1, { orderBefore, orderAfter });

// zoom: 100%, then Shift+1 back to fit
await clickOn('[data-ui="zoom-100"]');
const z100 = await page.eval<any>(`sceneStudio.store.getSnapshot().zoom`);
await page.eval(`document.querySelector('#stage [data-layer="plant-procreate"]').focus()`);
await keyWith("!", "Digit1", SHIFT, 49);
const zFit = await page.eval<any>(`sceneStudio.store.getSnapshot().zoom`);
check("100% and Shift+1 (fit) zoom the canvas", z100 === 1 && zFit === "fit", { z100, zFit });

// make the plant clickable and give it a link by typing
await clickOn('[data-layer-button="plant-procreate"]');
await clickOn("#clickable");
await clickOn('#inspector input[type="url"]');
await page.send("Input.insertText", { text: "http://shop.example.com/plants" });
await sleep(300);
s = await state();
const plantLink = Object.values(s.links).find((l: any) => l.url?.includes("shop.example.com")) as any;
check("link typed into the URL field", !!plantLink, plantLink);
const hint = await page.eval<string>(`[...document.querySelectorAll(".field-msg")].map((m) => m.textContent).join(" ")`);
check("http is shown as upgraded to https", hint.includes("Will open https://shop.example.com/plants"), hint);

// ---------------------------------------------------------------- frames (ADR 0002)
// three SVG frames through the real file input: the studio asks, and they become one drawing
await setFiles("#file", [1, 2, 3].map((k) => fixture(`steam-mug-${k}.svg`)));
await sleep(800);
check("several drawings at once ask: frames of one drawing, or separate", await page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="choice-frames"]')`));
await clickOn('dialog[open] [data-ui="choice-frames"]');
await sleep(2000);
const FRAMES_STATE = `(() => { const s = sceneStudio.store.getSnapshot(); const l = s.scene.layers.find((x) => x.id === s.sel); const parts = (l.parts || []).filter((p) => p.frames);
  return { id: l.id, type: l.type, counts: parts.map((p) => p.frames.length), lines: (parts.find((p) => p.role === "lines") || parts[0] || {}).frames, fps: parts[0] && parts[0].fps, play: parts[0] && parts[0].play,
    oneBox: parts.every((p) => new Set(p.frames.map((id) => { const a = s.scene.assets[id]; return JSON.stringify([a.bbox, a.width, a.height, a.crop]); })).size === 1),
    meta: (document.querySelector(".insp-meta") || {}).textContent, errs: sceneStudio.validateScene(s.scene) }; })()`;
const mug = await page.eval<any>(FRAMES_STATE);
check("three SVG frames become one drawing whose frames share one box", mug.counts.length === 2 && mug.counts.every((n: number) => n === 3) && mug.oneBox && !mug.errs.length && /3 frames at 6 fps in one \d+×\d+ box/.test(mug.meta), mug);

// hold frame 2: the others show faintly behind it (onion skin)
await clickOn('[data-ui="frames"] [data-frame="1"]');
const onion = await page.eval<string[]>(`[...document.querySelectorAll('#stage [data-layer="${mug.id}"] .frs')].map((st) => [...st.children].map((f) => getComputedStyle(f).opacity).join(" "))`);
check("choosing a frame holds it on the canvas with an onion skin of the others", onion.length === 2 && onion.every((x) => x === "0.2 1 0.2"), onion);
// Alt+Left moves it to the front; the speed slider and the play mode by keyboard
await keyWith("ArrowLeft", "ArrowLeft", ALT, 37);
const moved = await page.eval<any>(FRAMES_STATE);
check("Alt+Left reorders frames", moved.lines[0] === mug.lines[1] && moved.lines[1] === mug.lines[0], { before: mug.lines, after: moved.lines });
await clickOn("#clickable");
await page.eval(`document.querySelector('[data-ui="frames"] input[type="range"]').focus()`);
await keyWith("ArrowLeft", "ArrowLeft", 0, 37);
await keyWith("ArrowLeft", "ArrowLeft", 0, 37);
await page.eval(`document.querySelector('[data-ui="frames"] select').focus()`);
for (let i = 0; i < 3; i++) await keyWith("ArrowDown", "ArrowDown", 0, 40);
await clickOn("#play-frames");
const timed = await page.eval<any>(FRAMES_STATE);
check("speed and play mode set from the Frames section", timed.fps === 4 && timed.play === "once-on-tap" && timed.type === "object" && /4 fps, on threes/.test(await page.eval<string>(`document.querySelector('[data-ui="frames"] output').textContent`)), { fps: timed.fps, play: timed.play, type: timed.type });

// PNG frames: one PNG, then a second frame from the same canvas through the Frames section's
// file input, then an animated PNG dropped on the section; all trimmed to one shared box
await setFiles("#file", [fixture("blink-1.png")]);
await sleep(1500);
await setFiles("#frame-file", [fixture("blink-2.png")]);
await sleep(1500);
const blink = await page.eval<any>(FRAMES_STATE);
check("a PNG frame added later registers with the first (same crop, same size)", blink.counts[0] === 2 && blink.oneBox && !blink.errs.length, blink);
const section = await center('[data-ui="frames"] [data-ui="add-frames"]');
const dropData = { items: [], files: [fixture("blink-animated.png")], dragOperationsMask: 1 };
for (const type of ["dragEnter", "dragOver", "drop"]) await page.send("Input.dispatchDragEvent", { type, x: section![0], y: section![1], data: dropData });
await sleep(2000);
const apng = await page.eval<any>(FRAMES_STATE);
check("an animated PNG dropped on the Frames section is split and appended", apng.id === blink.id && apng.counts[0] === 4 && apng.oneBox, { counts: apng.counts, oneBox: apng.oneBox, layers: (await state()).layers.length });
await clickOn('[data-ui="frame-remove"]');
const removed = (await page.eval<any>(FRAMES_STATE)).counts[0];
await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", modifiers: CTRL, windowsVirtualKeyCode: 90 });
await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", modifiers: CTRL, windowsVirtualKeyCode: 90 });
await sleep(300);
check("removing a frame, and undo brings it back", removed === 3 && (await page.eval<any>(FRAMES_STATE)).counts[0] === 4, { removed });

// ---------------------------------------------------------------- backgrounds (ADR 0003)
const BOARD = `(() => { const s = sceneStudio.store.getSnapshot(); const proc = (l) => l.type === "background" && l.asset && s.scene.assets[l.asset] && s.scene.assets[l.asset].kind === "procedural";
  const bgs = s.scene.layers.filter((l) => l.type === "background" && !proc(l)); const a = s.scene.assets["paper-texture"];
  return { sel: s.sel, bgs: bgs.map((l) => ({ id: l.id, fit: l.fit, clip: l.clip, first: s.scene.layers[0].id === l.id })), surface: s.scene.layers.filter(proc).map((l) => l.id),
    paper: a && { w: a.width, h: a.height, type: a.url.slice(5, 15), bytes: a.bytes }, inspector: document.getElementById("inspector").getAttribute("aria-label"), errs: sceneStudio.validateScene(s.scene) }; })()`;
await setFiles("#background-file", [fixture("paper-texture.png")]);
await sleep(1500);
let board = await page.eval<any>(BOARD);
check("a paper texture added as the background replaces the mat: untrimmed, WebP, fitted and clipped", board.bgs[0]?.id === "paper-texture" && board.bgs[0].first && board.bgs[0].fit === "cover" && board.bgs[0].clip === true &&
  !board.surface.length && board.paper.type === "image/webp" && board.paper.w === 600 && board.paper.h === 660 && board.inspector === "Background settings" && !board.errs.length, board);
await clickOn('[aria-label="Placement"] input[value="over"] + span');
board = await page.eval<any>(BOARD);
check("Over the mat brings the cutting mat back under it, contained", board.surface.length === 2 && board.bgs[0].fit === "contain" && !board.bgs[0].first, board);
await clickOn('[data-layer-row="teapot-sentinel"] button[aria-haspopup="menu"]');
await clickOn('[data-ui="menu-use-background"]');
await sleep(400);
board = await page.eval<any>(BOARD);
const teapotBg = board.bgs.some((b: any) => b.id === "teapot-sentinel") && !(await state()).layers.includes("teapot-sentinel:decor");
await clickOn('[data-ui="use-drawing"]');
check("Use as background from a drawing's menu, and Use as drawing puts it back", teapotBg && (await state()).layers.includes("teapot-sentinel:decor"), board.bgs);
await clickOn('[data-ui="samples"]');
await clickOn('[data-sample-bg="desk-top"]');
board = await page.eval<any>(BOARD);
const boardHtml = await page.eval<string>(`document.querySelector("#stage .st-svg svg").innerHTML`);
check("the drawn desk top sample goes over the mat; both backgrounds draw clipped, without boil", board.bgs.map((b: any) => b.id).join() === "paper-texture,desk-top" &&
  (boardHtml.match(/<g class="bg" aria-hidden="true" clip-path=/g) || []).length === 2 && !/filter="url\(#ed-b-(paper-texture|desk-top)\)"/.test(boardHtml), board.bgs);

// nothing selected: a press on the empty workspace shows the page settings
const ws = await emptyWorkspace(page);
await page.click(ws[0], ws[1]);
await sleep(250);
const inspLabel = await page.eval<string>(`document.getElementById("inspector").getAttribute("aria-label")`);
check("pressing the empty workspace deselects", (await state()).sel === null && inspLabel === "Page settings", inspLabel);

// palette and dark mode by clicking
await clickOn('input[name="palette"][value="violet-lime"] + .pal-chip');
await clickOn('input[name][value="dark"] + span');
s = await state();
const stageTheme = await page.eval<string>(`document.getElementById("stage").getAttribute("data-theme")`);
check("palette and dark mode applied to the canvas", s.palette === "violet-lime" && s.mode === "dark" && stageTheme === "dark", { palette: s.palette, mode: s.mode, stageTheme });
await clickOn('[aria-label="Motion"] input[value="off"] + span');
const motion = await page.eval<any>(`({ doc: sceneStudio.store.getSnapshot().page.motion, stage: document.getElementById("stage").getAttribute("data-motion") })`);
check("motion set to Off from the page settings", motion.doc === "off" && motion.stage === "off", motion);
await clickOn('[aria-label="Motion"] input[value="auto"] + span');

// typeface and lettering (ADR 0003)
await clickOn('input[name="typeface"][value="Patrick Hand"] + .face-card');
const face = await page.eval<any>(`({ font: sceneStudio.store.getSnapshot().scene.theme.font, css: getComputedStyle(document.querySelector("#stage .bio")).fontFamily })`);
check("a curated typeface from the page settings reaches the canvas", face.font.family === "Patrick Hand" && face.font.weights.join() === "400" && face.css.startsWith('"Patrick Hand"'), face);
const LETTERING = `(() => { const s = sceneStudio.store.getSnapshot(); const lt = s.scene.header && s.scene.header.lettering; const a = lt && s.scene.assets[lt.asset];
  return { kind: a && a.kind, svgs: document.querySelectorAll("#stage .name.lettered .lt").length, shadow: !!document.querySelector("#stage .lt-sh"), sticker: !!document.querySelector("#stage .lettering .sticker"),
    typed: (document.querySelector("#stage .name .vh") || {}).textContent, layers: s.scene.layers.length, errs: sceneStudio.validateScene(s.scene) }; })()`;
await setFiles("#lettering-file", [fixture("pia-lettering.svg")]);
await sleep(1200);
let lt = await page.eval<any>(LETTERING);
check("vector lettering replaces the visible name, with its riso shadow; the typed name stays for screen readers", lt.kind === "svg-inline" && lt.svgs === 2 && lt.shadow && lt.typed === "Your Name" && !lt.errs.length, lt);
await clickOn('[data-ui="remove-lettering"]');
await setFiles("#lettering-file", [fixture("pia-lettering.png")]);
await sleep(1200);
lt = await page.eval<any>(LETTERING);
check("raster lettering: one copy, on a paper sticker in dark mode, no shadow", lt.kind === "raster" && lt.svgs === 1 && !lt.shadow && lt.sticker, lt);
await setFiles("#file", [fixture("pia-lettering.svg")]);
await sleep(1200);
const layersBefore = (await page.eval<any>(LETTERING)).layers;
await clickOn('[data-ui="use-lettering"]');
await sleep(800);
lt = await page.eval<any>(LETTERING);
check("Use as name lettering moves a drawing into the header", lt.kind === "svg-inline" && lt.svgs === 2 && lt.layers === layersBefore - 1, { ...lt, layersBefore });
writeFileSync(join(out, "studio-edit.png"), await page.screenshot());

// preview, and a real tap inside the sandboxed frame
await clickOn('[data-ui="view-preview"]');
await sleep(1500);
// The drawing is measured once the page's runtime has run and its typeface has arrived (the
// wait drawingInFrame makes): the typeface chosen above comes from Google Fonts, and moves the
// drawing when it arrives, which a measure taken before it once missed.
await page.frameCall(undefined, `async () => { for (let i = 0; i < 100 && !document.documentElement.dataset.boil; i++) await new Promise((r) => setTimeout(r, 100)); await document.fonts.ready; }`);
const objRect = await page.frameEval<[number, number] | null>(`(() => { const o = document.querySelector('.obj[data-k="link"] .lift image'); if (!o) return null; const r = o.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height * 0.8]; })()`);
const frameRect = await page.eval<[number, number]>(`(() => { const r = document.getElementById("preview").getBoundingClientRect(); return [r.x, r.y]; })()`);
if (objRect) await page.click(frameRect[0] + objRect[0], frameRect[1] + objRect[1]);
await sleep(600);
const tapped = await page.frameEval<any>(`({ title: document.getElementById("tt").textContent, pressed: document.querySelector('.obj[data-k="link"]').getAttribute("aria-pressed"), boil: document.documentElement.dataset.boil, csp: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') })`);
check("tapping a drawing in the preview opens its panel", tapped.pressed === "true" && tapped.title.length > 0, tapped);

// Tap to focus (issue 14): the same tap brings up the drawing's link in the inspector beside the
// preview, with the focus in its Title field, scrolled into the panel.
/** The selection, its link's title, and where the studio's focus is: a field of the inspector by its name, or another element by its id or tag. */
const FOCUSED = `(() => { const s = sceneStudio.store.getSnapshot(), l = s.scene.layers.find((x) => x.id === s.sel), a = document.activeElement;
  const r = a.getBoundingClientRect(), p = document.getElementById("inspector").getBoundingClientRect(), inside = !!(a.closest && a.closest("#inspector"));
  return { sel: s.sel, title: l && l.slotId ? s.page.links[l.slotId].title : null, inspector: document.getElementById("inspector").getAttribute("aria-label"),
    focus: inside ? a.getAttribute("name") : a.id || a.tagName, value: "value" in a ? a.value : null, inView: inside && r.top >= p.top && r.bottom <= p.bottom }; })()`;
/**
 * The centre of a slot's drawing in the frame attached last, scrolled into that frame's view, in
 * the studio's coordinates. It waits for the page's runtime to have run (its script waits for the
 * typeface's stylesheet) and for the typeface, which moves the drawing when it arrives.
 */
const drawingIn = async (frameSelector: string, slot: string): Promise<[number, number]> => {
  const box = await page.call<[number, number]>(`(sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x, r.y]; }`, frameSelector);
  const at = (await drawingInFrame(page, slot))!;
  return [box[0] + at[0], box[1] + at[1]];
};
/** What the page in the preview frame shows: whether its runtime has run, its panel, and whether the panel is in the frame's view. */
const PANE = `({ same: window.__sameDocument === true, ran: !!document.documentElement.dataset.boil, title: document.getElementById("tt").textContent,
  pressed: [...document.querySelectorAll('.obj[aria-pressed="true"]')].map((o) => o.getAttribute("data-k")).join(), open: !document.getElementById("tb").hidden,
  scrolled: Math.round(scrollY), inView: (() => { const r = document.querySelector(".tag").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })() })`;
interface Pane { same: boolean; ran: boolean; title: string; pressed: string; open: boolean; scrolled: number; inView: boolean }
/** PANE, asked again until `done` holds or 5 s pass: an edit reloads the frame, and the page in it may be between two documents. */
async function previewShows(done: (p: Pane) => boolean): Promise<Pane | null> {
  let last: Pane | null = null;
  for (let i = 0; i < 25; i++) {
    try { last = await page.frameEval<Pane>(PANE); if (done(last)) return last; } catch { /* the frame is between two documents */ }
    await sleep(200);
  }
  return last;
}
/** FOCUSED, asked until the focus is in a link's Title and the field is in view: the panel scrolls to it smoothly, for as long as that takes. */
const titleFocused = () => settled(() => page.eval<any>(FOCUSED), (f) => f.focus === "link-title" && f.inView === true);
const ownTap = await titleFocused();
check("in a scene of your own the tap also brings up the drawing's link, with the focus in its Title field, in view",
  ownTap.sel === "plant-procreate" && ownTap.inspector === "Drawing settings" && ownTap.focus === "link-title" && ownTap.value === ownTap.title && ownTap.inView === true, ownTap);

// the mug plays its frames once per tap in the preview, holds the last, and replays on the next tap.
// Media emulation does not reach the out-of-process preview frame, so it follows this machine's
// own setting first: with reduced motion, frame 1 holds.
const mugAt = await page.frameEval<[number, number]>(`(() => { const r = document.querySelector(".fro").closest(".obj").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height * 0.75]; })()`);
const shown = `[...document.querySelector(".fro").children].map((f) => getComputedStyle(f).opacity).join(" ")`;
const tapMug = async () => { await page.click(frameRect[0] + mugAt[0], frameRect[1] + mugAt[1]); return page.frameEval<string>(shown); };
for (const reduce of [true, false]) {
  await page.frameSend("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] });
  await sleep(200);
  const first = await tapMug();
  await sleep(1100);
  const held = await page.frameEval<string>(shown);
  const again = await tapMug();
  const fr = await page.frameEval<string>(`document.documentElement.dataset.fr`);
  if (reduce) check("with reduced motion the preview holds frame 1", first === "1 0 0" && held === "1 0 0" && again === "1 0 0", { first, held, again });
  else check("once-on-tap plays from frame 1, holds the last frame, and replays on the next tap", first === "1 0 0" && held === "0 0 1" && again === "1 0 0" && fr === "on", { first, held, again, fr });
}
writeFileSync(join(out, "studio-preview.png"), await page.screenshot());

// export, then import into a fresh canvas
await hookDownloads();
await clickOn('[data-ui="export"]');
await sleep(400);
const exportText = await page.eval<string>(`document.querySelector("dialog[open]")?.textContent || ""`);
for (const b of ["dl-page", "dl-scene", "dl-data"]) await clickOn(`dialog[open] [data-ui="${b}"]`);
await sleep(300);
const files = await downloads();
const names = Object.keys(files);
const html = files[names.find((n) => n.endsWith(".html"))!] || "";
check("export dialog offers the three files", names.length === 3 && /no external scripts/i.test(exportText), names);
check("exported page has no external script and a CSP", !/<script[^>]+src=/i.test(html) && html.includes("Content-Security-Policy") && html.includes("data:image/png;base64"), `${html.length} B`);
check("the exported page is the published one, not the preview's: its runtime data has no editor flag, so it posts nothing to a frame's parent",
  html.includes('"demo":false') && !html.includes('"ed":'), html.slice(html.indexOf('"motion":'), html.indexOf('"motion":') + 40));
const exported = JSON.parse(dataBlock(html)) as Record<string, unknown>, exportPolicy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] ?? "";
check("the exported page carries no ids, so it sends no view, no click and no times (plan §6.4), and its policy lets it send nothing anywhere",
  !("p" in exported) && !("r" in exported) && exportPolicy.includes("default-src 'none'") && !exportPolicy.includes("connect-src"), { keys: Object.keys(exported), policy: exportPolicy });
for (const n of names) writeFileSync(join(out, n), files[n]!);
const beforeImport = await page.eval<string>(`JSON.stringify({ s: sceneStudio.store.getSnapshot().scene, p: sceneStudio.store.getSnapshot().page })`);
await page.eval(`document.querySelector("dialog[open]")?.close()`);
await clickOn('[data-ui="more"]');
await clickOn('[data-ui="menu-reset"]');
await clickOn('dialog[open] [data-ui="reset-blank"]');
await sleep(300);
check("start over empties the canvas", (await state()).layers.length === 2);
await setFiles("#import-file", names.filter((n) => n.endsWith(".json")).map((n) => join(out, n)));
await sleep(1200);
const afterImport = await page.eval<string>(`JSON.stringify({ s: sceneStudio.store.getSnapshot().scene, p: sceneStudio.store.getSnapshot().page })`);
check("re-import restores scene and page exactly", afterImport === beforeImport, `${afterImport.length} B`);
check("the round trip carries backgrounds, lettering and the typeface", /"type":"background","name":"Paper texture"/.test(afterImport) && /"lettering":\{"asset"/.test(afterImport) && /"family":"Patrick Hand"/.test(afterImport));

// a realistic export: Pia's desk with the paper texture under it and her lettered name, against the plan's budget
await clickOn('[data-ui="view-edit"]');
await deskWithBoard(page);
await hookDownloads();
await clickOn('[data-ui="export"]');
await sleep(400);
await clickOn('dialog[open] [data-ui="dl-page"]');
await sleep(300);
const piaHtml = Object.values(await downloads())[0] || "";
await page.eval(`document.querySelector("dialog[open]")?.close()`);
writeFileSync(join(out, "pia-board-lettering.html"), piaHtml);
const piaGz = gzipSync(Buffer.from(piaHtml), { level: 9 }).length;
check(`Pia's desk with a paper background and lettering exports within the ${BUDGET.html / 1024} KB compressed budget`, piaGz <= BUDGET.html && piaHtml.includes("data:image/webp") && piaHtml.includes('class="name lettered"'),
  { raw: `${(piaHtml.length / 1024).toFixed(1)} KB`, gzip: `${(piaGz / 1024).toFixed(1)} KB` });

// keyboard: Tab reaches the skip link first, and focus is drawn
await clickOn('[data-ui="view-edit"]');
const savedLayers = (await state()).layers.join(",");
await page.goto(target, 1200); // work is autosaved; a fresh load puts the focus start at the top
check("autosave brings the work back after a reload", (await state()).layers.join(",") === savedLayers, savedLayers);
await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
await sleep(200);
const focusRing = await page.eval<any>(`(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { el: a.className, text: a.textContent, outline: cs.outlineStyle, top: a.getBoundingClientRect().top }; })()`);
check("Tab lands on a visible skip link with a focus ring", focusRing.el === "skip" && focusRing.outline !== "none" && focusRing.top >= 0, focusRing);

// the chrome follows the OS; the page keeps its own appearance
const pageTheme = await page.eval<string | null>(`document.getElementById("stage").getAttribute("data-theme")`);
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "dark" }] });
await sleep(300);
const dark = await page.eval<any>(`({ chrome: getComputedStyle(document.querySelector(".panel")).backgroundColor, page: document.getElementById("stage").getAttribute("data-theme") })`);
check("dark chrome, page appearance unchanged", dark.chrome === "rgb(24, 24, 27)" && dark.page === pageTheme, { ...dark, before: pageTheme });
writeFileSync(join(out, "studio-dark.png"), await page.screenshot());
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });

// phone width: canvas on top, Layers and the inspector as tabs
await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
await sleep(500);
const sw = await page.eval<number>(`document.documentElement.scrollWidth`);
check("no horizontal scrolling at 375 px", sw <= 375, { scrollWidth: sw });
await clickOn("#tab-inspect");
const tabbed = await page.eval<any>(`({ layers: document.getElementById("panel-layers").hidden, inspector: document.getElementById("inspector").hidden, selected: document.getElementById("tab-inspect").getAttribute("aria-selected") })`);
check("phone tabs switch between Layers and the inspector", tabbed.layers === true && tabbed.inspector === false && tabbed.selected === "true", tabbed);
await clickOn("#tab-layers");
writeFileSync(join(out, "studio-375.png"), await page.screenshot());
// the top bar on narrower phones too: the product mark, a picture, gives way below 344 px
const phoneBars: Record<number, TopBar & { mark: boolean }> = {};
for (const width of [...PHONES, 343]) {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 812, deviceScaleFactor: 2, mobile: true });
  phoneBars[width] = await settled(() => page.eval<(typeof phoneBars)[number]>(`({ ...${TOP_BAR}, mark: document.querySelector(".brand-mark").getClientRects().length > 0 })`), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
}
check("the top bar at 375, 360, 344 and 320 px: its groups 8 px apart or more, nothing off the side, every control its own under a press; the product mark there down to 344 px and gone at 343",
  Object.entries(phoneBars).every(([width, b]) => fitsPhone(b) && b.mark === Number(width) >= 344), phoneBars);
await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });

const errors = page.logs.filter((l, i) => /^(error|exception|console\.error)/i.test(l) && !/fonts\.g/.test(l)
  && !(i >= hostileFrom && i < hostileTo && HANDLER_REFUSED.test(l)));
check("console is clean", errors.length === 0, errors.join(" | ").slice(0, 600));

// The build's Content Security Policy (apps/studio/vite.config.ts) is the layer behind the
// sanitisers: markup that reaches the studio's DOM must not be able to run script. A refusal
// during the run above would have shown in the console check; this injects a handler on
// purpose. The dev server has no policy, so there is nothing to check against it.
const policy = await page.eval<string>(`(document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || ""`);
if (process.argv[2] && !policy) console.log("SKIP  Content Security Policy checks: this target has no policy (the dev server)");
else {
  check("the build names its scripts by hash in a Content Security Policy",
    /default-src 'none'/.test(policy) && /script-src 'sha256-[^;]+/.test(policy) && !/script-src[^;]*'unsafe-(inline|eval)'/.test(policy), policy.slice(0, 90));
  // The hostile drawing as its file holds it, put into the studio's own document as if the sanitiser
  // had missed all of it, and each event its handlers wait for sent to them.
  const hostile = await page.call<{ handlers: number; refused: number; ran: string[] }>(`(markup) => new Promise((done) => {
    let refused = 0;
    const ran = [], alertBefore = window.alert;
    const hear = (e) => { if (e.violatedDirective === "script-src-attr") refused++; };
    document.addEventListener("securitypolicyviolation", hear);
    window.alert = (said) => { ran.push(said); };
    const d = document.createElement("div");
    d.innerHTML = markup;
    document.body.append(d);
    const handlers = [...d.querySelectorAll("*")].flatMap((el) => el.getAttributeNames().filter((n) => n.startsWith("on")).map((n) => [el, n.slice(2)]));
    for (const [el, type] of handlers) el.dispatchEvent(new Event(type));
    setTimeout(() => { d.remove(); window.alert = alertBefore; document.removeEventListener("securitypolicyviolation", hear); done({ handlers: handlers.length, refused, ran }); }, 500);
  })`, readFileSync(fixture("malicious.svg"), "utf8"));
  check("the policy refuses every handler of the hostile drawing were its markup to reach the studio, and none runs",
    hostile.handlers > 0 && hostile.refused >= hostile.handlers && hostile.ran.length === 0, hostile);
  const probe = await page.eval<{ ran: boolean; blocked: string }>(`new Promise((done) => {
    let blocked = "";
    document.addEventListener("securitypolicyviolation", (e) => { blocked = e.violatedDirective; }, { once: true });
    const d = document.createElement("div");
    d.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="window.__cspProbe=1" onerror="window.__cspProbe=1">';
    document.body.append(d);
    setTimeout(() => { d.remove(); done({ ran: !!window.__cspProbe, blocked }); }, 500);
  })`);
  check("markup injected into the studio cannot run script", probe.ran === false && probe.blocked.startsWith("script-src"), probe);
}

// The scene picker (issue 12), with work on the canvas: Pia's desk with a background and lettering.
await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(300);
const sceneJson = () => page.eval<string>(`JSON.stringify(sceneStudio.store.getSnapshot().scene)`);
const mine = await sceneJson();
const pickerFrom = page.logs.length;

// by keyboard: the More menu, down to the picker's entry, Enter
await page.eval(`document.querySelector('[data-ui="more"]').focus()`);
await pressEnter();
for (let i = 0; i < 6 && (await page.eval<string>(`document.activeElement.getAttribute("data-ui") || ""`)) !== "menu-scenes"; i++) await keyWith("ArrowDown", "ArrowDown", 0, 40);
await pressEnter();
await sleep(500);
const byKeyboard = await picker();
check("the keyboard opens the scene picker from the More menu, with the focus on its heading; it lists the scenes that ship",
  byKeyboard?.focus === "picker-h" && byKeyboard.cards.map((c) => c.id).join() === shipped.map((sc) => sc.id).join() && byKeyboard.cards.every((c, i) => c.name === shipped[i]!.name && c.sandbox === "allow-scripts"),
  { focus: byKeyboard?.focus, listed: byKeyboard?.cards.map((c) => c.name) });
if (!process.argv[2]) {
  const built = readFileSync(join(root, "apps/studio/dist/index.html"), "utf8");
  check("the second scene is a test fixture: the build does not contain it", !built.includes(`"${second.scene.id}"`) && !built.includes(second.scene.name) && !built.includes(second.sample.profile.displayName), second.scene.name);
}
await pressTab();
const onClose = (await picker())?.focus;
await pressTab();
const onUse = await picker();
await pressTab();
await pressTab();
// whichever scenes ship: the studio's focus is on the first card's frame, and in exactly one frame it is on a drawing
const inCard = await picker();
const focusedIn = await Promise.all(Array.from({ length: page.frameCount() }, (_, i) => page.frameEval<string>(`document.activeElement.getAttribute("role") || document.activeElement.tagName`, i)));
const inFrame = { studio: inCard?.focus, card: inCard?.focusScene, frame: focusedIn.filter((role) => role === "button").join() };
check("Tab goes to Close, to the first card's button, named for its scene, and on into the card's live page",
  onClose === "picker-close" && onUse?.focus === "scene-use" && onUse.focusScene === shipped[0]!.id && onUse.cards[0]!.use === `Use this scene ${shipped[0]!.name}`
  && inFrame.studio === "scene-frame" && inFrame.card === shipped[0]!.id && inFrame.frame === "button",
  { onClose, onUse: onUse?.focus, named: onUse?.cards[0]!.use, inFrame });
for (let i = 0; i < 4 && (await picker())?.focus !== "scene-use"; i++) await pressTab(SHIFT);
await keyWith("Escape", "Escape", 0, 27);
const escaped = await page.eval<any>(`({ open: !!document.querySelector("dialog.picker[open]"), focus: document.activeElement.getAttribute("data-ui") })`);
check("Escape closes the picker, its frames go with it, and the focus returns to the More button", escaped.open === false && escaped.focus === "more" && page.frameCount() === 0 && (await sceneJson()) === mine, { ...escaped, frames: page.frameCount() });

// the question before work is replaced: No keeps the work, and the picker stays to choose again
await clickOn('[data-ui="more"]');
await clickOn('[data-ui="menu-scenes"]');
await clickOn(`dialog.picker [data-scene="${shipped[0]!.id}"] [data-ui="scene-use"]`);
const asked = await page.eval<string>(`(document.querySelector("dialog[open] #replace-h") || {}).textContent || ""`);
await clickOn('dialog[open] [data-ui="replace-cancel"]');
const afterNo = await picker();
check("choosing a scene over work asks first, and Cancel leaves the work alone and the picker open", asked === `Open ${shipped[0]!.name}?` && (await sceneJson()) === mine && !!afterNo, { asked, picker: !!afterNo });
await clickOn('[data-ui="picker-close"]');
await sleep(300);
const closedByMouse = await page.eval<any>(`({ focus: document.activeElement.getAttribute("data-ui"), tooltips: document.querySelectorAll(".tooltip").length })`);
check("closed with the mouse, the picker returns the focus to the More button, and no tooltip opens for it", closedByMouse.focus === "more" && closedByMouse.tooltips === 0, closedByMouse);

// two scenes: the ones that ship and the fixture. Motion is forced, so the frames boil whatever this machine's setting.
await page.call(`(scenes) => { sceneStudio.store.set({ forceMotion: true }); sceneStudio.openPicker(scenes); }`, twoScenes);
await sleep(1500);
const two = await picker();
const card = (id: string) => two?.cards.find((c) => c.id === id);
check("given a second scene, the picker shows a card for each: its name, who it was drawn for and its links in plain words",
  two?.cards.map((c) => c.id).join() === [...shipped.map((sc) => sc.id), second.scene.id].join() && two.cards.every((c) => c.sandbox === "allow-scripts")
  && card("desk")?.name === "Illustrator's desk" && card("desk")?.audience === "Drawn for illustrators" && card("desk")?.slots === "Portfolio, Shop, Commissions, Social, Newsletter"
  && card("small-desk")?.name === "Small desk" && card("small-desk")?.audience === "Drawn for writers and poets" && card("small-desk")?.slots === "Newsletter, Notebook, Commissions"
  && card("small-desk")?.use === "Use this scene Small desk"
  && twoScenes.every((e) => card(e.scene.id)?.count === `${e.scene.slots.length} ${e.scene.slots.length === 1 ? "link" : "links"}`), // the links a page on it gets
  two?.cards.map((c) => `${c.name} · ${c.audience} · ${c.count}: ${c.slots}`));

// Each card's frame is the published page, running: its script ran under the studio's policy, and
// its lines boil. The page times its own boil and holds still on a machine too slow for it
// (tools/verify-runtime.ts checks that rule); a frame that did so is running all the same.
const LIVE = `new Promise((done) => { const t = document.querySelector("filter.boil feTurbulence"), seen = new Set(); const iv = setInterval(() => seen.add(t && t.getAttribute("seed")), 40);
  setTimeout(() => { clearInterval(iv); const fcp = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
    done({ name: (document.querySelector(".name") || {}).textContent || "", boil: document.documentElement.dataset.boil, ms: Number(document.documentElement.dataset.boilMs) || 0, seeds: seen.size, objects: document.querySelectorAll(".obj").length, width: innerWidth,
      policy: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'), painted: fcp ? Math.round(fcp.startTime) : -1 }); }, 900); })`;
interface Live { name: string; boil?: string; ms: number; seeds: number; objects: number; width: number; policy: boolean; painted: number }
/** Which frame is which scene's card, by scene id: a frame is known by the name on its sample page. */
const frameOf: Record<string, number> = {};
let live: Live[] = [];
const boils = (f: Live) => f.boil === "on" && f.seeds > 1, tooSlow = (f: Live) => f.boil === "static" && f.ms > 40 && f.seeds === 1;
for (let attempt = 0; attempt < 4; attempt++) { // the frames attach a moment after the cards appear; the boil measures itself before it settles, and may try twice
  live = await Promise.all(Array.from({ length: page.frameCount() }, (_, i) => page.frameEval<Live>(LIVE, i)));
  if (live.length === twoScenes.length && live.every((f) => boils(f) || tooSlow(f))) break;
  await sleep(1200);
}
for (const e of twoScenes) frameOf[e.scene.id] = live.findIndex((f) => f.name.includes(e.sample.profile.displayName));
check(`each card is the published page in a sandboxed frame, running under the studio's policy: ${live.every(boils) ? "the lines boil" : "its boil timed itself, and holds still on this machine"}`,
  live.length === twoScenes.length && twoScenes.every((e) => live[frameOf[e.scene.id]!]?.objects === e.scene.slots.length) // a drawing for every link of the sample
  && live.every((f) => (boils(f) || tooSlow(f)) && f.policy && f.painted >= 0 && f.width === 375), live);
console.log(`NOTE  the cards painted ${live.map((f) => `${f.painted} ms`).join(" and ")} after their frames were made, on this machine. The plan's target is under a second on a mid-range phone, which this does not measure.`);
// only the Preview renders the page with the editor flag (issue 14): a card's page tells the studio nothing
const cardData = await Promise.all(Array.from({ length: page.frameCount() }, (_, i) => page.frameEval<string>(`Object.keys(JSON.parse(document.getElementById("sd").textContent)).join()`, i)));
check("the picker's cards are not the preview: their runtime data has no editor flag", cardData.length === twoScenes.length && cardData.every((keys) => !keys.split(",").includes("ed")), cardData);

// a real tap on a drawing in the second card opens its panel, there and only there
const tapInCard = async (sceneId: string, slot: string) => {
  const frame = await page.call<[number, number, number]>(`(id) => { const f = [...document.querySelectorAll("[data-scene]")].find((c) => c.dataset.scene === id).querySelector("iframe"); f.scrollIntoView({ block: "center" }); const r = f.getBoundingClientRect(); return [r.x, r.y, r.width / f.offsetWidth]; }`, sceneId);
  const at = await page.frameCall<[number, number]>(frameOf[sceneId], `(k) => { scrollTo(0, 0); const r = [...document.querySelectorAll(".obj")].find((o) => o.getAttribute("data-k") === k).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, slot);
  await page.click(frame[0] + at[0] * frame[2], frame[1] + at[1] * frame[2]);
  await sleep(600);
};
const PANEL = `({ pressed: [...document.querySelectorAll('.obj[aria-pressed="true"]')].map((o) => o.getAttribute("data-k")).join(), title: document.getElementById("tt").textContent })`;
await tapInCard(second.scene.id, "newsletter");
const panels = await Promise.all(twoScenes.map((e) => page.frameEval<any>(PANEL, frameOf[e.scene.id])));
const tappedCard = { tapped: panels[panels.length - 1], others: panels.slice(0, -1).map((p) => p.pressed).join("") }; // the fixture's card is the last
check("a tap on a drawing in a card opens its panel, in that card alone", tappedCard.tapped.pressed === "newsletter" && tappedCard.tapped.title === second.sample.links.newsletter!.title && tappedCard.others === "", tappedCard);
writeFileSync(join(out, "studio-picker.png"), await page.screenshot());
await page.eval(`sceneStudio.store.set({ forceMotion: false })`);
await sleep(300);

// by keyboard to the second card, through the first card's page, and Enter; then the question, answered by keyboard
await page.eval(`document.getElementById("picker-h").focus()`);
let tabs = 0;
for (; tabs < 60; tabs++) {
  await pressTab();
  const at = await picker();
  if (at?.focus === "scene-use" && at.focusScene === second.scene.id) break;
}
await pressEnter();
const askedSecond = await page.eval<any>(`({ title: (document.querySelector("dialog[open] #replace-h") || {}).textContent || "", focus: document.activeElement.getAttribute("data-ui") })`);
for (let i = 0; i < 3 && (await page.eval<string>(`document.activeElement.getAttribute("data-ui") || ""`)) !== "replace-ok"; i++) await pressTab();
await pressEnter();
await sleep(400);
const chosen = await page.eval<any>(OPENED);
check("chosen with the keyboard, the second scene opens in the links-only mode with its own defaults",
  tabs < 60 && askedSecond.title === `Open ${second.scene.name}?` && chosen.picker === false && chosen.id === second.scene.id && chosen.license === "builtin" && chosen.view === "edit"
  && chosen.panel === "Links" && chosen.name === second.scene.name && chosen.rows === second.scene.fallback.order.join() && chosen.titles === defaultTitles(second.scene) && chosen.urls === ""
  && chosen.palette === second.scene.theme.defaultPalette && chosen.palettes === 2 && chosen.heading === second.scene.fallback.heading && chosen.errs.length === 0
  && chosen.toast.startsWith(`Opened ${second.scene.name}.`),
  { tabs: tabs + 1, asked: askedSecond.title, id: chosen.id, rows: chosen.rows, titles: chosen.titles, palette: chosen.palette, palettes: chosen.palettes, errs: chosen.errs });
check("undo brings back the work the scene replaced", await page.call<boolean>(`(before) => { sceneStudio.store.undo(); const was = JSON.stringify(sceneStudio.store.getSnapshot().scene) === before; sceneStudio.store.redo(); return was; }`, mine)
  && (await page.eval<string>(`sceneStudio.store.getSnapshot().scene.id`)) === second.scene.id);

// nothing typed on a ready-made scene's page: going to another scene asks nothing
await clickOn('[data-ui="more"]');
await clickOn('[data-ui="menu-scenes"]');
await clickOn('dialog.picker [data-scene="desk"] [data-ui="scene-use"]');
await sleep(400);
const switched = await page.eval<any>(OPENED);
check("from a ready-made scene with nothing typed, another opens without a question", switched.asked === "" && switched.picker === false && switched.id === "desk", { asked: switched.asked, id: switched.id });
const pickerErrors = page.logs.slice(pickerFrom).filter((l) => /^(error|exception|console\.error)/i.test(l) && !/fonts\.g/.test(l));
check("the console stayed clean through the picker: no script of a card was refused", pickerErrors.length === 0, pickerErrors.join(" | ").slice(0, 600));

// Links-only mode (issue 13): a built-in scene is filled in, not designed. The canvas only
// selects; the drawings cannot be changed by mouse, keyboard, a dropped file or code; and
// what is typed in a link's form reaches the page.
const builtIn0 = await sceneJson();
const mode = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return {
  license: s.scene.license, panel: document.getElementById("panel-layers").getAttribute("aria-label"),
  rows: [...document.querySelectorAll("[data-link-row]")].map((r) => r.getAttribute("data-link-row")).join(","),
  upload: !!document.querySelector('[data-ui="upload"], [data-ui="drop"], #file'), nameField: !!document.querySelector(".name-input"),
  editorMarkup: document.querySelectorAll("#stage [data-layer]").length, objects: document.querySelectorAll("#stage g[data-k]").length,
  urls: Object.values(s.page.links).map((l) => l.url).join(""), errs: [...sceneStudio.validateScene(s.scene), ...sceneStudio.validatePage(s.page, s.scene)],
}; })()`);
check("a ready-made scene opens in the links-only mode, with a new page to fill in",
  mode.license === "builtin" && mode.panel === "Links" && mode.rows === "portfolio,shop,commissions,social,newsletter" && !mode.upload && !mode.nameField
  && mode.editorMarkup === 0 && mode.objects === 5 && mode.urls === "" && mode.errs.length === 0, mode);

const catAt = await center('#stage g[data-k="newsletter"]');
await page.drag(catAt!, [catAt![0] + 70, catAt![1] - 50]);
await sleep(300);
const dragged = await page.eval<any>(`({ sel: sceneStudio.store.getSnapshot().sel, handles: document.querySelectorAll("#stage .ov *, #stage .ov-tools").length })`);
check("a drag on the canvas moves nothing and picks nothing", (await sceneJson()) === builtIn0 && dragged.sel === null && dragged.handles === 0, dragged);
await page.click(catAt![0], catAt![1]);
await sleep(300);
const pressed = await page.eval<any>(`({ sel: sceneStudio.store.getSnapshot().sel, inspector: document.getElementById("inspector").getAttribute("aria-label"),
  title: (document.querySelector('[data-ui="slot-title"]') || {}).textContent, handles: document.querySelectorAll("#stage .ov *, #stage .ov-tools").length })`);
check("a click on a drawing selects it, with its link's form and no handles", (await sceneJson()) === builtIn0 && pressed.sel === "cat" && pressed.inspector === "Link settings" && pressed.title === "Cat" && pressed.handles === 0, pressed);

await page.eval(`document.querySelector('#stage g[data-k="newsletter"]').focus()`);
for (const [key, code] of [["ArrowRight", "ArrowRight"], ["]", "BracketRight"], ["+", "Equal"], ["Delete", "Delete"], ["PageUp", "PageUp"]]) await page.key(key!, code!);
await sleep(200);
check("the keys that move, turn, resize, delete and reorder do nothing", (await sceneJson()) === builtIn0, { layers: (await state()).layers.length });

const toastFrom = await page.eval<string>(`(document.getElementById("toast") || {}).textContent || ""`);
const lockedDrop = { items: [], files: [fixture("plant-procreate.png")], dragOperationsMask: 1 };
for (const type of ["dragEnter", "dragOver", "drop"]) await page.send("Input.dispatchDragEvent", { type, x: dropAt[0], y: dropAt[1], data: lockedDrop });
await sleep(600);
const refusal = await page.eval<any>(`({ toast: (document.getElementById("toast") || {}).textContent || "", veil: document.querySelector(".app").classList.contains("dropping") })`);
check("a dropped file is refused, with the reason", (await sceneJson()) === builtIn0 && refusal.toast !== toastFrom && /ready-made scene/.test(refusal.toast) && refusal.veil === false, refusal);

const forced = await page.eval<any>(`(() => {
  const ok = sceneStudio.store.change((s) => { s.scene.layers.pop(); s.scene.name = "Mine"; s.page.profile.displayName = "Changed with it"; });
  const s = sceneStudio.store.getSnapshot();
  return { ok, name: s.page.profile.displayName };
})()`);
check("a change to the scene made in code is undone as a whole", forced.ok === false && forced.name !== "Changed with it" && (await sceneJson()) === builtIn0, forced);

// the link's form: what is typed reaches the canvas and the preview, within the limits
await typeInto('#inspector [name="link-title"]', "Letters from my desk");
await typeInto('#inspector [name="url"]', "example.com/letter");
const typed = await page.eval<any>(`(() => { const l = sceneStudio.store.getSnapshot().page.links.newsletter; const f = (n) => document.querySelector('#inspector [name="' + n + '"]'); return {
  title: l.title, url: l.url, panel: (document.querySelector("#stage #ed-tt") || {}).textContent, list: (document.querySelector('#stage .st-list a[data-k="newsletter"]') || {}).textContent,
  note: [...document.querySelectorAll("#inspector .field-msg")].map((m) => m.textContent).filter(Boolean).join(" | "),
  count: f("link-title").closest(".field").querySelector(".count").textContent,
  limits: [f("link-title").maxLength, f("link-description").maxLength, f("link-cta").maxLength].join(","), row: document.querySelector('[data-link-row="newsletter"] .layer-note'),
}; })()`);
check("typing in a link's form updates the page, with counts, limits and the address it will open",
  typed.title === "Letters from my desk" && typed.url === "example.com/letter" && typed.panel === "Letters from my desk" && /Letters from my desk/.test(typed.list || "")
  && /Will open https:\/\/example\.com\/letter/.test(typed.note) && typed.count === "20/60" && typed.limits === "60,140,40" && typed.row === null, typed);

await typeInto('#inspector [name="link-title"]', "");
const emptied = await page.eval<any>(`({ title: sceneStudio.store.getSnapshot().page.links.newsletter.title, field: document.querySelector('#inspector [name="link-title"]').value,
  msg: document.querySelector('#inspector [name="link-title"]').closest(".field").querySelector(".field-msg").textContent,
  errs: sceneStudio.validatePage(sceneStudio.store.getSnapshot().page, sceneStudio.store.getSnapshot().scene) })`);
check("an emptied title is not stored: the page keeps the last one and the field says why", emptied.title === "Letters from my desk" && emptied.field === "" && /needs a title/.test(emptied.msg) && emptied.errs.length === 0, emptied);
await typeInto('#inspector [name="link-title"]', "Letters from my desk");

await typeInto('#inspector [name="url"]', "my shop");
const notAddress = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); const f = document.querySelector('#inspector [name="url"]'); return {
  url: s.page.links.newsletter.url, field: f.value, msg: f.closest(".field").querySelector(".field-msg").textContent,
  row: (document.querySelector('[data-link-row="newsletter"] .layer-note') || {}).textContent, errs: sceneStudio.validatePage(s.page, s.scene) }; })()`);
check("text that is not an address stays in the field and out of the page", notAddress.url === "" && notAddress.field === "my shop" && notAddress.msg.includes("has no address")
  && notAddress.row === "No address" && notAddress.errs.length === 0, notAddress);
await typeInto('#inspector [name="url"]', "example.com/letter");

await clickOn('[data-ui="view-preview"]');
await sleep(500);
const inPreview = await page.eval<boolean>(`document.getElementById("preview").srcdoc.includes("Letters from my desk") && document.getElementById("preview").srcdoc.includes("https://example.com/letter")`);

// Tap to focus (issue 14), in the links-only mode: a real tap on the envelope in the preview
// opens its panel in the page and brings up the commissions link beside it, the focus in its title
const previewFrom = page.logs.length;
await sleep(1000);
const envelope = await drawingIn("#preview", "commissions");
await page.frameEval(`window.__sameDocument = true`); // gone if the frame reloads
await page.click(envelope[0], envelope[1]);
const byTap = { ...(await titleFocused()), panel: await page.frameEval<any>(PANEL) };
check("a tap on the envelope in the preview opens its panel there and brings up the commissions link beside it, with the focus in its Title field",
  byTap.sel === "envelope" && byTap.inspector === "Link settings" && byTap.focus === "link-title" && byTap.value === byTap.title && byTap.inView === true
  && byTap.panel.pressed === "commissions" && byTap.panel.title === byTap.title, byTap);
const afterTapAlone = await page.frameEval<Pane>(PANE);
check("a tap alone does not reload the preview: the page that was tapped is still there, its panel open", afterTapAlone.same && afterTapAlone.open && afterTapAlone.pressed === "commissions", afterTapAlone);
// Another device puts a new frame in the document, which loads the page afresh. The page is
// rendered again for it, so it arrives with the tapped envelope's panel open, as the form beside
// it says, though nothing has been edited since the tap.
await clickOn('[aria-label="Device"] input[value="full"]');
const fullWidth = await previewShows((f) => f.ran && !f.same && f.open);
await clickOn('[aria-label="Device"] input[value="phone"]');
const phoneAgain = await previewShows((f) => f.ran && !f.same && f.open);
const afterDevices = await page.eval<any>(FOCUSED);
check("a change of device loads the page afresh with the tapped drawing's panel still open, as the form beside it says",
  !!fullWidth && fullWidth.open && fullWidth.pressed === "commissions" && !!phoneAgain && phoneAgain.open && phoneAgain.pressed === "commissions"
  && afterDevices.sel === "envelope" && afterDevices.inspector === "Link settings", { fullWidth, phoneAgain, sel: afterDevices.sel });
// what is typed next shows in the envelope's panel, which is open again when the edited page arrives
await typeInto('#inspector [name="link-title"]', "Commissions, spring");
const typedTap = await previewShows((f) => f.ran && f.title === "Commissions, spring");
const typedFocus = await page.eval<any>(FOCUSED);
check("after a tap, what is typed in the Title shows in the page's open panel with no second tap, and the focus stays in the field",
  !!typedTap && !typedTap.same && typedTap.title === "Commissions, spring" && typedTap.open && typedTap.pressed === "commissions" && typedTap.inView
  && typedFocus.focus === "link-title" && typedFocus.value === "Commissions, spring", { pane: typedTap, focus: typedFocus.focus });
// by keyboard: Tab from the bar into the page in the frame, to the cat, and Enter, as on the page
await page.eval(`document.querySelector('[data-ui="view-preview"]').focus()`);
const onCat = async () => (await page.eval<boolean>(`document.activeElement === document.getElementById("preview")`))
  && (await page.frameEval<string>(`(document.activeElement && document.activeElement.getAttribute("data-k")) || ""`)) === "newsletter";
let presses = 0;
for (; presses < 30 && !(await onCat()); presses++) await pressTab();
await pressEnter();
const byKeys = { ...(await settled(() => page.eval<any>(FOCUSED), (f) => f.sel === "cat" && f.focus === "link-title")), panel: await page.frameEval<any>(PANEL) };
check("by keyboard: Tab into the preview to the cat, then Enter, opens its panel and brings up its link, with the focus in its Title field",
  presses < 30 && byKeys.sel === "cat" && byKeys.focus === "link-title" && byKeys.value === "Letters from my desk" && byKeys.value === byKeys.title && byKeys.panel.pressed === "newsletter",
  { presses, ...byKeys });
// Messages from anywhere but the preview frame are ignored: one the studio's own window posts in
// the right shape (a file:// page's origin is "null" too), and a real tap in a second sandboxed
// frame that runs the same page, which does post, as the preview would
await page.eval(`window.postMessage({ type: "scena:tap", slot: "commissions" }, "*")`);
await sleep(400);
const afterOwn = await page.eval<any>(FOCUSED);
const framesBefore = page.frameCount();
await page.eval(`new Promise((done) => {
  const f = document.createElement("iframe");
  f.id = "forged";
  f.setAttribute("sandbox", "allow-scripts");
  f.style.cssText = "position:fixed;left:0;top:0;width:375px;height:760px;z-index:1000;border:0;background:#fff";
  window.__forged = [];
  addEventListener("message", (e) => { if (e.source === f.contentWindow) window.__forged.push(e.data); });
  f.addEventListener("load", () => done(true), { once: true });
  f.srcdoc = document.getElementById("preview").srcdoc;
  document.body.append(f);
})`);
for (let i = 0; i < 30 && page.frameCount() === framesBefore; i++) await sleep(100);
await sleep(500);
const forgedAt = await drawingIn("#forged", "commissions");
await page.click(forgedAt[0], forgedAt[1]);
await sleep(800);
const afterForged = { ...(await page.eval<any>(FOCUSED)), sent: await page.eval<any[]>(`window.__forged`), panel: await page.frameEval<any>(PANEL) };
await page.eval(`document.getElementById("forged").remove()`);
await sleep(300);
const previewErrors = page.logs.slice(previewFrom).filter((l) => /^(error|exception|console\.error)/i.test(l) && !/fonts\.g/.test(l));
check("a message that does not come from the preview frame is ignored: from the studio's own window, and from a tap in another frame running the same page",
  afterOwn.sel === "cat" && afterOwn.focus === "link-title" && afterOwn.value === "Letters from my desk"
  && afterForged.sent.length === 1 && afterForged.sent[0].slot === "commissions" && afterForged.panel.pressed === "commissions" // the tap landed, and the frame posted
  && afterForged.sel === "cat" && afterForged.title === "Letters from my desk" && previewErrors.length === 0,
  { own: afterOwn.sel, forged: { sel: afterForged.sel, sent: afterForged.sent, focus: afterForged.focus }, errors: previewErrors.join(" | ").slice(0, 300) });
// A press on the workspace around the page clears the selection, as on the canvas: with the main
// button only. Another button leaves the link's form where it is.
const margin = await page.eval<[number, number]>(`(() => { const r = document.querySelector(".preview").getBoundingClientRect(); return [Math.round(r.x + 12), Math.round(r.y + 12)]; })()`);
const pressMargin = async (button: "left" | "right") => {
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: margin[0], y: margin[1], button, clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: margin[0], y: margin[1], button, clickCount: 1 });
  await sleep(300);
  return page.eval<any>(`({ sel: sceneStudio.store.getSnapshot().sel, inspector: document.getElementById("inspector").getAttribute("aria-label") })`);
};
const afterRight = await pressMargin("right");
const afterLeft = await pressMargin("left");
check("in the preview a press on the workspace around the page clears the selection, with the main button only",
  afterRight.sel === "cat" && afterRight.inspector === "Link settings" && afterLeft.sel === null && afterLeft.inspector === "Page settings", { afterRight, afterLeft });
await page.eval(`sceneStudio.store.select("cat")`); // the checks that follow are about the cat's link
await clickOn('[data-ui="view-edit"]');
await sleep(300);
check("the preview shows what was typed", inPreview === true);

await clickOn("#slot-on");
const off = await page.eval<any>(`({ enabled: sceneStudio.store.getSnapshot().page.links.newsletter.enabled, drawn: !!document.querySelector('#stage g[data-k="newsletter"]'),
  listed: !!document.querySelector('#stage .st-list a[data-k="newsletter"]'), row: (document.querySelector('[data-link-row="newsletter"] .layer-note') || {}).textContent })`);
await clickOn("#slot-on");
const on = await page.eval<any>(`({ enabled: sceneStudio.store.getSnapshot().page.links.newsletter.enabled, drawn: !!document.querySelector('#stage g[data-k="newsletter"]') })`);
check("turning a link off takes its drawing and its list entry off the page, and on brings them back",
  off.enabled === false && off.drawn === false && off.listed === false && off.row === "Off" && on.enabled === true && on.drawn === true, { off, on });

// a link that was turned off with no title (older work could hold one) gets its slot's title back when it comes on
await clickOn("#slot-on");
await page.eval(`sceneStudio.store.change((s) => { s.page.links.newsletter.title = ""; })`);
await clickOn("#slot-on");
const backOn = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return { enabled: s.page.links.newsletter.enabled, title: s.page.links.newsletter.title, errs: sceneStudio.validatePage(s.page, s.scene) }; })()`);
check("a link that comes back on always has a title", backOn.enabled === true && backOn.title === "The cat" && backOn.errs.length === 0, backOn);

await clickOn('[data-link-row="commissions"] .layer-main');
await clickOn('#inspector input[type="radio"][value="waitlist"]');
await typeInto('#inspector [name="status-note"]', "Booking for spring.");
const commission = await page.eval<any>(`(() => { const l = sceneStudio.store.getSnapshot().page.links.commissions; return { status: l.status, note: l.statusNote, shown: (document.querySelector("#stage #ed-ts") || {}).textContent }; })()`);
check("a commission slot takes a status and a note", commission.status === "waitlist" && commission.note === "Booking for spring." && /Booking for spring\./.test(commission.shown || ""), commission);
writeFileSync(join(out, "studio-links.png"), await page.screenshot());

await page.eval(`sceneStudio.store.select(null)`);
await sleep(200);
await clickOn('#inspector input[name="palette"][value="violet-lime"]');
const pageForm = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); const f = (n) => document.querySelector('#inspector [name="' + n + '"]'); return {
  sections: [...document.querySelectorAll("#inspector .section-title")].map((t) => t.textContent).join(","), palettes: document.querySelectorAll('#inspector input[name="palette"]').length,
  palette: s.page.theme.palette, limits: [f("display-name").maxLength, f("bio").maxLength, f("list-heading").maxLength].join(","),
  errs: [...sceneStudio.validateScene(s.scene), ...sceneStudio.validatePage(s.page, s.scene)],
}; })()`);
check("the page keeps its words, palette and motion, and nothing that belongs to the scene",
  pageForm.sections === "Profile,Palette,Appearance,Words,Scene" && pageForm.palettes === 5 && pageForm.palette === "violet-lime" && pageForm.limits === "40,120,60" && pageForm.errs.length === 0, pageForm);
check("after all of it the scene is byte for byte what it was", (await sceneJson()) === builtIn0);

// what the form leaves behind always opens again: a half-typed address, then a reload
await clickOn('[data-link-row="social"] .layer-main');
await typeInto('#inspector [name="url"]', "instagram");
await sleep(600);
await page.goto(target, 1200);
const reopened = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return { dialog: !!document.querySelector("dialog[open]"), license: s.scene.license,
  social: s.page.links.social.url, commission: s.page.links.commissions.status, save: (document.querySelector("[data-save]") || {}).getAttribute("data-save"),
  aside: localStorage.getItem("scene-studio/v1/set-aside") }; })()`);
check("work left with a half-typed address opens again after a reload", reopened.dialog === false && reopened.license === "builtin" && reopened.social === "" && reopened.commission === "waitlist"
  && reopened.save === "saved" && reopened.aside === null, reopened);

// the scale left at 1: from here the page holds the preview's frame and the picker's (Page.send, cdp.ts)
await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await sleep(500);
await clickOn("#tab-layers");
await clickOn('[data-link-row="shop"] .layer-main');
const phone = await page.eval<any>(`({ scroll: document.documentElement.scrollWidth, tabs: [...document.querySelectorAll(".tabs .tab")].map((t) => t.textContent).join(","),
  form: document.getElementById("inspector").hidden === false && !!document.querySelector('#inspector [name="link-title"]'), title: (document.querySelector('[data-ui="slot-title"]') || {}).textContent })`);
check("on a phone a link's row opens its form, with no sideways scrolling", phone.scroll <= 375 && phone.tabs === "Links,Link" && phone.form === true && phone.title === "Framed print", phone);
writeFileSync(join(out, "studio-links-375.png"), await page.screenshot());

// Nothing is dragged in this mode, so a finger that starts on a drawing scrolls the page and
// picks nothing; a tap picks. Real touch events, as a phone sends them.
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
await clickOn("#tab-layers");
await page.eval(`sceneStudio.store.select(null); document.querySelector(".workspace-scroll").scrollTop = 0`);
await sleep(300);
const fingerAt = await page.eval<[number, number]>(`(() => { const r = document.querySelector('#stage g[data-k="portfolio"]').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
const touch = (type: string, y: number) => page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: fingerAt[0], y }] });
await touch("touchStart", fingerAt[1]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", fingerAt[1] - i * 15); await sleep(16); }
await touch("touchEnd", 0);
await sleep(400);
const swipe = await page.eval<any>(`({ scrolled: document.querySelector(".workspace-scroll").scrollTop, sel: sceneStudio.store.getSnapshot().sel, tab: sceneStudio.store.getSnapshot().tab })`);
check("a swipe that starts on a drawing scrolls the page and picks nothing", swipe.scrolled > 40 && swipe.sel === null && swipe.tab === "layers", swipe);
await page.eval(`document.querySelector(".workspace-scroll").scrollTop = 0`);
await sleep(200);
await touch("touchStart", fingerAt[1]);
await touch("touchEnd", 0);
await sleep(400);
const tap = await page.eval<any>(`({ sel: sceneStudio.store.getSnapshot().sel, title: (document.querySelector('[data-ui="slot-title"]') || {}).textContent })`);
await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
check("a tap on a drawing picks it", tap.sel === "sketchbook" && tap.title === "Sketchbook", tap);

// Tap to focus on a phone (issue 14): the preview is pinned on top and the form scrolls under it.
// A real tap on the envelope brings up its link, with the Title field at the top of the form,
// right under the preview, where an on-screen keyboard leaves it in view.
await clickOn('[data-ui="view-preview"]');
await sleep(1500);
/** The pinned preview and the form under it: where each is, how far the form has scrolled, and anything that goes sideways. */
const PINNED = `(() => { const f = document.getElementById("preview").getBoundingClientRect(), i = document.getElementById("inspector"), r = i.getBoundingClientRect(), b = document.activeElement.getBoundingClientRect();
  return { bar: Math.round(document.querySelector(".bar").getBoundingClientRect().bottom), frame: [f.left, f.top, f.right, f.bottom].map(Math.round), form: [r.top, r.bottom].map(Math.round),
    scrolled: Math.round(i.scrollTop), field: [b.top, b.bottom].map(Math.round), screen: innerHeight, device: !!document.querySelector(".device, .browser"),
    back: (() => { const k = document.querySelector('[data-ui="to-page"]'); if (!k) return null; const q = k.getBoundingClientRect(); return [q.top, q.bottom].map(Math.round); })(),
    said: (document.querySelector(".insp-back-name") || { textContent: "" }).textContent,
    sideways: document.documentElement.scrollWidth - innerWidth, formSideways: i.scrollWidth - i.clientWidth }; })()`;
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
const onPhoneEnvelope = (await drawingIn("#preview", "commissions")).map(Math.round);
await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: onPhoneEnvelope[0], y: onPhoneEnvelope[1] }] });
await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
// asked until the focus is in the Title and the form has stopped scrolling to it
const pinnedTap = await settled(async () => ({ ...(await page.eval<any>(FOCUSED)), ...(await page.eval<any>(PINNED)) }),
  (now, before) => now.focus === "link-title" && now.inView === true && !!before && before.scrolled === now.scrolled);
check("at 375 px a real tap on the envelope in the pinned preview brings up the commissions link, the focus in its Title field just under the preview",
  pinnedTap.sel === "envelope" && pinnedTap.focus === "link-title" && pinnedTap.value === pinnedTap.title && pinnedTap.inView === true && pinnedTap.device === false
  && pinnedTap.frame.join() === `0,${pinnedTap.bar},375,${pinnedTap.form[0]}` && pinnedTap.form[1] === pinnedTap.screen
  && pinnedTap.field[0] >= pinnedTap.form[0] && pinnedTap.field[1] <= pinnedTap.screen * 0.6, pinnedTap);
// the form has scrolled to the Title, past the drawing's own heading: the way back to the page's
// settings and the drawing's name stay in view, in a row at the top of the form, above the field
check("at 375 px the way back to the page's settings and the drawing's name stay in view above the Title after the tap",
  pinnedTap.scrolled > 0 && !!pinnedTap.back && pinnedTap.back[0] >= pinnedTap.form[0] && pinnedTap.back[1] <= pinnedTap.field[0] && pinnedTap.said === "Envelope", pinnedTap);
// a finger on the form scrolls the form; the preview stays where it is
const formAt = await page.eval<[number, number]>(`(() => { const r = document.getElementById("inspector").getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height * 0.75)]; })()`);
const formTouch = (type: string, y: number) => page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: formAt[0], y }] });
await formTouch("touchStart", formAt[1]);
for (let i = 1; i <= 8; i++) { await formTouch("touchMove", formAt[1] - i * 20); await sleep(16); }
await formTouch("touchEnd", 0);
const pinnedSwipe = await settled(() => page.eval<any>(PINNED), (now, before) => now.scrolled > pinnedTap.scrolled + 40 && !!before && before.scrolled === now.scrolled);
await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
check("at 375 px the preview stays pinned while the form scrolls under it, and nothing scrolls sideways",
  pinnedSwipe.scrolled > pinnedTap.scrolled + 40 && pinnedSwipe.frame.join() === pinnedTap.frame.join() && pinnedSwipe.form.join() === pinnedTap.form.join()
  && pinnedTap.sideways <= 0 && pinnedSwipe.sideways <= 0 && pinnedSwipe.formSideways <= 0, { before: { scrolled: pinnedTap.scrolled, frame: pinnedTap.frame }, after: pinnedSwipe });
// an edit made while the pane is scrolled down to the envelope: the edited page comes back with the
// envelope's panel open, in view in the pane, and showing what was typed
const scrolledBefore = (await page.frameEval<Pane>(PANE)).scrolled;
await typeInto('#inspector [name="link-title"]', "Commissions, summer");
const pinnedEdit = await previewShows((f) => f.ran && f.title === "Commissions, summer" && f.inView);
check("at 375 px, after an edit made with the pane scrolled, the tapped drawing's panel is open and in view in the pane, showing what was typed",
  scrolledBefore > 0 && !!pinnedEdit && pinnedEdit.title === "Commissions, summer" && pinnedEdit.open && pinnedEdit.pressed === "commissions" && pinnedEdit.inView && pinnedEdit.scrolled > 0,
  { scrolledBefore, pane: pinnedEdit });
writeFileSync(join(out, "studio-preview-375.png"), await page.screenshot());
// The person scrolls the page on, to its plain list at the end. The next edit leaves the page
// there: it is not pulled back to the panel.
await page.frameEval(`scrollTo(0, document.documentElement.scrollHeight)`);
const leftAt = (await previewShows((f) => !!pinnedEdit && f.scrolled > pinnedEdit.scrolled))?.scrolled ?? -1;
await sleep(300); // the page notes where it is as it scrolls
await typeInto('#inspector [name="link-title"]', "Commissions, autumn");
const stayed = await previewShows((f) => f.ran && f.title === "Commissions, autumn");
check("at 375 px a page scrolled on after the tap stays there when the next edit arrives, and is not pulled back to the panel",
  !!pinnedEdit && leftAt > pinnedEdit.scrolled && !!stayed && stayed.open && stayed.pressed === "commissions" && Math.abs(stayed.scrolled - leftAt) <= 4, { leftAt, pane: stayed });
// the way back to the page's settings, which the pinned preview leaves no room around: by touch, then by keyboard
const BACK = `(() => { const s = sceneStudio.store.getSnapshot(), i = document.getElementById("inspector"), a = document.activeElement;
  return { sel: s.sel, inspector: i.getAttribute("aria-label"), focus: a.id || a.getAttribute("data-ui") || a.tagName, top: i.scrollTop, button: !!document.querySelector('[data-ui="to-page"]'),
    name: !!i.querySelector('[name="display-name"]') }; })()`;
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
const backAt = (await center('[data-ui="to-page"]'))!.map(Math.round);
const backLabel = await page.eval<string>(`document.querySelector('[data-ui="to-page"]').textContent`);
await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: backAt[0], y: backAt[1] }] });
await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
/** BACK, asked until the selection is cleared and the panel has the focus, which it takes a frame later. */
const pageIsBack = () => settled(() => page.eval<any>(BACK), (b) => b.sel === null && b.focus === "inspector");
const backByTouch = await pageIsBack();
check("at 375 px a tap on Page settings at the top of the form goes back to the page's settings, the focus on the panel at its top",
  backLabel === "Page settings" && backByTouch.sel === null && backByTouch.inspector === "Page settings" && backByTouch.focus === "inspector" && backByTouch.top === 0 && !backByTouch.button && backByTouch.name,
  backByTouch);
const againAt = (await drawingIn("#preview", "commissions")).map(Math.round);
await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: againAt[0], y: againAt[1] }] });
await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
const tappedAgain = await titleFocused();
await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
let backTabs = 0;
for (; backTabs < 6 && (await page.eval<string>(`document.activeElement.getAttribute("data-ui") || ""`)) !== "to-page"; backTabs++) await pressTab(SHIFT);
await pressEnter();
const backByKeys = await pageIsBack();
check("by keyboard: Shift+Tab from the Title to Page settings, then Enter, goes back to the page's settings, the focus on the panel",
  tappedAgain.sel === "envelope" && tappedAgain.focus === "link-title" && backTabs < 6
  && backByKeys.sel === null && backByKeys.inspector === "Page settings" && backByKeys.focus === "inspector" && !backByKeys.button && backByKeys.name, { backTabs, ...backByKeys });
// with the selection cleared, the tapped drawing is forgotten: the next edit brings the page back as a visitor first sees it
await page.frameEval(`window.__sameDocument = true`); // gone once the edit reloads the frame
await typeInto('#inspector [name="display-name"]', "Ada Morandi");
const forgotten = await previewShows((f) => f.ran && !f.same && !f.open);
check("once the page's settings are back, the next edit renders the page as a visitor first sees it: no panel open, at its top",
  !!forgotten && !forgotten.open && forgotten.pressed === "" && forgotten.scrolled === 0, forgotten);
await clickOn('[data-ui="view-edit"]');

// The scene picker on a phone: it takes the whole screen, one card to a row, and nothing goes
// sideways. The desk is open, with links typed, so its card says so and another scene asks first.
await page.call(`(scenes) => { sceneStudio.openPicker(scenes); }`, twoScenes);
await sleep(1200);
const narrow = await page.eval<any>(`(() => { const d = document.querySelector("dialog.picker[open]"), r = d.getBoundingClientRect(), ul = d.querySelector(".scene-cards");
  return { page: document.documentElement.scrollWidth, dialog: [r.x, r.y, r.width, r.height].map(Math.round), sideways: ul.scrollWidth - ul.clientWidth,
    cards: [...d.querySelectorAll("[data-scene]")].map((c) => { const b = c.getBoundingClientRect(), u = c.querySelector('[data-ui="scene-use"]').getBoundingClientRect(), f = c.querySelector("iframe"), v = f.getBoundingClientRect();
      return { id: c.dataset.scene, left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), use: [Math.round(u.left), Math.round(u.right), Math.round(u.height)],
        frame: [Math.round(v.left), Math.round(v.right)], phone: f.offsetWidth, current: !!c.querySelector('[data-ui="scene-current"]') }; }) }; })()`);
check("at 375 px the picker fills the screen, one card to a row, with nothing sideways",
  narrow.page <= 375 && narrow.dialog.join() === "0,0,375,812" && narrow.sideways <= 0 && narrow.cards.length === twoScenes.length
  && narrow.cards.every((c: any, i: number) => i === 0 || c.top >= narrow.cards[i - 1].bottom)
  && narrow.cards.every((c: any) => c.left >= 0 && c.right <= 375 && c.right - c.left >= 300 && c.use[0] >= c.left && c.use[1] <= c.right && c.use[2] >= 24 && c.frame[0] >= c.left && c.frame[1] <= c.right && c.phone === 375)
  && narrow.cards.every((c: any) => c.current === (c.id === "desk")), narrow);
writeFileSync(join(out, "studio-picker-375.png"), await page.screenshot());
// a finger that starts on a card's page moves the list of cards: the page inside the card stays put
await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
const onCard = await page.eval<[number, number]>(`(() => { const r = document.querySelector('dialog.picker [data-ui="scene-frame"]').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(Math.min(r.bottom, innerHeight) - 60)]; })()`);
const cardTouch = (type: string, y: number) => page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: onCard[0], y }] });
await cardTouch("touchStart", onCard[1]);
for (let i = 1; i <= 8; i++) { await cardTouch("touchMove", onCard[1] - i * 20); await sleep(16); }
await cardTouch("touchEnd", 0);
await sleep(400);
const cardSwipe = { list: await page.eval<number>(`document.querySelector(".scene-cards").scrollTop`),
  inside: Math.max(...(await Promise.all(Array.from({ length: page.frameCount() }, (_, i) => page.frameEval<number>(`scrollY`, i))))) };
await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
check("on a phone a swipe that starts on a card's page scrolls the list of cards, not the page in the card", cardSwipe.list > 40 && cardSwipe.inside === 0, cardSwipe);
const leaving = await page.eval<PageDocument>(`sceneStudio.store.getSnapshot().page`);
await clickOn(`dialog.picker [data-scene="${second.scene.id}"] [data-ui="scene-use"]`);
const askedPhone = await page.eval<string>(`(document.querySelector("dialog[open] #replace-h") || {}).textContent || ""`);
await clickOn('dialog[open] [data-ui="replace-ok"]');
await sleep(400);
const onPhone = await page.eval<any>(`({ ...${OPENED}, page: sceneStudio.store.getSnapshot().page, scroll: document.documentElement.scrollWidth, tabs: [...document.querySelectorAll(".tabs .tab")].map((t) => t.textContent).join(","), tab: sceneStudio.store.getSnapshot().tab })`);
check("on a phone a chosen scene opens over typed links only after asking, on its list of links, with the page brought along by the format's rule",
  askedPhone === `Open ${second.scene.name}?` && onPhone.picker === false && onPhone.id === second.scene.id && onPhone.rows === second.scene.fallback.order.join() && canonicalJson(onPhone.page) === canonicalJson(rebind(leaving, DESK_SCENE, second.scene)) && onPhone.urls.includes("example.com/letter")
  && onPhone.tabs === "Links,Page" && onPhone.tab === "layers" && onPhone.scroll <= 375 && onPhone.errs.length === 0, { asked: askedPhone, id: onPhone.id, rows: onPhone.rows, tabs: onPhone.tabs, scroll: onPhone.scroll });

// Saved work this build cannot open (a check got stricter since it was saved) is set aside,
// not dropped: the studio starts fresh, says so at once, and autosave does not write over it.
await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(600); // a pending autosave lands first
const older = await page.eval<string>(`(() => {
  const saved = JSON.parse(localStorage.getItem("scene-studio/v1"));
  saved.scene.id = "old scene.v1"; // accepted before ids were limited to letters, digits, - and _
  saved.page.scene.id = saved.scene.id;
  const raw = JSON.stringify(saved);
  localStorage.setItem("scene-studio/v1", raw);
  return raw;
})()`);
await page.goto(target, 1200);
await hookDownloads();
const aside = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return {
  dialog: (document.querySelector("dialog[open] #aside-h") || {}).textContent,
  reasons: [...document.querySelectorAll("dialog[open] .errors li")].map((li) => li.textContent),
  drawings: s.scene.layers.filter((l) => l.type !== "background").length,
  kept: localStorage.getItem("scene-studio/v1/set-aside") === ${JSON.stringify(older)},
  current: localStorage.getItem("scene-studio/v1"),
}; })()`);
check("saved work that no longer validates is set aside, and the studio says so on a fresh canvas",
  aside.dialog === "Saved work did not open" && aside.reasons.some((r: string) => r.startsWith("scene: id: use only letters")) && aside.drawings === 0 && aside.kept === true && aside.current === null,
  { ...aside, reasons: aside.reasons.slice(0, 1) });
await clickOn('dialog[open] [data-ui="aside-scene"]');
await sleep(300);
const handedBack = (await downloads())["set-aside.scene.json"] || "";
check("the set-aside work downloads as a scene file", handedBack.includes('"id": "old scene.v1"'), handedBack.slice(0, 50).replace(/\s+/g, " "));
await clickOn('dialog[open] [data-ui="aside-close"]');
// new work is saved next to the copy, not over it; a later load offers the copy without asking again
await page.eval(`sceneStudio.store.change((s) => { s.scene.name = "After the copy"; })`);
await sleep(700);
await page.goto(target, 1200);
const later = await page.eval<any>(`({
  dialog: !!document.querySelector("dialog[open]"),
  name: sceneStudio.store.getSnapshot().scene.name,
  kept: localStorage.getItem("scene-studio/v1/set-aside") === ${JSON.stringify(older)},
})`);
check("autosave leaves the set-aside copy alone, and a later load does not ask again", later.dialog === false && later.name === "After the copy" && later.kept === true, later);
await clickOn('[data-ui="more"]');
await clickOn('[data-ui="menu-aside"]');
await clickOn('dialog[open] [data-ui="aside-discard"]');
const gone = await page.eval<any>(`({ kept: localStorage.getItem("scene-studio/v1/set-aside"), dialog: !!document.querySelector("dialog[open]"), offered: sceneStudio.store.getSnapshot().setAside })`);
check("discarding removes the copy and the menu entry", gone.kept === null && gone.dialog === false && gone.offered === false, gone);

await chrome.close();
await end();

/** Pia's desk as sheet AK has it: her five links, titled as there. */
function sheetPage(): PageDocument {
  const pia = structuredClone(PIA_PAGE), titles = { portfolio: "Sketchbook", shop: "Prints", commissions: "Commissions", social: "Instagram", newsletter: "Letters from my desk" };
  for (const [id, title] of Object.entries(titles)) { pia.links[id]!.title = title; delete pia.links[id]!.listLabel; }
  return pia;
}
/** The studio opened on that page, as a browser that saved it opens it. */
async function onTheDesk() {
  await page.eval(`sceneStudio.store.flush()`); // a save that waits would go as this page is left, over the one put here
  await page.call(`(raw) => { localStorage.setItem("scene-studio/v1", raw); }`, JSON.stringify({ scene: DESK_SCENE, page: sheetPage(), sel: null, stash: {} }));
  await page.goto(target, 1200);
}
/** The picker opened with both scenes, and one chosen: the question stands. */
async function askFor(id: string) {
  await page.call(`(scenes) => { sceneStudio.openPicker(scenes); }`, twoScenes);
  await settled(() => page.eval<boolean>(`!!document.querySelector("dialog.picker[open] [data-scene]")`), (there) => there);
  await clickOn(`dialog.picker [data-scene="${id}"] [data-ui="scene-use"]`);
}
async function askForSecond() { await askFor(second.scene.id); }

/**
 * A page going from one ready-made scene to another with its links (issue 46, sheet AK;
 * docs/adr/0028-switching-scene.md): Pia's desk opened as the checks' second scene, by the mouse and by
 * the keyboard, at 1440 and at 375 px. What is expected of the page is the format's own rule (rebind,
 * packages/scene/test/rebind.test.ts); what is checked here is that a person can do and see each step.
 */
async function switchChecks() {
  const k = keys(page), small = second.scene, there = rebind(sheetPage(), DESK_SCENE, small);
  const QUESTION = `(() => { const d = [...document.querySelectorAll("dialog[open]")].find((x) => x.querySelector("#replace-h")); return d ? { title: d.querySelector("#replace-h").textContent, text: [...d.querySelectorAll(".dlg-text")].map((p) => p.textContent) } : null; })()`;
  /** The page, the panel's rows, the section and what the inspector shows, as a person has them. */
  const HERE = `(() => { const s = sceneStudio.store.getSnapshot(), a = document.activeElement, q = document.querySelector('[data-ui="not-placed"]'), i = document.getElementById("inspector"), said = (sel) => (i.querySelector(sel) || { textContent: "" }).textContent;
    return { scene: s.scene.id, page: s.page, sel: s.sel, tab: s.tab, toast: document.getElementById("toast").textContent, live: document.getElementById("announce").textContent,
      focus: a.id || a.getAttribute("data-layer-button") || a.getAttribute("data-ui") || a.tagName, drawn: [...document.querySelectorAll("[data-link-row] .layer-name")].map((n) => n.textContent),
      loose: q && { rows: [...q.querySelectorAll("li")].map((l) => [...l.querySelectorAll(".layer-name, .layer-note")].map((n) => n.textContent).join(" · ")), count: q.querySelector(".count-badge").textContent, note: q.querySelector(".links-intro").textContent },
      list: [...document.querySelectorAll("#stage .st-list a")].map((x) => x.textContent), form: { name: said(".insp-title"), meta: said(".insp-meta"), fields: [...i.querySelectorAll("input[name], textarea[name]")].map((f) => f.name + ":" + f.maxLength).join(), hint: said(".field-hint") },
      errs: sceneStudio.validatePage(s.page, s.scene), hidden: { links: document.getElementById("panel-layers").hidden, form: i.hidden }, sideways: document.documentElement.scrollWidth - innerWidth }; })()`;
  const here = () => page.eval<any>(HERE);
  const until = (done: (h: any) => boolean) => settled(here, done);
  const loose = (h: any): string[] => h.loose?.rows ?? [];
  const samePage = (a: PageDocument, b: PageDocument) => canonicalJson(a) === canonicalJson(b);
  const press = (selector: string) => clickOn(selector);

  await look(page, LOOKS[0]);
  await onTheDesk();
  await askForSecond();
  const question = await page.eval<any>(QUESTION);
  await press('dialog[open] [data-ui="replace-cancel"]');
  const no = { ...(await here()), picker: !!(await picker()) };
  await press(`dialog.picker [data-scene="${small.id}"] [data-ui="scene-use"]`);
  await press('dialog[open] [data-ui="replace-ok"]');
  const opened = await until((h) => h.scene === small.id && h.toast !== "");
  check("over a ready-made scene with links, another asks in the sheet's words, naming the links that go on its drawings and the ones that have none there; Cancel changes nothing and leaves the picker; Open it brings the page along, and the toast says how many",
    question?.title === "Open Small desk?" && JSON.stringify(question.text) === JSON.stringify(["Your name, words, colours and links come with you.", "Three links go on its drawings: Sketchbook, Commissions and Letters from my desk.",
      "Two have no drawing there: Prints and Instagram. They stay on your page in the plain list until you give them a drawing."])
    && no.scene === "desk" && samePage(no.page, sheetPage()) && no.picker && samePage(opened.page, there) && opened.errs.length === 0
    && opened.toast === "Opened Small desk. 3 links are on its drawings; 2 are under Not placed.", { question, toast: opened.toast, errs: opened.errs });

  const list = await axOf(page, '[data-ui="not-placed"] ol');
  check("the Links panel has the links not placed under the drawings': a list named \"Not placed\", each row by its title with what it is for, and the note; the page on the canvas lists them last",
    list?.role === "list" && list.name === "Not placed" && loose(opened).join() === "Prints · Shop,Instagram · Social" && opened.loose.count === "2"
    && opened.loose.note === "These links have no drawing in this scene. Visitors find them in the plain list. Open one to give it a drawing."
    && opened.list.length === 5 && opened.list.slice(-2).join() === "Prints,Instagram", { list, loose: opened.loose, page: opened.list });
  await page.eval(`sceneStudio.store.change((s) => { s.page.fallbackList.show = false; })`);
  const noList = await until((h) => h.list.length === 0);
  await page.eval(`sceneStudio.store.undo()`);
  const theme = (h: any) => canonicalJson(h.page.theme), kept = theme(await here());
  await press('#inspector input[name="palette"][value="teal-sunflower"]');
  const chosenPalette = theme(await until((h) => h.page.theme.palette === "teal-sunflower"));
  await page.eval(`sceneStudio.store.undo()`);
  check("the desk's palette, which the second scene does not offer, is kept for the way back, until another is chosen",
    kept === canonicalJson({ mode: "auto", palette: "violet-lime", wanted: "riso-pink-yellow" }) && chosenPalette === canonicalJson({ mode: "auto", palette: "teal-sunflower" }), { kept, chosenPalette });
  check("with the plain list off they are not on the page, and the note says so", noList.list.length === 0 && noList.loose.note === "These links have no drawing in this scene. Visitors do not see them: the plain list is off. Open one to give it a drawing.", noList.loose);

  // one opened by keyboard, its form, and what is typed in it
  await k.tabTo((f) => f.name === "Prints Shop");
  await k.press("Enter");
  const form = await until((h) => h.sel === "link:shop");
  await typeInto('#inspector [name="link-title"]', "Prints and zines");
  await typeInto('#inspector [name="url"]', "my shop");
  const badAddress = await page.eval<string>(`document.querySelector('#inspector [name="url"]').closest(".field").querySelector(".field-msg").textContent`);
  const emptyRow = loose(await here())[0];
  await typeInto('#inspector [name="url"]', "shop.example/pia");
  const typed = await until((h) => h.page.notPlaced[0].url === "shop.example/pia");
  check("a row opened with Enter shows its form: its name, what it is for, the drawings it can go on, and its title, description and address in a placed link's fields, with their limits and messages; what is typed shows in the row and on the page",
    form.form.name === "Prints" && form.form.meta === "Shop link · Not placed" && form.form.fields === "link-title:60,link-description:140,url:-1"
    && form.form.hint === "Cat, Notebook or Envelope. The link that is on the drawing now comes here, to Not placed, so nothing is lost."
    && badAddress.startsWith("Use a web address (https://…) or an email (mailto:…).") && emptyRow === "Prints and zines · No address" && loose(typed)[0] === "Prints and zines · Shop" && typed.list.at(-2) === "Prints and zines",
    { form: form.form, badAddress, emptyRow, row: loose(typed)[0], list: typed.list });

  // put on a drawing by keyboard: the two change places, one step to undo
  await page.eval(`document.querySelector('[data-ui="put-on"]').focus()`);
  await k.press("Enter");
  await settled(() => k.focused(), (f) => f.role === "menuitem");
  await k.press("ArrowDown");
  const chosen = await settled(() => k.focused(), (f) => f.name === "Notebook");
  await k.press("Enter");
  const put = await until((h) => h.focus === "inspector" && h.live !== "");
  await keyWith("z", "KeyZ", CTRL, 90);
  const unput = await until((h) => h.sel === "link:shop");
  await keyWith("z", "KeyZ", CTRL | SHIFT, 90);
  const reput = await until((h) => h.sel === "sketchbook");
  check("Put it on, by keyboard: the link goes on the drawing chosen, and the drawing's own takes its place under Not placed; the drawing's form takes the focus, and it is said; Undo takes it back in one step, and Redo puts it there again",
    chosen.role === "menuitem" && put.sel === "sketchbook" && put.form.name === "Notebook" && put.page.links.portfolio.title === "Prints and zines" && loose(put).join() === "Notebook · Portfolio,Instagram · Social"
    && put.live === "Prints and zines is on Notebook. Notebook is under Not placed." && put.errs.length === 0 && samePage(unput.page, typed.page) && samePage(reput.page, put.page),
    { chosen: chosen.name, put: { sel: put.sel, focus: put.focus, live: put.live, loose: loose(put) }, undone: loose(unput), redone: loose(reput) });
  await keyWith("z", "KeyZ", CTRL, 90);

  // removed by keyboard: the next row has the focus, then the last drawing's, the section gone; undone, each back
  await until((h) => h.sel === "link:shop");
  const removes: any[] = [];
  for (const next of ["link:social", "envelope"]) {
    await k.tabTo("remove-link");
    await k.press("Enter");
    removes.push(await until((h) => h.focus === next && h.live.startsWith("Removed")));
    if (next === "link:social") await k.press("Enter"); // the row that has the focus now, opened
  }
  await keyWith("z", "KeyZ", CTRL, 90);
  await keyWith("z", "KeyZ", CTRL, 90);
  const back = await until((h) => loose(h).length === 2);
  check("Remove this link, by keyboard: it goes from the page and the plain list, the next row takes the focus, and it is said; with the last the section goes, and the last drawing's row has the focus; Undo brings each back",
    removes[0]!.focus === "link:social" && loose(removes[0]).join() === "Instagram · Social" && removes[0]!.live === "Removed Prints and zines." && !removes[0]!.list.includes("Prints and zines")
    && removes[1]!.focus === "envelope" && removes[1]!.loose === null && !("notPlaced" in removes[1]!.page) && samePage(back.page, typed.page), { first: { focus: removes[0]!.focus, loose: loose(removes[0]), live: removes[0]!.live }, last: { focus: removes[1]!.focus, loose: removes[1]!.loose }, back: loose(back) });

  // the canvas's own list opens one; a reload keeps the page and the link that is open
  await press('#stage .st-list a[data-k="social"]');
  await sleep(500); // the save that follows
  await page.goto(target, 1200);
  const reloaded = await here();
  check("a press on its line in the canvas's plain list opens it, and a reload opens the page with the links not placed, and that one, as they were", reloaded.sel === "link:social" && reloaded.form.name === "Instagram" && samePage(reloaded.page, typed.page), { sel: reloaded.sel, form: reloaded.form.name });

  // the published page's own script, in the Preview: a press on the line says where it would go
  await press('[data-ui="view-preview"]');
  await settled(() => Promise.resolve(page.frameCount()), (n) => n > 0);
  const toast = await settled(() => page.frameEval<string>(`(() => { const a = document.querySelector('nav.links a[data-k="shop"]'); if (a) a.click(); return (document.getElementById("toast") || {}).textContent || ""; })()`), (t) => t !== "");
  await press('[data-ui="view-edit"]');
  check("the page's script knows the link by its line: pressed in the Preview, it says where it would go", toast === "Demo only. On a live page this would open shop.example/pia.", toast);

  // home again: every link fits, and the desk's page is the one that left, with what was typed on the way
  await askFor("desk");
  const homeQuestion = await page.eval<any>(QUESTION);
  await press('dialog[open] [data-ui="replace-ok"]');
  const home = await until((h) => h.scene === "desk" && h.toast.startsWith("Opened Illustrator"));
  const expected = sheetPage();
  Object.assign(expected.links.shop!, { title: "Prints and zines", url: "shop.example/pia" });
  check("back on the desk, the question in its other form; every link is on the drawing it left, with what was typed on the way, and the page is to the letter the one that left; no section",
    JSON.stringify(homeQuestion) === JSON.stringify({ title: "Open Illustrator's desk?", text: ["Your name, words, colours and links come with you. Each of your five links goes on one of its drawings."] })
    && samePage(home.page, expected) && home.loose === null && home.toast === "Opened Illustrator's desk with your 5 links.", { homeQuestion, toast: home.toast });
  await page.eval(`document.activeElement.blur()`);
  await keyWith("z", "KeyZ", CTRL, 90);
  const undone = await until((h) => h.scene === small.id);
  check("Undo brings the earlier scene and its page back whole", samePage(undone.page, typed.page) && loose(undone).length === 2, loose(undone));

  // a phone: the section on the Links tab, a row opening the Link tab, and the way back from a removal
  await look(page, LOOKS[2]);
  await press("#tab-layers");
  const tabLinks = await here();
  await press('[data-not-placed="shop"] .layer-main');
  const tabForm = await until((h) => h.hidden.links && !h.hidden.form);
  await press('[data-ui="put-on"]');
  await press('[data-put-on="commissions"]');
  const phonePut = await until((h) => h.sel === "envelope");
  const status = await page.eval<string>(`(document.querySelector('[data-not-placed="commissions-2"]') || { textContent: "" }).textContent`);
  await press("#tab-layers");
  await press('[data-not-placed="commissions-2"] .layer-main');
  const commission = await page.eval<any>(`({ status: (document.querySelector('#inspector input[type="radio"]:checked') || {}).value, note: (document.querySelector('#inspector [name="status-note"]') || {}).value })`);
  await press('[data-ui="remove-link"]');
  const phoneRemoved = await until((h) => h.tab === "layers" && h.focus === "link:social");
  check("at 375 px: the section is on the Links tab; a row opens its form on the Link tab; put on the envelope, the commission link comes to Not placed with its status and note; removed, the Links tab is back with the focus on the next row; nothing goes sideways",
    !tabLinks.hidden.links && loose(tabLinks).length === 2 && tabForm.form.name === "Prints and zines" && phonePut.form.name === "Envelope" && !phonePut.hidden.form && status === "CommissionsCommissions"
    && commission.status === "open" && commission.note === "Booking for spring 2027." && !phoneRemoved.hidden.links && loose(phoneRemoved).join() === "Instagram · Social"
    && [tabLinks, tabForm, phonePut, phoneRemoved].every((h) => h.sideways <= 0), { status, commission, focus: phoneRemoved.focus, loose: loose(phoneRemoved) });
  await look(page, LOOKS[0]);
}

/**
 * Work saved on the desk as it first shipped, before the cat's name changed, opened after it
 * (docs/adr/0025-scene-versions.md): from this browser's storage, and from the two files Export made
 * of it; and a desk the person changed, which stays theirs. The desk of 1.0.0 is put back from the
 * current one (@scena/scenes/testing, firstDesk), and its fingerprint, the one listed for 1.0.0, says
 * it is that desk.
 */
async function versionChecks() {
  const first = firstDesk();
  const onFirst: PageDocument = { ...structuredClone(PIA_PAGE), scene: { id: "desk", version: "1.0.0" } };
  onFirst.links.newsletter!.title = "Biscotto's letters";
  const HELD = `(() => { const s = sceneStudio.store.getSnapshot(); return { scene: s.scene, pin: s.page.scene, title: s.page.links.newsletter && s.page.links.newsletter.title, sel: s.sel,
    dialog: !!document.querySelector("dialog[open]"), stored: JSON.parse(localStorage.getItem("scene-studio/v1")).scene.version }; })()`;
  const current = JSON.stringify({ id: DESK_SCENE.id, version: DESK_SCENE.version });
  const leftHere = async (scene: unknown) => {
    await page.call(`(raw) => { localStorage.setItem("scene-studio/v1", raw); }`, JSON.stringify({ scene, page: onFirst, sel: "cat", stash: {} }));
    await page.goto(target, 1200);
  };
  await leftHere(first);
  const reopened = await page.eval<any>(HELD);
  await page.eval(`sceneStudio.store.select("envelope")`); // a change of the selection is saved, as anything is
  const resaved = await settled(() => page.eval<any>(HELD), (h) => h.stored === DESK_SCENE.version);
  check("work saved on the desk as it first shipped (its fingerprint 1.0.0's) opens on the desk as it ships now, the cat named \"Cat: …\", with the person's own title and the drawing chosen, and nothing asked; it is saved here on it from then on",
    fingerprint(first) === SHIPPED.desk?.["1.0.0"] && canonicalJson(reopened.scene) === canonicalJson(DESK_SCENE) && JSON.stringify(reopened.pin) === current
    && reopened.title === "Biscotto's letters" && reopened.sel === "cat" && reopened.dialog === false && resaved.stored === DESK_SCENE.version,
    { version: reopened.scene.version, cat: reopened.scene.slots.find((s: { id: string }) => s.id === "newsletter")?.a11yLabel, pin: reopened.pin, title: reopened.title, sel: reopened.sel, dialog: reopened.dialog, stored: resaved.stored });

  const changed = firstDesk();
  changed.layers.find((l) => l.id === "cat")!.transform!.x += 1;
  await leftHere(changed);
  const kept = await page.eval<any>(HELD);
  check("a desk the person changed, saved on 1.0.0, stays as it is, its page with it", canonicalJson(kept.scene) === canonicalJson(changed) && kept.pin.version === "1.0.0" && kept.title === "Biscotto's letters",
    { version: kept.scene.version, pin: kept.pin });

  // the two files Export made on the desk as it first shipped, imported after the change
  const files = join(out, "scene-1.0.0");
  mkdirSync(files, { recursive: true });
  writeFileSync(join(files, "desk.scene.json"), JSON.stringify(first, null, 2));
  writeFileSync(join(files, "pia.page.json"), JSON.stringify(onFirst, null, 2));
  await setFiles("#import-file", [join(files, "desk.scene.json"), join(files, "pia.page.json")]);
  const imported = await settled(() => page.eval<any>(HELD), (h) => h.scene.version !== "1.0.0" || !!h.dialog, 5000);
  check("the scene and page files exported on the desk as it first shipped, imported after the change, open on the desk as it ships now, the page's own words kept",
    canonicalJson(imported.scene) === canonicalJson(DESK_SCENE) && JSON.stringify(imported.pin) === current && imported.title === "Biscotto's letters" && imported.dialog === false,
    { version: imported.scene.version, pin: imported.pin, title: imported.title, dialog: imported.dialog });
}

/**
 * The studio's accessibility (docs/research/a11y-m2.md), on a fresh canvas and then on the
 * ready-made desk: axe in each state, its menus and dialogs open, at 1440 and 375 px, light and
 * dark, and in the Preview's frame and a scene card's where the page is; every item of each menu
 * on top and whole; the keyboard alone (every control reached, named, and showing the focus; a
 * drawing uploaded, chosen, moved, turned and sized; the menus and dialogs keeping the focus and
 * giving it back; Edit and Preview; the phone's tabs); its live regions as Chrome gives them; and
 * nothing animating with reduced motion asked for.
 */
async function a11yChecks() {
  const k = keys(page);
  const { tabTo } = k;
  const found: Record<string, AxeFinding[]> = {};
  const axeAll = (state: string, frame?: () => number) => axeLooks(page, `studio ${state}`, found, frame);
  /** The items of each menu that cannot be pressed, by menu and look. */
  const menus: Record<string, string[]> = {};
  /**
   * The menu `button` opens, at each of LOOKS: opened (on a phone, from the layers' tab when the
   * button is in it), every item of its list on top and whole where it is drawn (UNPRESSABLE), axe
   * finding nothing, then closed with Escape. The pointer is moved off the button once the list is
   * open, so that no tooltip comes over the list.
   */
  const menuEverywhere = async (name: string, button: string) => {
    for (const l of LOOKS) {
      await look(page, l);
      const at = `${name} ${l.width} ${l.dark ? "dark" : "light"}`;
      await settled(() => page.eval<string>(`innerWidth + " " + document.querySelector(".app").getBoundingClientRect().width`), (now, before) => now === before, 3000);
      if (await page.call<boolean>(`(sel) => !!document.querySelector(sel)?.closest("[hidden]")`, button)) await clickOn("#tab-layers");
      await clickOn(button);
      const open = await settled(() => page.eval<boolean>(`!!document.querySelector('[role="menu"] [role="menuitem"]')`), (o) => o, 3000);
      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
      // the list is put in its place after it is drawn: read once it has stopped moving
      await settled(() => page.eval<string>(`JSON.stringify(document.querySelector('[role="menu"]')?.getBoundingClientRect())`), (now, before) => now === before, 3000);
      // a menu that did not open has no item to fail: said as a failure of its own
      const cut = open ? await page.call<string[]>(UNPRESSABLE) : ["the menu did not open"];
      if (cut.length) menus[at] = cut;
      const v = await axe(page, `studio ${at}`);
      if (v.length) found[at] = v;
      await k.press("Escape");
      await settled(() => page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (shut) => shut, 3000);
    }
    await look(page, LOOKS[0]);
  };
  const inDialog = () => page.eval<boolean>(`!!document.activeElement.closest("dialog[open]")`);
  const lastFrame = () => page.frameCount() - 1;

  // a fresh canvas, reduced motion asked for (the theme's rule), at 1440, light
  await look(page, LOOKS[0]);
  await page.eval(`localStorage.clear()`);
  await page.goto(target, 1200);
  await axeAll("empty");
  const emptyWalk = await k.walk();
  check("the keyboard on an empty canvas: Tab reaches every control, each named and showing the focus, and goes on out of the page",
    emptyWalk.length > 10 && unclear(emptyWalk).length === 0, { stops: emptyWalk.length, unclear: unclear(emptyWalk) });
  // the empty canvas's "Add a sample" (its button is in a card the workspace clips), the panel's Samples, the bar's More
  await menuEverywhere("empty canvas's samples", '[data-ui="empty"] button[aria-haspopup="menu"]');
  await menuEverywhere("panel's samples", '[data-ui="samples"]');
  await menuEverywhere("bar's more", '[data-ui="more"]');

  // uploading by keyboard: Upload, Enter, and the file chooser opens; the drawing is chosen, moved, turned and sized by its keys
  await page.send("Page.setInterceptFileChooserDialog", { enabled: true });
  const chooser = new Promise<number>((done) => { const off = page.on("Page.fileChooserOpened", (p) => { off(); done(p.backendNodeId); }); });
  await tabTo("upload");
  await k.press("Enter");
  const backendNodeId = await Promise.race([chooser, sleep(5000).then(() => 0)]);
  if (backendNodeId) await page.send("DOM.setFileInputFiles", { backendNodeId, files: [fixture("plant-procreate.png")] });
  await page.send("Page.setInterceptFileChooserDialog", { enabled: false });
  const uploaded = await settled(() => page.eval<string[]>(`sceneStudio.store.getSnapshot().scene.layers.filter((l) => l.type !== "background").map((l) => l.id)`), (ids) => ids.length > 0, 5000);
  const named = await page.call<string>(`(id) => sceneStudio.store.getSnapshot().scene.layers.find((l) => l.id === id).name`, uploaded[0]);
  const drawing = await tabTo((f) => f.role === "button" && f.name === `Drawing: ${named}`);
  const t0 = await page.call<any>(`(id) => sceneStudio.store.getSnapshot().scene.layers.find((l) => l.id === id).transform`, uploaded[0]);
  // Enter says how the keys work, in the studio's live region, as Chrome gives it to a screen reader: polite
  await k.press("Enter");
  const told = await settled(() => page.eval<string>(`document.getElementById("announce").textContent`), (t) => t.includes("Arrows move"), 3000);
  const region = await axOf(page, "#announce");
  for (const key of ["ArrowRight", "+", "]"] as const) await k.press(key);
  const t1 = await page.call<any>(`(id) => sceneStudio.store.getSnapshot().scene.layers.find((l) => l.id === id).transform`, uploaded[0]);
  const chosen = await page.eval<string | null>(`sceneStudio.store.getSnapshot().sel`);
  await k.press("Escape");
  const letGo = await page.eval<string | null>(`sceneStudio.store.getSnapshot().sel`);
  await k.press("Tab");
  const afterEscape = await k.focused();
  check("the keyboard: Upload with Enter opens the file chooser, and the drawing comes; Tab reaches it on the canvas, named and showing the focus, which chooses it; Enter says its keys in the studio's live region (polite, as Chrome gives it); the arrows move it, + sizes it and ] turns it; Escape lets it go, and Tab goes on from it",
    !!backendNodeId && uploaded.length === 1 && drawing.role === "button" && drawing.name === `Drawing: ${named}` && drawing.shown && chosen === uploaded[0]
    && told.includes("Arrows move") && region?.props.live === "polite" && region.props.atomic !== "true"
    && t1.x > t0.x && (t1.scale ?? 1) > (t0.scale ?? 1) && (t1.rotate ?? 0) > (t0.rotate ?? 0) && letGo === null && afterEscape.tag !== "body",
    { chooser: !!backendNodeId, uploaded, drawing, told, region: region?.props, t0, t1, chosen, letGo, afterEscape: afterEscape.ui || afterEscape.name });
  await page.eval(`document.activeElement.blur()`);
  await page.call(`(id) => sceneStudio.store.select(id)`, uploaded[0]);
  await axeAll("drawing chosen");
  await page.goto(target, 1200); // the walk starts from the top, the drawing still chosen
  await page.call(`(id) => sceneStudio.store.select(id)`, uploaded[0]);
  const drawingWalk = await k.walk();
  check("the keyboard with a drawing chosen: Tab reaches every control of the bar, the layers, the canvas and the drawing's settings, each named and showing the focus",
    drawingWalk.length > 25 && unclear(drawingWalk).length === 0 && drawingWalk.some((f) => f.ui === "layer-name"), { stops: drawingWalk.length, unclear: unclear(drawingWalk) });
  await menuEverywhere("a drawing's more", `[data-layer-row="${uploaded[0]}"] button[aria-haspopup="menu"]`);

  // a background added (the drawn desk top, from Samples) and chosen: its form, headed by its name, and its own More
  await clickOn('[data-ui="samples"]');
  await clickOn('[data-sample-bg="desk-top"]');
  const background = await settled(() => page.eval<string | null>(`sceneStudio.store.getSnapshot().sel`), (sel) => sel === "desk-top", 3000);
  // read at 1440 as chosen, once Chrome's tree has the form: it is a moment behind the page (read
  // after the looks, as the inspector was shown again on the wider screen, it once had no role)
  const heading = await settled(() => axOf(page, "#inspector .insp-title"), (h) => h?.role === "heading", 3000);
  await axeAll("background chosen");
  await menuEverywhere("a background's more", '[data-bg-row="desk-top"] button[aria-haspopup="menu"]');
  check("a background added from Samples is chosen, and its form is headed by its name, a level-2 heading, as Chrome gives it",
    background === "desk-top" && heading?.role === "heading" && heading.props.level === "2" && !!heading.name, { background, heading });

  // the More menu by keyboard: the focus in it, kept there by Tab, given back by Escape
  await page.goto(target, 1200);
  await tabTo("more");
  await k.press("Enter");
  // the menu gives its first item the focus as it opens, and an arrow moves it: each waited for
  const inMenu = await settled(() => k.focused(), (f) => f.role === "menuitem", 3000);
  await k.press("ArrowDown");
  const next = await settled(() => k.focused(), (f) => f.ui !== inMenu.ui, 3000);
  await k.press("Tab");
  const kept = await k.focused();
  await axeAll("more menu");
  const stillOpen = await page.eval<boolean>(`!!document.querySelector('[role="menu"]')`);
  await k.press("Escape");
  // the menu gives the focus back as it goes, a moment after the key
  const back = await settled(() => k.focused(), (f) => f.ui === "more", 3000);
  check("the keyboard: the More menu opens with Enter, its first item named and showing the focus; the arrows move in it and Tab keeps the focus in it; Escape closes it and gives the focus back to More",
    inMenu.role === "menuitem" && !!inMenu.name && inMenu.shown && next.role === "menuitem" && next.name !== inMenu.name && kept.role === "menuitem" && stillOpen
    && back.ui === "more" && !(await page.eval<boolean>(`!!document.querySelector('[role="menu"]')`)), { inMenu, next, kept, stillOpen, back: back.ui });

  // a dialog by keyboard (Export): the focus in it, kept there, given back by Escape
  await tabTo("export", true);
  await k.press("Enter");
  const firstIn = await k.focused();
  const tabbedIn: boolean[] = [];
  for (let i = 0; i < 8; i++) { await k.press("Tab"); tabbedIn.push((await inDialog()) || (await k.focused()).tag === "body"); }
  await axeAll("export dialog");
  await k.press("Escape");
  const fromDialog = await k.focused();
  check("the keyboard: the Export dialog opens with Enter, the focus in it; Tab keeps it in the dialog (or the browser's own controls, between its last and its first); Escape closes it and gives the focus back to Export",
    (await page.eval<boolean>(`!document.querySelector("dialog[open]")`)) && firstIn.shown && tabbedIn.every(Boolean) && fromDialog.ui === "export", { firstIn, tabbedIn, back: fromDialog.ui });

  // the scene picker, its cards' pages included, and the ready-made desk chosen in it by keyboard
  await tabTo("more");
  await k.press("Enter");
  for (let i = 0; i < 6 && (await k.focused()).ui !== "menu-scenes"; i++) await k.press("ArrowDown");
  await k.press("Enter");
  await settled(() => page.eval<boolean>(`!!document.querySelector("dialog.picker[open] iframe")`), (open) => open, 5000);
  await axeAll("scene picker", () => 0);
  // Each stop: in the dialog (a card's frame is), or nowhere in the page (the browser's own controls);
  // anything else is named. Read once, when the focus has come to rest: Tab into a card's frame, a
  // page in a process of its own, can leave the studio's focus on its body for a moment before it is
  // on the frame, and a stop read twice was once "not in the dialog", then the frame.
  const inPicker: string[] = [];
  const stop = `(() => { const a = document.activeElement; return a.closest("dialog[open]") ? "in" : a === document.body || a === document.documentElement ? "browser" : a.outerHTML.slice(0, 80); })()`;
  for (let i = 0; i < 12; i++) {
    await k.press("Tab");
    inPicker.push(await settled(() => page.eval<string>(stop), (now, before) => now === before, 3000));
  }
  await tabTo("scene-use");
  await k.press("Enter");
  if (await page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="replace-ok"]')`)) { await tabTo("replace-ok"); await k.press("Enter"); }
  const onDesk = await settled(() => page.eval<string>(`sceneStudio.store.getSnapshot().scene.license`), (l) => l === "builtin", 5000);
  check("the keyboard: the scene picker keeps the focus in it, its cards' pages included, and a scene is chosen in it with Enter",
    inPicker.every((s) => s === "in" || s === "browser") && onDesk === "builtin", { inPicker, onDesk });

  // the ready-made desk: its links, a link's form, Preview (the page in its frame)
  await axeAll("links");
  await page.goto(target, 1200);
  const linksWalk = await k.walk();
  const row = await tabTo((f) => f.role === "button" && f.name.startsWith("Envelope"));
  await k.press("Enter");
  const linkForm = await page.eval<string>(`document.getElementById("inspector").getAttribute("aria-label")`);
  await axeAll("link settings");
  check("the keyboard on the ready-made desk: Tab reaches every control, its links and the canvas's drawings among them, each named and showing the focus; a link's row opens its form with Enter",
    linksWalk.length > 15 && unclear(linksWalk).length === 0 && row.role === "button" && linkForm === "Link settings", { stops: linksWalk.length, unclear: unclear(linksWalk), row, linkForm });
  await tabTo("view-preview", true);
  await k.press("Enter");
  const inPreview = await page.eval<string>(`sceneStudio.store.getSnapshot().view`);
  await settled(() => Promise.resolve(page.frameCount()), (n) => n > 0, 5000);
  await axeAll("preview", lastFrame);
  const previewWalk = await k.walk();
  check("the keyboard: Preview with Enter; Tab goes through the bar, into the page in its frame (each drawing, the plain list, the foot) and on to the form beside it, each named and showing the focus",
    inPreview === "preview" && previewWalk.some((f) => f.role === "button" && f.name.startsWith("Envelope:")) && unclear(previewWalk).length === 0, { stops: previewWalk.length, unclear: unclear(previewWalk) });
  await tabTo("view-edit", true);
  await k.press("Enter");

  // a phone: the panels are tabs, which the arrows move between
  await look(page, LOOKS[2]);
  await settled(() => page.eval<boolean>(`!!document.getElementById("tab-layers")`), (there) => there, 3000);
  const firstTab = await tabTo((f) => f.role === "tab");
  await k.press("ArrowRight");
  const tab = await k.focused();
  const tabbed = await page.eval<{ inspector: boolean; layers: boolean }>(`({ inspector: !document.getElementById("inspector").hidden, layers: !document.getElementById("panel-layers").hidden })`);
  check("the keyboard on a phone: the panels' tabs are reached, named and showing the focus, and the arrows move from one to the other, the panel following",
    firstTab.role === "tab" && !!firstTab.name && firstTab.shown && tab.role === "tab" && tab.ui !== firstTab.ui && tab.shown
    && (tab.ui === "tab-inspect" ? tabbed.inspector && !tabbed.layers : tabbed.layers && !tabbed.inspector), { firstTab, tab, tabbed });
  await look(page, LOOKS[0]);

  // the desk's page opened as the second scene (sheet AK): the question over the picker, then the links
  // not placed in the panel, and one opened, its "Put it on" a menu
  await onTheDesk();
  await askForSecond();
  await axeAll("question of another scene");
  await clickOn('dialog[open] [data-ui="replace-ok"]');
  await page.eval(`sceneStudio.store.set({ tab: "layers" })`);
  await axeAll("links not placed");
  await clickOn('[data-not-placed="shop"] .layer-main');
  await axeAll("a link not placed");
  await menuEverywhere("a link not placed's drawings", '[data-ui="put-on"]');
  await page.goto(target, 1200); // the walk starts from the top, the link still open
  const looseWalk = await k.walk();
  check("the keyboard with a link not placed open: Tab reaches its row, the drawings to put it on, its fields and Remove this link, each named and showing the focus",
    unclear(looseWalk).length === 0 && ["put-on", "remove-link"].every((ui) => looseWalk.some((f) => f.ui === ui)) && looseWalk.some((f) => f.role === "button" && f.name === "Prints Shop")
    && looseWalk.some((f) => f.ui === "put-on" && f.name === "Put it on Choose a drawing…"), { stops: looseWalk.length, unclear: unclear(looseWalk), named: looseWalk.filter((f) => f.ui === "put-on").map((f) => f.name) });

  check("every menu's every item can be pressed, on top and whole where its list is drawn (the empty canvas's \"Add a sample\", the panel's Samples, the bar's More, a drawing's More, a background's More, a link not placed's \"Put it on\"), at 1440 and 375 px, light and dark",
    Object.keys(menus).length === 0, menus);
  check("axe finds nothing in the studio (empty, a drawing chosen, a background chosen, each menu open, the Export dialog, the scene picker and a card's page, the desk's links and a link's form, Preview and the page in it, the question of another scene, links not placed and one opened), at 1440 and 375 px, light and dark",
    Object.keys(found).length === 0, found);

  // reduced motion: what opens, opens at once; with motion, the same dialog animates, which shows the check can see it
  const durations = async () => page.eval<number[]>(`document.getAnimations().map((a) => a.effect.getComputedTiming().duration)`);
  const opening: Record<string, number[]> = {};
  for (const reduce of [false, true]) {
    await look(page, LOOKS[0], reduce);
    await tabTo("export", true);
    await k.press("Enter");
    opening[reduce ? "reduced" : "motion"] = await durations();
    await k.press("Escape");
  }
  const toastTransition = await page.eval<string>(`getComputedStyle(document.getElementById("toast")).transitionDuration`);
  await look(page, LOOKS[0]);
  check("reduced motion in the studio: a dialog opens with nothing animating longer than a millisecond, and the toast's slide lasts as long; with motion the same dialog animates",
    opening.reduced!.every((d) => d <= 1) && opening.motion!.some((d) => d > 100) && toastTransition.split(",").every((d) => parseFloat(d) <= 0.001), { opening, toastTransition });
}
