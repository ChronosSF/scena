// The checks of tools/verify-web.ts for what follows from a page being published
// (docs/adr/0011-page-revisions.md), against the local stack, in headless Chrome. The people are
// tools/autosave-checks.ts's (accountPeople): each in a browser context of their own, signing in
// by the code, with the database read through the stack's Postgres. A page is published here as
// another device would publish it, by calling @scena/db's operation from the check, its revision
// made ready by the pipeline's own upload and the local edge told; the Publish button itself is
// tools/pipeline-checks.ts's.
//
// What is checked, in order: a page with an address and nothing published, whose row says so
// and whose menu has nothing of publishing; published from another device, what the row and the
// menu say; the strip, which does not come while the person types, nor moves anything then, nor
// asks the server anything at a change, and comes as they leave the field, 40 px, with no X, said
// once; typed back to what is published, it goes, again not under the typing; "Revert to last
// published", its confirmation, Cancel, and what it sets aside; again with a copy already kept;
// "Publish the version before", which leaves the work as it is, so the strip shows; "Unpublish";
// Unpublish, the version before and Revert, each done when another device has saved, published or
// unpublished in between, with what the tab says and sends then; one dialog at a time, with the
// question of which version to keep; Back and Forward; another tab, which writes nothing in this
// browser for what it hears; the dates in two time zones; where the page is as the strip comes and
// goes, at 375, 1024, 1280 and 1440 px, in Edit and in Preview; a phone and laptop widths; the
// strip's sentence at its longest, with its button giving way below a width; and no error logged.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { changeHandle, publishPage, publishVersionBefore, unpublishPage, type Published as Done } from "@scena/db";
import { at, publicUrl } from "../apps/web/address/messages.ts";
import { NOTICES, dayAndTime } from "../apps/web/drafts/messages.ts";
import { CONFIRM, HINT, MENU, REVERTED_ASIDE, STRIP, revertSaid, said } from "../apps/web/publishing/messages.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { upload } from "../apps/web/publishing/decide.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { teller } from "../apps/web/publishing/edge.ts";
import type { Outside } from "../apps/web/publishing/outside.ts";
import type { Browser, Page } from "./cdp.ts";
import { FIELD, ROW_NOW, type Row } from "./address-checks.ts";
import { HEAR, accountPeople, type Notice, type Place } from "./autosave-checks.ts";
import { settled, type input } from "./checks.ts";
import type { Stack } from "./stack.ts";
import { FONTS_DIR } from "./typefaces.ts";

export interface PublishRun {
  chrome: Browser;
  origin: string;
  stack: Stack;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
  /** The pipeline's storage and pointers, as the server has them: the local edge's stand-ins (tools/pipeline-checks.ts, startPublishing). */
  outside: Outside;
}

/** A confirmation of a way back from the published page, while it is open. */
interface Confirming { kind: string; title: string; text: string; go: string; primary: boolean; danger: boolean; color: string; heading: boolean; open: number; inside: boolean }
const CONFIRMING_NOW = `(() => { const d = document.querySelector('dialog[open] [data-ui="publishing-dialog"]'); if (!d) return null; const go = d.querySelector('[data-ui="confirm-go"]'), r = d.closest("dialog").getBoundingClientRect();
  return { kind: d.dataset.kind, title: d.querySelector(".dlg-title").textContent, text: d.querySelector(".dlg-text").textContent, go: go.textContent, primary: go.classList.contains("btn-primary"),
    danger: go.classList.contains("btn-danger"), color: getComputedStyle(go).color, heading: document.activeElement === d.querySelector(".dlg-title"), open: document.querySelectorAll("dialog[open]").length,
    inside: r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }; })()`;

/** The More menu's items while it is open: each one's data-ui and its words, and whether all are in the window. */
const MENU_NOW = `(() => { const m = document.querySelector('[role="menu"]'); if (!m) return null; const r = m.getBoundingClientRect();
  return { items: [...m.querySelectorAll('[role="menuitem"]')].map((i) => i.dataset.ui + " " + i.querySelector(".menu-text").textContent), inside: r.left >= 0 && r.right <= innerWidth }; })()`;

/** The More menu's items, as `p` sees them: opened, read, and closed again (this file's checks, and tools/takedown-checks.ts). */
export async function moreMenu(p: { page: Page; keys: ReturnType<typeof input> }) {
  await p.keys.clickOn('[data-ui="more"]');
  const seen = await settled(() => p.page.eval<{ items: string[]; inside: boolean } | null>(MENU_NOW), (m) => !!m && m.items.length > 0);
  await p.keys.keyWith("Escape", "Escape", 0, 27);
  await settled(() => p.page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (gone) => gone);
  return seen ?? { items: [], inside: false };
}

/**
 * The live page's two links, the strip's address and the row's, each where it is drawn (null where
 * it is not): where it leads, how it opens, and whether it has its icon. With `words`, whether the
 * strip's words are as wide as they would be with no link in them.
 */
interface LiveLink { href: string | null; target: string; rel: string; icon: boolean }
const LINKS_NOW = `(() => { const one = (a) => !a || !a.getClientRects().length ? null : { href: a.getAttribute("href"), target: a.target, rel: a.rel, icon: !!a.querySelector("svg") };
  const w = document.querySelector(".notice-words"), a = w && w.querySelector("a");
  let same = null;
  // the words' own width, a range over them, with the link and with plain text in its place
  const wide = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; };
  if (a && a.getClientRects().length) { const plain = w.cloneNode(true); plain.querySelector("a").replaceWith(a.textContent); plain.style.position = "absolute"; plain.style.visibility = "hidden";
    w.after(plain); same = Math.abs(wide(plain) - wide(w)) < 0.01; plain.remove(); }
  return { strip: one(a), row: one(document.querySelector('[data-ui="address-link"]')), same }; })()`;

/**
 * Holds the question a tab asks the server when it is looked at again, or opens again in its
 * document (the server action that carries nothing), until `__letLooksGo()`; counts them in
 * `__looksHeld`. Next.js sends its server actions one at a time, so nothing else may be sent
 * meanwhile.
 */
const HOLD_LOOKS = `(() => { const send = window.fetch; let release = () => {}; const held = new Promise((r) => { release = r; }); window.__looksHeld = 0;
  window.__letLooksGo = () => release();
  window.fetch = function (resource, init) {
    const look = !!init && init.body === "[]" && new Headers(init.headers || {}).has("next-action");
    if (!look) return send.apply(this, arguments);
    window.__looksHeld++;
    const args = arguments;
    return held.then(() => send.apply(this, args)); }; })()`;

/** The moment `ms` as a person in `zone` reads it, as the studio writes it (drafts/messages.ts, dayAndTime), for a zone this machine is not in. */
function inZone(ms: number, zone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "long" }).format(ms);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);
  return `${day}, ${time}`;
}

