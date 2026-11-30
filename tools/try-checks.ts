// The checks of tools/verify-web.ts for trying the studio before signing up
// (docs/adr/0010-try-before-sign-up.md), against the local stack, in headless Chrome. The people
// are tools/autosave-checks.ts's (accountPeople): each in a browser context of their own, signing
// in by the code, with the database read through the stack's Postgres.
//
// What is checked, in order: on a server with no sign-in, no strip and nothing recorded; a
// visitor's first opening, recorded once under an id made in the browser; the strip under the
// top bar, never before the first change, and not while the person
// types or holds a pointer down, nor anything under it moved then; how it looks, said once, and
// by the keyboard, hidden for the visit; where the canvas is with it and without it, at 375, 1024,
// 1280 and 1440 px, in Edit and in Preview; signing in from it with no page in the account (the
// work becomes the account's, said once with whose account); with a page in the account, the
// question, alone, then the address picker, and each answer, with nothing sent meanwhile;
// Back and Forward after an answer; the round trips between two devices, and signing out and in
// again; counting, in two tabs at once, again, with storage refused, on a second browser, and on a
// browser seen before the person signed up elsewhere; /admin's funnel against the database, at
// each range, on a phone and at laptop widths; and no error logged.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { activationFunnel } from "@scena/db";
import { CHANGED_KEY, HIDDEN_KEY, VISITOR_KEY, VISITOR_LOCK } from "../apps/web/activation/visitor.ts";
import { WORDS as FUNNEL } from "../apps/web/activation/funnel.ts";
import { BAR, KEEP, NOTICES, versionLine } from "../apps/web/drafts/messages.ts";
import { sleep, type Browser } from "./cdp.ts";
import { accountPeople } from "./autosave-checks.ts";
import { settled } from "./checks.ts";
import type { Stack } from "./stack.ts";
import { NO_SIGN_IN, serveWeb } from "./web-server.ts";

/** Where the build is served with no sign-in, beside the one under check (verify-web.ts's is 3190, design-shots.ts's 3193). */
const PLAIN_PORT = 3191;

export interface TryRun {
  chrome: Browser;
  origin: string;
  stack: Stack;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
}

/** The strip under the top bar, as a person sees it, or null. */
interface Notice { words: string; action: string; href: string | null; primary: boolean; height: number; top: number; background: string; line: string; shadow: string; cut: boolean; inside: boolean }
const NOTICE_NOW = `(() => { const n = document.querySelector('[data-ui="notice"]'); if (!n) return null; const s = getComputedStyle(n), b = n.querySelector('[data-ui="bar-sign-in"]'), w = n.querySelector(".notice-words"), r = n.getBoundingClientRect();
  return { words: w.innerText, action: b ? b.innerText : "", href: b ? b.getAttribute("href") : null, primary: !!b && b.classList.contains("btn-primary"), height: Math.round(r.height), top: Math.round(r.top),
    background: s.backgroundColor, line: s.borderBottomColor + " " + s.borderBottomWidth, shadow: s.boxShadow, cut: w.scrollWidth > w.clientWidth,
    inside: [...n.children].every((c) => { const b = c.getBoundingClientRect(); return b.right <= innerWidth && b.left >= 0; }) }; })()`;

/**
 * Where the page is: the canvas's stage in Edit, the Preview's frame in Preview; and whether the
 * workspace has to scroll to show the Preview's device or window, which it never should.
 */
interface Place { x: number; y: number; w: number; h: number; over: number; view: string; scrolls: boolean }
const PLACE = `(() => { const preview = !!document.querySelector('.app[data-view="preview"]'), e = document.getElementById(preview ? "preview" : "stage"), r = e.getBoundingClientRect(), t = (v) => Math.round(v * 10) / 10;
  const w = document.querySelector(".workspace-scroll");
  return { x: t(r.x), y: t(r.y), w: t(r.width), h: t(r.height), over: document.documentElement.scrollWidth - innerWidth, view: preview ? "preview" : "edit", scrolls: preview && w.scrollHeight > w.clientHeight + 1 }; })()`;

/** Every dialog that opens, and the most open at one time: counted from the start of each document. */
const COUNT_DIALOGS = `window.__dialogs = { most: 0, seen: [] }; new MutationObserver(() => { const open = [...document.querySelectorAll("dialog[open]")];
  window.__dialogs.most = Math.max(window.__dialogs.most, open.length); for (const d of open) { const n = d.querySelector("[data-ui]")?.dataset.ui || d.className || "dialog"; if (window.__dialogs.seen.at(-1) !== n) window.__dialogs.seen.push(n); } })
  .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });`;

/** What the studio's live region said, from now: each text it took. */
const HEAR = `(() => { window.__heard = []; new MutationObserver(() => { const t = document.getElementById("announce").textContent; if (t) window.__heard.push(t); })
  .observe(document.getElementById("announce"), { childList: true, characterData: true, subtree: true }); })()`;

/** The question of which version to keep, while it is open. */
interface Asked { title: string; account: string; here: string; note: string; later: string; heading: boolean; open: number }
const ASKED_NOW = `(() => { const d = document.querySelector('dialog[open] [data-ui="keep-dialog"]'); if (!d) return null; const sub = (k) => (d.querySelector('[data-ui="keep-' + k + '"] .dl-sub') || {}).textContent || "";
  return { title: d.querySelector(".dlg-title").textContent, account: sub("account"), here: sub("here"), note: d.querySelector(".field-hint").textContent, later: d.querySelector('[data-ui="keep-later"]').textContent,
    heading: document.activeElement === d.querySelector(".dlg-title"), open: document.querySelectorAll("dialog[open]").length }; })()`;

