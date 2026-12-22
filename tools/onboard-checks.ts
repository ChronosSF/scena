// The checks of tools/verify-web.ts for the emails of an account's first days (item 25, issue 49,
// sheet AI; docs/adr/0026-onboarding-emails.md): "The three emails send on schedule for a test
// account", the issue's line. On a server and a database of their own (tools/gate-checks.ts,
// ownServer), with email at the local stand-in for Resend and publishing at the stand-ins and the
// local Worker (tools/outside.ts): the stack's database keeps every earlier run's accounts, and the
// checks age their own accounts' rows in SQL, as the question's do, which must not reach another's.
// Nothing reaches Resend. Checks wait for state, never for time, but where they say what they give an
// email that should not come.
//
// In order: a new account signs in on the desk, and the stand-in has the welcome, once, to its
// address, its page saved; signed in again, no second. A day old: the nightly job, asked twice at
// once as the scheduler asks it, sends the first reminder, once, with its stop link and the headers of
// a mail app's own "Unsubscribe"; three days old, the second; asked again, nothing. Another account's
// first reminder: its link opened (by Chrome, and fetched), nothing written; the one-click address
// opened leads to the page; pressed by the keyboard, stopped, said, the focus on it; opened again, the
// same; the page's three states at 1440 and 375 px, light and dark, axe on each; three days old, no
// second. A third account's mail app posts to the one-click address, with no cookie and no Origin:
// stopped, nothing in the answer, no redirect; no second; deleted, its link works no more, as no
// made-up key, one of the wrong shape or one in capitals does. Without JavaScript, a press posts the
// form and the server draws the answer. An account publishes: "Your page is live", once, with its
// address and the dialog's two steps; a day old, no reminder; published again, nothing. A sign-in
// while the email service fails: signed in all the same, the welcome's row unsent, and the nightly
// job sends it once. No email names another account's address, none but the reminders carries
// headers, and the server's log says what the checks provoked and names no address and no key.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountToDelete, deleteAccount } from "@scena/db";
import { publicUrl } from "@scena/scene";
import { PUBLISH_VARIABLES } from "../apps/web/publishing/config.ts";
import { keyHashOf, newKey } from "../apps/web/link-key.ts";
import { unsubscribeHeaders } from "../apps/web/onboard/emails.ts";
import { firstReminderEmail, liveEmail, secondReminderEmail, STOP, SUBJECT, welcomeEmail } from "../apps/web/onboard/messages.ts";
import { axeLooks, keys, LOOKS, look, type AxeFinding } from "./a11y.ts";
import { FIELD } from "./address-checks.ts";
import { accountPeople } from "./autosave-checks.ts";
import { sleep } from "./cdp.ts";
import { settled } from "./checks.ts";
import { ownPort, ownServer } from "./gate-checks.ts";
import { publishingPeople, type PipelineRun } from "./pipeline-checks.ts";

