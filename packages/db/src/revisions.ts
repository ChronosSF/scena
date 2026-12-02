// A page's published revisions (plan §2.4, §5, §6.1): publishing writes the draft, as the account
// has it with the badge its plan gives it, into a revision of its own, which is never changed
// (migrations/0009), and points the page
// at it; unpublishing takes the pointer away and keeps the revision; "the version before" points
// the page back at the revision published before the live one. Each is one transaction that locks
// the page's row first, so two of them on one page take turns, and writes exactly one audit entry
// when it changes something. One that is asked for what is so already changes nothing, writes
// nothing and no entry, and says so (`changed: false`), as a change of address to the address the
// page has does (pages.ts). A refusal writes nothing either.
//
// Like the other writes, each takes the signed-in person's id as well as the page's, and touches
// the page only when it is theirs. Each also tells the edge what the page's address shows now,
// inside its transaction (pages.ts, TellEdge), whether it changed anything or not.
// docs/adr/0011-page-revisions.md, docs/adr/0014-publish-pipeline.md

import { and, desc, eq, lt, max, sql } from "drizzle-orm";
import { migrate, type PageDocument } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { notFound, type Page, type PageStatus, type TellEdge } from "./pages.ts";
import { isUuid, refuse, type Refusal, type Result } from "./result.ts";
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
  /** The page document as the account had it when it was published, with the badge it was published with. */
  document: PageDocument;
  publishedAt: Date;
  /** The account that published it. */
  publishedBy: string;
  /** The SHA-256, in hex, of the page as it was uploaded; null only for a revision a development machine wrote before the pipeline. */
  htmlSha256: string | null;
}

/**
 * A revision made ready before it is written: its id, which names its file in storage, and the
 * SHA-256, in hex, of that file, rendered from the draft at the revision the person was looking
 * at and uploaded already. The row is written whole, with both.
 */
export interface Made {
  id: string;
  htmlSha256: string;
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
const MADE = "made: the revision's id, and its file's SHA-256 in hex";
const BADGE = "badge: whether the page carries the badge, true or false";

/** What publishPage answers a request whose draft revision is not one (a whole number from 1), before anything is asked: the pipeline answers it the same, before it asks anything outside. */
export const notARevision = (revision: unknown): Refusal | null => (Number.isSafeInteger(revision) && (revision as number) >= 1 ? null : refuse("invalid", REVISION));
const SHA256_HEX = /^[0-9a-f]{64}$/;

// A stored document is brought up to the current schema as it is read, as a draft is (pages.ts).
const toRevision = (row: typeof pageRevisions.$inferSelect): Revision => ({
  id: row.id, number: row.number, sceneId: row.sceneId, sceneVersion: row.sceneVersion,
  document: migrate(row.document, "page"), publishedAt: row.publishedAt, publishedBy: row.publishedBy, htmlSha256: row.htmlSha256,
});

/** The person's page's row, locked until the transaction ends. */
async function lockPage(tx: Tx, input: { pageId: string; userId: string }) {
  const [locked] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.id, input.pageId), eq(pages.userId, input.userId))).for("update");
  if (!locked) return null;
  // Read in a statement of its own, once the lock is held: a statement that waited for the lock
  // sees the page as the write before it left it, but not the revision that write made.
  const [row] = await tx.select({
    id: pages.id, handle: pages.handle, previousHandle: pages.previousHandle, handleChangedAt: pages.handleChangedAt,
    draft: pages.draft, draftRevision: pages.draftRevision, status: pages.status, publishedRevisionId: pages.publishedRevisionId,
    liveNumber: pageRevisions.number,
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
 * Publishes the person's page: its draft, as the account has it, at the page's own address and with
 * the badge `badge`, becomes a new revision, and the page points at it. `revision` is the draft revision the person was looking
 * at: when the draft is at another (saved since from another tab or device, or a save of this
 * tab's not taken yet), nothing is published and the answer is `moved`, so that no draft other than
 * the one the person saw is ever published. A page with no address cannot be published
 * (`no-address`). A page whose live revision has that document already changes nothing.
 *
 * `badge` is the account's plan's, never the draft's (the web app's rule, publishing/rules.ts,
 * asPublished): the draft keeps what the studio sent, and the revision, which says what the
 * address serves, has the badge the page was rendered with. So the draft as this publish would
 * write it is what is compared with the live revision: a draft that differs from it by the badge
 * alone changes nothing, and one whose badge the plan would change is a change. Its handle is the
 * page's own, as the pipeline renders and compares it (asPublished), whatever handle a stored draft
 * carries: what is uploaded, what the pipeline compares and what this writes and compares are one
 * document.
 *
 * Steps 3 and 7 of the publish pipeline (plan §6.1). The pipeline renders the draft at `revision`
 * and uploads it before this transaction, under an id it makes (`made`), so that the page's row
 * is not held while it does: the row is written whole with that id and the file's hash. `made` is
 * null when the pipeline found the draft live already and made nothing; should another tab have
 * changed what is live in between, there is nothing to write, and this throws, writing nothing.
 * `tell` is told what the address shows now, the live revision, whether this changed it or not
 * (TellEdge). docs/adr/0014-publish-pipeline.md
 */
export async function publishPage(db: Database, input: { pageId: string; userId: string; revision: number; made: Made | null; badge: boolean }, tell?: TellEdge): Promise<Published> {
  const bad = notARevision(input.revision);
  if (bad) return bad;
  if (input.made !== null && !(isUuid(input.made?.id) && SHA256_HEX.test(String(input.made?.htmlSha256)))) return refuse("invalid", MADE);
  if (typeof input.badge !== "boolean") return refuse("invalid", BADGE);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.draftRevision !== input.revision) return refuse("moved", `revision: the draft is at ${page.draftRevision} now, not ${input.revision}; nothing was published`);
    if (page.handle === null) return refuse("no-address", "handle: the page has no address yet, so it cannot be published");
    const document = { ...page.draft, handle: page.handle, badge: input.badge };
    // jsonb's own equality, which no order of keys changes
    const [live] = page.publishedRevisionId === null ? [] : await tx.select({ same: sql<boolean>`${pageRevisions.document} = ${JSON.stringify(document)}::jsonb` })
      .from(pageRevisions).where(eq(pageRevisions.id, page.publishedRevisionId));
    if (live?.same) {
      await tell?.(page);
      return { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) };
    }
    if (input.made === null) throw new Error("The draft is not what is live, and no revision of it was made ready; nothing was published.");
    // the row is locked, so no other publish of this page can take this number
    const [last] = await tx.select({ number: max(pageRevisions.number) }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id));
    const [made] = await tx.insert(pageRevisions).values({
      id: input.made.id, pageId: page.id, number: (last?.number ?? 0) + 1, sceneId: page.draft.scene.id, sceneVersion: page.draft.scene.version, document,
      publishedBy: input.userId, htmlSha256: input.made.htmlSha256,
    }).returning({ id: pageRevisions.id, number: pageRevisions.number });
    await tx.update(pages).set({ publishedRevisionId: made!.id, status: "published" }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.publish", target: `page:${page.id}`, meta: { revision: made!.id, number: made!.number } });
    await tell?.({ ...page, publishedRevisionId: made!.id, status: "published" });
    return { ok: true, changed: true, publication: await publicationOf(tx, { id: page.id, userId: input.userId, status: "published", publishedRevisionId: made!.id }) };
  });
}

