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
// (`work`), so it is never a step of "the version before". So is the live work rendered again with
// the badge once its account's Pro has ended (followPlan, docs/adr/0022-webhooks.md), and rendered
// again as it is once the app would render it otherwise than it did (followRenderer). The three are
// one operation (followLive), asked for another reason.
//
// Like the other writes, each takes the signed-in person's id as well as the page's, and touches
// the page only when it is theirs. Each also tells the edge what the page's address shows now,
// inside its transaction (pages.ts, TellEdge), whether it changed anything or not.
//
// A page can also be taken down for abuse (takePageDown), by the nightly check when Google's Web
// Risk lists a link of its live revision, or by the admin for one of four reasons; the second
// holds publishing until the admin allows it again (allowPublishing). These are not the owner's:
// they lock the page whoever it belongs to. docs/adr/0016-abuse-controls.md
// docs/adr/0011-page-revisions.md, docs/adr/0014-publish-pipeline.md

import { and, desc, eq, gt, inArray, isNotNull, lt, max, sql } from "drizzle-orm";
import { migrate, type PageDocument } from "@scena/scene";
import { writeAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { seenAs } from "./domains.ts";
import { withHandle, type CheckedDraft } from "./draft.ts";
import { latestOf, WHOLE, type Latest } from "./latest.ts";
import { notFound, takenDownOf, TAKE_DOWN_REASONS, type ListedLink, type Page, type PageStatus, type TakeDownReason, type TakenDown, type TellEdge } from "./pages.ts";
import { closeReports } from "./reports.ts";
import { isUuid, refuse, type Refusal, type Result } from "./result.ts";
import { domains, pageRevisions, pages, replacedFiles, subscriptions } from "./schema.ts";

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
  /** The revision whose link preview image its page names: its own id, but for a page rendered again whose image came out the same (schema.ts). */
  card: string;
}

/**
 * A revision made ready before it is written: its id, which names its file in storage, and the
 * SHA-256, in hex, of that file, rendered from the draft at the revision the person was looking
 * at and uploaded already. The row is written whole, with both.
 */
export interface Made {
  id: string;
  htmlSha256: string;
  /** The revision whose link preview image the page names, when it is not this one's own (Revision.card). */
  card?: string;
}

/**
 * A revision made ready from another of the page's (`of`), rendered again at the page's address
 * `handle` as the account publishes it there, with the badge `badge`, and uploaded already: what
 * followLive and publishVersionBefore write when the database asked for it (`render`).
 */
export interface Rendered extends Made {
  of: string;
  handle: string;
  badge: boolean;
}

/**
 * What takes a page down: the nightly check, naming the revision whose links it asked about and
 * the ones Web Risk listed; or the admin, by their account's id, for a reason.
 */
export type TakeDown = { by: "check"; revision: string; links: ListedLink[] } | { by: "admin"; adminId: string; reason: TakeDownReason };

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
  /** Why the page is not live, when it was taken down; null otherwise, and always while a revision is live. */
  takenDown: TakenDown | null;
  /**
   * The page's own domain while a revision is live and Cloudflare last said the domain is live too
   * (domains.ts, seenAs): where the page is shown and shared from too; null otherwise. Nothing is
   * asked of Cloudflare for it.
   */
  domain: string | null;
}

/**
 * The answer of each operation: whether it changed anything, and what is published now. `render`,
 * when followLive or publishVersionBefore found nothing at the page's address to point at and
 * was given nothing made: that revision has to be rendered at `handle` first; nothing was changed.
 */
export type Published = Result<{ changed: boolean; publication: Publication; render?: { revision: Revision; handle: string } }>;

