// What the server actions of publishing decide (actions.ts). This file is given who is asking and
// the queries of @scena/db rather than a session and a database, so that each decision is tested
// without either (test/publishing.test.ts), as drafts/save.ts and address/choose.ts are.
//
// - Who is asking comes from the session alone, and is asked before anything sent is read. Their
//   one page is found from their id: nothing sent names an account or a page.
// - The operations are the database package's own (packages/db, revisions.ts): each is one
//   transaction with one audit entry when it changes something, and none when it does not.
// - What the browser sends says only what the person saw: the draft revision they were looking
//   at (publish), or the revision they saw live (the version before). The database refuses when
//   the page is not as they saw it, and the answer then says what is published now.
// - A publish needs an email address the person has shown is theirs (plan §6.6), and records the
//   "published" activation step (docs/adr/0010-try-before-sign-up.md) once it has gone through.
//
// docs/adr/0011-page-revisions.md

import { publicationOf, type Database, type Page, type Published as Done, type Refusal } from "@scena/db";
import { isObject, whatFailed, type Asking, type DraftQueries } from "../drafts/save.ts";
import { publishedOf, type Published, type PublishingAnswer } from "./answer.ts";

/**
 * What is published of the person's page, as the browser is told it, from the page's row as the
 * caller has just read it (packages/db, publicationOf): the one way every answer says it. While the
 * row names no live revision, which is every page until its first publish, nothing is asked.
 */
export async function publishedPage(db: Database, page: Page): Promise<Published> {
  return publishedOf(await publicationOf(db, page));
}

/** What the decisions need: who is asking, and the publishing queries of @scena/db on the app's database. */
export interface PublishingQueries extends Pick<DraftQueries, "pageOf" | "published"> {
  /** Who is asking, with whether their email address is verified (auth/verified.ts). */
  who(): Promise<Asking<{ id: string; emailVerified: boolean }>>;
  publish(input: { pageId: string; userId: string; revision: number }): Promise<Done>;
  unpublish(input: { pageId: string; userId: string }): Promise<Done>;
  before(input: { pageId: string; userId: string; from: string }): Promise<Done>;
  /** Records the "published" step for each browser the person signed in from (packages/db, notePublished). */
  notePublished(userId: string): Promise<number>;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Asks who is asking, finds their page, and runs `operation` on it; the database's answer becomes
 * the browser's. `verified`: only for a person whose email address is verified.
 */
async function onTheirPage(q: PublishingQueries, verified: boolean, what: string, operation: (page: { pageId: string; userId: string }) => Promise<Done>): Promise<PublishingAnswer> {
  // First, and before anything sent is read: without a session nothing is asked of the database.
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  if (verified && !asking.account.emailVerified) return { ok: false, reason: "unverified" };
  const userId = asking.account.id;
  try {
    const page = await q.pageOf(userId);
    if (!page) return { ok: false, reason: "no-page" };
    const done = await operation({ pageId: page.id, userId });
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
 * Publishes the asking person's page, from the draft revision they were looking at (`revision` in
 * what was sent), and once that has gone through records the "published" activation step. A step
 * that cannot be recorded goes to the server's log: the publish stands.
 */
export async function publishFor(q: PublishingQueries, sent: unknown): Promise<PublishingAnswer> {
  return onTheirPage(q, true, "published", async (page) => {
    // read once who is asking is known; anything but a number is no revision, which the database refuses
    const revision = isObject(sent) && typeof sent.revision === "number" ? sent.revision : Number.NaN;
    const done = await q.publish({ ...page, revision });
    if (done.ok && done.changed) await q.notePublished(page.userId).catch((e: unknown) => console.error(`publishing: the published step was not recorded: ${whatFailed(e)}`));
    return done;
  });
}

/** Takes the asking person's page down; its revisions and its address stay. */
export async function unpublishFor(q: PublishingQueries): Promise<PublishingAnswer> {
  return onTheirPage(q, false, "unpublished", (page) => q.unpublish(page));
}

/** Points the asking person's page back at the revision before the one they saw live (`from` in what was sent). */
export async function versionBeforeFor(q: PublishingQueries, sent: unknown): Promise<PublishingAnswer> {
  return onTheirPage(q, false, "pointed back", (page) => q.before({ ...page, from: text(isObject(sent) ? sent.from : undefined) }));
}
