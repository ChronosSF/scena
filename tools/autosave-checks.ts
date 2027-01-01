// The autosave checks of tools/verify-web.ts: a signed-in person's draft kept in their account
// (docs/adr/0007-server-autosave.md), against the local stack, in headless Chrome. Each person
// signs in by the code from the mail catcher, in a browser context of their own as if in a
// browser of their own, and the database is read through the stack's Postgres.
//
// What is checked, in order: a visitor who is not signed in has the studio as before, and sends
// nothing; a signed-in person on their own drawings is saved in this browser only, and told so;
// choosing a ready-made scene makes the page, with no address; an edit reaches the account two
// seconds after the last keystroke, with the indicator saying Saving… and then Saved, neither
// read out; a reload brings it back; another device opens the account's page; a reload inside
// the two seconds loses nothing; with no connection the indicator says Offline, retrying, said
// aloud once, and the edit goes once the connection is back; a draft the server refuses has the
// validators' message on the page; the studio's own warning is said aloud; the save action
// called without a session writes nothing; two tabs, the last write wins, and the tab that lost
// says so; another device learns it has fallen behind when it is looked at again; signing in
// where the account has another version sets the work here aside and asks which to keep; switching
// devices back and forth opens the newer version quietly; the top bar with the indicator's words,
// and signed out, on four phones' widths and from there to a wide window, and its centre still
// between Saving… and Saved.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, disconnect, saveDraft } from "@scena/db";
import type { PageDocument } from "@scena/scene";
import { LATER_KEY } from "../apps/web/address/messages.ts";
import { NOTICES, REFUSED_LEAD, WORDS } from "../apps/web/drafts/messages.ts";
import { sleep, type Browser, type Page } from "./cdp.ts";
import { PHONES, TOP_BAR, drawn, fitsPhone, input, runMark, settled, type TopBar } from "./checks.ts";
import type { Stack } from "./stack.ts";

export interface AutosaveRun {
  chrome: Browser;
  origin: string;
  stack: Stack;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
}

/** What the save indicator in the top bar says, and whether it is a live region that reads out its changes. */
interface Indicator { save: string; saving: string; short: string; tip: string; narrow: boolean; wordsShown: boolean; live: string }
const INDICATOR = `(() => { const e = document.querySelector(".bar [data-save]"); if (!e) return null; const w = e.querySelector(".save-words");
  return { save: e.dataset.save, saving: e.dataset.saving || "", short: w ? (w.firstElementChild || w).textContent : "", tip: (e.querySelector(".sr-only") || {}).textContent || "",
    narrow: e.classList.contains("hide-narrow"), wordsShown: !!w && getComputedStyle(w).display !== "none",
    live: [e.getAttribute("role"), e.getAttribute("aria-live")].filter(Boolean).join(" ") }; })()`;

/**
 * Records each server action the page sends (Next.js calls the global fetch for them), with when
 * it went by the page's clock, for the checks to count, to time and to send again. A save
 * carries the draft's base; the question a tab asks when it is looked at again carries nothing.
 */
const RECORD_ACTIONS = `(() => { if (window.__actions) return; window.__actions = []; const send = window.fetch;
  window.fetch = function (resource, init) { const h = new Headers((init && init.headers) || {});
    if (h.has("next-action")) window.__actions.push({ at: performance.now(), headers: Object.fromEntries(h), body: typeof init.body === "string" ? init.body : null });
    return send.apply(this, arguments); }; })()`;

/** What closes a dialog that should not have opened, the question of which version to keep or the one for work set aside, so that the checks after go on. */
const CLOSE_DIALOG = 'dialog[open] [data-ui="keep-later"], dialog[open] [data-ui="aside-close"]';

/**
 * Puts the address picker off in this person's browser ("Not now"), as a person who did so before
 * would have it, so that it does not open by itself over the studio for checks about other things
 * (tools/address-checks.ts checks it).
 */
export const putPickerOff = (page: Page) => page.call(`(key) => { localStorage.setItem(key, "1"); }`, LATER_KEY);

/** The strip under the top bar, as a person sees it, or null: the sign-in bar's (tools/try-checks.ts), or the unpublished changes' (tools/publish-checks.ts). */
export interface Notice { words: string; action: string; href: string | null; primary: boolean; hide: boolean; height: number; top: number; background: string; line: string; shadow: string; cut: boolean; inside: boolean }
const NOTICE_NOW = `(() => { const n = document.querySelector('[data-ui="notice"]'); if (!n) return null; const s = getComputedStyle(n), b = n.querySelector('[data-ui="bar-sign-in"], [data-ui="bar-revert"]'), w = n.querySelector(".notice-words"), r = n.getBoundingClientRect();
  return { words: w.innerText, action: b ? b.innerText : "", href: b ? b.getAttribute("href") : null, primary: !!b && b.classList.contains("btn-primary"), hide: !!n.querySelector('[data-ui="notice-hide"]'), height: Math.round(r.height), top: Math.round(r.top),
    background: s.backgroundColor, line: s.borderBottomColor + " " + s.borderBottomWidth, shadow: s.boxShadow, cut: w.scrollWidth > w.clientWidth,
    inside: [...n.children].every((c) => { const b = c.getBoundingClientRect(); return b.right <= innerWidth && b.left >= 0; }) }; })()`;

/**
 * Where the page is: the canvas's stage in Edit, the Preview's frame in Preview; and whether the
 * workspace has to scroll to show the Preview's device or window, which it never should.
 */
export interface Place { x: number; y: number; w: number; h: number; over: number; view: string; scrolls: boolean }
const PLACE = `(() => { const preview = !!document.querySelector('.app[data-view="preview"]'), e = document.getElementById(preview ? "preview" : "stage"), r = e.getBoundingClientRect(), t = (v) => Math.round(v * 10) / 10;
  const w = document.querySelector(".workspace-scroll");
  return { x: t(r.x), y: t(r.y), w: t(r.width), h: t(r.height), over: document.documentElement.scrollWidth - innerWidth, view: preview ? "preview" : "edit", scrolls: preview && w.scrollHeight > w.clientHeight + 1 }; })()`;

