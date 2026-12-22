// The checks of tools/verify-web.ts for the Privacy and Terms pages and the links to them (item 12a,
// sheets V and W; docs/adr/0017-legal-and-privacy.md), on any server, with sign-in or without:
// each page at 1440 and 375 px, light and dark, with its words as legal/texts.ts has them, its look
// (the shell's wide card, the date close under the title, "In short" in its box, the headings at
// /admin's weight, the text in the second text colour), nothing off the side, nothing asked of any
// other origin, no error and no cookie; the footer's two links under each of the app's own pages a
// visitor reaches without an account (sign-in, the confirm page, /admin and an
// address with nothing at it, both "Page not found", and the two pages themselves), under the card
// and under the way back, centred, in the third text colour and underlined, each followed to where
// it says (the landing page's own footer is in tools/landing-checks.ts); and, where the server has
// sign-in, the agreement under sign-in's button. The report page's
// footer and /admin's for the admin are checked where those pages are (tools/takedown-checks.ts); a
// published page's "Privacy", followed through the Worker, there too.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PRIVACY, TERMS, detailWords, type LegalText, type Words } from "../apps/web/legal/texts.ts";
import type { Browser, Page } from "./cdp.ts";
import { input, originOf, settled } from "./checks.ts";

type Check = (label: string, ok: boolean, detail?: unknown) => void;

/**
 * The footer under the card, as a visitor sees it: its links' words and addresses, whether it comes
 * after the card in the document and under it on the screen, under the way back where there is one,
 * centred under the card, its type and colour (the third text colour), underlined, and whole on the
 * screen. Null when there is none.
 */
export interface LegalLinks { links: [string, string][]; after: boolean; under: boolean; afterBack: boolean | null; centred: boolean; size: string; muted: boolean; underline: boolean; inside: boolean }
export const LEGAL_LINKS_NOW = `(() => { const f = document.querySelector('[data-ui="legal-links"]'), main = document.querySelector("main"); if (!f || !main) return null;
  const card = main.querySelector(":scope > div"), back = f.parentElement.querySelector(":scope > a");
  const probe = document.createElement("span"); probe.style.color = "var(--ui-text-3)"; main.append(probe); const text3 = getComputedStyle(probe).color; probe.remove();
  const r = f.getBoundingClientRect(), c = card.getBoundingClientRect(), a = [...f.querySelectorAll("a")], s = getComputedStyle(a[0] || f);
  return { links: a.map((l) => [l.textContent, l.getAttribute("href")]), after: !!(card.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING), under: r.top >= c.bottom,
    afterBack: back ? back.getBoundingClientRect().bottom <= r.top : null, centred: Math.abs((r.left + r.right) / 2 - (c.left + c.right) / 2) <= 1,
    size: getComputedStyle(f).fontSize + "/" + getComputedStyle(f).lineHeight, muted: a.every((l) => getComputedStyle(l).color === text3),
    underline: a.every((l) => getComputedStyle(l).textDecorationLine.includes("underline")), inside: r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }; })()`;
/** The footer as it should be: Terms, then Privacy, to the two pages. */
export const LEGAL_LINKS: [string, string][] = [["Terms", "/terms"], ["Privacy", "/privacy"]];
export const footerAsDrawn = (f: LegalLinks | null, back: boolean) => !!f && JSON.stringify(f.links) === JSON.stringify(LEGAL_LINKS) && f.after && f.under
  && f.afterBack === (back ? true : null) && f.centred && f.size === "13px/20px" && f.muted && f.underline && f.inside;

/** A page's words, as legal/texts.ts gives them: the title, the date's line, "In short" and its three, then each heading, paragraph and list item, the operator's details as the pages say them. */
const say = (w: Words) => (typeof w === "string" ? w : w.map((p) => (typeof p === "string" ? p : detailWords(p.detail))).join(""));
const wordsOf = (t: LegalText) => [t.title, `Last updated on ${t.updated}.`, "In short", ...t.short,
  ...t.sections.flatMap((s) => [s.heading, ...s.body.flatMap((b) => (typeof b === "object" && "list" in b ? b.list.map(say) : [say(b)]))])];