const REVISION = "revision: the draft revision the person was looking at, a whole number";
const FROM = "from: the revision the person saw live, an id";
const MADE = "made: the revision's id, and its file's SHA-256 in hex";
const RENDERED = "made: the revision's id, its file's SHA-256 in hex, the revision it renders, the address it is rendered at, and its badge";
const BADGE = "badge: whether the page carries the badge, true or false";
const MOVED = "the page is not as it was when its revision was rendered: another revision is live, or it is at another address; nothing was changed";
const CHECKED = "the nightly check's take-down names the revision it checked, an id, and the links Web Risk listed, each a slot, a name and an address";
const BY_ADMIN = `the admin's take-down names the admin's account, an id, and a reason: ${TAKE_DOWN_REASONS.join(", ")}`;
const isListed = (l: unknown): l is ListedLink => ["slot", "name", "url"].every((k) => typeof (l as Record<string, unknown> | null)?.[k] === "string");
/** What is wrong with a take-down as it was asked for, or null. */
function takeDownProblem(down: TakeDown): string | null {
  if (down?.by === "check") return isUuid(down.revision) && Array.isArray(down.links) && down.links.length > 0 && down.links.every(isListed) ? null : CHECKED;
  if (down?.by === "admin") return isUuid(down.adminId) && TAKE_DOWN_REASONS.includes(down.reason) ? null : BY_ADMIN;
  return "by: the nightly check or the admin";
}

/** What publishPage answers a request whose draft revision is not one (a whole number from 1), before anything is asked: the pipeline answers it the same, before it asks anything outside. */
export const notARevision = (revision: unknown): Refusal | null => (Number.isSafeInteger(revision) && (revision as number) >= 1 ? null : refuse("invalid", REVISION));
const SHA256_HEX = /^[0-9a-f]{64}$/;
const isMade = (made: unknown): made is Made =>
  isUuid((made as Made | null)?.id) && SHA256_HEX.test(String((made as Made | null)?.htmlSha256)) && ((made as Made).card === undefined || isUuid((made as Made).card));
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
  document: migrate(row.document, "page"), publishedAt: row.publishedAt, publishedBy: row.publishedBy, htmlSha256: row.htmlSha256, card: row.card ?? row.id,
});

/**
 * The person's page's row, locked until the transaction ends, with its live revision's work,
 * address and badge. `userId` null: the page whoever it belongs to, for a take-down, which is not its owner's.
 */
async function lockPage(tx: Tx, input: { pageId: string; userId: string | null }) {
  const [locked] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.id, input.pageId), input.userId === null ? undefined : eq(pages.userId, input.userId))).for("update");
  if (!locked) return null;
  // Read in a statement of its own, once the lock is held: a statement that waited for the lock
  // sees the page as the write before it left it, but not the revision that write made.
  const [row] = await tx.select({
    id: pages.id, userId: pages.userId, handle: pages.handle, previousHandle: pages.previousHandle, handleChangedAt: pages.handleChangedAt, domain: pages.domain,
    draft: pages.draft, draftRevision: pages.draftRevision, status: pages.status, publishedRevisionId: pages.publishedRevisionId, takenDown: pages.takenDown,
    liveWork: workNumber, liveHandle: handleOf, liveBadge: sql<string | null>`${pageRevisions.document}->>'badge'`,
  }).from(pages)
    .leftJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .where(eq(pages.id, locked.id));
  return { ...row!, takenDown: takenDownOf(row!.takenDown) };
}
type Locked = NonNullable<Awaited<ReturnType<typeof lockPage>>>;

/** The work of the page's revision `id`, or null for no revision of its own. */
async function workOf(db: Reader, pageId: string, id: string): Promise<number | null> {
  const [row] = await db.select({ work: workNumber }).from(pageRevisions).where(and(eq(pageRevisions.id, id), eq(pageRevisions.pageId, pageId)));
  return row?.work ?? null;
}

/**
 * The work the person published before `work`, or null. Never one published up to the page's last
 * take-down for abuse (pages.closed_through): a take-down ends "the version before" for everything
 * published until then, whose links were what was taken down, or usually the same. Every reader of
 * "the version before" comes through here: what is offered (versionBefore) and the step itself.
 */
async function workBefore(db: Reader, pageId: string, work: number): Promise<number | null> {
  const closed = sql`coalesce((select ${pages.closedThrough} from ${pages} where ${pages.id} = ${pageId}), 0)`;
  const [row] = await db.select({ work: max(workNumber) }).from(pageRevisions).where(and(eq(pageRevisions.pageId, pageId), lt(workNumber, work), gt(workNumber, closed)));
  return row?.work == null ? null : Number(row.work);
}

/**
 * The revision that shows `work` at `handle`: the newest of the work's revisions at that address
 * (`here`), with the badge when `badge` says it must have it (the account is on Free: a revision
 * rendered without it on Pro is not one to point at); or, when none is there, the newest of the
 * work, which would be rendered there. Null for a work the page does not have.
 */
