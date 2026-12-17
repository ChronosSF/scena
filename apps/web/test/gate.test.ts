// Gate 1's numbers on /admin, the list and the one question (item 23b; docs/adr/0024-gate-numbers.md):
// the six facts as sheet AG draws them, each met or missed at its edges, "None yet", fewer than 30
// answers; the list joined and left by the session's account alone; the nightly part (who is asked,
// once, the night's limit, the email service failing, the run's time) and the email to the letter; the
// page's answer (the three, changed, a key that is not one, a made-up key and an account gone answered
// alike, opening records nothing). With DATABASE_URL, the nightly part and the page on Postgres with
// @scena/db's own queries. The rules of each number on Postgres are packages/db/test/gate.test.ts's;
// the end to end, in Chrome, tools/gate-checks.ts's.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { answerQuestion, changeHandle, claimQuestion, createPage, createUser, deleteAccount, accountToDelete, dueForQuestion, gateNumbers, publishPage, questionByKey, questionSent, unclaimQuestion,
  type Answer, type Database, type GateNumbers } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { GATE } from "../activation/funnel.ts";
import { ASKED, GONE } from "../gate/answer.ts";
import { listFor, type ListQueries } from "../gate/list.ts";
import { LIST, QUESTION } from "../gate/messages.ts";
import { PAGES, pagesView } from "../gate/numbers.ts";
import { ASKED_A_NIGHT, QUESTION_PATH, answerFor, askQuestions, questionAsked, questionEmail, type AnswerQueries, type AskQueries } from "../gate/question.ts";
import { isKey, keyHashOf, newKey } from "../link-key.ts";
import type { Email } from "../publishing/outside.ts";
import { BIO_HOSTS, SITES } from "../stats/view.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
const ID = "11111111-1111-4111-8111-111111111111";

