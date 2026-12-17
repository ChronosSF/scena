// The checks of tools/verify-web.ts for Gate 1's numbers (item 23b, issue 55, sheet AG;
// docs/adr/0024-gate-numbers.md): the list of people waiting to publish their own drawings, offered in
// the studio's strip, on the server the other checks use; and /admin's "Pages and Pro" and the one
// question, on a server and a database of these checks' own (the numbers are every page's and every
// account's, and the stack's database keeps those of every run before: a database of its own holds the
// numbers these checks put there, and no account of another run is due the question). Email goes to the
// local stand-in for Resend (tools/outside.ts); nothing reaches Resend. Checks wait for state, never for
// time, but where they say what they give a strip that should not come.
//
// In order: a visitor on drawings of their own, once they have changed something, has the list's
// strip in the sign-in strip's place, and signs in from it, back to the studio, where the offer is;
// "Tell me when it can" by the pointer, the account on the list and no other; the next opening without
// a strip; the account page's way off the list; the offer again, joined and left by the keyboard;
// closed, and offered again at the next opening; the join, sent again by hand naming another account,
// puts that account on nothing; signed in on an untouched empty canvas, no strip until a drawing is
// added; a ready-made scene with no strip of the list, signed in and not. Then,
// on the checks' own server: /admin with sheet AG's numbers (met and missed, each with its mark), at
// 375 px and dark; "None yet" and fewer than 30 answers; the numbers not read; the nightly job asking
// the one account due, once, the email at the stand-in to the letter, the 29 days' not asked; the link
// opened, nothing recorded; a press, "Thank you.", /admin's share moved; the answer changed, by the
// keyboard and without JavaScript; a made-up key, a key of the wrong shape and the key of an account
// deleted, each the same page, drawn by the server; no cookie, out of search indexes; axe on each state; and no
// error logged in a browser, nor an address in the server's log.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, disconnect, deleteAccount, accountToDelete, gateNumbers, type Database } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { migrate } from "../packages/db/src/migrate.ts";
import type { Fact } from "../apps/web/activation/funnel.ts";
import { BAR } from "../apps/web/drafts/messages.ts";
import { LIST, QUESTION } from "../apps/web/gate/messages.ts";
import { PAGES, pagesView } from "../apps/web/gate/numbers.ts";
import { questionEmail } from "../apps/web/gate/question.ts";
import { keyHashOf, newKey } from "../apps/web/link-key.ts";
import { BIO_HOSTS } from "../apps/web/stats/view.ts";
import { axeLooks, keys, LOOKS, look, type AxeFinding } from "./a11y.ts";
import { accountPeople } from "./autosave-checks.ts";
import { sleep } from "./cdp.ts";
import { settled } from "./checks.ts";
import type { PipelineRun } from "./pipeline-checks.ts";
import { appEnv } from "./stack.ts";
import { serveWeb } from "./web-server.ts";

/** The checks' own server's port: beside verify-web's (3190) and the one with no sign-in (tools/try-checks.ts). */
const GATE_PORT = 3192;

/** The studio's strip as a person sees it: its first sentence and all its words, its control and whether it is quiet, where a link leads, its X, its icon, and whether it is whole on the screen. */
interface Strip { lead: string; words: string; action: string; ui: string; ghost: boolean; href: string | null; hide: boolean; icon: string; inside: boolean }
const STRIP_NOW = `(() => { const n = document.querySelector('[data-ui="notice"]'); if (!n) return null; const w = n.querySelector(".notice-words"), a = n.querySelector(':scope > [data-ui^="list-"], :scope > [data-ui^="bar-"]'), icon = n.querySelector(":scope > svg");
  return { lead: (w.querySelector("b") || {}).textContent || "", words: w.innerText, action: a ? a.textContent : "", ui: a ? a.dataset.ui : "", ghost: !!a && a.classList.contains("btn-ghost"), href: a ? a.getAttribute("href") : null,
    hide: !!n.querySelector('[data-ui="notice-hide"]'), icon: icon ? [...icon.classList].filter((c) => c !== "lucide").join(" ") : "",
    inside: document.documentElement.scrollWidth <= innerWidth && [...n.children].every((c) => { const b = c.getBoundingClientRect(); return b.left >= -0.5 && b.right <= innerWidth + 0.5; }) }; })()`;

