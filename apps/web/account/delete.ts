// The deletion of an account (sheets U and X, approved by the founder on 8 December 2026; issue 27,
// plan §7.1), in its order, and what finishes one that stopped. This file is given who is asking,
// the queries of @scena/db, the world outside and the sign-in's removal rather than a session, a
// database and the network, so that each decision, and each place it can stop, is tested without
// them (test/account.test.ts), as publishing/decide.ts is. docs/adr/0017-legal-and-privacy.md has
// the order and what is true after a stop at each step.
//
// - Whoever asks is asked again, first: the session, then the address typed, which must be the
//   account's; nothing is touched before both.
// - Then, in this order, each step safe to ask for again, so that a deletion that stops can be
//   asked for again and finishes, and none leaves something nothing will remove:
//   1. the page unpublished, as its owner unpublishes it (packages/db, unpublishPage, the edge told
//      inside its transaction): its address says "Nothing here yet" at once (the edge keeps what it
//      read a minute), and the app says it is not published; and "the version before" ends for
//      every version it has (`closing`), whose files go next;
//   2. every file under the page in storage, listed until none is left: each revision's page and
//      link preview image, and any no row names (an upload whose publish failed), each batch of
//      removals waited for whole, so that nothing goes on behind the answer;
//   3. the account's customer at Stripe, for an account that ever paid: deleted there, which
//      cancels its subscription at once, so that nothing is charged for an account that no longer
//      exists; then its row in the database (packages/db, forgetSubscription). Stripe not answering
//      stops the deletion here, as storage not answering does (docs/adr/0021-pro.md, Decision 8);
//   4. the database, one transaction (packages/db, deleteAccount): the page goes with its drafts,
//      revisions and reports, its addresses and its domains are held, the audit entries lose its
//      addresses, its domains' names and its links, and the account is marked deleted; the pointers
//      (its domain's among them) are taken away inside it, in the order the page's operations take
//      turns on its row, so that the address and the domain say "No page here". A publish that came
//      in between (from another tab) sends it round again from 1;
//   4b. its domains' hostnames deleted at Cloudflare (item 22), best effort: what fails is the
//      nightly job's (domains/domains.ts, dropAtCloudflare), the names held meanwhile;
//   5. the sign-in at Supabase Auth: the user, its identities and its sessions;
//   6. the account's row (packages/db, forgetAccount);
//   7. the browser's session, and email 4, best effort.
// - A stop before 4 has gone through leaves the account as it was, its page unpublished at an
//   address that says so, or as it was, and on Free once 3 is past: the person is told, and asks
//   again. A stop at 5 or 6 leaves an account marked deleted, gone to the app, which the nightly job
//   finishes (finishDeletions): the person is told it is deleted.

import type { AtTheEdge, Deleted, Published, TellEdge, ToDelete } from "@scena/db";
import { pageFiles } from "@scena/edge/contract";
import { field } from "../auth/sign-in-state.ts";
import { whatFailed, type Asking } from "../drafts/save.ts";
import { pointersOf, told } from "../publishing/edge.ts";
import type { Mailer, Outside } from "../publishing/outside.ts";
import type { DeleteState } from "./answer.ts";
import { DELETE, deletedEmail } from "./messages.ts";

/** What finishing a deletion needs: the sign-in's removal and the account's row's. */
export interface FinishQueries {
  /** Removes the account's sign-in at Supabase Auth (auth/supabase.ts, removeSignIn); null where this server has no secret key for it (auth/env.ts, secretKey). */
  removeSignIn: ((userId: string) => Promise<void>) | null;
  /** Removes the row of an account marked deleted (packages/db, forgetAccount). */
  forgetAccount(userId: string): Promise<boolean>;
}

/** What the deletion needs. */
export interface DeleteQueries extends FinishQueries {
  /** Who is asking, from the session (auth/server.ts, whoIsAsking). */
  who(): Promise<Asking>;
  /** What the deletion has to remove of the account, read afresh (packages/db, accountToDelete). */
  toDelete(userId: string): Promise<ToDelete | null>;
  /** Unpublishes the page, telling the edge inside its transaction, and ends "the version before" for every version it has (packages/db, unpublishPage). */
  unpublish(input: { pageId: string; userId: string; closing: true }, tell: TellEdge): Promise<Published>;
  /** The deletion's transaction (packages/db, deleteAccount). */
  remove(input: { userId: string; seen: readonly string[] }, forget?: (page: AtTheEdge) => Promise<void>): Promise<Deleted>;
  /** Storage and the pointers (publishing/outside.ts), or null where publishing is not set up (publishing/config.ts). */
  outside: Pick<Outside, "point" | "forget" | "list" | "remove"> | null;
  /** Deletes the account's customer at Stripe (billing/stripe.ts), then its row (packages/db, forgetSubscription); null where billing is not set up (billing/config.ts). */
  endBilling: ((userId: string, customer: string) => Promise<void>) | null;
  /** Ends this browser's session (auth/server.ts, endSession). */
  signOut(): Promise<void>;
  mail: Mailer;
  /** Deletes the page's domains' hostnames at Cloudflare (domains/domains.ts, dropAtCloudflare), best effort, the nightly job doing what fails: how many are left. */
  dropDomains(rows: readonly { hostname: string; cloudflareId: string }[]): Promise<number>;
}