/**
 * A legal page as a visitor sees it: the card's words, in order; its width; the title's size and
 * weight; the date's line, its size and colour, and how far under the title; "In short" in its box
 * (the field's colour behind it, a hairline around it, the radius of 8); the headings' size, weight
 * and colour; the text's size and colour; and whether anything runs off the screen.
 */
const LEGAL_PAGE_NOW = `(() => { const main = document.querySelector("main"), card = main && main.querySelector(":scope > div"); if (!card) return null;
  const colour = (v) => { const p = document.createElement("span"); p.style.color = v; main.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const back = (v) => { const p = document.createElement("span"); p.style.backgroundColor = v; main.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; };
  const [h1, date] = [card.querySelector("h1"), card.querySelector("h1 + p")], box = card.querySelector("h1 + p + div"), heads = [...card.querySelectorAll("h1 + p + div + div > h2")], text = [...card.querySelectorAll("h1 + p + div + div > :is(p, ul)")];
  const s = (e) => getComputedStyle(e), type = (e) => s(e).fontSize + "/" + s(e).lineHeight + " " + s(e).fontWeight;
  return { words: [...card.querySelectorAll("h1, h2, p, li")].map((e) => e.textContent), card: Math.round(card.getBoundingClientRect().width), title: type(h1),
    date: { type: type(date), muted: s(date).color === colour("var(--ui-text-3)"), gap: Math.round(date.getBoundingClientRect().top - h1.getBoundingClientRect().bottom) },
    box: { field: s(box).backgroundColor === back("var(--ui-field)"), line: s(box).borderTopWidth + " " + (s(box).borderTopColor === colour("var(--ui-line)")), radius: s(box).borderTopLeftRadius, label: type(box.querySelector("h2")),
      items: [...box.querySelectorAll("li")].every((li) => s(li).color === colour("var(--ui-text)")) },
    heads: [...new Set(heads.map((h) => type(h) + " " + (s(h).color === colour("var(--ui-text)"))))], text: [...new Set(text.flatMap((e) => (e.matches("ul") ? [...e.querySelectorAll("li")] : [e])).map((e) => s(e).fontSize + "/" + s(e).lineHeight + " " + (s(e).color === colour("var(--ui-text-2)"))))],
    inside: document.documentElement.scrollWidth <= innerWidth && [...main.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) }; })()`;
interface LegalSeen { words: string[]; card: number; title: string; date: { type: string; muted: boolean; gap: number }; box: { field: boolean; line: string; radius: string; label: string; items: boolean }; heads: string[]; text: string[]; inside: boolean }

