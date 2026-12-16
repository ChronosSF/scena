// Gate 1's numbers, the list and the one question against a real Postgres (src/gate.ts;
// docs/adr/0024-gate-numbers.md): each fact's rule at its edges (29 and 30 days, unpublished, taken
// down, a view from a listed host and from one that is not, with no referrer, on a day not counted;
// Pro paid for, in its seven days, ended; the answers), the list joined and left by the account alone,
// who is due the question and who is not, the row written once, an answer recorded and changed, and
// the export and the deletion. Runs when DATABASE_URL is set, in a database of its own
// (test/database.ts); without it every test here is reported as skipped. What /admin shows of the
// numbers, the nightly part and the question's page are the web app's (apps/web/test/gate.test.ts).
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { eq, sql } from "drizzle-orm";
import { PIA_PAGE } from "@scena/scenes";
import { accountExport, accountToDelete, answerQuestion, changeHandle, claimQuestion, createPage, createUser, deleteAccount, dueForQuestion, gateNumbers, getPageByUser, joinList, leaveList, noteDayCounted, noteSubscription,
  publishPage, questionByKey, questionSent, setDayCounts, takePageDown, unclaimQuestion, unpublishPage, type Database, type GateNumbers, type Made } from "../src/index.ts";
import { migrate } from "../src/migrate.ts";
import { pageStatsDays, pages, questions, subscriptions, users } from "../src/schema.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const made = (): Made => ({ id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") });
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
const DAY_MS = 86_400_000;
/** Instagram's and TikTok's hosts as the web app gives them (apps/web/stats/view.ts, BIO_HOSTS): two of them are enough here. */
const BIO = ["l.instagram.com", "com.zhiliaoapp.musically"];
/** A key's SHA-256, as the web app keeps it: made up here, and of the right shape. */
const keyHash = () => createHash("sha256").update(randomUUID()).digest("hex");

