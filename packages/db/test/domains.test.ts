// A page's own domain against a real Postgres (src/domains.ts; docs/adr/0023-domains.md): one a page,
// a name one row's at most, held 30 days by the database's clock after a removal, the job's
// disconnection or the account's deletion; what Cloudflare said kept, and the moment it went live; the
// day of the 14 days set once and cleared; the pointer's page told with its domain by every operation
// that tells the edge; the export and the deletion. Runs when DATABASE_URL is set, in a database of its
// own (test/database.ts); without it every test here is reported as skipped. What is asked of
// Cloudflare, and when, is the web app's (apps/web/test/domains.test.ts).
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq, sql } from "drizzle-orm";
import { HANDLE_HOLD_DAYS } from "@scena/scene";
import { PIA_PAGE } from "@scena/scenes";
import { accountExport, accountToDelete, changeHandle, clearDisconnectDay, connectDomain, connectedDomains, createPage, createUser, deleteAccount, domainNamed, domainsOf, domainsToForget, endDomainHolds, followAddress, forgotAtCloudflare,
  getPageByUser, noteDomainSeen, publicationOf, publishPage, publishVersionBefore, releaseDomain, saveDraft, setDisconnectDay, takePageDown, unpublishPage, type AtTheEdge, type Database, type Made, type TellEdge } from "../src/index.ts";
import { migrate } from "../src/migrate.ts";
import { auditLog, domains, pages } from "../src/schema.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const made = (): Made => ({ id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") });
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
const DAY_MS = 86_400_000;
const AT = { cloudflareId: "cf-1", status: "pending", sslStatus: "pending_validation" };

