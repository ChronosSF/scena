// Screenshots for docs/design/: the studio on a desktop, light and dark, and on a phone, and the
// sign-in page, the web app's own pages' design.
//   node tools/design-shots.ts                       the static build from file:// (run pnpm build first)
//   node tools/design-shots.ts http://localhost:5173/   the dev server
// Pia's desk is opened with a paper texture under it and her lettered name in the header
// (fixtures/), and the envelope selected, so the inspector, the selection handles, the
// layer list and its Background group all show. The last shot of the studio is the scene
// picker, opened over that, with the scenes that ship.
// The landing page comes from the web app's build (pnpm build:web), served for this run with the
// local stack's sign-in (pnpm stack:start): whole, light, dark and on a phone, with its own link
// preview image as pnpm landing:card drew it. Then the sign-in page, from the same server; without
// either, those shots are skipped. It is
// shown at the email step in light, at the code step with its news in dark, and on a phone with
// a code that is not the right shape. Then the address picker over the studio, signed in, with an
// address someone else has, and the inspector's address row once the page has one; then that page
// published, with a change since: the unpublished-changes strip, the row's hint, the More menu and
// Revert's confirmation; then a visitor's strip under the top bar, the question of which version
// to keep as they sign in to that account, and /admin's activation funnel, and its speed for visitors
// with sheet AC's sample weeks, light, dark and on a phone; then the share panel (sheet AH): "Your
// page is live" opened from "Published", light, dark and on a phone, its link preview image read from
// a stand-in for R2 (tools/outside.ts), and the account page's "Your page" with Copy beside the
// address (and the dialog again with a domain live, among the domain's pictures); then Pro (sheet AD): Pia's account page
// on Free with "Your plan", /pro in light, dark and on a phone, and an account paying at a stand-in
// for Stripe (tools/outside.ts), back at its account page on Pro; then the stats page,
// with the sheets' sample numbers: Pia's on Free in light, dark and on a phone, and that account on
// Pro at 30 days, its counts from a stand-in for Analytics Engine's SQL API (tools/outside.ts); then
// what follows the payment (sheet AE): the inspector's "Made with Scena" row on Pro and on Free, and
// the account on Pro whose renewal fails at the stand-in, in its seven days and after them; and a
// domain of one's own (sheet AF): the account page's section in each of its states, its hostname at a
// stand-in for Cloudflare's custom hostnames, the days it names fixed ones; and Gate 1's numbers
// (sheet AG): the list's strip in its three forms, then, on a server and a database of their own
// (tools/gate-checks.ts), /admin's "Pages and Pro" with the sheet's numbers, light, dark and on a
// phone, and the one question's page, its "Thank you." and a link that does not work, none naming a
// day; and on that server the page a reminder's link opens (sheet AI): its question light, dark and on
// a phone, the emails stopped, and a link that does not work.

import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { changeHandle, noteDayCounted, OTHERS, publishPage, setDayCounts, unpublishPage, type DayCount } from "@scena/db";
import { renderPage } from "@scena/renderer";
import { DESK_SCENE } from "@scena/scenes";
import { BLOBS, CARD_HEADERS, cardKey } from "../apps/edge/src/contract.ts";
import { CARD_PNG } from "../apps/web/landing/card.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { PUBLISH_VARIABLES } from "../apps/web/publishing/config.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { weeksAt } from "../apps/web/stats/speed.ts";
import { fixture, launch, sleep } from "./cdp.ts";
import { input, settled } from "./checks.ts";
import { accountPeople } from "./autosave-checks.ts";
import { memoryStore, startOutside, type Point } from "./outside.ts";
import { keyHashOf, newKey } from "../apps/web/link-key.ts";
import { ownServer, seed, seedSheet } from "./gate-checks.ts";
import { SAMPLE_WEEKS, weekPoint } from "./speed-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";
import { appEnv, stackStatus } from "./stack.ts";
import { serveWeb } from "./web-server.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs", "design");
const target = process.argv[2] || pathToFileURL(join(root, "apps/studio/dist/index.html")).href;

const chrome = await launch({ port: 9343, fileAccess: false });
const page = await chrome.newPage();
const media = (scheme: "light" | "dark") => page.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: scheme }],
});
await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await media("light");

await page.goto(target, 1200);
await page.eval(`localStorage.clear()`);
await page.goto(target, 1500);
await page.eval(`document.querySelector('[data-ui="open-desk"]').click()`);
await sleep(400);
await page.setFiles("#background-file", [fixture("paper-texture.png")]);
await sleep(1500);
await page.eval(`sceneStudio.store.select(null)`);
await sleep(300);
await page.setFiles("#lettering-file", [fixture("pia-lettering.svg")]);
await sleep(1200);
await page.eval(`document.querySelector('[data-layer-button="envelope"]').click()`);
await page.eval(`document.activeElement?.blur()`);
await sleep(3800); // fonts, thumbnails, and the toast has gone
await page.eval(`document.fonts.ready`);

const shot = async (name: string) => {
  await sleep(300);
  writeFileSync(join(out, name), await page.screenshot());
  console.log(`wrote docs/design/${name}`);
};
await shot("studio-light.png");
await media("dark");
await shot("studio-dark.png");
await media("light");
await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
await sleep(400);
await page.eval(`document.querySelector(".workspace-scroll").scrollTop = 0`); // the lettered name, then the desk
await shot("studio-375.png");

await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(400);
await page.eval(`sceneStudio.openPicker()`);
await sleep(2500); // the cards' pages load their typeface, then paint
await shot("studio-picker.png");

