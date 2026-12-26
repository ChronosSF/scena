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
// - A page that is live is live at its address (docs/adr/0015-link-preview-image.md): after a
//   change of address the live work is rendered again there (followAddressFor), and "the version
//   before" renders the work it goes back to when that was published at another address. Either
//   render takes a publish turn, as a publish does; neither asks Web Risk again (the same links,
//   checked when they were published, and none published up to a take-down for abuse: that ends
//   "the version before" for them, packages/db, workBefore), runs the page's rules again, or records
//   a step.
// - The live page is rendered again with nobody publishing it for three reasons, one way (renderedAgain):
//   its address changed (followAddressFor), its account's Pro ended (followPlanFor), or this server
//   would render it otherwise than it is (again.ts, which the nightly job asks).
//
// The order of a publish, and what each place it can stop leaves behind: docs/adr/0014-publish-pipeline.md.
// docs/adr/0011-page-revisions.md

import { randomUUID } from "node:crypto";
import { notARevision, publicationOf, type Database, type Made, type Page, type Published as Done, type Refusal, type Rendered, type TellEdge } from "@scena/db";
import { CARD_HEADERS, cardKey, cardPath, isId, pageKey, SCRIPT_SHA256 } from "@scena/edge/contract";
import { RUNTIME_SHA256, renderPage } from "@scena/renderer";
import { canonicalJson as canonical, publicUrl, type PageDocument, type SceneDocument } from "@scena/scene";
import type { Plan } from "../account/plan.ts";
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
  before(input: { pageId: string; userId: string; from: string; made: Rendered | null; badge?: true }, tell: TellEdge): Promise<Done>;
  /** The live work made live at the page's address after a change of it (packages/db, followAddress). */
  follow(input: { pageId: string; userId: string; made: Rendered | null; badge?: true }, tell: TellEdge): Promise<Done>;
  /** The live work given its badge back once the account's Pro has ended (packages/db, followPlan). */
  followPlan(input: { pageId: string; userId: string; made: Rendered | null }, tell: TellEdge): Promise<Done>;
  /** The account's plan now (auth/db.ts, planNow): what its page is published with (rules.ts, asPublished). */
  plan(userId: string): Promise<Plan>;
  /** Records the "published" step for each browser the person signed in from (packages/db, notePublished). */
  notePublished(userId: string): Promise<number>;
  /**
   * The page has been published for the first time (its revision number 1 written by this publish):
   * "Your page is live" by email, at `address` or the domain live with it, sent after the publish's
   * answer has gone (onboard/emails.ts, pageIsLive), so that the publish neither fails nor waits for it.
   */
  firstPublished(userId: string, live: { address: string; domain: string | null }): void;
  /** Notes a publish of the account's when it may publish now, and answers whether it may (packages/db, takePublishTurn). */
  turn(userId: string): Promise<boolean>;
  /** Storage, the pointers and Web Risk (outside.ts), or null when publishing is not set up on this server (config.ts). */
  outside: Outside | null;
  /** The page's link preview image as it is published, a PNG (card.ts, drawCard, with the repository's font files). */
  card(scene: SceneDocument, page: PageDocument): Promise<Uint8Array<ArrayBuffer>>;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const NOT_SET_UP = { ok: false, reason: "not-set-up" } as const;
const LIMITED = { ok: false, reason: "limited" } as const;
/** Why a page is not rendered on a server that ships no scene by its scene's id. */
export const NO_SCENE = "the page is on a scene this server does not have";

/**
 * What the studio's route for the picture in "Your page is live" answers with the picture
 * (app/studio/card/[revision]/route.ts, liveCardFor): the stored card's own headers (a PNG, never
 * sniffed for anything else), kept by that browser alone and for an hour, never by a shared cache.
 * The address names the revision, so a publish is another address, and the hour is how long a
 * signed-out person on the same browser could still see it there (docs/adr/0015-link-preview-image.md).
 */
export const LIVE_CARD_HEADERS = { ...CARD_HEADERS, "Cache-Control": "private, max-age=3600" } as const;

/**
 * The link preview image of the asking person's own page, the revision live now, as R2 keeps it,
 * for "Your page is live" (item 24): its bytes, or null for "nothing here", the same for every
 * reason, so that it says nothing of whether a revision exists. Who is asking comes from the session
 * alone, and is asked first; the key is made of the database's own ids (their page, its published
 * revision), never of what the address carried, which (`asked`) is held to an id's shape and then
 * compared, by equality, with the id of the revision whose image the live one names: its own, or, for
 * a page rendered again whose image came out the same, the one it was drawn for (Published.card).
 * Nothing here for no one signed in (or no one
 * that can be told), no page, a page not published or taken down, any other id (a made-up one,
 * another account's revision, an earlier one of their own), publishing not set up, R2 failing, or
 * the file not there; the last two logged, as a failure to read is.
 */
