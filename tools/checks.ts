// What the headless-Chrome checks share (verify-studio, verify-web, verify-runtime): the
// PASS/FAIL line with its count of failures, real input to a page by selector, a wait for what
// a check is about to assert, and where a drawing is in a framed page.
import { sleep, type Page } from "./cdp.ts";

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
  page.on("Fetch.requestPaused", (e: { requestId: string; request: { url: string } }) => {
    const css = ["fonts.googleapis.com", "fonts.gstatic.com"].includes(new URL(e.request.url).hostname);
    // not waited for: the page may have gone by the time it is answered
    void page.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: css ? "text/css" : "text/html; charset=utf-8" }],
      body: Buffer.from(css ? "" : "<!DOCTYPE html><title>Arrived</title>").toString("base64") }).catch(() => {});
  });
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "https://*", requestStage: "Request" }] });
}

/** Whether a face the browser names is the family's own, or one of its instances. */
export const isFace = (name: string, family: string) => name === family || name.startsWith(`${family} `);

/** `check` prints PASS or FAIL with its detail, and `failed()` says how many did not pass. */
export function checks() {
  let failures = 0;
  const check = (label: string, ok: boolean, detail: unknown = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail !== "" ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
    if (!ok) failures++;
  };
  return { check, failed: () => failures };
}

/** Input to one page: where an element is, a click on it, a key, Enter, and typing into a field. */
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

  /** Replaces what a field holds with `text`, as typing would; with no text, empties it. */
  async function typeInto(selector: string, text: string) {
    await clickOn(selector);
    await keyWith("a", "KeyA", 2, 65);
    if (text) await page.send("Input.insertText", { text }); else await keyWith("Backspace", "Backspace", 0, 8); // the key code is what deletes
    await sleep(250);
  }

  return { center, stillCenter, clickOn, keyWith, pressEnter, typeInto };
}