// ── the sign-in page ──────────────────────────────────────────────────────────────────────
const found = stackStatus();
const PORT = 3193;
// the stats page's counts: a stand-in for Analytics Engine's SQL API (tools/outside.ts); and /pro's payment, a stand-in for Stripe
// and the link preview images "Your page is live" shows (item 24), a stand-in for R2 that the app reads them from
const files = memoryStore();
const stand = "stack" in found ? await startOutside(files.store, `http://localhost:${PORT}`) : null;
const OUTSIDE = ["SCENA_ANALYTICS_API_TOKEN", "SCENA_CLOUDFLARE_ACCOUNT_ID", "SCENA_CLOUDFLARE_API_URL", "SCENA_CLOUDFLARE_ZONE_ID", "SCENA_DOMAINS_API_TOKEN", "SCENA_DOMAINS_TARGET", "SCENA_STRIPE_SECRET_KEY", "SCENA_STRIPE_PRICE_YEAR", "SCENA_STRIPE_PRICE_MONTH", "SCENA_STRIPE_URL", "SCENA_STRIPE_WEBHOOK_SECRET",
  // publishing's too, every address the stand-in's (R2's, KV's on the Cloudflare API's above, Web Risk's): nothing reaches Cloudflare or Google
  ...PUBLISH_VARIABLES, "SCENA_R2_URL", "SCENA_WEB_RISK_URL"].map((k) => [k, stand?.env[k] ?? ""]);
const PRO = "shots-pro@example.com";
/** The domain the account page's section shows in its pictures, the sheet's (AF). */
const SHOTS_DOMAIN = "links.yourname.com";
const server = "stack" in found
  ? await serveWeb(PORT, { ...appEnv(found.stack, `http://localhost:${PORT}`), SCENA_GOOGLE_SIGN_IN: "off", ...Object.fromEntries(OUTSIDE) }).catch((e: Error) => { console.log(`skipped the sign-in shots: ${e.message}`); return null; })
  : (console.log(`skipped the sign-in shots: ${found.why}`), null);
