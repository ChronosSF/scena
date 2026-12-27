// Renders the encoded prototype (desk + Pia) and checks the structures that make the
// page behave like the prototype, plus parity, escaping, raster parts and budgets.
// `pnpm test -u` rewrites the stored HTML snapshot after an intended renderer change.

import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BACKGROUND_SAMPLES, DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { ADDRESS_PREFIX, DEFAULT_TYPEFACE, LIMITS, PAGE_IDS, faceFont, fontFile, typeface, validateScene, type PageDocument, type Part, type SceneDocument } from "@scena/scene";
import { CLICK_PATH, TIMES_PATH, VIEW_PATH } from "@scena/scene/beacon";
import { renderNotice, renderPage, renderParts, shownLinks, RUNTIME_JS, RUNTIME_SHA256, type Notice, type RenderOptions } from "../src/index.ts";
import { RUNTIME_BUDGET, buildRuntime } from "../scripts/build-runtime.ts";
import { stored } from "./stored.ts";
import { parity } from "../../../tools/parity.ts";
import { dataBlock } from "../../../tools/checks.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const desk = DESK_SCENE, pia = PIA_PAGE, PIA = PIA_PAGE;
/** A 1x1 transparent PNG, for raster fixtures. */
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const { html } = renderPage(desk, pia, { demo: true });
const count = (re: RegExp) => (html.match(re) || []).length;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

