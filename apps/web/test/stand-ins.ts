// What the web app's tests stand in with, defined once for all of them (test/activation, address,
// drafts, publishing and the counts'): the ids of a person, their page and someone else; their page
// as @scena/db returns it; the person signed in; a thing that fails whatever touches it; and, for
// the counts (test/stats.test.ts, test/stats-page.test.ts), a data point as the Worker writes it and
// a page published on a test's own database.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { changeHandle, createPage, createUser, publishPage, type Database, type Page } from "@scena/db";
import { BLOBS } from "@scena/edge/contract";
import { PIA_PAGE } from "@scena/scenes";
import type { Point } from "../../../tools/outside.ts";
import type { Asking } from "../drafts/save.ts";

export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

export const USER = "0b7e7dee-87b4-4a43-9a9a-6f1c0b2d9a11", PAGE = "6f9619ff-8b86-4d01-b42d-00c04fc964ff", OTHER = "11111111-2222-4333-8444-555555555555";

/** The person's page as @scena/db returns it: no address yet, at draft revision 3, never published; `over` has what differs. */
export const pageRow = (over: Partial<Page> = {}): Page => ({
  id: PAGE, userId: USER, handle: null, previousHandle: null, handleChangedAt: null, draft: clone(PIA_PAGE), draftRevision: 3,
  status: "draft", publishedRevisionId: null, takenDown: null, domain: null, createdAt: new Date(0), updatedAt: new Date(0), ...over,
});

export const signedIn: Asking = { ok: true, account: { id: USER } };

/** Fails whatever touches it: for what must not be asked. */
export const untouchable = <T extends object>(what: string): T => new Proxy({} as T, { get(_, key) { throw new Error(`${what} was asked for ${String(key)}`); } });

/** A point as the Worker writes it (apps/edge/src/worker.ts: its blobs in the order of BLOBS), written at `at`; standing for `sampleInterval` beacons when given. */
export function point(at: number, b: { page: string; kind: "view" | "click"; slot?: string; referrer?: string; device?: string; country?: string }, sampleInterval?: number): Point {
  const values: Record<(typeof BLOBS)[number], string> = { page: b.page, kind: b.kind, slot: b.slot ?? "", referrer: b.referrer ?? "", device: b.device ?? "", country: b.country ?? "IT" };
  return { at: new Date(at), indexes: [b.page], blobs: BLOBS.map((name) => values[name]), ...(sampleInterval ? { sampleInterval } : {}) };
}

/** A page published once on `db`, Pia's desk at an address of its own, for an account of its own: as the rollup and the stats page find it. */
export async function publishedOn(db: Database, what = "counted"): Promise<{ pageId: string; userId: string; handle: string; email: string }> {
  const tag = randomBytes(4).toString("hex"), email = `${what}-${tag}@example.com`, handle = `${what}-${tag}`;
  const user = await createUser(db, { id: randomUUID(), email });
  if (!user.ok) throw new Error(user.problems.join("; "));
  const page = await createPage(db, { userId: user.user.id, draft: { ...clone(PIA_PAGE), handle } });
  if (!page.ok) throw new Error(page.problems.join("; "));
  const named = await changeHandle(db, { pageId: page.page.id, userId: user.user.id, handle });
  if (!named.ok) throw new Error(named.problems.join("; "));
  const r = await publishPage(db, { pageId: page.page.id, userId: user.user.id, revision: named.page.draftRevision, made: { id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") }, badge: false });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { pageId: page.page.id, userId: user.user.id, handle, email };
}