export async function tryChecks({ chrome, origin, stack, check, out }: TryRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql, person, studioReady, where, indicatorAt, actionsSent, savesSent, titleIn, savedHere, pageOf, chooseDesk, typeTitle } = h;
  type Person = Awaited<ReturnType<typeof person>>;

  const notice = (p: Person) => p.page.eval<Notice | null>(NOTICE_NOW);
  const place = (p: Person) => p.page.eval<Place>(PLACE);
  const asked = (p: Person) => p.page.eval<Asked | null>(ASKED_NOW);
  const dialogs = (p: Person) => p.page.eval<{ most: number; seen: string[] }>(`window.__dialogs || { most: -1, seen: [] }`);
  const heard = (p: Person) => p.page.eval<string[]>(`window.__heard || []`);
  const visitorOf = (p: Person) => p.page.call<string | null>(`(key) => { try { return JSON.parse(localStorage.getItem(key) || "null")?.id ?? null; } catch { return null; } }`, VISITOR_KEY);
  /** The steps this browser has noted that the server recorded. */
  const notedBy = (p: Person) => p.page.call<string[]>(`(key) => { try { return JSON.parse(localStorage.getItem(key) || "null")?.noted ?? []; } catch { return []; } }`, VISITOR_KEY);
  /** What this browser has saved of the studio's work: its scene's licence, the newsletter link's title, and what is selected. */
  const savedWork = (p: Person) => p.page.eval<{ license: string; title: string | null; sel: string | null } | null>(`(() => { const s = JSON.parse(localStorage.getItem("scene-studio/v1") || "null");
    return s && { license: s.scene.license, title: s.page.links.newsletter ? s.page.links.newsletter.title : null, sel: s.sel }; })()`);
  // in the order of the steps (the enum's), not of their names
  const stepsOf = async (id: string | null) => (id ? [...await sql<{ step: string; user: string | null }[]>`select step::text as step, user_id::text as user from activation_steps where visitor = ${id} order by activation_steps.step`] : []);
  const userOf = async (email: string) => (await sql<{ id: string }[]>`select id::text as id from users where email = ${email}`)[0]?.id ?? null;
  const asideTitle = (p: Person) => p.page.eval<string | null>(`(() => { const a = JSON.parse(localStorage.getItem("scene-studio/v1/set-aside") || "null"); return a && a.page.links.newsletter ? a.page.links.newsletter.title : null; })()`);
  const asideWhy = (p: Person) => p.page.eval<string | null>(`localStorage.getItem("scene-studio/v1/set-aside/why")`);
  /** A person whose every document counts its dialogs from the start. */
  const counted = async (context?: string) => {
    const p = await person(context);
    await p.page.send("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_DIALOGS });
    return p;
  };
  const toStudio = async (p: Person) => { await p.page.goto(`${origin}/studio`); await studioReady(p); };
  /** A press and release on the workspace beside the page, which nothing there takes. */
  const pressBeside = async (p: Person) => {
    const at = await p.page.eval<[number, number]>(`(() => { const w = document.getElementById("workspace").getBoundingClientRect(); return [w.left + 12, w.bottom - 140]; })()`);
    await p.page.click(at[0], at[1]);
  };

  try {
    // ── a server with no sign-in: no strip, no id, no step ────────────────────────────────
    // The production build served again without sign-in, as on a server that has none. A server
    // that was given (the dev server) may have no build to serve: then this one is skipped.
    const plain = await serveWeb(PLAIN_PORT, NO_SIGN_IN).catch((e: Error) => { console.log(`SKIP  a server with no sign-in shows no strip: ${e.message.split("\n")[0]}`); return null; });
    if (plain) {
      const pia = await person();
      await pia.page.goto(`${plain.origin}/studio`);
      await studioReady(pia);
      await chooseDesk(pia);
      await typeTitle(pia, "On a server with no sign-in");
      await pressBeside(pia);
      await sleep(1000); // not a wait for something to happen: time for a strip that should not come
      const plainly = { notice: !!(await notice(pia)), id: await visitorOf(pia), steps: (await actionsSent(pia)).length, slot: await pia.page.eval<boolean>(`!!document.querySelector('[data-ui="sign-in"]')`) };
      plain.stop();
      check("on a server with no sign-in, after a change: no strip, no id made for the browser, and nothing sent", !plainly.notice && plainly.id === null && plainly.steps === 0 && !plainly.slot, plainly);
    }

    // ── a visitor's first opening ─────────────────────────────────────────────────────────
    const ivy = await counted();
    await toStudio(ivy);
    const ivyId = await settled(() => visitorOf(ivy), (id) => !!id, 10_000);
    const opened = await settled(() => stepsOf(ivyId), (rows) => rows.length > 0, 10_000);
    // the browser notes the step once the server's answer is back: the next opening goes by that
    await settled(() => notedBy(ivy), (noted) => noted.includes("opened"), 10_000);
    await toStudio(ivy); // opened again: one visit
    await sleep(800); // not a wait for something to happen: time for a step that should not be sent again
    const visitSteps = (await actionsSent(ivy)).filter((a) => !!a.body?.includes('"visitor"'));
    check("a visitor's first opening of the studio is recorded once, under a random id made and kept in this browser, naming no account and setting no cookie; there is no strip before a change",
      !!ivyId && /^[0-9a-f-]{36}$/.test(ivyId) && JSON.stringify(opened) === JSON.stringify([{ step: "opened", user: null }]) && visitSteps.length === 0 && (await stepsOf(ivyId)).length === 1
      && (await chrome.cookies(ivy.context)).length === 0 && !(await notice(ivy)), { ivyId, opened, sentAgain: visitSteps.length });

    // ── the first change, typed into a field ──────────────────────────────────────────────
    await ivy.page.eval(HEAR);
    const field = '#inspector [name="display-name"]';
    await ivy.keys.clickOn(field);
    const fieldBefore = await ivy.page.call<number>(`(s) => document.querySelector(s).getBoundingClientRect().top`, field);
    const stageBefore = await place(ivy);
    await ivy.keys.keyWith("a", "KeyA", 2, 65);
    await ivy.page.send("Input.insertText", { text: "Ivy" });
    const changedRow = await settled(() => stepsOf(ivyId), (rows) => rows.some((r) => r.step === "changed"), 10_000);
    await sleep(600); // not a wait for something to happen: time for a strip that should not come yet
    const whileTyping = { notice: await notice(ivy), focus: await ivy.page.call<boolean>(`(s) => document.activeElement === document.querySelector(s)`, field),
      field: await ivy.page.call<number>(`(s) => document.querySelector(s).getBoundingClientRect().top`, field), stage: await place(ivy) };
    await pressBeside(ivy);
    const came = await settled(() => notice(ivy), (n) => !!n, 5000);
    const afterLeaving = { stage: await place(ivy), name: await ivy.page.eval<string>(`sceneStudio.store.getSnapshot().page.profile.displayName`) };
    check("the first change typed into a field: no strip while the field has the focus, which keeps it, and nothing moves under it; the change is recorded, and the strip comes once the person has left the field",
      changedRow.some((r) => r.step === "changed" && r.user === null) && !whileTyping.notice && whileTyping.focus && whileTyping.field === fieldBefore && whileTyping.stage.y === stageBefore.y
      && !!came && afterLeaving.name === "Ivy" && afterLeaving.stage.y === stageBefore.y + 40,
      { changed: changedRow, whileTyping, field: fieldBefore, name: afterLeaving.name, came: !!came, stage: [stageBefore.y, afterLeaving.stage.y] });

    // ── how it looks, what it says, and that it is said once ──────────────────────────────
    await ivy.keys.typeInto(field, "Ivy Morandi"); // changes after the first are not said again
    await pressBeside(ivy);
    await sleep(500);
    const look = await notice(ivy);
    const said = (await heard(ivy)).filter((t) => t === `${BAR.lead} ${BAR.text}`);
    writeFileSync(join(out, "web-try-bar.png"), await ivy.page.screenshot());
    check("the strip: under the top bar, 40 px, the bar's panel colour and hairline, no shadow, its words on one line, an outline button to sign in that comes back to the studio, and an X; said once, politely, and not at each change",
      !!look && look.top === 48 && look.height === 40 && look.background === "rgb(255, 255, 255)" && look.line === "rgb(230, 230, 233) 1px" && look.shadow === "none" && !look.cut
      && look.words === `${BAR.lead} ${BAR.text}` && look.action === BAR.action && !look.primary && look.href === "/sign-in?next=%2Fstudio" && said.length === 1, { look, said: said.length });

    // ── by the keyboard, and hidden for the visit ─────────────────────────────────────────
    await ivy.page.eval(`document.querySelector('[data-ui="more"]').focus()`);
    await ivy.keys.keyWith("Tab", "Tab", 0, 9);
    const first = await ivy.page.eval<string>(`document.activeElement?.dataset?.ui || ""`);
    await ivy.keys.keyWith("Tab", "Tab", 0, 9);
    const second = await ivy.page.eval<string>(`document.activeElement?.dataset?.ui || ""`);
    await ivy.keys.pressEnter();
    const gone = await settled(() => notice(ivy), (n) => !n, 3000);
    await toStudio(ivy);
    await sleep(500);
    const afterReload = await notice(ivy);
    const ivyTab = await person(ivy.context);
    await toStudio(ivyTab);
    const newTab = await settled(() => notice(ivyTab), (n) => !!n, 5000);
    check("the strip is reached by the keyboard just after the top bar, its link and then its X; Enter on the X hides it for the rest of the visit, a reload too; a new visit has it again",
      first === "bar-sign-in" && second === "notice-hide" && !gone && !afterReload && !!newTab, { first, second, gone: !gone, afterReload: !!afterReload, newTab: !!newTab });

    // ── the first change made with a pointer down ─────────────────────────────────────────
    // Pia's finished desk, drawings of one's own, as if nothing had changed in this browser
    // before: the strip is due only from the next change.
    const rex = await counted();
    await toStudio(rex);
    await rex.keys.clickOn('[data-ui="more"]');
    await rex.keys.clickOn('[data-ui="menu-desk"]');
    // saved in this browser, which the reload opens: not only in the studio's store
    await settled(() => savedWork(rex), (w) => !!w && w.license !== "builtin" && w.title !== null, 10_000);
    const afresh = async () => {
      await rex.page.call(`(changed, hidden) => { localStorage.removeItem(changed); sessionStorage.removeItem(hidden); }`, CHANGED_KEY, HIDDEN_KEY);
      await toStudio(rex);
      await sleep(500);
    };
    const mouse = (type: string, at: [number, number], buttons: number) => rex.page.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", buttons, clickCount: 1, pointerType: "mouse" });
    const cupX = `sceneStudio.store.getSnapshot().scene.layers.find((l) => l.id === "cup").transform.x`;
    /** Presses at `from`, moves by `by` in steps while it is held, and says what is there then; `release` lets it go. */
    const hold = async (from: [number, number], by: [number, number]) => {
      await mouse("mouseMoved", from, 0);
      await mouse("mousePressed", from, 1);
      for (let i = 1; i <= 8; i++) await mouse("mouseMoved", [from[0] + (by[0] * i) / 8, from[1] + (by[1] * i) / 8], 1);
      await sleep(700); // not a wait for something to happen: time for a strip that must not come under the pointer
      return { notice: await notice(rex), stage: await place(rex), x: await rex.page.eval<number>(cupX), changed: await rex.page.call<string | null>(`(key) => localStorage.getItem(key)`, CHANGED_KEY) };
    };
    const release = async (at: [number, number]) => {
      await mouse("mouseReleased", at, 0);
      const came = await settled(() => notice(rex), (n) => !!n, 5000);
      return { came: !!came, stage: await place(rex), x: await rex.page.eval<number>(cupX) };
    };
    // a drawing dragged on the canvas: it moves under the pointer, and the change is made as it is let go
    await afresh();
    const still = { notice: await notice(rex), stage: await place(rex), x: await rex.page.eval<number>(cupX) };
    const cup = await rex.page.eval<[number, number]>(`(() => { const r = document.querySelector('#stage [data-layer="cup"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const dragging = await hold(cup, [40, 32]);
    const dropped = await release([cup[0] + 40, cup[1] + 32]);
    // the cup's X scrubbed in the inspector, which shows it while the cup is selected (saved with
    // the work): the change is made at each step while the pointer is down
    await settled(() => savedWork(rex), (w) => w?.sel === "cup", 5000);
    await afresh();
    const before = { stage: await place(rex), x: await rex.page.eval<number>(cupX) };
    const prefix = await rex.page.eval<[number, number]>(`(() => { const r = document.querySelector("#inspector .num-prefix").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const scrubbing = await hold(prefix, [40, 0]);
    const letGo = await release([prefix[0] + 40, prefix[1]]);
    check("the first change made with a pointer down, a drawing dragged on the canvas or a number scrubbed in the inspector: no strip while it is down, and nothing moves under it; the strip comes once it is up",
      !still.notice && !dragging.notice && dragging.stage.y === still.stage.y && dropped.came && dropped.x !== still.x && dropped.stage.y === still.stage.y + 40
      && scrubbing.changed !== null && scrubbing.x !== before.x && !scrubbing.notice && scrubbing.stage.y === before.stage.y && letGo.came && letGo.stage.y === before.stage.y + 40,
      { drag: { held: { ...dragging.stage, notice: !!dragging.notice }, dropped }, scrub: { x: [before.x, scrubbing.x], changed: scrubbing.changed !== null, held: { y: scrubbing.stage.y, notice: !!scrubbing.notice }, letGo } });

    // ── where the page is with the strip and without it ───────────────────────────────────
    // At each width and in each view the strip is there as the studio opens (it was due before),
    // and its X takes it away: what moves, between the two, is what moves as it comes and goes.
    const places: { width: number; view: string; with: Place; without: Place; back: Place }[] = [];
    for (const width of [375, 1024, 1280, 1440]) {
      for (const view of ["edit", "preview"]) {
        await rex.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
        await rex.page.call(`(hidden) => { sessionStorage.removeItem(hidden); }`, HIDDEN_KEY);
        await toStudio(rex);
        if (view === "preview") await rex.keys.clickOn('[data-ui="view-preview"]');
        await settled(() => notice(rex), (n) => !!n, 5000);
        const withIt = await settled(() => place(rex), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
        await rex.keys.clickOn('[data-ui="notice-hide"]');
        await settled(() => notice(rex), (n) => !n, 3000);
        const without = await settled(() => place(rex), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
        // and as it was with the strip once more: nothing drifts
        await rex.page.call(`(hidden) => { sessionStorage.removeItem(hidden); }`, HIDDEN_KEY);
        await toStudio(rex);
        if (view === "preview") await rex.keys.clickOn('[data-ui="view-preview"]');
        await settled(() => notice(rex), (n) => !!n, 5000);
        const back = await settled(() => place(rex), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
        places.push({ width, view, with: withIt, without, back });
        if (width === 375 && view === "preview") writeFileSync(join(out, "web-try-bar-375-preview.png"), await rex.page.screenshot());
      }
    }
    await rex.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await rex.keys.clickOn('[data-ui="view-edit"]');
    // a toast drops in under the strip, not over it (the motion switch says one)
    await rex.keys.clickOn('.motion-chip [role="switch"]');
    const toastTop = await settled(() => rex.page.eval<number>(`(() => { const t = document.getElementById("toast"); return t.classList.contains("show") ? Math.round(t.getBoundingClientRect().top) : -1; })()`), (top) => top >= 0, 3000);
    await rex.keys.clickOn('.motion-chip [role="switch"]');
    // The page moves down by the strip's height and no further, and to the side not at all; the
    // canvas's Fit may make it smaller, never larger, as the workspace is 40 px shorter; nothing
    // runs off the side; and with the strip again it is where it was.
    const shift = (p: (typeof places)[number]) => Math.round((p.with.y - p.without.y) * 10) / 10;
    check("with the strip and without it, at 375, 1024, 1280 and 1440 px, in Edit and in Preview: the page moves down by the strip's 40 px at most and never sideways but as Fit narrows it, nothing runs off, the Preview's device still fits without a scroll, and it comes back to the same place; a toast drops in under the strip",
      places.length === 8 && places.every((p) => shift(p) > 0 && shift(p) <= 40 && p.with.w <= p.without.w && Math.abs((p.with.x + p.with.w / 2) - (p.without.x + p.without.w / 2)) < 1
        && p.with.over <= 0 && p.without.over <= 0 && !p.with.scrolls && !p.without.scrolls && JSON.stringify(p.back) === JSON.stringify(p.with))
      && toastTop >= 48 + 40,
      `toast at ${toastTop}; ` + places.map((p) => `${p.width} ${p.view}: down ${shift(p)}, x ${p.without.x}→${p.with.x}, width ${p.without.w}→${p.with.w}, height ${p.without.h}→${p.with.h}${p.with.scrolls ? " (scrolls)" : ""}`).join("; "));

    // ── a phone and laptop widths ─────────────────────────────────────────────────────────
    const widths: Record<number, { notice: Notice | null; over: number; apart: boolean }> = {};
    for (const width of [375, 900, 1024, 1180, 1280, 1366]) {
      await rex.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: 1, mobile: width === 375 });
      const at = await settled(() => notice(rex), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
      const bar = await rex.page.eval<{ over: number; apart: boolean }>(`(() => { const boxes = (s) => [...document.querySelector(s).children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 1);
        const a = boxes(".bar-start"), c = boxes(".bar-center"), e = boxes(".bar-end"), l = (b) => Math.min(...b.map((r) => r.left)), r = (b) => Math.max(...b.map((r) => r.right));
        return { over: document.documentElement.scrollWidth - innerWidth, apart: l(c) >= r(a) && l(e) >= r(c) }; })()`);
      widths[width] = { notice: at, ...bar };
      if (width === 375) writeFileSync(join(out, "web-try-bar-375.png"), await rex.page.screenshot());
    }
    await rex.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    check("on a phone the strip says its few words, and from 900 to 1366 px its whole sentence on one line; nothing runs off, and the top bar's groups keep apart",
      widths[375]!.notice?.words === BAR.short && widths[375]!.notice.action === BAR.actionShort
      && [900, 1024, 1180, 1280, 1366].every((w) => widths[w]!.notice?.words === `${BAR.lead} ${BAR.text}` && !widths[w]!.notice!.cut)
      && Object.values(widths).every((w) => !!w.notice && w.notice.inside && w.notice.height === 40 && w.over <= 0 && w.apart),
      Object.fromEntries(Object.entries(widths).map(([w, v]) => [w, `${v.notice?.words.slice(0, 24)}${v.notice?.cut ? " (cut)" : ""} over ${v.over}${v.apart ? "" : " (run together)"}`])));

    // ── a change made just before the page goes away ──────────────────────────────────────
    // The desk chosen, and at once a new document, inside the 350 ms the studio waits before it
    // saves: the store saves as the page goes away, so the person comes back to the desk, with
    // the strip, and the first change is recorded at the next opening if it was not before.
    const kit = await person();
    await toStudio(kit);
    await kit.keys.clickOn('[data-ui="empty-scenes"]');
    const deskUse = 'dialog.picker[open] [data-scene="desk"] [data-ui="scene-use"]';
    await settled(() => kit.keys.center(deskUse), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 10_000);
    const deskAt = (await kit.keys.center(deskUse))!;
    await kit.page.click(deskAt[0], deskAt[1]);
    const unsaved = await kit.page.eval<string | null>(`JSON.parse(localStorage.getItem("scene-studio/v1") || "null")?.scene.license ?? null`);
    await kit.page.goto(`${origin}/sign-in?next=%2Fstudio`, 0);
    await toStudio(kit);
    const kitBack = { license: await kit.page.eval<string>(`sceneStudio.store.getSnapshot().scene.license`), notice: !!(await settled(() => notice(kit), (n) => !!n, 5000)),
      steps: (await settled(async () => stepsOf(await visitorOf(kit)), (rows) => rows.some((r) => r.step === "changed"), 10_000)).map((r) => r.step) };
    check("a change made just before the page goes away is kept: the desk chosen and a new document at once, before the studio's usual save, comes back as the desk, with the strip, and the change recorded",
      unsaved !== "builtin" && kitBack.license === "builtin" && kitBack.notice && kitBack.steps.join(" ") === "opened changed", { savedBeforeLeaving: unsaved, ...kitBack });

    // ── signing in from the strip, with no page in the account ────────────────────────────
    const uma = await counted(), umaAddress = h.newAddress("uma");
    await toStudio(uma);
    await chooseDesk(uma);
    await typeTitle(uma, "Uma's letters");
    await settled(() => savedHere(uma), (t) => t === "Uma's letters");
    await pressBeside(uma);
    await settled(() => notice(uma), (n) => !!n, 5000);
    const umaId = await visitorOf(uma);
    // the strip's link leaves as the top bar's does: inside this document, by the router
    await uma.page.eval(`window.__sameDocument = true`);
    await uma.keys.clickOn('[data-ui="bar-sign-in"]');
    const toSignIn = await settled(() => where(uma), (path) => path === "/sign-in", 10_000);
    const sameDocument = await h.sameDocument(uma);
    await h.signIn(uma, umaAddress);
    await uma.page.eval(HEAR);
    const made = await settled(() => pageOf(umaAddress), (row) => !!row, 10_000);
    const toast = await settled(() => uma.page.eval<string>(`(document.getElementById("toast") || {}).textContent || ""`), (t) => t === NOTICES.made(umaAddress), 5000);
    const umaUser = await userOf(umaAddress);
    const umaSteps = await settled(() => stepsOf(umaId), (rows) => rows.some((r) => r.step === "signed-in"), 10_000);
    writeFileSync(join(out, "web-try-made.png"), await uma.page.screenshot());
    await typeTitle(uma, "Uma's letters, again");
    await settled(() => pageOf(umaAddress), (row) => row?.title === "Uma's letters, again", 10_000);
    await indicatorAt(uma, "saved");
    const madeSaid = (await heard(uma)).filter((t) => t === NOTICES.made(umaAddress));
    check("signing in from the strip (a link the router follows in the same document, as the top bar's) with no page in the account: the work here becomes the account's page, the toast says whose account it went into, once, and this browser's sign-in is recorded for that account",
      toSignIn === "/sign-in" && sameDocument && made?.title === "Uma's letters" && toast === NOTICES.made(umaAddress) && madeSaid.length <= 1 && !(await notice(uma))
      && !!umaUser && umaSteps.some((r) => r.step === "signed-in" && r.user === umaUser) && (await dialogs(uma)).most <= 1, { sameDocument, made: made?.title, toast, saidAgain: madeSaid.length, steps: umaSteps });

    // ── with a page in the account: the question, alone, then the picker ──────────────────
    // Another computer, whose browser has other work on it and has not put the picker off: the
    // account's page has no address yet.
    const vic = await counted();
    await toStudio(vic);
    await chooseDesk(vic);
    await typeTitle(vic, "Typed on another computer");
    await settled(() => savedHere(vic), (t) => t === "Typed on another computer");
    const vicChanged = Number(await vic.page.call<string | null>(`(key) => localStorage.getItem(key)`, CHANGED_KEY));
    const revisionBefore = (await pageOf(umaAddress))!.revision;
    await h.signIn(vic, umaAddress, false, true);
    const question = await settled(() => asked(vic), (q) => !!q && q.heading, 10_000);
    const [savedRow] = await sql<{ at: number; name: string }[]>`select (extract(epoch from p.updated_at) * 1000)::float8 as at, p.draft->'profile'->>'displayName' as name from pages p join users u on u.id = p.user_id where u.email = ${umaAddress}`;
    const behind = { title: await titleIn(vic), aside: await asideTitle(vic) };
    writeFileSync(join(out, "web-try-question.png"), await vic.page.screenshot());
    await sleep(2500); // not a wait for something to happen: past the two seconds, to see that nothing is sent while it is asked
    const meanwhile = { saves: (await savesSent(vic)).length, revision: (await pageOf(umaAddress))!.revision };
    check("signed in where the account has a page and this browser other work: the question opens, alone, its heading taking the focus, each version with its name, links and time; behind it the account's page is open and the work here aside, and nothing is sent",
      !!question && question.open === 1 && question.title === KEEP.title && question.heading && question.note === KEEP.note && question.later === KEEP.later
      // both made from the desk as it comes, with its five links on, as the Links list counts them
      && question.account === versionLine({ name: savedRow!.name, links: 5, at: savedRow!.at }, "saved", Date.now()) && question.here === versionLine({ name: savedRow!.name, links: 5, at: vicChanged }, "changed", Date.now())
      && question.account.includes("5 links")
      && behind.title === "Uma's letters, again" && behind.aside === "Typed on another computer" && meanwhile.saves === 0 && meanwhile.revision === revisionBefore, { question, behind, meanwhile });
    // Escape is "Decide later": then the address picker, and never two at once
    await vic.keys.keyWith("Escape", "Escape", 0, 27);
    const picker = await settled(() => vic.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (ok) => ok, 10_000);
    const counts = await dialogs(vic);
    await vic.keys.clickOn('[data-ui="address-close"]');
    await vic.keys.clickOn('[data-ui="more"]');
    const menu = await vic.page.eval<boolean>(`!!document.querySelector('[data-ui="menu-aside"]')`);
    await vic.keys.clickOn('[data-ui="menu-aside"]');
    const why = await settled(() => vic.page.eval<string>(`(document.querySelector('dialog[open] [data-ui="aside-why"]') || {}).textContent || ""`), (t) => !!t, 5000);
    await vic.keys.clickOn('dialog[open] [data-ui="aside-close"]');
    await toStudio(vic);
    await sleep(1500); // not a wait for something to happen: time for a question that should not come back
    const reloaded = { asked: !!(await asked(vic)), counts: await dialogs(vic), title: await titleIn(vic) };
    check("Escape is Decide later: the account's page stays open and the work here aside, the address picker opens after the question and never over it, the work set aside is in the More menu with its reason, and the question does not come back at the next load",
      picker && counts.most === 1 && counts.seen.join(" ") === "keep-dialog address-dialog" && menu && why.startsWith(NOTICES["set-aside"]) && (await asideTitle(vic)) === "Typed on another computer"
      && !reloaded.asked && reloaded.counts.most === 0 && reloaded.title === "Uma's letters, again", { counts, menu, why: why.slice(0, 50), reloaded });

    // the work in this browser: it opens, goes to the account, and the account's page is kept aside
    const wes = await counted();
    await toStudio(wes);
    await chooseDesk(wes);
    await typeTitle(wes, "Kept from this browser");
    await settled(() => savedHere(wes), (t) => t === "Kept from this browser");
    await h.signIn(wes, umaAddress);
    await settled(() => asked(wes), (q) => !!q, 10_000);
    await wes.page.eval(HEAR);
    await wes.keys.clickOn('[data-ui="keep-here"]');
    const keptHere = await settled(() => pageOf(umaAddress), (row) => row?.title === "Kept from this browser", 10_000);
    const wesAfter = { title: await titleIn(wes), aside: await asideTitle(wes), why: await asideWhy(wes), saying: (await indicatorAt(wes, "saved"))?.saving, said: await heard(wes), asked: !!(await asked(wes)) };
    check("The work in this browser: it opens in place of the account's page, goes to the account at once, saying nothing of a replaced version, and the account's page is kept aside in this browser with its reason",
      keptHere?.title === "Kept from this browser" && wesAfter.title === "Kept from this browser" && wesAfter.aside === "Uma's letters, again" && wesAfter.why === NOTICES.kept && wesAfter.saying === "saved"
      && !wesAfter.said.includes(NOTICES.replaced) && !wesAfter.asked, { stored: keptHere?.title, ...wesAfter });

    // the page in your account: it stays, and the work here is kept aside
    const xan = await counted();
    await toStudio(xan);
    await chooseDesk(xan);
    await typeTitle(xan, "Set aside on the third computer");
    await settled(() => savedHere(xan), (t) => t === "Set aside on the third computer");
    await h.signIn(xan, umaAddress);
    await settled(() => asked(xan), (q) => !!q, 10_000);
    await xan.keys.clickOn('[data-ui="keep-account"]');
    await sleep(2500); // not a wait for something to happen: past the two seconds, to see that nothing is sent
    const xanAfter = { title: await titleIn(xan), aside: await asideTitle(xan), saves: (await savesSent(xan)).length, stored: (await pageOf(umaAddress))?.title, asked: !!(await asked(xan)) };
    check("The page in your account: it stays open, nothing is sent, and the work that was here is kept aside",
      xanAfter.title === "Kept from this browser" && xanAfter.aside === "Set aside on the third computer" && xanAfter.saves === 0 && xanAfter.stored === "Kept from this browser" && !xanAfter.asked, xanAfter);

    // ── Back and Forward after an answer ──────────────────────────────────────────────────
    // wes, signed in, arrives through the home page's link with work its record cannot describe:
    // asked once; Back and Forward bring the route back as the server first sent it. The copy
    // kept aside by the first answer is discarded first: the studio keeps one, and with one kept
    // the account's page does not open at all (ADR 0007), so nothing would be asked.
    await wes.keys.clickOn('[data-ui="more"]');
    await wes.keys.clickOn('[data-ui="menu-aside"]');
    await wes.keys.clickOn('dialog[open] [data-ui="aside-discard"]');
    await wes.page.goto(origin);
    await wes.page.eval(`(() => { const s = JSON.parse(localStorage.getItem("scene-studio/v1")); s.page.links.newsletter.title = "Typed where the record cannot say"; localStorage.setItem("scene-studio/v1", JSON.stringify(s)); window.__sameDocument = true; })()`);
    await wes.keys.clickOn('a[href="/studio"]');
    await settled(() => where(wes), (path) => path === "/studio", 10_000);
    await studioReady(wes);
    const viaLink = await settled(() => asked(wes), (q) => !!q, 10_000);
    await wes.keys.clickOn('[data-ui="keep-here"]');
    await settled(() => pageOf(umaAddress), (row) => row?.title === "Typed where the record cannot say", 10_000);
    await indicatorAt(wes, "saved");
    const revisionAtBack = (await pageOf(umaAddress))!.revision;
    await h.backAndForward(wes);
    await sleep(2500); // not a wait for something to happen: past the two seconds, and time for a question that should not come
    const cameBack = { same: await h.sameDocument(wes), asked: !!(await asked(wes)), title: await titleIn(wes), aside: await asideTitle(wes), revision: (await pageOf(umaAddress))!.revision, saving: (await indicatorAt(wes, "saved"))?.saving };
    check("through the home page's link, the question is asked once; after the answer, Back and Forward bring the route back as it was first sent, and it is not asked again, nor anything sent or set aside",
      !!viaLink && cameBack.same && !cameBack.asked && cameBack.title === "Typed where the record cannot say" && cameBack.aside === "Kept from this browser" && cameBack.revision === revisionAtBack && cameBack.saving === "saved", cameBack);

    // ── the round trips ───────────────────────────────────────────────────────────────────
    // yan: device A signs up; device B, with other work, signs in and keeps its own; back to A
    const yanA = await counted(), yanAddress = h.newAddress("yan");
    await toStudio(yanA);
    await chooseDesk(yanA);
    await typeTitle(yanA, "From A");
    await settled(() => savedHere(yanA), (t) => t === "From A");
    await h.signIn(yanA, yanAddress);
    await settled(() => pageOf(yanAddress), (row) => row?.title === "From A", 10_000);
    const yanB = await counted();
    await toStudio(yanB);
    await chooseDesk(yanB);
    await typeTitle(yanB, "From B");
    await settled(() => savedHere(yanB), (t) => t === "From B");
    await h.signIn(yanB, yanAddress);
    const askedOnB = await settled(() => asked(yanB), (q) => !!q, 10_000);
    await yanB.keys.clickOn('[data-ui="keep-here"]');
    await settled(() => pageOf(yanAddress), (row) => row?.title === "From B", 10_000);
    await indicatorAt(yanB, "saved");
    await toStudio(yanA);
    const backOnA = await settled(async () => ({ title: await titleIn(yanA), saying: (await h.indicator(yanA))?.saving }), (s) => s.title === "From B" && s.saying === "saved", 10_000);
    await sleep(1000); // not a wait for something to happen: time for a question that should not come
    const onA = { ...backOnA, asked: !!(await asked(yanA)), aside: await asideTitle(yanA), dialogs: (await dialogs(yanA)).most };
    check("device A signed in, device B signed in with other work and keeps it, back to A: B is asked, and A opens B's version quietly, asking nothing and setting nothing aside",
      !!askedOnB && onA.title === "From B" && onA.saying === "saved" && !onA.asked && onA.aside === null && onA.dialogs === 0, onA);
    // A signs out in place, with everything saved: the account has the work here, so there is no
    // strip, neither now nor on coming back signed out, until the next change
    await yanA.keys.clickOn('[data-ui="sign-out"]');
    await settled(() => yanA.page.eval<boolean>(`!!document.querySelector('[data-ui="sign-in"]')`), (ok) => ok, 10_000);
    await sleep(1500); // not a wait for something to happen: time for a strip that must not come
    const signedOutInPlace = { notice: !!(await notice(yanA)), changed: await yanA.page.call<string | null>(`(key) => localStorage.getItem(key)`, CHANGED_KEY) };
    await toStudio(yanA);
    await sleep(1000); // the same, after a reload signed out
    const cameBackSignedOut = !!(await notice(yanA));
    // then edits, and signs in again: its own account's page against its own newer work
    await typeTitle(yanA, "Typed while signed out");
    await settled(() => savedHere(yanA), (t) => t === "Typed while signed out");
    await pressBeside(yanA); // out of the field, where the strip waits
    const barSignedOut = await settled(() => notice(yanA), (n) => !!n, 5000);
    const yanChanged = Number(await yanA.page.call<string | null>(`(key) => localStorage.getItem(key)`, CHANGED_KEY));
    check("signed out in place with everything saved, and coming back signed out: no strip, since the account has the work; the next change brings it",
      !signedOutInPlace.notice && signedOutInPlace.changed === null && !cameBackSignedOut && !!barSignedOut, { signedOutInPlace, cameBackSignedOut, afterAChange: !!barSignedOut });
    await h.signIn(yanA, yanAddress, '[data-ui="bar-sign-in"]');
    const askedAgain = await settled(() => asked(yanA), (q) => !!q, 10_000);
    await yanA.keys.clickOn('[data-ui="keep-here"]');
    const keptOwn = await settled(() => pageOf(yanAddress), (row) => row?.title === "Typed while signed out", 10_000);
    check("signed out, edited, and signed in again from the strip: the person's own newer work against their account's page is asked about, with the time it was changed, since this browser cannot tell their edits from someone else's, and kept when chosen",
      !!askedAgain && askedAgain.here === versionLine({ name: "Your Name", links: 5, at: yanChanged }, "changed", Date.now()) && keptOwn?.title === "Typed while signed out" && (await asideTitle(yanA)) === "From B",
      { asked: askedAgain?.here, stored: keptOwn?.title });

    // ── counting ──────────────────────────────────────────────────────────────────────────
    // Two tabs of a fresh browser, opened at once. Headless Chrome rarely lets two tabs race
    // between reading the id and writing it, so a third tab of the same browser holds the
    // browser's lock first: while it does, neither tab makes an id; once it lets go, they make one.
    const twin = await person();
    const holder = await person(twin.context);
    await holder.page.goto(origin);
    await holder.page.call(`(name) => { navigator.locks.request(name, () => new Promise((release) => { window.__release = release; })); }`, VISITOR_LOCK);
    const twin2 = await person(twin.context);
    await Promise.all([twin.page.goto(`${origin}/studio`, 0), twin2.page.goto(`${origin}/studio`, 0)]);
    await Promise.all([studioReady(twin), studioReady(twin2)]);
    await sleep(1000); // not a wait for something to happen: time for an id that must not be made while the lock is held
    const whileHeld = [await visitorOf(twin), await visitorOf(twin2)];
    await holder.page.eval(`window.__release()`);
    const twins = await settled(async () => [await visitorOf(twin), await visitorOf(twin2)], (ids) => !!ids[0] && !!ids[1], 10_000);
    const twinRows = await settled(() => stepsOf(twins[0]), (rows) => rows.length > 0, 10_000);
    // storage refused: nothing recorded, nothing fails, and the strip still comes after a change
    const shut = await person();
    await shut.page.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(window, "localStorage", { get() { throw new DOMException("The storage is refused.", "SecurityError"); } });` });
    await toStudio(shut);
    // chooseDesk waits for this browser's saved copy, which here there is none of: the studio's store has the desk
    await shut.keys.clickOn('[data-ui="empty-scenes"]');
    await settled(() => shut.keys.center(deskUse), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 10_000);
    await shut.keys.clickOn(deskUse);
    await settled(() => shut.page.eval<string>(`sceneStudio.store.getSnapshot().scene.license`), (l) => l === "builtin");
    await typeTitle(shut, "Kept nowhere");
    await pressBeside(shut);
    const shutBar = await settled(() => notice(shut), (n) => !!n, 5000);
    await sleep(800); // not a wait for something to happen: time for a step that should not be sent
    const shutSent = (await actionsSent(shut)).filter((a) => !!a.body?.includes('"visitor"')).length;
    check("counting: two tabs opened at once are one visit under one id, made under the browser's lock and recorded once; a browser that refuses its storage records nothing and fails nothing, and its strip still comes",
      whileHeld[0] === null && whileHeld[1] === null && !!twins[0] && twins[0] === twins[1] && twinRows.filter((r) => r.step === "opened").length === 1 && !!shutBar && shutSent === 0,
      { whileHeld, twins, rows: twinRows.length, shutBar: !!shutBar, shutSent });
    // the same person's second browser is a sign-in of its own, the account one sign-up
    const yanUser = await userOf(yanAddress);
    const yanBrowsers = await sql<{ visitor: string }[]>`select visitor::text as visitor from activation_steps where step = 'signed-in' and user_id = ${yanUser}`;
    // a browser seen before the person signed up on another: its later sign-in counts no second sign-up
    const zedX = await person(), zedAddress = h.newAddress("zed");
    await toStudio(zedX);
    await chooseDesk(zedX);
    const zedXId = await settled(() => visitorOf(zedX), (id) => !!id, 10_000);
    await settled(() => stepsOf(zedXId), (rows) => rows.some((r) => r.step === "changed"), 10_000);
    const zedY = await person();
    await toStudio(zedY);
    await h.signIn(zedY, zedAddress);
    const zedUser = await settled(() => userOf(zedAddress), (id) => !!id, 10_000);
    await settled(() => sql`select 1 from activation_steps where step = 'signed-in' and user_id = ${zedUser}`.then((r) => r.length), (n) => n === 1, 10_000);
    // a browser whose studio first opened signed in: its first change is recorded as any browser's
    await chooseDesk(zedY);
    const zedYSteps = await settled(async () => stepsOf(await visitorOf(zedY)), (rows) => rows.some((r) => r.step === "changed"), 10_000);
    const signUpsBefore = (await activationFunnel(db, { days: 1 })).signUps;
    await h.signIn(zedX, zedAddress);
    const zedXSteps = await settled(() => stepsOf(zedXId), (rows) => rows.some((r) => r.step === "signed-in"), 10_000);
    const signUpsAfter = (await activationFunnel(db, { days: 1 })).signUps;
    check("counting: a person's second browser records a sign-in of its own for the same account, a browser seen before the person signed up on another records its later sign-in without a second sign-up, and one first opened signed in records its first change",
      yanBrowsers.length === 2 && zedXSteps.map((r) => r.step).join(" ") === "opened changed signed-in" && zedXSteps.at(-1)!.user === zedUser && signUpsAfter === signUpsBefore
      && zedYSteps.map((r) => r.step).join(" ") === "opened changed signed-in",
      { yanBrowsers: yanBrowsers.length, zedX: zedXSteps, zedY: zedYSteps.map((r) => r.step), signUps: [signUpsBefore, signUpsAfter] });

    // ── /admin's funnel ───────────────────────────────────────────────────────────────────
    await sql`update users set is_admin = true where email = ${yanAddress}`; // by hand, as ADR 0006 says
    const ADMIN = `(() => { const s = document.querySelector('[data-ui="activation"]'); if (!s) return null; const css = (e, p) => getComputedStyle(e)[p];
      return { heading: s.querySelector("h2").textContent, current: [...s.querySelectorAll('nav a[aria-current="true"]')].map((a) => a.textContent),
        steps: [...s.querySelectorAll('[data-ui="step"]')].map((r) => { const t = r.children[1].getBoundingClientRect(), b = r.children[1].firstElementChild.getBoundingClientRect();
          return { label: r.children[0].textContent, count: Number(r.children[2].textContent), share: r.children[3].textContent, fits: b.width <= t.width + 0.5, bar: css(r.children[1].firstElementChild, "backgroundColor") }; }),
        facts: [...s.querySelectorAll('[data-ui="fact"]')].map((f) => [...f.children].map((c) => c.textContent)), text: s.innerText, over: document.documentElement.scrollWidth - innerWidth }; })()`;
    type Admin = { heading: string; current: string[]; steps: { label: string; count: number; share: string; fits: boolean; bar: string }[]; facts: string[][]; text: string; over: number };
    const adminAt = async (days: number, p = yanA) => {
      if (days !== 30) await p.keys.clickOn(`[data-ui="range-${days}"]`); else await p.page.goto(`${origin}/admin`);
      const seen = await settled(() => p.page.eval<Admin | null>(ADMIN), (a) => !!a && a.current[0] === FUNNEL.range(days as 7 | 30 | 90), 10_000);
      return { seen, truth: await activationFunnel(db, { days }) };
    };
    await yanA.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
    const ranges = [await adminAt(30), await adminAt(7), await adminAt(90)];
    writeFileSync(join(out, "web-try-admin.png"), await yanA.page.screenshot());
    const agrees = (r: (typeof ranges)[number]) => !!r.seen && JSON.stringify(r.seen.steps.map((s) => s.count)) === JSON.stringify([r.truth.visits.opened, r.truth.visits.changed, r.truth.visits.signedIn, r.truth.visits.published])
      && r.seen.steps.every((s) => s.fits && s.bar === "rgb(82, 82, 91)") && !/NaN|Infinity|undefined/.test(r.seen.text) && r.seen.facts.length === 2;
    check("/admin: Activation, the four steps with their counts as the database has them for 30, 7 and 90 days, each bar neutral and within its track, the two facts, and no NaN",
      ranges.every(agrees) && ranges[0]!.seen!.heading === FUNNEL.title && ranges[0]!.seen!.steps.map((s) => s.label).join("|") === FUNNEL.steps.join("|"),
      ranges.map((r) => ({ current: r.seen?.current, counts: r.seen?.steps.map((s) => s.count), truth: r.truth, facts: r.seen?.facts })));
    const adminWidths: Record<number, number> = {};
    for (const width of [375, 900, 1024, 1366]) {
      await yanA.page.send("Emulation.setDeviceMetricsOverride", { width, height: width === 375 ? 812 : 900, deviceScaleFactor: width === 375 ? 2 : 1, mobile: width === 375 });
      adminWidths[width] = (await settled(() => yanA.page.eval<Admin | null>(ADMIN), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000))?.over ?? 99;
      if (width === 375) writeFileSync(join(out, "web-try-admin-375.png"), await yanA.page.screenshot());
    }
    await yanA.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    check("/admin on a phone and at laptop widths: nothing runs off the side", Object.values(adminWidths).every((o) => o <= 0), adminWidths);

    const logged = h.errors();
    check("no page of these checks logged an error, or anything the policy had to refuse", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await h.done();
  }
}
