// The checks of tools/verify-web.ts for the publish pipeline and the Publish button
// (docs/adr/0014-publish-pipeline.md), against the local stack, the local stand-ins for R2, KV and
// Web Risk (tools/outside.ts) and the edge Worker run in workerd (apps/edge/local.ts), whose
// KV and R2 the stand-ins write into: a page published from the editor is then asked of the
// Worker at its address, as curl asks, and opened in Chrome there. Chrome is given the public host
// (https://scena.example, ADDRESS_PREFIX's) through the DevTools protocol: each request it makes
// there is answered with the Worker's own answer, headers and all; nothing goes to the network.
// The people are tools/autosave-checks.ts's (accountPeople), each in a browser of their own.
// Checks wait for what they are about to assert, never for a time; a republish and an unpublish
// are watched at the address for as long as the isolate keeps a pointer (POINTER_KEPT, below), which
// is what they are checked against.
//
// What is checked, in order: the typefaces' files put into R2 by the production tool, and not
// replaced when it runs again; Publish with no address yet, which opens the address picker first
// and goes on; "Your page is live", Copy, View page and Done; its "How it looks in a message" (item
// 24, sheet AH): the picture held on its way and then come, the file R2 keeps byte for byte, its
// words for a screen reader and the three lines against the stored page's tags, no referrer, the
// keyboard's stops, from "Published", after a second publish, the picture missing (the section
// leaves) and another file put in its place, the route asked with another account's session and
// with none, at 375 px light and dark, and a screen shorter than the dialog; the page at its address, byte for
// byte what the function rendered, with the Worker's headers, and in Chrome (its script, its
// typeface from /fonts/, nothing elsewhere); its link preview image at the address its tags give,
// with the Worker's headers, the PNG the function drew; another image at a republish, the one before
// still answering; the version before's own image; the image gone with the page at an unpublish,
// and back with it at the next publish; its badge, at 375 px light and dark, followed to the
// app's home page, where the browser's arrival is recorded once, and the home page with no ?from=
// or a wrong one; the studio after the publish, and its Preview; the time a publish takes; a change and a republish,
// seen within that time; a link on Google's unsafe list, with Google's advisory under
// its row (at 1440 and 375 px, light and dark), a link with no address, and a
// draft an older studio stored with a link with no title, each a row that brings the link up; too
// many publishes; Publish pressed twice; the connection cut on the way there, and on the way back;
// two tabs; another device, and a publish that changes nothing while another device has saved;
// Back and Forward; a request that tries to turn the badge off; an address claimed and never published, which has no pointer and whose claim
// asks nothing of KV; the version before and unpublish, each at the address; a change of address,
// the old one leading to the new; the ids of its page and its live revision a page at its address
// carries for its beacons, after each of those; the More menu's View published page; the button's three faces
// in one place, at laptop widths from 900 to 1366 px and at 1440; a phone; signed out and on
// drawings of one's own, no Publish; no secret of the configuration in what a browser gets; and
// no error logged.

import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { followAddress, followPlan, getPageByUser, publishPage, publishVersionBefore, saveDraft, subscriptionOf, takePublishTurn, unpublishPage, PUBLISH_LIMIT } from "@scena/db";
import { planOf } from "../apps/web/account/plan.ts";
import { cardAlt, esc, renderPage, resolvePalette, RUNTIME_SHA256 } from "@scena/renderer";
import { ADDRESS_PREFIX } from "@scena/scene";
import { DESK_SCENE } from "@scena/scenes";
import { notPlaced } from "@scena/scenes/testing";
import { startEdge, type LocalWorker } from "../apps/edge/local.ts";
import { CARD_HEADERS, FONT_FILES, SCRIPT_SHA256, cardKey, cardPath, handleKey, pageKey } from "../apps/edge/src/contract.ts";
import { pageHeaders } from "../apps/edge/src/worker.ts";
import { VISITOR_KEY } from "../apps/web/activation/visitor.ts";
import { publicUrl } from "../apps/web/address/messages.ts";
import { NOTICES } from "../apps/web/drafts/messages.ts";
import { liveCardPath } from "../apps/web/publishing/answer.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { publishedPage, publishFor, versionBeforeFor, type PublishingQueries } from "../apps/web/publishing/decide.ts";
import { readPublishConfig } from "../apps/web/publishing/config.ts";
import { BUTTON, LIVE, MENU, STOPPED, said } from "../apps/web/publishing/messages.ts";
import { outsideOf, type Outside } from "../apps/web/publishing/outside.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { repoRoot, sleep, type Browser, type Page } from "./cdp.ts";
import { FIELD } from "./address-checks.ts";
import { accountPeople, type Stored } from "./autosave-checks.ts";
import { answerHere, CLIPBOARD_HERE, dataBlock, facesOf, idsIn, input, isFace, originOf, pngSize, settled } from "./checks.ts";
import { startOutside, workerStore, type StandIns } from "./outside.ts";
import type { Stack } from "./stack.ts";
import { FONTS_DIR } from "./typefaces.ts";
import { uploadFonts } from "./upload-fonts.ts";

/** The public host, as the studio writes its addresses (ADDRESS_PREFIX): the local Worker is given it, and Chrome is answered there. */
const PUBLIC_HOST = new URL(publicUrl("x")).host;
/**
 * How long the local Worker keeps a pointer in these checks, in milliseconds: the minute it ships with
 * made short, by the one setting that can (SHORTER_POINTER_MS, apps/edge/src/worker.ts), so that the
 * checks that wait for a new answer at an address wait seconds. That it is a minute as shipped, not a
 * moment less, is pnpm verify:edge's to see, and apps/edge/test/worker.test.ts's.
 */
const POINTER_KEPT = 2000;
/** How long a watch asks before it gives up on the new answer: that, and half a minute for a slow machine. */
const WATCHED = POINTER_KEPT + 30_000;

export interface Answer { status: number; headers: Record<string, string>; body: Buffer }

/** The edge as the checks have it: the Worker in workerd, the stand-ins writing into its KV and R2, and the pipeline's configuration for them. */
export interface PublishingHere {
  env: Record<string, string>;
  stand: StandIns;
  edge: LocalWorker;
  outside: Outside;
  /** The production tool's two runs, the second over what the first put. */
  fonts: { written: string[]; there: string[] }[];
  /** What the Worker asked of anything but its bindings. */
  outbound: string[];
  /** A request of the Worker, as curl sends one, to the public host by default, with the headers and the body given and nothing else. */
  ask(path: string, options?: { method?: string; host?: string; headers?: Record<string, string>; body?: string }): Promise<Answer>;
  close(): Promise<void>;
}

/** Starts the Worker (its landing page at `app`), the stand-ins, and puts the typefaces' files into its R2 by the production tool, twice. */
export async function startPublishing(app: string): Promise<PublishingHere> {
  const outbound: string[] = [];
  const edge = await startEdge({ PUBLIC_HOST, APP_ORIGIN: app, SHORTER_POINTER_MS: String(POINTER_KEPT) }, (u) => outbound.push(u));
  // the app's origin too: where the stand-in for Stripe sends a browser back to
  const stand = await startOutside(workerStore(edge.bindings), app);
  const setup = readPublishConfig(stand.env);
  if (!setup?.ok) throw new Error("the stand-ins' configuration is not one");
  const outside = outsideOf(setup.config);
  const fonts = [await uploadFonts(outside), await uploadFonts(outside)];
  const port = Number(new URL(edge.origin).port);
  const ask: PublishingHere["ask"] = (path, { method = "GET", host = PUBLIC_HOST, headers = {}, body } = {}) => new Promise<Answer>((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { ...headers, host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode!, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])), body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end(body);
  });
  return { env: stand.env, stand, edge, outside, fonts, outbound, ask, close: async () => { await stand.close(); await edge.close(); } };
}

export interface PipelineRun {
  chrome: Browser;
  origin: string;
  stack: Stack;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
  here: PublishingHere;
}

/** The Publish button, as a person sees it: its face, the words shown, whether it is the primary, whether its icon shows, and where it is. */
interface Button { face: string; words: string; primary: boolean; icon: boolean; dimmed: boolean; box: string }
const BUTTON_NOW = `(() => { const b = document.querySelector('[data-ui="publish"]'); if (!b) return null; const shown = [...b.querySelectorAll("span span")].find((s) => getComputedStyle(s).visibility !== "hidden");
  const icon = shown && shown.querySelector("svg"), r = b.getBoundingClientRect();
  return { face: b.dataset.face, words: shown ? shown.innerText : "", primary: b.classList.contains("btn-primary"), icon: !!icon && getComputedStyle(icon).display !== "none",
    dimmed: getComputedStyle(b).opacity === "0.45", box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(" ") }; })()`;

/** Where each part of the top bar's end is, and whether Export is the primary and in the bar at all. */
const BAR_NOW = `(() => { const e = document.querySelector(".bar-end"); const parts = [...e.children].filter((c) => c.getBoundingClientRect().width > 0);
  const x = document.querySelector('[data-ui="export"]'), xs = x && getComputedStyle(x);
  return { parts: parts.map((c) => { const r = c.getBoundingClientRect(); return (c.dataset.ui || c.className.split(" ")[0] || c.tagName) + "@" + [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(","); }),
    exportShown: !!x && xs.display !== "none", exportPrimary: !!x && x.classList.contains("btn-primary"), primaries: document.querySelectorAll(".bar .btn-primary").length,
    over: document.documentElement.scrollWidth - innerWidth }; })()`;

/** The dialog a publish ends in, while it is open. */
interface Shown { kind: string; reason: string | null; title: string; text: string; heading: boolean; rows: { kind: string; slot: string | null; text: string; button: boolean }[]; advisory: string | null;
  address: string; prefix: string; copy: string; copied: boolean; view: { href: string; target: string; rel: string } | null; steps: string; inside: boolean; open: number }
const SHOWN_NOW = `(() => { const d = document.querySelector('dialog[open] [data-ui="live-dialog"], dialog[open] [data-ui="stopped-dialog"]'); if (!d) return null;
  const v = d.querySelector('[data-ui="live-view"]'), c = d.querySelector('[data-ui="live-copy"]'), r = d.closest("dialog").getBoundingClientRect(), input = d.querySelector('[data-ui="live-address"]');
  const visible = (b) => b ? [...b.querySelectorAll("span span")].filter((s) => getComputedStyle(s).visibility !== "hidden").map((s) => s.textContent).join("") : "";
  return { kind: d.dataset.ui, reason: d.dataset.reason || null, title: d.querySelector(".dlg-title").textContent, text: d.querySelector(".dlg-text").textContent,
    heading: document.activeElement === d.querySelector(".dlg-title"),
    rows: [...d.querySelectorAll('[data-ui="stop"]')].map((s) => ({ kind: s.dataset.kind, slot: s.dataset.slot || null, text: s.textContent, button: s.tagName === "BUTTON" })),
    address: input ? input.value : "", prefix: input && input.previousElementSibling ? input.previousElementSibling.textContent : "", copy: visible(c), copied: !!c && c.dataset.copied === "true",
    view: v ? { href: v.getAttribute("href"), target: v.getAttribute("target"), rel: v.getAttribute("rel") } : null,
    steps: [...d.querySelectorAll('[data-ui="live-steps"] > *')].map((p) => p.textContent).join(" | "),
    advisory: (d.querySelector('[data-ui="advisory"]') || {}).textContent || null,
    inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth
      && [...d.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= r.left - 0.5 && b.right <= r.right + 0.5); }), open: document.querySelectorAll("dialog[open]").length }; })()`;

/**
 * "How it looks in a message" in "Your page is live" (sheet AH, item 24), as a person sees it, or
 * null with no such dialog open: the parts of the dialog's body in order; whether the section is
 * there; its hairline, heading and sentence; the picture (its address, its words for a screen
 * reader, its referrer policy, whether it has loaded and at what size, and the shape of the room it
 * takes); the three lines under it, each on one line and cut with an ellipsis; whether each part is
 * drawn in its token (the theme's line, field, workspace, large radius and three text colours, as
 * the page resolves them now, light or dark); where the focus is; the dialog's height (as laid out,
 * whatever its opening's scale is at the moment) and scroll.
 */
export interface Sent {
  order: string[]; there: boolean; line: boolean; heading: string; text: string; src: string; alt: string; referrer: string; loaded: boolean; natural: string; ratio: number;
  lines: string[]; oneLine: boolean; tokens: boolean; focus: string; height: number; scroll: number;
}
export const SENT_NOW = `(() => { const d = document.querySelector('dialog[open] [data-ui="live-dialog"]'); if (!d) return null;
  const dialog = d.closest("dialog"), s = d.querySelector('[data-ui="live-sent"]'), a = document.activeElement;
  const base = { order: [...d.querySelector(".dlg-body").children].map((c) => c.dataset.ui || c.className.split(" ")[0]), focus: a === d.querySelector(".dlg-title") ? "heading" : (a.dataset.ui || a.tagName.toLowerCase()),
    height: dialog.offsetHeight, scroll: dialog.scrollTop };
  if (!s) return { ...base, there: false };
  const probe = (prop, v) => { const e = document.createElement("span"); e.style[prop] = v; s.append(e); const c = getComputedStyle(e)[prop]; e.remove(); return c; };
  const st = (e) => getComputedStyle(e), img = s.querySelector("img"), card = img.parentElement, r = img.getBoundingClientRect();
  const spans = ["live-title", "live-description", "live-site"].map((u) => s.querySelector('[data-ui="' + u + '"]'));
  return { ...base, there: true, line: st(s).borderTopWidth === "1px" && st(s).borderTopColor === probe("borderTopColor", "var(--ui-line)"),
    heading: s.querySelector("h3").textContent, text: s.querySelector("p").textContent, src: img.getAttribute("src"), alt: img.getAttribute("alt"), referrer: img.referrerPolicy,
    loaded: img.complete && img.naturalWidth > 0, natural: img.naturalWidth + "x" + img.naturalHeight, ratio: Math.round(r.width / r.height * 1000) / 1000,
    lines: spans.map((e) => e.textContent),
    oneLine: spans.every((e) => st(e).whiteSpace === "nowrap" && st(e).textOverflow === "ellipsis" && st(e).overflowX === "hidden" && e.getBoundingClientRect().height <= parseFloat(st(e).lineHeight) + 0.5),
    tokens: st(card).borderTopColor === probe("borderTopColor", "var(--ui-line)") && st(card).backgroundColor === probe("backgroundColor", "var(--ui-field)") && st(card).borderTopLeftRadius === probe("borderTopLeftRadius", "var(--ui-r-lg)")
      && st(img).backgroundColor === probe("backgroundColor", "var(--ui-workspace)") && st(spans[0]).color === probe("color", "var(--ui-text)") && st(spans[1]).color === probe("color", "var(--ui-text-2)")
      && st(spans[2]).color === probe("color", "var(--ui-text-3)") && st(s.querySelector("p")).color === probe("color", "var(--ui-text-3)") }; })()`;

