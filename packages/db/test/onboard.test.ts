// The emails of an account's first days against a real Postgres (src/onboard.ts;
// docs/adr/0026-onboarding-emails.md): who is due a reminder, case by case at the edges of each rule
// (a day, three days, seven; no welcome's row, no page, a page published once, stopped, deleted), each
// once and never two within 20 hours, the second alone past three days, never a third; the claim that
// asks the rule again, one of two at once; the welcome sent again within its day, once; "Your page is
// live" once; a claim's own row marked sent or taken back; the stop by a key, and the question not
// due after it; the export and the deletion. Runs when DATABASE_URL is set, in a database of its own
// (test/database.ts); without it every test here is reported as skipped. What is sent, with which
// words, is the web app's (apps/web/test/onboard.test.ts); the end to end, in Chrome,
// tools/onboard-checks.ts's.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { eq, sql } from "drizzle-orm";
import { PIA_PAGE } from "@scena/scenes";
import { accountExport, accountToDelete, changeHandle, claimEmail, createPage, createUser, deleteAccount, dueEmails, dueForQuestion, emailSent, emailsByKey, publishPage, stopEmails, unclaimEmail, unpublishPage,
  type Database, type EmailKind, type Made } from "../src/index.ts";
import { migrate } from "../src/migrate.ts";
import { onboardingEmails, pages, questions, users } from "../src/schema.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const made = (): Made => ({ id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") });
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
/** A stop link's key's SHA-256, as the web app keeps it: made up here, and of the right shape. */
const keyHash = () => createHash("sha256").update(randomUUID()).digest("hex");
const row = (userId: string, kind: EmailKind, keySha256: string | null = kind.startsWith("reminder") ? keyHash() : null) => ({ userId, kind, keySha256 });

