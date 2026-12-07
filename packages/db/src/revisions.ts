// A page's published revisions (plan §2.4, §5, §6.1): publishing writes the draft, as the account
// has it with the badge its plan gives it, into a revision of its own, which is never changed
// (migrations/0009), and points the page
// at it; unpublishing takes the pointer away and keeps the revision; "the version before" points
// the page back at the work the person published before the live one. Each is one transaction that locks
// the page's row first, so two of them on one page take turns, and writes exactly one audit entry
// when it changes something. One that is asked for what is so already changes nothing, writes
// nothing and no entry, and says so (`changed: false`), as a change of address to the address the
// page has does (pages.ts). A refusal writes nothing either.
//
// A page that is live is live at its address: its revision names that address in its tags, its
// badge's link and its link preview image. After a change of address, followAddress makes it so
// again, from the live work, as "the version before" does when the work it goes back to was
// published at another address. Neither renders anything: the pipeline renders and uploads first,
// and the transaction then writes what it made (Rendered), or answers what has to be rendered
// (`render`) and writes nothing. Such a revision is the same work as the one it was rendered from
// (`work`), so it is never a step of "the version before".
//
// Like the other writes, each takes the signed-in person's id as well as the page's, and touches
// the page only when it is theirs. Each also tells the edge what the page's address shows now,
// inside its transaction (pages.ts, TellEdge), whether it changed anything or not.
// docs/adr/0011-page-revisions.md, docs/adr/0014-publish-pipeline.md

import { and, desc, eq, lt, max, sql } from "drizzle-orm";
import { migrate, type PageDocument } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { withHandle, type CheckedDraft } from "./draft.ts";
import { notFound, type Page, type PageStatus, type TellEdge } from "./pages.ts";
import { isUuid, refuse, type Refusal, type Result } from "./result.ts";
import { pageRevisions, pages } from "./schema.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Pick<Database, "select">;

/** What a page showed at its address once: a published revision. */
export interface Revision {
  id: string;
  /** 1 for the page's first revision, one more with each. */
  number: number;
  /** Which of the person's publishes its work is: its own number, or for one rendered again or published again as the same work, that work's (schema.ts). */
  work: number;
  /** The scene the page is on, as its document pins it. */
  sceneId: string;
  sceneVersion: string;
  /** The page document as the account had it when it was published, with the badge it was published with, at the address it was rendered for. */
  document: PageDocument;
  /** When the person published it; for one rendered again at another address, when they published the work it renders. */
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

/**
 * A revision made ready from another of the page's (`of`), rendered again at the page's address
 * `handle` as the account publishes it there, with the badge `badge`, and uploaded already: what
 * followAddress and publishVersionBefore write when the database asked for it (`render`).
 */
export interface Rendered extends Made {
  of: string;
  handle: string;
  badge: boolean;
}

/** What is published of a page. */
export interface Publication {
  status: PageStatus;
  /** The revision live at the page's address, or null while none is. */
  live: Revision | null;
  /**
   * What "the version before" goes to (publishVersionBefore): the person's publish before the live
   * one's work, as a revision at the page's address if there is one, or the newest of that work,
   * which would be rendered there; null when there is none, or none is live.
   */
  before: { id: string; number: number; publishedAt: Date } | null;
}

/**
 * The answer of each operation: whether it changed anything, and what is published now. `render`,
 * when followAddress or publishVersionBefore found nothing at the page's address to point at and
 * was given nothing made: that revision has to be rendered at `handle` first; nothing was changed.
 */
export type Published = Result<{ changed: boolean; publication: Publication; render?: { revision: Revision; handle: string } }>;

const REVISION = "revision: the draft revision the person was looking at, a whole number";
const FROM = "from: the revision the person saw live, an id";
const MADE = "made: the revision's id, and its file's SHA-256 in hex";
const RENDERED = "made: the revision's id, its file's SHA-256 in hex, the revision it renders, the address it is rendered at, and its badge";
const BADGE = "badge: whether the page carries the badge, true or false";
const MOVED = "the page is not as it was when its revision was rendered: another revision is live, or it is at another address; nothing was changed";

/** What publishPage answers a request whose draft revision is not one (a whole number from 1), before anything is asked: the pipeline answers it the same, before it asks anything outside. */
export const notARevision = (revision: unknown): Refusal | null => (Number.isSafeInteger(revision) && (revision as number) >= 1 ? null : refuse("invalid", REVISION));
const SHA256_HEX = /^[0-9a-f]{64}$/;
const isMade = (made: unknown): made is Made => isUuid((made as Made | null)?.id) && SHA256_HEX.test(String((made as Made | null)?.htmlSha256));
const isRendered = (made: unknown): made is Rendered =>
  isMade(made) && isUuid((made as Rendered).of) && typeof (made as Rendered).handle === "string" && typeof (made as Rendered).badge === "boolean";

// A revision's work: the column, or for a row written before it, its own number (schema.ts).
const workNumber = sql<number>`coalesce(${pageRevisions.work}, ${pageRevisions.number})`.mapWith(Number);
// The one rule for where a revision is: it is at the page's address when its document's handle is
// the page's handle, as its tags, its badge's link and its link preview image were rendered for.
const handleOf = sql<string>`${pageRevisions.document}->>'handle'`;

// A stored document is brought up to the current schema as it is read, as a draft is (pages.ts).
const toRevision = (row: typeof pageRevisions.$inferSelect): Revision => ({
  id: row.id, number: row.number, work: row.work ?? row.number, sceneId: row.sceneId, sceneVersion: row.sceneVersion,
  document: migrate(row.document, "page"), publishedAt: row.publishedAt, publishedBy: row.publishedBy, htmlSha256: row.htmlSha256,
});

/** The person's page's row, locked until the transaction ends, with its live revision's work and address. */
async function lockPage(tx: Tx, input: { pageId: string; userId: string }) {
  const [locked] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.id, input.pageId), eq(pages.userId, input.userId))).for("update");
  if (!locked) return null;
  // Read in a statement of its own, once the lock is held: a statement that waited for the lock
  // sees the page as the write before it left it, but not the revision that write made.
  const [row] = await tx.select({
    id: pages.id, handle: pages.handle, previousHandle: pages.previousHandle, handleChangedAt: pages.handleChangedAt,
    draft: pages.draft, draftRevision: pages.draftRevision, status: pages.status, publishedRevisionId: pages.publishedRevisionId,
    liveWork: workNumber, liveHandle: handleOf,
  }).from(pages)
    .leftJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .where(eq(pages.id, locked.id));
  return row!;
}
type Locked = NonNullable<Awaited<ReturnType<typeof lockPage>>>;

