// What is published of a signed-in person's page (docs/adr/0011-page-revisions.md): what the
// server actions of publishing decide (publishing/decide.ts), with stand-ins for the session and
// the database; what every other answer says of it (drafts/save.ts, address/choose.ts); and the
// sentences the studio says (publishing/messages.ts). The operations themselves are tested against
// Postgres in packages/db/test/db.test.ts; the browser's part in test/drafts.test.ts and
// tools/publish-checks.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { publishPage, publishVersionBefore, type Database, type Page, type Publication, type Published as Done } from "@scena/db";
import { PIA_PAGE } from "@scena/scenes";
import { addressClaim, type AddressQueries } from "../address/choose.ts";
import { dayAndTime, moment } from "../drafts/messages.ts";
import { accountRevision, saveToAccount, type DraftQueries } from "../drafts/save.ts";
import { publishedOf, type PublishingAnswer } from "../publishing/answer.ts";
import { publishFor, unpublishFor, versionBeforeFor, type PublishingQueries } from "../publishing/decide.ts";
import { CONFIRM, HINT, MENU, STRIP, revertSaid, said, type Reverted } from "../publishing/messages.ts";
import { OTHER, PAGE, USER, clone, pageRow, untouchable } from "./stand-ins.ts";

const LIVE = "22222222-0000-4000-8000-000000000003", BEFORE = "22222222-0000-4000-8000-000000000002";
/** The person's page, at an address and published, with LIVE live. */
const livePage = (over: Partial<Page> = {}): Page => pageRow({ handle: "pia", status: "published", publishedRevisionId: LIVE, ...over });
const AT = new Date(Date.UTC(2026, 10, 24, 13, 2)), BEFORE_AT = new Date(Date.UTC(2026, 10, 20, 8, 15));
const publication = (over: Partial<Publication> = {}): Publication => ({
  status: "published",
  live: { id: LIVE, number: 3, work: 3, sceneId: "desk", sceneVersion: PIA_PAGE.scene.version, document: clone(PIA_PAGE), publishedAt: AT, publishedBy: USER, htmlSha256: "0".repeat(64), card: LIVE },
  before: { id: BEFORE, number: 2, publishedAt: BEFORE_AT },
  takenDown: null,
  domain: null,
  ...over,
});
/** The same, as the browser is told it. */
const LIVE_SEEN = { status: "published", revision: LIVE, at: AT.getTime(), page: clone(PIA_PAGE), before: { revision: BEFORE, at: BEFORE_AT.getTime() } } as const;
const done = (changed: boolean, p = publication()): Done => ({ ok: true, changed, publication: p });

