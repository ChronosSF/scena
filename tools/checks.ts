// What the headless-Chrome checks share (verify-studio, verify-web, verify-runtime, verify-edge,
// budget): the plan's performance budget; the PASS/FAIL line with its count of failures, real
// input to a page by selector, a wait for what a check is about to assert, and where a drawing is
// in a framed page; and the studio's realistic page, made as a person makes it. How their groups run
// side by side is tools/side-by-side.ts.
import { LIMITS } from "@scena/scene";
import { fixture, sleep, type Page } from "./cdp.ts";

/**
 * The plan's performance budget (§8.1), as the checks hold pages to it, each number declared here
 * alone: the HTML's is the scene package's (LIMITS), which the studio's page budget shows too, and
 * the runtime's is its build's (RUNTIME_BUDGET), which refuses a bigger one. A KB is 1,024 bytes,
 * as the runtime's 5 KB is.
 */
export const BUDGET = {
  /** the page and everything it loads, first view, compressed: at or under */
  transfer: 150 * 1024,
  /** the HTML, with its inline CSS, SVG and runtime, gzipped: at or under */
  html: LIMITS.pageGzipBytes,
  /** a face's files, as a Latin page loads them: at or under, but for the faces pnpm budget holds over it */
  font: 60 * 1024,
  /** Largest Contentful Paint, Lighthouse's mobile preset on slow 4G, in ms: under */
  lcp: 1800,
  /**
   * Cumulative Layout Shift: under. Lighthouse loads a page unthrottled and simulates the rest, so
   * its typeface arrives before its name paints, and it cannot see the swap from the fallback face:
   * the hold-back checks of verify:runtime and verify:edge measure that, against this number.
   */
  cls: 0.05,
  /**
   * Total Blocking Time in ms, the issue's stand-in for Interaction to Next Paint (under 200 ms),
   * which a load cannot measure: under. It counts from the first paint; a task that blocks before
   * it shows in the Largest Contentful Paint alone.
   */
  tbt: 200,
} as const;

/**
 * Asks `read` again until `done` holds or `ms` pass, and gives the last answer. A check waits
 * with this for what it is about to assert (a smooth scroll that has ended, a focus that has
 * moved), however slow the machine, where a fixed sleep would be a guess. `done` also gets the
 * answer before, so it can ask that something has stopped changing.
 */
export async function settled<T>(read: () => Promise<T>, done: (now: T, before: T | null) => boolean, ms = 5000): Promise<T> {
  const until = Date.now() + ms;
  let before: T | null = null, now = await read();
  while (!done(now, before) && Date.now() < until) {
    await sleep(100);
    before = now;
    now = await read();
  }
  return now;
}

/**
 * Two frames and a turn, for the page to take what has just changed about its window: what listens to
 * a media query or to an element's size is told in a frame (the studio, whose panels become tabs under
 * 900 px and whose page is fitted to the room there is), and what it then changes is drawn in the next.
 * Until then it reads as it was, twice in a row if it must: on a busy machine a page draws nothing for
 * longer than `settled` leaves between two readings. A page that draws no frame (one behind another),
 * or is on its way to another address, is not waited for.
 */
export const drawn = (page: Page): Promise<void> =>
  page.call<void>(`() => Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))), new Promise((done) => setTimeout(done, 1000))])`).catch(() => {});

/**
 * The centre of a slot's drawing in a child frame that shows a rendered page (the studio's
 * preview, a page a check frames), in that frame's own coordinates; null when the page has no
 * such drawing. It waits for the page's runtime to have run (its script waits for the typeface's
 * stylesheet) and for the typeface, which moves the drawing when it arrives. `scroll` first
 * brings the drawing to the middle of the frame. The frame is chosen as for frameEval.
 */
export const drawingInFrame = (page: Page, slot: string, { index, scroll = true }: { index?: number; scroll?: boolean } = {}) =>
  // the slot reaches the frame as a value (frameCall), never written into code that runs there
  page.frameCall<[number, number] | null>(index, `async (slot, scroll) => {
    for (let i = 0; i < 100 && !document.documentElement.dataset.boil; i++) await new Promise((r) => setTimeout(r, 100));
    await document.fonts.ready;
    const o = [...document.querySelectorAll(".obj")].find((x) => x.getAttribute("data-k") === slot);
    if (!o) return null;
    if (scroll) o.scrollIntoView({ block: "center" });
    const r = o.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  }`, slot, scroll);

/**
 * The faces an element's text is drawn in, as the browser names them (a variable face by its
 * default instance: "Shantell Sans Light"), in a page or a child frame: `send` is page.send, or a
 * frame's frameSend. Empty when nothing matches, and for an element not laid out since it was
 * added: the browser does not lay the page out to answer.
 */