/** The work the person published before `work`, or null. */
async function workBefore(db: Reader, pageId: string, work: number): Promise<number | null> {
  const [row] = await db.select({ work: max(workNumber) }).from(pageRevisions).where(and(eq(pageRevisions.pageId, pageId), lt(workNumber, work)));
  return row?.work == null ? null : Number(row.work);
}

/**
 * The revision that shows `work` at `handle`: the newest of the work's revisions at that address
 * (`here`); or, when none is there, the newest of the work, which would be rendered there. Null
 * for a work the page does not have.
 */
async function ofWork(db: Reader, pageId: string, work: number, handle: string | null): Promise<{ revision: Revision; here: boolean } | null> {
  const here = sql<boolean>`coalesce(${handleOf} = ${handle}, false)`;
  const [row] = await db.select({ revision: pageRevisions, here }).from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, pageId), eq(workNumber, work)))
    .orderBy(desc(here), desc(pageRevisions.number)).limit(1);
  return row ? { revision: toRevision(row.revision), here: row.here } : null;
}

/** What "the version before" goes to from a page whose live revision's work is `work`, or null. */
async function versionBefore(db: Reader, page: { id: string; handle: string | null }, work: number) {
  const before = await workBefore(db, page.id, work);
  return before === null ? null : ofWork(db, page.id, before, page.handle);
}

/**
 * What is published of a page, from its row as the caller has just read it (getPageByUser, or the
 * row an operation has locked): its status, and the revision it names with what "the version
 * before" goes to. While the row names none, which is every page until it is first published, the
 * database is not asked. Otherwise one statement reads the live revision, still only of the page's
 * owner, and two more what is before it.
 */
export async function publicationOf(db: Reader, page: Pick<Page, "id" | "userId" | "handle" | "status" | "publishedRevisionId">): Promise<Publication> {
  if (page.publishedRevisionId === null) return { status: page.status, live: null, before: null };
  const [row] = await db.select({ live: pageRevisions }).from(pageRevisions)
    .innerJoin(pages, eq(pages.id, pageRevisions.pageId))
    .where(and(eq(pageRevisions.id, page.publishedRevisionId), eq(pages.id, page.id), eq(pages.userId, page.userId)));
  const live = row ? toRevision(row.live) : null;
  const before = live ? (await versionBefore(db, page, live.work))?.revision : undefined;
  return { status: page.status, live, before: before ? { id: before.id, number: before.number, publishedAt: before.publishedAt } : null };
}

/** What every answer of a locked page says: the page's publication as it is now. */
const answerOf = (tx: Tx, page: Locked, userId: string, changed: boolean, to = page.publishedRevisionId): Promise<Extract<Published, { ok: true }>> =>
  publicationOf(tx, { ...page, userId, status: to === null ? page.status : "published", publishedRevisionId: to }).then((publication) => ({ ok: true, changed, publication }));