describe("/admin's \"Pages and Pro\" (gate/numbers.ts)", () => {
  const sheet: GateNumbers = { published: 412, online: 150, inBio: 57, onPro: 9, paying: 21, waiting: 37, answers: 35, very: 15 };
  const facts = (g: Partial<GateNumbers> = {}) => pagesView({ ...sheet, ...g });

  test("the sheet's six facts, to the letter: each value, what a share is a share of, and its target met or missed", () => {
    expect(facts()).toEqual([
      { title: "Published pages", value: "412", target: "Gate 1 asks for 300 or more", met: true },
      { title: "Still in a bio", value: "38%", of: "57 of 150 pages online for 30 days had Instagram or TikTok visits in the last 7 days", target: "Gate 1 asks for 40% or more", met: false },
      { title: "On Pro", value: "6%", of: "9 of 150 pages online for 30 days", target: "Gate 1 asks for 5% or more", met: true },
      { title: "Paying customers", value: "21", target: "Gate 1 asks for 30 or more", met: false },
      { title: "Waiting to publish their own drawings", value: "37", target: "Gate 1 asks for 50 or more", met: false },
      { title: "Would be very disappointed without Scena", value: "43%", of: "15 of 35 answers", target: "Gate 1 asks for 40% or more, of 30 answers or more", met: true },
    ]);
    expect([PAGES.title, PAGES.tally, PAGES.about, PAGES.note]).toEqual(["Pages and Pro", "Today",
      "What Gate 1 asks of the pages that are online, of who pays, and of what people say. Activation is above and speed below.", "The pilot with eight illustrators is counted by hand."]);
    expect(PAGES.unread).toBe("The numbers could not be read just now. Reload the page to try again.");
  });

  test("each count's target at its edge: met at the target, missed one under it", () => {
    const met = (g: Partial<GateNumbers>) => facts(g).map((f) => f.met);
    expect(met({ published: GATE.published, paying: GATE.paying, waiting: GATE.waiting })).toEqual([true, false, true, true, true, true]);
    expect(met({ published: GATE.published - 1, paying: GATE.paying - 1, waiting: GATE.waiting - 1 })).toEqual([false, false, true, false, false, true]);
    expect(facts({ published: 12_345 })[0]!.value).toBe("12,345");
  });

  test("a share is met as it is shown: 40% is never shown missed, 39% never met; On Pro's 5% likewise", () => {
    // 59.6 of 150 is not a count; 119 of 300 is 39.67%, shown 40%; 118 of 300 is 39.33%, shown 39%
    expect(facts({ online: 300, inBio: 119 })[1]).toMatchObject({ value: "40%", met: true });
    expect(facts({ online: 300, inBio: 118 })[1]).toMatchObject({ value: "39%", met: false });
    expect(facts({ online: 200, onPro: 9 })[2]).toMatchObject({ value: "5%", met: true });
    expect(facts({ online: 200, onPro: 8 })[2]).toMatchObject({ value: "4%", met: false });
    expect(facts({ online: 1000, onPro: 1 })[2]).toMatchObject({ value: "<1%", met: false });
  });

  test("nothing to go by: no page online for 30 days is \"None yet\" and why, neither met nor missed, for both shares; fewer than 30 answers shown and neither met nor missed; none at all, \"None yet\"", () => {
    const none = facts({ online: 0, inBio: 0, onPro: 0 });
    for (const f of [none[1]!, none[2]!]) expect(f).toEqual({ title: f.title, value: "None yet", target: "No page has been online for 30 days.", met: null });
    expect(facts({ answers: 12, very: 4 })[5]).toEqual({ title: "Would be very disappointed without Scena", value: "33%", of: "4 of 12 answers", target: "Gate 1 asks for 40% or more, of 30 answers or more", met: null });
    expect(facts({ answers: 29, very: 29 })[5]!.met).toBeNull();
    expect(facts({ answers: 30, very: 12 })[5]!.met).toBe(true);
    expect(facts({ answers: 30, very: 11 })[5]!.met).toBe(false);
    expect(facts({ answers: 0, very: 0 })[5]).toEqual({ title: "Would be very disappointed without Scena", value: "None yet", target: "Gate 1 asks for 40% or more, of 30 answers or more", met: null });
  });

  test("Instagram's and TikTok's hosts are the stats page's, one list (stats/view.ts)", () => {
    expect(BIO_HOSTS).toEqual([...SITES[0]!.hosts, ...SITES[1]!.hosts]);
    expect([SITES[0]!.name, SITES[1]!.name]).toEqual(["Instagram", "TikTok"]);
  });
});

describe("the list (gate/list.ts)", () => {
  /** The session is `who`; what each write was asked, by whose id. */
  function queries(who: Awaited<ReturnType<ListQueries["who"]>>, over: Partial<ListQueries> = {}) {
    const wrote: string[] = [];
    const q: ListQueries = { who: async () => who, join: async (id) => { wrote.push(`join ${id}`); return new Date(); }, leave: async (id) => { wrote.push(`leave ${id}`); return true; }, ...over };
    return { q, wrote };
  }

  test("joined and left by the session's account alone: nothing sent names one", async () => {
    const { q, wrote } = queries({ ok: true, account: { id: ID } });
    expect(await listFor(q, true)).toEqual({ ok: true });
    expect(await listFor(q, false)).toEqual({ ok: true });
    expect(wrote).toEqual([`join ${ID}`, `leave ${ID}`]);
    expect(listFor.length).toBe(2);
  });

  test("no one signed in, the session not told, an account deleted since, and the database failing: nothing done, and why", async () => {
    expect(await listFor(queries({ ok: false, reason: "signed-out" }).q, true)).toEqual({ ok: false, reason: "signed-out" });
    expect(await listFor(queries({ ok: false, reason: "unavailable" }).q, false)).toEqual({ ok: false, reason: "unavailable" });
    expect(await listFor(queries({ ok: true, account: { id: ID } }, { join: async () => null }).q, true)).toEqual({ ok: false, reason: "signed-out" });
    const said = quiet();
    expect(await listFor(queries({ ok: true, account: { id: ID } }, { join: async () => { throw new Error("connect ECONNREFUSED"); } }).q, true)).toEqual({ ok: false, reason: "unavailable" });
    expect(said.mock.calls[0]![0]).toBe("list: the account could not be put on the list: connect ECONNREFUSED");
  });

  test("the strip's words, to the letter", () => {
    expect(LIST).toMatchObject({ lead: "A page on your own drawings cannot be published yet.", text: "We can email you when it can.", join: "Tell me when it can", joined: "You are on the list.",
      leave: "Leave the list", signInText: "Sign in and we can email you when it can.", signIn: "Sign in" });
    expect(LIST.joinedText("pia@example.com")).toBe("We will email pia@example.com when a page on your own drawings can be published.");
  });
});