async function ofWork(db: Reader, pageId: string, work: number, handle: string | null, badge?: true): Promise<{ revision: Revision; here: boolean } | null> {
  const here = sql<boolean>`coalesce(${handleOf} = ${handle}${badge ? sql` and ${pageRevisions.document}->>'badge' = 'true'` : sql``}, false)`;
  const [row] = await db.select({ revision: pageRevisions, here }).from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, pageId), eq(workNumber, work)))
    .orderBy(desc(here), desc(pageRevisions.number)).limit(1);
  return row ? { revision: toRevision(row.revision), here: row.here } : null;
}

/**
 * Ends "the version before" for every revision the page has now (`closed_through`, read by
 * workBefore): the newest revision's number, or what it was with none. A take-down writes it, and so
 * does an account's deletion, whose files go next (unpublishPage, `closing`).
 */
const closedNow = (pageId: string) => sql`coalesce((select max(${pageRevisions.number}) from ${pageRevisions} where ${pageRevisions.pageId} = ${pageId}), ${pages.closedThrough})`;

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
 * owner, and two more what is before it. A take-down is said while no revision is live, from the
 * row: a publish that goes through clears it (pages_taken_down_rule). The page's domain, while a
 * revision is live, from its row as Cloudflare was last heard (one statement more, for a page that
 * has one).
 */
export async function publicationOf(db: Reader, page: Pick<Page, "id" | "userId" | "handle" | "status" | "publishedRevisionId" | "takenDown"> & { domain?: string | null }): Promise<Publication> {
  if (page.publishedRevisionId === null) return { status: page.status, live: null, before: null, takenDown: page.takenDown, domain: null };
  const [row] = await db.select({ live: pageRevisions }).from(pageRevisions)
    .innerJoin(pages, eq(pages.id, pageRevisions.pageId))
    .where(and(eq(pageRevisions.id, page.publishedRevisionId), eq(pages.id, page.id), eq(pages.userId, page.userId)));
  const live = row ? toRevision(row.live) : null;
  const before = live ? (await versionBefore(db, page, live.work))?.revision : undefined;
  const [own] = live && page.domain ? await db.select({ status: domains.status, ssl: domains.sslStatus }).from(domains).where(and(eq(domains.hostname, page.domain), eq(domains.pageId, page.id))) : [];
  return { status: page.status, live, before: before ? { id: before.id, number: before.number, publishedAt: before.publishedAt } : null, takenDown: null, domain: own && seenAs(own.status, own.ssl) === "live" ? page.domain! : null };
}

/** What every answer of a locked page says: the page's publication as it is now. */
const answerOf = (tx: Tx, page: Locked, userId: string, changed: boolean, to = page.publishedRevisionId): Promise<Extract<Published, { ok: true }>> =>
  publicationOf(tx, { ...page, userId, status: to === null ? page.status : "published", publishedRevisionId: to }).then((publication) => ({ ok: true, changed, publication }));

/**
 * Writes a revision of the page whose row the transaction has locked, numbered one on from its
 * last, and points the page at it: the one write of a revision, for a publish and for a revision
 * rendered again. `work` is the person's publish whose work it is, and `publishedAt` when they
 * published it; left out, it is a publish of its own, now. `unchanged`: nothing of the page changes by
 * it, so updated_at, which the studio says a page was last saved by, stays as it was.
 */
async function writeRevision(tx: Tx, page: { id: string }, r: { made: Made; document: CheckedDraft; userId: string; work?: number; publishedAt?: Date; unchanged?: boolean }) {
  // the row is locked, so no other write of this page can take this number
  const [last] = await tx.select({ number: max(pageRevisions.number) }).from(pageRevisions).where(eq(pageRevisions.pageId, page.id));
  const number = (last?.number ?? 0) + 1;
  const [written] = await tx.insert(pageRevisions).values({
    id: r.made.id, pageId: page.id, number, work: r.work ?? number, sceneId: r.document.scene.id, sceneVersion: r.document.scene.version, document: r.document,
    publishedBy: r.userId, htmlSha256: r.made.htmlSha256, card: r.made.card, ...(r.publishedAt ? { publishedAt: r.publishedAt } : {}),
  }).returning({ id: pageRevisions.id, number: pageRevisions.number });
  // live again: a take-down by the nightly check is over (a held page never gets this far)
  await tx.update(pages).set({ publishedRevisionId: written!.id, status: "published", takenDown: null, ...(r.unchanged ? { updatedAt: sql`${pages.updatedAt}` } : {}) }).where(eq(pages.id, page.id));
  return written!;
}

