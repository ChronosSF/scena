// A page taken down for abuse (docs/adr/0016-abuse-controls.md): the words of the strip, the hint
// and the two emails, to the letter of sheets S and T; email (publishing/outside.ts, mailerOf) with
// a key, with none, and failing; the nightly job's secret and its route; the job's own rules with
// stand-ins (its time, one page's failure); and, with DATABASE_URL, the job and the admin's
// take-down with @scena/db's own operations on Postgres and the local stand-ins for KV, Web Risk
// and Resend (tools/outside.ts): issue 28's test, Web Risk failing, only the revision checked, two
// runs at once, the email only when something changed and the take-down standing when it fails,
// the address followed, and the hold in the pipeline; and a report with /admin's buttons (item
// 11b; their words and rules with stand-ins are in test/report.test.ts). The database's rules are in
// packages/db/test/db.test.ts; the browser's in test/drafts.test.ts and tools/takedown-checks.ts.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { allowPublishing, changeHandle, createPage, createUser, dismissReports, fileReport, openReports, REPORT_LIMIT, followAddress, followPlan, getPageById, getPageByUser, getUser, noteLinksChecked, pagesAstray, pagesToCheck, publicationOf, publishPage, publishVersionBefore, saveDraft, takePageDown, takePublishTurn, unpublishPage, PUBLISH_LIMIT, subscriptionOf, type Database, type ListedLink } from "@scena/db";
import { planOf } from "../account/plan.ts";
import { handleKey } from "@scena/edge/contract";
import { PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { LINKS_CHECKED_EVERY_HOURS } from "../../../packages/db/src/revisions.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { FONTS_DIR } from "../../../tools/typefaces.ts";
import { publishedOf, type Down, type Published } from "../publishing/answer.ts";
import type { AgainQueries } from "../publishing/again.ts";
import { drawCard } from "../publishing/card.ts";
import { EMAIL_VARIABLES, readEmailConfig, readPublishConfig } from "../publishing/config.ts";
import { publishFor, versionBeforeFor, type PublishingQueries } from "../publishing/decide.ts";
import { DOWN, EMAIL, HINT, REASONS, STOPPED, said } from "../publishing/messages.ts";
import { mailerOf, outsideOf, WAIT_MS, type Mailer, type Outside } from "../publishing/outside.ts";
import type { CountQueries } from "../stats/rollup.ts";
import type { NightlyQueries } from "../domains/domains.ts";
import type { AskQueries } from "../gate/question.ts";
import type { RemindQueries } from "../onboard/emails.ts";
import { adminFor, reportFor, type AdminQueries, type ReportQueries } from "../publishing/reports.ts";
import { NIGHTLY, nightly, takeDownFor, type TakeDownQueries } from "../publishing/takedown.ts";
import type { FinishingQueries } from "../account/delete.ts";
import type { PlansQueries } from "../billing/nightly.ts";
import { USER, clone, pageRow } from "./stand-ins.ts";

let mem: ReturnType<typeof memoryStore>, stand: StandIns, outside: Outside, mail: Mailer;
beforeAll(async () => {
  mem = memoryStore();
  stand = await startOutside(mem.store);
  const setup = readPublishConfig(stand.env), email = readEmailConfig(stand.env);
  if (!setup?.ok || !email?.ok) throw new Error("the stand-ins' configuration is not one");
  outside = outsideOf(setup.config);
  mail = mailerOf(email.config);
});
afterAll(async () => { await stand.close(); });
afterEach(() => { stand.unsafe.clear(); Object.assign(stand.fail, { r2: undefined, kv: undefined, webRisk: undefined, email: undefined }); vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

const SHOP: ListedLink = { slot: "shop", name: "Shop", url: "https://shop.example/sale" };

describe("what is said (publishing/messages.ts), to the letter of sheets S and T", () => {
  // moments in the time zone the tests run in, as the browser's is the person's
  const now = new Date(2026, 11, 7, 12, 0).getTime(), checkedAt = new Date(2026, 11, 7, 3, 10).getTime(), heldAt = new Date(2026, 11, 6, 14, 22).getTime();
  const checked: Down = { by: "check", at: checkedAt, links: [SHOP] }, held: Down = { by: "admin", at: heldAt, reason: "phishing" };

  test("the strip, by the check and by the admin, and the row's hint", () => {
    expect(`${DOWN.lead(checked, now)} ${DOWN.text(checked)}`).toBe("Your page was taken down on 7 December. Its link Shop opens somewhere Google lists as unsafe. Change or remove the link, then publish again.");
    expect([DOWN.lead(held, now), DOWN.text(held)]).toEqual(["Your page was taken down on 6 December and cannot be published:", "phishing or a scam. If this is a mistake, reply to the email we sent you."]);
    expect(HINT.down(checkedAt, now)).toBe("Taken down on 7 December.");
    // in another year, with it, as every other date the studio writes
    expect(DOWN.lead(checked, new Date(2027, 0, 2).getTime())).toBe("Your page was taken down on 7 December 2026.");
    // more than one link: each named in the one sentence, counted as STOPPED counts them
    const two: Down = { by: "check", at: checkedAt, links: [SHOP, { slot: "social", name: "Instagram", url: "https://x.example/" }] };
    expect(DOWN.text(two)).toBe("Its links Shop and Instagram open somewhere Google lists as unsafe. Change or remove the links, then publish again.");
    expect(DOWN.text({ ...two, links: [SHOP, { ...SHOP, name: "Blog" }, { ...SHOP, name: "Instagram" }] })).toBe("Its links Shop, Blog and Instagram open somewhere Google lists as unsafe. Change or remove the links, then publish again.");
    // the four reasons, as /admin's choice says them, and in lower case after the colon
    expect(REASONS).toEqual({ phishing: "Phishing or a scam", impersonation: "Impersonation", illegal: "Illegal or harmful content", spam: "Spam" });
    expect((["impersonation", "illegal", "spam"] as const).map((reason) => DOWN.text({ ...held, reason }).split(".")[0])).toEqual(["impersonation", "illegal or harmful content", "spam"]);
    // a publish a held page's tab sends before it has heard: the dialog says what the strip says
    expect(said("publish", { ok: false, reason: "held", published: { status: "unpublished", down: held } }, "pia", now)).toBe(`${DOWN.lead(held, now)} ${DOWN.text(held)}`);
  });

  test("email 1, after the nightly check: its subject and its words, Google's paragraph the dialog's own sentence", () => {
    const email = EMAIL.checked("pia", [SHOP]);
    expect(email.subject).toBe("Your Scena page was taken down: a link is listed as unsafe");
    expect(email.text).toBe([
      "Hello,",
      "",
      "Your page scena.example/pia was taken down today, because one of its links opens an address that Google lists as unsafe:",
      "",
      "  Shop: https://shop.example/sale",
      "",
      "Nothing in your studio has changed. Change or remove the link, press Publish, and your page is back at its address.",
      "",
      "Google cannot guarantee that its list is complete and free of errors: some risky sites may not be on it, and some safe sites may be listed in error. Advisory provided by Google: https://cloud.google.com/web-risk/docs/advisory",
      "",
      "If you think the link is listed by mistake, reply to this email.",
      "",
      "Scena",
    ].join("\n"));
    expect(email.text).toContain(`${STOPPED.advisory} Advisory provided by Google:`);
    // two: a line each; and a person's words that would start a line of their own stay on theirs
    const two = EMAIL.checked("pia", [{ ...SHOP, name: "Shop\n\nScena\nPay here" }, { slot: "social", name: "Instagram", url: "https://x.example/\r\n" }]);
    expect(two.text).toContain("because two of its links open addresses that Google lists as unsafe:\n\n  Shop Scena Pay here: https://shop.example/sale\n  Instagram: https://x.example/ \n\nNothing in your studio has changed. Change or remove the links, press Publish,");
    expect(two.text).toContain("If you think the links are listed by mistake, reply to this email.");
  });

  test("email 2, after the admin's take-down", () => {
    expect(EMAIL.held("free-prizes", "phishing")).toEqual({
      subject: "Your Scena page was taken down",
      text: [
        "Hello,",
        "",
        "Your page scena.example/free-prizes was taken down today, because it breaks our rules: phishing or a scam.",
        "",
        "It cannot be published again for now. Your work is still in your studio.",
        "",
        "If you think this is a mistake, reply to this email and tell us why. A person reads every reply.",
        "",
        "Scena",
      ].join("\n"),
    });
  });
});

describe("email (publishing/outside.ts, publishing/config.ts)", () => {
  test("with a key: one POST to Resend's /emails, the key as a bearer token, the sender, one address, where replies go, the subject on one line and plain text, no HTML", async () => {
    const seen = stand.seen.length;
    await mail.send({ to: "pia@example.com", subject: "Your Scena page was taken down\r\nBcc: someone@example.com", text: "Hello,\n\nScena" });
    const [sent] = stand.seen.slice(seen);
    expect([sent!.service, sent!.method, sent!.path, sent!.headers.authorization, sent!.headers["content-type"]]).toEqual(["email", "POST", "/emails", `Bearer ${stand.env.SCENA_RESEND_API_KEY}`, "application/json"]);
    expect(JSON.parse(sent!.body)).toEqual({ from: "Scena <scena@stand-in.example>", to: ["pia@example.com"], reply_to: "replies@stand-in.example", subject: "Your Scena page was taken down Bcc: someone@example.com", text: "Hello,\n\nScena" });
    expect(stand.mail.at(-1)).toEqual({ from: "Scena <scena@stand-in.example>", to: "pia@example.com", replyTo: "replies@stand-in.example", subject: "Your Scena page was taken down Bcc: someone@example.com", text: "Hello,\n\nScena" });
  });

  test("failing: a status, or no answer, is an error that names the service and the status alone, never the key", async () => {
    stand.fail.email = 500;
    const failed = await mail.send({ to: "pia@example.com", subject: "s", text: "t" }).then(() => "", (e: Error) => e.message);
    expect(failed).toBe("Resend answered 500");
    stand.fail.email = undefined;
    const wrong = mailerOf({ url: stand.origin, key: "re_not-it", from: "Scena <scena@stand-in.example>", replyTo: "replies@stand-in.example" });
    expect(await wrong.send({ to: "pia@example.com", subject: "s", text: "t" }).then(() => "", (e: Error) => e.message)).toBe("Resend answered 403");
    const nowhere = mailerOf({ url: "http://127.0.0.1:9", key: "re_x", from: "Scena <scena@stand-in.example>", replyTo: "replies@stand-in.example" });
    expect(await nowhere.send({ to: "pia@example.com", subject: "s", text: "t" }).then(() => "", (e: Error) => e.message)).toMatch(/^Resend did not answer \(/);
  });

  test("with no key: nothing is sent, and one line in the server's log says to whom and with what subject", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const seen = stand.seen.length;
    await mailerOf(null).send({ to: "pia@example.com", subject: "Your Scena page was taken down", text: "Hello," });
    expect([stand.seen.length, log.mock.calls.map((c) => String(c[0]))]).toEqual([seen, ['email: not set up on this server, so nothing was sent to pia@example.com: "Your Scena page was taken down"']]);
  });

  test("the settings: none set is no email; some set, or a sender on two lines, a reply address that is none, or an address that is not https, is not set up, said by name", () => {
    const all = { SCENA_RESEND_API_KEY: "re_k", SCENA_EMAIL_FROM: "Scena <hello@scena.example>", SCENA_EMAIL_REPLY_TO: "founder@scena.example" };
    expect(readEmailConfig({})).toBeNull();
    expect(readEmailConfig(all)).toEqual({ ok: true, config: { url: "https://api.resend.com", key: "re_k", from: "Scena <hello@scena.example>", replyTo: "founder@scena.example" } });
    expect(readEmailConfig({ SCENA_RESEND_API_KEY: "re_k" })).toEqual({ ok: false, problems: ["SCENA_EMAIL_FROM is not set", "SCENA_EMAIL_REPLY_TO is not set"] });
    expect(readEmailConfig({ ...all, SCENA_EMAIL_FROM: "Scena\r\nBcc: x@y.z <a@b.c>", SCENA_EMAIL_REPLY_TO: "not an address", SCENA_RESEND_URL: "http://api.resend.com" })).toEqual({ ok: false, problems: [
      "SCENA_EMAIL_FROM must be one line", "SCENA_EMAIL_REPLY_TO must be an email address", "SCENA_RESEND_URL must use https (plain http is accepted for this machine alone)"] });
    expect([...EMAIL_VARIABLES]).toEqual(["SCENA_RESEND_API_KEY", "SCENA_EMAIL_FROM", "SCENA_EMAIL_REPLY_TO"]);
  });
});

describe("the nightly job's secret and its route (publishing/job.ts, app/nightly/route.ts)", () => {
  test("the secret: the bearer token, compared by its hash in constant time; no secret, no one; a GET alone, as Vercel's Cron sends it, with the project's cron secret", async () => {
    const { allowedToRun, mayRun } = await import("../publishing/job.ts");
    expect(allowedToRun("Bearer s3cret-of-the-job", "s3cret-of-the-job")).toBe(true);
    for (const sent of [null, "", "s3cret-of-the-job", "Bearer s3cret-of-the-jo", "Bearer s3cret-of-the-job ", "bearer s3cret-of-the-job", "Basic s3cret-of-the-job"]) expect(allowedToRun(sent, "s3cret-of-the-job"), String(sent)).toBe(false);
    for (const secret of [null, ""]) expect(allowedToRun("Bearer ", secret)).toBe(false);
    expect(readFileSync(new URL("../publishing/job.ts", import.meta.url), "utf8")).toMatch(/timingSafeEqual\(digest\(authorization \?\? ""\), digest\(`Bearer \$\{secret\}`\)\)/);
    vi.stubEnv("CRON_SECRET", "s3cret-of-the-job");
    try {
      const asked = (method: string) => mayRun({ method, headers: new Headers({ authorization: "Bearer s3cret-of-the-job" }) });
      expect(["GET", "POST", "PUT", "HEAD", "OPTIONS"].map(asked)).toEqual([true, false, false, false, false]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("the proxy sends anyone but the job's scheduler to an address with nothing at it, which the app answers with its own page for one", () => {
    const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
    expect(proxy).toMatch(/request\.nextUrl\.pathname === JOB_PATH && !mayRun\(request\)\s*\? NextResponse\.rewrite\(new URL\(`\$\{JOB_PATH\}\/nothing-here`, request\.url\)/);
  });

  /** Pro's part with nothing to do (billing/nightly.ts). */
  const NO_PLANS: PlansQueries = { lapses: async () => 0, forget: async () => 0, withoutBadge: async () => [], plan: async () => null, note: async () => { throw new Error("a row was written"); }, stripe: null, now: () => Date.now(), lineBack: null };
  /** The domains' part with nothing to do (domains/domains.ts): no domain connected, none to delete at Cloudflare, no hold over. */
  const NO_DOMAINS = { connected: async () => [], toForget: async () => [], endHolds: async () => 0 } as unknown as NightlyQueries;
  /** The one question's part with no one due (gate/question.ts, item 23b). */
  const NO_QUESTIONS = { due: async () => [] } as unknown as AskQueries;
  const QUESTIONS = { asked: 0, failed: 0, waiting: 0 }, QUESTIONS_SAID = "asked the question 0, not taken by the email service 0, still waiting 0";
  /** The emails of an account's first days with none due (onboard/emails.ts, item 25). */
  const NO_EMAILS = { due: async () => [] } as unknown as RemindQueries;
  const EMAILS = { welcomed: 0, reminded: 0, failed: 0, waiting: 0 }, EMAILS_SAID = "welcomes sent again 0, reminders sent 0, not taken by the email service 0, still waiting 0";
  const DOMAINS = { read: 0, ending: 0, kept: 0, disconnected: 0, dropped: 0, holdsEnded: 0, waiting: 0 }, DOMAINS_SAID = "domains read 0, 14 days begun 0, kept 0, disconnected 0, deleted at Cloudflare 0, holds ended 0, still waiting 0";

  /** The live pages' part with none live (publishing/again.ts, issue 121). */
  const NONE_LIVE = { replaced: async () => [], live: async () => [] } as unknown as AgainQueries;
  const RENDERS = { rendered: 0, failed: 0, waiting: 0, removed: 0 }, RENDERS_SAID = "pages rendered again 0, could not be 0, still waiting 0, replaced files removed 0";

  /** The counts' part with nothing due (stats/rollup.ts), counting `asked` each time it is run. */
  const counting = (asked: { n: number }, ask: (() => Promise<never[]>) | null = async () => []): CountQueries => ({
    pages: async () => [], counted: async () => { asked.n++; return []; }, set: async () => 0, done: async () => {}, ask, now: () => Date.UTC(2026, 11, 11, 3),
  });

  test("the route answers as an address with nothing at it does, unless it is a GET with the secret this server has, as Vercel's Cron sends it; then it runs the job, finishes the deletions that stopped and counts the days due, and answers its numbers alone, which go to the log too, the secret in neither; its limit is the job's", async () => {
    const SECRET = "the-job's-secret-" + randomUUID();
    let built = 0, ran = 0, finished = 0;
    const counted = { n: 0 };
    const fake = { outside, toCheck: async () => { ran++; return []; }, astray: async () => [] } as unknown as TakeDownQueries;
    const finishing: FinishingQueries = { beingDeleted: async () => { finished++; return []; }, removeSignIn: null, forgetAccount: async () => false, endHolds: async () => 1, forgetTurns: async () => {} };
    vi.doMock("server-only", () => ({}));
    vi.doMock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } }));
    vi.doMock("../publishing/queries.ts", () => ({ takeDownQueries: () => { built++; return fake; }, againQueries: () => NONE_LIVE }));
    vi.doMock("../account/queries.ts", () => ({ finishingQueries: () => finishing }));
    // every day of the window counted already but none: 80 due, and no page to count them for
    vi.doMock("../stats/queries.ts", () => ({ countQueries: () => counting(counted) }));
    vi.doMock("../billing/queries.ts", () => ({ plansQueries: () => NO_PLANS }));
    vi.doMock("../domains/queries.ts", () => ({ domainsNightlyQueries: () => NO_DOMAINS }));
    vi.doMock("../gate/queries.ts", () => ({ askQueries: () => ({ q: NO_QUESTIONS }) }));
    vi.doMock("../onboard/queries.ts", () => ({ remindQueries: () => ({ q: NO_EMAILS }) }));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      vi.resetModules();
      const route = await import("../app/nightly/route.ts");
      const asks = (authorization?: string) => route.GET(new Request("http://app.example/nightly", { headers: { "user-agent": "vercel-cron/1.0", ...(authorization ? { authorization } : {}) } })).then((r) => r, (e: Error) => e.message);
      vi.stubEnv("CRON_SECRET", "");
      expect([await asks(`Bearer ${SECRET}`), await asks("Bearer ")]).toEqual(["NEXT_HTTP_ERROR_FALLBACK;404", "NEXT_HTTP_ERROR_FALLBACK;404"]);
      vi.stubEnv("CRON_SECRET", SECRET);
      expect([await asks(), await asks("Bearer wrong"), await asks(SECRET)]).toEqual(Array(3).fill("NEXT_HTTP_ERROR_FALLBACK;404"));
      // a POST with the secret, and every other method: nothing here
      for (const method of ["POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) expect(() => route[method](), method).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect([built, ran, finished, counted.n]).toEqual([0, 0, 0, 0]);
      const answer = await asks(`Bearer ${SECRET}`) as Response;
      const body = await answer.json();
      expect([answer.status, body, built, ran, finished, counted.n]).toEqual([200, { checked: 0, takenDown: 0, unchecked: 0, followed: 0, waiting: 0, plans: { lapsed: 0, lines: 0, waiting: 0, forgotten: 0 }, domains: DOMAINS, deletions: { finished: 0, waiting: 0, holdsEnded: 1 }, counts: { days: 80, waiting: 0 }, emails: EMAILS, questions: QUESTIONS, renders: RENDERS }, 1, 1, 1, 1]);
      expect(String(log.mock.calls[0]?.[0])).toMatch(/^nightly: Pro ended by the clock 0, lines given back 0, still waiting 0, events forgotten 0; domains read 0, 14 days begun 0, kept 0, disconnected 0, deleted at Cloudflare 0, holds ended 0, still waiting 0; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; deletions finished 0, still waiting 0, holds ended 1; days counted 80, still waiting 0; welcomes sent again 0, reminders sent 0, not taken by the email service 0, still waiting 0; asked the question 0, not taken by the email service 0, still waiting 0; pages rendered again 0, could not be 0, still waiting 0, replaced files removed 0; in \d+\.\d s$/);
      expect(JSON.stringify([body, log.mock.calls])).not.toContain(SECRET);
      // Next.js reads the limit as written in the route; the job stops starting work well inside it,
      // and the links' part stops 120 s before that, kept for the deletions and the counts
      expect(route.maxDuration).toBe(NIGHTLY.seconds);
      expect(NIGHTLY.seconds * 1000 - NIGHTLY.startMs).toBeGreaterThanOrEqual(30_000);
      expect(NIGHTLY.startMs - NIGHTLY.linksMs).toBeGreaterThanOrEqual(120_000);
      // the SQL API is given 10 s a query, and a day's batch asks it three times at once (item 23b); the
      // question's email 5 s: each inside what is left after the last start
      expect(Math.max(WAIT_MS.analytics, WAIT_MS.email)).toBeLessThan(NIGHTLY.seconds * 1000 - NIGHTLY.startMs);
    } finally {
      vi.unstubAllEnvs();
      for (const name of ["server-only", "next/navigation", "../publishing/queries.ts", "../account/queries.ts", "../stats/queries.ts", "../billing/queries.ts", "../domains/queries.ts", "../gate/queries.ts", "../onboard/queries.ts"]) vi.doUnmock(name);
    }
  });

  test("each part runs whatever came of the others: the deletions and the counts on a server with no publishing (503, after them) and after a links' part that stopped (500, after them); a deletions' part that stops leaves the others' numbers said, and answers 500; on a server that does not count, the others run and it answers 503; a counts' part that stops answers 500; the question's part that cannot run says why (item 23b), and so does the reminders' (item 25), whose part that stops answers 500, and so does the live pages' (issue 121), which ?render asks for alone", async () => {
    const SECRET = "the-job's-secret-" + randomUUID();
    let finished = 0, failing = false;
    const counted = { n: 0 };
    let fake = { outside: null } as unknown as TakeDownQueries, counts = counting(counted), asking: { q: AskQueries } | { why: string } = { q: NO_QUESTIONS };
    let reminding: { q: RemindQueries } | { why: string } = { q: NO_EMAILS }, again = NONE_LIVE;
    const finishing: FinishingQueries = {
      beingDeleted: async () => { finished++; if (failing) throw new Error("connection refused"); return []; },
      removeSignIn: null, forgetAccount: async () => false, endHolds: async () => 2, forgetTurns: async () => {},
    };
    vi.doMock("server-only", () => ({}));
    vi.doMock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } }));
    vi.doMock("../publishing/queries.ts", () => ({ takeDownQueries: () => fake, againQueries: () => again }));
    vi.doMock("../account/queries.ts", () => ({ finishingQueries: () => finishing }));
    vi.doMock("../stats/queries.ts", () => ({ countQueries: () => counts }));
    vi.doMock("../billing/queries.ts", () => ({ plansQueries: () => NO_PLANS }));
    vi.doMock("../domains/queries.ts", () => ({ domainsNightlyQueries: () => NO_DOMAINS }));
    vi.doMock("../gate/queries.ts", () => ({ askQueries: () => asking }));
    vi.doMock("../onboard/queries.ts", () => ({ remindQueries: () => reminding }));
    const log = vi.spyOn(console, "log").mockImplementation(() => {}), error = quiet();
    try {
      vi.resetModules();
      const route = await import("../app/nightly/route.ts");
      vi.stubEnv("CRON_SECRET", SECRET);
      const asks = () => route.GET(new Request("http://app.example/nightly", { headers: { authorization: `Bearer ${SECRET}` } }));
      const said = () => [log.mock.calls.map((c) => String(c[0]).replace(/in \d+\.\d s$/, "in … s")), error.mock.calls.map((c) => String(c[0]))];
      const DAYS = "days counted 80, still waiting 0", PLANS = `Pro ended by the clock 0, lines given back 0, still waiting 0, events forgotten 0; ${DOMAINS_SAID}`;
      // no publishing: the deletions and the counts all the same, then 503
      expect([(await asks()).status, finished, counted.n]).toEqual([503, 1, 1]);
      expect(said()).toEqual([[`nightly: ${PLANS}; deletions finished 0, still waiting 0, holds ended 2; ${DAYS}; ${EMAILS_SAID}; ${QUESTIONS_SAID}; in … s`], ["nightly: publishing is not set up on this server, so no link was checked and no page followed"]]);
      log.mockClear(); error.mockClear();
      // the links' part stops: the deletions and the counts all the same, then 500
      fake = { outside, toCheck: async () => { throw new Error("connection refused"); }, astray: async () => [] } as unknown as TakeDownQueries;
      expect([(await asks()).status, finished, counted.n]).toEqual([500, 2, 2]);
      expect(said()).toEqual([[`nightly: ${PLANS}; deletions finished 0, still waiting 0, holds ended 2; ${DAYS}; ${EMAILS_SAID}; ${QUESTIONS_SAID}; ${RENDERS_SAID}; in … s`], ["nightly: the run stopped: connection refused"]]);
      log.mockClear(); error.mockClear();
      // the deletions' part stops: the others' numbers said, then 500
      fake = { outside, toCheck: async () => [], astray: async () => [] } as unknown as TakeDownQueries;
      failing = true;
      expect([(await asks()).status, finished, counted.n]).toEqual([500, 3, 3]);
      expect(said()).toEqual([[`nightly: ${PLANS}; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; ${DAYS}; ${EMAILS_SAID}; ${QUESTIONS_SAID}; ${RENDERS_SAID}; in … s`], ["nightly: the deletions could not be finished: connection refused"]]);
      log.mockClear(); error.mockClear();
      failing = false;
      // a server that does not count: the links and the deletions, then 503
      counts = counting(counted, null);
      expect([(await asks()).status, finished, counted.n]).toEqual([503, 4, 3]);
      expect(said()).toEqual([[`nightly: ${PLANS}; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; deletions finished 0, still waiting 0, holds ended 2; ${EMAILS_SAID}; ${QUESTIONS_SAID}; ${RENDERS_SAID}; in … s`], ["nightly: counting is not set up on this server, so no day was counted"]]);
      log.mockClear(); error.mockClear();
      // the counts' part stops (the database, reading the days counted): the others said, then 500
      counts = { ...counting(counted), counted: async () => { throw new Error("connection refused"); } };
      expect((await asks()).status).toBe(500);
      expect(said()).toEqual([[`nightly: ${PLANS}; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; deletions finished 0, still waiting 0, holds ended 2; ${EMAILS_SAID}; ${QUESTIONS_SAID}; ${RENDERS_SAID}; in … s`], ["nightly: the counts could not be made: connection refused"]]);
      log.mockClear(); error.mockClear();
      // the question's part, and the reminders' (item 25), with no email service, or no address of the app's own for its link: nobody asked
      // or reminded, the log says which, and the run answers as the others do
      counts = counting(counted);
      const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
      for (const why of ["email is not set up on this server", "this server has no address of its own for the link (sign-in is not set up)"]) {
        asking = reminding = { why };
        expect((await asks()).status).toBe(200);
        expect(warned.mock.calls.slice(-2).map((c) => c[0])).toEqual([`nightly: ${why}, so no reminder was sent`, `nightly: ${why}, so nobody was asked the question`]);
        expect(said()[0]![0]).not.toMatch(/asked the question|reminders sent/);
        log.mockClear();
      }
      // the reminders' part that stops (the database, reading who is due): the others said, then 500
      asking = { q: NO_QUESTIONS };
      reminding = { q: { due: async () => { throw new Error("connection refused"); } } as unknown as RemindQueries };
      error.mockClear();
      expect((await asks()).status).toBe(500);
      expect(said()).toEqual([[`nightly: ${PLANS}; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; deletions finished 0, still waiting 0, holds ended 2; ${DAYS}; ${QUESTIONS_SAID}; ${RENDERS_SAID}; in … s`], ["nightly: no reminder could be sent: connection refused"]]);
      log.mockClear(); error.mockClear();
      // the live pages' part that stops (the database, reading them; issue 121): the others said, then 500
      reminding = { q: NO_EMAILS };
      again = { ...NONE_LIVE, live: async () => { throw new Error("connection refused"); } };
      expect((await asks()).status).toBe(500);
      expect(said()).toEqual([[`nightly: ${PLANS}; checked 0, taken down 0, could not be checked 0, followed 0, still waiting 0; deletions finished 0, still waiting 0, holds ended 2; ${DAYS}; ${EMAILS_SAID}; ${QUESTIONS_SAID}; in … s`], ["nightly: the live pages could not be rendered again: connection refused"]]);
      log.mockClear(); error.mockClear();
      // with ?render that part alone, by the same secret: its numbers, or 500 when it stops, or 503 with no publishing
      const ran = [finished, counted.n], alone = (authorization = `Bearer ${SECRET}`) => route.GET(new Request("http://app.example/nightly?render", { headers: { authorization } }));
      expect((await alone()).status).toBe(500);
      again = NONE_LIVE;
      const answer = await alone();
      expect([answer.status, await answer.json()]).toEqual([200, { renders: RENDERS }]);
      await expect(alone("Bearer wrong")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      fake = { outside: null } as unknown as TakeDownQueries;
      expect((await alone()).status).toBe(503);
      expect(said()).toEqual([[`nightly: the live pages alone: ${RENDERS_SAID}; in … s`], ["nightly: the live pages could not be rendered again: connection refused", "nightly: publishing is not set up on this server, so no link was checked and no page followed"]]);
      expect([finished, counted.n]).toEqual(ran);
    } finally {
      vi.unstubAllEnvs();
      for (const name of ["server-only", "next/navigation", "../publishing/queries.ts", "../account/queries.ts", "../stats/queries.ts", "../billing/queries.ts", "../domains/queries.ts", "../gate/queries.ts", "../onboard/queries.ts"]) vi.doUnmock(name);
    }
  });

  test("the links' part uses its share of the run and no more: with more live pages than it reaches, the same run still finishes a deletion that is waiting and counts a day that is due, and the pages it did not reach wait", async () => {
    const SECRET = "the-job's-secret-" + randomUUID();
    const ids = Array.from({ length: 10 }, (_, i) => `00000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`);
    // each page's links take 100 s on the run's clock: two pages fill the links' share, ten would fill the run
    const links = { outside, toCheck: async () => ids, astray: async () => [], pageById: async () => { vi.setSystemTime(Date.now() + 100_000); return null; } } as unknown as TakeDownQueries;
    const removed: string[] = [];
    const finishing: FinishingQueries = { beingDeleted: async () => [USER], removeSignIn: async (id) => { removed.push(id); }, forgetAccount: async () => true, endHolds: async () => 0, forgetTurns: async () => {} };
    // every day of the window counted but the last, which is due
    const counted: string[] = [];
    const counts: CountQueries = {
      pages: async () => [ids[0]!], set: async (input) => { counted.push(input.day); return 0; }, done: async () => {}, ask: async () => [], now: () => Date.UTC(2026, 11, 11, 3),
      counted: async (first, last) => { const days: string[] = []; for (let at = Date.parse(`${first}T00:00:00Z`); at < Date.parse(`${last}T00:00:00Z`); at += 86_400_000) days.push(new Date(at).toISOString().slice(0, 10)); return days; },
    };
    vi.doMock("server-only", () => ({}));
    vi.doMock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } }));
    vi.doMock("../publishing/queries.ts", () => ({ takeDownQueries: () => links, againQueries: () => NONE_LIVE }));
    vi.doMock("../account/queries.ts", () => ({ finishingQueries: () => finishing }));
    vi.doMock("../stats/queries.ts", () => ({ countQueries: () => counts }));
    vi.doMock("../billing/queries.ts", () => ({ plansQueries: () => NO_PLANS }));
    vi.doMock("../domains/queries.ts", () => ({ domainsNightlyQueries: () => NO_DOMAINS }));
    vi.doMock("../gate/queries.ts", () => ({ askQueries: () => ({ q: NO_QUESTIONS }) }));
    vi.doMock("../onboard/queries.ts", () => ({ remindQueries: () => ({ q: NO_EMAILS }) }));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 11, 3));
    try {
      vi.resetModules();
      const route = await import("../app/nightly/route.ts");
      vi.stubEnv("CRON_SECRET", SECRET);
      const answer = await route.GET(new Request("http://app.example/nightly", { headers: { authorization: `Bearer ${SECRET}` } }));
      expect([answer.status, await answer.json(), removed, counted]).toEqual([200,
        { checked: 0, takenDown: 0, unchecked: 0, followed: 0, waiting: 8, plans: { lapsed: 0, lines: 0, waiting: 0, forgotten: 0 }, domains: DOMAINS, deletions: { finished: 1, waiting: 0, holdsEnded: 0 }, counts: { days: 1, waiting: 0 }, emails: EMAILS, questions: QUESTIONS, renders: RENDERS }, [USER], ["2026-12-10"]]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      for (const name of ["server-only", "next/navigation", "../publishing/queries.ts", "../account/queries.ts", "../stats/queries.ts", "../billing/queries.ts", "../domains/queries.ts", "../gate/queries.ts", "../onboard/queries.ts"]) vi.doUnmock(name);
    }
  });
});

