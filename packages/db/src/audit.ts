// The audit log: one row for each thing worth being able to account for later, such as a
// publish, a domain change or a plan change (plan §5). Entries are only ever added; the one change
// made to them is an account's deletion, which leaves them with no account and takes out of their
// details what names its page's addresses or links (account.ts, deleteAccount).

import type { Database } from "./client.ts";
import { auditLog } from "./schema.ts";

export interface AuditEntry {
  id: number;
  /** Who did it: null for the system, or once the account is gone. */
  userId: string | null;
  /**
   * What was done, as a dotted name: "page.publish". A page's address writes three: its first
   * ("handle.choose"), a change ("handle.change"), and one taken from it ("handle.release").
   * Publishing writes five (revisions.ts): "page.publish", "page.unpublish",
   * "page.publish-before", "page.follow-address", the live page made live at its new
   * address after a change of address, which nobody pressed Publish for, and "page.follow-plan",
   * the live page given its badge back once its account's Pro ended. The plan's changes are
   * billing.ts's "plan.*" (planChange, recordLapses). Taking a page down for
   * abuse writes two: "page.take-down", by the admin or by nobody (the nightly check), and
   * "page.allow-publishing", the admin's hold lifted; and the admin dismissing a page's reports,
   * "page.dismiss-reports".
   */
  action: string;
  /** What it was done to, as kind and id: "page:<id>". */
  target: string;
  /** The details: what changed, and from and to what. An account's deletion takes the page's addresses and links out of them (account.ts). */
  meta: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Writes one entry. The caller is the app's own code, so a failure throws. Given a transaction,
 * the entry is written in it, and goes if the change it records does.
 */
export async function writeAudit(db: Pick<Database, "insert">, entry: { userId: string | null; action: string; target: string; meta?: Record<string, unknown> }): Promise<AuditEntry> {
  if (!entry.action || !entry.target) throw new Error("An audit entry needs an action and a target.");
  const [row] = await db.insert(auditLog).values({ userId: entry.userId, action: entry.action, target: entry.target, meta: entry.meta ?? {} }).returning();
  return row!;
}