export async function publishChecks({ chrome, origin, stack, check, out, outside }: PublishRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql, person, studioReady, actionsSent, savesSent, titleIn, chooseDesk, typeTitle, stored, revisionsOf, saveElsewhere, savedAs } = h;
  const { notice, place, topBar, dialogs, heard, toast, aside, focused, counted, toStudio, pressBeside } = h;
  type Person = Awaited<ReturnType<typeof person>>;
  const run = Date.now().toString(36);

  const row = async (p: Person) => { await p.page.eval(`sceneStudio.store.select(null)`); return p.page.eval<Row | null>(ROW_NOW); };
  const confirming = (p: Person) => p.page.eval<Confirming | null>(CONFIRMING_NOW);
  /** The toast once it says `text`, or as it is when it never does. */
  const toastSays = (p: Person, text: string) => settled(() => toast(p), (t) => t.text === text, 10_000);
  const menu = moreMenu;
  const publishing = (items: string[]) => items.filter((i) => i.startsWith("menu-publish-before") || i.startsWith("menu-unpublish"));
  /** Chooses a More menu item, and waits for its confirmation. */
  const choose = async (p: Person, ui: string) => {
    await p.keys.clickOn('[data-ui="more"]');
    // the menu is open, with its items in their place, before one is chosen; one it does not have is no confirmation
    if (!(await p.keys.stillCenter(`[role="menu"] [data-ui="${ui}"]`, 3000))) {
      await p.keys.keyWith("Escape", "Escape", 0, 27);
      return null;
    }
    await p.keys.clickOn(`[data-ui="${ui}"]`);
    return settled(() => confirming(p), (c) => !!c && c.heading, 5000);
  };
  const confirmGo = async (p: Person) => { await p.keys.clickOn('dialog[open] [data-ui="confirm-go"]'); await settled(() => confirming(p), (c) => !c, 10_000); };
  /**
   * Puts the focus on what comes before `selector` in the keyboard's order and presses Tab: whether
   * the focus is then on it, shown (:focus-visible, an outline), with no box that cuts off what runs
   * past it cutting the ring off; and, Enter pressed on it, the address it follows and the target it
   * opens (the click it makes is held, so that no tab opens). Null when there is nothing to tab from.
   */
  async function byKeyboard(p: Person, selector: string) {
    const ready = await p.page.call<boolean>(`(sel) => { const t = document.querySelector(sel); if (!t || !t.getClientRects().length) return false;
      const all = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter((e) => e.tabIndex >= 0 && !e.disabled && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      const i = all.indexOf(t); if (i < 1) return false; all[i - 1].focus(); return document.activeElement === all[i - 1]; }`, selector);
    if (!ready) return null;
    await p.keys.keyWith("Tab", "Tab", 0, 9);
    const focus = await p.page.call<{ on: boolean; shown: boolean; clear: boolean }>(`(sel) => { const a = document.querySelector(sel), s = getComputedStyle(a), r = a.getBoundingClientRect();
      const e = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
      let clear = true;
      for (let b = a.parentElement; b; b = b.parentElement) { const bs = getComputedStyle(b); if (bs.overflowX === "visible" && bs.overflowY === "visible") continue;
        const q = b.getBoundingClientRect(), left = q.left + b.clientLeft, top = q.top + b.clientTop;
        if (r.left - e < left - 0.5 || r.top - e < top - 0.5 || r.right + e > left + b.clientWidth + 0.5 || r.bottom + e > top + b.clientHeight + 0.5) clear = false; }
      return { on: document.activeElement === a, shown: a.matches(":focus-visible") && s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2, clear }; }`, selector);
    await p.page.eval(`document.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a"); if (a) { window.__followed = { href: a.getAttribute("href"), target: a.target }; e.preventDefault(); } }, { capture: true, once: true })`);
    await p.keys.pressEnter();
    const followed = await settled(() => p.page.eval<{ href: string; target: string } | null>(`window.__followed || null`), (f) => !!f, 3000);
    await p.page.eval(`window.__followed = null`);
    return { ...focus, followed };
  }

  // ── the database, as another device has it ─────────────────────────────────────────────
  const entriesOf = async (pageId: string) => [...await sql<{ action: string }[]>`select action from audit_log where target = ${`page:${pageId}`} order by id`].map((e) => e.action);
  const ok = (r: Done) => { if (!r.ok) throw new Error(r.problems.join("; ")); return r; };
  // Another device, by the operations themselves, telling the local edge as the pipeline does
  // (tools/pipeline-checks.ts checks the pipeline whole). A page on the desk starts with no
  // addresses for its links, which a publish from the studio would stop at; these checks are
  // about what the studio shows of a published page, so the draft is rendered and uploaded as it is.
  const tell = teller(outside);
  /** Publishes the person's page as another device would: the revision made ready by the pipeline's own upload, from the draft the account has now, as the account publishes it (with the badge). */
  const publishElsewhere = async (email: string) => {
    const s = await stored(email), page = asPublished(s.draft, s.handle!);
    return ok(await publishPage(db, { pageId: s.id, userId: s.user, revision: s.revision, made: await upload(outside, s.id, page, (scene, document) => drawCard(scene, document, FONTS_DIR)), badge: page.badge }, tell)).publication.live!;
  };
  const unpublishElsewhere = async (email: string) => { const s = await stored(email); ok(await unpublishPage(db, { pageId: s.id, userId: s.user }, tell)); };
  const backElsewhere = async (email: string) => { const s = await stored(email); ok(await publishVersionBefore(db, { pageId: s.id, userId: s.user, from: s.live!, made: null }, tell)); };
  /** The tab is looked at again: it asks the server what the account has now (at most once in 15 seconds). */
  const lookAgain = (p: Person) => p.page.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
  /** Types `title` into the newsletter link's title, and leaves the field. */
  const typeAndLeave = async (p: Person, title: string) => { await typeTitle(p, title); await pressBeside(p); };

  try {
    // ── a page with an address, nothing published ─────────────────────────────────────────
    const pia = await counted(), piaAddress = h.newAddress("pub-pia"), handle = `pia-${run}`;
    await toStudio(pia);
    await chooseDesk(pia);
    await h.signIn(pia, piaAddress, false, true);
    // the picker opens by itself after sign-in: the page takes an address
    await settled(() => pia.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (open) => open, 15_000);
    await pia.keys.typeInto(FIELD, handle);
    await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    await pia.keys.clickOn('[data-ui="address-take"]');
    const unpublishedRow = await settled(() => row(pia), (r) => r?.value === at(handle), 10_000);
    const firstMenu = await menu(pia);
    const original = (await stored(piaAddress)).title!;
    const unpublishedLinks = await pia.page.eval<{ strip: LiveLink | null; row: LiveLink | null }>(LINKS_NOW);
    check("a page with an address and nothing published: the row's hint says it is not published yet, its address is no link, and the More menu has nothing of publishing",
      unpublishedRow?.hint === HINT.draft && !unpublishedLinks.row && publishing(firstMenu.items).length === 0 && !(await notice(pia)), { hint: unpublishedRow?.hint, links: unpublishedLinks, menu: firstMenu.items });

    // ── published from another device ─────────────────────────────────────────────────────
    const r1 = await publishElsewhere(piaAddress);
    const r1At = r1.publishedAt.getTime();
    await toStudio(pia);
    const publishedRow = await settled(() => row(pia), (r) => r?.hint === HINT.published(r1At, Date.now()), 10_000);
    const oneMenu = await menu(pia);
    check("published from another device: the row says when, in the person's own time zone, the More menu offers Unpublish and no version before (there is one revision), and there is no strip",
      publishedRow?.hint === HINT.published(r1At, Date.now()) && JSON.stringify(publishing(oneMenu.items)) === JSON.stringify([`menu-unpublish ${MENU.unpublish}`]) && !(await notice(pia)),
      { hint: publishedRow?.hint, menu: oneMenu.items });
    const liveLink: LiveLink = { href: publicUrl(handle), target: "_blank", rel: "noopener noreferrer", icon: true };
    const rowLinked = { link: (await pia.page.eval<{ row: LiveLink | null }>(LINKS_NOW)).row, keys: await byKeyboard(pia, '[data-ui="address-link"]'), value: (await row(pia))?.value };
    check("published: the row's address is a link to the live page, opening a new tab with no opener and no referrer, its icon after it; Tab reaches it, its focus ring whole, and Enter follows it",
      JSON.stringify(rowLinked.link) === JSON.stringify(liveLink) && rowLinked.value === at(handle) && !!rowLinked.keys?.on && rowLinked.keys.shown && rowLinked.keys.clear
      && rowLinked.keys.followed?.href === publicUrl(handle) && rowLinked.keys.followed.target === "_blank", rowLinked);

    // ── the strip, as the person types ────────────────────────────────────────────────────
    await pia.page.eval(HEAR);
    const sentBefore = (await actionsSent(pia)).length, stageBefore = await place(pia);
    await pia.keys.clickOn('[data-link-row="newsletter"] .layer-main');
    await pia.keys.clickOn('#inspector [name="link-title"]');
    // a key at a time: each is a change of the work
    for (const key of [" ", "a", "g", "a", "i", "n"]) await pia.page.send("Input.insertText", { text: key });
    const typing = { notice: await notice(pia), stage: await place(pia), focus: await pia.page.eval<string>(`document.activeElement.getAttribute("name") || ""`),
      asked: (await actionsSent(pia)).slice(sentBefore).filter((a) => !a.body?.includes('"base"')).length };
    await pressBeside(pia);
    const came = await settled(() => notice(pia), (n) => !!n, 5000);
    const stageWith = await settled(() => place(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    const askedBy = (await actionsSent(pia)).slice(sentBefore).filter((a) => !a.body?.includes('"base"')).length;
    const stripWords = `${STRIP.lead} ${STRIP.text(handle, r1At, Date.now())}`;
    writeFileSync(join(out, "web-publish-strip.png"), await pia.page.screenshot());
    check("the work differs from what is published: no strip while the field has the focus, which keeps it, and nothing moves under it; it comes once the person has left the field, and nothing was asked of the server for any change",
      !typing.notice && typing.focus === "link-title" && typing.stage.y === stageBefore.y && !!came && stageWith.y === stageBefore.y + 40 && typing.asked === 0 && askedBy === 0,
      { typing, came: !!came, stage: [stageBefore.y, stageWith.y], askedBy });
    const changedRow = await row(pia);
    check("the strip: under the top bar, 40 px, the bar's panel colour and hairline, no shadow and no X, its words on one line, one outline button to go back; said once, politely; the row's hint says the changes are not published",
      !!came && came.top === 48 && came.height === 40 && came.background === "rgb(255, 255, 255)" && came.line === "rgb(230, 230, 233) 1px" && came.shadow === "none" && !came.hide && !came.cut
      && came.words === stripWords && came.action === STRIP.action && !came.primary && (await heard(pia)).filter((t) => t === stripWords).length === 1 && changedRow?.hint === HINT.changed(r1At, Date.now()),
      { notice: came, hint: changedRow?.hint, said: (await heard(pia)).filter((t) => t === stripWords).length });

    // ── typed back to what is published ───────────────────────────────────────────────────
    await typeTitle(pia, original);
    const typedBack = { notice: !!(await notice(pia)), stage: await place(pia) };
    await pressBeside(pia);
    const went = await settled(() => notice(pia), (n) => !n, 5000);
    const stageAfter = await settled(() => place(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    const backRow = await row(pia);
    check("typed back to what is published, the work is the same again: the strip stays while the field has the focus, nothing moving, and goes once the person leaves it; nothing is set aside, and the hint says published",
      typedBack.notice && typedBack.stage.y === stageWith.y && !went && stageAfter.y === stageBefore.y && (await aside(pia)).title === null && backRow?.hint === HINT.published(r1At, Date.now()),
      { typedBack, went: !went, stage: stageAfter.y, hint: backRow?.hint });

    // ── Revert to last published ──────────────────────────────────────────────────────────
    await typeAndLeave(pia, "Typed before going back");
    await settled(() => notice(pia), (n) => !!n, 5000);
    await pia.keys.clickOn('[data-ui="bar-revert"]');
    const revertAsked = await settled(() => confirming(pia), (c) => !!c && c.heading, 5000);
    writeFileSync(join(out, "web-publish-revert.png"), await pia.page.screenshot());
    await pia.keys.clickOn('dialog[open] [data-ui="confirm-cancel"]');
    // where the keyboard's focus goes as each confirmation closes (checked after Unpublish, below)
    const focusAfter: Record<string, string> = { cancel: await focused(pia) };
    const cancelled = { open: !!(await confirming(pia)), title: await titleIn(pia), notice: !!(await notice(pia)) };
    await savedAs(pia, piaAddress, "Typed before going back");
    await pia.keys.clickOn('[data-ui="bar-revert"]');
    await settled(() => confirming(pia), (c) => !!c && c.heading, 5000);
    await confirmGo(pia);
    const revertedToast = (await toastSays(pia, revertSaid("reverted", r1At, Date.now()))).text;
    focusAfter.revert = await focused(pia);
    const reverted = await settled(async () => ({ title: await titleIn(pia), notice: !!(await notice(pia)), aside: await aside(pia), toast: revertedToast }),
      (s) => s.title === original && !s.notice, 10_000);
    const revertStored = await savedAs(pia, piaAddress, original);
    check("Revert to last published asks first, its heading taking the focus, naming when the page was published; Cancel changes nothing; then the work goes back to the published page, the changes are set aside with their reason, the strip goes, it is said, and the account gets it",
      !!revertAsked && revertAsked.title === CONFIRM.revert.title && revertAsked.text === CONFIRM.revert.text(r1At, Date.now()) && revertAsked.go === CONFIRM.revert.go && revertAsked.primary && revertAsked.open === 1
      && !cancelled.open && cancelled.title === "Typed before going back" && cancelled.notice
      && reverted.title === original && !reverted.notice && reverted.aside.title === "Typed before going back" && reverted.aside.why === REVERTED_ASIDE && reverted.toast === revertSaid("reverted", r1At, Date.now())
      && revertStored.stored === original, { revertAsked, cancelled, reverted, stored: revertStored });
    // the published page carries the badge (every publish puts it on, publishing/rules.ts); the work, the studio's, does not
    const badges = { live: r1.document.badge, work: await pia.page.eval<boolean>(`sceneStudio.store.getSnapshot().page.badge`), draft: (await stored(piaAddress)).draft.badge };
    check("the badge is no part of the work: the page published carries it and the work open does not, and they are the same all the same (no strip, the hint says published); Revert went back to the published page with the work's own badge, which the account then got",
      badges.live === true && badges.work === false && badges.draft === false && !reverted.notice && (await row(pia))?.hint === HINT.published(r1At, Date.now()), badges);

    // ── with a copy already kept aside ────────────────────────────────────────────────────
    await typeAndLeave(pia, "Typed with a copy kept");
    await settled(() => notice(pia), (n) => !!n, 5000);
    await pia.keys.clickOn('[data-ui="bar-revert"]');
    await settled(() => confirming(pia), (c) => !!c && c.heading, 5000);
    await confirmGo(pia);
    const refusedToast = await toastSays(pia, revertSaid("refused", r1At, Date.now()));
    const keptBoth = { title: await titleIn(pia), aside: await aside(pia), notice: !!(await notice(pia)) };
    check("Revert to last published with a copy already kept aside: nothing is dropped and the copy kept is not written over; it is said why, in the warning tone",
      refusedToast.text === revertSaid("refused", r1At, Date.now()) && refusedToast.error && keptBoth.title === "Typed with a copy kept" && keptBoth.aside.title === "Typed before going back" && keptBoth.notice,
      { toast: refusedToast, ...keptBoth });
    // the copy kept is let go, as a person would, for what follows
    await pia.keys.clickOn('[data-ui="more"]');
    await pia.keys.clickOn('[data-ui="menu-aside"]');
    await pia.keys.clickOn('dialog[open] [data-ui="aside-discard"]');

    // ── the version before ────────────────────────────────────────────────────────────────
    await savedAs(pia, piaAddress, "Typed with a copy kept");
    const r2 = await publishElsewhere(piaAddress);
    const r2At = r2.publishedAt.getTime();
    await toStudio(pia);
    await settled(() => row(pia), (r) => r?.hint === HINT.published(r2At, Date.now()), 10_000);
    const twoMenu = await menu(pia);
    const beforeAsked = await choose(pia, "menu-publish-before");
    await confirmGo(pia);
    const pointedBack = await settled(async () => ({ live: (await stored(piaAddress)).live, toast: (await toast(pia)).text, notice: await notice(pia), title: await titleIn(pia) }),
      (s) => s.live === r1.id && !!s.notice && s.toast !== "", 10_000);
    focusAfter.before = await focused(pia);
    const afterBackMenu = await menu(pia);
    const r2Page = (await stored(piaAddress)).id;
    check("Publish the version before: in the More menu only once there is one; it asks, naming both versions; the page points back at the one before, what is open stays as it is, and so the strip shows; there is no version before that one",
      JSON.stringify(publishing(twoMenu.items)) === JSON.stringify([`menu-publish-before ${MENU.before}`, `menu-unpublish ${MENU.unpublish}`])
      && !!beforeAsked && beforeAsked.title === CONFIRM.before.title && beforeAsked.text === CONFIRM.before.text(handle, r1At, r2At, Date.now()) && beforeAsked.go === CONFIRM.before.go && beforeAsked.primary
      && pointedBack.live === r1.id && pointedBack.title === "Typed with a copy kept" && pointedBack.notice?.words === `${STRIP.lead} ${STRIP.text(handle, r1At, Date.now())}`
      && pointedBack.toast === said("before", { ok: true, changed: true, published: { status: "published", revision: r1.id, at: r1At, page: r1.document, before: null } }, handle, Date.now())
      && JSON.stringify(publishing(afterBackMenu.items)) === JSON.stringify([`menu-unpublish ${MENU.unpublish}`]) && (await entriesOf(r2Page)).at(-1) === "page.publish-before",
      { menu: twoMenu.items, asked: beforeAsked, pointedBack, after: afterBackMenu.items });

    // ── Unpublish ─────────────────────────────────────────────────────────────────────────
    const unpublishAsked = await choose(pia, "menu-unpublish");
    writeFileSync(join(out, "web-publish-unpublish.png"), await pia.page.screenshot());
    await confirmGo(pia);
    const down = await settled(async () => ({ stored: await stored(piaAddress), toast: (await toast(pia)).text, notice: !!(await notice(pia)) }), (s) => s.stored.status === "unpublished" && s.toast !== "" && !s.notice, 10_000);
    focusAfter.unpublish = await focused(pia);
    const downRow = await row(pia), downMenu = await menu(pia);
    check("Unpublish: it asks, the danger colour on its word only; the pointer goes, the revisions and the address stay, the draft is as it was; the strip goes, the hint says not published, and the menu has nothing of publishing",
      !!unpublishAsked && unpublishAsked.title === CONFIRM.unpublish.title && unpublishAsked.text === CONFIRM.unpublish.text(handle) && unpublishAsked.danger && !unpublishAsked.primary && unpublishAsked.color === "rgb(196, 43, 28)"
      && down.stored.live === null && down.stored.handle === handle && down.stored.title === "Typed with a copy kept" && (await revisionsOf(down.stored.id)).length === 2
      && down.toast === said("unpublish", { ok: true, changed: true, published: { status: "unpublished" } }, handle, Date.now()) && !down.notice
      && downRow?.hint === HINT.unpublished && publishing(downMenu.items).length === 0, { asked: unpublishAsked, down, hint: downRow?.hint, menu: downMenu.items });
    // Cancel gives it back to the strip's button, which is still there; Revert's took the strip
    // away while it was open, and the two from the menu go back to its button, as any from a menu
    check("as each confirmation closes the keyboard's focus is on a control, never on the page's body: after Cancel on Revert's button, after Revert (whose strip has gone) on the More button, and after the version before and Unpublish on the More button they were chosen from",
      JSON.stringify(focusAfter) === JSON.stringify({ cancel: "bar-revert", revert: "more", before: "more", unpublish: "more" }), focusAfter);

    // ── what changes nothing, with another device in between ──────────────────────────────
    // Unpublish, when another device has unpublished and saved since this tab looked
    await publishElsewhere(piaAddress);
    await toStudio(pia);
    await settled(() => menu(pia), (m) => publishing(m.items).length > 0, 10_000);
    const tabRevision = (await stored(piaAddress)).revision;
    await unpublishElsewhere(piaAddress);
    await saveElsewhere(piaAddress, "Saved on the phone");
    const savesBefore = (await savesSent(pia)).length;
    await choose(pia, "menu-unpublish");
    await confirmGo(pia);
    const nothingToDo = said("unpublish", { ok: true, changed: false, published: { status: "unpublished" } }, handle, Date.now());
    const noop = { toast: (await toastSays(pia, nothingToDo)).text, saves: (await savesSent(pia)).length - savesBefore, hint: (await settled(() => row(pia), (r) => r?.hint === HINT.unpublished, 5000))?.hint };
    await typeAndLeave(pia, "Typed on the laptop");
    const replacedSaid = await toastSays(pia, NOTICES.replaced);
    const laptopSaves = (await savesSent(pia)).slice(savesBefore);
    check("Unpublish when another device has unpublished and saved since: it changes nothing and says so, sends nothing, and takes no revision of the draft for this tab's own, so the next save says it replaced the other device's version",
      noop.toast === nothingToDo && noop.saves === 0 && noop.hint === HINT.unpublished && replacedSaid.text === NOTICES.replaced
      && laptopSaves.length > 0 && laptopSaves.every((s) => s.body!.includes(`"base":${tabRevision}`)), { noop, replaced: replacedSaid.text, bases: laptopSaves.map((s) => /"base":(\d+|null)/.exec(s.body ?? "")?.[1]) });

    // the version before, when another device has pointed the page back and saved since
    await savedAs(pia, piaAddress, "Typed on the laptop");
    const r4 = await publishElsewhere(piaAddress);
    await saveElsewhere(piaAddress, "Saved on the phone again");
    const r5 = await publishElsewhere(piaAddress);
    await toStudio(pia);
    await settled(() => menu(pia), (m) => publishing(m.items).length === 2, 10_000);
    const tabRevision2 = (await stored(piaAddress)).revision;
    await backElsewhere(piaAddress);
    await saveElsewhere(piaAddress, "Saved on the phone a third time");
    const piaPage = (await stored(piaAddress)).id;
    const entriesBefore = (await entriesOf(piaPage)).length;
    const savesBefore2 = (await savesSent(pia)).length;
    await choose(pia, "menu-publish-before");
    await confirmGo(pia);
    const already = said("before", { ok: true, changed: false, published: { status: "published", revision: r4.id, at: r4.publishedAt.getTime(), page: r4.document, before: null } }, handle, Date.now());
    const noop2 = { toast: (await toastSays(pia, already)).text, live: (await stored(piaAddress)).live, entries: (await entriesOf(piaPage)).length - entriesBefore, saves: (await savesSent(pia)).length - savesBefore2 };
    await typeAndLeave(pia, "Typed on the laptop again");
    const replacedSaid2 = await toastSays(pia, NOTICES.replaced);
    const laptopSaves2 = (await savesSent(pia)).slice(savesBefore2);
    check("Publish the version before when another device has done it and saved since: it changes nothing, writes no audit entry, and says the version before is live already; the tab's draft revision stays its own",
      noop2.toast === already && noop2.live === r4.id && r5.id !== r4.id && noop2.entries === 0 && noop2.saves === 0 && replacedSaid2.text === NOTICES.replaced
      && laptopSaves2.length > 0 && laptopSaves2.every((s) => s.body!.includes(`"base":${tabRevision2}`)), { noop2, bases: laptopSaves2.map((s) => /"base":(\d+|null)/.exec(s.body ?? "")?.[1]) });

    // Revert to last published, when another device has published, unpublished or saved since
    await savedAs(pia, piaAddress, "Typed on the laptop again");
    await toStudio(pia);
    await settled(() => notice(pia), (n) => !!n, 10_000); // r4 is live, and the work has moved on from it
    const revertWhen = async (elsewhere: () => Promise<unknown>, expected?: string) => {
      await pia.keys.clickOn('[data-ui="bar-revert"]');
      await settled(() => confirming(pia), (c) => !!c && c.heading, 5000);
      await elsewhere();
      const asideBefore = await aside(pia);
      await confirmGo(pia);
      const t = expected ? (await toastSays(pia, expected)).text : "";
      return { toast: t, title: await titleIn(pia), aside: JSON.stringify(await aside(pia)) === JSON.stringify(asideBefore) ? "unchanged" : "changed" };
    };
    const whenPublished = await revertWhen(() => publishElsewhere(piaAddress), revertSaid("moved", 0, Date.now()));
    const liveNow = (await revisionsOf((await stored(piaAddress)).id)).at(-1)!;
    const afterPublished = { notice: await settled(() => notice(pia), (n) => !n, 5000) };
    // the work is what was just published: the strip has gone. Typed again, and taken down elsewhere
    await typeAndLeave(pia, "Typed after it was published elsewhere");
    await settled(() => notice(pia), (n) => !!n, 5000);
    const whenDown = await revertWhen(() => unpublishElsewhere(piaAddress), revertSaid("not-published", 0, Date.now()));
    const afterDown = { notice: await settled(() => notice(pia), (n) => !n, 5000), hint: (await row(pia))?.hint };
    check("Revert to last published when another device has published or unpublished since: nothing is set aside or changed, it is said, and the strip and the row show what is published now",
      whenPublished.toast === revertSaid("moved", 0, Date.now()) && whenPublished.title === "Typed on the laptop again" && whenPublished.aside === "unchanged" && !afterPublished.notice && liveNow.title === "Typed on the laptop again"
      && whenDown.toast === revertSaid("not-published", 0, Date.now()) && whenDown.title === "Typed after it was published elsewhere" && whenDown.aside === "unchanged" && !afterDown.notice && afterDown.hint === HINT.unpublished,
      { whenPublished, whenDown, afterDown });
    // and when another device has saved since: the page goes back all the same, and the person is told the other version was replaced
    const r7 = await publishElsewhere(piaAddress);
    await toStudio(pia);
    await typeAndLeave(pia, "Typed before the phone saved");
    await savedAs(pia, piaAddress, "Typed before the phone saved");
    await pia.page.eval(HEAR);
    const whenSaved = await revertWhen(() => saveElsewhere(piaAddress, "Saved on the phone while asked"));
    const afterSaved = await savedAs(pia, piaAddress, r7.document.links.newsletter!.title);
    await settled(() => heard(pia), (said) => said.some((t) => t.includes(NOTICES.replaced)), 5000);
    const savedHeard = await heard(pia);
    // The tab also learns it had fallen behind, from the server's answer, and says so; the sentence
    // that it went back is said in the same moment. The live region keeps only its last text, so the
    // two are said together, in that order (packages/studio/src/ui.ts, announce): both are heard.
    const wentBack = revertSaid("reverted", 0, Date.now()).split(" on ")[0]!; // "The studio has the page as published", before its day
    const together = savedHeard.find((t) => t.includes(NOTICES.behind)) ?? "";
    check("Revert to last published when another device has saved since: the page goes back to what is published, the work here is set aside, and its save says it replaced the other version; that the tab had fallen behind and that it went back are both said, in that order",
      whenSaved.title === r7.document.links.newsletter!.title && whenSaved.aside === "changed" && afterSaved.stored === r7.document.links.newsletter!.title
      && savedHeard.some((t) => t.includes(NOTICES.replaced)) && together.indexOf(NOTICES.behind) >= 0 && together.indexOf(wentBack) > together.indexOf(NOTICES.behind),
      { whenSaved, afterSaved, heard: savedHeard });
    await pia.keys.clickOn('[data-ui="more"]');
    await pia.keys.clickOn('[data-ui="menu-aside"]');
    await pia.keys.clickOn('dialog[open] [data-ui="aside-discard"]');

    // ── one dialog at a time ──────────────────────────────────────────────────────────────
    // Another computer, with other work in its browser, signs in to Pia's account: the question
    // of which version to keep opens first, alone; once it is answered a confirmation may open.
    const kim = await counted();
    await toStudio(kim);
    await chooseDesk(kim);
    await typeTitle(kim, "Typed on another computer");
    await settled(() => h.savedHere(kim), (t) => t === "Typed on another computer");
    await h.signIn(kim, piaAddress);
    await settled(() => kim.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="keep-dialog"]')`), (open) => open, 10_000);
    const whileAsked = (await dialogs(kim)).most;
    await kim.keys.keyWith("Escape", "Escape", 0, 27);
    await settled(() => kim.page.eval<number>(`document.querySelectorAll("dialog[open]").length`), (n) => n === 0, 5000);
    const kimConfirm = await choose(kim, "menu-unpublish");
    await kim.keys.clickOn('dialog[open] [data-ui="confirm-cancel"]');
    const kimCounts = await dialogs(kim);
    check("one dialog at a time: the question of which version to keep opens alone, and a confirmation only once it is answered; never two open together",
      whileAsked === 1 && !!kimConfirm && kimConfirm.open === 1 && kimCounts.most === 1 && kimCounts.seen.join(" ") === "keep-dialog publishing-dialog" && (await dialogs(pia)).most === 1,
      { whileAsked, kim: kimCounts, pia: await dialogs(pia) });

    // ── Back and Forward ──────────────────────────────────────────────────────────────────
    // Through the home page's link, with the page taken down: the route is sent saying so. Then
    // published from another device, which the tab hears at its next save; Back and Forward bring
    // the route back as the server first sent it, with nothing published. (Not two publishes: two
    // in one minute read alike, and the check could not tell the route's from what was heard.)
    await unpublishElsewhere(piaAddress);
    await pia.page.goto(origin);
    await pia.page.eval(`window.__sameDocument = true`);
    await pia.keys.clickOn('a[href="/studio"]');
    await settled(() => h.where(pia), (path) => path === "/studio", 10_000);
    await studioReady(pia);
    await settled(() => row(pia), (r) => r?.hint === HINT.unpublished, 10_000);
    const r8 = await publishElsewhere(piaAddress);
    await typeAndLeave(pia, "Typed after the phone published");
    const heardOfIt = await settled(() => notice(pia), (n) => n?.words === `${STRIP.lead} ${STRIP.text(handle, r8.publishedAt.getTime(), Date.now())}`, 10_000);
    await savedAs(pia, piaAddress, "Typed after the phone published");
    // The question the studio asks as it opens again is held until what shows first has been
    // read: without that, its answer could put right a studio that opened with the route's old
    // state before the check saw it.
    await pia.page.eval(HOLD_LOOKS);
    await h.backAndForward(pia);
    await settled(() => pia.page.eval<number>(`window.__looksHeld`), (n) => n > 0, 10_000);
    const firstLook = { notice: await settled(() => notice(pia), (n) => !!n, 5000), hint: (await row(pia))?.hint, menu: publishing((await menu(pia)).items), same: await h.sameDocument(pia) };
    await pia.page.eval(`window.__letLooksGo()`);
    // Published again while the person is on the home page, with nothing saved since the route was
    // sent: its draft revision is the one this browser has, so it reads as no old copy, and only
    // the studio's own question as it opens again can tell. A route sent afresh, by the link, first.
    await pia.page.eval(`history.back()`);
    await settled(() => h.where(pia), (path) => path === "/", 10_000);
    await pia.keys.clickOn('a[href="/studio"]');
    await settled(() => h.where(pia), (path) => path === "/studio", 10_000);
    await studioReady(pia);
    await settled(() => notice(pia), (n) => !!n, 10_000);
    await pia.page.eval(`history.back()`);
    await settled(() => h.where(pia), (path) => path === "/", 10_000);
    const r9 = await publishElsewhere(piaAddress);
    await pia.page.eval(`history.forward()`);
    await settled(() => h.where(pia), (path) => path === "/studio", 10_000);
    await studioReady(pia);
    const asked = await settled(async () => ({ hint: (await row(pia))?.hint, notice: !!(await notice(pia)) }), (s) => s.hint === HINT.published(r9.publishedAt.getTime(), Date.now()) && !s.notice, 10_000);
    check("Back and Forward after a publish elsewhere: the strip, the hint and the menu show what this document heard last from the first look, not what the route was first sent with; published again meanwhile, the studio asks as it opens again",
      !!heardOfIt && firstLook.same && firstLook.notice?.words === heardOfIt.words && firstLook.hint === HINT.changed(r8.publishedAt.getTime(), Date.now()) && firstLook.menu.length === 2
      && asked.hint === HINT.published(r9.publishedAt.getTime(), Date.now()) && !asked.notice, { firstLook, asked });

    // ── another tab ───────────────────────────────────────────────────────────────────────
    const piaTab = await counted(pia.context);
    await toStudio(piaTab);
    await settled(() => row(piaTab), (r) => r?.hint === HINT.published(r9.publishedAt.getTime(), Date.now()), 10_000);
    const keptHere = () => piaTab.page.eval<string>(`JSON.stringify([localStorage.getItem("scene-studio/v1"), localStorage.getItem("scena-web/v1/account-draft"), localStorage.getItem("scene-studio/v1/set-aside")])`);
    const storedBefore = await keptHere();
    await choose(pia, "menu-unpublish");
    await confirmGo(pia);
    await settled(async () => (await stored(piaAddress)).status, (s) => s === "unpublished", 10_000);
    await lookAgain(piaTab);
    const otherTab = await settled(async () => ({ hint: (await row(piaTab))?.hint, menu: publishing((await menu(piaTab)).items) }), (s) => s.hint === HINT.unpublished, 10_000);
    check("another tab of the browser shows a page taken down in the first at its next answer from the server, and writes nothing in this browser for what it heard",
      otherTab.hint === HINT.unpublished && otherTab.menu.length === 0 && (await keptHere()) === storedBefore, otherTab);

    // ── the dates, in the person's own time zone ──────────────────────────────────────────
    const r10 = await publishElsewhere(piaAddress);
    const zones: Record<string, string | undefined> = {};
    for (const zone of ["Asia/Tokyo", "America/Los_Angeles"]) {
      await piaTab.page.send("Emulation.setTimezoneOverride", { timezoneId: zone });
      await toStudio(piaTab);
      zones[zone] = (await settled(() => row(piaTab), (r) => !!r?.hint.startsWith("Published on"), 10_000))?.hint;
    }
    await piaTab.page.send("Emulation.setTimezoneOverride", { timezoneId: "" });
    // That tab goes, and Pia's page is in front again: a page behind another draws no frames, so
    // its transitions stay where they began and what is measured below would be their start.
    await piaTab.page.close();
    await pia.page.send("Page.bringToFront");
    check("the dates are the person's own time zone's, in British English: the same publish reads apart in Tokyo and in Los Angeles",
      zones["Asia/Tokyo"] === `Published on ${inZone(r10.publishedAt.getTime(), "Asia/Tokyo")}.` && zones["America/Los_Angeles"] === `Published on ${inZone(r10.publishedAt.getTime(), "America/Los_Angeles")}.`
      && zones["Asia/Tokyo"] !== zones["America/Los_Angeles"], zones);

    // ── where the page is as the strip comes and goes ─────────────────────────────────────
    // The strip comes when the work differs from what is published and goes when it is the same
    // again, each at a quiet moment; the work is changed here through the studio's own store.
    const r10Title = r10.document.links.newsletter!.title;
    const setTitle = (title: string) => pia.page.call(`(title) => { document.activeElement?.blur(); sceneStudio.store.change(({ page }) => { page.links.newsletter.title = title; }); }`, title);
    const steady = () => settled(() => place(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    const places: { width: number; view: string; with: Place; without: Place; back: Place }[] = [];
    for (const width of [375, 1024, 1280, 1440]) {
      for (const view of ["edit", "preview"]) {
        // a fresh load at each width, as tools/try-checks.ts measures the sign-in bar: the emulated
        // window's height is taken in again only by a new document
        await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
        await toStudio(pia);
        await pia.keys.clickOn(`[data-ui="view-${view}"]`);
        await setTitle(r10Title);
        await settled(() => notice(pia), (n) => !n, 5000);
        const without = await steady();
        await setTitle(`Differs at ${width} in ${view}`);
        await settled(() => notice(pia), (n) => !!n, 5000);
        const withIt = await steady();
        await setTitle(r10Title);
        await settled(() => notice(pia), (n) => !n, 5000);
        const back = await steady();
        places.push({ width, view, with: withIt, without, back });
      }
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await pia.keys.clickOn('[data-ui="view-edit"]');
    const shift = (p: (typeof places)[number]) => Math.round((p.with.y - p.without.y) * 10) / 10;
    check("as the strip comes and goes, at 375, 1024, 1280 and 1440 px, in Edit and in Preview: the page moves down by its 40 px at most and never sideways but as Fit narrows it, nothing runs off, the Preview's device still fits, and it comes back to the same place",
      places.length === 8 && places.every((p) => shift(p) > 0 && shift(p) <= 40 && p.with.w <= p.without.w && Math.abs((p.with.x + p.with.w / 2) - (p.without.x + p.without.w / 2)) < 1
        && p.with.over <= 0 && p.without.over <= 0 && !p.with.scrolls && !p.without.scrolls && JSON.stringify(p.back) === JSON.stringify(p.without)),
      places.map((p) => `${p.width} ${p.view}: down ${shift(p)}, x ${p.without.x}→${p.with.x}, width ${p.without.w}→${p.with.w}${p.with.scrolls ? " (scrolls)" : ""}`).join("; "));

    // ── a phone and laptop widths ─────────────────────────────────────────────────────────
    await setTitle("Differs, for the widths");
    await settled(() => notice(pia), (n) => !!n, 5000);
    const widths: Record<number, { notice: Notice | null; over: number; apart: boolean; menu: boolean; dialog: boolean; icon: boolean; items: string; leadWhole: boolean }> = {};
    for (const width of [375, 900, 1024, 1180, 1280, 1366]) {
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      const n = await settled(() => notice(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
      const leadWhole = await pia.page.eval<boolean>(`(() => { const w = document.querySelector(".notice-words"), b = w && w.querySelector("b"); return !!b && b.getBoundingClientRect().right <= w.getBoundingClientRect().right + 0.5; })()`);
      if (width === 900) writeFileSync(join(out, "web-publish-900.png"), await pia.page.screenshot());
      const bar = await topBar(pia);
      const icon = await pia.page.eval<boolean>(`(() => { const s = document.querySelector('[data-ui="bar-revert"] svg'); return !!s && getComputedStyle(s).display !== "none"; })()`);
      const m = await menu(pia);
      const c = await choose(pia, "menu-unpublish");
      if (width === 375) writeFileSync(join(out, "web-publish-375.png"), await pia.page.screenshot());
      if (c) await pia.keys.clickOn('dialog[open] [data-ui="confirm-cancel"]');
      widths[width] = { notice: n, ...bar, menu: m.inside && publishing(m.items).length === 2, dialog: !!c && c.inside, icon, items: m.items.join(", "), leadWhole };
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // Up to 1093 px the strip's button says Revert, as on a phone (the founder's choice; ADR 0011):
    // with this check's address (12 characters) the whole of it is on one line from 900 px.
    check("on a phone the strip says its few words and Revert, with no icon; from 900 px both sentences, whole and on one line, beside Revert with no icon up to 1093 px and the long words with the icon from there; the menu and the confirmation fit, nothing runs off, and the top bar's groups keep apart",
      widths[375]!.notice?.words === STRIP.short && widths[375]!.notice.action === STRIP.actionShort && !widths[375]!.icon
      && [900, 1024, 1180, 1280, 1366].every((w) => widths[w]!.notice?.words.startsWith(STRIP.lead) && widths[w]!.leadWhole && !widths[w]!.notice!.cut)
      && [900, 1024].every((w) => widths[w]!.notice!.action === STRIP.actionShort && !widths[w]!.icon)
      && [1180, 1280, 1366].every((w) => widths[w]!.notice!.action === STRIP.action && widths[w]!.icon)
      && Object.values(widths).every((w) => !!w.notice && w.notice.inside && w.notice.height === 40 && w.over <= 0 && w.apart && w.menu && w.dialog),
      Object.fromEntries(Object.entries(widths).map(([w, v]) => [w, `${v.notice?.words.slice(0, 28)}${v.notice?.cut ? " (cut)" : ""} | ${v.notice?.action} over ${v.over}${v.apart ? "" : " (run together)"}${v.menu ? "" : ` (menu: ${v.items})`}${v.dialog ? "" : " (dialog)"}`])));

    // ── the two links to the live page, at each width, by the keyboard ────────────────────
    const linked: Record<number, { strip: LiveLink | null; row: LiveLink | null; same: boolean | null; stripKeys: Awaited<ReturnType<typeof byKeyboard>>; rowKeys: Awaited<ReturnType<typeof byKeyboard>> }> = {};
    for (const width of [375, 900, 1024, 1180, 1280, 1366, 1440]) {
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      await settled(() => notice(pia), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 3000);
      // a phone shows the inspector in its own tab
      if (width === 375) await pia.keys.clickOn("#tab-inspect");
      await row(pia);
      const links = await pia.page.eval<{ strip: LiveLink | null; row: LiveLink | null; same: boolean | null }>(LINKS_NOW);
      linked[width] = { ...links, stripKeys: await byKeyboard(pia, '[data-ui="notice-link"]'), rowKeys: await byKeyboard(pia, '[data-ui="address-link"]') };
    }
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const keyed = (k: Awaited<ReturnType<typeof byKeyboard>>) => !!k?.on && k.shown && k.clear && k.followed?.href === publicUrl(handle) && k.followed.target === "_blank";
    check("the strip's address is a link to the live page from 900 to 1440 px, in the sentence as wide as without it, opening a new tab with no opener and no referrer; a phone's few words have none; the row's is one at every width; Tab reaches each, its focus ring whole, and Enter follows it",
      !linked[375]!.strip && !linked[375]!.stripKeys && JSON.stringify(linked[375]!.row) === JSON.stringify(liveLink) && keyed(linked[375]!.rowKeys)
      && [900, 1024, 1180, 1280, 1366, 1440].every((w) => JSON.stringify(linked[w]!.strip) === JSON.stringify({ ...liveLink, icon: false }) && linked[w]!.same === true && keyed(linked[w]!.stripKeys)
        && JSON.stringify(linked[w]!.row) === JSON.stringify(liveLink) && keyed(linked[w]!.rowKeys)),
      Object.fromEntries(Object.entries(linked).map(([w, v]) => [w, `strip ${v.strip ? `${v.strip.href}${v.same ? "" : " (wider)"}` : "none"} ${v.stripKeys ? `${v.stripKeys.on ? "tabbed" : "not tabbed"}${v.stripKeys.clear ? "" : " (ring cut)"}${v.stripKeys.followed ? "" : " (not followed)"}` : ""}`
        + ` | row ${v.row ? v.row.href : "none"} ${v.rowKeys ? `${v.rowKeys.on ? "tabbed" : "not tabbed"}${v.rowKeys.clear ? "" : " (ring cut)"}${v.rowKeys.followed ? "" : " (not followed)"}` : ""}`])));

    // ── the strip's sentence at its longest ───────────────────────────────────────────────
    // A 30-character address of ordinary letters, and the longest date the strip can show: a
    // revision published in another year, on the day and at the time whose words are the widest
    // ("30 September 2025, 04:44", read in UTC here). Written into the database as a publish of a
    // year ago would have left it, a publish of its own (its work its number, migration 0012);
    // nothing serves it, and nothing here needs it served.
    const long = `pia-morandi-illustrat-${run}`;
    await savedAs(pia, piaAddress, "Differs, for the widths");
    const sNow = await stored(piaAddress);
    const movedTo = await changeHandle(db, { pageId: sNow.id, userId: sNow.user, handle: long });
    const longAgo = Date.UTC(2025, 8, 30, 4, 44);
    const document = { ...sNow.draft, handle: long, links: { ...sNow.draft.links, newsletter: { ...sNow.draft.links.newsletter!, title: "Published a year ago" } } };
    const [old] = await sql<{ id: string }[]>`insert into page_revisions (page_id, number, work, scene_id, scene_version, document, published_at, published_by, html_sha256)
      select ${sNow.id}, next.number, next.number, ${document.scene.id}, ${document.scene.version}, ${JSON.stringify(document)}::jsonb, ${new Date(longAgo).toISOString()}, ${sNow.user}, ${"0".repeat(64)}
      from (select max(number) + 1 as number from page_revisions where page_id = ${sNow.id}) next returning id::text as id`;
    await sql`update pages set published_revision_id = ${old!.id}, status = 'published' where id = ${sNow.id}`;
    await pia.page.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    const longest: Record<number, { words: string; cut: boolean; action: string; icon: boolean; inside: boolean; apart: boolean; longFits: boolean }> = {};
    for (const width of [375, 900, 1024, 1180, 1280, 1366]) {
      await pia.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      await toStudio(pia);
      const n = await settled(() => notice(pia), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 5000);
      // whether the long words would fit beside the whole sentence at this width: the strip's own
      // parts, the sentence at its whole width, and the button with its long words and icon
      const fit = await pia.page.call<{ longFits: boolean; apart: boolean; icon: boolean }>(`(long) => {
        const bar = document.querySelector('[data-ui="notice"]'), w = bar.querySelector(".notice-words"), b = bar.querySelector('[data-ui="bar-revert"]'), s = getComputedStyle(bar);
        const probe = b.cloneNode(true);
        probe.querySelectorAll(".hide-narrow, .show-narrow").forEach((e) => e.remove());
        probe.insertAdjacentHTML("beforeend", '<svg width="16" height="16"></svg><span></span>');
        probe.lastChild.textContent = long;
        probe.style.position = "absolute"; probe.style.visibility = "hidden";
        bar.append(probe);
        const longW = probe.getBoundingClientRect().width;
        probe.remove();
        const icon = bar.querySelector(":scope > svg").getBoundingClientRect().width;
        const needed = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + icon + 2 * parseFloat(s.columnGap) + w.scrollWidth + longW;
        const svg = b.querySelector("svg");
        return { longFits: needed <= innerWidth, apart: w.getBoundingClientRect().right <= b.getBoundingClientRect().left, icon: !!svg && getComputedStyle(svg).display !== "none" };
      }`, STRIP.action);
      longest[width] = { words: n?.words ?? "", cut: !!n?.cut, action: n?.action ?? "", inside: !!n?.inside, ...fit };
    }
    await pia.page.send("Emulation.setTimezoneOverride", { timezoneId: "" });
    await pia.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // as the page says it in UTC: the moment whose local time here is that UTC time
    const asInUtc = longAgo + new Date(longAgo).getTimezoneOffset() * 60_000;
    const whole = `${STRIP.lead} ${STRIP.text(long, asInUtc, Date.now())}`;
    // At 900 px this sentence needs 966 px even beside Revert (measured): its date is cut there, and
    // only there, the first sentence whole and the whole of it said (ADR 0011, Costs).
    check(`the strip's sentence at its longest (a 30-character address, "${STRIP.text(long, asInUtc, Date.now()).split(" on ")[1]}"): whole at 1024, 1180, 1280 and 1366 px, beside Revert up to 1093 px and the long words with their icon wherever they fit, nothing overlapping; at 900 px, where it cannot fit even beside Revert, only its date is cut; a phone as it was`,
      movedTo.ok && long.length === 30 && longest[375]!.words === STRIP.short && longest[375]!.action === STRIP.actionShort && !longest[375]!.icon
      && [900, 1024, 1180, 1280, 1366].every((w) => longest[w]!.words === whole && longest[w]!.inside && longest[w]!.apart && (longest[w]!.action === STRIP.action) === longest[w]!.longFits && longest[w]!.icon === longest[w]!.longFits)
      && [1024, 1180, 1280, 1366].every((w) => !longest[w]!.cut) && longest[900]!.cut,
      Object.fromEntries(Object.entries(longest).map(([w, v]) => [w, `${v.cut ? "cut" : "whole"} | ${v.action}${v.longFits ? " (the long words fit)" : ""}${v.apart && v.inside ? "" : " (overlapping)"}${v.words === whole || w === "375" ? "" : ` (other words: ${v.words})`}`])));

    const logged = h.errors();
    check("no page of these checks logged an error, or anything the policy had to refuse", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await h.done();
  }
}