if (!DATABASE_URL) process.stderr.write("packages/db/test/gate.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("Gate 1's numbers, the list and the question (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);
  // each test counts from nothing: the tables these numbers read, emptied row by row (a page's
  // revisions and counts go with it; the revisions' table is never emptied whole: migrations/0009)
  beforeEach(async () => {
    for (const table of [questions, subscriptions, pageStatsDays, pages, users]) await db.delete(table);
  });

  let people = 0;
  /** A person with a page at an address of their own; published `days` ago when given (its first revision moved back by the database's clock), not published otherwise. */
  async function someone(days?: number) {
    const n = ++people, handle = `gate-${n}`;
    const user = ok(await createUser(db, { id: randomUUID(), email: `gate${n}@example.com` })).user;
    const page = ok(await createPage(db, { userId: user.id, draft: { ...clone(PIA_PAGE), handle } })).page;
    const named = ok(await changeHandle(db, { pageId: page.id, userId: user.id, handle })).page;
    let live: string | null = null;
    if (days !== undefined) {
      live = ok(await publishPage(db, { pageId: page.id, userId: user.id, revision: named.draftRevision, made: made(), badge: true })).publication.live!.id;
      await firstPublished(page.id, days * DAY_MS);
    }
    return { userId: user.id, pageId: page.id, email: user.email, live };
  }
  /**
   * Moves a page's revisions back by `ms`, as the clock moving on would. A revision is never changed
   * (migrations/0009), for the tables' owner too: the trigger is passed over in this one transaction
   * alone (a replica's session runs no trigger), as no code of the app can.
   */
  const firstPublished = (pageId: string, ms: number) => db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`update page_revisions set published_at = now() - make_interval(secs => ${ms / 1000}) where page_id = ${pageId}`);
  });
  const numbers = () => gateNumbers(db, { bioHosts: BIO });
  const pro = (userId: string, over: { status?: "active" | "trialing" | "past_due" | "canceled"; paidUntil?: Date; grace?: Date } = {}) =>
    noteSubscription(db, userId, { customer: `cus_G${randomUUID().slice(0, 8)}`, subscription: `sub_G${randomUUID().slice(0, 8)}`, plan: "pro", every: "year", status: over.status ?? "active",
      paidUntil: over.paidUntil ?? new Date(Date.now() + 300 * DAY_MS), cancelling: false }, over.grace ? { grace: over.grace } : {});
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);
  /** A page's counts of the day `on`, as the nightly rollup sets them: a view from each of `hosts` ("" for none), or a click of `slot`. */
  const view = (pageId: string, on: string, hosts: string[], slot = "") => setDayCounts(db, { day: on, pageIds: [pageId],
    rows: slot ? [{ pageId, slotId: slot, device: "", referrerHost: "", count: 1 }] : hosts.map((host) => ({ pageId, slotId: "", device: "phone", referrerHost: host, count: 1 })) });
  const zero: GateNumbers = { published: 0, online: 0, inBio: 0, onPro: 0, paying: 0, waiting: 0, answers: 0, very: 0 };

  test("nothing at all: every number nought", async () => {
    expect(await numbers()).toEqual(zero);
    await expect(gateNumbers(db, { bioHosts: [] })).rejects.toThrow("bioHosts");
  });

  test("published pages are those published now; online for 30 days, those first published 30 days ago or more and published now: 29 days is not, 30 is; unpublished, taken down and never published are not", async () => {
    await someone(29);
    const thirty = await someone(30.001), old = await someone(400);
    const unpublished = await someone(60), down = await someone(60);
    await someone(); // never published
    ok(await unpublishPage(db, { pageId: unpublished.pageId, userId: unpublished.userId }));
    ok(await takePageDown(db, { pageId: down.pageId, by: "check", revision: down.live!, links: [{ slot: "shop", name: "Shop", url: "https://shop.example/" }] }));
    expect(await numbers()).toMatchObject({ published: 3, online: 2 });
    // published again yesterday: the first publish is what is counted from, and the page is online again
    ok(await publishPage(db, { pageId: unpublished.pageId, userId: unpublished.userId, revision: (await getPageByUser(db, unpublished.userId))!.draftRevision, made: made(), badge: true }));
    expect(await numbers()).toMatchObject({ published: 4, online: 3 });
    expect([thirty, old].every((p) => !!p.live)).toBe(true);
  });

  test("still in a bio: of the pages online for 30 days, those with a view from a listed host on one of the 7 latest days counted; not from another host, with no referrer, a click, a day not counted, or an older day", async () => {
    const counted = [1, 2, 3, 4, 5, 6, 7, 8].map(day);
    for (const d of counted) await noteDayCounted(db, d);
    const insta = await someone(40), tiktok = await someone(40), other = await someone(40), none = await someone(40), click = await someone(40), notCounted = await someone(40), older = await someone(40), young = await someone(10);
    await view(insta.pageId, day(1), ["l.instagram.com"]);
    await view(tiktok.pageId, day(7), ["com.zhiliaoapp.musically"]);
    // a host like one of theirs is not one of theirs: compared whole
    await view(other.pageId, day(2), ["l.instagram.com.example", "instagram.com.evil", "xl.instagram.com"]);
    await view(none.pageId, day(2), [""]);
    await view(click.pageId, day(2), [], "shop");
    // today, not counted yet; and the eighth latest day counted
    await view(notCounted.pageId, day(0), ["l.instagram.com"]);
    await view(older.pageId, day(8), ["l.instagram.com"]);
    // a page not online for 30 days, with a view from the bio: not among them
    await view(young.pageId, day(1), ["l.instagram.com"]);
    expect(await numbers()).toMatchObject({ online: 7, inBio: 2 });
    // today counted: it is one of the 7 latest now, today's view counts, and TikTok's day 7 falls out
    await noteDayCounted(db, day(0));
    expect(await numbers()).toMatchObject({ online: 7, inBio: 2 });
    expect([insta, tiktok, other, none, click, notCounted, older].length).toBe(7);
  });

  test("on Pro and paying customers: paid for now (active or trialing, the time paid for not over); the seven days after a failed payment, a time paid for that is over, and an end at Stripe do not count; on Pro is over the pages online for 30 days", async () => {
    const active = await someone(40), trialing = await someone(40), grace = await someone(40), over = await someone(40), ended = await someone(40), young = await someone(5);
    await pro(active.userId);
    await pro(trialing.userId, { status: "trialing" });
    await pro(grace.userId, { status: "past_due", grace: new Date(Date.now() + 5 * DAY_MS) });
    await pro(over.userId, { paidUntil: new Date(Date.now() - 60_000) });
    await pro(ended.userId, { status: "canceled" });
    await pro(young.userId);
    // an account with no page, paying
    const bare = ok(await createUser(db, { id: randomUUID(), email: "gate-bare@example.com" })).user;
    await pro(bare.id);
    expect(await numbers()).toMatchObject({ online: 5, onPro: 2, paying: 4 });
  });

  test("the list: joined by the account's own id alone, once (its first moment kept), left the same; a deleted account is on it no more; another account untouched", async () => {
    const pia = await someone(), bo = await someone();
    const since = await joinList(db, pia.userId);
    expect(since).toBeInstanceOf(Date);
    expect(await joinList(db, pia.userId)).toEqual(since);
    expect(await numbers()).toMatchObject({ waiting: 1 });
    expect((await db.select({ w: users.waitingSince }).from(users).where(eq(users.id, bo.userId)))[0]!.w).toBeNull();
    expect(await leaveList(db, bo.userId)).toBe(false);
    expect(await leaveList(db, pia.userId)).toBe(true);
    expect(await leaveList(db, pia.userId)).toBe(false);
    expect(await numbers()).toMatchObject({ waiting: 0 });
    expect(await joinList(db, "not-an-id")).toBeNull();
    // joined, then deleted: off the list at the mark
    await joinList(db, bo.userId);
    const toDelete = (await accountToDelete(db, bo.userId))!;
    ok(await deleteAccount(db, { userId: bo.userId, seen: toDelete.page?.revisions ?? [] }));
    expect(await numbers()).toMatchObject({ waiting: 0 });
    expect(await joinList(db, bo.userId)).toBeNull();
  });

  test("who is due the question: online for 30 days and never asked, the first published longest ago first, as many as asked for; not at 29 days, not unpublished, not asked before, not deleted", async () => {
    const at29 = await someone(29), at30 = await someone(30.001), at90 = await someone(90), unpublished = await someone(60), asked = await someone(60);
    ok(await unpublishPage(db, { pageId: unpublished.pageId, userId: unpublished.userId }));
    expect(await claimQuestion(db, { userId: asked.userId, keySha256: keyHash() })).toBe(true);
    expect(await dueForQuestion(db, 10)).toEqual([{ userId: at90.userId, email: at90.email }, { userId: at30.userId, email: at30.email }]);
    expect(await dueForQuestion(db, 1)).toEqual([{ userId: at90.userId, email: at90.email }]);
    expect(await dueForQuestion(db, 0)).toEqual([]);
    expect(at29.live).not.toBeNull();
  });

  test("the row: written once an account (two runs at once, one wins); sent marked on this run's own row; a run's own row taken back when its email was not taken, never another's or one sent", async () => {
    const pia = await someone(40), first = keyHash(), second = keyHash();
    const [a, b] = await Promise.all([claimQuestion(db, { userId: pia.userId, keySha256: first }), claimQuestion(db, { userId: pia.userId, keySha256: second })]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const mine = a ? first : second, theirs = a ? second : first;
    expect(await unclaimQuestion(db, { userId: pia.userId, keySha256: theirs })).toBe(false);
    expect(await dueForQuestion(db, 10)).toEqual([]);
    await questionSent(db, { userId: pia.userId, keySha256: mine });
    expect(await unclaimQuestion(db, { userId: pia.userId, keySha256: mine })).toBe(false);
    const [row] = await db.select().from(questions).where(eq(questions.userId, pia.userId));
    expect(row).toMatchObject({ keySha256: mine, answer: null, answeredAt: null });
    expect(row!.sentAt).toBeInstanceOf(Date);
    // a run whose email was not taken: its row goes, and the account is due again
    const bo = await someone(40), hers = keyHash();
    expect(await claimQuestion(db, { userId: bo.userId, keySha256: hers })).toBe(true);
    expect(await unclaimQuestion(db, { userId: bo.userId, keySha256: hers })).toBe(true);
    expect(await dueForQuestion(db, 10)).toEqual([{ userId: bo.userId, email: bo.email }]);
    // the key is held to its shape, the account to a live one
    expect(await claimQuestion(db, { userId: bo.userId, keySha256: "abc" })).toBe(false);
    expect(await claimQuestion(db, { userId: randomUUID(), keySha256: keyHash() })).toBe(false);
  });

  test("the answer: recorded by its key and changed by it; opening (reading) records nothing; a key that is not one, and an account gone, are no row; the share's two counts", async () => {
    const pia = await someone(40), bo = await someone(40), key = keyHash(), boKey = keyHash();
    await claimQuestion(db, { userId: pia.userId, keySha256: key });
    await claimQuestion(db, { userId: bo.userId, keySha256: boKey });
    expect(await questionByKey(db, key)).toEqual({ found: true, answer: null });
    expect(await numbers()).toMatchObject({ answers: 0, very: 0 });
    expect(await answerQuestion(db, { keySha256: key, answer: "very" })).toBe(true);
    expect(await questionByKey(db, key)).toEqual({ found: true, answer: "very" });
    expect(await answerQuestion(db, { keySha256: boKey, answer: "not" })).toBe(true);
    expect(await numbers()).toMatchObject({ answers: 2, very: 1 });
    expect(await answerQuestion(db, { keySha256: key, answer: "somewhat" })).toBe(true);
    expect(await numbers()).toMatchObject({ answers: 2, very: 0 });
    expect(await questionByKey(db, keyHash())).toEqual({ found: false });
    expect(await questionByKey(db, "not a key")).toEqual({ found: false });
    expect(await answerQuestion(db, { keySha256: keyHash(), answer: "very" })).toBe(false);
    expect(await answerQuestion(db, { keySha256: key, answer: "maybe" as never })).toBe(false);
    // Bo's account deleted: his row goes at the mark, and his key works no more
    const toDelete = (await accountToDelete(db, bo.userId))!;
    ok(await deleteAccount(db, { userId: bo.userId, seen: toDelete.page?.revisions ?? [] }));
    expect(await questionByKey(db, boKey)).toEqual({ found: false });
    expect(await answerQuestion(db, { keySha256: boKey, answer: "very" })).toBe(false);
    expect(await db.select().from(questions).where(eq(questions.userId, bo.userId))).toEqual([]);
    expect(await numbers()).toMatchObject({ answers: 1, very: 0 });
  });

  test("the export has both under the account: since when it is on the list, and its question (when sent, the answer and when); an account never asked has none; the deletion removes both", async () => {
    const pia = await someone(40), key = keyHash();
    expect((await accountExport(db, pia.userId))!.account).toMatchObject({ waitingSince: null, question: null });
    const since = await joinList(db, pia.userId);
    await claimQuestion(db, { userId: pia.userId, keySha256: key });
    expect((await accountExport(db, pia.userId))!.account).toMatchObject({ waitingSince: since, question: { sentAt: null, answer: null, answeredAt: null } });
    await questionSent(db, { userId: pia.userId, keySha256: key });
    await answerQuestion(db, { keySha256: key, answer: "very" });
    const { question } = (await accountExport(db, pia.userId))!.account;
    expect(question).toMatchObject({ answer: "very" });
    expect([question!.sentAt, question!.answeredAt].every((d) => d instanceof Date)).toBe(true);
    const toDelete = (await accountToDelete(db, pia.userId))!;
    ok(await deleteAccount(db, { userId: pia.userId, seen: toDelete.page?.revisions ?? [] }));
    expect(await db.select().from(questions)).toEqual([]);
    expect((await db.select({ w: users.waitingSince }).from(users).where(eq(users.id, pia.userId)))[0]!.w).toBeNull();
  });
});
