// The landing page (item 26, sheet AJ; docs/adr/0027-landing-page.md): its words to the letter of the
// sheet, with what Pro costs, the table of the two plans and the address taken from where the app
// keeps them and typed nowhere here; the live page in its frame, which is the desk's sample page as a
// demo and holds no link that leaves; who is signed in, by the session's cookie alone; its tags; its
// one size of its own, the headline's; and its link preview image, a PNG of the card's size drawn from
// today's words and drawing. That nothing of the studio's, Supabase Auth's or the database's is
// reached from the page is in test/boundary.test.ts; the page in Chrome in tools/landing-checks.ts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { CARD, renderPage } from "@scena/renderer";
import { BUILT_IN_SCENES } from "@scena/scenes";
import { dataBlock, pngSize } from "../../../tools/checks.ts";
import { holdsSession, sessionCookie } from "../auth/cookie.ts";
import { PRO } from "../billing/messages.ts";
import { CARD_PNG, CARD_SHA256, cardSource, sourceHash } from "../landing/card.ts";
import { DESK, deskPage, fontsFor } from "../landing/desk.ts";
import { landingMetadata } from "../landing/landing.ts";
import { CARD_WORDS, LANDING } from "../landing/messages.ts";
import { START_PATH } from "../landing/start.ts";

const SITE = "https://app.scena.example";
const file = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const code = (text: string) => text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");

describe("what the landing page says (landing/messages.ts), to the letter of sheet AJ", () => {
  test("the bar, the hero, how it works, and free and Pro", () => {
    expect([LANDING.signIn, LANDING.account, LANDING.for, LANDING.title, LANDING.lead, LANDING.start, LANDING.open, LANDING.free, LANDING.real]).toEqual(["Sign in", "Your account",
      "For illustrators and makers", "Your link in bio, as a drawing.", "Scena turns the page behind your Instagram or TikTok link into an illustrated desk. Every drawing on it opens one of your links.",
      "Start with a scene", "Open the studio", "Free to make and to publish. No account needed to try it.", "This is a real page. Tap anything on the desk."]);
    expect(LANDING.how).toBe("How it works");
    expect(LANDING.steps).toEqual([
      { title: "Start with a scene", text: "Open the desk and make it yours: your name, your colours, your words." },
      { title: "Give each drawing a link", text: "The sketchbook, the framed print, the envelope, the pencil cup and the cat each open one of your links." },
      { title: "Publish it", text: "Choose your address, scena.example/yourname, and put it in your Instagram or TikTok bio." },
    ]);
    expect(LANDING.pro).toBe("Free, and Pro when you want more");
    expect(LANDING.proText).toBe("Your page is free to make, to publish and to keep. Pro adds to it for €60 a year or €7 a month, VAT included.");
    expect(CARD_WORDS.title).toBe(LANDING.title);
    expect(CARD_WORDS.text).toBe("An illustrated page for your links. Every drawing opens one of them.");
  });

  test("the table of the two plans and its line are /pro's own, which the sheet draws as they are", () => {
    expect(LANDING.plans.head).toBe(PRO.head);
    expect(LANDING.plans.rows).toBe(PRO.rows);
    expect(LANDING.plans.free).toBe(PRO.free);
    expect([LANDING.plans.head, LANDING.plans.rows, LANDING.plans.free]).toEqual([["", "Free", "Pro"],
      [["Stats", "7 days of views and clicks", "30 and 90 days, with sites, screens and countries"], ["\"Made with Scena\" at the foot", "Always there", "You choose"], ["Address", "scena.example/pia", "Your own domain too"]],
      "Dark mode, reduced motion, the plain list of links and commission status are free for everyone."]);
  });

  test("nothing kept elsewhere is typed here: the prices, the table and its line, the address and the name come from where the app keeps them", () => {
    const own = code(file("../landing/messages.ts"));
    for (const typed of ["€", "60", "a year", "a month", "7 days of views", "Always there", "Your own domain", "Dark mode, reduced motion", "scena.example", "Scena"]) expect(own, typed).not.toContain(typed);
    expect(own).toMatch(/PRO\.price\.year/);
    expect(own).toMatch(/PRO\.price\.month/);
    expect(own).toMatch(/at\("yourname"\)/);
  });

  test("the words the sheet does not draw, approved by the founder as built: the tab, the description, the frame's name and the image's words for whoever cannot see it", () => {
    expect(LANDING.tab).toBe("Scena · Your link in bio, as a drawing");
    expect(LANDING.description).toBe(LANDING.lead);
    expect(LANDING.frame(DESK.sample.profile.displayName)).toBe("Pia Morandi’s page, live, with sample links");
    expect(CARD_WORDS.alt).toBe("Scena. Your link in bio, as a drawing. An illustrated page for your links. Every drawing opens one of them. Beside the words, the drawn desk: a sketchbook, a framed print, an envelope, a pencil cup and a sleeping cat.");
    // within X's 420 characters, as a published page's is
    expect(CARD_WORDS.alt.length).toBeLessThanOrEqual(420);
  });

  test("\"Start with a scene\" leads to the studio, asking for its scene picker in a word of its own", () => {
    expect(START_PATH).toBe("/studio?scenes");
  });
});

