// The list of people waiting to publish their own drawings (sheet AG; plan §9.2, Gate 1): joined by
// "Tell me when it can" in the studio's strip, left by "Leave the list" there and on the account page.
// Each is a press of the signed-in account's own: who is asking comes from the session, and nothing a
// browser sends names an account (gate/actions.ts takes no argument at all). This file is given who is
// asking and the two writes rather than a session and a database, so that its rules are tested
// without them (test/gate.test.ts). docs/adr/0024-gate-numbers.md, Decision 2

import type { Asking } from "../drafts/save.ts";
import { whatFailed } from "../drafts/save.ts";
import type { ListAnswer } from "./answer.ts";

export interface ListQueries {
  /** Who is asking, from the session (auth/server.ts, whoIsAsking). */
  who(): Promise<Asking>;
  /** packages/db, joinList: since when, or null for an account that is no more. */
  join(userId: string): Promise<Date | null>;
  /** packages/db, leaveList. */
  leave(userId: string): Promise<boolean>;
}

/** The session's account joins the list (`join` true) or leaves it; asked twice, the same. */
export async function listFor(q: ListQueries, join: boolean): Promise<ListAnswer> {
  const asking = await q.who();
  if (!asking.ok) return { ok: false, reason: asking.reason };
  try {
    // an account marked deleted since the session was read, in another tab, has no list to join
    if (join && (await q.join(asking.account.id)) === null) return { ok: false, reason: "signed-out" };
    if (!join) await q.leave(asking.account.id);
    return { ok: true };
  } catch (e) {
    console.error(`list: the account could not be ${join ? "put on" : "taken off"} the list: ${whatFailed(e)}`);
    return { ok: false, reason: "unavailable" };
  }
}