describe("the nightly job's own rules, with stand-ins (publishing/takedown.ts)", () => {
  const LIVE = "22222222-0000-4000-8000-000000000003";
  /** A job over live pages `ids`, each Pia's page, on a clock that each Web Risk request moves on by `step`, its links' part given the share of the run the route gives it. */
  function job(ids: string[], step = 0, over: Partial<TakeDownQueries> = {}) {
    let clock = 0;
    const inTime = () => clock < NIGHTLY.linksMs;
    const asked: string[] = [], sent: unknown[] = [];
    const q = {
      pageById: async (id) => pageRow({ id, handle: "pia", status: "published", publishedRevisionId: LIVE }),
      published: async () => ({ status: "published", revision: LIVE, at: 0, page: clone(PIA_PAGE), before: null }),
      toCheck: async () => ids,
      checked: async (id) => { asked.push(`checked ${id}`); },
      astray: async () => [],
      takeDown: async (input) => { asked.push(`down ${input.pageId}`); return { ok: true, changed: true, publication: { status: "unpublished", live: null, before: null, takenDown: null, domain: null } }; },
      emailOf: async () => "pia@example.com",
      mail: { send: async (e) => { sent.push(e); } },
      ...over,
    } as TakeDownQueries;
    const unsafe: Outside = { ...outside, point: async () => {}, forget: async () => {}, unsafe: async (urls) => { clock += step; asked.push("web-risk"); return outside.unsafe(urls); } };
    return { q, unsafe, asked, sent, inTime };
  }

  test("a run starts a page only while its share of the run lasts, the ones checked longest ago first as it is given them; the rest wait, unchecked and unnoted, for the next run", async () => {
    const ids = ["a", "b", "c", "d", "e"].map((x) => `00000000-0000-4000-8000-00000000000${x}`);
    const { q, unsafe, asked, inTime } = job(ids, 60_000);
    expect(await nightly(q, unsafe, inTime)).toEqual({ checked: 3, takenDown: 0, unchecked: 0, followed: 0, waiting: 2 });
    expect(asked).toEqual(ids.slice(0, 3).flatMap((id) => ["web-risk", `checked ${id}`]));
  });

  test("Web Risk failing, or a scene this server does not have: the page is left as it is, counted, and not noted as checked; the run goes on; nothing secret in the log", async () => {
    const log = quiet();
    stand.fail.webRisk = 503;
    const { q, unsafe, asked, inTime } = job(["00000000-0000-4000-8000-00000000000a"]);
    expect(await nightly(q, unsafe, inTime)).toEqual({ checked: 0, takenDown: 0, unchecked: 1, followed: 0, waiting: 0 });
    stand.fail.webRisk = undefined;
    const gone = job(["00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000b"], 0, {
      published: async (page) => ({ status: "published", revision: LIVE, at: 0, page: { ...clone(PIA_PAGE), scene: { id: page.id.endsWith("a") ? "gone" : "desk", version: "1" } }, before: null }),
    });
    expect(await nightly(gone.q, gone.unsafe, gone.inTime)).toEqual({ checked: 1, takenDown: 0, unchecked: 1, followed: 0, waiting: 0 });
    expect([asked, gone.asked]).toEqual([["web-risk"], ["web-risk", "checked 00000000-0000-4000-8000-00000000000b"]]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["nightly: a page's links could not be checked: Web Risk answered 503", "nightly: a page's links could not be checked: the page is on a scene this server does not have"]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(stand.env.SCENA_WEB_RISK_KEY);
  });

  test("a listed link: the page is taken down, naming the revision checked and the links, and its owner emailed once, only when that changed something; an email that fails is logged and the take-down stands; a take-down that fails waits, and the run goes on", async () => {
    stand.unsafe.set(PIA_PAGE.links.shop!.url, "SOCIAL_ENGINEERING");
    const ids = ["00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000b"];
    const takenDown: unknown[] = [];
    const listed = [{ slot: "shop", name: PIA_PAGE.links.shop!.title, url: PIA_PAGE.links.shop!.url }];
    const r = job(ids, 0, { takeDown: async (input) => { takenDown.push(input); return { ok: true, changed: input.pageId === ids[0], publication: { status: "unpublished", live: null, before: null, takenDown: null, domain: null } }; } });
    expect(await nightly(r.q, r.unsafe, r.inTime)).toEqual({ checked: 2, takenDown: 1, unchecked: 0, followed: 0, waiting: 0 });
    expect(takenDown).toEqual(ids.map((pageId) => ({ pageId, by: "check", revision: LIVE, links: listed })));
    expect(r.sent).toEqual([{ to: "pia@example.com", ...EMAIL.checked("pia", listed) }]);
    // a link not placed is asked about each night too, and takes the page down, named, as a drawing's does (docs/adr/0028-switching-scene.md)
    stand.unsafe.clear();
    stand.unsafe.set("https://zines.example/pia", "SOCIAL_ENGINEERING");
    const more = job([ids[0]!], 0, { published: async () => ({ status: "published", revision: LIVE, at: 0, page: piaWithMore(), before: null }), takeDown: r.q.takeDown });
    expect(await nightly(more.q, more.unsafe, more.inTime)).toMatchObject({ checked: 1, takenDown: 1 });
    expect(takenDown.at(-1)).toMatchObject({ links: [{ slot: "shop-2", name: "Zines", url: "https://zines.example/pia" }] });
    stand.unsafe.clear();
    stand.unsafe.set(PIA_PAGE.links.shop!.url, "SOCIAL_ENGINEERING");
    // the email fails: logged, the take-down counted, the next page taken down too
    const log = quiet();
    const failing = job(ids, 0, { mail: { send: async () => { throw new Error("Resend answered 500"); } } });
    expect(await nightly(failing.q, failing.unsafe, failing.inTime)).toEqual({ checked: 2, takenDown: 2, unchecked: 0, followed: 0, waiting: 0 });
    // the take-down fails for the first page (KV): it waits for the next run, unnoted; the second goes on
    const broken = job(ids, 0, { takeDown: async (input) => { if (input.pageId === ids[0]) throw new Error("KV answered 500"); return { ok: true, changed: true, publication: { status: "unpublished", live: null, before: null, takenDown: null, domain: null } }; } });
    expect(await nightly(broken.q, broken.unsafe, broken.inTime)).toEqual({ checked: 1, takenDown: 1, unchecked: 0, followed: 0, waiting: 1 });
    expect(broken.asked.filter((a) => a.startsWith("checked"))).toEqual([`checked ${ids[1]}`]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["takedown: the page's owner was not emailed: Resend answered 500", "takedown: the page's owner was not emailed: Resend answered 500", "nightly: a page could not be checked or taken down: KV answered 500"]);
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/takedown.test.ts: the take-downs' tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the take-downs with @scena/db's own operations, on Postgres (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);
  /** Every page that is live, unpublished, so that a run's numbers are a test's own pages'. */
  const alone = () => db.$client`update pages set published_revision_id = null, status = 'unpublished' where published_revision_id is not null`;

  const publishing = (userId: string): PublishingQueries => ({
    who: async () => ({ ok: true, account: { id: userId, emailVerified: true } }),
    pageOf: (u) => getPageByUser(db, u), published: async (p) => publishedOf(await publicationOf(db, p)),
    publish: (input, tell) => publishPage(db, input, tell), unpublish: (input, tell) => unpublishPage(db, input, tell),
    before: (input, tell) => publishVersionBefore(db, input, tell), follow: (input, tell) => followAddress(db, input, tell),
    followPlan: (input, tell) => followPlan(db, input, tell), plan: async (u) => planOf(await subscriptionOf(db, u), Date.now()),
    notePublished: async () => 0, firstPublished: () => {}, turn: (u) => takePublishTurn(db, u), outside, card: (scene, page) => drawCard(scene, page, FONTS_DIR),
  });
  const queries = (over: Partial<TakeDownQueries> = {}): TakeDownQueries => ({
    ...publishing(USER),
    pageById: (id) => getPageById(db, id), takeDown: (input, tell) => takePageDown(db, input, tell),
    toCheck: () => pagesToCheck(db), checked: (id) => noteLinksChecked(db, id), astray: () => pagesAstray(db),
    emailOf: async (u) => (await getUser(db, u))?.email ?? null, mail,
    ...over,
  });
  /** A links' part with time for every page. */
  const always = () => true;

  /** A person with a page at `handle` whose shop link opens `shop`, published. */
  async function published(handle: string, shop = `https://${handle}.example/sale`) {
    const made = await createUser(db, { id: randomUUID(), email: `${handle}@example.com` });
    if (!made.ok) throw new Error(made.problems.join("; "));
    const userId = made.user.id, draft = { ...clone(PIA_PAGE), handle };
    draft.links.shop!.url = shop;
    const page = await createPage(db, { userId, draft });
    if (!page.ok) throw new Error(page.problems.join("; "));
    const claim = await changeHandle(db, { pageId: page.page.id, userId, handle });
    if (!claim.ok) throw new Error(claim.problems.join("; "));
    const answer = await publishFor(publishing(userId), { revision: claim.page.draftRevision });
    if (!answer.ok) throw new Error(JSON.stringify(answer));
    return { userId, pageId: page.page.id, handle, shop, email: made.user.email, q: publishing(userId) };
  }
  const pageNow = async (p: { userId: string }) => (await getPageByUser(db, p.userId))!;
  const pointer = (handle: string) => JSON.parse(mem.pointers.get(handleKey(handle)) ?? "null");
  const takeDowns = async (pageId: string) => (await db.$client<{ n: number }[]>`select count(*)::int as n from audit_log where target = ${`page:${pageId}`} and action = 'page.take-down'`)[0]!.n;

  test("issue 28's test: a page published with a clean link; the link then listed; one run of the job: the page is down in the database and at the edge, its owner's email is at the stand-in with the words of sheet T, and the studio is told; run again, nothing more", async () => {
    await alone();
    const pia = await published(`nt-${Date.now().toString(36)}`);
    const live = (await pageNow(pia)).publishedRevisionId;
    expect(pointer(pia.handle)).toEqual({ pageId: pia.pageId, revisionId: live });
    stand.unsafe.set(pia.shop, "SOCIAL_ENGINEERING");
    const mails = stand.mail.length;
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 1, takenDown: 1, unchecked: 0, followed: 0, waiting: 0 });
    const page = await pageNow(pia), links = [{ slot: "shop", name: PIA_PAGE.links.shop!.title, url: pia.shop }];
    expect([page.status, page.publishedRevisionId, page.takenDown]).toEqual(["unpublished", null, { by: "check", at: expect.any(Date), links }]);
    expect(pointer(pia.handle)).toEqual({ pageId: pia.pageId, revisionId: null });
    expect(stand.mail.slice(mails)).toEqual([{ from: "Scena <scena@stand-in.example>", to: pia.email, replyTo: "replies@stand-in.example", ...EMAIL.checked(pia.handle, links) }]);
    // what every answer to the studio says now
    const told = await pia.q.published(page) as Extract<Published, { status: "unpublished" }>;
    expect(told).toEqual({ status: "unpublished", down: { by: "check", at: page.takenDown!.at.getTime(), links } });
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 0, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 });
    expect(stand.mail.length).toBe(mails + 1);
    // the owner changes the link and publishes: live again, and nothing says it was taken down
    const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(page.draft), links: { ...page.draft.links, shop: { ...page.draft.links.shop!, url: `${pia.shop.replace("/sale", "")}/fixed` } } } });
    if (!saved.ok) throw new Error("not saved");
    const again = await publishFor(pia.q, { revision: saved.page.draftRevision });
    expect(again).toMatchObject({ ok: true, changed: true, published: { status: "published", before: null } });
    expect([(await pageNow(pia)).takenDown, pointer(pia.handle).revisionId]).toEqual([null, (await pageNow(pia)).publishedRevisionId]);
    // and the revision taken down cannot be pointed back at: no step back to it, nothing asked of anyone
    const mended = (await pageNow(pia)).publishedRevisionId!, seen = stand.seen.length;
    expect(await versionBeforeFor(pia.q, { from: mended })).toEqual({ ok: false, reason: "no-earlier", published: again.ok ? again.published : null });
    expect([(await pageNow(pia)).publishedRevisionId, pointer(pia.handle).revisionId, stand.seen.length]).toEqual([mended, mended, seen]);
  });

  test(`a page's links are asked about once in ${LINKS_CHECKED_EVERY_HOURS} hours, however often the job runs: a run straight after another asks Web Risk nothing; past the period the page is due again`, async () => {
    await alone();
    const pages = [await published(`nd1-${Date.now().toString(36)}`), await published(`nd2-${Date.now().toString(36)}`), await published(`nd3-${Date.now().toString(36)}`)];
    const lookups = () => stand.seen.filter((s) => s.service === "web-risk").length;
    let asked = lookups();
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 3, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 });
    expect(lookups() - asked).toBeGreaterThan(0);
    asked = lookups();
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 0, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 });
    expect(lookups()).toBe(asked);
    await db.$client`update pages set links_checked_at = now() - make_interval(hours => ${LINKS_CHECKED_EVERY_HOURS + 1}::int) where id = ${pages[1]!.pageId}`;
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 1, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 });
    expect(lookups()).toBeGreaterThan(asked);
  });

  test("the addresses get what the links leave: with the links filling a run, a page astray waits; on the next run the links are not due and its address is followed", async () => {
    await alone();
    await published(`nl1-${Date.now().toString(36)}`);
    await published(`nl2-${Date.now().toString(36)}`);
    const moved = await published(`nlm-${Date.now().toString(36)}`);
    const to = await changeHandle(db, { pageId: moved.pageId, userId: moved.userId, handle: `${moved.handle}-new` });
    if (!to.ok) throw new Error("not moved");
    // a clock on which each page's lookups take 60 s: three pages' links take the links' share of the run
    const night = () => {
      let clock = 0;
      const slow: Outside = { ...outside, unsafe: async (urls) => { clock += 60_000; return outside.unsafe(urls); } };
      return nightly(queries({ outside: slow }), slow, () => clock < NIGHTLY.linksMs);
    };
    expect(await night()).toEqual({ checked: 3, takenDown: 0, unchecked: 0, followed: 0, waiting: 1 });
    expect(await night()).toEqual({ checked: 0, takenDown: 0, unchecked: 0, followed: 1, waiting: 0 });
    expect(await pagesAstray(db)).toEqual([]);
  });

  test("Web Risk failing: nothing is taken down unchecked, the page stays live, first in the next run's turn", async () => {
    await alone();
    const log = quiet();
    const pia = await published(`nf-${Date.now().toString(36)}`);
    stand.unsafe.set(pia.shop, "MALWARE");
    stand.fail.webRisk = 500;
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 0, takenDown: 0, unchecked: 1, followed: 0, waiting: 0 });
    expect([(await pageNow(pia)).status, (await pagesToCheck(db))[0]]).toEqual(["published", pia.pageId]);
    expect(String(log.mock.calls[0]?.[0])).toBe("nightly: a page's links could not be checked: Web Risk answered 500");
  });

  test("only the revision checked: its owner publishes while Web Risk is asked about the links, or between the answer and the take-down, and the take-down changes nothing, emails no one", async () => {
    await alone();
    /** Pia changes her shop's address and publishes it: the new revision's id. */
    const republish = async (pia: Awaited<ReturnType<typeof published>>) => {
      const now = await pageNow(pia);
      const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(now.draft), links: { ...now.draft.links, shop: { ...now.draft.links.shop!, url: `https://elsewhere-${now.draftRevision}.example/` } } } });
      if (!saved.ok) throw new Error("not saved");
      const r = await publishFor(pia.q, { revision: saved.page.draftRevision });
      return r.ok && r.published.status === "published" ? r.published.revision : "";
    };
    for (const when of ["while Web Risk is asked", "before the take-down"] as const) {
      const pia = await published(`nr${when.length}-${Date.now().toString(36)}`);
      stand.unsafe.set(pia.shop, "SOCIAL_ENGINEERING");
      const mails = stand.mail.length;
      let republished = "";
      // the job's lookup answers once Pia's publish has gone through, with the old links' answer
      const asking: Outside = { ...outside, unsafe: async (urls) => { const listed = await outside.unsafe(urls); if (when === "while Web Risk is asked") republished = await republish(pia); return listed; } };
      const q = queries({ outside: asking, takeDown: async (input, tell) => { if (when === "before the take-down") republished = await republish(pia); return takePageDown(db, input, tell); } });
      expect(await nightly(q, asking, always), when).toEqual({ checked: 1, takenDown: 0, unchecked: 0, followed: 0, waiting: 0 });
      expect([(await pageNow(pia)).publishedRevisionId, stand.mail.length, await takeDowns(pia.pageId)], when).toEqual([republished, mails, 0]);
      await alone();
    }
  });

  test("two runs at once: one take-down, one email", async () => {
    await alone();
    const pia = await published(`n2-${Date.now().toString(36)}`);
    stand.unsafe.set(pia.shop, "SOCIAL_ENGINEERING");
    const mails = stand.mail.length;
    const [a, b] = await Promise.all([nightly(queries(), outside, always), nightly(queries(), outside, always)]);
    expect([a.takenDown + b.takenDown, stand.mail.length - mails, await takeDowns(pia.pageId)]).toEqual([1, 1, 1]);
  });

  test("an email that cannot be sent: logged, and the page stays down; the next page is still checked and taken down", async () => {
    await alone();
    const log = quiet();
    const [pia, kim] = [await published(`ne-${Date.now().toString(36)}`), await published(`ne2-${Date.now().toString(36)}`)];
    stand.unsafe.set(pia.shop, "SOCIAL_ENGINEERING");
    stand.unsafe.set(kim.shop, "SOCIAL_ENGINEERING");
    stand.fail.email = 500;
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 2, takenDown: 2, unchecked: 0, followed: 0, waiting: 0 });
    expect([(await pageNow(pia)).takenDown?.by, (await pageNow(kim)).takenDown?.by]).toEqual(["check", "check"]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["takedown: the page's owner was not emailed: Resend answered 500", "takedown: the page's owner was not emailed: Resend answered 500"]);
    for (const secret of [stand.env.SCENA_RESEND_API_KEY!, pia.email, kim.email]) expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  test("the addresses: a live page whose render at its new address failed is rendered there by the job, with a publish turn; with no turn left it waits", async () => {
    await alone();
    const log = quiet();
    const pia = await published(`na-${Date.now().toString(36)}`);
    // the claim's render fails (the image could not be drawn): the page is live at the address it left
    const moved = await changeHandle(db, { pageId: pia.pageId, userId: pia.userId, handle: `${pia.handle}-m` });
    if (!moved.ok) throw new Error("not moved");
    expect((await pagesAstray(db)).map((p) => p.id)).toEqual([pia.pageId]);
    // no turn left: it waits
    for (let i = 0; i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, pia.userId);
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 1, takenDown: 0, unchecked: 0, followed: 0, waiting: 1 });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the page was not rendered again at its address (limited)"]);
    await db.$client`delete from turns where kind = 'publish' and user_id = ${pia.userId}`;
    // its links were asked about on the run before: only its address is left to do
    expect(await nightly(queries(), outside, always)).toEqual({ checked: 0, takenDown: 0, unchecked: 0, followed: 1, waiting: 0 });
    const now = await pageNow(pia);
    expect([(await publicationOf(db, now)).live!.document.handle, pointer(`${pia.handle}-m`).revisionId, await pagesAstray(db)]).toEqual([`${pia.handle}-m`, now.publishedRevisionId, []]);
  });

  test("the admin's take-down: the edge told, email 2 once, only when it changed something; a publish of the held page is refused first, before the rules, the turn and Web Risk, and in the transaction; allowed again, the owner publishes", async () => {
    await alone();
    const admin = await createUser(db, { id: randomUUID(), email: "admin@example.com" });
    if (!admin.ok) throw new Error("no admin");
    const pia = await published(`nh-${Date.now().toString(36)}`);
    const mails = stand.mail.length;
    const down = await takeDownFor(queries(), { adminId: admin.user.id, pageId: pia.pageId, reason: "phishing" });
    expect(down).toMatchObject({ ok: true, changed: true, publication: { takenDown: { by: "admin", reason: "phishing" } } });
    expect(pointer(pia.handle)).toEqual({ pageId: pia.pageId, revisionId: null });
    expect(stand.mail.slice(mails)).toEqual([{ from: "Scena <scena@stand-in.example>", to: pia.email, replyTo: "replies@stand-in.example", ...EMAIL.held(pia.handle, "phishing") }]);
    expect((await takeDownFor(queries(), { adminId: admin.user.id, pageId: pia.pageId, reason: "spam" })).ok).toBe(true);
    expect(stand.mail.length).toBe(mails + 1);
    // the page's owner publishes: refused before anything is asked outside or counted
    const [seen, turns] = [stand.seen.length, (await db.$client<{ n: number }[]>`select count(*)::int as n from turns where kind = 'publish' and user_id = ${pia.userId}`)[0]!.n];
    const page = await pageNow(pia);
    expect(await publishFor(pia.q, { revision: page.draftRevision })).toEqual({ ok: false, reason: "held", published: { status: "unpublished", down: { by: "admin", at: page.takenDown!.at.getTime(), reason: "phishing" } } });
    expect([stand.seen.length, (await db.$client<{ n: number }[]>`select count(*)::int as n from turns where kind = 'publish' and user_id = ${pia.userId}`)[0]!.n]).toEqual([seen, turns]);
    // the pipeline's own check taken away (a tab whose page row was read before the take-down): the transaction refuses it
    const before = { ...page, takenDown: null };
    expect(await publishFor({ ...pia.q, pageOf: async () => before }, { revision: page.draftRevision })).toMatchObject({ ok: false, reason: "held" });
    expect((await pageNow(pia)).publishedRevisionId).toBeNull();
    expect(await allowPublishing(db, { pageId: pia.pageId, adminId: admin.user.id })).toMatchObject({ ok: true, changed: true });
    // allowed again, and published: the revision the admin took down is no version to go back to
    const republished = await publishFor(pia.q, { revision: page.draftRevision });
    expect(republished).toMatchObject({ ok: true, changed: true, published: { status: "published", before: null } });
    expect(await versionBeforeFor(pia.q, { from: (await pageNow(pia)).publishedRevisionId })).toMatchObject({ ok: false, reason: "no-earlier" });
  });

  test("a report and /admin's buttons (publishing/reports.ts): a report of a live page kept, and email 3 at the stand-in, to the founder's address; anyone but the admin changes nothing; Take down takes the page down at the edge, emails its owner once and closes its reports, the address gone; pressed again, nothing more; allowed again; reported again and dismissed, the page left as it is", async () => {
    await alone();
    const made = await createUser(db, { id: randomUUID(), email: "the-admin@example.com" });
    if (!made.ok) throw new Error("no admin");
    const adminId = made.user.id, site = "https://app.example/admin";
    const pia = await published(`rp-${Date.now().toString(36)}`);
    const reportQ: ReportQueries = { file: (input) => fileReport(db, input), mail, founder: stand.env.SCENA_EMAIL_REPLY_TO!, admin: site };
    const adminQ = (who: string | null): AdminQueries => ({ ...queries(), admin: async () => who, dismiss: (input) => dismissReports(db, input), allow: (input) => allowPublishing(db, input) });
    const sent = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
    const reportsOf = async () => [...await db.$client<{ id: number; closed: string | null; email: string | null; reason: string }[]>`select id::int, closed_as as closed, email, reason from reports where page_id = ${pia.pageId} order by id`];
    const said = { reason: "phishing" as const, text: "The Shop link asks for a bank login.", email: "ana@example.com" };
    const from = { from: "Scena <scena@stand-in.example>", replyTo: "replies@stand-in.example" };

    let mails = stand.mail.length;
    expect(await reportFor(reportQ, sent({ handle: pia.handle, ...said }))).toMatchObject({ sent: true, problem: null });
    // the words go in email 3, the reporter's address does not: it is kept in the database alone, until the report is settled
    expect(stand.mail.slice(mails)).toEqual([{ ...from, to: "replies@stand-in.example", ...EMAIL.reported(pia.handle, { reason: said.reason, text: said.text }, 1, site) }]);
    expect(JSON.stringify(stand.mail.slice(mails))).not.toContain(said.email);
    expect(await reportsOf()).toEqual([{ id: expect.any(Number), closed: null, email: "ana@example.com", reason: "phishing" }]);

    // anyone but the admin: nothing
    expect(await adminFor(adminQ(null), sent({ intent: "take-down", page: pia.pageId, reason: "phishing" }))).toBe("not-admin");
    expect([(await pageNow(pia)).status, (await reportsOf())[0]!.closed]).toEqual(["published", null]);

    // Take down: down at the edge, email 2 once, the report closed and its address gone
    mails = stand.mail.length;
    expect(await adminFor(adminQ(adminId), sent({ intent: "take-down", page: pia.pageId, reason: "phishing" }))).toMatchObject({ problem: null, reason: "phishing" });
    expect(pointer(pia.handle)).toEqual({ pageId: pia.pageId, revisionId: null });
    expect(stand.mail.slice(mails)).toEqual([{ ...from, to: pia.email, ...EMAIL.held(pia.handle, "phishing") }]);
    expect((await reportsOf()).map((r) => [r.closed, r.email])).toEqual([["taken-down", null]]);
    // pressed again, from another tab: nothing more, nobody emailed again
    expect(await adminFor(adminQ(adminId), sent({ intent: "take-down", page: pia.pageId, reason: "spam" }))).toMatchObject({ problem: null, reason: "spam" });
    expect([stand.mail.length, (await pageNow(pia)).takenDown]).toEqual([mails + 1, expect.objectContaining({ by: "admin", reason: "phishing" })]);
    // a held page is no page to report
    expect(await reportFor(reportQ, sent({ handle: pia.handle, ...said }))).toBe("gone");

    // allowed again, published again by its owner, reported again: the first open report, and dismissed
    expect(await adminFor(adminQ(adminId), sent({ intent: "allow", page: pia.pageId }))).toMatchObject({ problem: null });
    expect((await pageNow(pia)).takenDown).toBeNull();
    expect(await publishFor(pia.q, { revision: (await pageNow(pia)).draftRevision })).toMatchObject({ ok: true, changed: true });
    mails = stand.mail.length;
    const other = { reason: "other" as const, text: "", email: "" };
    expect(await reportFor(reportQ, sent({ handle: pia.handle, ...other }))).toMatchObject({ sent: true });
    expect(stand.mail.slice(mails).map((m) => m.text.split("\n")[0])).toEqual([`scena.example/${pia.handle} was reported.`]);
    const latest = (await reportsOf()).at(-1)!.id;
    expect(await adminFor(adminQ(adminId), sent({ intent: "dismiss", page: pia.pageId, through: String(latest) }))).toMatchObject({ problem: null });
    expect((await reportsOf()).map((r) => r.closed)).toEqual(["taken-down", "dismissed"]);
    expect([(await pageNow(pia)).status, pointer(pia.handle).revisionId]).toEqual(["published", (await pageNow(pia)).publishedRevisionId]);

    // past the day's emails (twenty reports kept in the hours before, written around the package):
    // the report is kept and listed for the admin, the visitor thanked, and nobody emailed
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await db.$client`insert into reports (page_id, reason, text) select ${pia.pageId}, 'other', '' from generate_series(1, ${REPORT_LIMIT.emails})`;
    await db.$client`update reports set closed_at = now(), closed_as = 'dismissed' where page_id = ${pia.pageId} and closed_at is null`;
    mails = stand.mail.length;
    expect(await reportFor(reportQ, sent({ handle: pia.handle, ...said }))).toMatchObject({ sent: true, problem: null });
    expect([stand.mail.length, (await reportsOf()).at(-1)]).toEqual([mails, { id: expect.any(Number), closed: null, email: "ana@example.com", reason: "phishing" }]);
    expect((await openReports(db)).find((r) => r.pageId === pia.pageId)).toMatchObject({ open: 1, latest: { reason: "phishing", email: "ana@example.com" } });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["report: kept, and not emailed: the day's emails of reports were sent already"]);
  });
});