/** Queries that answer as told and remember what they were asked. */
function queries(over: Partial<PublishingQueries> = {}) {
  const asked: string[] = [];
  const q: PublishingQueries = {
    who: async () => ({ ok: true, account: { id: USER, emailVerified: true } }),
    pageOf: async (userId) => { asked.push(`pageOf ${userId}`); return livePage(); },
    // as publishedPage says it: the page's live revision, read with its owner
    published: async (page) => { asked.push(`published ${page.id} ${page.userId}`); return publishedOf(publication()); },
    publish: async (input) => { asked.push(`publish ${input.pageId} ${input.userId} ${input.revision}`); return done(true); },
    unpublish: async (input) => { asked.push(`unpublish ${input.pageId} ${input.userId}`); return done(true, { status: "unpublished", live: null, before: null, takenDown: null, domain: null }); },
    before: async (input) => { asked.push(`before ${input.pageId} ${input.userId} ${input.from}`); return done(true); },
    follow: async (input) => { asked.push(`follow ${input.pageId} ${input.userId}`); return done(false); },
    followPlan: async () => { throw new Error("the badge was given back, which nothing here does"); },
    plan: async (userId) => { asked.push(`plan ${userId}`); return "free"; },
    notePublished: async (userId) => { asked.push(`notePublished ${userId}`); return 1; },
    firstPublished: () => {},
    turn: async (userId) => { asked.push(`turn ${userId}`); return true; },
    outside: { put: async () => "written", get: async () => null, remove: async () => {}, list: async () => [], point: async () => {}, forget: async () => {}, unsafe: async () => new Map() },
    card: async () => new Uint8Array(),
    ...over,
  };
  return { q, asked };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("what the server decides (publishing/decide.ts)", () => {
  test("a request without a session reads nothing it sent, and asks the database nothing", async () => {
    const sent = untouchable<object>("what was sent");
    for (const reason of ["signed-out", "unavailable"] as const) {
      const q = { ...untouchable<PublishingQueries>("the database"), who: async () => ({ ok: false, reason }) } as PublishingQueries;
      expect(await publishFor(q, sent)).toEqual({ ok: false, reason });
      expect(await unpublishFor(q)).toEqual({ ok: false, reason });
      expect(await versionBeforeFor(q, sent)).toEqual({ ok: false, reason });
    }
  });

  test("the account and its page come from the session: an account or a page named in what was sent is not read", async () => {
    const { q, asked } = queries();
    expect(await publishFor(q, { revision: 3, pageId: OTHER, userId: OTHER })).toEqual({ ok: true, changed: true, published: LIVE_SEEN });
    expect(await unpublishFor(q)).toEqual({ ok: true, changed: true, published: { status: "unpublished" } });
    expect(await versionBeforeFor(q, { from: LIVE, pageId: OTHER, userId: OTHER })).toEqual({ ok: true, changed: true, published: LIVE_SEEN });
    // (the draft is what is live, so the publish only takes its turn and tells the edge again: test/pipeline.test.ts)
    // the plan, the session's account's, for what is published (item 21: the badge on Free)
    expect(asked).toEqual([`pageOf ${USER}`, `published ${PAGE} ${USER}`, `plan ${USER}`, `turn ${USER}`, `publish ${PAGE} ${USER} 3`, `notePublished ${USER}`, `pageOf ${USER}`, `unpublish ${PAGE} ${USER}`, `pageOf ${USER}`, `plan ${USER}`, `before ${PAGE} ${USER} ${LIVE}`]);
  });

  test("a publish needs an email address the person has shown is theirs; taking it down or pointing it back does not", async () => {
    const { q, asked } = queries({ who: async () => ({ ok: true, account: { id: USER, emailVerified: false } }) });
    expect(await publishFor(q, { revision: 3 })).toEqual({ ok: false, reason: "unverified" });
    expect(asked).toEqual([]);
    expect((await unpublishFor(q)).ok).toBe(true);
    expect((await versionBeforeFor(q, { from: LIVE })).ok).toBe(true);
  });

  test("the published activation step is recorded once a publish has gone through, and not for one that changed nothing or was refused; a step that cannot be recorded leaves the publish standing", async () => {
    const steps = (over: Partial<PublishingQueries>) => { const r = queries(over); return { ...r, steps: () => r.asked.filter((a) => a.startsWith("notePublished")) }; };
    const unchanged = steps({ publish: async () => done(false) });
    await publishFor(unchanged.q, { revision: 3 });
    const moved = steps({ publish: async () => ({ ok: false, reason: "moved", problems: ["revision: the draft is at 4 now"] }) });
    expect(await publishFor(moved.q, { revision: 3 })).toEqual({ ok: false, reason: "moved", published: LIVE_SEEN });
    expect([unchanged.steps(), moved.steps()]).toEqual([[], []]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = steps({ notePublished: async () => { throw new Error("connection refused"); } });
    expect(await publishFor(failing.q, { revision: 3 })).toEqual({ ok: true, changed: true, published: LIVE_SEEN });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the published step was not recorded: connection refused"]);
  });

  test("\"Your page is live\" (item 25) is asked for by the publish that wrote the page's first revision alone, with its address and its domain while one is live, and the publish answers without waiting for it", async () => {
    const firstOf = (p: Publication) => ({ ...p, live: { ...p.live!, number: 1 }, before: null });
    const telling = (answer: Done) => { const told: unknown[] = []; return { told, q: queries({ publish: async () => answer, firstPublished: (userId, live) => { told.push({ userId, live }); } }).q }; };
    const first = telling(done(true, firstOf(publication())));
    expect(await publishFor(first.q, { revision: 3 })).toMatchObject({ ok: true, changed: true });
    expect(first.told).toEqual([{ userId: USER, live: { address: "pia", domain: null } }]);
    const withDomain = telling(done(true, firstOf(publication({ domain: "links.piamorandi.it" }))));
    await publishFor(withDomain.q, { revision: 3 });
    expect(withDomain.told).toEqual([{ userId: USER, live: { address: "pia", domain: "links.piamorandi.it" } }]);
    // a later revision, the first's publish asked again with nothing to change, and a refusal: nothing
    for (const answer of [done(true), done(false, firstOf(publication())), { ok: false, reason: "moved", problems: ["revision: the draft is at 4 now"] } as Done]) {
      const later = telling(answer);
      await publishFor(later.q, { revision: 3 });
      expect(later.told).toEqual([]);
    }
    // asked for and never settled (an email service that does not answer, which a publish that waited would wait for): the publish has answered all the same
    const never = (() => new Promise<void>(() => {})) as unknown as PublishingQueries["firstPublished"];
    const hanging = queries({ publish: async () => done(true, firstOf(publication())), firstPublished: never }).q;
    expect(await publishFor(hanging, { revision: 3 })).toMatchObject({ ok: true, changed: true });
  });

  test("a refusal that says the page is not as the person saw it comes with what is published now; no address and no page are said; anything else is could not just now, in the log", async () => {
    const refusing = (reason: "moved" | "no-earlier" | "no-address" | "not-found" | "invalid") => queries({ before: async () => ({ ok: false, reason, problems: [`said by the stand-in: ${reason}`] }), publish: async () => ({ ok: false, reason, problems: [`said by the stand-in: ${reason}`] }) }).q;
    expect(await versionBeforeFor(refusing("moved"), { from: LIVE })).toEqual({ ok: false, reason: "moved", published: LIVE_SEEN });
    expect(await versionBeforeFor(refusing("no-earlier"), { from: LIVE })).toEqual({ ok: false, reason: "no-earlier", published: LIVE_SEEN });
    expect(await publishFor(refusing("no-address"), { revision: 3 })).toEqual({ ok: false, reason: "no-address" });
    expect(await unpublishFor(queries({ pageOf: async () => null }).q)).toEqual({ ok: false, reason: "no-page" });
    // what is published comes from the page's row read again after the refusal, which another
    // device may have changed since the row the operation was given was read
    let reads = 0;
    const later = queries({ pageOf: async () => livePage(reads++ ? { publishedRevisionId: BEFORE } : {}), published: async (page) => ({ ...LIVE_SEEN, revision: page.publishedRevisionId! }),
      before: async () => ({ ok: false, reason: "moved", problems: ["said by the stand-in: moved"] }) }).q;
    expect(await versionBeforeFor(later, { from: LIVE })).toEqual({ ok: false, reason: "moved", published: { ...LIVE_SEEN, revision: BEFORE } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await versionBeforeFor(refusing("not-found"), { from: LIVE })).toEqual({ ok: false, reason: "unavailable" });
    expect(await publishFor(queries({ publish: async () => { throw new Error("connection refused"); } }).q, { revision: 3 })).toEqual({ ok: false, reason: "unavailable" });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the page was not pointed back (not-found): said by the stand-in: not-found", "publishing: the page could not be published: connection refused"]);
  });

  test("what the browser sends is read as what the person saw, and nothing else: a revision that is not a number, or a revision id that is not text, is refused by the database before it is asked", async () => {
    // @scena/db's own operations, on a database that fails whatever touches it: they refuse first
    const db = untouchable<Database>("the database");
    const { q } = queries({ publish: (input) => publishPage(db, input), before: (input) => publishVersionBefore(db, input) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const sent of [{ revision: "3" }, { revision: 1.5 }, {}, null, "3"]) expect(await publishFor(q, sent), JSON.stringify(sent)).toEqual({ ok: false, reason: "unavailable" });
    for (const sent of [{ from: 3 }, { from: "not-an-id" }, {}, null]) expect(await versionBeforeFor(q, sent), JSON.stringify(sent)).toEqual({ ok: false, reason: "unavailable" });
    expect(log.mock.calls.every((c) => /\(invalid\)/.test(String(c[0])))).toBe(true);
  });

  test("what is published, as the browser is told it", () => {
    expect(publishedOf(publication())).toEqual(LIVE_SEEN);
    expect(publishedOf(publication({ before: null }))).toEqual({ ...LIVE_SEEN, before: null });
    expect(publishedOf({ status: "unpublished", live: null, before: null, takenDown: null, domain: null })).toEqual({ status: "unpublished" });
    expect(publishedOf({ status: "draft", live: null, before: null, takenDown: null, domain: null })).toEqual({ status: "draft" });
    // its own domain while Cloudflare was last heard to say it is live (item 22): the dialog after Publish hands it over
    expect(publishedOf(publication({ domain: "links.piamorandi.it" }))).toEqual({ ...LIVE_SEEN, domain: "links.piamorandi.it" });
    expect(publishedOf(null)).toEqual({ status: "draft" });
  });
});

describe("what every other answer says of it", () => {
  test("a save, the question of a tab looked at again and a claim say what is published, read before the write: a read that fails writes nothing; a claim says it after its follow too", async () => {
    const asked: string[] = [];
    // as publishedPage says it, from the row it is given (packages/db, publicationOf)
    const published = async (page: Page) => { asked.push(`published ${page.publishedRevisionId}`); return page.publishedRevisionId ? publishedOf(publication()) : publishedOf(null); };
    const draftQueries = (over: Partial<DraftQueries> = {}): DraftQueries => ({
      who: async () => ({ ok: true, account: { id: USER } }),
      pageOf: async () => livePage(),
      published,
      create: async () => { throw new Error("not this test's"); },
      save: async () => { asked.push("save"); return { ok: true, page: livePage({ draftRevision: 4 }), replaced: false }; },
      ...over,
    });
    expect(await saveToAccount(draftQueries(), { page: clone(PIA_PAGE), base: 3 })).toMatchObject({ ok: true, revision: 4, published: LIVE_SEEN });
    expect(await accountRevision(draftQueries())).toMatchObject({ ok: true, revision: 3, published: LIVE_SEEN });
    expect(asked).toEqual([`published ${LIVE}`, "save", `published ${LIVE}`]);
    // a page made by this save names no live revision: it has published nothing
    asked.length = 0;
    const made = draftQueries({ pageOf: async () => null, create: async () => ({ ok: true, page: pageRow({ draftRevision: 1 }) }) });
    expect(await saveToAccount(made, { page: clone(PIA_PAGE), base: null })).toMatchObject({ ok: true, published: { status: "draft" } });
    expect(asked).toEqual(["published null"]);
    // the read fails: nothing is saved, and the browser tries again later
    asked.length = 0;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await saveToAccount(draftQueries({ published: async () => { throw new Error("connection refused"); } }), { page: clone(PIA_PAGE), base: 3 })).toEqual({ ok: false, reason: "unavailable" });
    expect(asked).toEqual([]);
    const claimQueries: AddressQueries = {
      who: async () => ({ ok: true, account: { id: USER } }), pageOf: async () => livePage(),
      published, turn: async () => true,
      availability: async () => ({ ok: true, state: "free" }),
      change: async () => { asked.push("change"); return { ok: true, page: livePage({ handle: "pia-m", draftRevision: 4 }) }; },
      edge: null,
      follow: async () => { asked.push("follow"); return published(livePage({ handle: "pia-m", draftRevision: 4 })); },
    };
    expect(await addressClaim(claimQueries, { address: "pia-m" })).toMatchObject({ ok: true, address: "pia-m", published: LIVE_SEEN });
    expect(asked).toEqual([`published ${LIVE}`, "change", "follow", `published ${LIVE}`]);
    // the read before the change fails: nothing is changed
    asked.length = 0;
    expect(await addressClaim({ ...claimQueries, published: async () => { throw new Error("connection refused"); } }, { address: "pia-m" })).toEqual({ ok: false, reason: "unavailable" });
    expect(asked).toEqual([]);
    log.mockRestore();
  });
});

describe("what the studio says (publishing/messages.ts)", () => {
  // moments in the time zone the tests run in, as the browser's is the person's
  const at = new Date(2026, 10, 24, 14, 2).getTime(), before = new Date(2026, 10, 20, 9, 15).getTime(), now = new Date(2026, 10, 30, 10, 0).getTime();

  test("a moment is written by one function, in the person's own time zone and in British English: the day and the time, and the year when it is not this one", () => {
    expect(dayAndTime(at, now)).toBe("24 November, 14:02");
    expect(dayAndTime(new Date(2025, 11, 31, 23, 59).getTime(), now)).toBe("31 December 2025, 23:59");
    expect(dayAndTime(new Date(2026, 0, 1, 0, 5).getTime(), now)).toBe("1 January, 00:05");
    // the question of which version to keep says "today" on the day itself, and the same otherwise
    expect(moment(new Date(2026, 10, 30, 8, 41).getTime(), now)).toBe("today, 08:41");
    expect(moment(at, now)).toBe(dayAndTime(at, now));
  });

  test("the strip, the row's hint, the menu and the confirmations say what the approved design says", () => {
    expect(`${STRIP.lead} ${STRIP.text("pia", at, now)}`).toBe("You have unpublished changes. scena.example/pia shows the page as published on 24 November, 14:02.");
    expect([STRIP.short, STRIP.action, STRIP.actionShort]).toEqual(["Unpublished changes", "Revert to last published", "Revert"]);
    expect([HINT.draft, HINT.published(at, now), HINT.changed(at, now)]).toEqual(["Not published yet.", "Published on 24 November, 14:02.", "Published on 24 November, 14:02. Your changes since then are not published."]);
    expect(HINT.unpublished).toBe("Not published.");
    expect([MENU.before, MENU.unpublish]).toEqual(["Publish the version before…", "Unpublish…"]);
    expect([CONFIRM.revert.title, CONFIRM.revert.text(at, now), CONFIRM.revert.go]).toEqual(["Go back to the published page?",
      "The studio opens the page as it was published on 24 November, 14:02. Your changes since then are set aside in this browser, where you can save them as files, until you discard them.", "Revert to last published"]);
    expect([CONFIRM.before.title, CONFIRM.before.text("pia", before, at, now), CONFIRM.before.go]).toEqual(["Publish the version before?",
      "scena.example/pia will show the page as published on 20 November, 09:15, in place of the one from 24 November, 14:02. What is open in the studio stays as it is.", "Publish that version"]);
    expect([CONFIRM.unpublish.title, CONFIRM.unpublish.text("pia"), CONFIRM.unpublish.go, CONFIRM.cancel]).toEqual(["Unpublish your page?",
      "scena.example/pia will show a quiet \"nothing here yet\" page until you publish again. The address stays yours, and what is open in the studio stays as it is.", "Unpublish", "Cancel"]);
  });

  test("each answer of each operation has a sentence of its own, and each outcome of going back", () => {
    const live = { ...LIVE_SEEN, at } as const;
    const answers: PublishingAnswer[] = [
      { ok: true, changed: true, published: live }, { ok: true, changed: false, published: live },
      { ok: false, reason: "moved", published: live }, { ok: false, reason: "no-earlier", published: live },
      ...(["no-address", "no-page", "unverified", "signed-out", "unavailable"] as const).map((reason) => ({ ok: false as const, reason })),
    ];
    const sentences = (["publish", "unpublish", "before"] as const).flatMap((op) => answers.map((a) => said(op, a, "pia", now)));
    // whole sentences, some of them starting with the address, as the design's own do
    for (const s of sentences) expect(s).toMatch(/^([A-Z]|scena\.example\/).*\.$/);
    // within an operation, what changed and what did not are told apart
    for (const op of ["publish", "unpublish", "before"] as const) expect(said(op, answers[0]!, "pia", now)).not.toBe(said(op, answers[1]!, "pia", now));
    expect(said("before", answers[0]!, "pia", now)).toBe("scena.example/pia shows the page as published on 24 November, 14:02 now.");
    expect(said("unpublish", { ok: true, changed: true, published: { status: "unpublished" } }, "pia", now)).toBe("Your page is unpublished. scena.example/pia stays yours.");
    const outcomes: Reverted[] = ["reverted", "same", "moved", "not-published", "refused", "unopenable", "signed-out", "unavailable"];
    const reverts = outcomes.map((o) => revertSaid(o, at, now));
    expect(new Set(reverts).size).toBe(outcomes.length);
    expect(reverts[0]).toBe("The studio has the page as published on 24 November, 14:02. Your changes since then are set aside in this browser: the More menu has them, under Saved work that did not open.");
  });
});
