// The emails of an account's first days (item 25; docs/adr/0026-onboarding-emails.md): the four
// emails to the letter of sheet AI, with a domain and without; the stop page's words; the welcome for
// the sign-in that made the account alone, and "Your page is live", each once, never throwing when the
// email service fails or does not answer; the nightly part (each due once, two runs at once, a failure
// taking the claim back or, for the welcome, keeping it, the night's limit, the run's time); the
// headers of a mail app's own "Unsubscribe" on the two reminders and on no other email, as Resend's
// stand-in takes them; the stop by a press and by the one-click POST, never by opening, every key that
// does not work answered the same. With DATABASE_URL, a night end to end with @scena/db's own queries.
// The rules of who is due, on Postgres, are packages/db/test/onboard.test.ts's; "Your page is live"
// asked for by the first publish alone, test/publishing.test.ts's; the end to end in Chrome,
// tools/onboard-checks.ts's.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { claimEmail, createPage, createUser, dueEmails, emailSent, emailsByKey, stopEmails, unclaimEmail, type Database, type Due, type EmailRow, type User } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import type { Settled } from "../auth/profile.ts";
import { QUESTION } from "../gate/messages.ts";
import { isKey, keyHashOf, newKey } from "../link-key.ts";
import { STOP_ASKED, STOP_GONE, STOPPED } from "../onboard/answer.ts";
import { oneClick, pageIsLive, remind, SENT_A_NIGHT, STOP_PATH, stopAsked, stopFor, unsubscribeHeaders, welcome, type LiveQueries, type RemindQueries, type StopQueries } from "../onboard/emails.ts";
import { firstReminderEmail, liveEmail, secondReminderEmail, STOP, SUBJECT, welcomeEmail } from "../onboard/messages.ts";
import { readEmailConfig } from "../publishing/config.ts";
import { mailerOf, type Email } from "../publishing/outside.ts";
import { USER, clone } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
const SITE = "https://app.scena.example";
const STOP_LINK = `${SITE}/emails/4f1c9a2e7b`;