describe("the one question (gate/question.ts)", () => {
  test("the email, to the letter of sheet AG: its subject, every line, and the link to the question's page on the app's own origin", () => {
    const link = `https://app.scena.example${QUESTION_PATH}/4f1c9a2e7b`;
    expect(questionEmail(link)).toEqual({ subject: "One question about Scena", text: `Hello,

Your page has been online for 30 days. May we ask you one question?

How would you feel if you could no longer use Scena?

You answer with one press here:
https://app.scena.example/question/4f1c9a2e7b

Your answer helps decide what we build next. We will not ask again.

Scena` });
  });

  test("a key: 128 random bits as 32 lowercase hex digits, each new; the database keeps its SHA-256; anything else is not one", () => {
    const keys = Array.from({ length: 50 }, newKey);
    expect(keys.every(isKey) && new Set(keys).size === 50).toBe(true);
    // made up here, and plainly so: the sixteen hex digits twice
    const made = "0123456789abcdef".repeat(2);
    expect(isKey(made)).toBe(true);
    expect(keyHashOf(made)).toBe(createHash("sha256").update(made).digest("hex"));
    for (const v of ["", "abc", made.toUpperCase(), made.slice(1), `${made}0`, `${made.slice(1)}g`, "../../admin", null, 42]) expect(isKey(v), String(v)).toBe(false);
  });

  /** The nightly part's queries over `due`, with a mailer; what was claimed, sent, taken back and mailed. */
  function asking(due: { userId: string; email: string }[], over: Partial<AskQueries> = {}) {
    const rows = new Map<string, { keySha256: string; sent: boolean }>(), mails: Email[] = [];
    const q: AskQueries = {
      due: async (limit) => due.filter((a) => !rows.has(a.userId)).slice(0, limit),
      claim: async ({ userId, keySha256 }) => { if (rows.has(userId)) return false; rows.set(userId, { keySha256, sent: false }); return true; },
      sent: async ({ userId, keySha256 }) => { const r = rows.get(userId); if (r?.keySha256 === keySha256) r.sent = true; },
      unclaim: async ({ userId, keySha256 }) => { const r = rows.get(userId); if (r?.keySha256 !== keySha256 || r.sent) return false; rows.delete(userId); return true; },
      mail: { send: async (m) => { mails.push(m); } }, site: "https://app.scena.example", newKey, ...over,
    };
    return { q, rows, mails };
  }
  const people = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: randomUUID(), email: `p${i}@example.com` }));

  test("each account due is asked once: its row written before the email, with the hash of the link's key; the email to its own address; asked again, nothing", async () => {
    const due = people(3), { q, rows, mails } = asking(due);
    expect(await askQuestions(q, () => true)).toEqual({ asked: 3, failed: 0, waiting: 0 });
    expect(mails.map((m) => m.to)).toEqual(due.map((d) => d.email));
    for (const [i, m] of mails.entries()) {
      const key = /\/question\/([0-9a-f]{32})\n/.exec(m.text)![1]!;
      expect(rows.get(due[i]!.userId)).toEqual({ keySha256: keyHashOf(key), sent: true });
      expect(m).toEqual({ to: due[i]!.email, ...questionEmail(`https://app.scena.example/question/${key}`) });
    }
    expect(await askQuestions(q, () => true)).toEqual({ asked: 0, failed: 0, waiting: 0 });
    expect(mails).toHaveLength(3);
  });

  test("two runs at once: the account whose row another run wrote first is not asked by this one", async () => {
    const due = people(2), { q, mails } = asking(due);
    const both = await Promise.all([askQuestions(q, () => true), askQuestions({ ...q, due: async () => due }, () => true)]);
    expect(both.reduce((n, r) => n + r.asked, 0)).toBe(2);
    expect(mails.map((m) => m.to).sort()).toEqual(due.map((d) => d.email).sort());
  });

  test("the night's limit: ASKED_A_NIGHT at most, the rest the nights after", async () => {
    const due = people(ASKED_A_NIGHT + 7), { q, mails } = asking(due);
    let asked = 0;
    const counting: AskQueries = { ...q, due: async (limit) => { asked = limit; return q.due(limit); } };
    expect(await askQuestions(counting, () => true)).toEqual({ asked: ASKED_A_NIGHT, failed: 0, waiting: 0 });
    expect([asked, mails.length, ASKED_A_NIGHT]).toEqual([25, 25, 25]);
    expect((await askQuestions(counting, () => true)).asked).toBe(7);
  });

  test("the email service failing: that account's row is taken back, and it is asked the next night, once; the log names no one", async () => {
    const due = people(2), failing = { fail: true };
    const { q, rows, mails } = asking(due);
    const flaky: AskQueries = { ...q, mail: { send: async (m) => { if (failing.fail && m.to === due[0]!.email) throw new Error("Resend answered 503"); mails.push(m); } } };
    const said = quiet();
    expect(await askQuestions(flaky, () => true)).toEqual({ asked: 1, failed: 1, waiting: 0 });
    expect([rows.has(due[0]!.userId), rows.get(due[1]!.userId)?.sent]).toEqual([false, true]);
    expect(said.mock.calls.map((c) => c[0])).toEqual(["nightly: an account was not asked the question, and is due again the next night: Resend answered 503"]);
    failing.fail = false;
    expect(await askQuestions(flaky, () => true)).toEqual({ asked: 1, failed: 0, waiting: 0 });
    expect(mails.map((m) => m.to)).toEqual([due[1]!.email, due[0]!.email]);
    expect(said.mock.calls.flat().join(" ")).not.toMatch(/@example\.com|[0-9a-f]{8}-/);
  });

  test("a row that cannot be taken back stays, never sent again; one asked whose time sent is not written is asked all the same; neither stops the night", async () => {
    const due = people(2), { q, mails } = asking(due);
    const said = quiet();
    const stuck: AskQueries = { ...q, mail: { send: async (m) => { if (m.to === due[0]!.email) throw new Error("Resend did not answer (TimeoutError)"); mails.push(m); } },
      unclaim: async () => { throw new Error("connect ECONNREFUSED"); }, sent: async () => { throw new Error("connect ECONNREFUSED"); } };
    expect(await askQuestions(stuck, () => true)).toEqual({ asked: 1, failed: 1, waiting: 0 });
    expect(said.mock.calls.map((c) => c[0])).toEqual([
      "nightly: an account was not asked the question, and is due again the next night: Resend did not answer (TimeoutError)",
      "nightly: an account's question could not be taken back, so it is not asked again: connect ECONNREFUSED",
      "nightly: an account was asked the question, and when was not written: connect ECONNREFUSED",
    ]);
    expect(await askQuestions(q, () => true)).toEqual({ asked: 0, failed: 0, waiting: 0 });
  });

  test("the run's time: an account not reached waits, and nothing is written for it", async () => {
    const due = people(3), { q, rows } = asking(due);
    let left = 1;
    expect(await askQuestions(q, () => left-- > 0)).toEqual({ asked: 1, failed: 0, waiting: 2 });
    expect(rows.size).toBe(1);
  });

  /** The page's queries over `rows`, by a key's hash; what was written. */
  function answering(rows: Map<string, Answer | null>, over: Partial<AnswerQueries> = {}) {
    const asked: string[] = [];
    const q: AnswerQueries = {
      find: async (h) => { asked.push(h); return rows.has(h) ? { found: true, answer: rows.get(h)! } : { found: false }; },
      answer: async ({ keySha256, answer }) => { asked.push(keySha256); if (!rows.has(keySha256)) return false; rows.set(keySha256, answer); return true; },
      ...over,
    };
    return { q, asked };
  }

  test("the page: opening reads and writes nothing; each of the three answers is recorded by a press and named back in lower case; pressed again, changed", async () => {
    const key = newKey(), rows = new Map<string, Answer | null>([[keyHashOf(key), null]]), { q } = answering(rows);
    expect(await questionAsked(q, key)).toBe(true);
    expect(rows.get(keyHashOf(key))).toBeNull();
    for (const answer of ["very", "somewhat", "not"] as const) {
      expect(await answerFor(q, form({ key, answer }))).toEqual({ kind: "answered", answer });
      expect(rows.get(keyHashOf(key))).toBe(answer);
    }
    expect([QUESTION.answered("very"), QUESTION.answered("somewhat"), QUESTION.answered("not")]).toEqual([
      "Your answer: very disappointed. Opening the link again lets you change it.", "Your answer: somewhat disappointed. Opening the link again lets you change it.",
      "Your answer: not disappointed. Opening the link again lets you change it."]);
    expect([QUESTION.title, QUESTION.thanks, QUESTION.gone, QUESTION.goneText, ...Object.values(QUESTION.answers)]).toEqual(["How would you feel if you could no longer use Scena?", "Thank you.",
      "This link does not work any more.", "There is nothing to do: thank you all the same.", "Very disappointed", "Somewhat disappointed", "Not disappointed"]);
  });

  test("a key that does not work, whatever the kind (of the wrong shape, made up, or its account gone), is answered the same, and one of the wrong shape asks nothing; an answer that is not one of the three records nothing", async () => {
    const key = newKey(), rows = new Map<string, Answer | null>([[keyHashOf(key), null]]), { q, asked } = answering(rows);
    expect(await answerFor(q, form({ key: newKey(), answer: "very" }))).toEqual(GONE);
    expect(await questionAsked(q, newKey())).toBe(false);
    const before = asked.length;
    for (const bad of ["", "nope", `${key}x`, key.toUpperCase(), "../question"]) {
      expect(await answerFor(q, form({ key: bad, answer: "very" }))).toEqual(GONE);
      expect(await questionAsked(q, bad)).toBe(false);
    }
    expect(asked.length).toBe(before);
    expect(await answerFor(q, form({ key, answer: "maybe" }))).toEqual(ASKED);
    expect(await answerFor(q, form({ key }))).toEqual(ASKED);
    expect(rows.get(keyHashOf(key))).toBeNull();
  });

  test("a press the database could not record: the question again, with the problem; the reason in the log", async () => {
    const said = quiet(), { q } = answering(new Map(), { answer: async () => { throw new Error("connect ECONNREFUSED"); } });
    expect(await answerFor(q, form({ key: newKey(), answer: "not" }))).toEqual({ kind: "asked", problem: "Your answer could not be recorded just now. Try again in a moment." });
    expect(said.mock.calls[0]![0]).toBe("question: an answer could not be recorded: connect ECONNREFUSED");
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/gate.test.ts: the question's tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the question on Postgres, with @scena/db's own queries (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  let n = 0;
  /** A person whose page was first published `days` ago, by the database's clock (its revisions moved back, the trigger passed over in that transaction alone). */
  async function published(days: number) {
    const handle = `q-${++n}-${Date.now().toString(36)}`;
    const user = await createUser(db, { id: randomUUID(), email: `${handle}@example.com` });
    if (!user.ok) throw new Error("no user");
    const page = await createPage(db, { userId: user.user.id, draft: { ...JSON.parse(JSON.stringify(PIA_PAGE)), handle } });
    if (!page.ok) throw new Error("no page");
    const named = await changeHandle(db, { pageId: page.page.id, userId: user.user.id, handle });
    if (!named.ok) throw new Error("no address");
    await publishPage(db, { pageId: page.page.id, userId: user.user.id, revision: named.page.draftRevision, made: { id: randomUUID(), htmlSha256: "a".repeat(64) }, badge: true });
    await db.$client.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update page_revisions set published_at = now() - make_interval(secs => ${days * 86_400}) where page_id = ${page.page.id}`;
    });
    return { userId: user.user.id, email: user.user.email };
  }
  const queries = (mail: AskQueries["mail"]): AskQueries => ({
    due: (limit) => dueForQuestion(db, limit), claim: (i) => claimQuestion(db, i), sent: (i) => questionSent(db, i), unclaim: (i) => unclaimQuestion(db, i), mail, site: "https://app.scena.example", newKey,
  });

  test("the night: the 30 days' account asked and not the 29 days'; Resend failing, due again and asked the next night, once; the link opened records nothing; a press records, another changes it; /admin's share moves; the account deleted, its link works no more", async () => {
    const young = await published(29), due = await published(30.01);
    const mails: Email[] = [], fail = { on: true };
    const mail = { send: async (m: Email) => { if (fail.on) throw new Error("Resend answered 503"); mails.push(m); } };
    quiet();
    const mine = (r: { userId: string }) => [due.userId, young.userId].includes(r.userId);
    expect((await dueForQuestion(db, 1000)).filter(mine)).toEqual([{ userId: due.userId, email: due.email }]);
    expect((await askQuestions(queries(mail), () => true)).failed).toBeGreaterThanOrEqual(1);
    expect((await dueForQuestion(db, 1000)).filter(mine)).toEqual([{ userId: due.userId, email: due.email }]);
    fail.on = false;
    await askQuestions(queries(mail), () => true);
    await askQuestions(queries(mail), () => true);
    expect(mails.filter((m) => m.to === due.email || m.to === young.email).map((m) => m.to)).toEqual([due.email]);
    const key = /\/question\/([0-9a-f]{32})\n/.exec(mails.find((m) => m.to === due.email)!.text)![1]!;
    const page: AnswerQueries = { find: (h) => questionByKey(db, h), answer: (i) => answerQuestion(db, i) };
    const counted = async () => { const g = await gateNumbers(db, { bioHosts: BIO_HOSTS }); return [g.answers, g.very]; };
    const before = await counted();
    expect(await questionAsked(page, key)).toBe(true);
    expect(await counted()).toEqual(before);
    expect(await answerFor(page, form({ key, answer: "very" }))).toEqual({ kind: "answered", answer: "very" });
    expect(await counted()).toEqual([before[0]! + 1, before[1]! + 1]);
    expect(await answerFor(page, form({ key, answer: "not" }))).toEqual({ kind: "answered", answer: "not" });
    expect(await counted()).toEqual([before[0]! + 1, before[1]!]);
    const toDelete = (await accountToDelete(db, due.userId))!;
    const gone = await deleteAccount(db, { userId: due.userId, seen: toDelete.page?.revisions ?? [] });
    expect(gone.ok).toBe(true);
    expect(await questionAsked(page, key)).toBe(false);
    expect(await answerFor(page, form({ key, answer: "very" }))).toEqual(GONE);
    expect(await counted()).toEqual(before);
  }, 30_000);
});

/** A form as the question's page posts it. */
function form(fields: Record<string, string>): FormData { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; }