describe("desk + Pia", () => {
  test("snapshot: renders exactly as stored, apart from the runtime", async () => {
    await expect(stored(html)).toMatchFileSnapshot("./__snapshots__/desk-pia.html");
  });

  test("parity: matches the prototype's demo-desk.html apart from the runtime and the changes pnpm parity names", () => {
    expect(parity(html)).toBeNull();
  });

  test("five objects, focusable buttons with labels and aria-pressed", () => {
    const objs = html.match(/<g class="obj[^"]*" data-k="[^"]+" role="button" tabindex="0" aria-pressed="false" aria-label="[^"]+"/g) || [];
    expect(objs).toHaveLength(5);
    for (const k of ["portfolio", "shop", "commissions", "social", "newsletter"]) expect(html).toMatch(new RegExp(`data-k="${k}" role="button"`));
    expect(html).toContain('aria-label="Cat: Monthly letter"');
    expect(html).toContain('<svg viewBox="0 0 400 440" role="group" aria-label="Pia’s desk. Each object opens one of her links.">');
  });

  test("the cat is named as the other four drawings are, by what it is and its link: with the desk's own wording too, where its title is \"The cat\" (docs/adr/0025-scene-versions.md)", () => {
    const page = clone(PIA);
    const slot = desk.slots.find((s) => s.id === "newsletter")!;
    page.links.newsletter = { enabled: true, title: slot.defaults.title, description: slot.defaults.description, cta: slot.defaults.cta, url: "" };
    const named = renderPage(desk, page).html;
    expect(named).toContain('aria-label="Cat: The cat"');
    expect(named).not.toContain("the cat:");
    expect(desk.slots.map((s) => s.a11yLabel)).toEqual(["Sketchbook: {list}", "Framed print: {list}", "Envelope: {list}", "Pencil cup: {list}", "Cat: {list}"]);
  });

  test("same positions as the prototype", () => {
    for (const [k, tf] of [["social", "translate(42 34) rotate(-4)"], ["shop", "translate(274 16) rotate(5)"], ["portfolio", "translate(92 168) rotate(-5)"],
      ["newsletter", "translate(38 306)"], ["commissions", "translate(246 322) rotate(-7)"]] as const) {
      expect(html).toMatch(new RegExp(`data-k="${k}"[^>]*transform="${escapeRe(tf)}"`));
    }
    expect(html).toContain('<rect class="mat" x="6" y="6" width="388" height="428" rx="18"/>');
    expect(count(/<line /g)).toBe(33); // cutting-mat grid: 16 vertical + 17 horizontal, generated at render time
  });

  test("per-object boil filters with the prototype's parameters", () => {
    const filters = html.match(/<filter id="b-[\w-]+" class="boil"[^>]*>.*?<\/filter>/g) || [];
    expect(filters).toHaveLength(5); // the clutter does not boil, as in the prototype
    for (const f of filters) {
      expect(f).toContain('x="-10%" y="-10%" width="120%" height="120%"');
      expect(f).toContain('<feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="2" result="n"/>');
      expect(f).toContain('<feDisplacementMap in="SourceGraphic" in2="n" scale="2.8" xChannelSelector="R" yChannelSelector="G"/>');
    }
    for (const id of ["cup", "print", "sketchbook", "cat", "envelope"]) expect(html).toContain(`<g class="lift" filter="url(#b-${id})">`);
    expect(html).toContain('"boil":{"s":[2,7,13],"i":150}');
  });

  test("riso fills: offset 3px, multiply in light, normal at 0.85 in dark", () => {
    expect(count(/<g class="fills" transform="translate\(3 3\)">/g)).toBeGreaterThanOrEqual(5);
    expect(html).toContain(":root{color-scheme:light;--paper:#F1F3F0;--mat:#E3EAE5;--card:#FBFCFA;--grid:rgba(43,63,134,0.13);--line:#2B3F86;--accent1:#FF5DAE;--accent2:#FFD93D;--text:#22306A;--muted:#4E5B8E;--blend:multiply;--fill-op:1");
    expect(html).toMatch(/@media \(prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\)\{color-scheme:dark;--paper:#191C2E;[^}]*--blend:normal;--fill-op:0\.85\}\}/);
    expect(html).toContain(':root[data-theme="dark"]{color-scheme:dark;');
    expect(html).toContain(".fills{mix-blend-mode:var(--blend);opacity:var(--fill-op)}");
  });

  test("parts with when conditions: the cat sleeps when idle and purrs when selected; the envelope shows its status", () => {
    expect(html).toMatch(/<g class="w-idle">[^]*?z z<\/text><\/g>/);
    expect(html).toMatch(/<g class="w-sel">[^]*?prrr<\/text><\/g>/);
    expect(html).toContain(".w-sel{display:none}.obj.selected .w-sel{display:inline}.obj.selected .w-idle{display:none}");
    expect(html).toContain(">open</text>");
    expect(html).not.toMatch(/>closed<\/text>|>waitlist<\/text>/);
    for (const status of ["closed", "waitlist"] as const) {
      const p = clone(pia);
      p.links.commissions!.status = status;
      const out = renderPage(desk, p).html;
      expect(out).toContain(`>${status}</text>`);
      expect(out).not.toContain(">open</text>");
    }
  });

  test("a drawing that shows its status says it in its name, in the word its sign shows: the scene's own sign, or the renderer's where the scene has none; a drawing with no sign is named as before", () => {
    // the desk's envelope draws its own sign for each status
    for (const status of ["open", "waitlist", "closed"] as const) {
      const p = clone(pia);
      p.links.commissions!.status = status;
      const out = renderPage(desk, p).html;
      expect(out).toContain(`>${status}</text>`);
      expect(out).toMatch(new RegExp(`data-k="commissions"[^>]*aria-label="Envelope: Commissions, ${status}"`));
    }
    // the same envelope with its status parts taken out: the renderer draws its sign (.autotag), with the same word
    const plain = clone(desk);
    const envelope = plain.layers.find((l) => l.id === "envelope")!;
    envelope.parts = envelope.parts!.filter((p) => !p.when?.startsWith("status:"));
    for (const status of ["open", "waitlist", "closed"] as const) {
      const p = clone(pia);
      p.links.commissions!.status = status;
      const out = renderPage(plain, p).html;
      expect(out).toContain('<g class="autotag"');
      expect(out).toMatch(new RegExp(`data-k="commissions"[^>]*aria-label="Envelope: Commissions, ${status}"`));
    }
    // a drawing whose link has no status shows no sign, and its name is the template's alone
    expect(html).toMatch(/data-k="portfolio"[^>]*aria-label="Sketchbook: Portfolio"/);
    expect(count(/<g class="autotag"/g)).toBe(0);
    // a status the drawing draws no sign for: the envelope without its "closed" parts (the others
    // kept, so the renderer draws none of its own either), its link closed, says no word
    const unsigned = clone(desk);
    const env = unsigned.layers.find((l) => l.id === "envelope")!;
    env.parts = env.parts!.filter((p) => p.when !== "status:closed");
    const shut = clone(pia);
    shut.links.commissions!.status = "closed";
    const out = renderPage(unsigned, shut).html;
    expect(out).not.toContain(">closed</text>");
    expect(out).not.toContain('<g class="autotag"');
    expect(out).toMatch(/data-k="commissions"[^>]*aria-label="Envelope: Commissions"[ >]/);
  });

  test("hotspot rings and tap areas", () => {
    expect(count(/<ellipse class="ring" pathLength="1"/g)).toBe(5);
    expect(html).toContain('<ellipse class="ring" pathLength="1" cx="76" cy="68" rx="90" ry="62" transform="rotate(-3 76 68)"/>');
    expect(html).toContain('<g class="hits" aria-hidden="true">');
    expect(count(/<ellipse data-k="[^"]+" class="hit"/g)).toBe(5);
    expect(html).toContain(".obj.selected .ring{stroke-dashoffset:0}");
    expect(html).toContain(".obj:focus-visible .ring{stroke-dashoffset:0;stroke:var(--line);stroke-dasharray:.02 .014}");
  });

  test("tag panel, fallback list and footer", () => {
    expect(html).toContain('<section class="tag" aria-live="polite">\n<p class="hint" id="hint">Tap anything on my desk.</p>\n<div id="tb" hidden>');
    expect(html).toContain('<a class="btn" id="tbtn" href="#"></a>');
    const list = html.match(/<nav class="links" aria-labelledby="links-h">[^]*?<\/nav>/)?.[0] || "";
    expect(list).toContain('<h2 class="links-h" id="links-h">Or skip the desk</h2>');
    const items = [...list.matchAll(/<li><a href="([^"]+)" data-k="([^"]+)">([^<]+)/g)].map((m) => [m[2], m[3]!.trim(), m[1]]);
    expect(items).toEqual([
      ["portfolio", "Portfolio", "https://www.behance.net/piamorandi"],
      ["shop", "Print shop", "https://piamorandi.shop"],
      ["commissions", "Commissions", "mailto:studio@piamorandi.it"],
      ["social", "Instagram", "https://www.instagram.com/piamorandi"],
      ["newsletter", "Monthly letter", "https://piamorandi.substack.com"],
    ]);
    expect(html).toContain('<p class="foot">Demo page. The links are placeholders.</p>');
    expect(html).toContain("Demo only. On a live page this would open behance.net/piamorandi.");
    expect(html).toContain("Demo only. On a live page this would start an email to studio@piamorandi.it.");
  });

  test("the badge: a quiet line under the list, leading to the landing page at the public host (ADDRESS_PREFIX's) with the page's address, encoded for a query and a quoted attribute; none without it, and none on a demo page", () => {
    const foot = (page: PageDocument, demo = false) => /<p class="foot">.*<\/p>/.exec(renderPage(desk, page, { demo }).html)?.[0] ?? null;
    expect(foot({ ...clone(pia), badge: true })).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=pia">Made with Scena</a></p>`);
    expect(foot({ ...clone(pia), badge: true, handle: `a"b<c&d e/f?g#h` })).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=a%22b%3Cc%26d%20e%2Ff%3Fg%23h">Made with Scena</a></p>`);
    expect(foot({ ...clone(pia), badge: false })).toBeNull();
    expect(foot({ ...clone(pia), badge: true }, true)).toBe('<p class="foot">Demo page. The links are placeholders.</p>');
  });

  test("\"Report this page\" and \"Privacy\": at publish alone (the card's address given), after the badge or without it, the first to the report page for the page's address and the second to the Privacy page, both on the public host; no report link for a handle the rule does not pass, and neither in any other render", () => {
    const card = "https://scena.example/pia/00000000-0000-4000-8000-000000000000.png";
    const foot = (page: PageDocument, opts: RenderOptions) => /<p class="foot">.*<\/p>/.exec(renderPage(desk, page, opts).html)?.[0] ?? null;
    const report = `<a href="https://${ADDRESS_PREFIX}report/pia" rel="nofollow">Report this page</a>`;
    const privacy = `<a href="https://${ADDRESS_PREFIX}privacy">Privacy</a>`;
    expect(privacy).toBe('<a href="https://scena.example/privacy">Privacy</a>');
    expect(foot({ ...clone(pia), badge: true, handle: "pia" }, { fonts: "/fonts/", card })).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=pia">Made with Scena</a> · ${report} · ${privacy}</p>`);
    expect(foot({ ...clone(pia), badge: false, handle: "pia" }, { fonts: "/fonts/", card })).toBe(`<p class="foot">${report} · ${privacy}</p>`);
    // the report's address is written from a handle the handle rule passes, or not at all; the Privacy page's names nothing of the page
    for (const handle of [`a"b<c&d e/f?g#h`, "Pia", "../admin", "", "x"]) {
      expect(foot({ ...clone(pia), badge: false, handle }, { card }), handle).toBe(`<p class="foot">${privacy}</p>`);
      expect(foot({ ...clone(pia), badge: true, handle }, { card }), handle).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${encodeURIComponent(handle)}">Made with Scena</a> · ${privacy}</p>`);
    }
    // the studio's Preview, the demo, an export, the scene picker's cards: none
    for (const opts of [{}, { demo: true }, { fonts: "/fonts/" }, { demo: true, editorPreview: true, fonts: "https://app.example/fonts/" }, { selected: "shop" }] as RenderOptions[]) {
      const html = renderPage(desk, { ...clone(pia), badge: true, handle: "pia" }, opts).html;
      expect(html, JSON.stringify(opts)).not.toContain("Report this page");
      expect(html, JSON.stringify(opts)).not.toContain(">Privacy<");
      expect(html, JSON.stringify(opts)).not.toContain("/privacy");
    }
    // a published page with them stays within the page's budget
    expect(gzipSync(Buffer.from(renderPage(desk, { ...clone(pia), badge: true, handle: "pia" }, { fonts: "/fonts/", card }).html), { level: 9 }).length).toBeLessThanOrEqual(LIMITS.pageGzipBytes);
  });

  test("a published page says it has no icon, once, in its head, by an address that holds nothing and that its own policy allows, so that no browser looks for one at /favicon.ico; no other render does, an export among them, whose site may have an icon", () => {
    const NONE = '<link rel="icon" href="data:,">', published = renderPage(desk, pia, { fonts: "/fonts/", card: "https://scena.example/pia/00000000-0000-4000-8000-000000000000.png" }).html;
    expect(published.split(NONE)).toHaveLength(2);
    expect(published.indexOf(NONE)).toBeLessThan(published.indexOf("</head>"));
    expect(published).toContain("; img-src data:; ");
    for (const opts of [{}, { demo: true }, { fonts: "/fonts/" }, { fonts: "https://app.example/fonts/", demo: true, editorPreview: true }, { selected: "shop" }] as RenderOptions[]) expect(renderPage(desk, pia, opts).html, JSON.stringify(opts)).not.toMatch(/rel="[^"]*icon/);
  });

  test("the public host is written once, in ADDRESS_PREFIX (@scena/scene): the renderer's source names it nowhere of its own", () => {
    const host = ADDRESS_PREFIX.slice(0, -1);
    const src = join(here, "..", "src");
    const naming = readdirSync(src).filter((f) => readFileSync(join(src, f), "utf8").includes(host));
    expect(naming).toEqual([]);
  });

  test("reduced motion, mode and motion settings", () => {
    expect(html).toContain("@media (prefers-reduced-motion:reduce){.obj .lift,.ring,.btn,.toast{transition:none}}");
    const dark = renderPage(desk, { ...clone(pia), theme: { palette: "violet-lime", mode: "dark" }, motion: "off" }).html;
    expect(dark).toContain('<html lang="en" data-theme="dark" data-motion="off">');
    expect(dark).toContain("--line:#3B2A6B");
    expect(dark).toContain('"motion":"off"');
  });
});

describe("self-contained and secure", () => {
  test("one inline runtime, CSP hash matches, no external script", () => {
    expect(count(/<script/g)).toBe(2); // the JSON data block and the runtime
    expect(count(/<script[^>]*\ssrc=/g)).toBe(0);
    expect(count(/<link [^>]*rel="stylesheet"/g)).toBe(1); // only Google Fonts, as in the prototype
    const runtime = html.match(/<script>([^]*?)<\/script>/)![1]!;
    expect(runtime).toBe(RUNTIME_JS);
    expect(createHash("sha256").update(runtime, "utf8").digest("base64")).toBe(RUNTIME_SHA256);
    expect(html).toContain(`script-src 'sha256-${RUNTIME_SHA256}'`);
  });

  test("the runtime is in sync with its source and within 5 KB minified", async () => {
    const fresh = await buildRuntime({ write: false });
    expect(fresh.code, "src/runtime.generated.ts is stale; run pnpm gen").toBe(RUNTIME_JS);
    expect(RUNTIME_JS.length).toBeLessThanOrEqual(RUNTIME_BUDGET);
    expect(() => new Function(RUNTIME_JS)).not.toThrow();
    for (const feature of ["IntersectionObserver", "visibilitychange", "45e3", "hardwareConcurrency", "deviceMemory", "saveData", "requestAnimationFrame", "aria-pressed", "prefers-reduced-motion", "sendBeacon", VIEW_PATH, CLICK_PATH, TIMES_PATH, "largest-contentful-paint", "interactionId", "first-input"])
      expect(RUNTIME_JS, `runtime handles ${feature}`).toContain(feature);
  });

  test("page HTML stays within 60 KB compressed", () => {
    expect(gzipSync(Buffer.from(html), { level: 9 }).length).toBeLessThanOrEqual(LIMITS.pageGzipBytes);
  });

  test("user text is escaped everywhere", () => {
    const evil = '<img src=x onerror=alert(1)>"&\'';
    const p = clone(pia) as PageDocument;
    p.profile.displayName = evil;
    p.profile.bio = evil;
    p.links.portfolio!.title = evil;
    p.links.portfolio!.listLabel = evil;
    p.links.portfolio!.description = "</script><script>alert(1)</script>";
    p.links.shop!.url = "javascript:alert(1)";
    p.fallbackList.heading = evil;
    p.copy!.sceneLabel = evil;
    const out = renderPage(desk, p).html;
    expect(out).not.toMatch(/<img src=x/);
    expect(out).not.toMatch(/<\/script><script>alert/);
    expect(out).not.toContain("javascript:");
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;");
    expect(out).toContain("\\u003c/script\\u003e");
    expect((out.match(/<script/g) || []).length).toBe(2);
  });

  test("unsafe assets are skipped by the renderer, and a bad colour cannot break out of CSS", () => {
    const s = clone(desk) as SceneDocument;
    (s.assets["cat-lines"] as { src: string }).src = '<path d="M0 0" onclick="alert(1)"/><script>alert(1)</script>';
    const out = renderPage(s, pia);
    expect(out.html).not.toMatch(/onclick|<script>alert/);
    expect(out.warnings.some((w) => w.includes("cat-lines"))).toBe(true);
    const s2 = clone(desk);
    s2.theme.palettes[0]!.light.line = "red;}</style><script>alert(1)</script>";
    expect(renderPage(s2, pia).html).not.toContain("<script>alert");
  });

  test("the page's ids are its own: the list of them is what the renderer writes, and a drawing that uses one is left out", () => {
    // every id in the page outside the drawing is one a drawing may not use (PAGE_IDS), and no other is
    const figure = '<figure class="desk">', from = html.indexOf(figure), to = html.indexOf("</figure>", from);
    expect(from).toBeGreaterThan(0);
    const outside = html.slice(0, from) + html.slice(to);
    const ids = [...outside.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect([...ids].sort()).toEqual([...PAGE_IDS].sort());
    // a drawing that uses one is left out, with the reason: the page's own element is the only one with that id
    const s = clone(desk) as SceneDocument;
    (s.assets["cat-lines"] as { src: string }).src += '<text id="sd">{"links":{}}</text>';
    const out = renderPage(s, pia);
    expect(out.warnings).toEqual(['asset "cat-lines" skipped: uses the id "sd", which the page keeps for its own parts']);
    expect(out.html.split(' id="sd"')).toHaveLength(2);
  });
});

describe("rendering features", () => {
  test("raster parts render as <image> inside the object, boiled and multiplied", () => {
    const s = clone(desk) as SceneDocument;
    s.assets.plant ={ id: "plant", kind: "raster", url: png, width: 300, height: 400, bbox: { x: 0, y: 0, w: 300, h: 400 }, bytes: 70, sha256: "" };
    s.slots.push({ id: "plants", label: "Plant", objectId: "plant-layer", kind: "shop", defaults: { title: "Plants", description: "", cta: "Shop" }, a11yLabel: "{label}: {list}", optional: true });
    s.layers.push({ id: "plant-layer", type: "object", name: "Plant", slotId: "plants", transform: { x: 150, y: 100, rotate: 8, scale: 0.4 },
      parts: [{ asset: "plant", role: "lines" }], hotspot: { shape: "auto", pad: 12 }, effects: ["boil", "lift", "ring"] });
    const p = clone(pia);
    p.links.plants = { enabled: true, title: "Plants", description: "Prints", cta: "Shop", url: "https://example.com" };
    expect(validateScene(s)).toEqual([]);
    const out = renderPage(s, p).html;
    const g = out.match(/<g class="obj raster" data-k="plants"[^]*?<\/g><ellipse class="ring"[^>]*><\/g>/)?.[0];
    expect(g).toBeTruthy();
    expect(g).toContain('transform="translate(150 100) rotate(8)"');
    expect(g).toContain('<g class="lift" filter="url(#b-plant-layer)">');
    expect(g).toContain('<rect class="sticker"');
    expect(g).toMatch(/<g transform="scale\(0\.4\)"><image href="data:image\/png;base64,[^"]+" x="0" y="0" width="300" height="400" preserveAspectRatio="none"\/><\/g>/);
    expect(g).toMatch(/<ellipse class="ring" pathLength="1" cx="60" cy="80" rx="72" ry="92"/); // auto hotspot: scaled bbox plus padding
    expect(out).toContain(".raster>.lift,.raster>.art{mix-blend-mode:var(--blend)}");
    expect(out).toContain("img-src data:");
    (s.assets.plant as { url: string }).url = "https://evil.example/x.png";
    expect(renderPage(s, p).html).not.toContain("evil.example");
  });

  test("disabled links hide their object and list entry", () => {
    const p = clone(pia);
    p.links.newsletter!.enabled = false;
    const out = renderPage(desk, p).html;
    expect(out).not.toContain('data-k="newsletter"');
    expect((out.match(/class="obj/g) || []).length).toBe(4);
  });

  test("links not placed (docs/adr/0028-switching-scene.md): last in the plain list, in their order, as any row; one that is off is not on the page; nothing else of the page changes", () => {
    const list = (out: string) => [...out.matchAll(/<li><a href="([^"]*)" data-k="([^"]*)">(.*?)<\/a><\/li>/g)].map((m) => m.slice(1, 4));
    const page = piaWithMore(), out = renderPage(desk, page).html, plain = renderPage(desk, pia).html;
    const more = [["https://zines.example/pia", "shop-2", "Zines"], ["https://murals.example/pia", "murals", 'Walls <span class="ls">· waitlist</span>']];
    expect(list(out)).toEqual([...list(plain), ...more]);
    // the runtime has their entries, for a click on a row and a demo's words, with no words that are nowhere on the page
    const data = JSON.parse(dataBlock(out)), before = JSON.parse(dataBlock(plain));
    expect(data).toEqual({ ...before, links: { ...before.links, "shop-2": { t: "Zines", d: "", c: "", u: "https://zines.example/pia" }, murals: { t: "Walls", d: "", c: "", u: "https://murals.example/pia" } } });
    expect(JSON.parse(dataBlock(renderPage(desk, page, { demo: true }).html)).links.murals.m).toBe("Demo only. On a live page this would open murals.example/pia.");
    for (const kept of ["Talks", "talks.example", "in a few words", "Open Zines", "One wall a year", "pinboard"]) expect(out, kept).not.toContain(kept);
    // the page is the page without them, but for the rows and the entries
    const without = (html: string) => html.replace(/<li>.*<\/li>\n?/g, "").replace(dataBlock(html), "");
    expect(without(out)).toBe(without(plain));
  });

  test("links not placed are nowhere on a page whose plain list is off, and are the whole list where every drawing's link is", () => {
    const page = piaWithMore();
    page.fallbackList.show = false;
    expect(renderPage(desk, page).html).toBe(renderPage(desk, { ...clone(pia), fallbackList: page.fallbackList }).html);
    page.fallbackList.show = true;
    for (const l of Object.values(page.links)) l.enabled = false;
    expect(shownLinks(desk, page).map((l) => [l.id, l.slot, l.list, l.status])).toEqual([["shop-2", null, "Zines", null], ["murals", null, "Walls", "waitlist"]]);
    expect(renderPage(desk, page).html).toContain('<nav class="links"');
  });

  test("a link not placed is held to the safe addresses and escaped, as a drawing's is", () => {
    const page = piaWithMore();
    Object.assign(page.notPlaced![0]!, { url: "javascript:alert(1)", title: '<img src=x onerror="alert(1)">' });
    page.notPlaced![1]!.url = "http://murals.example/pia";
    const out = renderPage(desk, page).html;
    expect(out).toContain('<li><a href="#" data-k="shop-2">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</a></li>');
    expect(out).toContain('<a href="https://murals.example/pia" data-k="murals">');
    expect(out).not.toContain("javascript:");
    expect(dataBlock(out)).not.toContain("<img");
  });

  test("studio canvas mode: scoped CSS, editor attributes, no runtime", () => {
    const p = renderParts(desk, pia, { editor: true, scope: ".stage", idPrefix: "ed-", selected: "newsletter" });
    expect(p.css.startsWith(".stage{color-scheme:light;")).toBe(true);
    expect(p.css).toContain(".stage .obj.selected .ring{stroke-dashoffset:0}");
    expect(p.svg).toContain('data-layer="clutter" role="button" tabindex="0" aria-label="Drawing: Desk clutter"');
    expect(p.svg).toMatch(/<g class="obj selected" data-k="newsletter" data-layer="cat"[^>]*aria-pressed="true"/);
    expect(p.svg).toContain('filter id="ed-b-cat"');
    expect(p.panel).toContain('<h2 id="ed-tt">Biscotto</h2>');
    expect(p.svg).not.toContain('class="hits"');
  });

  test("the id prefix reaches the markup with safe characters only", () => {
    // The studio builds a thumbnail's prefix from a layer id, so the prefix is not trusted either.
    const hostile = 'th-x"><img src=x onerror=alert(1)>-', safe = "th-x___img_src_x_onerror_alert_1__-";
    for (const scope of ["object", "scene"] as const) {
      const scene = clone(desk);
      scene.effects!.boil!.scope = scope; // scene-wide boil puts a prefixed filter id in every render
      const p = renderParts(scene, pia, { idPrefix: hostile, selected: "newsletter" });
      const all = [p.svg, p.header, p.panel, p.list, p.foot].join("\n");
      expect(all).not.toContain("<img");
      expect(all).not.toContain("onerror=");
      expect(all).not.toContain(hostile);
      expect(p.svg).toContain(scope === "scene" ? `<filter id="${safe}boil"` : `<filter id="${safe}b-cat"`);
      expect(p.panel).toContain(`id="${safe}hint"`);
      expect(p.list).toContain(`id="${safe}links-h"`);
      // the caller is told, because the ids are no longer the ones it asked for
      expect(p.warnings.filter((w) => w.startsWith("idPrefix "))).toEqual([`idPrefix ${JSON.stringify(hostile)} was written as "${safe}": use letters, digits, - and _ only`]);
    }
    expect(renderParts(desk, pia, { idPrefix: "ed-" }).warnings).toEqual(renderParts(desk, pia).warnings);
  });

  test("the presenter motion override reaches the runtime data and CSS only when asked", () => {
    expect(html).not.toContain('"force":1');
    const forced = renderPage(desk, pia, { demo: true, forceMotion: true }).html;
    expect(forced).toContain('"force":1');
    expect(forced).not.toContain("prefers-reduced-motion:reduce){");
  });

  test("the studio preview's flag reaches the runtime data only when asked, and changes nothing else", () => {
    // without the option the data block has the keys it always had, and no other
    for (const p of [html, renderPage(desk, pia).html, renderPage(desk, pia, { forceMotion: true }).html]) {
      expect(Object.keys(JSON.parse(dataBlock(p)))).not.toContain("ed");
    }
    expect(Object.keys(JSON.parse(dataBlock(html)))).toEqual(["links", "boil", "motion", "demo"]);
    // with it, the flag is the one difference in the whole page
    const preview = renderPage(desk, pia, { demo: true, editorPreview: true }).html;
    expect(JSON.parse(dataBlock(preview))).toEqual({ ...JSON.parse(dataBlock(html)), ed: 1 });
    expect(preview.replace(dataBlock(preview), "")).toBe(html.replace(dataBlock(html), ""));
    // What the runtime does with the flag is checked in a browser, where it runs: a page without
    // it posts nothing and does not scroll itself (tools/verify-runtime.ts). Nothing here reads
    // the minified text, which is the minifier's to write as it likes.
  });

  test("a publish's ids (RenderOptions.ids) reach the runtime data, after the keys it had, and the page's own policy lets it send to its own origin; nothing else of the page changes, and no other render carries either", () => {
    const ids = { page: "6f1d2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b", revision: "11111111-2222-4333-8444-555555555555" };
    const page: PageDocument = { ...clone(pia), badge: true, handle: "pia" };
    const publish: RenderOptions = { fonts: "/fonts/", card: `https://scena.example/pia/${ids.revision}.png` };
    const without = renderPage(desk, page, publish).html, published = renderPage(desk, page, { ...publish, ids }).html;
    expect(JSON.parse(dataBlock(published))).toEqual({ ...JSON.parse(dataBlock(without)), p: ids.page, r: ids.revision });
    expect(Object.keys(JSON.parse(dataBlock(published))).slice(-2)).toEqual(["p", "r"]);
    const policy = (h: string) => /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(h)![1]!;
    expect(policy(published)).toBe(policy(without).replace("img-src data:; ", "img-src data:; connect-src 'self'; "));
    expect(policy(published)).toContain("; img-src data:; connect-src 'self'; base-uri 'none'; ");
    expect(published.replace(dataBlock(published), "").replace(policy(published), "")).toBe(without.replace(dataBlock(without), "").replace(policy(without), ""));
    // the studio's canvas, its Preview, the scene picker's cards, the demo pages, an export, the web app's studio, a publish without them
    const parts = renderParts(desk, page, { editor: true, scope: ".stage", idPrefix: "ed-" });
    expect(Object.keys(JSON.parse(parts.data))).toEqual(["links", "boil", "motion", "demo"]);
    for (const opts of [{}, { demo: true }, { demo: true, editorPreview: true, forceMotion: true }, { demo: true, selected: "shop" }, { fonts: "https://app.example/fonts/", demo: true, editorPreview: true }, { fonts: "/fonts/" }, publish] as RenderOptions[]) {
      const h = renderPage(desk, page, opts).html;
      expect(Object.keys(JSON.parse(dataBlock(h))), JSON.stringify(opts)).not.toContain("p");
      expect(Object.keys(JSON.parse(dataBlock(h))), JSON.stringify(opts)).not.toContain("r");
      expect(policy(h), JSON.stringify(opts)).not.toContain("connect-src");
    }
    // the demo page as built (pnpm parity holds it to the prototype's) is the render above without options but demo
    expect(html).not.toContain("connect-src");
  });
});

describe("frame-flip animation", () => {
  // Gives a drawing's still parts n frames: copies of the art with their own ids.
  function withFrames(s: SceneDocument, layerId: string, extra: Partial<Part> = {}, n = 3): SceneDocument {
    const layer = s.layers.find((l) => l.id === layerId)!;
    for (const p of (layer.parts || []).filter((p) => !p.when)) {
      const ids = [p.asset];
      for (let i = 2; i <= n; i++) {
        const id = `${p.asset}-f${i}`;
        s.assets[id] = { ...clone(s.assets[p.asset]!), id };
        ids.push(id);
      }
      Object.assign(p, { frames: ids, ...extra });
    }
    return s;
  }
  // one drawing per play mode, plus a decoration
  const animated = (): SceneDocument => {
    const s = clone(desk);
    withFrames(s, "cup", { play: "always" });
    withFrames(s, "print", { play: "hover", fps: 8 }, 2);
    withFrames(s, "sketchbook", { play: "selected", fps: 4 }, 4);
    withFrames(s, "envelope", { play: "once-on-tap", fps: 12 });
    const clutter = s.layers.find((l) => l.id === "clutter")!;
    clutter.parts = [{ asset: "clutter", role: "lines", frames: ["clutter", "clutter-f2"] }];
    delete clutter.asset;
    s.assets["clutter-f2"] = { ...clone(s.assets.clutter!), id: "clutter-f2" };
    return s;
  };
  const scene = animated();
  const out = renderPage(scene, pia, { demo: true }).html;

  test("snapshot: a frame-animated drawing in each play mode", async () => {
    expect(validateScene(scene)).toEqual([]);
    await expect(stored(out)).toMatchFileSnapshot("./__snapshots__/frames.html");
  });

  test("frames stack inside the drawing; one shows at a time, by CSS", () => {
    expect(out).toContain('<g class="frs frl fr-all n3 fps6"><g class="fr">');
    expect(out).toContain('<g class="frs frl fr-hov n2 fps8">');
    expect(out).toContain('<g class="frs frl fr-sel n4 fps4">');
    expect(out).toContain('<g class="frs fro fr-tap n3 fps12">');
    expect((out.match(/<g class="fr">/g) || []).length).toBe(3 * 2 + 2 * 2 + 4 * 2 + 3 * 2 + 2);
    expect(out).toContain(".fr{opacity:0}.fr:first-child{opacity:1}");
    expect(out).toContain(".fps4{--fd:250ms}.fps6{--fd:167ms}.fps8{--fd:125ms}.fps12{--fd:83ms}");
    expect(out).toContain("@keyframes fr3{0%{opacity:1}33.333%,to{opacity:0}}.fr-all.n3>.fr{animation-name:fr3;animation-duration:calc(var(--fd)*3);animation-timing-function:step-end;animation-iteration-count:infinite}");
    expect(out).toContain(".obj:hover .fr-hov.n2>.fr,.obj.hov .fr-hov.n2>.fr,.obj:focus-visible .fr-hov.n2>.fr{animation-name:fr2");
    expect(out).toContain(".obj.selected .fr-sel.n4>.fr{animation-name:fr4");
    expect(out).toContain(".frl>.fr:nth-last-child(1){animation-delay:calc(var(--fd)*-1.5)}");
    expect(out).toContain(".frl>.fr:nth-last-child(4){animation-delay:calc(var(--fd)*-4.5)}");
    expect(out).toContain(".obj.selected .fro.play>.fr{animation-name:frw;animation-duration:var(--fd);animation-timing-function:step-end;animation-fill-mode:forwards}.obj.selected .fro.play>.fr:last-child{animation-name:frh}");
    // flips change opacity only: nothing in the frame rules moves or resizes anything
    const frameRules = out.slice(out.indexOf(".fr{opacity:0}"), out.indexOf("</style>"));
    expect(frameRules).not.toMatch(/transform|width|height|display|visibility|left|top/);
  });

  test("frame 1 holds for reduced motion, motion off, Save-Data and while paused", () => {
    expect(out).toContain("@media (prefers-reduced-motion:reduce){.fr{animation:none!important}}");
    expect(out).toContain(':root[data-motion="off"] .fr,:root[data-fr="off"] .fr{animation:none!important}');
    expect(out).toContain(':root[data-motion="reduced"] .fr-all>.fr{animation:none!important}');
    expect(out).toContain(':root[data-fr="paused"] .fr{animation-play-state:paused!important}');
    expect(renderPage(scene, pia, { forceMotion: true }).html).not.toContain("prefers-reduced-motion:reduce){.fr");
    expect(RUNTIME_JS).toContain(".fro");
    expect(RUNTIME_JS).toContain(".frs");
  });

  test("animated parts skip the boil filter; still parts and opted-in frames keep it", () => {
    // the cup's parts are all animated: no filter at all, but the lift and the ring stay
    expect(out).not.toContain('filter id="b-cup"');
    expect(out).toMatch(/data-k="social"[^>]*><g class="lift"><g class="fills" transform="translate\(3 3\)"><g class="frs/);
    expect(out).toMatch(/data-k="social"[^]*?<ellipse class="ring"/);
    // the cat is not animated and boils as before
    expect(out).toContain('<g class="lift" filter="url(#b-cat)">');
    // a drawing with a still part keeps the filter on that part only
    const mixed = clone(desk);
    const cat = mixed.layers.find((l) => l.id === "cat")!;
    mixed.assets["cat-lines-f2"] = { ...clone(mixed.assets["cat-lines"]!), id: "cat-lines-f2" };
    cat.parts!.find((p) => p.asset === "cat-lines")!.frames = ["cat-lines", "cat-lines-f2"];
    const m = renderPage(mixed, pia).html;
    expect(m).toMatch(/<g class="lift"><g filter="url\(#b-cat\)"><g class="fills"[^]*?<\/g><\/g><g class="frs frl fr-all n2 fps6">/);
    expect(m).toContain('filter id="b-cat"');
    // boil: true puts the frames back under the filter
    cat.parts!.find((p) => p.asset === "cat-lines")!.boil = true;
    expect(renderPage(mixed, pia).html).toContain('<g class="lift" filter="url(#b-cat)">');
  });

  test("once-on-tap is armed when rendered selected (the studio canvas); otherwise the runtime arms it", () => {
    expect(out).not.toContain("fr-tap n3 fps12 play");
    const p = renderParts(scene, pia, { editor: true, scope: ".stage", idPrefix: "ed-", selected: "commissions" });
    expect(p.svg).toContain('<g class="frs fro fr-tap n3 fps12 play">');
    expect(p.css).toContain('.stage[data-fr="off"] .fr{animation:none!important}');
    expect(p.css).toContain(".stage .obj.selected .fro.play>.fr{animation-name:frw");
  });

  test("raster frames work like vector frames", () => {
    const s = clone(desk) as SceneDocument;
    for (const id of ["leaf-1", "leaf-2"]) s.assets[id] = { id, kind: "raster", url: png, width: 40, height: 60, bbox: { x: 0, y: 0, w: 40, h: 60 }, bytes: 70, sha256: "" };
    s.layers.push({ id: "leaf", type: "decor", parts: [{ asset: "leaf-1", role: "lines", frames: ["leaf-1", "leaf-2"], fps: 2 }], transform: { x: 10, y: 10 }, effects: ["boil"] });
    expect(validateScene(s)).toEqual([]);
    const h = renderPage(s, pia).html;
    expect(h).toMatch(/<g class="decor raster" aria-hidden="true" transform="translate\(10 10\)"><g class="art"><rect class="sticker"[^>]*\/><g class="frs frl fr-all n2 fps2"><g class="fr"><image /);
    expect(h).not.toContain('filter id="b-leaf"');
  });

  test("scenes without frames get no frame CSS", () => {
    expect(html).not.toContain(".fr{");
    expect(html).not.toContain("--fd");
  });
});

describe("board, typeface and lettering (ADR 0003)", () => {
  const raster = (id: string, w = 600, h = 660) => ({ id, kind: "raster" as const, url: png, width: w, height: h, bbox: { x: 0, y: 0, w, h }, bytes: 70, sha256: "" });
  const letteringSrc = '<path class="stroke-accent2" fill="none" stroke-width="7" stroke-linecap="round" d="M14 106 C 70 99, 140 112, 206 101"/><path class="ink" stroke-width="9" d="M24 96 C 25 72, 22 42, 25 14"/><circle class="role-accent1" cx="99" cy="34" r="6.5"/>';

  /** Replace the mat: the generated mat and grid go, a paper texture fills the mat's shape; vector lettering; Caveat. */
  function replaced(): SceneDocument {
    const s = clone(desk);
    s.layers = s.layers.filter((l) => l.type !== "background");
    delete s.assets.mat; delete s.assets["grid-24"];
    s.assets.paper = raster("paper");
    s.layers.unshift({ id: "paper", type: "background", name: "Paper", asset: "paper", fit: "cover", clip: true });
    s.assets.pia = { id: "pia", kind: "svg-inline", src: letteringSrc, width: 202, height: 102, bbox: { x: 9, y: 9, w: 202, h: 102 }, bytes: letteringSrc.length, sha256: "", colorRoles: ["line", "accent1", "accent2"], nodeCount: 3 };
    s.header = { lettering: { asset: "pia" } };
    s.theme.font = { family: "Caveat", weights: [400, 600, 700], fallback: `"Segoe Print", "Bradley Hand", cursive` };
    return s;
  }
  /** Over the mat: the drawn desk top on the cutting mat, a dark variant for a texture, raster lettering, tilt off. */
  function over(): SceneDocument {
    const s = clone(desk);
    const top = BACKGROUND_SAMPLES[0]!;
    Object.assign(s.assets, clone(top.assets));
    s.layers.splice(2, 0, clone(top.layer));
    s.assets.grain = raster("grain", 400, 400);
    s.assets["grain-dark"] = raster("grain-dark", 400, 400);
    s.layers.splice(3, 0, { id: "grain", type: "background", asset: "grain", assetDark: "grain-dark", fit: "contain" });
    s.assets.sig = raster("sig", 660, 354);
    s.header = { lettering: { asset: "sig", maxWidth: 60, tilt: false } };
    return s;
  }
  const A = renderPage(replaced(), pia).html, B = renderPage(over(), pia).html;

  test("snapshots: an uploaded background in both placements, lettering in vector and raster", async () => {
    expect(validateScene(replaced())).toEqual([]);
    expect(validateScene(over())).toEqual([]);
    await expect(stored(A)).toMatchFileSnapshot("./__snapshots__/board-replace.html");
    await expect(stored(B)).toMatchFileSnapshot("./__snapshots__/board-over.html");
  });

  test("a fitted background fills the mat's shape, clipped to it, and never boils", () => {
    // cover: 600 x 660 into the 388 x 428 mat box, centred
    expect(A).toContain('<clipPath id="bg-clip"><rect x="6" y="6" width="388" height="428" rx="18"/></clipPath>');
    expect(A).toMatch(/<g class="bg" aria-hidden="true" clip-path="url\(#bg-clip\)"><g transform="translate\(5\.45 6\) scale\(0\.6485\)"><rect class="bg-base" x="0" y="0" width="600" height="660"\/><g class="bgr"><image /);
    expect(A).not.toContain('<rect class="mat"');
    expect(A).not.toContain('filter id="b-paper"');
    // over: the drawn desk top keeps its riso fills offset, on the cutting mat, contained
    expect(B).toContain('<rect class="mat" x="6" y="6" width="388" height="428" rx="18"/>');
    expect(B).toMatch(/<g class="bg" aria-hidden="true" clip-path="url\(#bg-clip\)"><g transform="translate\(6 6\.6\) scale\(0\.97\)"><g class="fills" transform="translate\(3 3\)">/);
    expect(B.indexOf('class="grid"')).toBeLessThan(B.indexOf('class="bg"'));
    expect(B.indexOf('class="bg"')).toBeLessThan(B.indexOf('data-k="social"'));
  });

  test("dark mode: a dark variant swaps in; a raster without one is multiplied onto the dark mat", () => {
    expect(B).toMatch(/<g class="bg" aria-hidden="true"><g class="w-light" transform="[^"]+"><image [^>]+\/><\/g><g class="w-dark" transform="[^"]+"><image /);
    expect(B).not.toMatch(/class="bg-base"[^]*?href="[^"]*" x="0" y="0" width="400" height="400"/);
    expect(A).toContain('.bg-base{display:none;fill:var(--mat)}@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .bg-base{display:inline}}:root[data-theme="dark"] .bg-base{display:inline}');
    expect(A).toContain(':root[data-theme="dark"] .bgr{mix-blend-mode:multiply;opacity:var(--fill-op)}');
  });

  test("vector lettering replaces the visible name, with a riso shadow; the name stays for screen readers", () => {
    expect(A).toContain('<h1 class="name lettered"><span class="vh">Pia Morandi</span><span class="lettering" aria-hidden="true"><svg class="lt lt-sh" viewBox="9 9 202 102" focusable="false">');
    expect((A.match(/<svg class="lt/g) || []).length).toBe(2);
    // the shadow reuses the ink copy's art, so the drawing is in the page once
    expect(A).toContain('<svg class="lt lt-sh" viewBox="9 9 202 102" focusable="false"><use href="#lt-art"/></svg><svg class="lt" viewBox="9 9 202 102" focusable="false"><g id="lt-art">');
    expect((A.match(/d="M14 106 C 70 99, 140 112, 206 101"/g) || []).length).toBe(1);
    expect(A).toContain("<title>Pia Morandi, illustrator</title>"); // the typed name and SEO title are untouched
    expect(A).toContain(".lt-sh{transform:translate(3px,3px);--line:var(--accent1);--accent2:var(--accent1)");
    expect(A).toContain(".lettering{display:grid;width:min(85%,14.85rem)}");
    expect(A).toContain(".vh{position:absolute;width:1px;height:1px;");
    // the panel and the plain list are unchanged
    expect(A).toContain('<h2 class="links-h" id="links-h">Or skip the desk</h2>');
  });

  test("raster lettering: one copy on a dark-mode sticker, no shadow; tilt can be turned off", () => {
    expect(B).toMatch(/<h1 class="name lettered flat"><span class="vh">Pia Morandi<\/span><span class="lettering" aria-hidden="true"><svg class="lt" viewBox="0 0 660 354" focusable="false"><rect class="sticker" [^>]+\/><image /);
    expect(B).not.toContain("lt-sh\"");
    expect(B).toContain(".name.flat{transform:none}");
    expect(B).toContain(".lettering{display:grid;width:min(60%,13.98rem)}");
  });

  test("a curated typeface: its font link, weights and the name's size factor; Shantell needs nothing", () => {
    expect(A).toContain('<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@400;600;700&amp;display=swap" rel="stylesheet">');
    expect(A).toContain('--font:"Caveat", "Segoe Print", "Bradley Hand", cursive');
    // the base rules are written from the face: Caveat's size factor and weights replace Shantell's
    expect(A).toContain("body{font-size-adjust:0.51}.name,.art-text{font-size-adjust:none}");
    expect(A).toContain(".name{margin:0;font-size:clamp(3.25rem,15vw,4.38rem);font-weight:700;");
    expect(A).toContain(".tag h2{margin:0;font-size:1.45rem;font-weight:700;");
    expect(A).toContain(".links a{display:block;padding:.75rem .1rem;border-bottom:2px dashed var(--grid);color:var(--text);font-weight:600;");
    expect(A).not.toContain("font-weight:800");
    expect(B).not.toContain("font-size-adjust");
    expect(html).not.toMatch(/font-size-adjust|\.bg-base|\.lettering|bg-clip/);
  });
});

describe("a notice (renderNotice): a page of the site's own in a scene's look", () => {
  const notice: Notice = {
    heading: "No page <here> & there", text: "Nothing \"lives\" here.", button: { label: "Make a page of your own", href: "https://app.scena.example/" },
    foot: "Scena. An illustrated page for your links.", drawing: { layer: "cat", box: { x: 30, y: 296, w: 190, h: 118 } },
  };
  const page = renderNotice(desk, notice, { fonts: "/fonts/" });
  const svg = page.slice(page.indexOf("<svg"), page.indexOf("</svg>") + 6);

  test("the words, escaped, as the page's name, bio, button and foot line, with no script and a policy that allows none", () => {
    expect(page).toContain("<title>No page &lt;here&gt; &amp; there</title>");
    expect(page).toContain('<h1 class="name">No page &lt;here&gt; &amp; there</h1>\n<p class="bio">Nothing &quot;lives&quot; here.</p>\n<a class="btn" href="https://app.scena.example/">Make a page of your own</a>\n<p class="foot">Scena. An illustrated page for your links.</p>');
    expect(page).not.toContain("<script");
    expect(page).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'">`);
    // the scene's own palette, light or dark by the reader's system
    expect(page).toContain('<html lang="en">\n');
    expect(page).toContain('<meta name="theme-color" content="#F1F3F0" media="(prefers-color-scheme: light)">');
    // nothing of the scene's sample page
    expect(page).not.toMatch(/Pia|Morandi|behance/i);
  });

  test("the button leads only where a page's link may: an https address, an http one made https, and nowhere for anything else", () => {
    const href = (h: string) => /<a class="btn" href="([^"]*)">/.exec(renderNotice(desk, { ...notice, button: { ...notice.button, href: h } }))?.[1];
    expect(href("https://app.scena.example/")).toBe("https://app.scena.example/");
    expect(href("http://app.scena.example/")).toBe("https://app.scena.example/");
    for (const h of ["javascript:alert(1)", "data:text/html,x", "\"><script>", ""]) expect(href(h), h).toBe("#");
  });

  test("its typeface from the files' place, Latin preloaded; without one, linked from Google as a page is", () => {
    const latin = fontFile(DEFAULT_TYPEFACE, DEFAULT_TYPEFACE.files[0]!);
    expect(page).toContain(`<link rel="preload" href="/fonts/${latin}" as="font" type="font/woff2" crossorigin>`);
    expect(page.match(/rel="preload"/g)).toHaveLength(1);
    expect(page).toContain(`src:url("/fonts/${latin}") format("woff2")`);
    expect(renderNotice(desk, notice)).toContain('<link href="https://fonts.googleapis.com/css2?family=Shantell+Sans:wght@400;600;800&amp;display=swap" rel="stylesheet">');
  });

  test("one drawing, still and hidden from screen readers, as decoration: it opens nothing, its selected parts stay hidden, the box of the board around it is the picture", () => {
    expect(page).toContain(`<div class="lone" aria-hidden="true"><svg viewBox="0 0 190 118" role="group" aria-label="Cat">`);
    expect(svg).toContain('<g class="decor" aria-hidden="true" transform="translate(8 10)"><g class="art" filter="url(#b-cat)">');
    expect(svg).not.toMatch(/role="button"|tabindex|data-k|class="hits"|class="ring"/);
    // the cat's own parts, and none of another drawing's
    const art = (id: string) => { const a = desk.assets[id]; return a?.kind === "svg-inline" ? a.src : `no drawing ${id}`; };
    for (const part of ["cat-fills", "cat-lines", "cat-idle"]) expect(svg).toContain(art(part));
    for (const other of ["envelope-lines", "sketchbook-lines", "cup-lines"]) expect(svg).not.toContain(art(other));
    expect(svg).toContain('<g class="w-sel">');
    expect(page).toContain(".w-sel{display:none}");
    // the layout: the drawing first and 13rem wide, the heading at the smallest size a name takes
    expect(page).toContain(".lone{width:13rem;margin:0 0 1.75rem -.25rem}");
    expect(page).toContain(".name{font-size:2.6rem}.bio{max-width:30ch;margin:1.3rem 0 1.75rem}");
    expect(() => renderNotice(desk, { ...notice, drawing: { ...notice.drawing, layer: "dog" } })).toThrow(/no layer "dog"/);
  });

  test("the heading is set at the scene's face's own size for a name", () => {
    const caveat = clone(desk);
    caveat.theme.font = faceFont(typeface("Caveat")!);
    expect(renderNotice(caveat, notice, { fonts: "/fonts/" })).toContain(".name{font-size:3.25rem}");
  });
});
