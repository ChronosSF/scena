// An account's subscription at Stripe, as the web app writes what Stripe answered (src/billing.ts;
// docs/adr/0021-pro.md), against a real Postgres. Runs when DATABASE_URL is set, in a database of its
// own (test/database.ts); without it every test here is reported as skipped. The rules of what Stripe
// answered, and of which plan a row makes an account, are the web app's (apps/web/test/billing.test.ts,
// apps/web/test/stats-page.test.ts); this file holds the row and the record of the plan's changes.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { accountExport, accountToDelete, createUser, forgetAccount, forgetSubscription, noteSubscription, subscriptionOf, SUBSCRIPTION_STATUSES, type Database, type Subscription } from "../src/index.ts";
import { planChange } from "../src/billing.ts";
import { migrate } from "../src/migrate.ts";
import { auditLog, subscriptions, users } from "../src/schema.ts";
import { brokenUnique } from "../src/result.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "./database.ts";

const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
const YEAR_ON = new Date("2027-12-12T10:15:00.000Z");
const sub = (n: number, over: Partial<Subscription> = {}): Omit<Subscription, "graceUntil"> => ({
  customer: `cus_T${n}`, subscription: `sub_T${n}`, plan: "pro", every: "year", status: "active", paidUntil: YEAR_ON, cancelling: false, ...over,
});

describe("the record of a plan's changes (src/billing.ts, planChange)", () => {
  const row = (over: Partial<Subscription> = {}): Subscription => ({ ...sub(1), graceUntil: null, ...over });
  test("a subscription new to the row, paid for: started, with how often; cancelled at its end, with the day; that taken back; nothing else", () => {
    expect(planChange(null, row())).toEqual({ action: "plan.start", meta: { every: "year" } });
    expect(planChange(row({ subscription: "sub_Old", status: "canceled" }), row({ every: "month" }))).toEqual({ action: "plan.start", meta: { every: "month" } });
    expect(planChange(null, row({ status: "trialing" }))).toEqual({ action: "plan.start", meta: { every: "year" } });
    for (const status of SUBSCRIPTION_STATUSES.filter((s) => s !== "active" && s !== "trialing")) expect(planChange(null, row({ status })), status).toBeNull();
    expect(planChange(row(), row({ cancelling: true }))).toEqual({ action: "plan.cancel", meta: { until: "2027-12-12" } });
    expect(planChange(row({ cancelling: true }), row())).toEqual({ action: "plan.resume", meta: {} });
    expect([planChange(row(), row()), planChange(row(), row({ status: "past_due" })), planChange(row({ cancelling: true }), row({ cancelling: true, paidUntil: new Date() }))]).toEqual([null, null, null]);
  });
});

if (!DATABASE_URL) process.stderr.write("packages/db/test/billing.test.ts: the database tests are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("an account's subscription (needs DATABASE_URL)", () => {
  let t: TestDatabase;
  let db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  let people = 0;
  const someone = async () => ok(await createUser(db, { id: randomUUID(), email: `bill${++people}@example.com` })).user.id;
  const entries = async (userId: string) => (await db.select({ action: auditLog.action, target: auditLog.target, meta: auditLog.meta }).from(auditLog).where(eq(auditLog.userId, userId)).orderBy(auditLog.id));

  test("written as Stripe said it, read back the same; none for an account that never paid, or an id that is none", async () => {
    const id = await someone();
    expect(await subscriptionOf(db, id)).toBeNull();
    expect(await subscriptionOf(db, "not-a-uuid")).toBeNull();
    await noteSubscription(db, id, sub(1));
    expect(await subscriptionOf(db, id)).toEqual({ ...sub(1), graceUntil: null });
  });

  test("the record of each change, once, in the same transaction: started, cancelled, taken back, a new subscription; nothing of Stripe's references in it, its target the plan", async () => {
    const id = await someone();
    const said = [
      await noteSubscription(db, id, sub(2)),
      // a reload of the way back: the same, nothing recorded
      await noteSubscription(db, id, sub(2)),
      await noteSubscription(db, id, sub(2, { cancelling: true })),
      await noteSubscription(db, id, sub(2)),
      // a later subscription of the same customer, monthly
      await noteSubscription(db, id, sub(2, { subscription: "sub_T2b", every: "month" })),
    ].map((r) => r.recorded);
    expect(said).toEqual(["plan.start", null, "plan.cancel", "plan.resume", "plan.start"]);
    expect(await entries(id)).toEqual([
      { action: "plan.start", target: "plan:pro", meta: { every: "year" } },
      { action: "plan.cancel", target: "plan:pro", meta: { until: "2027-12-12" } },
      { action: "plan.resume", target: "plan:pro", meta: {} },
      { action: "plan.start", target: "plan:pro", meta: { every: "month" } },
    ]);
    expect(JSON.stringify(await entries(id))).not.toMatch(/cus_|sub_/);
  });

  test("two at once (two reloads of the way back) take turns on the row: the start recorded once", async () => {
    const id = await someone();
    const both = await Promise.all([noteSubscription(db, id, sub(3)), noteSubscription(db, id, sub(3))]);
    expect(both.map((r) => r.recorded).sort()).toEqual(["plan.start", null].sort());
    expect((await entries(id)).map((e) => e.action)).toEqual(["plan.start"]);
  });

  test("item 21's grace is kept as it was by a write of what Stripe says", async () => {
    const id = await someone();
    await noteSubscription(db, id, sub(4));
    const grace = new Date("2027-12-19T10:15:00.000Z");
    await db.update(subscriptions).set({ graceUntil: grace }).where(eq(subscriptions.userId, id));
    await noteSubscription(db, id, sub(4, { status: "past_due" }));
    expect(await subscriptionOf(db, id)).toMatchObject({ status: "past_due", graceUntil: grace });
  });

  test("one account a customer, and a subscription: another account's is refused", async () => {
    const a = await someone(), b = await someone();
    await noteSubscription(db, a, sub(5));
    const refused = await noteSubscription(db, b, sub(5)).catch((e: unknown) => brokenUnique(e));
    expect(refused).toBe("subscriptions_customer_unique");
    expect(await subscriptionOf(db, b)).toBeNull();
  });

  test("the deletion reads the customer, removes the row once Stripe's customer is deleted, and the row goes with the account in any case; the export holds it", async () => {
    const id = await someone();
    expect((await accountToDelete(db, id))?.customer).toBeNull();
    await noteSubscription(db, id, sub(6));
    expect((await accountToDelete(db, id))?.customer).toBe("cus_T6");
    expect((await accountExport(db, id))?.account.plan).toEqual({ ...sub(6), graceUntil: null });
    expect(await forgetSubscription(db, id)).toBe(true);
    expect(await forgetSubscription(db, id)).toBe(false);
    expect([(await accountToDelete(db, id))?.customer, (await accountExport(db, id))?.account.plan]).toEqual([null, null]);
    // the row goes with the account
    const other = await someone();
    await noteSubscription(db, other, sub(7));
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, other));
    expect(await forgetAccount(db, other)).toBe(true);
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, other))).toEqual([]);
  });
});