/** Sign-in's agreement under its button (sheet W): its words, its links, where it is, how it is drawn. */
const AGREE_NOW = `(() => { const p = document.querySelector('[data-ui="agree"]'), main = document.querySelector("main"); if (!p || !main) return null;
  const colour = (v) => { const s = document.createElement("span"); s.style.color = v; main.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
  const button = p.previousElementSibling, a = [...p.querySelectorAll("a")], s = getComputedStyle(p);
  return { text: p.textContent, links: a.map((l) => [l.textContent, l.getAttribute("href")]), inForm: p.parentElement.matches('[data-ui="email-form"]'), afterButton: !!button && button.matches('button[type="submit"]'),
    gap: Math.round(p.getBoundingClientRect().top - button.getBoundingClientRect().bottom), centred: s.textAlign === "center", size: s.fontSize + "/" + s.lineHeight, muted: s.color === colour("var(--ui-text-3)"),
    accent: a.every((l) => getComputedStyle(l).color === colour("var(--ui-accent-text)")), underline: a.every((l) => getComputedStyle(l).textDecorationLine.includes("underline")),
    inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

export async function legalChecks({ chrome, origin, signIn, check, out }: { chrome: Browser; origin: string; signIn: boolean; check: Check; out: string }): Promise<void> {
  const context = await chrome.newContext();
  const page: Page = await chrome.newPage(context);
  const size = async (width: number) => page.send("Emulation.setDeviceMetricsOverride", { width, height: width < 768 ? 812 : 900, deviceScaleFactor: width < 768 ? 2 : 1, mobile: width < 768 });
  const scheme = (s: "light" | "dark") => page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: s }] });
  const at = () => page.call<string>(`() => location.pathname`).catch(() => "");
  const h1 = () => page.call<string>(`() => (document.querySelector("h1") || {}).textContent || ""`).catch(() => "");
  try {
    await page.send("Network.enable");
    // ── the two pages (sheet V) ─────────────────────────────────────────────────────────────
    for (const [path, text] of [["/privacy", PRIVACY], ["/terms", TERMS]] as const) {
      const r = await fetch(origin + path), html = await r.text();
      const policy = r.headers.get("content-security-policy") ?? "";
      check(`${path} answers anyone, under the policy, setting no cookie; its tab says "${text.title} · Scena", and search engines may keep it`,
        r.status === 200 && /'nonce-[A-Za-z0-9+/=]{22,}'/.test(policy) && !r.headers.has("set-cookie") && html.includes(`<title>${text.title} · Scena</title>`) && !html.includes('name="robots"'),
        { status: r.status, cookie: r.headers.get("set-cookie") });
      const seen: Record<string, LegalSeen | null> = {};
      const from = page.logs.length;
      for (const width of [1440, 375]) {
        await size(width);
        for (const s of ["light", "dark"] as const) {
          await scheme(s);
          await page.goto(origin + path);
          await page.call(`() => document.fonts.ready`);
          seen[`${width}-${s}`] = await settled(() => page.eval<LegalSeen | null>(LEGAL_PAGE_NOW), (v, before) => !!v && JSON.stringify(v) === JSON.stringify(before), 5000);
          writeFileSync(join(out, `web-legal${path.replace("/", "-")}-${width}-${s}.png`), await page.screenshot());
        }
      }
      const want = wordsOf(text);
      const wide = seen["1440-light"], phone = seen["375-light"];
      check(`${path} at 1440 and 375 px, light and dark (sheet V): the words of legal/texts.ts, in order; the shell's wide card (640 px, and the phone's width less its gutters); the title at 24 / 30 in 600; "Last updated on …" at 13 / 20 in the third text colour, close under it; "In short" in 600 in a box of the field's colour, a hairline around it and the radius of 8, its three in the text colour; the headings at /admin's 15 / 22 in 600; the text at the page's 15 / 22 in the second text colour; nothing off the side`,
        Object.values(seen).every((v) => !!v && JSON.stringify(v.words) === JSON.stringify(want) && v.title === "24px/30px 600" && v.date.type === "13px/20px 400" && v.date.muted
          && v.box.field && v.box.line === "1px true" && v.box.radius === "8px" && v.box.label === "15px/22px 600" && v.box.items
          && JSON.stringify(v.heads) === JSON.stringify(["15px/22px 600 true"]) && JSON.stringify(v.text) === JSON.stringify(["15px/22px true"]) && v.inside)
        && wide?.card === 640 && phone?.card === 343 && wide.date.gap === 8 && phone.date.gap === 4,
        Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v && { ...v, words: JSON.stringify(v.words) === JSON.stringify(want) ? "as legal/texts.ts" : v.words }])));
      // by parsed origin, not by how an address's text begins; data: and blob: are the page's own
      const elsewhere = page.requests.filter((u) => !/^(data|blob):$/.test(new URL(u).protocol) && originOf(u) !== origin);
      const errors = page.logs.slice(from).filter((l) => /^(error|exception|console\.error)/i.test(l));
      check(`${path}: nothing asked of any other origin, no error, and the browser holds no cookie`, elsewhere.length === 0 && errors.length === 0 && (await chrome.cookies(context)).length === 0,
        { elsewhere, errors, cookies: (await chrome.cookies(context)).map((c) => c.name) });
    }

    // ── the footer under every app page (sheet W), each link followed ───────────────────────
    await size(1440);
    await scheme("light");
    // (the landing page has the same links in a footer of its own: tools/landing-checks.ts)
    const pages: { path: string; back: boolean; title?: string }[] = [
      { path: "/sign-in?next=%2Fstudio", back: true }, { path: "/auth/confirm?next=%2Fstudio", back: false },
      // /admin to anyone but the admin is "Page not found", as an address with nothing at it is
      { path: "/admin", back: true, title: "Page not found" }, { path: "/no-such-page", back: true, title: "Page not found" },
      { path: "/privacy", back: false, title: "Privacy" }, { path: "/terms", back: false, title: "Terms" },
    ];
    const feet: Record<string, unknown> = {};
    let ok = true;
    for (const width of [1440, 375]) {
      await size(width);
      for (const p of pages) {
        await page.goto(origin + p.path);
        const f = await settled(() => page.eval<LegalLinks | null>(LEGAL_LINKS_NOW), (v) => !!v, 5000);
        const title = await h1();
        const followed: string[] = [];
        if (width === 1440) for (const [words, href] of LEGAL_LINKS) {
          await page.goto(origin + p.path);
          await settled(() => page.eval<LegalLinks | null>(LEGAL_LINKS_NOW), (v) => !!v, 5000);
          await input(page).clickOn(`[data-ui="legal-links"] a[href="${href}"]`);
          const landed = await settled(at, (now) => now === href, 10_000);
          followed.push(`${words}: ${landed} "${await settled(h1, (t) => t === words, 5000)}"`);
        }
        const good = footerAsDrawn(f, p.back) && (!p.title || title === p.title) && (width !== 1440 || JSON.stringify(followed) === JSON.stringify(LEGAL_LINKS.map(([w, h]) => `${w}: ${h} "${w}"`)));
        ok &&= good;
        feet[`${p.path} ${width}`] = good ? "as drawn" : { f, title, followed };
      }
    }
    check("under every app page in the shell a visitor reaches without an account (sign-in, the confirm page, /admin and an address with nothing at it, both \"Page not found\", Privacy and Terms), at 1440 and 375 px: Terms and Privacy under the card, and under the way back where there is one, centred, at 13 / 20 in the third text colour, underlined, whole on the screen; each, followed, opens its page",
      ok, feet);
    await size(375);
    await page.goto(`${origin}/no-such-page`);
    writeFileSync(join(out, "web-legal-footer-not-found-375.png"), await page.screenshot());

    // ── the agreement under sign-in's button (sheet W) ──────────────────────────────────────
    if (signIn) {
      const lines: Record<string, unknown> = {};
      for (const width of [1440, 375]) {
        await size(width);
        for (const s of ["light", "dark"] as const) {
          await scheme(s);
          await page.goto(`${origin}/sign-in?next=%2Fstudio`);
          lines[`${width}-${s}`] = await settled(() => page.eval<Record<string, unknown> | null>(AGREE_NOW), (v, before) => !!v && JSON.stringify(v) === JSON.stringify(before), 5000);
          writeFileSync(join(out, `web-legal-sign-in-${width}-${s}.png`), await page.screenshot());
        }
      }
      const asDrawn = (v: any) => !!v && v.text === "By signing in you agree to the Terms and the Privacy page." && JSON.stringify(v.links) === JSON.stringify(LEGAL_LINKS)
        && v.inForm && v.afterButton && v.gap === 12 && v.centred && v.size === "13px/20px" && v.muted && v.accent && v.underline && v.inside;
      check("sign-in, at 1440 and 375 px, light and dark: \"By signing in you agree to the Terms and the Privacy page.\" in the email's form, 12 px under its button, centred, at 13 / 20 in the third text colour, its two links in the accent and underlined, to the two pages",
        Object.values(lines).every(asDrawn), lines);
      await scheme("light");
      await size(1440);
      await page.goto(`${origin}/sign-in?next=%2Fstudio`);
      await input(page).clickOn('[data-ui="agree"] a[href="/privacy"]');
      const toPrivacy = await settled(at, (now) => now === "/privacy", 10_000);
      await page.goto(`${origin}/sign-in?next=%2Fstudio`);
      await input(page).clickOn('[data-ui="agree"] a[href="/terms"]');
      const toTerms = await settled(at, (now) => now === "/terms", 10_000);
      check("sign-in's two links, followed, open the Privacy page and the Terms", toPrivacy === "/privacy" && toTerms === "/terms", { toPrivacy, toTerms });
    } else console.log("SKIP  sign-in's agreement: this server has no sign-in, so its page has no form to agree under");
    check("none of these pages set a cookie in the browser", (await chrome.cookies(context)).length === 0, (await chrome.cookies(context)).map((c) => c.name));
  } finally {
    await chrome.closeContext(context);
  }
}
