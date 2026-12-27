// The account page, the export and the deletion (docs/adr/0017-legal-and-privacy.md): their words,
// the export's file name and the email's, to the letter of sheets U and X, and the words the sheets
// do not draw; the export (account/export.ts) and the deletion's order and every place it can stop
// (account/delete.ts) with stand-ins, and the work kept in this browser (account/here.ts); and, with
// DATABASE_URL, the export walked against the schema, and the deletion with @scena/db's own
// operations on Postgres and the local stand-ins for R2, KV, Resend and Stripe (tools/outside.ts): every
// removal and every keeping, another account untouched, a stop at each step and the deletion asked
// for again, and the nightly job's part. The database's own rules are in packages/db/test/account.test.ts;
// the browser's in tools/account-checks.ts.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { accountExport, accountsBeingDeleted, accountToDelete, allowPublishing, answerQuestion, changeHandle, claimEmail, claimQuestion, createPage, createUser, deleteAccount, emailSent, endHolds, fileReport, followAddress, followPlan, forgetAccount, forgetSubscription, forgetTurns, getPageByUser, getUser, joinList, notePublished, noteSeen, noteStep, noteSubscription, OTHERS, subscriptionOf, publicationOf, publishPage, publishVersionBefore, questionSent, saveDraft, setDayCounts, stopEmails, takePageDown, takePublishTurn, unpublishPage, writeAudit, type AccountExport, type Database, type Deleted, type TellEdge, type ToDelete } from "@scena/db";
import { planOf } from "../account/plan.ts";
import { cardKey, handleKey, hostKey, pageFiles, pageKey } from "@scena/edge/contract";
import { HANDLE_HOLD_DAYS } from "@scena/scene";
import { PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { ASIDE_KEY, ASIDE_WHY_KEY, SAVED_KEY } from "@scena/studio/saved";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { FONTS_DIR } from "../../../tools/typefaces.ts";
import { ACCOUNT_SIGN_IN, DELETED_PATH, UNASKED, deletedPath } from "../account/answer.ts";
import { deleteAccountFor, finishDeletions, type DeleteQueries, type FinishingQueries } from "../account/delete.ts";
import { exportFor, exportName, exportOf, type ExportQueries } from "../account/export.ts";
import { forgetHere } from "../account/here.ts";
import { ACCOUNT, DELETE, DELETED, deletedEmail } from "../account/messages.ts";
import { CHANGED_KEY, VISITOR_KEY } from "../activation/visitor.ts";
import { LATER_KEY } from "../address/messages.ts";
import { RECORD_KEY } from "../drafts/autosave.ts";
import { SUBJECT } from "../onboard/messages.ts";
import { publishedOf } from "../publishing/answer.ts";
import { drawCard } from "../publishing/card.ts";
import { readBillingConfig } from "../billing/config.ts";
import { BACK, proPath } from "../billing/messages.ts";
import { stripeOf } from "../billing/stripe.ts";
import { readEmailConfig, readPublishConfig } from "../publishing/config.ts";
import { publishFor, type PublishingQueries } from "../publishing/decide.ts";
import { ADMIN } from "../publishing/messages.ts";
import { mailerOf, outsideOf, type Mailer, type Outside } from "../publishing/outside.ts";
import { USER, PAGE, OTHER, clone } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = (level: "error" | "warn" = "error") => vi.spyOn(console, level).mockImplementation(() => {});
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const REV1 = "aaaaaaaa-0000-4000-8000-000000000001", REV2 = "aaaaaaaa-0000-4000-8000-000000000002";

describe("what is said (account/messages.ts), to the letter of sheets U and X", () => {
  test("the account page, as it opens", () => {
    expect(ACCOUNT).toMatchObject({
      title: "Your account", signedIn: "Signed in as", page: "Your page", studio: "Open the studio", data: "Your data",
      // "your page's counts for each day" added for item 17, approved by the founder on 11 December 2026 ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 16);
      // "and its plan" for item 20, approved by the founder with sheet AD on 12 December 2026 ("Approve")
      dataText: "One file with what Scena keeps about you: your account and its plan, your page as you last saved it, each version you published, your page's counts for each day, and what you did when.",
      download: "Download my data", remove: "Delete your account", removeOpen: "Delete my account…", back: "Back to the studio",
      // the sheet's note
      noAddress: "Your page has no address yet.", notPublished: "Not published.",
    });
    // in the time zone the tests run in, as the server's is the person's
    expect(ACCOUNT.published(new Date(2026, 11, 7, 9, 30).getTime(), new Date(2026, 11, 8, 10, 15).getTime())).toBe("Published on 7 December");
    expect(ACCOUNT.published(new Date(2025, 11, 7).getTime(), new Date(2026, 11, 8).getTime())).toBe("Published on 7 December 2025");
    expect(ACCOUNT.removeText("pia")).toBe("Your page goes offline at once. Your work, every version you published and your account are removed from our servers, and you are signed out. Your address, scena.example/pia, is held for 30 days; after that anyone can take it. This cannot be undone.");
    expect(HANDLE_HOLD_DAYS).toBe(30);
    // the words the sheet does not draw: with no address, the sentence about it left out; the export that failed, the studio's sentence for the file
    expect(ACCOUNT.removeText(null)).toBe("Your page goes offline at once. Your work, every version you published and your account are removed from our servers, and you are signed out. This cannot be undone.");
    // for an account on Pro (sheet AD, approved by the founder on 12 December 2026)
    expect(ACCOUNT.removeText("pia", true)).toBe("Your page goes offline at once. Pro ends at once, and nothing more is charged. Your work, every version you published and your account are removed from our servers, and you are signed out. Your address, scena.example/pia, is held for 30 days; after that anyone can take it. This cannot be undone.");
    expect(ACCOUNT.exportFailed).toBe("Your data could not be gathered just now, so nothing was downloaded. Try again in a moment.");
  });

  test("the deletion's form, its answers, and the page after it", () => {
    expect(DELETE).toMatchObject({ label: "To delete it, type this account's email address", go: "Delete my account for good", keep: "Keep my account", wrong: "That is not this account's address." });
    expect(DELETED).toEqual({ title: "Your account is deleted", text: "Your page is offline, and your work and your account are removed from our servers.", here: "The work the studio kept in this browser is removed too.", back: "Scena" });
    // the words it does not draw, from the app's own
    expect([DELETE.going, DELETE.unavailable, DELETE.notSetUp, DELETE.unfinished]).toEqual([
      "Deleting…", ADMIN.failed, "Deleting an account is not set up on this server, so nothing was changed.",
      "Your account could not be deleted just now, though your page may be offline already. Try again in a moment.",
    ]);
    expect([ACCOUNT_SIGN_IN, DELETED_PATH, deletedPath(PAGE), deletedPath(null)]).toEqual(["/sign-in?next=%2Faccount", "/account/deleted", `/account/deleted?page=${PAGE}`, "/account/deleted"]);
  });

  test("email 4, with the address held and until when; and with no address; its moments in UTC, which it says, whatever the server's time zone", () => {
    const deleted = new Date(Date.UTC(2026, 11, 8, 10, 15)), until = new Date(Date.UTC(2027, 0, 7, 10, 15));
    expect(deletedEmail("pia@example.com", deleted, { handle: "pia", until })).toEqual({
      subject: "Your Scena account was deleted",
      text: [
        "Your Scena account for pia@example.com was deleted on 8 December 2026 at 10:15 UTC.",
        "",
        "Your page, scena.example/pia, is offline, and your work and every version you published are removed from our servers. The address is held until 7 January 2027; after that anyone can take it.",
        "",
        "If this was not you, reply to this email.",
        "",
        "Scena",
      ].join("\n"),
    });
    expect(deletedEmail("bo@example.com", deleted, null).text.split("\n\n")[1]).toBe("Your page is offline, and your work and every version you published are removed from our servers.");
    // late in the evening in UTC, on a server a day ahead of it: the day, the time and the hold's day are UTC's
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    try {
      const late = deletedEmail("pia@example.com", new Date(Date.UTC(2026, 11, 8, 23, 30)), { handle: "pia", until: new Date(Date.UTC(2027, 0, 7, 23, 30)) }).text.split("\n\n");
      expect([late[0], late[1]!.slice(late[1]!.indexOf("held until"))]).toEqual(["Your Scena account for pia@example.com was deleted on 8 December 2026 at 23:30 UTC.", "held until 7 January 2027; after that anyone can take it."]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

/** What the database keeps of Pia's account, as the export reads it. */
const piaData = (): AccountExport => ({
  account: {
    email: "pia@example.com", displayName: "Pia Morandi", createdAt: new Date("2026-11-20T08:00:00.123Z"), lastSeenAt: new Date("2026-12-08T09:00:00Z"),
    // on Pro since item 20: the subscription as last read from Stripe (packages/db, billing.ts)
    plan: { customer: "cus_Pia1", subscription: "sub_Pia1", plan: "pro", every: "year", status: "active", paidUntil: new Date("2027-12-01T10:00:00.789Z"), cancelling: false, graceUntil: null },
    // since item 23b: on the list, and asked the one question, which she answered
    waitingSince: new Date("2026-12-02T09:00:00.25Z"),
    question: { sentAt: new Date("2026-12-31T03:00:05Z"), answer: "very", answeredAt: new Date("2026-12-31T08:12:00Z") },
    // since item 25: welcomed, reminded once, and the reminders stopped from it; then "Your page is live"
    emails: [{ kind: "welcome", sentAt: new Date("2026-11-20T08:00:01.5Z") }, { kind: "reminder-1", sentAt: new Date("2026-11-22T03:00:00Z") }, { kind: "live", sentAt: new Date("2026-12-01T10:00:02Z") }],
    emailsStoppedAt: new Date("2026-11-22T09:15:00.75Z"),
  },
  page: {
    handle: "pia", status: "published", draft: clone(PIA_PAGE),
    revisions: [{ number: 1, publishedAt: new Date("2026-12-01T10:00:00Z"), document: clone(PIA_PAGE) }, { number: 3, publishedAt: new Date("2026-12-07T09:30:00Z"), document: clone(PIA_PAGE) }],
    // a day's counts as the table has them (packages/db, stats.ts): views by device and referrer, the day's other sites together, a click, the day's other links together
    counts: [
      { day: "2026-12-07", slotId: "", device: "phone", referrerHost: "", count: 4 },
      { day: "2026-12-07", slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 12 },
      { day: "2026-12-07", slotId: "", device: "wider", referrerHost: "*", count: 3 },
      { day: "2026-12-07", slotId: "*", device: "", referrerHost: "", count: 2 },
      { day: "2026-12-07", slotId: "shop", device: "", referrerHost: "", count: 5 },
    ],
    // since item 22: her own domain, connected and live, and one she removed, held
    domains: [
      { hostname: "links.piamorandi.it", cloudflareId: "cf-1", status: "active", sslStatus: "active", checkedAt: new Date("2026-12-08T09:59:00.5Z"), connectedAt: new Date("2026-12-07T13:00:00Z"),
        liveSince: new Date("2026-12-07T13:04:00Z"), disconnectAt: null, heldUntil: null },
      { hostname: "pia.example.org", cloudflareId: null, status: "pending", sslStatus: "pending_validation", checkedAt: new Date("2026-12-07T12:30:00Z"), connectedAt: new Date("2026-12-07T12:20:00Z"),
        liveSince: null, disconnectAt: null, heldUntil: new Date("2027-01-06T12:40:00Z") },
    ],
  },
  activity: [
    { at: new Date("2026-11-20T08:05:00Z"), action: "handle.choose", meta: { to: "pia" } },
    { at: new Date("2026-12-07T09:30:00Z"), action: "page.publish", meta: { revision: REV1, number: 3 } },
    { at: new Date("2026-12-07T10:00:00Z"), action: "page.take-down", meta: { reason: "phishing", revision: REV1 } },
    { at: new Date("2026-12-07T11:00:00Z"), action: "page.allow-publishing", meta: { reason: "phishing" } },
    { at: new Date("2026-12-07T12:00:00Z"), action: "page.unpublish", meta: {} },
    { at: new Date("2026-12-07T12:05:00Z"), action: "plan.start", meta: { every: "year" } },
  ],
  steps: [
    { at: new Date("2026-11-20T07:58:00Z"), step: "opened" },
    { at: new Date("2026-11-20T07:59:00Z"), step: "changed" },
    { at: new Date("2026-11-20T08:00:00Z"), step: "signed-in" },
    { at: new Date("2026-12-01T10:00:00Z"), step: "published" },
  ],
});

describe("the export (account/export.ts)", () => {
  const made = new Date("2026-12-08T10:15:00.456Z");

  test("holds what sheet X draws: when it was made; the account, with Google's name when there is one, and (since item 20) its plan; the page, its draft as last saved, every version and (since item 17) its counts of each day; what the account did when, a take-down of its page and its lifting among it; and the steps counted as the account's", () => {
    expect(exportOf(piaData(), made)).toEqual({
      exported: "2026-12-08T10:15:00Z",
      account: {
        email: "pia@example.com", created: "2026-11-20T08:00:00Z", lastSeen: "2026-12-08T09:00:00Z", name: "Pia Morandi",
        // "your account and its plan" (sheet AD); the keys are not drawn, and were approved by the founder on 12 December 2026 ("Approve"; docs/adr/0021-pro.md)
        plan: { name: "pro", every: "year", status: "active", paidUntil: "2027-12-01T10:00:00Z", renews: true, stripeCustomer: "cus_Pia1", stripeSubscription: "sub_Pia1" },
        // "whether you are on the list and your answer, under 'your account'" (sheet AG); the keys are not drawn, approved by the founder on 16 December 2026 (docs/adr/0024-gate-numbers.md)
        list: { joined: "2026-12-02T09:00:00Z" },
        question: { sent: "2026-12-31T03:00:05Z", answer: "very disappointed", answered: "2026-12-31T08:12:00Z" },
        // "when each of these emails was sent and whether you stopped them, under 'your account'" (sheet AI); the keys are not drawn, told the founder with the undrawn words she approved on 17 December 2026 ("Approve"; docs/adr/0026-onboarding-emails.md)
        emails: { sent: [{ email: "Welcome to Scena", at: "2026-11-20T08:00:01Z" }, { email: "Your page is not published yet", at: "2026-11-22T03:00:00Z" }, { email: "Your page is live", at: "2026-12-01T10:00:02Z" }],
          stopped: "2026-11-22T09:15:00Z" },
      },
      page: {
        address: "scena.example/pia", status: "published", draft: PIA_PAGE,
        published: [{ number: 1, at: "2026-12-01T10:00:00Z", document: PIA_PAGE }, { number: 3, at: "2026-12-07T09:30:00Z", document: PIA_PAGE }],
        // the keys and the two words for the rest, approved by the founder on 11 December 2026 ("Approve"; docs/adr/0017-legal-and-privacy.md, Decision 16)
        counts: [
          { day: "2026-12-07", views: 4, device: "phone", from: null },
          { day: "2026-12-07", views: 12, device: "phone", from: "l.instagram.com" },
          { day: "2026-12-07", views: 3, device: "wider", from: "other sites" },
          { day: "2026-12-07", clicks: 2, link: "other links" },
          { day: "2026-12-07", clicks: 5, link: "shop" },
        ],
        // since item 22: each domain as its row keeps it; the keys are not drawn, and were approved by the founder on 16 December 2026 ("Approve"; docs/adr/0023-domains.md)
        domains: [
          { name: "links.piamorandi.it", connected: "2026-12-07T13:00:00Z", liveSince: "2026-12-07T13:04:00Z", status: "active", certificate: "active", checked: "2026-12-08T09:59:00Z" },
          { name: "pia.example.org", connected: "2026-12-07T12:20:00Z", status: "pending", certificate: "pending_validation", checked: "2026-12-07T12:30:00Z", heldUntil: "2027-01-06T12:40:00Z" },
        ],
      },
      activity: [
        { at: "2026-11-20T08:05:00Z", what: "handle.choose", details: { to: "pia" } },
        { at: "2026-12-07T09:30:00Z", what: "page.publish", details: { revision: REV1, number: 3 } },
        { at: "2026-12-07T10:00:00Z", what: "page.take-down", details: { reason: "phishing", revision: REV1 } },
        { at: "2026-12-07T11:00:00Z", what: "page.allow-publishing", details: { reason: "phishing" } },
        { at: "2026-12-07T12:00:00Z", what: "page.unpublish" },
        { at: "2026-12-07T12:05:00Z", what: "plan.start", details: { every: "year" } },
      ],
      steps: [
        { at: "2026-11-20T07:58:00Z", step: "opened" }, { at: "2026-11-20T07:59:00Z", step: "changed" },
        { at: "2026-11-20T08:00:00Z", step: "signed-in" }, { at: "2026-12-01T10:00:00Z", step: "published" },
      ],
    });
    // the steps after the activity, as sheet X draws them
    expect(Object.keys(exportOf(piaData(), made))).toEqual(["exported", "account", "page", "activity", "steps"]);
    // no name, never seen, never paid, not on the list, never asked, no email sent and nothing stopped (an account made before item 25), no page, nothing done or counted
    const bare: AccountExport = { account: { email: "bo@example.com", displayName: null, createdAt: made, lastSeenAt: null, plan: null, waitingSince: null, question: null, emails: [], emailsStoppedAt: null }, page: null, activity: [], steps: [] };
    expect(exportOf(bare, made)).toEqual({ exported: "2026-12-08T10:15:00Z", account: { email: "bo@example.com", created: "2026-12-08T10:15:00Z", lastSeen: null, plan: null, list: null, question: null, emails: { sent: [], stopped: null } }, page: null, activity: [], steps: [] });
    // asked, the email on its way, no answer yet
    const asked = piaData();
    asked.account.question = { sentAt: null, answer: null, answeredAt: null };
    expect(exportOf(asked, made).account.question).toEqual({ sent: null, answer: null, answered: null });
    // cancelled, a payment that failed (item 21's grace): it does not renew, and the grace is said
    const cancelled = piaData();
    cancelled.account.plan = { ...cancelled.account.plan!, status: "past_due", cancelling: true, graceUntil: new Date("2027-12-08T10:00:00Z") };
    expect(exportOf(cancelled, made).account.plan).toEqual({ name: "pro", every: "year", status: "past_due", paidUntil: "2027-12-01T10:00:00Z", renews: false, graceUntil: "2027-12-08T10:00:00Z", stripeCustomer: "cus_Pia1", stripeSubscription: "sub_Pia1" });
    // a page with no address
    expect(exportOf({ ...piaData(), page: { ...piaData().page!, handle: null, status: "draft", revisions: [], counts: [] } }, made).page).toMatchObject({ address: null, status: "draft", published: [], counts: [] });
  });

  test("a page's links not placed are in it, in the draft and in each version, as the page has them (docs/adr/0028-switching-scene.md)", () => {
    const data = piaData(), page = piaWithMore();
    data.page!.draft = data.page!.revisions[0]!.document = page;
    const file = exportOf(data, made);
    expect([file.page!.draft.notPlaced, file.page!.published[0]!.document.notPlaced]).toEqual([page.notPlaced, page.notPlaced]);
  });

  test("its file is named by the account's own address and the day it was made, in UTC as its time is; with no address, by the day alone; nothing that is not a handle reaches the name", () => {
    expect(exportName("pia", made)).toBe("scena-pia-2026-12-08.json");
    expect(exportName(null, made)).toBe("scena-2026-12-08.json");
    expect(exportName("pia-studio-2", new Date("2026-12-31T23:59:59Z"))).toBe("scena-pia-studio-2-2026-12-31.json");
    for (const odd of ['pia"; filename="x', "../pia", "Pia", "pia\r\nSet-Cookie: x"]) expect(exportName(odd, made)).toBe("scena-2026-12-08.json");
  });

  test("for the signed-in account alone: who is asking first, from the session, and nothing read for anyone else; a file a person can read", async () => {
    const asked: string[] = [];
    const q = (over: Partial<ExportQueries> = {}): ExportQueries => ({
      who: async () => ({ ok: true, account: { id: USER } }),
      read: async (id) => { asked.push(id); return piaData(); },
      now: () => made,
      ...over,
    });
    const file = await exportFor(q());
    expect(asked).toEqual([USER]);
    expect(file).toEqual({ name: "scena-pia-2026-12-08.json", text: `${JSON.stringify(exportOf(piaData(), made), null, 2)}\n` });
    expect(JSON.parse((file as { text: string }).text).account.email).toBe("pia@example.com");
    // no one signed in, or Supabase Auth not answering: nothing read
    expect(await exportFor(q({ who: async () => ({ ok: false, reason: "signed-out" }) }))).toBe("signed-out");
    expect(await exportFor(q({ who: async () => ({ ok: false, reason: "unavailable" }) }))).toBe("failed");
    expect(asked).toEqual([USER]);
    // the account marked deleted since, in another tab: as signed out; the database failing: logged, with nothing of the account
    expect(await exportFor(q({ read: async () => null }))).toBe("signed-out");
    const log = quiet();
    expect(await exportFor(q({ read: async () => { throw new Error("connection refused"); } }))).toBe("failed");
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["account: the export could not be made: connection refused"]);
  });
});

describe("the work kept in this browser (account/here.ts)", () => {
  const storage = (entries: Record<string, string>) => {
    const m = new Map(Object.entries(entries));
    return { m, s: { getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); } } };
  };
  const kept = (pageId: string) => ({
    [SAVED_KEY]: "{\"scene\":{}}", [ASIDE_KEY]: "{\"tried\":1}", [ASIDE_WHY_KEY]: "why", [CHANGED_KEY]: "1795900000000",
    [RECORD_KEY]: JSON.stringify({ pageId, base: 3, local: "{}", sent: null, unsent: false }),
    [VISITOR_KEY]: JSON.stringify({ id: randomUUID(), noted: ["opened"] }), [LATER_KEY]: "1", "someone-else's": "x",
  });

  test("the record names the page deleted: the studio's work, the copy set aside and why, when it changed and the record go; the browser's random number and anything else stay", () => {
    const { m, s } = storage(kept(PAGE));
    expect(forgetHere(s, PAGE)).toBe(true);
    expect([...m.keys()].sort()).toEqual([LATER_KEY, VISITOR_KEY, "someone-else's"].sort());
  });

  test("another account's page, no record, a record that is not one, no page, or no storage: nothing is touched", () => {
    for (const [entries, page] of [[kept(OTHER), PAGE], [{ ...kept(PAGE), [RECORD_KEY]: "{not json" }, PAGE], [Object.fromEntries(Object.entries(kept(PAGE)).filter(([k]) => k !== RECORD_KEY)), PAGE], [kept(PAGE), null]] as const) {
      const { m, s } = storage(entries);
      const before = [...m.entries()];
      expect(forgetHere(s, page)).toBe(false);
      expect([...m.entries()]).toEqual(before);
    }
    expect(forgetHere(null, PAGE)).toBe(false);
  });
});

/** A file under Pia's page that no row names: an upload whose publish failed. */
const STRAY = pageKey(PAGE, "aaaaaaaa-0000-4000-8000-000000000009");
const PIA_TO_DELETE: ToDelete["page"] = { id: PAGE, handle: "pia", previousHandle: "pia-old", handleChangedAt: new Date(), domain: null, status: "published", publishedRevisionId: REV2, revisions: [REV1, REV2] };

/**
 * A deletion with stand-ins: each call written down in order, each one doing what `over` says.
 * Storage holds the page's files, each revision's two and one no row names, and lists them as R2
 * does, `perList` at a time; the unpublish tells the edge the page is there and not published.
 */
function deletion(over: Partial<DeleteQueries> = {}, page: ToDelete["page"] = PIA_TO_DELETE, perList = 1000, paid: string | null = null) {
  const calls: string[] = [], mails: unknown[] = [];
  const stored = new Set(page ? [...page.revisions.flatMap((r) => [pageKey(page.id, r), cardKey(page.id, r)]), STRAY] : []);
  const done = (changed = true): Deleted => ({
    ok: true, changed, at: new Date(2026, 11, 8, 10, 15), held: page?.handle ? { handle: page.handle, until: new Date(2027, 0, 7, 10, 15) } : null,
    atCloudflare: changed && page?.domain ? [{ hostname: page.domain, cloudflareId: "cf-1" }] : [],
  });
  // the account's customer at Stripe (`paid`) until it is deleted there and its row with it
  let customer = paid;
  const q: DeleteQueries = {
    who: async () => { calls.push("who"); return { ok: true, account: { id: USER } }; },
    toDelete: async (id) => { calls.push(`read ${id}`); return { email: "Pia@Example.com", marked: false, page, customer }; },
    endBilling: async (id, c) => { calls.push(`stripe ${c} ${id}`); customer = null; },
    unpublish: async (input, tell) => {
      calls.push(`unpublish ${input.pageId}${input.closing ? " closing" : ""}`);
      if (page) await tell({ ...page, status: "unpublished", publishedRevisionId: null });
      return { ok: true, changed: true, publication: { status: "unpublished", live: null, before: null, takenDown: null, domain: null } };
    },
    remove: async (input, forget) => { calls.push(`transaction ${input.userId} ${input.seen.join(",")}`); if (page) await forget?.(page); return done(); },
    removeSignIn: async (id) => { calls.push(`sign-in ${id}`); },
    forgetAccount: async (id) => { calls.push(`row ${id}`); return true; },
    outside: {
      point: async (key) => { calls.push(`point ${key}`); },
      forget: async (key) => { calls.push(`forget ${key}`); },
      list: async (prefix) => { calls.push(`list ${prefix}`); return [...stored].filter((k) => k.startsWith(prefix)).sort().slice(0, perList); },
      remove: async (key) => { calls.push(`remove ${key}`); stored.delete(key); },
    },
    signOut: async () => { calls.push("sign out"); },
    mail: { send: async (e) => { calls.push("email"); mails.push(e); } },
    dropDomains: async (rows) => { calls.push(`cloudflare ${rows.map((r) => `${r.hostname} ${r.cloudflareId}`).join(",")}`); return 0; },
    ...over,
  };
  return { q, calls, mails, done, stored };
}
const right = form({ email: " pia@example.COM " });
/** A deletion that went through, of Pia's page. */
const GONE = { deletedPage: PAGE };

describe("the deletion's order and each place it can stop (account/delete.ts), with stand-ins", () => {
  /** Every file under the page, in the order R2 lists them. */
  const files = [...[REV1, REV2].flatMap((r) => [pageKey(PAGE, r), cardKey(PAGE, r)]), STRAY].sort().map((k) => `remove ${k}`);
  const ORDER = [
    "who", `read ${USER}`,
    `unpublish ${PAGE} closing`, `point ${handleKey("pia")}`, `point ${handleKey("pia-old")}`,
    `list ${pageFiles(PAGE)}`, ...files, `list ${pageFiles(PAGE)}`,
    `transaction ${USER} ${REV1},${REV2}`, `forget ${handleKey("pia")}`, `forget ${handleKey("pia-old")}`,
    `sign-in ${USER}`, `row ${USER}`, "sign out", "email",
  ];

  test("asked again first: the session, then the address typed, whatever its case and the spaces around it; then the page unpublished (the edge told inside, the version before closed), every file under it listed and removed, a file no row names too, the transaction (which takes the pointers away inside), the sign-in, the row, the session and email 4", async () => {
    const { q, calls, mails, stored } = deletion();
    expect(await deleteAccountFor(q, right)).toEqual(GONE);
    expect(calls).toEqual(ORDER);
    expect(stored.size).toBe(0);
    expect(mails).toEqual([{ to: "Pia@Example.com", ...deletedEmail("Pia@Example.com", new Date(2026, 11, 8, 10, 15), { handle: "pia", until: new Date(2027, 0, 7, 10, 15) }) }]);
  });

  test("a page with a domain connected (item 22): its pointer told at the unpublish and taken away in the transaction with the others; then its hostname deleted at Cloudflare, after the transaction and before the sign-in; Cloudflare failing changes nothing of the rest, the nightly job's to finish", async () => {
    const page = { ...PIA_TO_DELETE!, domain: "links.piamorandi.it" };
    const { q, calls } = deletion({}, page);
    expect(await deleteAccountFor(q, right)).toEqual(GONE);
    expect(calls).toEqual([
      "who", `read ${USER}`,
      `unpublish ${PAGE} closing`, `point ${handleKey("pia")}`, `point ${handleKey("pia-old")}`, `point ${hostKey("links.piamorandi.it")}`,
      ...ORDER.slice(5, ORDER.indexOf(`forget ${handleKey("pia-old")}`) + 1), `forget ${hostKey("links.piamorandi.it")}`,
      "cloudflare links.piamorandi.it cf-1", `sign-in ${USER}`, `row ${USER}`, "sign out", "email",
    ]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = deletion({ dropDomains: async () => { throw new Error("Cloudflare answered 503 (10503)"); } }, page);
    expect(await deleteAccountFor(failing.q, right)).toEqual(GONE);
    expect(failing.calls.slice(-4)).toEqual([`sign-in ${USER}`, `row ${USER}`, "sign out", "email"]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["account: the deleted page's domain is still at Cloudflare: Cloudflare answered 503 (10503)"]);
  });

  test("storage's listing, a thousand at most an answer, is asked again until it is empty; removals eight at a time, each eight waited for whole; a file listed again once removed stops the deletion", async () => {
    const many = deletion({}, PIA_TO_DELETE, 3);
    for (let i = 0; i < 20; i++) many.stored.add(`${pageFiles(PAGE)}${String(i).padStart(4, "0")}.png`);
    // and a file of another page beside it, which a listing of this page's never names
    many.stored.add(pageKey(OTHER, REV1));
    expect(await deleteAccountFor(many.q, right)).toEqual(GONE);
    expect([[...many.stored], many.calls.filter((c) => c.startsWith("list")).length]).toEqual([[pageKey(OTHER, REV1)], Math.ceil(25 / 3) + 1]);
    // a batch with a removal that fails: the others in it are done before the deletion answers, and nothing goes on behind it
    const log = quiet();
    const finished: string[] = [];
    const slow = deletion({ outside: { ...deletion().q.outside!, list: async () => [STRAY, pageKey(PAGE, REV1), cardKey(PAGE, REV1)], remove: async (key) => {
      if (key === STRAY) throw new Error("R2 answered 500");
      await new Promise((r) => setTimeout(r, 50));
      finished.push(key);
    } } });
    expect(await deleteAccountFor(slow.q, right)).toEqual({ ...UNASKED, problem: DELETE.unfinished, typed: right.get("email") });
    expect(finished.sort()).toEqual([cardKey(PAGE, REV1), pageKey(PAGE, REV1)].sort());
    // storage that says it removed a file and lists it again: stopped, not asked for ever
    const stuck = deletion({ outside: { ...deletion().q.outside!, list: async () => [STRAY], remove: async () => {} } });
    expect(await deleteAccountFor(stuck.q, right)).toEqual({ ...UNASKED, problem: DELETE.unfinished, typed: right.get("email") });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([
      "account: the deletion stopped before it was done, and can be asked for again: R2 answered 500",
      "account: the deletion stopped before it was done, and can be asked for again: storage still lists a file it said it removed",
    ]);
  });

  test("anyone not signed in, or the wrong address, an empty one included: nothing is touched, and nothing beyond the session and the account is read", async () => {
    const out = deletion({ who: async () => ({ ok: false, reason: "signed-out" }) });
    expect(await deleteAccountFor(out.q, right)).toBe("signed-out");
    expect(out.calls).toEqual([]);
    for (const typed of ["pia@exmple.com", "", "pia", "pia@example.com.", "someone@example.com"]) {
      const { q, calls } = deletion();
      expect(await deleteAccountFor(q, form({ email: typed })), typed).toEqual({ problem: DELETE.wrong, field: "email", typed });
      expect(calls).toEqual(["who", `read ${USER}`]);
    }
    // a form with no field at all
    const none = deletion();
    expect(await deleteAccountFor(none.q, new FormData())).toEqual({ problem: DELETE.wrong, field: "email", typed: "" });
    // the account marked deleted since the session was read (another tab's deletion): as signed out
    const marked = deletion({ toDelete: async () => ({ email: "pia@example.com", marked: true, page: null, customer: null }) });
    expect(await deleteAccountFor(marked.q, right)).toBe("signed-out");
  });

  test("who is asking or the account cannot be read just now: said, nothing touched", async () => {
    const unsure = deletion({ who: async () => ({ ok: false, reason: "unavailable" }) });
    expect(await deleteAccountFor(unsure.q, right)).toEqual({ ...UNASKED, problem: DELETE.unavailable, typed: right.get("email") });
    expect(unsure.calls).toEqual([]);
    const log = quiet();
    const unread = deletion({ toDelete: async () => { throw new Error("connection refused"); } });
    expect(await deleteAccountFor(unread.q, right)).toEqual({ ...UNASKED, problem: DELETE.unavailable, typed: right.get("email") });
    expect(unread.calls).toEqual(["who"]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["account: the account to delete could not be read: connection refused"]);
  });

  test("not set up: no secret key to remove the sign-in with, or a page once published and no publishing: nothing begun; a page never published needs no publishing", async () => {
    const noKey = deletion({ removeSignIn: null });
    expect(await deleteAccountFor(noKey.q, right)).toEqual({ ...UNASKED, problem: DELETE.notSetUp, typed: right.get("email") });
    expect(noKey.calls).toEqual(["who", `read ${USER}`]);
    const noPublishing = deletion({ outside: null });
    expect(await deleteAccountFor(noPublishing.q, right)).toEqual({ ...UNASKED, problem: DELETE.notSetUp, typed: right.get("email") });
    expect(noPublishing.calls).toEqual(["who", `read ${USER}`]);
    const never: ToDelete["page"] = { id: PAGE, handle: "pia", previousHandle: null, handleChangedAt: new Date(), domain: null, status: "draft", publishedRevisionId: null, revisions: [] };
    const draft = deletion({ outside: null }, never);
    expect(await deleteAccountFor(draft.q, right)).toEqual(GONE);
    expect(draft.calls).toEqual(["who", `read ${USER}`, `transaction ${USER} `, `sign-in ${USER}`, `row ${USER}`, "sign out", "email"]);
    // with publishing, a page never published is not unpublished, and what a first publish that failed left under it is removed
    const tried = deletion({}, never);
    expect(await deleteAccountFor(tried.q, right)).toEqual(GONE);
    expect(tried.calls).toEqual(["who", `read ${USER}`, `list ${pageFiles(PAGE)}`, `remove ${STRAY}`, `list ${pageFiles(PAGE)}`, `transaction ${USER} `, `sign-in ${USER}`, `row ${USER}`, "sign out", "email"]);
    const none = deletion({}, null);
    expect(await deleteAccountFor(none.q, right)).toEqual({ deletedPage: null });
    expect(none.calls).toEqual(["who", `read ${USER}`, `transaction ${USER} `, `sign-in ${USER}`, `row ${USER}`, "sign out", "email"]);
  });

  test("an account that paid (item 20): its customer deleted at Stripe, and its row, after its page's files and before the transaction; once, a publish in between sending the rest round again; Stripe not answering stops it there, nothing after done; no billing on this server: nothing begun", async () => {
    const { q, calls } = deletion({}, PIA_TO_DELETE, 1000, "cus_Pia1");
    expect(await deleteAccountFor(q, right)).toEqual(GONE);
    const at = ORDER.indexOf(`transaction ${USER} ${REV1},${REV2}`);
    expect(calls).toEqual([...ORDER.slice(0, at), `stripe cus_Pia1 ${USER}`, ...ORDER.slice(at)]);
    // a publish from another tab in between: round again from the unpublish, the customer gone already
    let tries = 0;
    const again = deletion({}, PIA_TO_DELETE, 1000, "cus_Pia1"), remove = again.q.remove;
    again.q.remove = async (input, forget) => (++tries === 1 ? { ok: false, reason: "moved", problems: [] } : remove(input, forget));
    expect(await deleteAccountFor(again.q, right)).toEqual(GONE);
    expect(again.calls.filter((c) => c.startsWith("stripe") || c.startsWith("unpublish"))).toEqual([`unpublish ${PAGE} closing`, `stripe cus_Pia1 ${USER}`, `unpublish ${PAGE} closing`]);
    // Stripe not answering: the deletion stops unfinished, as storage's does, and nothing after it is done
    const log = quiet();
    const down = deletion({ endBilling: async () => { throw new Error("Stripe did not answer (TimeoutError)"); } }, PIA_TO_DELETE, 1000, "cus_Pia1");
    expect(await deleteAccountFor(down.q, right)).toEqual({ ...UNASKED, problem: DELETE.unfinished, typed: right.get("email") });
    expect(down.calls.filter((c) => /transaction|sign-in|row|sign out|email/.test(c))).toEqual([]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["account: the deletion stopped before it was done, and can be asked for again: Stripe did not answer (TimeoutError)"]);
    // a customer, and no billing on this server: nothing begun; no customer, and none needed
    const unset = deletion({ endBilling: null }, PIA_TO_DELETE, 1000, "cus_Pia1");
    expect(await deleteAccountFor(unset.q, right)).toEqual({ ...UNASKED, problem: DELETE.notSetUp, typed: right.get("email") });
    expect(unset.calls).toEqual(["who", `read ${USER}`]);
    expect(await deleteAccountFor(deletion({ endBilling: null }).q, right)).toEqual(GONE);
  });

  test("a stop before the transaction has gone through (the unpublish, KV inside it, R2's listing or a removal, the database): said, nothing after it done, and asked for again it finishes", async () => {
    const log = quiet();
    const base = () => deletion().q.outside!;
    for (const [at, over] of [
      ["unpublish", { unpublish: async () => { throw new Error("connection refused"); } }],
      ["unpublish refused", { unpublish: async () => ({ ok: false, reason: "not-found", problems: ["There is no such page."] }) }],
      [`point ${handleKey("pia-old")}`, { outside: { ...base(), point: async (key: string) => { if (key === handleKey("pia-old")) throw new Error("KV answered 500"); } } }],
      ["list", { outside: { ...base(), list: async () => { throw new Error("R2 answered 500"); } } }],
      [`remove ${cardKey(PAGE, REV2)}`, { outside: { ...base(), list: async () => [cardKey(PAGE, REV2)], remove: async () => { throw new Error("R2 answered 500"); } } }],
      ["transaction", { remove: async () => { throw new Error("connection refused"); } }],
      ["refused", { remove: async () => ({ ok: false, reason: "not-found", problems: ["There is no such account."] }) as Deleted }],
    ] as const) {
      const { q, calls } = deletion(over as Partial<DeleteQueries>);
      expect(await deleteAccountFor(q, right), at).toEqual({ ...UNASKED, problem: DELETE.unfinished, typed: right.get("email") });
      expect(calls.filter((c) => /sign-in|row|sign out|email/.test(c)), at).toEqual([]);
      // asked for again, with nothing failing: the whole order, from the start
      const again = deletion();
      expect(await deleteAccountFor(again.q, right)).toEqual(GONE);
      expect(again.calls).toEqual(ORDER);
    }
    expect(log.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("account:"))).toEqual([
      "account: the deletion stopped before it was done, and can be asked for again: connection refused",
      "account: the deletion stopped before it was done, and can be asked for again: the page was not unpublished (not-found): There is no such page.",
      "account: the deletion stopped before it was done, and can be asked for again: KV answered 500",
      "account: the deletion stopped before it was done, and can be asked for again: R2 answered 500",
      "account: the deletion stopped before it was done, and can be asked for again: R2 answered 500",
      "account: the deletion stopped before it was done, and can be asked for again: connection refused",
      "account: the deletion stopped before it was done, and can be asked for again: the deletion was refused (not-found): There is no such account.",
    ]);
  });

  test("a publish from another tab between the files' removal and the transaction: the page read again, unpublished again, the new version's files removed, and the transaction asked again; three times over, said as unfinished", async () => {
    let tries = 0;
    const REV3 = "aaaaaaaa-0000-4000-8000-000000000003";
    const later: ToDelete["page"] = { id: PAGE, handle: "pia", previousHandle: null, handleChangedAt: new Date(), domain: null, status: "published", publishedRevisionId: REV3, revisions: [REV1, REV2, REV3] };
    const { q, calls, stored } = deletion({
      remove: async (input) => {
        calls.push(`transaction ${input.seen.length}`);
        if (++tries > 1) return { ok: true, changed: true, at: new Date(), held: null, atCloudflare: [] };
        // the other tab's publish: its version and its files, after this one's were removed
        stored.add(pageKey(PAGE, REV3)); stored.add(cardKey(PAGE, REV3));
        return { ok: false, reason: "moved", problems: [] };
      },
      toDelete: async () => { calls.push("read"); return { email: "pia@example.com", marked: false, page: tries === 0 ? { ...later!, publishedRevisionId: REV2, revisions: [REV1, REV2] } : later, customer: null }; },
    });
    expect(await deleteAccountFor(q, right)).toEqual(GONE);
    expect(calls.filter((c) => c.startsWith("transaction") || c === "read" || c.startsWith("unpublish") || c.includes(REV3)))
      .toEqual(["read", `unpublish ${PAGE} closing`, "transaction 2", "read", `unpublish ${PAGE} closing`, `remove ${pageKey(PAGE, REV3)}`, `remove ${cardKey(PAGE, REV3)}`, "transaction 3"]);
    expect(stored.size).toBe(0);
    const log = quiet();
    const always = deletion({ remove: async () => ({ ok: false, reason: "moved", problems: [] }) });
    expect(await deleteAccountFor(always.q, right)).toEqual({ ...UNASKED, problem: DELETE.unfinished, typed: right.get("email") });
    expect(always.calls.filter((c) => c === `read ${USER}`)).toHaveLength(4);
    expect(String(log.mock.calls[0]?.[0])).toBe("account: the deletion stopped before it was done, and can be asked for again: the page was published again each of 3 times it was read");
  });

  test("a stop after the transaction (the sign-in, the row, the session, the email): deleted all the same, logged by the account's id alone, the rest left to the nightly job; only the request whose transaction did it emails", async () => {
    const log = quiet();
    const noSignIn = deletion({ removeSignIn: async () => { throw new Error("Supabase Auth answered 500"); } });
    expect(await deleteAccountFor(noSignIn.q, right)).toEqual(GONE);
    expect(noSignIn.calls.slice(-2)).toEqual(["sign out", "email"]);
    expect(noSignIn.calls).not.toContain(`row ${USER}`);
    const noRow = deletion({ forgetAccount: async () => { throw new Error("connection refused"); } });
    expect(await deleteAccountFor(noRow.q, right)).toEqual(GONE);
    const noSession = deletion({ signOut: async () => { throw new Error("Supabase Auth did not answer"); } });
    expect(await deleteAccountFor(noSession.q, right)).toEqual(GONE);
    const noMail = deletion({ mail: { send: async () => { throw new Error("Resend answered 500"); } } });
    expect(await deleteAccountFor(noMail.q, right)).toEqual(GONE);
    const said = log.mock.calls.map((c) => String(c[0]));
    expect(said).toEqual([
      `account: the deleted account ${USER} is not removed yet, and the nightly job tries again: Supabase Auth answered 500`,
      `account: the deleted account ${USER} is not removed yet, and the nightly job tries again: connection refused`,
      "account: the session could not be ended: Supabase Auth did not answer",
      "account: the deleted account's owner was not emailed: Resend answered 500",
    ]);
    expect(said.join(" ")).not.toMatch(/pia@|Pia@/i);
    // two at once: the second finds it done, removes what is left, and sends nothing
    const second = deletion({ remove: async () => ({ ok: true, changed: false, at: new Date(), held: null, atCloudflare: [] }) });
    expect(await deleteAccountFor(second.q, right)).toEqual(GONE);
    expect(second.calls.slice(-3)).toEqual([`sign-in ${USER}`, `row ${USER}`, "sign out"]);
  });
});

describe("the nightly job's part (account/delete.ts, finishDeletions)", () => {
  test("every account marked deleted has its sign-in, then its row, removed while there is time; one that fails waits for the next night; the holds that are over go, and the turns that count no more", async () => {
    const done: string[] = [];
    const ids = [USER, PAGE, OTHER];
    let clock = 0;
    const q: FinishingQueries = {
      beingDeleted: async () => ids,
      removeSignIn: async (id) => { clock++; if (id === PAGE) throw new Error("Supabase Auth answered 503"); done.push(`sign-in ${id}`); },
      forgetAccount: async (id) => { done.push(`row ${id}`); return true; },
      endHolds: async () => 2,
      forgetTurns: async () => { done.push("turns"); },
    };
    const log = quiet();
    expect(await finishDeletions(q, () => true)).toEqual({ finished: 2, waiting: 1, holdsEnded: 2 });
    expect(done).toEqual([`sign-in ${USER}`, `row ${USER}`, `sign-in ${OTHER}`, `row ${OTHER}`, "turns"]);
    expect(String(log.mock.calls[0]?.[0])).toBe(`account: the deleted account ${PAGE} is not removed yet, and the nightly job tries again: Supabase Auth answered 503`);
    // out of time after the first: the rest wait
    clock = 0;
    expect(await finishDeletions(q, () => clock < 1)).toEqual({ finished: 1, waiting: 2, holdsEnded: 2 });
    // and with no secret key, none can be finished
    expect(await finishDeletions({ ...q, removeSignIn: null }, () => true)).toEqual({ finished: 0, waiting: 3, holdsEnded: 2 });
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/account.test.ts: the account's tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the export and the deletion with @scena/db's own operations, on Postgres and the stand-ins (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database, mem: ReturnType<typeof memoryStore>, stand: StandIns, outside: Outside, mail: Mailer;
  beforeAll(async () => {
    t = await createTestDatabase(); db = t.db; await migrate(db);
    mem = memoryStore();
    stand = await startOutside(mem.store);
    const setup = readPublishConfig(stand.env), email = readEmailConfig(stand.env);
    if (!setup?.ok || !email?.ok) throw new Error("the stand-ins' configuration is not one");
    outside = outsideOf(setup.config);
    mail = mailerOf(email.config);
  }, 60_000);
  afterAll(async () => { await stand?.close(); await t?.drop(); }, 60_000);
  afterEach(() => { Object.assign(stand.fail, { r2: undefined, kv: undefined, email: undefined, stripe: undefined }); });

  const publishing = (userId: string): PublishingQueries => ({
    who: async () => ({ ok: true, account: { id: userId, emailVerified: true } }),
    pageOf: (u) => getPageByUser(db, u), published: async (p) => publishedOf(await publicationOf(db, p)),
    publish: (input, tell) => publishPage(db, input, tell), unpublish: (input, tell) => unpublishPage(db, input, tell),
    before: (input, tell) => publishVersionBefore(db, input, tell), follow: (input, tell) => followAddress(db, input, tell),
    followPlan: (input, tell) => followPlan(db, input, tell), plan: async (u) => planOf(await subscriptionOf(db, u), Date.now()),
    notePublished: async () => 0, firstPublished: () => {}, turn: (u) => takePublishTurn(db, u), outside, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
  });
  /** The sign-ins at the stand-in for Supabase Auth: the ones removed, and whether it fails. */
  const auth = { removed: [] as string[], fail: false };
  const queries = (userId: string, over: Partial<DeleteQueries> = {}): DeleteQueries => ({
    who: async () => ((await getUser(db, userId)) ? { ok: true, account: { id: userId } } : { ok: false, reason: "signed-out" }),
    toDelete: (id) => accountToDelete(db, id),
    unpublish: (input, tell) => unpublishPage(db, input, tell),
    remove: (input, forget) => deleteAccount(db, input, forget),
    removeSignIn: async (id) => { if (auth.fail) throw new Error("Supabase Auth answered 503"); auth.removed.push(id); },
    forgetAccount: (id) => forgetAccount(db, id),
    outside, endBilling: null, signOut: async () => {}, mail, dropDomains: async () => 0,
    ...over,
  });

  let n = 0;
  /** A person with Google's name, last seen, a page at `handle` moved from `${handle}-old`, published twice with a save between, and their entries. */
  async function published(handle: string) {
    const made = await createUser(db, { id: randomUUID(), email: `${handle}@example.com`, displayName: `Person ${++n}` });
    if (!made.ok) throw new Error(made.problems.join("; "));
    const userId = made.user.id;
    await noteSeen(db, made.user);
    const page = await createPage(db, { userId, draft: { ...clone(PIA_PAGE), handle } });
    if (!page.ok) throw new Error(page.problems.join("; "));
    for (const h of [`${handle}-old`, handle]) { const r = await changeHandle(db, { pageId: page.page.id, userId, handle: h }); if (!r.ok) throw new Error(r.problems.join("; ")); }
    for (const title of ["First", "Second"]) {
      const now = (await getPageByUser(db, userId))!, draft = clone(now.draft);
      draft.links.newsletter!.title = title;
      const saved = await saveDraft(db, { pageId: now.id, userId, draft });
      if (!saved.ok) throw new Error(saved.problems.join("; "));
      const answer = await publishFor(publishing(userId), { revision: saved.page.draftRevision });
      if (!answer.ok) throw new Error(JSON.stringify(answer));
    }
    return { userId, pageId: page.page.id, handle, email: made.user.email };
  }
  const filesOf = (pageId: string) => [...mem.files.keys()].filter((k) => k.startsWith(`p/${pageId}/`));
  const pointerAt = (handle: string) => mem.pointers.get(handleKey(handle)) ?? null;

  // The three tests here publish pages and draw their images, twice for each account: they have the
  // time the pipeline's tests give theirs (test/pipeline.test.ts).
  test("the export, walked against the schema: each column of each table is in the file, or named here with why it is left out; and what is in it is what the database keeps, of this account alone", async () => {
    /** Where each column the export holds is in the file. */
    const IN_THE_FILE: Record<string, string> = {
      "users.email": "account.email", "users.display_name": "account.name", "users.created_at": "account.created", "users.last_seen_at": "account.lastSeen",
      "pages.handle": "page.address", "pages.status": "page.status", "pages.draft": "page.draft",
      "page_revisions.number": "page.published[].number", "page_revisions.published_at": "page.published[].at", "page_revisions.document": "page.published[].document",
      "audit_log.action": "activity[].what", "audit_log.created_at": "activity[].at", "audit_log.meta": "activity[].details",
      "activation_steps.step": "steps[].step", "activation_steps.created_at": "steps[].at",
      "page_stats_daily.day": "page.counts[].day", "page_stats_daily.slot_id": "page.counts[].link (a click's)", "page_stats_daily.device": "page.counts[].device (a view's)",
      "page_stats_daily.referrer_host": "page.counts[].from (a view's)", "page_stats_daily.count": "page.counts[].views or .clicks",
      // since item 20: the account's plan, its subscription as last read from Stripe
      "subscriptions.plan": "account.plan.name", "subscriptions.every": "account.plan.every", "subscriptions.status": "account.plan.status",
      "subscriptions.current_period_end": "account.plan.paidUntil", "subscriptions.cancel_at_period_end": "account.plan.renews (its opposite)",
      "subscriptions.grace_until": "account.plan.graceUntil (when there is one)", "subscriptions.stripe_customer_id": "account.plan.stripeCustomer",
      "subscriptions.stripe_subscription_id": "account.plan.stripeSubscription",
      // since item 22: the page's own domains, the one connected and those it holds
      "domains.hostname": "page.domains[].name", "domains.connected_at": "page.domains[].connected", "domains.live_since": "page.domains[].liveSince (when there is one)",
      "domains.status": "page.domains[].status", "domains.ssl_status": "page.domains[].certificate", "domains.checked_at": "page.domains[].checked",
      "domains.disconnect_at": "page.domains[].disconnects (when there is one)", "domains.held_until": "page.domains[].heldUntil (when there is one)",
      // since item 23b: the list, and the one question
      "users.waiting_since": "account.list.joined (null when not on the list)",
      "questions.sent_at": "account.question.sent", "questions.answer": "account.question.answer", "questions.answered_at": "account.question.answered",
      // since item 25: the emails of the account's first days that went, and the stop
      "onboarding_emails.kind": "account.emails.sent[].email (its subject)", "onboarding_emails.sent_at": "account.emails.sent[].at (a row not sent is no email sent, and is not in it)",
      "users.emails_stopped_at": "account.emails.stopped (null while not stopped)",
    };
    /** What the file leaves out, and why (docs/adr/0017-legal-and-privacy.md says the same). */
    const LEFT_OUT: Record<string, string> = {
      "users.id": "the account's id at the sign-in service: it names the account, and says nothing of it",
      "users.locale": "the language the app writes in: en for every account, which nothing sets otherwise yet",
      "users.is_admin": "whether the account may open /admin: set by hand for the founder's own, nothing the person did or gave",
      "users.deleted_at": "set only once the account is being deleted, when there is no account to ask",
      "pages.id": "the page's id: it names the page, and says nothing of it",
      "pages.user_id": "the account's id, as users.id",
      "pages.previous_handle": "the address the page left: the activity's change of address says it, with when",
      "pages.handle_changed_at": "when the page took its address: the activity says it",
      "pages.draft_revision": "how many times the draft was saved: what the studio's tabs compare",
      "pages.published_revision_id": "which version is live: the page's status says whether one is",
      "pages.taken_down": "why a page taken down for abuse is not live while it is: the activity's take-down says it, with when, and its lifting",
      "pages.closed_through": "how far back the version before may go after a take-down: the app's own bookkeeping",
      "pages.links_checked_at": "when the nightly check last asked about the links: the check's own schedule",
      "pages.created_at": "when the page's row was made: the activity says what the account did when",
      "pages.updated_at": "when the page's row was last written: the draft as last saved is in the file",
      "page_revisions.id": "a version's id: it names the version's file, and says nothing of it",
      "page_revisions.page_id": "the page's id, as pages.id",
      "page_revisions.work": "which publish a version's work is, for the version before: the app's own bookkeeping",
      "page_revisions.scene_id": "the scene a version is on: its document says it",
      "page_revisions.scene_version": "the scene's version: its document says it",
      "page_revisions.published_by": "the account that published it, always this one",
      "page_revisions.html_sha256": "the hash of the file a version was published as: the app's check of the file",
      "page_revisions.card": "which version's picture a version's page names: the app's own bookkeeping",
      "replaced_files.revision_id": "a version whose file the app is about to remove, having rendered the page again: the app's own bookkeeping", "replaced_files.replaced_at": "as replaced_files.revision_id",
      "turns.id": "a publish, a change of address or a check of one, counted for its limit and removed once it counts no more, that night at the latest: the activity has every publish and every change, and a check's row says when alone, not which address",
      "turns.user_id": "as turns.id", "turns.kind": "as turns.id", "turns.taken_at": "as turns.id",
      "reports.id": "a visitor's report of the page: theirs, not the owner's",
      "reports.page_id": "as reports.id", "reports.reason": "as reports.id", "reports.text": "a reporter's words about the page, which are not the owner's",
      "reports.email": "a reporter's address, which is not the owner's", "reports.reported_at": "as reports.id", "reports.closed_at": "as reports.id", "reports.closed_as": "as reports.id",
      "activation_steps.visitor": "the browser's random number, which the browser keeps itself: it names a browser and says nothing of the person; the steps say what was done when",
      "activation_steps.user_id": "the account's id, as users.id",
      "audit_log.id": "an entry's number", "audit_log.user_id": "the account's id, as users.id", "audit_log.target": "what an entry is about: the page's id, as pages.id, or the plan, which the entry's action names",
      "subscriptions.user_id": "the account's id, as users.id",
      "subscriptions.thanked": "the app's own bookkeeping (item 21): whether the way back from paying has said \"You are on Pro. Thank you.\" yet",
      "stripe_events.id": "nobody's (item 21): the ids of Stripe's events handled, kept 30 days so that one sent again changes nothing, with nothing of an account", "stripe_events.handled_at": "as stripe_events.id",
      "handles_reserved.handle": "nobody's: the words no page may take",
      "handles_held.handle": "nobody's: an address a deleted account's page had, with nothing of whose it was", "handles_held.held_until": "as handles_held.handle",
      "page_stats_daily.page_id": "the page's id, as pages.id",
      "page_stats_days.day": "nobody's: the days the nightly rollup has counted for every page", "page_stats_days.counted_at": "as page_stats_days.day",
      "pages.domain": "the page's domain while it is connected: page.domains[] has it, the one with no heldUntil",
      "domains.page_id": "the page's id, as pages.id", "domains.cloudflare_id": "Cloudflare's id for the domain's hostname: the app's reference there, which names it and says nothing of it",
      "questions.user_id": "the account's id, as users.id",
      "questions.key_sha256": "the hash of the question's link's key: the app's way to find the row, which says nothing of the person, and with which the file would be a way to answer for them",
      "onboarding_emails.user_id": "the account's id, as users.id",
      "onboarding_emails.key_sha256": "the hash of a reminder's stop link's key: the app's way to find the account, which says nothing of the person, and with which the file would be a way to stop their emails",
      "onboarding_emails.claimed_at": "when an email was about to go: the app's own bookkeeping, which keeps it from going twice; when it went is in the file",
    };
    const columns = (await db.$client<{ c: string }[]>`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public' order by 1`).map((r) => r.c);
    expect(columns.filter((c) => !(c in IN_THE_FILE) && !(c in LEFT_OUT)), "neither in the file nor named as left out").toEqual([]);
    expect([...Object.keys(IN_THE_FILE), ...Object.keys(LEFT_OUT)].filter((c) => !columns.includes(c)), "named, and not in the schema").toEqual([]);
    expect(Object.keys(IN_THE_FILE).filter((c) => c in LEFT_OUT)).toEqual([]);
    for (const [column, why] of Object.entries(LEFT_OUT)) expect(why.length, column).toBeGreaterThan(10);

    // what is in the file is what the database keeps, of this account alone: read here by SQL of its own
    const pia = await published(`ex-${Date.now().toString(36)}`), bob = await published(`exb-${Date.now().toString(36)}`);
    const admin = ok(await createUser(db, { id: randomUUID(), email: `admin-${Date.now().toString(36)}@example.com` })).user;
    ok(await fileReport(db, { handle: pia.handle, reason: "other", text: "a reporter's words", email: "reporter@example.com" }));
    // the steps: Pia's browser, before and after its sign-in, and her publish from it; Bob's browser; a visitor's who never signed in
    const [piaBrowser, bobBrowser, visitor] = [randomUUID(), randomUUID(), randomUUID()];
    for (const step of ["opened", "changed"] as const) ok(await noteStep(db, { visitor: piaBrowser, step }));
    ok(await noteStep(db, { visitor: piaBrowser, step: "signed-in", userId: pia.userId }));
    await notePublished(db, pia.userId);
    ok(await noteStep(db, { visitor: bobBrowser, step: "opened" }));
    ok(await noteStep(db, { visitor: bobBrowser, step: "signed-in", userId: bob.userId }));
    ok(await noteStep(db, { visitor, step: "opened" }));
    // her page taken down by the nightly check, for its shop link, then held by the admin, who lifts it; and the admin's other entry about it
    const live = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    const links = [{ slot: "shop", name: "Framed print", url: "https://shop.example/sale" }];
    ok(await takePageDown(db, { pageId: pia.pageId, by: "check", revision: live, links }));
    ok(await takePageDown(db, { pageId: pia.pageId, by: "admin", adminId: admin.id, reason: "phishing" }));
    ok(await allowPublishing(db, { pageId: pia.pageId, adminId: admin.id }));
    await writeAudit(db, { userId: admin.id, action: "page.dismiss-reports", target: `page:${pia.pageId}`, meta: { reports: 1 } });
    // and Bob's page taken down by the check: his
    ok(await takePageDown(db, { pageId: bob.pageId, by: "check", revision: (await getPageByUser(db, bob.userId))!.publishedRevisionId!, links: [{ slot: "shop", name: "Bob's shop", url: "https://bob.example/" }] }));
    // the two pages' counts of a day, as the nightly rollup sets them
    await setDayCounts(db, { day: "2026-12-07", pageIds: [pia.pageId, bob.pageId], rows: [
      { pageId: pia.pageId, slotId: "", device: "phone", referrerHost: "l.instagram.com", count: 12 }, { pageId: pia.pageId, slotId: "", device: "wider", referrerHost: OTHERS, count: 3 },
      { pageId: pia.pageId, slotId: "shop", device: "", referrerHost: "", count: 5 }, { pageId: bob.pageId, slotId: "", device: "tablet", referrerHost: "bob-referrer.example", count: 9 },
    ] });
    // both on Pro, as the way back from Stripe writes it (item 20); Pia's cancelled, Bob's not
    const paidUntil = new Date(Date.now() + 365 * 86_400_000);
    await noteSubscription(db, pia.userId, { customer: `cus_P${Date.now().toString(36)}`, subscription: `sub_P${Date.now().toString(36)}`, plan: "pro", every: "year", status: "active", paidUntil, cancelling: true });
    await noteSubscription(db, bob.userId, { customer: `cus_B${Date.now().toString(36)}`, subscription: `sub_B${Date.now().toString(36)}`, plan: "pro", every: "month", status: "active", paidUntil, cancelling: false });
    // item 23b: she is on the list, and was asked the question, which she answered; Bob was asked too, his answer his own
    const [piaKey, bobKey] = [randomUUID(), randomUUID()].map((k) => createHash("sha256").update(k).digest("hex")) as [string, string];
    await joinList(db, pia.userId);
    for (const [userId, keySha256] of [[pia.userId, piaKey], [bob.userId, bobKey]] as const) { await claimQuestion(db, { userId, keySha256 }); await questionSent(db, { userId, keySha256 }); }
    await answerQuestion(db, { keySha256: piaKey, answer: "somewhat" });
    await answerQuestion(db, { keySha256: bobKey, answer: "not" });
    // item 25: both welcomed; she was reminded once (its row written by hand, as the nightly job writes one: her page is published now) and
    // stopped the reminders from it; her "Your page is live" is on its way, not sent yet
    const remindKey = createHash("sha256").update(randomUUID()).digest("hex");
    for (const userId of [pia.userId, bob.userId]) { await claimEmail(db, { userId, kind: "welcome", keySha256: null }); await emailSent(db, { userId, kind: "welcome", keySha256: null }); }
    await db.$client`insert into onboarding_emails (user_id, kind, key_sha256, sent_at) values (${pia.userId}, 'reminder-1', ${remindKey}, now() + interval '1 second')`;
    await stopEmails(db, remindKey);
    await claimEmail(db, { userId: pia.userId, kind: "live", keySha256: null });
    const data = (await accountExport(db, pia.userId))!;
    const file = JSON.parse(JSON.stringify(exportOf(data, new Date())));
    const second = (d: Date | string) => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
    const [u] = await db.$client<{ email: string; display_name: string; created_at: Date; last_seen_at: Date; waiting_since: Date; emails_stopped_at: Date }[]>`select email, display_name, created_at, last_seen_at, waiting_since, emails_stopped_at from users where id = ${pia.userId}`;
    const sent = await db.$client<{ kind: "welcome" | "reminder-1"; sent_at: Date }[]>`select kind::text, sent_at from onboarding_emails where user_id = ${pia.userId} and sent_at is not null order by sent_at`;
    const [s] = await db.$client<{ plan: string; every: string; status: string; current_period_end: Date; cancel_at_period_end: boolean; stripe_customer_id: string; stripe_subscription_id: string }[]>`
      select plan::text, every::text, status::text, current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id from subscriptions where user_id = ${pia.userId}`;
    const [q] = await db.$client<{ sent_at: Date; answered_at: Date }[]>`select sent_at, answered_at from questions where user_id = ${pia.userId}`;
    expect(file.account).toEqual({ email: u!.email, name: u!.display_name, created: second(u!.created_at), lastSeen: second(u!.last_seen_at),
      plan: { name: s!.plan, every: s!.every, status: s!.status, paidUntil: second(s!.current_period_end), renews: !s!.cancel_at_period_end, stripeCustomer: s!.stripe_customer_id, stripeSubscription: s!.stripe_subscription_id },
      list: { joined: second(u!.waiting_since) }, question: { sent: second(q!.sent_at), answer: "somewhat disappointed", answered: second(q!.answered_at) },
      emails: { sent: sent.map((e) => ({ email: SUBJECT[e.kind], at: second(e.sent_at) })), stopped: second(u!.emails_stopped_at) } });
    expect(file.account.emails.sent.map((e: { email: string }) => e.email)).toEqual(["Welcome to Scena", "Your page is not published yet"]);
    const [p] = await db.$client<{ handle: string; status: string; draft: unknown }[]>`select handle, status::text, draft from pages where id = ${pia.pageId}`;
    expect([file.page.address, file.page.status, file.page.draft]).toEqual([`scena.example/${p!.handle}`, p!.status, p!.draft]);
    const revisions = await db.$client<{ number: number; published_at: Date; document: unknown }[]>`select number, published_at, document from page_revisions where page_id = ${pia.pageId} order by number`;
    expect(file.page.published).toEqual(revisions.map((r) => ({ number: r.number, at: second(r.published_at), document: r.document })));
    // her page's counts, a view's by its device and where it came from, a click's by its link; Bob's not among them
    const counts = await db.$client<{ day: string; slot_id: string; device: string; referrer_host: string; count: string }[]>`select day::text, slot_id, device, referrer_host, count::text from page_stats_daily where page_id = ${pia.pageId} order by day, slot_id, device, referrer_host`;
    expect(file.page.counts).toEqual(counts.map((c) => (c.slot_id === "" ? { day: c.day, views: Number(c.count), device: c.device, from: c.referrer_host === OTHERS ? "other sites" : c.referrer_host || null } : { day: c.day, clicks: Number(c.count), link: c.slot_id })));
    expect(file.page.counts).toHaveLength(3);
    // the account's own entries, and the take-downs of its page and their lifting, whoever wrote them, by when they were written; nothing of who did it
    const entries = await db.$client<{ action: string; created_at: Date; meta: Record<string, unknown> }[]>`select action, created_at, meta from audit_log
      where user_id = ${pia.userId} or (target = ${`page:${pia.pageId}`} and action in ('page.take-down', 'page.allow-publishing')) order by created_at, id`;
    expect(file.activity).toEqual(entries.map((e) => { const { by: _, ...meta } = e.meta; return { at: second(e.created_at), what: e.action, ...(Object.keys(meta).length ? { details: meta } : {}) }; }));
    expect(file.activity.map((a: { what: string }) => a.what)).toEqual(["handle.choose", "handle.change", "page.publish", "page.publish", "page.take-down", "page.take-down", "page.allow-publishing", "plan.start"]);
    expect(file.activity.slice(4).map((a: { details: unknown }) => a.details)).toEqual([{ links, revision: live }, { reason: "phishing", revision: null }, { reason: "phishing" }, { every: "year" }]);
    // the steps counted as hers: her browser's, before its sign-in and after, the first first
    const steps = await db.$client<{ step: string; created_at: Date }[]>`select step::text, created_at from activation_steps where visitor = ${piaBrowser} order by created_at, step`;
    expect(file.steps).toEqual(steps.map((s) => ({ at: second(s.created_at), step: s.step })));
    expect(file.steps.map((s: { step: string }) => s.step)).toEqual(["opened", "changed", "signed-in", "published"]);
    // nothing of anyone else's: a reporter, the admin, Bob's page, steps and browser, the visitor's, and no browser's random number
    const text = JSON.stringify(file);
    for (const other of ["reporter@example.com", "a reporter's words", bob.email, bob.handle, bob.userId, "Bob's shop", "bob-referrer.example", admin.id, admin.email, "page.dismiss-reports", "\"by\"", piaBrowser, bobBrowser, visitor, "cus_B", "sub_B", "not disappointed", piaKey, bobKey, remindKey]) expect(text, other).not.toContain(other);
  }, 30_000);

  test("deleting a test account leaves no page, file or pointer: the address with no pointer, no file under the page (one no row names and more than one listing holds too), no row, its counts of each day among them; held 30 days, the entries with no address; email 4 at the stand-in; the sign-in removed; another account untouched", async () => {
    const pia = await published(`del-${Date.now().toString(36)}`), bob = await published(`keep-${Date.now().toString(36)}`);
    ok(await fileReport(db, { handle: bob.handle, reason: "other", text: "", email: null }));
    await setDayCounts(db, { day: "2026-12-07", pageIds: [pia.pageId, bob.pageId], rows: [
      { pageId: pia.pageId, slotId: "", device: "phone", referrerHost: "", count: 2 }, { pageId: pia.pageId, slotId: "shop", device: "", referrerHost: "", count: 1 },
      { pageId: bob.pageId, slotId: "", device: "phone", referrerHost: "", count: 7 },
    ] });
    expect(filesOf(pia.pageId)).toHaveLength(4);
    // files no row names: an upload whose publish failed, and more of them than one listing holds
    for (let i = 0; i < 1001; i++) mem.files.set(pageKey(pia.pageId, randomUUID()), { body: Buffer.from("stray"), customMetadata: {}, httpMetadata: {} });
    expect([pointerAt(pia.handle), pointerAt(`${pia.handle}-old`)].every((v) => v !== null)).toBe(true);
    const bobBefore = { files: filesOf(bob.pageId), pointers: [pointerAt(bob.handle), pointerAt(`${bob.handle}-old`)], page: await getPageByUser(db, bob.userId) };
    const mails = stand.mail.length, seen = stand.seen.length;

    let done: Deleted | null = null;
    const q = queries(pia.userId, { remove: async (input, forget) => (done = await deleteAccount(db, input, forget)) });
    expect(await deleteAccountFor(q, form({ email: pia.email }))).toEqual({ deletedPage: pia.pageId });
    // nothing at the edge or in storage
    expect([pointerAt(pia.handle), pointerAt(`${pia.handle}-old`), filesOf(pia.pageId)]).toEqual([null, null, []]);
    // what was asked of R2 and KV, in order: the unpublish's pointers, the listings and the removals, the pointers taken away inside the transaction
    const asked = stand.seen.slice(seen).map((s) => `${s.service} ${s.method} ${decodeURIComponent(s.path.split("/").at(-1)!)}`);
    expect(asked.filter((a) => a.startsWith("kv"))).toEqual([`kv PUT ${handleKey(pia.handle)}`, `kv PUT ${handleKey(`${pia.handle}-old`)}`, `kv DELETE ${handleKey(pia.handle)}`, `kv DELETE ${handleKey(`${pia.handle}-old`)}`]);
    const r2 = asked.filter((a) => a.startsWith("r2"));
    expect([r2.filter((a) => a === "r2 GET scena-files").length, r2.filter((a) => a.startsWith("r2 DELETE")).length, r2[0], r2.at(-1)]).toEqual([3, 1005, "r2 GET scena-files", "r2 GET scena-files"]);
    expect(stand.seen.slice(seen).filter((s) => s.method === "GET").map((s) => new URLSearchParams(s.query).get("prefix"))).toEqual(Array(3).fill(pageFiles(pia.pageId)));
    // no row of the account's left, its sign-in removed, the address held
    expect(await db.$client`select 1 from users where id = ${pia.userId} union all select 1 from pages where id = ${pia.pageId} union all select 1 from page_revisions where page_id = ${pia.pageId}
      union all select 1 from page_stats_daily where page_id = ${pia.pageId}`).toHaveLength(0);
    expect(auth.removed).toContain(pia.userId);
    // (the client under Drizzle hands a moment over as text)
    const [hold] = (await db.$client<{ until: string }[]>`select held_until as until from handles_held where handle = ${pia.handle}`).map((h) => ({ until: new Date(h.until) }));
    expect(hold!.until.getTime() - Date.now()).toBeGreaterThan((HANDLE_HOLD_DAYS * 24 - 1) * 3_600_000);
    const details = JSON.stringify(await db.$client`select meta from audit_log where target = ${`page:${pia.pageId}`}`);
    expect(details).not.toContain(pia.handle);
    // email 4, to the letter, once: when the transaction marked the account, and the hold it wrote
    const deleted = ok(done!);
    expect(deleted.held).toEqual({ handle: pia.handle, until: hold!.until });
    expect(stand.mail.slice(mails)).toEqual([{ from: "Scena <scena@stand-in.example>", to: pia.email, replyTo: "replies@stand-in.example", ...deletedEmail(pia.email, deleted.at, deleted.held) }]);
    // Bob's page, files, pointers and report, as they were
    expect({ files: filesOf(bob.pageId), pointers: [pointerAt(bob.handle), pointerAt(`${bob.handle}-old`)], page: await getPageByUser(db, bob.userId) }).toEqual(bobBefore);
    expect(await db.$client`select 1 from reports where page_id = ${bob.pageId}`).toHaveLength(1);
    expect(await db.$client`select count::int from page_stats_daily where page_id = ${bob.pageId}`).toEqual([{ count: 7 }]);
    // asked for again from another tab: the session is gone
    expect(await deleteAccountFor(queries(pia.userId), form({ email: pia.email }))).toBe("signed-out");
  }, 30_000);

  test("an account on Pro deleted (item 20): its customer deleted at the stand-in for Stripe, which cancels its subscription at once, and its row gone, before the account is; Stripe not answering stops the deletion with the account, its row and the customer as they were, and asked again it finishes", async () => {
    const pia = await published(`pro-${Date.now().toString(36)}`);
    const setup = readBillingConfig(stand.env);
    if (!setup?.ok) throw new Error("the stand-in's billing is not one");
    const api = stripeOf(setup.config);
    // paid at the stand-in, as its payment page's button pays, and written as the way back writes it
    const { id } = await api.checkout({ price: setup.config.prices.year, reference: pia.userId, customer: null, email: pia.email, success: `http://app.test${BACK.paid}`, cancel: `http://app.test${proPath("year")}` }, `checkout-${randomUUID()}`);
    stand.stripe.settle(id, "pay");
    const s = (await api.session(id)).subscription!;
    await noteSubscription(db, pia.userId, { customer: s.customer, subscription: s.id, plan: "pro", every: "year", status: s.status, paidUntil: s.paidUntil, cancelling: s.cancelling });
    const endBilling = async (userId: string, customer: string) => { await api.deleteCustomer(customer); await forgetSubscription(db, userId); };
    const row = () => subscriptionOf(db, pia.userId);
    quiet();
    stand.fail.stripe = 503;
    expect(await deleteAccountFor(queries(pia.userId, { endBilling }), form({ email: pia.email }))).toMatchObject({ problem: DELETE.unfinished });
    stand.fail.stripe = undefined;
    expect([(await getUser(db, pia.userId)) !== null, (await row())?.customer, stand.stripe.customers.get(s.customer)?.deleted, stand.stripe.subscriptions.get(s.id)?.status]).toEqual([true, s.customer, undefined, "active"]);
    // asked again: the customer deleted at the stand-in, its subscription cancelled at once, the row gone, and then the account
    expect(await deleteAccountFor(queries(pia.userId, { endBilling }), form({ email: pia.email }))).toEqual({ deletedPage: pia.pageId });
    expect([stand.stripe.customers.get(s.customer)?.deleted, stand.stripe.subscriptions.get(s.id)?.status, await row(), await getUser(db, pia.userId)]).toEqual([true, "canceled", null, null]);
    expect(stand.seen.filter((x) => x.service === "stripe" && x.method === "DELETE").map((x) => x.path).slice(-2)).toEqual([`/stripe/v1/customers/${s.customer}`, `/stripe/v1/customers/${s.customer}`]);
  }, 30_000);

  test("a stop at each step, against the stand-ins, and the deletion asked for again: it finishes, and nothing is left that nothing will remove", async () => {
    const log = quiet();
    // KV fails inside the unpublish: the account and its page as they were, still published, its files all there; asked again, done
    const kv = await published(`skv-${Date.now().toString(36)}`);
    const live = (await getPageByUser(db, kv.userId))!.publishedRevisionId;
    stand.fail.kv = 500;
    expect(await deleteAccountFor(queries(kv.userId), form({ email: kv.email }))).toMatchObject({ problem: DELETE.unfinished });
    expect([await getUser(db, kv.userId) !== null, (await getPageByUser(db, kv.userId))!.publishedRevisionId, filesOf(kv.pageId).length]).toEqual([true, live, 4]);
    stand.fail.kv = undefined;
    expect(await deleteAccountFor(queries(kv.userId), form({ email: kv.email }))).toEqual({ deletedPage: kv.pageId });
    expect([pointerAt(kv.handle), filesOf(kv.pageId)]).toEqual([null, []]);

    // R2 fails: the page unpublished, as the app and its address both say ("Nothing here yet"), the
    // account and every row that names a file still there; "the version before" ends with the files,
    // so the next publish has none before it and points at its own file; asked again, done
    const r2 = await published(`sr2-${Date.now().toString(36)}`);
    stand.fail.r2 = 500;
    expect(await deleteAccountFor(queries(r2.userId), form({ email: r2.email }))).toMatchObject({ problem: DELETE.unfinished });
    stand.fail.r2 = undefined;
    const stopped = (await getPageByUser(db, r2.userId))!;
    expect([stopped.status, JSON.parse(pointerAt(r2.handle)!), (await accountToDelete(db, r2.userId))!.page!.revisions.length]).toEqual(["unpublished", { pageId: r2.pageId, revisionId: null }, 2]);
    expect(await publishFor(publishing(r2.userId), { revision: stopped.draftRevision })).toMatchObject({ ok: true, changed: true, published: { status: "published", before: null } });
    const again = (await getPageByUser(db, r2.userId))!;
    expect([JSON.parse(pointerAt(r2.handle)!).revisionId, mem.files.has(pageKey(r2.pageId, again.publishedRevisionId!))]).toEqual([again.publishedRevisionId, true]);
    expect(await deleteAccountFor(queries(r2.userId), form({ email: r2.email }))).toEqual({ deletedPage: r2.pageId });
    expect(filesOf(r2.pageId)).toEqual([]);

    // Supabase Auth fails after the transaction: deleted to the app, marked, its sign-in and row waiting; the nightly job's part finishes it
    const signIn = await published(`ssi-${Date.now().toString(36)}`);
    auth.fail = true;
    expect(await deleteAccountFor(queries(signIn.userId), form({ email: signIn.email }))).toEqual({ deletedPage: signIn.pageId });
    expect([await getUser(db, signIn.userId), (await accountToDelete(db, signIn.userId))?.marked, await accountsBeingDeleted(db)]).toEqual([null, true, expect.arrayContaining([signIn.userId])]);
    expect((await createUser(db, { id: randomUUID(), email: signIn.email })).ok).toBe(true);
    auth.fail = false;
    const finishing: FinishingQueries = { removeSignIn: queries(signIn.userId).removeSignIn, forgetAccount: (id) => forgetAccount(db, id), beingDeleted: () => accountsBeingDeleted(db), endHolds: () => endHolds(db), forgetTurns: () => forgetTurns(db) };
    expect((await finishDeletions(finishing, () => true)).finished).toBeGreaterThanOrEqual(1);
    expect([await accountToDelete(db, signIn.userId), auth.removed.includes(signIn.userId)]).toEqual([null, true]);
    expect(log.mock.calls.length).toBeGreaterThanOrEqual(3);
  }, 30_000);

  test("a publish from another tab whose files go up after the deletion has listed the page's, and whose transaction comes after the deletion's: refused, and its files removed by the publish itself", async () => {
    const log = quiet();
    const pia = await published(`race-${Date.now().toString(36)}`);
    const now = (await getPageByUser(db, pia.userId))!, draft = clone(now.draft);
    draft.links.newsletter!.title = "From the other tab";
    const saved = ok(await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft }));
    // the deletion waits, at its transaction, for the other tab's upload; the publish, at its transaction, for the deletion to be done
    let atTransaction!: () => void, uploaded!: () => void, deleted!: () => void;
    const reached = new Promise<void>((r) => { atTransaction = r; }), up = new Promise<void>((r) => { uploaded = r; }), gone = new Promise<void>((r) => { deleted = r; });
    const deletion = deleteAccountFor(queries(pia.userId, { remove: async (input, forget) => { atTransaction(); await up; return deleteAccount(db, input, forget); } }), form({ email: pia.email }));
    await reached;
    expect(filesOf(pia.pageId)).toEqual([]);
    const tab = { ...publishing(pia.userId), publish: async (input: Parameters<PublishingQueries["publish"]>[0], tell: TellEdge) => { uploaded(); await gone; return publishPage(db, input, tell); } };
    const publish = publishFor(tab, { revision: saved.page.draftRevision });
    expect(await deletion).toEqual({ deletedPage: pia.pageId });
    deleted();
    expect(await publish).toEqual({ ok: false, reason: "unavailable" });
    expect([filesOf(pia.pageId), pointerAt(pia.handle)]).toEqual([[], null]);
    expect(log.mock.calls.map((c) => String(c[0]))).toContain("publishing: the page was not published (not-found): There is no such page on this account.");
  }, 30_000);
});

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<T, { ok: true }>; }
