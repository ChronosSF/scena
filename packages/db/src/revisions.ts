// A page's published revisions (plan §2.4, §5, §6.1): publishing writes the draft, as the account
// has it, into a revision of its own, which is never changed (migrations/0009), and points the page
// at it; unpublishing takes the pointer away and keeps the revision; "the version before" points
// the page back at the revision published before the live one. Each is one transaction that locks
// the page's row first, so two of them on one page take turns, and writes exactly one audit entry
// when it changes something. One that is asked for what is so already changes nothing, writes
// nothing and no entry, and says so (`changed: false`), as a change of address to the address the
// page has does (pages.ts). A refusal writes nothing either.
//
// Like the other writes, each takes the signed-in person's id as well as the page's, and touches
// the page only when it is theirs. docs/adr/0011-page-revisions.md

import { and, desc, eq, lt, max, sql } from "drizzle-orm";
import { migrate, type PageDocument } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { notFound, type Page, type PageStatus } from "./pages.ts";
import { isUuid, refuse, type Result } from "./result.ts";
import { pageRevisions, pages } from "./schema.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** What a page showed at its address once: a published revision. */
export interface Revision {
  id: string;
  /** 1 for the page's first publish, one more with each. */
  number: number;
  /** The scene the page is on, as its document pins it. */
  sceneId: string;
  sceneVersion: string;
  /** The page document as the account had it when it was published. */
  document: PageDocument;
  publishedAt: Date;
  /** The account that published it. */
  publishedBy: string;
}

/** What is published of a page. */
export interface Publication {
  status: PageStatus;
  /** The revision live at the page's address, or null while none is. */
  live: Revision | null;
  /**
   * The revision published before the live one, by number, which publishVersionBefore points
   * the page back at; null when there is none, or none is live.
   */
  before: { id: string; number: number; publishedAt: Date } | null;
}

/** The answer of each operation: whether it changed anything, and what is published now. */
export type Published = Result<{ changed: boolean; publication: Publication }>;

const REVISION = "revision: the draft revision the person was looking at, a whole number";
const FROM = "from: the revision the person saw live, an id";

// A stored document is brought up to the current schema as it is read, as a draft is (pages.ts).
const toRevision = (row: typeof pageRevisions.$inferSelect): Revision => ({
  id: row.id, number: row.number, sceneId: row.sceneId, sceneVersion: row.sceneVersion,
  document: migrate(row.document, "page"), publishedAt: row.publishedAt, publishedBy: row.publishedBy,
});

/** The person's page's row, locked until the transaction ends, with whether its live revision has its draft's document. */
async function lockPage(tx: Tx, input: { pageId: string; userId: string }) {
  const [locked] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.id, input.pageId), eq(pages.userId, input.userId))).for("update");
  if (!locked) return null;
  // Read in a statement of its own, once the lock is held: a statement that waited for the lock
  // sees the page as the write before it left it, but not the revision that write made.
  const [row] = await tx.select({
    id: pages.id, handle: pages.handle, draft: pages.draft, draftRevision: pages.draftRevision, status: pages.status, publishedRevisionId: pages.publishedRevisionId,
    liveNumber: pageRevisions.number,
    // jsonb's own equality, which no order of keys changes
    showsDraft: sql<boolean>`coalesce(${pageRevisions.document} = ${pages.draft}, false)`,
  }).from(pages)
    .leftJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .where(eq(pages.id, locked.id));
  return row!;
}

/** The revision published just before the one numbered `number`, or null. */
async function revisionBefore(db: Pick<Database, "select">, pageId: string, number: number) {
  const [row] = await db.select({ id: pageRevisions.id, number: pageRevisions.number, publishedAt: pageRevisions.publishedAt }).from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, pageId), lt(pageRevisions.number, number))).orderBy(desc(pageRevisions.number)).limit(1);
  return row ?? null;
}

/**
 * What is published of a page, from its row as the caller has just read it (getPageByUser, or the
 * row an operation has locked): its status, and the revision it names with the one before. While
 * the row names none, which is every page until it is first published, the database is not asked.
 * Otherwise one statement reads the live revision, still only of the page's owner, and one more the
 * revision before it.
 */
export async function publicationOf(db: Pick<Database, "select">, page: Pick<Page, "id" | "userId" | "status" | "publishedRevisionId">): Promise<Publication> {
  if (page.publishedRevisionId === null) return { status: page.status, live: null, before: null };
  const [row] = await db.select({ live: pageRevisions }).from(pageRevisions)
    .innerJoin(pages, eq(pages.id, pageRevisions.pageId))
    .where(and(eq(pageRevisions.id, page.publishedRevisionId), eq(pages.id, page.id), eq(pages.userId, page.userId)));
  const live = row ? toRevision(row.live) : null;
  return { status: page.status, live, before: live ? await revisionBefore(db, page.id, live.number) : null };
}

