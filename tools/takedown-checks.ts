// The checks of tools/verify-web.ts for a page taken down for abuse (docs/adr/0016-abuse-controls.md),
// against the local stack, the stand-ins for R2, KV, Web Risk and Resend (tools/outside.ts) and the
// edge Worker in workerd (apps/edge/local.ts), whose KV and R2 the stand-ins write into. The nightly
// job is asked for as Vercel's Cron asks, a GET with the secret verify-web.ts gave the server; the
// admin's take-down, dismissal and allowing again are /admin's buttons, pressed by a person whose
// profile has the flag, set by hand as ADR 0006 says. Checks wait for state, never for time: the
// address is watched for as long as the isolate keeps a pointer, as the pipeline's checks watch it.
//
// What is checked, in order: the job's address answering as an address with nothing at it, for
// anyone but its scheduler, and doing nothing then; issue 28's test, end to end (a page published
// with a clean link, the stand-in then listing it, one run of the job: the page down in the
// database and at the edge, its owner's email at the stand-in with the words of sheet T, and the
// studio saying so, in the tab open, in another tab at its next answer, after a reload and after
// Back and Forward, at 1440 and at 375 px, where the strip's words wrap and nothing runs off; the
// owner changing the link and publishing again, the strip gone, and no version before it offered);
// then a page reported (item 11b: "Report this page" at its foot, followed through the Worker to the
// report page, at 375 and 1440 px, light and dark; sent with no reason, and with a reason and an
// address that is not one, the form coming back as it was sent; then sent, "Thank you" and back to
// the page; no cookie; email 3 at the stand-in, without the reporter's address; "Privacy" at the
// foot, item 12a's, followed through the Worker to the app's Privacy page; and without
// JavaScript), the addresses with no live
// page answering "Page not found", and /admin (the report in "Reports", Take down with no reason,
// each button pressed by someone who is not the admin changing nothing, Take down in one tab and
// again in another: the page down at the edge, email 2 once, the page under "Taken down"); the
// page's owner told (the strip, Publish off and pressing it doing nothing, a tab that had not heard
// refused by the server, after a reload and after Back and Forward); another page reported for
// phishing, its reason chosen already, the choice as it was sent after each answer, and dismissed
// without JavaScript; "Allow publishing again", and the page published; the nightly job's counts
// (item 17, docs/adr/0018-nightly-rollup.md): a published page's view and a followed link in a
// visitor's phone, the Worker's data points given to the stand-in for the SQL API, the job with the
// day named counting them into the database, refused without the secret, and run again, by the day
// and as the night's run, leaving the rows as they were; from there, the stats page of that account
// and of a Pro one (item 18, tools/stats-checks.ts); /admin's speed for visitors, from the same visit's
// times, which are in their own dataset all the while the day is counted and the stats page read
// (item 19b, tools/speed-checks.ts); /admin's two lists cut, and its answer to anyone but the admin
// beside a missing address's (issue 116, tools/admin-list-checks.ts); /favicon.ico, answered with the
// app's icon, and an address that only begins as the icon's does; and no error logged.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { noteSubscription, REPORT_LIMIT } from "@scena/db";
import { ADDRESS_PREFIX, publicUrl } from "@scena/scene";
import type { Down } from "../apps/web/publishing/answer.ts";
import { ADMIN, DOWN, EMAIL, HINT, LIVE, REASONS, REPORT, REPORTED, STOPPED } from "../apps/web/publishing/messages.ts";
import { FIELD } from "./address-checks.ts";
import { adminListChecks } from "./admin-list-checks.ts";
import { accountPeople, HEAR } from "./autosave-checks.ts";
import { countable } from "../apps/web/stats/rollup.ts";
import { hide, input, lcpSeen, pointsLogged, settled } from "./checks.ts";
import { LEGAL_LINKS_NOW, footerAsDrawn, type LegalLinks } from "./legal-checks.ts";
import { seed } from "./gate-checks.ts";
import { publishingPeople, type PipelineRun } from "./pipeline-checks.ts";
import type { Answer } from "./stand-ins.ts";
import { moreMenu } from "./publish-checks.ts";
import { speedChecks } from "./speed-checks.ts";
import { statsChecks } from "./stats-checks.ts";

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

/**
 * A published page's foot, as a visitor sees it: its words, and each link's words, address and look
 * (the foot's own: the palette's muted colour, underlined, the foot's typeface), whole on the screen,
 * and on how many lines it is drawn: a link the line wraps inside of is on two.
 */
interface Foot { text: string; links: { text: string; href: string; rel: string | null; muted: boolean; underline: boolean; face: boolean; inside: boolean; lines: number }[] }
const FOOT_NOW = `(() => { const f = document.querySelector("p.foot"); if (!f) return null; f.scrollIntoView({ block: "center" });
  const probe = document.createElement("span"); probe.style.color = "var(--muted)"; f.append(probe); const muted = getComputedStyle(probe).color; probe.remove();
  return { text: f.textContent, links: [...f.querySelectorAll("a")].map((a) => { const s = getComputedStyle(a), r = a.getBoundingClientRect();
    return { text: a.textContent, href: a.getAttribute("href"), rel: a.getAttribute("rel"), muted: s.color === muted, underline: s.textDecorationLine.includes("underline"), face: s.fontFamily === getComputedStyle(f).fontFamily,
      inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, lines: new Set([...a.getClientRects()].map((b) => Math.round(b.top))).size }; }) }; })()`;

/**
 * The report page as a visitor sees it (sheet Q): its words, the four choices and the one chosen,
 * whether "Choose one" reads as a placeholder, the counter, the problem under a field (its words,
 * whether in the warning colour with the triangle, the field it is under) and what the live region
 * says, the fields said to be wrong, where the focus is, what the fields hold, the controls' heights,
 * whether anything runs off the screen; or, once sent, "Thank you" and the way back.
 */
interface ReportSeen {
  title: string; lead: string; labels: string[]; options: string[]; chosen: string; placeholder: boolean; textPlaceholder: string; emailPlaceholder: string; hint: string; count: string; send: string;
  problem: { text: string; warn: boolean; triangle: boolean; error: boolean; circle: boolean; under: string } | null; said: string; invalid: string[]; focus: string; text: string; email: string; heights: number[]; rows: number; inside: boolean;
  thanks: { title: string; text: string; back: string; href: string } | null;
}
const REPORT_NOW = `(() => { const q = (s) => document.querySelector(s), t = (s) => (q(s) || {}).textContent || "", main = q("main"); if (!main) return null;
  // one probe for each colour: Chrome answered a probe whose colour was changed with the colour it had first
  const colour = (value) => { const probe = document.createElement("span"); probe.style.color = value; main.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; };
  const text3 = colour("var(--ui-text-3)"), warn = colour("var(--ui-warn)"), danger = colour("var(--ui-danger)");
  const msg = q(".field-msg"), thanks = q('[data-ui="report-thanks"]'), reason = q("#reason");
  return { title: t("h1"), lead: t("h1 + p"), labels: [...document.querySelectorAll("label.field-label")].map((l) => (l.querySelector("span") || l).textContent),
    options: [...document.querySelectorAll("#reason option")].map((o) => o.textContent), chosen: reason ? reason.value : "", placeholder: !!reason && getComputedStyle(reason).color === text3,
    textPlaceholder: (q("#text") || {}).placeholder || "", emailPlaceholder: (q("#email") || {}).placeholder || "", hint: t("#report-email-hint"), count: t('[data-ui="report-count"]'), send: t('[data-ui="report-send"]'),
    problem: msg ? { text: msg.textContent, warn: getComputedStyle(msg).color === warn, triangle: !!msg.querySelector("svg.lucide-triangle-alert"), error: getComputedStyle(msg).color === danger,
      circle: !!msg.querySelector("svg.lucide-circle-alert"), under: (msg.closest(".field").querySelector("select, textarea, input") || {}).id || "" } : null,
    said: t("#report-message"), invalid: [...document.querySelectorAll('[aria-invalid="true"]')].map((e) => e.id), focus: (document.activeElement || {}).id || "",
    text: (q("#text") || {}).value ?? "", email: (q("#email") || {}).value ?? "",
    heights: ["#reason", "#email", '[data-ui="report-send"]'].map((s) => (q(s) ? Math.round(q(s).getBoundingClientRect().height) : 0)), rows: (q("#text") || {}).rows || 0,
    inside: document.documentElement.scrollWidth <= innerWidth && [...main.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }),
    thanks: thanks ? { title: thanks.textContent, text: (thanks.nextElementSibling || {}).textContent || "", back: t('[data-ui="report-back"]'), href: q('[data-ui="report-back"]').getAttribute("href") } : null }; })()`;

