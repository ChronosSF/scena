// A page reported, and what the admin does about it (docs/adr/0016-abuse-controls.md): the words of
// the report page, /admin's two sections and email 3, to the letter of sheets Q, R and T, and the
// words the sheets do not draw; the report's own rules (publishing/reports.ts, reportFor) and
// /admin's buttons (adminFor) with stand-ins for the database and the mailer. With @scena/db's own
// operations, on Postgres: packages/db/test/db.test.ts (the table, the limits, closing) and
// test/takedown.test.ts (a report, email 3 and the buttons, with the stand-ins for KV and Resend);
// in the browser: tools/takedown-checks.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { REPORT_LIMIT, REPORT_TEXT_MAX, type ReportReason } from "@scena/db";
import { SEND } from "../auth/messages.ts";
import { isEmail } from "../auth/sign-in-state.ts";
import { UNSENT, type Down } from "../publishing/answer.ts";
import { ADMIN, EMAIL, REASONS, REPORT, REPORTED } from "../publishing/messages.ts";
import { adminFor, reportFor, type AdminQueries, type ReportQueries } from "../publishing/reports.ts";
import type { TakeDownQueries } from "../publishing/takedown.ts";
import { PAGE, pageRow, untouchable } from "./stand-ins.ts";

afterEach(() => { vi.restoreAllMocks(); });
const quiet = (level: "error" | "warn" = "error") => vi.spyOn(console, level).mockImplementation(() => {});
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const SAID = "The Shop link asks for a bank login to claim a prize.";

