// What the edge is told: the pointers in KV that say what a page's addresses show, written from
// the page's row by every operation that changes them (publish, unpublish, the version before, a
// claim or change of address, the render of the live page at its new address that follows a
// change, and a domain connected or let go), inside that operation's transaction (packages/db, TellEdge), and
// by the same operation when it changes nothing, so that doing it again mends an edge that was
// not told. A page never published has no pointers: its address is no one's page yet, and a
// claim of one asks nothing of KV. The database is the truth: when an operation fails after it
// may have told the edge, the edge is told again what the database says, and a pointer it was
// told that the database does not back is deleted (told). docs/adr/0014-publish-pipeline.md

import { heldHandle, type AtTheEdge, type TellEdge } from "@scena/db";
import { handleKey, hostKey, type Pointer } from "@scena/edge/contract";
import { whatFailed } from "../drafts/save.ts";
import type { Outside } from "./outside.ts";

/**
 * What a page's addresses show, as pointers by their keys (the contract, @scena/edge/contract),
 * from its first publish on: its address, its live revision or, taken down, none ("Nothing here
 * yet"); the address it left, leading to the new one while the page holds it (heldHandle); and its
 * own domain, from the moment it is connected (packages/db, connectDomain), showing what its address
 * shows, so that the page is there the moment Cloudflare has validated the name, whether or not
 * anyone is looking (docs/adr/0023-domains.md, Decision 4). A page never published, or with no
 * address, has none. A domain let go is not here, and whatever lets it go forgets its pointer
 * (domains/domains.ts).
 */
export function pointersOf(page: AtTheEdge, now: Date): [string, Pointer][] {
  if (page.handle === null || page.status === "draft") return [];
  const shown: Pointer = { pageId: page.id, revisionId: page.publishedRevisionId };
  const pointers: [string, Pointer][] = [[handleKey(page.handle), shown]];
  const held = heldHandle(page, now);
  if (held) pointers.push([handleKey(held.handle), { movedTo: page.handle, until: held.until.toISOString() }]);
  if (page.domain !== null) pointers.push([hostKey(page.domain), shown]);
  return pointers;
}

/** Tells the edge, through `outside`, what a page's addresses show: each of its pointers, in turn. */
export const teller = (outside: Pick<Outside, "point">): TellEdge => async (page) => {
  for (const [key, pointer] of pointersOf(page, new Date())) await outside.point(key, pointer);
};

/**
 * Runs an operation, giving it what tells the edge through `outside`. When it throws, it may have
 * told the edge something its transaction then undid (KV took a pointer, and the database did
 * not commit): the edge is told again what the page shows as the database has it now, if it can
 * be, each key the operation told that the database's page does not point is deleted (the address
 * a first publish would have pointed, a change of address undone), and the error goes on. A
 * failure to mend goes to the log; the next operation on the page tells it anyway.
 *
 * The page is found again by `findAgain(by)`: by its owner's id for the person's own operations
 * (getPageByUser: one page per person), and by the page's own id for a take-down, which is not its
 * owner's (getPageById, takedown.ts).
 */
export async function told<T>(findAgain: (by: string) => Promise<AtTheEdge | null>, by: string, outside: Pick<Outside, "point" | "forget">, operation: (tell: TellEdge) => Promise<T>): Promise<T> {
  const tell = teller(outside), keys = new Set<string>();
  try {
    // each key before it is written: KV may take a write whose answer is lost
    return await operation(async (page) => { for (const [key] of pointersOf(page, new Date())) keys.add(key); await tell(page); });
  } catch (e) {
    try {
      const page = await findAgain(by);
      const backed = new Set(page ? pointersOf(page, new Date()).map(([key]) => key) : []);
      if (page) await tell(page);
      for (const key of keys) if (!backed.has(key)) await outside.forget(key);
    } catch (again) {
      console.error(`publishing: the edge could not be told again what the page shows: ${whatFailed(again)}`);
    }
    throw e;
  }
}