describe("the four emails and the stop page's words (onboard/messages.ts)", () => {
  test("the welcome, to the letter of sheet AI: no stop link", () => {
    expect(welcomeEmail(SITE)).toEqual({ subject: "Welcome to Scena", text: `Hello,

Your Scena account is ready. There is no password to remember: you sign in with a link we email you, or with Google.

Your page is made in the studio:
https://app.scena.example/studio

Give each drawing a link, then press Publish and choose your page's address. From then on, anyone with the address can see your page.

If you have a question, reply to this email.

Scena` });
  });

  test("the two reminders, to the letter: each ends, after \"Scena\", with the link that stops them", () => {
    expect(firstReminderEmail(SITE, STOP_LINK)).toEqual({ subject: "Your page is not published yet", text: `Hello,

Your page is saved in your studio, and nobody else can see it yet:
https://app.scena.example/studio

To put it online, press Publish and choose its address. If a drawing still needs its link, the studio shows you which.

You can go on changing your page afterwards. Each change goes out when you press Publish again.

Scena

To stop these emails:
https://app.scena.example/emails/4f1c9a2e7b` });
    expect(secondReminderEmail(SITE, STOP_LINK)).toEqual({ subject: "Your page is still waiting", text: `Hello,

Your page is still in your studio, not yet online:
https://app.scena.example/studio

It does not have to be finished. Once each drawing has its link you can publish, and change anything later.

If something is in the way, reply to this email and tell us what.

This is the last reminder. Your work stays saved.

Scena

To stop these emails:
https://app.scena.example/emails/4f1c9a2e7b` });
  });

  test("\"Your page is live\", to the letter: the public address, or the domain while one is live, as the dialog hands it over; the dialog's two ways into a bio; the stats page; no stop link", () => {
    const text = `Hello,

Your page is online:
https://scena.example/pia

Put it in your bio:

Instagram. Edit profile, then Links, then Add external link. Paste the address.

TikTok. Edit profile, then Website. Paste the address.

When you send the address in a message, most apps show a picture of your page with it. The picture is drawn from your page each time you publish.

Your stats page shows how often your page is viewed and which links are followed:
https://app.scena.example/stats

Scena`;
    expect(liveEmail(SITE, { address: "pia", domain: null })).toEqual({ subject: "Your page is live", text });
    expect(liveEmail(SITE, { address: "pia", domain: "links.yourname.com" }).text).toBe(text.replace("https://scena.example/pia", "https://links.yourname.com"));
    for (const e of [welcomeEmail(SITE), liveEmail(SITE, { address: "pia", domain: null })]) expect(e.text).not.toMatch(/stop|\/emails\//i);
    expect(SUBJECT).toEqual({ welcome: "Welcome to Scena", "reminder-1": "Your page is not published yet", "reminder-2": "Your page is still waiting", live: "Your page is live" });
  });

  test("the stop page's words, to the letter; \"This link does not work any more.\" the question's own sentence, one constant for both", () => {
    expect([STOP.title, STOP.text, STOP.stop, STOP.stopped, STOP.stoppedText, STOP.gone, STOP.goneText]).toEqual(["Stop these emails?",
      "Scena will send you no more reminders or questions. You still get the emails your account needs: sign-in links, and anything about a payment or your page being taken down.",
      "Stop these emails", "You will get no more of these emails.", "The emails your account needs still come.", "This link does not work any more.", "If emails you do not want still come, reply to one and tell us."]);
    expect(STOP.gone).toBe(QUESTION.gone);
    // not drawn, approved by the founder on 17 December 2026 (docs/adr/0026-onboarding-emails.md): the tab's name, and a press not recorded
    expect([STOP.tab, STOP.failed]).toEqual(["Stop these emails · Scena", "These emails could not be stopped just now. Try again in a moment."]);
  });
});

/** Queries that keep each email's row in memory as the database would (one an account and email), with a mailer; what was claimed, sent, taken back and mailed. */
function sending(over: Partial<RemindQueries & LiveQueries> = {}, due: Due[] = []) {
  const rows = new Map<string, { keySha256: string | null; sent: boolean }>(), mails: Email[] = [];
  const id = (r: EmailRow) => `${r.userId} ${r.kind}`;
  const q: RemindQueries & LiveQueries = {
    claim: async (r) => { if (rows.has(id(r))) return false; rows.set(id(r), { keySha256: r.keySha256, sent: false }); return true; },
    sent: async (r) => { const row = rows.get(id(r)); if (row?.keySha256 === r.keySha256) row.sent = true; },
    unclaim: async (r) => { const row = rows.get(id(r)); if (row?.keySha256 !== r.keySha256 || row.sent) return false; rows.delete(id(r)); return true; },
    due: async (limit) => due.filter((d) => !rows.has(`${d.userId} ${d.kind}`)).slice(0, limit),
    emailOf: async () => "pia@example.com",
    mail: { send: async (m) => { mails.push(m); } }, site: SITE, newKey, ...over,
  };
  return { q, rows, mails };
}
const PROFILE: User = { id: USER, email: "pia@example.com", displayName: null, locale: "en", isAdmin: false, createdAt: new Date(0), lastSeenAt: null, waitingSince: null };
const made: Settled = { ok: true, profile: PROFILE, created: true };
const failing = (why: string) => ({ send: async () => { throw new Error(why); } });

describe("the welcome and \"Your page is live\" (onboard/emails.ts)", () => {
  test("the welcome goes for the sign-in that made the account alone, once, to its own address, its row written first and marked sent; another sign-in, or one refused, sends none", async () => {
    const { q, rows, mails } = sending();
    await welcome(q, { ...made, created: false });
    await welcome(q, { ok: false, notice: "taken", problems: ["email: another account uses this address"] });
    expect(mails).toEqual([]);
    await welcome(q, made);
    await welcome(q, made);
    expect(mails).toEqual([{ to: "pia@example.com", ...welcomeEmail(SITE) }]);
    expect(rows.get(`${USER} welcome`)).toEqual({ keySha256: null, sent: true });
    // a server with no email service, or no address of its own: nothing, and no row
    await welcome(null, made);
    expect(mails).toHaveLength(1);
  });

  test("the email service failing or not answering: the welcome's row stays unsent, for the nightly job, the reason logged without the address; it never throws, and a database that fails as it is claimed is logged too", async () => {
    const said = quiet();
    for (const why of ["Resend answered 503", "Resend did not answer (TimeoutError)"]) {
      const { q, rows } = sending({ mail: failing(why) });
      await expect(welcome(q, made)).resolves.toBeUndefined();
      expect(rows.get(`${USER} welcome`)).toEqual({ keySha256: null, sent: false });
    }
    await expect(welcome(sending({ claim: async () => { throw new Error("connect ECONNREFUSED"); } }).q, made)).resolves.toBeUndefined();
    expect(said.mock.calls.map((c) => c[0])).toEqual([
      "emails: a welcome was not sent, and the nightly job sends it again within the account's first day: Resend answered 503",
      "emails: a welcome was not sent, and the nightly job sends it again within the account's first day: Resend did not answer (TimeoutError)",
      "emails: a welcome could not be claimed, so none is sent: connect ECONNREFUSED",
    ]);
    expect(said.mock.calls.flat().join(" ")).not.toMatch(/@example\.com|[0-9a-f]{8}-/);
  });

  test("\"Your page is live\" once an account, to its own address, with what the publish handed over; not taken, its row taken back and let go; never throws; an account with no address any more, nothing", async () => {
    const { q, rows, mails } = sending();
    await pageIsLive(q, USER, { address: "pia", domain: "links.yourname.com" });
    await pageIsLive(q, USER, { address: "pia", domain: null });
    expect(mails).toEqual([{ to: "pia@example.com", ...liveEmail(SITE, { address: "pia", domain: "links.yourname.com" }) }]);
    expect(rows.get(`${USER} live`)).toEqual({ keySha256: null, sent: true });
    const said = quiet(), down = sending({ mail: failing("Resend answered 500") });
    await expect(pageIsLive(down.q, USER, { address: "pia", domain: null })).resolves.toBeUndefined();
    expect(down.rows.size).toBe(0);
    await expect(pageIsLive(sending({ emailOf: async () => { throw new Error("connect ECONNREFUSED"); } }).q, USER, { address: "pia", domain: null })).resolves.toBeUndefined();
    expect(said.mock.calls.map((c) => c[0])).toEqual(["emails: \"Your page is live\" was not sent, and is not sent again: Resend answered 500", "emails: \"Your page is live\" could not be claimed, so it is not sent: connect ECONNREFUSED"]);
    const gone = sending({ emailOf: async () => null });
    await pageIsLive(gone.q, USER, { address: "pia", domain: null });
    await pageIsLive(null, USER, { address: "pia", domain: null });
    expect([gone.mails, gone.rows.size]).toEqual([[], 0]);
  });
});

describe("the sign-in that makes the account (auth/server.ts, settleSignIn)", () => {
  test("is settled before its welcome runs, which comes after its answer: a sign-in neither waits for an email service that does not answer, nor fails when it fails", async () => {
    const later: (() => Promise<void>)[] = [], held: Email[] = [];
    let mail: RemindQueries["mail"] = { send: () => new Promise(() => {}) };
    let profile: User | null = null;
    vi.doMock("server-only", () => ({}));
    vi.doMock("next/server", () => ({ after: (task: () => Promise<void>) => { later.push(task); } }));
    vi.doMock("@scena/db", async () => ({ ...(await vi.importActual<typeof import("@scena/db")>("@scena/db")), connect: () => ({}),
      getUser: async () => profile, createUser: async () => { profile = PROFILE; return { ok: true, user: PROFILE }; } }));
    // the email service as it is when the task runs
    vi.doMock("../onboard/queries.ts", () => ({ sendQueries: () => sending({ mail }).q }));
    try {
      vi.resetModules();
      const { settleSignIn } = await import("../auth/server.ts");
      const signOut = vi.fn(async () => ({ error: null }));
      const supabase = { auth: { signOut } } as unknown as Parameters<typeof settleSignIn>[0];
      // the sign-in that makes the account: signed in, its welcome waiting for the answer to have gone, an email service that never answers not waited for
      expect(await settleSignIn(supabase, { id: USER, email: "pia@example.com" })).toBeNull();
      expect([later.length, signOut.mock.calls.length]).toEqual([1, 0]);
      void later[0]!();
      // a service that refuses: the next account's sign-in the same, its welcome logged after
      profile = null;
      mail = { send: async () => { throw new Error("Resend answered 503"); } };
      const said = quiet();
      expect(await settleSignIn(supabase, { id: USER, email: "pia@example.com" })).toBeNull();
      await later[1]!();
      expect(said.mock.calls.map((c) => c[0])).toEqual(["emails: a welcome was not sent, and the nightly job sends it again within the account's first day: Resend answered 503"]);
      // a sign-in of an account there already: its task sends nothing
      mail = { send: async (m) => { held.push(m); } };
      expect(await settleSignIn(supabase, { id: USER, email: "pia@example.com" })).toBeNull();
      await later[2]!();
      expect(held).toEqual([]);
    } finally {
      delete (globalThis as { scenaDatabase?: unknown }).scenaDatabase;
      for (const name of ["server-only", "next/server", "@scena/db", "../onboard/queries.ts"]) vi.doUnmock(name);
    }
  });
});

describe("the nightly part (onboard/emails.ts, remind)", () => {
  const people = (n: number, kind: Due["kind"]) => Array.from({ length: n }, (_, i): Due => ({ userId: randomUUID(), email: `${kind}${i}@example.com`, kind }));
  const stopKeyOf = (m: Email) => /\/emails\/([0-9a-f]{32})$/.exec(m.text)?.[1] ?? "";

  test("each email due goes once: a reminder with a stop link of its own on the app's origin, its key's hash alone in its row, and the headers of a mail app's \"Unsubscribe\"; a welcome again with neither; run again, nothing", async () => {
    const due = [...people(1, "welcome"), ...people(1, "reminder-1"), ...people(1, "reminder-2")];
    const { q, rows, mails } = sending({}, due);
    expect(await remind(q, () => true)).toEqual({ welcomed: 1, reminded: 2, failed: 0, waiting: 0 });
    expect(mails.map((m) => m.to)).toEqual(due.map((d) => d.email));
    expect(mails[0]).toEqual({ to: due[0]!.email, ...welcomeEmail(SITE) });
    for (const [i, write] of [[1, firstReminderEmail], [2, secondReminderEmail]] as const) {
      const m = mails[i]!, key = stopKeyOf(m), stop = `${SITE}${STOP_PATH}/${key}`;
      expect(isKey(key)).toBe(true);
      expect(m).toEqual({ to: due[i]!.email, ...write(SITE, stop), headers: { "List-Unsubscribe": `<${stop}/stop>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
      expect(rows.get(`${due[i]!.userId} ${due[i]!.kind}`)).toEqual({ keySha256: keyHashOf(key), sent: true });
    }
    expect(stopKeyOf(mails[1]!)).not.toBe(stopKeyOf(mails[2]!));
    expect(await remind(q, () => true)).toEqual({ welcomed: 0, reminded: 0, failed: 0, waiting: 0 });
    expect(mails).toHaveLength(3);
  });

  test("two runs at once: an email whose row another run wrote first is not sent by this one", async () => {
    const due = people(3, "reminder-1"), { q, mails } = sending({}, due);
    const both = await Promise.all([remind(q, () => true), remind({ ...q, due: async () => due }, () => true)]);
    expect(both.reduce((n, r) => n + r.reminded, 0)).toBe(3);
    expect(mails.map((m) => m.to).sort()).toEqual(due.map((d) => d.email).sort());
  });

  test("the email service failing: a reminder's row is taken back and it is due again; a welcome's is kept, and let go; the log names no one", async () => {
    const due = [...people(1, "reminder-1"), ...people(1, "welcome")], fail = { on: true };
    const { q, rows, mails } = sending({}, due);
    const flaky: RemindQueries = { ...q, mail: { send: async (m) => { if (fail.on) throw new Error("Resend answered 503"); mails.push(m); } } };
    const said = quiet();
    expect(await remind(flaky, () => true)).toEqual({ welcomed: 0, reminded: 0, failed: 2, waiting: 0 });
    expect([rows.has(`${due[0]!.userId} reminder-1`), rows.get(`${due[1]!.userId} welcome`)]).toEqual([false, { keySha256: null, sent: false }]);
    expect(said.mock.calls.map((c) => c[0])).toEqual(["nightly: a reminder was not sent, and is due again: Resend answered 503", "nightly: a welcome was not sent again, and is let go: Resend answered 503"]);
    fail.on = false;
    expect(await remind(flaky, () => true)).toEqual({ welcomed: 0, reminded: 1, failed: 0, waiting: 0 });
    expect(said.mock.calls.flat().join(" ")).not.toMatch(/@example\.com|[0-9a-f]{8}-/);
  });

  test("the night's limit: SENT_A_NIGHT at most, the rest the nights after; the run's time: those not reached wait, and nothing is written for them", async () => {
    const due = people(SENT_A_NIGHT + 3, "reminder-2"), { q, rows } = sending({}, due);
    let asked = 0;
    expect(await remind({ ...q, due: async (limit) => { asked = limit; return q.due(limit); } }, () => true)).toMatchObject({ reminded: SENT_A_NIGHT });
    expect([asked, SENT_A_NIGHT]).toEqual([100, 100]);
    expect((await remind(q, () => true)).reminded).toBe(3);
    const later = sending({}, people(3, "reminder-1"));
    let left = 1;
    expect(await remind(later.q, () => left-- > 0)).toEqual({ welcomed: 0, reminded: 1, failed: 0, waiting: 2 });
    expect([later.rows.size, rows.size]).toEqual([1, SENT_A_NIGHT + 3]);
  });

  test("the headers reach Resend's stand-in on the two reminders and on no other email, as Send email takes them", async () => {
    const stand: StandIns = await startOutside(memoryStore().store);
    try {
      const email = readEmailConfig(stand.env);
      if (!email?.ok) throw new Error("the stand-in's email configuration is not one");
      const due = [...people(1, "welcome"), ...people(1, "reminder-1"), ...people(1, "reminder-2")];
      const { q } = sending({ mail: mailerOf(email.config) }, due);
      await remind(q, () => true);
      await pageIsLive(q, USER, { address: "pia", domain: null });
      const sent = stand.mail.map((m) => [m.subject, m.headers ?? null]);
      expect(sent.map(([s, h]) => [s, !!h])).toEqual([[SUBJECT.welcome, false], [SUBJECT["reminder-1"], true], [SUBJECT["reminder-2"], true], [SUBJECT.live, false]]);
      for (const m of stand.mail.filter((x) => x.headers)) expect(m.headers).toEqual(unsubscribeHeaders(`${SITE}${STOP_PATH}/${/\/emails\/([0-9a-f]{32})$/.exec(m.text)![1]}`));
    } finally {
      await stand.close();
    }
  });
});

describe("the stop (onboard/emails.ts)", () => {
  /** The stop's queries over rows by a key's hash, each whether its account stopped; what was asked. */
  function stopping(rows: Map<string, boolean>, over: Partial<StopQueries> = {}) {
    const asked: string[] = [];
    const q: StopQueries = {
      find: async (h) => { asked.push(`find ${h}`); return rows.has(h) ? { found: true, stopped: rows.get(h)! } : { found: false }; },
      stop: async (h) => { asked.push(`stop ${h}`); if (!rows.has(h)) return false; rows.set(h, true); return true; },
      ...over,
    };
    return { q, asked };
  }
  const form = (key: string) => { const f = new FormData(); f.set("key", key); return f; };

  test("opening reads and writes nothing; the press stops them, and opened again the page says so; the one-click POST stops them too, by its key alone", async () => {
    const key = newKey(), other = newKey(), rows = new Map([[keyHashOf(key), false], [keyHashOf(other), false]]), { q, asked } = stopping(rows);
    expect(await stopAsked(q, key)).toEqual(STOP_ASKED);
    expect(await stopAsked(q, key)).toEqual(STOP_ASKED);
    expect(asked.every((a) => a.startsWith("find "))).toBe(true);
    expect(rows.get(keyHashOf(key))).toBe(false);
    expect(await stopFor(q, form(key))).toEqual(STOPPED);
    expect(await stopAsked(q, key)).toEqual(STOPPED);
    expect(await stopFor(q, form(key))).toEqual(STOPPED);
    expect(await oneClick(q, other)).toBe(200);
    expect(rows.get(keyHashOf(other))).toBe(true);
  });

  test("every key that does not work, whatever the kind (of the wrong shape, made up, or its account gone), is answered the same, and one of the wrong shape asks nothing; a stop that could not be recorded says so, and the one-click POST answers 503", async () => {
    const key = newKey(), { q, asked } = stopping(new Map([[keyHashOf(key), false]]));
    expect([await stopAsked(q, newKey()), await stopFor(q, form(newKey())), await oneClick(q, newKey())]).toEqual([STOP_GONE, STOP_GONE, 200]);
    const before = asked.length;
    for (const bad of ["", "nope", `${key}x`, key.toUpperCase(), "../emails", key.slice(1)]) {
      expect([await stopAsked(q, bad), await stopFor(q, form(bad)), await oneClick(q, bad)]).toEqual([STOP_GONE, STOP_GONE, 200]);
    }
    expect(asked.length).toBe(before);
    const said = quiet(), down = stopping(new Map(), { stop: async () => { throw new Error("connect ECONNREFUSED"); } });
    expect([await stopFor(down.q, form(key)), await oneClick(down.q, key)]).toEqual([{ kind: "asked", problem: STOP.failed }, 503]);
    expect(said.mock.calls.map((c) => c[0])).toEqual(["emails: a stop could not be recorded: connect ECONNREFUSED", "emails: a stop could not be recorded: connect ECONNREFUSED"]);
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/onboard.test.ts: the emails' tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the emails of an account's first days on Postgres, with @scena/db's own queries (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  const queries = (mail: RemindQueries["mail"]): RemindQueries & LiveQueries => ({
    claim: (r) => claimEmail(db, r), sent: (r) => emailSent(db, r), unclaim: (r) => unclaimEmail(db, r), due: (limit) => dueEmails(db, limit),
    emailOf: async () => null, mail, site: SITE, newKey,
  });
  const aged = (userId: string, days: number) => db.$client`update users set created_at = now() - make_interval(secs => ${days * 86_400}) where id = ${userId}`;
  const claimedAgo = (userId: string, hours: number) => db.$client`update onboarding_emails set claimed_at = now() - make_interval(secs => ${hours * 3600}) where user_id = ${userId}`;

  test("a night end to end: welcomed as the account is made; a day on, the first reminder; three days on, the second; again, nothing; two runs at once, one email; the other account stops them from its first, and gets no second; the keys' hashes alone kept", async () => {
    const mails: Email[] = [], mail = { send: async (m: Email) => { mails.push(m); } };
    const someone = async (n: number) => {
      const user = await createUser(db, { id: randomUUID(), email: `night-${n}-${Date.now().toString(36)}@example.com` });
      if (!user.ok) throw new Error("no user");
      await welcome(queries(mail), { ok: true, profile: user.user, created: true });
      await createPage(db, { userId: user.user.id, draft: { ...clone(PIA_PAGE), handle: `night-${n}-${Date.now().toString(36)}` } });
      return user.user;
    };
    const pia = await someone(1), bo = await someone(2);
    const to = (u: User) => mails.filter((m) => m.to === u.email).map((m) => m.subject);
    expect([to(pia), to(bo)]).toEqual([[SUBJECT.welcome], [SUBJECT.welcome]]);
    // a day on: the two runs at once send each its first reminder once
    await aged(pia.id, 1.01); await aged(bo.id, 1.01);
    const night = await Promise.all([remind(queries(mail), () => true), remind(queries(mail), () => true)]);
    expect(night.reduce((n, r) => n + r.reminded, 0)).toBe(2);
    expect([to(pia), to(bo)]).toEqual([[SUBJECT.welcome, SUBJECT["reminder-1"]], [SUBJECT.welcome, SUBJECT["reminder-1"]]]);
    // Bo stops them from his: opening his link writes nothing; the press does
    const boKey = /\/emails\/([0-9a-f]{32})$/.exec(mails.findLast((m) => m.to === bo.email)!.text)![1]!;
    const page: StopQueries = { find: (h) => emailsByKey(db, h), stop: (h) => stopEmails(db, h) };
    expect(await stopAsked(page, boKey)).toEqual(STOP_ASKED);
    expect(await stopAsked(page, boKey)).toEqual(STOP_ASKED);
    expect(await stopFor(page, (() => { const f = new FormData(); f.set("key", boKey); return f; })())).toEqual(STOPPED);
    // three days on: Pia's second, Bo nothing; again: nothing at all
    for (const u of [pia, bo]) { await aged(u.id, 3.01); await claimedAgo(u.id, 48); }
    expect(await remind(queries(mail), () => true)).toEqual({ welcomed: 0, reminded: 1, failed: 0, waiting: 0 });
    expect(await remind(queries(mail), () => true)).toEqual({ welcomed: 0, reminded: 0, failed: 0, waiting: 0 });
    expect([to(pia), to(bo)]).toEqual([[SUBJECT.welcome, SUBJECT["reminder-1"], SUBJECT["reminder-2"]], [SUBJECT.welcome, SUBJECT["reminder-1"]]]);
    // the database keeps the keys' hashes alone
    const kept = JSON.stringify(await db.$client`select * from onboarding_emails`);
    for (const m of mails) { const key = /\/emails\/([0-9a-f]{32})$/.exec(m.text)?.[1]; if (key) expect(kept).not.toContain(key); }
  }, 30_000);
});