/** What the live page follows by being rendered again with nobody publishing it, as the audit entry says it (followLive). */
type Follows = "page.follow-address" | "page.follow-plan" | "page.follow-renderer";

/**
 * Has the page whose row the transaction has locked show `work` at its address, and answers as
 * the operation (`action`, its audit entry's) does: points it at the newest of the work's revisions
 * there, or, with none there, writes the one `made` from it, which has to be a revision of this
 * page of that work, rendered at the page's address as it is now; then the entry, from the revision
 * live before to the one live now (whose document says the address), and the edge told. With none
 * there and none made, the revision to render (`render`), and nothing changes. `moved` when what
 * was made does not fit the page any more: another claim, publish or step got in between, and
 * takes care of itself.
 *
 * To follow the renderer, what is there is what has to be rendered again: the live revision itself,
 * and no other. Its entry is nobody's, as the nightly check's are, and the page is not stamped: the
 * person did nothing, and nothing of their page changed.
 *
 * The revision rendered again at the address it was at already is never pointed at any more: the one
 * written is the same work there, with the badge if either has it, and newer (ofWork). Its page's file
 * is noted to be removed (replaced_files). One rendered for another address stays, for a page that
 * goes back there.
 */
async function showWork(tx: Tx, page: Locked, work: number, made: Rendered | null, userId: string, action: Follows | "page.publish-before", tell?: TellEdge, badge?: true): Promise<Published> {
  const renderer = action === "page.follow-renderer";
  const [live] = renderer ? await tx.select().from(pageRevisions).where(eq(pageRevisions.id, page.publishedRevisionId!)) : [];
  const shown = live ? { revision: toRevision(live), here: false } : await ofWork(tx, page.id, work, page.handle, badge);
  if (shown && !shown.here && !made) return { ...(await answerOf(tx, page, userId, false)), render: { revision: shown.revision, handle: page.handle! } };
  let to: string;
  if (shown?.here) {
    to = shown.revision.id;
    if (to !== page.publishedRevisionId) await tx.update(pages).set({ publishedRevisionId: to, status: "published" }).where(eq(pages.id, page.id));
  } else {
    const [of] = shown && made && made.handle === page.handle ? await tx.select().from(pageRevisions).where(and(eq(pageRevisions.id, made.of), eq(pageRevisions.pageId, page.id))) : [];
    if (!of || !made || (of.work ?? of.number) !== work || (live && of.id !== live.id)) return refuse("moved", MOVED);
    if (badge && !made.badge) return refuse("invalid", "made: the page must carry the badge on its account's plan, and this was rendered without it; nothing was changed");
    // The revision it renders was checked when it was written, and only its address and badge change.
    const document = { ...withHandle(migrate(of.document, "page") as CheckedDraft, page.handle!), badge: made.badge } as CheckedDraft;
    to = (await writeRevision(tx, page, { made, document, userId, work, publishedAt: of.publishedAt, unchanged: renderer })).id;
    if (of.document.handle === page.handle) await tx.insert(replacedFiles).values({ revisionId: of.id }).onConflictDoNothing();
  }
  await writeAudit(tx, { userId: renderer ? null : userId, action, target: `page:${page.id}`, meta: { from: page.publishedRevisionId, to } });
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
 * failed is the nightly job's (followAddress, by the founder's decision of 7 December 2026). Any other
 * difference, the badge's included, is a publish of its own, as on a page whose address never
 * changed.
 *
 * A page the admin took down is not published until the admin allows it again (`held`), asked
 * here under the lock, whatever the pipeline asked before: a take-down that commits while a publish
 * is on its way refuses it. A publish that goes through clears the nightly check's take-down.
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
    if (page.takenDown?.by === "admin") return refuse("held", "the admin took the page down, and it cannot be published until they allow it; nothing was published");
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
 *
 * `closing`, for an account's deletion (apps/web/account/delete.ts), which removes the page's files
 * next: "the version before" ends for every revision the page has, live or not (closedNow), so that a
 * deletion that stops halfway leaves nothing a step back could point the address at with its file
 * gone. Its next publish is a version with none before it.
 */
