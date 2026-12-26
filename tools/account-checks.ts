// The checks of tools/verify-web.ts for the account page, its export and its deletion (item 12b,
// sheets U, W and X; docs/adr/0017-legal-and-privacy.md), against the local stack, the stand-ins for
// R2, KV and Resend (tools/outside.ts) and the edge Worker in workerd, whose KV and R2 the stand-ins
// write into. Checks wait for state, never for time: the address is watched for as long as
// the isolate keeps a pointer, as the pipeline's checks watch it.
//
// What is checked, in order: a person with a page published at an address, which then moved,
// leaving the old one held, and a file under the page no row names; the studio's top bar (the
// address a link to the account page, "Your account" and the address to a screen reader, the person icon in its
// place where the bar is narrow, and neither on the narrowest phones), followed, and the bar still as
// Inter arrives; the account page at 1440 and 375 px, light and dark, its words to the letter of sheet U and its look
// (/admin's sections, the theme's buttons), nothing off the side; Copy beside the address (sheet AH,
// item 24), pressed, and pressed with the clipboard refused; "Download my data", the file saved
// by its name and holding what the database keeps of the account; "Delete my account…", the section
// asking once more, "Keep my account" closing it; a wrong address, said under the field as sign-in
// says its own, what was typed kept, nothing touched; the right one: the page after it, signed out,
// the address answering "No page here" at the edge once it reads its pointers again, no file and no pointer left at
// the stand-ins, no row in the database, no sign-in at the stack, email 4 at the stand-in, nothing of
// the studio's work kept in this browser and the browser's own random number kept; other tabs'
// presses after it (a save, the export, the deletion again), each answered as a session that is
// gone; the same address signing in again, a new account; the page after a deletion sent the id of
// a page that is still there, removing nothing; and, without JavaScript, the export and the deletion
// of another account, whose page has no address. And no error logged.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountExport, changeHandle } from "@scena/db";
import { handleKey, pageFiles, pageKey } from "../apps/edge/src/contract.ts";
import { publicUrl } from "@scena/scene";
import { ASIDE_KEY, ASIDE_WHY_KEY, SAVED_KEY } from "@scena/studio/saved";
import { ACCOUNT, DELETE, DELETED, deletedEmail } from "../apps/web/account/messages.ts";
import { exportOf } from "../apps/web/account/export.ts";
import { PLAN } from "../apps/web/billing/messages.ts";
import { CHANGED_KEY, VISITOR_KEY } from "../apps/web/activation/visitor.ts";
import { RECORD_KEY, WORDS } from "../apps/web/drafts/messages.ts";
import { teller } from "../apps/web/publishing/edge.ts";
import { LIVE } from "../apps/web/publishing/messages.ts";
import type { Page } from "./cdp.ts";
import { FIELD } from "./address-checks.ts";
import { accountPeople } from "./autosave-checks.ts";
import { CLIPBOARD_HERE, settled } from "./checks.ts";
import { barStaysChecks } from "./theme-face-checks.ts";
import { LEGAL_LINKS_NOW, footerAsDrawn, type LegalLinks } from "./legal-checks.ts";
import { publishingPeople, type PipelineRun } from "./pipeline-checks.ts";

/**
 * The account page as a person sees it (sheet U): the card's lines as they read them; its width; the
 * title's type; the sections, each under a hairline, their headings' type; the page's address (its
 * link, underlined, with its icon) and when it was published, in the third text colour at the small
 * size; the sections' text in the second; the buttons' heights and whether each is the card's width;
 * Sign out's height and size; "Delete my account…" in the danger colour; the way back and the footer;
 * and whether anything runs off the screen.
 */
interface AccountSeen {
  lines: string[]; card: number; title: string; sections: { line: boolean; head: string }[];
  address: { href: string | null; target: string | null; rel: string | null; underline: boolean; icon: boolean; weight: string } | null; state: { size: string; muted: boolean } | null;
  copy: Beside | null;
  text: boolean; buttons: { words: string; height: number; full: boolean }[]; signOut: { height: number; size: string; fine: boolean }; danger: boolean; back: [string, string] | null; inside: boolean;
}

/**
 * A small Copy beside an address (sheet AH; CopyBeside, app/_ui/CopyButton.tsx), as it is drawn: its
 * height, its type's size, its icon's width, where it is (on the address's line after it,
 * "beside", or, where the two do not fit on one line, under it at its start, "under"), and what a
 * screen reader is told it is described by: the text of the element its aria-describedby names.
 */
export interface Beside { height: number; size: string; icon: number; place: "beside" | "under" | "elsewhere"; described: string | null }
/** The same, for the Copy named `ui`, read in the page as a function of it. */
export const BESIDE = `(ui) => { const c = document.querySelector('[data-ui="' + ui + '"]'); if (!c) return null; const r = c.getBoundingClientRect(), a = c.parentElement.firstElementChild.getBoundingClientRect();
  const place = r.left >= a.right && Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2) < 2 ? "beside" : r.top >= a.bottom && Math.abs(r.left - a.left) < 1 ? "under" : "elsewhere";
  const by = c.getAttribute("aria-describedby"), described = by ? document.getElementById(by) : null;
  return { height: Math.round(r.height), size: getComputedStyle(c).fontSize, icon: Math.round(c.querySelector("svg").getBoundingClientRect().width), place, described: described ? described.textContent : null }; }`;