/** The stop page as anyone sees it: its title, its sentence, its button and whether it is at the card's width, where the focus is, the footer, and whether anything runs off the side. */
interface Stopping { title: string; lead: string; buttons: string[]; wide: boolean; focus: string; legal: boolean; inside: boolean }
const STOP_NOW = `(() => { const h = document.querySelector("main h1"); if (!h) return null; const form = document.querySelector('[data-ui="stop-form"]'), b = [...document.querySelectorAll('[data-ui="stop-form"] button')];
  return { title: h.textContent, lead: (document.querySelector("main h1 + p") || {}).textContent || "", buttons: b.map((x) => x.textContent),
    wide: b.length === 1 && Math.abs(b[0].getBoundingClientRect().width - form.getBoundingClientRect().width) < 1,
    focus: (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.ui) || "", legal: !!document.querySelector('[data-ui="legal-links"]'),
    inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

/** Publishing's variables at the stand-ins, every address theirs: nothing reaches Cloudflare or Google. */
const PUBLISHING = [...PUBLISH_VARIABLES, "SCENA_R2_URL", "SCENA_CLOUDFLARE_API_URL", "SCENA_WEB_RISK_URL"];

export async function onboardChecks({ chrome, origin: checked, stack, check, out, here, secret }: PipelineRun & { secret: string }): Promise<void> {
  const evidence = join(out, "item-25-evidence");
  mkdirSync(evidence, { recursive: true });
  const own = await ownServer(stack, here.env, secret, ownPort(checked), PUBLISHING);
  const g = accountPeople({ chrome, origin: own.origin, stack });
  type Person = Awaited<ReturnType<typeof g.person>>;
  const found: Record<string, AxeFinding[]> = {};
  try {
    const { origin, sql } = own;
    const run = Date.now().toString(36);
    const nightly = () => fetch(`${origin}/nightly`, { headers: { "user-agent": "vercel-cron/1.0", authorization: `Bearer ${secret}` } }).then((r) => r.status);
    const to = (address: string) => here.stand.mail.filter((m) => m.to === address);
    const subjects = (address: string) => to(address).map((m) => m.subject);
    /** The account made `days` ago, and its emails' rows claimed that much earlier too, by the database's clock: as the clock moving on would. */
    const aged = (address: string, days: number) => sql.begin(async (tx) => {
      await tx`update onboarding_emails set claimed_at = claimed_at - make_interval(secs => ${days * 86_400}) where user_id = (select id from users where email = ${address})`;
      await tx`update users set created_at = created_at - make_interval(secs => ${days * 86_400}) where email = ${address}`;
    });
    const stopped = async (address: string) => (await sql<{ at: string | null }[]>`select emails_stopped_at::text as at from users where email = ${address}`)[0]?.at ?? null;
    const pageSaved = (address: string) => settled(async () => (await sql`select 1 from pages p join users u on u.id = p.user_id where u.email = ${address}`).length > 0, (there) => there, 15_000);
    const keyOf = (m: { text: string } | undefined) => /\/emails\/([0-9a-f]{32})$/.exec(m?.text ?? "")?.[1] ?? "";
    /** A new account, signed in on the desk (the scene chosen first, so that its page is saved to the account as it signs in), its welcome come. */
    const newcomer = async (what: string) => {
      const p = await g.counted(), address = `${what}-${run}@example.com`;
      await g.toStudio(p);
      await g.chooseDesk(p);
      await g.signIn(p, address);
      return { p, address };
    };
    const stopNow = (p: Person) => p.page.eval<Stopping | null>(STOP_NOW);
    /** The page as it is drawn at each of LOOKS, into the evidence, and back at 1440 px light: whether it was whole on the screen at each, its words the same. */
    const pictures = async (p: Person, state: string) => {
      await p.page.send("Page.bringToFront");
      const seen: (Stopping | null)[] = [];
      for (const l of LOOKS) {
        await look(p.page, l);
        seen.push(await settled(() => stopNow(p), (now, before) => JSON.stringify(now) === JSON.stringify(before), 3000));
        writeFileSync(join(evidence, `stop-${state}-${l.width}-${l.dark ? "dark" : "light"}.png`), await p.page.screenshot());
      }
      await look(p.page, LOOKS[0]);
      check(`the stop page, ${state}, at 1440 and 375 px, light and dark: its words, the footer, nothing off the side`, seen.every((s) => !!s && s.inside && s.legal && s.title === seen[0]!.title && s.lead === seen[0]!.lead), seen.map((s) => s && { inside: s.inside, legal: s.legal }));
    };

    // ── the welcome, at the sign-in that made the account ───────────────────────────────────────
    const ana = await newcomer("onb-ana");
    await pageSaved(ana.address);
    const welcomed = await settled(() => Promise.resolve(to(ana.address)), (m) => m.length >= 1, 15_000);
    const again = await g.person();
    await g.toStudio(again);
    await g.signIn(again, ana.address);
    await sleep(1500); // not a wait for something to happen: time for a second welcome that should not come
    check("a new account signs in, on the desk, and its page is saved: the stand-in for Resend has the welcome, once, to its address, from Scena, every word of sheet AI's email 1, no headers; signed in again, in another browser, no second",
      welcomed.length === 1 && JSON.stringify(to(ana.address).map(({ to: t, from, subject, text, headers }) => ({ t, from, subject, text, headers: headers ?? null })))
        === JSON.stringify([{ t: ana.address, from: here.env.SCENA_EMAIL_FROM, ...welcomeEmail(origin), headers: null }]), subjects(ana.address));

    // ── a day on: the first reminder; three days on, the second; then nothing ───────────────────
    await aged(ana.address, 1.01);
    const twice = await Promise.all([nightly(), nightly()]);
    const first = (await settled(() => Promise.resolve(to(ana.address)), (m) => m.length >= 2, 15_000))[1];
    const firstKey = keyOf(first), firstStop = `${origin}/emails/${firstKey}`;
    const rows = await sql<{ kind: string; key: string | null; sent: boolean }[]>`select kind::text, key_sha256 as key, sent_at is not null as sent from onboarding_emails
      where user_id = (select id from users where email = ${ana.address}) order by kind`;
    check("a day old, the nightly job asked twice at once as the scheduler asks it: the first reminder, once, to her address, every word of sheet AI's email 2, its last link the stop page on this server's origin with a key of 32 hex digits, and the headers of a mail app's own \"Unsubscribe\"; its row keeps the key's SHA-256 alone",
      JSON.stringify(twice) === "[503,503]" && to(ana.address).length === 2 && first?.subject === SUBJECT["reminder-1"] && first.text === firstReminderEmail(origin, firstStop).text
      && JSON.stringify(first.headers) === JSON.stringify(unsubscribeHeaders(firstStop)) && JSON.stringify(rows) === JSON.stringify([{ kind: "reminder-1", key: keyHashOf(firstKey), sent: true }, { kind: "welcome", key: null, sent: true }]),
      { twice, subjects: subjects(ana.address), headers: first?.headers, rows: rows.map((r) => r.kind) });
    await aged(ana.address, 2);
    await nightly();
    const second = (await settled(() => Promise.resolve(to(ana.address)), (m) => m.length >= 3, 15_000))[2];
    const secondStop = `${origin}/emails/${keyOf(second)}`;
    await aged(ana.address, 1);
    // the job answers once its part has sent what it sends: nothing is left to come
    await nightly();
    check("three days old: the second and last reminder, every word of sheet AI's email 3, a stop link of its own and the headers; four days old, the job asked again: nothing, never a third",
      second?.subject === SUBJECT["reminder-2"] && second.text === secondReminderEmail(origin, secondStop).text && keyOf(second) !== firstKey
      && JSON.stringify(second.headers) === JSON.stringify(unsubscribeHeaders(secondStop)) && JSON.stringify(subjects(ana.address)) === JSON.stringify([SUBJECT.welcome, SUBJECT["reminder-1"], SUBJECT["reminder-2"]]),
      subjects(ana.address));

    // ── another account stops them from its first reminder: opened, nothing; pressed, stopped ───
    const bo = await newcomer("onb-bo");
    await pageSaved(bo.address);
    await aged(bo.address, 1.01);
    await nightly();
    const boKey = keyOf((await settled(() => Promise.resolve(to(bo.address)), (m) => m.length >= 2, 15_000))[1]);
    const boLink = `${origin}/emails/${boKey}`;
    const reader = await g.counted();
    await reader.page.goto(boLink);
    const asked = await settled(() => stopNow(reader), (s) => s?.buttons.length === 1, 10_000);
    const fetched = await fetch(boLink), fetchedHtml = await fetched.text();
    const viaHeader = await fetch(`${boLink}/stop`, { redirect: "manual" });
    check("its link opens \"Stop these emails?\", its sentence and one button at the card's width, the footer, with no sign-in; opened by Chrome and fetched again, nothing is written; out of search indexes, no cookie, the tab's name; the one-click address opened as a link leads to the page",
      asked?.title === STOP.title && asked.lead === STOP.text && JSON.stringify(asked.buttons) === JSON.stringify([STOP.stop]) && asked.wide && asked.legal && asked.inside
      && fetched.status === 200 && !fetched.headers.has("set-cookie") && fetchedHtml.includes('<meta name="robots" content="noindex"/>') && fetchedHtml.includes(`<title>${STOP.tab}</title>`)
      && viaHeader.status === 303 && viaHeader.headers.get("location") === `/emails/${boKey}` && (await stopped(bo.address)) === null && (await chrome.cookies(reader.context)).length === 0,
      { asked, status: fetched.status, viaHeader: [viaHeader.status, viaHeader.headers.get("location")] });
    await pictures(reader, "asked");
    await axeLooks(reader.page, "web stop asked", found);
    const k = keys(reader.page);
    const onButton = await k.tabTo("stop-press");
    await k.press("Enter");
    const done = await settled(() => stopNow(reader), (s) => s?.title === STOP.stopped, 10_000);
    const boStopped = await stopped(bo.address);
    await reader.page.goto(boLink);
    const reopened = await settled(() => stopNow(reader), (s) => !!s, 10_000);
    check("pressed by the keyboard (the button reached, named, showing its focus; Enter): \"You will get no more of these emails.\" and \"The emails your account needs still come.\", the focus on it; stopped in the database; opened again, the same, and nothing to press",
      onButton.ui === "stop-press" && onButton.name === STOP.stop && onButton.shown && done?.lead === STOP.stoppedText && done.focus === "stop-done" && !!boStopped
      && reopened?.title === STOP.stopped && reopened.lead === STOP.stoppedText && reopened.buttons.length === 0 && (await chrome.cookies(reader.context)).length === 0, { onButton, done, boStopped, reopened });
    await pictures(reader, "done");
    await axeLooks(reader.page, "web stop done", found);
    await aged(bo.address, 2);
    await nightly();
    check("stopped, three days old: no second reminder", JSON.stringify(subjects(bo.address)) === JSON.stringify([SUBJECT.welcome, SUBJECT["reminder-1"]]), subjects(bo.address));

    // ── a mail app's own "Unsubscribe": the one-click POST, from a mail provider's server ────────
    const cy = await newcomer("onb-cy");
    await pageSaved(cy.address);
    await aged(cy.address, 1.01);
    await nightly();
    const cyMail = (await settled(() => Promise.resolve(to(cy.address)), (m) => m.length >= 2, 15_000))[1]!;
    const unsubscribe = /^<(.*)>$/.exec(cyMail.headers?.["List-Unsubscribe"] ?? "")?.[1] ?? "";
    const madeUp = await fetch(`${origin}/emails/${newKey()}/stop`, { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    const posted = await fetch(unsubscribe, { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    const postedBody = await posted.text();
    await aged(cy.address, 2);
    await nightly();
    check("a mail app's own \"Unsubscribe\" posts \"List-Unsubscribe=One-Click\" to the header's address on this server's origin, with no cookie and no Origin of ours: 200, nothing in the answer, no redirect, no cookie; stopped, and no second reminder; a made-up key posted there, the same answer and nothing written",
      unsubscribe === `${origin}/emails/${keyOf(cyMail)}/stop` && posted.status === 200 && postedBody === "" && !posted.headers.has("location") && !posted.headers.has("set-cookie") && madeUp.status === 200
      && !!(await stopped(cy.address)) && JSON.stringify(subjects(cy.address)) === JSON.stringify([SUBJECT.welcome, SUBJECT["reminder-1"]]),
      { unsubscribe: unsubscribe.replace(/[0-9a-f]{32}/, "…"), posted: posted.status, madeUp: madeUp.status, subjects: subjects(cy.address) });

    // ── without JavaScript: the form posted, the answer drawn by the server ──────────────────────
    const bare = await g.person();
    await bare.page.send("Emulation.setScriptExecutionDisabled", { value: true });
    await bare.page.goto(secondStop);
    await settled(() => stopNow(bare), (s) => s?.buttons.length === 1, 10_000);
    await bare.keys.clickOn('[data-ui="stop-press"]');
    const bareDone = await settled(() => stopNow(bare).catch(() => null), (s) => s?.title === STOP.stopped, 15_000);
    check("without JavaScript (Ana's second reminder's link): the form posted, and \"You will get no more of these emails.\" drawn by the server; stopped", bareDone?.lead === STOP.stoppedText && !!(await stopped(ana.address)), bareDone);

    // ── links that do not work: one card for every kind ─────────────────────────────────────────
    const cyUser = (await sql<{ id: string }[]>`select id::text from users where email = ${cy.address}`)[0]!.id;
    const toDelete = (await accountToDelete(own.db, cyUser))!;
    const deleted = await deleteAccount(own.db, { userId: cyUser, seen: toDelete.page?.revisions ?? [] });
    const card = async (path: string) => { const r = await fetch(`${origin}${path}`); const html = await r.text();
      return { status: r.status, card: [STOP.gone, STOP.goneText].filter((w) => html.includes(w)).join(" | ") + (html.includes(STOP.title) ? " | the question" : ""), noindex: html.includes('<meta name="robots" content="noindex"/>'), cookie: r.headers.has("set-cookie") }; };
    const kinds = [await card(`/emails/${newKey()}`), await card("/emails/not-a-key"), await card(`/emails/${keyOf(cyMail).toUpperCase()}`), await card(`/emails/${keyOf(cyMail)}`)];
    await reader.page.goto(`${origin}/emails/${keyOf(cyMail)}`);
    await settled(() => stopNow(reader), (s) => s?.title === STOP.gone, 10_000);
    check("a made-up key, one of the wrong shape, one in capitals and the key of an account deleted: each the same card, drawn by the server, \"This link does not work any more.\" and \"If emails you do not want still come, reply to one and tell us.\", nothing to press, out of search indexes, no cookie",
      deleted.ok && kinds.every((x) => x.status === 200 && x.card === `${STOP.gone} | ${STOP.goneText}` && x.noindex && !x.cookie), kinds);
    await pictures(reader, "gone");
    await axeLooks(reader.page, "web stop gone", found);

    // ── "Your page is live", at the first publish ────────────────────────────────────────────────
    const pub = publishingPeople(g, here, chrome);
    const dee = await newcomer("onb-dee"), handle = `onb-dee-${run}`;
    await pageSaved(dee.address);
    await pub.fillLinks(dee.p);
    await g.indicatorAt(dee.p, "saved");
    await dee.p.keys.clickOn('[data-ui="publish"]');
    await settled(() => dee.p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
    await dee.p.keys.typeInto(FIELD, handle);
    await settled(() => dee.p.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
    await dee.p.keys.clickOn('[data-ui="address-take"]');
    const liveShown = await settled(() => pub.shown(dee.p), (d) => d?.kind === "live-dialog", 15_000);
    await pub.closeShown(dee.p);
    const live = (await settled(() => Promise.resolve(to(dee.address)), (m) => m.length >= 2, 15_000))[1];
    await aged(dee.address, 1.5);
    await nightly();
    await g.typeTitle(dee.p, "Letters, published again");
    await g.indicatorAt(dee.p, "saved", 15_000);
    const republished = await pub.publishNow(dee.p);
    await pub.closeShown(dee.p);
    await sleep(1500); // not a wait for something to happen: time for an email that should not come
    check("an account publishes for the first time: \"Your page is live\" in the studio, and by email, once, every word of sheet AI's email 4, its address (publicUrl), the dialog's two ways into a bio, the stats page on this server's origin, no headers; a day and a half old, no reminder; published again with a change, nothing",
      liveShown?.kind === "live-dialog" && live?.subject === SUBJECT.live && live.text === liveEmail(origin, { address: handle, domain: null }).text && live.text.includes(publicUrl(handle)) && !live.headers
      && republished.shown?.kind === "live-dialog" && JSON.stringify(subjects(dee.address)) === JSON.stringify([SUBJECT.welcome, SUBJECT.live]), subjects(dee.address));

    // ── a sign-in while the email service fails: signed in, the welcome sent by the nightly job ──
    const eve = await (async () => {
      here.stand.fail.email = 503;
      try {
        const signedIn = await newcomer("onb-eve");
        await settled(() => Promise.resolve(own.server.said()), (s) => s.includes("emails: a welcome was not sent"), 15_000);
        return signedIn;
      } finally {
        here.stand.fail.email = undefined;
      }
    })();
    const where = await g.where(eve.p);
    const unsent = await sql<{ sent: boolean }[]>`select sent_at is not null as sent from onboarding_emails where kind = 'welcome' and user_id = (select id from users where email = ${eve.address})`;
    await sql`update onboarding_emails set claimed_at = claimed_at - interval '11 minutes' where user_id = (select id from users where email = ${eve.address})`;
    await Promise.all([nightly(), nightly()]);
    const late = await settled(() => Promise.resolve(to(eve.address)), (m) => m.length >= 1, 15_000);
    await nightly();
    check("a sign-in while the email service refuses: signed in all the same, in the studio; the welcome's row kept, unsent; ten minutes on, the nightly job, asked twice at once, sends it once, every word; asked again, nothing",
      where === "/studio" && JSON.stringify(unsent) === JSON.stringify([{ sent: false }]) && late.length === 1 && to(eve.address).length === 1 && to(eve.address)[0]!.text === welcomeEmail(origin).text, { where, unsent, subjects: subjects(eve.address) });

    // ── what went, and what was said ─────────────────────────────────────────────────────────────
    // Ana's three, Bo's two, Cy's two, Dee's two, Eve's one
    const mine = here.stand.mail.filter((m) => m.to.endsWith(`-${run}@example.com`)), addresses = [ana, bo, cy, dee, eve].map((x) => x.address);
    check("no email of these names any address, another account's or its own, and none but the two reminders carries headers",
      mine.length === 10 && mine.every((m) => !m.text.includes("@") && !m.subject.includes("@")) && mine.every((m) => !!m.headers === (m.subject === SUBJECT["reminder-1"] || m.subject === SUBJECT["reminder-2"])),
      mine.map((m) => `${m.subject}${m.headers ? " (headers)" : ""}`));
    const said = own.server.said(), keysSent = mine.map(keyOf).filter(Boolean);
    const runs = said.split("\n").filter((l) => l.includes("welcomes sent again")), failures = said.split("\n").filter((l) => /^emails: |^nightly: (no reminder|a reminder|a welcome)/.test(l));
    check("the server's log says how many each night sent, and of the emails' failures only the one the checks provoked; it names no address and no key",
      runs.some((l) => /welcomes sent again 1, reminders sent 0,/.test(l)) && runs.some((l) => /welcomes sent again 0, reminders sent 1,/.test(l))
      && failures.join("\n") === "emails: a welcome was not sent, and the nightly job sends it again within the account's first day: Resend answered 503"
      && addresses.every((a) => !said.includes(a)) && keysSent.every((key) => !said.includes(key)), { runs: runs.length, failures });
    const logged = g.errors();
    check("no error logged in a browser on the emails' server", logged.length === 0, logged.join(" | ").slice(0, 600));
  } finally {
    await g.done();
    await own.close();
  }
  check("axe finds nothing on the stop page (asked, stopped, a link that does not work), at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);
}