/** Every dialog that opens, and the most open at one time: counted from the start of each document. */
const COUNT_DIALOGS = `window.__dialogs = { most: 0, seen: [] }; new MutationObserver(() => { const open = [...document.querySelectorAll("dialog[open]")];
  window.__dialogs.most = Math.max(window.__dialogs.most, open.length); for (const d of open) { const n = d.querySelector("[data-ui]")?.dataset.ui || d.className || "dialog"; if (window.__dialogs.seen.at(-1) !== n) window.__dialogs.seen.push(n); } })
  .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });`;

/** What the studio's live region said, from now: each text it took. */
export const HEAR = `(() => { window.__heard = []; new MutationObserver(() => { const t = document.getElementById("announce").textContent; if (t) window.__heard.push(t); })
  .observe(document.getElementById("announce"), { childList: true, characterData: true, subtree: true }); })()`;

/** A person's page as the database has it (accountPeople, pageOf). */
export type Stored = {
  id: string; user: string; revision: number; handle: string | null; status: string; live: string | null; sha: string | null;
  scene: string; title: string | null; wish: string; draft: PageDocument;
};

/**
 * What the checks of a signed-in person share (this file's, tools/address-checks.ts,
 * tools/try-checks.ts, tools/publish-checks.ts and tools/pipeline-checks.ts): the mail catcher, a
 * person in a browser of their own, signing in by the code, the studio as a check drives and reads
 * it (its strip, where the page is, its dialogs, its live region, its toast, the work set aside),
 * and the person's page as the database has it, with a save from another device. `done` closes
 * what they opened.
 */