export async function facesOf(send: Page["send"], selector: string): Promise<string[]> {
  await send("DOM.enable");
  await send("CSS.enable");
  const { root } = await send("DOM.getDocument", { depth: 0 });
  const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) return [];
  return (await send("CSS.getPlatformFontsForNode", { nodeId })).fonts.map((f: { familyName: string }) => f.familyName);
}
/**
 * An address's origin, parsed, or "" for one that does not parse. Addresses are compared by it, not
 * by how their text begins: a longer host name begins the same way.
 */
export const originOf = (u: string): string => { try { return new URL(u).origin; } catch { return ""; } };

/**
 * What a rendered page gives its runtime (RuntimeData, packages/renderer): the JSON of its data
 * block as it is written, escaped for a script element, found by its place: the first such tag (a
 * drawing can hold no script, and the page's own text is escaped), to the end tag after it.
 */
export function dataBlock(html: string): string {
  const start = '<script type="application/json" id="sd">', from = html.indexOf(start) + start.length;
  return html.slice(from, html.indexOf("</script", from));
}

/** The ids a rendered page sends with its beacons (RenderOptions.ids): its page's and its revision's, null where it has none. */
export function idsIn(html: string): [string | null, string | null] {
  const data = JSON.parse(dataBlock(html)) as { p?: string; r?: string };
  return [data.p ?? null, data.r ?? null];
}

/**
 * Answers every https address the page asks for here, so that nothing goes out: a link followed
 * from it arrives at a page of one word, and Google Fonts' stylesheet (a demo page's typeface) is an
 * empty one. Its own origin, plain http in these checks, is left alone. Call it before the page is
 * opened.
 */
export async function answerAway(page: Page): Promise<void> {
  page.on("Fetch.requestPaused", (e: { requestId: string; request: { url: string } }) => answerHere(page, e));
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "https://*", requestStage: "Request" }] });
}

/** Answers one request a page's Fetch paused, here, as answerAway answers each: a page of one word, or Google Fonts' stylesheet as an empty one. */
export function answerHere(page: Page, e: { requestId: string; request: { url: string } }): void {
  const css = ["fonts.googleapis.com", "fonts.gstatic.com"].includes(new URL(e.request.url).hostname);
  // not waited for: the page may have gone by the time it is answered
  void page.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: css ? "text/css" : "text/html; charset=utf-8" }],
    body: Buffer.from(css ? "" : "<!DOCTYPE html><title>Arrived</title>").toString("base64") }).catch(() => {});
}

/**
 * Answers a document a page's Fetch paused at its response (requestStage "Response") with what
 * `change` makes of it, its status and its headers, the policy among them, as they were.
 */
export async function changeDocument(page: Page, e: { requestId: string; responseStatusCode?: number; responseHeaders?: { name: string; value: string }[] }, change: (html: string) => string): Promise<void> {
  const { body, base64Encoded } = await page.send("Fetch.getResponseBody", { requestId: e.requestId });
  const html = base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
  const headers = e.responseHeaders!.filter((h) => !/^content-(length|encoding)$/i.test(h.name));
  await page.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: e.responseStatusCode, responseHeaders: headers, body: Buffer.from(change(html)).toString("base64") });
}

/**
 * The data points a local Worker wrote, as the lines it logged of them (apps/edge/local.ts, logs):
 * the Worker logs each point its binding took (apps/edge/src/worker.ts), which is how a check sees
 * what Analytics Engine was given, since the local binding keeps none. A view's or a click's has
 * blobs; a load's times, in their own dataset, doubles (`of`).
 */
export const pointsLogged = (logs: readonly { message: string }[], of: "blobs" | "doubles" = "blobs"): string[] =>
  logs.map((l) => l.message).filter((m) => { try { return of in JSON.parse(m); } catch { return false; } });

/**
 * A page's own largest-contentful-paint, as a check reads it, once its typeface has come and two
 * frames have passed: the last one's time, waited for until there is one. A tap or a key before it
 * ends the browser's LCP with none, and so a published page's times (its runtime sends none without
 * an LCP): a check that taps waits for this first.
 */
export async function lcpSeen(page: Page): Promise<number> {
  await page.call(`async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }`);
  return settled(() => page.call<number>(`() => new Promise((done) => { let last = 0; new PerformanceObserver((l) => { last = l.getEntries().at(-1).startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); setTimeout(() => done(last), 100); })`), (l) => l > 0, 10_000);
}