export async function unpublishPage(db: Database, input: { pageId: string; userId: string; closing?: true }, tell?: TellEdge): Promise<Published> {
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (input.closing) await tx.update(pages).set({ closedThrough: closedNow(page.id) }).where(eq(pages.id, page.id));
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

/** Whose page follows, and what was made of it (Rendered), or null to be told what to render. */
interface Follow { pageId: string; userId: string; made: Rendered | null }

/**
 * The page that is live, rendered again with nobody publishing it: the one operation, for each reason
 * there is (followAddress, followPlan, followRenderer; what each differs by is theirs to say). The page
 * locked; nothing live, or `settled`, live as the reason has it already, is no change. Otherwise the
 * live work is shown at the page's address (showWork): with nothing made, the answer says which
 * revision to render (`render`) and nothing changes; with it made (Rendered), it is written as the
 * same work, published when the work was, so that it is no step of "the version before", and pointed
 * at. When the page is not as the render assumed, `moved`, and nothing is written: whatever got in
 * between takes care of it. The draft is not touched. `mends`: the edge is told what the page shows
 * when nothing changes, too.
 */
async function followLive(db: Database, input: Follow, action: Follows, settled: (page: Locked) => boolean, tell?: TellEdge, { badge, mends = false }: { badge?: true; mends?: boolean } = {}): Promise<Published> {
  if (input.made !== null && !isRendered(input.made)) return refuse("invalid", RENDERED);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId === null || settled(page)) {
      if (mends) await tell?.(page);
      return answerOf(tx, page, input.userId, false);
    }
    return showWork(tx, page, page.liveWork!, input.made, input.userId, action, tell, badge);
  });
}

/**
 * After a change of address (pages.ts, changeHandle): makes the page that is live live at its new
 * address, from the live work (followLive). A revision of that work already at the address (the page
 * went back to one it held) is pointed at as it is. Nothing live, or live at its address already: no
 * change, the edge told again, as every operation of the person's tells it. The audit entry is
 * `page.follow-address`: the person changed the address and published nothing. `badge`: the account
 * is on Free, and a revision is pointed at only with the badge (ofWork); one rendered for it carries it.
 */
export const followAddress = (db: Database, input: Follow & { badge?: true }, tell?: TellEdge): Promise<Published> =>
  followLive(db, input, "page.follow-address", (page) => page.liveHandle === page.handle, tell, { badge: input.badge, mends: true });

/**
 * When the account's Pro has ended (docs/adr/0022-webhooks.md, Decision 12): the page that is live
 * without the badge (the owner switched "Made with Scena" off while on Pro) is made live with it
 * (followLive), the same work at its address with the badge alone changed: a revision of that work with
 * the badge at the address is pointed at; otherwise it is rendered with it. The owner's draft, and
 * whether it has moved on from what is published, are as they were. Nothing live, or live with the
 * badge: no change, and nothing told to the edge, so that asking it after every
 * event of Stripe's that leaves an account Free costs a read. The audit entry is `page.follow-plan`,
 * from the revision live before to the one live now. Which plan the account is on is the web app's to
 * say (apps/web/publishing/decide.ts, followPlanFor): this asks nothing of it.
 */
export const followPlan = (db: Database, input: Follow, tell?: TellEdge): Promise<Published> =>
  followLive(db, input, "page.follow-plan", (page) => page.liveBadge === "true", tell, { badge: true });

/**
 * When the app would render the live page otherwise than it did (its foot, its runtime, its scene:
 * apps/web/publishing/again.ts, which finds that out): the live revision `of` is rendered again, its
 * document as it is (followLive), its badge and address included, which are the two others' to change.
 * Another revision live by then (its owner published, or went back to another version), or none: no
 * change, and nothing told to the edge. So a person's own publish always wins: one that commits first
 * leaves this nothing to do, and one that comes after it is written over it, as over any live revision.
 * The audit entry is `page.follow-renderer`, by nobody. docs/adr/0014-publish-pipeline.md
 */