export function accountPeople({ chrome, origin, stack }: Pick<AutosaveRun, "chrome" | "origin" | "stack">) {
  const db = connect(stack.dbUrl, { max: 2 });
  const sql = db.$client;
  const run = runMark();
  let people = 0;
  const newAddress = (what: string) => `${what}-${run}-${++people}@example.com`;

  // ── the mail catcher ──────────────────────────────────────────────────────────────────
  const mailsTo = async (address: string): Promise<{ ID: string }[]> => {
    const r = await fetch(`${stack.mailUrl}/api/v1/search?${new URLSearchParams({ query: `to:"${address}"` })}`);
    return r.ok ? ((await r.json()).messages ?? []) : [];
  };
  async function codeFor(address: string, seen: number): Promise<string | null> {
    for (let i = 0; i < 100; i++) {
      const found = await mailsTo(address);
      if (found.length > seen) {
        const m = await (await fetch(`${stack.mailUrl}/api/v1/message/${found[0]!.ID}`)).json();
        return /<strong>(\d{6,10})<\/strong>/.exec(m.HTML)?.[1] ?? null;
      }
      await sleep(150);
    }
    return null;
  }
  // the stack sends one address an email every 5 seconds at most (supabase/config.toml), counted
  // from when it sent the last one
  const sentAt = new Map<string, number>();

  // ── the browser ───────────────────────────────────────────────────────────────────────
  interface Person { context: string; page: Page; keys: ReturnType<typeof input> }
  const everyone: Person[] = [];
  async function person(context?: string): Promise<Person> {
    const ctx = context ?? await chrome.newContext();
    const page = await chrome.newPage(ctx);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
    const p = { context: ctx, page, keys: input(page) };
    everyone.push(p);
    return p;
  }
  const studioReady = async (p: Person) => {
    await settled(() => p.page.eval<boolean>(`typeof window.sceneStudio === "object" && !!document.querySelector('[data-ui="more"]')`), (ok) => ok, 15_000);
    await p.page.eval(RECORD_ACTIONS);
  };
  /** A person whose every document counts its dialogs from the start (dialogs). */
  const counted = async (context?: string) => {
    const p = await person(context);
    await p.page.send("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_DIALOGS });
    return p;
  };
  const toStudio = async (p: Person) => { await p.page.goto(`${origin}/studio`); await studioReady(p); };
  // where the studio's parts are, which its own script has a hand in: read once it has drawn what changed last
  const notice = async (p: Person) => { await drawn(p.page); return p.page.eval<Notice | null>(NOTICE_NOW); };
  const place = async (p: Person) => { await drawn(p.page); return p.page.eval<Place>(PLACE); };
  const topBar = async (p: Person) => { await drawn(p.page); return p.page.eval<TopBar>(TOP_BAR); };
  /** The top bar as it is on each of the phones it is held at, which leaves the window at the last. */
  const onPhones = async (p: Person) => {
    const bars: Record<number, TopBar> = {};
    for (const width of PHONES) {
      await p.page.send("Emulation.setDeviceMetricsOverride", { width, height: 812, deviceScaleFactor: 1, mobile: true });
      bars[width] = await settled(() => topBar(p), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    }
    return bars;
  };
  const dialogs = (p: Person) => p.page.eval<{ most: number; seen: string[] }>(`window.__dialogs || { most: -1, seen: [] }`);
  /** What the live region said since HEAR was put in. */
  const heard = (p: Person) => p.page.eval<string[]>(`window.__heard || []`);
  /** The toast while it shows, and whether it is in the warning tone. */
  const toast = (p: Person) => p.page.eval<{ text: string; error: boolean }>(`(() => { const t = document.getElementById("toast"); return { text: t.classList.contains("show") ? t.textContent : "", error: t.classList.contains("error") }; })()`);
  /** The work set aside in this browser: its newsletter link's title, and the reason it was set aside. */
  const aside = (p: Person) => p.page.eval<{ title: string | null; why: string | null }>(`(() => { const a = JSON.parse(localStorage.getItem("scene-studio/v1/set-aside") || "null");
    return { title: a && a.page.links.newsletter ? a.page.links.newsletter.title : null, why: localStorage.getItem("scene-studio/v1/set-aside/why") }; })()`);
  /**
   * Where the keyboard's focus is, once it has settled somewhere but the page's body (or as it is
   * after `ms` when it never does): the data-ui of the control that has it, "body" for none.
   */
  const focused = (p: Person, ms = 3000) => settled(() => p.page.eval<string>(`(() => { const a = document.activeElement; return !a || a === document.body ? "body" : (a.dataset && a.dataset.ui) || a.tagName.toLowerCase(); })()`),
    (f) => f !== "body", ms);
  /** A press and release on the workspace beside the page, which nothing there takes. */
  const pressBeside = async (p: Person) => {
    const at = await p.page.eval<[number, number]>(`(() => { const w = document.getElementById("workspace").getBoundingClientRect(); return [w.left + 12, w.bottom - 140]; })()`);
    await p.page.click(at[0], at[1]);
  };
  const where = (p: Person) => p.page.eval<string>(`location.pathname`);
  const indicator = (p: Person) => p.page.eval<Indicator | null>(INDICATOR);
  /** The indicator once it says `state` (data-saving), or as it is when it never does. */
  const indicatorAt = (p: Person, state: string, ms = 10_000) => settled(() => indicator(p), (i) => i?.saving === state, ms);
  const announced = (p: Person) => p.page.eval<string>(`(document.getElementById("announce") || {}).textContent || ""`);
  const actionsSent = (p: Person) => p.page.eval<{ at: number; headers: Record<string, string>; body: string | null }[]>(`window.__actions || []`);
  const savesSent = async (p: Person) => (await actionsSent(p)).filter((a) => !!a.body?.includes('"base"'));
  const titleIn = (p: Person) => p.page.eval<string | null>(`(() => { const l = sceneStudio.store.getSnapshot().page.links.newsletter; return l ? l.title : null; })()`);
  const savedHere = (p: Person) => p.page.eval<string | null>(`(() => { const s = JSON.parse(localStorage.getItem("scene-studio/v1") || "null"); return s && s.page.links.newsletter ? s.page.links.newsletter.title : null; })()`);
  /**
   * The person's page as the database has it, or null for none: its row (the newsletter link's
   * title, the scene and the handle the draft asks for, read out), the draft whole, and the live
   * revision's file hash.
   */
  const pageOf = async (address: string) => (await sql<Stored[]>`
    select p.id::text as id, p.user_id::text as user, p.draft_revision as revision, p.handle, p.status::text as status, p.published_revision_id::text as live, r.html_sha256 as sha,
      p.draft->'scene'->>'id' as scene, p.draft->'links'->'newsletter'->>'title' as title, p.draft->>'handle' as wish, p.draft
    from pages p join users u on u.id = p.user_id left join page_revisions r on r.id = p.published_revision_id where u.email = ${address}`)[0] ?? null;
  /** The same, of a person who has a page. */
  const stored = async (address: string): Promise<Stored> => { const s = await pageOf(address); if (!s) throw new Error(`${address} has no page`); return s; };
  /** The page's revisions, oldest first: each with when it was published, and its newsletter link's title. */
  const revisionsOf = async (pageId: string) => [...await sql<{ id: string; number: number; at: number; title: string }[]>`select id::text as id, number, (extract(epoch from published_at) * 1000)::float8 as at,
    document->'links'->'newsletter'->>'title' as title from page_revisions where page_id = ${pageId} order by number`];
  /** Saves the person's draft with this newsletter title, as another device would. */
  const saveElsewhere = async (address: string, title: string) => {
    const s = await stored(address);
    s.draft.links.newsletter!.title = title;
    const r = await saveDraft(db, { pageId: s.id, userId: s.user, draft: s.draft, base: s.revision });
    if (!r.ok) throw new Error(r.problems.join("; "));
  };
  /**
   * The publish turns the account has taken (PUBLISH_LIMIT, packages/db), given back: the checks
   * publish, and connect a domain, more often than a person does, and the limit is checked on its own.
   */
  const forgetAttempts = (address: string) => sql`delete from turns where kind = 'publish' and user_id = (select id from users where email = ${address})`;
  /** Waits until the account has the title the tab typed, and the tab says so: its save has gone and been answered. */
  const savedAs = (p: Person, address: string, title: string) =>
    settled(async () => ({ stored: (await pageOf(address))?.title, saying: (await indicator(p))?.saving }), (s) => s.stored === title && s.saying === "saved", 10_000);

  /**
   * Signs in by the code, from the sign-in page, and comes back to the studio: from the studio by
   * its top bar's link (`fromStudio` true) or another link of it (a selector), or by going to the
   * page. Unless `picker`, the person put the address picker off in this browser before ("Not
   * now"), so that it does not open by itself over the studio: these checks are about other things.
   */
  async function signIn(p: Person, address: string, fromStudio: boolean | string = false, picker = false): Promise<void> {
    if (fromStudio) await p.keys.clickOn(typeof fromStudio === "string" ? fromStudio : '[data-ui="sign-in"]'); else await p.page.goto(`${origin}/sign-in?next=%2Fstudio`);
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="email-form"] #email')`), (ok) => ok);
    if (!picker) await putPickerOff(p.page);
    await p.keys.typeInto("#email", address);
    const wait = (sentAt.get(address) ?? 0) + 5400 - Date.now();
    if (wait > 0) await sleep(wait);
    const seen = (await mailsTo(address)).length;
    await p.keys.pressEnter();
    const code = await codeFor(address, seen);
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="code-form"] #code')`), (ok) => ok, 10_000);
    // once the page has the answer, when the email has gone: Supabase Auth counts from its own send
    sentAt.set(address, Date.now());
    await p.page.eval(`document.getElementById("code").focus()`);
    await p.page.send("Input.insertText", { text: code ?? "000000" });
    await p.keys.pressEnter();
    await settled(() => where(p), (path) => path === "/studio", 10_000);
    await studioReady(p);
  }
  async function chooseDesk(p: Person): Promise<void> {
    await p.keys.chooseFromMore("menu-scenes");
    // the card's button, once the dialog has finished opening: where it is has stopped changing
    const use = 'dialog.picker[open] [data-scene="desk"] [data-ui="scene-use"]';
    await p.keys.stillCenter(use, 10_000);
    await p.keys.clickOn(use);
    // Every canvas this is used on holds nothing, so the studio asks nothing first. Waited for
    // until it is saved in this browser, 350 ms after the change: a person who leaves sooner, as
    // a check that goes straight on to the sign-in page does, comes back to the work from before.
    await settled(() => p.page.eval<string | null>(`JSON.parse(localStorage.getItem("scene-studio/v1") || "null")?.scene.license ?? null`), (l) => l === "builtin");
  }
  /** Types the newsletter link's title, as a person would, and says when the last key went in (the page's clock). */
  async function typeTitle(p: Person, title: string): Promise<number> {
    await p.keys.clickOn('[data-link-row="newsletter"] .layer-main');
    await p.keys.clickOn('#inspector [name="link-title"]');
    await p.keys.keyWith("a", "KeyA", 2, 65);
    await p.page.send("Input.insertText", { text: title });
    return p.page.eval<number>(`performance.now()`);
  }

  // The home page's link opens the studio without loading a new document, and the browser's
  // Back and Forward then bring the studio's route back as the server sent it the first time.
  const viaHome = async (p: Person) => {
    await p.page.goto(origin);
    await p.page.eval(`window.__sameDocument = true`);
    await p.keys.clickOn('a[href="/studio"]');
    await settled(() => where(p), (path) => path === "/studio", 10_000);
    await studioReady(p);
  };
  const backAndForward = async (p: Person) => {
    await p.page.eval(`history.back()`);
    await settled(() => where(p), (path) => path === "/", 10_000);
    await p.page.eval(`history.forward()`);
    await settled(() => where(p), (path) => path === "/studio", 10_000);
    await studioReady(p);
  };
  const sameDocument = (p: Person) => p.page.eval<boolean>(`window.__sameDocument === true`);
  /** What the pages of these people logged as errors, but for what Chrome says of requests a check makes fail on purpose. */
  const errors = () => everyone.flatMap((p) => p.page.logs.filter((l) => /^(error|exception|console\.error)/i.test(l) && !/fonts\.g/.test(l) && !/\/_next\/(webpack-)?hmr/.test(l)
    && !/ERR_INTERNET_DISCONNECTED/.test(l)));
  const done = async () => {
    for (const p of everyone) await chrome.closeContext(p.context).catch(() => {});
    await disconnect(db);
  };

  /** The code of the next email to `address`, for signing in by the keyboard alone (tools/a11y-web-checks.ts), the stack's limit on emails kept as signIn keeps it. */
  const nextCode = async (address: string) => {
    const wait = (sentAt.get(address) ?? 0) + 5400 - Date.now();
    if (wait > 0) await sleep(wait);
    const seen = (await mailsTo(address)).length;
    return { code: () => codeFor(address, seen).finally(() => sentAt.set(address, Date.now())) };
  };
  return { db, sql, newAddress, person, counted, studioReady, toStudio, where, indicator, indicatorAt, announced, actionsSent, savesSent, titleIn, savedHere, pageOf, stored, revisionsOf, saveElsewhere, forgetAttempts, savedAs,
    signIn, chooseDesk, typeTitle, viaHome, backAndForward, sameDocument, notice, place, topBar, onPhones, dialogs, heard, toast, aside, focused, pressBeside, nextCode, errors, done };
}