/**
 * The tab hidden, or shown again, as when it is put behind another and brought back: the page's
 * `document.hidden` says so and its `visibilitychange` comes, which a headless page never has by
 * itself. A published page's times go at its first hiding.
 */
export const hide = (page: Page, hidden: boolean) =>
  page.call(`(hidden) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); }`, hidden);

/** A PNG's size from its header ("1200x630"), or "" for anything that is not a PNG: a link preview image's, a published page's and the landing page's. */
export const pngSize = (b: Buffer): string => (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.toString("latin1", 12, 16) === "IHDR" ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : "");

/**
 * The studio's top bar: the room before and after Edit and Preview, between what is seen of its three
 * groups, in px; whether they keep apart; how far the page runs off its side; and each control in it
 * whose middle, pressed, would reach something else, with what that is.
 */
export interface TopBar { start: number; end: number; apart: boolean; over: number; covered: string[] }
export const TOP_BAR = `(() => { const boxes = (s) => [...document.querySelector(s).children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 1);
  const a = boxes(".bar-start"), c = boxes(".bar-center"), e = boxes(".bar-end"), l = (b) => Math.min(...b.map((r) => r.left)), r = (b) => Math.max(...b.map((r) => r.right)), t = (v) => Math.round(v * 10) / 10;
  const name = (x) => (x ? x.dataset.ui || x.getAttribute("aria-label") || (x.dataset.save ? "the save indicator" : x.tagName.toLowerCase() + "." + x.getAttribute("class")) : "nothing");
  const over = (x) => { const b = x.getBoundingClientRect(), h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.width <= 1 || x.contains(h) ? [] : [name(x) + " by " + name(h && (h.closest("[data-ui], [data-save]") || h))]; };
  return { start: t(l(c) - r(a)), end: t(l(e) - r(c)), apart: l(c) >= r(a) && l(e) >= r(c), over: document.documentElement.scrollWidth - innerWidth,
    covered: [...document.querySelectorAll(".bar :is(a, button, input, [data-save])")].flatMap(over) }; })()`;
/** The phones the bar is held at (sheet AL): an ordinary one, many Android phones, the narrowest with the product mark, and the narrowest there are. */
export const PHONES = [375, 360, 344, 320];
/** Whether the bar is as a phone's should be: its groups 8 px apart or more, the bar's own gap, nothing off the side, and each control its own under a press. */
export const fitsPhone = (b: TopBar) => b.start >= 8 && b.end >= 8 && b.over <= 0 && b.covered.length === 0;

/** Whether a face the browser names is the family's own, or one of its instances. */
export const isFace = (name: string, family: string) => name === family || name.startsWith(`${family} `);

/**
 * The clipboard a check stands in for, in the page it is run in (`page.eval`): what Copy writes to it
 * is kept in `window.__copied`, for the check to read, and the real clipboard is left alone.
 */
export const CLIPBOARD_HERE = `(() => { navigator.clipboard.writeText = async (text) => { window.__copied = text; }; })()`;

/** What marks this process's accounts at the stack, in their addresses: the time, and the process, since groups side by side (tools/side-by-side.ts) may start in one millisecond. */
export const runMark = () => Date.now().toString(36) + (process.pid % 1296).toString(36).padStart(2, "0");

/** `check` prints PASS or FAIL with its detail, and `failed()` says how many did not pass. */
export function checks() {
  let failures = 0;
  const check = (label: string, ok: boolean, detail: unknown = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail !== "" ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
    if (!ok) failures++;
  };
  return { check, failed: () => failures };
}