describe("the live page in the hero (landing/desk.ts)", () => {
  const html = deskPage(fontsFor(SITE));

  test("is the desk's sample page as the scene picker shows it, rendered as a demo, its typeface from the app's own address; made once and kept", () => {
    expect(DESK).toBe(BUILT_IN_SCENES.find((b) => b.scene.id === "desk"));
    expect(html).toBe(renderPage(DESK.scene, DESK.sample, { demo: true, fonts: `${SITE}/fonts/` }).html);
    expect(deskPage(fontsFor(SITE))).toBe(html);
    expect(html).toContain('<h1 class="name">Pia Morandi</h1>');
    expect(html).toContain('<p class="foot">Demo page. The links are placeholders.</p>');
    // a server with no sign-in knows no address of its own: the path, which the frame resolves against the page around it
    expect(fontsFor(null)).toBe("/fonts/");
  });

  test("holds no link that leaves: each of its links is one the demo's runtime stops and explains, and nothing sends", () => {
    const data = JSON.parse(dataBlock(html)) as { demo: boolean; links: Record<string, { m?: string }>; p?: string; r?: string };
    expect(data.demo).toBe(true);
    expect(Object.keys(data.links).sort()).toEqual(DESK.scene.slots.map((s) => s.id).sort());
    expect(Object.values(data.links).every((l) => !!l.m && l.m.startsWith("Demo only."))).toBe(true);
    // no ids: a demo sends no view and no click
    expect([data.p, data.r]).toEqual([undefined, undefined]);
    const body = html.slice(html.indexOf("<body"));
    const anchors = [...body.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    expect(anchors.length).toBeGreaterThan(DESK.scene.slots.length);
    // the plain list's links carry their slot, which the runtime stops; the panel's button is "#" until a drawing fills it
    expect(anchors.filter((a) => !/\bdata-k="[a-z-]+"/.test(a) && !/\bhref="#"/.test(a))).toEqual([]);
    expect(body).not.toMatch(/\btarget=|<form\b|\baction=/);
  });
});

describe("who is signed in, by the session's cookie alone (auth/cookie.ts, holdsSession)", () => {
  test("a request with the session's cookie, or a piece of it, is someone signed in; any other cookie is no one", () => {
    for (const site of ["http://localhost:3100", SITE]) {
      const c = sessionCookie(new URL(site));
      expect(holdsSession([], c)).toBe(false);
      expect(holdsSession([{ name: "theme" }, { name: "scena-studio" }], c)).toBe(false);
      expect(holdsSession([{ name: c.name }], c)).toBe(true);
      expect(holdsSession([{ name: "theme" }, { name: `${c.name}.1` }], c)).toBe(true);
      expect(holdsSession([{ name: `${c.name}.x` }, { name: `${c.name}-other` }], c)).toBe(false);
    }
  });
});

describe("the page's tags (landing/landing.ts)", () => {
  const image = "/_next/static/media/link-preview.0a1b2c3d.png";

  test("its name and description; and on the app's origin its address, canonical, and its own link preview image, for Open Graph and X's large card, with the words for whoever cannot see it", () => {
    const words = { title: LANDING.tab, description: LANDING.description };
    expect(landingMetadata(SITE, image)).toEqual({
      ...words,
      // one address for a search engine, whatever ?from= a badge brought
      alternates: { canonical: `${SITE}/` },
      openGraph: { ...words, type: "website", url: `${SITE}/`, images: [{ url: `${SITE}${image}`, type: "image/png", width: 1200, height: 630, alt: CARD_WORDS.alt }] },
      twitter: { card: "summary_large_image", images: [{ url: `${SITE}${image}`, alt: CARD_WORDS.alt }] },
    });
    // nothing keeps it from a search engine
    expect(landingMetadata(SITE, image)).not.toHaveProperty("robots");
  });

  test("a server that does not know its own address names no address and no image", () => {
    expect(landingMetadata(null, image)).toEqual({ title: LANDING.tab, description: LANDING.description });
  });
});

describe("the headline's size, the one size of the page's own (app/landing.module.css)", () => {
  const css = code(file("../app/landing.module.css"));

  test("is a token of the page's own, 40 / 46 px and 30 / 36 on a phone, and the headline is set in it", () => {
    expect(css).toMatch(/\.landing \{\s*--ui-display: 40px;\s*--ui-display-lh: 46px;\s*\}/);
    expect(css).toMatch(/@media \(max-width: 480px\) \{[\s\S]*\.landing \{ --ui-display: 30px; --ui-display-lh: 36px; \}/);
    expect(css).toMatch(/\.title \{[^}]*font-size: var\(--ui-display\); line-height: var\(--ui-display-lh\);/);
  });

  test("every other size on the page is one of the theme's: no font size of its own", () => {
    const sizes = [...css.matchAll(/(?:font-size|line-height):\s*([^;}]+)/g)].map((m) => m[1]!.trim());
    expect(sizes.length).toBeGreaterThan(10);
    expect(sizes.filter((s) => !/^var\(--ui-[a-z]+(-lh)?\)$/.test(s))).toEqual([]);
    // and the token is the page's alone: neither the theme nor another of the app's stylesheets has it
    expect(file("../../../packages/studio/src/theme.css")).not.toContain("--ui-display");
    expect(file("../app/_ui/shell.module.css")).not.toContain("--ui-display");
  });
});

describe("the page's own link preview image (landing/card.ts, pnpm landing:card)", () => {
  test("is a PNG of the card's size, 1200 by 630", () => {
    expect(pngSize(readFileSync(CARD_PNG))).toBe(`${CARD.width}x${CARD.height}`);
  });

  test("was drawn from today's words and drawing: its source, made again, is the one the tool drew it from (run pnpm landing:card when this fails)", () => {
    expect(sourceHash(cardSource())).toBe(readFileSync(CARD_SHA256, "utf8").trim());
  });

  test("its source asks nothing of any server, says the card's words, and draws the desk still", () => {
    const source = cardSource();
    expect(source).not.toMatch(/\b(?:src|href)="(?!data:)|url\("(?!data:)|@import/);
    expect(source).toContain(`<h1>${LANDING.title}</h1>`);
    expect(source).toContain(`<p>${CARD_WORDS.text}</p>`);
    expect(source).not.toMatch(/<filter\b|feTurbulence/);
    // what the page shows only when something happens is hidden, as a page's own card hides it: a ring's dash of no length paints a dot
    expect(source).toContain(".still .ring, .still .hits, .still .w-sel, .still .w-dark, .still .bg-base { display: none; }");
    expect(source).toMatch(/font-family:"Inter";src:url\("data:font\/woff2;base64,/);
  });
});
