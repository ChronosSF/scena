// The checks of tools/verify-web.ts for a page taken down for abuse (docs/adr/0016-abuse-controls.md),
// against the local stack, the stand-ins for R2, KV, Web Risk and Resend (tools/outside.ts) and the
// edge Worker in workerd (apps/edge/local.ts), whose KV and R2 the stand-ins write into. The nightly
// job is asked for as Vercel's Cron asks, a GET with the secret verify-web.ts gave the server; the
// admin's take-down and allowing again, which have no button yet (item 11b), are their operations
// as /admin's buttons will call them, on the stack's database. Checks wait for state, never for
// time: the address is watched for the isolate's minute, as the pipeline's checks watch it.
//
// What is checked, in order: the job's address answering as an address with nothing at it, for
// anyone but its scheduler, and doing nothing then; issue 28's test, end to end (a page published
// with a clean link, the stand-in then listing it, one run of the job: the page down in the
// database and at the edge, its owner's email at the stand-in with the words of sheet T, and the
// studio saying so, in the tab open, in another tab at its next answer, after a reload and after
// Back and Forward, at 1440 and at 375 px, where the strip's words wrap and nothing runs off; the
// owner changing the link and publishing again, the strip gone, and no version before it offered);
// then a page the admin takes
// down (email 2, the strip, Publish off and pressing it doing nothing, a tab that had not heard
// refused by the server, after a reload and after Back and Forward), allowed again and published;
// and no error logged.

import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { allowPublishing, createUser, followAddress, getPageById, getPageByUser, getUser, noteLinksChecked, pagesAstray, pagesToCheck, publicationOf, takePageDown, takePublishTurn } from "@scena/db";
import { publishedOf, type Down } from "../apps/web/publishing/answer.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { readEmailConfig } from "../apps/web/publishing/config.ts";
import { DOWN, EMAIL, HINT, LIVE, STOPPED } from "../apps/web/publishing/messages.ts";
import { mailerOf } from "../apps/web/publishing/outside.ts";
import { takeDownFor, type TakeDownQueries } from "../apps/web/publishing/takedown.ts";
import { FIELD } from "./address-checks.ts";
import { accountPeople, HEAR } from "./autosave-checks.ts";
import { settled } from "./checks.ts";
import { publishingPeople, type Answer, type PipelineRun } from "./pipeline-checks.ts";
import { moreMenu } from "./publish-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";

export interface TakeDownRun extends PipelineRun {
  /** The job's secret, as the server was given it. */
  secret: string;
}

/**
 * The strip while a page is taken down, as a person sees it: its words, its first sentence in bold,
 * its tone and whether its icon is in the theme's warning colour, its height and lines, whether it
 * has an X or a control, whether any of it is cut or runs off the screen, and whether what is
 * placed under the bar and the strip (the toast, the Preview's frame: --ui-h-above) starts where it ends.
 */
interface Strip { words: string; lead: string; tone: string; warn: boolean; height: number; lines: number; x: boolean; controls: number; cut: boolean; inside: boolean; under: number }
const STRIP_NOW = `(() => { const n = document.querySelector('[data-ui="notice"]'); if (!n) return null; const w = n.querySelector(".notice-words"), icon = n.querySelector("svg"), r = n.getBoundingClientRect();
  const probe = document.createElement("span"); probe.style.color = "var(--ui-warn)"; n.append(probe); const warn = getComputedStyle(probe).color; probe.remove();
  const below = document.createElement("div"); below.style.cssText = "position: fixed; top: var(--ui-h-above); left: 0; width: 1px; height: 1px"; document.querySelector(".app").after(below); const under = below.getBoundingClientRect().top; below.remove();
  return { words: w.innerText.split("\\n").join(" ").trim(), lead: (w.querySelector("b") || {}).textContent || "", tone: n.dataset.tone || "", warn: getComputedStyle(icon).color === warn,
    height: Math.round(r.height), lines: Math.round((w.clientHeight - 8) / parseFloat(getComputedStyle(w).lineHeight)), x: !!n.querySelector('[data-ui="notice-hide"]'), controls: n.querySelectorAll("button, a").length,
    cut: w.scrollWidth > w.clientWidth + 0.5 || w.scrollHeight > w.clientHeight + 0.5,
    inside: [n, ...n.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) && document.documentElement.scrollWidth <= innerWidth,
    under: Math.round(under - r.bottom) }; })()`;