if (!DATABASE_URL) process.stderr.write("packages/db/test/domains.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("a page's own domain (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  let people = 0;
  /** A person with a page at an address of their own, published once. */
  async function someone() {
    const n = ++people, handle = `dom-${n}`;
    const user = ok(await createUser(db, { id: randomUUID(), email: `dom${n}@example.com` })).user;
    const page = ok(await createPage(db, { userId: user.id, draft: { ...clone(PIA_PAGE), handle } })).page;
    const named = ok(await changeHandle(db, { pageId: page.id, userId: user.id, handle })).page;
    const live = ok(await publishPage(db, { pageId: page.id, userId: user.id, revision: named.draftRevision, made: made(), badge: true })).publication.live!;
    return { userId: user.id, pageId: page.id, handle, live: live.id };
  }
  const name = () => `links.dom${randomUUID().slice(0, 8)}.com`;
  /** A teller that keeps what it was told. */
  const teller = () => { const told: AtTheEdge[] = []; const tell: TellEdge = async (p) => { told.push({ ...p }); }; return { told, tell }; };
  const connect = (who: { userId: string; pageId: string }, hostname: string, tell?: TellEdge) => connectDomain(db, { pageId: who.pageId, userId: who.userId, hostname, at: AT }, tell);
  const entries = async (pageId: string) => (await db.select({ action: auditLog.action, userId: auditLog.userId, meta: auditLog.meta }).from(auditLog).where(eq(auditLog.target, `page:${pageId}`)).orderBy(auditLog.id))
    .filter((e) => e.action.startsWith("domain."));
  /** Moves a row's times, as the clock moving on would: by the database's own clock, `days` before now. */
  const ago = (hostname: string, column: "held_until" | "disconnect_at" | "connected_at", days: number) => db.execute(sql`update domains set ${sql.raw(column)} = now() - make_interval(secs => ${days * 86_400}) where hostname = ${hostname}`);

  test("connecting: the row written with what Cloudflare answered, the page pointing at it, one entry by its owner, the edge told the page with its domain; one a page; the page's row and the domain's held together by the database", async () => {
    const pia = await someone(), hostname = name(), { told, tell } = teller();
    const r = ok(await connect(pia, hostname, tell));
    expect(r.domain).toMatchObject({ hostname, pageId: pia.pageId, cloudflareId: "cf-1", status: "pending", sslStatus: "pending_validation", liveSince: null, disconnectAt: null, heldUntil: null });
    expect((await getPageByUser(db, pia.userId))!.domain).toBe(hostname);
    expect(told).toEqual([expect.objectContaining({ id: pia.pageId, domain: hostname, status: "published", publishedRevisionId: pia.live })]);
    expect(await entries(pia.pageId)).toEqual([{ action: "domain.connect", userId: pia.userId, meta: { domain: hostname } }]);
    expect(await connect(pia, name())).toMatchObject({ ok: false, reason: "exists" });
    // not the owner's page: nothing
    expect(await connectDomain(db, { pageId: pia.pageId, userId: randomUUID(), hostname: name(), at: AT })).toMatchObject({ ok: false, reason: "not-found" });
    // the database: a page names only a row of its own, and a connected row has its page and Cloudflare's id
    await expect(db.update(pages).set({ domain: name() }).where(eq(pages.id, pia.pageId))).rejects.toThrow();
    await expect(db.update(domains).set({ cloudflareId: null }).where(eq(domains.hostname, hostname))).rejects.toThrow();
    await expect(db.insert(domains).values({ hostname: "Links.Upper.com", pageId: pia.pageId, cloudflareId: "x" })).rejects.toThrow();
  });

  test("a name is one row's: another page's, connected or held while the hold lasts, a deleted account's held, refused (taken); the hold over, anyone's; this page's held, connected again as new; two at once, one", async () => {
    const pia = await someone(), bob = await someone(), hostname = name();
    ok(await connect(pia, hostname));
    expect(await connect(bob, hostname)).toMatchObject({ ok: false, reason: "taken" });
    ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname }));
    expect(await connect(bob, hostname)).toMatchObject({ ok: false, reason: "taken" });
    // Pia's own: at once, as new
    await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "active", sslStatus: "active" }).catch(() => null);
    const again = ok(await connectDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname, at: { ...AT, cloudflareId: "cf-2" } }));
    expect(again.domain).toMatchObject({ pageId: pia.pageId, cloudflareId: "cf-2", heldUntil: null, liveSince: null, disconnectAt: null });
    ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname }));
    // the hold over: Bob's
    await ago(hostname, "held_until", 0.001);
    ok(await connect(bob, hostname));
    expect((await domainNamed(db, hostname))!.pageId).toBe(bob.pageId);
    // two at once for one name: one connects, the other is refused
    const cleo = await someone(), dan = await someone(), both = name();
    const answers = await Promise.all([connect(cleo, both), connect(dan, both)]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(answers.find((a) => !a.ok)).toMatchObject({ reason: "taken" });
  });

  test("what Cloudflare said: its two words kept and when; the moment it went live, once, with an entry by nobody; a read that crossed a removal or another hostname's id writes nothing; a hostname made again in place of one gone, its id", async () => {
    const pia = await someone(), hostname = name();
    ok(await connect(pia, hostname));
    expect(await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "active", sslStatus: "pending_validation" })).toMatchObject({ status: "active", liveSince: null });
    const live = (await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "active", sslStatus: "active" }))!;
    expect(live.liveSince).toBeInstanceOf(Date);
    expect((await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "active", sslStatus: "active" }))!.liveSince).toEqual(live.liveSince);
    expect((await entries(pia.pageId)).map((e) => [e.action, e.userId])).toEqual([["domain.connect", pia.userId], ["domain.live", null]]);
    // what is published says the domain while it is live, as last said
    expect((await publicationOf(db, (await getPageByUser(db, pia.userId))!)).domain).toBe(hostname);
    await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "moved", sslStatus: "active" });
    expect((await publicationOf(db, (await getPageByUser(db, pia.userId))!)).domain).toBeNull();
    expect(await noteDomainSeen(db, { hostname, cloudflareId: "cf-other", status: "active", sslStatus: "active" })).toBeNull();
    expect((await noteDomainSeen(db, { hostname, cloudflareId: "cf-1", status: "pending", sslStatus: null, renewed: "cf-3" }))!.cloudflareId).toBe("cf-3");
    ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname }));
    expect(await noteDomainSeen(db, { hostname, cloudflareId: "cf-3", status: "active", sslStatus: "active" })).toBeNull();
  });

  test("the pointer's page: every operation that tells the edge tells it the page with its domain (publish, the version before, unpublish, a take-down, a change of address's follow), so that the domain's pointer follows the address's", async () => {
    const pia = await someone(), hostname = name();
    ok(await connect(pia, hostname));
    const { told, tell } = teller();
    const now = (await getPageByUser(db, pia.userId))!, draft = clone(now.draft);
    draft.links.newsletter!.title = "Again";
    ok(await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft }));
    ok(await publishPage(db, { pageId: pia.pageId, userId: pia.userId, revision: (await getPageByUser(db, pia.userId))!.draftRevision, made: made(), badge: true }, tell));
    ok(await publishVersionBefore(db, { pageId: pia.pageId, userId: pia.userId, from: (await getPageByUser(db, pia.userId))!.publishedRevisionId!, made: null }, tell));
    ok(await followAddress(db, { pageId: pia.pageId, userId: pia.userId, made: null }, tell));
    ok(await unpublishPage(db, { pageId: pia.pageId, userId: pia.userId }, tell));
    ok(await takePageDown(db, { pageId: pia.pageId, by: "admin", adminId: (await someone()).userId, reason: "spam" }, tell));
    expect(told.map((p) => [p.domain, p.status, p.publishedRevisionId === null])).toEqual([[hostname, "published", false], [hostname, "published", false], [hostname, "published", false], [hostname, "unpublished", true], [hostname, "unpublished", true]]);
  });

  test("removed by its owner: the page points at it no more, the row held 30 days by the database's clock and its day cleared, one entry, the edge told the page without it; asked again, nothing more, the edge told again; Cloudflare's id kept until it is gone there", async () => {
    const pia = await someone(), hostname = name(), { told, tell } = teller();
    ok(await connect(pia, hostname));
    await setDisconnectDay(db, pia.userId, new Date(Date.now() + 14 * DAY_MS));
    expect(ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname }, tell)).changed).toBe(true);
    const held = (await domainNamed(db, hostname))!;
    const [{ now }] = (await db.execute(sql`select now() as now`)) as unknown as [{ now: string }];
    expect(Math.abs(held.heldUntil!.getTime() - (new Date(now).getTime() + HANDLE_HOLD_DAYS * DAY_MS))).toBeLessThan(60_000);
    expect([held.disconnectAt, held.cloudflareId, (await getPageByUser(db, pia.userId))!.domain]).toEqual([null, "cf-1", null]);
    expect(told).toEqual([expect.objectContaining({ id: pia.pageId, domain: null })]);
    expect(ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname }, tell)).changed).toBe(false);
    expect(told).toHaveLength(2);
    expect((await entries(pia.pageId)).map((e) => [e.action, e.userId])).toEqual([["domain.connect", pia.userId], ["domain.remove", pia.userId]]);
    expect(await releaseDomain(db, { pageId: pia.pageId, userId: randomUUID(), hostname })).toMatchObject({ ok: false, reason: "not-found" });
    // still at Cloudflare: the nightly job's, until it is gone there; then, the hold over, the row goes
    expect(await domainsToForget(db)).toContainEqual({ hostname, cloudflareId: "cf-1" });
    await ago(hostname, "held_until", 0.001);
    await endDomainHolds(db);
    expect(await domainNamed(db, hostname)).not.toBeNull();
    await forgotAtCloudflare(db, hostname, "cf-1");
    expect(await endDomainHolds(db)).toBeGreaterThanOrEqual(1);
    expect(await domainNamed(db, hostname)).toBeNull();
  });

  test("the 14 days: the day set once, by the first write to find it unset; cleared on Pro; the job lets it go only once the day has come by the database's clock, the day kept, one entry by nobody; a connected row is never the hold's to end", async () => {
    const pia = await someone(), hostname = name();
    ok(await connect(pia, hostname));
    const day = new Date(Date.now() + 14 * DAY_MS);
    expect((await setDisconnectDay(db, pia.userId, day))!.disconnectAt).toEqual(day);
    expect(await setDisconnectDay(db, pia.userId, new Date(Date.now() + 20 * DAY_MS))).toBeNull();
    expect(await clearDisconnectDay(db, pia.userId)).toBe(true);
    expect(await clearDisconnectDay(db, pia.userId)).toBe(false);
    await setDisconnectDay(db, pia.userId, day);
    expect(ok(await releaseDomain(db, { pageId: pia.pageId, userId: null, hostname })).changed).toBe(false);
    expect((await getPageByUser(db, pia.userId))!.domain).toBe(hostname);
    expect((await connectedDomains(db)).find((d) => d.hostname === hostname)).toMatchObject({ userId: pia.userId, disconnectAt: day });
    await ago(hostname, "disconnect_at", 0.001);
    expect(await endDomainHolds(db)).toBe(0);
    expect(ok(await releaseDomain(db, { pageId: pia.pageId, userId: null, hostname })).changed).toBe(true);
    const off = (await domainNamed(db, hostname))!;
    expect([off.disconnectAt === null, off.heldUntil === null, (await getPageByUser(db, pia.userId))!.domain]).toEqual([false, false, null]);
    expect((await entries(pia.pageId)).at(-1)).toEqual({ action: "domain.disconnect", userId: null, meta: { domain: hostname } });
    // no domain connected: neither write finds one
    expect([await setDisconnectDay(db, pia.userId, day), await clearDisconnectDay(db, pia.userId)]).toEqual([null, false]);
  });

  test("the export has the page's domains, the one connected and those it holds, without the page's id; and its activity the entries of them, the two by nobody among them", async () => {
    const pia = await someone(), first = name(), second = name();
    ok(await connect(pia, first));
    await noteDomainSeen(db, { hostname: first, cloudflareId: "cf-1", status: "active", sslStatus: "active" });
    ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname: first }));
    ok(await connect(pia, second));
    const data = (await accountExport(db, pia.userId))!;
    expect(data.page!.domains.map((d) => [d.hostname, d.heldUntil === null, "pageId" in d])).toEqual([[second, true, false], [first, false, false]]);
    expect(data.activity.map((a) => a.action).filter((a) => a.startsWith("domain."))).toEqual(["domain.connect", "domain.live", "domain.remove", "domain.connect"]);
  });

  test("the account's deletion: its domains held 30 days (or longer, as they were), nobody's once the page goes, their names out of the entries; the edge's page told with its domain, for its pointer to go; their hostnames still at Cloudflare said; asked again, none", async () => {
    const pia = await someone(), hostname = name(), old = name();
    ok(await connect(pia, old));
    ok(await releaseDomain(db, { pageId: pia.pageId, userId: pia.userId, hostname: old }));
    await db.execute(sql`update domains set held_until = now() + interval '40 days' where hostname = ${old}`);
    ok(await connect(pia, hostname));
    await unpublishPage(db, { pageId: pia.pageId, userId: pia.userId, closing: true });
    const toDelete = (await accountToDelete(db, pia.userId))!;
    expect(toDelete.page!.domain).toBe(hostname);
    const forgotten: AtTheEdge[] = [];
    const r = ok(await deleteAccount(db, { userId: pia.userId, seen: toDelete.page!.revisions }, async (p) => { forgotten.push(p); }));
    expect(forgotten.map((p) => p.domain)).toEqual([hostname]);
    expect(r.atCloudflare.sort((a, b) => a.hostname.localeCompare(b.hostname))).toEqual([{ hostname, cloudflareId: "cf-1" }, { hostname: old, cloudflareId: "cf-1" }].sort((a, b) => a.hostname.localeCompare(b.hostname)));
    const [now, then] = [(await domainNamed(db, hostname))!, (await domainNamed(db, old))!];
    expect([now.pageId, then.pageId]).toEqual([null, null]);
    expect(Math.abs(now.heldUntil!.getTime() - (r.at.getTime() + HANDLE_HOLD_DAYS * DAY_MS))).toBeLessThan(1000);
    expect(then.heldUntil!.getTime()).toBeGreaterThan(r.at.getTime() + 39 * DAY_MS);
    expect((await db.select({ meta: auditLog.meta }).from(auditLog).where(sql`${auditLog.action} like 'domain.%' and ${auditLog.target} = ${`page:${pia.pageId}`}`)).every((e) => !("domain" in e.meta))).toBe(true);
    // held for nobody: nobody may connect it until the hold ends
    const bob = await someone();
    expect(await connect(bob, hostname)).toMatchObject({ ok: false, reason: "taken" });
    expect(ok(await deleteAccount(db, { userId: pia.userId, seen: [] })).atCloudflare).toEqual([]);
    expect(await domainsOf(db, pia.pageId)).toEqual([]);
  });
});