/**
 * The picture in the open dialog as this browser has it, from its cache, where the picture's own
 * request put it: the SHA-256 of its bytes, and the status and headers it came with.
 */
const SENT_BYTES = `async () => { const img = document.querySelector('dialog[open] [data-ui="live-card"]'); if (!img) return null; const r = await fetch(img.getAttribute("src"), { cache: "force-cache" });
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { status: r.status, sha, type: r.headers.get("content-type"), sniff: r.headers.get("x-content-type-options"), cache: r.headers.get("cache-control") }; }`;

/** The open dialog on a screen shorter than it: whether its box is inside the window, whether its content is taller than it, how it overflows, and how far it is scrolled. */
const SHORT_NOW = `(() => { const d = document.querySelector("dialog[open]"), r = d.getBoundingClientRect();
  return { inside: r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5, scrolls: d.scrollHeight > d.clientHeight + 1, overflow: getComputedStyle(d).overflowY, top: d.scrollTop }; })()`;

/** Of the open dialog's controls named (by data-ui), whether each is whole inside the dialog's box as it is scrolled now, and on the screen. */
const WHOLE = `(uis) => { const d = document.querySelector("dialog[open]"), r = d.getBoundingClientRect();
  return uis.map((ui) => { const e = d.querySelector('[data-ui="' + ui + '"]'); if (!e) return false; const b = e.getBoundingClientRect();
    return b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 && b.top >= -0.5 && b.bottom <= innerHeight + 0.5; }); }`;

/** What the route for the picture answers a request from the page it is called in, with that page's session or none: the status, the type and the body's length. */
const CARD_ASKED = `async (path, credentials) => { const r = await fetch(path, { credentials, cache: "no-store" }); return { status: r.status, type: r.headers.get("content-type"), bytes: (await r.arrayBuffer()).byteLength }; }`;

/** The meta tag `property` of a page as stored, as it is written there (escaped). */
const tagOf = (html: string, property: string) => new RegExp(`<meta property="${property}" content="([^"]*)">`).exec(html)?.[1] ?? null;

/**
 * Google's advisory in "This page cannot be published yet", while it shows (sheet N): its words;
 * its size, line height and colour against the tokens it is drawn with (--ui-sm, --ui-sm-lh and
 * --ui-text-2, as the page resolves them now, light or dark); how far under the last row it is;
 * whether it is in the dialog's body, after the rows and above the foot, said once; and whether
 * it is whole inside the dialog, and the dialog inside the window, nothing cut off.
 */
interface Advisory { text: string; size: boolean; line: boolean; color: boolean; colorIs: string; gap: number; inBody: boolean; afterRows: boolean; aboveFoot: boolean; once: boolean; inside: boolean; cut: boolean }
const ADVISORY_NOW = `(() => { const d = document.querySelector("dialog[open]"), a = d && d.querySelector('[data-ui="advisory"]'); if (!a) return null;
  const body = d.querySelector(".dlg-body"), rows = d.querySelector("ul"), last = [...d.querySelectorAll('[data-ui="stop"]')].at(-1), foot = d.querySelector(".dlg-foot");
  const probe = document.createElement("span");
  probe.style.cssText = "font-size: var(--ui-sm); line-height: var(--ui-sm-lh); color: var(--ui-text-2)";
  body.append(probe);
  const want = getComputedStyle(probe), got = getComputedStyle(a);
  const look = { size: want.fontSize === got.fontSize, line: want.lineHeight === got.lineHeight, color: want.color === got.color, colorIs: got.color };
  probe.remove();
  const r = a.getBoundingClientRect(), dr = d.getBoundingClientRect(), lr = last.getBoundingClientRect(), fr = foot.getBoundingClientRect();
  return { text: a.textContent, ...look, gap: Math.round((r.top - lr.bottom) * 10) / 10, inBody: a.parentElement === body,
    afterRows: !!rows && !!(rows.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING), aboveFoot: r.bottom <= fr.top + 0.5, once: d.querySelectorAll('[data-ui="advisory"]').length === 1,
    inside: r.left >= dr.left && r.right <= dr.right && r.top >= dr.top && r.bottom <= dr.bottom && dr.left >= 0 && dr.right <= innerWidth && dr.top >= 0 && dr.bottom <= innerHeight,
    cut: a.scrollWidth > a.clientWidth || a.scrollHeight > a.clientHeight || d.scrollWidth > d.clientWidth || d.scrollHeight > d.clientHeight || document.documentElement.scrollWidth > innerWidth }; })()`;

/**
 * Holds the publish action this page sends next (its body names a revision) until `__letItGo()`,
 * so that what shows while it is on its way can be read. Next.js sends its server actions one at
 * a time, so nothing else is sent meanwhile.
 */
const HOLD_PUBLISH = `(() => { const send = window.fetch; let release = () => {}; const held = new Promise((r) => { release = r; }); window.__heldPublish = 0;
  window.__letItGo = () => release();
  window.fetch = function (resource, init) {
    const publish = !!init && typeof init.body === "string" && init.body.includes('"revision"') && new Headers(init.headers || {}).has("next-action");
    if (!publish) return send.apply(this, arguments);
    window.__heldPublish++;
    const args = arguments;
    window.fetch = send;
    return held.then(() => send.apply(this, args)); }; })()`;

/**
 * The badge on a published page, as a visitor sees it: where it leads, its words, its colour and the
 * palette's muted colour as the page resolves it now (light or dark), whether it is underlined,
 * whether it comes right under the list of links, and whether it is whole on the screen.
 */
interface Badge { href: string; text: string; color: string; muted: string; mutedVar: string; underline: string; afterList: boolean; inside: boolean }
const BADGE_NOW = `(() => { const a = document.querySelector(".foot a"); if (!a) return null; const foot = a.parentElement;
  a.scrollIntoView({ block: "center" });
  const probe = document.createElement("span"); probe.style.color = "var(--muted)"; foot.append(probe); const muted = getComputedStyle(probe).color; probe.remove();
  const s = getComputedStyle(a), r = a.getBoundingClientRect();
  return { href: a.getAttribute("href"), text: a.textContent, color: s.color, muted, mutedVar: getComputedStyle(document.documentElement).getPropertyValue("--muted").trim(), underline: s.textDecorationLine,
    afterList: !!foot.previousElementSibling && foot.previousElementSibling.matches("nav.links"),
    inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth }; })()`;

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** The tags a page names itself by to link previews, as Chrome reads them from its head: a published page's, and the landing page's (tools/landing-checks.ts). */
export const TAGS = `() => Object.fromEntries([...document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map((m) => [m.getAttribute("property") || m.getAttribute("name"), m.getAttribute("content")]))`;

/** The path of the image a page names in its og:image, or null when it names none. */
const imageOf = (html: Buffer) => { const image = tagOf(html.toString(), "og:image"); return image ? new URL(image).pathname : null; };

/**
 * What the checks of a person's publishing share (this file's and tools/takedown-checks.ts), for
 * the people of `h` and the edge of `here`: the Publish button and the dialog a publish ends in as a
 * person sees them, a press of Publish and the dialog closed again, a link's address typed or every
 * link given one, the page the Worker serves at an address once it shows what is awaited, and a page
 * of the public host opened in Chrome as a visitor opens it.
 */
export function publishingPeople(h: ReturnType<typeof accountPeople>, here: PublishingHere, chrome: Browser) {
  type Person = Awaited<ReturnType<typeof h.person>>;
  const button = (p: Person) => p.page.eval<Button | null>(BUTTON_NOW);
  const shown = (p: Person) => p.page.eval<Shown | null>(SHOWN_NOW);
  /** Presses Publish, and waits for the dialog the publish ends in. */
  const publishNow = async (p: Person) => {
    const from = Date.now();
    await p.keys.clickOn('[data-ui="publish"]');
    const s = await settled(() => shown(p), (d) => !!d && d.heading, 15_000);
    return { shown: s, ms: Date.now() - from };
  };
  const closeShown = async (p: Person) => {
    const close = await p.page.eval<string>(`document.querySelector('dialog[open] [data-ui="live-done"]') ? "live-done" : "stopped-close"`);
    await p.keys.clickOn(`dialog[open] [data-ui="${close}"]`);
    await settled(() => shown(p), (d) => !d, 5000);
  };
  const typeUrl = async (p: Person, slot: string, url: string) => {
    await p.keys.clickOn(`[data-link-row="${slot}"] .layer-main`);
    await p.keys.typeInto('#inspector [name="url"]', url);
    await h.pressBeside(p);
  };
  /** Gives every link an address of its own, through the studio's store, as typing them would: a page on a ready-made scene starts with none. */
  const fillLinks = (p: Person) => p.page.call(`() => { document.activeElement?.blur(); sceneStudio.store.change(({ page }) => { for (const [id, l] of Object.entries(page.links)) l.url = "https://example.com/" + id; }); }`);
  /** The page the Worker serves at `handle`, once `done` holds of it (asked for as long as a pointer is kept, and half a minute more). */
  const atAddress = (handle: string, done: (a: Answer) => boolean) => settled(() => here.ask(`/${handle}`), done, WATCHED);
  /**
   * A page of the public host opened in Chrome, in a browser of its own, at 375 px: every request to
   * that host answered by the Worker, as it answers curl, with the browser's user agent and the
   * request's body (a beacon's). `asBrowser`: this Chrome's user agent as it says it with a window, a
   * visitor's, where headless it names itself HeadlessChrome, which the Worker does not count; and a
   * link followed from the page arrives at a page of one word here (answerHere), nothing gone out.
   */
  async function visit(url: string, { asBrowser = false } = {}) {
    const context = await chrome.newContext();
    const page: Page = await chrome.newPage(context);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    if (asBrowser) await page.send("Emulation.setUserAgentOverride", { userAgent: (await page.call<string>(`() => navigator.userAgent`)).replace("HeadlessChrome/", "Chrome/") });
    await page.send("Network.enable");
    type Paused = { requestId: string; request: { url: string; method: string; headers: Record<string, string>; postData?: string } };
    const off = page.on("Fetch.requestPaused", (p: Paused) => {
      const u = new URL(p.request.url);
      if (u.host !== PUBLIC_HOST) return answerHere(page, p);
      const headers = Object.fromEntries(Object.entries(p.request.headers).filter(([k]) => /^(user-agent|content-type)$/i.test(k)).map(([k, v]) => [k.toLowerCase(), v]));
      // not waited for: the page may have gone by the time the Worker answers; a request left
      // unanswered shows as a page that does not load, which the check waiting for it sees
      void here.ask(u.pathname + u.search, { method: p.request.method, headers, body: p.request.postData }).then((a) => page.send("Fetch.fulfillRequest", {
        requestId: p.requestId, responseCode: a.status, body: a.body.toString("base64"),
        responseHeaders: Object.entries(a.headers).filter(([k]) => !/^(content-length|transfer-encoding|connection|keep-alive)$/.test(k)).map(([name, value]) => ({ name, value })),
      })).catch(() => {});
    });
    await page.send("Fetch.enable", { patterns: [{ urlPattern: asBrowser ? "https://*" : `https://${PUBLIC_HOST}/*`, requestStage: "Request" }] });
    await page.send("Page.navigate", { url });
    await settled(() => page.call<boolean>(`(href) => location.href === href && document.readyState === "complete" && !!document.documentElement.dataset.boil`, url).catch(() => false), (ready) => ready, 15_000);
    await page.call(`() => document.fonts.ready`);
    return { context, page, close: async () => { off(); await chrome.closeContext(context); } };
  }
  return { button, shown, publishNow, closeShown, typeUrl, fillLinks, atAddress, visit };
}