/**
 * Writes a revision of the page whose row the transaction has locked, numbered one on from its
 * last, and points the page at it: the one write of a revision, for a publish and for a revision
 * rendered again. `work` is the person's publish whose work it is, and `publishedAt` when they
 * published it; left out, it is a publish of its own, now.
 */
async function writeRevision(tx: Tx, page: { id: string }, r: { made: Made; document: CheckedDraft; userId: string; work?: number; publishedAt?: Date }) {
  // the row is locked, so no other write of this page can take this number
  const [last] = await tx.select({ number: max(pageRevisions.number) }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id));
  const number = (last?.number ?? 0) + 1;
  const [written] = await tx.insert(pageRevisions).values({
    id: r.made.id, pageId: page.id, number, work: r.work ?? number, sceneId: r.document.scene.id, sceneVersion: r.document.scene.version, document: r.document,
    publishedBy: r.userId, htmlSha256: r.made.htmlSha256, ...(r.publishedAt ? { publishedAt: r.publishedAt } : {}),
  }).returning({ id: pageRevisions.id, number: pageRevisions.number });
  await tx.update(pages).set({ publishedRevisionId: written!.id, status: "published" }).where(eq(pages.id, page.id));
  return written!;
}

/**
 * Has the page whose row the transaction has locked show `work` at its address, and answers as
 * the operation (`action`, its audit entry's) does: points it at the newest of the work's revisions
 * there, or, with none there, writes the one `made` from it, which has to be a revision of this
 * page of that work, rendered at the page's address as it is now; then the entry, from the revision
 * live before to the one live now (whose document says the address), and the edge told. With none
 * there and none made, the revision to render (`render`), and nothing changes. `moved` when what
 * was made does not fit the page any more: another claim, publish or step got in between, and
 * takes care of itself.
 */
async function showWork(tx: Tx, page: Locked, work: number, made: Rendered | null, userId: string, action: "page.follow-address" | "page.publish-before", tell?: TellEdge): Promise<Published> {
  const shown = await ofWork(tx, page.id, work, page.handle);
  if (shown && !shown.here && !made) return { ...(await answerOf(tx, page, userId, false)), render: { revision: shown.revision, handle: page.handle! } };
  let to: string;
  if (shown?.here) {
    to = shown.revision.id;
    if (to !== page.publishedRevisionId) await tx.update(pages).set({ publishedRevisionId: to, status: "published" }).where(eq(pages.id, page.id));
  } else {
    const [of] = shown && made && made.handle === page.handle ? await tx.select().from(pageRevisions).where(and(eq(pageRevisions.id, made.of), eq(pageRevisions.pageId, page.id))) : [];
    if (!of || !made || (of.work ?? of.number) !== work) return refuse("moved", MOVED);
    // The revision it renders was checked when it was written, and only its address and badge change.
    const document = { ...withHandle(migrate(of.document, "page") as CheckedDraft, page.handle!), badge: made.badge } as CheckedDraft;
    to = (await writeRevision(tx, page, { made, document, userId, work, publishedAt: of.publishedAt })).id;
  }
  await writeAudit(tx, { userId, action, target: `page:${page.id}`, meta: { from: page.publishedRevisionId, to } });
  await tell?.({ ...page, publishedRevisionId: to, status: "published" });
  return answerOf(tx, page, userId, true, to);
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
 * A draft that is the live document but for its address (the page changed address, and the live
 * work was not rendered again there) is written as that work (`work`), the live one's, and so is no
 * step of "the version before", as a render at the address would not have been. The studio sends
 * no such publish today (its button says Published for the same work); the retry of a render that
 * failed is item 11's nightly job, by the founder's decision of 7 December 2026. Any other
 * difference, the badge's included, is a publish of its own, as on a page whose address never
 * changed.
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
  if (input.made !== null && !isMade(input.made)) return refuse("invalid", MADE);
  if (typeof input.badge !== "boolean") return refuse("invalid", BADGE);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.draftRevision !== input.revision) return refuse("moved", `revision: the draft is at ${page.draftRevision} now, not ${input.revision}; nothing was published`);
    if (page.handle === null) return refuse("no-address", "handle: the page has no address yet, so it cannot be published");
    const document = { ...page.draft, handle: page.handle, badge: input.badge };
    const json = JSON.stringify(document);
    // jsonb's own equality, which no order of keys changes; and the same, but for the address
    const [live] = page.publishedRevisionId === null ? [] : await tx.select({
      same: sql<boolean>`${pageRevisions.document} = ${json}::jsonb`,
      sameWork: sql<boolean>`${pageRevisions.document} - 'handle' = ${json}::jsonb - 'handle'`,
    }).from(pageRevisions).where(eq(pageRevisions.id, page.publishedRevisionId));
    if (live?.same) {
      await tell?.(page);
      return answerOf(tx, page, input.userId, false);
    }
    if (input.made === null) throw new Error("The draft is not what is live, and no revision of it was made ready; nothing was published.");
    const made = await writeRevision(tx, page, { made: input.made, document, userId: input.userId, ...(live?.sameWork ? { work: page.liveWork! } : {}) });
    await writeAudit(tx, { userId: input.userId, action: "page.publish", target: `page:${page.id}`, meta: { revision: made.id, number: made.number } });
    await tell?.({ ...page, publishedRevisionId: made.id, status: "published" });
    return answerOf(tx, page, input.userId, true, made.id);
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
      return answerOf(tx, page, input.userId, false);
    }
    await tx.update(pages).set({ publishedRevisionId: null, status: "unpublished" }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.userId, action: "page.unpublish", target: `page:${page.id}`, meta: { revision: page.publishedRevisionId } });
    await tell?.({ ...page, publishedRevisionId: null, status: "unpublished" });
    return { ok: true, changed: true, publication: await publicationOf(tx, { ...page, userId: input.userId, status: "unpublished", publishedRevisionId: null }) };
  });
}