export const followRenderer = (db: Database, input: Follow & { of: string }, tell?: TellEdge): Promise<Published> =>
  followLive(db, input, "page.follow-renderer", (page) => page.publishedRevisionId !== input.of, tell);

/**
 * How long after a page was rendered again the file it replaced is kept: a visitor may be served by the
 * pointer to it for the minute an isolate keeps one, and before that for the minute or more that KV
 * takes to have a change everywhere, and would find "Nothing here yet" with the file gone.
 */
export const REPLACED_KEPT_MINUTES = 10;

/** The revisions whose page's file can be removed now (showWork), with their pages, the longest replaced first. */
export async function filesToRemove(db: Reader): Promise<{ pageId: string; revisionId: string }[]> {
  return db.select({ pageId: pageRevisions.pageId, revisionId: replacedFiles.revisionId }).from(replacedFiles)
    .innerJoin(pageRevisions, eq(pageRevisions.id, replacedFiles.revisionId))
    .where(sql`${replacedFiles.replacedAt} < now() - make_interval(mins => ${REPLACED_KEPT_MINUTES}::int)`).orderBy(replacedFiles.replacedAt, replacedFiles.revisionId);
}

/** The file of `revisionId`'s page is gone from storage (filesToRemove): there is nothing left of it to remove. */
export async function noteFileRemoved(db: Database, revisionId: string): Promise<void> {
  await db.delete(replacedFiles).where(eq(replacedFiles.revisionId, revisionId));
}

/** A live page's revision, with whose page it is (liveRevisions). */
export interface LiveRevision { pageId: string; userId: string; live: Revision }

/** Every live page's id, in their order. */
export async function livePages(db: Reader): Promise<string[]> {
  return (await db.select({ id: pages.id }).from(pages).where(isNotNull(pages.publishedRevisionId)).orderBy(pages.id)).map((p) => p.id);
}

/**
 * The live revision of each of these pages that is live at its address now, with its page and its
 * owner, in their order. A page live at another address than its own is not among them: it is
 * followAddress's to render (pagesAstray).
 */
export async function liveRevisions(db: Reader, pageIds: string[]): Promise<LiveRevision[]> {
  if (pageIds.length === 0) return [];
  const rows = await db.select({ pageId: pages.id, userId: pages.userId, live: pageRevisions }).from(pages)
    .innerJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .where(and(inArray(pages.id, pageIds), sql`${handleOf} = ${pages.handle}::text`)).orderBy(pages.id);
  return rows.map((r) => ({ ...r, live: toRevision(r.live) }));
}

/**
 * The live pages whose live revision was rendered without the badge, of accounts that have paid (a
 * subscription's row), with their accounts: for the nightly job to ask whether each is still on Pro
 * (followPlan). Only Pro takes the badge off since item 7 (ADR 0014, Decision 12); a page without it
 * and with no row is one a development machine published before that, which nothing here renders.
 */
export async function pagesWithoutBadge(db: Reader): Promise<{ id: string; userId: string }[]> {
  return db.select({ id: pages.id, userId: pages.userId }).from(pages)
    .innerJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .innerJoin(subscriptions, eq(subscriptions.userId, pages.userId))
    .where(sql`${pageRevisions.document}->>'badge' is distinct from 'true'`).orderBy(pages.id);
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
 * the one they were shown. One of the same work is the version they saw, rendered again since with
 * nobody publishing it (followLive), and what is before it is the same. When the page already shows the version before `from`, the same request
 * made twice, it changes nothing. Asked again once that is live, it goes one
 * further back; with nothing before the live one, `no-earlier`. A page that is not published has
 * no version before. What was made for an address the page has left since: `moved`, nothing
 * written. The draft is not touched. `tell` is told what the address shows now, when this pointed
 * it back and when it found it pointed back already (TellEdge); a refusal, or an answer that asks
 * for a render, tells nothing. `badge`: the account is on Free, and the work before is pointed at
 * only as a revision with the badge (ofWork), or rendered with it.
 */
export async function publishVersionBefore(db: Database, input: { pageId: string; userId: string; from: string; made: Rendered | null; badge?: true }, tell?: TellEdge): Promise<Published> {
  if (!isUuid(input.from)) return refuse("invalid", FROM);
  if (input.made !== null && !isRendered(input.made)) return refuse("invalid", RENDERED);
  if (!isUuid(input.pageId) || !isUuid(input.userId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, input);
    if (!page) return notFound();
    if (page.publishedRevisionId !== input.from) {
      // the request made twice: the page shows the version before `from` already
      const asked = page.publishedRevisionId === null ? null : await workOf(tx, page.id, input.from);
      if (asked === null || asked !== page.liveWork) {
        const before = asked === null ? null : await workBefore(tx, page.id, asked);
        if (before === null || page.liveWork !== before) return refuse("moved", "from: another revision is live now, or none; nothing was changed");
        await tell?.(page);
        return answerOf(tx, page, input.userId, false);
      }
    }
    const work = await workBefore(tx, page.id, page.liveWork!);
    if (work === null) return refuse("no-earlier", "from: no revision was published before this one");
    return showWork(tx, page, work, input.made, input.userId, "page.publish-before", tell, input.badge);
  });
}