/** "Pages and Pro" as the admin sees it: its heading, tally, sentences and problem, each fact with its quiet line and its mark and colour, where they stand, and whether anything runs off the side. */
interface Section {
  heading: string; tally: string; about: string; note: string; message: string; between: boolean; inside: boolean;
  facts: { title: string; value: string; of: string | null; target: string; mark: string; tone: string; top: number }[];
}
const SECTION_NOW = `(() => { const s = document.querySelector('[data-ui="pages-pro"]'); if (!s) return null;
  const colour = (v) => { const e = document.createElement("span"); e.style.color = v; s.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
  const warn = colour("var(--ui-warn)"), ok = colour("var(--ui-ok)"), text2 = colour("var(--ui-text-2)");
  const t = (sel) => (s.querySelector(sel) || {}).textContent || "";
  const order = [...document.querySelectorAll("main section")].map((x) => x.dataset.ui), at = order.indexOf("pages-pro");
  return { heading: t("h2"), tally: t('[data-ui="tally"]'), about: t('[data-ui="pages-about"]'), note: t('[data-ui="pages-note"]'), message: t('[data-ui="message"]'),
    between: order[at - 1] === "activation" && order[at + 1] === "speed",
    inside: document.documentElement.scrollWidth <= innerWidth && [...s.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }),
    facts: [...s.querySelectorAll('[data-ui="pages-fact"]')].map((f) => { const line = f.lastElementChild, icon = line.querySelector("svg"), of = f.querySelector('[data-ui="fact-of"]');
      return { title: f.children[0].textContent, value: f.children[1].textContent, of: of ? of.textContent : null, target: line.textContent,
        mark: line.querySelector("svg.lucide-triangle-alert") ? "triangle" : line.querySelector("svg.lucide-check") ? "tick" : icon ? "other" : "none",
        tone: getComputedStyle(line).color === warn ? "warn" : icon && getComputedStyle(icon).color === ok && getComputedStyle(line).color === text2 ? "ok" : "quiet", top: Math.round(f.getBoundingClientRect().top) }; }) }; })()`;

/** The question's page as anyone sees it: its title, its sentence, its three buttons and whether they stand one under another at the card's width, and where the focus is. */
interface Asked { title: string; lead: string; buttons: string[]; stacked: boolean; focus: string }
const ASKED_NOW = `(() => { const card = document.querySelector("main > div:nth-of-type(1)"), h = document.querySelector("main h1"); if (!h) return null;
  const b = [...document.querySelectorAll('[data-ui="question-form"] button')], form = document.querySelector('[data-ui="question-form"]'), fr = form && form.getBoundingClientRect();
  return { title: h.textContent, lead: (document.querySelector("main h1 + p") || {}).textContent || "", buttons: b.map((x) => x.textContent),
    stacked: b.length === 3 && b.every((x, i) => { const r = x.getBoundingClientRect(); return Math.abs(r.width - fr.width) < 1 && (i === 0 || r.top > b[i - 1].getBoundingClientRect().bottom); }),
    focus: (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.ui) || "" }; })()`;

/** A fact as SECTION_NOW reads it, from what the page is given (gate/numbers.ts): its mark and colour by whether it is met. */
const asShown = (f: Fact) => ({ title: f.title, value: f.value, of: f.of ?? null, target: f.target, mark: f.met === null ? "none" : f.met ? "tick" : "triangle", tone: f.met === null ? "quiet" : f.met ? "ok" : "warn" });

/** Sheet AG's numbers: 412 published, 150 online for 30 days, 57 of them in a bio and 9 on Pro, 21 paying, 37 waiting, 35 answers of which 15 "very disappointed". */
const SHEET = { published: 412, online: 150, inBio: 57, onPro: 9, paying: 21, waiting: 37, answers: 35, very: 15 } as const;

/**
 * Accounts with a page each, published `days` ago (its first revision, as written then), in one
 * statement each, as many as `n`: addresses and addresses' handles `${tag}-1` on. The revisions are
 * written as a publish writes them, but no file: nothing serves these pages, and nothing here asks for one.
 */
export async function seed(sql: Database["$client"], tag: string, n: number, days: number): Promise<{ user: string; page: string }[]> {
  const draft = JSON.stringify(PIA_PAGE);
  await sql`with u as (insert into users (id, email) select gen_random_uuid(), ${tag} || '-' || i || '@example.com' from generate_series(1, ${n}::int) i returning id, email),
    p as (insert into pages (user_id, handle, draft) select u.id, split_part(u.email, '@', 1), jsonb_set(${draft}::jsonb, '{handle}', to_jsonb(split_part(u.email, '@', 1))) from u returning id, user_id)
    insert into page_revisions (page_id, number, work, scene_id, scene_version, document, published_at, published_by, html_sha256)
    select p.id, 1, 1, 'desk', ${PIA_PAGE.scene.version}, ${draft}::jsonb, now() - make_interval(secs => ${days * 86_400}), p.user_id, repeat('a', 64) from p`;
  return [...await sql<{ user: string; page: string }[]>`update pages set status = 'published', published_revision_id = r.id from page_revisions r
    where r.page_id = pages.id and r.number = 1 and pages.status = 'draft' and pages.handle like ${`${tag}-%`} returning pages.user_id::text as user, pages.id::text as page`];
}

/** Moves every first revision `days` back, by the database's clock: a revision is never changed, for the tables' owner too (migrations/0009), so the trigger is passed over in this one transaction alone. */
const firstPublished = (sql: Database["$client"], days: number, where: string[] | null = null) => sql.begin(async (tx) => {
  await tx`set local session_replication_role = replica`;
  if (where) await tx`update page_revisions set published_at = now() - make_interval(secs => ${days * 86_400}) where page_id = any(${where}::uuid[])`;
  else await tx`update page_revisions set published_at = now() - make_interval(secs => ${days * 86_400})`;
});

/**
 * Sheet AG's numbers, put into an empty database: 150 accounts whose pages are online for 30 days
 * (40 days ago), 57 of them with a view from Instagram's link yesterday, counted; 9 of them on Pro; each
 * asked the question, 35 of them answered, 15 "very disappointed"; and 262 accounts whose pages went
 * online three days ago, 12 of them on Pro and 37 on the list.
 */