/** A row of /admin's "Reports" or "Taken down" (sheet R), as the admin sees it. */
interface Row {
  page: string; address: string; href: string | null; target: string | null; rel: string | null; icon: boolean; when: string; said: string; bold: string;
  reason: string | null; label: string | null; options: string[]; buttons: string[]; dimmed: boolean; problem: string | null; warn: boolean; invalid: boolean; heard: string;
}
interface AdminSeen { reports: { tally: string; none: string; rows: Row[] }; down: { tally: string; none: string; rows: Row[] }; inside: boolean }
const ADMIN_NOW = `(() => { const sec = (ui) => document.querySelector('[data-ui="' + ui + '"]'); if (!sec("reports")) return null;
  const probe = document.createElement("span"); probe.style.color = "var(--ui-warn)"; document.body.append(probe); const warn = getComputedStyle(probe).color; probe.remove();
  const row = (li) => { const a = li.querySelector('[data-ui="case-address"]'), sel = li.querySelector("select"), down = li.querySelector('[data-ui="take-down"]'), msg = li.querySelector(".field-msg");
    return { page: li.dataset.page, address: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel"), icon: !!a.querySelector("svg"),
      when: li.querySelector('[data-ui="case-when"]').textContent, said: li.querySelector('[data-ui="case-said"]').textContent, bold: (li.querySelector('[data-ui="case-said"] b') || {}).textContent || "",
      reason: sel ? sel.value : null, label: sel ? sel.getAttribute("aria-label") : null, options: sel ? [...sel.options].map((o) => o.textContent) : [],
      buttons: [...li.querySelectorAll("button")].map((b) => b.textContent), dimmed: !!down && getComputedStyle(down).opacity === "0.45",
      problem: msg ? msg.textContent : null, warn: !!msg && getComputedStyle(msg).color === warn, invalid: !!sel && sel.getAttribute("aria-invalid") === "true",
      heard: (li.querySelector('[data-ui="message"]') || {}).textContent || "" }; };
  const part = (ui) => ({ tally: (sec(ui).querySelector('[data-ui="tally"]') || {}).textContent || "", none: (sec(ui).querySelector('[data-ui="none"]') || {}).textContent || "", rows: [...sec(ui).querySelectorAll("li")].map(row) });
  return { reports: part("reports"), down: part("taken-down"), inside: document.documentElement.scrollWidth <= innerWidth
    && [...document.querySelectorAll("main *")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) }; })()`;
const TITLE_NOW = `(document.querySelector("h1") || {}).textContent || ""`;

