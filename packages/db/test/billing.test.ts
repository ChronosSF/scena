// An account's subscription at Stripe, as the web app writes what Stripe answered (src/billing.ts;
// docs/adr/0021-pro.md), against a real Postgres. Runs when DATABASE_URL is set, in a database of its
// own (test/database.ts); without it every test here is reported as skipped. The rules of what Stripe
// answered, and of which plan a row makes an account, are the web app's (apps/web/test/billing.test.ts,
// apps/web/test/stats-page.test.ts); this file holds the row and the record of the plan's changes.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { accountExport, accountOfSubscription, accountToDelete, createUser, eventHandled, EVENTS_KEPT_DAYS, forgetAccount, forgetEvents, forgetSubscription, graceAfter, noteSubscription, recordLapses, subscriptionOf, SUBSCRIPTION_STATUSES, thank, type Database, type Subscription } from "../src/index.ts";
import { planChange } from "../src/billing.ts";
import { migrate } from "../src/migrate.ts";
import { auditLog, stripeEvents, subscriptions, users } from "../src/schema.ts";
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

  test("item 21: the row's ended at Stripe; its first payment confirmed (a start); paid again after a failure (a recovery); a renewal's payment failed and the seven days begun, with the day they end; each once, an end before all", () => {
    const grace = new Date("2027-12-19T10:15:00.000Z");
    for (const status of ["canceled", "incomplete_expired"] as const) expect(planChange(row({ status: "past_due" }), row({ status })), status).toEqual({ action: "plan.end", meta: {} });
    expect(planChange(row({ status: "canceled" }), row({ status: "canceled" }))).toBeNull();
    // a first payment never confirmed, expired: it was never Pro, and nothing ended
    expect(planChange(row({ status: "incomplete" }), row({ status: "incomplete_expired" }))).toBeNull();
    expect(planChange(row({ status: "incomplete" }), row())).toEqual({ action: "plan.start", meta: { every: "year" } });
    for (const status of ["past_due", "unpaid", "paused"] as const) expect(planChange(row({ status, graceUntil: grace }), row()), status).toEqual({ action: "plan.recover", meta: {} });
    expect(planChange(row(), row({ status: "past_due", graceUntil: grace }))).toEqual({ action: "plan.payment-failed", meta: { until: "2027-12-19" } });
    expect(planChange(row({ status: "past_due" }), row({ status: "past_due", graceUntil: grace }))).toEqual({ action: "plan.payment-failed", meta: { until: "2027-12-19" } });
    // a later failed attempt, the grace as it was: nothing
    expect(planChange(row({ status: "past_due", graceUntil: grace }), row({ status: "past_due", graceUntil: grace }))).toBeNull();
  });

  test("item 21: the grace a write leaves (graceAfter): begun when asked, past_due or unpaid and none there, never moved, gone in any other status, none for a new subscription; incomplete and paused never given one", () => {
    const first = new Date("2027-12-19T10:15:00.000Z"), later = new Date("2027-12-22T10:15:00.000Z");
    const before = row({ status: "past_due", graceUntil: first });
    expect(graceAfter(row(), { subscription: "sub_T1", status: "past_due" }, first)).toEqual(first);
    // unpaid at first sight (the past_due before it never heard of): begun too
    expect(graceAfter(row(), { subscription: "sub_T1", status: "unpaid" }, first)).toEqual(first);
    expect(graceAfter(before, { subscription: "sub_T1", status: "past_due" }, later)).toEqual(first);
    expect(graceAfter(before, { subscription: "sub_T1", status: "unpaid" })).toEqual(first);
    for (const status of ["active", "trialing", "canceled", "incomplete_expired", "incomplete", "paused"] as const) {
      expect(graceAfter(before, { subscription: "sub_T1", status }, later), status).toBeNull();
      expect(graceAfter(row({ status }), { subscription: "sub_T1", status }, later), status).toBeNull();
    }
    expect(graceAfter(before, { subscription: "sub_T9", status: "incomplete" }, later)).toBeNull();
    expect(graceAfter(row(), { subscription: "sub_T1", status: "past_due" })).toBeNull();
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
      // ended at Stripe (item 21), and a later subscription of the same customer, monthly
      await noteSubscription(db, id, sub(2, { status: "canceled" })),
      await noteSubscription(db, id, sub(2, { subscription: "sub_T2b", every: "month" })),
    ].map((r) => r.recorded);
    expect(said).toEqual(["plan.start", null, "plan.cancel", "plan.resume", "plan.end", "plan.start"]);
    expect(await entries(id)).toEqual([
      { action: "plan.start", target: "plan:pro", meta: { every: "year" } },
      { action: "plan.cancel", target: "plan:pro", meta: { until: "2027-12-12" } },
      { action: "plan.resume", target: "plan:pro", meta: {} },
      { action: "plan.end", target: "plan:pro", meta: {} },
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

  test("item 21: Stripe's event written in the same transaction as its work: handled once, a second time writes nothing; one whose write fails is not recorded, and is handled when it comes again", async () => {
    const a = await someone(), b = await someone();
    expect(await eventHandled(db, "evt_T10")).toBe(false);
    expect(await noteSubscription(db, a, sub(10), { event: "evt_T10" })).toEqual({ recorded: "plan.start", kept: false, seen: false });
    expect(await eventHandled(db, "evt_T10")).toBe(true);
    // sent again, even with another answer of Stripe's: nothing written
    expect(await noteSubscription(db, a, sub(10, { status: "canceled" }), { event: "evt_T10" })).toEqual({ recorded: null, kept: false, seen: true });
    expect((await subscriptionOf(db, a))?.status).toBe("active");
    // a write that fails (another account's customer) records nothing, the event included
    expect(await noteSubscription(db, b, sub(10), { event: "evt_T10b" }).catch((e: unknown) => brokenUnique(e))).toBe("subscriptions_customer_unique");
    expect(await eventHandled(db, "evt_T10b")).toBe(false);
    expect(await accountOfSubscription(db, "sub_T10")).toBe(a);
    expect(await accountOfSubscription(db, "sub_Nobody")).toBeNull();
  });

  test("item 21: another subscription is never written over the row's while the row's is paid for (two payment pages, both paid): kept, nothing recorded; once the row's has ended, it goes over it", async () => {
    const id = await someone();
    await noteSubscription(db, id, sub(11));
    expect(await noteSubscription(db, id, sub(11, { subscription: "sub_T11b" }))).toEqual({ recorded: null, kept: true, seen: false });
    expect((await subscriptionOf(db, id))?.subscription).toBe("sub_T11");
    // the row's own past its end (a renewal not yet told of) is not paid for now: the other goes over it
    expect(await noteSubscription(db, id, sub(11, { subscription: "sub_T11b" }), { now: YEAR_ON.getTime() + 1 })).toMatchObject({ recorded: "plan.start", kept: false });
    expect((await subscriptionOf(db, id))?.subscription).toBe("sub_T11b");
  });

  test("item 21: the grace begun once by a renewal's failure, never moved by a later attempt, gone once paid; a new subscription has none; the thank-you said once for the row's subscription, and again for a new one", async () => {
    const id = await someone(), first = new Date("2027-12-19T10:15:00.000Z"), later = new Date("2027-12-22T10:15:00.000Z");
    await noteSubscription(db, id, sub(12));
    expect([await thank(db, id, "sub_T12"), await thank(db, id, "sub_T12"), await thank(db, id, "sub_Other")]).toEqual([true, false, false]);
    expect((await noteSubscription(db, id, sub(12, { status: "past_due" }), { grace: first })).recorded).toBe("plan.payment-failed");
    expect((await noteSubscription(db, id, sub(12, { status: "past_due" }), { grace: later })).recorded).toBeNull();
    expect((await subscriptionOf(db, id))?.graceUntil).toEqual(first);
    expect((await noteSubscription(db, id, sub(12))).recorded).toBe("plan.recover");
    expect((await subscriptionOf(db, id))?.graceUntil).toBeNull();
    // thanked already for sub_T12; a new subscription (the first ended) is thanked for once more
    await noteSubscription(db, id, sub(12, { status: "canceled" }));
    await noteSubscription(db, id, sub(12, { subscription: "sub_T12b" }));
    expect([await thank(db, id, "sub_T12"), await thank(db, id, "sub_T12b")]).toEqual([false, true]);
    expect((await entries(id)).map((e) => e.action)).toEqual(["plan.start", "plan.payment-failed", "plan.recover", "plan.end", "plan.start"]);
  });

  test("item 21: Pro ended by the clock is recorded by the nightly job once a grace, with its day; old events' ids are forgotten, new ones kept", async () => {
    const id = await someone(), over = new Date(Date.now() - 60_000);
    await noteSubscription(db, id, sub(13));
    await noteSubscription(db, id, sub(13, { status: "past_due" }), { grace: over });
    const lapse = async () => (await entries(id)).filter((e) => e.action === "plan.lapse");
    await recordLapses(db);
    await recordLapses(db);
    expect(await lapse()).toEqual([{ action: "plan.lapse", target: "plan:pro", meta: { on: over.toISOString().slice(0, 10) } }]);
    // one whose grace is ahead, or with none, is not
    const ahead = await someone();
    await noteSubscription(db, ahead, sub(14));
    await noteSubscription(db, ahead, sub(14, { status: "past_due" }), { grace: new Date(Date.now() + 86_400_000) });
    await recordLapses(db);
    expect((await entries(ahead)).map((e) => e.action)).toEqual(["plan.start", "plan.payment-failed"]);
    await db.insert(stripeEvents).values([{ id: "evt_T13old", handledAt: new Date(Date.now() - (EVENTS_KEPT_DAYS + 1) * 86_400_000) }, { id: "evt_T13new" }]);
    expect(await forgetEvents(db)).toBeGreaterThanOrEqual(1);
    expect([await eventHandled(db, "evt_T13old"), await eventHandled(db, "evt_T13new")]).toEqual([false, true]);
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
