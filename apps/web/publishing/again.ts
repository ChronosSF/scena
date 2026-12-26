// Every live page rendered again when this server would render it otherwise than it is (issue 121): a
// published page is a file rendered once, so a change to its foot, its tags, its runtime or its scene
// reaches it only by being rendered again. The nightly job's last part (app/nightly/route.ts), each
// night, and by hand for a change that cannot wait for the night: GET /nightly?render, with the job's
// secret. This file is given the queries of @scena/db and the world outside rather than a database and
// the network, as decide.ts is (test/again.test.ts). docs/adr/0014-publish-pipeline.md
//
// - **How a page is known to be stale** (asRendered): the renderer is a pure function of what a
//   revision keeps, and a revision keeps the SHA-256 of the file it was rendered as. So its page is
//   rendered here once more, under its own ids, and hashed: another hash, and this server would render
//   it otherwise. Nothing has to be bumped when the renderer changes, nothing can be forgotten, and a
//   page the change does not touch is left alone. It takes a fifth of a millisecond a page.
// - So a run is every live page whose file is not this server's: one cut off anywhere has done what it
//   did, the next goes on from there, and one after the last does nothing.
// - **What is rendered** is the live revision's own document, its badge and its address included, as the
//   same work (packages/db, followRenderer): never the draft, which is only read past.
// - **The file it replaces** is removed by a later run, once no visitor can be sent to it any more
//   (packages/db, REPLACED_KEPT_MINUTES), as every run begins by doing. Its image stays where it is,
//   named by the new page too unless what draws it changed (decide.ts, upload).

import type { LiveRevision, Published as Done, Rendered, TellEdge } from "@scena/db";
import { pageKey } from "@scena/edge/contract";
import { whatFailed } from "../drafts/save.ts";
import { NO_SCENE, renderPublished, renderedAgain, type PublishingQueries } from "./decide.ts";
import { sha256Hex, type Outside } from "./outside.ts";
import { sceneOf } from "./rules.ts";

/**
 * How many pages one run renders at most. Each writes its pointers through Cloudflare's API, one for its
 * address and up to two more (the address it left, its domain), and the API takes 1,200 requests in five
 * minutes from one account and then none for the next five (read on 26 December 2026), a publish's
 * pointer included. So a run leaves people a quarter of them at the least, and the next one by hand
 * waits until its five minutes are over.
 */
export const RENDERED_A_RUN = 300;
/** How many pages are read from the database at once, to see which are stale. */
const READ_AT_ONCE = 100;

/** What rendering the live pages again needs: the publishing queries the pipeline has, and the database's lists. */
export interface AgainQueries extends Pick<PublishingQueries, "pageOf" | "turn" | "card"> {
  /** The live revision `of` rendered again as it is (packages/db, followRenderer). */
  followRenderer(input: { pageId: string; userId: string; of: string; made: Rendered | null }, tell: TellEdge): Promise<Done>;
  /** Every live page's id (packages/db, livePages). */
  live(): Promise<string[]>;
  /** The live revisions of those pages that are live at their address (packages/db, liveRevisions). */
  revisions(pageIds: string[]): Promise<LiveRevision[]>;
  /** The replaced pages whose files can go now (packages/db, filesToRemove), and one that has gone (noteFileRemoved). */
  replaced(): Promise<{ pageId: string; revisionId: string }[]>;
  fileRemoved(revisionId: string): Promise<void>;
}

/**
 * What a run did, in numbers: pages rendered again; pages it could not render, tried again by the next
 * run; pages left for the next run (stale and past RENDERED_A_RUN or out of time, or not looked at
 * before the time was up); and the files of replaced pages removed.
 */
export interface AgainRun {
  rendered: number;
  failed: number;
  waiting: number;
  removed: number;
}

/** Whether the file a live revision is served as is the one this server would make of it. Throws when it could make none. */
export async function asRendered({ pageId, live }: Pick<LiveRevision, "pageId" | "live">): Promise<boolean> {
  const scene = sceneOf(live.document);
  if (!scene) throw new Error(NO_SCENE);
  return (await sha256Hex(renderPublished(scene, live.document, { page: pageId, revision: live.id }, live.card))) === live.htmlSha256;
}

/**
 * One live page rendered again as this server renders it (decide.ts, renderedAgain): no plan asked and no
 * publish turn taken. Its badge and its address are the two other reasons' to change, which the nightly
 * job asks for before this, so that nothing changes here but what the renderer makes of the page. Web
 * Risk is not asked: the links are the same, and the nightly check asks about every live page's each
 * night, first of all. Answers what came of it: `passed` when another revision is live by then, or none,
 * its owner's doing, which stands.
 */
async function followRendererFor(q: AgainQueries, outside: Outside, { pageId, userId, live }: LiveRevision): Promise<"rendered" | "passed" | "failed"> {
  const page = { pageId, userId };
  const done = await renderedAgain(q, outside, page, "rendered again as this server renders it", { plan: async () => null, turn: false }, (made, tell) => q.followRenderer({ ...page, of: live.id, made }, tell));
  return done === null ? "failed" : done.changed ? "rendered" : "passed";
}

/**
 * One run: the files replaced long enough ago removed, then every live page looked at, and the stale
 * ones rendered again, one at a time, RENDERED_A_RUN at most, starting one only while `inTime` says so.
 * A failure on one page is logged, and the run goes on. Two runs at once render nothing twice: the
 * second finds the revision it looked at no longer live, and its files are taken back.
 */
export async function renderAgain(q: AgainQueries, outside: Outside, inTime: () => boolean): Promise<AgainRun> {
  const run: AgainRun = { rendered: 0, failed: 0, waiting: 0, removed: 0 };
  for (const { pageId, revisionId } of await q.replaced()) {
    if (!inTime()) break;
    try {
      await outside.remove(pageKey(pageId, revisionId));
      await q.fileRemoved(revisionId);
      run.removed++;
    } catch (e) {
      console.error(`nightly: the file of a page rendered again could not be removed: ${whatFailed(e)}`);
    }
  }
  const ids = await q.live();
  for (let i = 0, tried = 0; i < ids.length; i += READ_AT_ONCE) {
    if (!inTime()) { run.waiting += ids.length - i; break; }
    for (const page of await q.revisions(ids.slice(i, i + READ_AT_ONCE))) {
      try {
        if (await asRendered(page)) continue;
      } catch (e) {
        run.failed++;
        console.error(`nightly: a live page could not be rendered: ${whatFailed(e)}`);
        continue;
      }
      if (tried === RENDERED_A_RUN || !inTime()) { run.waiting++; continue; }
      tried++;
      const came = await followRendererFor(q, outside, page);
      if (came !== "passed") run[came]++;
    }
  }
  return run;
}
