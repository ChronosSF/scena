// What the server actions of the address picker decide (actions.ts). This file is given who is
// asking and the queries of @scena/db rather than a session and a database, so that each
// decision is tested without either (test/address.test.ts), as drafts/save.ts is.
//
// - Who is asking comes from the session alone, and is asked before anything sent is read. Their
//   one page is found from their id: nothing sent names an account or a page.
// - The rules are the database package's own. The check asks handleAvailability, and is advice;
//   the claim asks changeHandle, which checks everything again in its own transaction, so its
//   answer is the one that counts, whatever the check said.
// - An address that cannot be taken comes back with up to FREE_MAX free ones near it, made from
//   the name on the page and from what was typed; one check asks about NEAR_MAX at most.
// - Each check takes one of the account's turns first (`turn`, packages/db, limits.ts), whatever the
//   address: one against the rule is answered with free ones near it, which are read. With none left
//   the answer is `limited`, and nothing is read. A claim takes none of these: it is no check, and
//   changeHandle holds the changes of an address to a limit of their own.
// - A claim changes what addresses show, so it tells the edge, inside its transaction, as the
//   publishing operations do (publishing/edge.ts), once the page has been published: the new
//   address leads to the page, and the one it left to the new one while it is held. A page never
//   published has no pointers, and its claim asks nothing of KV. On a server where publishing is
//   not set up there is no edge to tell, and the claim is the database's alone.
// - Once it has gone through, a page that is live is made live at its address (`follow`, the
//   publish pipeline's, publishing/decide.ts): the live work rendered again there, so that its
//   tags, its badge's link and its link preview image name it. That never undoes the claim, and
//   the answer says what is published after it.
//
// docs/adr/0008-handles.md, docs/adr/0014-publish-pipeline.md

import { heldHandle, type HandleAvailability, type Limited, type Page, type Result, type TellEdge } from "@scena/db";
import { HANDLE_MAX, isHandle, suggestHandle } from "@scena/scene";
import { isObject, whatFailed, type DraftQueries } from "../drafts/save.ts";
import type { Published } from "../publishing/answer.ts";
import { told } from "../publishing/edge.ts";
import type { Outside } from "../publishing/outside.ts";
import type { AddressQuestion, CheckAnswer, ClaimAnswer, NotTakeable } from "./answer.ts";

/** What the decisions need: who is asking, and the address queries of @scena/db on the app's database. */
export interface AddressQueries extends Pick<DraftQueries, "who" | "pageOf" | "published"> {
  /** Notes a check of the account's when it may ask now, and answers whether it may (packages/db, takeCheckTurn). */
  turn(userId: string): Promise<boolean>;
  availability(userId: string, handle: string): Promise<HandleAvailability>;
  change(input: { pageId: string; userId: string; handle: string }, tell: TellEdge | undefined): Promise<Result<{ page: Page }> | Limited>;
  /** Where the edge is told what the page's addresses show (KV, publishing/edge.ts), or null where publishing is not set up. */
  edge: Pick<Outside, "point" | "forget"> | null;
  /**
   * After a claim: the page that is live made live at its address, and what is published then
   * (publishing/decide.ts, followAddressFor). It fails nothing it cannot do; it throws only when
   * what is published cannot be read.
   */
  follow(userId: string, pageId: string): Promise<Published>;
}

/** The most addresses near one that cannot be taken that a single check asks about. */
export const NEAR_MAX = 6;
/** The most free ones it offers. */
export const FREE_MAX = 3;

// What the near ones end in, after what was typed: words an illustrator's page might say, then
// numbers, which are seldom all taken.
const ENDINGS = ["draws", "studio", "art", "2", "3"];

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const notTakeable = (reason: string): reason is NotTakeable => reason === "invalid" || reason === "reserved" || reason === "taken";

/** What was sent, read as a question: anything that is not text is no text. */
export function questionOf(sent: unknown): AddressQuestion {
  const s = isObject(sent) ? sent : {};
  return { address: text(s.address), name: text(s.name) };
}

/** `base` with `-ending` after it, cut so that the whole is a handle's length at most. */
function endingWith(base: string, ending: string): string {
  let cut = base.slice(0, HANDLE_MAX - ending.length - 1);
  while (cut.endsWith("-") || cut.endsWith("_")) cut = cut.slice(0, -1);
  return `${cut}-${ending}`;
}