/**
 * A small Copy beside an address, pressed: what the clipboard was given, "Copied" in its place and
 * said to a screen reader, its box before and as "Copied"; then, once it says Copy again, pressed
 * with the clipboard refused (as a browser that keeps it to itself refuses): what is selected.
 */
export async function pressCopyBeside(page: Page, clickOn: (selector: string) => Promise<void>, ui: string) {
  // its size, which a press may scroll the page under (where it is is not what is kept)
  const at = (u: string) => page.call<{ clip: string; copied: boolean; said: string; box: string }>(`(ui) => { const c = document.querySelector('[data-ui="' + ui + '"]'), r = c.getBoundingClientRect();
    return { clip: window.__copied || "", copied: c.dataset.copied === "true", said: document.querySelector('[data-ui="' + ui + '-said"]').textContent, box: r.width + " x " + r.height }; }`, u);
  await page.eval(CLIPBOARD_HERE);
  await page.eval(`getSelection().removeAllRanges()`);
  const before = await at(ui);
  await clickOn(`[data-ui="${ui}"]`);
  const copied = await settled(() => at(ui), (c) => c.copied, 5000);
  await settled(() => at(ui), (c) => !c.copied, 5000);
  await page.eval(`(() => { navigator.clipboard.writeText = async () => { throw new DOMException("Write permission denied.", "NotAllowedError"); }; getSelection().removeAllRanges(); })()`);
  await clickOn(`[data-ui="${ui}"]`);
  const selected = await settled(() => page.eval<string>(`getSelection().toString()`), (s) => s !== "", 3000);
  const refused = await at(ui);
  return { before, copied, selected, refused };
}
const ACCOUNT_NOW = `(() => { const main = document.querySelector("main"), card = main && main.querySelector(":scope > div"); if (!card || !card.querySelector('[data-ui="account-title"]')) return null;
  const colour = (v) => { const p = document.createElement("span"); p.style.color = v; main.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const line = (v) => { const p = document.createElement("span"); p.style.borderTop = "1px solid " + v; main.append(p); const c = getComputedStyle(p).borderTopColor; p.remove(); return c; };
  const s = (e) => getComputedStyle(e), type = (e) => s(e).fontSize + "/" + s(e).lineHeight + " " + s(e).fontWeight;
  const a = card.querySelector('[data-ui="page-address"]'), state = card.querySelector('[data-ui="page-state"]'), out = card.querySelector('[data-ui="sign-out"]'), wide = card.getBoundingClientRect();
  const inner = wide.width - parseFloat(s(card).paddingLeft) - parseFloat(s(card).paddingRight), back = main.querySelector(":scope > div:last-child > a");
  return { lines: card.innerText.split("\\n").map((l) => l.trim()).filter(Boolean), card: Math.round(wide.width), title: type(card.querySelector("h1")),
    sections: [...card.querySelectorAll("section")].map((e) => ({ line: s(e).borderTopWidth === "1px" && s(e).borderTopColor === line("var(--ui-line)"), head: type(e.querySelector("h2")) })),
    address: a && a.tagName === "A" ? { href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel"), underline: s(a).textDecorationLine.includes("underline"), icon: !!a.querySelector("svg"), weight: s(a).fontWeight } : null,
    state: state && state.tagName === "SPAN" ? { size: s(state).fontSize + "/" + s(state).lineHeight, muted: s(state).color === colour("var(--ui-text-3)") } : null,
    copy: (${BESIDE})("page-copy"),
    text: [...card.querySelectorAll("section > p")].every((p) => s(p).color === colour("var(--ui-text-2)") && s(p).fontSize === "15px"),
    buttons: [...card.querySelectorAll('section .btn:not([data-ui="page-copy"])')].map((b) => ({ words: b.textContent, height: Math.round(b.getBoundingClientRect().height), full: Math.abs(b.getBoundingClientRect().width - inner) <= 1 })),
    signOut: { height: Math.round(out.getBoundingClientRect().height), size: s(out).fontSize, fine: matchMedia("(pointer: fine)").matches }, danger: [...card.querySelectorAll(".btn-danger")].every((b) => s(b).color === colour("var(--ui-danger)")),
    back: back ? [back.textContent, back.getAttribute("href")] : null,
    inside: document.documentElement.scrollWidth <= innerWidth && [...main.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) }; })()`;

