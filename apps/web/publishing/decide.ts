// What the server actions of publishing decide (actions.ts), and the publish pipeline itself
// (plan §6.1). This file is given who is asking, the queries of @scena/db and the world outside
// (outside.ts) rather than a session, a database and the network, so that each decision, and
// each place the pipeline can stop, is tested without them (test/publishing.test.ts,
// test/pipeline.test.ts), as drafts/save.ts and address/choose.ts are.
//
// - Who is asking comes from the session alone, and is asked before anything sent is read. Their
//   one page is found from their id: nothing sent names an account or a page.
// - The operations are the database package's own (packages/db, revisions.ts): each is one
//   transaction with one audit entry when it changes something, and none when it does not, and
//   each tells the edge what the address shows now, inside it, changed or not (edge.ts).
// - What the browser sends says only what the person saw: the draft revision they were looking
//   at (publish), or the revision they saw live (the version before). The database refuses when
//   the page is not as they saw it, and the answer then says what is published now.
// - A publish needs an email address the person has shown is theirs (plan §6.6), and records the
//   "published" activation step (docs/adr/0010-try-before-sign-up.md) once it has gone through.
// - Without publishing set up on this server, none of the three is done: the edge could not be
//   told, and nothing is published unchecked.
//
// The order of a publish, and what each place it can stop leaves behind: docs/adr/0014-publish-pipeline.md.
// docs/adr/0011-page-revisions.md

import { randomUUID } from "node:crypto";
import { notARevision, publicationOf, type Database, type Made, type Page, type Published as Done, type Refusal, type TellEdge } from "@scena/db";
import { CARD_HEADERS, cardKey, cardPath, pageKey, SCRIPT_SHA256 } from "@scena/edge/contract";
import { RUNTIME_SHA256, renderPage } from "@scena/renderer";
import { publicUrl, type PageDocument, type SceneDocument } from "@scena/scene";
import { canonical } from "../drafts/canonical.ts";
import { isObject, whatFailed, type Asking, type DraftQueries } from "../drafts/save.ts";
import { publishedOf, type Published, type PublishingAnswer } from "./answer.ts";
import { told } from "./edge.ts";
import { sha256Hex, type Outside } from "./outside.ts";
import { addressesToCheck, asPublished, sceneOf, stopsOf, unsafeStops } from "./rules.ts";

/**
 * What is published of the person's page, as the browser is told it, from the page's row as the
 * caller has just read it (packages/db, publicationOf): the one way every answer says it. While the
 * row names no live revision, which is every page until its first publish, nothing is asked.
 */
export async function publishedPage(db: Database, page: Page): Promise<Published> {
  return publishedOf(await publicationOf(db, page));
}