/**
 * The addresses to try when `typed` cannot be taken, in the order they are offered: what was
 * typed made into a handle, the name on the page as one and run together, then what was typed
 * (or, when nothing of it is a handle, the name) with an ending. Each follows the handle rule,
 * none is what was typed, and there are NEAR_MAX at most. Linear in what it is given
 * (suggestHandle stops reading once it has more than a handle holds).
 */
export function nearAddresses(typed: string, name: string): string[] {
  const fromTyped = suggestHandle(typed), fromName = suggestHandle(name);
  const base = fromTyped ?? fromName;
  const near = new Set<string>();
  for (const h of [fromTyped, fromName, fromName?.replace(/[-_]/g, ""), ...ENDINGS.map((e) => base && endingWith(base, e))]) {
    if (h && isHandle(h) && h !== typed) near.add(h);
  }
  return [...near].slice(0, NEAR_MAX);
}

/** Up to FREE_MAX of the near ones that are free for the person, asked in turn. */
async function freeNear(q: AddressQueries, userId: string, asked: AddressQuestion): Promise<string[]> {
  const free: string[] = [];
  for (const h of nearAddresses(asked.address, asked.name)) {
    if (free.length === FREE_MAX) break;
    const a = await q.availability(userId, h);
    if (a.ok && a.state === "free") free.push(h);
  }
  return free;
}

/** Whether the asking person may take the address they typed, with free ones near it when not. */
export async function addressCheck(q: AddressQueries, sent: unknown): Promise<CheckAnswer> {
  // First, and before anything sent is read: without a session nothing is asked of the database, and nothing counted.
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  const asked = questionOf(sent);
  try {
    if (!(await q.turn(asking.account.id))) return { ok: false, reason: "limited" };
    const a = await q.availability(asking.account.id, asked.address);
    if (a.ok) return a.state === "held" ? { ok: true, state: "held", until: a.until } : { ok: true, state: a.state };
    if (!notTakeable(a.reason)) return notAnswered("checked", a.reason, a.problems);
    return { ok: false, reason: a.reason, free: await freeNear(q, asking.account.id, asked) };
  } catch (e) {
    console.error(`address: the address could not be checked: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * Gives the asking person's page the address they chose, or moves it there, then makes the page
 * that is live live there (`follow`). The answer says where the page is now, the draft revision
 * the change moved it to, what the address it left does now (heldHandle), and what is published
 * after it all, for the browser to carry on from.
 */
export async function addressClaim(q: AddressQueries, sent: unknown): Promise<ClaimAnswer> {
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  const userId = asking.account.id;
  const { address } = questionOf(sent);
  try {
    const page = await q.pageOf(userId);
    if (!page) return { ok: false, reason: "no-page" };
    // Read before the change: a read that fails then changes nothing, and once the change has gone
    // through, this is what the answer says should what is published after it not be read.
    const before = await q.published(page);
    const input = { pageId: page.id, userId, handle: address };
    const changed = q.edge ? await told(q.pageOf, userId, q.edge, (tell) => q.change(input, tell)) : await q.change(input, undefined);
    // before `follow`: a change refused at its limit takes no publish turn
    if (!changed.ok && changed.reason === "limited") return { ok: false, reason: "limited", again: changed.again };
    if (!changed.ok) return notTakeable(changed.reason) ? { ok: false, reason: changed.reason } : notAnswered("changed", changed.reason, changed.problems);
    const held = heldHandle(changed.page, new Date());
    const published = await q.follow(userId, page.id).catch((e: unknown) => {
      console.error(`address: what is published after the change could not be read: ${whatFailed(e)}`);
      return before;
    });
    return { ok: true, address: changed.page.handle ?? address, revision: changed.page.draftRevision, held: held && { address: held.handle, until: held.until }, published };
  } catch (e) {
    console.error(`address: the address could not be changed: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}

// A refusal the person cannot act on (the page went away between the read and the write): the
// reason goes to the server's log, and the browser is told it could not be done just now.
function notAnswered(what: string, reason: string, problems: string[]): { ok: false; reason: "unavailable" } {
  console.error(`address: the address was not ${what} (${reason}): ${problems.join("; ")}`);
  return { ok: false, reason: "unavailable" };
}