/** The deletion's form, as the person sees it: the label, the field (what it holds, whether it is said to be wrong and outlined so, whether it has the focus), the problem under it and what the live region says, the buttons. */
interface FormSeen { label: string; value: string; invalid: boolean; outlined: boolean; focused: boolean; problem: { text: string; error: boolean; icon: boolean } | null; said: string; buttons: string[]; inside: boolean }
const FORM_NOW = `(() => { const f = document.querySelector('[data-ui="delete-form"]'); if (!f) return null; const i = f.querySelector("#delete-email"), m = f.querySelector(".field-msg");
  const colour = (v, p = "color") => { const e = document.createElement("span"); e.style[p] = v; f.append(e); const c = getComputedStyle(e)[p]; e.remove(); return c; };
  return { label: f.querySelector("label").textContent, value: i.value, invalid: i.getAttribute("aria-invalid") === "true", outlined: getComputedStyle(i).borderTopColor === colour("var(--ui-danger)", "borderTopColor"),
    focused: document.activeElement === i, problem: m ? { text: m.textContent, error: getComputedStyle(m).color === colour("var(--ui-danger)"), icon: !!m.querySelector("svg.lucide-circle-alert") } : null,
    said: (f.querySelector('[data-ui="message"]') || {}).textContent || "", buttons: [...f.querySelectorAll(".btn")].map((b) => b.textContent),
    inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

/** The page after a deletion (sheet U, "After deleting"): its lines, its card's width, the way back. */
const DELETED_NOW = `(() => { const main = document.querySelector("main"), card = main && main.querySelector(":scope > div"); if (!card || !card.querySelector('[data-ui="deleted-title"]')) return null;
  const back = main.querySelector(":scope > div:last-child > a");
  return { lines: card.innerText.split("\\n").map((l) => l.trim()).filter(Boolean), card: Math.round(card.getBoundingClientRect().width), back: back ? [back.textContent, back.getAttribute("href")] : null,
    inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

/** The account's place in the studio's top bar (sheet W): the link to the account page, what it shows and says, and Sign out. */
const SLOT_NOW = `(() => { const a = document.querySelector('[data-ui="account-link"]'); if (!a) return null; const who = a.querySelector("span"), icon = a.querySelector("svg"), r = a.getBoundingClientRect();
  return { href: a.getAttribute("href"), label: a.getAttribute("aria-label"), title: a.getAttribute("title"), words: getComputedStyle(who).display !== "none" ? who.textContent : "",
    underline: getComputedStyle(who).textDecorationLine.includes("underline"), icon: getComputedStyle(icon).display !== "none", square: Math.abs(r.width - r.height) <= 1, shown: r.width > 0,
    heard: (document.querySelector('[data-ui="account"] .sr-only') || {}).textContent || "",
    signOut: (() => { const b = document.querySelector('[data-ui="account"] [data-ui="sign-out"]'); return !!b && getComputedStyle(b).display !== "none"; })(),
    over: document.documentElement.scrollWidth - innerWidth }; })()`;

/** What the browser keeps of the studio's work and of the counts, on the app's origin. */
const KEPT_NOW = `(keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k) !== null]))`;

export async function accountChecks({ chrome, origin, stack, check, out, here }: PipelineRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { db, sql, counted, toStudio, chooseDesk, newAddress, signIn, where, indicator, errors, done } = h;
  type Person = Awaited<ReturnType<typeof counted>>;
  const { shown, fillLinks, atAddress } = publishingPeople(h, here, chrome);
  const run = Date.now().toString(36);
  const evidence = join(out, "item-12b-evidence");
  mkdirSync(evidence, { recursive: true });
  const seen = (p: Person) => p.page.eval<AccountSeen | null>(ACCOUNT_NOW);
  const formSeen = (p: Person) => p.page.eval<FormSeen | null>(FORM_NOW);
  const at = (p: Person, width: number, scheme: "light" | "dark") => Promise.all([
    p.page.send("Emulation.setDeviceMetricsOverride", width === 375 ? { width: 375, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false }),
    p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: scheme }] }),
  ]);
  // a tab behind another draws no frame in headless Chrome, and its picture never comes: brought to the front first
  const shot = async (p: Person, name: string) => {
    await p.page.send("Page.bringToFront");
    const png = await p.page.screenshot();
    writeFileSync(join(out, name), png);
    writeFileSync(join(evidence, name), png);
  };
  const today = () => new Date().toISOString().slice(0, 10);

  // ── Pia: a page published at an address, which then moved, the old one held for it ──────────
  const pia = await counted(), piaAddress = newAddress("account"), left = `acct-${run}`, handle = `acct-${run}-new`;
  await toStudio(pia);
  await chooseDesk(pia);
  await signIn(pia, piaAddress);
  await fillLinks(pia);
  await settled(async () => (await h.pageOf(piaAddress))?.draft.links.shop?.url, (u) => !!u, 10_000);
  await h.indicatorAt(pia, "saved");
  await pia.keys.clickOn('[data-ui="publish"]');
  await settled(() => pia.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
  await pia.keys.typeInto(FIELD, left);
  await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
  await pia.keys.clickOn('[data-ui="address-take"]');
  await settled(() => shown(pia), (d) => !!d && d.kind === "live-dialog", 15_000);
  await pia.keys.clickOn('dialog[open] [data-ui="live-done"]');
  // a second version, and then the address changed, the old one held and leading to the new, as the app tells the edge of a change
  const stored = await h.stored(piaAddress);
  const moved = await changeHandle(db, { pageId: stored.id, userId: stored.user, handle }, teller(here.outside));
  const page = await h.stored(piaAddress);
  const revisions = (await h.revisionsOf(page.id)).map((r) => r.id);
  const pointers = async () => Promise.all([handle, left].map(async (h) => here.edge.bindings.POINTERS.get(handleKey(h))));
  // every file under the page in the Worker's R2, as storage lists them, and one that no row names, as a publish that failed after its upload left them before
  const files = async () => (await here.edge.bindings.FILES.list({ prefix: pageFiles(page.id), limit: 1000 })).objects.length;
  await here.edge.bindings.FILES.put(pageKey(page.id, randomUUID()), "<!DOCTYPE html><title>never published</title>");
  check("a person with a page published at an address that then moved: the page, its files and both pointers there, and a file under it no row names; the account's sign-in at the stack",
    moved.ok && page.handle === handle && page.status === "published" && revisions.length >= 1 && (await files()) === revisions.length * 2 + 1 && (await pointers()).every((v) => v !== null)
    && (await sql`select 1 from auth.users where id = ${page.user}`).length === 1, { moved: moved.ok, page: page.handle, revisions: revisions.length, files: await files(), pointers: await pointers() });

  // ── the studio's top bar (sheet W) ───────────────────────────────────────────────────────
  await pia.page.goto(`${origin}/studio`);
  await h.studioReady(pia);
  const slot = (p: Person) => p.page.eval<{ href: string; label: string; title: string; words: string; underline: boolean; icon: boolean; square: boolean; shown: boolean; heard: string; signOut: boolean; over: number } | null>(SLOT_NOW);
  const wideBar = await slot(pia);
  await shot(pia, "account-bar-1440.png");
  await at(pia, 1280, "light");
  const midBar = await settled(() => slot(pia), (s) => !!s && s.icon, 3000);
  await at(pia, 375, "light");
  const phoneBar = await settled(() => slot(pia), (s) => !!s && s.icon, 3000);
  await at(pia, 360, "light");
  const smallBar = await settled(() => slot(pia), (s) => !!s && !s.shown, 3000);
  await at(pia, 1440, "light");
  // the link's name holds the address it shows (WCAG 2.5.3, label in name), at every width
  const named = `Your account, ${piaAddress}`;
  check("the studio's top bar: the address is the link to the account page, underlined, \"Your account\" and the address to a screen reader, who is signed in heard too, Sign out beside it; where the bar is narrower, the person icon in its place; on a phone the person icon alone, Sign out on its page; at 360 px neither, who is signed in still heard",
    !!wideBar && wideBar.href === "/account" && wideBar.label === named && wideBar.title === "Your account" && wideBar.words === piaAddress && wideBar.underline && !wideBar.icon
    && wideBar.heard === `Signed in as ${piaAddress}` && wideBar.signOut && wideBar.over <= 0 && !!midBar?.signOut && phoneBar?.signOut === false
    && [midBar, phoneBar].every((b) => !!b && b.words === "" && b.icon && b.square && b.label === named && b.shown && b.heard === `Signed in as ${piaAddress}` && b.over <= 0)
    && !!smallBar && !smallBar.shown && !smallBar.signOut && smallBar.heard === `Signed in as ${piaAddress}` && smallBar.over <= 0, { wideBar, midBar, phoneBar, smallBar });
  await settled(() => slot(pia), (s) => !!s && !s.icon, 3000);
  await pia.page.eval(`window.__sameDocument = true`);
  await pia.keys.clickOn('[data-ui="account-link"]');
  const reached = await settled(() => seen(pia), (s) => !!s, 10_000);
  check("followed from the studio, the account page opens in the same document", !!reached && (await where(pia)) === "/account" && (await pia.page.eval<boolean>(`window.__sameDocument === true`)), await where(pia));
  await barStaysChecks({ chrome, origin, check, someone: pia.context });

  // ── the account page, as it opens (sheet U), at 1440 and 375 px, light and dark ───────────
  const [published] = await sql<{ at: string }[]>`select r.published_at::text as at from pages p join page_revisions r on r.id = p.published_revision_id where p.id = ${page.id}`;
  // "Your plan" (sheet AD, item 20) between "Your page" and "Your data": Pia is on Free
  // (sheet AH, item 24: Copy beside the address while it shows the page)
  const lines = [ACCOUNT.title, `${ACCOUNT.signedIn} ${piaAddress}.`, "Sign out", ACCOUNT.page, `scena.example/${handle}`, LIVE.copy, ACCOUNT.published(new Date(published!.at).getTime(), Date.now()),
    ACCOUNT.studio, PLAN.title, PLAN.free, PLAN.freeText, PLAN.see, ACCOUNT.data, ACCOUNT.dataText, ACCOUNT.download, ACCOUNT.remove, ACCOUNT.removeText(handle), ACCOUNT.removeOpen];
  for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [375, "light"], [375, "dark"]] as const) {
    await at(pia, width, scheme);
    await pia.page.goto(`${origin}/account`);
    const s = await seen(pia), footer = await pia.page.eval<LegalLinks | null>(LEGAL_LINKS_NOW);
    const phone = width === 375;
    check(`the account page at ${width} px, ${scheme}: its words to the letter of sheets U and AH; the wide card; /admin's sections under hairlines; the address a link to the page, with its icon, the small Copy ${phone ? "under it, the two not fitting on one line, tall enough to tap" : "beside it at the size of the text it stands in"}, described by the address it copies, and when it was published; the theme's buttons${phone ? ", each the card's width" : ""}; Sign out quiet; the way back and the footer; nothing off the side`,
      !!s && JSON.stringify(s.lines) === JSON.stringify(lines) && s.card === (phone ? 343 : 640) && s.title === "24px/30px 600" && s.sections.length === 4 && s.sections.every((x) => x.line && x.head === "15px/22px 600")
      && !!s.address && s.address.href === publicUrl(handle) && s.address.target === "_blank" && s.address.rel === "noopener noreferrer" && s.address.underline && s.address.icon && s.address.weight === "500"
      // the tool's 28 px where the pointer is fine, as Sign out's below; the page's on a phone
      // beside the address where they fit, and on a phone, where they do not, under it, the address whole on its line
      && !!s.copy && s.copy.place === (phone ? "under" : "beside") && s.copy.height === (phone ? 44 : 28) && s.copy.size === "13px" && s.copy.icon === 14
      // and described, to a screen reader, by the address it copies
      && s.copy.described === `scena.example/${handle}`
      && !!s.state && s.state.size === "13px/20px" && s.state.muted && s.text
      && JSON.stringify(s.buttons.map((b) => b.words)) === JSON.stringify([ACCOUNT.studio, PLAN.see, ACCOUNT.download, ACCOUNT.removeOpen]) && s.buttons.every((b) => b.height === (phone ? 44 : 40) && b.full === phone)
      // the tool's 28 px is for a fine pointer (the shell's .tool); a browser that reports none, as the runner's headless Chrome does, keeps the page's 40
      && s.signOut.height === (phone ? 44 : 28) && s.signOut.size === "13px" && s.danger && JSON.stringify(s.back) === JSON.stringify(["← Back to the studio", "/studio"]) && footerAsDrawn(footer, true) && s.inside, { s, footer });
    await shot(pia, `account-${width}-${scheme}.png`);
  }
  await at(pia, 1440, "light");
  await pia.page.goto(`${origin}/account`);
  // Copy beside the address (sheet AH): the address as a browser opens it, not the words shown; "Copied" in its place and said, its width kept; refused, the address selected
  const pressed = await pressCopyBeside(pia.page, pia.keys.clickOn, "page-copy");
  check("Copy beside the page's address puts the address as a browser opens it (https://…) in the clipboard, says \"Copied\" in its place, its width kept, and to a screen reader; with the clipboard refused, the address as shown is selected, for the person to copy",
    pressed.copied.clip === publicUrl(handle) && pressed.copied.said === LIVE.copied && pressed.before.box === pressed.copied.box
    && pressed.selected === `scena.example/${handle}` && !pressed.refused.copied, pressed);

  // ── the export (sheet X) ───────────────────────────────────────────────────────────────────
  const downloads = join(out, `account-downloads-${run}`);
  mkdirSync(downloads, { recursive: true });
  await chrome.downloadTo(downloads, pia.context);
  await pia.keys.clickOn('[data-ui="download"]');
  const name = `scena-${handle}-${today()}.json`;
  const saved = await settled(async () => (existsSync(join(downloads, name)) ? readFileSync(join(downloads, name), "utf8") : ""), (t) => { try { JSON.parse(t); return true; } catch { return false; } }, 15_000);
  const file = saved ? JSON.parse(saved) : null;
  const kept = await accountExport(db, page.user);
  const expected = kept && file ? JSON.parse(JSON.stringify(exportOf(kept, new Date(file.exported)))) : null;
  check("\"Download my data\" saves one JSON file, named by the address and the day, holding what the database keeps of the account: its address, the page and every version, what it did when; the page stays as it was",
    !!file && JSON.stringify(file) === JSON.stringify(expected) && file.account.email === piaAddress && file.page.address === `scena.example/${handle}` && file.page.published.length === revisions.length
    && file.activity.some((a: { what: string }) => a.what === "handle.change") && readdirSync(downloads).length === 1 && (await where(pia)) === "/account" && !!(await seen(pia)),
    { name, files: readdirSync(downloads), keys: file ? Object.keys(file) : null });
  writeFileSync(join(evidence, "export-sample.json"), saved);
  rmSync(downloads, { recursive: true, force: true });

  // other tabs of Pia's browser, open before the deletion: the studio, the account page, the deletion's form
  const tabs = { studio: await h.person(pia.context), account: await h.person(pia.context), form: await h.person(pia.context) };
  await toStudio(tabs.studio);
  await tabs.account.page.goto(`${origin}/account`);
  await tabs.form.page.goto(`${origin}/account?delete`);
  await pia.page.send("Page.bringToFront");

  // ── the deletion: asked once more, "Keep my account", a wrong address ─────────────────────
  await pia.keys.clickOn('[data-ui="delete-open"]');
  const opened = await settled(() => formSeen(pia), (f) => !!f && f.focused, 5000);
  const section = await pia.page.eval<string>(`document.querySelector('[data-ui="account-delete"]').innerText`);
  check("\"Delete my account…\" opens, in the section's place, the same words with the field, its focus there, \"Delete my account for good\" and \"Keep my account\"",
    !!opened && (await where(pia)) === "/account" && (await pia.page.eval<string>(`location.search`)) === "?delete" && opened.label === DELETE.label && opened.value === "" && !opened.invalid && opened.problem === null
    && JSON.stringify(opened.buttons) === JSON.stringify([DELETE.go, DELETE.keep]) && section.includes(ACCOUNT.removeText(handle)) && !section.includes(ACCOUNT.removeOpen), { opened, section });
  await pia.keys.clickOn('[data-ui="delete-keep"]');
  const kept2 = await settled(() => pia.page.eval<boolean>(`!!document.querySelector('[data-ui="delete-open"]') && !document.querySelector('[data-ui="delete-form"]') && location.search === ""`), (k) => k, 5000);
  check("\"Keep my account\" closes it, and the section is as it was", kept2);
  await pia.keys.clickOn('[data-ui="delete-open"]');
  await settled(() => formSeen(pia), (f) => !!f && f.focused, 5000);
  const typo = piaAddress.replace("@example.com", "@exmple.com");
  await pia.keys.typeInto("#delete-email", typo);
  await pia.keys.clickOn('[data-ui="delete-go"]');
  const wrong = await settled(() => formSeen(pia), (f) => !!f && !!f.problem, 10_000);
  check("a wrong address: said under the field, an error with the field outlined, to a screen reader too, what was typed kept and the focus back in the field; nothing touched",
    !!wrong && wrong.problem?.text === DELETE.wrong && wrong.problem.error && wrong.problem.icon && wrong.invalid && wrong.outlined && wrong.said === DELETE.wrong && wrong.value === typo && wrong.focused
    && (await h.pageOf(piaAddress)) !== null && (await files()) === revisions.length * 2 + 1 && (await pointers()).every((v) => v !== null), wrong);
  await shot(pia, "account-delete-1440-light.png");
  // the colours change with a transition: read once they have stopped changing
  await at(pia, 1440, "dark");
  const darkForm = await settled(() => formSeen(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
  await shot(pia, "account-delete-1440-dark.png");
  await at(pia, 375, "light");
  const phoneForm = await settled(() => formSeen(pia), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
  await shot(pia, "account-delete-375-light.png");
  check("the form, dark and at 375 px: the problem in the danger colour, the field outlined, nothing off the side",
    [darkForm, phoneForm].every((f) => !!f && f.inside && f.outlined && !!f.problem?.error), { darkForm, phoneForm });
  await at(pia, 1440, "light");

  // ── the right address: the deletion ───────────────────────────────────────────────────────
  const mails = here.stand.mail.length;
  await pia.keys.typeInto("#delete-email", piaAddress.toUpperCase());
  await pia.keys.clickOn('[data-ui="delete-go"]');
  // the page after it, once it has removed the work and loaded itself afresh without the page's id
  const landed = await settled(() => pia.page.eval<string>(`document.readyState === "complete" && !!document.querySelector('[data-ui="deleted-title"]') ? location.pathname + location.search : ""`).catch(() => ""),
    (l) => l === "/account/deleted?here" || l === "/account/deleted", 20_000);
  const after = await pia.page.eval<{ lines: string[]; card: number; back: [string, string] | null; inside: boolean } | null>(DELETED_NOW).catch(() => null);
  const cookies = (await chrome.cookies(pia.context)).filter((c) => c.name.startsWith("scena-auth"));
  const local = await pia.page.call<Record<string, boolean>>(KEPT_NOW, [SAVED_KEY, ASIDE_KEY, ASIDE_WHY_KEY, CHANGED_KEY, RECORD_KEY, VISITOR_KEY]);
  check("the right address, whatever its case: the page \"Your account is deleted\", loaded afresh, its words to the letter of sheet U with the work kept in this browser removed too; signed out; the way back to Scena",
    !!after && JSON.stringify(after.lines) === JSON.stringify([DELETED.title, `${DELETED.text} ${DELETED.here}`]) && after.card === 400 && JSON.stringify(after.back) === JSON.stringify([`← ${DELETED.back}`, "/"])
    && landed === "/account/deleted?here" && (await pia.page.eval<boolean>(`window.__sameDocument === undefined`)) && cookies.length === 0, { landed, after, cookies });
  check("nothing of the studio's work is kept in this browser (the work, the copy set aside, when it changed, the record); the browser's random number for the counts is",
    !local[SAVED_KEY] && !local[ASIDE_KEY] && !local[ASIDE_WHY_KEY] && !local[CHANGED_KEY] && !local[RECORD_KEY] && local[VISITOR_KEY] === true, local);
  for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [375, "light"], [375, "dark"]] as const) {
    await at(pia, width, scheme);
    // as it stands once loaded: no page's id, nothing left to remove
    await pia.page.goto(`${origin}/account/deleted?here`);
    const d = await settled(() => pia.page.eval<{ inside: boolean; card: number } | null>(DELETED_NOW), (x) => !!x, 3000);
    const footer = await pia.page.eval<LegalLinks | null>(LEGAL_LINKS_NOW);
    check(`the page after it at ${width} px, ${scheme}: the shell's card, the footer, nothing off the side`, !!d && d.inside && d.card === (width === 375 ? 343 : 400) && footerAsDrawn(footer, true), { d, footer });
    await shot(pia, `account-deleted-${width}-${scheme}.png`);
  }
  await at(pia, 1440, "light");

  // at the edge, at the stand-ins, in the database, at the stack, and email 4
  const gone = await atAddress(handle, (a) => a.status === 404 && a.body.toString().includes("No page here"));
  const goneLeft = await atAddress(left, (a) => a.status === 404 && a.body.toString().includes("No page here"));
  check("the address, and the one it left, answer \"No page here\" at the edge within the time the isolate keeps a pointer",
    gone.status === 404 && gone.body.toString().includes("No page here") && goneLeft.status === 404 && goneLeft.body.toString().includes("No page here"), { status: [gone.status, goneLeft.status] });
  check("no file and no pointer of the page is left at the stand-ins, the one no row named included", (await files()) === 0 && (await pointers()).every((v) => v === null), { files: await files(), pointers: await pointers() });
  const rows = await sql<{ n: number }[]>`select (select count(*) from users where id = ${page.user}) + (select count(*) from pages where id = ${page.id}) + (select count(*) from page_revisions where page_id = ${page.id})
    + (select count(*) from audit_log where user_id = ${page.user}) as n`;
  const held = await sql<{ handle: string; until: string }[]>`select handle::text, held_until::text as until from handles_held where handle in (${handle}, ${left}) order by handle`;
  const details = JSON.stringify(await sql`select meta from audit_log where target = ${`page:${page.id}`}`);
  check("no row of the account's in the database; its address, and the one it left, held; the record of what was done kept, with no account and no address",
    Number(rows[0]!.n) === 0 && held.length === 2 && !details.includes(handle) && !details.includes(left) && (await sql`select 1 from audit_log where target = ${`page:${page.id}`}`).length > 0, { rows: rows[0], held, details: details.slice(0, 200) });
  const signIns = await sql<{ n: number }[]>`select (select count(*) from auth.users where id = ${page.user}) + (select count(*) from auth.identities where user_id = ${page.user}) + (select count(*) from auth.sessions where user_id = ${page.user}) as n`;
  check("no sign-in left at the stack: the user, its identities and its sessions", Number(signIns[0]!.n) === 0, signIns[0]);
  const email4 = here.stand.mail.slice(mails).filter((m) => m.to === piaAddress);
  const until = held.find((x) => x.handle === handle)?.until;
  const [first = "", ...rest] = email4[0]?.text.split("\n\n") ?? [];
  const expectedRest = until ? deletedEmail(piaAddress, new Date(), { handle, until: new Date(until) }).text.split("\n\n").slice(1) : [];
  const lead = `Your Scena account for ${piaAddress} was deleted on `;
  check("email 4 at the Resend stand-in, once, to the account's address, with the words of sheet X, the moment in UTC, saying so, and the day the address is held until",
    email4.length === 1 && email4[0]!.subject === "Your Scena account was deleted" && first.startsWith(lead) && /^\d{1,2} [A-Z][a-z]+ \d{4} at \d\d:\d\d UTC\.$/.test(first.slice(lead.length))
    && JSON.stringify(rest) === JSON.stringify(expectedRest), email4);

  // other tabs of the same browser, open from before: each press answered as a session that is gone, with no error page
  await tabs.studio.page.send("Page.bringToFront");
  await h.typeTitle(tabs.studio, "Typed after the deletion");
  // the studio, told no one is signed in (by its save's answer, or as it is looked at again): "Sign in" in its bar, the work in this browser
  const told = await settled(async () => ({ signIn: await tabs.studio.page.eval<boolean>(`!!document.querySelector('[data-ui="sign-in"]') && !document.querySelector('[data-ui="account"]')`), indicator: await indicator(tabs.studio) }),
    (t) => t.signIn && t.indicator?.tip === WORDS["signed-out"].short, 15_000);
  await tabs.account.page.send("Page.bringToFront");
  await tabs.account.keys.clickOn('[data-ui="download"]');
  const exportAgain = await settled(() => where(tabs.account).catch(() => ""), (p) => p === "/sign-in", 10_000);
  await tabs.form.page.send("Page.bringToFront");
  await tabs.form.keys.typeInto("#delete-email", piaAddress);
  await tabs.form.keys.clickOn('[data-ui="delete-go"]');
  const deleteAgain = await settled(() => where(tabs.form).catch(() => ""), (p) => p === "/sign-in", 10_000);
  const signInShown = await Promise.all([tabs.account, tabs.form].map((t) => t.page.eval<string>(`location.search + " " + !!document.querySelector('[data-ui="email-form"]')`)));
  check("other tabs open from before: the studio's next save finds no one signed in, and the studio says so (\"Sign in\" in its bar, the work in this browser); the export and the deletion again go to sign in and back to the account page; no error page",
    told.signIn && told.indicator?.tip === WORDS["signed-out"].short && exportAgain === "/sign-in" && deleteAgain === "/sign-in" && signInShown.every((s) => s === "?next=%2Faccount true"), { told, signInShown });

  // the same address signing in again starts a new account
  const again = await counted();
  await toStudio(again);
  await signIn(again, piaAddress);
  const anew = await sql<{ id: string }[]>`select id::text from users where email = ${piaAddress}`;
  const newSignIn = await sql<{ id: string }[]>`select id::text from auth.users where email = ${piaAddress}`;
  await again.page.goto(`${origin}/account`);
  const fresh = await seen(again);
  check("the same address signing in again starts a new account, with a new sign-in and no page",
    anew.length === 1 && anew[0]!.id !== page.user && newSignIn.length === 1 && newSignIn[0]!.id === anew[0]!.id && !!fresh && fresh.lines.includes(ACCOUNT.noAddress) && fresh.lines.includes(ACCOUNT.removeText(null)),
    { anew, newSignIn, lines: fresh?.lines });

  // ── without JavaScript: Bob, whose page has no address yet ──────────────────────────────
  const bob = await counted(), bobAddress = newAddress("nojs");
  await toStudio(bob);
  await chooseDesk(bob);
  await signIn(bob, bobAddress);
  await settled(async () => (await h.pageOf(bobAddress))?.revision ?? 0, (r) => r > 0, 10_000);
  const bobPage = await h.stored(bobAddress);
  // the page after a deletion, sent the id of a page that is still there (Bob's), in a browser signed
  // out whose work is that page's: nothing is removed, and the page stays as it was asked for
  const stranger = await counted();
  await stranger.page.goto(`${origin}/`);
  await stranger.page.call(`(record, saved, recordKey, savedKey) => { localStorage.setItem(recordKey, record); localStorage.setItem(savedKey, saved); }`,
    JSON.stringify({ pageId: bobPage.id, base: 1, local: "{}", sent: null, unsent: false }), "{}", RECORD_KEY, SAVED_KEY);
  await stranger.page.goto(`${origin}/account/deleted?page=${bobPage.id}`);
  await settled(() => stranger.page.eval<boolean>(`!!document.querySelector('[data-ui="deleted-title"]')`), (t) => t, 10_000);
  const strangerKept = await settled(() => stranger.page.call<Record<string, boolean>>(KEPT_NOW, [SAVED_KEY, RECORD_KEY]), () => false, 1500);
  check("the page after a deletion, sent the id of a page that is still there, removes nothing of a browser's work for it, and stays as it was asked for",
    strangerKept[SAVED_KEY] === true && strangerKept[RECORD_KEY] === true && (await stranger.page.eval<string>(`location.search`)) === `?page=${bobPage.id}`, strangerKept);
  await bob.page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await bob.page.goto(`${origin}/account`);
  const bobSeen = await seen(bob);
  const bobDownloads = join(out, `account-downloads-${run}-nojs`);
  mkdirSync(bobDownloads, { recursive: true });
  await chrome.downloadTo(bobDownloads, bob.context);
  await bob.keys.clickOn('[data-ui="download"]');
  const bobFile = await settled(async () => { try { return JSON.parse(readFileSync(join(bobDownloads, `scena-${today()}.json`), "utf8")); } catch { return null; } }, (f) => !!f, 15_000);
  rmSync(bobDownloads, { recursive: true, force: true });
  await bob.keys.clickOn('[data-ui="delete-open"]');
  await settled(() => formSeen(bob), (f) => !!f, 10_000);
  await bob.keys.typeInto("#delete-email", "someone@example.com");
  await bob.keys.clickOn('[data-ui="delete-go"]');
  const bobWrong = await settled(() => formSeen(bob).catch(() => null), (f) => !!f && !!f.problem, 10_000);
  await bob.keys.typeInto("#delete-email", bobAddress);
  await bob.keys.clickOn('[data-ui="delete-go"]');
  const bobAfter = await settled(() => bob.page.eval<{ lines: string[] } | null>(DELETED_NOW).catch(() => null), (d) => !!d, 15_000);
  const bobGone = await sql`select 1 from users where id = ${bobPage.user} union all select 1 from pages where id = ${bobPage.id} union all select 1 from auth.users where id = ${bobPage.user}`;
  check("without JavaScript: the account page whose page has no address; the export saved by the day's name; the form opened, a wrong address said under the field with what was typed kept; then the page after it, without the sentence about this browser, which only a script could empty; signed out; nothing left",
    !!bobSeen && bobSeen.lines.includes(ACCOUNT.noAddress) && bobSeen.lines.includes(ACCOUNT.removeText(null)) && bobFile?.account?.email === bobAddress && bobFile?.page?.address === null
    && !!bobWrong && bobWrong.problem?.text === DELETE.wrong && bobWrong.value === "someone@example.com" && bobWrong.invalid
    && !!bobAfter && JSON.stringify(bobAfter.lines) === JSON.stringify([DELETED.title, DELETED.text]) && (await chrome.cookies(bob.context)).filter((c) => c.name.startsWith("scena-auth")).length === 0 && bobGone.length === 0,
    { lines: bobSeen?.lines, file: !!bobFile, wrong: bobWrong, after: bobAfter, gone: bobGone.length });

  const logged = errors();
  check("no error logged while the account was used, exported and deleted", logged.length === 0, logged.join(" | ").slice(0, 600));
  await done();
}
