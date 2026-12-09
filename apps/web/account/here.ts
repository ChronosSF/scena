// The work the studio kept in this browser for an account that is deleted (sheet U, "After
// deleting"): the studio's saved work, the copy it set aside and why, when the work last changed,
// and the record that says which page of the account the work was made from. Plain TypeScript
// with the browser's storage handed in, so that it is tested without one (test/account.test.ts);
// the deletion's form gives it the real storage once the server has said the account is deleted
// (app/account/DeleteForm.tsx). docs/adr/0017-legal-and-privacy.md
//
// The record decides: it names the account's page whose work this browser keeps, so only when it
// names the page just deleted is anything removed. The studio keeps one piece of work in a browser,
// and once a person signs in there it is their account's (what they tried first becomes their page,
// or is set aside for it, drafts/autosave.ts), so the try-before-sign-up copy goes with it. Work the
// record does not name, another account's or a signed-out visitor's since, is left as it is, and so
// is the browser's random id for the counts (activation/visitor.ts), which is no work and names
// nobody.

import { ASIDE_KEY, ASIDE_WHY_KEY, SAVED_KEY } from "@scena/studio/saved";
import { CHANGED_KEY } from "../activation/visitor.ts";
import { RECORD_KEY } from "../drafts/messages.ts";

/**
 * Removes from `storage` the work kept for the page `pageId`, when the record names that page, and
 * answers whether it did; a browser that refuses storage, an account with no page, or a record of
 * another page (or none) removes nothing.
 */
export function forgetHere(storage: Pick<Storage, "getItem" | "removeItem"> | null, pageId: string | null): boolean {
  if (!storage || !pageId) return false;
  let record: unknown;
  try { record = JSON.parse(storage.getItem(RECORD_KEY) ?? "null"); } catch { return false; }
  if ((record as { pageId?: unknown } | null)?.pageId !== pageId) return false;
  for (const key of [SAVED_KEY, ASIDE_KEY, ASIDE_WHY_KEY, CHANGED_KEY, RECORD_KEY]) {
    try { storage.removeItem(key); } catch { /* a browser that refuses: nothing more can be done from here */ }
  }
  return true;
}