if (server) {
  // ── the landing page (sheet AJ), whole, to a visitor: light and dark, and on a phone; and its link preview image ──
  for (const [name, width, scheme] of [["app-landing-light.png", 1440, "light"], ["app-landing-dark.png", 1440, "dark"], ["app-landing-375.png", 375, "light"]] as const) {
    await page.send("Emulation.setDeviceMetricsOverride", width < 768 ? { width, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await media(scheme);
    await page.goto(`${server.origin}/`, 1200);
    // the frame's page, and its typeface, in it
    await settled(() => (page.frameCount() ? page.frameEval<boolean>(`!!document.documentElement.dataset.boil && document.fonts.status === "loaded"`).catch(() => false) : Promise.resolve(false)), (ok) => ok, 10_000);
    await page.eval(`document.fonts.ready`);
    const height = await page.eval<number>(`document.documentElement.scrollHeight`);
    const { data } = await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height, scale: 1 }, captureBeyondViewport: true });
    writeFileSync(join(out, name), Buffer.from(data, "base64"));
    console.log(`wrote docs/design/${name}`);
  }
  copyFileSync(CARD_PNG, join(out, "app-landing-card.png"));
  console.log("wrote docs/design/app-landing-card.png, the landing page's own link preview image as pnpm landing:card drew it");
  await media("light");

  const { pressEnter, typeInto } = input(page);
  const said = () => page.eval<string>(`(document.querySelector('[data-ui="message"]') || {}).textContent || ""`);
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await page.goto(`${server.origin}/sign-in?next=%2Fstudio`, 1200);
  await page.eval(`document.fonts.ready`);
  await shot("app-sign-in-light.png");
  // the code step, as it arrives: the news in its block. The stack sends one email to an
  // address every few seconds, so a run straight after another waits for the next one.
  await typeInto("#email", "pia@example.com");
  for (let tries = 0; tries < 3 && !(await page.eval<boolean>(`!!document.getElementById("code")`)); tries++) {
    if (tries) await sleep(5500);
    await pressEnter();
    await settled(() => page.eval<boolean>(`!!document.getElementById("code") || !!(document.querySelector('[data-ui="message"]') || {}).textContent`), (ok) => ok, 10_000);
  }
  if (await page.eval<boolean>(`!!document.getElementById("code")`)) {
    await page.eval(`document.activeElement?.blur()`);
    await media("dark");
    await shot("app-sign-in-dark.png");
    // a code that is not one, which the page refuses before it asks anyone: said under the field
    await media("light");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await typeInto("#code", "4182");
    await pressEnter();
    await settled(said, (t) => t.startsWith("The code is"), 10_000);
    await page.eval(`document.activeElement?.blur()`);
    await shot("app-sign-in-375.png");
  } else {
    console.log(`skipped the code step's shots: the page said "${await said()}"`);
  }

  // ── the address picker, and the inspector's address row ─────────────────────────────────
  // Pia signs in from the studio on the desk, and the picker opens by itself; an address someone
  // else has shows the line and the free ones near it. The accounts this script made on an
  // earlier run are removed first, so that it shows the same addresses each time.
  if ("stack" in found) {
    const h = accountPeople({ chrome, origin: server.origin, stack: found.stack });
    try {
      // the domain the shots of item 22 connect, before the accounts whose page it was (its hold outlives a page)
      await h.sql`delete from domains where hostname = ${SHOTS_DOMAIN}`;
      await h.sql`delete from users where email like 'shots-%@example.com'`;
      const pia = await h.person();
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
      await pia.page.goto(`${server.origin}/studio`);
      await h.studioReady(pia);
      await h.chooseDesk(pia);
      await pia.keys.typeInto('#inspector [name="display-name"]', "Pia Morandi");
      await h.signIn(pia, "shots-pia@example.com", false, true);
      // someone else's page at "pia", as another person would have made it
      await settled(() => h.pageOf("shots-pia@example.com"), (row) => !!row, 10_000);
      const [someone] = await h.sql<{ id: string }[]>`insert into users (id, email) values (gen_random_uuid(), 'shots-someone@example.com') returning id`;
      await h.sql`insert into pages (user_id, handle, draft) select ${someone!.id}, 'pia', draft from pages p join users u on u.id = p.user_id where u.email = 'shots-pia@example.com'`;
      const field = 'dialog[open] [data-ui="address-dialog"] input[name="address"]';
      await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
      await pia.keys.typeInto(field, "pia");
      await settled(() => pia.page.eval<number>(`document.querySelectorAll('[data-ui="address-free"] .btn').length`), (n) => n > 0, 10_000);
      await sleep(400); // the border's and the icon's colours, past their transition
      writeFileSync(join(out, "studio-address.png"), await pia.page.screenshot());
      console.log("wrote docs/design/studio-address.png");
      await pia.keys.typeInto(field, "pia-morandi");
      await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
      await pia.keys.clickOn('[data-ui="address-take"]');
      await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-row"] .addr-value') || {}).textContent || ""`), (t) => t === "scena.example/pia-morandi", 10_000);
      await pia.page.eval(`document.activeElement?.blur()`);
      await sleep(3800); // the toast has gone
      // the inspector's Profile section, where the row is
      const box = await pia.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.querySelector('[data-ui="address-row"]').closest(".section").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
      const { data } = await pia.page.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 2 } });
      writeFileSync(join(out, "studio-address-row.png"), Buffer.from(data, "base64"));
      console.log("wrote docs/design/studio-address-row.png");

      // ── a published page: the strip, the row's hint, the More menu, Revert's confirmation ──
      // Pia's page published twice as another device would publish it, with a change between, so
      // that there is a version before; then a change typed since. Its revisions are written as the
      // pipeline writes them, with the hash of the page rendered from the draft as the account
      // publishes it (the badge, publishing/rules.ts); these pictures need
      // no edge, so nothing is uploaded (docs/adr/0014-publish-pipeline.md) but the link preview image,
      // put into the stand-in for R2, which "Your page is live" shows (item 24).
      const ownPage = async (email = "shots-pia@example.com") => (await h.sql<{ id: string; user: string; revision: number; draft: Parameters<typeof renderPage>[1] }[]>`select p.id::text as id, p.user_id::text as user, p.draft_revision as revision, p.draft from pages p join users u on u.id = p.user_id where u.email = ${email}`)[0]!;
      const publishOwn = async (p: Awaited<ReturnType<typeof ownPage>>) => {
        const page = asPublished(p.draft, p.draft.handle), id = randomUUID();
        // its link preview image, drawn as a publish draws it, where the app reads it for "Your page is live" (item 24)
        files.files.set(cardKey(p.id, id), { body: Buffer.from(await drawCard(DESK_SCENE, page, FONTS_DIR)), customMetadata: {}, httpMetadata: { contentType: CARD_HEADERS["Content-Type"] } });
        return publishPage(h.db, { pageId: p.id, userId: p.user, revision: p.revision, made: { id, htmlSha256: createHash("sha256").update(renderPage(DESK_SCENE, page, { fonts: "/fonts/" }).html).digest("hex") }, badge: page.badge });
      };
      const own = await ownPage();
      await publishOwn(own);
      await pia.page.goto(`${server.origin}/studio`);
      await h.studioReady(pia);
      await h.typeTitle(pia, "Letters from the desk");
      const saved = await settled(ownPage, (p) => p.revision > own.revision, 10_000);
      await publishOwn(saved);
      await pia.page.goto(`${server.origin}/studio`);
      await h.studioReady(pia);
      await h.typeTitle(pia, "Letters from the desk, monthly");
      await pia.page.eval(`document.activeElement?.blur()`);
      await settled(() => pia.page.eval<boolean>(`!!document.querySelector('[data-ui="notice"]')`), (shown) => shown, 5000);
      await pia.page.eval(`sceneStudio.store.select(null)`);
      await sleep(3800); // the toast has gone
      writeFileSync(join(out, "studio-publish-strip.png"), await pia.page.screenshot());
      console.log("wrote docs/design/studio-publish-strip.png");
      const rowBox = await pia.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.querySelector('[data-ui="address-row"]').closest(".section").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
      const { data: rowData } = await pia.page.send("Page.captureScreenshot", { format: "png", clip: { ...rowBox, scale: 2 } });
      writeFileSync(join(out, "studio-publish-row.png"), Buffer.from(rowData, "base64"));
      console.log("wrote docs/design/studio-publish-row.png");
      await pia.keys.clickOn('[data-ui="more"]');
      await settled(() => pia.keys.center('[role="menu"] [data-ui="menu-unpublish"]'), (shown) => !!shown, 3000);
      await sleep(400);
      writeFileSync(join(out, "studio-publish-menu.png"), await pia.page.screenshot());
      console.log("wrote docs/design/studio-publish-menu.png");
      await pia.keys.keyWith("Escape", "Escape", 0, 27);
      await pia.keys.clickOn('[data-ui="bar-revert"]');
      await settled(() => pia.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="publishing-dialog"]')`), (open) => open, 5000);
      await sleep(400);
      writeFileSync(join(out, "studio-publish-revert.png"), await pia.page.screenshot());
      console.log("wrote docs/design/studio-publish-revert.png");
      await pia.keys.clickOn('dialog[open] [data-ui="confirm-cancel"]');
      // taken down again, so that the pictures after these are of a page as they were before it
      await unpublishPage(h.db, { pageId: own.id, userId: own.user });

      // ── trying the studio first: the strip, the question, and /admin's funnel ─────────────
      // A visitor on another computer, with the desk and a name typed: the strip under the top bar
      // (docs/adr/0010-try-before-sign-up.md). Then they sign in to Pia's account, which has a
      // page: the question of which version to keep.
      const shot1280 = async (p: typeof pia, name: string) => {
        await sleep(400); // past the colours' transitions
        writeFileSync(join(out, name), await p.page.screenshot());
        console.log(`wrote docs/design/${name}`);
      };
      const visitor = await h.person();
      await visitor.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await visitor.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
      await visitor.page.goto(`${server.origin}/studio`);
      await h.studioReady(visitor);
      await h.chooseDesk(visitor);
      await visitor.keys.typeInto('#inspector [name="display-name"]', "Pia M.");
      await visitor.page.eval(`document.activeElement?.blur()`);
      await settled(() => visitor.page.eval<boolean>(`!!document.querySelector('[data-ui="notice"]')`), (ok) => ok, 5000);
      await sleep(3800); // the toast has gone
      await shot1280(visitor, "studio-try-bar.png");
      await h.signIn(visitor, "shots-pia@example.com");
      await settled(() => visitor.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="keep-dialog"]')`), (ok) => ok, 10_000);
      await shot1280(visitor, "studio-try-question.png");
      await visitor.keys.clickOn('dialog[open] [data-ui="keep-later"]');
      // /admin, for Pia made an admin by hand, with the local stack's numbers, whatever they are
      await h.sql`update users set is_admin = true where email = 'shots-pia@example.com'`;
      await visitor.page.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false });
      await visitor.page.goto(`${server.origin}/admin`);
      await settled(() => visitor.page.eval<boolean>(`!!document.querySelector('[data-ui="activation"]')`), (ok) => ok, 10_000);
      await visitor.page.eval(`document.fonts.ready`);
      await shot1280(visitor, "app-admin.png");

      // ── /admin's speed for visitors (sheet AC): the sheet's sample weeks, one point a week standing
      // for its loads, given to the stand-in's dataset of times; the section, light and dark, and on a phone
      const weeks = weeksAt(Date.now());
      stand!.speed.push(...SAMPLE_WEEKS.map(([loads, lcp, inp], k) => weekPoint(randomUUID(), weeks[k]!, loads, lcp, inp)));
      for (const [name, width, scheme] of [["app-admin-speed-light.png", 1024, "light"], ["app-admin-speed-dark.png", 1024, "dark"], ["app-admin-speed-375.png", 375, "light"]] as const) {
        await visitor.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
        await visitor.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: scheme }] });
        await visitor.page.goto(`${server.origin}/admin`);
        await settled(() => visitor.page.eval<boolean>(`!!document.querySelector('[data-ui="speed-table"]')`), (ok) => ok, 10_000);
        await visitor.page.eval(`document.fonts.ready`);
        // the section and the card's foot under it, the page as tall as it is
        const height = await visitor.page.eval<number>(`document.documentElement.scrollHeight`);
        await visitor.page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
        await sleep(400); // past the colours' transitions
        const clip = await visitor.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const s = document.querySelector('[data-ui="speed"]').getBoundingClientRect(), c = document.querySelector('[data-ui="speed"]').parentElement.getBoundingClientRect(), m = ${width === 375 ? 0 : 24};
          return { x: Math.max(0, c.left - m), y: s.top - 32, width: Math.min(innerWidth, c.width + 2 * m), height: c.bottom - s.top + 32 + m }; })()`);
        const png = await visitor.page.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } });
        writeFileSync(join(out, name), Buffer.from(png.data, "base64"));
        console.log(`wrote docs/design/${name}`);
      }
      await visitor.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });

      // ── the stats page (sheets Y and Z): Pia's on Free, a week; an account on Pro, 30 days ─────
      // The sheets' sample numbers, the last of each today: the days before it are put into the
      // database as the nightly rollup keeps them, and noted as counted; every day's points go to the
      // stand-in for the SQL API, which gives today's numbers and, on Pro, the countries.
      await h.sql`update users set is_admin = false where email = 'shots-pia@example.com'`;
      await publishOwn(await ownPage());

      // ── the share panel (sheet AH, item 24): "Your page is live" from "Published", light, dark and
      // on a phone, with its link preview image; and the account page's "Your page", Copy beside the address
      const shareShot = async (p: typeof pia, name: string, { width = 1280, height = 800, dark = false } = {}) => {
        const phone = width < 600;
        await p.page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
        await p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
        if (!(await p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="live-dialog"]')`))) {
          await p.page.goto(`${server.origin}/studio`);
          await h.studioReady(p);
          await settled(() => p.page.eval<string>(`(document.querySelector('[data-ui="publish"]') || {}).dataset?.face || ""`), (f) => f === "published", 10_000);
          await p.keys.clickOn('[data-ui="publish"]');
        }
        await settled(() => p.page.eval<boolean>(`(() => { const i = document.querySelector('dialog[open] [data-ui="live-card"]'); return !!i && i.complete && i.naturalWidth > 0; })()`), (ok) => ok, 10_000);
        await sleep(600); // the dialog's opening and the colours' transitions
        writeFileSync(join(out, name), await p.page.screenshot());
        console.log(`wrote docs/design/${name}`);
      };
      await shareShot(pia, "studio-share-light.png");
      await shareShot(pia, "studio-share-dark.png", { dark: true });
      await shareShot(pia, "studio-share-375.png", { width: 375, height: 812 });
      await pia.keys.clickOn('dialog[open] [data-ui="live-done"]');
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false });
      await pia.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
      await pia.page.goto(`${server.origin}/account`);
      await settled(() => pia.page.eval<boolean>(`!!document.querySelector('[data-ui="page-copy"]')`), (ok) => ok, 10_000);
      await pia.page.eval(`document.fonts.ready`);
      await sleep(400); // past the colours' transitions
      // "Your page" alone, at twice the scale, as the domain's section's pictures are
      const pageBox = await pia.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.querySelector('[data-ui="account-page"]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY - 8, width: r.width, height: r.height + 16 }; })()`);
      const { data: pageData } = await pia.page.send("Page.captureScreenshot", { format: "png", clip: { ...pageBox, scale: 2 }, captureBeyondViewport: true });
      writeFileSync(join(out, "app-account-copy.png"), Buffer.from(pageData, "base64"));
      console.log("wrote docs/design/app-account-copy.png");
      const parts = (whole: number, shares: readonly number[]) => { const o = shares.slice(0, -1).map((s) => Math.round(whole * s)); return [...o, whole - o.reduce((a, b) => a + b, 0)]; };
      const SITES = [["l.instagram.com", 0.44], ["", 0.23], ["www.tiktok.com", 0.15], ["t.co", 0.07], ["pinterest.com", 0.05], [OTHERS, 0.06]] as const;
      const SCREENS = [["phone", 0.78], ["tablet", 0.04], ["wider", 0.18]] as const;
      const COUNTRIES = [["IT", 0.31], ["US", 0.22], ["DE", 0.11], ["FR", 0.08], ["GB", 0.07], ["", 0.21]] as const;
      const LINKS = [["shop", 0.406], ["commissions", 0.24], ["newsletter", 0.178], ["portfolio", 0.126], ["social", 0.05]] as const;
      const DAY = 86_400_000, today = Math.floor(Date.now() / DAY) * DAY;
      async function counts(pageId: string, views: readonly number[], clicks: readonly number[]) {
        for (const [i, v] of views.entries()) {
          const at = today - (views.length - 1 - i) * DAY, day = new Date(at).toISOString().slice(0, 10), isToday = i === views.length - 1;
          const point = (blobs: Record<(typeof BLOBS)[number], string>, n: number): Point => ({ at: new Date(at), indexes: [pageId], blobs: BLOBS.map((b) => blobs[b]), sampleInterval: n });
          const rows: DayCount[] = [];
          parts(v, SITES.map(([, s]) => s)).forEach((sv, si) => parts(sv, SCREENS.map(([, s]) => s)).forEach((n, di) => {
            // today's rest of the sites is pinterest.com's: a point names a host, and "*" is the database's alone
            const referrer = SITES[si]![0] === OTHERS && isToday ? "pinterest.com" : SITES[si]![0], device = SCREENS[di]![0];
            if (n > 0 && isToday) stand!.points.push(point({ page: pageId, kind: "view", slot: "", referrer, device, country: COUNTRIES[(si + di) % COUNTRIES.length]![0] }, n));
            else if (n > 0) rows.push({ pageId, slotId: "", device, referrerHost: referrer, count: n });
          }));
          if (!isToday) parts(v, COUNTRIES.map(([, s]) => s)).forEach((n, ci) => { if (n > 0) stand!.points.push(point({ page: pageId, kind: "view", slot: "", referrer: "", device: "phone", country: COUNTRIES[ci]![0] }, n)); });
          parts(clicks[i]!, LINKS.map(([, s]) => s)).forEach((n, li) => {
            if (n > 0 && isToday) stand!.points.push(point({ page: pageId, kind: "click", slot: LINKS[li]![0], referrer: "", device: "", country: "IT" }, n));
            else if (n > 0) rows.push({ pageId, slotId: LINKS[li]![0], device: "", referrerHost: "", count: n });
          });
          if (!isToday) { await setDayCounts(h.db, { day, pageIds: [pageId], rows }); await noteDayCounted(h.db, day); }
        }
      }
      await counts((await ownPage()).id, [148, 171, 203, 236, 189, 241, 96], [38, 45, 57, 66, 49, 66, 21]);
      // the account on Pro: signed in on the desk, its page given an address and published as Pia's is
      const proPerson = await h.person();
      await proPerson.page.goto(`${server.origin}/studio`);
      await h.studioReady(proPerson);
      await h.chooseDesk(proPerson);
      await h.signIn(proPerson, PRO);
      const proRow = await settled(() => h.pageOf(PRO), (row) => !!row, 10_000);
      const named = await changeHandle(h.db, { pageId: proRow!.id, userId: proRow!.user, handle: "pia-studio" });
      if (!named.ok) throw new Error(`the Pro account's page could not take its address: ${JSON.stringify(named)}`);
      await publishOwn(await ownPage(PRO));
      /** A page whole, at `width`, light or dark, once `ready` holds. */
      const pageShot = async (p: typeof pia, path: string, name: string, width: number, ready: string, dark = false) => {
        const phone = width < 600;
        await p.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
        await p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
        if (path) await p.page.goto(`${server.origin}${path}`);
        await settled(() => p.page.call<boolean>(`(ready) => !!document.querySelector(ready)`, ready), (ok) => ok, 10_000);
        await p.page.eval(`document.fonts.ready`);
        const height = await p.page.eval<number>(`document.documentElement.scrollHeight`);
        await p.page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
        await shot1280(p, name);
      };
      // ── Pro (sheet AD): Pia's account page on Free, with "Your plan"; /pro; and the account on Pro, paid at the stand-in for Stripe ─
      await pageShot(visitor, "/account", "app-account-plan.png", 1024, '[data-ui="account-plan"]');
      await pageShot(visitor, "/pro", "app-pro-light.png", 1024, '[data-ui="pro-go"]');
      await pageShot(visitor, "/pro", "app-pro-dark.png", 1024, '[data-ui="pro-go"]', true);
      await pageShot(visitor, "/pro", "app-pro-375.png", 375, '[data-ui="pro-go"]');
      await proPerson.page.goto(`${server.origin}/pro`);
      await settled(() => proPerson.page.eval<boolean>(`!!document.querySelector('[data-ui="pro-go"]')`), (ok) => ok, 10_000);
      await proPerson.keys.clickOn('[data-ui="pro-go"]');
      await settled(() => proPerson.page.eval<boolean>(`!!document.querySelector('button[value="pay"]')`).catch(() => false), (ok) => ok, 15_000);
      await proPerson.keys.clickOn('button[value="pay"]');
      await pageShot(proPerson, "", "app-account-plan-pro.png", 1024, '[data-ui="plan-billing"]');
      await counts(proRow!.id, [141, 152, 139, 128, 163, 171, 158, 149, 166, 181, 174, 143, 137, 169, 188, 214, 263, 381, 342, 251, 207, 196, 183, 148, 171, 203, 236, 189, 241, 96],
        [37, 41, 35, 33, 44, 47, 43, 39, 45, 50, 48, 38, 36, 46, 52, 60, 76, 112, 97, 69, 56, 53, 49, 38, 45, 57, 66, 49, 66, 21]);
      // the stats page, once its chart's script has run (it takes the focus then)
      const chart = '[data-ui="stats-chart"][tabindex="0"]';
      await pageShot(visitor, "/stats", "app-stats-light.png", 1024, chart);
      await pageShot(visitor, "/stats", "app-stats-dark.png", 1024, chart, true);
      await pageShot(visitor, "/stats", "app-stats-375.png", 375, chart);
      await pageShot(proPerson, "/stats?days=30", "app-stats-pro.png", 1024, chart);

      // ── what follows the payment (sheet AE): the inspector's "Made with Scena" row on Pro and on Free, and
      // the account page in a renewal's failed payment's seven days and after them, told by the stand-in's events
      const wordsShot = async (p: typeof pia, name: string) => {
        await p.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
        await p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
        await p.page.goto(`${server.origin}/studio`);
        await h.studioReady(p);
        await p.page.eval(`sceneStudio.store.select(null)`);
        await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="badge-row"]')`), (ok) => ok, 10_000);
        await p.page.eval(`document.querySelector('[data-ui="badge-row"]').scrollIntoView({ block: "center" }); document.activeElement?.blur()`);
        await sleep(400); // past the colours' transitions
        const box = await p.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.querySelector('[data-ui="badge-row"]').closest(".section").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
        const { data } = await p.page.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 2 } });
        writeFileSync(join(out, name), Buffer.from(data, "base64"));
        console.log(`wrote docs/design/${name}`);
      };
      await wordsShot(proPerson, "studio-badge-pro.png");
      await wordsShot(pia, "studio-badge-free.png");
      const [paying] = await h.sql<{ sub: string }[]>`select s.stripe_subscription_id as sub from subscriptions s join users u on u.id = s.user_id where u.email = ${PRO}`;
      await stand!.stripe.renew(paying!.sub, false);
      await pageShot(proPerson, "/account", "app-account-plan-failed.png", 1024, '[data-ui="plan-update"]');
      // the clock: the seven days over
      await h.sql`update subscriptions set grace_until = now() - interval '1 minute' where user_id = (select id from users where email = ${PRO})`;
      await pageShot(proPerson, "/account", "app-account-plan-lapsed.png", 1024, '[data-ui="plan-update"]');

      // ── a domain of one's own (sheet AF): the account page's section in each of its states ──
      // links.yourname.com, as the sheet has it, its hostname at the stand-in for Cloudflare and its
      // row in the database written as each state has them, every day the section names a fixed one
      // (the sheet's 15 December, 2 January, 1 February); the section alone, at twice the scale.
      // The Pro account for the states on Pro, back on Pro; Pia, on Free, for Pro ended and after.
      await h.sql`update subscriptions set status = 'active', grace_until = null, current_period_end = now() + interval '300 days' where user_id = (select id from users where email = ${PRO})`;
      const at = (p: typeof pia) => async (path = "/account", ready = '[data-ui="account-domain"]', dark = false, width = 1024) => {
        const phone = width < 600;
        await p.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
        await p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
        if (path) await p.page.goto(`${server.origin}${path}`);
        await settled(() => p.page.call<boolean>(`(ready) => !!document.querySelector(ready)`, ready), (ok) => ok, 10_000);
        await p.page.eval(`document.fonts.ready`);
      };
      const domainShot = async (p: typeof pia, name: string, opts: { path?: string; ready?: string; dark?: boolean; width?: number } = {}) => {
        await at(p)(opts.path, opts.ready, opts.dark, opts.width);
        await p.page.eval(`document.activeElement?.blur(); document.querySelector('[data-ui="account-domain"]').scrollIntoView({ block: "center" })`);
        await sleep(400); // past the colours' transitions
        // beyond the viewport the clip is in the document's coordinates, so the scroll is added
        const box = await p.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.querySelector('[data-ui="account-domain"]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY - 8, width: r.width, height: r.height + 16 }; })()`);
        const { data } = await p.page.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 2 }, captureBeyondViewport: true });
        writeFileSync(join(out, name), Buffer.from(data, "base64"));
        console.log(`wrote docs/design/${name}`);
      };
      /** The domain on `email`'s page, its hostname at the stand-in saying `status` and `ssl`, its row's times as given (SQL's own words), read an hour ago so that the page reads it again. */
      const domainAs = async (email: string, status: string, ssl: string, times: { connected?: string; live?: string | null; disconnect?: string | null; held?: string | null } = {}) => {
        const id = "6c3d5c8e-0000-4000-8000-0000000000af";
        stand!.domains.hostnames.set(id, { id, hostname: SHOTS_DOMAIN, status, ssl, created: new Date().toISOString() });
        const pageId = (await ownPage(email)).id;
        await h.sql`update pages set domain = null where domain = ${SHOTS_DOMAIN}`;
        await h.sql`delete from domains where hostname = ${SHOTS_DOMAIN}`;
        await h.sql`insert into domains (hostname, page_id, cloudflare_id, status, ssl_status, checked_at, connected_at, live_since, disconnect_at, held_until)
          values (${SHOTS_DOMAIN}, ${pageId}, ${id}, ${status}, ${ssl}, now() - interval '1 hour', ${times.connected ?? "2026-12-15 10:00:00+00"}::timestamptz, ${times.live ?? null}::timestamptz, ${times.disconnect ?? null}::timestamptz, ${times.held ?? null}::timestamptz)`;
        if (!times.held) await h.sql`update pages set domain = ${SHOTS_DOMAIN} where id = ${pageId}`;
      };
      await h.sql`update pages set domain = null where domain = ${SHOTS_DOMAIN}`;
      await h.sql`delete from domains where hostname = ${SHOTS_DOMAIN}`;
      await domainShot(proPerson, "app-account-domain.png");
      await proPerson.keys.typeInto("#domain-name", "links.yourname,com");
      await proPerson.keys.clickOn('[data-ui="domain-connect"]');
      await settled(() => proPerson.page.eval<boolean>(`!!document.querySelector('[data-ui="account-domain"] .field-msg')`), (ok) => ok, 10_000);
      await domainShot(proPerson, "app-account-domain-refused.png", { path: "" });
      await domainAs(PRO, "pending", "pending_validation");
      await h.sql`update domains set connected_at = now() where hostname = ${SHOTS_DOMAIN}`;
      await domainShot(proPerson, "app-account-domain-waiting.png");
      await domainShot(proPerson, "app-account-domain-waiting-dark.png", { dark: true });
      await domainShot(proPerson, "app-account-domain-waiting-375.png", { width: 375 });
      await domainAs(PRO, "active", "pending_validation");
      await h.sql`update domains set connected_at = now() where hostname = ${SHOTS_DOMAIN}`;
      await domainShot(proPerson, "app-account-domain-almost.png");
      await domainAs(PRO, "active", "active", { live: "2026-12-15 10:04:00+00" });
      await domainShot(proPerson, "app-account-domain-live.png");
      // "Your page is live" with the domain live (sheet AH): the field and the line under the picture name it
      await shareShot(proPerson, "studio-share-domain.png");
      await proPerson.keys.clickOn('dialog[open] [data-ui="live-done"]');
      await domainShot(proPerson, "app-account-domain-remove.png", { path: "/account?remove-domain", ready: '[data-ui="domain-ask"]' });
      await domainAs(PRO, "pending", "pending_validation", { connected: "2026-12-10 10:00:00+00" });
      await domainShot(proPerson, "app-account-domain-not-found.png");
      await domainAs(PRO, "moved", "active", { live: "2026-12-15 10:04:00+00" });
      await domainShot(proPerson, "app-account-domain-gone.png");
      // Pia, on Free: Pro ended on 19 December, the domain kept until 2 January; then disconnected, held until 1 February
      await domainAs("shots-pia@example.com", "active", "active", { live: "2026-12-15 10:04:00+00", disconnect: "2027-01-02 10:00:00+00" });
      await domainShot(pia, "app-account-domain-ending.png");
      await domainAs("shots-pia@example.com", "active", "active", { live: "2026-12-15 10:04:00+00", disconnect: "2027-01-02 10:00:00+00", held: "2027-02-01 10:00:00+00" });
      await domainShot(pia, "app-account-domain-disconnected.png");
      await h.sql`delete from domains where hostname = ${SHOTS_DOMAIN}`;

      // ── Gate 1's numbers (sheet AG): the list's strip in its three forms ─────────────────────
      // A visitor on drawings of their own, a sample on the canvas and a name typed: the strip in the
      // sign-in strip's place; signed in from it, the offer (which waits for something of the person's
      // own on the canvas); "Tell me when it can" pressed, the joined form. At 1280 px, light; and, for
      // the founder alone (the sheet draws no phone), the offer and the joined form at 375 px, into
      // tools/out/item-23b-evidence.
      const lister = await h.person();
      await lister.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await lister.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
      await lister.page.goto(`${server.origin}/studio`);
      await h.studioReady(lister);
      await lister.keys.clickOn('[data-ui="samples"]');
      await lister.keys.clickOn('[data-sample="cat"]');
      await lister.page.eval(`sceneStudio.store.select(null)`);
      await lister.keys.typeInto('#inspector [name="display-name"]', "Pia Morandi");
      await h.pressBeside(lister);
      const listStrip = (ui: string) => settled(() => lister.page.call<boolean>(`(ui) => !!document.querySelector('[data-ui="notice"] [data-ui="' + ui + '"]')`, ui), (ok) => ok, 10_000);
      await listStrip("list-sign-in");
      await sleep(3800); // the toast has gone
      await shot1280(lister, "studio-list-sign-in.png");
      await h.signIn(lister, "shots-list@example.com", '[data-ui="list-sign-in"]');
      await listStrip("list-join");
      // the studio opened again after the sign-in, with the drawing selected: nothing selected, as before
      await lister.page.eval(`sceneStudio.store.select(null)`);
      await lister.page.eval(`document.activeElement?.blur()`);
      await sleep(3800);
      await shot1280(lister, "studio-list-offer.png");
      /** The studio at 375 px, into the evidence alone (the sheet draws no phone): then back at 1280. */
      const phoneShot = async (name: string) => {
        await lister.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
        await sleep(800); // the studio lays itself out for a phone
        mkdirSync(join(root, "tools", "out", "item-23b-evidence"), { recursive: true });
        writeFileSync(join(root, "tools", "out", "item-23b-evidence", name), await lister.page.screenshot());
        console.log(`wrote tools/out/item-23b-evidence/${name}`);
        await lister.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
        await sleep(800);
      };
      await phoneShot("studio-list-offer-375.png");
      await lister.keys.clickOn('[data-ui="list-join"]');
      await listStrip("list-leave");
      await lister.page.eval(`document.activeElement?.blur()`);
      // the pointer off the button it pressed, so that it is drawn at rest
      await lister.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 600 });
      await sleep(3800);
      await shot1280(lister, "studio-list-joined.png");
      await phoneShot("studio-list-joined-375.png");

      // ── Gate 1's numbers (sheet AG): /admin's "Pages and Pro" and the one question, on a server
      // and a database of their own (tools/gate-checks.ts), with sheet AG's numbers; the email at
      // the stand-in for Resend, its link opened, and "Very disappointed" pressed ──────────────
      const gateSecret = randomUUID(), gateServer = await ownServer(found.stack, stand!.env, gateSecret, PORT + 1);
      const g = accountPeople({ chrome, origin: gateServer.origin, stack: found.stack });
      try {
        await seedSheet(gateServer.sql);
        const gateAdmin = await g.person();
        await gateAdmin.page.goto(`${gateServer.origin}/studio`);
        await g.studioReady(gateAdmin);
        await g.signIn(gateAdmin, "shots-gate-admin@example.com");
        await gateServer.sql`update users set is_admin = true where email = 'shots-gate-admin@example.com'`;
        for (const [name, width, scheme] of [["app-admin-pages-light.png", 1024, "light"], ["app-admin-pages-dark.png", 1024, "dark"], ["app-admin-pages-375.png", 375, "light"]] as const) {
          await gateAdmin.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
          await gateAdmin.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: scheme }] });
          await gateAdmin.page.goto(`${gateServer.origin}/admin`);
          await settled(() => gateAdmin.page.eval<number>(`document.querySelectorAll('[data-ui="pages-fact"]').length`), (n) => n === 6, 10_000);
          await gateAdmin.page.eval(`document.fonts.ready`);
          // the section alone, as speed's pictures have theirs, the page as tall as it is
          const height = await gateAdmin.page.eval<number>(`document.documentElement.scrollHeight`);
          await gateAdmin.page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
          await sleep(400); // past the colours' transitions
          const clip = await gateAdmin.page.eval<{ x: number; y: number; width: number; height: number }>(`(() => { const s = document.querySelector('[data-ui="pages-pro"]').getBoundingClientRect(), c = document.querySelector('[data-ui="pages-pro"]').parentElement.getBoundingClientRect(), m = ${width === 375 ? 0 : 24};
            return { x: Math.max(0, c.left - m), y: s.top - 32, width: Math.min(innerWidth, c.width + 2 * m), height: s.height + 32 + 24 }; })()`);
          const png = await gateAdmin.page.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } });
          writeFileSync(join(out, name), Buffer.from(png.data, "base64"));
          console.log(`wrote docs/design/${name}`);
        }
        // the question: an account whose page went online 30 days ago, asked by the nightly job; its link, then a press
        await seed(gateServer.sql, "shots-asked", 1, 30.01);
        const mailFrom = stand!.mail.length;
        await fetch(`${gateServer.origin}/nightly`, { headers: { "user-agent": "vercel-cron/1.0", authorization: `Bearer ${gateSecret}` } });
        const asked = await settled(() => Promise.resolve(stand!.mail.slice(mailFrom).find((m) => m.subject === "One question about Scena")), (m) => !!m, 15_000);
        const key = /\/question\/([0-9a-f]{32})\n/.exec(asked?.text ?? "")?.[1];
        if (!key) throw new Error("the question's email did not come to the stand-in");
        const link = `${gateServer.origin}/question/${key}`;
        const answerer = await g.person();
        for (const [path, name, ready] of [[link, "app-question.png", '[data-ui="answer-very"]'], [`${gateServer.origin}/question/${"0".repeat(32)}`, "app-question-gone.png", '[data-ui="question-gone"]']] as const) {
          await answerer.page.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
          await answerer.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
          await answerer.page.goto(path);
          await settled(() => answerer.page.call<boolean>(`(ready) => !!document.querySelector(ready)`, ready), (ok) => ok, 10_000);
          await answerer.page.eval(`document.fonts.ready`);
          await shot1280(answerer, name);
        }
        await answerer.page.goto(link);
        await settled(() => answerer.page.eval<boolean>(`!!document.querySelector('[data-ui="answer-very"]')`), (ok) => ok, 10_000);
        await answerer.keys.clickOn('[data-ui="answer-very"]');
        await settled(() => answerer.page.eval<boolean>(`!!document.querySelector('[data-ui="question-thanks"]')`), (ok) => ok, 10_000);
        await answerer.page.eval(`document.activeElement?.blur()`);
        await shot1280(answerer, "app-question-thanks.png");

        // the page a reminder's link opens (item 25, sheet AI), on the same server: an account's first
        // reminder's row, its key the shots' own; the question light, dark and on a phone; "Stop these
        // emails" pressed; and a link that does not work
        const stopKey = newKey(), [stopper] = await seed(gateServer.sql, "shots-stop", 1, 1);
        await gateServer.sql`insert into onboarding_emails (user_id, kind, key_sha256, sent_at) values (${stopper!.user}, 'reminder-1', ${keyHashOf(stopKey)}, now())`;
        const stopAt = (key: string, scheme: "light" | "dark", width: number) => answerer.page.send("Emulation.setDeviceMetricsOverride", width === 375 ? { width, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 768, deviceScaleFactor: 1, mobile: false })
          .then(() => answerer.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: scheme }] }))
          .then(() => answerer.page.goto(`${gateServer.origin}/emails/${key}`));
        const shown = (ui: string) => settled(() => answerer.page.call<boolean>(`(ui) => !!document.querySelector('[data-ui="' + ui + '"]')`, ui), (ok) => ok, 10_000).then(() => answerer.page.eval(`document.fonts.ready`));
        for (const [name, width, scheme] of [["app-emails-stop.png", 1024, "light"], ["app-emails-stop-dark.png", 1024, "dark"], ["app-emails-stop-375.png", 375, "light"]] as const) {
          await stopAt(stopKey, scheme, width);
          await shown("stop-press");
          await shot1280(answerer, name);
        }
        await stopAt(stopKey, "light", 1024);
        await shown("stop-press");
        await answerer.keys.clickOn('[data-ui="stop-press"]');
        await shown("stop-done");
        await answerer.page.eval(`document.activeElement?.blur()`);
        await shot1280(answerer, "app-emails-stopped.png");
        await stopAt("0".repeat(32), "light", 1024);
        await shown("stop-gone");
        await shot1280(answerer, "app-emails-gone.png");
      } finally {
        await g.done();
        await gateServer.close();
      }
    } finally {
      await h.done();
    }
  }
  server.stop();
}
await stand?.close();

await chrome.close();