/**
 * What the deletion came to: done, with the page that was deleted (null for an account that had
 * none), whose work this browser may keep (account/here.ts); the form's answer; or no one signed in
 * (the sign-in page, as the account page answers them).
 */
export type DeleteAnswer = { deletedPage: string | null } | "signed-out" | DeleteState;

/** How many times the page is read again when a publish came in between its files' removal and the transaction; past that, it could not be finished. */
const TRIES = 3;
/** How many files are removed at once: a page with many revisions goes in a few seconds, without storage being asked hundreds of things at a time. */
const AT_ONCE = 8;

/** Takes away what the page's addresses show at the edge, each of its keys in turn (publishing/edge.ts): none for a page never published or with no address. */
const forgetAll = async (outside: Pick<Outside, "forget">, page: AtTheEdge) => { for (const [key] of pointersOf(page, new Date())) await outside.forget(key); };

/**
 * Step 2: every file under the page in storage, listed (a thousand at most an answer) and removed,
 * eight at a time, each eight waited for whole, and listed again until none is left: so that a
 * file no row names goes too, and no removal is still on its way once this answers. A key listed
 * again after its removal throws: storage did not remove it, and the deletion stops.
 */
async function removeFiles(outside: Pick<Outside, "list" | "remove">, pageId: string): Promise<void> {
  const removed = new Set<string>();
  for (let keys = await outside.list(pageFiles(pageId)); keys.length; keys = await outside.list(pageFiles(pageId))) {
    if (keys.some((key) => removed.has(key))) throw new Error("storage still lists a file it said it removed");
    for (let i = 0; i < keys.length; i += AT_ONCE) {
      const batch = await Promise.allSettled(keys.slice(i, i + AT_ONCE).map((key) => outside.remove(key)));
      const failed = batch.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    }
    for (const key of keys) removed.add(key);
  }
}

/** The address typed and the account's are one, as the database compares addresses (citext): whatever the case of the letters, and the spaces around it left out. */
const sameAddress = (typed: string, email: string): boolean => typed.trim().toLowerCase() === email.toLowerCase();

/**
 * Steps 4 and 5, best effort: the sign-in, then the account's row, which goes only once the sign-in
 * has. What fails is logged, by the account's id alone, and the nightly job finishes it. Answers
 * whether both went.
 */
export async function finishDeletion(q: FinishQueries, userId: string): Promise<boolean> {
  try {
    if (!q.removeSignIn) throw new Error("this server has no secret key to remove a sign-in with");
    await q.removeSignIn(userId);
    await q.forgetAccount(userId);
    return true;
  } catch (e) {
    console.error(`account: the deleted account ${userId} is not removed yet, and the nightly job tries again: ${whatFailed(e)}`);
    return false;
  }
}

/**
 * The deletion's form, sent (app/account/DeleteForm.tsx): who is asking, the address typed, then
 * the deletion in its order. The page deleted once the transaction has gone through, whatever came
 * of the steps after it; "signed-out" when no one is (a session that is gone, another tab's deletion
 * included); otherwise the problem, said with the field it is about and what was typed, which the
 * form shows again.
 */