export async function autosaveChecks({ chrome, origin, stack, check, out }: AutosaveRun): Promise<void> {
  const { sql, newAddress, person, studioReady, where, indicator, indicatorAt, announced, actionsSent, savesSent, titleIn, savedHere, pageOf, signIn, chooseDesk, typeTitle, viaHome, backAndForward, sameDocument, topBar, errors, done } = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof person>>;

  try {
    // ── a visitor who is not signed in: the studio as before ──────────────────────────────
    const visitor = await person();
    await visitor.page.goto(`${origin}/studio`);
    await studioReady(visitor);
    await chooseDesk(visitor);
    await typeTitle(visitor, "A visitor's letters");
    await settled(() => savedHere(visitor), (t) => t === "A visitor's letters");
    // Not a wait for something to happen: past the two seconds a signed-in person's save waits,
    // to see that nothing is sent then either.
    await sleep(2500);
    // The browser's activation steps go (tools/try-checks.ts): an id and a step each, nothing of the work.
    const step = /^\[\{"visitor":"[0-9a-f-]{36}","step":"(?:opened|changed)"\}\]$/;
    const visitorSees = { indicator: await indicator(visitor), actions: (await actionsSent(visitor)).filter((a) => !step.test(a.body ?? "")).length, cookies: (await chrome.cookies(visitor.context)).length };
    check("a visitor who is not signed in has the studio as before: saved in this browser alone, the quiet check hidden on a phone, and nothing of the work sent",
      !!visitorSees.indicator && visitorSees.indicator.save === "saved" && visitorSees.indicator.saving === "" && visitorSees.indicator.tip === "Saved in this browser" && visitorSees.indicator.narrow
      && visitorSees.actions === 0 && visitorSees.cookies === 0, visitorSees);

    // ── a signed-in person on their own drawings, then a ready-made scene ─────────────────
    const pat = await person(), patAddress = newAddress("pat");
    await signIn(pat, patAddress);
    const onOwn = { indicator: await indicatorAt(pat, "own-scene"), actions: (await savesSent(pat)).length, page: await pageOf(patAddress) };
    check("a signed-in person on a canvas of their own drawings is saved in this browser only, the indicator says why, and nothing is sent",
      onOwn.indicator?.saving === "own-scene" && onOwn.indicator.tip === WORDS["own-scene"].tip && onOwn.actions === 0 && onOwn.page === null, onOwn);

    await chooseDesk(pat);
    const choosing = await indicator(pat);
    const made = await settled(() => pageOf(patAddress), (row) => !!row, 10_000);
    const madeSaid = await indicatorAt(pat, "saved");
    check("choosing a ready-made scene says Saving… at once, makes the page with no address on the first save, and then says Saved",
      choosing?.saving === "saving" && choosing.short === "Saving…" && !!made && made.handle === null && made.revision === 1 && made.scene === "desk" && made.wish === "your-name"
      && madeSaid?.saving === "saved" && madeSaid.short === "Saved" && madeSaid.tip === WORDS.saved.tip, { choosing, made, madeSaid });

    // ── an edit reaches the account two seconds after the last keystroke ──────────────────
    const heardBefore = await announced(pat);
    const lastKey = await typeTitle(pat, "Letters from Pat");
    const rightAfter = { indicator: await indicator(pat), row: await pageOf(patAddress) };
    const arrived = await settled(() => pageOf(patAddress), (row) => row?.title === "Letters from Pat", 10_000);
    const sentAfter = (await savesSent(pat)).filter((a) => a.at > lastKey).map((a) => Math.round(a.at - lastKey));
    const thenSaid = await indicatorAt(pat, "saved");
    check("an edit by a signed-in person reaches the account two seconds after the last keystroke: Saving… until then, Saved after",
      rightAfter.indicator?.saving === "saving" && rightAfter.row?.title !== "Letters from Pat" && arrived?.title === "Letters from Pat" && arrived.revision === 2
      && sentAfter.length === 1 && sentAfter[0]! >= 1900 && sentAfter[0]! < 3500 && thenSaid?.saving === "saved",
      { saying: rightAfter.indicator?.saving, before: rightAfter.row?.title, after: arrived?.title, revision: arrived?.revision, sentAfterMs: sentAfter, then: thenSaid?.saving });
    check("Saving… and Saved are not read out: the indicator is not a live region, and the studio's own live region said nothing",
      rightAfter.indicator?.live === "" && thenSaid?.live === "" && (await announced(pat)) === heardBefore, { live: thenSaid?.live, said: await announced(pat) });

    await pat.page.goto(`${origin}/studio`);
    await studioReady(pat);
    const reloaded = { title: await titleIn(pat), indicator: await indicatorAt(pat, "saved"), row: await pageOf(patAddress) };
    check("a reload brings the edit back, the indicator says Saved, and nothing is sent again",
      reloaded.title === "Letters from Pat" && reloaded.indicator?.saving === "saved" && reloaded.row?.revision === 2 && (await savesSent(pat)).length === 0, { title: reloaded.title, saying: reloaded.indicator?.saving, revision: reloaded.row?.revision });

    // ── another device opens the account's page ───────────────────────────────────────────
    const patPhone = await person();
    await signIn(patPhone, patAddress);
    const onPhone = { title: await settled(() => titleIn(patPhone), (t) => t === "Letters from Pat"), scene: await patPhone.page.eval<string>(`sceneStudio.store.getSnapshot().scene.id`),
      indicator: await indicatorAt(patPhone, "saved"), dialog: await patPhone.page.eval<boolean>(`!!document.querySelector("dialog[open]")`) };
    check("another device, signed in to the same account, opens the account's page on its ready-made scene, and asks nothing",
      onPhone.title === "Letters from Pat" && onPhone.scene === "desk" && onPhone.indicator?.saving === "saved" && !onPhone.dialog, { ...onPhone, indicator: onPhone.indicator?.saving });

    // ── a reload inside the two seconds ───────────────────────────────────────────────────
    await typeTitle(pat, "Within the two seconds");
    await settled(() => savedHere(pat), (t) => t === "Within the two seconds", 3000);
    const beforeReload = await pageOf(patAddress);
    await pat.page.goto(`${origin}/studio`);
    await studioReady(pat);
    const afterReload = { title: await titleIn(pat), row: await settled(() => pageOf(patAddress), (row) => row?.title === "Within the two seconds", 10_000), indicator: await indicatorAt(pat, "saved") };
    check("a reload inside the two seconds loses nothing: the edit opens again and reaches the account",
      beforeReload?.title === "Letters from Pat" && afterReload.title === "Within the two seconds" && afterReload.row?.title === "Within the two seconds" && afterReload.row.revision === 3 && afterReload.indicator?.saving === "saved",
      { before: beforeReload?.title, title: afterReload.title, account: afterReload.row?.title, revision: afterReload.row?.revision });

    // ── offline ───────────────────────────────────────────────────────────────────────────
    await pat.page.send("Network.enable");
    await pat.page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const triesBefore = (await savesSent(pat)).length;
    await typeTitle(pat, "Written offline");
    const offline = await indicatorAt(pat, "offline", 8000);
    const offlineSaid = await settled(() => announced(pat), (t) => t === NOTICES.offline, 3000);
    // tried again two seconds after the first try, and that one fails too; the next would be
    // four seconds after it
    const tries = await settled(async () => (await savesSent(pat)).length - triesBefore, (n) => n >= 2, 5000);
    const offlineRow = await pageOf(patAddress);
    writeFileSync(join(out, "web-autosave-offline.png"), await pat.page.screenshot());
    await pat.page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    // back online: the save goes at once, as the browser says it is online again, well before
    // the next try was due, and without another keystroke
    const backOnline = await settled(() => pageOf(patAddress), (row) => row?.title === "Written offline", 1500);
    const afterOffline = await indicatorAt(pat, "saved");
    check("with no connection the indicator says Offline, retrying, said aloud once, and tries again; back online, the edit reaches the account at once, without another keystroke",
      offline?.saving === "offline" && offline.short === "Offline, retrying" && offline.tip === WORDS.offline.tip && offlineSaid === NOTICES.offline && tries === 2 && offlineRow?.title === "Within the two seconds"
      && backOnline?.title === "Written offline" && afterOffline?.saving === "saved", { offline: offline?.short, said: offlineSaid === NOTICES.offline, tries, whileOffline: offlineRow?.title, online: backOnline?.title, then: afterOffline?.saving });

    // ── a draft the server refuses ────────────────────────────────────────────────────────
    // A title with a character Postgres cannot keep: the studio's own checks let it through, as
    // they always have, and the server's refuse it. The text reaches the page as a value.
    const revisionBefore = (await pageOf(patAddress))!.revision;
    await pat.page.call(`(title) => sceneStudio.store.change(({ page }) => { page.links.newsletter.title = title; })`, "Letters\u0000");
    const refused = await indicatorAt(pat, "refused", 8000);
    const refusedSaid = await settled(() => announced(pat), (t) => t.startsWith("Not saved to your account."));
    const problem = 'links["newsletter"].title: contains a character that cannot be saved (a null character, or half of an emoji); remove it';
    check("a draft the server refuses: the validators' message reaches the page, in the indicator and said aloud, and nothing is written",
      refused?.short === "Not saved" && refused.tip === `${REFUSED_LEAD} ${problem}` && refusedSaid === `Not saved to your account. ${problem}` && (await pageOf(patAddress))?.revision === revisionBefore,
      { short: refused?.short, tip: refused?.tip, said: refusedSaid });
    await typeTitle(pat, "Letters, fixed");
    await settled(() => pageOf(patAddress), (row) => row?.title === "Letters, fixed", 10_000);

    // The studio's own warning (work that would not open again), shown before the account's
    // words, is said through the studio's live region: the indicator is not one. A handle the
    // page format refuses, put in by the store, as no field would.
    await pat.page.call(`(handle) => sceneStudio.store.change(({ page }) => { page.handle = handle; })`, "Not A Handle!");
    const ownWarning = { indicator: await settled(() => indicator(pat), (i) => i?.save === "not-valid"), said: await settled(() => announced(pat), (t) => t.startsWith("Not saved: something here would not open again")) };
    await pat.page.eval(`sceneStudio.store.undo()`);
    await indicatorAt(pat, "saved");
    check("the studio's own warning comes before the account's words, and is said aloud",
      ownWarning.indicator?.save === "not-valid" && ownWarning.indicator.saving === "" && ownWarning.indicator.live === "" && ownWarning.said.startsWith("Not saved: something here would not open again"),
      { save: ownWarning.indicator?.save, live: ownWarning.indicator?.live, said: ownWarning.said });

    // ── the save action, called without a session ─────────────────────────────────────────
    const replay = (await savesSent(pat)).at(-1);
    const untouched = await pageOf(patAddress);
    let noSession = { status: 0, signedOut: false, saved: true };
    if (replay) {
      // the same request, from somewhere with no session: no cookie, any draft
      const forged = replay.body!.replace("Letters, fixed", "Written by someone else");
      const headers = Object.fromEntries(Object.entries(replay.headers).filter(([name]) => name.toLowerCase() !== "cookie"));
      const r = await fetch(`${origin}/studio`, { method: "POST", headers: { ...headers, origin }, body: forged });
      const text = await r.text();
      noSession = { status: r.status, signedOut: text.includes('"signed-out"'), saved: text.includes('"ok":true') };
    }
    const afterForged = await pageOf(patAddress);
    check("the save action called without a session writes nothing, and answers only that no one is signed in",
      !!replay && noSession.status === 200 && noSession.signedOut && !noSession.saved && afterForged?.revision === untouched?.revision && afterForged?.title === "Letters, fixed",
      { found: !!replay, ...noSession, revision: [untouched?.revision, afterForged?.revision], title: afterForged?.title });

    // ── two tabs: the last write wins, and the tab that lost says so ──────────────────────
    const tabB = await person(pat.context);
    await tabB.page.goto(`${origin}/studio`);
    await studioReady(tabB);
    await indicatorAt(tabB, "saved");
    await typeTitle(pat, "From tab A");
    await settled(() => pageOf(patAddress), (row) => row?.title === "From tab A", 10_000);
    const bTold = { indicator: await indicatorAt(tabB, "behind", 5000), said: await settled(() => announced(tabB), (t) => t === NOTICES.behind, 3000) };
    await typeTitle(tabB, "From tab B");
    const lastWrite = await settled(() => pageOf(patAddress), (row) => row?.title === "From tab B", 10_000);
    const aTold = { indicator: await indicatorAt(pat, "behind", 5000), said: await settled(() => announced(pat), (t) => t === NOTICES.behind, 3000) };
    const bAfter = { indicator: await indicatorAt(tabB, "saved"), said: await settled(() => announced(tabB), (t) => t === NOTICES.replaced, 3000) };
    writeFileSync(join(out, "web-autosave-two-tabs.png"), await pat.page.screenshot());
    check("two tabs: the last write wins, and the tab whose version it replaced says so at once, in the indicator and aloud",
      lastWrite?.title === "From tab B" && aTold.indicator?.saving === "behind" && aTold.indicator.short === "Changed elsewhere" && aTold.said === NOTICES.behind
      && bAfter.indicator?.saving === "saved" && bAfter.said === NOTICES.replaced,
      { stored: lastWrite?.title, tabA: [aTold.indicator?.saving, aTold.said === NOTICES.behind], tabB: [bAfter.indicator?.saving, bAfter.said === NOTICES.replaced] });
    check("a tab is told as soon as another tab of the same browser saves, before it writes anything itself",
      bTold.indicator?.saving === "behind" && bTold.said === NOTICES.behind, { tabB: bTold.indicator?.saving });
    await pat.page.goto(`${origin}/studio`);
    await studioReady(pat);
    const loserReloaded = { title: await titleIn(pat), indicator: await indicatorAt(pat, "saved") };
    check("the tab that lost, reloaded, has the saved version", loserReloaded.title === "From tab B" && loserReloaded.indicator?.saving === "saved", { title: loserReloaded.title, saying: loserReloaded.indicator?.saving });

    // ── another device, looked at again ───────────────────────────────────────────────────
    // The phone has had the page open since before the tabs wrote. Looking at it again (a
    // visibility change, as when its tab comes to the front) asks the server once.
    const phoneTold = await settled(async () => {
      await patPhone.page.eval(`document.dispatchEvent(new Event("visibilitychange"))`);
      return { indicator: await indicator(patPhone), said: await announced(patPhone) };
    }, (t) => t.indicator?.saving === "behind" && t.said === NOTICES.behind, 20_000); // the live region has its words a moment after the indicator
    check("another device learns it has fallen behind when it is looked at again, and says so",
      phoneTold.indicator?.saving === "behind" && phoneTold.said === NOTICES.behind, { saying: phoneTold.indicator?.saving });

    // ── signing in where the account has another version ──────────────────────────────────
    const shared = await person();
    await shared.page.goto(`${origin}/studio`);
    await studioReady(shared);
    await chooseDesk(shared);
    await typeTitle(shared, "Typed before signing in");
    await settled(() => savedHere(shared), (t) => t === "Typed before signing in");
    const revisionAtSignIn = (await pageOf(patAddress))!.revision;
    await signIn(shared, patAddress, true);
    const setAside = await settled(async () => ({
      title: await titleIn(shared),
      // asked which version to keep (docs/adr/0010-try-before-sign-up.md, tools/try-checks.ts)
      asked: await shared.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="keep-dialog"]')`),
      kept: await shared.page.eval<string | null>(`(() => { const a = JSON.parse(localStorage.getItem("scene-studio/v1/set-aside") || "null"); return a && a.page.links.newsletter.title; })()`),
      why: await shared.page.eval<string | null>(`localStorage.getItem("scene-studio/v1/set-aside/why")`),
      saying: (await indicator(shared))?.saving,
    }), (s) => s.title === "From tab B" && s.asked, 10_000);
    await sleep(2500); // not a wait for something to happen: past the two seconds, to see that nothing was sent over the account's page
    const afterSetAside = await pageOf(patAddress);
    writeFileSync(join(out, "web-autosave-set-aside.png"), await shared.page.screenshot());
    check("signing in where the account has another version: the account's opens, the work here is set aside with its reason and the person asked which to keep, and nothing is sent over it",
      setAside.title === "From tab B" && setAside.asked && setAside.why === NOTICES["set-aside"] && setAside.kept === "Typed before signing in" && setAside.saying === "saved"
      && afterSetAside?.revision === revisionAtSignIn && afterSetAside.title === "From tab B", { ...setAside, revision: [revisionAtSignIn, afterSetAside?.revision] });
    await shared.keys.clickOn('dialog[open] [data-ui="keep-later"]');

    // ── switching devices: laptop, phone, laptop ──────────────────────────────────────────
    // One person, two browsers. Work the account took, with nothing typed since, gives way to the
    // account's newer version quietly: nothing of the person's is only in the browser that reloads.
    const lee = await person(), leeAddress = newAddress("lee");
    await signIn(lee, leeAddress);
    await chooseDesk(lee);
    await typeTitle(lee, "From the laptop");
    await settled(() => pageOf(leeAddress), (row) => row?.title === "From the laptop", 10_000);
    await indicatorAt(lee, "saved");
    const leePhone = await person();
    await signIn(leePhone, leeAddress);
    await settled(() => titleIn(leePhone), (t) => t === "From the laptop");
    /** Saves `title` from `p`, and waits until the account has it. */
    const saveFrom = async (p: Person, title: string) => {
      await typeTitle(p, title);
      await settled(() => pageOf(leeAddress), (row) => row?.title === title, 10_000);
      await indicatorAt(p, "saved");
    };
    /** Reloads `p`, and what it shows, says and keeps aside, past the two seconds. */
    const reopen = async (p: Person, expected: string) => {
      const revision = (await pageOf(leeAddress))!.revision;
      await p.page.goto(`${origin}/studio`);
      await studioReady(p);
      const seen = await settled(async () => ({ title: await titleIn(p), saying: (await indicator(p))?.saving }), (s) => s.title === expected && s.saying === "saved", 10_000);
      await sleep(2500); // not a wait for something to happen: past the two seconds, to see that nothing was sent
      const found = {
        ...seen,
        dialog: await p.page.eval<boolean>(`!!document.querySelector("dialog[open]")`),
        aside: await p.page.eval<string | null>(`localStorage.getItem("scene-studio/v1/set-aside")`),
        said: await announced(p),
        saves: (await savesSent(p)).length,
        revision: [revision, (await pageOf(leeAddress))!.revision],
      };
      // a dialog that should not have opened is closed, so that the checks after this go on
      if (found.dialog) await p.keys.clickOn(CLOSE_DIALOG);
      return found;
    };
    const quiet = (r: Awaited<ReturnType<typeof reopen>>, title: string) =>
      r.title === title && r.saying === "saved" && !r.dialog && r.aside === null && r.said === "" && r.saves === 0 && r.revision[0] === r.revision[1];
    await saveFrom(leePhone, "From the phone");
    const laptopOnce = await reopen(lee, "From the phone");
    check("switching devices: the laptop, reloaded after the phone saved, opens the phone's version quietly: no dialog, nothing set aside or said, nothing sent, Saved",
      quiet(laptopOnce, "From the phone"), laptopOnce);
    await saveFrom(lee, "Laptop again");
    const phoneBack = await reopen(leePhone, "Laptop again");
    await saveFrom(leePhone, "Phone again");
    const laptopTwice = await reopen(lee, "Phone again");
    writeFileSync(join(out, "web-autosave-devices.png"), await lee.page.screenshot());
    check("and the other way round, and a second time on the same device: each opens the other's version as quietly, and goes on saving",
      quiet(phoneBack, "Laptop again") && quiet(laptopTwice, "Phone again"), { phone: phoneBack, laptop: laptopTwice });

    // ── Back, then Forward ────────────────────────────────────────────────────────────────
    // Back and Forward bring the studio's route back with the account's page as it was when the
    // server first sent it (viaHome). The work saved since must stay.
    await viaHome(lee);
    await settled(() => titleIn(lee), (t) => t === "Phone again");
    await saveFrom(lee, "Typed before going back");
    const sentBefore = (await savesSent(lee)).length, revisionAtBack = (await pageOf(leeAddress))!.revision;
    await backAndForward(lee);
    const cameBack = await settled(async () => ({ title: await titleIn(lee), saying: (await indicator(lee))?.saving }), (s) => s.saying === "saved", 10_000);
    await sleep(2500); // not a wait for something to happen: past the two seconds, to see that nothing was sent
    const afterBack = {
      ...cameBack,
      sameDocument: await sameDocument(lee),
      dialog: await lee.page.eval<boolean>(`!!document.querySelector("dialog[open]")`),
      aside: await lee.page.eval<string | null>(`localStorage.getItem("scene-studio/v1/set-aside")`),
      said: await announced(lee),
      saves: (await savesSent(lee)).length - sentBefore,
      revision: [revisionAtBack, (await pageOf(leeAddress))!.revision],
    };
    check("Back and then Forward to the studio keeps the work saved since: the page the route was first sent with does not open over it, and nothing is set aside, sent or said",
      afterBack.sameDocument && afterBack.title === "Typed before going back" && afterBack.saying === "saved" && !afterBack.dialog && afterBack.aside === null && afterBack.said === ""
      && afterBack.saves === 0 && afterBack.revision[0] === afterBack.revision[1], afterBack);

    // The question of which version to keep is asked once, as the work is set aside: not again
    // when the studio comes back from another page of the app, though the copy is still kept. The
    // work here is changed where the record cannot say so, so the account's page opens over it.
    await leePhone.page.goto(origin);
    await leePhone.page.eval(`(() => { const s = JSON.parse(localStorage.getItem("scene-studio/v1")); s.page.links.newsletter.title = "Typed where the record cannot say"; localStorage.setItem("scene-studio/v1", JSON.stringify(s)); window.__sameDocument = true; })()`);
    await leePhone.keys.clickOn('a[href="/studio"]');
    await settled(() => where(leePhone), (path) => path === "/studio", 10_000);
    await studioReady(leePhone);
    const toldOnce = await settled(() => leePhone.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="keep-dialog"]')`), (ok) => ok, 10_000);
    if (toldOnce) await leePhone.keys.clickOn('dialog[open] [data-ui="keep-later"]');
    await backAndForward(leePhone);
    await settled(() => indicator(leePhone), (i) => i?.saving === "saved", 10_000);
    await sleep(500); // not a wait for something to happen: time for a dialog that should not open
    const cameBackTo = {
      toldOnce,
      sameDocument: await sameDocument(leePhone),
      dialog: await leePhone.page.eval<boolean>(`!!document.querySelector("dialog[open]")`),
      kept: await leePhone.page.eval<boolean>(`!!localStorage.getItem("scene-studio/v1/set-aside")`),
      title: await titleIn(leePhone),
    };
    check("the question of which version to keep is asked once: not again when the studio comes back from another page of the app, with the copy still kept",
      cameBackTo.toldOnce && cameBackTo.sameDocument && !cameBackTo.dialog && cameBackTo.kept && cameBackTo.title === "Typed before going back", cameBackTo);
    if (cameBackTo.dialog) await leePhone.keys.clickOn(CLOSE_DIALOG);

    // ── the top bar with the indicator's words ────────────────────────────────────────────
    // On phones and between 900 px and a wide window, editing and previewing: signed in, with the
    // indicator in its longest words, a warning, on a ready-made scene, Publish beside it ("Changed
    // elsewhere", the phone above), and on a canvas of one's own ("Saved in this browser"); and
    // signed out, where the indicator is a check a phone has no room for.
    const SHOWN = `(() => { const i = document.querySelector(".bar [data-save]"), box = i.getBoundingClientRect(), words = i.querySelector(".save-words"), wide = (s) => { const e = document.querySelector(s); return !!e && e.getBoundingClientRect().width > 1; };
      return { shown: box.width > 1 && box.right <= innerWidth, words: !!words && getComputedStyle(words).display !== "none", person: wide('.bar [data-ui="account-link"]'), mark: wide(".bar .brand-mark") }; })()`;
    type Bar = TopBar & { shown: boolean; words: boolean; person: boolean; mark: boolean };
    const bars: ({ who: string; view: string; width: number } & Bar)[] = [];
    const measure = async (p: Person, who: string) => {
      for (const view of ["edit", "preview"]) {
        await p.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await p.keys.clickOn(`[data-ui="view-${view}"]`);
        for (const width of [...PHONES, 900, 1024, 1180, 1200, 1280, 1366, 1440]) {
          await p.page.send("Emulation.setDeviceMetricsOverride", { width, height: width < 900 ? 812 : 900, deviceScaleFactor: 1, mobile: width < 900 });
          // laid out again at the new width: asked until two readings agree
          bars.push({ who, view, width, ...(await settled(async () => ({ ...(await topBar(p)), ...(await p.page.eval<Omit<Bar, keyof TopBar>>(SHOWN)) }), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000)) });
        }
      }
      await p.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await p.keys.clickOn('[data-ui="view-edit"]');
    };
    await measure(patPhone, "changed elsewhere");
    await shared.keys.chooseFromMore("menu-reset");
    await shared.keys.clickOn('[data-ui="reset-blank"]');
    await indicatorAt(shared, "own-scene");
    await measure(shared, "saved in this browser");
    await measure(visitor, "signed out");
    const phones = bars.filter((b) => b.width < 900), others = bars.filter((b) => b.width >= 900), nobody = (b: (typeof bars)[number]) => b.who === "signed out";
    const said = (some: typeof bars) => some.map((b) => `${b.who} ${b.view} ${b.width}: ${b.start}/${b.end}${b.over > 0 ? ` over ${b.over}` : ""}${b.covered.length ? ` covered: ${b.covered.join(" ")}` : ""}${b.shown ? "" : " hidden"}${b.words ? " words" : ""}${b.person ? " person" : ""}${b.mark ? "" : " no mark"}`).join(", ");
    check("the top bar with the save indicator, signed in and signed out, from 900 to 1440 px, editing and previewing: its groups keep apart, nothing runs off, and the indicator's words show where there is room",
      others.length === 42 && others.every((b) => b.apart && b.over <= 0 && b.shown && b.mark && b.words === (b.width >= 1180 && !nobody(b)) && b.person === !nobody(b)), said(others));
    check("the top bar on phones of 375, 360, 344 and 320 px, signed in (Publish in it, the indicator a warning; and on drawings of one's own) and signed out, editing and previewing: its groups 8 px apart or more, nothing off the side, every control its own under a press on its middle; the person icon in it at 375 px and at none narrower, the product mark down to 344 px",
      phones.length === 24 && phones.every((b) => fitsPhone(b) && b.shown === !nobody(b) && !b.words && b.person === (b.width === 375 && !nobody(b)) && b.mark === (b.width >= 344)), said(phones));

    // "Saving…" and "Saved" take turns at every save: the centre group, Edit and Preview, must
    // not move between them. At the narrowest width with words, and at 1440 px with the address
    // shown, where the right-hand side is at its least and pushes the centre.
    // The words take turns by sitting in one place, the other's unseen: the indicator stays one
    // line high, and only its own words show.
    const CENTRE = `(() => { const c = document.querySelector(".bar-center").getBoundingClientRect(), who = document.querySelector('[data-ui="account-link"] span'), i = document.querySelector(".bar [data-save]");
      const shown = [...i.querySelectorAll(".save-words > *")].filter((w) => getComputedStyle(w).visibility !== "hidden").map((w) => w.textContent), words = i.querySelector(".save-words");
      return { left: Math.round(c.left * 10) / 10, address: !!who && getComputedStyle(who).display !== "none", high: Math.round(i.getBoundingClientRect().height), shown: shown.join("|"),
        state: i.dataset.saving || "", display: words ? getComputedStyle(words).display : "none" }; })()`;
    type Centre = { left: number; address: boolean; high: number; shown: string; state: string; display: string };
    const still: { width: number; saving: Centre; saved: Centre }[] = [];
    for (const width of [1180, 1440]) {
      await lee.page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await typeTitle(lee, `Still at ${width}`);
      await indicatorAt(lee, "saving", 1000);
      const saving = await lee.page.eval<Centre>(CENTRE);
      await indicatorAt(lee, "saved");
      still.push({ width, saving, saved: await lee.page.eval<Centre>(CENTRE) });
    }
    check("the centre of the top bar stays where it is between Saving… and Saved, at 1180 px and at 1440 px with the address shown",
      still.length === 2 && still.every((s) => s.saving.left === s.saved.left && s.saving.high <= 28 && s.saved.high <= 28 && s.saving.shown === "Saving…" && s.saved.shown === "Saved") && still[1]!.saved.address,
      still.map((s) => ({ width: s.width, saving: s.saving.left, saved: s.saved.left, high: [s.saving.high, s.saved.high], shown: [s.saving.shown, s.saved.shown], states: [s.saving.state, s.saved.state],
        display: [s.saving.display, s.saved.display], address: s.saved.address })));

    const logged = errors();
    check("no page of these checks logged an error, or anything the policy had to refuse", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await done();
  }
}
