// The checks of tools/verify-web.ts for how /admin's two lists are cut and what it answers to anyone
// but the admin (issue 116; sheet AM; docs/adr/0016-abuse-controls.md, "What issue 116 adds"), going
// on from the take-down's checks (tools/takedown-checks.ts), on their server and database, as their
// admin. Checks wait for state, never for time.
//
// What is checked, in order: the response to anyone but the admin beside the response at an address
// with nothing at it, whole (its status, its headers in the order they were sent, its bytes), for
// each way of asking, and the nightly job's address the same, and the proxy's own header, sent by
// whoever asks, changing nothing; then the lists: twenty pages in each,
// and no line under either; more in both, the line and its control under each, at 1440 and 375 px,
// light and dark, with every clock time in UTC, which it says, and axe; "Taken down" shown to its end,
// the page staying where it is, "Reports" as it was, the last press saying how many are left, and the
// line gone; the same rows after Back from another page, a reload, another range and a row's button;
// and numbers in the address that are no such numbers.

import { request } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "@scena/db";
import { THEME_LATIN } from "@scena/studio/fonts";
import { MOST, STEP } from "../apps/web/app/admin/lists.ts";
import { ADMIN } from "../apps/web/publishing/messages.ts";
import { axeLooks, LOOKS, look, type AxeFinding } from "./a11y.ts";
import type { Page } from "./cdp.ts";
import { settled, type input } from "./checks.ts";
import { seed } from "./gate-checks.ts";

export interface AdminListRun {
  origin: string;
  check: (label: string, ok: boolean, detail?: unknown) => void;
  out: string;
  sql: Database["$client"];
  /** A person signed in as the admin (is_admin, set by hand), with their browser's cookies as a request sends them. */
  admin: { page: Page; keys: ReturnType<typeof input>; cookie: () => Promise<string> };
  /** Whether that person is the admin: the flag, set and unset by hand. */
  flag: (on: boolean) => Promise<unknown>;
}