/**
 * Takes a page down for abuse, whoever it belongs to: the pointer goes, as after an unpublish (the
 * address shows "Nothing here yet"), and the page keeps why (TakenDown); its address, its draft and
 * its revisions stay. One audit entry, `page.take-down`, by the admin or by nobody (the check),
 * saying which, the revision that was live and why. `tell` is told what the address shows now,
 * inside the transaction, whether this changed it or not (TellEdge).
 *
 * - **By the nightly check** (`revision`, the one whose links Web Risk listed): only while that
 *   revision is live, or one of the same work, the same links rendered again since with nobody
 *   publishing them (followLive). Another one live by then (its owner published in between, and that
 *   publish asked about its links), or none, and nothing changes.
 * - **By the admin**: whatever the page is, live or not (its owner may have unpublished it a moment
 *   ago), since what matters is the hold: no publish goes through until allowPublishing. A page held
 *   already changes nothing; one the check took down is held from now on, for the admin's reason.
 *   Every open report of the page is closed as taken down, in the same transaction, and the
 *   reporters' addresses go (reports.ts). The check's take-down leaves them open, for the admin: it
 *   is about one link, and its owner can publish again at once.
 *
 * Asked again for what is so already, it changes nothing and says so (`changed: false`): the caller
 * tells the page's owner only when something changed.
 *
 * A take-down that changes something also ends "the version before" for everything published until
 * then (`closed_through`, workBefore): nothing it took down, nor the works before it, which usually
 * have the same links, can be pointed at again without a publish, which asks Web Risk afresh.
 * docs/adr/0016-abuse-controls.md
 */
export async function takePageDown(db: Database, input: { pageId: string } & TakeDown, tell?: TellEdge): Promise<Published> {
  const bad = takeDownProblem(input);
  if (bad) return refuse("invalid", bad);
  if (!isUuid(input.pageId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, { pageId: input.pageId, userId: null });
    if (!page) return notFound();
    const live = page.publishedRevisionId;
    if (input.by === "check" ? live === null || page.liveWork !== await workOf(tx, page.id, input.revision) : page.takenDown?.by === "admin") {
      await tell?.(page);
      return answerOf(tx, page, page.userId, false);
    }
    const why = input.by === "check" ? { by: input.by, links: input.links.map(({ slot, name, url }) => ({ slot, name, url })) } : { by: input.by, reason: input.reason };
    // when, by the database's clock, as every other moment it keeps; and the newest revision until then
    const [row] = await tx.update(pages).set({
      publishedRevisionId: null, status: live === null ? page.status : "unpublished", takenDown: sql`${JSON.stringify(why)}::jsonb || jsonb_build_object('at', now())`,
      closedThrough: closedNow(page.id),
    }).where(eq(pages.id, page.id)).returning({ status: pages.status, takenDown: pages.takenDown });
    // the admin's take-down settles the page's reports; the check's leaves them to the admin
    if (input.by === "admin") await closeReports(tx, page.id, "taken-down");
    await writeAudit(tx, { userId: input.by === "admin" ? input.adminId : null, action: "page.take-down", target: `page:${page.id}`, meta: { ...why, revision: live } });
    const down = { ...page, publishedRevisionId: null, status: row!.status, takenDown: takenDownOf(row!.takenDown) };
    await tell?.(down);
    return answerOf(tx, down, page.userId, true);
  });
}

