// The package against a real Postgres. Runs when DATABASE_URL is set, in a database of its own
// that it makes empty, migrates and removes (test/database.ts); without DATABASE_URL every test
// here is reported as skipped. Locally: `docker compose up -d --wait`, then DATABASE_URL from
// .env.example. CI gives the job a Postgres service and sets it.
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate as applyMigrations } from "drizzle-orm/postgres-js/migrator";
import { HANDLE_HOLD_DAYS, HANDLE_RULE, LIMITS, isHandle, validatePage, type PageDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { activationFunnel, allowPublishing, changeHandle, claimEmail, claimQuestion, connectDomain, countsBy, countsByDay, createPage, createUser, daysCounted, dismissReports, hasCounts, livePages, liveRevisions, noteFileRemoved, fileReport, filesToRemove, followAddress, followRenderer, forgetTurns, getPageByHandle, getPageByUser, getUser, handleAvailability, heldHandle, noteDayCounted, noteLinksChecked, notePublished, noteSeen, noteStep, noteSubscription, openReports, OTHERS, pagesCounted, setDayCounts, pagesAstray, pagesTakenDown, pagesToCheck, publicationOf, publishPage, publishVersionBefore, saveDraft, takeCheckTurn, takePageDown, takePublishTurn, unpublishPage, writeAudit, ADDRESS_LIMIT, PUBLISH_LIMIT, REPLACED_KEPT_MINUTES, REPORT_LIMIT, REPORT_TEXT_MAX, RESERVED_HANDLES, type AtTheEdge, type Database, type Made, type NewUser, type Page, type Rendered, type ReportReason, type TellEdge, type User } from "../src/index.ts";
import { checkDraft, type CheckedDraft } from "../src/draft.ts";
import { HANDLE_RELEASE_DAYS, isReserved } from "../src/handles.ts";
import { migrate, MIGRATIONS_FOLDER } from "../src/migrate.ts";
import { brokenUnique, serverError } from "../src/result.ts";
import { LINKS_CHECKED_EVERY_HOURS } from "../src/revisions.ts";
import { activationSteps, auditLog, domains, handlesHeld, handlesReserved, pageRevisions, pageStatsDaily, pageStatsDays, pages, replacedFiles, reports, subscriptions, turns, users } from "../src/schema.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const draftAt = (handle: string): PageDocument => ({ ...clone(PIA_PAGE), handle });
const TABLES = ["activation_steps", "audit_log", "domains", "handles_held", "handles_reserved", "onboarding_emails", "page_revisions", "page_stats_daily", "page_stats_days", "pages", "questions", "replaced_files", "reports", "stripe_events", "subscriptions", "turns", "users"];
/** A revision made ready, as the publish pipeline makes one before it publishes: an id, and its file's hash. */
const made = (): Made => ({ id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") });
/** An answer that went through, or the test fails with what it was. */
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };

// Vitest's summary counts them as skipped; this says which, and why, where a person reads it.
// Straight to stderr: the default reporter leaves out what a file of skipped tests logs.
if (!DATABASE_URL) process.stderr.write("packages/db/test/db.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the database (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  let publicBefore: string[];

  const rows = async <T>(query: ReturnType<typeof sql>): Promise<T[]> => [...(await db.execute(query))] as T[];
  const publicRelations = () => rows<{ name: string }>(sql`select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'S') order by 1`).then((r) => r.map((x) => x.name));

  let people = 0;
  async function person() {
    const r = await createUser(db, { id: randomUUID(), email: `person${++people}@example.com` });
    if (!r.ok) throw new Error(r.problems.join("; "));
    return r.user;
  }
  /** A person's page with no address yet, whose draft carries `wish`. */
  async function draftPage(wish = "my-wish") {
    const user = await person();
    const r = await createPage(db, { userId: user.id, draft: draftAt(wish) });
    if (!r.ok) throw new Error(r.problems.join("; "));
    return { user, page: r.page };
  }
  /** A person's page at `handle`, given as a page gets one. */
  async function pageFor(handle: string) {
    const { user, page } = await draftPage(handle);
    const r = await changeHandle(db, { pageId: page.id, userId: user.id, handle });
    if (!r.ok) throw new Error(r.problems.join("; "));
    return { user, page: r.page };
  }
  /** A draft the validators passed, for writes that go around the package on purpose. */
  function checked(): CheckedDraft {
    const r = checkDraft(PIA_PAGE);
    if (!r.ok) throw new Error(r.problems.join("; "));
    return r.draft;
  }
  /** Why the server refused a write, or "" when it did not. */
  async function refusal(write: PromiseLike<unknown>): Promise<string> {
    try { await write; return ""; } catch (e) { return serverError(e)?.message ?? String(e); }
  }
  /**
   * Holds these pages' rows in a transaction of its own, as a write in progress does, until
   * `release` is called; then does `then` in it, and ends it. On a connection of its own.
   */
  async function holding(ids: string[], then?: (tx: Parameters<Parameters<Database["transaction"]>[0]>[0]) => PromiseLike<unknown>) {
    let open = () => {}, held = () => {};
    const gate = new Promise<void>((r) => { open = r; }), locked = new Promise<void>((r) => { held = r; });
    const done = db.transaction(async (tx) => {
      await tx.select({ id: pages.id }).from(pages).where(inArray(pages.id, ids)).for("update");
      held();
      await gate;
      await then?.(tx);
    });
    await locked;
    return { release: async () => { open(); await done; } };
  }
  /** Waits until `n` statements wait for a lock, asking Postgres rather than pausing. */
  async function waiting(n: number) {
    const count = async () => (await rows<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`))[0]!.n;
    for (let i = 0; i < 200 && (await count()) < n; i++) await new Promise((r) => setTimeout(r, 25));
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    db = t.db;
    publicBefore = await publicRelations();
    await migrate(db);
  }, 60_000);

  afterAll(async () => { await t?.drop(); }, 60_000);

  describe("migrations", () => {
    test("apply to an empty database, and seed the reserved handles", async () => {
      expect(publicBefore).toEqual([]);
      const tables = await rows<{ name: string }>(sql`select tablename as name from pg_tables where schemaname = 'public' order by 1`);
      expect(tables.map((r) => r.name)).toEqual(TABLES);
      const seeded = await db.select().from(handlesReserved);
      expect(seeded.map((r) => r.handle)).toEqual(expect.arrayContaining([...RESERVED_HANDLES]));
    });

    test("applying them again changes nothing", async () => {
      const describeSchema = async () => ({
        columns: await rows(sql`select table_name, column_name, data_type, udt_name, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`),
        constraints: await rows(sql`select conrelid::regclass::text as on_table, conname, pg_get_constraintdef(oid) as definition from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`),
        indexes: await rows(sql`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
        security: await rows(sql`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`),
        statuses: await rows(sql`select enumlabel from pg_enum where enumtypid = 'public.page_status'::regtype order by enumsortorder`),
        applied: await rows(sql`select hash, created_at from drizzle.__drizzle_migrations order by id`),
        reserved: await rows(sql`select handle from handles_reserved order by 1`),
      });
      const once = await describeSchema();
      // one row for each checked-in migration
      expect(once.applied).toHaveLength(readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql")).length);
      await migrate(db);
      expect(await describeSchema()).toEqual(once);
    });

    test("emails and handles ignore case, and every time has its time zone", async () => {
      const columns = await rows<{ table_name: string; column_name: string; data_type: string; udt_name: string }>(
        sql`select table_name, column_name, data_type, udt_name from information_schema.columns where table_schema = 'public'`);
      const type = (table: string, column: string) => columns.find((c) => c.table_name === table && c.column_name === column)?.udt_name;
      for (const [table, column] of [["users", "email"], ["pages", "handle"], ["pages", "previous_handle"], ["handles_reserved", "handle"], ["handles_held", "handle"]]) expect(type(table!, column!), `${table}.${column}`).toBe("citext");
      const times = columns.filter((c) => c.column_name.endsWith("_at"));
      expect(times).toHaveLength(24);
      for (const c of times) expect(c.data_type, `${c.table_name}.${c.column_name}`).toBe("timestamp with time zone");
      expect(type("pages", "draft")).toBe("jsonb");
    });
  });

  describe("profiles", () => {
    test("are made and read back", async () => {
      const id = randomUUID();
      const made = await createUser(db, { id, email: "Ada@Example.com", displayName: "  Ada  ", locale: "it-IT" });
      expect(made).toEqual({ ok: true, user: { id, email: "Ada@Example.com", displayName: "Ada", locale: "it-IT", isAdmin: false, createdAt: expect.any(Date), lastSeenAt: null, waitingSince: null } });
      expect(await getUser(db, id)).toEqual(made.ok ? made.user : null);
      expect(await getUser(db, randomUUID())).toBeNull();
      expect(await getUser(db, "not-a-uuid")).toBeNull();
    });

    test("one live account per address, whatever its case; a deleted account lets go of it", async () => {
      const id = randomUUID();
      expect((await createUser(db, { id, email: "bo@example.com" })).ok).toBe(true);
      expect(await createUser(db, { id: randomUUID(), email: "BO@example.COM" })).toEqual({ ok: false, reason: "taken", problems: ["email: another account uses this address"] });
      expect(await createUser(db, { id, email: "bo2@example.com" })).toEqual({ ok: false, reason: "exists", problems: ["This account already has a profile."] });

      await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, id));
      expect(await getUser(db, id)).toBeNull();
      expect((await createUser(db, { id: randomUUID(), email: "Bo@example.com" })).ok).toBe(true);
      // The deleted account has no profile to read, and is told why it cannot make one: the
      // two answers agree, so a sign-in that reads and then makes a profile knows where it is.
      expect(await createUser(db, { id, email: "bo3@example.com" })).toEqual({ ok: false, reason: "deleted", problems: ["This account was deleted. It cannot be used again until the deletion is undone or finished."] });
    });

    test("a name from the auth provider is cut to what a page's profile takes, between characters", async () => {
      const limit = LIMITS.displayName;
      // longer than the limit, with a character of two code units across the cut
      const long = `${"N".repeat(limit - 1)}🖍 and the rest of a very long name`;
      const made = await createUser(db, { id: randomUUID(), email: "long-name@example.com", displayName: long });
      expect(made.ok && made.user.displayName).toBe("N".repeat(limit - 1));
      // the name a page starts with passes the page's own validator
      const name = made.ok ? made.user.displayName! : "";
      expect(validatePage({ ...clone(PIA_PAGE), profile: { displayName: name, bio: "" } }, DESK_SCENE)).toEqual([]);
      const exact = await createUser(db, { id: randomUUID(), email: "exact-name@example.com", displayName: "E".repeat(limit) });
      expect(exact.ok && exact.user.displayName).toBe("E".repeat(limit));
    });

    test("the admin flag is off for a new profile, is set only by hand, and comes with the profile", async () => {
      const id = randomUUID();
      // a caller that sends the flag along with the profile does not get it: createUser writes
      // the fields it names and no others
      const made = await createUser(db, { id, email: "not-yet-admin@example.com", isAdmin: true } as NewUser);
      expect(made.ok && made.user.isAdmin).toBe(false);
      expect((await getUser(db, id))!.isAdmin).toBe(false);
      const [column] = await rows<{ type: string; nullable: string; fallback: string }>(
        sql`select data_type as type, is_nullable as nullable, column_default as fallback from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'is_admin'`);
      expect(column).toEqual({ type: "boolean", nullable: "NO", fallback: "false" });

      // the way the ADR says to set it: one statement, by hand
      await db.execute(sql`update users set is_admin = true where id = ${id}`);
      expect((await getUser(db, id))!.isAdmin).toBe(true);
      // and a deleted account is nobody's admin: it has no profile to read
      await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, id));
      expect(await getUser(db, id)).toBeNull();
    });

    test("a name with a character Postgres cannot keep is stored without it, and the sign-in does not fail", async () => {
      const stored = async (displayName: string, email = `name${++people}@example.com`) => {
        const made = await createUser(db, { id: randomUUID(), email, displayName });
        if (!made.ok) throw new Error(made.problems.join("; "));
        return made.user;
      };
      expect((await stored("Ada\u0000 Lovelace")).displayName).toBe("Ada Lovelace");
      // half of an emoji, as text cut in the wrong place leaves it
      expect((await stored("\u0000 Ada \uD83D")).displayName).toBe("Ada");
      expect((await stored("\u0000")).displayName).toBeNull();
      // a whole emoji stays, in a name and in an address
      expect(await stored("Ada 🖍", "ada🖍@example.com")).toMatchObject({ displayName: "Ada 🖍", email: "ada🖍@example.com" });
    });

    test("the last-seen time is written once a day at most, by the database's clock, and once for two studios opened at once", async () => {
      const someone = await person();
      expect(someone.lastSeenAt).toBeNull();
      // the database's clock, in milliseconds (a time from execute() comes back as text)
      const dbNow = async () => new Date((await rows<{ ms: number }>(sql`select (extract(epoch from now()) * 1000)::float8 as ms`))[0]!.ms);
      // two studios opened at once, each with the profile it read: one write between them
      const before = await dbNow();
      expect((await Promise.all([noteSeen(db, someone), noteSeen(db, someone)])).sort()).toEqual([false, true]);
      const first = (await getUser(db, someone.id))!.lastSeenAt!;
      expect(first.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(first.getTime()).toBeLessThanOrEqual((await dbNow()).getTime());
      // read again within the day: nothing to write
      expect(await noteSeen(db, (await getUser(db, someone.id))!)).toBe(false);
      // a minute short of a day after the time in the profile: nothing; a day after: written
      const at = new Date(first.getTime() + 24 * 60 * 60 * 1000);
      expect(await noteSeen(db, { id: someone.id, lastSeenAt: first }, new Date(at.getTime() - 60_000))).toBe(false);
      expect(await noteSeen(db, { id: someone.id, lastSeenAt: first }, at)).toBe(true);
      const second = (await getUser(db, someone.id))!.lastSeenAt!;
      expect(second.getTime()).toBeGreaterThan(first.getTime());
      // a profile read before another studio wrote: the write finds that time, and writes nothing
      expect(await noteSeen(db, { id: someone.id, lastSeenAt: first }, at)).toBe(false);
      expect((await getUser(db, someone.id))!.lastSeenAt).toEqual(second);
      // nobody else's time moves
      const other = await person();
      expect((await getUser(db, other.id))!.lastSeenAt).toBeNull();
    });
  });

  describe("drafts", () => {
    test("a valid draft is saved and read back unchanged", async () => {
      const { user, page } = await pageFor("round-trip");
      expect(page.draft).toEqual(draftAt("round-trip"));
      expect(page.status).toBe("draft");

      // backdate the row, to see the save move updated_at
      await db.update(pages).set({ updatedAt: new Date("2000-01-01T00:00:00Z") }).where(eq(pages.id, page.id));
      expect((await getPageByUser(db, user.id))!.updatedAt.toISOString()).toBe("2000-01-01T00:00:00.000Z");

      const edited = draftAt("round-trip");
      edited.profile = { displayName: "Pia Morandi", bio: "Draws desks, with accents (àèìòù) and a pencil 🖍" };
      edited.links.shop!.enabled = false;
      edited.theme = { palette: "violet-lime", mode: "dark" };
      const saved = await saveDraft(db, { pageId: page.id, userId: user.id, draft: edited });
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;
      expect(saved.page.draft).toEqual(edited);
      expect(saved.page.updatedAt.getTime()).toBeGreaterThan(Date.parse("2001-01-01"));

      expect((await getPageByUser(db, user.id))!.draft).toEqual(edited);
      const byHandle = await getPageByHandle(db, "round-trip");
      expect(byHandle!.id).toBe(page.id);
      expect(byHandle!.draft).toEqual(edited);
      // stored as a document, not as a string of one
      const [kind] = await db.select({ kind: sql<string>`jsonb_typeof(${pages.draft})` }).from(pages).where(eq(pages.id, page.id));
      expect(kind!.kind).toBe("object");
    });

    test("an invalid draft is refused with the validators' messages, and nothing is written", async () => {
      const { user, page } = await pageFor("refused-draft");
      const before = await getPageByUser(db, user.id);

      const bad = draftAt("refused-draft") as any;
      bad.theme = { palette: "neon", mode: "sepia" };
      bad.links.shop.url = "javascript:alert(1)";
      const r = await saveDraft(db, { pageId: page.id, userId: user.id, draft: bad });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.reason).toBe("invalid");
      expect(r.problems).toEqual(validatePage(bad, DESK_SCENE));
      expect(r.problems).toEqual(expect.arrayContaining([
        'theme.mode: "sepia" is not one of auto, light, dark',
        'links["shop"].url: use https:// or mailto:',
        'theme.palette: "neon" is not a palette of scene "desk"',
      ]));
      expect(await getPageByUser(db, user.id)).toEqual(before);

      // nor is a page made with one
      const other = await person();
      expect((await createPage(db, { userId: other.id, draft: bad })).ok).toBe(false);
      expect(await getPageByUser(db, other.id)).toBeNull();
    });

    test("the stored draft carries the page's own handle, whatever handle it was sent with", async () => {
      const { user, page } = await pageFor("own-handle");
      const saved = await saveDraft(db, { pageId: page.id, userId: user.id, draft: draftAt("someone-else") });
      expect(saved.ok && saved.page.draft.handle).toBe("own-handle");
    });

    test("every change of the draft counts a revision, and a save made from an older one is written and says so", async () => {
      // made (1), and given its address (2)
      const { user, page } = await pageFor("revisions");
      expect(page.draftRevision).toBe(2);
      const save = (title: string, base?: number | null) => {
        const d = draftAt("revisions");
        d.links.shop!.title = title;
        return saveDraft(db, { pageId: page.id, userId: user.id, draft: d, ...(base !== undefined ? { base } : {}) });
      };
      const revision = async () => (await getPageByUser(db, user.id))!.draftRevision;

      // a save from the revision the page has: nothing replaced
      const first = await save("From one", 2);
      expect(first.ok && [first.page.draftRevision, first.replaced]).toEqual([3, false]);
      // another tab, which last had revision 2, saves after it: written all the same (the last
      // write wins), and the answer says it replaced a version that tab never saw
      const stale = await save("From an older tab", 2);
      expect(stale.ok && [stale.page.draftRevision, stale.replaced, stale.page.draft.links.shop!.title]).toEqual([4, true, "From an older tab"]);
      // a caller that has seen no version of the page replaces one too
      const unseen = await save("From a tab that saw none", null);
      expect(unseen.ok && [unseen.page.draftRevision, unseen.replaced]).toEqual([5, true]);
      // without a base nothing is compared
      const plain = await save("Without a base");
      expect(plain.ok && [plain.page.draftRevision, plain.replaced]).toEqual([6, false]);

      // Two saves from the same revision at once. Another save holds the row; this one waits for
      // it, and then counts from what that one wrote: they take one revision each, and this one
      // replaced the other's.
      const other = await holding([page.id], (tx) => tx.update(pages).set({ draftRevision: 7 }).where(eq(pages.id, page.id)));
      const mine = save("At once", 6);
      await waiting(1);
      await other.release();
      const after = await mine;
      expect(after.ok && [after.page.draftRevision, after.replaced]).toEqual([8, true]);

      // a refused save counts nothing
      const bad = draftAt("revisions") as any;
      bad.links.shop.url = "javascript:alert(1)";
      expect((await saveDraft(db, { pageId: page.id, userId: user.id, draft: bad, base: 8 })).ok).toBe(false);
      expect(await revision()).toBe(8);
      // nor does a change of address to the address it has; a new one does
      expect((await changeHandle(db, { pageId: page.id, userId: user.id, handle: "revisions" })).ok).toBe(true);
      expect(await revision()).toBe(8);
      const moved = await changeHandle(db, { pageId: page.id, userId: user.id, handle: "revisions-moved" });
      expect(moved.ok && moved.page.draftRevision).toBe(9);

      const [column] = await rows<{ type: string; nullable: string; fallback: string }>(
        sql`select data_type as type, is_nullable as nullable, column_default as fallback from information_schema.columns where table_schema = 'public' and table_name = 'pages' and column_name = 'draft_revision'`);
      expect(column).toEqual({ type: "integer", nullable: "NO", fallback: "1" });
    });

    test("a page can be made before it has an address: it keeps its draft's own handle, which finds nothing, until it is given one", async () => {
      const user = await person();
      const made = await createPage(db, { userId: user.id, draft: draftAt("my-wish") });
      expect(made.ok && [made.page.handle, made.page.draft.handle, made.page.draftRevision]).toEqual([null, "my-wish", 1]);
      if (!made.ok) return;
      // the handle typed into the draft is kept with each save, and is no address
      const saved = await saveDraft(db, { pageId: made.page.id, userId: user.id, draft: draftAt("another-wish"), base: 1 });
      expect(saved.ok && [saved.page.handle, saved.page.draft.handle]).toEqual([null, "another-wish"]);
      expect(await getPageByHandle(db, "another-wish")).toBeNull();
      // and a draft with no handle a page could carry is refused, with nothing written
      const unaddressable = { ...draftAt("x"), handle: "Not A Handle!" };
      expect(await saveDraft(db, { pageId: made.page.id, userId: user.id, draft: unaddressable })).toEqual({ ok: false, reason: "invalid", problems: [`handle: ${HANDLE_RULE}`] });
      expect(await createPage(db, { userId: (await person()).id, draft: unaddressable })).toEqual({ ok: false, reason: "invalid", problems: [`handle: ${HANDLE_RULE}`] });
      expect((await getPageByUser(db, user.id))!.draftRevision).toBe(2);

      // any number of pages may be without an address, a wish taken by another page included
      const other = await person();
      expect((await createPage(db, { userId: other.id, draft: draftAt("another-wish") })).ok).toBe(true);
      const { page: addressed } = await pageFor("wished-for");
      expect((await createPage(db, { userId: (await person()).id, draft: draftAt("wished-for") })).ok).toBe(true);
      expect((await getPageByHandle(db, "wished-for"))!.id).toBe(addressed.id);

      // the first address replaces the wish in the draft, and leaves no previous handle
      const given = await changeHandle(db, { pageId: made.page.id, userId: user.id, handle: "first-address" });
      expect(given.ok && [given.page.handle, given.page.previousHandle, given.page.draft.handle, given.page.draftRevision]).toEqual(["first-address", null, "first-address", 3]);
      expect(given.ok && given.page.handleChangedAt).toBeInstanceOf(Date);
      // from then on the page's own handle is the one stored, whatever the draft says
      const after = await saveDraft(db, { pageId: made.page.id, userId: user.id, draft: draftAt("yet-another-wish") });
      expect(after.ok && after.page.draft.handle).toBe("first-address");
      expect((await getPageByHandle(db, "first-address"))!.id).toBe(made.page.id);

      const [column] = await rows<{ nullable: string }>(sql`select is_nullable as nullable from information_schema.columns where table_schema = 'public' and table_name = 'pages' and column_name = 'handle'`);
      expect(column!.nullable).toBe("YES");
    });

    test("only the page's own account saves to it", async () => {
      const { user, page } = await pageFor("not-yours");
      const stranger = await person();
      const before = await getPageByUser(db, user.id);
      const edited = { ...draftAt("not-yours"), profile: { displayName: "Someone else", bio: "" } };
      expect(await saveDraft(db, { pageId: page.id, userId: stranger.id, draft: edited })).toEqual({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] });
      expect(await saveDraft(db, { pageId: randomUUID(), userId: user.id, draft: edited })).toEqual({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] });
      expect(await getPageByUser(db, user.id)).toEqual(before);
    });
  });

  describe("handles", () => {
    test("a taken handle is refused in any case, by the database itself", async () => {
      const { page } = await pageFor("casey");
      const wants = await draftPage("casey");
      expect(await changeHandle(db, { pageId: wants.page.id, userId: wants.user.id, handle: "casey" })).toEqual({ ok: false, reason: "taken", problems: ['handle: "casey" is taken; choose another address'] });
      const other = await person();
      // Around the package: the same handle again is refused by the unique column, and its
      // capitals by the handle rule the database holds, so no second spelling of it can exist.
      const again = await db.insert(pages).values({ userId: other.id, handle: "casey", draft: checked() }).then(() => undefined, (e: unknown) => e);
      expect(brokenUnique(again)).toBe("pages_handle_unique");
      expect(await refusal(db.insert(pages).values({ userId: other.id, handle: "CaSeY", draft: checked() }))).toContain("pages_handle_rule");
      // and a read finds the page whatever the case
      expect((await getPageByHandle(db, "CASEY"))!.id).toBe(page.id);
    });

    test("a reserved handle is refused, from the list here and from the database's own rows", async () => {
      // the word typed into a draft is no address, so it may be one
      const { user, page: unaddressed } = await draftPage("admin");
      expect(await changeHandle(db, { pageId: unaddressed.id, userId: user.id, handle: "admin" })).toEqual({ ok: false, reason: "reserved", problems: ['handle: "admin" is kept for the site itself; choose another address'] });

      // a word that is only in the table, as one from a list kept outside the repository would be,
      // and written there in capitals
      expect(isReserved("kept-word")).toBe(false);
      await db.insert(handlesReserved).values({ handle: "Kept-Word" });
      expect(await changeHandle(db, { pageId: unaddressed.id, userId: user.id, handle: "kept-word" })).toEqual({ ok: false, reason: "reserved", problems: ['handle: "kept-word" is kept for the site itself; choose another address'] });
      expect((await getPageByUser(db, user.id))!.handle).toBeNull();

      const { user: owner, page } = await pageFor("wants-kept-word");
      expect((await changeHandle(db, { pageId: page.id, userId: owner.id, handle: "kept-word" })).ok).toBe(false);
      expect((await changeHandle(db, { pageId: page.id, userId: owner.id, handle: "studio" })).ok).toBe(false);
      expect((await getPageByUser(db, owner.id))!.handle).toBe("wants-kept-word");
    });

    test("a second page for the same account is refused", async () => {
      const { user } = await pageFor("first-page");
      expect(await createPage(db, { userId: user.id, draft: draftAt("second-page") })).toEqual({ ok: false, reason: "exists", problems: ["This account already has a page."] });
      const write = db.insert(pages).values({ userId: user.id, handle: "third-page", draft: checked() });
      expect(brokenUnique(await write.then(() => undefined, (e: unknown) => e))).toBe("pages_user_id_unique");
    });

    test("a page for an account that does not exist is refused", async () => {
      expect(await createPage(db, { userId: randomUUID(), draft: draftAt("nobodys") })).toEqual({ ok: false, reason: "not-found", problems: ["There is no such account."] });
    });

    test("a handle change keeps the old handle and the time of the change", async () => {
      // a first address leaves no previous handle, and handleChangedAt says when the page took it
      const { user, page } = await pageFor("before-move");
      expect(page.previousHandle).toBeNull();
      expect(page.handleChangedAt).toBeInstanceOf(Date);

      const from = Date.now();
      const moved = await changeHandle(db, { pageId: page.id, userId: user.id, handle: "after-move" });
      expect(moved.ok).toBe(true);
      if (!moved.ok) return;
      const p: Page = moved.page;
      expect(p.handle).toBe("after-move");
      expect(p.previousHandle).toBe("before-move");
      expect(p.handleChangedAt).toBeInstanceOf(Date);
      // the database's clock and this machine's: the container shares the host's
      expect(Math.abs(p.handleChangedAt!.getTime() - from)).toBeLessThan(60_000);
      expect(p.draft.handle).toBe("after-move");
      expect(await getPageByHandle(db, "before-move")).toBeNull();
      expect((await getPageByHandle(db, "after-move"))!.id).toBe(page.id);

      // the same handle again changes nothing
      const same = await changeHandle(db, { pageId: page.id, userId: user.id, handle: "after-move" });
      expect(same.ok && same.page.previousHandle).toBe("before-move");

      // a taken one changes nothing either
      await pageFor("taken-elsewhere");
      expect(await changeHandle(db, { pageId: page.id, userId: user.id, handle: "taken-elsewhere" })).toEqual({ ok: false, reason: "taken", problems: ['handle: "taken-elsewhere" is taken; choose another address'] });
      // nor does someone else's
      const stranger = await person();
      expect((await changeHandle(db, { pageId: page.id, userId: stranger.id, handle: "stolen" })).ok).toBe(false);
      const now = (await getPageByUser(db, user.id))!;
      expect([now.handle, now.previousHandle, now.handleChangedAt]).toEqual([p.handle, p.previousHandle, p.handleChangedAt]);
    });

    test("a handle change is not held up by a stored draft that a newer rule would refuse", async () => {
      const { user, page } = await pageFor("old-rules");
      // as if it had been saved before a rule tightened: a name longer than a profile now takes
      const stored = { ...checked(), handle: "old-rules", profile: { displayName: "x".repeat(LIMITS.displayName + 20), bio: "" } } as CheckedDraft;
      await db.update(pages).set({ draft: stored }).where(eq(pages.id, page.id));
      expect(checkDraft(stored).ok).toBe(false);

      const moved = await changeHandle(db, { pageId: page.id, userId: user.id, handle: "new-address" });
      expect(moved.ok && [moved.page.handle, moved.page.previousHandle, moved.page.draft.handle]).toEqual(["new-address", "old-rules", "new-address"]);
      // the rest of the draft is as it was; saving it is still the validators' to refuse
      expect(moved.ok && moved.page.draft.profile).toEqual(stored.profile);
      expect((await saveDraft(db, { pageId: page.id, userId: user.id, draft: stored })).ok).toBe(false);
    });

    test("the database holds the handle rule itself, with the same answers as the scene package", async () => {
      // written straight into the table, around the package's own checks
      const handles = ["ok_handle-1", "ab", "x".repeat(30), "Pia", "a", "x".repeat(31), "has space", "-lead", "_lead", "dot.ted", "pia\n", "piá", ""];
      for (const handle of handles) {
        const user = await person();
        const why = await refusal(db.insert(pages).values({ userId: user.id, handle, draft: checked() }));
        expect(why === "", `${JSON.stringify(handle)}: ${why || "accepted"}`).toBe(isHandle(handle));
        if (why) expect(why).toContain("pages_handle_rule");
      }
      // and a change made around the package is refused the same way
      const { page } = await pageFor("kept-lowercase");
      expect(await refusal(db.update(pages).set({ handle: "Kept-Lowercase" }).where(eq(pages.id, page.id)))).toContain("pages_handle_rule");
    });
  });

  describe("who may take an address (docs/adr/0008-handles.md)", () => {
    type Someone = { user: User; page: Page };
    const MINUTE = 1 / (24 * 60);
    // A moment so many days before the database's now, which the rules are read against; in
    // seconds, so that a change of the clocks in between does not move it.
    const daysAgo = (days: number) => sql`now() - make_interval(secs => ${days * 86_400})`;
    /** As time passing would leave a page: changed and touched so many days ago, around the package. */
    const age = (who: Someone, days: { changed?: number; touched: number }) => db.update(pages).set({
      ...(days.changed !== undefined ? { handleChangedAt: daysAgo(days.changed) } : {}),
      updatedAt: daysAgo(days.touched),
    }).where(eq(pages.id, who.page.id));
    const move = (who: Someone, handle: string) => changeHandle(db, { pageId: who.page.id, userId: who.user.id, handle });
    const ask = (who: { user: User }, handle: string) => handleAvailability(db, { userId: who.user.id, handle });
    const now = async (who: Someone) => (await getPageByUser(db, who.user.id))!;
    const entries = (who: Someone) => db.select({ action: auditLog.action, userId: auditLog.userId, meta: auditLog.meta }).from(auditLog)
      .where(eq(auditLog.target, `page:${who.page.id}`)).orderBy(auditLog.id);
    const FREE = { ok: true, state: "free" };
    const taken = (handle: string) => ({ ok: false, reason: "taken", problems: [`handle: "${handle}" is taken; choose another address`] });

    test("a first address is not a change: it leaves no previous handle and holds nothing, and the audit log says which it was", async () => {
      const someone = await draftPage("first-wish");
      const given = await move(someone, "first-given");
      expect(given.ok && [given.page.handle, given.page.previousHandle, heldHandle(given.page, new Date())]).toEqual(["first-given", null, null]);
      expect(given.ok && given.page.handleChangedAt).toBeInstanceOf(Date);
      expect((await move(someone, "second-given")).ok).toBe(true);
      expect(await entries(someone)).toEqual([
        { action: "handle.choose", userId: someone.user.id, meta: { to: "first-given" } },
        { action: "handle.change", userId: someone.user.id, meta: { from: "first-given", to: "second-given" } },
      ]);
      // the same handle again, a reserved one and a taken one write nothing
      await move(someone, "second-given");
      await move(someone, "admin");
      await pageFor("first-elsewhere");
      expect(await move(someone, "first-elsewhere")).toEqual(taken("first-elsewhere"));
      expect(await entries(someone)).toHaveLength(2);
    });

    test("a left address is held for its page: nobody else can take it, and its owner can go back to it, which holds the other", async () => {
      const pia = await pageFor("held-a");
      const moved = await move(pia, "held-b");
      if (!moved.ok) throw new Error(moved.problems.join("; "));
      const other = await draftPage();
      expect(await move(other, "held-a")).toEqual(taken("held-a"));
      // someone else's held handle is answered exactly as a taken one, so nothing says the page moved
      expect(await ask(other, "held-a")).toEqual(taken("held-a"));
      expect(await ask(other, "held-b")).toEqual(taken("held-b"));
      // its owner is told it is theirs until HANDLE_HOLD_DAYS after the change
      const until = new Date(moved.page.handleChangedAt!.getTime() + HANDLE_HOLD_DAYS * 86_400_000);
      expect(await ask(pia, "held-a")).toEqual({ ok: true, state: "held", until });
      expect(await ask(pia, "held-b")).toEqual({ ok: true, state: "yours" });
      expect(heldHandle(moved.page, new Date())).toEqual({ handle: "held-a", until });

      const back = await move(pia, "held-a");
      expect(back.ok && [back.page.handle, back.page.previousHandle]).toEqual(["held-a", "held-b"]);
      expect(await move(other, "held-b")).toEqual(taken("held-b"));
    });

    test("only the latest previous handle is held: a newer change frees the one before at once", async () => {
      const pia = await pageFor("latest-a");
      await move(pia, "latest-b");
      await move(pia, "latest-c");
      const other = await draftPage();
      expect(await ask(other, "latest-a")).toEqual(FREE);
      expect((await move(other, "latest-a")).ok).toBe(true);
      expect(await ask(other, "latest-b")).toEqual(taken("latest-b"));
    });

    test("after the hold the left address is anyone's, whatever previous_handle still says", async () => {
      const pia = await pageFor("expiry-a");
      await move(pia, "expiry-b");
      const other = await draftPage();
      await age(pia, { changed: HANDLE_HOLD_DAYS - MINUTE, touched: 0 });
      expect(await ask(other, "expiry-a")).toEqual(taken("expiry-a"));
      expect(await move(other, "expiry-a")).toEqual(taken("expiry-a"));

      await age(pia, { changed: HANDLE_HOLD_DAYS, touched: 0 });
      // its owner is no longer told it is held for them
      expect(await ask(pia, "expiry-a")).toEqual(FREE);
      expect(await ask(other, "expiry-a")).toEqual(FREE);
      expect((await move(other, "expiry-a")).ok).toBe(true);
      expect((await now(pia)).previousHandle).toBe("expiry-a");
      expect(await ask(pia, "expiry-a")).toEqual(taken("expiry-a"));
      expect(await move(pia, "expiry-a")).toEqual(taken("expiry-a"));
    });

    test("an address on a page never published and left alone is released to the first who claims it", async () => {
      const idle = await pageFor("idle-page");
      const claimant = await draftPage();
      await age(idle, { changed: HANDLE_RELEASE_DAYS, touched: HANDLE_RELEASE_DAYS - MINUTE });
      expect(await ask(claimant, "idle-page")).toEqual(taken("idle-page"));
      expect(await move(claimant, "idle-page")).toEqual(taken("idle-page"));

      await age(idle, { changed: HANDLE_RELEASE_DAYS, touched: HANDLE_RELEASE_DAYS });
      expect(await ask(claimant, "idle-page")).toEqual(FREE);
      // its owner is still told it is theirs: only a claim takes it
      expect(await ask(idle, "idle-page")).toEqual({ ok: true, state: "yours" });
      const before = await now(idle);
      const took = await move(claimant, "idle-page");
      expect(took.ok && [took.page.handle, took.page.previousHandle]).toEqual(["idle-page", null]);
      expect((await getPageByHandle(db, "idle-page"))!.id).toBe(claimant.page.id);
      // the page goes back to no address, and nothing of it points at the handle but its draft's text
      const left = await now(idle);
      expect([left.handle, left.previousHandle, left.handleChangedAt, left.draft.handle, left.draftRevision]).toEqual([null, null, null, "idle-page", before.draftRevision]);
      expect(await entries(idle)).toEqual([
        { action: "handle.choose", userId: idle.user.id, meta: { to: "idle-page" } },
        { action: "handle.release", userId: claimant.user.id, meta: { handle: "idle-page" } },
      ]);
      expect(await entries(claimant)).toEqual([{ action: "handle.choose", userId: claimant.user.id, meta: { to: "idle-page" } }]);

      // and it goes on as any page with no address: it saves, and its next address is a first one
      expect(await ask(idle, "idle-page")).toEqual(taken("idle-page"));
      const saved = await saveDraft(db, { pageId: idle.page.id, userId: idle.user.id, draft: draftAt("idle-page") });
      expect(saved.ok && [saved.page.handle, saved.page.draft.handle]).toEqual([null, "idle-page"]);
      const again = await move(idle, "idle-page-again");
      expect(again.ok && again.page.previousHandle).toBeNull();
    });

    test("a page that was ever published keeps its address however long it is left alone", async () => {
      for (const status of ["published", "unpublished"] as const) {
        const kept = await pageFor(`kept-${status}`);
        const published = await publishPage(db, { pageId: kept.page.id, userId: kept.user.id, revision: kept.page.draftRevision, made: made(), badge: false });
        if (status === "unpublished") await unpublishPage(db, { pageId: kept.page.id, userId: kept.user.id });
        expect([published.ok, (await now(kept)).status]).toEqual([true, status]);
        await age(kept, { changed: 3650, touched: 3650 });
        const claimant = await draftPage();
        expect(await ask(claimant, `kept-${status}`)).toEqual(taken(`kept-${status}`));
        expect(await move(claimant, `kept-${status}`)).toEqual(taken(`kept-${status}`));
        expect((await now(kept)).handle).toBe(`kept-${status}`);
      }
    });

    test("an address nobody wrote to is kept while its owner signs in: released only once neither the page nor its owner was seen for HANDLE_RELEASE_DAYS, to the minute, by the check and the write alike", async () => {
      const idle = await pageFor("seen-owner");
      const claimant = await draftPage();
      const seen = (days: number | null) => db.update(users).set({ lastSeenAt: days === null ? null : daysAgo(days) }).where(eq(users.id, idle.user.id));
      // the page left alone for ten years, its owner seen a minute short of the days ago
      await age(idle, { changed: 3650, touched: 3650 });
      await seen(HANDLE_RELEASE_DAYS - MINUTE);
      expect(await ask(claimant, "seen-owner")).toEqual(taken("seen-owner"));
      expect(await move(claimant, "seen-owner")).toEqual(taken("seen-owner"));
      // the studio opening for its owner is what writes the time: a profile seen long ago is noted now, and keeps it
      await seen(10 * HANDLE_RELEASE_DAYS);
      expect(await ask(claimant, "seen-owner")).toEqual(FREE);
      expect(await noteSeen(db, (await getUser(db, idle.user.id))!)).toBe(true);
      expect(await ask(claimant, "seen-owner")).toEqual(taken("seen-owner"));
      // an owner never seen since the time was kept: by the page alone, as before
      await seen(null);
      expect(await ask(claimant, "seen-owner")).toEqual(FREE);
      // seen the days ago: released, to the claim that asks
      await seen(HANDLE_RELEASE_DAYS);
      expect(await ask(claimant, "seen-owner")).toEqual(FREE);
      const took = await move(claimant, "seen-owner");
      expect(took.ok && took.page.handle).toBe("seen-owner");
      expect((await now(idle)).handle).toBeNull();
      // and a page written to within the days keeps its address, however long ago its owner was seen
      const written = await pageFor("seen-written");
      await age(written, { changed: 3650, touched: HANDLE_RELEASE_DAYS - MINUTE });
      await db.update(users).set({ lastSeenAt: daysAgo(3650) }).where(eq(users.id, written.user.id));
      expect(await ask(claimant, "seen-written")).toEqual(taken("seen-written"));
      expect(await move(claimant, "seen-written")).toEqual(taken("seen-written"));
    });

    test("the check and the claim read the owners' last-seen times in the statement that finds the pages, and the claim locks the pages alone", async () => {
      // the same pool, with every statement noted
      const said: string[] = [];
      const logged = drizzle({ client: db.$client, logger: { logQuery: (query) => { said.push(query); } } }) as Database;
      const someone = await draftPage();
      await pageFor("one-statement");
      await handleAvailability(logged, { userId: someone.user.id, handle: "one-statement" });
      await changeHandle(logged, { pageId: someone.page.id, userId: someone.user.id, handle: "one-statement-2" });
      const reads = said.filter((q) => /^select\b/i.test(q) && /from "pages"/.test(q));
      expect(reads).toHaveLength(2);
      for (const q of reads) expect(q).toMatch(/inner join "users" on "users"\."id" = "pages"\."user_id"/);
      expect(reads.map((q) => /for update of "pages"$/.test(q))).toEqual([false, true]);
      // and nothing reads the owners on its own
      expect(said.filter((q) => /^select\b/i.test(q) && /from "users"/.test(q))).toEqual([]);
    });

    /** When the account took its turns of a kind that are kept, the first first. */
    const turnsOf = async (who: { user: User }, kind: "address-change" | "address-check" | "publish") =>
      (await db.select({ at: turns.at }).from(turns).where(and(eq(turns.userId, who.user.id), eq(turns.kind, kind))).orderBy(turns.at)).map((r) => r.at);
    /** The account's oldest turn of a kind, moved to so many days ago, as time passing would leave it. */
    const oldest = (who: { user: User }, kind: string, days: number) => db.execute(sql`update turns set taken_at = ${daysAgo(days)}
      where id = (select id from turns where user_id = ${who.user.id} and kind = ${kind} order by taken_at limit 1)`);
    const DAYS = ADDRESS_LIMIT.days, limited = (at: Date) => ({ ok: false, reason: "limited", problems: [expect.any(String)], again: new Date(at.getTime() + DAYS * 86_400_000) });

    test(`changes of address: ${ADDRESS_LIMIT.changes} in any ${ADDRESS_LIMIT.days} days for an account, going back to the address it holds among them; a first address, the page's own again, a refused claim and one undone are not counted; past the limit nothing changes, and the answer is the moment the oldest leaves the days`, async () => {
      const pia = await pageFor("limit-a");
      await pageFor("limit-taken");
      await move(pia, "limit-a");
      await move(pia, "limit-taken");
      await expect(changeHandle(db, { pageId: pia.page.id, userId: pia.user.id, handle: "limit-b" }, async () => { throw new Error("KV answered 500"); })).rejects.toThrow("KV answered 500");
      expect(await turnsOf(pia, "address-change")).toEqual([]);
      for (const handle of ["limit-b", "limit-a", "limit-b", "limit-c"]) expect((await move(pia, handle)).ok, handle).toBe(true);
      expect(await turnsOf(pia, "address-change")).toHaveLength(4);
      // two at once for the last one: one gets it, and the other is told when
      const both = await Promise.all([move(pia, "limit-d"), move(pia, "limit-e")]);
      const counted = await turnsOf(pia, "address-change");
      expect(counted).toHaveLength(ADDRESS_LIMIT.changes);
      expect(both.filter((r) => r.ok)).toHaveLength(1);
      expect(both.find((r) => !r.ok)).toEqual(limited(counted[0]!));

      // past the limit: nothing written, and nothing said of who has an address; the page's own is still its own
      const [was, audited] = [await now(pia), await entries(pia)];
      for (const handle of ["limit-f", "limit-taken", was.previousHandle!]) expect(await move(pia, handle), handle).toEqual(limited(counted[0]!));
      expect((await move(pia, was.handle!)).ok).toBe(true);
      expect([await now(pia), await entries(pia), await turnsOf(pia, "address-change")]).toEqual([was, audited, counted]);
      // the address it left is still held for it, and nobody else's
      expect(await ask(pia, was.previousHandle!)).toMatchObject({ ok: true, state: "held" });
      const kim = await draftPage();
      expect(await move(kim, was.previousHandle!)).toEqual(taken(was.previousHandle!));
      // another account has its own, and an account's other limits are not this one
      expect((await move(kim, "limit-kim")).ok && (await move(kim, "limit-kim-2")).ok).toBe(true);
      expect([await takePublishTurn(db, pia.user.id), await takeCheckTurn(db, pia.user.id)]).toEqual([true, true]);

      // a minute short of the days the oldest counts still; the days over it does not, and goes as the change is noted
      await oldest(pia, "address-change", DAYS - MINUTE);
      expect(await move(pia, "limit-f")).toEqual(limited((await turnsOf(pia, "address-change"))[0]!));
      await oldest(pia, "address-change", DAYS);
      expect((await move(pia, "limit-f")).ok).toBe(true);
      const after = await turnsOf(pia, "address-change");
      expect(after.slice(0, -1)).toEqual(counted.slice(1));
      // and the next is told of the one that is the oldest now
      expect(await move(pia, "limit-g")).toEqual(limited(counted[1]!));
    });

    test(`checks of an address: ${ADDRESS_LIMIT.checks} in any ${ADDRESS_LIMIT.minutes} minutes for an account, counted one at a time; at the limit a claim still goes through; the turns that count no more go with the next, or by the nightly job, and no other`, async () => {
      const pia = await pageFor("checks-a"), kim = await draftPage();
      const given = await Promise.all(Array.from({ length: ADDRESS_LIMIT.checks + 5 }, () => takeCheckTurn(db, pia.user.id)));
      expect(given.filter(Boolean)).toHaveLength(ADDRESS_LIMIT.checks);
      expect([await takeCheckTurn(db, pia.user.id), await takeCheckTurn(db, kim.user.id)]).toEqual([false, true]);
      expect((await move(pia, "checks-b")).ok).toBe(true);
      expect(await takeCheckTurn(db, pia.user.id)).toBe(false);
      // one turn again as the oldest leaves the minutes, and not a second before
      const window = ADDRESS_LIMIT.minutes * MINUTE, second = MINUTE / 60;
      await oldest(pia, "address-check", window - 5 * second);
      expect(await takeCheckTurn(db, pia.user.id)).toBe(false);
      await oldest(pia, "address-check", window);
      expect([await takeCheckTurn(db, pia.user.id), await takeCheckTurn(db, pia.user.id)]).toEqual([true, false]);
      expect(await turnsOf(pia, "address-check")).toHaveLength(ADDRESS_LIMIT.checks);
      // the nightly job: of each kind what is past its own window, whoever's
      await oldest(kim, "address-check", window);
      await oldest(pia, "address-change", DAYS - MINUTE);
      await forgetTurns(db);
      expect([await turnsOf(kim, "address-check"), (await turnsOf(pia, "address-change")).length, (await turnsOf(pia, "address-check")).length]).toEqual([[], 1, ADDRESS_LIMIT.checks]);
      await oldest(pia, "address-change", DAYS);
      await forgetTurns(db);
      expect(await turnsOf(pia, "address-change")).toEqual([]);
    });

    test("the live check has an answer for each case, and writes nothing", async () => {
      const pia = await pageFor("ask-mine");
      const someone = await draftPage();
      const audited = await db.$count(auditLog);
      expect(await ask(pia, "ask-mine")).toEqual({ ok: true, state: "yours" });
      expect(await ask(someone, "ask-mine")).toEqual(taken("ask-mine"));
      expect(await ask(someone, "ask-free")).toEqual(FREE);
      expect(await ask(someone, "Ask-Free")).toEqual({ ok: false, reason: "invalid", problems: [`handle: ${HANDLE_RULE}`] });
      expect(await ask(someone, "studio")).toEqual({ ok: false, reason: "reserved", problems: ['handle: "studio" is kept for the site itself; choose another address'] });
      await db.insert(handlesReserved).values({ handle: "ask-kept" });
      expect(await ask(someone, "ask-kept")).toEqual({ ok: false, reason: "reserved", problems: ['handle: "ask-kept" is kept for the site itself; choose another address'] });
      // someone with no page yet is answered as anyone else
      const newcomer = await person();
      expect(await ask({ user: newcomer }, "ask-mine")).toEqual(taken("ask-mine"));
      expect(await ask({ user: newcomer }, "ask-free")).toEqual(FREE);
      expect(await now(pia)).toEqual(pia.page);
      expect(await db.$count(auditLog)).toBe(audited);
    });

    test("a word reserved after a page has it: the check and the write agree, the address stays its own and a held handle is refused", async () => {
      const pia = await pageFor("later-kept");
      const left = await pageFor("later-held");
      await move(left, "later-held-now");
      await db.insert(handlesReserved).values([{ handle: "later-kept" }, { handle: "later-held" }]);
      const reserved = (handle: string) => ({ ok: false, reason: "reserved", problems: [`handle: "${handle}" is kept for the site itself; choose another address`] });
      // the page's own address: "yours" to the check, and nothing to change for the write
      expect(await ask(pia, "later-kept")).toEqual({ ok: true, state: "yours" });
      const same = await move(pia, "later-kept");
      expect(same.ok && same.page.handle).toBe("later-kept");
      // to anyone else, reserved, as it would be to a write
      const other = await draftPage();
      expect(await ask(other, "later-kept")).toEqual(reserved("later-kept"));
      expect(await move(other, "later-kept")).toEqual(reserved("later-kept"));
      // a handle the page holds: going back would take a reserved word anew, so both refuse it
      expect(await ask(left, "later-held")).toEqual(reserved("later-held"));
      expect(await move(left, "later-held")).toEqual(reserved("later-held"));
    });

    test("the answer is advice: the write asks again", async () => {
      const first = await draftPage(), second = await draftPage();
      expect(await ask(first, "advice")).toEqual(FREE);
      expect((await move(second, "advice")).ok).toBe(true);
      expect(await move(first, "advice")).toEqual(taken("advice"));
    });

    test("each entry in the audit log is written in the transaction of the change it records", async () => {
      // Postgres records in each row the transaction that wrote it (xmin)
      const sameTransaction = async (who: Someone, action: string) => (await rows<{ same: boolean }>(sql`select
        (select xmin::text from pages where id = ${who.page.id}) = (select xmin::text from audit_log where target = ${`page:${who.page.id}`} and action = ${action} order by id desc limit 1) as same`))[0]!.same;
      const idle = await pageFor("written-idle");
      await age(idle, { touched: HANDLE_RELEASE_DAYS });
      const claimant = await draftPage();
      expect((await move(claimant, "written-idle")).ok).toBe(true);
      expect(await sameTransaction(claimant, "handle.choose")).toBe(true);
      expect(await sameTransaction(idle, "handle.release")).toBe(true);
      expect((await move(claimant, "written-again")).ok).toBe(true);
      expect(await sameTransaction(claimant, "handle.change")).toBe(true);
    });

    // Two claims on two connections. A third holds the rows they need, as a write in progress
    // does, so that both are waiting before either goes on.
    test("two claims of one handle at once: one has it, and the other is told it is taken, whether it was free or an unused page's", async () => {
      for (const handle of ["race-free", "race-unused"]) {
        const a = await draftPage(), b = await draftPage();
        const held = [a.page.id, b.page.id];
        let idle: Someone | undefined;
        if (handle === "race-unused") {
          idle = await pageFor(handle);
          await age(idle, { changed: HANDLE_RELEASE_DAYS, touched: HANDLE_RELEASE_DAYS });
          held.push(idle.page.id);
        }
        const holder = await holding(held);
        const claims = [move(a, handle), move(b, handle)];
        await waiting(2);
        await holder.release();
        const results = await Promise.all(claims);
        expect(results.filter((r) => r.ok), handle).toHaveLength(1);
        expect(results.filter((r) => !r.ok), handle).toEqual([taken(handle)]);
        expect((await getPageByHandle(db, handle))!.id).toBe(results[0]!.ok ? a.page.id : b.page.id);
        if (idle) expect((await entries(idle)).filter((e) => e.action === "handle.release")).toHaveLength(1);
      }
    });

    test("a claim that has read a handle as free is not overtaken by a page that takes it and leaves it meanwhile", async () => {
      const first = await draftPage(), second = await draftPage();
      // the first claim reads the handle as free, then waits for its own page's row
      const holder = await holding([first.page.id]);
      const claim = move(first, "race-overtaken");
      await waiting(1);
      // the second, given the chance, takes the handle and at once moves on, holding it; it is
      // waited for until it waits too, or until it has done all that
      const overtake = move(second, "race-overtaken").then(async (r) => [r, r.ok ? await move(second, "race-overtaker") : undefined] as const);
      await Promise.race([waiting(2), overtake]);
      await holder.release();
      expect((await claim).ok).toBe(true);
      expect((await overtake)[0]).toEqual(taken("race-overtaken"));
      expect((await now(second)).handle).toBeNull();
    });

    test("a claim's lock on its handle is its own: an advisory lock named by the handle's hash alone does not hold it up", async () => {
      // as anything else in the database could take one, Supabase Auth included
      let open = () => {}, held = () => {};
      const gate = new Promise<void>((r) => { open = r; }), locked = new Promise<void>((r) => { held = r; });
      const other = db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"lock-space"}))`);
        held();
        await gate;
      });
      await locked;
      const claim = move(await draftPage(), "lock-space");
      const first = await Promise.race([claim.then(() => "claimed"), waiting(1).then(() => "waited")]);
      open();
      await other;
      expect(first).toBe("claimed");
      expect((await claim).ok).toBe(true);
    });

    test("a claim made while the page at the handle leaves it waits for it, and finds the handle held", async () => {
      // an unused page, which a claim that did not wait would take the address from mid-change
      const leaving = await pageFor("race-leaving");
      await age(leaving, { changed: HANDLE_RELEASE_DAYS, touched: HANDLE_RELEASE_DAYS });
      const claimant = await draftPage();
      const holder = await holding([leaving.page.id]);
      const leave = move(leaving, "race-left");
      await waiting(1);
      const claim = move(claimant, "race-leaving");
      await waiting(2);
      await holder.release();
      expect((await leave).ok).toBe(true);
      expect(await claim).toEqual(taken("race-leaving"));
      const after = await now(leaving);
      expect([after.handle, after.previousHandle]).toEqual(["race-left", "race-leaving"]);
      expect((await now(claimant)).handle).toBeNull();
    });

    test("two claims that each need the other's page wait in turn, and do not deadlock, even when they meet the rows in opposite orders", async () => {
      // each page is unused, so each claim would release the other's address
      const p = await pageFor("swap-p"), q = await pageFor("swap-q");
      for (const page of [p, q]) await age(page, { changed: HANDLE_RELEASE_DAYS, touched: HANDLE_RELEASE_DAYS });
      // A scan meets rows in the order their current versions lie in the table (ctid), and an
      // update moves a row's version. The first claim reads the table with one before two; one is
      // then moved behind two, and the second claim reads two first. Only the order of the ids
      // in the locking statement keeps the two from taking the rows the opposite way round.
      const before = async (tx: Pick<Database, "execute">, a: Someone, b: Someone) => ([...await tx.execute(sql`select
        (select ctid from pages where id = ${a.page.id}) < (select ctid from pages where id = ${b.page.id}) as before`)][0] as { before: boolean }).before;
      const [one, two] = await before(db, p, q) ? [p, q] : [q, p];
      // The mover holds one's row and moves it behind two's before it lets go, by updates that
      // change nothing (updated_at as it was): its versions fill one's part of the table, and one
      // goes elsewhere. The keeper, queued behind it, takes the row next; the first claim, queued
      // behind both, has read one first.
      const mover = await holding([one.page.id], async (tx) => {
        for (let i = 0; i < 1000 && await before(tx, one, two); i++) await tx.execute(sql`update pages set updated_at = updated_at where id = ${one.page.id}`);
        if (await before(tx, one, two)) throw new Error("one's row did not move behind two's");
      });
      const keeper = holding([one.page.id]);
      await waiting(1);
      const byOneClaim = move(one, two.page.handle!);
      await waiting(2);
      await mover.release();
      const kept = await keeper;
      // the second claim reads two first: it takes two's row and waits for one's
      const byTwoClaim = move(two, one.page.handle!);
      await waiting(2);
      await kept.release();
      // a deadlock would end one of them with an error, here
      const [byOne, byTwo] = await Promise.all([byOneClaim, byTwoClaim]);
      // the first to go takes the other's address and holds its own; the second finds that held
      const [winner, loser, lost] = byOne!.ok ? [one, two, byTwo] : [two, one, byOne];
      expect(lost).toEqual(taken(winner.page.handle!));
      expect(await now(winner)).toMatchObject({ handle: loser.page.handle, previousHandle: winner.page.handle });
      expect(await now(loser)).toMatchObject({ handle: null, previousHandle: null });
    });
  });

  describe("activation steps (docs/adr/0010-try-before-sign-up.md)", () => {
    const visitor = () => randomUUID();
    const stepsOf = (id: string) => db.select({ step: activationSteps.step, userId: activationSteps.userId }).from(activationSteps).where(eq(activationSteps.visitor, id)).orderBy(activationSteps.step);
    /** Puts a step back in time, as if it had been taken `days` ago. */
    const ago = (id: string, step: "opened" | "changed" | "signed-in" | "published", days: number) =>
      db.execute(sql`update ${activationSteps} set created_at = now() - make_interval(days => ${days}::int) where visitor = ${id} and step = ${step}`);

    test("with nothing recorded the funnel is all noughts, and its median none", async () => {
      expect(await activationFunnel(db, { days: 30 })).toEqual({ visits: { opened: 0, changed: 0, signedIn: 0, published: 0 }, signUps: 0, published: 0, medianToPublish: null });
    });

    test("one row per browser and step: asking twice records once, and the first sign-in from a browser is the one kept", async () => {
      const [one, two] = [await person(), await person()];
      const id = visitor();
      expect(await noteStep(db, { visitor: id, step: "opened" })).toEqual({ ok: true, noted: true });
      expect(await noteStep(db, { visitor: id, step: "opened" })).toEqual({ ok: true, noted: false });
      expect(await noteStep(db, { visitor: id, step: "signed-in", userId: one.id })).toEqual({ ok: true, noted: true });
      expect(await noteStep(db, { visitor: id, step: "signed-in", userId: two.id })).toEqual({ ok: true, noted: false });
      expect(await stepsOf(id)).toEqual([{ step: "opened", userId: null }, { step: "signed-in", userId: one.id }]);
      // an account that does not exist is refused
      expect(await noteStep(db, { visitor: visitor(), step: "signed-in", userId: randomUUID() })).toEqual({ ok: false, reason: "not-found", problems: ["There is no such account."] });
    });

    test("an arrival by a published page's badge is anyone's, recorded once for the browser, naming no account, and is no step of the funnel", async () => {
      const funnel = await activationFunnel(db, { days: 30 });
      const id = visitor();
      expect(await noteStep(db, { visitor: id, step: "arrived" })).toEqual({ ok: true, noted: true });
      expect(await noteStep(db, { visitor: id, step: "arrived" })).toEqual({ ok: true, noted: false });
      expect(await stepsOf(id)).toEqual([{ step: "arrived", userId: null }]);
      expect(await activationFunnel(db, { days: 30 })).toEqual(funnel);
    });

    test("the publish step's recording: a published step for each browser the account signed in from, once, and none for anyone else's", async () => {
      const [pia, other] = [await person(), await person()];
      const [laptop, phone, elsewhere] = [visitor(), visitor(), visitor()];
      for (const id of [laptop, phone]) await noteStep(db, { visitor: id, step: "signed-in", userId: pia.id });
      await noteStep(db, { visitor: elsewhere, step: "signed-in", userId: other.id });
      expect(await notePublished(db, pia.id)).toBe(2);
      expect(await notePublished(db, pia.id)).toBe(0);
      expect((await stepsOf(phone)).map((s) => s.step)).toEqual(["signed-in", "published"]);
      expect((await stepsOf(elsewhere)).map((s) => s.step)).toEqual(["signed-in"]);
    });

    test("the record of a step outlives the account it names", async () => {
      const gone = await person();
      const id = visitor();
      await noteStep(db, { visitor: id, step: "signed-in", userId: gone.id });
      await db.delete(users).where(eq(users.id, gone.id));
      expect(await stepsOf(id)).toEqual([{ step: "signed-in", userId: null }]);
    });

    test("the funnel: the visits of a range and how far each went, each step with every one before it; the sign-ups of the range, the share that published, and the median time from first visit to first publish", async () => {
      await db.delete(activationSteps);
      const [u1, u2, u3] = [await person(), await person(), await person()];
      const [a, b, c, d, e, f] = [visitor(), visitor(), visitor(), visitor(), visitor(), visitor()];
      // a: visited, changed, signed up and published; e: u1's second browser, signed in there with
      // no change; f: u3, who signed up 40 days ago on d, signing in again on another browser lately
      for (const [id, steps, user] of [[a, ["opened", "changed", "signed-in"], u1], [b, ["opened", "changed"], null], [c, ["opened", "signed-in"], u2], [d, ["opened", "changed", "signed-in"], u3], [e, ["opened", "signed-in"], u1], [f, ["signed-in"], u3]] as const) {
        for (const step of steps) await noteStep(db, { visitor: id, step, userId: step === "signed-in" ? user!.id : null });
      }
      expect(await notePublished(db, u1.id)).toBe(2);
      for (const [id, step, days] of [[a, "opened", 5], [a, "changed", 5], [a, "signed-in", 4], [a, "published", 3], [e, "published", 3], [b, "opened", 2], [b, "changed", 2], [c, "opened", 1], [c, "signed-in", 1], [e, "opened", 2], [e, "signed-in", 2],
        [d, "opened", 40], [d, "changed", 40], [d, "signed-in", 40], [f, "signed-in", 2]] as const) await ago(id, step, days);
      // each step was put back by a statement of its own, a moment apart
      const twoDays = expect.closeTo(2 * 86_400, 0);
      expect(await activationFunnel(db, { days: 7 })).toEqual({ visits: { opened: 4, changed: 2, signedIn: 1, published: 1 }, signUps: 2, published: 1, medianToPublish: twoDays });
      expect(await activationFunnel(db, { days: 90 })).toEqual({ visits: { opened: 5, changed: 3, signedIn: 2, published: 1 }, signUps: 3, published: 1, medianToPublish: twoDays });
      // nobody visited, or signed up, in the last day but c and u2: no publish, so no median
      expect(await activationFunnel(db, { days: 1 })).toEqual({ visits: { opened: 0, changed: 0, signedIn: 0, published: 0 }, signUps: 0, published: 0, medianToPublish: null });
    });
  });

  describe("revisions (docs/adr/0011-page-revisions.md)", () => {
    type Someone = { user: User; page: Page };
    const publish = (who: Someone, revision = who.page.draftRevision, tell?: TellEdge) => publishPage(db, { pageId: who.page.id, userId: who.user.id, revision, made: made(), badge: false }, tell);
    const unpublish = (who: Someone) => unpublishPage(db, { pageId: who.page.id, userId: who.user.id });
    const before = (who: Someone, from: string) => publishVersionBefore(db, { pageId: who.page.id, userId: who.user.id, from, made: null });
    /** Saves the draft with this newsletter title, as the studio would, and keeps the page as it is now. */
    async function save(who: Someone, title: string) {
      const draft = clone(who.page.draft);
      draft.links.newsletter!.title = title;
      const saved = await saveDraft(db, { pageId: who.page.id, userId: who.user.id, draft });
      if (!saved.ok) throw new Error(saved.problems.join("; "));
      who.page = saved.page;
    }
    const revisionsOf = (who: Someone) => db.select().from(pageRevisions).where(eq(pageRevisions.pageId, who.page.id)).orderBy(pageRevisions.number);
    const entries = (who: Someone) => db.select({ action: auditLog.action, userId: auditLog.userId, meta: auditLog.meta }).from(auditLog)
      .where(eq(auditLog.target, `page:${who.page.id}`)).orderBy(auditLog.id);
    /** Everything an operation could write: the page's row, its revisions and its audit entries. */
    const everything = async (who: Someone) => ({ page: await getPageByUser(db, who.user.id), revisions: await revisionsOf(who), entries: await entries(who) });
    const published = (r: Awaited<ReturnType<typeof publish>>) => {
      if (!r.ok) throw new Error(r.problems.join("; "));
      return r;
    };

    test("publishing writes the draft, as the account has it, into a revision of its own, points the page at it, and writes one audit entry; the draft is not touched", async () => {
      const pia = await pageFor("rev-first");
      const draft = pia.page;
      const r = published(await publish(pia));
      const live = r.publication.live!;
      expect([r.changed, r.publication.status, r.publication.before, live.number, live.sceneId, live.sceneVersion, live.publishedBy]).toEqual([true, "published", null, 1, "desk", PIA_PAGE.scene.version, pia.user.id]);
      expect(live.document).toEqual(draft.draft);
      expect(live.publishedAt).toBeInstanceOf(Date);
      const page = await getPageByUser(db, pia.user.id);
      expect([page!.status, page!.publishedRevisionId, page!.draftRevision, page!.draft]).toEqual(["published", live.id, draft.draftRevision, draft.draft]);
      // read again from the page's row as a caller has it
      expect(await publicationOf(db, page!)).toEqual(r.publication);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.publish", userId: pia.user.id, meta: { revision: live.id, number: 1 } });
      // another person's page is no one's to read
      expect(await publicationOf(db, { ...page!, userId: (await person()).id })).toEqual({ status: "published", live: null, before: null, takenDown: null, domain: null });
    });

    test("publishing what is live already changes nothing and writes nothing, also after a draft typed back to it; a draft that differs is a new revision, numbered on", async () => {
      const pia = await pageFor("rev-again");
      const first = published(await publish(pia)).publication.live!;
      const once = await everything(pia);
      expect(published(await publish(pia))).toMatchObject({ changed: false, publication: { live: first } });
      expect(await everything(pia)).toEqual(once);

      await save(pia, "Letters, second");
      const second = published(await publish(pia));
      expect([second.changed, second.publication.live!.number, second.publication.before]).toEqual([true, 2, { id: first.id, number: 1, publishedAt: first.publishedAt }]);
      // typed away and back: the draft has moved on two revisions, and is what is live again
      await save(pia, "Letters, third");
      await save(pia, "Letters, second");
      const twice = await everything(pia);
      expect(published(await publish(pia))).toMatchObject({ changed: false, publication: { live: { id: second.publication.live!.id } } });
      expect(await everything(pia)).toEqual(twice);
      expect((await entries(pia)).filter((e) => e.action === "page.publish")).toHaveLength(2);
    });

    test("a draft saved on an earlier version of its ready-made scene is taken by the scene's id; each revision records the version its draft was last saved on, and the version before goes back to one as it was recorded (docs/adr/0025-scene-versions.md)", async () => {
      const pia = await pageFor("rev-version");
      const saveOn = async (version: string, title: string) => {
        const draft = { ...clone(pia.page.draft), scene: { id: "desk", version } };
        draft.links.newsletter!.title = title;
        const saved = await saveDraft(db, { pageId: pia.page.id, userId: pia.user.id, draft });
        if (!saved.ok) throw new Error(saved.problems.join("; "));
        pia.page = saved.page;
      };
      // saved by a studio on the desk's 1.0.0, before the change, and published after it
      await saveOn("1.0.0", "Before the change");
      expect(pia.page.draft.scene).toEqual({ id: "desk", version: "1.0.0" });
      const first = published(await publish(pia)).publication.live!;
      expect([first.sceneId, first.sceneVersion, first.document.scene]).toEqual(["desk", "1.0.0", { id: "desk", version: "1.0.0" }]);
      // saved again by a studio that opened it on the version this build ships
      await saveOn(PIA_PAGE.scene.version, "After the change");
      const second = published(await publish(pia)).publication.live!;
      expect([second.number, second.sceneVersion]).toEqual([2, PIA_PAGE.scene.version]);
      // the version before is the revision as it was recorded, its file as it was rendered
      const back = published(await before(pia, second.id)).publication.live!;
      expect([back.id, back.sceneVersion]).toEqual([first.id, "1.0.0"]);
      expect(PIA_PAGE.scene.version).not.toBe("1.0.0");
    });

    test("the revision carries the badge it is given, whatever the draft says, and the draft keeps its own; a draft that differs from what is live by the badge alone changes nothing; a badge the publish would change is a change; a badge that is not true or false is refused", async () => {
      const pia = await pageFor("rev-badge");
      expect(pia.page.draft.badge).toBe(false);
      const badged = (who: Someone, made: Made | null, badge: boolean) => publishPage(db, { pageId: who.page.id, userId: who.user.id, revision: who.page.draftRevision, made, badge });
      const first = published(await badged(pia, made(), true));
      expect(first.publication.live!.document).toEqual({ ...pia.page.draft, badge: true });
      expect((await getPageByUser(db, pia.user.id))!.draft).toEqual(pia.page.draft);
      // published again: the draft, with the badge the publish gives it, is what is live
      const once = await everything(pia);
      expect(published(await badged(pia, null, true))).toMatchObject({ changed: false, publication: { live: { id: first.publication.live!.id } } });
      expect(await everything(pia)).toEqual(once);
      // a draft the studio sent with the badge on is the same draft as far as a publish goes
      const on = await saveDraft(db, { pageId: pia.page.id, userId: pia.user.id, draft: { ...clone(pia.page.draft), badge: true } });
      if (!on.ok) throw new Error(on.problems.join("; "));
      pia.page = on.page;
      expect(published(await badged(pia, null, true)).changed).toBe(false);
      // the badge given changes what is published (a plan that allows it off, milestone M4): a new revision
      const off = published(await badged(pia, made(), false));
      expect([off.changed, off.publication.live!.number, off.publication.live!.document.badge]).toEqual([true, 2, false]);
      const was = await everything(pia);
      for (const badge of ["true", 1, null, undefined] as unknown as boolean[]) {
        expect(await badged(pia, made(), badge), String(badge)).toEqual({ ok: false, reason: "invalid", problems: ["badge: whether the page carries the badge, true or false"] });
      }
      expect(await everything(pia)).toEqual(was);
    });

    test("the revision has the page's own address, whatever handle a stored draft carries (changed by hand: no write here leaves one so); published again, nothing changes", async () => {
      const pia = await pageFor("rev-own-address");
      await db.execute(sql`update pages set draft = jsonb_set(draft, '{handle}', '"someone-else"') where id = ${pia.page.id}`);
      const first = published(await publish(pia));
      expect([first.publication.live!.document.handle, (await getPageByUser(db, pia.user.id))!.draft.handle]).toEqual(["rev-own-address", "someone-else"]);
      const once = await everything(pia);
      expect(published(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: null, badge: false }))).toMatchObject({ changed: false, publication: { live: { id: first.publication.live!.id } } });
      expect(await everything(pia)).toEqual(once);
    });

    test("publishing is refused, writing nothing: a draft saved since the person looked, a page with no address, someone else's page, a revision that is not one", async () => {
      const pia = await pageFor("rev-refused");
      const looked = pia.page.draftRevision;
      await save(pia, "Saved from another device");
      const was = await everything(pia);
      expect(await publish(pia, looked)).toEqual({ ok: false, reason: "moved", problems: [`revision: the draft is at ${looked + 1} now, not ${looked}; nothing was published`] });
      const nowhere = await draftPage("rev-nowhere");
      expect(await publish(nowhere)).toEqual({ ok: false, reason: "no-address", problems: ["handle: the page has no address yet, so it cannot be published"] });
      const other = await person();
      expect(await publishPage(db, { pageId: pia.page.id, userId: other.id, revision: pia.page.draftRevision, made: made(), badge: false })).toEqual({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] });
      for (const revision of [0, -1, 1.5, Number.NaN, "3" as unknown as number]) expect((await publish(pia, revision)).ok, String(revision)).toBe(false);
      expect(await everything(pia)).toEqual(was);
      expect(await everything(nowhere)).toMatchObject({ revisions: [], page: { status: "draft", publishedRevisionId: null } });
    });

    test("unpublishing takes the pointer away and keeps the revisions, the address and the draft; a page that is not published changes nothing, and one never published stays a draft", async () => {
      const pia = await pageFor("rev-down");
      const live = published(await publish(pia)).publication.live!;
      const down = published(await unpublish(pia));
      expect([down.changed, down.publication]).toEqual([true, { status: "unpublished", live: null, before: null, takenDown: null, domain: null }]);
      const page = await getPageByUser(db, pia.user.id);
      expect([page!.status, page!.publishedRevisionId, page!.handle, page!.draftRevision]).toEqual(["unpublished", null, "rev-down", pia.page.draftRevision]);
      expect((await revisionsOf(pia)).map((r) => r.id)).toEqual([live.id]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.unpublish", userId: pia.user.id, meta: { revision: live.id } });
      const was = await everything(pia);
      expect(published(await unpublish(pia)).changed).toBe(false);
      expect(await everything(pia)).toEqual(was);
      // never published: it stays a draft, so that its address is released as an unused one's is (handles.ts)
      const fresh = await pageFor("rev-never");
      const untouched = await everything(fresh);
      expect(published(await unpublish(fresh))).toEqual({ ok: true, changed: false, publication: { status: "draft", live: null, before: null, takenDown: null, domain: null } });
      expect(await everything(fresh)).toEqual(untouched);
      // and published again, it is a new revision
      expect(published(await publish(pia)).publication).toMatchObject({ status: "published", live: { number: 2 } });
    });

    test("the version before: the page points back at the revision published before the live one; asked twice it changes nothing; asked again from there it goes one further back; with none before, or another live, it is refused, writing nothing", async () => {
      const pia = await pageFor("rev-back");
      const r1 = published(await publish(pia)).publication.live!;
      expect(await before(pia, r1.id)).toEqual({ ok: false, reason: "no-earlier", problems: ["from: no revision was published before this one"] });
      await save(pia, "Second");
      const r2 = published(await publish(pia)).publication.live!;
      await save(pia, "Third");
      const r3 = published(await publish(pia)).publication.live!;
      const draft = pia.page;

      const back = published(await before(pia, r3.id));
      expect([back.changed, back.publication.live!.id, back.publication.before?.id]).toEqual([true, r2.id, r1.id]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.publish-before", userId: pia.user.id, meta: { from: r3.id, to: r2.id } });
      // the same request again (a second tab, a second press): the page shows the version before r3 already
      const once = await everything(pia);
      expect(published(await before(pia, r3.id))).toMatchObject({ changed: false, publication: { live: { id: r2.id } } });
      expect(await everything(pia)).toEqual(once);
      // asked again from the one live now: one further back, and then none
      expect(published(await before(pia, r2.id)).publication).toMatchObject({ live: { id: r1.id }, before: null });
      const atFirst = await everything(pia);
      expect(await before(pia, r1.id)).toEqual({ ok: false, reason: "no-earlier", problems: ["from: no revision was published before this one"] });
      // another revision than the one live, which is not the one after it: refused
      expect(await before(pia, r3.id)).toEqual({ ok: false, reason: "moved", problems: ["from: another revision is live now, or none; nothing was changed"] });
      expect(await before(pia, randomUUID())).toMatchObject({ ok: false, reason: "moved" });
      expect(await before(pia, "not-an-id")).toEqual({ ok: false, reason: "invalid", problems: ["from: the revision the person saw live, an id"] });
      expect(await everything(pia)).toEqual(atFirst);
      // the draft was never touched; and after an unpublish there is no version before
      expect((await getPageByUser(db, pia.user.id))!.draft).toEqual(draft.draft);
      await unpublish(pia);
      expect(await before(pia, r1.id)).toMatchObject({ ok: false, reason: "moved" });
      // another person's revision is no revision of this page
      const other = await pageFor("rev-other");
      const theirs = published(await publish(other)).publication.live!;
      expect(await before(pia, theirs.id)).toMatchObject({ ok: false, reason: "moved" });
    });

    test("a revision is never changed or removed, by the tables' owner either; it goes only with its page, and with the account", async () => {
      const pia = await pageFor("rev-fixed");
      const live = published(await publish(pia)).publication.live!;
      const never = /a page revision is never changed or removed \((update|delete|truncate)\)/;
      expect(await refusal(db.update(pageRevisions).set({ sceneId: "changed" }).where(eq(pageRevisions.id, live.id)))).toMatch(never);
      expect(await refusal(db.update(pageRevisions).set({ document: checked() }).where(eq(pageRevisions.id, live.id)))).toMatch(never);
      // not even once the page no longer points at it
      await unpublish(pia);
      expect(await refusal(db.delete(pageRevisions).where(eq(pageRevisions.id, live.id)))).toMatch(never);
      // emptying the table, with the pages that point at it: in a transaction undone after, should it go through
      const UNDO = new Error("undo");
      expect(await refusal(db.transaction(async (tx) => { await tx.execute(sql`truncate page_revisions, pages cascade`); throw UNDO; }))).toMatch(never);
      expect(await revisionsOf(pia)).toHaveLength(1);
      // a page may point only at a revision of its own, and is 'published' exactly while it points at one
      const other = await pageFor("rev-fixed-other");
      expect(await refusal(db.update(pages).set({ publishedRevisionId: live.id, status: "published" }).where(eq(pages.id, other.page.id)))).toMatch(/pages_published_revision_fk/);
      expect(await refusal(db.update(pages).set({ status: "published" }).where(eq(pages.id, other.page.id)))).toMatch(/pages_published_rule/);
      expect(await refusal(db.update(pages).set({ publishedRevisionId: live.id }).where(eq(pages.id, pia.page.id)))).toMatch(/pages_published_rule/);

      // the page goes, and its revisions with it, the one live included
      const live2 = published(await publish(other)).publication.live!;
      await db.delete(pages).where(eq(pages.id, other.page.id));
      expect(await db.select().from(pageRevisions).where(eq(pageRevisions.id, live2.id))).toEqual([]);
      // the account goes (issue 27): its page and revisions go too, and the audit entries stay, naming no one
      published(await publish(pia));
      await db.delete(users).where(eq(users.id, pia.user.id));
      expect([await getPageByUser(db, pia.user.id), await revisionsOf(pia)]).toEqual([null, []]);
      expect((await entries(pia)).map((e) => [e.action, e.userId])).toEqual([["handle.choose", null], ["page.publish", null], ["page.unpublish", null], ["page.publish", null]]);
    });

    test("two publishes of one page at once take turns: the second finds the first's revision live, and changes nothing", async () => {
      const pia = await pageFor("rev-race");
      // another write holds the page's row, so that both publishes are waiting when it lets go
      const held = await holding([pia.page.id]);
      const both = [publish(pia), publish(pia)];
      await waiting(2);
      await held.release();
      const [a, b] = await Promise.all(both);
      expect([a, b].map((r) => r.ok && r.changed).sort()).toEqual([false, true]);
      expect(await revisionsOf(pia)).toHaveLength(1);
      expect((await entries(pia)).filter((e) => e.action === "page.publish")).toHaveLength(1);
    });
  });

  // docs/adr/0011-page-revisions.md, docs/adr/0015-link-preview-image.md: a page that is live is live
  // at its address, and "the version before" walks back through what the person published, in the
  // order they published it, whatever addresses the page has had since.
  describe("the live page at its address, and the version before across changes of address", () => {
    type Someone = { user: User; page: Page };
    const told: AtTheEdge[] = [];
    const tell: TellEdge = async (page) => { told.push(page); };
    const publish = async (who: Someone, badge = false) => {
      const r = await publishPage(db, { pageId: who.page.id, userId: who.user.id, revision: who.page.draftRevision, made: made(), badge }, tell);
      if (!r.ok) throw new Error(r.problems.join("; "));
      return r.publication.live!;
    };
    const follow = (who: Someone, made: Rendered | null) => followAddress(db, { pageId: who.page.id, userId: who.user.id, made }, tell);
    const before = (who: Someone, from: string, made: Rendered | null = null) => publishVersionBefore(db, { pageId: who.page.id, userId: who.user.id, from, made }, tell);
    /** What the pipeline makes when the database asks for `of` rendered at `handle`: here, ids alone, as nothing is uploaded. */
    const rendered = (of: { id: string }, handle: string, badge = false): Rendered => ({ ...made(), of: of.id, handle, badge });
    async function claim(who: Someone, handle: string) {
      const r = await changeHandle(db, { pageId: who.page.id, userId: who.user.id, handle }, tell);
      if (!r.ok) throw new Error(r.problems.join("; "));
      who.page = r.page;
    }
    async function save(who: Someone, title: string) {
      const draft = clone(who.page.draft);
      draft.links.newsletter!.title = title;
      const saved = await saveDraft(db, { pageId: who.page.id, userId: who.user.id, draft });
      if (!saved.ok) throw new Error(saved.problems.join("; "));
      who.page = saved.page;
    }
    const revisionsOf = (who: Someone) => db.select().from(pageRevisions).where(eq(pageRevisions.pageId, who.page.id)).orderBy(pageRevisions.number);
    const entries = (who: Someone) => db.select({ action: auditLog.action, meta: auditLog.meta }).from(auditLog).where(eq(auditLog.target, `page:${who.page.id}`)).orderBy(auditLog.id);
    const everything = async (who: Someone) => ({ page: await getPageByUser(db, who.user.id), revisions: await revisionsOf(who), entries: await entries(who) });
    const liveOf = async (who: Someone) => (await publicationOf(db, (await getPageByUser(db, who.user.id))!)).live!;

    test("after a change of address, the live work is made live at the new address: with nothing made, the answer asks for the live revision rendered there and nothing changes; with it made, it is written as the same work, published when the work was, and pointed at, with an entry of its own; an address the page went back to points at the work's revision there, with nothing made", async () => {
      const pia = await pageFor("fol-a");
      const a = await publish(pia);
      // a change not yet published: the draft is not what is rendered
      await save(pia, "Not published yet");
      // live at its address already: nothing to do, the edge told again
      told.length = 0;
      expect(ok(await follow(pia, null))).toMatchObject({ changed: false, publication: { live: { id: a.id } } });
      expect(told.map((p) => p.publishedRevisionId)).toEqual([a.id]);
      await claim(pia, "fol-b");
      const was = await everything(pia);
      told.length = 0;
      const asked = ok(await follow(pia, null));
      expect([asked.changed, asked.render?.revision.id, asked.render?.handle, asked.publication.live?.id]).toEqual([false, a.id, "fol-b", a.id]);
      expect([await everything(pia), told]).toEqual([was, []]);
      // the revision made from it, rendered at the new address
      const m = rendered(a, "fol-b");
      const done = ok(await follow(pia, m));
      const live = done.publication.live!;
      expect([done.changed, live.id, live.number, live.work, live.document, live.publishedAt, done.publication.before]).toEqual([true, m.id, 2, 1, { ...a.document, handle: "fol-b" }, a.publishedAt, null]);
      expect((await revisionsOf(pia)).at(-1)!.htmlSha256).toBe(m.htmlSha256);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.follow-address", meta: { from: a.id, to: m.id } });
      expect(told.map((p) => [p.handle, p.publishedRevisionId])).toEqual([["fol-b", m.id]]);
      // the draft is not touched beyond what the claim did, and its change not yet published stays its own
      const draft = (await getPageByUser(db, pia.user.id))!;
      expect([draft.draftRevision, draft.draft.links.newsletter!.title, live.document.links.newsletter!.title]).toEqual([pia.page.draftRevision, "Not published yet", a.document.links.newsletter!.title]);
      // asked again, it is live at its address: nothing changes
      const once = await everything(pia);
      expect(ok(await follow(pia, rendered(a, "fol-b"))).changed).toBe(false);
      expect(await everything(pia)).toEqual(once);
      // back to the address it holds: the work's revision there, as it is
      await claim(pia, "fol-a");
      expect(ok(await follow(pia, null))).toMatchObject({ changed: true, publication: { live: { id: a.id } } });
      expect([(await revisionsOf(pia)).length, (await entries(pia)).at(-1)]).toEqual([2, { action: "page.follow-address", meta: { from: m.id, to: a.id } }]);
      // taken down, and a page never published: nothing to render
      await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id });
      await claim(pia, "fol-c");
      expect(ok(await follow(pia, null))).toMatchObject({ changed: false, publication: { status: "unpublished", live: null } });
      const fresh = await pageFor("fol-never");
      await claim(fresh, "fol-never-2");
      expect(ok(await follow(fresh, null))).toEqual({ ok: true, changed: false, publication: { status: "draft", live: null, before: null, takenDown: null, domain: null } });
    });

    test("the walk: A, then B; a change of address; from B, the version before is A, rendered at the page's address; from A, no earlier; the same request twice changes nothing; forward by a new publish, then back through B and A at this address; back to a held address, A as it was there", async () => {
      const pia = await pageFor("walk-x");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      await claim(pia, "walk-y");
      const by = ok(await follow(pia, rendered(b, "walk-y"))).publication.live!;
      expect([by.work, by.document.handle]).toEqual([b.work, "walk-y"]);
      // "the version before" is A, which was published at the other address: rendered here first
      const draft = (await getPageByUser(db, pia.user.id))!.draft;
      const asked = ok(await before(pia, by.id));
      expect([asked.changed, asked.render?.revision.id, asked.render?.handle, asked.publication.before?.id]).toEqual([false, a.id, "walk-y", a.id]);
      const m = rendered(a, "walk-y");
      const back = ok(await before(pia, by.id, m));
      const ay = back.publication.live!;
      expect([back.changed, ay.id, ay.work, ay.document, ay.publishedAt, back.publication.before]).toEqual([true, m.id, a.work, { ...a.document, handle: "walk-y" }, a.publishedAt, null]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.publish-before", meta: { from: by.id, to: m.id } });
      expect(await before(pia, ay.id)).toEqual({ ok: false, reason: "no-earlier", problems: ["from: no revision was published before this one"] });
      // the same request again: the page shows the version before B already, at its address
      const once = await everything(pia);
      expect(ok(await before(pia, by.id, rendered(a, "walk-y"))).changed).toBe(false);
      expect(await everything(pia)).toEqual(once);
      expect((await getPageByUser(db, pia.user.id))!.draft).toEqual(draft);
      // forward by a new publish (the draft, B's work, published again by the person): a step of its own
      const b2 = await publish(pia);
      expect([b2.work, b2.number]).toEqual([b2.number, 5]);
      const toB = ok(await before(pia, b2.id));
      expect([toB.publication.live!.id, toB.publication.before?.id, toB.render]).toEqual([by.id, ay.id, undefined]);
      expect(ok(await before(pia, by.id)).publication.live!.id).toBe(ay.id);
      // back to the address it holds: A's revision there, as it is, and no earlier
      await claim(pia, "walk-x");
      expect(ok(await follow(pia, null)).publication.live!.id).toBe(a.id);
      expect(await before(pia, a.id)).toMatchObject({ ok: false, reason: "no-earlier" });
      expect((await revisionsOf(pia)).map((r) => [r.number, r.work, r.document.handle])).toEqual([[1, 1, "walk-x"], [2, 2, "walk-x"], [3, 2, "walk-y"], [4, 1, "walk-y"], [5, 5, "walk-y"]]);
    });

    test("a render at the new address that failed, then a publish of the same work: it is that work, no step; any other difference is a step, the badge's included, as on a page whose address never changed", async () => {
      const pia = await pageFor("same-x");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      // the address changes, and nothing is rendered there: B is live at the old one
      await claim(pia, "same-y");
      const again = await publish(pia);
      expect([again.number, again.work, again.document.handle]).toEqual([3, b.work, "same-y"]);
      // the same work with another badge, at the same address, is a step of its own (a plan's switch, milestone M4)
      const badged = await publish(pia, true);
      expect([badged.number, badged.work]).toEqual([4, 4]);
      expect(ok(await before(pia, badged.id)).publication.live!.id).toBe(again.id);
      // from B, the version before is A, rendered here first, then none
      const asked = ok(await before(pia, again.id));
      expect(asked.render?.revision.id).toBe(a.id);
      const ay = ok(await before(pia, again.id, rendered(a, "same-y"))).publication.live!;
      expect(await before(pia, ay.id)).toMatchObject({ ok: false, reason: "no-earlier" });
    });

    test("each transaction writes nothing for what no longer fits: made for an address the page has left since, or from another work than the live one (a publish or a step got in between), is moved; what is not a made revision, or another person's page, is refused", async () => {
      const pia = await pageFor("fit-x");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      await claim(pia, "fit-y");
      const forY = rendered(b, "fit-y");
      // another claim got in between: what was made for fit-y does not fit fit-z
      await claim(pia, "fit-z");
      const was = await everything(pia);
      const moved = { ok: false, reason: "moved", problems: ["the page is not as it was when its revision was rendered: another revision is live, or it is at another address; nothing was changed"] };
      expect(await follow(pia, forY)).toEqual(moved);
      // made from A, while B is live
      expect(await follow(pia, rendered(a, "fit-z"))).toEqual(moved);
      // the version before made for an address the page has left
      expect(await before(pia, b.id, rendered(a, "fit-y"))).toEqual(moved);
      // made from B for the version before, which is A
      expect(await before(pia, b.id, rendered(b, "fit-z"))).toEqual(moved);
      // made from another person's revision of the same work number (their second publish, as B is
      // Pia's): never this page's revision, whatever its document says
      const kim = await pageFor("fit-kim");
      await publish(kim);
      await save(kim, "Kim's second");
      const theirs = await publish(kim);
      expect([theirs.work, b.work]).toEqual([2, 2]);
      expect(await follow(pia, rendered(theirs, "fit-z"))).toEqual(moved);
      expect(await everything(pia)).toEqual(was);
      const bad = [{ ...forY, of: "not-an-id" }, { ...forY, handle: undefined }, { ...forY, badge: "yes" }, { ...forY, htmlSha256: "ABC" }, made()] as unknown as Rendered[];
      for (const m of bad) {
        expect(await follow(pia, m), JSON.stringify(m)).toMatchObject({ ok: false, reason: "invalid" });
        expect(await before(pia, b.id, m), JSON.stringify(m)).toMatchObject({ ok: false, reason: "invalid" });
      }
      const other = await person();
      expect(await followAddress(db, { pageId: pia.page.id, userId: other.id, made: null })).toMatchObject({ ok: false, reason: "not-found" });
      expect(await everything(pia)).toEqual(was);
    });

    // Issue 121: the live page rendered again as it is, by a renderer that makes another file of it.
    const renderer = (who: Someone, of: string, made: Rendered | null, told: TellEdge = tell) => followRenderer(db, { pageId: who.page.id, userId: who.user.id, of, made }, told);

    test("the live page rendered again by another renderer: with nothing made, the answer asks for the live revision itself; with it made, it is written as the same work with the same document and the same time, naming the image it is given, and pointed at, the page not stamped; recorded by nobody; the one it replaced is noted, once, for its file to go after a while; the version before is what it was, also asked from the replaced one", async () => {
      const pia = await pageFor("again-a");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia, true);
      // its own domain is told with its address
      expect((await connectDomain(db, { pageId: pia.page.id, userId: pia.user.id, hostname: "links.again-a.com", at: { cloudflareId: "cf-again-a", status: "active", sslStatus: "active" } })).ok).toBe(true);
      await db.execute(sql`update pages set updated_at = '2026-12-01T03:00:00Z' where id = ${pia.page.id}`);
      const was = await everything(pia);
      told.length = 0;
      const asked = ok(await renderer(pia, b.id, null));
      expect([asked.changed, asked.render?.revision.id, asked.render?.handle]).toEqual([false, b.id, "again-a"]);
      expect([await everything(pia), told]).toEqual([was, []]);
      const m = { ...rendered(b, "again-a", true), card: b.id };
      const done = ok(await renderer(pia, b.id, m));
      expect([done.changed, done.publication.live, done.publication.before?.id]).toEqual([true, { ...b, id: m.id, number: 3, htmlSha256: m.htmlSha256, card: b.id }, a.id]);
      const now = await everything(pia);
      expect(now.page).toEqual({ ...was.page, publishedRevisionId: m.id });
      expect(now.revisions.slice(0, 2)).toEqual(was.revisions);
      const [entry] = await db.select().from(auditLog).where(eq(auditLog.target, `page:${pia.page.id}`)).orderBy(desc(auditLog.id)).limit(1);
      expect([now.entries.length - was.entries.length, entry!.userId, entry!.action, entry!.meta]).toEqual([1, null, "page.follow-renderer", { from: b.id, to: m.id }]);
      expect(told.map((p) => [p.handle, p.domain, p.publishedRevisionId])).toEqual([["again-a", "links.again-a.com", m.id]]);
      // the replaced one's file: not yet, then once
      const mine = async () => (await filesToRemove(db)).filter((f) => f.pageId === pia.page.id);
      expect(await mine()).toEqual([]);
      await db.execute(sql`update replaced_files set replaced_at = now() - make_interval(mins => ${REPLACED_KEPT_MINUTES}::int, secs => 1) where revision_id = ${b.id}`);
      expect(await mine()).toEqual([{ pageId: pia.page.id, revisionId: b.id }]);
      await noteFileRemoved(db, b.id);
      expect(await mine()).toEqual([]);
      // asked again of the one replaced: another is live, nothing to do
      const once = await everything(pia);
      told.length = 0;
      expect(ok(await renderer(pia, b.id, rendered(b, "again-a", true))).changed).toBe(false);
      expect([await everything(pia), told]).toEqual([once, []]);
      // the version before, asked by a tab that saw the replaced one live: the step it asked for, and then twice the same
      expect(ok(await before(pia, b.id)).publication.live!.id).toBe(a.id);
      expect(ok(await before(pia, b.id)).changed).toBe(false);
      // B's work shown again is never the replaced one, whose file is gone: the newest of the work there
      const b2 = await publish(pia, true);
      expect(ok(await before(pia, b2.id)).publication.live!.id).toBe(m.id);
    });

    test("the live revisions at their address are the ones looked at: not a page never published, taken down or live at the address it left; and what does not fit is not written: made from another revision than the live one, for another address, with an image of another page's, or for someone else's page", async () => {
      const pia = await pageFor("again-b"), never = await pageFor("again-never"), off = await pageFor("again-off"), astray = await pageFor("again-astray");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      await publish(off);
      await unpublishPage(db, { pageId: off.page.id, userId: off.user.id });
      const theirs = await publish(astray);
      await claim(astray, "again-gone");
      const ids = [pia, never, off, astray].map((w) => w.page.id), live = await livePages(db);
      expect(ids.map((id) => live.includes(id))).toEqual([true, false, false, true]);
      expect(live).toEqual([...live].sort());
      expect((await liveRevisions(db, ids)).map((r) => [r.pageId, r.userId, r.live])).toEqual([[pia.page.id, pia.user.id, b]]);
      expect(await liveRevisions(db, [])).toEqual([]);
      const was = await everything(pia);
      expect(ok(await renderer(pia, a.id, null))).toMatchObject({ changed: false, publication: { live: { id: b.id } } });
      expect("render" in ok(await renderer(pia, a.id, null))).toBe(false);
      for (const m of [rendered(a, "again-b"), rendered(b, "again-elsewhere"), rendered(theirs, "again-b")]) expect(await renderer(pia, b.id, m)).toMatchObject({ ok: false, reason: "moved" });
      expect(await renderer(pia, b.id, { ...rendered(b, "again-b"), card: "not-an-id" })).toMatchObject({ ok: false, reason: "invalid" });
      expect(await refusal(renderer(pia, b.id, { ...rendered(b, "again-b"), card: theirs.id }))).toMatch(/page_revisions_card_fk/);
      expect(await followRenderer(db, { pageId: pia.page.id, userId: astray.user.id, of: b.id, made: null })).toMatchObject({ ok: false, reason: "not-found" });
      // KV refusing inside undoes it all, the note of the file to remove included
      expect(await refusal(renderer(pia, b.id, rendered(b, "again-b"), async () => { throw new Error("KV answered 500"); }))).toMatch(/KV answered 500/);
      expect(await everything(pia)).toEqual(was);
      expect(await db.select().from(replacedFiles).where(eq(replacedFiles.revisionId, b.id))).toEqual([]);
    });

    test("the owner's publish and a render of the live page wait for each other at the page's row: whichever comes first, the owner's work is what is live after both, and the render writes nothing over it", async () => {
      for (const [first, handle] of [["publish", "again-p"], ["render", "again-r"]] as const) {
        const pia = await pageFor(handle), a = await publish(pia);
        await save(pia, "The owner's");
        const held = await holding([pia.page.id]), ops = { publish: () => publish(pia), render: () => renderer(pia, a.id, rendered(a, handle)) };
        const one = ops[first]();
        await waiting(1);
        const two = ops[first === "publish" ? "render" : "publish"]();
        await waiting(2);
        await held.release();
        await Promise.all([one, two]);
        const live = await liveOf(pia);
        expect([live.document.links.newsletter!.title, (await revisionsOf(pia)).map((r) => r.work)], first).toEqual(["The owner's", first === "publish" ? [1, 2] : [1, 1, 3]]);
        // the version before the owner's is the first work, by the revision that still has its file
        const replaced = first === "render";
        expect((await publicationOf(db, (await getPageByUser(db, pia.user.id))!)).before!.id === a.id).toBe(!replaced);
      }
    });

    test("the nightly check's take-down of a page rendered again since it was asked about takes it down all the same: the links are the same", async () => {
      const pia = await pageFor("again-down"), a = await publish(pia), m = rendered(a, "again-down");
      ok(await renderer(pia, a.id, m));
      const links = [{ slot: "shop", name: "Shop", url: "https://example.com/bad" }];
      expect(ok(await takePageDown(db, { pageId: pia.page.id, by: "check", revision: a.id, links }, tell))).toMatchObject({ changed: true, publication: { status: "unpublished", live: null } });
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.take-down", meta: { by: "check", links, revision: m.id } });
      expect(ok(await renderer(pia, m.id, rendered(m, "again-down")))).toMatchObject({ changed: false, publication: { status: "unpublished" } });
    });

    test("two renders of the live work at one address at once take turns: the first is written, the second finds the page live there and writes nothing, its revision left unwritten", async () => {
      const pia = await pageFor("twice-x");
      const a = await publish(pia);
      await claim(pia, "twice-y");
      const held = await holding([pia.page.id]);
      const both = [follow(pia, rendered(a, "twice-y")), follow(pia, rendered(a, "twice-y"))];
      await waiting(2);
      await held.release();
      const [one, two] = await Promise.all(both);
      expect([one, two].map((r) => r.ok && r.changed).sort()).toEqual([false, true]);
      expect((await revisionsOf(pia)).map((r) => r.document.handle)).toEqual(["twice-x", "twice-y"]);
      expect((await entries(pia)).filter((e) => e.action === "page.follow-address")).toHaveLength(1);
    });

    test("the rows a development machine wrote before migration 0012, each a publish of its own with no work, come out right: read as their own number, the walk goes by them, a new publish is numbered on; the work's check holds for every row written since", async () => {
      const t = await createTestDatabase();
      try {
        // the migrations up to 0011, as such a machine had them
        const folder = mkdtempSync(join(tmpdir(), "scena-0011-"));
        mkdirSync(join(folder, "meta"));
        const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
        journal.entries = journal.entries.filter((e) => e.idx <= 11);
        writeFileSync(join(folder, "meta", "_journal.json"), JSON.stringify(journal));
        for (const e of journal.entries) copyFileSync(join(MIGRATIONS_FOLDER, `${e.tag}.sql`), join(folder, `${e.tag}.sql`));
        await applyMigrations(t.db, { migrationsFolder: folder });
        // the account by hand too: the package writes the columns of migrations since (item 23b's users.waiting_since)
        const user = { user: { id: randomUUID() } };
        await t.db.execute(sql`insert into users (id, email) values (${user.user.id}, 'older@example.com')`);
        // the page at its address, by hand: the package writes the columns of migrations since
        const page = { page: { id: randomUUID() } };
        await t.db.execute(sql`insert into pages (id, user_id, handle, handle_changed_at, draft) values (${page.page.id}, ${user.user.id}, 'older', now(), ${JSON.stringify(draftAt("older"))}::jsonb)`);
        // two publishes as the code before the column wrote them
        const [r1, r2] = [randomUUID(), randomUUID()];
        for (const [id, number] of [[r1, 1], [r2, 2]] as const) {
          await t.db.execute(sql`insert into page_revisions (id, page_id, number, scene_id, scene_version, document, published_by, html_sha256)
            values (${id}, ${page.page.id}, ${number}, 'desk', ${PIA_PAGE.scene.version}, ${JSON.stringify({ ...draftAt("older"), badge: true, profile: { ...PIA_PAGE.profile, bio: `bio ${number}` } })}::jsonb, ${user.user.id}, ${"a".repeat(64)})`);
        }
        await t.db.execute(sql`update pages set published_revision_id = ${r2}, status = 'published' where id = ${page.page.id}`);
        await migrate(t.db);
        const rows = await t.db.select({ number: pageRevisions.number, work: pageRevisions.work }).from(pageRevisions).orderBy(pageRevisions.number);
        expect(rows).toEqual([{ number: 1, work: null }, { number: 2, work: null }]);
        const now = (await getPageByUser(t.db, user.user.id))!;
        const publication = await publicationOf(t.db, now);
        expect([publication.live!.work, publication.before?.id]).toEqual([2, r1]);
        const back = await publishVersionBefore(t.db, { pageId: now.id, userId: user.user.id, from: r2, made: null });
        expect(back).toMatchObject({ ok: true, changed: true, publication: { live: { id: r1, work: 1 }, before: null } });
        // a publish now: numbered on, and a work of its own
        const third = await publishPage(t.db, { pageId: now.id, userId: user.user.id, revision: now.draftRevision, made: made(), badge: true });
        expect(third.ok && [third.publication.live!.number, third.publication.live!.work, third.publication.before?.id]).toEqual([3, 3, r2]);
        // a row written now without its work is refused
        expect(await refusal(t.db.execute(sql`insert into page_revisions (id, page_id, number, scene_id, scene_version, document, published_by, html_sha256)
          values (${randomUUID()}, ${now.id}, 9, 'desk', '1', '{}'::jsonb, ${user.user.id}, ${"b".repeat(64)})`))).toMatch(/page_revisions_work_rule/);
        rmSync(folder, { recursive: true, force: true });
      } finally {
        await t.drop();
      }
    }, 60_000);
  });

  describe("the publish pipeline's part (docs/adr/0014-publish-pipeline.md)", () => {
    type Someone = { user: User; page: Page };
    /** A teller that records what it was told, with whether the operation's write was visible to another connection then (it must not be: the transaction is still open). */
    function teller(fail?: Error) {
      const told: (AtTheEdge & { seenOutside: string | null })[] = [];
      const tell: TellEdge = async (page) => {
        const [outside] = await db.select({ live: pages.publishedRevisionId }).from(pages).where(eq(pages.id, page.id));
        told.push({ id: page.id, handle: page.handle, previousHandle: page.previousHandle, handleChangedAt: page.handleChangedAt, domain: page.domain, status: page.status, publishedRevisionId: page.publishedRevisionId, seenOutside: outside?.live ?? null });
        if (fail) throw fail;
      };
      return { told, tell };
    }
    const everything = async (who: Someone) => ({
      page: await getPageByUser(db, who.user.id),
      revisions: await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, who.page.id)),
      entries: await db.select().from(auditLog).where(eq(auditLog.target, `page:${who.page.id}`)),
    });

    test("a revision is written whole, with the id and the file's hash the pipeline made before the transaction", async () => {
      const pia = await pageFor("pipe-made");
      const m = made();
      const r = ok(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: m, badge: false }));
      expect([r.changed, r.publication.live!.id, r.publication.live!.htmlSha256]).toEqual([true, m.id, m.htmlSha256]);
      // what is not an id and a hex SHA-256, or nothing at all, is refused before anything is asked
      for (const bad of [{ id: "not-an-id", htmlSha256: m.htmlSha256 }, { id: randomUUID(), htmlSha256: "ABC" }, { id: randomUUID(), htmlSha256: m.htmlSha256.toUpperCase() }, undefined]) {
        expect(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: bad as Made, badge: false }), JSON.stringify(bad)).toEqual({ ok: false, reason: "invalid", problems: ["made: the revision's id, and its file's SHA-256 in hex"] });
      }
      // the database holds the rule too: no revision is written without its file's hash
      expect(await refusal(db.insert(pageRevisions).values({ pageId: pia.page.id, number: 9, sceneId: "desk", sceneVersion: "1.0.0", document: checked(), publishedBy: pia.user.id }))).toMatch(/page_revisions_html_rule/);
      expect(await refusal(db.insert(pageRevisions).values({ pageId: pia.page.id, number: 9, sceneId: "desk", sceneVersion: "1.0.0", document: checked(), publishedBy: pia.user.id, htmlSha256: "x".repeat(64) }))).toMatch(/page_revisions_html_rule/);
    });

    test("made null: the pipeline found the draft live and made nothing; when something else is live by the time the page is locked, nothing is written", async () => {
      const pia = await pageFor("pipe-nothing-made");
      const first = ok(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: made(), badge: false }));
      const same = ok(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: null, badge: false }));
      expect([same.changed, same.publication.live!.id]).toEqual([false, first.publication.live!.id]);
      // taken down from another tab in between: the draft is no longer live, and there is nothing to write
      await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id });
      const was = await everything(pia);
      expect(await refusal(publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: pia.page.draftRevision, made: null, badge: false }))).toMatch(/no revision of it was made ready/);
      expect(await everything(pia)).toEqual(was);
    });

    test("each operation tells the edge, inside its transaction, what the address shows after it: whether it changed anything or not; a refusal tells nothing", async () => {
      const pia = await pageFor("pipe-tell");
      const { told, tell } = teller();
      const at = { pageId: pia.page.id, userId: pia.user.id };
      const r1 = ok(await publishPage(db, { ...at, revision: pia.page.draftRevision, made: made(), badge: false }, tell)).publication.live!;
      ok(await publishPage(db, { ...at, revision: pia.page.draftRevision, made: null, badge: false }, tell));
      const saved = ok(await saveDraft(db, { ...at, draft: { ...clone(pia.page.draft), profile: { ...pia.page.draft.profile, bio: "Second" } } }));
      const r2 = ok(await publishPage(db, { ...at, revision: saved.page.draftRevision, made: made(), badge: false }, tell)).publication.live!;
      ok(await publishVersionBefore(db, { ...at, from: r2.id, made: null }, tell));
      ok(await publishVersionBefore(db, { ...at, from: r2.id, made: null }, tell));
      ok(await unpublishPage(db, at, tell));
      ok(await unpublishPage(db, at, tell));
      // refusals: moved, no-earlier, another revision than the one live
      expect((await publishPage(db, { ...at, revision: 1, made: made(), badge: false }, tell)).ok).toBe(false);
      expect((await publishVersionBefore(db, { ...at, from: r1.id, made: null }, tell)).ok).toBe(false);
      expect(told.map((t) => t.publishedRevisionId)).toEqual([r1.id, r1.id, r2.id, r1.id, r1.id, null, null]);
      // with the page's status as written, by which the web app writes no pointer for a page never published
      expect(told.map((t) => t.status)).toEqual(["published", "published", "published", "published", "published", "unpublished", "unpublished"]);
      expect(told.every((t) => t.id === pia.page.id && t.handle === "pipe-tell")).toBe(true);
      // what was told was not yet to be seen from another connection: the transaction had not ended
      // (the first is the publish's, before which nothing was live; then each time what was live before)
      expect(told.map((t) => t.seenOutside)).toEqual([null, r1.id, r1.id, r2.id, r1.id, r1.id, null]);
    });

    test("a change of address tells the edge the new address and the one it left, held until when; the same address again tells it as it is", async () => {
      const pia = await pageFor("pipe-move");
      const { told, tell } = teller();
      const moved = ok(await changeHandle(db, { pageId: pia.page.id, userId: pia.user.id, handle: "pipe-moved" }, tell));
      ok(await changeHandle(db, { pageId: pia.page.id, userId: pia.user.id, handle: "pipe-moved" }, tell));
      expect(told.map(({ handle, previousHandle, handleChangedAt }) => ({ handle, previousHandle, handleChangedAt }))).toEqual([
        { handle: "pipe-moved", previousHandle: "pipe-move", handleChangedAt: moved.page.handleChangedAt },
        { handle: "pipe-moved", previousHandle: "pipe-move", handleChangedAt: moved.page.handleChangedAt },
      ]);
      expect(heldHandle(told[0]!, new Date())?.handle).toBe("pipe-move");
    });

    test("a tell that throws undoes the operation: nothing is written, the audit log included", async () => {
      const pia = await pageFor("pipe-undone");
      const at = { pageId: pia.page.id, userId: pia.user.id };
      const failing = teller(new Error("KV answered 500"));
      const was = await everything(pia);
      expect(await refusal(publishPage(db, { ...at, revision: pia.page.draftRevision, made: made(), badge: false }, failing.tell))).toMatch(/KV answered 500/);
      expect(await everything(pia)).toEqual(was);
      ok(await publishPage(db, { ...at, revision: pia.page.draftRevision, made: made(), badge: false }));
      const live = await everything(pia);
      expect(await refusal(unpublishPage(db, at, failing.tell))).toMatch(/KV answered 500/);
      expect(await refusal(changeHandle(db, { ...at, handle: "pipe-undone-2" }, failing.tell))).toMatch(/KV answered 500/);
      expect(await everything(pia)).toEqual(live);
      expect(failing.told).toHaveLength(3);
    });

    test("two operations on one page at once tell the edge in the order they changed it: the last thing told is what the page shows", async () => {
      const pia = await pageFor("pipe-order");
      const at = { pageId: pia.page.id, userId: pia.user.id };
      ok(await publishPage(db, { ...at, revision: pia.page.draftRevision, made: made(), badge: false }));
      const { told, tell } = teller();
      const held = await holding([pia.page.id]);
      const both = [unpublishPage(db, at, tell), publishPage(db, { ...at, revision: pia.page.draftRevision, made: made(), badge: false }, tell)];
      await waiting(2);
      await held.release();
      await Promise.all(both);
      const page = await getPageByUser(db, pia.user.id);
      expect(told.at(-1)!.publishedRevisionId).toBe(page!.publishedRevisionId);
      expect(told).toHaveLength(2);
    });

    test(`the rate limit: ${PUBLISH_LIMIT.publishes} publishes in ${PUBLISH_LIMIT.minutes} minutes per account, counted one at a time; older ones go; another account has its own`, async () => {
      const pia = await person(), kim = await person();
      // more at once than the limit allows: exactly the limit's number get a turn
      const given = await Promise.all(Array.from({ length: PUBLISH_LIMIT.publishes + 5 }, () => takePublishTurn(db, pia.id)));
      expect(given.filter(Boolean)).toHaveLength(PUBLISH_LIMIT.publishes);
      expect(await takePublishTurn(db, pia.id)).toBe(false);
      expect(await takePublishTurn(db, kim.id)).toBe(true);
      // the window moves on: turns older than it count no more, and are removed as the next is noted
      await db.execute(sql`update turns set taken_at = now() - make_interval(mins => ${PUBLISH_LIMIT.minutes + 1}::int) where user_id = ${pia.id}`);
      expect(await takePublishTurn(db, pia.id)).toBe(true);
      expect((await db.select().from(turns).where(eq(turns.userId, pia.id)))).toHaveLength(1);
      // just inside the window, they count
      await db.execute(sql`update turns set taken_at = now() - make_interval(mins => ${PUBLISH_LIMIT.minutes - 1}::int) where user_id = ${kim.id}`);
      for (let i = 1; i < PUBLISH_LIMIT.publishes; i++) expect(await takePublishTurn(db, kim.id)).toBe(true);
      expect(await takePublishTurn(db, kim.id)).toBe(false);
      // no such account: no turn
      expect([await takePublishTurn(db, randomUUID()), await takePublishTurn(db, "not-an-id")]).toEqual([false, false]);
      // the account goes, and its turns with it
      await db.delete(users).where(eq(users.id, pia.id));
      expect((await db.select().from(turns).where(eq(turns.userId, pia.id)))).toEqual([]);
    });
  });

  // docs/adr/0016-abuse-controls.md: a page taken down by the nightly check, or by the admin, who holds it
  describe("taking a page down (docs/adr/0016-abuse-controls.md)", () => {
    type Someone = { user: User; page: Page };
    const LINKS = [{ slot: "shop", name: "Shop", url: "https://shop.example/sale" }];
    const publish = async (who: Someone, tell?: TellEdge) => {
      const now = (await getPageByUser(db, who.user.id))!;
      return ok(await publishPage(db, { pageId: who.page.id, userId: who.user.id, revision: now.draftRevision, made: made(), badge: true }, tell)).publication.live!;
    };
    const byCheck = (who: Someone, revision: string, tell?: TellEdge) => takePageDown(db, { pageId: who.page.id, by: "check", revision, links: LINKS }, tell);
    const byAdmin = (who: Someone, admin: User, tell?: TellEdge, reason: "phishing" | "spam" = "phishing") => takePageDown(db, { pageId: who.page.id, by: "admin", adminId: admin.id, reason }, tell);
    const entries = (who: Someone) => db.select({ action: auditLog.action, userId: auditLog.userId, meta: auditLog.meta }).from(auditLog).where(eq(auditLog.target, `page:${who.page.id}`)).orderBy(auditLog.id);
    const everything = async (who: Someone) => ({ page: await getPageByUser(db, who.user.id), revisions: await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, who.page.id)), entries: await entries(who) });
    async function save(who: Someone, title: string) {
      const now = (await getPageByUser(db, who.user.id))!, draft = clone(now.draft);
      draft.links.newsletter!.title = title;
      ok(await saveDraft(db, { pageId: who.page.id, userId: who.user.id, draft }));
    }
    /** What a teller was told, and whether another connection could see the change then (it must not: the transaction is open). */
    function teller() {
      const told: { live: string | null; status: string; outside: string | null }[] = [];
      const tell: TellEdge = async (page) => {
        const [outside] = await db.select({ live: pages.publishedRevisionId }).from(pages).where(eq(pages.id, page.id));
        told.push({ live: page.publishedRevisionId, status: page.status, outside: outside?.live ?? null });
      };
      return { told, tell };
    }

    test("by the nightly check: the pointer goes, the page keeps why (when, and each listed link), its address, its draft and its revisions; one entry, by nobody, saying which, the revision and the links; the edge told inside; asked twice, nothing changes", async () => {
      const pia = await pageFor("down-check");
      const live = await publish(pia);
      const was = await getPageByUser(db, pia.user.id);
      const { told, tell } = teller();
      const before = Date.now();
      const r = ok(await byCheck(pia, live.id, tell));
      const page = (await getPageByUser(db, pia.user.id))!;
      expect([r.changed, r.publication.status, r.publication.live, r.publication.takenDown]).toEqual([true, "unpublished", null, page.takenDown]);
      expect(page.takenDown).toEqual({ by: "check", at: expect.any(Date), links: LINKS });
      expect(page.takenDown!.at.getTime()).toBeGreaterThanOrEqual(before - 5000);
      expect([page.status, page.publishedRevisionId, page.handle, page.draft, page.draftRevision]).toEqual(["unpublished", null, "down-check", was!.draft, was!.draftRevision]);
      expect((await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, pia.page.id))).map((x) => x.id)).toEqual([live.id]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.take-down", userId: null, meta: { by: "check", links: LINKS, revision: live.id } });
      expect(told).toEqual([{ live: null, status: "unpublished", outside: live.id }]);
      // what is published of it says so, read from its row
      expect(await publicationOf(db, page)).toEqual({ status: "unpublished", live: null, before: null, takenDown: page.takenDown, domain: null });
      // asked twice (two runs at once, one after the other): nothing changes, the edge told again
      const once = await everything(pia);
      expect(ok(await byCheck(pia, live.id, tell))).toMatchObject({ changed: false, publication: { takenDown: page.takenDown } });
      expect(await everything(pia)).toEqual(once);
      expect(told).toHaveLength(2);
      // the owner's own operations: unpublish changes nothing; the version before is not offered (nothing live); a change of address goes through
      expect(ok(await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id })).changed).toBe(false);
      expect(await publishVersionBefore(db, { pageId: pia.page.id, userId: pia.user.id, from: live.id, made: null })).toMatchObject({ ok: false, reason: "moved" });
      expect(ok(await changeHandle(db, { pageId: pia.page.id, userId: pia.user.id, handle: "down-check-2" })).page.takenDown).toEqual(page.takenDown);
      expect(ok(await followAddress(db, { pageId: pia.page.id, userId: pia.user.id, made: null })).changed).toBe(false);
    });

    test("by the nightly check, of a revision that is no longer live (its owner published in between), or of a page with none live: nothing changes, and it says so", async () => {
      const pia = await pageFor("down-moved");
      const checked = await publish(pia);
      await save(pia, "Published since");
      const now = await publish(pia);
      const was = await everything(pia);
      expect(ok(await byCheck(pia, checked.id))).toMatchObject({ changed: false, publication: { status: "published", live: { id: now.id }, takenDown: null } });
      expect(await everything(pia)).toEqual(was);
      await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id });
      const down = await everything(pia);
      expect(ok(await byCheck(pia, now.id))).toMatchObject({ changed: false, publication: { status: "unpublished", takenDown: null } });
      expect(await everything(pia)).toEqual(down);
    });

    test("a publish that goes through clears the check's take-down: the page is live, and nothing says it was taken down", async () => {
      const pia = await pageFor("down-again");
      const live = await publish(pia);
      ok(await byCheck(pia, live.id));
      await save(pia, "The link changed");
      const again = await publish(pia);
      const page = (await getPageByUser(db, pia.user.id))!;
      expect([page.status, page.publishedRevisionId, page.takenDown]).toEqual(["published", again.id, null]);
      expect((await publicationOf(db, page)).takenDown).toBeNull();
    });

    test("by the admin: live or not, the page is held; a publish is refused in the transaction, writing nothing; asked again, nothing changes; the entry is the admin's, with the reason; allowed again, the hold goes with an entry of the admin's, and the owner publishes when they like", async () => {
      const admin = await person();
      const pia = await pageFor("down-admin");
      const live = await publish(pia);
      const { told, tell } = teller();
      const r = ok(await byAdmin(pia, admin, tell));
      const page = (await getPageByUser(db, pia.user.id))!;
      expect([r.changed, page.status, page.publishedRevisionId, page.takenDown]).toEqual([true, "unpublished", null, { by: "admin", at: expect.any(Date), reason: "phishing" }]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.take-down", userId: admin.id, meta: { by: "admin", reason: "phishing", revision: live.id } });
      expect(told).toEqual([{ live: null, status: "unpublished", outside: live.id }]);
      // held: refused under the lock, whatever was asked before it
      const was = await everything(pia);
      expect(await publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision: page.draftRevision, made: made(), badge: true }, tell))
        .toEqual({ ok: false, reason: "held", problems: ["the admin took the page down, and it cannot be published until they allow it; nothing was published"] });
      expect(await everything(pia)).toEqual(was);
      expect(told).toHaveLength(1);
      // asked again, for another reason too: nothing changes
      expect(ok(await byAdmin(pia, admin, tell, "spam"))).toMatchObject({ changed: false, publication: { takenDown: { reason: "phishing" } } });
      expect(await everything(pia)).toEqual(was);
      // the check's take-down of what was live then changes nothing either
      expect(ok(await byCheck(pia, live.id)).changed).toBe(false);
      // allowed again
      const allowed = ok(await allowPublishing(db, { pageId: pia.page.id, adminId: admin.id }));
      const after = (await getPageByUser(db, pia.user.id))!;
      expect([allowed.changed, allowed.publication, after.status, after.takenDown]).toEqual([true, { status: "unpublished", live: null, before: null, takenDown: null, domain: null }, "unpublished", null]);
      expect((await entries(pia)).at(-1)).toEqual({ action: "page.allow-publishing", userId: admin.id, meta: { reason: "phishing" } });
      const once = await everything(pia);
      expect(ok(await allowPublishing(db, { pageId: pia.page.id, adminId: admin.id })).changed).toBe(false);
      expect(await everything(pia)).toEqual(once);
      expect((await publish(pia)).id).not.toBe(live.id);
    });

    test("by the admin, of a page that is not live (its owner unpublished it a moment ago), or that the check took down: held all the same, the revision that was live none", async () => {
      const admin = await person();
      const pia = await pageFor("down-not-live");
      await publish(pia);
      await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id });
      const { told, tell } = teller();
      expect(ok(await byAdmin(pia, admin, tell)).changed).toBe(true);
      expect([(await getPageByUser(db, pia.user.id))!.takenDown?.by, (await entries(pia)).at(-1)!.meta]).toEqual(["admin", { by: "admin", reason: "phishing", revision: null }]);
      expect(told).toEqual([{ live: null, status: "unpublished", outside: null }]);
      const kim = await pageFor("down-was-checked");
      ok(await byCheck(kim, (await publish(kim)).id));
      expect(ok(await byAdmin(kim, admin, undefined, "spam")).publication.takenDown).toMatchObject({ by: "admin", reason: "spam" });
      // a page never published stays one: its address is no one's page yet, and is released as an unused one's is
      const fresh = await pageFor("down-never");
      ok(await byAdmin(fresh, admin));
      expect((await getPageByUser(db, fresh.user.id))!.status).toBe("draft");
    });

    test("a publish in flight when the admin takes the page down: whichever transaction commits first; the take-down first refuses the publish in its transaction, the publish first is then taken down, and the page ends down and held either way", async () => {
      const admin = await person();
      for (const first of ["take-down", "publish"] as const) {
        const pia = await pageFor(`down-race-${first}`);
        await publish(pia);
        await save(pia, "In flight");
        const revision = (await getPageByUser(db, pia.user.id))!.draftRevision;
        const held = await holding([pia.page.id]);
        const takeDown = () => byAdmin(pia, admin), publishing = () => publishPage(db, { pageId: pia.page.id, userId: pia.user.id, revision, made: made(), badge: true });
        const one = first === "take-down" ? takeDown() : publishing();
        await waiting(1);
        const two = first === "take-down" ? publishing() : takeDown();
        await waiting(2);
        await held.release();
        const [a, b] = await Promise.all([one, two]);
        const page = (await getPageByUser(db, pia.user.id))!;
        expect([page.publishedRevisionId, page.takenDown?.by], first).toEqual([null, "admin"]);
        if (first === "take-down") expect([a.ok, b.ok ? "" : b.reason], first).toEqual([true, "held"]);
        else expect([a.ok && a.changed, b.ok && b.changed, (await entries(pia)).at(-1)!.meta.revision === (a.ok && a.publication.live!.id)], first).toEqual([true, true, true]);
      }
    });

    /** What a take-down closed to "the version before": the number of the page's newest revision then. */
    const closedThrough = async (who: Someone) => (await rows<{ n: number | null }>(sql`select closed_through as n from pages where id = ${who.page.id}`))[0]!.n;
    const back = (who: Someone, from: string) => publishVersionBefore(db, { pageId: who.page.id, userId: who.user.id, from, made: null });
    const NO_EARLIER = { ok: false, reason: "no-earlier", problems: ["from: no revision was published before this one"] };

    test("a take-down by the check ends \"the version before\" for everything published until then: published again, there is none, neither offered nor taken; two works before it, and neither comes back; one more publish, and the version before is the first published after it; nothing clears it", async () => {
      const pia = await pageFor("back-check");
      await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      ok(await byCheck(pia, b.id));
      expect(await closedThrough(pia)).toBe(b.number);
      await save(pia, "The link changed");
      const c = await publish(pia);
      expect((await publicationOf(db, (await getPageByUser(db, pia.user.id))!)).before).toBeNull();
      const was = await everything(pia);
      expect(await back(pia, c.id)).toEqual(NO_EARLIER);
      expect(await everything(pia)).toEqual(was);
      await save(pia, "Fourth");
      const d = await publish(pia);
      expect((await publicationOf(db, (await getPageByUser(db, pia.user.id))!)).before?.id).toBe(c.id);
      expect(ok(await back(pia, d.id)).publication).toMatchObject({ live: { id: c.id }, before: null });
      expect(await back(pia, c.id)).toEqual(NO_EARLIER);
      expect(await closedThrough(pia)).toBe(b.number);
    });

    test("a take-down of a page that had stepped back closes the newer work too: live at the version before, taken down there, and the work published after that version does not come back either", async () => {
      const pia = await pageFor("back-stepped");
      const a = await publish(pia);
      await save(pia, "Second");
      const b = await publish(pia);
      expect(ok(await back(pia, b.id)).publication.live?.id).toBe(a.id);
      ok(await byCheck(pia, a.id));
      // the newest revision then, not the one that was live: B was published before the take-down too
      expect(await closedThrough(pia)).toBe(b.number);
      await save(pia, "The link changed");
      const c = await publish(pia);
      expect((await publicationOf(db, (await getPageByUser(db, pia.user.id))!)).before).toBeNull();
      expect(await back(pia, c.id)).toEqual(NO_EARLIER);
    });

    test("the same after the admin's take-down, once publishing is allowed again; and a take-down of a page not live closes what was published before it all the same", async () => {
      const admin = await person();
      const kim = await pageFor("back-admin");
      await publish(kim);
      await save(kim, "Second");
      const b = await publish(kim);
      ok(await byAdmin(kim, admin));
      ok(await allowPublishing(db, { pageId: kim.page.id, adminId: admin.id }));
      expect(await closedThrough(kim)).toBe(b.number);
      await save(kim, "After the hold");
      const c = await publish(kim);
      expect((await publicationOf(db, (await getPageByUser(db, kim.user.id))!)).before).toBeNull();
      expect(await back(kim, c.id)).toEqual(NO_EARLIER);
      await save(kim, "Fourth");
      const d = await publish(kim);
      expect(ok(await back(kim, d.id)).publication.live?.id).toBe(c.id);
      // unpublished by its owner, then held: the newest revision then is closed
      await unpublishPage(db, { pageId: kim.page.id, userId: kim.user.id });
      ok(await byAdmin(kim, admin));
      expect(await closedThrough(kim)).toBe(d.number);
      // a page never taken down closes nothing
      const lee = await pageFor("back-never");
      await publish(lee);
      expect(await closedThrough(lee)).toBeNull();
    });

    test("allowing again leaves a take-down by the check as it is: nothing changes, the record stays, no entry is written", async () => {
      const admin = await person();
      const pia = await pageFor("allow-check");
      ok(await byCheck(pia, (await publish(pia)).id));
      const was = await everything(pia);
      expect(ok(await allowPublishing(db, { pageId: pia.page.id, adminId: admin.id }))).toMatchObject({ changed: false, publication: { takenDown: { by: "check", links: LINKS } } });
      expect(await everything(pia)).toEqual(was);
      expect((await getPageByUser(db, pia.user.id))!.takenDown?.by).toBe("check");
    });

    test("two take-downs by the check at once: one changes the page, the other nothing", async () => {
      const pia = await pageFor("down-twice");
      const live = await publish(pia);
      const held = await holding([pia.page.id]);
      const both = [byCheck(pia, live.id), byCheck(pia, live.id)];
      await waiting(2);
      await held.release();
      expect((await Promise.all(both)).map((r) => r.ok && r.changed).sort()).toEqual([false, true]);
      expect((await entries(pia)).filter((e) => e.action === "page.take-down")).toHaveLength(1);
    });

    test("what is refused before anything is asked; another page's id, none; the database's own rule: a page taken down is not live, and says by which of the two", async () => {
      const pia = await pageFor("down-refused");
      const live = await publish(pia);
      const was = await everything(pia);
      for (const bad of [{ by: "check", revision: "not-an-id", links: LINKS }, { by: "check", revision: live.id, links: [] }, { by: "check", revision: live.id, links: [{ slot: "shop", name: 1, url: "x" }] },
        { by: "admin", adminId: "not-an-id", reason: "spam" }, { by: "admin", adminId: randomUUID(), reason: "rude" }, { by: "someone", revision: live.id }]) {
        expect((await takePageDown(db, { pageId: pia.page.id, ...bad } as Parameters<typeof takePageDown>[1])).ok ? "" : "refused", JSON.stringify(bad)).toBe("refused");
      }
      expect(await takePageDown(db, { pageId: randomUUID(), by: "check", revision: live.id, links: LINKS })).toMatchObject({ ok: false, reason: "not-found" });
      expect(await allowPublishing(db, { pageId: pia.page.id, adminId: "not-an-id" })).toMatchObject({ ok: false, reason: "invalid" });
      expect(await everything(pia)).toEqual(was);
      expect(await refusal(db.execute(sql`update pages set taken_down = '{"by":"check","at":"2026-12-07T03:10:00Z","links":[]}' where id = ${pia.page.id}`))).toMatch(/pages_taken_down_rule/);
      await unpublishPage(db, { pageId: pia.page.id, userId: pia.user.id });
      expect(await refusal(db.execute(sql`update pages set taken_down = '{"by":"someone"}' where id = ${pia.page.id}`))).toMatch(/pages_taken_down_rule/);
    });

    test(`the nightly check's turn: the live pages due, never checked first of all, then the ones checked longest ago; one asked about within ${LINKS_CHECKED_EVERY_HOURS} hours is not due; noting a check stamps no change of the page; the pages live at an address their revision was not rendered for`, async () => {
      // the pages before this test's are checked now, and so not due: this test's are the only ones, in the order of their ids
      for (const id of await pagesToCheck(db)) await noteLinksChecked(db, id);
      expect(await pagesToCheck(db)).toEqual([]);
      const [a, b, c] = [await pageFor("turn-a"), await pageFor("turn-b"), await pageFor("turn-c")];
      for (const who of [a, b, c]) await publish(who);
      const ids = [a, b, c].map((w) => w.page.id).sort();
      expect(await pagesToCheck(db)).toEqual(ids);
      const was = (await getPageByUser(db, b.user.id))!;
      // asked about a moment ago: not due, however often the check runs
      await noteLinksChecked(db, ids[0]!);
      expect(await pagesToCheck(db)).toEqual(ids.slice(1));
      // just inside the period, still not due; past it, due again, after the ones never asked about
      const askedAgo = (id: string, hours: number) => db.execute(sql`update pages set links_checked_at = now() - make_interval(hours => ${hours}::int) where id = ${id}`);
      await askedAgo(ids[0]!, LINKS_CHECKED_EVERY_HOURS - 1);
      expect(await pagesToCheck(db)).toEqual(ids.slice(1));
      await askedAgo(ids[0]!, LINKS_CHECKED_EVERY_HOURS + 1);
      expect(await pagesToCheck(db)).toEqual([...ids.slice(1), ids[0]]);
      // the one asked about longest ago first
      await askedAgo(ids[1]!, LINKS_CHECKED_EVERY_HOURS + 3);
      await askedAgo(ids[2]!, LINKS_CHECKED_EVERY_HOURS + 2);
      expect(await pagesToCheck(db)).toEqual([ids[1], ids[2], ids[0]]);
      for (const id of ids) await noteLinksChecked(db, id);
      expect(await pagesToCheck(db)).toEqual([]);
      expect((await getPageByUser(db, b.user.id))!.updatedAt).toEqual(was.updatedAt);
      // not live: not in the turn, however long ago
      await unpublishPage(db, { pageId: a.page.id, userId: a.user.id });
      await askedAgo(a.page.id, LINKS_CHECKED_EVERY_HOURS + 1);
      expect(await pagesToCheck(db)).not.toContain(a.page.id);
      // a change of address whose render was not done: astray, until it is
      await changeHandle(db, { pageId: c.page.id, userId: c.user.id, handle: "turn-c-2" });
      expect((await pagesAstray(db)).filter((p) => ids.includes(p.id))).toEqual([{ id: c.page.id, userId: c.user.id, handle: "turn-c-2" }]);
    });
  });

  describe("reports of published pages (docs/adr/0016-abuse-controls.md)", () => {
    const LINKS = [{ slot: "shop", name: "Shop", url: "https://shop.example/sale" }];
    const SAID = "The Shop link asks for a bank login to claim a prize.";
    /** A person's page at `handle`, published. */
    async function live(handle: string) {
      const who = await pageFor(handle);
      const p = ok(await publishPage(db, { pageId: who.page.id, userId: who.user.id, revision: who.page.draftRevision, made: made(), badge: true }));
      return { ...who, live: p.publication.live! };
    }
    const report = (handle: string, over: Partial<{ reason: ReportReason; text: string; email: string | null }> = {}) =>
      fileReport(db, { handle, reason: "phishing", text: SAID, email: "ana@example.com", ...over });
    const kept = (pageId: string) => db.select().from(reports).where(eq(reports.pageId, pageId)).orderBy(reports.id);
    const entries = (pageId: string) => db.select({ action: auditLog.action, userId: auditLog.userId, meta: auditLog.meta }).from(auditLog).where(eq(auditLog.target, `page:${pageId}`)).orderBy(auditLog.id);
    // each test counts its own: what the tests before it kept is put past the app's window
    beforeEach(async () => { await db.execute(sql`update reports set reported_at = reported_at - make_interval(hours => ${REPORT_LIMIT.hours + 1}::int)`); });

    test("a report of a page live at its address is kept: the page, the reason, the words and the address given, and when, and nothing else; the answer says the page, how many of its reports are open, and that it is to be emailed", async () => {
      const pia = await live("reported-pia");
      const before = Date.now();
      expect(await report("reported-pia")).toEqual({ ok: true, filed: { pageId: pia.page.id, handle: "reported-pia", open: 1, email: true } });
      expect(ok(await report("reported-pia", { reason: "other", text: "", email: null })).filed).toEqual({ pageId: pia.page.id, handle: "reported-pia", open: 2, email: true });
      const [one, two] = await kept(pia.page.id);
      expect(one).toEqual({ id: expect.any(Number), pageId: pia.page.id, reason: "phishing", text: SAID, email: "ana@example.com", reportedAt: expect.any(Date), closedAt: null, closedAs: null });
      expect(one!.reportedAt.getTime()).toBeGreaterThanOrEqual(before - 5000);
      expect([two!.reason, two!.text, two!.email, two!.id > one!.id]).toEqual(["other", "", null, true]);
      // the table's columns: nothing of the visitor's computer or browser
      const columns = await rows<{ name: string }>(sql`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = 'reports' order by ordinal_position`);
      expect(columns.map((c) => c.name)).toEqual(["id", "page_id", "reason", "text", "email", "reported_at", "closed_at", "closed_as"]);
      const reasons = await rows<{ v: string }>(sql`select enumlabel as v from pg_enum where enumtypid = 'public.report_reason'::regtype order by enumsortorder`);
      expect(reasons.map((r) => r.v)).toEqual(["phishing", "impersonation", "illegal", "other"]);
      // a visitor is nobody's account: no audit entry
      expect(await entries(pia.page.id)).not.toContainEqual(expect.objectContaining({ action: expect.stringMatching(/report/) }));
    });

    test("only a page live at its address: none there, a handle that is not one, a page never published, one unpublished, one taken down, an address a page has left: not found, and nothing kept", async () => {
      const count = async () => (await rows<{ n: number }>(sql`select count(*)::int as n from reports`))[0]!.n;
      await pageFor("report-draft");
      const unpublished = await live("report-unpublished");
      ok(await unpublishPage(db, { pageId: unpublished.page.id, userId: unpublished.user.id }));
      const down = await live("report-down");
      ok(await takePageDown(db, { pageId: down.page.id, by: "check", revision: down.live.id, links: LINKS }));
      const held = await live("report-held");
      ok(await takePageDown(db, { pageId: held.page.id, by: "admin", adminId: (await person()).id, reason: "spam" }));
      const moved = await live("report-left");
      ok(await changeHandle(db, { pageId: moved.page.id, userId: moved.user.id, handle: "report-moved" }));
      const n = await count();
      for (const handle of ["no-such-page", "report-draft", "report-unpublished", "report-down", "report-held", "report-left", "Report-Moved", "../report-moved", "", "a"]) {
        expect(await report(handle), handle).toEqual({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] });
      }
      expect(await count()).toBe(n);
      // the page at the address it moved to can be
      expect(ok(await report("report-moved")).filed).toMatchObject({ pageId: moved.page.id, handle: "report-moved", open: 1 });
    });

    test("refused before the database is asked: a reason that is not one of the four, words past the limit, an address too long; the database holds the words' limit and the address's itself", async () => {
      const pia = await live("report-refused");
      expect(await report("report-refused", { reason: "spam" as ReportReason })).toMatchObject({ ok: false, reason: "invalid" });
      expect(await report("report-refused", { text: "x".repeat(REPORT_TEXT_MAX + 1) })).toMatchObject({ ok: false, reason: "invalid" });
      expect(await report("report-refused", { email: `${"a".repeat(250)}@b.cd` })).toMatchObject({ ok: false, reason: "invalid" });
      expect(await kept(pia.page.id)).toEqual([]);
      expect(ok(await report("report-refused", { text: "x".repeat(REPORT_TEXT_MAX) })).filed).not.toBeNull();
      // written around the package
      expect(await refusal(db.insert(reports).values({ pageId: pia.page.id, reason: "other", text: "x".repeat(REPORT_TEXT_MAX + 1) }))).toMatch(/reports_text_rule/);
      expect(await refusal(db.insert(reports).values({ pageId: pia.page.id, reason: "other", text: "", email: "x".repeat(255) }))).toMatch(/reports_email_rule/);
    });

    test(`at most ${REPORT_LIMIT.open} open reports of a page: past it nothing is kept, and the answer says only that; another page still can be; dismissed, the page can gather them again`, async () => {
      const pia = await live("report-flood");
      for (let i = 1; i <= REPORT_LIMIT.open; i++) expect(ok(await report("report-flood")).filed?.open).toBe(i);
      expect(await report("report-flood")).toEqual({ ok: true, filed: null });
      expect(await kept(pia.page.id)).toHaveLength(REPORT_LIMIT.open);
      await live("report-flood-other");
      expect(ok(await report("report-flood-other")).filed?.open).toBe(1);
      ok(await dismissReports(db, { pageId: pia.page.id, adminId: (await person()).id, through: Number.MAX_SAFE_INTEGER }));
      expect(ok(await report("report-flood")).filed?.open).toBe(1);
    });

    test(`the first ${REPORT_LIMIT.emails} reports in any ${REPORT_LIMIT.hours} hours are to be emailed, closed ones counted too; past them a report is kept, open and listed, and not to be emailed; one older than that does not count`, async () => {
      const handles = ["report-day-a", "report-day-b", "report-day-c", "report-day-d", "report-day-e", "report-day-f"];
      const all = await Promise.all(handles.map((h) => live(h)));
      for (let i = 0; i < REPORT_LIMIT.emails; i++) expect(ok(await report(handles[i % 5]!)).filed?.email, `report ${i + 1}`).toBe(true);
      // one page's dismissed: still counted for the day, and the page can gather reports again
      ok(await dismissReports(db, { pageId: all[0]!.page.id, adminId: (await person()).id, through: Number.MAX_SAFE_INTEGER }));
      const past = ok(await report(handles[0]!, { reason: "other", text: "past the day's emails" })).filed;
      expect(past).toEqual({ pageId: all[0]!.page.id, handle: handles[0], open: 1, email: false });
      expect((await kept(all[0]!.page.id)).at(-1)).toMatchObject({ reason: "other", text: "past the day's emails", closedAt: null });
      expect((await openReports(db, 1000)).rows.find((r) => r.pageId === all[0]!.page.id)?.latest.text).toBe("past the day's emails");
      expect(ok(await report(handles[5]!)).filed).toMatchObject({ open: 1, email: false });
      // the oldest of the day's, and the two past its emails, put past the window: one email's place
      await db.execute(sql`update reports set reported_at = now() - make_interval(hours => ${REPORT_LIMIT.hours}::int, secs => 1) where id = (select min(id) from reports where reported_at > now() - make_interval(hours => ${REPORT_LIMIT.hours}::int))`);
      await db.execute(sql`update reports set reported_at = now() - make_interval(hours => ${REPORT_LIMIT.hours}::int, secs => 1) where id in (select id from reports where reported_at > now() - make_interval(hours => ${REPORT_LIMIT.hours}::int) order by id desc limit 2)`);
      expect(ok(await report(handles[1]!)).filed?.email).toBe(true);
      expect(ok(await report(handles[2]!)).filed?.email).toBe(false);
    });

    test("reports sent at once take turns: of three sent together for a page with one place left, one is kept", async () => {
      const pia = await live("report-race");
      for (let i = 1; i < REPORT_LIMIT.open; i++) ok(await report("report-race"));
      const answers = await Promise.all([report("report-race"), report("report-race"), report("report-race")]);
      expect(answers.map((a) => ok(a).filed === null).sort()).toEqual([false, true, true]);
      expect(await kept(pia.page.id)).toHaveLength(REPORT_LIMIT.open);
    });

    test("a page taken down while a report of it is on its way: the report waits for the take-down, finds no page live, and keeps nothing", async () => {
      const pia = await live("report-racing");
      const down = await holding([pia.page.id], (tx) => tx.update(pages).set({ publishedRevisionId: null, status: "unpublished", takenDown: sql`jsonb_build_object('by', 'admin', 'reason', 'phishing', 'at', now())` }).where(eq(pages.id, pia.page.id)));
      const filing = report("report-racing");
      await waiting(1);
      await down.release();
      expect(await filing).toMatchObject({ ok: false, reason: "not-found" });
      expect(await kept(pia.page.id)).toEqual([]);
    });

    test("the admin's take-down closes every open report of the page as taken down, in its transaction: when and how, the addresses gone, the reasons and words kept; another page's stay open; the nightly check's leaves them open for the admin; asked again, nothing changes", async () => {
      const admin = await person();
      const other = await live("report-taken-other");
      ok(await report("report-taken-other", { email: "cy@example.com" }));
      const pia = await live("report-taken");
      ok(await report("report-taken"));
      ok(await report("report-taken", { reason: "impersonation", text: "Not her.", email: null }));
      ok(await takePageDown(db, { pageId: pia.page.id, by: "check", revision: pia.live.id, links: LINKS }));
      expect((await kept(pia.page.id)).map((r) => [r.closedAt, r.closedAs, r.email])).toEqual([[null, null, "ana@example.com"], [null, null, null]]);
      expect((await openReports(db, 1000)).rows.find((r) => r.pageId === pia.page.id)).toMatchObject({ open: 2, live: false });
      ok(await takePageDown(db, { pageId: pia.page.id, by: "admin", adminId: admin.id, reason: "phishing" }));
      const closed = await kept(pia.page.id);
      expect(closed.map((r) => [r.closedAs, r.closedAt instanceof Date, r.email, r.reason, r.text])).toEqual([["taken-down", true, null, "phishing", SAID], ["taken-down", true, null, "impersonation", "Not her."]]);
      expect((await openReports(db, 1000)).rows.some((r) => r.pageId === pia.page.id)).toBe(false);
      // pressed again, from another tab: nothing changes
      expect(ok(await takePageDown(db, { pageId: pia.page.id, by: "admin", adminId: admin.id, reason: "spam" })).changed).toBe(false);
      expect(await kept(pia.page.id)).toEqual(closed);
      // a live page reported and taken down by the admin straight away
      const kim = await live("report-taken-live");
      ok(await report("report-taken-live", { email: "bo@example.com" }));
      ok(await takePageDown(db, { pageId: kim.page.id, by: "admin", adminId: admin.id, reason: "illegal" }));
      expect((await kept(kim.page.id)).map((r) => [r.closedAs, r.email])).toEqual([["taken-down", null]]);
      // the page's own reports alone
      expect((await kept(other.page.id)).map((r) => [r.closedAt, r.closedAs, r.email])).toEqual([[null, null, "cy@example.com"]]);
    });

    test("dismissing: the open reports the admin saw are closed as dismissed and their addresses go, and nothing else changes; one entry of the admin's; a report that came after they looked stays open, and so do another page's; asked again, nothing and no entry", async () => {
      const admin = await person();
      const other = await live("report-dismissed-other");
      ok(await report("report-dismissed-other", { email: "cy@example.com" }));
      const pia = await live("report-dismissed");
      ok(await report("report-dismissed", { reason: "other", text: "I do not like the colours.", email: null }));
      ok(await report("report-dismissed"));
      const seen = (await openReports(db, 1000)).rows.find((r) => r.pageId === pia.page.id)!;
      expect(seen).toEqual({ pageId: pia.page.id, handle: "report-dismissed", live: true, open: 2, latest: { id: expect.any(Number), reason: "phishing", text: SAID, email: "ana@example.com", at: expect.any(Date) } });
      ok(await report("report-dismissed", { reason: "illegal", text: "Later.", email: "later@example.com" }));
      expect(await dismissReports(db, { pageId: pia.page.id, adminId: admin.id, through: seen.latest.id })).toEqual({ ok: true, changed: true });
      expect((await kept(pia.page.id)).map((r) => [r.closedAs, r.closedAt instanceof Date, r.email])).toEqual([["dismissed", true, null], ["dismissed", true, null], [null, false, "later@example.com"]]);
      expect((await kept(other.page.id)).map((r) => [r.closedAs, r.email])).toEqual([[null, "cy@example.com"]]);
      expect((await entries(pia.page.id)).at(-1)).toEqual({ action: "page.dismiss-reports", userId: admin.id, meta: { reports: 2 } });
      expect((await getPageByUser(db, pia.user.id))!.publishedRevisionId).toBe(pia.live.id);
      const once = { reports: await kept(pia.page.id), entries: await entries(pia.page.id) };
      expect(await dismissReports(db, { pageId: pia.page.id, adminId: admin.id, through: seen.latest.id })).toEqual({ ok: true, changed: false });
      expect({ reports: await kept(pia.page.id), entries: await entries(pia.page.id) }).toEqual(once);
      for (const bad of [{ adminId: "not-an-id", through: seen.latest.id }, { adminId: admin.id, through: 0 }, { adminId: admin.id, through: 1.5 }]) {
        expect(await dismissReports(db, { pageId: pia.page.id, ...bad })).toMatchObject({ ok: false, reason: "invalid" });
      }
      expect(await dismissReports(db, { pageId: "not-a-page", adminId: admin.id, through: 1 })).toMatchObject({ ok: false, reason: "not-found" });
    });

    test("the database's rule: a closed report says when and how together, and keeps no address", async () => {
      const pia = await live("report-rule");
      ok(await report("report-rule"));
      const [r] = await kept(pia.page.id);
      expect(await refusal(db.update(reports).set({ closedAt: sql`now()`, closedAs: "dismissed" }).where(eq(reports.id, r!.id)))).toMatch(/reports_closed_rule/);
      expect(await refusal(db.update(reports).set({ closedAt: sql`now()`, email: null }).where(eq(reports.id, r!.id)))).toMatch(/reports_closed_rule/);
      expect(await refusal(db.update(reports).set({ closedAs: "dismissed", email: null }).where(eq(reports.id, r!.id)))).toMatch(/reports_closed_rule/);
    });

    test("what /admin reads: the pages with open reports, the most recently reported first, each with how many and the latest; the pages taken down, the latest first, with why", async () => {
      const admin = await person();
      const a = await live("report-list-a"), b = await live("report-list-b");
      ok(await report("report-list-a", { text: "first" }));
      ok(await report("report-list-b", { text: "second" }));
      ok(await report("report-list-a", { reason: "other", text: "third", email: null }));
      const listed = (await openReports(db, 1000)).rows.filter((r) => r.pageId === a.page.id || r.pageId === b.page.id);
      expect(listed.map((r) => [r.handle, r.open, r.latest.text, r.latest.email])).toEqual([["report-list-a", 2, "third", null], ["report-list-b", 1, "second", "ana@example.com"]]);
      ok(await takePageDown(db, { pageId: b.page.id, by: "admin", adminId: admin.id, reason: "spam" }));
      ok(await takePageDown(db, { pageId: a.page.id, by: "check", revision: a.live.id, links: LINKS }));
      const down = (await pagesTakenDown(db, 1000)).rows.filter((p) => p.pageId === a.page.id || p.pageId === b.page.id);
      expect(down).toEqual([
        { pageId: a.page.id, handle: "report-list-a", takenDown: { by: "check", at: expect.any(Date), links: LINKS } },
        { pageId: b.page.id, handle: "report-list-b", takenDown: { by: "admin", at: expect.any(Date), reason: "spam" } },
      ]);
      // allowed again, a page is off the list
      ok(await allowPublishing(db, { pageId: b.page.id, adminId: admin.id }));
      expect((await pagesTakenDown(db, 1000)).rows.some((p) => p.pageId === b.page.id)).toBe(false);
      // a page held with no address (never published, as the admin's take-down of a page not live
      // holds it) has nothing to show there, and is left out
      const nameless = await draftPage();
      ok(await takePageDown(db, { pageId: nameless.page.id, by: "admin", adminId: admin.id, reason: "spam" }));
      expect([(await getPageByUser(db, nameless.user.id))!.takenDown?.by, (await pagesTakenDown(db, 1000)).rows.some((p) => p.pageId === nameless.page.id)]).toEqual(["admin", false]);
    });

    test("each of /admin's lists cut: the latest so many, a page a row however many reports it has, with how many the whole list holds; asked for more than there are, all of them; one question to the database each, which asks for no more rows than are shown", async () => {
      const admin = await person();
      const was = { open: (await openReports(db, 1)).total, down: (await pagesTakenDown(db, 1)).total };
      const all = await Promise.all(["report-cut-a", "report-cut-b", "report-cut-c", "report-cut-d"].map((h) => live(h)));
      for (const h of ["report-cut-a", "report-cut-b", "report-cut-c", "report-cut-d", "report-cut-b"]) ok(await report(h));
      const said: { query: string; params: unknown[] }[] = [];
      const logged = drizzle({ client: db.$client, logger: { logQuery: (query, params) => { said.push({ query, params }); } } }) as Database;
      const cut = await openReports(logged, 3);
      expect([cut.total, cut.rows.map((r) => [r.handle, r.open])]).toEqual([was.open + 4, [["report-cut-b", 2], ["report-cut-d", 1], ["report-cut-c", 1]]]);
      const whole = await openReports(db, was.open + 40);
      expect([whole.total, whole.rows.length, new Set(whole.rows.map((r) => r.pageId)).size]).toEqual([was.open + 4, was.open + 4, was.open + 4]);
      expect(whole.rows.slice(0, 3)).toEqual(cut.rows);
      for (const p of all) ok(await takePageDown(db, { pageId: p.page.id, by: "admin", adminId: admin.id, reason: "spam" }));
      const down = await pagesTakenDown(logged, 3), everyone = await pagesTakenDown(db, was.down + 40);
      expect([down.total, down.rows.map((r) => r.handle)]).toEqual([was.down + 4, ["report-cut-d", "report-cut-c", "report-cut-b"]]);
      expect([everyone.total, everyone.rows.length, everyone.rows.slice(0, 3)]).toEqual([was.down + 4, was.down + 4, down.rows]);
      expect((await openReports(db, 20)).total).toBe(was.open);
      expect(said.map((q) => [/ limit \$\d+/.test(q.query), q.params.at(-1)])).toEqual([[true, 3], [true, 3]]);
    });

    test("a list with nothing in it: no rows, and none in all", async () => {
      await db.transaction(async (tx) => {
        await tx.execute(sql`update reports set closed_at = now(), closed_as = 'dismissed', email = null where closed_at is null`);
        await tx.execute(sql`update pages set taken_down = null`);
        expect([await openReports(tx, 20), await pagesTakenDown(tx, 20)]).toEqual([{ rows: [], total: 0 }, { rows: [], total: 0 }]);
        tx.rollback();
      }).catch((e: Error) => { if (e.constructor.name !== "TransactionRollbackError") throw e; });
    });

    test("a page's reports go with it", async () => {
      const pia = await live("report-gone");
      ok(await report("report-gone"));
      await db.delete(users).where(eq(users.id, pia.user.id));
      expect(await kept(pia.page.id)).toEqual([]);
    });
  });

  describe("audit log", () => {
    test("an entry is written, and outlives the account it names", async () => {
      const { user, page } = await pageFor("audited");
      const entry = await writeAudit(db, { userId: user.id, action: "handle.change", target: `page:${page.id}`, meta: { from: "x", to: "audited" } });
      expect(entry).toEqual({ id: expect.any(Number), userId: user.id, action: "handle.change", target: `page:${page.id}`, meta: { from: "x", to: "audited" }, createdAt: expect.any(Date) });
      const system = await writeAudit(db, { userId: null, action: "handles.seed", target: "handles_reserved" });
      expect(system.id).toBeGreaterThan(entry.id);
      expect(system.meta).toEqual({});

      await db.delete(users).where(eq(users.id, user.id));
      const [kept] = await db.select().from(auditLog).where(eq(auditLog.id, entry.id));
      expect(kept).toEqual({ ...entry, userId: null });
      // the page went with the account
      expect(await getPageByHandle(db, "audited")).toBeNull();
    });
  });

  describe("test databases", () => {
    test("one left behind by a run that was cut short is removed by the next run; a recent one is left alone", async () => {
      const client = db.$client;
      const hour = 60 * 60 * 1000;
      const old = `scena_test_${Date.now() - 2 * hour}_leftbehind`, recent = `scena_test_${Date.now()}_alongside`;
      const names = async () => [...await client<{ name: string }[]>`select datname as name from pg_database where starts_with(datname, 'scena_test_') union all select rolname from pg_roles where starts_with(rolname, 'scena_test_')`].map((r) => r.name);
      for (const name of [old, recent]) {
        await client`create database ${client(name)}`;
        await client`create role ${client(`${name}_outsider`)} nologin`;
      }
      const next = await createTestDatabase(); // what the next run does first
      try {
        const left = await names();
        expect(left).not.toContain(old);
        expect(left).not.toContain(`${old}_outsider`);
        expect(left).toEqual(expect.arrayContaining([recent, `${recent}_outsider`]));
      } finally {
        await next.drop();
        await client`drop database if exists ${client(recent)} with (force)`;
        await client`drop role if exists ${client(`${recent}_outsider`)}`;
      }
    }, 60_000);
  });

  describe("each day's counts of a page (stats.ts; docs/adr/0018-nightly-rollup.md)", () => {
    const D1 = "2026-12-07", D2 = "2026-12-08";
    /** A page published once, with an address. */
    async function publishedPage(handle: string) {
      const { user, page } = await pageFor(handle);
      ok(await publishPage(db, { pageId: page.id, userId: user.id, revision: page.draftRevision, made: made(), badge: false }));
      return page.id;
    }
    const countsOf = (pageId: string) => rows<{ day: string; slot: string; device: string; referrer: string; count: number }>(
      sql`select day::text, slot_id as slot, device, referrer_host as referrer, count::int from page_stats_daily where page_id = ${pageId} order by day, slot_id, device, referrer_host`);
    const view = (pageId: string, referrerHost: string, count: number, device = "phone") => ({ pageId, slotId: "", device, referrerHost, count });
    const click = (pageId: string, slotId: string, count: number) => ({ pageId, slotId, device: "", referrerHost: "", count });

    test("a day's counts are set, never added to: set again, the same; set with less, a row no longer found is gone; another day's rows, and a page not named, untouched", async () => {
      const a = await publishedPage("counts-a"), b = await publishedPage("counts-b");
      const day1 = [view(a, "l.instagram.com", 12), view(a, OTHERS, 3, "wider"), click(a, "shop", 5), view(b, "", 7, "tablet")];
      expect(await setDayCounts(db, { day: D1, pageIds: [a, b], rows: day1 })).toBe(4);
      await setDayCounts(db, { day: D2, pageIds: [a], rows: [click(a, OTHERS, 2)] });
      const once = { a: await countsOf(a), b: await countsOf(b) };
      expect(once.a).toEqual([
        { day: D1, slot: "", device: "phone", referrer: "l.instagram.com", count: 12 }, { day: D1, slot: "", device: "wider", referrer: OTHERS, count: 3 },
        { day: D1, slot: "shop", device: "", referrer: "", count: 5 }, { day: D2, slot: OTHERS, device: "", referrer: "", count: 2 },
      ]);
      // counted again from the same points: the same, not twice as much
      await setDayCounts(db, { day: D1, pageIds: [a, b], rows: day1 });
      expect({ a: await countsOf(a), b: await countsOf(b) }).toEqual(once);
      // counted again and the referrer's views are not found now: that row is gone; the other day and the page not named stay
      await setDayCounts(db, { day: D1, pageIds: [a], rows: [click(a, "shop", 6)] });
      expect(await countsOf(a)).toEqual([{ day: D1, slot: "shop", device: "", referrer: "", count: 6 }, { day: D2, slot: OTHERS, device: "", referrer: "", count: 2 }]);
      expect(await countsOf(b)).toEqual(once.b);
      // nothing found for the page that day: none of its rows of that day left
      await setDayCounts(db, { day: D1, pageIds: [a], rows: [] });
      expect((await countsOf(a)).map((r) => r.day)).toEqual([D2]);
    });

    test("only pages that exist: a row of a page not named, of an id no page has, or of a page deleted since, is kept nowhere; an id that is not one is passed over; a page's rows go with it", async () => {
      const a = await publishedPage("counts-there"), gone = await publishedPage("counts-gone"), nobody = randomUUID();
      await db.delete(pages).where(eq(pages.id, gone));
      expect(await setDayCounts(db, { day: D1, pageIds: [a, gone, nobody, "not-an-id"], rows: [view(a, "", 1), view(gone, "", 2), view(nobody, "", 3), view(randomUUID(), "", 4)] })).toBe(1);
      expect(await rows(sql`select page_id from page_stats_daily where page_id in (${gone}, ${nobody})`)).toEqual([]);
      expect(await countsOf(a)).toHaveLength(1);
      expect(await setDayCounts(db, { day: D1, pageIds: ["not-an-id"], rows: [] })).toBe(0);
      await db.delete(pages).where(eq(pages.id, a));
      expect(await countsOf(a)).toEqual([]);
    });

    test("two counts of one day at once (a run delivered twice, or the day named by hand during the night's run): both go through, one after the other, and the day holds what one count sets", async () => {
      const a = await publishedPage("counts-twice"), b = await publishedPage("counts-twice-b");
      // enough rows that the two transactions are under way together
      const day = [...Array.from({ length: 1500 }, (_, i) => view(a, `r${i}.example`, 1)), click(b, "shop", 1)];
      for (let round = 0; round < 3; round++) {
        const both = await Promise.allSettled([setDayCounts(db, { day: D2, pageIds: [a, b], rows: day }), setDayCounts(db, { day: D2, pageIds: [a, b], rows: day })]);
        expect(both.map((r) => (r.status === "fulfilled" ? r.value : serverError(r.reason)?.message ?? String(r.reason))), `round ${round}`).toEqual([1501, 1501]);
        const [held] = await rows<{ n: number; sum: number }>(sql`select count(*)::int as n, sum(count)::int as sum from page_stats_daily where day = ${D2} and page_id in (${a}, ${b})`);
        expect([held!.n, held!.sum]).toEqual([1501, 1501]);
      }
    });

    test("the database's rules: a count of one at least; a click with no device and no referrer", async () => {
      const a = await publishedPage("counts-rules");
      expect(await refusal(setDayCounts(db, { day: D1, pageIds: [a], rows: [view(a, "", 0)] }))).toMatch(/page_stats_daily_count_rule/);
      expect(await refusal(setDayCounts(db, { day: D1, pageIds: [a], rows: [{ pageId: a, slotId: "shop", device: "phone", referrerHost: "", count: 1 }] }))).toMatch(/page_stats_daily_click_rule/);
      expect(await refusal(setDayCounts(db, { day: D1, pageIds: [a], rows: [{ pageId: a, slotId: "shop", device: "", referrerHost: "x.example", count: 1 }] }))).toMatch(/page_stats_daily_click_rule/);
      // a refused write writes nothing, and leaves what was there
      await setDayCounts(db, { day: D1, pageIds: [a], rows: [view(a, "", 2)] });
      await refusal(setDayCounts(db, { day: D1, pageIds: [a], rows: [view(a, "x.example", 3), view(a, "", 0)] }));
      expect(await countsOf(a)).toEqual([{ day: D1, slot: "", device: "phone", referrer: "", count: 2 }]);
    });

    test("what the stats page reads: a page's views and clicks of each day of a span, both ends in; its clicks by link, or its views by referrer or by device, the largest first and no more than asked, the rest kept as it is; whether any count of it is kept; another page's never", async () => {
      const a = await publishedPage("counts-read"), b = await publishedPage("counts-read-b");
      await setDayCounts(db, { day: "2026-12-06", pageIds: [a, b], rows: [view(a, "l.instagram.com", 9), view(a, "", 2, "tablet"), click(a, "shop", 4), view(b, "t.co", 50)] });
      await setDayCounts(db, { day: D1, pageIds: [a], rows: [view(a, "l.instagram.com", 3), view(a, OTHERS, 5, "wider"), click(a, "shop", 1), click(a, OTHERS, 2)] });
      await setDayCounts(db, { day: D2, pageIds: [a], rows: [view(a, "t.co", 7)] });
      expect(await countsByDay(db, a, "2026-12-06", D1)).toEqual([{ day: "2026-12-06", views: 11, clicks: 4 }, { day: D1, views: 8, clicks: 3 }]);
      expect(await countsByDay(db, a, D2, D2)).toEqual([{ day: D2, views: 7, clicks: 0 }]);
      expect(await countsBy(db, a, "2026-12-06", D2, "link", 10)).toEqual([{ key: "shop", count: 5 }, { key: OTHERS, count: 2 }]);
      expect(await countsBy(db, a, "2026-12-06", D2, "referrer", 10)).toEqual([{ key: "l.instagram.com", count: 12 }, { key: "t.co", count: 7 }, { key: OTHERS, count: 5 }, { key: "", count: 2 }]);
      expect(await countsBy(db, a, "2026-12-06", D2, "referrer", 2)).toEqual([{ key: "l.instagram.com", count: 12 }, { key: "t.co", count: 7 }]);
      expect(await countsBy(db, a, D1, D1, "device", 10)).toEqual([{ key: "wider", count: 5 }, { key: "phone", count: 3 }]);
      expect([await hasCounts(db, a), await hasCounts(db, (await pageFor("counts-none")).page.id)]).toEqual([true, false]);
      expect(await countsByDay(db, b, "2026-12-06", D2)).toEqual([{ day: "2026-12-06", views: 50, clicks: 0 }]);
    });

    test("the pages that could have counts are every page ever published, unpublished or taken down since included, and no page never published; the days counted, noted once each", async () => {
      const live = await publishedPage("counts-live"), off = await publishedPage("counts-off"), never = (await pageFor("counts-never")).page.id;
      const [offPage] = await db.select().from(pages).where(eq(pages.id, off));
      ok(await unpublishPage(db, { pageId: off, userId: offPage!.userId }));
      const counted = await pagesCounted(db);
      expect([counted.includes(live), counted.includes(off), counted.includes(never)]).toEqual([true, true, false]);
      expect(counted).toEqual([...counted].sort());
      await noteDayCounted(db, "2025-11-30");
      await noteDayCounted(db, "2025-12-02");
      await noteDayCounted(db, "2025-12-02");
      expect(await daysCounted(db, "2025-12-01", "2025-12-31")).toEqual(["2025-12-02"]);
      expect(await daysCounted(db, "2025-11-01", "2025-12-31")).toEqual(["2025-11-30", "2025-12-02"]);
    });
  });

  describe("row-level security", () => {
    test("is on in every table of the public schema", async () => {
      const tables = await rows<{ name: string; on: boolean }>(sql`select relname as name, relrowsecurity as on from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`);
      expect(tables.map((r) => r.name)).toEqual(TABLES);
      expect(tables.filter((r) => !r.on)).toEqual([]);
    });

    test("a role that is not the owner reads nothing and writes nothing", async () => {
      const { user, page } = await pageFor("private-page");
      await writeAudit(db, { userId: user.id, action: "page.create", target: `page:${page.id}` });
      expect((await publishPage(db, { pageId: page.id, userId: user.id, revision: page.draftRevision, made: made(), badge: false })).ok).toBe(true);
      expect(await takePublishTurn(db, user.id)).toBe(true);
      await db.insert(reports).values({ pageId: page.id, reason: "other", text: "", email: "someone@example.com" });
      await db.insert(handlesHeld).values({ handle: "private-held", heldUntil: new Date(Date.now() + 60_000) });
      await setDayCounts(db, { day: "2026-12-07", pageIds: [page.id], rows: [{ pageId: page.id, slotId: "", device: "phone", referrerHost: "", count: 1 }] });
      await noteDayCounted(db, "2026-12-07");
      await noteSubscription(db, user.id, { customer: "cus_Private1", subscription: "sub_Private1", plan: "pro", every: "year", status: "active", paidUntil: new Date(Date.now() + 60_000), cancelling: false }, { event: "evt_Private1" });
      expect((await connectDomain(db, { pageId: page.id, userId: user.id, hostname: "links.private-page.com", at: { cloudflareId: "cf-private", status: "pending", sslStatus: "pending_validation" } })).ok).toBe(true);
      expect(await claimQuestion(db, { userId: user.id, keySha256: "c".repeat(64) })).toBe(true);
      expect(await claimEmail(db, { userId: user.id, kind: "live", keySha256: null })).toBe(true);
      await db.insert(replacedFiles).values({ revisionId: (await getPageByUser(db, user.id))!.publishedRevisionId! });
      for (const table of TABLES) {
        const [{ n }] = await rows<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)}`) as [{ n: number }];
        expect(n, `rows in ${table}, as the owner`).toBeGreaterThan(0);
      }

      // Supabase's anon and authenticated roles hold these privileges on every table in public;
      // row-level security is what stops them. The outsider gets the same.
      const role = sql.identifier(t.role);
      await db.execute(sql`grant usage on schema public to ${role}`);
      await db.execute(sql`grant select, insert, update, delete on all tables in schema public to ${role}`);
      await db.execute(sql`grant usage on all sequences in schema public to ${role}`);

      const UNDO = new Error("undo");
      async function asOutsider<T>(work: (tx: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<T>): Promise<T> {
        let out: T | undefined;
        try {
          await db.transaction(async (tx) => {
            await tx.execute(sql`set local role ${role}`);
            out = await work(tx);
            throw UNDO;
          });
        } catch (e) {
          if (e !== UNDO) throw e;
        }
        return out as T;
      }

      // reads: every table looks empty
      expect(await asOutsider(async (tx) => ({
        users: await tx.select().from(users),
        pages: await tx.select().from(pages),
        handlesReserved: await tx.select().from(handlesReserved),
        auditLog: await tx.select().from(auditLog),
        activationSteps: await tx.select().from(activationSteps),
        pageRevisions: await tx.select().from(pageRevisions),
        turns: await tx.select().from(turns),
        reports: await tx.select().from(reports),
        handlesHeld: await tx.select().from(handlesHeld),
        pageStatsDaily: await tx.select().from(pageStatsDaily),
        pageStatsDays: await tx.select().from(pageStatsDays),
        subscriptions: await tx.select().from(subscriptions),
        domains: await tx.select().from(domains),
        replacedFiles: await tx.select().from(replacedFiles),
      }))).toEqual({ users: [], pages: [], handlesReserved: [], auditLog: [], activationSteps: [], pageRevisions: [], turns: [], reports: [], handlesHeld: [], pageStatsDaily: [], pageStatsDays: [], subscriptions: [], domains: [], replacedFiles: [] });

      // changes: nothing to change
      expect(await asOutsider(async (tx) => [
        await tx.update(users).set({ displayName: "taken over" }).returning({ id: users.id }),
        await tx.update(pages).set({ handle: "taken-over" }).returning({ id: pages.id }),
        await tx.update(auditLog).set({ action: "forged" }).returning({ id: auditLog.id }),
        await tx.delete(handlesReserved).returning({ handle: handlesReserved.handle }),
        await tx.delete(pages).returning({ id: pages.id }),
        await tx.delete(users).returning({ id: users.id }),
        await tx.delete(auditLog).returning({ id: auditLog.id }),
        await tx.update(activationSteps).set({ step: "published" }).returning({ visitor: activationSteps.visitor }),
        await tx.delete(activationSteps).returning({ visitor: activationSteps.visitor }),
        await tx.update(pageRevisions).set({ sceneId: "forged" }).returning({ id: pageRevisions.id }),
        await tx.delete(pageRevisions).returning({ id: pageRevisions.id }),
        await tx.delete(turns).returning({ id: turns.id }),
        await tx.update(reports).set({ email: "taken@example.com" }).returning({ id: reports.id }),
        await tx.delete(reports).returning({ id: reports.id }),
        await tx.update(handlesHeld).set({ heldUntil: new Date(0) }).returning({ handle: handlesHeld.handle }),
        await tx.delete(handlesHeld).returning({ handle: handlesHeld.handle }),
        await tx.update(pageStatsDaily).set({ count: 1_000_000 }).returning({ day: pageStatsDaily.day }),
        await tx.delete(pageStatsDaily).returning({ day: pageStatsDaily.day }),
        await tx.delete(pageStatsDays).returning({ day: pageStatsDays.day }),
        await tx.update(domains).set({ heldUntil: new Date(0) }).returning({ hostname: domains.hostname }),
        await tx.delete(domains).returning({ hostname: domains.hostname }),
        await tx.delete(replacedFiles).returning({ id: replacedFiles.revisionId }),
      ])).toEqual([[], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], []]);

      // inserts: refused by the row-level security check, not by a missing privilege
      const refusedBySecurity = /new row violates row-level security policy/;
      expect(await refusal(asOutsider((tx) => tx.insert(users).values({ id: randomUUID(), email: "intruder@example.com" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(pages).values({ userId: user.id, handle: "intruder", draft: checked() })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(handlesReserved).values({ handle: "intruder" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(auditLog).values({ action: "forged", target: "nothing" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(activationSteps).values({ visitor: randomUUID(), step: "opened" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(pageRevisions).values({ pageId: page.id, number: 99, sceneId: "desk", sceneVersion: "1.0.0", document: checked(), publishedBy: user.id, htmlSha256: made().htmlSha256 })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(turns).values({ userId: user.id, kind: "publish" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(reports).values({ pageId: page.id, reason: "other", text: "" })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(handlesHeld).values({ handle: "intruder", heldUntil: new Date() })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(domains).values({ hostname: "intruder.com", heldUntil: new Date() })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(replacedFiles).values({ revisionId: randomUUID() })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(pageStatsDaily).values({ pageId: page.id, day: "2026-12-08", slotId: "", device: "phone", referrerHost: "intruder.example", count: 1 })))).toMatch(refusedBySecurity);
      expect(await refusal(asOutsider((tx) => tx.insert(pageStatsDays).values({ day: "2026-12-08" })))).toMatch(refusedBySecurity);

      // and the owner still sees everything it had
      expect((await getPageByUser(db, user.id))!.handle).toBe("private-page");
    });
  });
});
