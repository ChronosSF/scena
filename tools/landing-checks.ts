// The checks of tools/verify-web.ts for the landing page (item 26, sheet AJ; docs/adr/0027-landing-page.md),
// on any server, and against the local stack where the server has sign-in: at 1440, 1024 and 375 px,
// light and dark, its words in order, its parts in order, nothing off the side, the theme's tokens on
// each part and the headline at its own size, the frame never scrolling and its foot at rest in the
// gap under the plain list's heading; at 320, 375 and 1440 px each
// drawing's panel, with its button, whole in the frame as a tap opens it, and the wheel over the frame
// moving the landing page; the live page in
// the frame (its lines boil unless less motion is asked for, a tap on a drawing opens its panel, a link
// says where it would go and nothing leaves, the plain list is there, nothing is posted to the page
// around it); nothing shifts as the frame and the typefaces arrive; the keyboard alone, into the frame
// and out, the focus always shown, and what a screen reader is told; axe in the page and in the frame;
// "Start with a scene" opening the studio's scene picker with no sign-in, and never over someone's work;
// someone signed in, by the session's cookie; ?from=<handle>; no request for the studio's code and none
// to any other origin, Supabase's included; the tags and the image they name; nothing logged as an error.
// Checks wait for state, never for time.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VISITOR_KEY } from "../apps/web/activation/visitor.ts";
import { NAME } from "../apps/web/app/_ui/mark.ts";
import { CARD_PNG } from "../apps/web/landing/card.ts";
import { DESK } from "../apps/web/landing/desk.ts";
import { CARD_WORDS, LANDING } from "../apps/web/landing/messages.ts";
import { START_WORD } from "../apps/web/landing/start.ts";
import { axOf, axe, keys, look, unclear, type AxeFinding } from "./a11y.ts";
import { accountPeople } from "./autosave-checks.ts";
import { sleep, type Browser, type Page } from "./cdp.ts";
import { BUDGET, drawingInFrame, input, originOf, pngSize, settled } from "./checks.ts";
import { LEGAL_LINKS } from "./legal-checks.ts";
import { TAGS } from "./pipeline-checks.ts";
import type { Stack } from "./stack.ts";
import { SHIFTS, TWO_FRAMES } from "./typeface-checks.ts";

type Check = (label: string, ok: boolean, detail?: unknown) => void;

/** The page's words as a person reads them, in order: a visitor's, or someone's signed in. */
const wordsFor = (signedIn: boolean) => {
  const go = signedIn ? LANDING.open : LANDING.start;
  return [NAME, signedIn ? LANDING.account : LANDING.signIn, LANDING.for, LANDING.title, LANDING.lead, go, LANDING.free, LANDING.real,
    LANDING.how, ...LANDING.steps.flatMap((s, i) => [String(i + 1), s.title, s.text]),
    LANDING.pro, LANDING.proText, ...LANDING.plans.head.filter(Boolean), ...LANDING.plans.rows.flat(), LANDING.plans.free, go, NAME, "Terms", "Privacy"];
};

/** Every element's own words, in the document's order: what a person reads, the scripts' and styles' aside. */
const WORDS_NOW = `() => [...document.body.querySelectorAll("*")].filter((el) => !el.closest("script, style, template") && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
  .map((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").replace(/\\s+/g, " ").trim())`;

/**
 * The page's parts and their order, as the document has them and as they are seen (each under the one
 * before), whether anything runs off the side, the frame's box, and the two buttons' boxes.
 */
const LAYOUT_NOW = `() => { const bar = document.querySelector('[data-ui="landing-bar"]'); if (!bar) return null; const root = bar.parentElement, main = root.querySelector("main"), r = (el) => el.getBoundingClientRect();
  const parts = ['[data-ui="landing-bar"]', '[data-ui="landing-hero"]', '[data-ui="landing-how"]', '[data-ui="landing-pro"]', '[data-ui="landing-foot"]'].map((s) => document.querySelector(s));
  const frame = document.querySelector('[data-ui="landing-frame"]'), box = (el) => el && [r(el).x, r(el).y, r(el).width, r(el).height].map(Math.round).join(" ");
  return { order: [...root.children].map((c) => c.tagName.toLowerCase() + (c.dataset.ui ? " " + c.dataset.ui : "")), sections: [...main.children].map((c) => c.dataset.ui),
    seen: parts.every((p, i) => !!p && (i === 0 || r(p).top >= r(parts[i - 1]).bottom - 0.5)),
    inside: document.documentElement.scrollWidth <= innerWidth && [...root.querySelectorAll("*")].every((e) => { const b = r(e); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }),
    frame: box(frame), sandbox: frame && frame.getAttribute("sandbox"), scrolling: frame && frame.getAttribute("scrolling"),
    headline: (() => { const s = getComputedStyle(document.querySelector('[data-ui="landing-hero"] h1')); return s.fontSize + "/" + s.lineHeight + " " + s.fontWeight; })(),
    go: ['[data-ui="landing-go"]', '[data-ui="landing-go-pro"]'].map((s) => box(document.querySelector(s))), column: Math.round(r(main).width - parseFloat(getComputedStyle(main).paddingLeft) * 2) }; }`;