/** Input to one page: where an element is, a click on it, a key, Enter, typing into a field, and a choice from the studio's More menu. */
export function input(page: Page) {
  /** The centre of the first element that matches, scrolled into view; null when nothing matches. */
  // the selector reaches the page as a value (page.call), never written into code that runs there
  const center = (selector: string) => page.call<[number, number] | null>(`(selector) => { const el = document.querySelector(selector); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, selector);

  /**
   * The centre of the first element that matches once it has stopped moving on the screen (two
   * readings in a row the same, inside the window), or null when nothing matches, or it has not
   * stopped there, within `ms`. What opens over the page is placed after it is drawn: an item of
   * the studio's More menu was measured in the page at (118, -157), out of sight, for 12 to 65 ms
   * after the press on More, before its menu was put in its place; a press at where it was then
   * lands beside the menu, which closes. On a busy page it was read there twice in a row, at
   * (118, -265), which is why a stillness out of sight is not taken.
   */
  async function stillCenter(selector: string, ms: number): Promise<[number, number] | null> {
    const [width, height] = await page.eval<[number, number]>(`[innerWidth, innerHeight]`);
    const onScreen = (c: [number, number] | null) => !!c && c[0] >= 0 && c[0] <= width && c[1] >= 0 && c[1] <= height;
    let still = false;
    const at = await settled(() => center(selector), (now, before) => (still = onScreen(now) && JSON.stringify(now) === JSON.stringify(before)), ms);
    return still ? at : null;
  }

  async function clickOn(selector: string) {
    const c = await center(selector);
    if (!c) throw new Error(`Nothing matches ${selector}`);
    await page.click(c[0], c[1]);
    await sleep(250);
  }

  /** A key with its modifiers (1 Alt, 2 Ctrl, 8 Shift) and, where the key code is what acts, its virtual key code. */
  async function keyWith(key: string, code: string, modifiers: number, vk = 0) {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers, windowsVirtualKeyCode: vk });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode: vk });
    await sleep(250);
  }

  /** The Enter key, which submits the form whose field has the focus. */
  async function pressEnter() {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  }

  /**
   * Replaces what a field holds with `text`, as typing would; with no text, empties it. The field is
   * pressed once it is still: the address dialog's moves up 19 px as the server's first answer comes,
   * some 40 ms after the dialog opens. A press aimed at its old place missed it, and what was typed
   * after went nowhere.
   */
  async function typeInto(selector: string, text: string) {
    const at = await stillCenter(selector, 5000);
    if (!at) throw new Error(`Nothing matches ${selector}, or it has not stopped moving`);
    await page.click(at[0], at[1]);
    await sleep(250);
    await keyWith("a", "KeyA", 2, 65);
    if (text) await page.send("Input.insertText", { text }); else await keyWith("Backspace", "Backspace", 0, 8); // the key code is what deletes
    await sleep(250);
  }

  /**
   * Opens the studio's More menu and chooses `ui` in it, once the item stands still on the screen
   * (stillCenter): a press that goes by a fixed time lands beside a menu that is not in its place yet,
   * which closes, and what it should have opened never comes. Full runs of the web checks stopped so at
   * Unpublish on Linux, and on Windows at the scene picker, 250 ms after the press on More, in a page
   * that had drawn no frame for a second.
   */
  async function chooseFromMore(ui: string) {
    const item = `[role="menu"] [data-ui="${ui}"]`;
    await clickOn('[data-ui="more"]');
    if (!(await stillCenter(item, 5000))) throw new Error(`Nothing matches ${item}, or it has not stopped moving`);
    await clickOn(item);
  }

  return { center, stillCenter, clickOn, keyWith, pressEnter, typeInto, chooseFromMore };
}

/** A point on the studio's empty workspace, left of the page: pressing it deselects, and brings up the page settings. */
export const emptyWorkspace = (page: Page) => page.eval<[number, number]>(`(() => { const r = document.querySelector(".workspace").getBoundingClientRect(); return [r.x + 16, r.y + 120]; })()`);

/**
 * Pia's desk with the paper texture as its background and her lettered name (ADR 0003), made in
 * the studio open in `page` by its own menu and file inputs, as a person makes it: the studio
 * re-encodes the texture as WebP and sanitises the lettering, as it does for anyone. The plan's
 * page "exported from the studio", which verify-studio exports and pnpm budget measures. Work on
 * the canvas is replaced, as the studio asks.
 */
export async function deskWithBoard(page: Page): Promise<void> {
  const { clickOn, chooseFromMore } = input(page);
  const has = (expression: string) => settled(() => page.eval<boolean>(expression), (done) => done, 10_000);
  const paper = `((s) => s.layers.some((l) => l.type === "background" && s.assets[l.asset] && s.assets[l.asset].kind === "raster"))(sceneStudio.store.getSnapshot().scene)`;
  await chooseFromMore("menu-desk");
  if (await page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="replace-ok"]')`)) await clickOn('dialog[open] [data-ui="replace-ok"]');
  // the desk as it opens, without a background of its own
  await has(`((s) => s.id === "desk" && s.license === "private")(sceneStudio.store.getSnapshot().scene) && !${paper}`);
  await page.setFiles("#background-file", [fixture("paper-texture.png")]);
  await has(paper);
  // the page settings, where the lettering goes
  const at = await emptyWorkspace(page);
  await page.click(at[0], at[1]);
  await has(`!!document.getElementById("lettering-file")`);
  await page.setFiles("#lettering-file", [fixture("pia-lettering.svg")]);
  await has(`!!(sceneStudio.store.getSnapshot().scene.header || {}).lettering`);
}
