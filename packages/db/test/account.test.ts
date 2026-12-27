// An account's export and its deletion, against a real Postgres (src/account.ts;
// docs/adr/0017-legal-and-privacy.md). Runs when DATABASE_URL is set, in a database of its own
// (test/database.ts); without it every test here is reported as skipped. The order around storage,
// the pointers and Supabase Auth, and each place it can stop, are the web app's
// (apps/web/test/account.test.ts); this file holds what the database does of it: the export whole
// and nobody else's, every removal and every keeping, another account untouched, the hold and its
// end, the audit entries with no account and no address, and the deletion asked for again.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq, inArray, or, sql } from "drizzle-orm";
import { HANDLE_HOLD_DAYS, type PageDocument } from "@scena/scene";
import { PIA_PAGE } from "@scena/scenes";
import { accountExport, accountsBeingDeleted, accountToDelete, allowPublishing, changeHandle, createPage, createUser, deleteAccount, endHolds, fileReport, forgetAccount, getPageByUser, getUser, handleAvailability, notePublished, noteSeen, noteStep, OTHERS, pagesTakenDown, publicationOf, publishPage, publishVersionBefore, saveDraft, setDayCounts, takePageDown, unpublishPage, writeAudit, type AtTheEdge, type Database, type Made } from "../src/index.ts";
import { migrate } from "../src/migrate.ts";
import { activationSteps, auditLog, handlesHeld, pageRevisions, pageStatsDaily, pages, reports, turns, users } from "../src/schema.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const made = (): Made => ({ id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") });
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
const DAY_MS = 24 * 60 * 60 * 1000;
const LINKS = [{ slot: "shop", name: "Shop", url: "https://shop.example/sale" }];

