// What the web app's tests stand in with, defined once for all of them (test/activation, address,
// drafts and publishing): the ids of a person, their page and someone else; their page as
// @scena/db returns it; the person signed in; and a thing that fails whatever touches it.
import type { Page } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import type { Asking } from "../drafts/save.ts";

export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

export const USER = "0b7e7dee-87b4-4a43-9a9a-6f1c0b2d9a11", PAGE = "6f9619ff-8b86-4d01-b42d-00c04fc964ff", OTHER = "11111111-2222-4333-8444-555555555555";

/** The person's page as @scena/db returns it: no address yet, at draft revision 3, never published; `over` has what differs. */
export const pageRow = (over: Partial<Page> = {}): Page => ({
  id: PAGE, userId: USER, handle: null, previousHandle: null, handleChangedAt: null, draft: clone(PIA_PAGE), draftRevision: 3,
  status: "draft", publishedRevisionId: null, takenDown: null, createdAt: new Date(0), updatedAt: new Date(0), ...over,
});

export const signedIn: Asking = { ok: true, account: { id: USER } };

/** Fails whatever touches it: for what must not be asked. */
export const untouchable = <T extends object>(what: string): T => new Proxy({} as T, { get(_, key) { throw new Error(`${what} was asked for ${String(key)}`); } });