export async function liveCardFor(q: Pick<PublishingQueries, "who" | "pageOf" | "published" | "outside">, asked: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const asking = await q.who();
  if (!asking.ok || !isId(asked) || !q.outside) return null;
  try {
    const page = await q.pageOf(asking.account.id);
    const live = page && page.publishedRevisionId !== null ? await q.published(page) : null;
    if (!page || live?.status !== "published" || asked !== (live.card ?? live.revision)) return null;
    const png = await q.outside.get(cardKey(page.id, asked));
    if (!png) console.error("publishing: the live page's link preview image is not in R2");
    return png;
  } catch (e) {
    console.error(`publishing: the live page's link preview image could not be read: ${whatFailed(e)}`);
    return null;
  }
}

/**
 * Asks who is asking, finds their page, and runs `operation` on it, telling the edge through
 * `tell`; the database's answer becomes the browser's, and so does LIMITED, an operation that had
 * to render and had no publish turn left. `verified`: only for a person whose email address is
 * verified.
 */
async function onTheirPage(q: PublishingQueries, verified: boolean, what: string, operation: (page: { pageId: string; userId: string }, tell: TellEdge, outside: Outside) => Promise<Done | typeof LIMITED>): Promise<PublishingAnswer> {
  // First, and before anything sent is read: without a session nothing is asked of the database.
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  if (verified && !asking.account.emailVerified) return { ok: false, reason: "unverified" };
  if (!q.outside) return NOT_SET_UP;
  const userId = asking.account.id, outside = q.outside;
  try {
    const page = await q.pageOf(userId);
    if (!page) return { ok: false, reason: "no-page" };
    const done = await told(q.pageOf, userId, outside, (tell) => operation({ pageId: page.id, userId }, tell, outside));
    if (done.ok) return { ok: true, changed: done.changed, published: publishedOf(done.publication) };
    if (done.reason === "limited") return LIMITED;
    return await refused(q, userId, what, done);
  } catch (e) {
    console.error(`publishing: the page could not be ${what}: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * A refusal: the page is not as the person saw it, there is nothing before the live revision, or
 * the admin took it down and holds it, each with what is published now, for the studio to show
 * (read again after the refusal, since the row read before it may be older than what made it); or
 * the page has no address. Anything else is
 * one a person cannot act on (the page went away between the read and the write, a request that
 * did not say what was seen): the reason goes to the server's log, and the browser is told it
 * could not be done just now.
 */
async function refused(q: PublishingQueries, userId: string, what: string, r: Refusal): Promise<PublishingAnswer> {
  if (r.reason === "moved" || r.reason === "no-earlier" || r.reason === "held") {
    const now = await q.pageOf(userId);
    return { ok: false, reason: r.reason, published: now ? await q.published(now) : { status: "draft" } };
  }
  if (r.reason === "no-address") return { ok: false, reason: "no-address" };
  console.error(`publishing: the page was not ${what} (${r.reason}): ${r.problems.join("; ")}`);
  return { ok: false, reason: "unavailable" };
}

/**
 * A page as a publish renders it, the one way: `page` as its account publishes it (rules.ts,
 * asPublished), with the typefaces at /fonts/ (ADR 0012), its link preview image named at its
 * address under the revision whose image it is, `card`, its own unless said
 * (docs/adr/0015-link-preview-image.md), and the page's id and the
 * revision's for its beacons (plan §6.4). upload renders with it, and so does pnpm budget
 * (tools/budget.ts), which holds what it renders to the plan's performance budget; and again.ts, which
 * finds by it the live pages this would render otherwise. So what a published page is made of has to
 * come through here, and be the same for the same page: a clock or a chance in it would have every
 * page rendered again every night.
 */
export function renderPublished(scene: SceneDocument, page: PageDocument, ids: { page: string; revision: string }, card = ids.revision): string {
  return renderPage(scene, page, { fonts: "/fonts/", card: new URL(cardPath(page.handle, card), publicUrl(page.handle)).href, ids }).html;
}

/**
 * Renders the page as its address will serve it (the draft as its account publishes it,
 * rules.ts), with the typefaces at /fonts/ (ADR 0012), its link preview image named in its tags
 * (docs/adr/0015-link-preview-image.md), and the page's id and the new revision's for its beacons
 * (plan §6.4), so that the page carries the id of the revision it is stored under, which is the
 * one live whenever an address shows it; draws that image; and uploads the two under that
 * revision's id, the page's script's hash as its object's metadata (the contract), at once, and
 * waits for both: the revision, made ready for the database to write whole. Either failing fails
 * the publish before the transaction, so no revision is written and nothing points at either; the
 * one that went up is removed again (takeBack).
 *
 * `had`, for a page rendered again at the address it is at: the revision whose image it names now. The
 * image is drawn, and when it is that one, byte for byte (the same page gives the same bytes), the page
 * goes on naming it and no other is uploaded, so that a link sent before keeps its picture and its
 * picture its address. One that cannot be read to compare is not kept.
 */
export async function upload(outside: Outside, pageId: string, page: PageDocument, card: PublishingQueries["card"], had?: string): Promise<Made> {
  const scene = sceneOf(page);
  if (!scene) throw new Error(NO_SCENE);
  const id = randomUUID();
  const png = await card(scene, page).catch((e: unknown) => { throw new Error(`the link preview image could not be made: ${whatFailed(e)}`); });
  const kept = had === undefined ? null : await outside.get(cardKey(pageId, had)).catch(() => null);
  const image = had !== undefined && kept !== null && Buffer.compare(kept, png) === 0 ? had : id;
  const html = renderPublished(scene, page, { page: pageId, revision: id }, image);
  // a new id is a new key: "there" can only be this very upload, answered once already
  const sent = await Promise.allSettled([
    ...(image === id ? [outside.put(cardKey(pageId, id), png, CARD_HEADERS["Content-Type"])] : []),
    outside.put(pageKey(pageId, id), html, "text/html; charset=utf-8", { [SCRIPT_SHA256]: RUNTIME_SHA256 }),
  ]);
  const failed = sent.find((s) => s.status === "rejected");
  if (failed) {
    await takeBack(outside, pageId, id);
    throw failed.reason;
  }
  return { id, htmlSha256: await sha256Hex(html), ...(image === id ? {} : { card: image }) };
}

/**
 * Removes the two files upload put up for revision `id`, which the database did not write, so that
 * no file is left under the page that no row names (docs/adr/0014-publish-pipeline.md), both at once
 * and each waited for. Best effort: a removal that fails is logged, and the page's files are
 * listed and removed when its account is deleted (account/delete.ts).
 */
async function takeBack(outside: Outside, pageId: string, id: string): Promise<void> {
  const removed = await Promise.allSettled([outside.remove(cardKey(pageId, id)), outside.remove(pageKey(pageId, id))]);
  const failed = removed.find((r) => r.status === "rejected");
  if (failed) console.error(`publishing: the files of a revision that was not written could not be removed: ${whatFailed(failed.reason)}`);
}

/**
 * The transaction that is to write `made` (`write`), and its files removed when it did not
 * (takeBack): it refused, it found the work live or at the address already (the revision live
 * after it is another), or it threw and the page, read again, does not show it. Read again, since a
 * commit whose answer was lost may have written it, and then it is live and its files stay; a page
 * that cannot be read leaves them, for the account's deletion.
 */
async function written(q: Pick<PublishingQueries, "pageOf">, outside: Outside, page: PageRef, made: Made, write: () => Promise<Done>): Promise<Done> {
  let done: Done;
  try {
    done = await write();
  } catch (e) {
    const now = await q.pageOf(page.userId).catch(() => undefined);
    if (now !== undefined && now?.publishedRevisionId !== made.id) await takeBack(outside, page.pageId, made.id);
    throw e;
  }
  if (!done.ok || done.publication.live?.id !== made.id) await takeBack(outside, page.pageId, made.id);
  return done;
}

/**
 * Asks the database (`ask`) with nothing made, and answers what it answers; when that is `render`
 * (after a change of address, for "the version before": a revision of the page to be shown at an
 * address it was not rendered for, or with the badge it was not rendered with), takes a publish turn
 * (LIMITED with none left, nothing changed; none for the badge put back once Pro has ended, which
 * nobody pressed anything for, `turn` false), renders that revision as the account publishes it at
 * that address on `plan` (rules.ts, asPublished), or, with no plan asked (null), as it is, uploads it
 * as a publish's is, its image kept where it is at the address already (upload), and asks again with it
 * made, for the database to write as the same work (packages/db, Rendered); what it uploaded is
 * removed when the database does not write it (written). The work is not checked again, nor its
 * links asked about: it was, when it was published.
 */
async function rendering(q: Pick<PublishingQueries, "turn" | "card" | "pageOf">, outside: Outside, page: PageRef, plan: Plan | null, ask: (made: Rendered | null) => Promise<Done>, turn = true): Promise<Done | typeof LIMITED> {
  const done = await ask(null);
  if (!done.ok || !done.render) return done;
  if (turn && !(await q.turn(page.userId))) return LIMITED;
  const { revision, handle } = done.render, document = plan === null ? revision.document : asPublished(revision.document, handle, plan);
  const had = revision.document.handle === handle ? revision.card : undefined;
  const made: Rendered = { ...(await upload(outside, page.pageId, document, q.card, had)), of: revision.id, handle, badge: document.badge === true };
  return written(q, outside, page, made, () => ask(made));
}

/** A person's page, as the operations are asked for it: by its id and theirs. */
export interface PageRef { pageId: string; userId: string }

/**
 * The live page rendered again with nobody publishing it: the one way, for each of the three reasons
 * (followAddressFor, followPlanFor, and again.ts's, followRendererFor), `follow` being the reason's own
 * operation (packages/db, followLive). The database says what to render, if anything; it is rendered and
 * uploaded as a publish's is (rendering); and the database writes it, telling the edge inside, only over
 * the work it was rendered from. What the reasons differ by: `plan`, the plan it is rendered on, or null
 * to leave the badge as it is; and `turn`, whether it takes a publish turn, as a change of address does,
 * being a press of the person's, and the two others do not. Answers the database's answer, or null
 * when it could not be done, the reason in the server's log after `not` ("the page was not …").
 */
export async function renderedAgain<P extends Plan | null>(q: Pick<PublishingQueries, "pageOf" | "turn" | "card">, outside: Outside, page: PageRef, not: string, how: { plan: () => Promise<P>; turn: boolean }, follow: (made: Rendered | null, tell: TellEdge, plan: P) => Promise<Done>): Promise<Extract<Done, { ok: true }> | null> {
  try {
    const plan = await how.plan();
    const done = await told(q.pageOf, page.userId, outside, (tell) => rendering(q, outside, page, plan, (made) => follow(made, tell, plan), how.turn));
    if (done.ok) return done;
    console.error(`publishing: the page was not ${not} (${done.reason})${"problems" in done ? `: ${done.problems.join("; ")}` : ""}`);
  } catch (e) {
    console.error(`publishing: the page was not ${not}: ${whatFailed(e)}`);
  }
  return null;
}

/**
 * Publishes the asking person's page, from the draft revision they were looking at (`revision` in
 * what was sent), in the pipeline's order: the checks that need nothing outside (the draft as they
 * saw it, an address, the page's own rules), the rate limit, Web Risk on the addresses its
 * links open, the page rendered and uploaded under a new revision's id, then the database's
 * transaction, which writes the revision whole and tells the edge before it commits; what was
 * uploaded is removed again when the transaction does not write it (written). What is
 * checked, rendered, written and compared with the live page is the draft as the account publishes
 * it on its plan as the server reads it now (rules.ts, asPublished: with the badge on Free, whatever
 * the draft or the request says; on Pro, as the owner chose). A draft that is live
 * already is not checked, rendered or uploaded again: the transaction finds nothing
 * to write, and tells the edge again what the address shows. Once a publish has gone through, the
 * "published" activation step is recorded; a step that cannot be recorded goes to the server's
 * log, and the publish stands. The publish that wrote the page's first revision asks for "Your page
 * is live" by email (firstPublished), which goes after the answer. A page the admin took down is
 * held (`held`) before anything else
 * about it is asked, the rules, the turn and Web Risk included; the transaction asks again, for a
 * take-down that commits meanwhile (docs/adr/0016-abuse-controls.md).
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
    if (page.takenDown?.by === "admin") return { ok: false, reason: "held", published };
    if (page.draftRevision !== revision) return { ok: false, reason: "moved", published };
    if (page.handle === null) return { ok: false, reason: "no-address" };
    const draft = asPublished(page.draft, page.handle, await q.plan(userId));
    const live = published.status === "published" && canonical(published.page) === canonical(draft);
    if (!live) {
      const stops = stopsOf(draft);
      if (stops.length) return { ok: false, reason: "stopped", stops };
    }
    if (!(await q.turn(userId))) return LIMITED;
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
    const write = () => told(q.pageOf, userId, outside, (tell) => q.publish({ pageId: page.id, userId, revision, made, badge: draft.badge }, tell));
    const done = made ? await written(q, outside, { pageId: page.id, userId }, made, write) : await write();
    if (!done.ok) return await refused(q, userId, "published", done);
    if (done.changed) await q.notePublished(userId).catch((e: unknown) => console.error(`publishing: the published step was not recorded: ${whatFailed(e)}`));
    // the page's first revision, which only a publish writes, and once (packages/db, revisions.ts)
    if (done.changed && done.publication.live?.number === 1) q.firstPublished(userId, { address: page.handle, domain: done.publication.domain });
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

/**
 * Points the asking person's page back at the work they published before the one they saw live
 * (`from` in what was sent). When that work was published at another address, the database says
 * so (`render`), and it is rendered at the page's address and uploaded, with a publish turn, as a
 * publish is, before the database writes it: with no turn left, LIMITED, and nothing changes. Only
 * moving the pointer takes no turn.
 */
export async function versionBeforeFor(q: PublishingQueries, sent: unknown): Promise<PublishingAnswer> {
  return onTheirPage(q, false, "pointed back", async (page, tell, outside) => {
    const from = text(isObject(sent) ? sent.from : undefined), plan = await q.plan(page.userId);
    // on Free, never a revision rendered without the badge on Pro: one with it, or rendered with it
    return rendering(q, outside, page, plan, (made) => q.before({ ...page, from, made, ...(plan === "free" ? { badge: true } : {}) }, tell));
  });
}

/**
 * After a claim of an address has gone through (address/choose.ts): a page that is live is made
 * live at its address, as the account publishes the live work there ("Publish again by itself",
 * the founder, 2 December 2026). A revision of the live work already there (an address the page
 * went back to) is pointed at, with no turn; otherwise the live work is rendered there and
 * uploaded, with a publish turn, and the database writes it. Nothing live, or live there already:
 * nothing is done. It never fails the claim, which has gone through: no turn left, an image that
 * cannot be drawn, an upload that fails, a scene this server does not have, or another operation
 * that got in between, and the page stays live as it was, the reason in the server's log, while the
 * Worker sends the address it left on for the hold; the nightly job tries it again, through this
 * (takedown.ts, by the founder's decision of 7 December 2026). It answers what is published now,
 * read again when the render was refused; it throws only when that cannot be read.
 */
export async function followAddressFor(q: Pick<PublishingQueries, "pageOf" | "published" | "turn" | "outside" | "card" | "follow" | "plan">, userId: string, pageId: string): Promise<Published> {
  if (q.outside) {
    const done = await renderedAgain(q, q.outside, { pageId, userId }, "rendered again at its address", { plan: () => q.plan(userId), turn: true },
      (made, tell, plan) => q.follow({ pageId, userId, made, ...(plan === "free" ? { badge: true } : {}) }, tell));
    if (done) return publishedOf(done.publication);
  }
  const page = await q.pageOf(userId);
  return page ? q.published(page) : { status: "draft" };
}

/**
 * When the account's Pro has ended (docs/adr/0022-webhooks.md, Decision 12; sheet AE, "When Pro
 * ends"): its page, live without "Made with Scena", is made live with it, by itself, the same work
 * at its address with the badge alone changed (packages/db, followPlan), with no publish turn, its
 * draft and whether its work has moved on from what is published untouched. Asked once the account
 * is found Free, by the one that found it: Stripe's event whose write left the row Free
 * (billing/webhook.ts) and the nightly job for the ends the clock brings, after reading Stripe again
 * (billing/nightly.ts); it asks the plan no more. A page live with the line, or not live, is left as
 * it is, nothing written and nothing told to the edge. Answers whether the page is now so (live with
 * the badge, or not live); false when it could not be done, the reason in the log, for the nightly
 * job to try again.
 */
export async function followPlanFor(q: Pick<PublishingQueries, "pageOf" | "turn" | "outside" | "card" | "followPlan">, userId: string, pageId: string): Promise<boolean> {
  if (!q.outside) return false;
  const done = await renderedAgain(q, q.outside, { pageId, userId }, "given its badge back", { plan: async () => "free", turn: false }, (made, tell) => q.followPlan({ pageId, userId, made }, tell));
  return done !== null && (done.publication.live === null || done.publication.live.document.badge === true);
}