/**
 * Publishes the person's page: its draft, as the account has it, becomes a new revision, and the
 * page points at it. `revision` is the draft revision the person was looking at: when the draft is
 * at another (saved since from another tab or device, or a save of this tab's not taken yet),
 * nothing is published and the answer is `moved`, so that no draft other than the one the person
 * saw is ever published. A page with no address cannot be published (`no-address`). A page whose
 * live revision has the draft's document already changes nothing.
 *
 * Steps 3 and 7 of the publish pipeline (plan §6.1), which milestone M2's item 10 calls. What it
 * needs of this function: a revision row is written whole, since it can never be filled in later,
 * so whatever the pipeline records of it (the HTML's hash, the files' keys) must be known as the
 * row is inserted. Whether the rendering and upload run inside this transaction, or before it with
 * an id made beforehand, is item 10's to decide (docs/adr/0011-page-revisions.md, Open questions).
 */
export async function publishPage(db: Database, input: { pageId: string; userId: string; revision: number }): Promise<Published> {
  if (!(Number.isSafeInteger(input.revision) && input.revision >= 1)) return refuse("invalid", REVISION);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.draftRevision !== input.revision) return refuse("moved", `revision: the draft is at ${page.draftRevision} now, not ${input.revision}; nothing was published`);
    if (page.handle === null) return refuse("no-address", "handle: the page has no address yet, so it cannot be published");
    if (page.showsDraft) return { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) };
    // the row is locked, so no other publish of this page can take this number
    const [last] = await tx.select({ number: max(pageRevisions.number) }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id));
    const [made] = await tx.insert(pageRevisions).values({
      pageId: page.id, number: (last?.number ?? 0) + 1, sceneId: page.draft.scene.id, sceneVersion: page.draft.scene.version, document: page.draft, publishedBy: input.userId,
    }).returning({ id: pageRevisions.id, number: pageRevisions.number });
    await tx.update(pages).set({ publishedRevisionId: made!.id, status: "published" }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.publish", target: `page:${page.id}`, meta: { revision: made!.id, number: made!.number } });
    return { ok: true, changed: true, publication: await publicationOf(tx, { id: page.id, userId: input.userId, status: "published", publishedRevisionId: made!.id }) };
  });
}

/**
 * Takes the person's page down: the pointer goes, the revisions stay, and the address stays the
 * page's (a page that was published is never released, handles.ts). The draft is not touched. A
 * page that is not published changes nothing, and one never published stays 'draft'.
 */
export async function unpublishPage(db: Database, input: { pageId: string; userId: string }): Promise<Published> {
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId === null) return { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) };
    await tx.update(pages).set({ publishedRevisionId: null, status: "unpublished" }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.unpublish", target: `page:${page.id}`, meta: { revision: page.publishedRevisionId } });
    return { ok: true, changed: true, publication: await publicationOf(tx, { id: page.id, userId: input.userId, status: "unpublished", publishedRevisionId: null }) };
  });
}

/**
 * Points the person's page back at the revision published before the live one (plan §2.4,
 * "Revert republishes the previous revision"). `from` is the revision the person saw live: when
 * another is live (published, taken down or pointed back from another tab or device), nothing
 * changes and the answer is `moved`, since "the version before" would be another version than
 * the one they were shown. When the page already shows the version before `from`, the same
 * request made twice, it changes nothing. Asked again once that is live, it goes one further
 * back; with nothing before the live one, `no-earlier`. A page that is not published has no
 * version before. The draft is not touched.
 */
export async function publishVersionBefore(db: Database, input: { pageId: string; userId: string; from: string }): Promise<Published> {
  if (!isUuid(input.from)) return refuse("invalid", FROM);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId !== input.from) {
      // the request made twice: the page shows the version before `from` already
      const [asked] = await tx.select({ number: pageRevisions.number }).from(pageRevisions).where(and(eq(pageRevisions.id, input.from), eq(pageRevisions.pageId, page.id)));
      const done = !!asked && page.publishedRevisionId !== null && (await revisionBefore(tx, page.id, asked.number))?.id === page.publishedRevisionId;
      return done ? { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) } : refuse("moved", "from: another revision is live now, or none; nothing was changed");
    }
    const target = await revisionBefore(tx, page.id, page.liveNumber!);
    if (!target) return refuse("no-earlier", "from: no revision was published before this one");
    await tx.update(pages).set({ publishedRevisionId: target.id }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.publish-before", target: `page:${page.id}`, meta: { from: input.from, to: target.id } });
    return { ok: true, changed: true, publication: await publicationOf(tx, { id: page.id, userId: input.userId, status: "published", publishedRevisionId: target.id }) };
  });
}