export async function deleteAccountFor(q: DeleteQueries, form: FormData): Promise<DeleteAnswer> {
  // First, and before anything sent is read: without a session nothing is asked of the database.
  const asking = await q.who();
  const typed = field(form, "email");
  const again = (problem: string, about: DeleteState["field"] = null): DeleteState => ({ problem, field: about, typed });
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : again(DELETE.unavailable);
  const userId = asking.account.id;
  let toDelete: ToDelete | null;
  try {
    toDelete = await q.toDelete(userId);
  } catch (e) {
    console.error(`account: the account to delete could not be read: ${whatFailed(e)}`);
    return again(DELETE.unavailable);
  }
  // marked deleted since the session was read: its deletion has gone through, in another tab
  if (!toDelete || toDelete.marked) return "signed-out";
  if (!sameAddress(typed, toDelete.email)) return again(DELETE.wrong, "email");
  // A page once published has files and pointers, which only publishing's settings reach; a sign-in
  // goes only with the secret key; a customer at Stripe only with billing's. Without any of them
  // nothing is begun.
  const outside = q.outside;
  if (!q.removeSignIn || (!outside && toDelete.page !== null && toDelete.page.status !== "draft") || (toDelete.customer !== null && !q.endBilling)) return again(DELETE.notSetUp);

  // the page as the database has it now, for the edge to be told again when the unpublish fails (told)
  const pageNow = async (id: string) => (await q.toDelete(id))?.page ?? null;
  let done: Extract<Deleted, { ok: true }> | null = null;
  try {
    for (let tries = 0; tries < TRIES && !done; tries++) {
      const page: ToDelete["page"] = toDelete.page;
      if (page && outside) {
        // a page never published has no pointer and no version; its files, if a first publish failed, are listed all the same
        if (page.status !== "draft") {
          const off = await told(pageNow, userId, outside, (tell) => q.unpublish({ pageId: page.id, userId, closing: true }, tell));
          if (!off.ok) throw new Error(`the page was not unpublished (${off.reason}): ${off.problems.join("; ")}`);
        }
        await removeFiles(outside, page.id);
      }
      // the customer at Stripe, and then its row: read again when the transaction sends this round
      // again, so asked once (and a customer Stripe has deleted already is done)
      if (toDelete.customer !== null) await q.endBilling!(userId, toDelete.customer);
      const r = await q.remove({ userId, seen: page?.revisions ?? [] }, outside ? (p) => forgetAll(outside, p) : undefined);
      if (r.ok) done = r;
      else if (r.reason !== "moved") throw new Error(`the deletion was refused (${r.reason}): ${r.problems.join("; ")}`);
      else {
        // a publish came in between: the page is unpublished again and its files listed again, the next time round
        const now = await q.toDelete(userId);
        if (!now) throw new Error("the account went away while it was being deleted");
        toDelete = now;
      }
    }
    if (!done) throw new Error(`the page was published again each of ${TRIES} times it was read`);
  } catch (e) {
    console.error(`account: the deletion stopped before it was done, and can be asked for again: ${whatFailed(e)}`);
    return again(DELETE.unfinished);
  }

  // the page's domains, held by the transaction, their pointers forgotten in it: their hostnames at Cloudflare
  if (done.atCloudflare.length) await q.dropDomains(done.atCloudflare).catch((e: unknown) => console.error(`account: the deleted page's domain is still at Cloudflare: ${whatFailed(e)}`));
  await finishDeletion(q, userId);
  await q.signOut().catch((e: unknown) => console.error(`account: the session could not be ended: ${whatFailed(e)}`));
  // only the request whose transaction did it: two at once send one email
  if (done.changed) {
    await q.mail.send({ to: toDelete.email, ...deletedEmail(toDelete.email, done.at, done.held) })
      .catch((e: unknown) => console.error(`account: the deleted account's owner was not emailed: ${whatFailed(e)}`));
  }
  return { deletedPage: toDelete.page?.id ?? null };
}

/** What finishing the deletions that stopped needs (the nightly job's part): the accounts marked deleted, and what is over of the holds and the limits. */
export interface FinishingQueries extends FinishQueries {
  /** The accounts marked deleted, the longest waiting first (packages/db, accountsBeingDeleted). */
  beingDeleted(): Promise<string[]>;
  /** Removes the holds that are over (packages/db, endHolds). */
  endHolds(): Promise<number>;
  /** Removes the accounts' turns that count no more for a limit (packages/db, forgetTurns). */
  forgetTurns(): Promise<void>;
}

/** What the nightly job's part did, in numbers: accounts finished, accounts still waiting, and holds removed that were over. */
export interface Finished {
  finished: number;
  waiting: number;
  holdsEnded: number;
}

/**
 * The nightly job's part (app/nightly/route.ts): every account marked deleted whose sign-in or row
 * a request could not remove is removed now (finishDeletion), while there is time (`inTime`); and
 * the rows of holds that are over are removed, so that nothing of an address is kept past its hold,
 * and the turns that count no more, so that when an account did something is not kept past its limit.
 * It names no account in its answer.
 */
export async function finishDeletions(q: FinishingQueries, inTime: () => boolean): Promise<Finished> {
  const run: Finished = { finished: 0, waiting: 0, holdsEnded: 0 };
  const marked = await q.beingDeleted();
  for (const [i, id] of marked.entries()) {
    if (!inTime()) { run.waiting += marked.length - i; break; }
    if (await finishDeletion(q, id)) run.finished++;
    else run.waiting++;
  }
  run.holdsEnded = await q.endHolds();
  await q.forgetTurns();
  return run;
}