/**
 * The admin allows a page they took down to be published again: the hold goes, with an audit entry
 * (`page.allow-publishing`, by the admin), and the page is as after its owner's unpublish, not live
 * until its owner publishes it. A page not held changes nothing (`changed: false`). Nothing at its
 * address changes, so the edge is not told.
 */
export async function allowPublishing(db: Database, input: { pageId: string; adminId: string }): Promise<Published> {
  if (!isUuid(input.adminId)) return refuse("invalid", BY_ADMIN);
  if (!isUuid(input.pageId)) return notFound();
  return db.transaction(async (tx): Promise<Published> => {
    const page = await lockPage(tx, { pageId: input.pageId, userId: null });
    if (!page) return notFound();
    if (page.takenDown?.by !== "admin") return answerOf(tx, page, page.userId, false);
    await tx.update(pages).set({ takenDown: null }).where(eq(pages.id, page.id));
    await writeAudit(tx, { userId: input.adminId, action: "page.allow-publishing", target: `page:${page.id}`, meta: { reason: page.takenDown.reason } });
    return answerOf(tx, { ...page, takenDown: null }, page.userId, true);
  });
}

/**
 * How often the nightly check asks about a page's links: once in this many hours, however often it
 * runs. Under a day, so that a run each night finds every page due whatever minute it starts in, and
 * a run each hour reaches each page within the day; and Web Risk is paid by the lookup.
 */
export const LINKS_CHECKED_EVERY_HOURS = 20;

/**
 * The live pages due in the nightly check's turn: never asked about, or last asked about more than
 * LINKS_CHECKED_EVERY_HOURS ago by the database's clock; the ones it never asked about first of all,
 * then the one asked about longest ago, so that a check that runs out of time before the last page
 * reaches it on its next run. A run straight after another finds none due.
 */
export async function pagesToCheck(db: Reader): Promise<string[]> {
  const due = sql`(${pages.linksCheckedAt} is null or ${pages.linksCheckedAt} < now() - make_interval(hours => ${LINKS_CHECKED_EVERY_HOURS}::int))`;
  const rows = await db.select({ id: pages.id }).from(pages).where(and(isNotNull(pages.publishedRevisionId), due)).orderBy(sql`${pages.linksCheckedAt} asc nulls first`, pages.id);
  return rows.map((r) => r.id);
}

/** The nightly check asked about the page's links (pagesToCheck): no change of the page, so updated_at stays as it was. */
export async function noteLinksChecked(db: Database, pageId: string): Promise<void> {
  if (!isUuid(pageId)) return;
  await db.update(pages).set({ linksCheckedAt: sql`now()`, updatedAt: sql`${pages.updatedAt}` }).where(eq(pages.id, pageId));
}

/**
 * The pages taken down for abuse, the latest first, `limit` of them at most, each with its address
 * and why (/admin's "Taken down"); and how many there are. A page with no address (held before it
 * was ever published, its address since released) has nothing to show there, and is left out; the
 * admin takes down a page reported, which is live.
 */
export async function pagesTakenDown(db: Reader, limit: number): Promise<Latest<{ pageId: string; handle: string; takenDown: TakenDown }>> {
  const rows = await db.select({ pageId: pages.id, handle: pages.handle, takenDown: pages.takenDown, whole: WHOLE }).from(pages)
    .where(and(isNotNull(pages.takenDown), isNotNull(pages.handle))).orderBy(sql`(${pages.takenDown}->>'at')::timestamptz desc`, pages.id).limit(limit);
  return latestOf(rows, (r) => ({ pageId: r.pageId, handle: r.handle!, takenDown: takenDownOf(r.takenDown)! }));
}

/**
 * The live pages whose live revision was rendered for another address than the page's: a change of
 * address whose render could not be done then (followAddress), for the nightly job to do again.
 */
export async function pagesAstray(db: Reader): Promise<{ id: string; userId: string; handle: string | null }[]> {
  return db.select({ id: pages.id, userId: pages.userId, handle: pages.handle }).from(pages)
    .innerJoin(pageRevisions, eq(pageRevisions.id, pages.publishedRevisionId))
    .where(sql`${handleOf} is distinct from ${pages.handle}::text`).orderBy(pages.id);
}
