// A page taken down for abuse (plan §6.6, issue 28), the two ways it happens, and what tells its
// owner. This file is given the queries of @scena/db, the world outside and a mailer rather than a
// database and the network, so that each rule is tested without them (test/takedown.test.ts), as
// decide.ts is. docs/adr/0016-abuse-controls.md
//
// - **The nightly job** (`nightly`), which Vercel's Cron asks for once a night through its route
//   (app/nightly/route.ts), behind its secret (job.ts). First the links: each live page due (packages/db,
//   pagesToCheck: never asked about, or not for 20 hours, however often the job runs) has its links
//   asked of Web Risk as a publish asks (rules.ts, addressesToCheck; outside.ts, unsafe), and a page
//   with one on Google's list (rules.ts, unsafeStops) is taken down, the revision that was checked
//   and no other, and its owner is sent email 1. A page whose links cannot be asked about is left as
//   it is: nothing is ever taken down unchecked. Then the addresses, with what time the links leave:
//   a live page whose render at its new address could not be done when it changed address is
//   rendered there now (decide.ts, followAddressFor, as it is), with a publish turn; with none left
//   it waits for the next night. The pages whose links were asked about longest ago go first, and a
//   run stops starting pages when its share of the run is up (NIGHTLY.linksMs, the rest kept for the
//   deletions and the counts that follow), so that every page is reached however many there are;
//   once the day's pages are asked about, the share is the addresses'. It answers what it did in
//   numbers, and names no page, link or address.
// - **The admin** (`takeDownFor`), which /admin's button will call (item 11b): the page taken down
//   for one of four reasons, held until the admin allows it again (packages/db, allowPublishing,
//   which needs nothing more of the app), and its owner sent email 2.
//
// Either way the database's operation is one transaction that tells the edge inside it (edge.ts,
// told), and the owner is emailed only when it changed something, after it has committed: an email
// that cannot be sent is logged, and the take-down stands.

import type { Page, Published as Done, TakeDown, TakeDownReason, TellEdge } from "@scena/db";
import { whatFailed } from "../drafts/save.ts";
import { followAddressFor, type PublishingQueries } from "./decide.ts";
import { told } from "./edge.ts";
import { EMAIL } from "./messages.ts";
import type { Mailer, Outside } from "./outside.ts";
import { addressesToCheck, sceneOf, unsafeStops } from "./rules.ts";

/**
 * The run's time. `startMs`: how long a run may go on starting a piece of work, from its start: the
 * route's limit (app/nightly/route.ts, maxDuration, `seconds`), which Vercel allows on every plan,
 * less the longest one piece can take (a page's Web Risk lookups, 4 s; a take-down's KV write, and
 * the mend of one that failed, 5 s each; the email, 5 s; or a render's drawing, its two uploads and
 * its KV write; a day's batch of counts, three SQL API queries asked at once, 10 s at most, and a
 * write; the one question's email, 5 s, and its two writes), so that
 * the run answers before it is cut off. `linksMs`: how long the links' part (the links, then the
 * addresses) may go on starting a page's work: every live page is due each night and the part would
 * use the whole run once there are more than it can reach, so the last 120 s of starts are kept for
 * what follows it, the deletions that stopped and the counts (docs/adr/0018-nightly-rollup.md), which
 * otherwise would get none, night after night, and the one question last (gate/question.ts). A steady
 * night's counts at the plan's scale are some 150 queries (100 before item 23b kept Instagram's and
 * TikTok's views by name); a deletion to finish is rare. Pro's ends the clock brings (billing/nightly.ts, a
 * render each, as an address's) go first, within the links' share.
 */
export const NIGHTLY = { seconds: 300, startMs: 270_000, linksMs: 150_000 } as const;

/** What the take-downs need: the publishing queries the pipeline has, the database's take-down and the job's lists, and a mailer. */
export interface TakeDownQueries extends Pick<PublishingQueries, "pageOf" | "published" | "turn" | "outside" | "card" | "follow" | "followPlan" | "plan"> {
  /** A page by its id, whoever it belongs to (packages/db, getPageById). */
  pageById(pageId: string): Promise<Page | null>;
  takeDown(input: { pageId: string } & TakeDown, tell: TellEdge | undefined): Promise<Done>;
  /** The live pages' ids, in the check's turn (packages/db, pagesToCheck). */
  toCheck(): Promise<string[]>;
  /** Notes that the page's links were asked about (packages/db, noteLinksChecked). */
  checked(pageId: string): Promise<void>;
  /** The live pages whose live revision was rendered for another address (packages/db, pagesAstray). */
  astray(): Promise<{ id: string; userId: string; handle: string | null }[]>;
  /** The email address of the account, or null when it has none any more (packages/db, getUser). */
  emailOf(userId: string): Promise<string | null>;
  mail: Mailer;
}

/**
 * What a run did, in numbers: pages whose links were asked about, of those the ones taken down,
 * the ones whose links could not be asked about (Web Risk failing; left as they were), the live
 * pages rendered at their address, and what is left for the next run (a page not reached before
 * its time was up, a take-down that failed, or an address not followed, each once).
 */