describe("what is said (publishing/messages.ts), to the letter of sheets Q, R and T", () => {
  // moments in the time zone the tests run in, as the server's is the admin's
  const now = new Date(2026, 11, 7, 12, 0).getTime();

  test("the report page: its words, its four choices, and once sent", () => {
    expect(REPORT).toMatchObject({
      title: "Report a page", lead: "You are reporting", what: "What is wrong with it?", choose: "Choose one", look: "What should we look at? (optional)",
      lookPlaceholder: "Which link, and what it asks for", email: "Your email address (optional)", emailPlaceholder: "you@example.com",
      emailHint: "Only so that we can ask you about this report. The page's owner never sees it.", send: "Send report", noReason: "Choose what is wrong with the page.",
      thanks: "Thank you", thanksText: "We look at every report, usually within a day. A page that breaks the rules is taken down.",
    });
    expect(REPORT.count(0, 1000)).toBe("0 / 1000");
    expect(REPORT.back("pia")).toBe("Back to scena.example/pia");
    expect(Object.values(REPORTED)).toEqual(["It tries to steal passwords or money", "It pretends to be someone else", "It shows something illegal or harmful", "Something else"]);
    // the words it does not draw, from the app's own: sign-in's, the validators', the studio's
    expect([REPORT.sending, REPORT.badEmail, REPORT.tooLong(1043, 1000), REPORT.failed]).toEqual(["Sending…", SEND.invalid, "1043 characters, the limit is 1000.", "That could not be done just now, so nothing was sent. Try again in a moment."]);
  });

  test("/admin's two sections: a reported page's row, a page taken down by the check and by the admin, the tallies, and the lines the sheet does not draw", () => {
    const hours = (h: number) => now - h * 3600_000;
    expect(ADMIN.reported(3, hours(2), now)).toBe("3 reports, the latest 2 hours ago");
    expect(ADMIN.reported(1, new Date(2026, 11, 6, 9, 0).getTime(), now)).toBe("1 report, yesterday");
    expect([ADMIN.reason("phishing"), ADMIN.quoted(SAID), ADMIN.from("ana@example.com")].join(" ")).toBe(`It tries to steal passwords or money. "${SAID}" From ana@example.com`);
    expect(`${ADMIN.reason("other")} ${ADMIN.quoted("I do not like the colours.")}`).toBe('Something else. "I do not like the colours."');
    expect([ADMIN.chooseWhy, ADMIN.takeDown, ADMIN.dismiss, ADMIN.allow, ADMIN.reports, ADMIN.takenDown, ADMIN.pages(2)]).toEqual(["Why it is taken down", "Take down", "Dismiss", "Allow publishing again", "Reports", "Taken down", "2 pages"]);
    expect(Object.values(REASONS)).toEqual(["Phishing or a scam", "Impersonation", "Illegal or harmful content", "Spam"]);
    const checked: Down = { by: "check", at: Date.UTC(2026, 11, 7, 3, 10), links: [{ slot: "shop", name: "Shop", url: "https://bad.example/login" }] };
    const held: Down = { by: "admin", at: Date.UTC(2026, 11, 6, 14, 22), reason: "phishing" };
    expect([ADMIN.when(checked, now), `${ADMIN.because(checked)} ${ADMIN.after(checked)}`]).toEqual(["7 December, 03:10 UTC, by the nightly check", "A link is on Google's list of unsafe sites. Shop: bad.example/login. Its owner can change the link and publish again."]);
    expect([ADMIN.when(held, now), `${ADMIN.because(held)} ${ADMIN.after(held)}`]).toEqual(["6 December, 14:22 UTC, by you", "Phishing or a scam. It cannot be published until you allow it."]);
    // the undrawn: every other age, more than one listed link, one page, the empty sections, no reason chosen, a failure
    expect([0.2, 1.5, 59].map((m) => ADMIN.reported(1, now - m * 60_000, now))).toEqual(["1 report, under a minute ago", "1 report, 1 minute ago", "1 report, 59 minutes ago"]);
    expect([1, 23].map((h) => ADMIN.reported(2, hours(h), now))).toEqual(["2 reports, the latest 1 hour ago", "2 reports, the latest 23 hours ago"]);
    expect(ADMIN.reported(4, new Date(2026, 11, 3, 9).getTime(), now)).toBe("4 reports, the latest on 3 December");
    expect(ADMIN.reported(1, new Date(2025, 11, 30, 9).getTime(), now)).toBe("1 report, on 30 December 2025");
    const two: Down = { ...checked, links: [...checked.links, { slot: "social", name: "Blog", url: "https://worse.example/" }] };
    expect(`${ADMIN.because(two)} ${ADMIN.after(two)}`).toBe("Two links are on Google's list of unsafe sites. Shop: bad.example/login. Blog: worse.example. Its owner can change the links and publish again.");
    expect([ADMIN.pages(1), ADMIN.noReports, ADMIN.noneDown, ADMIN.noReason, ADMIN.failed]).toEqual(["1 page", "No page is reported.", "No page is taken down.", "Choose why the page is taken down.", "That could not be done just now, so nothing was changed. Try again in a moment."]);
    // sheet AM: under a list cut, how many it shows of how many, and its control, the last press's by how many are left
    expect([ADMIN.showing(20, 213), ADMIN.showing(60, 213), ADMIN.more(20), ADMIN.more(13)]).toEqual(["Showing the latest 20 of 213.", "Showing the latest 60 of 213.", "Show 20 more", "Show 13 more"]);
    expect([ADMIN.unreadReports, ADMIN.unreadDown]).toEqual(["The reports could not be read just now. Reload the page to try again.", "The pages taken down could not be read just now. Reload the page to try again."]);
  });

  test("a clock time on /admin is in UTC, which it says, on a server a day ahead of it too: the day, the year and the time", () => {
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    try {
      expect(new Date(Date.UTC(2026, 11, 24, 23, 2)).getDate()).toBe(25);
      expect(ADMIN.when({ by: "check", at: Date.UTC(2026, 11, 24, 23, 2), links: [] }, Date.UTC(2026, 11, 26))).toBe("24 December, 23:02 UTC, by the nightly check");
      expect(ADMIN.when({ by: "admin", at: Date.UTC(2026, 11, 31, 23, 40), reason: "spam" }, Date.UTC(2027, 0, 1, 9))).toBe("31 December 2026, 23:40 UTC, by you");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("email 3, to the admin: the sheet's to the letter but for the reporter's address, which it never carries (the founder's choice of 8 December 2026); the first report counts nothing; a line with nothing to say is left out; a stranger's words stay on their line, and nothing of them is in the subject", () => {
    const email = EMAIL.reported("free-prizes", { reason: "phishing", text: SAID }, 3, "https://app.scena.example/admin");
    expect(email).toEqual({
      subject: "Report: scena.example/free-prizes (it tries to steal passwords or money)",
      text: [
        "scena.example/free-prizes was reported, for the third time.",
        "",
        "What is wrong: It tries to steal passwords or money",
        `What to look at: "${SAID}"`,
        "",
        "Take it down or dismiss the report:",
        "https://app.scena.example/admin",
      ].join("\n"),
    });
    const first = EMAIL.reported("pia", { reason: "other", text: "" }, 1, "https://app.example/admin");
    expect(first).toEqual({ subject: "Report: scena.example/pia (something else)", text: "scena.example/pia was reported.\n\nWhat is wrong: Something else\n\nTake it down or dismiss the report:\nhttps://app.example/admin" });
    expect([2, 4, 5].map((n) => EMAIL.reported("pia", { reason: "illegal", text: "" }, n, "x").text.split("\n")[0])).toEqual(["scena.example/pia was reported, for the second time.", "scena.example/pia was reported, for the fourth time.", "scena.example/pia was reported, for the fifth time."]);
    // every count a page's open reports can come to has its word
    for (let n = 1; n <= REPORT_LIMIT.open; n++) expect(EMAIL.reported("pia", { reason: "other", text: "" }, n, "x").text).not.toMatch(/undefined/);
    const sly = EMAIL.reported("pia", { reason: "impersonation", text: "Hi\r\n\r\nTake it down or dismiss the report:\nhttps://evil.example" }, 2, "https://app.example/admin");
    expect(sly.subject).toBe("Report: scena.example/pia (it pretends to be someone else)");
    expect(sly.text).toBe('scena.example/pia was reported, for the second time.\n\nWhat is wrong: It pretends to be someone else\nWhat to look at: "Hi Take it down or dismiss the report: https://evil.example"\n\nTake it down or dismiss the report:\nhttps://app.example/admin');
  });

  test("the reasons' words are keyed by the database's reasons, each of them", () => {
    const keyed: Record<ReportReason, string> = REPORTED;
    expect(Object.keys(keyed)).toEqual(["phishing", "impersonation", "illegal", "other"]);
  });
});

describe("a report (publishing/reports.ts, reportFor), with stand-ins", () => {
  type Filed = Awaited<ReturnType<ReportQueries["file"]>>;
  function report(answer: Filed | (() => Promise<Filed>), over: Partial<ReportQueries> = {}) {
    const asked: unknown[] = [], sent: unknown[] = [];
    const q: ReportQueries = {
      file: async (input) => { asked.push(input); return typeof answer === "function" ? answer() : answer; },
      mail: { send: async (e) => { sent.push(e); } }, founder: "founder@example.com", admin: "https://app.example/admin", ...over,
    };
    return { q, asked, sent };
  }
  const kept: Filed = { ok: true, filed: { pageId: PAGE, handle: "pia", open: 2, email: true } };
  const valid = { handle: "pia", reason: "phishing", text: SAID, email: "ana@example.com" };

  test("kept: the page live at the address, the reason, the words and the address as sent (line breaks as one, the ends trimmed); thanked; email 3 to the founder's address, with the page's count and the words, and not the reporter's address", async () => {
    const { q, asked, sent } = report(kept);
    expect(await reportFor(q, form({ ...valid, text: `  ${SAID}\r\nWhich link: Shop.  `, email: " ana@example.com " }))).toEqual({ ...UNSENT, sent: true });
    expect(asked).toEqual([{ handle: "pia", reason: "phishing", text: `${SAID}\nWhich link: Shop.`, email: "ana@example.com" }]);
    expect(sent).toEqual([{ to: "founder@example.com", ...EMAIL.reported("pia", { reason: "phishing", text: `${SAID}\nWhich link: Shop.` }, 2, "https://app.example/admin") }]);
    expect(JSON.stringify(sent)).not.toContain("ana@");
    // with no words and no address: none kept, and none in the email
    const bare = report(kept);
    await reportFor(bare.q, form({ handle: "pia", reason: "other", text: "   ", email: "" }));
    expect(bare.asked).toEqual([{ handle: "pia", reason: "other", text: "", email: null }]);
  });

  test("a problem the visitor can mend, before anything is asked: no reason chosen, or one that is not of the four; words past the limit; an address that is not one; each said with its field, and what was sent kept", async () => {
    const q = { file: untouchable<ReportQueries["file"]>("the database"), mail: untouchable("the mailer"), founder: "f@example.com", admin: "x" } as unknown as ReportQueries;
    const typed = { text: "Which link", email: "ana@example.com" };
    for (const reason of ["", "spam", "constructor", "__proto__"]) {
      expect(await reportFor(q, form({ handle: "pia", reason, ...typed })), reason).toEqual({ sent: false, problem: REPORT.noReason, field: "reason", reason, ...typed });
    }
    const long = "x".repeat(REPORT_TEXT_MAX - 1);
    expect(await reportFor(q, form({ ...valid, text: `${long}\r\nyy` }))).toMatchObject({ problem: REPORT.tooLong(REPORT_TEXT_MAX + 2, REPORT_TEXT_MAX), field: "text" });
    for (const email of ["ana", "ana@", "a b@c.d", `${"a".repeat(250)}@b.cd`]) {
      expect(await reportFor(q, form({ ...valid, email })), email).toMatchObject({ problem: REPORT.badEmail, field: "email", email });
    }
    // the rule is sign-in's
    expect([isEmail("ana@example.com"), isEmail("ana@"), isEmail(`${"a".repeat(250)}@b.cd`)]).toEqual([true, false, false]);
  });

  test("no page live at the address: an address that is not a handle asks nothing; one the database finds no live page at is gone", async () => {
    const q = { file: untouchable("the database") } as unknown as ReportQueries;
    for (const handle of ["", "Pia", "../admin", "pia/x", "https://elsewhere.example"]) expect(await reportFor(q, form({ ...valid, handle })), handle).toBe("gone");
    expect(await reportFor(report({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] }).q, form(valid))).toBe("gone");
  });

  test("past the page's open reports: not kept; past the day's emails: kept and not emailed; either way thanked all the same, with a line in the server's log that names nothing", async () => {
    const log = quiet("warn");
    const full = report({ ok: true, filed: null });
    expect(await reportFor(full.q, form(valid))).toEqual({ ...UNSENT, sent: true });
    const past = report({ ok: true, filed: { pageId: PAGE, handle: "pia", open: 3, email: false } });
    expect(await reportFor(past.q, form(valid))).toEqual({ ...UNSENT, sent: true });
    expect([full.asked.length, past.asked.length, full.sent, past.sent]).toEqual([1, 1, [], []]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["report: the page has its most open reports, so it was not kept and nobody was emailed", "report: kept, and not emailed: the day's emails of reports were sent already"]);
  });

  test("email 3 that cannot be sent, or with no email service: the report stands and the visitor is thanked; the log has neither the reporter's address nor their words", async () => {
    const errors = quiet("error"), warns = quiet("warn");
    const failing = report(kept, { mail: { send: async () => { throw new Error("Resend answered 500"); } } });
    expect(await reportFor(failing.q, form(valid))).toEqual({ ...UNSENT, sent: true });
    const none = report(kept, { founder: null });
    expect(await reportFor(none.q, form(valid))).toEqual({ ...UNSENT, sent: true });
    expect(none.sent).toEqual([]);
    expect([...errors.mock.calls, ...warns.mock.calls].map((c) => String(c[0]))).toEqual(["report: the admin was not emailed: Resend answered 500", 'email: not set up on this server, so nothing was sent to the admin: "Report: scena.example/pia (it tries to steal passwords or money)"']);
    for (const secret of ["ana@example.com", "bank login"]) expect(JSON.stringify([errors.mock.calls, warns.mock.calls])).not.toContain(secret);
  });

  test("the database failing, or refusing: the visitor is told it could not be done, with what they typed kept; the log says why, and nothing they typed", async () => {
    const log = quiet();
    expect(await reportFor(report(async () => { throw new Error("connection refused"); }).q, form(valid))).toEqual({ sent: false, problem: REPORT.failed, field: null, reason: "phishing", text: SAID, email: "ana@example.com" });
    expect(await reportFor(report({ ok: false, reason: "invalid", problems: ["email: an address of 3 to 254 characters, or none"] }).q, form(valid))).toMatchObject({ sent: false, problem: REPORT.failed });
    expect(JSON.stringify(log.mock.calls)).not.toContain("ana@example.com");
    expect(JSON.stringify(log.mock.calls)).not.toContain("bank login");
  });
});

describe("/admin's buttons (publishing/reports.ts, adminFor), with stand-ins", () => {
  const ADMIN_ID = "33333333-0000-4000-8000-000000000001";
  const done = { ok: true as const, changed: true, publication: { status: "unpublished" as const, live: null, before: null, takenDown: null } };
  function admin(over: Partial<AdminQueries> = {}) {
    const asked: unknown[] = [];
    const q = {
      admin: async () => ADMIN_ID,
      pageById: async () => pageRow({ handle: "pia", status: "published", publishedRevisionId: "44444444-0000-4000-8000-000000000001" }),
      takeDown: async (input: unknown) => { asked.push(["take-down", input]); return done; },
      dismiss: async (input: unknown) => { asked.push(["dismiss", input]); return { ok: true, changed: true }; },
      allow: async (input: unknown) => { asked.push(["allow", input]); return done; },
      emailOf: async () => "pia@example.com", mail: { send: async () => {} }, outside: null,
      ...over,
    } as unknown as AdminQueries;
    return { q, asked };
  }

  test("anyone but the admin: asked first, before anything sent is read, and answered as /admin answers them; nothing is done", async () => {
    // every other query, and what was sent, fail whatever touches them
    const q = Object.assign(Object.create(untouchable<AdminQueries>("the queries")) as AdminQueries, { admin: async () => null });
    expect(await adminFor(q, untouchable<FormData>("what was sent"))).toBe("not-admin");
    for (const intent of ["take-down", "dismiss", "allow"]) expect(await adminFor(q, form({ intent, page: PAGE, reason: "phishing", through: "1" }))).toBe("not-admin");
  });

  /** An answer, with the take-down's reason as it was sent: what the row's choice shows again. */
  const answer = (reason: string, problem: string | null = null, field: "reason" | null = null) => ({ problem, field, reason });

  test("Take down: with one of the four reasons, the admin's take-down (takeDownFor, which emails the owner); with none chosen, or one that is not of the four, said under the choice and nothing done; each answer with the reason sent", async () => {
    const { q, asked } = admin();
    expect(await adminFor(q, form({ intent: "take-down", page: PAGE, reason: "phishing" }))).toEqual(answer("phishing"));
    expect(asked).toEqual([["take-down", { pageId: PAGE, by: "admin", adminId: ADMIN_ID, reason: "phishing" }]]);
    const none = admin();
    for (const reason of ["", "other", "hasOwnProperty"]) expect(await adminFor(none.q, form({ intent: "take-down", page: PAGE, reason })), reason).toEqual(answer(reason, ADMIN.noReason, "reason"));
    expect(none.asked).toEqual([]);
  });

  test("Dismiss, up to the latest report the admin saw; Allow publishing again", async () => {
    const { q, asked } = admin();
    expect(await adminFor(q, form({ intent: "dismiss", page: PAGE, through: "42", reason: "spam" }))).toEqual(answer("spam"));
    expect(await adminFor(q, form({ intent: "allow", page: PAGE }))).toEqual(answer(""));
    expect(asked).toEqual([["dismiss", { pageId: PAGE, adminId: ADMIN_ID, through: 42 }], ["allow", { pageId: PAGE, adminId: ADMIN_ID }]]);
  });

  test("what cannot be done just now: a refusal, a failure, a button that is none of the three; said, with the reason sent, and logged. A page gone since the admin looked has nothing left to do", async () => {
    const log = quiet();
    const refusing = admin({ dismiss: async () => ({ ok: false, reason: "invalid", problems: ["the admin's account, an id, and the latest report seen, a whole number from 1"] }) });
    expect(await adminFor(refusing.q, form({ intent: "dismiss", page: PAGE, through: "", reason: "spam" }))).toEqual(answer("spam", ADMIN.failed));
    const failing = admin({ allow: async () => { throw new Error("connection refused"); } });
    expect(await adminFor(failing.q, form({ intent: "allow", page: PAGE }))).toEqual(answer("", ADMIN.failed));
    expect(await adminFor(admin().q, form({ intent: "delete", page: PAGE, reason: "illegal" }))).toEqual(answer("illegal", ADMIN.failed));
    expect(await adminFor(admin({ pageById: async () => null } as Partial<TakeDownQueries>).q, form({ intent: "take-down", page: PAGE, reason: "spam" }))).toEqual(answer("spam"));
    expect(await adminFor(admin({ allow: async () => ({ ok: false, reason: "not-found", problems: [] }) }).q, form({ intent: "allow", page: PAGE }))).toEqual(answer(""));
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["admin: dismiss was refused (invalid): the admin's account, an id, and the latest report seen, a whole number from 1", "admin: allow could not be done: connection refused"]);
  });
});