/** The Publish button's state beyond its face: off, and said to be so, while the page is held. */
const OFF_NOW = `(() => { const b = document.querySelector('[data-ui="publish"]'); return b ? { off: b.dataset.off === "true", disabled: b.getAttribute("aria-disabled") === "true", busy: b.getAttribute("aria-busy") === "true" } : null; })()`;
const HINT_NOW = `(document.querySelector('[data-ui="address-row"] .field-hint') || {}).textContent || ""`;

export async function takeDownChecks({ chrome, origin, stack, check, out, here, secret }: TakeDownRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql, person, counted, toStudio, chooseDesk, newAddress, stored, signIn, viaHome, backAndForward, sameDocument, pressBeside, heard, errors, done } = h;
  type Person = Awaited<ReturnType<typeof person>>;
  const run = Date.now().toString(36);
  // what the pipeline's checks listed is theirs: only these checks' own links are listed from here
  here.stand.unsafe.clear();

  const { button, shown, publishNow, closeShown, typeUrl, fillLinks, atAddress } = publishingPeople(h, here);
  const strip = (p: Person) => p.page.eval<Strip | null>(STRIP_NOW);
  const off = (p: Person) => p.page.eval<{ off: boolean; disabled: boolean; busy: boolean } | null>(OFF_NOW);
  const hint = (p: Person) => p.page.eval<string>(HINT_NOW);
  const publishes = async (p: Person) => (await h.actionsSent(p)).filter((a) => !!a.body?.includes('"revision"')).length;
  const nothingHere = (a: Answer) => a.status === 404 && a.body.toString().includes("Nothing here yet");
  /**
   * The tab is looked at again: brought to the front of its browser (a tab behind another is hidden,
   * and asks nothing), and its window takes the focus, as the browser says it; it asks the server
   * what the account has now (at most every 15 s).
   */
  const lookUntil = async <T>(p: Person, read: () => Promise<T>, ok: (v: T) => boolean) => {
    await p.page.send("Page.bringToFront");
    return settled(async () => { await p.page.eval(`window.dispatchEvent(new Event("focus"))`); return read(); }, ok, 30_000);
  };
  /** Why the page is not live, as the database has it, with when in milliseconds. */
  const downOf = async (pageId: string): Promise<Down | null> => {
    const [row] = await sql<{ down: { at: string } | null }[]>`select taken_down as down from pages where id = ${pageId}`;
    return row?.down ? ({ ...row.down, at: new Date(row.down.at).getTime() } as Down) : null;
  };
  /** The nightly job asked for, as Vercel's Cron asks: a GET with the secret as a bearer token, and its own user agent; or as `init` says. */
  const CRON = { "user-agent": "vercel-cron/1.0" };
  const job = (init: RequestInit = { headers: { ...CRON, authorization: `Bearer ${secret}` } }) => fetch(`${origin}/nightly`, init);

  /** Changes the shop link's address in the inspector, as a person types it, and waits until the account has it. */
  async function retype(p: Person, address: string, url: string) {
    await typeUrl(p, "shop", url);
    await settled(async () => ({ url: (await h.pageOf(address))?.draft.links.shop?.url, saying: (await h.indicator(p))?.saving }), (s) => s.url === url && s.saying === "saved", 10_000);
  }
  /** Signs a new person in, on Pia's desk with every link given an address (the shop's typed: `shop`, when given), and publishes at `handle` through the address picker. */
  async function publisher(what: string, handle: string, shop?: string) {
    const p = await counted(), address = newAddress(what);
    await toStudio(p);
    await chooseDesk(p);
    await signIn(p, address);
    await fillLinks(p);
    if (shop) await retype(p, address, shop);
    await settled(async () => (await h.pageOf(address))?.draft.links.shop?.url, (u) => !!u, 10_000);
    await h.indicatorAt(p, "saved");
    await p.keys.clickOn('[data-ui="publish"]');
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
    await p.keys.typeInto(FIELD, handle);
    await settled(() => p.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    await p.keys.clickOn('[data-ui="address-take"]');
    const live = await settled(() => shown(p), (d) => !!d && d.kind === "live-dialog", 15_000);
    await p.keys.clickOn('dialog[open] [data-ui="live-done"]');
    await settled(() => shown(p), (d) => !d, 5000);
    return { p, address, live: live?.title === LIVE.title };
  }
  const publishFromStudio = async (p: Person) => (await publishNow(p)).shown;
  /** The take-downs' queries on the stack's database, with the edge and Resend's stand-ins: what /admin's button will call. */
  const takeDownQueries = (): TakeDownQueries => {
    const email = readEmailConfig(here.env);
    if (!email?.ok) throw new Error("the stand-ins' email is not set up");
    return {
      pageOf: (u) => getPageByUser(db, u), published: async (p) => publishedOf(await publicationOf(db, p)), follow: (input, tell) => followAddress(db, input, tell),
      turn: (u) => takePublishTurn(db, u), outside: here.outside, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
      pageById: (id) => getPageById(db, id), takeDown: (input, tell) => takePageDown(db, input, tell), toCheck: () => pagesToCheck(db), checked: (id) => noteLinksChecked(db, id),
      astray: () => pagesAstray(db), emailOf: async (u) => (await getUser(db, u))?.email ?? null, mail: mailerOf(email.config), now: () => Date.now(),
    };
  };

  try {
    // ── the job's address, for anyone but its scheduler ───────────────────────────────────
    const asNothing = await Promise.all([
      job({ headers: CRON }), job({ headers: { ...CRON, authorization: "Bearer not-the-secret" } }), job({ headers: { ...CRON, authorization: secret } }),
      job({ method: "POST", headers: { ...CRON, authorization: `Bearer ${secret}` } }), fetch(`${origin}/no-such-page`),
    ].map(async (r) => { const a = await r; const html = await a.text(); return { status: a.status, notFound: /<h1[^>]*>Page not found<\/h1>/.test(html), policy: !!a.headers.get("content-security-policy") }; }));
    check("the nightly job's address, asked with no secret, with another, with the bare secret and no \"Bearer\", or as a POST with the secret, answers as an address with nothing at it does: 404, the app's own \"Page not found\", under the policy",
      asNothing.every((a) => a.status === 404 && a.notFound && a.policy), asNothing);

    // ── issue 28's test: a URL that turns bad is unpublished within 24 hours ──────────────
    const handle = `td-${run}`, shopUrl = `https://shop-${run}.example/sale`;
    const { p: pia, address: piaAddress, live: piaLive } = await publisher("td-pia", handle, shopUrl);
    const atFirst = await atAddress(handle, (a) => a.status === 200);
    // the studio's route as it was first sent, before the take-down, for Back and Forward to bring back
    await viaHome(pia);
    await pia.page.eval(HEAR);
    // another tab of the same browser, open since before the take-down
    const piaTab = await person(pia.context);
    await toStudio(piaTab);
    const s1 = await stored(piaAddress);
    check("a page published with a clean link, from the studio: live at its address, Published", piaLive && s1.status === "published" && atFirst.status === 200 && (await button(pia))?.face === "published", { status: s1.status, at: atFirst.status });

    here.stand.unsafe.set(shopUrl, "SOCIAL_ENGINEERING");
    // asked by anyone else meanwhile: nothing is done
    await Promise.all([job({ headers: CRON }), job({ method: "POST", headers: { ...CRON, authorization: `Bearer ${secret}` } })]);
    const untouched = (await stored(piaAddress)).status;
    const mails = here.stand.mail.length;
    const started = Date.now();
    const answer = await job();
    const took = Date.now() - started, numbers = await answer.json() as Record<string, number>;
    const s2 = await stored(piaAddress), down = await downOf(s2.id);
    const links = [{ slot: "shop", name: s1.draft.links.shop!.title.trim() || "shop", url: shopUrl }];
    check("one run of the nightly job, asked with its secret, answers its numbers and nothing else, and takes the page down in the database: not live, the address and the draft kept, taken down by the check for the shop link",
      untouched === "published" && answer.status === 200 && JSON.stringify(Object.keys(numbers)) === JSON.stringify(["checked", "takenDown", "unchecked", "followed", "waiting"]) && Object.values(numbers).every(Number.isInteger)
      && numbers.takenDown! >= 1 && s2.status === "unpublished" && s2.live === null && s2.handle === handle && down?.by === "check"
      && JSON.stringify(down.links.map(({ slot, name, url }) => ({ slot, name, url }))) === JSON.stringify(links),
      { numbers, status: s2.status, down });
    console.log(`NOTE  one run of the nightly job over the stack's ${numbers.checked! + numbers.unchecked!} live pages due (these checks' and every earlier run's not asked about in the last day): ${took} ms, ${JSON.stringify(numbers)}`);
    const sent = here.stand.mail.slice(mails).filter((m) => m.to === piaAddress);
    const email1 = EMAIL.checked(handle, links);
    check("its owner's email is at the stand-in, once, with the words of sheet T's email 1, from Scena, replies to the address set up",
      sent.length === 1 && sent[0]!.subject === email1.subject && sent[0]!.text === email1.text && sent[0]!.from === here.env.SCENA_EMAIL_FROM && sent[0]!.replyTo === here.env.SCENA_EMAIL_REPLY_TO, sent);
    const gone = await atAddress(handle, nothingHere);
    check("the address shows \"Nothing here yet\", the Worker's page for an address with no live revision, within the isolate's minute: the edge was told", nothingHere(gone), { status: gone.status });

    // the studio: the tab open hears it at its next answer from the server
    const checkedDown = { by: "check" as const, at: down!.at, links };
    const words = `${DOWN.lead(checkedDown, Date.now())} ${DOWN.text(checkedDown)}`;
    const seen = await lookUntil(pia, () => strip(pia), (s) => s?.words === words);
    // the strip is drawn a moment before it is said (the live region takes its words 30 ms later): wait for them, then count
    const said = (await settled(() => heard(pia), (all) => all.includes(words), 5000)).filter((t) => t === words).length;
    const piaHint = await hint(pia), piaButton = await button(pia), piaOff = await off(pia);
    check("the studio says so: the strip under the top bar with the words of sheet S, the warning icon in the theme's warning colour, no X and no control, said once; the row's hint \"Taken down on …\"; Publish as for a page not published, and on",
      seen?.words === words && seen.lead === DOWN.lead(checkedDown, Date.now()) && seen.tone === "warn" && seen.warn && !seen.x && seen.controls === 0 && !seen.cut && seen.inside && seen.under === 0
      && said === 1 && piaHint === HINT.down(down!.at, Date.now()) && piaButton?.face === "publish" && piaButton.primary && !piaButton.dimmed && piaOff?.off === false && !piaOff.disabled,
      { strip: seen, said, hint: piaHint, button: piaButton, off: piaOff });
    writeFileSync(join(out, "web-takedown-check-1440.png"), await pia.page.screenshot());
    const other = await lookUntil(piaTab, () => strip(piaTab), (s) => s?.words === words);
    check("in another tab, at its next answer from the server", other?.words === words && (await hint(piaTab)) === HINT.down(down!.at, Date.now()), other);
    // at 375 px: the words wrap, nothing runs off, and what is under the strip starts where it ends
    await pia.page.send("Page.bringToFront");
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    const phone = await settled(() => strip(pia), (s, before) => !!s && JSON.stringify(s) === JSON.stringify(before), 5000);
    check("at 375 px the strip's words wrap, all of them, and nothing runs off; what is placed under the bar and the strip starts where the strip ends",
      phone?.words === words && phone.lines >= 2 && phone.height > 40 && !phone.cut && phone.inside && phone.under === 0, phone);
    writeFileSync(join(out, "web-takedown-check-375.png"), await pia.page.screenshot());
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // Back and Forward bring the studio's route back as it was first sent (live, Published): the strip says what the server says now
    await backAndForward(pia);
    const afterBF = await settled(() => strip(pia), (s) => s?.words === words, 15_000);
    check("after Back and Forward, which bring back the route as first sent, before the take-down: the strip all the same", (await sameDocument(pia)) && afterBF?.words === words && (await button(pia))?.face === "publish", afterBF);
    await toStudio(pia);
    const reloaded = await settled(() => strip(pia), (s) => s?.words === words, 15_000);
    check("after a reload: the strip and the hint", reloaded?.words === words && (await hint(pia)) === HINT.down(down!.at, Date.now()), reloaded);

    // the owner changes the link and publishes again: live, and the strip gone
    await retype(pia, piaAddress, `https://shop-${run}.example/new`);
    const again = await publishFromStudio(pia);
    await closeShown(pia);
    const s3 = await stored(piaAddress);
    const stripGone = await settled(() => strip(pia), (s) => s === null, 10_000);
    const back = await atAddress(handle, (a) => a.status === 200);
    check("the owner changes the link and publishes again: \"Your page is live\", the page live at its address, the strip gone, the row's hint Published, nothing kept of the take-down",
      again?.kind === "live-dialog" && s3.status === "published" && stripGone === null && back.status === 200 && (await downOf(s3.id)) === null && (await hint(pia)).startsWith("Published on "), { dialog: again?.kind, status: s3.status, at: back.status });
    // what was taken down, and what was published before it, is no version to go back to
    const piaMenu = await moreMenu(pia);
    check("published again after the take-down, the More menu has no \"Publish the version before…\": nothing published up to the take-down can be gone back to",
      piaMenu.items.some((i) => i.startsWith("menu-unpublish")) && !piaMenu.items.some((i) => i.startsWith("menu-publish-before")), piaMenu.items);

    // ── a page the admin takes down: held until allowed ───────────────────────────────────
    // Kim publishes in one tab and goes on in another, where she changes a word: that tab's Publish
    // is a publish of a change (its button says Publish), which it presses before it has heard.
    const kimHandle = `tk-${run}`;
    const { p: kimFirst, address: kimAddress } = await publisher("td-kim", kimHandle);
    const kim = await person(kimFirst.context);
    await toStudio(kim);
    await h.typeTitle(kim, "Changed before the take-down");
    await pressBeside(kim);
    await h.savedAs(kim, kimAddress, "Changed before the take-down");
    await viaHome(kim);
    const admin = await createUser(db, { id: randomUUID(), email: newAddress("td-admin") });
    if (!admin.ok) throw new Error(admin.problems.join("; "));
    const k1 = await stored(kimAddress);
    const kimMails = here.stand.mail.length;
    const taken = await takeDownFor(takeDownQueries(), { adminId: admin.user.id, pageId: k1.id, reason: "phishing" });
    const kimDown = await downOf(k1.id);
    const email2 = EMAIL.held(kimHandle, "phishing"), sent2 = here.stand.mail.slice(kimMails);
    check("the admin's take-down, for a reason: the page down and held in the database, its owner's email 2 at the stand-in with the words of sheet T, once",
      taken.ok && taken.changed && kimDown?.by === "admin" && (kimDown as { reason?: string }).reason === "phishing" && (await stored(kimAddress)).live === null
      && sent2.length === 1 && sent2[0]!.to === kimAddress && sent2[0]!.subject === email2.subject && sent2[0]!.text === email2.text, { taken: taken.ok && taken.changed, down: kimDown, sent: sent2.length });
    const kimGone = atAddress(kimHandle, nothingHere);
    const heldDown = { by: "admin" as const, at: kimDown!.at, reason: "phishing" as const };
    const heldWords = `${DOWN.lead(heldDown, Date.now())} ${DOWN.text(heldDown)}`;
    // the tab had not heard: its Publish goes to the server, which refuses it
    const unheard = await button(kim);
    const refused = await publishFromStudio(kim);
    const tabNow = { strip: await settled(() => strip(kim), (s) => s?.words === heldWords, 10_000), off: await off(kim) };
    check("a tab that had not heard presses Publish: the server refuses it, whatever the browser showed; the dialog says what the strip says, the strip comes, and Publish goes off",
      unheard?.face === "publish" && refused?.kind === "stopped-dialog" && refused.reason === "held" && refused.title === STOPPED.title && refused.text === heldWords && refused.rows.length === 0
      && tabNow.strip?.words === heldWords && tabNow.off?.off === true && (await stored(kimAddress)).live === null, { unheard: unheard?.face, refused, tab: tabNow });
    await closeShown(kim);
    const kimStrip = await strip(kim), kimButton = await button(kim), kimOff = await off(kim), before = await publishes(kim);
    // pressed, by the pointer and by the keyboard: nothing goes, and the face stays
    await kim.keys.clickOn('[data-ui="publish"]');
    await kim.page.eval(`document.querySelector('[data-ui="publish"]').focus()`);
    await kim.keys.pressEnter();
    await kim.page.call(`() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    const pressed = { button: await button(kim), sent: (await publishes(kim)) - before, dialog: await shown(kim) };
    check("the studio of a held page: the strip with the admin's words, the warning icon, no control; Publish as for a page not published, off (dimmed, and said to be off to assistive technology as Publishing… is); pressing it does nothing; the row's hint",
      kimStrip?.words === heldWords && kimStrip.lead === DOWN.lead(heldDown, Date.now()) && kimStrip.tone === "warn" && kimStrip.warn && kimStrip.controls === 0 && kimButton?.face === "publish" && kimButton.dimmed
      && kimOff?.off === true && kimOff.disabled && !kimOff.busy && pressed.button?.face === "publish" && pressed.sent === 0 && pressed.dialog === null && (await hint(kim)) === HINT.down(kimDown!.at, Date.now()),
      { strip: kimStrip, button: kimButton, off: kimOff, pressed });
    writeFileSync(join(out, "web-takedown-held-1440.png"), await kim.page.screenshot());
    await backAndForward(kim);
    const kimSame = await sameDocument(kim);
    const kimBF = await settled(async () => ({ strip: await strip(kim), off: await off(kim) }), (s) => s.strip?.words === heldWords && !!s.off?.off, 15_000);
    await toStudio(kim);
    const kimReload = await settled(async () => ({ strip: await strip(kim), off: await off(kim) }), (s) => s.strip?.words === heldWords && !!s.off?.off, 15_000);
    check("after Back and Forward, which bring back the route as first sent, before the take-down, and after a reload: the strip, and Publish off",
      kimSame && kimBF.strip?.words === heldWords && !!kimBF.off?.off && kimReload.strip?.words === heldWords && !!kimReload.off?.off, { kimBF, kimReload });
    const kimAt = await kimGone;
    check("the held page's address shows \"Nothing here yet\" within the isolate's minute", nothingHere(kimAt), { status: kimAt.status });

    // allowed again: the hold goes, and the owner publishes
    const allowed = await allowPublishing(db, { pageId: k1.id, adminId: admin.user.id });
    const free = await lookUntil(kim, async () => ({ strip: await strip(kim), off: await off(kim), hint: await hint(kim) }), (s) => s.strip === null && s.off?.off === false);
    const republished = await publishFromStudio(kim);
    await closeShown(kim);
    const kimBack = await atAddress(kimHandle, (a) => a.status === 200);
    check("allowed again: the strip goes, the hint says \"Not published.\", Publish is on; published, the page is live at its address",
      allowed.ok && allowed.changed && free.strip === null && free.off?.disabled === false && free.hint === HINT.unpublished && republished?.kind === "live-dialog" && (await stored(kimAddress)).status === "published" && kimBack.status === 200,
      { free, dialog: republished?.kind, at: kimBack.status });

    const logged = errors();
    check("no page of these checks logged an error", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await done();
  }
}