if (!DATABASE_URL) process.stderr.write("packages/db/test/onboard.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the emails of an account's first days (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);
  // each test from nothing: every account, its page and its rows (a page's revisions go with it)
  beforeEach(async () => { for (const table of [onboardingEmails, questions, pages, users]) await db.delete(table); });

  let people = 0;
  /**
   * An account made `days` ago by the database's clock, welcomed as an account made since item 25 is
   * (its welcome's row written as it was made and sent), with a page saved to it, never published;
   * or as `as` says: made before item 25 (no welcome's row), with nothing saved, its page published.
   */
  async function someone(days: number, as: { welcomed?: boolean; page?: boolean; published?: boolean } = {}) {
    const n = ++people, handle = `onb-${n}`;
    const user = ok(await createUser(db, { id: randomUUID(), email: `onb${n}@example.com` })).user;
    if (as.welcomed !== false) {
      expect(await claimEmail(db, row(user.id, "welcome"))).toBe(true);
      await emailSent(db, row(user.id, "welcome"));
    }
    let pageId: string | null = null;
    if (as.page !== false) {
      const page = ok(await createPage(db, { userId: user.id, draft: { ...clone(PIA_PAGE), handle } })).page;
      pageId = page.id;
      if (as.published) {
        const named = ok(await changeHandle(db, { pageId: page.id, userId: user.id, handle })).page;
        ok(await publishPage(db, { pageId: page.id, userId: user.id, revision: named.draftRevision, made: made(), badge: true }));
      }
    }
    await made_(user.id, days);
    return { userId: user.id, email: user.email, pageId };
  }
  /** The account made `days` ago, by the database's clock. */
  const made_ = (userId: string, days: number) => db.execute(sql`update users set created_at = now() - make_interval(secs => ${days * 86_400}) where id = ${userId}`);
  /** An email's row claimed `hours` ago. */
  const claimedAgo = (userId: string, kind: EmailKind, hours: number) => db.execute(sql`update onboarding_emails set claimed_at = now() - make_interval(secs => ${hours * 3600}) where user_id = ${userId} and kind = ${kind}`);
  const due = async () => (await dueEmails(db, 100)).map((d) => `${d.email} ${d.kind}`);

  test("who is due a reminder, by the account's age: none before a day, the first from a day to three, the second from three to seven, none past seven; the accounts made longest ago first, as many as asked for", async () => {
    const at = async (days: number) => (await someone(days)).email;
    // made 0.99 days ago and 7.001 days ago: neither is among them
    await at(0.99);
    const [day, almostThree, three, almostSeven] = [await at(1.001), await at(2.99), await at(3.001), await at(6.99)];
    await at(7.001);
    expect(await due()).toEqual([`${almostSeven} reminder-2`, `${three} reminder-2`, `${almostThree} reminder-1`, `${day} reminder-1`]);
    expect((await dueEmails(db, 2)).map((d) => d.email)).toEqual([almostSeven, three]);
    expect(await dueEmails(db, 0)).toEqual([]);
  });

  test("not due a reminder: an account made before this shipped (no welcome's row), one with nothing saved to it, one whose page was published (and unpublished since), one that stopped them, one deleted", async () => {
    await someone(2, { welcomed: false });
    await someone(2, { page: false });
    const published = await someone(2, { published: true });
    ok(await unpublishPage(db, { pageId: published.pageId!, userId: published.userId }));
    const stopped = await someone(1.5), deleted = await someone(1.5), due_ = await someone(1.5);
    const key = keyHash();
    await db.insert(onboardingEmails).values({ userId: stopped.userId, kind: "reminder-2", keySha256: key, claimedAt: new Date(Date.now() - 30 * 3_600_000) });
    expect(await stopEmails(db, key)).toBe(true);
    ok(await deleteAccount(db, { userId: deleted.userId, seen: (await accountToDelete(db, deleted.userId))!.page?.revisions ?? [] }));
    expect(await due()).toEqual([`${due_.email} reminder-1`]);
  });

  test("each reminder once, never two within 20 hours, the second alone past three days without a first, and never a third", async () => {
    const pia = await someone(1.5);
    const first = row(pia.userId, "reminder-1");
    expect(await claimEmail(db, first)).toBe(true);
    expect(await due()).toEqual([]);
    expect(await claimEmail(db, row(pia.userId, "reminder-1"))).toBe(false);
    // three days on, the first sent 19 hours ago (the job asked twice in one night): not yet; at 21 hours, the second
    await made_(pia.userId, 3.01);
    await claimedAgo(pia.userId, "reminder-1", 19);
    expect(await due()).toEqual([]);
    expect(await claimEmail(db, row(pia.userId, "reminder-2"))).toBe(false);
    await claimedAgo(pia.userId, "reminder-1", 21);
    expect(await due()).toEqual([`${pia.email} reminder-2`]);
    expect(await claimEmail(db, row(pia.userId, "reminder-2"))).toBe(true);
    // never a third: a day and two days later, nothing; and the first never again
    await claimedAgo(pia.userId, "reminder-2", 48);
    await made_(pia.userId, 5);
    expect(await due()).toEqual([]);
    expect(await claimEmail(db, row(pia.userId, "reminder-1"))).toBe(false);
    // an account past three days that never had the first (its page saved late, or the job not run): the second alone, and no first after it
    const late = await someone(3.5);
    expect(await due()).toEqual([`${late.email} reminder-2`]);
    expect(await claimEmail(db, row(late.userId, "reminder-1"))).toBe(false);
    expect(await claimEmail(db, row(late.userId, "reminder-2"))).toBe(true);
    await claimedAgo(late.userId, "reminder-2", 30);
    expect(await due()).toEqual([]);
  });

  test("the claim asks the rule again as it writes: an account due when the list was read, which publishes, stops them or is deleted before its claim, is not claimed; of two claims at once, one", async () => {
    const [published, stopped, deleted, twice] = [await someone(1.5), await someone(1.5), await someone(1.5), await someone(1.5)];
    expect((await dueEmails(db, 10)).length).toBe(4);
    const named = ok(await changeHandle(db, { pageId: published.pageId!, userId: published.userId, handle: `onb-pub-${people}` })).page;
    ok(await publishPage(db, { pageId: published.pageId!, userId: published.userId, revision: named.draftRevision, made: made(), badge: true }));
    const key = keyHash();
    await db.insert(onboardingEmails).values({ userId: stopped.userId, kind: "reminder-2", keySha256: key, claimedAt: new Date(Date.now() - 30 * 3_600_000) });
    await stopEmails(db, key);
    ok(await deleteAccount(db, { userId: deleted.userId, seen: [] }));
    for (const p of [published, stopped, deleted]) expect(await claimEmail(db, row(p.userId, "reminder-1"))).toBe(false);
    const both = await Promise.all([claimEmail(db, row(twice.userId, "reminder-1")), claimEmail(db, row(twice.userId, "reminder-1"))]);
    expect(both.filter(Boolean)).toHaveLength(1);
    // a row is held to its shape: a reminder with its key's hash, the others with none
    for (const bad of [row(twice.userId, "reminder-2", null), row(twice.userId, "reminder-2", "abc"), row(twice.userId, "welcome", keyHash()), row(randomUUID(), "live")]) expect(await claimEmail(db, bad)).toBe(false);
    await expect(db.insert(onboardingEmails).values({ userId: twice.userId, kind: "live", keySha256: keyHash() })).rejects.toThrow();
  });

  test("the welcome: claimed once at the account's making; not sent, it is due again to the nightly job ten minutes on and within its first day, once; sent, never again", async () => {
    const pia = ok(await createUser(db, { id: randomUUID(), email: "pia@example.com" })).user;
    const welcome = row(pia.id, "welcome");
    const [a, b] = await Promise.all([claimEmail(db, welcome), claimEmail(db, welcome)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    // the email service did not take it: the row stays, unsent; a send still on its way is not taken over
    expect(await due()).toEqual([]);
    await claimedAgo(pia.id, "welcome", 11 / 60);
    expect(await due()).toEqual(["pia@example.com welcome"]);
    const [c, d] = await Promise.all([claimEmail(db, welcome), claimEmail(db, welcome)]);
    expect([c, d].filter(Boolean)).toHaveLength(1);
    // taken again just now: not again this night; and past the account's first day, never
    expect(await due()).toEqual([]);
    await claimedAgo(pia.id, "welcome", 11 / 60);
    await made_(pia.id, 1.001);
    expect(await due()).toEqual([]);
    expect(await claimEmail(db, welcome)).toBe(false);
    // sent: never again
    const bo = ok(await createUser(db, { id: randomUUID(), email: "bo@example.com" })).user;
    expect(await claimEmail(db, row(bo.id, "welcome"))).toBe(true);
    await emailSent(db, row(bo.id, "welcome"));
    await claimedAgo(bo.id, "welcome", 1);
    expect(await due()).toEqual([]);
    expect(await claimEmail(db, row(bo.id, "welcome"))).toBe(false);
  });

  test("\"Your page is live\" once an account, whatever came before (stopped included); a claim's own row marked sent, or taken back while unsent, never another's", async () => {
    const pia = await someone(10, { published: true }), key = keyHash();
    await db.insert(onboardingEmails).values({ userId: pia.userId, kind: "reminder-1", keySha256: key });
    await stopEmails(db, key);
    const live = row(pia.userId, "live");
    expect(await claimEmail(db, live)).toBe(true);
    expect(await claimEmail(db, live)).toBe(false);
    // taken back, it may be claimed again (no publish asks again: apps/web's rule)
    expect(await unclaimEmail(db, live)).toBe(true);
    expect(await claimEmail(db, live)).toBe(true);
    await emailSent(db, live);
    expect(await unclaimEmail(db, live)).toBe(false);
    const [sent] = await db.select().from(onboardingEmails).where(sql`${onboardingEmails.userId} = ${pia.userId} and ${onboardingEmails.kind} = 'live'`);
    expect(sent!.sentAt).toBeInstanceOf(Date);
    // a reminder's row by its own key alone
    const bo = await someone(1.5), mine = row(bo.userId, "reminder-1"), theirs = { ...mine, keySha256: keyHash() };
    expect(await claimEmail(db, mine)).toBe(true);
    expect(await unclaimEmail(db, theirs)).toBe(false);
    await emailSent(db, theirs);
    expect((await db.select().from(onboardingEmails).where(eq(onboardingEmails.keySha256, mine.keySha256!)))[0]!.sentAt).toBeNull();
    expect(await unclaimEmail(db, mine)).toBe(true);
    expect(await due()).toEqual([`${bo.email} reminder-1`]);
  });

  test("the stop: by either reminder's key, the account's, its first moment kept; a key that is not one, or whose account is gone, is none; reading writes nothing; the question is not due after it", async () => {
    const pia = await someone(4), first = keyHash(), second = keyHash();
    await db.insert(onboardingEmails).values([{ userId: pia.userId, kind: "reminder-1", keySha256: first, sentAt: new Date() }, { userId: pia.userId, kind: "reminder-2", keySha256: second, sentAt: new Date() }]);
    expect(await emailsByKey(db, first)).toEqual({ found: true, stopped: false });
    expect((await db.select({ at: users.emailsStoppedAt }).from(users).where(eq(users.id, pia.userId)))[0]!.at).toBeNull();
    expect(await stopEmails(db, second)).toBe(true);
    const [{ at }] = await db.select({ at: users.emailsStoppedAt }).from(users).where(eq(users.id, pia.userId)) as [{ at: Date }];
    expect(await stopEmails(db, first)).toBe(true);
    expect((await db.select({ at: users.emailsStoppedAt }).from(users).where(eq(users.id, pia.userId)))[0]!.at).toEqual(at);
    expect(await emailsByKey(db, first)).toEqual({ found: true, stopped: true });
    for (const bad of [keyHash(), "not a key", first.toUpperCase()]) {
      expect(await emailsByKey(db, bad)).toEqual({ found: false });
      expect(await stopEmails(db, bad)).toBe(false);
    }
    // the one question (item 23b): an account whose page is online for 30 days is due, but not once it stopped these
    const asked = await someone(40, { published: true }), quiet = await someone(40, { published: true }), quietKey = keyHash();
    // first published 31 days ago: a revision is never changed (migrations/0009), so the trigger is passed over in this one transaction alone
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update page_revisions set published_at = now() - interval '31 days'`);
    });
    await db.insert(onboardingEmails).values({ userId: quiet.userId, kind: "reminder-1", keySha256: quietKey });
    expect((await dueForQuestion(db, 10)).map((d) => d.userId).sort()).toEqual([asked.userId, quiet.userId].sort());
    await stopEmails(db, quietKey);
    expect((await dueForQuestion(db, 10)).map((d) => d.userId)).toEqual([asked.userId]);
  });

  test("the export has the emails that went, the first first, and when the account stopped them; a row not sent is not among them; the deletion removes the rows and the stop, and a key works no more", async () => {
    const pia = await someone(4), key = keyHash();
    expect((await accountExport(db, pia.userId))!.account).toMatchObject({ emails: [{ kind: "welcome" }], emailsStoppedAt: null });
    await db.insert(onboardingEmails).values({ userId: pia.userId, kind: "reminder-1", keySha256: key, sentAt: new Date(Date.now() + 1000) });
    await claimEmail(db, row(pia.userId, "live"));
    await stopEmails(db, key);
    const { emails, emailsStoppedAt } = (await accountExport(db, pia.userId))!.account;
    expect(emails.map((e) => e.kind)).toEqual(["welcome", "reminder-1"]);
    expect(emails.every((e) => e.sentAt instanceof Date) && emailsStoppedAt instanceof Date).toBe(true);
    ok(await deleteAccount(db, { userId: pia.userId, seen: (await accountToDelete(db, pia.userId))!.page?.revisions ?? [] }));
    expect(await db.select().from(onboardingEmails).where(eq(onboardingEmails.userId, pia.userId))).toEqual([]);
    expect((await db.select({ at: users.emailsStoppedAt }).from(users).where(eq(users.id, pia.userId)))[0]!.at).toBeNull();
    expect(await emailsByKey(db, key)).toEqual({ found: false });
  });
});