/**
 * After a change of address (pages.ts, changeHandle): makes the page that is live live at its new
 * address, from the live work. A revision of that work already at the address (the page went back
 * to one it held) is pointed at as it is; otherwise, with nothing made, the answer says which
 * revision to render there (`render`) and nothing changes, and with the revision made from it
 * (Rendered, rendered at the page's address as it is now, from a revision of the live work), that
 * is written and pointed at, as the same work. Nothing live, or live at its address already: no
 * change, the edge told again. When the page is not as the render assumed (another revision live,
 * or another address), `moved`, and nothing is written: whatever got in between takes care of it.
 * The audit entry is `page.follow-address`: the person changed the address and published nothing.
 * The draft is not touched.
 */
export async function followAddress(db: Database, input: { pageId: string; userId: string; made: Rendered | null }, tell?: TellEdge): Promise<Published> {
  if (input.made !== null && !isRendered(input.made)) return refuse("invalid", RENDERED);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId === null || page.liveHandle === page.handle) {
      await tell?.(page);
      return answerOf(tx, page, input.userId, false);
    }
    return showWork(tx, page, page.liveWork!, input.made, input.userId, "page.follow-address", tell);
  });
}

/**
 * Points the person's page back at the work they published before the live one (plan §2.4,
 * "Revert republishes the previous revision"), by the order they published in: a revision
 * rendered again at another address, or published again as the same work, is no step of it, in
 * either direction (`work`). It is the work's revision at the page's address, pointed at as it is;
 * when the work was published at another address, it has to be rendered at this one first, as a
 * change of address renders the live work: with nothing made, the answer says which revision to
 * render (`render`) and nothing changes; with it made (Rendered), it is written and pointed at.
 *
 * `from` is the revision the person saw live: when
 * another is live (published, taken down or pointed back from another tab or device), nothing
 * changes and the answer is `moved`, since "the version before" would be another version than
 * the one they were shown. When the page already shows the version before `from`, the same request
 * made twice, it changes nothing. Asked again once that is live, it goes one
 * further back; with nothing before the live one, `no-earlier`. A page that is not published has
 * no version before. What was made for an address the page has left since: `moved`, nothing
 * written. The draft is not touched. `tell` is told what the address shows now, when this pointed
 * it back and when it found it pointed back already (TellEdge); a refusal, or an answer that asks
 * for a render, tells nothing.
 */
export async function publishVersionBefore(db: Database, input: { pageId: string; userId: string; from: string; made: Rendered | null }, tell?: TellEdge): Promise<Published> {
  if (!isUuid(input.from)) return refuse("invalid", FROM);
  if (input.made !== null && !isRendered(input.made)) return refuse("invalid", RENDERED);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId !== input.from) {
      // the request made twice: the page shows the version before `from` already
      const [asked] = await tx.select({ work: workNumber }).from(pageRevisions).where(and(eq(pageRevisions.id, input.from), eq(pageRevisions.pageId, page.id)));
      const before = asked && page.publishedRevisionId !== null ? await workBefore(tx, page.id, asked.work) : null;
      if (before === null || page.liveWork !== before) return refuse("moved", "from: another revision is live now, or none; nothing was changed");
      await tell?.(page);
      return answerOf(tx, page, input.userId, false);
    }
    const work = await workBefore(tx, page.id, page.liveWork!);
    if (work === null) return refuse("no-earlier", "from: no revision was published before this one");
    return showWork(tx, page, work, input.made, input.userId, "page.publish-before", tell);
  });
}