/** Each part of the page, a property of it, and the theme's token or value it has (docs/design/app-pages.md): read against a probe beside it. */
const TOKENS: [string, string, string][] = [
  ["body", "background-color", "var(--ui-workspace)"],
  ['[data-ui="landing-bar"] > span', "font-weight", "600"], ['[data-ui="landing-bar"] > span', "color", "var(--ui-text)"], ['[data-ui="landing-bar"] > span', "font-family", "var(--ui-font)"],
  ['[data-ui="landing-account"]', "color", "var(--ui-text-2)"], ['[data-ui="landing-account"]', "font-size", "var(--ui-md)"], ['[data-ui="landing-account"]', "font-weight", "500"],
  ['[data-ui="landing-hero"] p:has(+ h1)', "color", "var(--ui-text-3)"], ['[data-ui="landing-hero"] p:has(+ h1)', "font-size", "var(--ui-md)"],
  ['[data-ui="landing-hero"] h1', "font-size", "var(--ui-display)"], ['[data-ui="landing-hero"] h1', "line-height", "var(--ui-display-lh)"], ['[data-ui="landing-hero"] h1', "color", "var(--ui-text)"],
  ['[data-ui="landing-hero"] h1 + p', "color", "var(--ui-text-2)"], ['[data-ui="landing-hero"] h1 + p', "font-size", "var(--ui-lg)"], ['[data-ui="landing-hero"] h1 + p', "line-height", "var(--ui-lg-lh)"],
  ['[data-ui="landing-go"]', "background-color", "var(--ui-ink)"], ['[data-ui="landing-go"]', "color", "var(--ui-on-ink)"], ['[data-ui="landing-go"]', "height", "var(--ui-h-control)"], ['[data-ui="landing-go"]', "border-top-left-radius", "var(--ui-r)"],
  ['[data-ui="landing-go"] + p', "color", "var(--ui-text-3)"], ['[data-ui="landing-go"] + p', "font-size", "var(--ui-md)"],
  ['div:has(> [data-ui="landing-frame"])', "border-top-left-radius", "var(--ui-r-xl)"], ['div:has(> [data-ui="landing-frame"])', "box-shadow", "var(--ui-shadow-page)"], ['div:has(> [data-ui="landing-frame"])', "background-color", "var(--ui-panel)"],
  ['div:has(> [data-ui="landing-frame"]) + p', "color", "var(--ui-text-3)"],
  ['[data-ui="landing-how"]', "border-top-color", "var(--ui-line)"], ['[data-ui="landing-how"] h2', "font-size", "var(--ui-xl)"], ['[data-ui="landing-how"] h2', "font-weight", "600"],
  ['[data-ui="landing-how"] li > span', "width", "var(--ui-h-tool)"], ['[data-ui="landing-how"] li > span', "color", "var(--ui-text-2)"], ['[data-ui="landing-how"] li > span circle', "stroke", "var(--ui-control)"],
  ['[data-ui="landing-how"] h3', "font-size", "var(--ui-lg)"], ['[data-ui="landing-how"] h3 + p', "color", "var(--ui-text-2)"],
  ['[data-ui="landing-pro"]', "border-top-color", "var(--ui-line)"], ['[data-ui="landing-pro"] h2', "font-size", "var(--ui-xl)"], ['[data-ui="landing-pro"] h2 + p', "color", "var(--ui-text-2)"],
  ['div:has(> [data-ui="landing-plans"])', "background-color", "var(--ui-panel)"], ['div:has(> [data-ui="landing-plans"])', "border-top-left-radius", "var(--ui-r-xl)"], ['div:has(> [data-ui="landing-plans"])', "box-shadow", "var(--ui-shadow-page)"],
  ['[data-ui="landing-plans"] thead th', "color", "var(--ui-text-2)"], ['[data-ui="landing-plans"] td', "border-bottom-color", "var(--ui-line)"],
  ['[data-ui="landing-free"]', "color", "var(--ui-text-3)"], ['[data-ui="landing-free"]', "border-top-color", "var(--ui-line)"],
  ['[data-ui="landing-go-pro"]', "background-color", "var(--ui-ink)"], ['[data-ui="landing-go-pro"]', "height", "var(--ui-h-control)"],
  ['[data-ui="landing-foot"]', "border-top-color", "var(--ui-line)"], ['[data-ui="landing-foot"] > span', "font-size", "var(--ui-md)"],
  ['[data-ui="landing-foot"] [data-ui="legal-links"] a', "color", "var(--ui-text-3)"], ['[data-ui="landing-foot"] [data-ui="legal-links"] a', "font-size", "var(--ui-md)"],
  ['[data-ui="landing-foot"] [data-ui="legal-links"] a', "text-decoration-line", "underline"],
];
/** The parts whose property is not the token's value, with what each has and what the token gives there. */
const OFF_TOKEN = `(tokens) => tokens.flatMap(([sel, prop, want]) => { const el = document.querySelector(sel); if (!el) return [[sel, prop, "missing"]];
  let host = el.parentElement || el; while (host.namespaceURI !== "http://www.w3.org/1999/xhtml") host = host.parentElement;
  const probe = document.createElement("div"); host.append(probe); probe.style.setProperty(prop, want);
  const has = getComputedStyle(el).getPropertyValue(prop), is = getComputedStyle(probe).getPropertyValue(prop); probe.remove(); return has === is ? [] : [[sel, prop, has, is]]; })`;

/**
 * In the frame: its page's panel's foot, its own height and width, its page's own width (a scrollbar
 * would take room from it), how far it is scrolled, its boil, its plain list's links, and where the
 * list's heading's box and its first link's words (their glyphs' box; the link's box starts with
 * empty padding) are, to a tenth of a px.
 */