/**
 * Takes the person's page down: the pointer goes, the revisions stay, and the address stays the
 * page's (a page that was published is never released, handles.ts). The draft is not touched. A
 * page that is not published changes nothing, and one never published stays 'draft'. `tell` is
 * told that the address shows no revision, whether this took it away or not (TellEdge).
 */
export async function unpublishPage(db: Database, input: { pageId: string; userId: string }, tell?: TellEdge): Promise<Published> {
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId === null) {
      await tell?.(page);
      return { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) };
    }
    await tx.update(pages).set({ publishedRevisionId: null, status: "unpublished" }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.unpublish", target: `page:${page.id}`, meta: { revision: page.publishedRevisionId } });
    await tell?.({ ...page, publishedRevisionId: null, status: "unpublished" });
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
 * version before. The draft is not touched. `tell` is told what the address shows now, when this
 * pointed it back and when it found it pointed back already (TellEdge); a refusal tells nothing.
 */
export async function publishVersionBefore(db: Database, input: { pageId: string; userId: string; from: string }, tell?: TellEdge): Promise<Published> {
  if (!isUuid(input.from)) return refuse("invalid", FROM);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId !== input.from) {
      // the request made twice: the page shows the version before `from` already
      const [asked] = await tx.select({ number: pageRevisions.number }).from(pageRevisions).where(and(eq(pageRevisions.id, input.from), eq(pageRevisions.pageId, page.id)));
      const done = !!asked && page.publishedRevisionId !== null && (await revisionBefore(tx, page.id, asked.number))?.id === page.publishedRevisionId;
      if (!done) return refuse("moved", "from: another revision is live now, or none; nothing was changed");
      await tell?.(page);
      return { ok: true, changed: false, publication: await publicationOf(tx, { ...page, userId: input.userId }) };
    }
    const target = await revisionBefore(tx, page.id, page.liveNumber!);
    if (!target) return refuse("no-earlier", "from: no revision was published before this one");
    await tx.update(pages).set({ publishedRevisionId: target.id }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.publish-before", target: `page:${page.id}`, meta: { from: input.from, to: target.id } });
    await tell?.({ ...page, publishedRevisionId: target.id, status: "published" });
    return { ok: true, changed: true, publication: await publicationOf(tx, { id: page.id, userId: input.userId, status: "published", publishedRevisionId: target.id }) };
  });
}