export async function seedSheet(sql: Database["$client"]): Promise<void> {
  const online = await seed(sql, "on", SHEET.online, 40), young = await seed(sql, "young", SHEET.published - SHEET.online, 3);
  const ids = (rows: { user: string; page: string }[], key: "user" | "page") => rows.map((r) => r[key]);
  await sql`insert into page_stats_days (day) values (current_date - 1) on conflict do nothing`;
  await sql`insert into page_stats_daily (page_id, day, slot_id, device, referrer_host, count) select unnest(${ids(online.slice(0, SHEET.inBio), "page")}::uuid[]), current_date - 1, '', 'phone', 'l.instagram.com', 3`;
  const paying = [...ids(online.slice(0, SHEET.onPro), "user"), ...ids(young.slice(0, SHEET.paying - SHEET.onPro), "user")];
  await sql`insert into subscriptions (user_id, stripe_customer_id, stripe_subscription_id, plan, every, status, current_period_end)
    select u, 'cus_G' || n, 'sub_G' || n, 'pro', 'year', 'active', now() + interval '300 days' from unnest(${paying}::uuid[]) with ordinality as t(u, n)`;
  await sql`update users set waiting_since = now() where id = any(${ids(young.slice(-SHEET.waiting), "user")}::uuid[])`;
  // every account online asked (so that none is due), its key's hash made from its id; the first 35 answered, the first 15 of them "very"
  await sql`insert into questions (user_id, key_sha256, sent_at, answer, answered_at)
    select u, encode(sha256(convert_to(u::text, 'UTF8')), 'hex'), now() - interval '5 days',
      case when n <= ${SHEET.very} then 'very'::question_answer when n <= ${SHEET.answers} then 'not'::question_answer end,
      case when n <= ${SHEET.answers} then now() - interval '4 days' end
    from unnest(${ids(online, "user")}::uuid[]) with ordinality as t(u, n)`;
}

/**
 * A database of these checks' own on the stack's Postgres, migrated, removed afterwards; and the
 * build served again on it, with sign-in against the stack, email at the stand-in for Resend (of the
 * stand-ins' variables, `stand`), and the job's secret, nothing else of the stand-ins but the
 * variables named in `also` (publishing's, for tools/onboard-checks.ts): no counting, no billing.
 * tools/design-shots.ts takes its pictures on one too.
 */
export async function ownServer(stack: PipelineRun["stack"], stand: Record<string, string>, secret: string, port = GATE_PORT, also: readonly string[] = []) {
  const admin = connect(stack.dbUrl, { max: 1 }).$client, name = `scena_gate_${Date.now()}`;
  await admin`create database ${admin(name)}`;
  const url = new URL(stack.dbUrl);
  url.pathname = `/${name}`;
  const db = connect(url.toString(), { max: 2 });
  await migrate(db);
  const origin = `http://localhost:${port}`;
  // every stand-in's variable named, and left empty but email's: whatever the shell has set is replaced
  const none = Object.fromEntries(Object.keys(stand).map((k) => [k, ""]));
  const email = Object.fromEntries(["SCENA_RESEND_API_KEY", "SCENA_EMAIL_FROM", "SCENA_EMAIL_REPLY_TO", "SCENA_RESEND_URL", ...also].map((k) => [k, stand[k]!]));
  let server: Awaited<ReturnType<typeof serveWeb>> | null = null;
  try {
    server = await serveWeb(port, { ...appEnv(stack, origin), DATABASE_URL: url.toString(), SCENA_GOOGLE_SIGN_IN: "off", ...none, ...email, CRON_SECRET: secret });
  } catch (e) {
    await disconnect(db);
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin.end();
    throw e;
  }
  const close = async () => {
    server?.stop();
    await disconnect(db);
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin.end();
  };
  return { db, sql: db.$client, origin, server, close };
}