const IN_FRAME = `async () => { for (let i = 0; i < 100 && !document.documentElement.dataset.boil; i++) await new Promise((r) => setTimeout(r, 100)); await document.fonts.ready;
  const tenth = (n) => Math.round(n * 10) / 10, head = document.getElementById("links-h").getBoundingClientRect(), words = document.createRange();
  words.selectNodeContents(document.querySelector("nav.links li a").firstChild);
  return { panel: Math.round(document.querySelector(".tag").getBoundingClientRect().bottom), height: innerHeight, width: innerWidth, client: document.documentElement.clientWidth, scrolled: scrollY,
    head: [tenth(head.top), tenth(head.bottom)], firstLink: tenth(words.getBoundingClientRect().top),
    list: document.querySelectorAll("nav.links a").length, foot: (document.querySelector(".foot") || {}).textContent || "", name: (document.querySelector("h1.name") || {}).textContent || "", where: location.href }; }`;
type InFrame = { panel: number; height: number; width: number; client: number; scrolled: number; head: [number, number]; firstLink: number; list: number; foot: string; name: string; where: string };

export async function landingChecks({ chrome, origin, stack, check, out }: { chrome: Browser; origin: string; stack: Stack | null; check: Check; out: string }): Promise<void> {
  const contexts: string[] = [];
  /** A visitor in a browser of their own, the requests of its page recorded; at 1440 px, light, with no reduced motion asked for. */
  const visitor = async (): Promise<Page> => {
    const context = await chrome.newContext();
    contexts.push(context);
    const page = await chrome.newPage(context);
    await page.send("Network.enable");
    await look(page, { width: 1440, dark: false }, false);
    return page;
  };
  const errors = (pages: Page[]) => pages.flatMap((p) => p.logs.filter((l) => /^(error|exception|console\.error)/i.test(l)));
  const where = (page: Page) => page.call<string>(`() => location.pathname + location.search`).catch(() => "");
  const studioOpen = (page: Page) => settled(() => page.eval<boolean>(`typeof window.sceneStudio === "object" && !!document.querySelector('[data-ui="more"]')`).catch(() => false), (ok) => ok, 15_000);
  const pickerOpen = (page: Page) => page.eval<boolean>(`!!document.querySelector("dialog.picker[open]")`).catch(() => false);
  /** The frame attached for this page, and its page's runtime run. */
  const frameReady = async (page: Page) => {
    await settled(() => Promise.resolve(page.frameCount()), (n) => n > 0, 10_000);
    return page.frameCall<InFrame>(page.frameCount() - 1, IN_FRAME);
  };
  const seen: Page[] = [];

  try {
    // ── what the server sends ────────────────────────────────────────────────────────────────
    const r = await fetch(`${origin}/`), html = await r.text(), policy = r.headers.get("content-security-policy") ?? "";
    const frameTag = /<iframe\b[^>]*>/.exec(html)?.[0] ?? "";
    check("the landing page answers anyone under the policy, setting no cookie; its frame is in the HTML the server sends, sandboxed with scripts alone, named, and kept from scrolling, and its page is in the HTML once, in the page's own data, put into the frame once the page is laid out",
      r.status === 200 && /'nonce-[A-Za-z0-9+/=]{22,}'/.test(policy) && !r.headers.has("set-cookie") && /\bsandbox="allow-scripts"/.test(frameTag) && !/allow-same-origin/.test(frameTag)
      && !/\bsrcdoc=/i.test(frameTag) && frameTag.includes(`title="${LANDING.frame(DESK.sample.profile.displayName)}"`) && /\bscrolling="no"/.test(frameTag)
      && html.split("Demo page. The links are placeholders.").length === 2,
      { status: r.status, cookie: r.headers.get("set-cookie"), frame: frameTag, pages: html.split("Demo page. The links are placeholders.").length - 1 });

    // ── each width and scheme ────────────────────────────────────────────────────────────────
    const page = await visitor();
    seen.push(page);
    const looks: Record<string, unknown> = {};
    let ok = true;
    for (const width of [1440, 1024, 375]) for (const dark of [false, true]) {
      await look(page, { width, dark }, true);
      await page.goto(`${origin}/`);
      await page.call(`() => document.fonts.ready`);
      const inFrame = await frameReady(page);
      // read once the colours have stopped changing (a button's ease to a new scheme)
      const layout = await settled(() => page.eval<any>(`(${LAYOUT_NOW})()`), (now, before) => JSON.stringify(now) === JSON.stringify(before));
      const words = await page.eval<string[]>(`(${WORDS_NOW})()`), off = await page.call<string[][]>(OFF_TOKEN, TOKENS);
      writeFileSync(join(out, `web-landing-${width}-${dark ? "dark" : "light"}.png`), await page.screenshot());
      // at rest the frame's foot falls in the gap under the plain list's heading: the heading whole,
      // a few px under it, and the first link's words wholly under the foot (a tap's panel: below)
      const phone = width < 768, frameWidth = Math.min(380, layout?.column ?? 0);
      const rest = { underHeading: Math.round((inFrame.height - inFrame.head[1]) * 10) / 10, aboveLink: Math.round((inFrame.firstLink - inFrame.height) * 10) / 10 };
      const good = !!layout && JSON.stringify(words) === JSON.stringify(wordsFor(false)) && JSON.stringify(layout.order) === JSON.stringify(["header landing-bar", "main", "footer"])
        && JSON.stringify(layout.sections) === JSON.stringify(["landing-hero", "landing-how", "landing-pro"]) && layout.seen && layout.inside && off.length === 0
        && layout.headline === (phone ? "30px/36px 600" : "40px/46px 600") && layout.frame?.split(" ")[2] === String(frameWidth) && inFrame.width === frameWidth && inFrame.client === frameWidth
        && inFrame.panel < inFrame.head[0] && rest.underHeading >= 3 && rest.aboveLink >= 0 && inFrame.scrolled === 0 && layout.sandbox === "allow-scripts" && layout.scrolling === "no"
        && (!phone || layout.go.every((g: string) => g.split(" ")[2] === String(layout.column)));
      ok &&= good;
      looks[`${width}-${dark ? "dark" : "light"}`] = good ? { headline: layout.headline, frame: layout.frame, rest } : { words: JSON.stringify(words) === JSON.stringify(wordsFor(false)) ? "as messages.ts" : words, layout, off, inFrame };
    }
    check("the landing page at 1440, 1024 and 375 px, light and dark (sheet AJ): its words in order, as landing/messages.ts has them; the bar, the hero, how it works, free and Pro, and the footer, in that order, each under the one before; nothing off the side; the theme's tokens on each part; the headline at its own size, 40 / 46 px and 30 / 36 on a phone; the frame 380 px wide or the column's width, sandboxed with scripts alone, never scrolling (its page as wide as the frame, no scrollbar's room), its page not scrolled, and at rest its foot in the gap under the plain list's heading: the empty panel and the heading whole in it, 3 px or more under the heading, and the first link's words wholly under the foot; on a phone the buttons the column's width",
      ok, looks);

    // ── what a tap opens is in the frame: each drawing, at 320, 375 and 1440 px ──────────────
    // The frame's page never scrolls for a person, so each drawing's panel, with its button, must be
    // whole in the frame as it opens; and a tap moves neither the frame's page nor the landing page.
    // (320: the narrowest phone in use, whose frame is under 326 px and has a height of its own.)
    const taps: Record<string, unknown> = {};
    let inView = true;
    for (const width of [320, 375, 1440]) {
      await look(page, { width, dark: false }, true);
      await page.goto(`${origin}/`);
      await frameReady(page);
      // the whole frame on the screen (a phone's is nearly as tall as the screen)
      await page.eval(`document.querySelector('[data-ui="landing-frame"]').scrollIntoView({ block: "start" })`);
      await page.call(TWO_FRAMES);
      const frameTop = await page.eval<[number, number, number]>(`(() => { const r = document.querySelector('[data-ui="landing-frame"]').getBoundingClientRect(); return [r.x, r.y, scrollY]; })()`);
      for (const slot of DESK.scene.slots.map((s) => s.id)) {
        const at = await drawingInFrame(page, slot, { index: page.frameCount() - 1, scroll: false });
        if (at) await page.click(frameTop[0] + at[0], frameTop[1] + at[1]);
        const open = await settled(() => page.frameCall<{ pressed: string; button: number[] | null; height: number; scrolled: number }>(page.frameCount() - 1, `(slot) => { const b = document.getElementById("tbtn"), r = b && !b.closest("[hidden]") ? b.getBoundingClientRect() : null;
          return { pressed: [...document.querySelectorAll(".obj")].find((o) => o.getAttribute("data-k") === slot).getAttribute("aria-pressed"), button: r && [Math.round(r.top), Math.round(r.bottom)], height: innerHeight, scrolled: scrollY }; }`, slot), (o) => o.pressed === "true" && !!o.button, 5000);
        const landingScrolled = await page.eval<number>(`scrollY`);
        const whole = !!at && open.pressed === "true" && !!open.button && open.button[0]! >= 0 && open.button[1]! <= open.height && open.scrolled === 0 && landingScrolled === frameTop[2];
        inView &&= whole;
        taps[`${width} ${slot}`] = whole ? `button ${open.button![0]} to ${open.button![1]} of ${open.height}` : { at, open, landingScrolled, before: frameTop[2] };
      }
    }
    check("at 320, 375 and 1440 px, a tap on each of the five drawings opens its panel with its button whole inside the frame, and moves neither the frame's page nor the landing page", inView, taps);

    // the wheel over the frame moves the landing page, and not the frame's page
    await look(page, { width: 1440, dark: false }, true);
    await page.goto(`${origin}/`);
    await frameReady(page);
    const wheelAt = await page.eval<[number, number]>(`(() => { const r = document.querySelector('[data-ui="landing-frame"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: wheelAt[0], y: wheelAt[1], deltaX: 0, deltaY: 300 });
    const wheeled = await settled(async () => ({ landing: await page.eval<number>(`scrollY`), frame: await page.frameEval<number>(`scrollY`) }), (w) => w.landing > 0, 5000);
    check("the wheel over the frame moves the landing page, and not the page in the frame", wheeled.landing > 0 && wheeled.frame === 0, wheeled);

    // ── the live page in the frame ───────────────────────────────────────────────────────────
    // The frame runs in a process of its own, which the page's emulation does not reach: it is told
    // the visitor's wish for motion itself (this machine's own may be for less, over Remote Desktop).
    const frameMotion = (reduce: boolean) => page.frameSend("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] }, page.frameCount() - 1);
    await look(page, { width: 1440, dark: false }, false);
    await page.goto(`${origin}/`);
    await frameReady(page);
    await frameMotion(false);
    const live = await frameReady(page);
    const boil = await settled(() => page.frameEval<{ boil: string; ms: string; seed: string }>(`({ boil: document.documentElement.dataset.boil || "", ms: document.documentElement.dataset.boilMs || "", seed: (document.querySelector("filter.boil feTurbulence") || { getAttribute: () => "" }).getAttribute("seed") })`),
      (b) => b.boil === "on" || b.boil === "static", 15_000);
    const seeds = new Set<string>();
    for (let i = 0; i < 8 && boil.boil === "on"; i++) { seeds.add((await page.frameEval<{ s: string }>(`({ s: document.querySelector("filter.boil feTurbulence").getAttribute("seed") })`)).s); await page.call(TWO_FRAMES); await page.call(`() => new Promise((r) => setTimeout(r, 60))`); }
    // with less motion asked for, it stays still
    await look(page, { width: 1440, dark: false }, true);
    await page.goto(`${origin}/`);
    await frameReady(page);
    await frameMotion(true);
    const still = await settled(() => page.frameEval<string>(`document.documentElement.dataset.boil || ""`), (b) => b === "paused" || b === "static", 10_000);
    check("the page in the frame is the desk's sample page, live: its lines boil (the runtime's own measure may hold a device too slow for it still), and stay still when less motion is asked for; its plain list is there, and its foot says it is a demo",
      ((boil.boil === "on" && seeds.size > 1) || (boil.boil === "static" && Number(boil.ms) > 40)) && still === "paused" && live.name === DESK.sample.profile.displayName && live.list === DESK.scene.slots.length
      && live.foot === "Demo page. The links are placeholders." && live.where === "about:srcdoc", { boil, seeds: [...seeds], still, live });

    // a tap on a drawing opens its panel; its button, and a link of the plain list by the keyboard, say where they would go, and nothing leaves
    await look(page, { width: 1440, dark: false }, false);
    await page.goto(`${origin}/`);
    await frameReady(page);
    await page.eval(`window.__posted = 0; addEventListener("message", () => { window.__posted++; }); window.__sameDocument = true`);
    const requestsBefore = page.requests.length;
    const slot = "commissions", link = DESK.sample.links[slot]!;
    const frameAt = await page.eval<[number, number]>(`(() => { const r = document.querySelector('[data-ui="landing-frame"]').getBoundingClientRect(); return [r.x, r.y]; })()`);
    const at = await drawingInFrame(page, slot, { index: page.frameCount() - 1, scroll: false });
    if (at) await page.click(frameAt[0] + at[0], frameAt[1] + at[1]);
    const tapped = await settled(() => page.frameEval<{ pressed: string; title: string }>(`({ pressed: document.querySelector('.obj[data-k="${slot}"]').getAttribute("aria-pressed"), title: document.getElementById("tt").textContent })`),
      (t) => t.pressed === "true", 5000);
    // its panel's button, in the frame as the panel opens, pressed
    const button = await page.frameEval<[number, number] | null>(`(() => { const b = document.getElementById("tbtn"); if (!b || b.closest("[hidden]")) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (button) await page.click(frameAt[0] + button[0], frameAt[1] + button[1]);
    const toast = await settled(() => page.frameEval<string>(`(() => { const t = document.getElementById("toast"); return t.classList.contains("show") ? t.textContent : ""; })()`), (t) => t !== "", 5000);
    // the last link of the plain list, reached by the keyboard from below (Shift+Tab from the button after the frame) and followed with Enter
    const k0 = keys(page);
    await k0.tabTo("landing-go-pro");
    await k0.press("Tab", true);
    await settled(() => k0.focused(), (f) => f.frame !== undefined && f.role === "link", 2000);
    await k0.press("Enter");
    const listToast = await settled(() => page.frameEval<{ text: string; where: string }>(`(() => { const t = document.getElementById("toast"); return { text: t.classList.contains("show") ? t.textContent : "", where: location.href }; })()`),
      (t) => t.text.startsWith("Demo only.") && t.text !== toast, 5000);
    const after = await page.eval<{ where: string; same: boolean; posted: number }>(`({ where: location.pathname, same: window.__sameDocument === true, posted: window.__posted })`);
    const away = page.requests.slice(requestsBefore).filter((u) => originOf(u) !== origin && !u.startsWith("data:"));
    check("a tap on a drawing in the frame opens its panel, with what the link says; its button, and the plain list's last link (under the frame's foot, reached by the keyboard and brought into view by the focus) followed with Enter, each say where they would go; the frame's page stays where it is, nothing is posted to this page, which does not leave, and nothing is asked of another origin",
      !!at && tapped.pressed === "true" && tapped.title === link.title && !!button && toast.startsWith("Demo only.")
      && listToast.text.startsWith("Demo only.") && listToast.text !== toast && listToast.where === "about:srcdoc" && after.where === "/" && after.same && after.posted === 0 && away.length === 0,
      { at, tapped, button, toast, listToast, after, away });

    // ── nothing shifts as the frame and the typefaces arrive ─────────────────────────────────
    const cold = await visitor();
    seen.push(cold);
    // the frame's box as the first paint with content has it, read as that paint is reported
    await cold.send("Page.addScriptToEvaluateOnNewDocument", { source: `new PerformanceObserver((l) => { if (!window.__frameAtPaint && l.getEntries().some((e) => e.name === "first-contentful-paint")) { const f = document.querySelector('[data-ui="landing-frame"]'); window.__frameAtPaint = f ? [f.getBoundingClientRect().x, f.getBoundingClientRect().y, f.offsetWidth, f.offsetHeight].map(Math.round).join(" ") : "none"; } }).observe({ type: "paint", buffered: true });` });
    const shifts: Record<string, unknown> = {};
    let steady = true;
    for (const width of [375, 1440]) {
      await look(cold, { width, dark: false }, false);
      await cold.goto(`${origin}/`);
      await frameReady(cold);
      await cold.call(`() => document.fonts.ready`);
      await cold.call(TWO_FRAMES);
      const atRest = await cold.eval<string>(`(() => { const f = document.querySelector('[data-ui="landing-frame"]'); return [f.getBoundingClientRect().x, f.getBoundingClientRect().y, f.offsetWidth, f.offsetHeight].map(Math.round).join(" "); })()`);
      const atPaint = await settled(() => cold.eval<string | null>(`window.__frameAtPaint || null`), (v) => !!v, 5000);
      const { cls, shifts: what } = await cold.call<{ cls: number; shifts: unknown[] }>(SHIFTS);
      // and inside the frame, which a phone's Cumulative Layout Shift counts as well
      const inside = await cold.frameCall<{ cls: number; shifts: unknown[] }>(cold.frameCount() - 1, SHIFTS);
      steady &&= atPaint === atRest && cls < BUDGET.cls && inside.cls < BUDGET.cls;
      shifts[width] = { atPaint, atRest, cls: +cls.toFixed(4), inFrame: +inside.cls.toFixed(4), ...(cls > 0 ? { what } : {}), ...(inside.cls > 0 ? { moved: inside.shifts } : {}) };
    }
    check(`nothing shifts as the frame's page and the typefaces arrive, at 375 and 1440 px: the frame's box at the first paint is its box at rest, and the layout shift under ${BUDGET.cls}, on the page and inside the frame`, steady, shifts);

    // ── by the keyboard alone, and what a screen reader is told ──────────────────────────────
    await look(page, { width: 1440, dark: false }, true);
    await page.goto(`${origin}/`);
    await frameReady(page);
    const k = keys(page);
    const walk = await k.walk();
    const id = (f: { ui: string; frame?: number; role: string }) => (f.frame !== undefined ? `frame ${f.role}` : f.ui);
    const before = walk.slice(0, 2).map(id), inside = walk.slice(2, -3), outside = walk.slice(-3).map(id);
    const drawings = inside.filter((f) => f.role === "button"), links = inside.filter((f) => f.role === "link");
    // back in from below: Shift+Tab from the button after the frame lands on the plain list's last link, in view
    await k.tabTo("landing-go-pro");
    await k.press("Tab", true);
    const backIn = await settled(() => k.focused(), (f) => f.tag !== "body" && f.tag !== "iframe", 2000);
    const lastShown = await page.frameEval<boolean>(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);
    const frameAx = await axOf(page, '[data-ui="landing-frame"]');
    const stepsAx = await axOf(page, '[data-ui="landing-how"] ol');
    check("by the keyboard alone: \"Sign in\" and \"Start with a scene\", then into the frame's page, its five drawings and the five links of its plain list, then out again to the second \"Start with a scene\", Terms and Privacy, and on out of the page; every stop named and showing the focus; Shift+Tab from below goes back in, to the last link, shown; a screen reader is told the frame's name, and the steps are a list of three",
      JSON.stringify(before) === JSON.stringify(["landing-account", "landing-go"]) && inside.every((f) => f.frame !== undefined) && drawings.length === DESK.scene.slots.length && links.length === DESK.scene.slots.length
      && JSON.stringify(outside) === JSON.stringify(["landing-go-pro", "", ""]) && walk.slice(-2).map((f) => f.name).join() === "Terms,Privacy" && unclear(walk).length === 0
      && backIn.frame !== undefined && backIn.role === "link" && backIn.name === links.at(-1)?.name && lastShown
      && frameAx?.name === LANDING.frame(DESK.sample.profile.displayName) && stepsAx?.role === "list",
      { stops: walk.map((f) => `${id(f)} ${f.role} "${f.name}"${f.shown ? "" : " (focus not shown)"}`), backIn, lastShown, frame: frameAx, steps: stepsAx?.role });

    // ── axe, in the page and in the frame ────────────────────────────────────────────────────
    const found: Record<string, AxeFinding[]> = {};
    for (const width of [1440, 1024, 375]) for (const dark of [false, true]) {
      await look(page, { width, dark }, true);
      await page.goto(`${origin}/`);
      await frameReady(page);
      const at = `web landing ${width} ${dark ? "dark" : "light"}`;
      const v = await axe(page, at), fv = await axe(page, `${at} frame`, page.frameCount() - 1);
      if (v.length) found[at] = v;
      if (fv.length) found[`${at} frame`] = fv;
    }
    check("axe finds nothing on the landing page, nor in the page in its frame, at 1440, 1024 and 375 px, light and dark", Object.keys(found).length === 0, found);

    // ── "Start with a scene": the studio's scene picker, with no sign-in, over the empty start alone ──
    const fresh = await visitor();
    await fresh.goto(`${origin}/`);
    await fresh.eval(`window.__sameDocument = true`);
    await input(fresh).clickOn('[data-ui="landing-go"]');
    await studioOpen(fresh);
    const opened = await settled(async () => ({ picker: await pickerOpen(fresh), where: await where(fresh), focus: await fresh.eval<string>(`document.activeElement.id`), same: await fresh.eval<boolean>(`window.__sameDocument === true`) }),
      (o) => o.picker && o.where === "/studio", 10_000);
    // reloaded, the studio is as it is: the address no longer asks for the picker
    await fresh.goto(`${origin}${opened.where}`);
    await studioOpen(fresh);
    await fresh.call(TWO_FRAMES);
    const reloaded = { picker: await pickerOpen(fresh), where: await where(fresh) };
    // a name typed on the empty canvas is the person's: the address asks, and the studio opens as it is
    await input(fresh).typeInto('#inspector [name="display-name"]', "Ada Typed");
    const named = await settled(() => fresh.eval<string>(`JSON.parse(localStorage.getItem("scene-studio/v1") || "null")?.page.profile.displayName ?? ""`), (n) => n === "Ada Typed", 5000);
    const overWork = async () => {
      await fresh.goto(`${origin}/`);
      await input(fresh).clickOn('[data-ui="landing-go"]');
      await studioOpen(fresh);
      await fresh.call(TWO_FRAMES);
      return { picker: await pickerOpen(fresh), where: await settled(() => where(fresh), (w) => w === "/studio", 5000) };
    };
    const typed = await overWork();
    // and a ready-made scene opened, from the picker over an empty start again (the work taken out of
    // this browser in a document the studio's store is not in): the desk on the canvas is no empty start
    await fresh.goto(`${origin}/`);
    await fresh.eval(`localStorage.removeItem("scene-studio/v1")`);
    await input(fresh).clickOn('[data-ui="landing-go"]');
    await studioOpen(fresh);
    const use = 'dialog.picker[open] [data-scene="desk"] [data-ui="scene-use"]';
    const again = await settled(() => pickerOpen(fresh), (p) => p, 10_000);
    if (again && await input(fresh).stillCenter(use, 10_000)) await input(fresh).clickOn(use);
    const chosen = await settled(() => fresh.eval<string | null>(`JSON.parse(localStorage.getItem("scene-studio/v1") || "null")?.scene.id ?? null`), (s) => s === "desk", 5000);
    const desk = { ...await overWork(), again, chosen };
    check("\"Start with a scene\" opens the studio in place with its scene picker, the heading taking the focus, no sign-in asked, and the word out of the address, so that a reload opens the studio without it; with a name typed on the empty canvas, or the desk opened, it opens the studio as it is, never the picker over the work",
      opened.picker && opened.where === "/studio" && opened.focus === "picker-h" && opened.same && !reloaded.picker && reloaded.where === "/studio"
      && named === "Ada Typed" && !typed.picker && typed.where === "/studio" && desk.again && desk.chosen === "desk" && !desk.picker && desk.where === "/studio", { opened, reloaded, named, typed, desk });

    // ── ?from=<handle>: the same page, and the arrival ───────────────────────────────────────
    const badge = await visitor();
    seen.push(badge);
    const arrivals: string[] = [];
    badge.on("Network.requestWillBeSent", (p: { request: { method: string; postData?: string } }) => { if (p.request.method === "POST" && p.request.postData?.includes('"arrived"')) arrivals.push(p.request.postData); });
    await badge.goto(`${origin}/?from=pia`);
    await frameReady(badge);
    const fromWords = await badge.eval<string[]>(`(${WORDS_NOW})()`);
    const noted = () => badge.call<string[]>(`(key) => { try { return JSON.parse(localStorage.getItem(key) || "null")?.noted ?? []; } catch { return []; } }`, VISITOR_KEY);
    const arrived = stack ? (await settled(noted, (n) => n.includes("arrived"), 10_000)).includes("arrived") : null;
    // opened by the badge again, in the same browser: nothing more is sent
    if (stack) {
      await badge.goto(`${origin}/?from=pia`);
      await frameReady(badge);
      await sleep(1500); // not a wait for something to happen: time for an arrival that should not be sent again
    }
    // what came after from= is written nowhere in the page, a handle or not: the arrival names no page
    const written = await Promise.all(["pia-landing-probe", "NOT_AN_ADDRESS_probe"].map(async (from) => {
      const body = (await (await fetch(`${origin}/?from=${from}`)).text()).replace(/<script\b[\s\S]*?<\/script>/g, "");
      return body.includes(from);
    }));
    check(`the page opened by a published page's badge (?from=<handle>) is the same page${stack ? ", and this browser's arrival is recorded once: opened that way again, nothing more is sent (what the server keeps of it, tools/pipeline-checks.ts)" : ""}; what came in from= is written nowhere in it`,
      JSON.stringify(fromWords) === JSON.stringify(wordsFor(false)) && (!stack || (arrived === true && arrivals.length === 1)) && written.every((w) => !w),
      { same: JSON.stringify(fromWords) === JSON.stringify(wordsFor(false)), arrived, sent: arrivals.length, written });

    // ── what the page asks for: this origin alone, and nothing of the studio's code ───────────
    const asked = [...new Set([...page.requests, ...cold.requests, ...badge.requests])].filter((u) => !u.startsWith("data:"));
    const inFrameAsked = await page.frameCall<string[]>(page.frameCount() - 1, `() => performance.getEntriesByType("resource").map((e) => e.name)`);
    const scripts = asked.filter((u) => originOf(u) === origin && new URL(u).pathname.endsWith(".js"));
    // the studio's code says this (its App.tsx), and the studio's route loads it: the control
    const MARK = "Skip to the canvas";
    const ofStudio = (await Promise.all(scripts.map(async (u) => ((await (await fetch(u)).text()).includes(MARK) ? new URL(u).pathname : "")))).filter(Boolean);
    const studioPage = await visitor();
    await studioPage.goto(`${origin}/studio`);
    await studioOpen(studioPage);
    const studioScripts = studioPage.requests.filter((u) => originOf(u) === origin && new URL(u).pathname.endsWith(".js"));
    const control = (await Promise.all(studioScripts.map(async (u) => (await (await fetch(u)).text()).includes(MARK)))).some(Boolean);
    check("the landing page and the page in its frame ask nothing of any origin but this one (Supabase's included), and nothing of the studio's code, which the studio's route does load",
      asked.length > 0 && asked.every((u) => originOf(u) === origin) && inFrameAsked.length > 0 && inFrameAsked.every((u) => originOf(u) === origin) && scripts.length > 0 && ofStudio.length === 0 && control,
      { elsewhere: [...asked, ...inFrameAsked].filter((u) => originOf(u) !== origin), studioCode: ofStudio, scripts: scripts.length, control });

    // ── the footer's links, as every app page has them, each followed to its page ──────────────
    await look(page, { width: 1440, dark: false }, true);
    const followed: string[] = [];
    for (const [words, href] of LEGAL_LINKS) {
      await page.goto(`${origin}/`);
      await input(page).clickOn(`[data-ui="landing-foot"] a[href="${href}"]`);
      const landed = await settled(() => where(page), (w) => w === href, 10_000);
      followed.push(`${words}: ${landed} "${await settled(() => page.eval<string>(`(document.querySelector("h1") || {}).textContent || ""`), (t) => t === words, 5000)}"`);
    }
    check("the landing page's footer has Terms and Privacy, as every app page has them, and each, followed, opens its page", JSON.stringify(followed) === JSON.stringify(LEGAL_LINKS.map(([w, h]) => `${w}: ${h} "${w}"`)), followed);

    // ── the tags and the image ───────────────────────────────────────────────────────────────
    // opened as a badge opens it: its canonical address is the page's own, whatever came in from=
    await page.goto(`${origin}/?from=pia`);
    const tags = await page.call<Record<string, string>>(TAGS);
    const head = await page.eval<{ title: string; description: string; robots: boolean; canonical: string }>(`({ title: document.title, description: (document.querySelector('meta[name="description"]') || {}).content || "",
      robots: !!document.querySelector('meta[name="robots"]'), canonical: [...document.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")).join(" ") })`);
    const image = tags["og:image"] ? await fetch(tags["og:image"]) : null;
    const bytes = image ? Buffer.from(await image.arrayBuffer()) : Buffer.alloc(0);
    const signIn = !!stack;
    check("the page's name and description, nothing keeping it from a search engine; where the server knows its address, its canonical address is that, opened by a badge too, and its tags (Open Graph's, and X's large card) name the page and its own image on this origin, a PNG of 1200 by 630, the file pnpm landing:card drew, which is served to anyone with no cookie",
      head.title === LANDING.tab && head.description === LANDING.description && !head.robots
      && (!signIn || (head.canonical === `${origin}/` && tags["og:title"] === LANDING.tab && tags["og:description"] === LANDING.description && tags["og:type"] === "website" && tags["og:url"] === `${origin}/`
        && originOf(tags["og:image"] ?? "") === origin && tags["og:image:type"] === "image/png" && tags["og:image:width"] === "1200" && tags["og:image:height"] === "630" && tags["og:image:alt"] === CARD_WORDS.alt
        && tags["twitter:card"] === "summary_large_image" && tags["twitter:image"] === tags["og:image"] && tags["twitter:image:alt"] === CARD_WORDS.alt
        && image?.status === 200 && image.headers.get("content-type") === "image/png" && !image.headers.has("set-cookie") && pngSize(bytes) === "1200x630" && bytes.equals(readFileSync(CARD_PNG)))),
      { head, tags, image: image && { status: image.status, type: image.headers.get("content-type"), size: pngSize(bytes) } });

    // ── someone signed in, by the session's cookie ──────────────────────────────────────────
    if (stack) {
      const h = accountPeople({ chrome, origin, stack });
      try {
        const p = await h.person();
        await p.page.goto(`${origin}/studio`);
        await h.studioReady(p);
        await h.chooseDesk(p);
        await h.signIn(p, h.newAddress("landing"));
        // the page in the account once the studio has saved it there
        await settled(() => h.indicator(p), (i) => i?.saving === "saved", 15_000);
        await p.page.goto(`${origin}/`);
        const words = await p.page.eval<string[]>(`(${WORDS_NOW})()`);
        const hrefs = await p.page.eval<string[]>(`['[data-ui="landing-account"]', '[data-ui="landing-go"]', '[data-ui="landing-go-pro"]'].map((s) => document.querySelector(s).getAttribute("href"))`);
        await p.keys.clickOn('[data-ui="landing-go"]');
        await h.studioReady(p);
        const plain = { picker: await pickerOpen(p.page), where: await where(p.page) };
        // the word in the address for an account with a page: the studio as it is
        await p.page.goto(`${origin}/studio?${START_WORD}`);
        await h.studioReady(p);
        await p.page.call(TWO_FRAMES);
        const asked2 = { picker: await pickerOpen(p.page), where: await settled(() => where(p.page), (w) => w === "/studio", 5000) };
        check("someone signed in (the session's cookie) is offered their account in the bar and \"Open the studio\" in both buttons, each to the studio plainly; the picker's word in the address opens no picker over their account's page",
          JSON.stringify(words) === JSON.stringify(wordsFor(true)) && JSON.stringify(hrefs) === JSON.stringify(["/account", "/studio", "/studio"]) && !plain.picker && plain.where === "/studio" && !asked2.picker && asked2.where === "/studio",
          { words: JSON.stringify(words) === JSON.stringify(wordsFor(true)) ? "as messages.ts" : words, hrefs, plain, asked: asked2 });
      } finally {
        await h.done();
      }
    } else console.log("SKIP  the landing page for someone signed in: this server has no sign-in");

    // (the studio, where "Start with a scene" leads, keeps to its own checks)
    check("nothing on the landing page, nor in its frame, was logged as an error, at each width and scheme, tapped, by the keyboard, cold, and opened by a badge", errors(seen).length === 0, errors(seen).slice(0, 6));
  } finally {
    for (const c of contexts) await chrome.closeContext(c).catch(() => {});
  }
}