export interface NightlyRun {
  checked: number;
  takenDown: number;
  unchecked: number;
  followed: number;
  waiting: number;
}

/** Emails the page's owner, best effort: whatever fails is logged, without the address or the page, and what was done stands. */
async function tellOwner(q: Pick<TakeDownQueries, "emailOf" | "mail">, userId: string, email: { subject: string; text: string }): Promise<void> {
  try {
    const to = await q.emailOf(userId);
    if (to === null) console.error("takedown: the page's owner has no account any more, so nobody was emailed");
    else await q.mail.send({ to, ...email });
  } catch (e) {
    console.error(`takedown: the page's owner was not emailed: ${whatFailed(e)}`);
  }
}

/** The links of `id`'s live revision asked of Web Risk, and the page taken down when one is listed. */
async function checkLinks(q: TakeDownQueries, outside: Outside, id: string, run: NightlyRun): Promise<void> {
  const page = await q.pageById(id);
  const live = page && (await q.published(page));
  // taken down or unpublished since the list was read: nothing of it is live to check
  if (!page || live?.status !== "published") return;
  let listed: Map<string, string[]>;
  try {
    // which links a page shows is its scene's to say: on one this server does not have, none could be asked about
    if (!sceneOf(live.page)) throw new Error("the page is on a scene this server does not have");
    listed = await outside.unsafe(addressesToCheck(live.page));
  } catch (e) {
    run.unchecked++;
    console.error(`nightly: a page's links could not be checked: ${whatFailed(e)}`);
    return;
  }
  const links = unsafeStops(live.page, listed).flatMap((s) => (s.kind === "unsafe" ? [{ slot: s.slot, name: s.name, url: s.url }] : []));
  if (links.length) {
    // the revision that was checked, and no other: one its owner published since was asked about then
    const done = await told(q.pageById, id, outside, (tell) => q.takeDown({ pageId: id, by: "check", revision: live.revision, links }, tell));
    if (!done.ok) throw new Error(`the take-down was refused (${done.reason}): ${done.problems.join("; ")}`);
    if (done.changed) {
      run.takenDown++;
      await tellOwner(q, page.userId, EMAIL.checked(page.handle!, links));
    }
  }
  await q.checked(id);
  run.checked++;
}

/**
 * One run of the nightly job's links' part, in its order: the links, then the addresses, starting a
 * page's work only while `inTime` says so (the route's clock, to NIGHTLY.linksMs). A failure for one
 * page is logged, and the run goes on. Two runs at once take nothing down twice and email nobody
 * twice: the second take-down of a page finds the revision it checked no longer live, and changes
 * nothing.
 */
export async function nightly(q: TakeDownQueries, outside: Outside, inTime: () => boolean): Promise<NightlyRun> {
  const run: NightlyRun = { checked: 0, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 };
  const due = await q.toCheck();
  for (const [i, id] of due.entries()) {
    if (!inTime()) { run.waiting += due.length - i; break; }
    try {
      await checkLinks(q, outside, id, run);
    } catch (e) {
      run.waiting++;
      console.error(`nightly: a page could not be checked or taken down: ${whatFailed(e)}`);
    }
  }
  const astray = await q.astray();
  for (const [i, page] of astray.entries()) {
    if (!inTime()) { run.waiting += astray.length - i; break; }
    try {
      // it logs why a render could not be done, and leaves the page as it was
      const now = await followAddressFor({ ...q, outside }, page.userId, page.id);
      if (now.status === "published" && now.page.handle === page.handle) run.followed++;
      else run.waiting++;
    } catch (e) {
      run.waiting++;
      console.error(`nightly: a page's address could not be followed: ${whatFailed(e)}`);
    }
  }
  return run;
}

/**
 * The admin takes a page down for `reason` (/admin's button, item 11b, whose action checks first
 * that who is asking is the admin, as app/admin/page.tsx does): live or not, and held until the
 * admin allows it again. The edge is told inside the transaction where publishing is set up (with
 * none, nothing can be at the edge, and the hold is the database's alone). Its owner is sent email
 * 2 when this changed something.
 */
export async function takeDownFor(q: TakeDownQueries, input: { adminId: string; pageId: string; reason: TakeDownReason }): Promise<Done> {
  const page = await q.pageById(input.pageId);
  if (!page) return { ok: false, reason: "not-found", problems: ["There is no such page."] };
  const ask = (tell: TellEdge | undefined) => q.takeDown({ pageId: page.id, by: "admin", adminId: input.adminId, reason: input.reason }, tell);
  const done = q.outside ? await told(q.pageById, page.id, q.outside, ask) : await ask(undefined);
  if (done.ok && done.changed) {
    if (page.handle === null) console.error("takedown: the page has no address, so its owner was not emailed");
    else await tellOwner(q, page.userId, EMAIL.held(page.handle, input.reason));
  }
  return done;
}