export async function pipelineChecks({ chrome, origin, stack, check, out, here }: PipelineRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql, person, toStudio, chooseDesk, typeTitle, pressBeside, actionsSent, savesSent, newAddress, stored, saveElsewhere, forgetAttempts, savedAs } = h;
  const revisionsOf = async (pageId: string) => (await h.revisionsOf(pageId)).length;
  type Person = Awaited<ReturnType<typeof person>>;
  const run = Date.now().toString(36);
  const { ask } = here;

  // ── the database, the edge, and another device ──────────────────────────────────────────
  const objectOf = async (key: string) => { const o = await here.edge.bindings.FILES.get(key); return o ? Buffer.from(await o.arrayBuffer()) : null; };
  // what is written to R2 or taken from it (not the picture the dialog reads, item 24)
  const r2Puts = () => here.stand.seen.filter((s) => s.service === "r2" && s.method !== "GET").length;
  const asked = () => here.stand.seen.length;
  /** Another device of the person's, by the pipeline's own functions on the stack's database, with its rate limit left out: the checks publish more often than a person does. */
  const elsewhere = (s: Stored): PublishingQueries => ({
    who: async () => ({ ok: true, account: { id: s.user, emailVerified: true } }),
    pageOf: (userId) => getPageByUser(db, userId), published: (page) => publishedPage(db, page),
    publish: (input, tell) => publishPage(db, input, tell), unpublish: (input, tell) => unpublishPage(db, input, tell), before: (input, tell) => publishVersionBefore(db, input, tell),
    follow: (input, tell) => followAddress(db, input, tell), followPlan: (input, tell) => followPlan(db, input, tell),
    plan: async (userId) => planOf(await subscriptionOf(db, userId), Date.now()),
    notePublished: async () => 0, firstPublished: () => {}, turn: async () => true, outside: here.outside, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
  });
  const publishElsewhere = async (email: string) => { const s = await stored(email); const a = await publishFor(elsewhere(s), { revision: s.revision }); if (!a.ok) throw new Error(`not published elsewhere: ${a.reason}`); return a; };

  // ── the studio ──────────────────────────────────────────────────────────────────────────
  const { button, shown, publishNow, closeShown, typeUrl, fillLinks, atAddress, visit } = publishingPeople(h, here, chrome);
  const bar = (p: Person) => p.page.eval<{ parts: string[]; exportShown: boolean; exportPrimary: boolean; primaries: number; over: number }>(BAR_NOW);
  const faceIs = (p: Person, face: string, ms = 10_000) => settled(() => button(p), (b) => b?.face === face, ms);
  /** Types `title` into the newsletter link, leaves the field, and waits until the account has it. */
  const change = async (p: Person, email: string, title: string) => { await typeTitle(p, title); await pressBeside(p); await savedAs(p, email, title); };
  const selected = (p: Person) => p.page.eval<{ sel: string | null; focus: string }>(`({ sel: sceneStudio.store.getSnapshot().sel, focus: document.activeElement?.getAttribute("name") || document.activeElement?.dataset?.ui || "" })`);
  const drawingOf = (slot: string) => DESK_SCENE.slots.find((s) => s.id === slot)!.objectId;
  /**
   * Opens the More menu and chooses `ui` once the item has stopped moving (stillCenter, checks.ts):
   * the menu is drawn out of sight and then put in its place, 12 to 65 ms after the press as
   * measured, and a press at where the item was before lands beside the menu and chooses nothing.
   * Three full runs stopped here with a dialog that did not open after a choice from this menu,
   * and three more in a row in item 11a, at Kim's Unpublish: there the item was read twice in a
   * row out of sight, before its menu was placed, and taken as still; it is taken only on the
   * screen now.
   */
  const chooseFromMore = async (p: Person, ui: string) => {
    await p.keys.clickOn('[data-ui="more"]');
    const item = `[role="menu"] [data-ui="${ui}"]`;
    await p.keys.stillCenter(item, 5000);
    await p.keys.clickOn(item);
  };

  try {
    // ── the typefaces' files, by the production tool ──────────────────────────────────────
    const [first, again] = here.fonts;
    const served = await Promise.all([...FONT_FILES].map(async (name) => ({ name, r: await ask(`/fonts/${name}`) })));
    check(`the typefaces' files go into R2 by the production tool (pnpm fonts:upload), ${FONT_FILES.size} of them; run again it writes none, R2 answering 412 for a key that has an object; the Worker serves each, byte for byte the repository's`,
      first!.written.length === FONT_FILES.size && first!.there.length === 0 && again!.written.length === 0 && again!.there.length === FONT_FILES.size
      && served.every(({ name, r }) => r.status === 200 && r.body.equals(readFileSync(join(FONTS_DIR, name)))), { first: [first!.written.length, first!.there.length], again: [again!.written.length, again!.there.length] });

    // ── Publish with no address yet ───────────────────────────────────────────────────────
    const pia = await h.counted(), piaAddress = newAddress("pipe-pia"), handle = `pp-${run}`;
    // every request of the picture in "Your page is live" (sheet AH), from the studio's first load on: by its address, its kind, its referrer policy and the referrer it carried
    await pia.page.send("Network.enable");
    const cardsAsked: { path: string; type: string; policy: string; referrer: string | null }[] = [];
    pia.page.on("Network.requestWillBeSent", (p: { type?: string; request: { url: string; referrerPolicy?: string; headers: Record<string, string> } }) => {
      const u = new URL(p.request.url);
      if (u.pathname.startsWith("/studio/card/")) cardsAsked.push({ path: u.pathname, type: p.type ?? "", policy: p.request.referrerPolicy ?? "", referrer: Object.entries(p.request.headers).find(([k]) => k.toLowerCase() === "referer")?.[1] ?? null });
    });
    // (with the section gone, `there` is false and only the order, the focus, the height and the scroll are read)
    const sent = (p: Person) => p.page.eval<Sent | null>(SENT_NOW);
    const sentBytes = (p: Person) => p.page.call<{ status: number; sha: string; type: string | null; sniff: string | null; cache: string | null } | null>(SENT_BYTES);
    const loaded = (p: Person) => settled(() => sent(p), (s) => !!s && s.there && s.loaded, 10_000);
    /** The picture's requests the dialog made (not a check's own fetch of it). */
    const images = () => cardsAsked.filter((c) => c.type === "Image");
    /**
     * What a browser said of the picture's route answering nothing, which a check provoked: taken out
     * of what it logged since `from`, so that the last check holds what nothing provoked. The line as
     * the page's log keeps it (tools/cdp.ts: Log.entryAdded's level and text) carries no address, so
     * anything else that answered 404 in that window is taken out with it.
     */
    const provoked = (p: Person, from: number) => { for (let i = p.page.logs.length - 1; i >= from; i--) if (/status of 404/.test(p.page.logs[i]!)) p.page.logs.splice(i, 1); };
    await toStudio(pia);
    await chooseDesk(pia);
    await h.signIn(pia, piaAddress); // the picker put off before: it does not open by itself
    await fillLinks(pia);
    await settled(async () => (await h.pageOf(piaAddress))?.revision ?? 0, (r) => r > 1, 10_000);
    await h.indicatorAt(pia, "saved");
    const before = { button: await button(pia), bar: await bar(pia) };
    await pia.page.eval(CLIPBOARD_HERE);
    await pia.keys.clickOn('[data-ui="publish"]');
    const picker = await settled(() => pia.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
    await pia.keys.typeInto(FIELD, handle);
    await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    // the picture's request held on its way, so that the dialog is read before it comes, and then after
    const askedBeforeDialog = cardsAsked.length, held: string[] = [];
    const offHold = pia.page.on("Fetch.requestPaused", (p: { requestId: string }) => { held.push(p.requestId); });
    await pia.page.send("Fetch.enable", { patterns: [{ urlPattern: `${origin}/studio/card/*`, requestStage: "Request" }] });
    await pia.keys.clickOn('[data-ui="address-take"]');
    const live = await settled(() => shown(pia), (d) => !!d && d.heading, 15_000);
    const s1 = await stored(piaAddress);
    check("Publish with no address yet opens the address picker first, and once the page has one the publish goes on: \"Your page is live\", its heading taking the focus, the page's public address, Copy, the two steps for a bio, Done and View page",
      before.button?.face === "publish" && before.button.primary && before.bar.exportShown && !before.bar.exportPrimary && before.bar.primaries === 1 && picker
      && !!live && live.kind === "live-dialog" && live.title === LIVE.title && live.text === LIVE.text && live.address === handle && live.prefix === ADDRESS_PREFIX && live.copy === LIVE.copy
      && live.steps === [LIVE.bio, ...LIVE.steps.map((s) => `${s.where} ${s.how}`)].join(" | ") && live.view?.href === publicUrl(handle) && live.view.target === "_blank" && live.view.rel === "noopener noreferrer"
      && live.open === 1 && s1.status === "published" && s1.handle === handle, { before, live, stored: { status: s1.status, handle: s1.handle } });

    // ── "How it looks in a message" (sheet AH, item 24) ───────────────────────────────────
    await settled(() => Promise.resolve(held.length), (n) => n > 0, 10_000);
    const waiting = await sent(pia);
    for (const id of held) await pia.page.send("Fetch.continueRequest", { requestId: id });
    offHold();
    await pia.page.send("Fetch.disable");
    const arrived = await loaded(pia);
    const bytes1 = await sentBytes(pia), card1 = await objectOf(cardKey(s1.id, s1.live!)), page1 = (await objectOf(pageKey(s1.id, s1.live!)))!.toString();
    // what is published, as the tab was told it: the revision's own document, which the picture was drawn from
    const [doc1] = await sql<{ document: Stored["draft"] }[]>`select document from page_revisions where id = ${s1.live}`;
    check("\"Your page is live\" gains \"How it looks in a message\", between the address and \"Put it in your bio\", under a hairline, with the sheet's words: the picture, its room kept while it is on its way, at 1200 by 630; under it the page's name and description as its tags give them, and the site; the sentence under the card",
      !!waiting?.there && !!arrived?.there && JSON.stringify(arrived.order) === JSON.stringify(["dlg-title", "dlg-text", "field", "live-sent", "live-steps"]) && arrived.line
      && arrived.heading === LIVE.sent && arrived.text === LIVE.sentText && !waiting.loaded && [waiting.ratio, arrived.ratio].every((r) => Math.abs(r - 1200 / 630) < 0.005) && arrived.natural === "1200x630"
      && arrived.src === liveCardPath(s1.live!) && JSON.stringify(arrived.lines.slice(0, 2).map(esc)) === JSON.stringify([tagOf(page1, "og:title"), tagOf(page1, "og:description")])
      && arrived.lines[2] === PUBLIC_HOST && arrived.oneLine && arrived.tokens, { waiting, arrived, tags: [tagOf(page1, "og:title"), tagOf(page1, "og:description")] });
    check("the picture is the file the publish drew and R2 keeps for the live revision, byte for byte, as this app's route answers it to its owner: a PNG never sniffed, kept by this browser alone; asked once, when the dialog opened and not when the studio loaded, as an image, with no referrer",
      !!bytes1 && !!card1 && bytes1.status === 200 && bytes1.sha === sha256(card1) && bytes1.type === "image/png" && bytes1.sniff === "nosniff" && bytes1.cache === "private, max-age=3600"
      && askedBeforeDialog === 0 && images().length === 1 && images()[0]!.path === liveCardPath(s1.live!) && images()[0]!.policy === "no-referrer" && !images()[0]!.referrer && arrived?.referrer === "no-referrer",
      { bytes1, card: card1 && sha256(card1), askedBeforeDialog, cardsAsked });
    check("what a screen reader is given for the picture is what the page gives link previews for it, its og:image:alt; the three lines are read after it",
      !!arrived && esc(arrived.alt) === tagOf(page1, "og:image:alt") && arrived.alt === cardAlt(DESK_SCENE, doc1!.document), { alt: arrived?.alt });
    check("the picture's arrival moves nothing: the dialog's height, its scroll and the focus on its heading are as they were with the picture on its way",
      !!waiting && !!arrived && waiting.height === arrived.height && waiting.scroll === arrived.scroll && waiting.focus === "heading" && arrived.focus === "heading",
      { before: [waiting?.height, waiting?.scroll, waiting?.focus], after: [arrived?.height, arrived?.scroll, arrived?.focus] });
    writeFileSync(join(out, "web-pipeline-live.png"), await pia.page.screenshot());
    // the keyboard: the picture is no stop, and the order is as before it
    const stops: string[] = [];
    for (let i = 0; i < 4; i++) { await pia.keys.keyWith("Tab", "Tab", 0, 9); stops.push(await pia.page.eval<string>(`document.activeElement.dataset.ui || document.activeElement.tagName.toLowerCase()`)); }
    check("by the keyboard, from the heading, the picture adds no stop: the address, Copy, Done and View page, in that order, as before", JSON.stringify(stops) === JSON.stringify(["live-address", "live-copy", "live-done", "live-view"]), stops);

    // Copy says "Copied" in its place for a moment, with the address in the clipboard, and is Copy again
    const copyBox = await pia.page.eval<string>(`JSON.stringify(document.querySelector('[data-ui="live-copy"]').getBoundingClientRect())`);
    await pia.keys.clickOn('dialog[open] [data-ui="live-copy"]');
    const copied = await settled(() => shown(pia), (d) => !!d?.copied, 5000);
    const clip = await pia.page.eval<string>(`window.__copied || ""`);
    const copyBoxAfter = await pia.page.eval<string>(`JSON.stringify(document.querySelector('[data-ui="live-copy"]').getBoundingClientRect())`);
    const back = await settled(() => shown(pia), (d) => d?.copy === LIVE.copy, 5000);
    await pia.keys.clickOn('dialog[open] [data-ui="live-done"]');
    await settled(() => shown(pia), (d) => !d, 5000);
    const afterDone = { button: await button(pia), focus: await h.focused(pia) };
    check("Copy puts the page's address, as a browser opens it, in the clipboard and says \"Copied\" in its place, its width kept, then Copy again; Done closes the dialog, the focus back on the button, now \"Published\"",
      copied?.copy === LIVE.copied && clip === publicUrl(handle) && copyBox === copyBoxAfter && back?.copy === LIVE.copy && afterDone.button?.face === "published" && !afterDone.button.primary && afterDone.button.words === BUTTON.published && afterDone.focus === "publish",
      { copied: copied?.copy, clip, back: back?.copy, afterDone });
    // opened again from "Published": the same picture and lines, the browser's own copy of the picture
    await pia.keys.clickOn('[data-ui="publish"]');
    await settled(() => shown(pia), (d) => !!d && d.heading, 5000);
    const fromPublished = await loaded(pia), bytesAgain = await sentBytes(pia);
    await closeShown(pia);
    check("opened from \"Published\", \"How it looks in a message\" is the same: the live revision's picture, byte for byte the file R2 keeps, and the same three lines",
      !!fromPublished?.there && fromPublished.src === liveCardPath(s1.live!) && !!card1 && bytesAgain?.sha === sha256(card1) && JSON.stringify(fromPublished.lines) === JSON.stringify(arrived?.lines), { fromPublished, bytesAgain });

    // ── the page at its address ───────────────────────────────────────────────────────────
    const key = pageKey(s1.id, s1.live!);
    const object = await objectOf(key), meta = await here.edge.bindings.FILES.head(key);
    const rendered = renderPage(DESK_SCENE, asPublished(s1.draft, handle), { fonts: "/fonts/", card: `https://${PUBLIC_HOST}${cardPath(handle, s1.live!)}`, ids: { page: s1.id, revision: s1.live! } }).html;
    const at1 = await ask(`/${handle}`);
    const headers = Object.fromEntries(Object.entries(pageHeaders(RUNTIME_SHA256)).map(([k, v]) => [k.toLowerCase(), v]));
    check("the page at its address is, byte for byte, what the function rendered of the draft as the account publishes it (with the badge) with the typefaces at /fonts/ and its link preview image named, the object R2 has under its revision with its script's hash as metadata and the immutable cache header, and the hash the database wrote; with the Worker's headers",
      !!object && object.equals(Buffer.from(rendered)) && at1.status === 200 && at1.body.equals(object) && s1.sha === sha256(object) && meta?.customMetadata?.[SCRIPT_SHA256] === RUNTIME_SHA256
      && meta?.httpMetadata?.cacheControl === "public, max-age=31536000, immutable" && Object.entries(headers).every(([k, v]) => at1.headers[k] === v) && at1.headers["cache-control"] === "public, max-age=60, stale-while-revalidate=600" && !("set-cookie" in at1.headers),
      { status: at1.status, bytes: at1.body.length, same: !!object && at1.body.equals(object), sha: s1.sha === (object && sha256(object)), meta, csp: at1.headers["content-security-policy"] });
    const opened = await visit(publicUrl(handle));
    const inChrome = await opened.page.call<{ boil: string; title: string }>(`() => ({ boil: document.documentElement.dataset.boil || "", title: document.title })`);
    const faces = await facesOf(opened.page.send, "h1");
    const elsewhereAsked = opened.page.requests.filter((u) => new URL(u).protocol !== "data:" && originOf(u) !== `https://${PUBLIC_HOST}`);
    const fontsAsked = opened.page.requests.filter((u) => new URL(u).pathname.startsWith("/fonts/"));
    const errors = opened.page.logs.filter((l) => /^(error|exception)/i.test(l));
    writeFileSync(join(out, "web-pipeline-at-address.png"), await opened.page.screenshot());
    check("opened in Chrome at its address, the page runs its script under the Worker's policy, its name in its typeface from /fonts/ of its own host, nothing asked of another origin, no error",
      !!inChrome.boil && faces.some((n) => isFace(n, "Shantell Sans")) && fontsAsked.length > 0 && elsewhereAsked.length === 0 && errors.length === 0, { inChrome, faces, fontsAsked, elsewhereAsked, errors });

    // ── the link preview image, at the address the page's tags give (docs/adr/0015-link-preview-image.md) ─
    const tags = await opened.page.call<Record<string, string>>(TAGS);
    const image1 = cardPath(handle, s1.live!), at1Image = await ask(image1), stored1 = await objectOf(cardKey(s1.id, s1.live!));
    const drawn1 = Buffer.from(await drawCard(DESK_SCENE, asPublished(s1.draft, handle), FONTS_DIR));
    check("the page at its address names its link preview image and itself to link previews: og:image at the page's own address by its revision, its type, size and words, og:url, og:type and X's large card; the image at that address is the PNG the function drew of the page, 1200 x 630, the object R2 has beside the page, with image/png, nosniff and the immutable cache header",
      tags["og:image"] === `https://${PUBLIC_HOST}${image1}` && tags["og:url"] === publicUrl(handle) && tags["og:type"] === "website" && tags["og:image:type"] === "image/png"
      && tags["og:image:width"] === "1200" && tags["og:image:height"] === "630" && (tags["og:image:alt"] ?? "").startsWith(`${s1.draft.profile.displayName}, ${ADDRESS_PREFIX}${handle}.`) && tags["twitter:card"] === "summary_large_image"
      && at1Image.status === 200 && Object.entries(CARD_HEADERS).every(([k, v]) => at1Image.headers[k.toLowerCase()] === v) && pngSize(at1Image.body) === "1200x630" && !!stored1 && at1Image.body.equals(stored1) && at1Image.body.equals(drawn1)
      && !("set-cookie" in at1Image.headers), { tags, status: at1Image.status, headers: at1Image.headers, size: pngSize(at1Image.body), bytes: at1Image.body.length, same: !!stored1 && at1Image.body.equals(stored1), drawn: at1Image.body.equals(drawn1) });

    // ── the badge, on the page at its address (docs/adr/0014-publish-pipeline.md, Decision 12) ─
    // The studio sent the draft with the badge off, as it sends every page; the page at its address
    // has it, at 375 px (visit's), light and dark: a quiet line under the list of links, in the
    // palette's muted colour, underlined, leading to the landing page with the page's own address.
    const palette = resolvePalette(DESK_SCENE, s1.draft);
    const badgeLooks: Record<string, Badge | null> = {};
    for (const scheme of ["light", "dark"] as const) {
      await opened.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      badgeLooks[scheme] = await settled(() => opened.page.eval<Badge | null>(BADGE_NOW), (b) => b?.mutedVar.toLowerCase() === palette[scheme].muted.toLowerCase(), 5000);
      writeFileSync(join(out, `web-badge-375-${scheme}.png`), await opened.page.screenshot());
    }
    check("the page at its address carries the badge, though the studio sent the draft with it off: \"Made with Scena\" under the list of links, leading to the landing page on the public host with the page's own address; at 375 px, in the palette's muted colour light and dark, underlined, whole on the screen",
      s1.draft.badge === false && Object.entries(badgeLooks).every(([scheme, b]) => !!b && b.href === `https://${ADDRESS_PREFIX}?from=${handle}` && b.text === "Made with Scena" && b.color === b.muted
        && b.mutedVar.toLowerCase() === palette[scheme as "light" | "dark"].muted.toLowerCase() && b.underline.includes("underline") && b.afterList && b.inside)
      && badgeLooks.light!.color !== badgeLooks.dark!.color, badgeLooks);
    // Followed: the Worker sends the public host's "/" on to the app's home page with the same
    // ?from=, and that browser's arrival is recorded, once (app/Arrival.tsx).
    const arrivalsSent: string[] = [];
    const offSent = opened.page.on("Network.requestWillBeSent", (p: { request: { method: string; postData?: string } }) => { if (p.request.method === "POST" && p.request.postData?.includes('"arrived"')) arrivalsSent.push(p.request.postData); });
    await opened.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    await input(opened.page).clickOn(".foot a");
    const landed = await settled(() => opened.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === `${origin}/?from=${handle}`, 15_000);
    type Noted = { id: string | null; noted: string[] };
    const notedHere = () => opened.page.call<Noted>(`(key) => { try { const k = JSON.parse(localStorage.getItem(key) || "null"); return { id: k?.id ?? null, noted: k?.noted ?? [] }; } catch { return { id: null, noted: [] }; } }`, VISITOR_KEY)
      .catch((): Noted => ({ id: null, noted: [] })); // the page may be between two documents
    const arrival = await settled(notedHere, (n) => n.noted.includes("arrived"), 10_000);
    const stepsHere = async () => (arrival.id ? [...await sql<{ step: string }[]>`select step::text as step from activation_steps where visitor = ${arrival.id}`].map((r) => r.step) : []);
    const firstSteps = await stepsHere();
    // the home page by the badge again, in the same browser: nothing more is sent
    await opened.page.goto(`${origin}/?from=${handle}`);
    await settled(() => opened.page.call<string>(`() => document.readyState`), (s) => s === "complete", 10_000);
    await sleep(800); // not a wait for something to happen: time for a step that should not be sent again
    const arrivedAgain = { sent: arrivalsSent.length, steps: await stepsHere(), errors: opened.page.logs.filter((l) => /^(error|exception)/i.test(l)) };
    offSent();
    await opened.close();
    check("the badge followed: the public host's \"/\" leads to the app's home page with the same ?from=, and the browser's arrival is recorded once, by the id the browser keeps, naming no one; opened that way again, nothing more is sent",
      landed === `${origin}/?from=${handle}` && !!arrival.id && JSON.stringify(firstSteps) === JSON.stringify(["arrived"]) && arrivedAgain.sent === 1 && JSON.stringify(arrivedAgain.steps) === JSON.stringify(["arrived"]) && arrivedAgain.errors.length === 0,
      { landed, arrival, firstSteps, arrivedAgain });
    // the home page opened with no ?from=, or one that is no address: no id is made for the browser, and nothing is sent
    const plain = await chrome.newContext(), plainPage = await chrome.newPage(plain);
    const plainSent: string[] = [];
    await plainPage.send("Network.enable");
    plainPage.on("Network.requestWillBeSent", (p: { request: { method: string } }) => { if (p.request.method === "POST") plainSent.push(p.request.method); });
    const notArrivals: { path: string; id: string | null }[] = [];
    for (const path of ["/", "/?from=Not%20an%20address", "/?from=pia&from=kim"]) {
      await plainPage.goto(`${origin}${path}`);
      await sleep(800); // not a wait for something to happen: time for a step that should not be sent
      notArrivals.push({ path, id: await plainPage.call<string | null>(`(key) => localStorage.getItem(key)`, VISITOR_KEY) });
    }
    await chrome.closeContext(plain);
    check("the home page opened with no ?from=, with one that is no address, or with two: no id made for the browser, nothing sent", notArrivals.every((n) => n.id === null) && plainSent.length === 0, { notArrivals, sent: plainSent.length });

    // The studio after the publish: no strip, Published; and its Preview, which is the demo render
    // of the page (its links show where they would go, and its foot line says so), as before.
    await pia.keys.clickOn('[data-ui="view-preview"]');
    const previewFoot = await settled(() => pia.page.frameEval<string | null>(`(document.querySelector(".foot") || {}).innerHTML || null`).catch(() => null), (f) => !!f, 10_000);
    await pia.keys.clickOn('[data-ui="view-edit"]');
    await settled(() => pia.page.eval<boolean>(`!!document.querySelector("#stage")`), (there) => there, 5000);
    const afterPublish = { notice: await h.notice(pia), button: (await button(pia))?.face };
    check("after the publish the studio shows no strip and the button says Published, the work open (badge off) and the page live (badge on) being the same work; the Preview is the demo render of the page, its foot line the demo's and not the badge, as in the single-file build",
      !afterPublish.notice && afterPublish.button === "published" && previewFoot === "Demo page. The links are placeholders.", { ...afterPublish, previewFoot });

    // ── the three faces in one place, at each width ───────────────────────────────────────
    const piaPage = s1.id, piaUser = s1.user, original = s1.draft.links.newsletter!.title;
    const facesAt: Record<string, { publish: string[]; published: string[]; publishing?: string[]; button: Button[]; primaries: number; over: number }> = {};
    for (const width of [900, 1024, 1180, 1280, 1366, 1440]) {
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await faceIs(pia, "published");
      const published = await settled(() => bar(pia), (now, b) => JSON.stringify(now) === JSON.stringify(b), 3000);
      const b1 = (await button(pia))!;
      await pia.page.call(`(title) => { document.activeElement?.blur(); sceneStudio.store.change(({ page }) => { page.links.newsletter.title = title; }); }`, `Differs at ${width}`);
      await faceIs(pia, "publish");
      const publish = await settled(() => bar(pia), (now, b) => JSON.stringify(now) === JSON.stringify(b), 3000);
      const b2 = (await button(pia))!;
      let publishing: string[] | undefined, b3: Button | undefined;
      if (width === 900 || width === 1440) {
        // the middle face: the publish held on its way, read, then let go
        await savedAs(pia, piaAddress, `Differs at ${width}`);
        await forgetAttempts(piaAddress);
        await pia.page.eval(HOLD_PUBLISH);
        await pia.keys.clickOn('[data-ui="publish"]');
        await settled(() => pia.page.eval<number>(`window.__heldPublish`), (n) => n > 0, 10_000);
        await faceIs(pia, "publishing");
        publishing = (await bar(pia)).parts;
        b3 = (await button(pia))!;
        await pia.page.eval(`window.__letItGo()`);
        await settled(() => shown(pia), (d) => !!d, 15_000);
        await closeShown(pia);
      } else {
        await pia.page.call(`(title) => { sceneStudio.store.change(({ page }) => { page.links.newsletter.title = title; }); }`, (await stored(piaAddress)).draft.links.newsletter!.title);
      }
      facesAt[width] = { publish: publish.parts, published: published.parts, publishing, button: [b1, b2, ...(b3 ? [b3] : [])], primaries: publish.primaries, over: Math.max(publish.over, published.over) };
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    check("the button's three faces are one slot of one width: at 900, 1024, 1180, 1280, 1366 and 1440 px nothing in the top bar moves as it goes from Publish to Published and back, nor (at 900 and 1440) to Publishing…, dimmed; Publish is the one primary, its words and icon shown; nothing runs off",
      Object.values(facesAt).every((f) => JSON.stringify(f.publish) === JSON.stringify(f.published) && (!f.publishing || JSON.stringify(f.publishing) === JSON.stringify(f.publish))
        && f.button.every((b) => b.box === f.button[0]!.box && b.icon) && f.button[1]!.primary && f.button[1]!.words === BUTTON.publish && f.button[0]!.words === BUTTON.published
        && (!f.button[2] || (f.button[2].dimmed && f.button[2].words === BUTTON.publishing && f.button[2].primary)) && f.primaries === 1 && f.over <= 0),
      Object.fromEntries(Object.entries(facesAt).map(([w, f]) => [w, `${f.button.map((b) => `${b.face} ${b.box}`).join(" / ")}${JSON.stringify(f.publish) === JSON.stringify(f.published) ? "" : " (moved)"}`])));

    // ── a change and a republish, seen at the address ─────────────────────────────────────
    await forgetAttempts(piaAddress);
    await change(pia, piaAddress, "Republished within the minute");
    const lastRead = Date.now();
    const old = await ask(`/${handle}`);
    const republished = await publishNow(pia);
    const s2 = await stored(piaAddress);
    console.log(`NOTE  a publish from the press of the button to "Your page is live": ${republished.ms} ms (local stand-ins for Google and Cloudflare)`);
    const newObject = (await objectOf(pageKey(piaPage, s2.live!)))!;
    // watched while the checks below go on, which publish again: the first answer that is not the old page; a failure is kept for the check that reads it
    const watch = atAddress(handle, (a) => a.status === 200 && !a.body.equals(old.body)).then((a) => ({ at: Date.now(), ok: a.status === 200 && !a.body.equals(old.body) }), () => ({ at: Date.now(), ok: false }));
    // the dialog's picture is the new revision's, at another address, and its bytes the new file
    const sent2 = await loaded(pia), bytes2 = await sentBytes(pia);
    await closeShown(pia);
    // the new revision's page names its own image, at another address; the one before still answers while the page is published
    const image2 = imageOf(newObject), at2Image = image2 ? await ask(image2) : null, stored2 = await objectOf(cardKey(piaPage, s2.live!)), again1 = await ask(image1);
    check("after a change and a second publish, the dialog's picture is at another address, the new revision's, and its bytes are the new file R2 keeps",
      !!sent2?.there && sent2.src === liveCardPath(s2.live!) && sent2.src !== liveCardPath(s1.live!) && !!stored2 && bytes2?.sha === sha256(stored2), { src: sent2?.src, bytes2 });
    check("a republish names another link preview image, at another address, the new revision's own; the image before it still answers at its address while the page is published",
      image2 === cardPath(handle, s2.live!) && image2 !== image1 && at2Image?.status === 200 && !!stored2 && at2Image.body.equals(stored2)
      && again1.status === 200 && again1.body.equals(at1Image.body), { image1, image2, status: at2Image?.status, again: again1.status });

    // ── a link on Google's unsafe list ────────────────────────────────────────────────────
    const unsafe = "https://cheap-prints.example/win";
    here.stand.unsafe.set(unsafe, "SOCIAL_ENGINEERING");
    // a title a person typed, with markup in it: the row says it as text
    const marked = `Prints <img src=x onerror="window.__xss=1">`;
    await pia.page.call(`(title) => { sceneStudio.store.change(({ page }) => { page.links.shop.title = title; }); }`, marked);
    await typeUrl(pia, "shop", unsafe);
    await savedAs(pia, piaAddress, "Republished within the minute");
    await settled(async () => (await stored(piaAddress)).draft.links.shop?.url, (u) => u === unsafe, 10_000);
    const liveBefore = (await stored(piaAddress)).live, putsBefore = r2Puts(), riskBefore = here.stand.seen.filter((s) => s.service === "web-risk").length;
    const refused = (await publishNow(pia)).shown;
    const markup = await pia.page.eval<{ img: boolean; ran: boolean }>(`({ img: !!document.querySelector("dialog[open] img"), ran: window.__xss === 1 })`);
    const riskAsked = here.stand.seen.filter((s) => s.service === "web-risk").slice(riskBefore);
    // Google's advisory, under the row: at 1440 and at 375 px, light and dark
    const looks: Record<string, Advisory | null> = {};
    for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [375, "light"], [375, "dark"]] as const) {
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
      await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: scheme }] });
      looks[`${width} ${scheme}`] = await settled(() => pia.page.eval<Advisory | null>(ADVISORY_NOW), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 3000);
      writeFileSync(join(out, `web-pipeline-unsafe-${width}-${scheme}.png`), await pia.page.screenshot());
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
    await settled(() => pia.page.eval<Advisory | null>(ADVISORY_NOW), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 3000);
    // what a screen reader is given: the sentence as text of the open dialog, not left out of the tree
    const dialogNode = (await pia.page.send("Runtime.evaluate", { expression: `document.querySelector('dialog[open] [data-ui="advisory"]')` })) as { result: { objectId?: string } };
    const tree = dialogNode.result.objectId
      ? (await pia.page.send("Accessibility.getPartialAXTree", { objectId: dialogNode.result.objectId, fetchRelatives: true })) as { nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[] }
      : { nodes: [] };
    const heard = { text: tree.nodes.some((n) => !n.ignored && n.role?.value === "StaticText" && n.name?.value === STOPPED.advisory), inDialog: tree.nodes.some((n) => !n.ignored && n.role?.value === "dialog") };
    await pia.keys.clickOn('dialog[open] [data-ui="stop"][data-slot="shop"]');
    const onShop = await settled(() => selected(pia), (s) => s.sel === drawingOf("shop") && s.focus === "link-title", 5000);
    // one request for each address, the address alone in its query beside the lists, the key in its header and in no address
    const askedAbout = riskAsked.map((s) => new URLSearchParams(s.query).getAll("uri")).flat().sort();
    check("a link on Google's unsafe list: \"This page cannot be published yet\", one row naming the link (its title as typed, markup said as text) and the address it opens; nothing uploaded or published; Google was asked about the page's web addresses alone; pressing the row closes the dialog and brings the link up, the focus in its title",
      refused?.reason === "stopped" && refused.title === STOPPED.title && refused.text === "One link leads somewhere Google lists as unsafe. Nothing was published."
      && JSON.stringify(refused.rows) === JSON.stringify([{ kind: "unsafe", slot: "shop", text: `${marked} opens cheap-prints.example/win, which Google lists as unsafe. Change or remove it.`, button: true }])
      && !markup.img && !markup.ran
      && r2Puts() === putsBefore && (await stored(piaAddress)).live === liveBefore && riskAsked.every((s) => s.method === "GET" && s.body === "" && new URLSearchParams(s.query).getAll("uri").length === 1 && !new URLSearchParams(s.query).has("key") && s.headers["x-goog-api-key"] === here.env.SCENA_WEB_RISK_KEY)
      && JSON.stringify(askedAbout) === JSON.stringify([unsafe, ...Object.keys(s1.draft.links).filter((id) => id !== "shop").map((id) => `https://example.com/${id}`)].sort())
      && !(await shown(pia)) && onShop.sel === drawingOf("shop"), { rows: refused?.rows, text: refused?.text, markup, asked: askedAbout, onShop });
    const [lightWide, darkWide] = [looks["1440 light"], looks["1440 dark"]];
    check("the same dialog says Google's advisory once, under the row, 10 px below it in the dialog's body and above its foot: in the small text and the second text colour (the tokens, light and dark), whole inside the dialog at 1440 and 375 px, nothing cut off; and a screen reader is given it as the dialog's text",
      refused?.advisory === STOPPED.advisory && Object.values(looks).every((l) => !!l && l.text === STOPPED.advisory && l.size && l.line && l.color && l.gap === 10 && l.inBody && l.afterRows && l.aboveFoot && l.once && l.inside && !l.cut)
      && !!lightWide && !!darkWide && lightWide.colorIs !== darkWide.colorIs && heard.text && heard.inDialog,
      { looks, heard });

    // ── a link with no address ────────────────────────────────────────────────────────────
    await typeUrl(pia, "shop", "");
    await settled(async () => (await stored(piaAddress)).draft.links.shop?.url, (u) => u === "", 10_000);
    const askedBefore = asked();
    const noAddress = (await publishNow(pia)).shown;
    await pia.keys.clickOn('dialog[open] [data-ui="stop"][data-slot="shop"]');
    const onShopAgain = await settled(() => selected(pia), (s) => s.sel === drawingOf("shop") && s.focus === "link-title", 5000);
    check("a link with no address to open: a row that says so, by the link's name, and no word of Google's advisory; nothing was asked of Google or Cloudflare, nor counted against the limit; the row brings the link up",
      noAddress?.reason === "stopped" && noAddress.text === "One link needs something first. Nothing was published." && JSON.stringify(noAddress.rows) === JSON.stringify([{ kind: "no-address", slot: "shop", text: `${marked} has no address to open.`, button: true }]) && noAddress.advisory === null
      && asked() === askedBefore && onShopAgain.sel === drawingOf("shop"), { rows: noAddress?.rows, advisory: noAddress?.advisory, onShopAgain });
    await typeUrl(pia, "shop", "https://example.com/shop");
    await settled(async () => (await stored(piaAddress)).draft.links.shop?.url, (u) => u === "https://example.com/shop", 10_000);

    // ── a link with no title, in a draft an older studio stored ───────────────────────────
    // The studio keeps a link's title when the field is emptied, and the server refuses a draft
    // with an empty one; a draft stored before either rule is what the check's own rule is for.
    // The work open differs from what is live, so that the button says Publish.
    await change(pia, piaAddress, "With a title missing");
    await sql`update pages set draft = jsonb_set(draft, '{links,portfolio,title}', '""') where id = ${piaPage}`;
    const noTitle = (await publishNow(pia)).shown;
    await pia.keys.clickOn('dialog[open] [data-ui="stop"][data-slot="portfolio"]');
    const onPortfolio = await settled(() => selected(pia), (s) => s.sel === drawingOf("portfolio") && s.focus === "link-title", 5000);
    await sql`update pages set draft = jsonb_set(draft, '{links,portfolio,title}', ${JSON.stringify(s1.draft.links.portfolio!.title)}::jsonb) where id = ${piaPage}`;
    check("a link with no title (a draft an older studio stored): a row naming it by its drawing's label; the row brings it up",
      noTitle?.reason === "stopped" && JSON.stringify(noTitle.rows) === JSON.stringify([{ kind: "no-title", slot: "portfolio", text: "Sketchbook has no title.", button: true }]) && onPortfolio.sel === drawingOf("portfolio"),
      { rows: noTitle?.rows, onPortfolio });

    // ── too many publishes in a short time ────────────────────────────────────────────────
    await change(pia, piaAddress, "Too many");
    await forgetAttempts(piaAddress);
    for (let i = 0; i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, piaUser);
    const askedBeforeLimit = asked();
    const limited = (await publishNow(pia)).shown;
    check(`too many publishes in a short time (${PUBLISH_LIMIT.publishes} in ${PUBLISH_LIMIT.minutes} minutes): a sentence in the same dialog, with no rows; nothing asked of Google or Cloudflare`,
      limited?.reason === "limited" && limited.title === STOPPED.title && limited.text === said("publish", { ok: false, reason: "limited" }, handle, Date.now()) && limited.rows.length === 0 && limited.advisory === null && asked() === askedBeforeLimit,
      { limited });
    await closeShown(pia);
    await forgetAttempts(piaAddress);

    // ── Publish pressed twice ─────────────────────────────────────────────────────────────
    const sentBefore = (await actionsSent(pia)).length, revs = await revisionsOf(piaPage);
    const at2 = await pia.keys.center('[data-ui="publish"]');
    await pia.page.click(at2![0], at2![1]);
    await pia.page.click(at2![0], at2![1]);
    await settled(() => shown(pia), (d) => !!d, 15_000);
    const publishes = (await actionsSent(pia)).slice(sentBefore).filter((a) => a.body?.includes('"revision"'));
    check("Publish pressed twice: the second press finds it Publishing…, and one publish goes", publishes.length === 1 && (await revisionsOf(piaPage)) === revs + 1, { sent: publishes.length });
    await closeShown(pia);

    // ── the connection cut ────────────────────────────────────────────────────────────────
    // on the way there: nothing reaches the server
    await change(pia, piaAddress, "Cut on the way there");
    await pia.page.send("Network.enable");
    await pia.page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const cut = (await publishNow(pia)).shown;
    await pia.page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const cutRevs = await revisionsOf(piaPage);
    await closeShown(pia);
    check("the connection cut on the way there: a sentence that it may not have gone through, no rows; nothing was published, and the button still says Publish",
      cut?.reason === "offline" && cut.text === said("publish", { ok: false, reason: "offline" }, handle, Date.now()) && cut.rows.length === 0 && cutRevs === revs + 1 && (await button(pia))?.face === "publish", { cut });
    // on the way back: the server publishes, and its answer is lost; the tab learns at its next answer
    await pia.page.send("Fetch.enable", { patterns: [{ urlPattern: `${origin}/studio*`, requestStage: "Response" }] });
    const offFetch = pia.page.on("Fetch.requestPaused", (p: { requestId: string; request: { method: string; postData?: string } }) => {
      // not waited for, and the request may have gone with its page: what the tab then shows is checked
      if (p.request.method === "POST" && p.request.postData?.includes('"revision"')) void pia.page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionClosed" }).catch(() => {});
      else void pia.page.send("Fetch.continueRequest", { requestId: p.requestId }).catch(() => {});
    });
    const lost = (await publishNow(pia)).shown;
    offFetch();
    await pia.page.send("Fetch.disable");
    await closeShown(pia);
    const lostRevs = await revisionsOf(piaPage), lostFace = (await button(pia))?.face;
    await toStudio(pia);
    const learnt = await faceIs(pia, "published");
    check("the connection cut on the way back: the page was published, the tab says it may not have gone through, and says Published at the server's next answer (here, the route sent again)",
      lost?.reason === "offline" && lostRevs === cutRevs + 1 && lostFace === "publish" && learnt?.face === "published", { lost: lost?.reason, lostRevs, lostFace, learnt: learnt?.face });

    // ── the republish, seen at the address ────────────────────────────────────────────────
    const seen = await watch;
    check("a change and a republish: the address shows the new page within the time the isolate keeps a pointer, from the last read before it",
      old.status === 200 && !old.body.equals(newObject) && seen.ok && seen.at - lastRead <= WATCHED, { secondsAfterTheLastRead: (seen.at - lastRead) / 1000, ok: seen.ok });

    // ── two tabs ──────────────────────────────────────────────────────────────────────────
    await change(pia, piaAddress, "Two tabs at once");
    const tab = await h.counted(pia.context);
    await toStudio(tab);
    await faceIs(tab, "publish");
    await forgetAttempts(piaAddress);
    const revsTwo = await revisionsOf(piaPage);
    const [ta, tb] = await Promise.all([publishNow(pia), publishNow(tab)]);
    check("two tabs press Publish at once: one revision is written, the other finds it live; both say the page is live",
      ta.shown?.kind === "live-dialog" && tb.shown?.kind === "live-dialog" && (await revisionsOf(piaPage)) === revsTwo + 1, { a: ta.shown?.kind, b: tb.shown?.kind });
    await closeShown(pia);
    await closeShown(tab);
    await tab.page.close();

    // ── another device ────────────────────────────────────────────────────────────────────
    await change(pia, piaAddress, "Published on the phone");
    await publishElsewhere(piaAddress);
    await toStudio(pia);
    const heardOfPhone = await faceIs(pia, "published");
    // the phone saves and publishes another version; this tab, which has not heard, publishes what it has
    await change(pia, piaAddress, "Typed on the laptop");
    const tabRevision = (await stored(piaAddress)).revision;
    await saveElsewhere(piaAddress, "Saved on the phone");
    await publishElsewhere(piaAddress);
    const revsMoved = await revisionsOf(piaPage);
    const moved = (await publishNow(pia)).shown;
    await closeShown(pia);
    const savesBefore = (await savesSent(pia)).length;
    await typeTitle(pia, "Typed on the laptop, again");
    await pressBeside(pia);
    const replaced = await settled(() => h.toast(pia), (t) => t.text === NOTICES.replaced, 10_000);
    const laptopSaves = (await savesSent(pia)).slice(savesBefore);
    check("another device: a publish there shows here as Published at the server's next answer; once it has saved and published since, this tab's publish is refused as moved, nothing published, and the tab's next save is said to replace the other version, made from the revision it had",
      heardOfPhone?.face === "published" && moved?.reason === "moved" && moved.text === said("publish", { ok: false, reason: "moved", published: { status: "draft" } }, handle, Date.now())
      && (await revisionsOf(piaPage)) === revsMoved && replaced.text === NOTICES.replaced && laptopSaves.length > 0 && laptopSaves.every((s) => s.body!.includes(`"base":${tabRevision}`)),
      { heardOfPhone: heardOfPhone?.face, moved: moved?.reason, replaced: replaced.text, bases: laptopSaves.map((s) => /"base":(\d+|null)/.exec(s.body ?? "")?.[1]) });
    // a publish that changes nothing, while the phone has published exactly this: it says the page is live, and takes no revision for the tab's own
    await savedAs(pia, piaAddress, "Typed on the laptop, again");
    await publishElsewhere(piaAddress);
    const sameRevs = await revisionsOf(piaPage), myRevision = (await stored(piaAddress)).revision;
    const same = (await publishNow(pia)).shown;
    await closeShown(pia);
    const savesNoop = (await savesSent(pia)).length;
    await typeTitle(pia, "Typed after a publish that changed nothing");
    await pressBeside(pia);
    await savedAs(pia, piaAddress, "Typed after a publish that changed nothing");
    const noopSaves = (await savesSent(pia)).slice(savesNoop);
    check("a publish that changes nothing (the phone published this very work): the page is live, no revision written, and the tab's next save is made from its own revision, not one the publish could have given it",
      same?.kind === "live-dialog" && (await revisionsOf(piaPage)) === sameRevs && noopSaves.length > 0 && noopSaves[0]!.body!.includes(`"base":${myRevision}`), { same: same?.kind, bases: noopSaves.map((s) => /"base":(\d+|null)/.exec(s.body ?? "")?.[1]) });

    // ── Back and Forward ──────────────────────────────────────────────────────────────────
    await h.viaHome(pia);
    await change(pia, piaAddress, "Before Back and Forward");
    await forgetAttempts(piaAddress);
    // The picture is the file R2 keeps, read when the dialog asks for it: with the request held, the
    // file is taken away, and the route answers nothing; the section leaves, and the dialog is as it
    // was before item 24 (not drawn by sheet AH; approved by the founder as built on 17 December
    // 2026, "Approve", docs/adr/0015-link-preview-image.md). Then another file is put in its place, as a
    // card drawn by an earlier version of the app would be: the dialog shows those bytes, not a
    // picture drawn again from anything.
    const heldAgain: string[] = [];
    const offHoldAgain = pia.page.on("Fetch.requestPaused", (p: { requestId: string }) => { heldAgain.push(p.requestId); });
    await pia.page.send("Fetch.enable", { patterns: [{ urlPattern: `${origin}/studio/card/*`, requestStage: "Request" }] });
    const missingLogged = pia.page.logs.length;
    await publishNow(pia);
    const sBF = await stored(piaAddress), keyBF = cardKey(sBF.id, sBF.live!), fileBF = (await objectOf(keyBF))!;
    await settled(() => Promise.resolve(heldAgain.length), (n) => n > 0, 10_000);
    await here.edge.bindings.FILES.delete(keyBF);
    for (const id of heldAgain) await pia.page.send("Fetch.continueRequest", { requestId: id });
    offHoldAgain();
    await pia.page.send("Fetch.disable");
    const missing = await settled(() => sent(pia), (s) => !!s && !s.there, 10_000), missingShown = await shown(pia);
    writeFileSync(join(out, "web-pipeline-live-no-picture.png"), await pia.page.screenshot());
    provoked(pia, missingLogged);
    await closeShown(pia);
    check("the picture not there (the route answers nothing, as for a file R2 does not have): the section leaves, and the dialog is as it was before it, the focus still on its heading",
      !!missing && !missing.there && JSON.stringify(missing.order) === JSON.stringify(["dlg-title", "dlg-text", "field", "live-steps"]) && missing.focus === "heading"
      && missingShown?.title === LIVE.title && missingShown.address === handle && missingShown.steps === [LIVE.bio, ...LIVE.steps.map((s) => `${s.where} ${s.how}`)].join(" | ") && !!missingShown.view, { missing, steps: missingShown?.steps });
    const planted = Buffer.from(await drawCard(DESK_SCENE, { ...sBF.draft, profile: { ...sBF.draft.profile, displayName: "Drawn by an earlier version" } }, FONTS_DIR));
    await here.edge.bindings.FILES.put(keyBF, planted, { httpMetadata: { contentType: CARD_HEADERS["Content-Type"], cacheControl: CARD_HEADERS["Cache-Control"] } });
    await pia.keys.clickOn('[data-ui="publish"]');
    await settled(() => shown(pia), (d) => !!d && d.heading, 5000);
    const plantedShown = await loaded(pia), plantedBytes = await sentBytes(pia);
    await closeShown(pia);
    await here.edge.bindings.FILES.put(keyBF, fileBF, { httpMetadata: { contentType: CARD_HEADERS["Content-Type"], cacheControl: CARD_HEADERS["Cache-Control"] } });
    // this browser's copy of the file put in for the check goes too
    await pia.page.send("Network.clearBrowserCache");
    check("the picture is the file R2 holds for the live revision, whatever it is: another file put in its place (as a card drawn by an earlier version would be) is what the dialog shows, byte for byte",
      !!plantedShown?.there && plantedShown.src === liveCardPath(sBF.live!) && plantedBytes?.sha === sha256(planted) && sha256(planted) !== sha256(fileBF), { src: plantedShown?.src, planted: plantedBytes?.sha === sha256(planted) });
    await h.backAndForward(pia);
    const afterBF = await faceIs(pia, "published", 5000);
    check("Back and Forward bring the studio's route back as the server first sent it, before this publish: the button says Published all the same", (await h.sameDocument(pia)) && afterBF?.face === "published", afterBF);

    // ── the More menu's View published page ───────────────────────────────────────────────
    await pia.page.eval(`(() => { window.__opened = []; window.open = (url, target, features) => { window.__opened.push([url, target, features]); return null; }; })()`);
    await pia.keys.clickOn('[data-ui="more"]');
    const items = await settled(() => pia.page.eval<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.dataset.ui)`), (i) => i.length > 0);
    await pia.keys.stillCenter('[role="menu"] [data-ui="menu-view"]', 5000);
    await pia.keys.clickOn('[role="menu"] [data-ui="menu-view"]');
    const viewed = await settled(() => pia.page.eval<string[][]>(`window.__opened`), (o) => o.length > 0, 3000);
    check("the More menu, once the page is published, has View published page first of its three, which opens the public address in a new tab",
      items.slice(items.indexOf("menu-view"), items.indexOf("menu-view") + 3).join(" ") === "menu-view menu-publish-before menu-unpublish" && JSON.stringify(viewed) === JSON.stringify([[publicUrl(handle), "_blank", "noopener,noreferrer"]]),
      { items, viewed, label: MENU.view });

    // ── a phone ───────────────────────────────────────────────────────────────────────────
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await toStudio(pia);
    const phoneButton = await faceIs(pia, "published"), phoneBar = await bar(pia);
    await pia.keys.clickOn('[data-ui="more"]');
    const phoneItems = await settled(() => pia.page.eval<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.dataset.ui)`), (i) => i.length > 0);
    await pia.keys.keyWith("Escape", "Escape", 0, 27);
    await settled(() => pia.page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (gone) => gone);
    await pia.keys.clickOn('[data-ui="publish"]');
    const phoneLive = await settled(() => shown(pia), (d) => !!d && d.heading, 5000);
    // "How it looks in a message" at 375 px, light and dark: its parts in their tokens, each line on one line, nothing off the side
    const phoneSent = await loaded(pia);
    writeFileSync(join(out, "web-pipeline-375.png"), await pia.page.screenshot());
    await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "dark" }] });
    const phoneDark = await settled(() => sent(pia), (now, was) => JSON.stringify(now) === JSON.stringify(was), 3000), phoneDarkLive = await shown(pia);
    const darkCard = await pia.page.eval<string>(`getComputedStyle(document.querySelector('[data-ui="live-card"]').parentElement).backgroundColor`);
    writeFileSync(join(out, "web-pipeline-375-dark.png"), await pia.page.screenshot());
    await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
    const lightCard = await settled(() => pia.page.eval<string>(`getComputedStyle(document.querySelector('[data-ui="live-card"]').parentElement).backgroundColor`), (c) => c !== darkCard, 3000);
    check("\"How it looks in a message\" at 375 px, light and dark: the picture at 1200 by 630, each of the three lines on one line, the card, the lines and the sentence in the theme's tokens, nothing off the side",
      [phoneSent, phoneDark].every((s) => !!s?.there && s.loaded && Math.abs(s.ratio - 1200 / 630) < 0.005 && s.oneLine && s.tokens) && !!phoneLive?.inside && !!phoneDarkLive?.inside && lightCard !== darkCard,
      { phoneSent, phoneDark, cards: [lightCard, darkCard] });
    // a screen shorter than the dialog (375 by 667): within the screen, it scrolls, as the studio's other
    // dialogs do (the browser's own rule for a modal dialog, which no style of the studio's overrides);
    // by touch to its foot, and by the keyboard to each of its stops, Done and View page included
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
    const short = await settled(() => pia.page.eval<{ inside: boolean; scrolls: boolean; overflow: string; top: number }>(SHORT_NOW), (now, was) => JSON.stringify(now) === JSON.stringify(was), 3000);
    const footFirst = await pia.page.call<boolean[]>(WHOLE, ["live-done", "live-view"]);
    writeFileSync(join(out, "web-pipeline-375x667.png"), await pia.page.screenshot());
    // a finger on the dialog's lower half, moved up, as a phone sends it
    const finger = await pia.page.eval<[number, number]>(`(() => { const r = document.querySelector("dialog[open]").getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height * 0.75)]; })()`);
    await pia.page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const touch = (type: string, y: number) => pia.page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: finger[0], y }] });
    await touch("touchStart", finger[1]);
    for (let i = 1; i <= 12; i++) { await touch("touchMove", finger[1] - i * 25); await sleep(16); }
    await touch("touchEnd", 0);
    await pia.page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    const byTouch = await settled(() => pia.page.call<boolean[]>(WHOLE, ["live-done", "live-view"]), (w) => w.every(Boolean), 5000);
    writeFileSync(join(out, "web-pipeline-375x667-foot.png"), await pia.page.screenshot());
    await pia.page.eval(`(() => { const d = document.querySelector("dialog[open]"); d.scrollTop = 0; d.querySelector(".dlg-title").focus(); })()`);
    const byKeys: [string, boolean][] = [];
    for (let i = 0; i < 4; i++) {
      await pia.keys.keyWith("Tab", "Tab", 0, 9);
      const ui = await pia.page.eval<string>(`document.activeElement.dataset.ui || ""`);
      byKeys.push([ui, (await pia.page.call<boolean[]>(WHOLE, [ui]))[0]!]);
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await closeShown(pia);
    const phoneTop = await h.topBar(pia);
    // the other two faces: the work changed, then a publish held on its way
    await pia.page.call(`(title) => { sceneStudio.store.change(({ page }) => { page.links.newsletter.title = title; }); }`, "Changed on the phone");
    const phonePublish = await faceIs(pia, "publish");
    await savedAs(pia, piaAddress, "Changed on the phone");
    await forgetAttempts(piaAddress);
    await pia.page.eval(HOLD_PUBLISH);
    await pia.keys.clickOn('[data-ui="publish"]');
    await settled(() => pia.page.eval<number>(`window.__heldPublish`), (n) => n > 0, 10_000);
    const phonePublishing = await faceIs(pia, "publishing"), phoneTopPublishing = await h.topBar(pia);
    await pia.page.eval(`window.__letItGo()`);
    await settled(() => shown(pia), (d) => !!d, 15_000);
    await closeShown(pia);
    check("on a phone Publish keeps its word, without its icon, in one slot across its faces (the middle one keeps the word Publish, dimmed), the top bar's groups apart; Export is not in the bar but in the More menu, after Import; \"Your page is live\" is within the screen, nothing off its sides, at 375 by 812 all of it on the screen, and at 375 by 667, where it is taller than the screen, it scrolls, all of it reached by touch and by the keyboard, Done and View page included",
      phoneButton?.words === BUTTON.published && !phoneButton.icon && phonePublish?.words === BUTTON.publish && !phonePublish.icon && phonePublishing?.words === BUTTON.publish && phonePublishing.dimmed
      && phoneButton.box === phonePublish.box && phonePublish.box === phonePublishing.box && phoneTop.apart && phoneTop.over <= 0 && phoneTopPublishing.apart
      && !phoneBar.exportShown && phoneBar.over <= 0 && phoneItems.indexOf("menu-export") === phoneItems.indexOf("menu-import") + 1 && !!phoneLive?.inside
      && !!short?.inside && short.scrolls && short.overflow === "auto" && short.top === 0 && !footFirst.every(Boolean) && byTouch.every(Boolean)
      && JSON.stringify(byKeys) === JSON.stringify([["live-address", true], ["live-copy", true], ["live-done", true], ["live-view", true]]),
      { phoneButton, phonePublish, phonePublishing, phoneTop, phoneBar, phoneItems, inside: phoneLive?.inside, short, footFirst, byTouch, byKeys });
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // ── a request that tries to turn the badge off ────────────────────────────────────────
    // From the person's own tab, with their session: the draft saved with the badge off (as the
    // studio sends every page), then the publish action sent with the badge off beside its
    // revision, as a script in the tab could send it. The page published has the badge all the same.
    await forgetAttempts(piaAddress);
    await change(pia, piaAddress, "Asked to go without the badge");
    const sOff = await stored(piaAddress);
    const publishSent = (await actionsSent(pia)).filter((a) => a.body?.includes('"revision"')).at(-1);
    const offBody = publishSent?.body?.replace(/"revision":\d+/, `"revision":${sOff.revision},"badge":false,"page":{"badge":false}`) ?? "";
    const offAnswer = publishSent ? await pia.page.call<string>(`async (headers, body) => (await fetch(location.pathname, { method: "POST", headers, body })).text()`, publishSent.headers, offBody) : "";
    const sOn = await stored(piaAddress);
    const [offRevision] = sOn.live ? [...await sql<{ badge: boolean }[]>`select (document->'badge')::boolean as badge from page_revisions where id = ${sOn.live}`] : [];
    const offObject = sOn.live ? (await objectOf(pageKey(sOn.id, sOn.live)))?.toString() ?? "" : "";
    check("a request that tries to turn the badge off (the draft saved with it off, the publish sent with it off beside its revision) publishes the page with the badge: the revision written carries it, and the object the address serves links to the landing page with the page's address; the draft keeps what was sent",
      offBody.includes('"badge":false') && /"ok":true/.test(offAnswer) && /"changed":true/.test(offAnswer) && sOn.live !== sOff.live && offRevision?.badge === true && sOn.draft.badge === false
      && offObject.includes(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${handle}">Made with Scena</a> · <a href="https://${ADDRESS_PREFIX}report/${handle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a></p>`),
      { sent: offBody.slice(0, 80), answered: /"ok":true/.test(offAnswer), revision: offRevision, draft: sOn.draft.badge });

    // ── a link not placed (docs/adr/0028-switching-scene.md) ──────────────────────────────
    // The picker lists one scene, so the page is given such a link as a switch leaves one, through the
    // studio's store; the studio, the autosave, the publish and the page at the edge are then themselves.
    const listed = "https://zines.example/win", zines = "https://zines.example/pia";
    here.stand.unsafe.set(listed, "MALWARE");
    await forgetAttempts(piaAddress);
    await pia.page.call(`(link) => { document.activeElement?.blur(); sceneStudio.store.change(({ page }) => { page.notPlaced = [link]; }); }`, notPlaced("Zines", "shop", "shop", { url: listed }));
    const looseUrl = async () => (await stored(piaAddress)).draft.notPlaced?.[0]?.url;
    await settled(looseUrl, (u) => u === listed, 10_000);
    const looseBefore = { live: (await stored(piaAddress)).live, puts: r2Puts() };
    const looseRefused = (await publishNow(pia)).shown;
    const looseStopped = { live: (await stored(piaAddress)).live, puts: r2Puts() };
    await pia.keys.clickOn('dialog[open] [data-ui="stop"][data-slot="shop-2"]');
    const onLoose = await settled(() => selected(pia), (s) => s.sel === "link:shop-2" && s.focus === "link-title", 5000);
    await pia.keys.typeInto('#inspector [name="url"]', zines);
    await h.pressBeside(pia);
    await settled(looseUrl, (u) => u === zines, 10_000);
    const looseRisk = here.stand.seen.length;
    await publishNow(pia);
    await closeShown(pia);
    const sLoose = await stored(piaAddress), looseHtml = sLoose.live ? (await objectOf(pageKey(sLoose.id, sLoose.live)))?.toString() ?? "" : "";
    const looseAsked = here.stand.seen.slice(looseRisk).filter((s) => s.service === "web-risk").flatMap((s) => new URLSearchParams(s.query).getAll("uri"));
    const lines = [...looseHtml.matchAll(/<li><a href="([^"]*)" data-k="([^"]*)">([^<]*)/g)].map((m) => m.slice(1, 4).join(" "));
    check("a link not placed on a drawing goes to the account with the page, and its address is asked about as any: on Google's list it stops the publish, its row brings its form up, the focus in its title; with another it is published, the last line of the page's plain list, and in the page's data for its clicks",
      looseRefused?.reason === "stopped" && JSON.stringify(looseRefused.rows) === JSON.stringify([{ kind: "unsafe", slot: "shop-2", text: "Zines opens zines.example/win, which Google lists as unsafe. Change or remove it.", button: true }])
      && JSON.stringify(looseStopped) === JSON.stringify(looseBefore) && onLoose.sel === "link:shop-2" && onLoose.focus === "link-title"
      && sLoose.live !== looseBefore.live && looseAsked.includes(zines) && !looseAsked.includes(listed) && lines.length === 6 && lines.at(-1) === `${zines} shop-2 Zines` && JSON.parse(dataBlock(looseHtml)).links["shop-2"]?.u === zines,
      { rows: looseRefused?.rows, onLoose, asked: looseAsked, lines });
    await pia.page.eval(`sceneStudio.store.change(({ page }) => { delete page.notPlaced; })`);
    await settled(async () => (await stored(piaAddress)).draft.notPlaced, (l) => l === undefined, 10_000);

    // ── the version before and unpublish, at the address; a change of address ─────────────
    const kim = await h.counted(), kimAddress = newAddress("pipe-kim"), kimHandle = `pk-${run}`;
    await toStudio(kim);
    await chooseDesk(kim);
    await h.signIn(kim, kimAddress, false, true);
    await fillLinks(kim);
    await settled(() => kim.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 15_000);
    await kim.keys.typeInto(FIELD, kimHandle);
    await settled(() => kim.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    const kvBeforeClaim = here.stand.seen.filter((s) => s.service === "kv").length;
    await kim.keys.clickOn('[data-ui="address-take"]');
    await settled(async () => (await stored(kimAddress)).handle, (hd) => hd === kimHandle, 10_000);
    const claimedAt = await ask(`/${kimHandle}`), kvAtClaim = here.stand.seen.filter((s) => s.service === "kv").length - kvBeforeClaim;
    check("an address claimed and never published has no pointer, and its claim asked nothing of KV: \"No page here\", a 404", claimedAt.status === 404 && claimedAt.body.toString().includes("No page here") && kvAtClaim === 0, { status: claimedAt.status, kvAtClaim });
    await publishNow(kim);
    await closeShown(kim);
    const k1 = await stored(kimAddress);
    // the route for the picture, asked for another account's live revision, with no session, for an
    // earlier revision of one's own and for a made-up id: nothing here, the same each time; each
    // account's own live revision, with its own session, the picture
    type Asked = { status: number; type: string | null; bytes: number };
    const piaLive = (await stored(piaAddress)).live!, piaLogged = pia.page.logs.length, kimLogged = kim.page.logs.length;
    const routeAnswers: Record<string, Asked> = {
      "Pia's own, with her session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(piaLive), "same-origin"),
      "Kim's own, with his session": await kim.page.call<Asked>(CARD_ASKED, liveCardPath(k1.live!), "same-origin"),
      "Pia's, with Kim's session": await kim.page.call<Asked>(CARD_ASKED, liveCardPath(piaLive), "same-origin"),
      "Kim's, with Pia's session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(k1.live!), "same-origin"),
      "Pia's, with no session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(piaLive), "omit"),
      "Pia's earlier revision, with her session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(s1.live!), "same-origin"),
      "a made-up id, with Pia's session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(randomUUID()), "same-origin"),
      "something that is no id, with Pia's session": await pia.page.call<Asked>(CARD_ASKED, liveCardPath(`${piaLive}.png`), "same-origin"),
    };
    provoked(pia, piaLogged);
    provoked(kim, kimLogged);
    const [piaOwn, kimOwn, ...nothing] = Object.values(routeAnswers);
    check("the route for the picture answers each account's own live revision to its own session alone: another account's, with that account's session or with none, an earlier revision of one's own, a made-up id, or what is no id, is nothing here, the same each time",
      [piaOwn, kimOwn].every((a) => a!.status === 200 && a!.type === "image/png" && a!.bytes > 0) && nothing.every((a) => JSON.stringify(a) === JSON.stringify(nothing[0]) && a.status === 404), routeAnswers);
    await change(kim, kimAddress, "Kim's second");
    await publishNow(kim);
    await closeShown(kim);
    await chooseFromMore(kim, "menu-publish-before");
    await settled(() => kim.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="publishing-dialog"]')`), (o) => o, 5000);
    await kim.keys.clickOn('dialog[open] [data-ui="confirm-go"]');
    await settled(async () => (await stored(kimAddress)).live, (l) => l === k1.live, 10_000);
    // the database commits before the tab has its answer: the dialog closes on the answer, and the
    // next one is opened only then (one found still waiting has no button to confirm with)
    await settled(() => kim.page.eval<boolean>(`!document.querySelector("dialog[open]")`), (closed) => closed, 10_000);
    const kimBefore = await atAddress(kimHandle, (a) => a.status === 200);
    const k1Object = (await objectOf(pageKey(k1.id, k1.live!)))!;
    check("the version before: the address shows the revision before, as it was rendered then", kimBefore.status === 200 && kimBefore.body.equals(k1Object), { status: kimBefore.status });
    check("the version before carries the badge, with the page's address, as every revision published since item 7 does, \"Report this page\" for it, as every one since item 11b, and \"Privacy\", as every one since item 12a",
      kimBefore.body.toString().includes(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${kimHandle}">Made with Scena</a> · <a href="https://${ADDRESS_PREFIX}report/${kimHandle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a></p>`));
    const kimImage = imageOf(kimBefore.body), kimImageAt = kimImage ? await ask(kimImage) : null, k1Image = await objectOf(cardKey(k1.id, k1.live!));
    check("the version before names that revision's own link preview image, which its address serves, as uploaded then: nothing was drawn or uploaded for it",
      kimImage === cardPath(kimHandle, k1.live!) && kimImageAt?.status === 200 && !!k1Image && kimImageAt.body.equals(k1Image), { kimImage, status: kimImageAt?.status });
    await chooseFromMore(kim, "menu-unpublish");
    await settled(() => kim.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="publishing-dialog"]')`), (o) => o, 5000);
    await kim.keys.clickOn('dialog[open] [data-ui="confirm-go"]');
    await settled(async () => (await stored(kimAddress)).status, (s) => s === "unpublished", 10_000);
    const unpublishedFrom = Date.now();
    const kimDown = atAddress(kimHandle, (a) => a.status === 404).catch((): Answer => ({ status: 0, headers: {}, body: Buffer.alloc(0) }));
    // the image goes with the page: asked until it answers no more, for as long as a pointer is kept and half a minute more
    const kimImageDown = settled(() => ask(kimImage!), (a) => a.status === 404, WATCHED).then((a) => ({ status: a.status, type: a.headers["content-type"], at: Date.now() }), () => ({ status: 0, type: "", at: Date.now() }));
    // a change of address, for a page whose addresses nobody has asked for yet
    const lee = await h.counted(), leeAddress = newAddress("pipe-lee"), leeHandle = `pl-${run}`;
    await toStudio(lee);
    await chooseDesk(lee);
    await h.signIn(lee, leeAddress);
    await fillLinks(lee);
    await settled(async () => (await h.pageOf(leeAddress))?.revision ?? 0, (r) => r > 1, 10_000);
    await h.indicatorAt(lee, "saved");
    await lee.keys.clickOn('[data-ui="publish"]');
    await settled(() => lee.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
    await lee.keys.typeInto(FIELD, leeHandle);
    await settled(() => lee.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    await lee.keys.clickOn('[data-ui="address-take"]');
    await settled(() => shown(lee), (d) => !!d?.heading, 15_000);
    await closeShown(lee);
    const lA = await stored(leeAddress);
    // a second publish, B, at the same address: the work "the version before" goes back from
    await change(lee, leeAddress, "Lee's second");
    await publishNow(lee);
    await closeShown(lee);
    const lB = await stored(leeAddress);
    // the studio from the home page's link, so that Back and Forward below bring its route back as first sent
    await h.viaHome(lee);
    const studioOf = async (p: Person) => ({ notice: await h.notice(p), button: (await button(p))?.face ?? null, dialog: await p.page.eval<boolean>(`!!document.querySelector("dialog[open]")`),
      label: await p.page.eval<string>(`(document.querySelector(".frame-url") || {}).textContent || ""`), handle: await p.page.eval<string>(`sceneStudio.store.getSnapshot().page.handle`) });
    const beforeChange = await studioOf(lee);
    // the change of address, from the row: the page is published again by itself, at the new address
    const pick = async (p: Person, address: string) => {
      await p.page.eval(`sceneStudio.store.select(null)`);
      await p.keys.clickOn('[data-ui="address-pick"]');
      await settled(() => p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
      await p.keys.typeInto(FIELD, address);
      await settled(() => p.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free" || l === "held", 10_000);
      const from = Date.now();
      await p.keys.clickOn('[data-ui="address-take"]');
      await settled(() => studioOf(p), (s) => s.handle === address && !s.dialog, 15_000);
      return Date.now() - from;
    };
    const renderedIn = await pick(lee, `${leeHandle}-m`);
    const l1 = await stored(leeAddress);
    const [leeNew, leeOld] = [await ask(`/${leeHandle}-m`), await ask(`/${leeHandle}`)];
    const leeObject = (await objectOf(pageKey(l1.id, l1.live!)))!, leeHtml = leeObject.toString();
    check("a change of address: the new address shows the page, and the one it left leads there, by a redirect nothing keeps, while it is held",
      leeNew.status === 200 && leeNew.body.equals(leeObject) && leeOld.status === 302 && leeOld.headers.location === `/${leeHandle}-m` && leeOld.headers["cache-control"] === "no-store"
      && JSON.parse((await here.edge.bindings.POINTERS.get(handleKey(leeHandle)))!).movedTo === `${leeHandle}-m`, { new: leeNew.status, old: [leeOld.status, leeOld.headers.location] });
    const leeImage = imageOf(leeObject), leeImageAt = leeImage ? await ask(leeImage) : null;
    check("a change of address publishes the page again by itself, B's work: the page at the new address names it in og:url, og:image and the badge's link, never the address it left; its image there is a PNG of 1200 x 630 with the Worker's headers, uploaded beside it",
      l1.live !== lB.live && leeHtml.includes("Lee&#39;s second") && leeHtml.includes(`<meta property="og:url" content="${publicUrl(`${leeHandle}-m`)}">`) && leeImage === cardPath(`${leeHandle}-m`, l1.live!)
      && leeHtml.includes(`<a href="https://${ADDRESS_PREFIX}?from=${leeHandle}-m">Made with Scena</a>`) && !leeHtml.includes(`${ADDRESS_PREFIX}${leeHandle}"`) && !leeHtml.includes(`?from=${leeHandle}"`)
      && leeImageAt?.status === 200 && pngSize(leeImageAt.body) === "1200x630" && Object.entries(CARD_HEADERS).every(([k, v]) => leeImageAt.headers[k.toLowerCase()] === v) && leeImageAt.body.equals((await objectOf(cardKey(l1.id, l1.live!)))!),
      { live: [lB.live, l1.live], image: leeImage, status: leeImageAt?.status, size: leeImageAt && pngSize(leeImageAt.body) });
    // the image the page's tags named before the change, at the address it left, leads on to that revision's at the new one
    const oldImage = await ask(cardPath(leeHandle, lB.live!)), oldImageOn = oldImage.headers.location ? await ask(oldImage.headers.location) : null;
    check("the address it left leads on while it is held, for its page and for the image of a revision that was served there: to the same revision's image at the new address, which is the PNG uploaded then",
      oldImage.status === 302 && oldImage.headers.location === cardPath(`${leeHandle}-m`, lB.live!) && oldImage.headers["cache-control"] === "no-store"
      && oldImageOn?.status === 200 && oldImageOn.body.equals((await objectOf(cardKey(lB.id, lB.live!)))!), { status: oldImage.status, location: oldImage.headers.location, on: oldImageOn?.status });
    const afterChange = await studioOf(lee);
    check("the studio after the change shows the same as before it, but for the address: no strip, the button still Published, no dialog open",
      !beforeChange.notice && beforeChange.button === "published" && !afterChange.notice && afterChange.button === "published" && !afterChange.dialog
      && afterChange.label === `${ADDRESS_PREFIX}${leeHandle}-m` && afterChange.handle === `${leeHandle}-m`, { beforeChange, afterChange });
    await h.backAndForward(lee);
    const cameBack = await studioOf(lee);
    check("Back and then Forward to the studio after the change: the address and what is published come out as they are, not as the route was first sent: no strip, Published, the new address",
      !cameBack.notice && cameBack.button === "published" && !cameBack.dialog && cameBack.label === `${ADDRESS_PREFIX}${leeHandle}-m` && cameBack.handle === `${leeHandle}-m`, cameBack);
    // "Publish the version before" after the change: A, rendered at the new address
    await chooseFromMore(lee, "menu-publish-before");
    await settled(() => lee.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="publishing-dialog"]')`), (o) => o, 5000);
    await lee.keys.clickOn('dialog[open] [data-ui="confirm-go"]');
    const l2 = await settled(() => stored(leeAddress), (s) => s.live !== l1.live, 15_000);
    const leeBack = await atAddress(`${leeHandle}-m`, (a) => a.status === 200 && !a.body.equals(leeObject));
    const backHtml = leeBack.body.toString(), backImage = imageOf(leeBack.body), backImageAt = backImage ? await ask(backImage) : null;
    const aHtml = (await objectOf(pageKey(lA.id, lA.live!)))!.toString();
    check("Publish the version before after the change serves the earlier work, A, at the new address: its links as first published, and the new address in its tags, its image's address and its badge's link",
      leeBack.body.equals((await objectOf(pageKey(l2.id, l2.live!)))!) && !backHtml.includes("Lee&#39;s second") && aHtml.includes(`?from=${leeHandle}"`)
      && backHtml.includes(`<meta property="og:url" content="${publicUrl(`${leeHandle}-m`)}">`) && backImage === cardPath(`${leeHandle}-m`, l2.live!) && backImageAt?.status === 200
      && backHtml.includes(`?from=${leeHandle}-m"`) && !backHtml.includes(`?from=${leeHandle}"`), { live: l2.live, image: backImage, status: backImageAt?.status });
    // once more: there is none earlier, which the studio no longer offers, and which the server says when asked anyway
    await settled(() => lee.page.eval<boolean>(`!document.querySelector("dialog[open]")`), (closed) => closed, 5000);
    await lee.keys.clickOn('[data-ui="more"]');
    const offered = await settled(() => lee.page.eval<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.dataset.ui || "")`), (items) => items.length > 0, 5000);
    await lee.keys.keyWith("Escape", "Escape", 0, 27);
    await settled(() => lee.page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (gone) => gone, 5000);
    const askedAnyway = await versionBeforeFor(elsewhere(l2), { from: l2.live });
    check("once more there is no earlier version: the studio's More menu no longer offers one, and the server, asked anyway, says there is none",
      !offered.includes("menu-publish-before") && !askedAnyway.ok && askedAnyway.reason === "no-earlier" && said("before", askedAnyway, `${leeHandle}-m`, Date.now()) === "There is no earlier version to publish, so nothing was changed.",
      { offered, askedAnyway });
    // back to the address it holds: A as it was published there, pointed at, nothing rendered
    const leePuts = r2Puts();
    const pointedIn = await pick(lee, leeHandle);
    const l3 = await stored(leeAddress), leeHome = await atAddress(leeHandle, (a) => a.status === 200);
    check("back to the address it holds: the page there is A's revision as it was published there, pointed at as it is; nothing was drawn or uploaded",
      l3.live === lA.live && leeHome.body.equals((await objectOf(pageKey(lA.id, lA.live!)))!) && r2Puts() === leePuts, { live: l3.live, a: lA.live, puts: r2Puts() - leePuts });
    // the ids each page sends with its beacons (plan §6.4), as its address serves it, beside its page's and its live revision's
    const ways = Object.entries({
      "a first publish": [at1.body, s1.id, s1.live], "a publish again": [newObject, s2.id, s2.live], "the version before, pointed back": [kimBefore.body, k1.id, k1.live],
      "the render after a change of address": [leeNew.body, l1.id, l1.live], "the version before, rendered at the new address": [leeBack.body, l2.id, l2.live], "back to an address it holds, pointed at": [leeHome.body, l3.id, l3.live],
    }).map(([way, [html, page, live]]) => ({ way, carries: JSON.stringify(idsIn(html!.toString())), live: JSON.stringify([page, live]) }));
    check("a page published through the app carries, for its beacons, the ids of its page and of its live revision, whichever way it came to be at its address: a first publish, a publish again, the version before pointed back, the render after a change of address, the version before rendered at the new address, and a revision pointed at again at an address the page holds",
      ways.every((w) => w.carries === w.live), Object.fromEntries(ways.map((w) => [w.way, w.carries === w.live ? "its own" : w])));
    console.log(`NOTE  a change of address of a published page, from the press to the address in the studio: ${renderedIn} ms with the page rendered again at it, ${pointedIn} ms back to one it holds, a pointer alone (local stand-ins)`);
    const down = await kimDown, imageDown = await kimImageDown;
    check("unpublish: the address says \"Nothing here yet\", within the time the isolate keeps a pointer, from the last read",
      down.status === 404 && down.body.toString().includes("Nothing here yet") && Date.now() - unpublishedFrom <= WATCHED, { status: down.status, seconds: (Date.now() - unpublishedFrom) / 1000 });
    check("unpublish: the page's link preview image is gone from its address with it, within the same time: a plain 404",
      imageDown.status === 404 && imageDown.type === "text/plain; charset=utf-8" && imageDown.at - unpublishedFrom <= WATCHED, { ...imageDown, seconds: (imageDown.at - unpublishedFrom) / 1000 });
    // published again: a new revision, with its own image; the image of the one before answers again with the page, watched while the checks below go on
    await forgetAttempts(kimAddress);
    await publishNow(kim);
    await closeShown(kim);
    const k3 = await stored(kimAddress), k3Image = cardPath(kimHandle, k3.live!);
    const kimBack = settled(async () => [await ask(k3Image), await ask(kimImage!)], ([n, b]) => n!.status === 200 && b!.status === 200, WATCHED)
      .then(([n, b]) => ({ fresh: n!.status, before: b!.status }), () => ({ fresh: 0, before: 0 }));

    // ── signed out, and drawings of one's own: no Publish ────────────────────────────────
    await chooseFromMore(kim, "menu-reset");
    await settled(() => kim.page.eval<boolean>(`!!document.querySelector('dialog[open]')`), (o) => o, 5000);
    await kim.keys.clickOn('dialog[open] [data-ui="reset-blank"]');
    await settled(() => kim.page.eval<string>(`sceneStudio.store.getSnapshot().scene.license`), (l) => l !== "builtin", 5000);
    const own = { button: await button(kim), bar: await bar(kim) };
    const signedOut = await h.counted();
    await toStudio(signedOut);
    const out1 = { button: await button(signedOut), bar: await bar(signedOut) };
    check("on drawings of one's own, and signed out, there is no Publish, and Export stays the primary, as before",
      !own.button && own.bar.exportPrimary && own.bar.exportShown && !out1.button && out1.bar.exportPrimary, { own, signedOut: out1 });

    const kimAgain = await kimBack;
    check("published again after the unpublish: its new revision's image answers at its own address within the time the isolate keeps a pointer, and the image before answers again with the page",
      k3.live !== k1.live && kimAgain.fresh === 200 && kimAgain.before === 200, kimAgain);

    // ── a published page's description (docs/adr/0015-link-preview-image.md) ──────────────
    // Lee's has a bio: it is the description. Kim's, saved from another device with no bio and no
    // description of its own and published there: the founder's sentence, to the letter.
    const leeBio = l1.draft.profile.bio;
    const k4 = await stored(kimAddress);
    const bare = await saveDraft(db, { pageId: k4.id, userId: k4.user, draft: { ...k4.draft, profile: { ...k4.draft.profile, bio: "" }, seo: { ...k4.draft.seo, description: "" } }, base: k4.revision });
    if (!bare.ok) throw new Error(bare.problems.join("; "));
    await forgetAttempts(kimAddress);
    await publishElsewhere(kimAddress);
    const k5 = await stored(kimAddress), bareHtml = (await objectOf(pageKey(k5.id, k5.live!)))!.toString();
    const descriptions = (html: string) => [/<meta name="description" content="([^"]*)">/.exec(html)?.[1] ?? null, /<meta property="og:description" content="([^"]*)">/.exec(html)?.[1] ?? null];
    check("a published page with no bio and no description of its own describes itself as \"An illustrated page of links.\" in both its description tags; one with a bio, by its bio",
      JSON.stringify(descriptions(bareHtml)) === JSON.stringify(["An illustrated page of links.", "An illustrated page of links."]) && !!leeBio && JSON.stringify(descriptions(leeHtml)) === JSON.stringify([esc(leeBio), esc(leeBio)]),
      { bare: descriptions(bareHtml), lee: descriptions(leeHtml) });

    // ── what the browser gets ─────────────────────────────────────────────────────────────
    const secrets = ["SCENA_R2_SECRET_ACCESS_KEY", "SCENA_R2_ACCESS_KEY_ID", "SCENA_KV_API_TOKEN", "SCENA_WEB_RISK_KEY", "SCENA_CLOUDFLARE_ACCOUNT_ID", "SCENA_KV_NAMESPACE_ID"].map((n) => here.env[n]!);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]);
    const bundle = files(join(repoRoot, "apps", "web", ".next", "static")).filter((f) => /\.(js|css|html|json)$/.test(f));
    const inBundle = bundle.filter((f) => { const text = readFileSync(f, "utf8"); return secrets.some((s) => text.includes(s)); });
    const studioHtml = await pia.page.eval<string>(`document.documentElement.outerHTML`);
    const actionBodies = JSON.stringify(await actionsSent(pia));
    check("none of the configuration's values reaches a browser: not the client bundle's files, the studio's document, nor what its actions send",
      bundle.length > 0 && inBundle.length === 0 && !secrets.some((s) => studioHtml.includes(s) || actionBodies.includes(s)), { files: bundle.length, inBundle });
    check("the Worker asked nothing of the network meanwhile", here.outbound.length === 0, here.outbound);

    const logged = h.errors().filter((l) => !/ERR_CONNECTION_CLOSED|Failed to fetch|ERR_FAILED/.test(l));
    check("no page of these checks logged an error, or anything the policy had to refuse (but the requests these checks cut on purpose)", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await h.done();
  }
}