export async function takeDownChecks({ chrome, origin, stack, check, out, here, secret }: TakeDownRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { sql, person, counted, toStudio, chooseDesk, newAddress, stored, signIn, viaHome, backAndForward, sameDocument, pressBeside, heard, errors, done } = h;
  type Person = Awaited<ReturnType<typeof person>>;
  const run = Date.now().toString(36);
  // what the pipeline's checks listed is theirs: only these checks' own links are listed from here
  here.stand.unsafe.clear();

  const { button, shown, publishNow, closeShown, typeUrl, fillLinks, atAddress, visit } = publishingPeople(h, here, chrome);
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
  /**
   * Signs a new person in (at `as.address`, when given), on Pia's desk with every link given an
   * address (the shop's typed: `shop`, when given), runs `as.before` while the page is not
   * published, and publishes at `handle` through the address picker.
   */
  async function publisher(what: string, handle: string, shop?: string, as: { address?: string; before?: (p: Person) => Promise<void> } = {}) {
    const p = await counted(), address = as.address ?? newAddress(what);
    await toStudio(p);
    await chooseDesk(p);
    await signIn(p, address);
    await fillLinks(p);
    if (shop) await retype(p, address, shop);
    await settled(async () => (await h.pageOf(address))?.draft.links.shop?.url, (u) => !!u, 10_000);
    await h.indicatorAt(p, "saved");
    if (as.before) await as.before(p);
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

  // ── a report, and /admin ────────────────────────────────────────────────────────────────
  type Seen = { page: Person["page"] };
  const reportSeen = (p: Seen) => p.page.eval<ReportSeen | null>(REPORT_NOW);
  const adminSeen = (p: Seen) => p.page.eval<AdminSeen | null>(ADMIN_NOW);
  const titleOf = (p: Seen) => p.page.eval<string>(TITLE_NOW).catch(() => "");
  /** Chooses `value` in the select `selector`, as a choice in its list does. */
  const choose = (p: Seen, selector: string, value: string) => p.page.call(`(selector, value) => { const s = document.querySelector(selector); s.value = value; s.dispatchEvent(new Event("change", { bubbles: true })); }`, selector, value);
  /** The reports of a page as the database has them, oldest first. */
  const reportsOf = async (pageId: string) => [...await sql<{ id: number; reason: string; text: string; email: string | null; closed: string | null }[]>`
    select id::int, reason::text, text, email, closed_as::text as closed from reports where page_id = ${pageId} order by id`];
  /** The emails the Resend stand-in took since `from`, to the founder's address (email 3) or to `to`. */
  const mailSince = (from: number, to = here.env.SCENA_EMAIL_REPLY_TO!) => here.stand.mail.slice(from).filter((m) => m.to === to);
  /** Email 3 as the server words it, for the page at `handle`: /admin's address is on the server's own origin, and the reporter's address is never in it. */
  const email3 = (handle: string, report: { reason: keyof typeof REPORTED; text: string }, open: number) => EMAIL.reported(handle, { reason: report.reason, text: report.text }, open, `${origin}/admin`);
  /** Whether a person's account is the admin's: set and unset by hand, as ADR 0006 says. */
  const flag = (address: string, on: boolean) => sql`update users set is_admin = ${on} where email = ${address}`;
  /** /admin opened, once it shows what `ok` waits for. */
  const toAdmin = async (p: Person, ok: (a: AdminSeen | null) => boolean = (a) => !!a) => { await p.page.goto(`${origin}/admin`); return settled(() => adminSeen(p), ok, 10_000); };
  /** A row of /admin, in either section, by its page. */
  const rowIn = (a: AdminSeen | null, section: "reports" | "down", pageId: string) => a?.[section].rows.find((r) => r.page === pageId) ?? null;
  const inRow = (pageId: string, ui: string) => `li[data-page="${pageId}"] [data-ui="${ui}"]`;
  /**
   * Presses a row's button once it stands still on the screen (stillCenter, checks.ts): a press
   * right after the window was set back from a phone's width landed beside it once, as the page
   * was laid out again, and the button said nothing.
   */
  const press = async (p: Person, pageId: string, ui: string) => { await p.keys.stillCenter(inRow(pageId, ui), 5000); await p.keys.clickOn(inRow(pageId, ui)); };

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
    // five other people's pages, live and due as this one is, none with a link Google lists: the job reads them too, and leaves them
    const others = await seed(sql, "td-other", 5, 2);
    // asked by anyone else meanwhile: nothing is done
    await Promise.all([job({ headers: CRON }), job({ method: "POST", headers: { ...CRON, authorization: `Bearer ${secret}` } })]);
    const untouched = (await stored(piaAddress)).status;
    const mails = here.stand.mail.length;
    const started = Date.now();
    const answer = await job();
    const took = Date.now() - started, { plans, domains, deletions, counts, emails, questions, renders, ...numbers } = await answer.json() as Record<string, number> & { plans: Record<string, number>; domains: Record<string, number>; deletions: Record<string, number>; counts: Record<string, number>; emails: Record<string, number>; questions: Record<string, number>; renders: Record<string, number> };
    const s2 = await stored(piaAddress), down = await downOf(s2.id);
    const links = [{ slot: "shop", name: s1.draft.links.shop!.title.trim() || "shop", url: shopUrl }];
    // and, since item 12b, the deletions it finished (account/delete.ts, finishDeletions), since item 17 the days it counted (stats/rollup.ts), since item 21 Pro's ends the clock brought (billing/nightly.ts), since item 22 the domains it went through (domains/domains.ts), since item 23b the accounts it asked the one question (gate/question.ts), since item 25 the emails of accounts' first days it sent (onboard/emails.ts), and since issue 121 the live pages it rendered again (publishing/again.ts; tools/again-checks.ts): numbers too
    check("one run of the nightly job, asked with its secret, answers its numbers and nothing else, and takes the page down in the database: not live, the address and the draft kept, taken down by the check for the shop link",
      untouched === "published" && answer.status === 200 && JSON.stringify(Object.keys(numbers)) === JSON.stringify(["checked", "takenDown", "unchecked", "followed", "waiting"]) && Object.values(numbers).every(Number.isInteger)
      && JSON.stringify(Object.keys(deletions ?? {})) === JSON.stringify(["finished", "waiting", "holdsEnded"]) && Object.values(deletions).every(Number.isInteger)
      && JSON.stringify(Object.keys(counts ?? {})) === JSON.stringify(["days", "waiting"]) && Object.values(counts).every(Number.isInteger)
      && JSON.stringify(Object.keys(plans ?? {})) === JSON.stringify(["lapsed", "lines", "waiting", "forgotten"]) && Object.values(plans).every(Number.isInteger)
      && JSON.stringify(Object.keys(domains ?? {})) === JSON.stringify(["read", "ending", "kept", "disconnected", "dropped", "holdsEnded", "waiting"]) && Object.values(domains).every(Number.isInteger)
      && JSON.stringify(Object.keys(questions ?? {})) === JSON.stringify(["asked", "failed", "waiting"]) && Object.values(questions).every(Number.isInteger)
      && JSON.stringify(Object.keys(emails ?? {})) === JSON.stringify(["welcomed", "reminded", "failed", "waiting"]) && Object.values(emails).every(Number.isInteger)
      && JSON.stringify(Object.keys(renders ?? {})) === JSON.stringify(["rendered", "failed", "waiting", "removed"]) && Object.values(renders).every(Number.isInteger)
      && numbers.checked === others.length + 1 && numbers.takenDown === 1 && s2.status === "unpublished" && s2.live === null && s2.handle === handle && down?.by === "check"
      && JSON.stringify(down.links.map(({ slot, name, url }) => ({ slot, name, url }))) === JSON.stringify(links),
      { numbers, counts, status: s2.status, down });
    console.log(`NOTE  one run of the nightly job over the ${numbers.checked! + numbers.unchecked!} live pages due, and its days to count: ${took} ms, ${JSON.stringify({ ...numbers, counts, renders })}`);
    const sent = here.stand.mail.slice(mails).filter((m) => m.to === piaAddress);
    const email1 = EMAIL.checked(handle, links);
    check("its owner's email is at the stand-in, once, with the words of sheet T's email 1, from Scena, replies to the address set up",
      sent.length === 1 && sent[0]!.subject === email1.subject && sent[0]!.text === email1.text && sent[0]!.from === here.env.SCENA_EMAIL_FROM && sent[0]!.replyTo === here.env.SCENA_EMAIL_REPLY_TO, sent);
    const gone = await atAddress(handle, nothingHere);
    check("the address shows \"Nothing here yet\", the Worker's page for an address with no live revision, within the time the isolate keeps a pointer: the edge was told", nothingHere(gone), { status: gone.status });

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

    // ── a page reported (item 11b) ────────────────────────────────────────────────────────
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
    const k1 = await stored(kimAddress);
    await atAddress(kimHandle, (a) => a.status === 200);

    // The reports the day's emails count, put past its window: the checks report more often than
    // visitors do (each run of them, on the stack's one database), and the limit is checked on its
    // own (packages/db/test/db.test.ts), as the publish limit's attempts are (pipeline-checks.ts).
    await sql`update reports set reported_at = now() - make_interval(hours => ${REPORT_LIMIT.hours + 1}::int) where reported_at > now() - make_interval(hours => ${REPORT_LIMIT.hours}::int)`;

    // the link at the foot of the page at its address, as a visitor's phone shows it, light and dark
    const reportUrl = `${origin}/report/${kimHandle}`;
    const v1 = await visit(publicUrl(kimHandle));
    const feet: Record<string, Foot | null> = {};
    for (const scheme of ["light", "dark"] as const) {
      await v1.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      feet[scheme] = await settled(() => v1.page.eval<Foot | null>(FOOT_NOW), (f, before) => !!f && JSON.stringify(f) === JSON.stringify(before), 5000);
      writeFileSync(join(out, `web-report-link-375-${scheme}.png`), await v1.page.screenshot());
    }
    check("a published page has \"Report this page\" and \"Privacy\" at its foot, after the badge, in the foot's own style (the palette's muted colour, underlined, the page's typeface) light and dark, whole on the screen at 375 px, a link wrapped onto a line of its own never broken inside: the first to the report page for its address on the public host, not for search engines to follow; the second to the Privacy page, by way of the public host",
      Object.values(feet).every((f) => !!f && f.text === "Made with Scena · Report this page · Privacy" && f.links.length === 3 && f.links[1]!.text === "Report this page" && f.links[1]!.href === `https://${ADDRESS_PREFIX}report/${kimHandle}`
        && f.links[1]!.rel === "nofollow" && f.links[2]!.text === "Privacy" && f.links[2]!.href === `https://${ADDRESS_PREFIX}privacy` && f.links[2]!.rel === null
        && f.links.every((l) => l.muted && l.underline && l.face && l.inside && l.lines === 1)), feet);
    // followed: the Worker sends it on to the app's report page for that address
    await v1.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    await input(v1.page).clickOn('.foot a[rel="nofollow"]');
    const landed = await settled(() => v1.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === reportUrl, 15_000);
    const q1 = await settled(() => reportSeen(v1), (r) => !!r?.send, 10_000);
    check("followed, the Worker sends it on to the app's report page for that address (sheet Q): \"Report a page\", the address, the four choices with none chosen and \"Choose one\" read as a placeholder, what to look at with its counter, the email address with its hint, \"Send report\"; the controls at a phone's 44 px, nothing off the screen",
      landed === reportUrl && q1?.title === REPORT.title && q1.lead === `${REPORT.lead} ${ADDRESS_PREFIX}${kimHandle}.` && JSON.stringify(q1.labels) === JSON.stringify([REPORT.what, REPORT.look, REPORT.email])
      && JSON.stringify(q1.options) === JSON.stringify([REPORT.choose, ...Object.values(REPORTED)]) && q1.chosen === "" && q1.placeholder && q1.textPlaceholder === REPORT.lookPlaceholder
      && q1.emailPlaceholder === REPORT.emailPlaceholder && q1.hint === REPORT.emailHint && q1.count === REPORT.count(0, 1000) && q1.send === REPORT.send && q1.problem === null
      && q1.heights.every((x) => x === 44) && q1.rows === 3 && q1.inside, { landed, q1 });
    for (const scheme of ["dark", "light"] as const) {
      await v1.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      await settled(() => reportSeen(v1), (r, before) => JSON.stringify(r) === JSON.stringify(before), 3000);
      writeFileSync(join(out, `web-report-375-${scheme}.png`), await v1.page.screenshot());
    }

    // sent with no reason chosen, then sent
    const said1 = "The Shop link asks for a bank login.";
    await input(v1.page).typeInto("#text", said1);
    const counting = await settled(() => reportSeen(v1), (r) => r?.count === REPORT.count(said1.length, 1000), 5000);
    const mails1 = here.stand.mail.length;
    await input(v1.page).clickOn('[data-ui="report-send"]');
    const q2 = await settled(() => reportSeen(v1), (r) => !!r?.problem, 10_000);
    check("sent with no reason chosen: \"Choose what is wrong with the page.\" under the choice, in the warning colour with the triangle, as the sheet draws it; said to assistive technology as the sign-in form says its own (the live region, the choice said to be wrong), the focus on it; what was typed kept; nothing kept and nobody emailed; the counter counted as it was typed",
      counting?.count === REPORT.count(said1.length, 1000) && q2?.problem?.text === REPORT.noReason && q2.problem.warn && q2.problem.triangle && q2.problem.under === "reason" && q2.said === REPORT.noReason
      && JSON.stringify(q2.invalid) === JSON.stringify(["reason"]) && q2.focus === "reason" && q2.text === said1 && (await reportsOf(k1.id)).length === 0 && here.stand.mail.length === mails1, { counting: counting?.count, q2 });
    writeFileSync(join(out, "web-report-no-reason-375.png"), await v1.page.screenshot());
    // a reason chosen, and an answer about something else: an address that is not one, sent past the
    // form's own check (a browser that does not check, or a request the page did not make)
    await choose(v1, "#reason", "phishing");
    await v1.page.call(`() => { document.querySelector('[data-ui="report-form"]').noValidate = true; }`);
    await input(v1.page).typeInto("#email", "not-an-address");
    await input(v1.page).clickOn('[data-ui="report-send"]');
    const q2b = await settled(() => reportSeen(v1), (r) => r?.problem?.under === "email", 10_000);
    check("a reason chosen, and an address that is not one: \"Enter an email address…\" under the address, as sign-in says it (the danger colour, the alert circle), the address said to be wrong; and the form as it was sent: the reason still chosen, the words and the address kept; nothing kept",
      q2b?.problem?.text === REPORT.badEmail && q2b.problem.error && q2b.problem.circle && !q2b.problem.triangle && q2b.chosen === "phishing" && q2b.text === said1 && q2b.email === "not-an-address"
      && JSON.stringify(q2b.invalid) === JSON.stringify(["email"]) && q2b.focus === "email" && (await reportsOf(k1.id)).length === 0, q2b);
    writeFileSync(join(out, "web-report-bad-address-375.png"), await v1.page.screenshot());
    await input(v1.page).typeInto("#email", "ana@example.com");
    await input(v1.page).clickOn('[data-ui="report-send"]');
    const q3 = await settled(() => reportSeen(v1), (r) => !!r?.thanks, 10_000);
    const kept1 = await reportsOf(k1.id), first = { reason: "phishing" as const, text: said1, email: "ana@example.com" }, sent1 = mailSince(mails1);
    check("sent: \"Thank you\", its sentence, and \"Back to …\" leading to the page's address; the report kept as it was typed, and nothing else; email 3 at the stand-in, to the founder's address, from Scena, with the words of sheet T and the reporter's words, and without the reporter's address",
      q3?.thanks?.title === REPORT.thanks && q3.thanks.text === REPORT.thanksText && q3.thanks.back === REPORT.back(kimHandle) && q3.thanks.href === publicUrl(kimHandle)
      && JSON.stringify(kept1.map((r) => [r.reason, r.text, r.email, r.closed])) === JSON.stringify([["phishing", said1, "ana@example.com", null]])
      && sent1.length === 1 && sent1[0]!.subject === email3(kimHandle, first, 1).subject && sent1[0]!.text === email3(kimHandle, first, 1).text && sent1[0]!.from === here.env.SCENA_EMAIL_FROM
      && sent1[0]!.text.includes(said1) && !JSON.stringify(sent1[0]).includes(first.email),
      { thanks: q3?.thanks, kept: kept1, sent: sent1 });
    writeFileSync(join(out, "web-report-thanks-375.png"), await v1.page.screenshot());
    const v1Cookies = await chrome.cookies(v1.context);
    await input(v1.page).clickOn('[data-ui="report-back"]');
    const backAt = await settled(() => v1.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === publicUrl(kimHandle), 15_000);
    const backFoot = await settled(() => v1.page.eval<Foot | null>(FOOT_NOW).catch(() => null), (f) => !!f, 10_000);
    check("back to the page: its address on the public host, and the page there; the visitor's browser holds no cookie, the app's or any other",
      backAt === publicUrl(kimHandle) && !!backFoot && v1Cookies.length === 0 && (await chrome.cookies(v1.context)).length === 0, { backAt, cookies: v1Cookies.map((c) => c.name) });
    // "Privacy" at the foot (item 12a), followed: the Worker sends it on to the app's Privacy page
    await input(v1.page).clickOn(`.foot a[href="https://${ADDRESS_PREFIX}privacy"]`);
    const toPrivacy = await settled(() => v1.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === `${origin}/privacy`, 15_000);
    const privacyTitle = await settled(() => titleOf(v1), (t) => t === "Privacy", 10_000);
    check("\"Privacy\" at the foot of a published page, followed: the Worker sends it on to the app's Privacy page, and the visitor's browser still holds no cookie",
      toPrivacy === `${origin}/privacy` && privacyTitle === "Privacy" && (await chrome.cookies(v1.context)).length === 0, { toPrivacy, privacyTitle });
    await v1.close();

    // at 1440 px, light and dark; then without JavaScript
    const wide = await person();
    await wide.page.goto(reportUrl);
    const looks: Record<string, ReportSeen | null> = {};
    for (const scheme of ["light", "dark"] as const) {
      await wide.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: scheme }] });
      looks[scheme] = await settled(() => reportSeen(wide), (r, before) => !!r?.send && JSON.stringify(r) === JSON.stringify(before), 5000);
      writeFileSync(join(out, `web-report-1440-${scheme}.png`), await wide.page.screenshot());
    }
    const asked = await fetch(reportUrl), askedHtml = await asked.text();
    check("at 1440 px, light and dark: the same page, its controls at the page's 40 px, nothing off the screen; the page is out of search indexes, and its answer sets no cookie",
      Object.values(looks).every((r) => r?.title === REPORT.title && r.heights.every((x) => x === 40) && r.inside) && asked.status === 200 && askedHtml.includes('<meta name="robots" content="noindex"/>') && !asked.headers.has("set-cookie"), looks);
    const reportFooter = await wide.page.eval<LegalLinks | null>(LEGAL_LINKS_NOW);
    check("the report page has the footer under its card, as every app page has (item 12a): Terms and Privacy, centred, in the third text colour, underlined", footerAsDrawn(reportFooter, false), reportFooter);
    const bare = await person(wide.context);
    await bare.page.send("Emulation.setScriptExecutionDisabled", { value: true });
    await bare.page.goto(reportUrl);
    await settled(() => reportSeen(bare), (r) => !!r?.send, 10_000);
    await input(bare.page).clickOn('[data-ui="report-send"]');
    const bare1 = await settled(() => reportSeen(bare), (r) => !!r?.problem, 10_000);
    const said2 = "Not the real shop.";
    await choose(bare, "#reason", "impersonation");
    await input(bare.page).typeInto("#text", said2);
    await bare.page.call(`() => { document.querySelector('[data-ui="report-form"]').noValidate = true; }`);
    await input(bare.page).typeInto("#email", "not-an-address");
    await input(bare.page).clickOn('[data-ui="report-send"]');
    const bareAgain = await settled(() => reportSeen(bare), (r) => r?.problem?.under === "email", 10_000);
    await input(bare.page).typeInto("#email", "");
    const mails2 = here.stand.mail.length;
    await input(bare.page).clickOn('[data-ui="report-send"]');
    const bare2 = await settled(() => reportSeen(bare), (r) => !!r?.thanks, 10_000);
    const kept2 = await reportsOf(k1.id), second = { reason: "impersonation" as const, text: said2, email: null }, sent2 = mailSince(mails2);
    check("without JavaScript, as the sign-in form works: sent with no reason, the page comes back with the problem under the choice; with a reason and an address that is not one, it comes back as it was sent (the reason chosen, the words, the address); sent, \"Thank you\"; the report kept, and email 3 counts it the second",
      bare1?.problem?.text === REPORT.noReason && bare1.problem.under === "reason" && bareAgain?.problem?.text === REPORT.badEmail && bareAgain.chosen === "impersonation" && bareAgain.text === said2 && bareAgain.email === "not-an-address"
      && bare2?.thanks?.title === REPORT.thanks && kept2.length === 2 && kept2[1]!.reason === "impersonation" && kept2[1]!.text === said2 && kept2[1]!.email === null
      && sent2.length === 1 && sent2[0]!.text === email3(kimHandle, second, 2).text && (await chrome.cookies(wide.context)).length === 0, { bare1: bare1?.problem, bareAgain, thanks: bare2?.thanks, kept: kept2, sent: sent2.length });
    await bare.page.send("Emulation.setScriptExecutionDisabled", { value: false });

    // an address with no live page: the app's "Page not found"
    const notLive = await Promise.all([`/report/no-such-${run}`, `/report/${kimHandle.toUpperCase()}`, "/report/x", `/report/${kimHandle}/more`, "/report/"].map(async (path) => {
      const r = await fetch(origin + path), html = await r.text();
      return { path, status: r.status, title: html.includes("<title>Page not found · Scena</title>"), noindex: html.includes('<meta name="robots" content="noindex"/>'), cookie: r.headers.has("set-cookie") };
    }));
    await wide.page.goto(`${origin}/report/no-such-${run}`);
    const notLiveSeen = await settled(() => titleOf(wide), (t) => t === "Page not found", 10_000);
    check("an address with no page live at it (none there, a handle that is not one, a path below one) is the app's \"Page not found\", 404, kept out of search indexes, setting no cookie",
      notLive.every((n) => n.status === 404 && n.title && n.noindex && !n.cookie) && notLiveSeen === "Page not found", { notLive, notLiveSeen });

    // ── /admin's "Reports", and its buttons ───────────────────────────────────────────────
    const adm = await counted(), admAddress = newAddress("td-admin");
    await toStudio(adm);
    await signIn(adm, admAddress);
    await flag(admAddress, true);
    const a1 = await toAdmin(adm, (a) => !!rowIn(a, "reports", k1.id));
    const kimRow = rowIn(a1, "reports", k1.id);
    const sections = await adm.page.eval<string[]>(`[...document.querySelectorAll("main section")].map((s) => s.dataset.ui)`);
    check("/admin (sheet R): \"Reports\" and \"Taken down\" above Activation, Pages and Pro under it (sheet AG), and Speed for visitors last (sheet AC); in \"Reports\" Kim's page first, the most recently reported: its address a link to the live page in a new tab, \"2 reports, the latest … ago\", the latest report's reason in bold and its words in quotes (it gave no address); the take-down's choice at \"Why it is taken down\" (the latest is no report of phishing), the four reasons, \"Take down\" dimmed, and \"Dismiss\"; the tally",
      JSON.stringify(sections) === JSON.stringify(["reports", "taken-down", "activation", "pages-pro", "speed"]) && a1?.reports.rows[0]?.page === k1.id && kimRow?.address === `${ADDRESS_PREFIX}${kimHandle}` && kimRow.href === publicUrl(kimHandle)
      && kimRow.target === "_blank" && kimRow.rel === "noopener noreferrer" && kimRow.icon && /^2 reports, the latest (under a minute|\d+ minutes?) ago$/.test(kimRow.when)
      && kimRow.said === `${REPORTED.impersonation}. "${said2}"` && kimRow.bold === `${REPORTED.impersonation}.` && kimRow.reason === "" && kimRow.label === ADMIN.chooseWhy
      && JSON.stringify(kimRow.options) === JSON.stringify([ADMIN.chooseWhy, ...Object.values(REASONS)]) && JSON.stringify(kimRow.buttons) === JSON.stringify([ADMIN.takeDown, ADMIN.dismiss]) && kimRow.dimmed
      && a1.reports.tally === ADMIN.pages(a1.reports.rows.length) && a1.reports.none === "", { sections, row: kimRow, tally: a1?.reports.tally });
    const adminLooks: Record<string, boolean> = {};
    for (const scheme of ["light", "dark"] as const) {
      await adm.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: scheme }] });
      adminLooks[`1440-${scheme}`] = !!(await settled(() => adminSeen(adm), (a, before) => !!a && JSON.stringify(a) === JSON.stringify(before), 3000))?.inside;
      writeFileSync(join(out, `web-admin-reports-1440-${scheme}.png`), await adm.page.screenshot());
    }
    await adm.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
    await adm.page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    adminLooks["375"] = !!(await settled(() => adminSeen(adm), (a, before) => !!a && JSON.stringify(a) === JSON.stringify(before), 3000))?.inside;
    writeFileSync(join(out, "web-admin-reports-375.png"), await adm.page.screenshot());
    await adm.page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    check("/admin with its two sections at 1440 px, light and dark, and at 375 px: nothing runs off the side", Object.values(adminLooks).every(Boolean), adminLooks);
    const adminFooter = await adm.page.eval<LegalLinks | null>(LEGAL_LINKS_NOW);
    check("/admin, for the admin, has the footer under its card, as every app page has (item 12a): Terms and Privacy, centred, in the third text colour, underlined", footerAsDrawn(adminFooter, false), adminFooter);

    // Take down with no reason chosen
    const mails3 = here.stand.mail.length;
    await press(adm, k1.id, "take-down");
    const a2 = await settled(() => adminSeen(adm), (a) => !!rowIn(a, "reports", k1.id)?.problem, 10_000);
    const r2 = rowIn(a2, "reports", k1.id);
    check("\"Take down\" pressed with no reason chosen: \"Choose why the page is taken down.\" under the choice, in the warning colour, said, the choice said to be wrong; nothing taken down, nobody emailed",
      r2?.problem === ADMIN.noReason && r2.warn && r2.invalid && r2.heard === ADMIN.noReason && (await stored(kimAddress)).status === "published" && here.stand.mail.length === mails3, r2);
    // pressed by someone who is not the admin: the flag taken off between the page and the press
    await choose(adm, `li[data-page="${k1.id}"] select`, "phishing");
    await flag(admAddress, false);
    await press(adm, k1.id, "take-down");
    const notAdmin1 = await settled(() => titleOf(adm), (t) => t === "Page not found", 10_000);
    const unchanged1 = { status: (await stored(kimAddress)).status, open: (await reportsOf(k1.id)).filter((r) => r.closed === null).length, mails: here.stand.mail.length };
    await flag(admAddress, true);

    // Take down, with a reason, in one tab; pressed again in another that still shows the report
    await toAdmin(adm, (a) => !!rowIn(a, "reports", k1.id));
    const adm2 = await person(adm.context);
    await toAdmin(adm2, (a) => !!rowIn(a, "reports", k1.id));
    await adm.page.send("Page.bringToFront");
    await choose(adm, `li[data-page="${k1.id}"] select`, "phishing");
    const mails4 = here.stand.mail.length;
    await press(adm, k1.id, "take-down");
    const a4 = await settled(() => adminSeen(adm), (a) => !rowIn(a, "reports", k1.id) && !!rowIn(a, "down", k1.id), 15_000);
    const kimDown = await downOf(k1.id), downRow = rowIn(a4, "down", k1.id), toKim = mailSince(mails4, kimAddress), closed = await reportsOf(k1.id);
    const email2 = EMAIL.held(kimHandle, "phishing");
    check("\"Take down\" with a reason, one press: the page down and held in the database; its owner's email 2 at the stand-in with the words of sheet T, once; its reports closed as taken down, the reporter's address gone and the words kept; the page off \"Reports\" and under \"Taken down\": its address (no link: it is not live), \"…, by you\", the reason and \"It cannot be published until you allow it.\", and \"Allow publishing again\"",
      kimDown?.by === "admin" && (kimDown as { reason?: string }).reason === "phishing" && (await stored(kimAddress)).live === null && toKim.length === 1 && toKim[0]!.subject === email2.subject && toKim[0]!.text === email2.text
      && JSON.stringify(closed.map((r) => [r.closed, r.email, r.text])) === JSON.stringify([["taken-down", null, said1], ["taken-down", null, said2]])
      && downRow?.address === `${ADDRESS_PREFIX}${kimHandle}` && downRow.href === null && downRow.when === ADMIN.when(kimDown!, Date.now()) && downRow.said === `${REASONS.phishing}. ${ADMIN.after(kimDown!)}`
      && downRow.bold === `${REASONS.phishing}.` && JSON.stringify(downRow.buttons) === JSON.stringify([ADMIN.allow]), { down: kimDown, row: downRow, sent: toKim.length, closed });
    writeFileSync(join(out, "web-admin-taken-down-1440.png"), await adm.page.screenshot());
    await adm2.page.send("Page.bringToFront");
    await choose(adm2, `li[data-page="${k1.id}"] select`, "spam");
    await press(adm2, k1.id, "take-down");
    const a5 = await settled(() => adminSeen(adm2), (a) => !rowIn(a, "reports", k1.id) && !!rowIn(a, "down", k1.id), 15_000);
    check("pressed again from another tab that still showed the report: nothing more (held for the first reason, nobody emailed again); that tab now shows the page under \"Taken down\"",
      !!rowIn(a5, "down", k1.id) && mailSince(mails4, kimAddress).length === 1 && ((await downOf(k1.id)) as { reason?: string } | null)?.reason === "phishing", { row: rowIn(a5, "down", k1.id) });
    const kimGone = atAddress(kimHandle, nothingHere);
    const reportGone = await fetch(reportUrl);
    await wide.page.goto(reportUrl);
    const goneSeen = await settled(() => titleOf(wide), (t) => t === "Page not found", 10_000);
    check("the page taken down is no page to report: its report page is the app's \"Page not found\", 404", reportGone.status === 404 && goneSeen === "Page not found", { status: reportGone.status, goneSeen });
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
    check("the held page's address shows \"Nothing here yet\" within the time the isolate keeps a pointer", nothingHere(kimAt), { status: kimAt.status });

    // ── another page reported, and dismissed; the buttons pressed by someone who is not the admin ─
    // Pia's page, live again: reported, for phishing, with an address given
    const v2 = await person();
    await v2.page.goto(`${origin}/report/${handle}`);
    await settled(() => reportSeen(v2), (r) => !!r?.send, 10_000);
    await choose(v2, "#reason", "phishing");
    await input(v2.page).typeInto("#email", "bo@example.com");
    await input(v2.page).clickOn('[data-ui="report-send"]');
    await settled(() => reportSeen(v2), (r) => !!r?.thanks, 10_000);
    const piaId = s3.id, piaChoice = `li[data-page="${piaId}"] select`;
    const p1 = rowIn(await toAdmin(adm, (a) => !!rowIn(a, "reports", piaId) && !!rowIn(a, "down", k1.id)), "reports", piaId);
    check("a report of phishing has \"Phishing or a scam\" chosen already (sheet R), and \"Take down\" is not dimmed",
      p1?.bold === `${REPORTED.phishing}.` && p1.reason === "phishing" && !p1.dimmed && p1.when.startsWith("1 report, "), p1);
    // set back to "Why it is taken down" and pressed: the answer says so, and the choice stays as it was sent
    await choose(adm, piaChoice, "");
    await press(adm, piaId, "take-down");
    const p2 = rowIn(await settled(() => adminSeen(adm), (a) => !!rowIn(a, "reports", piaId)?.problem, 10_000), "reports", piaId);
    check("a report of phishing set back to \"Why it is taken down\" and pressed: \"Choose why the page is taken down.\", and the choice as it was sent, at \"Why it is taken down\", not phishing again; \"Take down\" dimmed; nothing taken down",
      p2?.problem === ADMIN.noReason && p2.reason === "" && p2.dimmed && (await stored(piaAddress)).status === "published", p2);
    // another reason chosen, and an answer that it could not be done (Dismiss sent as no row sends it,
    // with no latest report: a request the page did not make): the choice stays as it was sent
    await choose(adm, piaChoice, "spam");
    await adm.page.call(`(choice) => { document.querySelector(choice).form.elements.namedItem("through").value = "0"; }`, piaChoice);
    await press(adm, piaId, "dismiss");
    const p3 = rowIn(await settled(() => adminSeen(adm), (a) => rowIn(a, "reports", piaId)?.heard === ADMIN.failed, 10_000), "reports", piaId);
    check("a reason chosen, and an answer that it could not be done just now: the studio's sentence in the row's message, and the choice as it was sent, at \"Spam\"; nothing dismissed",
      p3?.heard === ADMIN.failed && p3.problem === null && p3.reason === "spam" && !p3.dimmed && (await reportsOf(piaId)).at(-1)!.closed === null, p3);
    await toAdmin(adm, (a) => !!rowIn(a, "reports", piaId) && !!rowIn(a, "down", k1.id));
    await flag(admAddress, false);
    await press(adm, piaId, "dismiss");
    const notAdmin2 = await settled(() => titleOf(adm), (t) => t === "Page not found", 10_000);
    const piaOpen = (await reportsOf(piaId)).at(-1)!;
    await flag(admAddress, true);
    await toAdmin(adm, (a) => !!rowIn(a, "down", k1.id));
    await flag(admAddress, false);
    await press(adm, k1.id, "allow");
    const notAdmin3 = await settled(() => titleOf(adm), (t) => t === "Page not found", 10_000);
    const stillHeld = await downOf(k1.id);
    await flag(admAddress, true);
    check("each of /admin's three buttons pressed by someone who is not the admin (the flag taken off between the page and the press): the page loaded again and the app's \"Page not found\", as /admin answers them, and nothing changed: Take down took nothing down and emailed nobody, Dismiss closed nothing, Allow publishing again lifted no hold",
      notAdmin1 === "Page not found" && unchanged1.status === "published" && unchanged1.open === 2 && unchanged1.mails === mails3
      && notAdmin2 === "Page not found" && piaOpen.closed === null && piaOpen.email === "bo@example.com" && notAdmin3 === "Page not found" && stillHeld?.by === "admin",
      { notAdmin1, unchanged1, notAdmin2, piaOpen, notAdmin3, stillHeld: stillHeld?.by });
    // Dismiss, without JavaScript
    const bareAdmin = await person(adm.context);
    await bareAdmin.page.send("Emulation.setScriptExecutionDisabled", { value: true });
    await toAdmin(bareAdmin, (a) => !!rowIn(a, "reports", piaId));
    await press(bareAdmin, piaId, "dismiss");
    const a7 = await settled(() => adminSeen(bareAdmin), (a) => !!a && !rowIn(a, "reports", piaId), 10_000);
    const piaReport = (await reportsOf(piaId)).at(-1)!, piaAt = await here.ask(`/${handle}`);
    check("\"Dismiss\", without JavaScript: the page's report closed as dismissed, the reporter's address gone and the reason kept; the page off \"Reports\" and still live, nothing else changed",
      !!a7 && !rowIn(a7, "reports", piaId) && piaReport.closed === "dismissed" && piaReport.email === null && piaReport.reason === "phishing" && (await stored(piaAddress)).status === "published" && piaAt.status === 200,
      { report: piaReport, at: piaAt.status });

    // allowed again, by its button: the hold goes, and the owner publishes
    await adm.page.send("Page.bringToFront");
    await toAdmin(adm, (a) => !!rowIn(a, "down", k1.id));
    await press(adm, k1.id, "allow");
    const a8 = await settled(() => adminSeen(adm), (a) => !!a && !rowIn(a, "down", k1.id), 10_000);
    const free = await lookUntil(kim, async () => ({ strip: await strip(kim), off: await off(kim), hint: await hint(kim) }), (s) => s.strip === null && s.off?.off === false);
    const republished = await publishFromStudio(kim);
    await closeShown(kim);
    const kimBack = await atAddress(kimHandle, (a) => a.status === 200);
    check("\"Allow publishing again\": the page off \"Taken down\"; the strip goes, the hint says \"Not published.\", Publish is on; published, the page is live at its address",
      !!a8 && !rowIn(a8, "down", k1.id) && (await downOf(k1.id)) === null && free.strip === null && free.off?.disabled === false && free.hint === HINT.unpublished && republished?.kind === "live-dialog"
      && (await stored(kimAddress)).status === "published" && kimBack.status === 200, { free, dialog: republished?.kind, at: kimBack.status });
    // each section lists what the database has, and says so in one line when it has nothing
    const [open] = await sql<{ n: number }[]>`select count(distinct page_id)::int as n from reports where closed_at is null`;
    const [held] = await sql<{ n: number }[]>`select count(*)::int as n from pages where taken_down is not null and handle is not null`;
    check("/admin's sections list every page with open reports and every page taken down that the database has, and a section with none says so in one line",
      a8!.reports.rows.length === open!.n && a8!.down.rows.length === held!.n && (a8!.reports.none === (open!.n === 0 ? ADMIN.noReports : "")) && (a8!.down.none === (held!.n === 0 ? ADMIN.noneDown : "")),
      { reports: a8!.reports.rows.length, open: open!.n, down: a8!.down.rows.length, held: held!.n, none: [a8!.reports.none, a8!.down.none] });

    // ── the counts (item 17): a page's view and click, from Chrome through the Worker to the database ─
    // A visitor's phone opens a published page and follows one of its links. The Worker logs each data
    // point it writes, which is how a check sees what Analytics Engine was given (Wrangler's local
    // binding keeps none); the stand-in for the SQL API is given those points as written on the last
    // day a run may count, and the job, that day named, counts them into the database; run again, by
    // the day named and as the night's run, it leaves the rows as they were.
    const countHandle = `tc-${run}`;
    const { p: countOwner, address: countAddress } = await publisher("td-count", countHandle);
    const countPage = (await stored(countAddress)).id;
    const logFrom = here.edge.logs().length;
    const linesOfPage = () => Promise.resolve(pointsLogged(here.edge.logs().slice(logFrom)).filter((l) => (JSON.parse(l) as { indexes: string[] }).indexes[0] === countPage));
    const visitor = await visit(publicUrl(countHandle), { asBrowser: true });
    await settled(linesOfPage, (l) => l.length > 0, 10_000);
    // once the page has drawn its largest part, a drawing tapped, and its panel's link followed
    await lcpSeen(visitor.page);
    const drawing = await visitor.page.call<[number, number] | null>(`(slot) => { const o = [...document.querySelectorAll(".obj")].find((x) => x.getAttribute("data-k") === slot); if (!o) return null; o.scrollIntoView({ block: "center" }); const r = o.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, "newsletter");
    if (drawing) await visitor.page.click(drawing[0], drawing[1]);
    await settled(() => visitor.page.call<boolean>(`() => !document.getElementById("tb").hidden`), (open) => open, 5000);
    // hidden and shown again, as a tab put behind another and brought back: the load's times go then,
    // with the visitor's agent, a point of the times' own dataset (item 19b)
    for (const hidden of [true, false]) await hide(visitor.page, hidden);
    const timesOfPage = () => Promise.resolve(pointsLogged(here.edge.logs().slice(logFrom), "doubles").filter((l) => (JSON.parse(l) as { indexes: string[] }).indexes[0] === countPage));
    const timed = await settled(timesOfPage, (l) => l.length > 0, 10_000);
    const followed = await visitor.page.call<{ at: [number, number]; href: string }>(`() => { const b = document.getElementById("tbtn"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { at: [r.x + r.width / 2, r.y + r.height / 2], href: b.href }; }`);
    await visitor.page.click(followed.at[0], followed.at[1]);
    const arrivedAt = await settled(() => visitor.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === followed.href, 10_000);
    const lines = await settled(linesOfPage, (l) => l.length > 1, 10_000);
    const ua = await visitor.page.call<string>(`() => navigator.userAgent`);
    await visitor.close();
    const point = (kind: string, slot: string, device: string) => JSON.stringify({ indexes: [countPage], blobs: [countPage, kind, slot, "", device, "US"] });
    check("a published page opened by a visitor's phone, and one of its links followed: the Worker writes its view and its click, each one data point of the page, as the plan's six blobs (Miniflare's country, \"US\")",
      !!drawing && arrivedAt === followed.href && !ua.includes("Headless") && JSON.stringify(lines) === JSON.stringify([point("view", "", "phone"), point("click", "newsletter", "")]), { lines, arrivedAt, href: followed.href });
    const times = timed.map((l) => JSON.parse(l) as { indexes: string[]; doubles: number[] });
    check("and, hidden after its drawing was tapped, its load's times, once: one data point of the times' own dataset, the page its index, its LCP and its INP its two doubles in whole milliseconds, and nothing else, not the country",
      times.length === 1 && Object.keys(times[0]!).join() === "indexes,doubles" && times[0]!.indexes.join() === countPage && times[0]!.doubles.length === 2
      && times[0]!.doubles.every((d) => Number.isInteger(d) && d >= 0) && times[0]!.doubles[0]! > 0 && !timed[0]!.includes("US"), timed);
    const day = countable(Date.now()).last, written = new Date(`${day}T12:00:00Z`);
    here.stand.points.push(...lines.map((l) => ({ at: written, ...(JSON.parse(l) as { indexes: string[]; blobs: string[] }) })));
    // the load's times too, in their own dataset, the same day: the counts below are as they would be without them
    here.stand.speed.push(...timed.map((l) => ({ at: written, ...(JSON.parse(l) as { indexes: string[]; doubles: number[] }) })));
    const countsOf = async () => [...await sql<{ day: string; slot: string; device: string; referrer: string; count: number }[]>`
      select day::text, slot_id as slot, device, referrer_host as referrer, count::int from page_stats_daily where page_id = ${countPage} order by day, slot_id, device, referrer_host`];
    const countDay = (authorization?: string) => fetch(`${origin}/nightly?day=${day}`, { headers: { ...CRON, ...(authorization ? { authorization } : {}) } });
    const unasked = await countDay(), unaskedPage = await unasked.text(), noneYet = await countsOf();
    const countStarted = Date.now(), byDay = await countDay(`Bearer ${secret}`), byDaySaid = await byDay.json() as unknown, countTook = Date.now() - countStarted;
    const rows = await countsOf(), expected = [{ day, slot: "", device: "phone", referrer: "", count: 1 }, { day, slot: "newsletter", device: "", referrer: "", count: 1 }];
    check("the job with the day named and no secret answers as an address with nothing at it, and counts nothing; with it, the day's counts are in the database: the view by its device, the click by its link, one each, and its answer names no page",
      unasked.status === 404 && /<h1[^>]*>Page not found<\/h1>/.test(unaskedPage) && noneYet.length === 0 && byDay.status === 200
      && JSON.stringify(byDaySaid) === JSON.stringify({ counts: { days: 1, waiting: 0 } }) && JSON.stringify(rows) === JSON.stringify(expected), { unasked: unasked.status, noneYet, byDay: byDay.status, byDaySaid, rows });
    console.log(`NOTE  the job counting one day over the stack's pages ever published: ${countTook} ms`);
    const recounted = await countDay(`Bearer ${secret}`), night = await job(), nightSaid = await night.json() as { counts?: unknown };
    const after = await countsOf();
    check("run again, the day named and then as the night's run: each answers 200 with its numbers, and the day's counts are as they were",
      recounted.status === 200 && night.status === 200 && !!nightSaid.counts && JSON.stringify(after) === JSON.stringify(expected), { recounted: recounted.status, night: night.status, counts: nightSaid.counts, after });

    // ── the stats page (item 18): this account's, and a Pro account's (tools/stats-checks.ts) ─
    console.log("NOTE  the stats page: Free and Pro, the numbers against the rollup's, the table, the readout");
    const statsStarted = Date.now();
    await statsChecks({
      origin, check, out, h, stand: here.stand, countDay: (d) => fetch(`${origin}/nightly?day=${d}`, { headers: { ...CRON, authorization: `Bearer ${secret}` } }),
      free: { person: countOwner, pageId: countPage }, day, quiet: { person: kim, handle: kimHandle },
      // an account on Pro by its subscription's row, as the way back from Stripe writes it (item 20; tools/pro-checks.ts pays at the stand-in)
      publishPro: async (handle, before) => {
        const { p, address } = await publisher("td-pro", handle, undefined, { before });
        const s = await stored(address);
        await noteSubscription(h.db, s.user, { customer: `cus_td${run}`, subscription: `sub_td${run}`, plan: "pro", every: "year", status: "active", paidUntil: new Date(Date.now() + 365 * 86_400_000), cancelling: false });
        return { person: p, pageId: s.id };
      },
    });
    console.log(`NOTE  the stats page's checks took ${Math.round((Date.now() - statsStarted) / 1000)} s`);

    // ── /admin's speed for visitors (item 19b): from the visit's times and the check's own (tools/speed-checks.ts) ─
    const speedStarted = Date.now();
    if (times[0]) await speedChecks({ origin, check, out, admin: adm, stand: here.stand, visited: times[0] });
    else check("/admin's speed for visitors: its checks go on from the visit's times, which did not come", false);
    console.log(`NOTE  the speed for visitors' checks took ${Math.round((Date.now() - speedStarted) / 1000)} s`);

    // ── /admin's two lists cut, and its answer to anyone else (issue 116; tools/admin-list-checks.ts) ─
    const listsStarted = Date.now();
    const cookie = async () => (await chrome.cookies(adm.context)).filter((c) => c.name.startsWith("scena-auth")).map((c) => `${c.name}=${c.value}`).join("; ");
    await adminListChecks({ origin, check, out, sql, admin: { page: adm.page, keys: adm.keys, cookie }, flag: (on) => flag(admAddress, on) });
    console.log(`NOTE  the checks of /admin's lists took ${Math.round((Date.now() - listsStarted) / 1000)} s`);

    // ── /favicon.ico: the app's icon, for who asks without a page's <link> ────────────────────────
    // Chrome among them, at times, on the two report pages above with no live page: such a page is
    // drawn again by its script (Next.js's error shell), which empties the head, and when the load ends
    // before the last piece of the page has brought its icon back, Chrome asks for /favicon.ico
    const [ico, svg] = await Promise.all(["/favicon.ico", "/icon.svg"].map(async (path) => {
      const r = await fetch(origin + path, { redirect: "manual" });
      return { status: r.status, type: r.headers.get("content-type"), caching: r.headers.get("cache-control"), policy: r.headers.get("content-security-policy"), body: Buffer.from(await r.arrayBuffer()).toString("latin1") };
    }));
    check("/favicon.ico answers with the app's own icon: 200, an SVG, and its type, its caching and its bytes are /icon.svg's, and no policy, as with a file",
      ico!.status === 200 && ico!.type === "image/svg+xml" && ico!.policy === null && ico!.body.startsWith("<svg ") && JSON.stringify(ico) === JSON.stringify(svg), { ico: { ...ico, body: ico!.body.slice(0, 80) }, svg: { ...svg, body: svg!.body.slice(0, 80) } });

    // an address that only begins as the icon's does has nothing at it: a document, so under the policy (proxy.ts)
    const beside = await Promise.all(["/icon.svgx", "/icon.svg/foo", "/favicon.icon"].map(async (path) => {
      const r = await fetch(origin + path, { redirect: "manual" });
      return { path, status: r.status, policy: r.headers.get("content-security-policy")?.includes("default-src 'none'") ?? false, title: /<h1[^>]*>Page not found<\/h1>/.test(await r.text()) };
    }));
    check("an address that only begins as the icon's does is the app's \"Page not found\", under the page policy: /icon.svgx, /icon.svg/foo and /favicon.icon",
      beside.every((b) => b.status === 404 && b.policy && b.title), beside);

    // What these checks ask for themselves: two report pages with no live page, and three buttons
    // pressed by someone who is not the admin, each a press the server knows no action for (409), as
    // at an address with nothing at it, and the page loaded again. Anything else is an error, a
    // missing icon among them.
    const failed = (status: string, path: string) => `error: Failed to load resource: the server responded with a status of ${status} ${origin}${path}`;
    const afterPress = [failed("409 (Conflict)", "/admin"), "UnrecognizedActionError", failed("404 (Not Found)", "/admin")];
    const meant = [failed("404 (Not Found)", `/report/no-such-${run}`), failed("404 (Not Found)", `/report/${kimHandle}`), ...afterPress, ...afterPress, ...afterPress];
    const logged = errors().map((l) => (l.startsWith("console.error: UnrecognizedActionError: ") ? "UnrecognizedActionError" : l));
    check("no page of these checks logged an error, but for the \"Page not found\" each asked for itself, by its address: two report pages, and /admin after each of three presses refused",
      JSON.stringify(logged.toSorted()) === JSON.stringify(meant.toSorted()), { logged: logged.map((l) => l.slice(0, 200)) });
  } finally {
    await done();
  }
}