/** What the decisions need: who is asking, the publishing queries of @scena/db on the app's database, and the world outside. */
export interface PublishingQueries extends Pick<DraftQueries, "pageOf" | "published"> {
  /** Who is asking, with whether their email address is verified (auth/verified.ts). */
  who(): Promise<Asking<{ id: string; emailVerified: boolean }>>;
  publish(input: { pageId: string; userId: string; revision: number; made: Made | null; badge: boolean }, tell: TellEdge): Promise<Done>;
  unpublish(input: { pageId: string; userId: string }, tell: TellEdge): Promise<Done>;
  before(input: { pageId: string; userId: string; from: string }, tell: TellEdge): Promise<Done>;
  /** Records the "published" step for each browser the person signed in from (packages/db, notePublished). */
  notePublished(userId: string): Promise<number>;
  /** Notes a publish of the account's when it may publish now, and answers whether it may (packages/db, takePublishTurn). */
  turn(userId: string): Promise<boolean>;
  /** Storage, the pointers and Web Risk (outside.ts), or null when publishing is not set up on this server (config.ts). */
  outside: Outside | null;
  /** The page's link preview image as it is published, a PNG (card.ts, drawCard, with the repository's font files). */
  card(scene: SceneDocument, page: PageDocument): Promise<Uint8Array<ArrayBuffer>>;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const NOT_SET_UP = { ok: false, reason: "not-set-up" } as const;

/**
 * Asks who is asking, finds their page, and runs `operation` on it, telling the edge through
 * `tell`; the database's answer becomes the browser's. `verified`: only for a person whose email
 * address is verified.
 */
async function onTheirPage(q: PublishingQueries, verified: boolean, what: string, operation: (page: { pageId: string; userId: string }, tell: TellEdge) => Promise<Done>): Promise<PublishingAnswer> {
  // First, and before anything sent is read: without a session nothing is asked of the database.
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  if (verified && !asking.account.emailVerified) return { ok: false, reason: "unverified" };
  if (!q.outside) return NOT_SET_UP;
  const userId = asking.account.id, outside = q.outside;
  try {
    const page = await q.pageOf(userId);
    if (!page) return { ok: false, reason: "no-page" };
    const done = await told(q.pageOf, userId, outside, (tell) => operation({ pageId: page.id, userId }, tell));
    if (done.ok) return { ok: true, changed: done.changed, published: publishedOf(done.publication) };
    return await refused(q, userId, what, done);
  } catch (e) {
    console.error(`publishing: the page could not be ${what}: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * A refusal: the page is not as the person saw it, or there is nothing before the live revision,
 * each with what is published now, for the studio to show (read again after the refusal, since the
 * row read before it may be older than what made it); or the page has no address. Anything else is
 * one a person cannot act on (the page went away between the read and the write, a request that
 * did not say what was seen): the reason goes to the server's log, and the browser is told it
 * could not be done just now.
 */
async function refused(q: PublishingQueries, userId: string, what: string, r: Refusal): Promise<PublishingAnswer> {
  if (r.reason === "moved" || r.reason === "no-earlier") {
    const now = await q.pageOf(userId);
    return { ok: false, reason: r.reason, published: now ? await q.published(now) : { status: "draft" } };
  }
  if (r.reason === "no-address") return { ok: false, reason: "no-address" };
  console.error(`publishing: the page was not ${what} (${r.reason}): ${r.problems.join("; ")}`);
  return { ok: false, reason: "unavailable" };
}

/**
 * Renders the page as its address will serve it (the draft as its account publishes it,
 * rules.ts), with the typefaces at /fonts/ (ADR 0012) and its link preview image named in its tags
 * (docs/adr/0015-link-preview-image.md); draws that image; and uploads the two under a new
 * revision's id, the page's script's hash as its object's metadata (the contract), at once, and
 * waits for both: the revision, made ready for the database to write whole. Either failing fails
 * the publish before the transaction, so no revision is written and nothing points at either; one
 * that went up is under an id no row has.
 */
export async function upload(outside: Outside, pageId: string, page: PageDocument, card: PublishingQueries["card"]): Promise<Made> {
  const scene = sceneOf(page);
  if (!scene) throw new Error("the page is on a scene this server does not have");
  const id = randomUUID();
  const { html } = renderPage(scene, page, { fonts: "/fonts/", card: new URL(cardPath(page.handle, id), publicUrl(page.handle)).href });
  const png = await card(scene, page).catch((e: unknown) => { throw new Error(`the link preview image could not be made: ${whatFailed(e)}`); });
  // a new id is a new key: "there" can only be this very upload, answered once already
  const sent = await Promise.allSettled([
    outside.put(cardKey(pageId, id), png, CARD_HEADERS["Content-Type"]),
    outside.put(pageKey(pageId, id), html, "text/html; charset=utf-8", { [SCRIPT_SHA256]: RUNTIME_SHA256 }),
  ]);
  const failed = sent.find((s) => s.status === "rejected");
  if (failed) throw failed.reason;
  return { id, htmlSha256: await sha256Hex(html) };
}

/**
 * Publishes the asking person's page, from the draft revision they were looking at (`revision` in
 * what was sent), in the pipeline's order: the checks that need nothing outside (the draft as they
 * saw it, an address, the page's own rules), the rate limit, Web Risk on the addresses its
 * links open, the page rendered and uploaded under a new revision's id, then the database's
 * transaction, which writes the revision whole and tells the edge before it commits. What is
 * checked, rendered, written and compared with the live page is the draft as the account publishes
 * it (rules.ts, asPublished: with the badge, whatever the draft says). A draft that is live
 * already is not checked, rendered or uploaded again: the transaction finds nothing
 * to write, and tells the edge again what the address shows. Once a publish has gone through, the
 * "published" activation step is recorded; a step that cannot be recorded goes to the server's
 * log, and the publish stands.
 */
export async function publishFor(q: PublishingQueries, sent: unknown): Promise<PublishingAnswer> {
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  if (!asking.account.emailVerified) return { ok: false, reason: "unverified" };
  const outside = q.outside;
  if (!outside) return NOT_SET_UP;
  const userId = asking.account.id;
  // read once who is asking is known; anything but a whole number from 1 is no revision, which the
  // database refuses before anything else: refused here as it would be, before anything is asked
  const sentRevision = isObject(sent) ? sent.revision : undefined;
  const bad = notARevision(sentRevision);
  if (bad) return await refused(q, userId, "published", bad);
  const revision = sentRevision as number;
  try {
    const page = await q.pageOf(userId);
    if (!page) return { ok: false, reason: "no-page" };
    const published = await q.published(page);
    // Asked again, and answered the same, in the transaction: these stop a publish before anything
    // is rendered or asked outside for a draft that would not be written.
    if (page.draftRevision !== revision) return { ok: false, reason: "moved", published };
    if (page.handle === null) return { ok: false, reason: "no-address" };
    const draft = asPublished(page.draft, page.handle);
    const live = published.status === "published" && canonical(published.page) === canonical(draft);
    if (!live) {
      const stops = stopsOf(draft);
      if (stops.length) return { ok: false, reason: "stopped", stops };
    }
    if (!(await q.turn(userId))) return { ok: false, reason: "limited" };
    let made: Made | null = null;
    if (!live) {
      let listed: Map<string, string[]>;
      try { listed = await outside.unsafe(addressesToCheck(draft)); } catch (e) {
        console.error(`publishing: the links could not be checked: ${whatFailed(e)}`);
        return { ok: false, reason: "unchecked" };
      }
      const unsafe = unsafeStops(draft, listed);
      if (unsafe.length) return { ok: false, reason: "stopped", stops: unsafe };
      made = await upload(outside, page.id, draft, q.card);
    }
    const done = await told(q.pageOf, userId, outside, (tell) => q.publish({ pageId: page.id, userId, revision, made, badge: draft.badge }, tell));
    if (!done.ok) return await refused(q, userId, "published", done);
    if (done.changed) await q.notePublished(userId).catch((e: unknown) => console.error(`publishing: the published step was not recorded: ${whatFailed(e)}`));
    return { ok: true, changed: done.changed, published: publishedOf(done.publication) };
  } catch (e) {
    console.error(`publishing: the page could not be published: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}

/** Takes the asking person's page down; its revisions and its address stay. */
export async function unpublishFor(q: PublishingQueries): Promise<PublishingAnswer> {
  return onTheirPage(q, false, "unpublished", (page, tell) => q.unpublish(page, tell));
}

/** Points the asking person's page back at the revision before the one they saw live (`from` in what was sent). */
export async function versionBeforeFor(q: PublishingQueries, sent: unknown): Promise<PublishingAnswer> {
  return onTheirPage(q, false, "pointed back", (page, tell) => q.before({ ...page, from: text(isObject(sent) ? sent.from : undefined) }, tell));
}