export async function gateChecks({ chrome, origin, stack, check, out, here, secret }: PipelineRun & { secret: string }): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof h.person>>;
  const evidence = join(out, "item-23b-evidence");
  mkdirSync(evidence, { recursive: true });
  const found: Record<string, AxeFinding[]> = {};
  const strip = (p: Person) => p.page.eval<Strip | null>(STRIP_NOW);
  const shot = async (p: Person, name: string) => { await p.page.send("Page.bringToFront"); writeFileSync(join(evidence, name), await p.page.screenshot()); };
  const listed = async (email: string) => { const since = (await h.sql<{ since: string | null }[]>`select waiting_since::text as since from users where email = ${email}`)[0]?.since; return since ? new Date(since) : null; };
  /** The studio opened again, once it has said which work is open (the indicator), and given a strip that should not come the time to. */
  const reopened = async (p: Person, state: string) => { await h.toStudio(p); await h.indicatorAt(p, state); await sleep(800); return strip(p); };

  // ── a visitor on drawings of their own: the list's strip in the sign-in strip's place ──────────────
  const lia = await h.counted(), liaAddress = h.newAddress("list-lia");
  await h.toStudio(lia);
  await sleep(800); // not a wait for something to happen: time for a strip that should not come before a change
  const beforeChange = await strip(lia);
  await lia.keys.typeInto('#inspector [name="display-name"]', "Lia");
  await h.pressBeside(lia);
  const visiting = await settled(() => strip(lia), (s) => !!s, 5000);
  check("a visitor on drawings of their own (the empty canvas), once they have changed something: the list's strip in the sign-in strip's place, with its bell, sheet AG's words, \"Sign in\" back to the studio, and its X; none before the change",
    beforeChange === null && visiting?.lead === LIST.lead && visiting.words === `${LIST.lead} ${LIST.signInText}` && visiting.action === LIST.signIn && visiting.ui === "list-sign-in" && !visiting.ghost
    && visiting.href === "/sign-in?next=%2Fstudio" && visiting.hide && visiting.icon.includes("lucide-bell") && visiting.inside, { beforeChange, visiting });
  await shot(lia, "studio-list-sign-in.png");
  await axeLooks(lia.page, "web studio list sign-in", found);

  // signed in from it: back to the studio, where the offer is
  await h.signIn(lia, liaAddress, '[data-ui="list-sign-in"]');
  const offer = await settled(() => strip(lia), (s) => s?.ui === "list-join", 10_000);
  check("signed in from it, back to the studio on the same drawings: the offer, with its bell, \"A page on your own drawings cannot be published yet. We can email you when it can.\", \"Tell me when it can\" and its X; not yet on the list",
    offer?.words === `${LIST.lead} ${LIST.text}` && offer.action === LIST.join && !offer.ghost && offer.hide && offer.icon.includes("lucide-bell") && offer.inside && (await listed(liaAddress)) === null && (await h.where(lia)) === "/studio",
    offer);
  await shot(lia, "studio-list-offer.png");
  await axeLooks(lia.page, "web studio list offer", found);

  // ── "Tell me when it can", by the pointer ──────────────────────────────────────────────────────
  const bo = await h.counted(), boAddress = h.newAddress("list-bo");
  await h.toStudio(bo);
  await h.signIn(bo, boAddress);
  await h.indicatorAt(bo, "own-scene");
  await lia.page.eval(`(() => { window.__heard = []; new MutationObserver(() => { const t = document.getElementById("announce").textContent; if (t) window.__heard.push(t); }).observe(document.getElementById("announce"), { childList: true, characterData: true, subtree: true }); })()`);
  await lia.keys.clickOn('[data-ui="list-join"]');
  const joined = await settled(() => strip(lia), (s) => s?.ui === "list-leave", 10_000);
  const heard = await settled(() => h.heard(lia), (said) => said.some((t) => t.startsWith(LIST.joined)), 3000);
  const since = await listed(liaAddress);
  check("\"Tell me when it can\" by the pointer: \"You are on the list. We will email <her address> when a page on your own drawings can be published.\", a check for its icon, \"Leave the list\" quiet, its X, said once; on the list since now, she alone (Bo, signed in too, is not)",
    joined?.words === `${LIST.joined} ${LIST.joinedText(liaAddress)}` && joined.action === LIST.leave && joined.ghost && joined.hide && joined.icon.includes("lucide-check") && joined.inside
    && heard.filter((t) => t === `${LIST.joined} ${LIST.joinedText(liaAddress)}`).length === 1 && !!since && Math.abs(since.getTime() - Date.now()) < 120_000 && (await listed(boAddress)) === null, { joined, heard, since });
  await shot(lia, "studio-list-joined.png");
  await axeLooks(lia.page, "web studio list joined", found);

  // the next opening, on the list: no strip
  const onList = await reopened(lia, "own-scene");
  check("opened again on the list: no strip", onList === null, onList);

  // ── the account page: on the list, and the way off it ────────────────────────────────────────────
  await lia.page.goto(`${origin}/account`);
  const line = await settled(() => lia.page.eval<string | null>(`(document.querySelector('[data-ui="account-list"]') || {}).innerText || null`), (l) => !!l, 10_000);
  await shot(lia, "account-list.png");
  await axeLooks(lia.page, "web account list", found);
  await lia.keys.clickOn('[data-ui="list-leave-here"]');
  const offLine = await settled(() => lia.page.eval<boolean>(`document.readyState === "complete" && !!document.querySelector('[data-ui="account-data"]') && !document.querySelector('[data-ui="account-list"]')`).catch(() => false), (gone) => gone, 10_000);
  check("the account page's \"Your data\", for someone on the list (not drawn, approved on 16 December 2026): the strip's two sentences and \"Leave the list\", which takes her off it, the page drawn again without the line; Bo's untouched",
    !!line && line.includes(`${LIST.joined} ${LIST.joinedText(liaAddress)}`) && line.includes(LIST.leave) && offLine && (await listed(liaAddress)) === null && (await listed(boAddress)) === null, { line, offLine });

  // ── the offer again; by the keyboard, joined and left ────────────────────────────────────────────
  await h.toStudio(lia);
  await settled(() => strip(lia), (s) => s?.ui === "list-join", 10_000);
  const k = keys(lia.page);
  await lia.page.eval(`document.querySelector('[data-ui="more"]').focus()`);
  const toJoin = await k.tabTo("list-join");
  await k.press("Enter");
  const byKeys = await settled(() => strip(lia), (s) => s?.ui === "list-leave", 10_000);
  const joinedByKeys = await listed(liaAddress);
  const toLeave = await k.tabTo("list-leave");
  await k.press("Enter");
  const leftByKeys = await settled(() => strip(lia), (s) => s?.ui === "list-join", 10_000);
  check("by the keyboard: \"Tell me when it can\" reached after the top bar, named and showing its focus, Enter joins; \"Leave the list\" reached the same, Enter leaves, and the offer is there again",
    toJoin.ui === "list-join" && toJoin.name === LIST.join && toJoin.shown && byKeys?.ui === "list-leave" && !!joinedByKeys && toLeave.ui === "list-leave" && toLeave.name === LIST.leave && toLeave.shown
    && leftByKeys?.ui === "list-join" && (await listed(liaAddress)) === null, { toJoin, toLeave, byKeys: byKeys?.ui, leftByKeys: leftByKeys?.ui });

  // ── closed: gone for this opening, the offer again at the next ───────────────────────────────────
  await lia.keys.clickOn('[data-ui="notice-hide"]');
  const closed = await settled(() => strip(lia), (s) => s === null, 5000);
  const nextOpening = await h.toStudio(lia).then(() => settled(() => strip(lia), (s) => s?.ui === "list-join", 10_000));
  check("its X closes it for this opening alone, and the next opening offers it again, whatever was closed before", closed === null && nextOpening?.ui === "list-join", { closed, nextOpening: nextOpening?.ui });

  // ── nothing a browser sends names an account: the join, sent again naming Bo ─────────────────────
  const boId = (await h.sql<{ id: string }[]>`select id::text from users where email = ${boAddress}`)[0]!.id;
  const sentBefore = (await h.actionsSent(lia)).length;
  await lia.keys.clickOn('[data-ui="list-join"]');
  await settled(() => strip(lia), (s) => s?.ui === "list-leave", 10_000);
  const joinSent = (await h.actionsSent(lia)).slice(sentBefore).at(-1);
  // off the list again, by the database, so that the request sent again is what puts her back on
  await h.sql`update users set waiting_since = null where email = ${liaAddress}`;
  const forged = joinSent ? await lia.page.call<number>(`async (headers, body) => (await fetch(location.href, { method: "POST", headers, body })).status`, joinSent.headers, JSON.stringify([boId])) : 0;
  check("the join, sent again by hand with Bo's id in its body: it puts the session's account on the list (Lia), never the one it names (Bo)",
    !!joinSent && joinSent.body === "[]" && forged === 200 && (await listed(boAddress)) === null && !!(await listed(liaAddress)), { join: joinSent?.body, forged });

  // ── signed in on an untouched empty canvas: nothing until there is something of theirs ───────────
  // Bo signed in on the empty canvas long since, and has added nothing: no strip; a sample added, the offer
  const untouched = await strip(bo);
  await bo.keys.clickOn('[data-ui="samples"]');
  await bo.keys.clickOn('[data-sample="cat"]');
  const boOffered = await settled(() => strip(bo), (s) => s?.ui === "list-join", 5000);
  check("signed in on an untouched empty canvas, nothing of the list (nobody is working on drawings of their own yet); a drawing added (a sample), the offer at once",
    untouched === null && boOffered?.ui === "list-join" && boOffered.words === `${LIST.lead} ${LIST.text}`, { untouched, boOffered: boOffered?.ui });

  // ── a ready-made scene: nothing of the list ──────────────────────────────────────────────────────
  // Bo, offered the list on drawings of his own, then on the desk, opened over them as the studio asks
  await bo.keys.clickOn('[data-ui="more"]');
  await bo.keys.clickOn('[data-ui="menu-scenes"]');
  const deskUse = 'dialog.picker[open] [data-scene="desk"] [data-ui="scene-use"]';
  await bo.keys.stillCenter(deskUse, 10_000);
  await bo.keys.clickOn(deskUse);
  await settled(() => bo.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="replace-ok"]')`), (open) => open, 5000);
  await bo.keys.clickOn('dialog[open] [data-ui="replace-ok"]');
  await h.indicatorAt(bo, "saved", 15_000);
  // a word of his own typed on the desk, so that it holds something of his: still nothing of the list
  await h.typeTitle(bo, "Letters from Bo");
  await h.indicatorAt(bo, "saved", 15_000);
  // the strip goes at a quiet moment, as it comes (NoticeBar.tsx): not while a field has the focus
  await h.pressBeside(bo);
  const readyMade = await settled(() => strip(bo), (s) => s === null, 5000);
  const ray = await h.counted();
  await h.toStudio(ray);
  await h.chooseDesk(ray);
  await ray.keys.typeInto('#inspector [name="display-name"]', "Ray");
  await h.pressBeside(ray);
  const raySees = await settled(() => strip(ray), (s) => !!s, 5000);
  check("on a ready-made scene nothing of the list: signed in, offered on drawings of his own and none once on the desk, with a word of his typed there; a visitor who changed something has the sign-in strip, as before",
    boOffered?.ui === "list-join" && readyMade === null && raySees?.ui === "bar-sign-in" && raySees.words === `${BAR.lead} ${BAR.text}`, { boOffered: boOffered?.ui, readyMade, raySees });

  const logged = h.errors();
  check("no error logged in a browser while the list was offered, joined and left", logged.length === 0, logged.join(" | ").slice(0, 600));
  await h.done();

  // ── /admin and the question, on a server and a database of these checks' own ─────────────────────
  const own = await ownServer(stack, here.env, secret);
  const g = accountPeople({ chrome, origin: own.origin, stack });
  try {
    await gateOnOwn({ chrome, check, here, secret, own, g, found, evidence });
  } finally {
    await g.done();
    await own.close();
  }
  check("axe finds nothing on the list's strip (offer, joined, the visitor's), the account page's line, \"Pages and Pro\" (the sheet's numbers, none yet, not read) and the question's page (asked, thanked, a link that does not work), at 1440 and 375 px, light and dark",
    Object.keys(found).length === 0, found);
}