if (!DATABASE_URL) process.stderr.write("packages/db/test/account.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("an account's export and deletion (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  let people = 0;
  /** A person with a page at `handle` (null: none chosen), its draft's newsletter titled after them; `left`: the page moved there from that address. */
  async function someone(handle: string | null, left?: string) {
    const made = ok(await createUser(db, { id: randomUUID(), email: `acct${++people}@example.com`, displayName: `Person ${people}` }));
    const user = made.user, draft: PageDocument = { ...clone(PIA_PAGE), handle: handle ?? left ?? `nobody-${people}` };
    draft.links.newsletter!.title = `Letters of ${user.email}`;
    const page = ok(await createPage(db, { userId: user.id, draft })).page;
    for (const h of [left, handle]) if (h) ok(await changeHandle(db, { pageId: page.id, userId: user.id, handle: h }));
    return { user, pageId: page.id };
  }
  const pageNow = async (userId: string) => (await getPageByUser(db, userId))!;
  const publish = async (who: { user: { id: string }; pageId: string }) =>
    ok(await publishPage(db, { pageId: who.pageId, userId: who.user.id, revision: (await pageNow(who.user.id)).draftRevision, made: made(), badge: true })).publication.live!;
  async function save(userId: string, title: string) {
    const now = await pageNow(userId), draft = clone(now.draft);
    draft.links.newsletter!.title = title;
    ok(await saveDraft(db, { pageId: now.id, userId, draft }));
  }
  /** Everything the database holds of a person's own: their row, their page, its revisions, reports and counts, their entries and the entries about the page, their steps and their turns (limits.ts). */
  async function everythingOf(userId: string, pageId: string) {
    const target = `page:${pageId}`;
    return {
      user: await db.select().from(users).where(eq(users.id, userId)),
      page: await db.select().from(pages).where(eq(pages.id, pageId)),
      revisions: await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, pageId)).orderBy(pageRevisions.number),
      reports: await db.select().from(reports).where(eq(reports.pageId, pageId)).orderBy(reports.id),
      counts: await db.select().from(pageStatsDaily).where(eq(pageStatsDaily.pageId, pageId)).orderBy(pageStatsDaily.day, pageStatsDaily.slotId, pageStatsDaily.device, pageStatsDaily.referrerHost),
      entries: await db.select().from(auditLog).where(or(eq(auditLog.userId, userId), eq(auditLog.target, target))).orderBy(auditLog.id),
      steps: await db.select().from(activationSteps).where(eq(activationSteps.userId, userId)).orderBy(activationSteps.step),
      turns: await db.select().from(turns).where(eq(turns.userId, userId)),
    };
  }
  /** The deletion's transaction as the web app asks for it: with the revisions whose files it removed, read just before. */
  async function deleteNow(userId: string, forget?: (page: AtTheEdge) => Promise<void>) {
    const toDelete = (await accountToDelete(db, userId))!;
    return deleteAccount(db, { userId, seen: toDelete.page?.revisions ?? [] }, forget);
  }
  const holdOf = async (handle: string) => (await db.select().from(handlesHeld).where(eq(handlesHeld.handle, handle)))[0] ?? null;

  test("the export: the account's address, when it was made and last seen, Google's name; its page's address, status, draft as last saved and every revision; the entries that name it, and the take-downs of its page and their lifting without who did them; the steps counted as its own; nothing of anyone else's", async () => {
    const pia = await someone("ex-pia", "ex-pia-old");
    await noteSeen(db, { id: pia.user.id, lastSeenAt: null });
    const first = await publish(pia);
    await save(pia.user.id, "Second version");
    const second = await publish(pia);
    await save(pia.user.id, "Draft after");
    // someone else's: a report of Pia's page, the admin's dismissal of its reports, and another person's page and entries
    ok(await fileReport(db, { handle: "ex-pia", reason: "other", text: "a reporter's words", email: "reporter@example.com" }));
    const admin = await someone(null);
    await writeAudit(db, { userId: admin.user.id, action: "page.dismiss-reports", target: `page:${pia.pageId}`, meta: { reports: 1 } });
    const bob = await someone("ex-bob");
    await publish(bob);
    // the admin takes Pia's page down, and lifts the hold: written by the admin, about her page
    ok(await takePageDown(db, { pageId: pia.pageId, by: "admin", adminId: admin.user.id, reason: "spam" }));
    ok(await allowPublishing(db, { pageId: pia.pageId, adminId: admin.user.id }));
    ok(await takePageDown(db, { pageId: bob.pageId, by: "admin", adminId: admin.user.id, reason: "phishing" }));
    // the steps: Pia's browser before its sign-in and after, and her publish; Bob's browser; a visitor's
    const [hers, his, anyone] = [randomUUID(), randomUUID(), randomUUID()];
    for (const step of ["arrived", "opened", "changed"] as const) ok(await noteStep(db, { visitor: hers, step }));
    ok(await noteStep(db, { visitor: hers, step: "signed-in", userId: pia.user.id }));
    await notePublished(db, pia.user.id);
    ok(await noteStep(db, { visitor: his, step: "opened" }));
    ok(await noteStep(db, { visitor: his, step: "signed-in", userId: bob.user.id }));
    await notePublished(db, bob.user.id);
    ok(await noteStep(db, { visitor: anyone, step: "opened" }));
    // the two pages' counts of two days, as the nightly rollup sets them: Pia's, in the order of the day, the link, the device and the referrer, and Bob's
    await setDayCounts(db, { day: "2026-12-08", pageIds: [pia.pageId], rows: [{ pageId: pia.pageId, slotId: "shop", device: "", referrerHost: "", count: 2 }] });
    await setDayCounts(db, { day: "2026-12-07", pageIds: [pia.pageId, bob.pageId], rows: [
      { pageId: pia.pageId, slotId: "", device: "wider", referrerHost: OTHERS, count: 3 }, { pageId: pia.pageId, slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 12 },
      { pageId: bob.pageId, slotId: "", device: "phone", referrerHost: "bob-referrer.example", count: 9 },
    ] });

    const data = (await accountExport(db, pia.user.id))!;
    const profile = (await getUser(db, pia.user.id))!;
    // never paid: no plan (since item 20; test/billing.test.ts has one that did); not on the list, never asked (item 23b; test/gate.test.ts has both);
    // no email of its first days, nothing stopped (item 25; test/onboard.test.ts has both)
    expect(data.account).toEqual({ email: profile.email, displayName: profile.displayName, createdAt: profile.createdAt, lastSeenAt: profile.lastSeenAt, plan: null, waitingSince: null, question: null, emails: [], emailsStoppedAt: null });
    expect([data.account.displayName, data.account.lastSeenAt]).toEqual([expect.stringMatching(/^Person \d+$/), expect.any(Date)]);
    const page = await pageNow(pia.user.id);
    expect(data.page).toEqual({ handle: "ex-pia", status: "unpublished", draft: page.draft, revisions: [
      { number: 1, publishedAt: first.publishedAt, document: first.document },
      { number: 2, publishedAt: second.publishedAt, document: second.document },
    ], counts: [
      { day: "2026-12-07", slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 12 },
      { day: "2026-12-07", slotId: "", device: "wider", referrerHost: OTHERS, count: 3 },
      { day: "2026-12-08", slotId: "shop", device: "", referrerHost: "", count: 2 },
    ], domains: [] });
    expect(data.page!.draft.links.newsletter!.title).toBe("Draft after");
    expect(data.activity.map((a) => a.action)).toEqual(["handle.choose", "handle.change", "page.publish", "page.publish", "page.take-down", "page.allow-publishing"]);
    expect(data.activity[1]).toEqual({ at: expect.any(Date), action: "handle.change", meta: { from: "ex-pia-old", to: "ex-pia" } });
    expect(data.activity.slice(4).map((a) => a.meta)).toEqual([{ reason: "spam", revision: second.id }, { reason: "spam" }]);
    expect(data.steps.map((s) => s.step)).toEqual(["arrived", "opened", "changed", "signed-in", "published"]);
    expect(data.steps.every((s, i) => i === 0 || s.at >= data.steps[i - 1]!.at)).toBe(true);
    // nobody else's: the reporter, the admin and Bob are nowhere in it, nor whether the admin or the check took the page down, nor any browser's number
    const text = JSON.stringify(data);
    for (const other of ["reporter@example.com", "a reporter's words", "page.dismiss-reports", admin.user.id, admin.user.email, bob.user.email, "ex-bob", bob.pageId, "bob-referrer.example", "phishing", "\"by\"", hers, his, anyone]) expect(text, other).not.toContain(other);
    // an account with no page; none; one marked deleted
    const bare = ok(await createUser(db, { id: randomUUID(), email: "bare@example.com" })).user;
    expect(await accountExport(db, bare.id)).toEqual({ account: { email: "bare@example.com", displayName: null, createdAt: bare.createdAt, lastSeenAt: null, plan: null, waitingSince: null, question: null, emails: [], emailsStoppedAt: null }, page: null, activity: [], steps: [] });
    expect(await accountExport(db, randomUUID())).toBeNull();
    expect(await accountExport(db, "not-an-id")).toBeNull();
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, bare.id));
    expect(await accountExport(db, bare.id)).toBeNull();
  });

  test("the deletion's transaction: the page goes with its drafts, revisions, reports and counts of each day; its address held 30 days and the one it left until that one's end; the entries keep what was done, with no address or link; the account marked; nobody else's touched; the edge told inside, once", async () => {
    const pia = await someone("del-pia", "del-pia-old");
    await publish(pia);
    await save(pia.user.id, "Second");
    const live = await publish(pia);
    // the nightly check took it down for a link, and the owner published again; then the admin
    ok(await takePageDown(db, { pageId: pia.pageId, by: "check", revision: live.id, links: LINKS }));
    await save(pia.user.id, "Third");
    await publish(pia);
    ok(await fileReport(db, { handle: "del-pia", reason: "phishing", text: "", email: null }));
    const admin = await someone(null);
    ok(await takePageDown(db, { pageId: pia.pageId, by: "admin", adminId: admin.user.id, reason: "phishing" }));
    ok(await noteStep(db, { visitor: randomUUID(), step: "signed-in", userId: pia.user.id }));
    await db.insert(turns).values({ userId: pia.user.id, kind: "publish" });
    // Bob: his page, its revision, a report of it, his entries; and his report of Pia's page goes with hers
    const bob = await someone("del-bob");
    await publish(bob);
    ok(await fileReport(db, { handle: "del-bob", reason: "other", text: "about Bob's page", email: "visitor@example.com" }));
    // both pages' counts of a day
    await setDayCounts(db, { day: "2026-12-07", pageIds: [pia.pageId, bob.pageId], rows: [
      { pageId: pia.pageId, slotId: "", device: "phone", referrerHost: "", count: 4 }, { pageId: pia.pageId, slotId: OTHERS, device: "", referrerHost: "", count: 1 },
      { pageId: bob.pageId, slotId: "", device: "tablet", referrerHost: "", count: 6 },
    ] });
    const bobBefore = await everythingOf(bob.user.id, bob.pageId);
    expect(bobBefore.counts).toHaveLength(1);
    const adminBefore = await db.select().from(auditLog).where(eq(auditLog.userId, admin.user.id)).orderBy(auditLog.id);

    const told: AtTheEdge[] = [];
    const [{ now }] = [...await db.execute<{ now: string }>(sql`select now()::text as now`)] as [{ now: string }];
    const r = ok(await deleteNow(pia.user.id, async (page) => {
      // inside the transaction: another connection still sees the page
      const [outside] = await t.db.$client`select count(*)::int as n from pages where id = ${page.id}`;
      expect(outside!.n).toBe(1);
      told.push(page);
    }));
    expect(r.changed).toBe(true);
    expect(r.at.getTime()).toBeGreaterThanOrEqual(new Date(now).getTime());
    expect(r.held).toEqual({ handle: "del-pia", until: new Date(r.at.getTime() + HANDLE_HOLD_DAYS * DAY_MS) });
    expect(told).toEqual([{ id: pia.pageId, handle: "del-pia", previousHandle: "del-pia-old", handleChangedAt: expect.any(Date), domain: null, status: "unpublished", publishedRevisionId: null }]);

    const after = await everythingOf(pia.user.id, pia.pageId);
    expect([after.page, after.revisions, after.reports, after.counts]).toEqual([[], [], [], []]);
    expect(after.user).toEqual([expect.objectContaining({ id: pia.user.id, deletedAt: r.at })]);
    expect(await getUser(db, pia.user.id)).toBeNull();
    // the addresses held: the page's for 30 days from now, the one it left until that one's end
    expect(await holdOf("del-pia")).toEqual({ handle: "del-pia", heldUntil: r.held!.until });
    expect(await holdOf("del-pia-old")).toEqual({ handle: "del-pia-old", heldUntil: new Date(told[0]!.handleChangedAt!.getTime() + HANDLE_HOLD_DAYS * DAY_MS) });
    // the entries: every one stays, with what was done and when, and none names an address or a link
    expect(after.entries.map((e) => e.action)).toEqual(["handle.choose", "handle.change", "page.publish", "page.publish", "page.take-down", "page.publish", "page.take-down"]);
    const details = JSON.stringify(after.entries.map((e) => e.meta));
    for (const named of ["del-pia", "del-pia-old", "shop.example", "Shop"]) expect(details).not.toContain(named);
    expect(after.entries.find((e) => e.action === "handle.change")!.meta).toEqual({});
    expect(after.entries.filter((e) => e.action === "page.take-down").map((e) => e.meta)).toEqual([{ by: "check", revision: live.id }, { by: "admin", reason: "phishing", revision: expect.any(String) }]);
    expect(after.entries.filter((e) => e.action === "page.publish").every((e) => typeof e.meta.revision === "string" && typeof e.meta.number === "number")).toBe(true);
    // its steps and turns (its change of address, and the publish above) wait for the row (forgetAccount)
    expect([after.steps.length, after.turns.length]).toEqual([1, 2]);
    // nobody else's: Bob's page, revision, report and entries, and the admin's own entries, as they were
    expect(await everythingOf(bob.user.id, bob.pageId)).toEqual(bobBefore);
    expect(await db.select().from(auditLog).where(eq(auditLog.userId, admin.user.id)).orderBy(auditLog.id)).toEqual(adminBefore);
    // the admin's "Taken down" no longer lists it: its hold went with the page
    expect((await pagesTakenDown(db, 1000)).rows.map((d) => d.pageId)).not.toContain(pia.pageId);

    // asked again (a stop after it, or two at once): nothing written, nothing told
    const once = await everythingOf(pia.user.id, pia.pageId);
    expect(ok(await deleteNow(pia.user.id, async (page) => { told.push(page); }))).toEqual({ ok: true, changed: false, at: r.at, held: null, atCloudflare: [] });
    expect(await everythingOf(pia.user.id, pia.pageId)).toEqual(once);
    expect(told).toHaveLength(1);
    // the address is free for a new account, whose id is another
    const again = ok(await createUser(db, { id: randomUUID(), email: pia.user.email }));
    expect(again.user.id).not.toBe(pia.user.id);
    // and the marked one is told it was deleted, as a sign-in reads it
    expect(await createUser(db, { id: pia.user.id, email: "x@example.com" })).toMatchObject({ ok: false, reason: "deleted" });
  });

  test("a revision published since its files were removed: nothing is written (moved); asked again with it, the deletion goes through", async () => {
    const pia = await someone("del-moved");
    await publish(pia);
    const toDelete = (await accountToDelete(db, pia.user.id))!;
    expect(toDelete).toEqual({ email: pia.user.email, marked: false, page: { id: pia.pageId, handle: "del-moved", previousHandle: null, handleChangedAt: expect.any(Date), domain: null, status: "published", publishedRevisionId: expect.any(String), revisions: [expect.any(String)] }, customer: null });
    // another tab publishes between the files' removal and the transaction
    await save(pia.user.id, "From another tab");
    await publish(pia);
    const before = await everythingOf(pia.user.id, pia.pageId);
    let told = 0;
    expect(await deleteAccount(db, { userId: pia.user.id, seen: toDelete.page!.revisions }, async () => { told++; })).toMatchObject({ ok: false, reason: "moved" });
    expect(await everythingOf(pia.user.id, pia.pageId)).toEqual(before);
    expect([told, await holdOf("del-moved")]).toEqual([0, null]);
    expect(ok(await deleteNow(pia.user.id)).changed).toBe(true);
    expect((await accountToDelete(db, pia.user.id))).toEqual({ email: pia.user.email, marked: true, page: null, customer: null });
  });

  test("the deletion's unpublish (`closing`): the page not live, and \"the version before\" ended for every version it has, live or not, so that a deletion that stops leaves nothing a step back could reach once its file is gone; the person's own unpublish ends nothing", async () => {
    const pia = await someone("del-closing");
    await publish(pia);
    await save(pia.user.id, "Second");
    await publish(pia);
    const before = async () => (await publicationOf(db, await pageNow(pia.user.id))).before;
    // the person's own: published again, the version before is there
    ok(await unpublishPage(db, { pageId: pia.pageId, userId: pia.user.id }));
    await save(pia.user.id, "Third");
    await publish(pia);
    expect(await before()).not.toBeNull();
    // the deletion's, of a live page: not live, and the next version has none before it
    const off = ok(await unpublishPage(db, { pageId: pia.pageId, userId: pia.user.id, closing: true }));
    expect([off.changed, off.publication.status, off.publication.live]).toEqual([true, "unpublished", null]);
    await save(pia.user.id, "Fourth");
    const fourth = await publish(pia);
    expect(await before()).toBeNull();
    expect(await publishVersionBefore(db, { pageId: pia.pageId, userId: pia.user.id, from: fourth.id, made: null })).toMatchObject({ ok: false, reason: "no-earlier" });
    // and of a page not live (unpublished by its owner, or taken down): the same
    await save(pia.user.id, "Fifth");
    await publish(pia);
    ok(await unpublishPage(db, { pageId: pia.pageId, userId: pia.user.id }));
    expect(ok(await unpublishPage(db, { pageId: pia.pageId, userId: pia.user.id, closing: true })).changed).toBe(false);
    await save(pia.user.id, "Sixth");
    await publish(pia);
    expect(await before()).toBeNull();
  });

  test("a throw inside it (the edge could not be told) undoes it all", async () => {
    const pia = await someone("del-throw");
    await publish(pia);
    const before = await everythingOf(pia.user.id, pia.pageId);
    await expect(deleteNow(pia.user.id, async () => { throw new Error("KV answered 500"); })).rejects.toThrow("KV answered 500");
    expect(await everythingOf(pia.user.id, pia.pageId)).toEqual(before);
    expect(await holdOf("del-throw")).toBeNull();
  });

  test("an account with no page, and one whose page has no address: marked, nothing held, its entries with no address", async () => {
    const bare = ok(await createUser(db, { id: randomUUID(), email: "del-bare@example.com" })).user;
    await writeAudit(db, { userId: bare.id, action: "handle.release", target: `page:${randomUUID()}`, meta: { handle: "someone-elses-unused" } });
    expect(ok(await deleteNow(bare.id))).toEqual({ ok: true, changed: true, at: expect.any(Date), held: null, atCloudflare: [] });
    expect((await db.select({ meta: auditLog.meta }).from(auditLog).where(eq(auditLog.userId, bare.id))).map((e) => e.meta)).toEqual([{}]);
    const draft = await someone(null);
    expect(ok(await deleteNow(draft.user.id)).held).toBeNull();
    expect(await db.select().from(pages).where(eq(pages.id, draft.pageId))).toEqual([]);
    expect(await deleteAccount(db, { userId: randomUUID(), seen: [] })).toMatchObject({ ok: false, reason: "not-found" });
    expect(await deleteAccount(db, { userId: "not-an-id", seen: [] })).toMatchObject({ ok: false, reason: "not-found" });
  });

  test("the account's row goes once its sign-in has: only one marked deleted; its entries and steps stay with no account; listed for the nightly job until then", async () => {
    const pia = await someone("del-forget");
    await publish(pia);
    ok(await noteStep(db, { visitor: randomUUID(), step: "signed-in", userId: pia.user.id }));
    const live = await someone("del-live");
    expect(await forgetAccount(db, pia.user.id)).toBe(false);
    ok(await deleteNow(pia.user.id));
    expect(await accountsBeingDeleted(db)).toContain(pia.user.id);
    expect(await accountsBeingDeleted(db)).not.toContain(live.user.id);
    const entries = await db.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.userId, pia.user.id));
    expect(await forgetAccount(db, pia.user.id)).toBe(true);
    expect(await forgetAccount(db, pia.user.id)).toBe(false);
    expect(await forgetAccount(db, live.user.id)).toBe(false);
    expect(await db.select().from(users).where(eq(users.id, pia.user.id))).toEqual([]);
    expect(await accountsBeingDeleted(db)).not.toContain(pia.user.id);
    const kept = await db.select({ userId: auditLog.userId }).from(auditLog).where(inArray(auditLog.id, entries.map((e) => e.id)));
    expect(kept).toEqual(entries.map(() => ({ userId: null })));
    expect(await db.select({ userId: activationSteps.userId }).from(activationSteps).where(eq(activationSteps.userId, pia.user.id))).toEqual([]);
    expect(await accountToDelete(db, pia.user.id)).toBeNull();
    expect(await getUser(db, live.user.id)).not.toBeNull();
  });

  test("the hold: the address is taken for anyone, the deleted person's new account too, until it ends by the database's clock; then free, and endHolds removes the rows that are over and no other", async () => {
    const pia = await someone("held-pia", "held-pia-old");
    await publish(pia);
    ok(await deleteNow(pia.user.id));
    const anew = await someone(null), other = await someone(null);
    for (const handle of ["held-pia", "held-pia-old"]) {
      expect(await handleAvailability(db, { userId: anew.user.id, handle })).toMatchObject({ ok: false, reason: "taken" });
      expect(await changeHandle(db, { pageId: other.pageId, userId: other.user.id, handle })).toMatchObject({ ok: false, reason: "taken" });
    }
    // the left address's hold ends first: then it is free, and the other is still held
    await db.update(handlesHeld).set({ heldUntil: sql`now() - interval '1 second'` }).where(eq(handlesHeld.handle, "held-pia-old"));
    expect(await handleAvailability(db, { userId: anew.user.id, handle: "held-pia-old" })).toEqual({ ok: true, state: "free" });
    expect(await endHolds(db)).toBeGreaterThanOrEqual(1);
    expect([await holdOf("held-pia-old"), (await holdOf("held-pia"))?.handle]).toEqual([null, "held-pia"]);
    ok(await changeHandle(db, { pageId: anew.pageId, userId: anew.user.id, handle: "held-pia-old" }));
    // thirty days on: free, its row still there until the nightly job's endHolds
    await db.update(handlesHeld).set({ heldUntil: sql`now()` }).where(eq(handlesHeld.handle, "held-pia"));
    ok(await changeHandle(db, { pageId: other.pageId, userId: other.user.id, handle: "held-pia" }));
    // taken and published by someone else, then deleted with them: held again, over the row that was over
    await publish(other);
    ok(await deleteNow(other.user.id));
    expect((await holdOf("held-pia"))!.heldUntil.getTime()).toBeGreaterThan(Date.now() + (HANDLE_HOLD_DAYS - 1) * DAY_MS);
    // a hold not over stays
    await endHolds(db);
    expect((await holdOf("held-pia"))?.handle).toBe("held-pia");
  });

  test("a claim of the address that waits for the deletion reads the hold the deletion wrote", async () => {
    const pia = await someone("held-race");
    await publish(pia);
    const bob = await someone(null);
    const toDelete = (await accountToDelete(db, pia.user.id))!;
    // the page's row held a moment, as an operation of Pia's in another tab holds it
    let open = () => {}, held = () => {};
    const gate = new Promise<void>((r) => { open = r; }), locked = new Promise<void>((r) => { held = r; });
    const other = db.transaction(async (tx) => { await tx.select({ id: pages.id }).from(pages).where(eq(pages.id, pia.pageId)).for("update"); held(); await gate; });
    await locked;
    const waits = async (n: number) => {
      for (let i = 0; i < 200; i++) {
        const [row] = [...await db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)] as { n: number }[];
        if (row!.n >= n) return;
        await new Promise((r) => setTimeout(r, 25));
      }
    };
    const deletion = deleteAccount(db, { userId: pia.user.id, seen: toDelete.page!.revisions });
    await waits(1);
    const claim = changeHandle(db, { pageId: bob.pageId, userId: bob.user.id, handle: "held-race" });
    await waits(2);
    open();
    await other;
    expect(ok(await deletion).changed).toBe(true);
    expect(await claim).toMatchObject({ ok: false, reason: "taken" });
  });
});