/** A response, whole, as it came over the wire: its status line, its headers in the order they were sent, and its bytes. */
interface Whole { status: string; headers: string[]; body: string }
const whole = (url: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<Whole>((resolve, reject) => {
  const asked = request(url, { method, headers }, (r) => {
    const parts: Buffer[] = [];
    r.on("data", (b: Buffer) => parts.push(b)).on("error", reject).on("end", () => resolve({
      status: `${r.statusCode} ${r.statusMessage}`, headers: r.rawHeaders.flatMap((h, i, all) => (i % 2 ? [] : [`${h}: ${all[i + 1]}`])), body: Buffer.concat(parts).toString("latin1") }));
  });
  asked.on("error", reject);
  asked.end(body);
});

/**
 * A response without what differs from one request to the next, whatever is at the address: the
 * policy's nonce, made for the request (csp.ts), wherever it is written; the address asked for,
 * which Next.js writes into the page's data; the time it was sent; and, in an answer of a page's
 * data alone (RSC), the id Next.js makes for each such answer.
 */
function constant(r: Whole, address: string): Whole {
  const policy = r.headers.find((h) => /^content-security-policy:/i.test(h)) ?? "", nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  const id = r.headers.some((h) => /^content-type: text\/x-component/i.test(h)) ? /"\$L[0-9a-f]+","([\w-]{21})v",/.exec(r.body)?.[1] : undefined;
  const same = (text: string) => [[nonce, "NONCE"], [id, "ID"], [address, "ADDRESS"]].reduce((t, [value, name]) => (value ? t.replaceAll(value, name!) : t), text);
  return { status: r.status, headers: r.headers.filter((h) => !/^date:/i.test(h)).map(same), body: same(r.body) };
}

/** One of the lists as the admin sees it: its tally, how many rows, the first and the last, its clock times, and the line under it: its words, its control's, whether it is under the list, and whether anything runs off the side. */
interface List { tally: string; rows: number; first: string; last: string; times: string[]; line: string | null; more: string | null; under: boolean; apart: boolean; inside: boolean; after: boolean }
const LISTS_NOW = `(() => { const list = (ui) => { const s = document.querySelector('[data-ui="' + ui + '"]'); if (!s) return null;
    const rows = [...s.querySelectorAll("li")], line = s.querySelector('[data-ui="showing"]'), more = s.querySelector('[data-ui="show-more"]'), at = (r) => (r ? r.dataset.page : ""), box = (e) => e.getBoundingClientRect();
    return { tally: (s.querySelector('[data-ui="tally"]') || {}).textContent || "", rows: rows.length, first: at(rows[0]), last: at(rows.at(-1)), times: rows.map((r) => r.querySelector('[data-ui="case-when"]').textContent),
      line: line ? line.firstElementChild.textContent : null, more: more ? more.textContent : null, under: !line || box(line).top >= box(rows.at(-1)).bottom, apart: !more || box(more).left >= box(line.firstElementChild).right,
      inside: document.documentElement.scrollWidth <= innerWidth && [...s.querySelectorAll("*")].every((e) => { const b = box(e); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }),
      after: !line || !line.nextElementSibling }; };
  const reports = list("reports"), down = list("taken-down"); return reports && down ? { reports, down } : null; })()`;
interface Lists { reports: List; down: List }

export async function adminListChecks({ origin, check, out, sql, admin, flag }: AdminListRun): Promise<void> {
  const { page, keys } = admin;
  const lists = () => page.eval<Lists | null>(LISTS_NOW);
  const at = () => page.eval<string>(`location.pathname + location.search`);
  /** /admin opened at `query`, once it shows its lists. */
  const open = async (query = "") => { await page.goto(`${origin}/admin${query}`); return settled(lists, (l) => !!l, 10_000); };
  /** The lists once `ok` holds of them, and the address with them. */
  const shows = async (ok: (l: Lists) => boolean) => { const l = await settled(lists, (now) => !!now && ok(now), 10_000); return { l, at: await at() }; };
  const press = async (list: "reports" | "taken-down") => { const s = `[data-ui="${list}"] [data-ui="show-more"]`; await keys.stillCenter(s, 5000); await keys.clickOn(s); };

  // ── anyone but the admin: the response at an address with nothing at it, whole ────────────────
  const NONE = "nadmi"; // as long as "admin", so that a length says nothing either
  const cookie = await admin.cookie();
  const opened = await whole(`${origin}/admin`, { headers: { cookie } });
  // "Sign out", the last form on the page, as a browser without JavaScript posts it: its hidden fields, the action's among them
  const fields = [...opened.body.slice(opened.body.lastIndexOf("<form")).matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)].map((m) => [m[1]!, m[2] ?? ""]);
  const posted = { method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=al" }, body: `${fields.map(([name, value]) => `--al\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join("")}--al--\r\n` };
  await flag(false);
  const data = { RSC: "1" }, action = { method: "POST", headers: { "Next-Action": "7f".padEnd(42, "0"), "Content-Type": "text/plain;charset=UTF-8" }, body: "[]" };
  const ways: Record<string, [query: string, init: Parameters<typeof whole>[1]]> = {
    GET: ["", {}], HEAD: ["", { method: "HEAD" }], OPTIONS: ["", { method: "OPTIONS" }], POST: ["", { method: "POST" }], "with a query": ["?days=7&down=40", {}],
    "its data alone": ["", { headers: data }], "a prefetch of its data": ["", { headers: { ...data, "Next-Router-Prefetch": "1" } }], "an action": ["", action], "a form of its own, posted without JavaScript": ["", posted],
    "with the proxy's own word": ["", { headers: { "x-scena-not-for-them": "1" } }], "as an image": ["", { headers: { "Sec-Fetch-Dest": "image" } }], "below it": ["/x", {}],
  };
  const askers = { "signed out": {}, "signed in, not the admin": { cookie }, "a session no one has": { cookie: cookie.replace(/=.*/, "=base64-bm9uZQ") } };
  const differ: Record<string, unknown> = {};
  let compared = 0;
  const compare = async (what: string, address: string, none: string, [query, init]: (typeof ways)[string], asker: Record<string, string>) => {
    const [a, b] = await Promise.all([address, none].map(async (name) => constant(await whole(`${origin}/${name}${query}`, { ...init, headers: { ...init?.headers, ...asker } }), name)));
    compared++;
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    let i = 0;
    while (a!.body[i] === b!.body[i] && i < a!.body.length) i++;
    differ[what] = { status: [a!.status, b!.status], here: a!.headers.filter((h) => !b!.headers.includes(h)), missing: b!.headers.filter((h) => !a!.headers.includes(h)), bodies: [a, b].map((r) => r!.body.slice(Math.max(0, i - 40), i + 60)) };
  };
  for (const [who, asker] of Object.entries(askers)) for (const [way, how] of Object.entries(ways)) await compare(`${who}: ${way}`, "admin", NONE, how, asker);
  for (const [way, how] of Object.entries(ways)) await compare(`the job's address: ${way}`, "nightly", "nightlx", how, {});
  const drawn = await whole(`${origin}/admin`);
  await flag(true);
  check("/admin to anyone but the admin (signed out, signed in without the flag, with a session no one has) is the response at an address with nothing at it, whole: the status, every header in its order and every byte, but for the policy's nonce, the address itself and the time, however it is asked for (each method, with a query, the page's data alone, a prefetch, a server action, a form of /admin's own, as an image, below it); and so is the nightly job's address, to anyone but its scheduler; to the admin it opens",
    opened.status === "200 OK" && fields.some(([name]) => name!.startsWith("$ACTION_")) && Object.keys(differ).length === 0 && compared === 4 * Object.keys(ways).length, { opens: opened.status, fields: fields.map(([name]) => name), compared, differ });
  check("that response is the app's \"Page not found\", drawn on the server: 404, its heading and its title in the page as sent, out of search indexes, and Next.js's error shell nowhere in it",
    drawn.status === "404 Not Found" && /<h1[^>]*>Page not found<\/h1>/.test(drawn.body) && /<title>Page not found /.test(drawn.body) && drawn.body.includes('<meta name="robots" content="noindex"/>') && !drawn.body.includes("__next_error__"), { status: drawn.status });

  // the header the proxy says it with, sent by whoever asks: it says nothing, at a page, at the files the
  // proxy is not in front of, and at /admin for the admin
  const word = { "x-scena-not-for-them": "1" }, unheard: Record<string, unknown> = {};
  for (const address of ["terms", "icon.svg", "favicon.ico", `fonts/${THEME_LATIN}`]) {
    const [plain, sent] = await Promise.all([{}, word].map(async (headers) => constant(await whole(`${origin}/${address}`, { headers }), address)));
    if (plain!.status !== "200 OK" || JSON.stringify(plain) !== JSON.stringify(sent)) unheard[address] = [plain!.status, sent!.status];
  }
  const asAdmin = await whole(`${origin}/admin`, { headers: { cookie, ...word } });
  if (asAdmin.status !== "200 OK" || !asAdmin.body.includes('data-ui="admin"')) unheard.admin = asAdmin.status;
  check("a request that arrives with the proxy's own word on it is answered as one without: a page and three files the same, whole, and /admin open to the admin", Object.keys(unheard).length === 0, unheard);

  // ── twenty pages in each list: no line under either ───────────────────────────────────────────
  /** How many pages each list holds, by the database. */
  const held = async () => (await sql<{ reports: number; down: number }[]>`select (select count(distinct page_id)::int from reports where closed_at is null) as reports, (select count(*)::int from pages where taken_down is not null and handle is not null) as down`)[0]!;
  let made = 0;
  /** So many more pages taken down by the nightly check, or by the admin, each some hours and minutes before the last, and so many more reported. */
  const add = async (n: { reports: number; down: number }) => {
    const tag = `al-${++made}`, pages = await seed(sql, tag, n.reports + n.down, 2), ids = pages.map((p) => p.page);
    await sql`insert into reports (page_id, reason, text) select id, 'other', 'Which link: Shop.' from unnest(${ids.slice(0, n.reports)}::uuid[]) as t(id)`;
    await sql`update pages set published_revision_id = null, status = 'unpublished', taken_down = jsonb_build_object('at', now() - make_interval(hours => t.n::int * 7, mins => t.n::int * 13)) || case when t.n % 2 = 0
      then jsonb_build_object('by', 'admin', 'reason', 'impersonation') else jsonb_build_object('by', 'check', 'links', jsonb_build_array(jsonb_build_object('slot', 'shop', 'name', 'Shop', 'url', 'https://prizes.example/win'))) end
      from unnest(${ids.slice(n.reports)}::uuid[]) with ordinality as t(id, n) where pages.id = t.id`;
  };
  const before = await held();
  await add({ reports: STEP - before.reports, down: STEP - before.down });
  const few = await open();
  check("a list of twenty pages is shown whole, with no line under it, as before: \"Reports\" and \"Taken down\"",
    !!few && [few.reports, few.down].every((l) => l.rows === STEP && l.tally === ADMIN.pages(STEP) && l.line === null && l.more === null), few);

  // ── more in both: the line and its control, and no more asked for than is shown ───────────────
  await add({ reports: 28, down: 33 });
  const all = { reports: 48, down: 53 };
  const now = await held(), cut = await open();
  check("more than twenty: each list shows its latest twenty, its heading the whole list's count, and under them \"Showing the latest 20 of 48.\" (of 53.) with \"Show 20 more\", on one line",
    now.reports === all.reports && now.down === all.down && !!cut && (["reports", "down"] as const).every((k) => cut[k].rows === STEP && cut[k].tally === ADMIN.pages(all[k]) && cut[k].line === `Showing the latest 20 of ${all[k]}.` && cut[k].more === "Show 20 more" && cut[k].under && cut[k].after && cut[k].apart),
    { now, cut: cut && { reports: { ...cut.reports, times: [] }, down: { ...cut.down, times: [] } } });
  const newest = [...await sql<{ id: string; at: string }[]>`select id::text, taken_down->>'at' as at from pages where taken_down is not null and handle is not null order by (taken_down->>'at')::timestamptz desc, id`];
  const clock = (iso: string) => new Date(iso).toISOString().slice(11, 16);
  check("every clock time on /admin is in UTC and says so, wherever the server is: \"24 December, 03:02 UTC, by the nightly check\"; how long ago a report came says no time zone",
    !!cut && cut.down.times.every((t, i) => new RegExp(`^\\d{1,2} [A-Z][a-z]+( \\d{4})?, ${clock(newest[i]!.at)} UTC, by (the nightly check|you)$`).test(t)) && cut.down.first === newest[0]!.id && cut.reports.times.every((t) => !t.includes("UTC") && / ago$/.test(t)), { times: cut?.down.times.slice(0, 3), at: newest.slice(0, 3).map((r) => r.at), reports: cut?.reports.times.slice(0, 2) });

  const looks: Record<string, Lists | null> = {};
  for (const l of LOOKS) {
    await look(page, l);
    const name = `${l.width}-${l.dark ? "dark" : "light"}`;
    looks[name] = await settled(lists, (a, b) => !!a && JSON.stringify(a) === JSON.stringify(b), 3000);
    for (const list of ["reports", "taken-down"]) {
      await page.call(`(list) => document.querySelector('[data-ui="' + list + '"] [data-ui="showing"]').scrollIntoView({ block: "center" })`, list);
      writeFileSync(join(out, `web-admin-lists-${list}-${name}.png`), await page.screenshot());
    }
  }
  await look(page, LOOKS[0]);
  check("the line at 1440 and 375 px, light and dark: under its list, the last thing in its section, nothing off the side",
    Object.values(looks).every((s) => !!s && [s.reports, s.down].every((l) => l.line !== null && l.more !== null && l.under && l.after && l.inside)), Object.fromEntries(Object.entries(looks).map(([k, s]) => [k, s && [s.reports, s.down].map((l) => [l.under, l.after, l.inside])])));
  const found: Record<string, AxeFinding[]> = {};
  await axeLooks(page, "web admin lists", found);
  check("axe finds nothing on /admin with its lists cut, at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);

  // ── "Taken down" shown to its end, and "Reports" as it was ────────────────────────────────────
  await open();
  await page.eval(`window.__sameDocument = true`);
  const visited = await page.eval<number>(`history.length`);
  // the last row shown, and where on the screen: the next come under it, and it stays there
  const place = (id: string) => page.call<number>(`(id) => Math.round(document.querySelector('[data-ui="taken-down"] li[data-page="' + id + '"]').getBoundingClientRect().top)`, id);
  await page.call(`() => document.querySelector('[data-ui="taken-down"] [data-ui="show-more"]').scrollIntoView({ block: "center" })`);
  const lastRow = newest[STEP - 1]!.id, placed = await place(lastRow);
  await press("taken-down");
  const forty = await shows((l) => l.down.rows === 40), stayed = await place(lastRow);
  check("\"Show 20 more\" pressed: the next twenty come under those shown, which stay where they were on the screen; \"Showing the latest 40 of 53.\", and the last press says how many are left, \"Show 13 more\"; \"Reports\" as it was; the address says how many are shown; the same document",
    forty.l?.down.rows === 40 && forty.l.down.first === newest[0]!.id && forty.l.down.last === newest[39]!.id && forty.l.down.line === "Showing the latest 40 of 53." && forty.l.down.more === "Show 13 more" && forty.l.down.tally === "53 pages"
    && Math.abs(stayed - placed) <= 1 && forty.l.reports.rows === STEP && forty.at === "/admin?days=30&down=40" && await page.eval<boolean>(`window.__sameDocument === true`), { at: forty.at, rows: forty.l?.down.rows, line: forty.l?.down.line, more: forty.l?.down.more, placed, stayed, reports: forty.l?.reports.rows });
  await press("taken-down");
  const ended = await shows((l) => l.down.rows === 53);
  await press("reports");
  const both = await shows((l) => l.reports.rows === 40);
  check("the last press: all 53, and the line gone, control and all; then \"Reports\" by itself: 40 of its 48, \"Show 8 more\", and \"Taken down\" still whole; the address says both, in the one place of the browser's history, so that Back takes no row away",
    ended.l?.down.rows === 53 && ended.l.down.line === null && ended.l.down.more === null && ended.l.down.last === newest[52]!.id && both.l?.reports.line === "Showing the latest 40 of 48." && both.l.reports.more === "Show 8 more"
    && both.l.down.rows === 53 && both.at === "/admin?days=30&reports=40&down=60" && await page.eval<number>(`history.length`) === visited, { ended: ended.at, both: both.at, down: both.l?.down.rows, line: both.l?.reports.line });

  // ── the same after a reload, after Back, after another range, and after a row's button ─────────
  const isBoth = (l: Lists | null) => l?.reports.rows === 40 && l.down.rows === 53;
  /** What is shown once the page has gone to another document: read again until it is there. */
  const elsewhere = () => settled(async () => ({ l: await lists().catch(() => null), at: await at().catch(() => "") }), (s) => isBoth(s.l), 10_000);
  await page.goto(`${origin}/terms`);
  await page.eval(`history.back()`);
  const back = await elsewhere();
  await page.eval(`window.__sameDocument = true; location.reload()`);
  await settled(() => page.eval<boolean>(`!window.__sameDocument`).catch(() => false), (gone) => gone, 10_000);
  const reloaded = await elsewhere();
  await keys.clickOn('[data-ui="range-7"]');
  await settled(at, (a) => a.includes("days=7"), 10_000);
  const ranged = await shows((l) => isBoth(l));
  check("the address keeps what is shown: the same rows after Back from another page, after a reload, and with Activation's range changed to 7 days",
    isBoth(back.l) && back.at === both.at && isBoth(reloaded.l) && reloaded.at === both.at && isBoth(ranged.l) && ranged.at === "/admin?days=7&reports=40&down=60", { back: back.at, reloaded: reloaded.at, ranged: ranged.at });
  const allowed = await page.eval<string>(`document.querySelector('[data-ui="taken-down"] li:has([data-ui="allow"])').dataset.page`);
  await keys.clickOn(`li[data-page="${allowed}"] [data-ui="allow"]`);
  const pressed = await shows((l) => l.down.tally === "52 pages");
  check("a row's button pressed with more than twenty shown: the row goes, and the rest stay shown", pressed.l?.down.rows === 52 && pressed.l.reports.rows === 40 && pressed.at === ranged.at, { at: pressed.at, rows: pressed.l?.down.rows, tally: pressed.l?.down.tally });

  // ── a number in the address that is not one of these ───────────────────────────────────────────
  const odd: Record<string, [reports: number, down: number]> = {
    "?reports=-40&down=x": [20, 20], "?reports=0&down=": [20, 20], "?reports=33&down=29.9": [40, 20], "?reports=NaN&down=1e3": [20, 52], "?reports=99999999999999999999999&down=Infinity": [48, 52], "?reports=20&reports=40&down[]=40": [20, 20],
  };
  const answered: Record<string, unknown> = {};
  for (const query of Object.keys(odd)) { const l = await open(query); answered[query] = [l?.reports.rows, l?.down.rows]; }
  check("a number in the address that is none of 20, 40, 60 and so on is answered as the nearest of them, never with an error: below 20, not a number or two of them as 20, between two as the nearer, a huge one as the whole of a list this long",
    JSON.stringify(answered) === JSON.stringify(odd), answered);
  await add({ reports: 0, down: MOST - 40 });
  const asked = Date.now(), huge = await open("?down=99999999");
  check("a huge one of a longer list is the most shown at once: \"Showing the latest 1000 of 1012.\", and no control, which would show no more",
    huge?.down.rows === MOST && huge.down.line === "Showing the latest 1000 of 1012." && huge.down.more === null && huge.down.tally === "1012 pages", { rows: huge?.down.rows, line: huge?.down.line, more: huge?.down.more, ms: Date.now() - asked });
}