async function gateOnOwn({ chrome, check, here, secret, own, g, found, evidence }: Pick<PipelineRun, "chrome" | "check" | "here"> & {
  secret: string; own: Awaited<ReturnType<typeof ownServer>>; g: ReturnType<typeof accountPeople>; found: Record<string, AxeFinding[]>; evidence: string;
}): Promise<void> {
  type Person = Awaited<ReturnType<typeof g.person>>;
  const { origin, sql } = own;
  const shot = async (p: Person, name: string) => { await p.page.send("Page.bringToFront"); writeFileSync(join(evidence, name), await p.page.screenshot()); };
  const section = (p: Person) => p.page.eval<Section | null>(SECTION_NOW);
  const toAdmin = async (p: Person, ok: (s: Section | null) => boolean) => { await p.page.goto(`${origin}/admin`); return settled(() => section(p), ok, 10_000); };
  const expected = async () => pagesView(await gateNumbers(own.db, { bioHosts: BIO_HOSTS }));
  const nightly = () => fetch(`${origin}/nightly`, { headers: { "user-agent": "vercel-cron/1.0", authorization: `Bearer ${secret}` } }).then((r) => r.status);

  // ── /admin with sheet AG's numbers ─────────────────────────────────────────────────────────────
  await seedSheet(sql);
  const admin = await g.counted(), adminAddress = g.newAddress("gate-admin");
  await g.toStudio(admin);
  await g.signIn(admin, adminAddress);
  await sql`update users set is_admin = true where email = ${adminAddress}`;
  const sheet = await toAdmin(admin, (s) => (s?.facts.length ?? 0) === 6);
  const shown = (s: Section | null) => s?.facts.map(({ title, value, of, target, mark, tone }) => ({ title, value, of, target, mark, tone }));
  check("/admin's \"Pages and Pro\", between Activation and Speed for visitors, with sheet AG's numbers to the letter: \"Today\", its sentence, the six facts each with its value, a share's quiet line, its target with a tick in the ok colour (met) or the triangle in the warning colour (missed), and the pilot's note",
    sheet?.heading === PAGES.title && sheet.tally === PAGES.tally && sheet.about === PAGES.about && sheet.note === PAGES.note && sheet.between && sheet.message === "" && JSON.stringify(shown(sheet)) === JSON.stringify([
      { title: "Published pages", value: "412", of: null, target: "Gate 1 asks for 300 or more", mark: "tick", tone: "ok" },
      { title: "Still in a bio", value: "38%", of: "57 of 150 pages online for 30 days had Instagram or TikTok visits in the last 7 days", target: "Gate 1 asks for 40% or more", mark: "triangle", tone: "warn" },
      { title: "On Pro", value: "6%", of: "9 of 150 pages online for 30 days", target: "Gate 1 asks for 5% or more", mark: "tick", tone: "ok" },
      { title: "Paying customers", value: "21", of: null, target: "Gate 1 asks for 30 or more", mark: "triangle", tone: "warn" },
      { title: "Waiting to publish their own drawings", value: "37", of: null, target: "Gate 1 asks for 50 or more", mark: "triangle", tone: "warn" },
      { title: "Would be very disappointed without Scena", value: "43%", of: "15 of 35 answers", target: "Gate 1 asks for 40% or more, of 30 answers or more", mark: "tick", tone: "ok" },
    ]), shown(sheet));
  await shot(admin, "admin-pages.png");
  await axeLooks(admin.page, "web admin pages", found);
  const looks: Record<string, Section | null> = {};
  for (const l of [LOOKS[1], LOOKS[2], LOOKS[3]]) {
    await look(admin.page, l);
    looks[`${l.width} ${l.dark ? "dark" : "light"}`] = await settled(() => section(admin), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000);
    await shot(admin, `admin-pages-${l.width}-${l.dark ? "dark" : "light"}.png`);
  }
  await look(admin.page, LOOKS[0]);
  const phone = looks["375 light"];
  check("at 375 px the six facts stand one above the other, and in dark too, as drawn, with nothing off the side",
    !!phone && phone.facts.every((f, i) => i === 0 || f.top > phone.facts[i - 1]!.top) && Object.values(looks).every((s) => !!s && s.inside && JSON.stringify(shown(s)) === JSON.stringify(shown(sheet))),
    Object.fromEntries(Object.entries(looks).map(([k, s]) => [k, s?.facts.map((f) => f.top)])));

  // ── nothing to go by: no page online for 30 days, fewer than 30 answers ─────────────────────────
  await firstPublished(sql, 3);
  await sql`update questions set answer = null, answered_at = null`;
  await sql`update questions set answer = case when n <= 4 then 'very'::question_answer else 'not'::question_answer end, answered_at = now()
    from (select user_id, row_number() over (order by user_id) as n from questions) t where t.user_id = questions.user_id and t.n <= 12`;
  const none = await toAdmin(admin, (s) => s?.facts[1]?.value === PAGES.noneYet);
  check("no page online for 30 days: \"Still in a bio\" and \"On Pro\" say \"None yet\" and why, quietly; 12 answers: the share shown, its line, and its target neither met nor missed, quietly",
    JSON.stringify(shown(none)?.slice(1, 3)) === JSON.stringify([
      { title: "Still in a bio", value: "None yet", of: null, target: "No page has been online for 30 days.", mark: "none", tone: "quiet" },
      { title: "On Pro", value: "None yet", of: null, target: "No page has been online for 30 days.", mark: "none", tone: "quiet" }])
    && JSON.stringify(shown(none)?.[5]) === JSON.stringify({ title: "Would be very disappointed without Scena", value: "33%", of: "4 of 12 answers", target: "Gate 1 asks for 40% or more, of 30 answers or more", mark: "none", tone: "quiet" }),
    shown(none));
  await shot(admin, "admin-pages-none.png");
  await axeLooks(admin.page, "web admin pages none", found);

  // ── the numbers not read: the section says so, as the others do ──────────────────────────────────
  await sql`alter table questions rename to questions_away`;
  const unread = await toAdmin(admin, (s) => !!s?.message);
  await sql`alter table questions_away rename to questions`;
  check("the numbers could not be read (the database refused the query): the section says Activation's sentence in its warning, no fact and no tally; the other sections are there",
    unread?.message === PAGES.unread && unread.facts.length === 0 && unread.tally === "" && unread.between, unread);
  await axeLooks(admin.page, "web admin pages unread", found);

  // ── the nightly job: the one account due asked, once ────────────────────────────────────────────
  const [pia] = await seed(sql, "pia", 1, 30.01), [young] = await seed(sql, "early", 1, 29);
  const piaAddress = "pia-1@example.com", youngAddress = "early-1@example.com";
  const mailFrom = here.stand.mail.length;
  const first = await nightly();
  const mails = await settled(() => Promise.resolve(here.stand.mail.slice(mailFrom)), (m) => m.length >= 1, 15_000);
  const second = await nightly();
  await sleep(300);
  const all = here.stand.mail.slice(mailFrom);
  const key = /\/question\/([0-9a-f]{32})\n/.exec(mails[0]?.text ?? "")?.[1] ?? "";
  const link = `${origin}/question/${key}`;
  const [row] = await sql<{ key: string; sent: Date | null; answer: string | null }[]>`select key_sha256 as key, sent_at as sent, answer from questions where user_id = ${pia!.user}`;
  check("the nightly job asks the one account due (online 30 days), not the one online 29 days: one email at the stand-in for Resend, the sheet's subject and every line, the link on this server's origin with a key of 32 hex digits; its row has the key's SHA-256 alone and when it went; run again, no second email",
    all.length === 1 && all[0]!.to === piaAddress && JSON.stringify({ subject: all[0]!.subject, text: all[0]!.text }) === JSON.stringify(questionEmail(link)) && all[0]!.from === here.env.SCENA_EMAIL_FROM
    && !!row && row.key === keyHashOf(key) && !!row.sent && row.answer === null && !(await sql`select 1 from questions where user_id = ${young!.user}`).length && first === 503 && second === 503,
    { mails: all.map((m) => ({ to: m.to, subject: m.subject })), first, second, row: row && { sent: !!row.sent, answer: row.answer } });
  const said = own.server.said();
  check("the server's log says how many it asked, and names no address", said.includes("asked the question 1,") && !said.includes(piaAddress) && !said.includes(key), said.split("\n").filter((l) => l.includes("question")).slice(0, 4));

  // ── the link opened: nothing recorded ───────────────────────────────────────────────────────────
  const counts = async () => { const g = await gateNumbers(own.db, { bioHosts: BIO_HOSTS }); return { answers: g.answers, very: g.very }; };
  const before = await counts();
  const visitor = await g.counted();
  await visitor.page.goto(link);
  const asked = await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.buttons.length === 3, 10_000);
  const get = await fetch(link);
  const getHtml = await get.text();
  check("the link opens the question and its three buttons, one under another at the card's width, with no sign-in; opened (by Chrome, and fetched again), nothing is recorded; out of search indexes, and no cookie",
    asked?.title === QUESTION.title && JSON.stringify(asked.buttons) === JSON.stringify(Object.values(QUESTION.answers)) && asked.stacked && get.status === 200 && !get.headers.has("set-cookie")
    && getHtml.includes('<meta name="robots" content="noindex"/>') && JSON.stringify(await counts()) === JSON.stringify(before)
    && (await sql<{ answer: string | null }[]>`select answer from questions where user_id = ${pia!.user}`)[0]!.answer === null && (await chrome.cookies(visitor.context)).length === 0, { asked, status: get.status });
  await shot(visitor, "question.png");
  await axeLooks(visitor.page, "web question", found);

  // ── a press: "Thank you.", the answer recorded, /admin's share moved ──────────────────────────────
  await visitor.keys.clickOn('[data-ui="answer-very"]');
  const thanked = await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.title === QUESTION.thanks, 10_000);
  const after = await counts();
  const moved = await toAdmin(admin, (s) => s?.facts[5]?.of === `${after.very} of ${after.answers} answers`);
  check("\"Very disappointed\" pressed: \"Thank you.\" and \"Your answer: very disappointed. Opening the link again lets you change it.\", the focus on it; recorded; /admin's share moved by one answer, 5 of 13",
    thanked?.lead === QUESTION.answered("very") && thanked.focus === "question-thanks" && after.answers === before.answers + 1 && after.very === before.very + 1
    && JSON.stringify(shown(moved)) === JSON.stringify((await expected()).map(asShown)) && shown(moved)?.[5]?.of === "5 of 13 answers"
    && (await chrome.cookies(visitor.context)).length === 0, { thanked, after, moved: shown(moved)?.[5] });
  await shot(visitor, "question-thanks.png");
  await axeLooks(visitor.page, "web question thanks", found);

  // ── opened again: changed, by the keyboard; and without JavaScript ────────────────────────────────
  await visitor.page.goto(link);
  await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.buttons.length === 3, 10_000);
  const kv = keys(visitor.page);
  const onNot = await kv.tabTo("answer-not");
  await kv.press("Enter");
  const changed = await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.title === QUESTION.thanks, 10_000);
  const afterNot = await counts();
  const noJs = await g.person();
  await noJs.page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await noJs.page.goto(link);
  await settled(() => noJs.page.eval<Asked | null>(ASKED_NOW), (a) => a?.buttons.length === 3, 10_000);
  await noJs.keys.clickOn('[data-ui="answer-somewhat"]');
  const noJsThanked = await settled(() => noJs.page.eval<Asked | null>(ASKED_NOW).catch(() => null), (a) => a?.title === QUESTION.thanks, 15_000);
  const [last] = await sql<{ answer: string }[]>`select answer::text from questions where user_id = ${pia!.user}`;
  check("opened again, the answer changed by the keyboard (\"Not disappointed\" reached, named, showing its focus; Enter): said back, one answer still, \"very\" no more; and without JavaScript, the form posted and \"Thank you.\" drawn by the server, \"somewhat\" recorded",
    onNot.ui === "answer-not" && onNot.name === QUESTION.answers.not && onNot.shown && changed?.lead === QUESTION.answered("not") && afterNot.answers === after.answers && afterNot.very === after.very - 1
    && noJsThanked?.lead === QUESTION.answered("somewhat") && last?.answer === "somewhat", { onNot, changed: changed?.lead, afterNot, noJs: noJsThanked?.lead, last });

  // ── links that do not work: one page for every kind ───────────────────────────────────────────────
  const page = async (path: string) => { const r = await fetch(`${origin}${path}`); const html = await r.text();
    // the card's two sentences, and nothing of the question
    return { status: r.status, card: [QUESTION.gone, QUESTION.goneText].filter((w) => html.includes(w)).join(" | ") + (html.includes(QUESTION.title) ? " | the question" : ""),
      noindex: html.includes('<meta name="robots" content="noindex"/>'), cookie: r.headers.has("set-cookie") }; };
  const madeUp = await page(`/question/${newKey()}`), shape = await page("/question/not-a-key"), upper = await page(`/question/${key.toUpperCase()}`);
  // pages opened before the deletion, one with JavaScript and one without, pressed after it
  await visitor.page.goto(link);
  await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.buttons.length === 3, 10_000);
  await noJs.page.goto(link);
  await settled(() => noJs.page.eval<Asked | null>(ASKED_NOW), (a) => a?.buttons.length === 3, 10_000);
  // Pia's account deleted (the deletion's own transaction, her page having no files): her key works no more
  const toDelete = (await accountToDelete(own.db, pia!.user))!;
  const deleted = await deleteAccount(own.db, { userId: pia!.user, seen: toDelete.page?.revisions ?? [] });
  const gone = await page(`/question/${key}`);
  await visitor.keys.clickOn('[data-ui="answer-very"]');
  const goneShown = await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.title === QUESTION.gone, 10_000);
  await noJs.keys.clickOn('[data-ui="answer-very"]');
  const noJsGone = await settled(() => noJs.page.eval<Asked | null>(ASKED_NOW).catch(() => null), (a) => a?.title === QUESTION.gone, 15_000);
  const kinds = [madeUp, shape, upper, gone];
  check("a made-up key, one of the wrong shape, one in capitals and the key of an account deleted: each the same page, drawn by the server (without JavaScript too), \"This link does not work any more.\" and \"There is nothing to do: thank you all the same.\", nothing of the question, out of search indexes, no cookie; a press from a page opened before the deletion, with JavaScript and without, the same; the answer gone with the account",
    deleted.ok && kinds.every((x) => x.status === 200 && x.card === `${QUESTION.gone} | ${QUESTION.goneText}` && x.noindex && !x.cookie) && goneShown?.lead === QUESTION.goneText && noJsGone?.title === QUESTION.gone
    && !(await sql`select 1 from questions where user_id = ${pia!.user}`).length, { kinds, goneShown, noJsGone });
  await visitor.page.goto(`${origin}/question/${newKey()}`);
  await settled(() => visitor.page.eval<Asked | null>(ASKED_NOW), (a) => a?.title === QUESTION.gone, 10_000);
  await shot(visitor, "question-gone.png");
  await axeLooks(visitor.page, "web question gone", found);

  const logged = g.errors();
  check("no error logged in a browser on the checks' own server", logged.length === 0, logged.join(" | ").slice(0, 600));
}
