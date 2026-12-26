// A signed-in person's draft, kept in their account (docs/adr/0007-server-autosave.md): what the
// server actions decide (drafts/save.ts), which work opens (drafts/autosave.ts, whichOpens),
// and the autosave in the browser (AccountAutosave), each with stand-ins for the session, the
// database, the browser and the studio. The real ones meet in tools/autosave-checks.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createPage, saveDraft, type Database, type Page, type Result } from "@scena/db";
import { validatePage, type PageDocument } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { firstDesk, piaWithMore } from "@scena/scenes/testing";
import type { SaveWords, StudioControl, StudioWork } from "@scena/studio";
import type { ClaimAnswer } from "../address/answer.ts";
import type { AccountPage, DraftToSave, RevisionAnswer, SaveAnswer } from "../drafts/answer.ts";
import type { Published, PublishingAnswer } from "../publishing/answer.ts";
import { REVERTED_ASIDE } from "../publishing/messages.ts";
import { AccountAutosave, LOOK_EVERY_MS, RECORD_KEY, canonical, onReadyMadeScene, readRecord, whichOpens, type Browser, type Failure, type Heard, type InStep } from "../drafts/autosave.ts";
import { NOTICES, REFUSED_LEAD, WORDS, refusedNotice } from "../drafts/messages.ts";
import { accountRevision, baseOf, onOwnScene, saveToAccount, whatFailed, type DraftQueries } from "../drafts/save.ts";
import { OTHER, PAGE, USER, clone, pageRow, signedIn, untouchable } from "./stand-ins.ts";

/** A page never published, as every answer of the server says it (publishing/answer.ts). */
const DRAFT: Published = { status: "draft" };

/** Page queries that fail if they are called. */
const noDatabase = (): Omit<DraftQueries, "who"> => {
  const asked = (what: string) => async (): Promise<never> => { throw new Error(`the database was asked to ${what}`); };
  return { pageOf: asked("read the page"), published: asked("read what is published"), create: asked("make a page"), save: asked("save a draft") };
};

/** Queries that answer as told and remember what they were asked. */
function queries(over: Partial<DraftQueries> = {}) {
  const asked: string[] = [];
  const q: DraftQueries = {
    who: async () => signedIn,
    pageOf: async (userId) => { asked.push(`pageOf ${userId}`); return pageRow(); },
    published: async () => DRAFT,
    create: async (userId) => { asked.push(`create ${userId}`); return { ok: true, page: pageRow({ draftRevision: 1 }) }; },
    save: async (input) => { asked.push(`save ${input.pageId} ${input.userId} ${input.base}`); return { ok: true, page: pageRow({ draftRevision: 4 }), replaced: false }; },
    ...over,
  };
  return { q, asked };
}

describe("what the server decides (drafts/save.ts)", () => {
  test("a request without a session writes nothing, and nothing it sent is read", async () => {
    const sent = untouchable<object>("what was sent");
    for (const reason of ["signed-out", "unavailable"] as const) {
      const q: DraftQueries = { who: async () => ({ ok: false, reason }), ...noDatabase() };
      expect(await saveToAccount(q, sent)).toEqual({ ok: false, reason });
      expect(await accountRevision(q)).toEqual({ ok: false, reason });
    }
  });

  test("the person's page is found from the session: an account or a page named in what was sent is not read", async () => {
    const { q, asked } = queries();
    const answer = await saveToAccount(q, { page: clone(PIA_PAGE), base: 3, pageId: OTHER, userId: OTHER });
    expect(answer).toEqual({ ok: true, pageId: PAGE, revision: 4, replaced: false, address: null, published: DRAFT });
    expect(asked).toEqual([`pageOf ${USER}`, `save ${PAGE} ${USER} 3`]);
  });

  test("the first save makes the page, and says so with its id and first revision", async () => {
    const { q, asked } = queries({ pageOf: async () => null });
    expect(await saveToAccount(q, { page: clone(PIA_PAGE), base: null })).toEqual({ ok: true, pageId: PAGE, revision: 1, replaced: false, address: null, published: DRAFT });
    expect(asked).toEqual([`create ${USER}`]);
  });

  test("two tabs making the page at once: the second saves into it, as a save that has seen no version of it", async () => {
    let reads = 0;
    const { q, asked } = queries({
      pageOf: async () => (reads++ ? pageRow() : null),
      create: async () => ({ ok: false, reason: "exists", problems: ["This account already has a page."] }),
    });
    expect((await saveToAccount(q, { page: clone(PIA_PAGE), base: 7 })).ok).toBe(true);
    expect(asked).toEqual([`save ${PAGE} ${USER} null`]);
  });

  test("a page on a scene of the person's own is not kept in the account, and the database is not asked", async () => {
    const own = { ...clone(PIA_PAGE), scene: { id: "my-scene", version: "0.1.0" } };
    expect(await saveToAccount({ who: async () => signedIn, ...noDatabase() }, { page: own, base: 1 })).toEqual({ ok: false, reason: "own-scene" });
    expect(onOwnScene(own)).toBe(true);
    expect(onOwnScene(PIA_PAGE)).toBe(false);
    // what is not a page at all is the validators' to describe
    for (const v of [undefined, null, "page", {}, { scene: "desk" }]) expect(onOwnScene(v), JSON.stringify(v)).toBe(false);
  });

  test("a draft the validators refuse comes back with their own messages, for the person, and nothing is written", async () => {
    // @scena/db's own queries, on a database that fails whatever touches it: they refuse first
    const db = untouchable<Database>("the database");
    const bad = clone(PIA_PAGE) as any;
    bad.links.shop.url = "javascript:alert(1)";
    bad.theme.mode = "sepia";
    const problems = validatePage({ ...bad, handle: "pia" }, DESK_SCENE);
    const asNew = queries({ pageOf: async () => null, create: (userId, draft) => createPage(db, { userId, draft }) }).q;
    expect(await saveToAccount(asNew, { page: bad, base: null })).toEqual({ ok: false, reason: "invalid", problems });
    const asSave = queries({ save: (input) => saveDraft(db, input) }).q;
    expect(await saveToAccount(asSave, { page: bad, base: 3 })).toEqual({ ok: false, reason: "invalid", problems });
    expect(problems).toEqual(expect.arrayContaining(['links["shop"].url: use https:// or mailto:']));
  });

  test("the revision a save was made from is a whole number; anything else counts as one that has seen no version", () => {
    for (const [base, read] of [[0, 0], [12, 12], [null, null], [-1, null], [1.5, null], ["3", null], [Number.NaN, null], [2 ** 60, null], [undefined, null]] as const) {
      expect(baseOf({ base }), String(base)).toBe(read);
    }
  });

  test("a database that fails is not taken for an answer: the browser tries again, and the reason goes to the server's log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { q } = queries({ save: async () => { throw new Error("connection refused"); } });
    expect(await saveToAccount(q, { page: clone(PIA_PAGE), base: 3 })).toEqual({ ok: false, reason: "unavailable" });
    // a refusal a person cannot act on, such as the page going away between the read and the write
    const gone = queries({ save: async (): Promise<Result<{ page: Page; replaced: boolean }>> => ({ ok: false, reason: "not-found", problems: ["There is no such page on this account."] }) }).q;
    expect(await saveToAccount(gone, { page: clone(PIA_PAGE), base: 3 })).toEqual({ ok: false, reason: "unavailable" });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining("connection refused"), expect.stringContaining("not-found")]);
    log.mockRestore();
  });

  test("what a failed query logs is what the database said, never the statement and its parameters, which hold the person's page", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5435"), { code: "ECONNREFUSED" });
    const statement = ["Failed query: update \"pages\" set \"draft\" = $1", `params: {"links":{"newsletter":{"title":"a secret"}}},${USER}`].join("\n");
    const failed = Object.assign(new Error(statement, { cause }), { name: "DrizzleQueryError" });
    expect(await saveToAccount(queries({ save: async () => { throw failed; } }).q, { page: clone(PIA_PAGE), base: 3 })).toEqual({ ok: false, reason: "unavailable" });
    expect(await accountRevision(queries({ pageOf: async () => { throw failed; } }).q)).toEqual({ ok: false, reason: "unavailable" });
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toContain("DrizzleQueryError: ECONNREFUSED: connect ECONNREFUSED");
      for (const kept of ["secret", "Failed query", USER]) expect(line, kept).not.toContain(kept);
    }
    // with no cause to go by, a message that is a statement is not logged at all
    expect(whatFailed(new Error(statement))).toBe("Error");
    expect(whatFailed(new Error("connection refused"))).toBe("connection refused");
    expect(whatFailed("not an error")).toBe("not an error");
    log.mockRestore();
  });

  test("a tab asks for the revision of the person's own page, or hears there is none", async () => {
    expect(await accountRevision(queries().q)).toEqual({ ok: true, pageId: PAGE, revision: 3, address: null, published: DRAFT });
    expect(await accountRevision(queries({ pageOf: async () => null }).q)).toEqual({ ok: true, pageId: null, revision: null, address: null, published: null });
  });

  test("every answer says the page's address as it is now: another tab or device may have changed it", async () => {
    const at = queries({ pageOf: async () => pageRow({ handle: "pia" }), save: async () => ({ ok: true, page: pageRow({ handle: "pia-m", draftRevision: 5 }), replaced: false }) }).q;
    expect(await accountRevision(at)).toEqual({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: DRAFT });
    expect(await saveToAccount(at, { page: clone(PIA_PAGE), base: 4 })).toEqual({ ok: true, pageId: PAGE, revision: 5, replaced: false, address: "pia-m", published: DRAFT });
  });
});

/** When the account last saved its page, in these tests; and when the work in the browser last changed. */
const SAVED_AT = Date.UTC(2026, 10, 24, 13, 2), CHANGED_AT = Date.UTC(2026, 10, 27, 9, 41);
const EMAIL = "pia@piamorandi.it";
const account = (revision = 3, page: PageDocument = clone(PIA_PAGE), address: string | null = null, published: Published = DRAFT): AccountPage => ({ pageId: PAGE, revision, page, address, savedAt: SAVED_AT, published });
const edited = (title: string): PageDocument => { const p = clone(PIA_PAGE); p.links.newsletter!.title = title; return p; };
/** The version of the desk this build ships, and `page` (Pia's) pinned to `version` of it, as a page saved on that version is. */
const NOW = DESK_SCENE.version;
const on = (version: string, page: PageDocument = clone(PIA_PAGE)): PageDocument => ({ ...page, scene: { id: DESK_SCENE.id, version } });
/** The record of work typed here and not yet sent; `unsent: false` makes it a version the account took. */
const record = (over: Partial<InStep> = {}): InStep => ({ pageId: PAGE, base: 3, local: canonical(edited("Typed here")), sent: null, unsent: true, ...over });

describe("which work opens (whichOpens)", () => {
  test("with no page in the account yet, the work in this browser", () => {
    expect(whichOpens(null, edited("Typed here"), null)).toBe("browser");
  });

  test("the account's page as it is, whatever order its keys come back in", () => {
    const sorted = JSON.parse(canonical(PIA_PAGE)) as PageDocument;
    expect(whichOpens(account(3, sorted), clone(PIA_PAGE), null)).toBe("same");
  });

  test("the work here, when the record says it was made from the account's page as it is now", () => {
    expect(whichOpens(account(3), edited("Typed here"), record())).toBe("ahead");
    // the last save reached the account, and its answer did not reach this browser
    expect(whichOpens(account(4, edited("Sent")), edited("Typed here"), record({ sent: canonical(edited("Sent")) }))).toBe("ahead");
  });

  test("the account's page, quietly, when the work here is a version the account took, with nothing typed since, and it has moved on", () => {
    // saved here at revision 2, nothing unsent; another device saved revision 3
    const savedHere = edited("Saved from here");
    const took = record({ base: 2, local: canonical(savedHere), unsent: false });
    expect(whichOpens(account(3, edited("From the phone")), savedHere, took)).toBe("moved-on");
    expect(whichOpens(account(9, edited("From the phone")), savedHere, took)).toBe("moved-on");
    // The same text with changes not sent is set aside and said: typed back to what the account
    // once had, or saved by a try whose answer never came.
    expect(whichOpens(account(3, edited("From the phone")), savedHere, { ...took, unsent: true })).toBe("account");
    // Work the record does not describe is too, whatever the record says of its own: typed
    // while signed out, or saved here by another tab after the record was written.
    expect(whichOpens(account(3, edited("From the phone")), edited("Typed since"), took)).toBe("account");
    // what another page of the account took says nothing of this one
    expect(whichOpens(account(3), savedHere, { ...took, pageId: OTHER })).toBe("account");
  });

  test("the work here, when the page handed in is older than the version the record says the account took: an old copy of the route", () => {
    // saved here as revision 5; the studio's route comes back as the server sent it at revision 3
    const savedHere = edited("Saved from here");
    const at5 = record({ base: 5, local: canonical(savedHere), unsent: false });
    expect(whichOpens(account(3), savedHere, at5)).toBe("newer");
    expect(whichOpens(account(3), savedHere, { ...at5, unsent: true })).toBe("newer");
    // one revision on is news, not an old copy
    expect(whichOpens(account(6, edited("From the phone")), savedHere, at5)).toBe("moved-on");
    // work the record does not describe is set aside as ever
    expect(whichOpens(account(3), edited("Typed since"), at5)).toBe("account");
  });

  test("the account's page, over anything else: work made from an older revision, another page, or work the record does not describe", () => {
    expect(whichOpens(account(4), edited("Typed here"), record())).toBe("account");
    expect(whichOpens(account(3), edited("Typed here"), record({ pageId: OTHER }))).toBe("account");
    expect(whichOpens(account(3), edited("Typed elsewhere"), record())).toBe("account");
    expect(whichOpens(account(3), edited("Typed here"), null)).toBe("account");
    expect(whichOpens(account(5, edited("Sent")), edited("Typed here"), record({ sent: canonical(edited("Sent")) }))).toBe("account");
  });

  test("pages that differ by their handle alone are the same work: the account's address, the studio's draft and the record need not agree on it", () => {
    const at = (handle: string, page: PageDocument = clone(PIA_PAGE)): PageDocument => ({ ...page, handle });
    // the work here read before the studio took the account's address in
    expect(whichOpens(account(3, at("pia-d"), "pia-d"), at("pia-b"), null)).toBe("same");
    // a record written under an address another device has changed since
    const typed = edited("Typed here");
    expect(whichOpens(account(3, at("pia-d"), "pia-d"), at("pia-b", typed), record({ local: canonical(at("pia-c", typed)) }))).toBe("ahead");
    expect(whichOpens(account(2, at("pia-d"), "pia-d"), at("pia-b", typed), record({ base: 5, local: canonical(at("pia-c", typed)), unsent: false }))).toBe("newer");
    // and work that differs is still told apart
    expect(whichOpens(account(3, at("pia-d"), "pia-d"), at("pia-d", typed), null)).toBe("account");
  });

  test("pages that differ by the badge alone are the same work: the studio makes every page with it off, and a page the account has published carries it, whatever the person did", () => {
    const badged = (page: PageDocument = clone(PIA_PAGE)): PageDocument => ({ ...page, badge: true });
    // another device opened what the account published (Revert there), and this browser has the studio's own
    expect(whichOpens(account(3, badged()), clone(PIA_PAGE), null)).toBe("same");
    // a record written with the badge off, of work the account has with it on
    const typed = edited("Typed here");
    expect(whichOpens(account(3, badged()), typed, record({ local: canonical(badged(typed)) }))).toBe("ahead");
    expect(whichOpens(account(3, badged(edited("From the phone"))), typed, record({ base: 2, local: canonical(badged(typed)), unsent: false }))).toBe("moved-on");
    // and work that differs is still told apart
    expect(whichOpens(account(3, badged()), typed, null)).toBe("account");
  });

  test("pages that differ by their scene's version alone are the same work: the studio pins work it opens on a newer version of its ready-made scene to it, and the account and the record still have the earlier one (docs/adr/0025-scene-versions.md)", () => {
    const typed = edited("Typed here");
    // the issue's case: the account's draft and this browser's record from before the change, and
    // the work here moved onto the new version as the studio opened it: no question
    expect(whichOpens(account(3, on("1.0.0")), on(NOW), record({ local: canonical(on("1.0.0")), unsent: false }))).toBe("same");
    // a visitor's work, as they sign in, the account's page from before the change: no question
    expect(whichOpens(account(3, on("1.0.0")), on(NOW), null)).toBe("same");
    expect(whichOpens(account(3, on("1.0.0")), on(NOW, typed), record({ local: canonical(on("1.0.0", typed)) }))).toBe("ahead");
    expect(whichOpens(account(3, on("1.0.0", edited("From the phone"))), on(NOW, typed), record({ base: 2, local: canonical(on("1.0.0", typed)), unsent: false }))).toBe("moved-on");
    // a deploy rolled back: the account's page and the record on a version this build does not ship
    expect(whichOpens(account(3, on("1.9.0")), on(NOW), record({ local: canonical(on("1.9.0")), unsent: false }))).toBe("same");
    // and work that differs is still told apart
    expect(whichOpens(account(3, on("1.0.0")), on(NOW, typed), null)).toBe("account");
  });

  test("pages that differ by what they keep of the scenes they were on before are the same work; by a link not placed, not (docs/adr/0028-switching-scene.md)", () => {
    const been = clone(PIA_PAGE);
    been.links.shop!.origin = { slot: "poster", kind: "shop", was: [{ scene: "pinboard", at: "poster" }] };
    been.theme.wanted = "neon";
    expect(whichOpens(account(3, clone(PIA_PAGE)), been, null)).toBe("same");
    const more = piaWithMore(), again = piaWithMore();
    again.notPlaced![0]!.origin.was = [];
    expect(whichOpens(account(3, more), again, null)).toBe("same");
    expect(whichOpens(account(3, clone(PIA_PAGE)), more, null)).toBe("account");
    again.notPlaced![0]!.title = "Zines, old and new";
    expect(whichOpens(account(3, more), again, null)).toBe("account");
  });

  test("a record that is not one reads as none; one that does not say whether its work was sent reads as not sent", () => {
    const s = (v: string | null) => ({ getItem: () => v, setItem: () => {} });
    expect(readRecord(s(JSON.stringify(record({ unsent: false }))))).toEqual(record({ unsent: false }));
    const { unsent: _, ...older } = record({ unsent: false });
    expect(readRecord(s(JSON.stringify(older)))).toEqual(record({ unsent: true }));
    expect(readRecord(s(JSON.stringify({ ...older, unsent: "no" })))).toEqual(record({ unsent: true }));
    for (const v of [null, "{", "null", JSON.stringify({ ...record(), base: "3" }), JSON.stringify({ ...record(), sent: 1 })]) expect(readRecord(s(v)), String(v)).toBeNull();
    expect(readRecord({ getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} })).toBeNull();
  });

});

/**
 * A studio that holds `work`, opens what it is given, keeps aside what it sets aside, and keeps
 * what it says. `saved` is the host's onSaved, which the studio calls as it saves what it opened
 * at once, inside `replace` and `swap` (store.ts, openForHost).
 */
function fakeStudio(work: StudioWork, replace: "opened" | "set-aside" | "refused" = "set-aside") {
  let open = work, aside: { work: StudioWork; why: string } | null = null;
  const said: [string, string][] = [], replaced: { work: StudioWork; why: string | null }[] = [], swapped: string[] = [];
  let saved: ((w: StudioWork) => void) | null = null;
  const control: StudioControl = {
    work: () => open,
    replace: (w, why) => {
      replaced.push({ work: w, why });
      if (replace === "refused") return replace;
      if (replace === "set-aside" && why !== null) aside = { work: open, why };
      open = w;
      saved?.(open);
      return replace;
    },
    swap: (why) => {
      swapped.push(why);
      if (!aside) return "refused";
      const back = aside.work;
      aside = { work: open, why };
      open = back;
      saved?.(open);
      return "opened";
    },
    say: (text, tone = "") => { said.push([text, tone]); },
    select: () => {},
  };
  return { control, said, replaced, swapped, aside: () => aside, drop: () => { aside = null; }, onSaved: (fn: (w: StudioWork) => void) => { saved = fn; }, set: (w: StudioWork) => { open = w; }, now: () => open };
}

/** The browser and the server, as stand-ins; `respond` answers each save in turn, and `claimWith` each claim. */
function fakeBrowser(respond: (draft: DraftToSave, n: number) => Promise<SaveAnswer> | SaveAnswer, storage = new Map<string, string>()) {
  const sent: { draft: DraftToSave; at: number }[] = [];
  const looked: number[] = [];
  const claimed: { address: string; at: number; sending: number }[] = [];
  let revisionAnswer: RevisionAnswer = { ok: true, pageId: PAGE, revision: 3, address: null, published: DRAFT };
  let failure: Failure = "no-answer";
  let claimAnswer: (address: string) => Promise<ClaimAnswer> | ClaimAnswer = () => ({ ok: false, reason: "unavailable" });
  const publishing: string[] = [];
  let publishingAnswer: () => Promise<PublishingAnswer> | PublishingAnswer = () => ({ ok: false, reason: "unavailable" });
  const browser: Browser = {
    save: async (draft) => { sent.push({ draft, at: Date.now() }); return respond(draft, sent.length); },
    failed: () => failure,
    revision: async () => { looked.push(Date.now()); return revisionAnswer; },
    // `sending`: how many saves had gone when the claim went
    claim: async (address) => { claimed.push({ address, at: Date.now(), sending: sent.length }); return claimAnswer(address); },
    publish: async (revision) => { publishing.push(`publish ${revision}`); return publishingAnswer(); },
    unpublish: async () => { publishing.push("unpublish"); return publishingAnswer(); },
    publishBefore: async (from) => { publishing.push(`before ${from}`); return publishingAnswer(); },
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); } },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    signedOut: vi.fn(),
    changedHere: () => CHANGED_AT,
    accountHas: vi.fn(),
  };
  return { browser, sent, looked, claimed, storage, publishing, answerRevision: (a: RevisionAnswer) => { revisionAnswer = a; }, failAs: (f: Failure) => { failure = f; }, claimWith: (a: typeof claimAnswer) => { claimAnswer = a; },
    publishWith: (a: typeof publishingAnswer) => { publishingAnswer = a; } };
}

const desk = (page: PageDocument = clone(PIA_PAGE)): StudioWork => ({ scene: DESK_SCENE, page });
const okAnswer = (revision: number, replaced = false, address: string | null = null, published: Published = DRAFT): SaveAnswer => ({ ok: true, pageId: PAGE, revision, replaced, address, published });

/** A person's edit, as the studio makes it: the change at once, the save in this browser 350 ms later. */
async function edit(keeper: AccountAutosave, studio: ReturnType<typeof fakeStudio>, title: string) {
  const work = { ...studio.now(), page: edited(title) };
  studio.set(work);
  keeper.changed(work);
  await vi.advanceTimersByTimeAsync(350);
  keeper.saved(work);
}

function started(acct: AccountPage | null, here: StudioWork, b: ReturnType<typeof fakeBrowser>, replace?: "opened" | "set-aside" | "refused", pro = false) {
  const keeper = new AccountAutosave(acct, b.browser, EMAIL, pro);
  const studio = fakeStudio(here, replace);
  studio.onSaved(keeper.saved);
  const told: string[] = [], tells: Heard[] = [];
  keeper.open(studio.control);
  keeper.attach((heard) => { told.push(`${heard.pageId} ${heard.revision}`); tells.push(heard); });
  const words = () => keeper.getWords();
  return { keeper, studio, told, tells, words };
}

describe("the autosave in the browser (AccountAutosave)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  test("two seconds after the last change the page goes, with the revision it was made from: Saving… until the answer, then Saved", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n));
    const { keeper, studio, words, told } = started(account(3), desk(), b);
    expect(words()).toBe(WORDS.saved);
    await edit(keeper, studio, "Letters");
    expect(words()).toBe(WORDS.saving);
    await vi.advanceTimersByTimeAsync(1000);
    await edit(keeper, studio, "Letters from my desk"); // the two seconds start again
    await vi.advanceTimersByTimeAsync(1600);
    expect(b.sent).toEqual([]);
    expect(words()).toBe(WORDS.saving);
    await vi.advanceTimersByTimeAsync(100);
    expect(b.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["Letters from my desk", 3]]);
    expect(words()).toBe(WORDS.saved);
    expect(told).toEqual([`${PAGE} 4`]); // the other tabs of this browser are told
    // the next save is made from the revision this one became
    await edit(keeper, studio, "Third");
    await vi.advanceTimersByTimeAsync(2000);
    expect(b.sent.at(-1)!.draft.base).toBe(4);
    // nothing to send when the work is what the account has
    keeper.saved(studio.now());
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(2);
  });

  test("a change made while a save is on its way goes after it, two seconds after that change", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? new Promise<SaveAnswer>((r) => { release = r; }) : okAnswer(3 + n)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "First");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent).toHaveLength(1);
    await edit(keeper, studio, "Second");
    release(okAnswer(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(words()).toBe(WORDS.saving); // the second is not in the account yet
    await vi.advanceTimersByTimeAsync(2000);
    expect(b.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["First", 3], ["Second", 4]]);
    expect(words()).toBe(WORDS.saved);
  });

  test("the record goes beside the studio's own save, and a reload inside the two seconds opens the work here and sends it at once", async () => {
    const storage = new Map<string, string>();
    const first = fakeBrowser(() => okAnswer(4), storage);
    const tab = started(account(3), desk(), first);
    await edit(tab.keeper, tab.studio, "Typed, then reloaded");
    expect(readRecord(first.browser.storage)).toEqual({ pageId: PAGE, base: 3, local: canonical(edited("Typed, then reloaded")), sent: null, unsent: true, address: null });
    await vi.advanceTimersByTimeAsync(500); // reloaded before the two seconds were up
    tab.keeper.detach();
    expect(first.sent).toEqual([]);

    // the page again: the account still at revision 3, the work here as it was saved here
    const again = fakeBrowser(() => okAnswer(4), storage);
    const reloaded = started(account(3), desk(edited("Typed, then reloaded")), again);
    expect(reloaded.studio.replaced).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(again.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["Typed, then reloaded", 3]]);
    expect(reloaded.words()).toBe(WORDS.saved);
  });

  test("no answer: Offline, retrying, again after 2, 4, 8, 16, 30 and then every 60 seconds, and at once when the browser is online again", async () => {
    let online = false;
    const b = fakeBrowser((_, n) => (online ? okAnswer(3 + n) : Promise.reject(new TypeError("Failed to fetch"))));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Offline");
    await vi.advanceTimersByTimeAsync(1650);
    const start = Date.now();
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000 + 16_000 + 30_000 + 60_000 + 60_000);
    expect(b.sent.map((s) => (s.at - start) / 1000)).toEqual([0, 2, 6, 14, 30, 60, 120, 180]);
    expect(words()).toBe(WORDS.offline);
    // said once, as it began, in the warning tone; not at every try
    expect(studio.said).toEqual([[NOTICES.offline, "error"]]);
    // an edit meanwhile does not flip the indicator back to "Saving…", nor say it again
    await edit(keeper, studio, "Typed while offline");
    expect(words()).toBe(WORDS.offline);
    online = true;
    keeper.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent).toHaveLength(9);
    expect(b.sent.at(-1)!.draft.page.links.newsletter!.title).toBe("Typed while offline");
    expect(words()).toBe(WORDS.saved);
    expect(studio.said).toEqual([[NOTICES.offline, "error"]]);
  });

  test("the browser online again while a try is on its way: when that try fails, the next goes at once, not after its wait", async () => {
    let fail: (e: Error) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : n === 2 ? new Promise<SaveAnswer>((_, no) => { fail = no; }) : okAnswer(4)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Back online");
    await vi.advanceTimersByTimeAsync(1650 + 2000); // the second try, sent while offline, not answered yet
    expect(b.sent).toHaveLength(2);
    keeper.online();
    fail(new TypeError("Failed to fetch"));
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent).toHaveLength(3);
    expect(words()).toBe(WORDS.saved);
  });

  test("while a try is on its way after one with no answer, the indicator still says Offline, retrying", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : new Promise<SaveAnswer>((r) => { release = r; })));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Offline for a moment");
    await vi.advanceTimersByTimeAsync(1650 + 2000);
    expect(b.sent).toHaveLength(2); // the second try, unanswered yet
    expect(words()).toBe(WORDS.offline);
    release(okAnswer(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(words()).toBe(WORDS.saved);
  });

  test("edits made while a try waits do not bring it forward: it takes the latest work when it goes", async () => {
    const b = fakeBrowser((_, n) => (n < 3 ? { ok: false, reason: "unavailable" } : okAnswer(4)));
    const { keeper, studio } = started(account(3), desk(), b);
    await edit(keeper, studio, "First");
    await vi.advanceTimersByTimeAsync(1650); // the first try, refused: the next in 2 s
    await vi.advanceTimersByTimeAsync(2000); // the second, refused: the next in 4 s
    const start = Date.now();
    await edit(keeper, studio, "Typed while waiting"); // would go 2 s after this, were it not waiting
    await vi.advanceTimersByTimeAsync(2000);
    await edit(keeper, studio, "And again");
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(400);
    expect(b.sent.map((s) => s.draft.page.links.newsletter!.title)).toEqual(["First", "First", "And again"]);
    expect(b.sent[2]!.at - start).toBe(4000);
  });

  test("the server could not save just now: Not saved, retrying, and again with the same waits", async () => {
    const b = fakeBrowser((_, n) => (n < 3 ? { ok: false, reason: "unavailable" } : okAnswer(4)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Busy server");
    await vi.advanceTimersByTimeAsync(1650);
    expect(words()).toBe(WORDS.retrying);
    await vi.advanceTimersByTimeAsync(2000 + 4000);
    expect(b.sent).toHaveLength(3);
    expect(words()).toBe(WORDS.saved);
    expect(studio.said).toEqual([[NOTICES.retrying, "error"]]);
  });

  test("the routine states are not said: Saving…, Saved and Saved in this browser change the indicator alone", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Quietly");
    expect(words()).toBe(WORDS.saving);
    await vi.advanceTimersByTimeAsync(1650);
    expect(words()).toBe(WORDS.saved);
    const own = { scene: { ...clone(DESK_SCENE), license: "private" as const }, page: clone(PIA_PAGE) };
    keeper.changed(own);
    expect(words()).toBe(WORDS["own-scene"]);
    expect(studio.said).toEqual([]);
  });

  test("a refusal: the validators' messages in the indicator and said once, not sent again unchanged, and sent again once changed", async () => {
    const problems = ['links["newsletter"].title: contains a character that cannot be saved (a null character, or half of an emoji); remove it'];
    const b = fakeBrowser((_, n) => (n === 1 ? { ok: false, reason: "invalid", problems } : okAnswer(4)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Bad\u0000");
    await vi.advanceTimersByTimeAsync(1650);
    expect(words()).toEqual({ state: "refused", tone: "warn", short: "Not saved", tip: `${REFUSED_LEAD} ${problems[0]}` });
    expect(studio.said).toEqual([[refusedNotice(problems), "error"]]);
    keeper.saved(studio.now()); // saved in this browser again, unchanged (a selection, say)
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(1);
    await edit(keeper, studio, "Good");
    await vi.advanceTimersByTimeAsync(2000);
    expect(b.sent).toHaveLength(2);
    expect(words()).toBe(WORDS.saved);
  });

  test("signed out: saving stops, the indicator says the work is in this browser, and the page reads who is signed in again", async () => {
    const b = fakeBrowser(() => ({ ok: false, reason: "signed-out" }));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "After the session ended");
    await vi.advanceTimersByTimeAsync(1650);
    expect(words()).toBe(WORDS["signed-out"]);
    expect(studio.said).toEqual([[NOTICES["signed-out"], "error"]]);
    expect(b.browser.signedOut).toHaveBeenCalledOnce();
    await edit(keeper, studio, "And another");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(1);
    expect(words()).toBe(WORDS["signed-out"]);
  });

  test("a page on a scene of the person's own is not sent, and the indicator says it is in this browser only", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const own = { scene: { ...clone(DESK_SCENE), license: "private" as const }, page: clone(PIA_PAGE) };
    const { keeper, studio, words } = started(null, own, b);
    expect(words()).toBe(WORDS["own-scene"]);
    await edit(keeper, studio, "On my own drawings");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toEqual([]);
    expect(words()).toBe(WORDS["own-scene"]);
    // a copy of a ready-made scene kept under its id is not the ready-made scene
    expect(onReadyMadeScene(own.scene)).toBe(false);
    expect(onReadyMadeScene({ ...clone(DESK_SCENE), name: "Changed" })).toBe(false);
    expect(onReadyMadeScene(clone(DESK_SCENE))).toBe(true);
    // an earlier version as it shipped is the scene as it ships only once the studio has moved the
    // work onto it as it opened (packages/studio, readSaved): the copy itself is not
    expect(onReadyMadeScene(firstDesk())).toBe(false);
  });

  test("with no page in the account yet, the work here opens and its first save makes the page", async () => {
    const b = fakeBrowser(() => okAnswer(1));
    const { words } = started(null, desk(edited("Before signing in")), b);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["Before signing in", null]]);
    expect(words()).toBe(WORDS.saved);
    expect(readRecord(b.browser.storage)).toMatchObject({ pageId: PAGE, base: 1 });
  });

  test("the account's page opens over other work, which the studio sets aside with the reason; nothing is sent", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const { keeper, studio, words } = started(account(3, edited("In the account")), desk(edited("In this browser")), b);
    // and the question is asked, for the host to open nothing over it; an opening that sets nothing aside asks none
    expect(keeper.getQuestion()).not.toBeNull();
    expect(started(account(3), desk(), fakeBrowser(() => okAnswer(4))).keeper.getQuestion()).toBeNull();
    expect(studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.why])).toEqual([["In the account", NOTICES["set-aside"]]]);
    expect(studio.replaced[0]!.work.scene.id).toBe("desk");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toEqual([]);
    expect(words()).toBe(WORDS.saved);
  });

  test("when the account's page cannot open (other work is set aside already), nothing is sent over it, and the indicator says why, aloud too", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const { keeper, studio, words } = started(account(3, edited("In the account")), desk(edited("In this browser")), b, "refused");
    expect(words()).toBe(WORDS["held-aside"]);
    expect(studio.said).toEqual([[NOTICES["held-aside"], "error"]]);
    await edit(keeper, studio, "Typed anyway");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toEqual([]);
    expect(words()).toBe(WORDS["held-aside"]);
    // and an account's page this studio cannot open is said for what it is
    const broken = edited("Unopenable");
    broken.theme.palette = "neon";
    const other = started(account(3, broken), desk(edited("In this browser")), fakeBrowser(() => okAnswer(4)));
    expect([other.words(), other.studio.replaced, other.studio.said]).toEqual([WORDS["held-unopenable"], [], [[NOTICES["held-unopenable"], "error"]]]);
  });

  test("switching devices: work here that the account took, with nothing typed since, gives way to the account's newer page quietly, nothing set aside or said, and saving goes on", async () => {
    const storage = new Map<string, string>();
    // the laptop: saved here as revision 4
    const laptop = started(account(3), desk(), fakeBrowser(() => okAnswer(4), storage));
    await edit(laptop.keeper, laptop.studio, "From the laptop");
    await vi.advanceTimersByTimeAsync(1650);
    expect(laptop.words()).toBe(WORDS.saved);
    laptop.keeper.detach();
    // the phone saved revision 5; the laptop opens again, with its own revision 4 still here
    const again = fakeBrowser(() => okAnswer(6), storage);
    const reopened = started(account(5, edited("From the phone")), desk(edited("From the laptop")), again);
    expect(reopened.studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.why])).toEqual([["From the phone", null]]);
    expect([reopened.words(), reopened.studio.said]).toEqual([WORDS.saved, []]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(again.sent).toEqual([]);
    // and saving goes on from the account's revision
    await edit(reopened.keeper, reopened.studio, "Laptop again");
    await vi.advanceTimersByTimeAsync(1650);
    expect(again.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["Laptop again", 5]]);
  });

  test("work typed back to an earlier saved version is still work not sent: it is set aside and said, never dropped quietly", async () => {
    // Signed out in between: three versions saved, then the title typed back to the second.
    const storage = new Map<string, string>();
    const tab = started(account(3), desk(), fakeBrowser((_, n) => okAnswer(3 + n), storage));
    for (const title of ["My", "My new", "My new title"]) {
      await edit(tab.keeper, tab.studio, title);
      await vi.advanceTimersByTimeAsync(1650);
    }
    expect(tab.words()).toBe(WORDS.saved);
    tab.keeper.stop(); // signed out: the studio goes on saving in this browser, and nothing is recorded
    await edit(tab.keeper, tab.studio, "My new");
    const signedInAgain = started(account(6, edited("My new title")), desk(edited("My new")), fakeBrowser(() => okAnswer(7), storage));
    expect(signedInAgain.studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.why])).toEqual([["My new title", NOTICES["set-aside"]]]);

    // A save that reached the account and whose answer did not come back, then undone here
    // before the next try: the account has the typed version, one revision on.
    const other = new Map<string, string>();
    const offline = started(account(3), desk(), fakeBrowser(() => { throw new Error("no answer"); }, other));
    await edit(offline.keeper, offline.studio, "Typed");
    await vi.advanceTimersByTimeAsync(1650);
    expect(offline.words()).toBe(WORDS.offline);
    const undone = desk();
    offline.studio.set(undone);
    offline.keeper.changed(undone);
    await vi.advanceTimersByTimeAsync(350);
    offline.keeper.saved(undone);
    offline.keeper.detach(); // closed before the next try
    const reopened = started(account(4, edited("Typed")), desk(), fakeBrowser(() => okAnswer(5), other));
    expect(reopened.studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.why])).toEqual([["Typed", NOTICES["set-aside"]]]);
  });

  /** A tab that saved "One" and "Two", as revisions 4 and 5, into `storage`. */
  async function savedToFive(storage: Map<string, string>) {
    const tab = started(account(3), desk(), fakeBrowser((_, n) => okAnswer(3 + n), storage));
    for (const title of ["One", "Two"]) {
      await edit(tab.keeper, tab.studio, title);
      await vi.advanceTimersByTimeAsync(1650);
    }
    expect(tab.words()).toBe(WORDS.saved);
    return tab;
  }
  const sentBy = (b: ReturnType<typeof fakeBrowser>) => b.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base]);

  test("an old copy of the route (Back, then Forward): the work here stays, nothing is sent or said, and the server is asked what the account has", async () => {
    const storage = new Map<string, string>();
    (await savedToFive(storage)).keeper.detach();
    // the studio again, handed the page as the server sent it at revision 3
    const b = fakeBrowser(() => okAnswer(6), storage);
    b.answerRevision({ ok: true, pageId: PAGE, revision: 5, address: null, published: DRAFT });
    const back = started(account(3), desk(edited("Two")), b);
    await vi.advanceTimersByTimeAsync(5000);
    expect([back.studio.replaced, back.studio.said, b.sent, back.words(), b.looked.length]).toEqual([[], [], [], WORDS.saved, 1]);
    // the next save is made from the revision the record had, not the old copy's
    await edit(back.keeper, back.studio, "Three");
    await vi.advanceTimersByTimeAsync(1650);
    expect(sentBy(b)).toEqual([["Three", 5]]);
    expect(back.studio.said).toEqual([]);
    back.keeper.detach();

    // and when the account has moved on since, the answer to that question says so
    const moved = fakeBrowser(() => okAnswer(9), storage);
    moved.answerRevision({ ok: true, pageId: PAGE, revision: 8, address: null, published: DRAFT });
    const behind = started(account(3), desk(edited("Three")), moved);
    await vi.advanceTimersByTimeAsync(0);
    expect([behind.studio.replaced, behind.words(), behind.studio.said]).toEqual([[], WORDS.behind, [[NOTICES.behind, "error"]]]);
  });

  test("an old copy of the route with changes not sent: they go at once, from the record's revision, and nothing is said of what they replace", async () => {
    const storage = new Map<string, string>();
    const tab = await savedToFive(storage);
    await edit(tab.keeper, tab.studio, "Typed, then Back");
    tab.keeper.detach(); // gone inside the two seconds
    const b = fakeBrowser(() => okAnswer(7, true), storage); // replaced: the account may be a revision on by this browser's own save
    const back = started(account(3), desk(edited("Typed, then Back")), b);
    await vi.advanceTimersByTimeAsync(0);
    expect(sentBy(b)).toEqual([["Typed, then Back", 5]]);
    expect([back.studio.replaced, back.studio.said, back.words(), b.looked]).toEqual([[], [], WORDS.saved, []]);
  });

  test("an old copy from before the page was made: the work goes, and says nothing of replacing this browser's own version", async () => {
    const storage = new Map<string, string>();
    (await savedToFive(storage)).keeper.detach();
    const b = fakeBrowser(() => okAnswer(6, true), storage);
    const back = started(null, desk(edited("Two")), b);
    await vi.advanceTimersByTimeAsync(0);
    expect(sentBy(b)).toEqual([["Two", null]]);
    expect([back.studio.said, back.words()]).toEqual([[], WORDS.saved]);
    // with no record of it, a first save that replaced a version replaced another tab's, and says so
    const fresh = started(null, desk(edited("Typed here")), fakeBrowser(() => okAnswer(2, true)));
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.studio.said).toEqual([[NOTICES.replaced, ""]]);
  });

  test("an account that is behind what this browser was told it took (a database put back): the work here goes to it", async () => {
    const storage = new Map<string, string>();
    (await savedToFive(storage)).keeper.detach();
    const b = fakeBrowser(() => okAnswer(3), storage);
    b.answerRevision({ ok: true, pageId: PAGE, revision: 2, address: null, published: DRAFT });
    const back = started(account(2, edited("An older copy")), desk(edited("Two")), b);
    expect(back.words()).toBe(WORDS.saved); // as the record has it, until the server has answered
    await vi.advanceTimersByTimeAsync(0);
    expect(sentBy(b)).toEqual([["Two", 2]]);
    expect([back.studio.replaced, back.studio.said, back.words()]).toEqual([[], [], WORDS.saved]);
  });

  test("a refusal that comes after the page was changed again: the work that is open goes, and the old refusal is neither shown nor said", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? new Promise<SaveAnswer>((r) => { release = r; }) : okAnswer(4)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Refused");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent).toHaveLength(1);
    await edit(keeper, studio, "Corrected");
    await vi.advanceTimersByTimeAsync(3000); // its two seconds run out with the first save still out
    expect(b.sent).toHaveLength(1);
    release({ ok: false, reason: "invalid", problems: ["links: refused"] });
    await vi.advanceTimersByTimeAsync(10);
    expect(sentBy(b)).toEqual([["Refused", 3], ["Corrected", 3]]);
    expect([words(), studio.said]).toEqual([WORDS.saved, []]);
  });

  test("after a try that got no answer the server is not asked whether the account has moved on: it may have, by this tab's own save", async () => {
    const b = fakeBrowser(() => { throw new Error("no answer"); });
    b.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: null, published: DRAFT }); // the try did reach the account
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Sent, and the answer lost");
    await vi.advanceTimersByTimeAsync(1650);
    expect(words()).toBe(WORDS.offline);
    await keeper.looked();
    expect([b.looked, words(), studio.said]).toEqual([[], WORDS.offline, [[NOTICES.offline, "error"]]]);
  });

  test("a save answered with an error is the server's doing, not the connection's; one the server no longer knows stops, and asks for a reload", async () => {
    const b = fakeBrowser(() => { throw new Error("500"); });
    b.failAs("error");
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Typed");
    await vi.advanceTimersByTimeAsync(1650);
    expect([words(), studio.said]).toEqual([WORDS.retrying, [[NOTICES.retrying, "error"]]]);
    await vi.advanceTimersByTimeAsync(2000); // tried again, as after any failure
    expect(b.sent).toHaveLength(2);
    // the app was deployed again while this tab was open: its save is not known to the server
    b.failAs("outdated");
    await vi.advanceTimersByTimeAsync(4000);
    expect(b.sent).toHaveLength(3);
    expect([words(), studio.said.at(-1)]).toEqual([WORDS.outdated, [NOTICES.outdated, "error"]]);
    // nothing more is sent, whatever is typed or heard, and nothing more is said
    await edit(keeper, studio, "Typed after");
    keeper.online();
    keeper.heard({ pageId: PAGE, revision: 9 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect([b.sent.length, words(), studio.said.length]).toEqual([3, WORDS.outdated, 2]);
    // the record goes on, as work not sent: loaded again, it opens and goes at once
    expect(readRecord(b.browser.storage)).toEqual({ pageId: PAGE, base: 3, local: canonical(edited("Typed after")), sent: null, unsent: true, address: null });
    const again = fakeBrowser(() => okAnswer(4), b.storage);
    const reloaded = started(account(3), desk(edited("Typed after")), again);
    await vi.advanceTimersByTimeAsync(0);
    expect(sentBy(again)).toEqual([["Typed after", 3]]);
    expect(reloaded.words()).toBe(WORDS.saved);
    // and when it is the first try that the server does not know, an edit after it says so still
    const first = fakeBrowser(() => { throw new Error("not found"); });
    first.failAs("outdated");
    const tab = started(account(3), desk(), first);
    await edit(tab.keeper, tab.studio, "Typed");
    await vi.advanceTimersByTimeAsync(1650);
    await edit(tab.keeper, tab.studio, "Typed again");
    await vi.advanceTimersByTimeAsync(5000);
    expect([first.sent.length, tab.words()]).toEqual([1, WORDS.outdated]);
  });

  test("work the account has already ends the tries: the next edit says Saving… and goes two seconds after it", async () => {
    const b = fakeBrowser((_, n) => (n === 1 ? { ok: false, reason: "unavailable" } : okAnswer(4)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Changed");
    await vi.advanceTimersByTimeAsync(1650); // the server could not save it: the next try in 2 s
    // undone, back to what the account has
    studio.set(desk());
    keeper.changed(desk());
    keeper.saved(desk());
    expect(words()).toBe(WORDS.saved);
    await edit(keeper, studio, "Again");
    expect(words()).toBe(WORDS.saving);
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((s) => s.draft.page.links.newsletter!.title)).toEqual(["Changed", "Again"]);
  });

  test("each warning of the tries is said once until a save gets an answer, even with another said in between", async () => {
    let online = false;
    const b = fakeBrowser(() => (online ? okAnswer(6, true) : Promise.reject(new TypeError("Failed to fetch"))));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Offline");
    await vi.advanceTimersByTimeAsync(1650);
    keeper.heard({ pageId: PAGE, revision: 5 }); // another tab saved meanwhile
    await vi.advanceTimersByTimeAsync(2000 + 4000);
    expect(b.sent).toHaveLength(3);
    expect(words()).toBe(WORDS.offline);
    expect(studio.said).toEqual([[NOTICES.offline, "error"], [NOTICES.behind, "error"]]);
    online = true;
    keeper.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(words()).toBe(WORDS.saved);
  });

  test("two tabs: a newer save heard from another tab is said at once; this tab's next save replaces it, and says so", async () => {
    const b = fakeBrowser(() => okAnswer(6, true));
    const { keeper, studio, words } = started(account(3), desk(), b);
    keeper.heard({ pageId: PAGE, revision: 3 }); // not newer: nothing
    keeper.heard({ pageId: OTHER, revision: 9 }); // another page: nothing
    expect(words()).toBe(WORDS.saved);
    keeper.heard({ pageId: PAGE, revision: 5 });
    keeper.heard({ pageId: PAGE, revision: 5 });
    expect(words()).toBe(WORDS.behind);
    expect(studio.said).toEqual([[NOTICES.behind, "error"]]);
    await edit(keeper, studio, "This tab's");
    expect(words()).toBe(WORDS.behind); // still: nothing here is in the account yet
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent[0]!.draft.base).toBe(3);
    expect(words()).toBe(WORDS.saved);
    expect(studio.said.at(-1)).toEqual([NOTICES.replaced, ""]);
  });

  test("a newer save heard while this tab's own is on its way: once it is answered, this tab's was the one replaced", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser(() => new Promise<SaveAnswer>((r) => { release = r; }));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Mine");
    await vi.advanceTimersByTimeAsync(1650);
    keeper.heard({ pageId: PAGE, revision: 5 });
    expect(words()).toBe(WORDS.saving);
    release(okAnswer(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(words()).toBe(WORDS.behind);
    expect(studio.said).toEqual([[NOTICES.behind, "error"]]);
  });

  test("looked at again, a tab asks once whether the account has moved on, at most every 15 seconds", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await keeper.looked();
    await keeper.looked();
    expect(b.looked).toHaveLength(1);
    expect(words()).toBe(WORDS.saved);
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    b.answerRevision({ ok: true, pageId: PAGE, revision: 7, address: null, published: DRAFT });
    await keeper.looked();
    expect(b.looked).toHaveLength(2);
    expect(words()).toBe(WORDS.behind);
    expect(studio.said).toEqual([[NOTICES.behind, "error"]]);
    // and a session that has ended is said too
    const out = fakeBrowser(() => okAnswer(4));
    out.answerRevision({ ok: false, reason: "signed-out" });
    const other = started(account(3), desk(), out);
    await other.keeper.looked();
    expect(other.words()).toBe(WORDS["signed-out"]);
  });

  test("after a try that got no answer, a save that replaced a version does not say another tab's was lost: it may have been its own", async () => {
    const b = fakeBrowser((_, n) => (n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : okAnswer(5, true)));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "Lost on the way back");
    await vi.advanceTimersByTimeAsync(1650 + 2000);
    expect(b.sent).toHaveLength(2);
    expect(words()).toBe(WORDS.saved);
    // the try with no answer is said; the replacement is not
    expect(studio.said).toEqual([[NOTICES.offline, "error"]]);
  });

  test("nothing is sent while the studio is not on screen", async () => {
    const b = fakeBrowser(() => okAnswer(1));
    const keeper = new AccountAutosave(null, b.browser, EMAIL);
    keeper.open(fakeStudio(desk(edited("Waiting"))).control);
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toEqual([]);
    keeper.attach(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent).toHaveLength(1);
  });
});

// docs/adr/0010-try-before-sign-up.md: in place of setting the work here aside without a word,
// the person is asked which version to keep, and whichever they choose, the other is kept aside.
describe("which version to keep (AccountAutosave, Question)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const otherWork = () => started(account(3, edited("In the account")), desk(edited("In this browser")), fakeBrowser((_, n) => okAnswer(3 + n)));
  const aside = (t: ReturnType<typeof otherWork>) => t.studio.aside()?.work.page.links.newsletter!.title;

  test("asked when the account's page opens over other work: each version with its name, its links and its time; meanwhile the account's page is open, the work here aside, and nothing is sent, however long", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const t = started(account(3, edited("In the account")), desk(edited("In this browser")), b);
    expect(t.keeper.getQuestion()).toEqual({ account: { name: "Pia Morandi", links: 5, at: SAVED_AT }, here: { name: "Pia Morandi", links: 5, at: CHANGED_AT } });
    expect([t.studio.now().page.links.newsletter!.title, aside(t), t.studio.aside()?.why]).toEqual(["In the account", "In this browser", NOTICES["set-aside"]]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([b.sent, t.words(), t.studio.said]).toEqual([[], WORDS.saved, []]);
  });

  test("each version's links are the ones that are on, as the Links list counts them, whether or not they have an address yet", () => {
    const account3 = edited("In the account");
    for (const link of Object.values(account3.links)) link.url = "";
    const here = edited("In this browser");
    here.links.shop!.enabled = false;
    const t = started(account(3, account3), desk(here), fakeBrowser(() => okAnswer(4)));
    expect([t.keeper.getQuestion()?.account.links, t.keeper.getQuestion()?.here.links]).toEqual([5, 4]);
    // and the ones not placed, which are the page's too, but for one that is off
    const more = started(account(3, account3), desk(piaWithMore()), fakeBrowser(() => okAnswer(4)));
    expect(more.keeper.getQuestion()?.here.links).toBe(7);
  });

  test("the page in your account, or Decide later, leaves things as they are, with the work here kept aside; asked once, and not again at the next opening", async () => {
    for (const choice of ["account", "later"] as const) {
      const storage = new Map<string, string>();
      const b = fakeBrowser(() => okAnswer(4), storage);
      const t = started(account(3, edited("In the account")), desk(edited("In this browser")), b);
      t.keeper.keep(choice);
      t.keeper.keep("here"); // the dialog's own close event, after the button's: the question is over
      expect([t.keeper.getQuestion(), t.studio.swapped, t.studio.now().page.links.newsletter!.title, aside(t)]).toEqual([null, [], "In the account", "In this browser"]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(b.sent).toEqual([]);
      // the next opening finds the account's page here, as the record says: nothing to ask
      const next = started(account(3, edited("In the account")), desk(edited("In the account")), fakeBrowser(() => okAnswer(4), storage));
      expect([next.keeper.getQuestion(), next.studio.replaced]).toEqual([null, []]);
    }
  });

  test("the work in this browser: it opens in place of the account's page, which is kept aside for it, and goes to the account at once from the account's revision, saying nothing of a replaced version", async () => {
    const storage = new Map<string, string>();
    const b = fakeBrowser(() => okAnswer(4), storage);
    const t = started(account(3, edited("In the account")), desk(edited("In this browser")), b);
    t.keeper.keep("here");
    expect([t.keeper.getQuestion(), t.studio.swapped, t.studio.now().page.links.newsletter!.title, aside(t)]).toEqual([null, [NOTICES.kept], "In this browser", "In the account"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent.map((s) => [s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([["In this browser", 3]]);
    expect([t.words(), t.studio.said]).toEqual([WORDS.saved, []]);
    // and Back and Forward, the route as the server first sent it: an old copy, not a question
    t.keeper.detach();
    const back = started(account(3, edited("In the account")), desk(edited("In this browser")), fakeBrowser(() => okAnswer(5), storage));
    expect([back.keeper.getQuestion(), back.studio.replaced]).toEqual([null, []]);
  });

  test("the work chosen could not be opened (another tab discarded it): said, and the account's page stays open", () => {
    const t = otherWork();
    t.studio.drop();
    t.keeper.keep("here");
    expect([t.studio.now().page.links.newsletter!.title, t.studio.said]).toEqual(["In the account", [[NOTICES["not-kept"], "error"]]]);
  });

  test("not asked when the work here holds nothing of the person's, nor when the account's page cannot open (a copy is kept aside already)", () => {
    const nothing = started(account(3, edited("In the account")), desk(), fakeBrowser(() => okAnswer(4)), "opened");
    expect([nothing.keeper.getQuestion(), nothing.studio.now().page.links.newsletter!.title]).toEqual([null, "In the account"]);
    const held = started(account(3, edited("In the account")), desk(edited("In this browser")), fakeBrowser(() => okAnswer(4)), "refused");
    expect([held.keeper.getQuestion(), held.words()]).toEqual([null, WORDS["held-aside"]]);
  });
});

// The browser's change time means "changed since the account last had this work": the strip says
// the work is in this browser only, which must not be said of work the account has.
describe("when the account has the work open here (AccountAutosave, Browser.accountHas)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const told = (b: ReturnType<typeof fakeBrowser>) => vi.mocked(b.browser.accountHas).mock.calls.length;

  test("said as the studio opens on the account's page or its very work, and at each answer to this tab's own save that leaves nothing unsent", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n));
    const t = started(account(3), desk(), b);
    expect(told(b)).toBe(1); // the same work as the account's
    await edit(t.keeper, t.studio, "Typed");
    expect(told(b)).toBe(1);
    await vi.advanceTimersByTimeAsync(1650);
    expect([t.words(), told(b)]).toEqual([WORDS.saved, 2]);
    // signed out in place with everything saved: the account had it, and nothing else is said
    t.keeper.stop();
    await edit(t.keeper, t.studio, "Typed while signed out");
    await vi.advanceTimersByTimeAsync(5000);
    expect(told(b)).toBe(2);
  });

  test("not while a change is on its way or waits, nor of work made here and not yet sent, nor of drawings of one's own", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? new Promise<SaveAnswer>((r) => { release = r; }) : okAnswer(3 + n)));
    const t = started(account(3), desk(), b);
    await edit(t.keeper, t.studio, "First");
    await vi.advanceTimersByTimeAsync(1650);
    await edit(t.keeper, t.studio, "Second, while the first is on its way");
    release(okAnswer(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(told(b)).toBe(1); // only the opening: the answer was to work no longer open
    await vi.advanceTimersByTimeAsync(2000);
    expect(told(b)).toBe(2);
    // with no page in the account, the work here opens and is not yet the account's
    const fresh = fakeBrowser(() => new Promise<SaveAnswer>(() => {}));
    started(null, desk(edited("Before signing in")), fresh);
    expect(told(fresh)).toBe(0);
    // drawings of one's own, which do not go to the account at all
    const own = fakeBrowser(() => okAnswer(1));
    const ownT = started(null, { scene: { ...clone(DESK_SCENE), license: "private" as const }, page: clone(PIA_PAGE) }, own);
    await edit(ownT.keeper, ownT.studio, "On my own drawings");
    await vi.advanceTimersByTimeAsync(5000);
    expect([own.sent.length, told(own)]).toEqual([0, 0]);
  });

  test("the question takes the time the work here last changed before the account's page opening says the account has what is open", () => {
    const b = fakeBrowser(() => okAnswer(4));
    vi.mocked(b.browser.accountHas).mockImplementation(() => { b.browser.changedHere = () => null; });
    const t = started(account(3, edited("In the account")), desk(edited("In this browser")), b);
    // the studio saves the account's page as it opens it, and that save already says so
    expect(t.keeper.getQuestion()?.here.at).toBe(CHANGED_AT);
    expect(told(b)).toBeGreaterThan(0);
  });

  test("never from what this tab only heard: another tab's save or address, or the server's answer to a look", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const t = started(account(3), desk(edited("Typed here")), b, "opened");
    const before = told(b);
    t.keeper.heard({ pageId: PAGE, revision: 9, address: "pia" });
    t.keeper.heard({ pageId: PAGE, revision: 10, address: "pia-m", moved: true });
    b.answerRevision({ ok: true, pageId: PAGE, revision: 12, address: "pia-n", published: DRAFT });
    await t.keeper.looked();
    await vi.advanceTimersByTimeAsync(0);
    expect(told(b)).toBe(before);
  });
});

describe("whose account the work went into (AccountAutosave)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  test("the first save of the work that was here as the person signed in, which makes the account's page, says whose account it went into, once", async () => {
    const b = fakeBrowser((_, n) => (n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : okAnswer(n - 1)));
    const t = started(null, desk(edited("Before signing in")), b);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.studio.said).toEqual([[NOTICES.offline, "error"]]); // not before the account has it
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.studio.said.slice(1)).toEqual([[NOTICES.made(EMAIL), ""]]);
    expect(NOTICES.made(EMAIL)).toBe("This page is now saved to your account, pia@piamorandi.it.");
    await edit(t.keeper, t.studio, "After");
    await vi.advanceTimersByTimeAsync(2000);
    expect(b.sent).toHaveLength(3);
    expect(t.studio.said.slice(1)).toEqual([[NOTICES.made(EMAIL), ""]]);
  });

  test("and nothing of the kind for a page that was in the account already, on drawings of one's own, or from an old copy of the route that went there before", async () => {
    const had = started(account(3), desk(edited("Typed")), fakeBrowser(() => okAnswer(4)), "opened");
    await edit(had.keeper, had.studio, "Typed again");
    await vi.advanceTimersByTimeAsync(2000);
    const own = started(null, { scene: { ...clone(DESK_SCENE), license: "private" as const }, page: clone(PIA_PAGE) }, fakeBrowser(() => okAnswer(1)));
    await vi.advanceTimersByTimeAsync(2000);
    // the record says the work here went to a page already: an old copy from before it was made
    const storage = new Map([[RECORD_KEY, JSON.stringify(record({ base: 1, local: canonical(edited("Sent before")), unsent: false }))]]);
    const old = started(null, desk(edited("Sent before")), fakeBrowser(() => okAnswer(2), storage));
    await vi.advanceTimersByTimeAsync(2000);
    expect([had.studio.said, own.studio.said, old.studio.said]).toEqual([[], [], []]);
  });
});

describe("the page's address, in the autosave (AccountAutosave)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const took = (address: string, revision: number, held: { address: string; until: Date } | null = null): ClaimAnswer => ({ ok: true, address, revision, held, published: DRAFT });
  /** The studio's draft taking the address, as it does when the row shows it (StudioProps.address): no edit, so the host is not told. */
  function pin(studio: ReturnType<typeof fakeStudio>, address: string) {
    studio.set({ ...studio.now(), page: { ...studio.now().page, handle: address } });
  }
  /** An edit, as edit() makes it, with the handle the draft has: the studio keeps the address in it (store.ts). */
  async function editKeeping(keeper: AccountAutosave, studio: ReturnType<typeof fakeStudio>, title: string) {
    const work = { ...studio.now(), page: { ...edited(title), handle: studio.now().page.handle } };
    studio.set(work);
    keeper.changed(work);
    await vi.advanceTimersByTimeAsync(350);
    keeper.saved(work);
  }

  test("a claim moves this tab on to the revision it made: the address follows, the studio's draft taking it sends nothing, and the next save says nothing of replacing a version", async () => {
    // the draft's handle is "pia", text and no address, until the page takes one
    const b = fakeBrowser((_, n) => okAnswer(4 + n, false, "pia-m"));
    b.claimWith(() => took("pia-m", 4));
    const { keeper, studio, tells, words } = started(account(3), desk(), b);
    expect(keeper.getAddress()).toBeNull();
    expect(await keeper.claim("pia-m")).toEqual(took("pia-m", 4));
    expect(keeper.getAddress()).toBe("pia-m");
    // the other tabs of this browser are told that it was the address's alone
    expect(tells.at(-1)).toEqual({ pageId: PAGE, revision: 4, address: "pia-m", moved: true });
    pin(studio, "pia-m");
    await vi.advanceTimersByTimeAsync(5000);
    expect([b.sent, words()]).toEqual([[], WORDS.saved]);
    // the claim's own tab records where the account is now, with the work as the studio has it
    expect(readRecord(b.browser.storage)).toEqual({ pageId: PAGE, base: 4, local: canonical({ ...clone(PIA_PAGE), handle: "pia-m" }), sent: null, unsent: false, address: "pia-m" });
    await editKeeping(keeper, studio, "Typed after");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((x) => [x.draft.base, x.draft.page.handle])).toEqual([[4, "pia-m"]]);
    expect([words(), studio.said]).toEqual([WORDS.saved, []]);
  });

  test("a claim of the address the page has already is no move: an answer a revision on is another device's save, and the tab falls behind and says so", async () => {
    // at revision 2 with its address; the phone saved revision 3 since; the claim changes nothing
    const b = fakeBrowser(() => okAnswer(4, true, "pia"));
    b.claimWith(() => took("pia", 3));
    const { keeper, studio, words } = started(account(2, clone(PIA_PAGE), "pia"), desk(), b);
    expect(await keeper.claim("pia")).toEqual(took("pia", 3));
    expect([words(), studio.said]).toEqual([WORDS.behind, [[NOTICES.behind, "error"]]]);
    // typed here after it: made from the revision this tab had, and said to replace the phone's
    await editKeeping(keeper, studio, "From the laptop");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((x) => x.draft.base)).toEqual([2]);
    expect(studio.said.at(-1)).toEqual([NOTICES.replaced, ""]);
  });

  test("a claim after a try that got no answer takes the claim's revision and says nothing: the account may be a revision on by this tab's own save", async () => {
    // the try reached the account as revision 4 and its answer was lost; the claim makes revision 5
    const b = fakeBrowser((_, n) => (n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : okAnswer(6, true, "pia-m")));
    b.claimWith(() => took("pia-m", 5));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await editKeeping(keeper, studio, "Lost on the way back");
    await vi.advanceTimersByTimeAsync(1650);
    expect(studio.said).toEqual([[NOTICES.offline, "error"]]);
    await keeper.claim("pia-m");
    pin(studio, "pia-m");
    await vi.advanceTimersByTimeAsync(5000); // the try waiting goes, from the claim's revision
    expect(b.sent.map((x) => x.draft.base)).toEqual([3, 5]);
    expect([words(), studio.said]).toEqual([WORDS.saved, [[NOTICES.offline, "error"]]]);
  });

  test("the claim waits for a save on its way, and no save goes while the claim is on its way: one due meanwhile goes once it has its answer", async () => {
    let answerSave: (a: SaveAnswer) => void = () => {}, answerClaim: (a: ClaimAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? new Promise<SaveAnswer>((r) => { answerSave = r; }) : okAnswer(6, false, "pia")));
    b.claimWith(() => new Promise<ClaimAnswer>((r) => { answerClaim = r; }));
    const { keeper, studio, words } = started(account(3), desk(), b);
    await edit(keeper, studio, "On its way");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent).toHaveLength(1);
    const claim = keeper.claim("pia");
    await vi.advanceTimersByTimeAsync(0);
    expect(b.claimed).toEqual([]); // waits for the save's answer
    answerSave(okAnswer(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(b.claimed.map((c) => [c.address, c.sending])).toEqual([["pia", 1]]);
    // typed while the claim is on its way: its two seconds pass, and nothing goes
    await edit(keeper, studio, "While claiming");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(1);
    answerClaim(took("pia", 5));
    await claim;
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent.map((x) => [x.draft.page.links.newsletter!.title, x.draft.base])).toEqual([["On its way", 3], ["While claiming", 5]]);
    expect([words(), studio.said]).toEqual([WORDS.saved, []]);
  });

  test("with no page in the account yet, the work here goes first, and its save makes the page the address is for", async () => {
    const b = fakeBrowser(() => okAnswer(1));
    b.claimWith(() => took("pia", 2));
    const { keeper } = started(null, desk(), b);
    // chosen before the first save has gone
    expect(await keeper.claim("pia")).toEqual(took("pia", 2));
    expect(b.sent.map((x) => x.draft.base)).toEqual([null]);
    expect(b.claimed.map((c) => c.sending)).toEqual([1]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(1);
    expect(readRecord(b.browser.storage)).toMatchObject({ pageId: PAGE, base: 2, address: "pia" });
  });

  test("another tab's change of address, from the revision this tab has, is taken quietly: no Changed elsewhere, and the next save is made from it", async () => {
    const b = fakeBrowser(() => okAnswer(5, false, "pia-m"));
    const { keeper, studio, words } = started(account(3), desk(), b);
    keeper.heard({ pageId: PAGE, revision: 4, address: "pia-m", moved: true });
    expect([keeper.getAddress(), words(), studio.said]).toEqual(["pia-m", WORDS.saved, []]);
    pin(studio, "pia-m");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toEqual([]);
    await editKeeping(keeper, studio, "In the other tab");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((x) => x.draft.base)).toEqual([4]);
    expect([words(), studio.said]).toEqual([WORDS.saved, []]);
    // a change of address from a revision this tab does not have is a version it does not have
    const older = started(account(2), desk(), fakeBrowser(() => okAnswer(5)));
    older.keeper.heard({ pageId: PAGE, revision: 4, address: "pia", moved: true });
    expect([older.keeper.getAddress(), older.words()]).toEqual(["pia", WORDS.behind]);
    // and a save heard from another tab is a save, whatever its address
    const saved = started(account(3), desk(), fakeBrowser(() => okAnswer(5)));
    saved.keeper.heard({ pageId: PAGE, revision: 4, address: null });
    expect(saved.words()).toBe(WORDS.behind);
  });

  test("the address follows every answer of the server, the row's and the draft's with it, and the studio's draft taking it sends nothing", async () => {
    const b = fakeBrowser(() => okAnswer(4, false, "pia-m"));
    const { keeper, studio, words } = started(account(3, clone(PIA_PAGE), "pia"), desk(), b);
    const heard: (string | null)[] = [];
    keeper.subscribe(() => heard.push(keeper.getAddress()));
    // a save's answer: another device moved it meanwhile
    await edit(keeper, studio, "Saved");
    await vi.advanceTimersByTimeAsync(1650);
    expect(keeper.getAddress()).toBe("pia-m");
    pin(studio, "pia-m");
    await vi.advanceTimersByTimeAsync(5000);
    expect([b.sent.length, words()]).toEqual([1, WORDS.saved]);
    // a look's answer at the same revision: released by another's claim, so no address
    b.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: null, published: DRAFT });
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    await keeper.looked();
    expect([keeper.getAddress(), words()]).toEqual([null, WORDS.saved]);
    // and one at a later revision: another device's change, which this tab is behind, and shows
    b.answerRevision({ ok: true, pageId: PAGE, revision: 6, address: "pia-z", published: DRAFT });
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    await keeper.looked();
    expect([keeper.getAddress(), words()]).toEqual(["pia-z", WORDS.behind]);
    pin(studio, "pia-z");
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.sent).toHaveLength(1); // the draft taking the address sends nothing over the other device's version
    expect(heard).toContain(null);
  });

  test("the studio opening with its work under another handle than the account's address: the same work, Saved, nothing sent, nothing set aside", async () => {
    // reloaded after another device changed the address: this browser's copy has the old one
    const storage = new Map<string, string>();
    storage.set(RECORD_KEY, JSON.stringify({ pageId: PAGE, base: 6, local: canonical({ ...clone(PIA_PAGE), handle: "pia-c" }), sent: null, unsent: false, address: "pia-c" }));
    const b = fakeBrowser(() => okAnswer(8), storage);
    const { keeper, studio, words } = started(account(7, { ...clone(PIA_PAGE), handle: "pia-d" }, "pia-d"), desk({ ...clone(PIA_PAGE), handle: "pia-b" }), b);
    await vi.advanceTimersByTimeAsync(5000);
    expect([keeper.getAddress(), studio.replaced, b.sent, words(), studio.said]).toEqual(["pia-d", [], [], WORDS.saved, []]);
    // and what it records is the work with the account's address in it
    expect(readRecord(b.browser.storage)).toMatchObject({ base: 7, address: "pia-d", local: canonical({ ...clone(PIA_PAGE), handle: "pia-d" }), unsent: false });
    // before there is an address, the account's draft and the work here may carry different text
    const quiet = fakeBrowser(() => okAnswer(4));
    const noAddress = started(account(3, { ...clone(PIA_PAGE), handle: "your-name" }), desk(), quiet);
    await vi.advanceTimersByTimeAsync(5000);
    expect([noAddress.words(), noAddress.studio.replaced, quiet.sent]).toEqual([WORDS.saved, [], []]);
  });

  test("Back and Forward after a claim: the route's copy is the same work with its older address, and is an old copy all the same: not behind, and the next save is made from the claim's revision", async () => {
    const storage = new Map<string, string>();
    const at = (handle: string): PageDocument => ({ ...clone(PIA_PAGE), handle });
    storage.set(RECORD_KEY, JSON.stringify({ pageId: PAGE, base: 4, local: canonical(at("pia-c")), sent: null, unsent: false, address: "pia-c" }));
    const b = fakeBrowser(() => okAnswer(5, false, "pia-c"), storage);
    b.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: "pia-c", published: DRAFT });
    const back = started(account(3, at("pia-b"), "pia-b"), desk(at("pia-c")), b);
    await vi.advanceTimersByTimeAsync(5000);
    expect([back.keeper.getAddress(), back.words(), back.studio.replaced, back.studio.said, b.sent, b.looked.length]).toEqual(["pia-c", WORDS.saved, [], [], [], 1]);
    await editKeeping(back.keeper, back.studio, "After Back and Forward");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((x) => x.draft.base)).toEqual([4]);
    expect([back.words(), back.studio.said]).toEqual([WORDS.saved, []]);
  });

  test("a tab that only hears of an address writes nothing in this browser: the record stays the one of the tab the person works in", async () => {
    const storage = new Map<string, string>();
    const { keeper } = started(account(3), desk(), fakeBrowser(() => okAnswer(4), storage));
    const before = storage.get(RECORD_KEY);
    // quietly, from the revision it has; behind; and from the server's answer to a look
    keeper.heard({ pageId: PAGE, revision: 4, address: "pia-m", moved: true });
    keeper.heard({ pageId: PAGE, revision: 6, address: "pia-n", moved: true });
    expect(storage.get(RECORD_KEY)).toBe(before);
    const b2 = fakeBrowser(() => okAnswer(4), storage);
    b2.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia-o", published: DRAFT });
    const other = started(account(3), desk(), b2);
    const otherBefore = storage.get(RECORD_KEY);
    await other.keeper.looked();
    expect([keeper.getAddress(), other.keeper.getAddress()]).toEqual(["pia-n", "pia-o"]);
    expect(storage.get(RECORD_KEY)).toBe(otherBefore);
  });

  test("an old copy of the route takes the address the record has, before the studio shows anything; a record from before addresses says nothing", () => {
    const storage = new Map<string, string>();
    storage.set(RECORD_KEY, JSON.stringify({ pageId: PAGE, base: 5, local: canonical(PIA_PAGE), sent: null, unsent: false, address: "pia-m" }));
    expect(new AccountAutosave(account(3, clone(PIA_PAGE), "pia"), fakeBrowser(() => okAnswer(6), storage).browser, EMAIL).getAddress()).toBe("pia-m");
    // the route as it is now, or newer: the route's
    expect(new AccountAutosave(account(5, clone(PIA_PAGE), "pia"), fakeBrowser(() => okAnswer(6), storage).browser, EMAIL).getAddress()).toBe("pia");
    storage.set(RECORD_KEY, JSON.stringify({ pageId: PAGE, base: 5, local: canonical(PIA_PAGE), sent: null, unsent: false }));
    expect(new AccountAutosave(account(3, clone(PIA_PAGE), "pia"), fakeBrowser(() => okAnswer(6), storage).browser, EMAIL).getAddress()).toBe("pia");
  });

  test("a claim that finds the session over stops saving as a save would; one that gets no answer is told as could not just now", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    b.claimWith(() => ({ ok: false, reason: "signed-out" }));
    const { keeper, words } = started(account(3), desk(), b);
    expect(await keeper.claim("pia")).toEqual({ ok: false, reason: "signed-out" });
    expect(words()).toBe(WORDS["signed-out"]);
    expect(b.browser.signedOut).toHaveBeenCalledOnce();
    const lost = fakeBrowser(() => okAnswer(4));
    lost.claimWith(() => Promise.reject(new TypeError("Failed to fetch")));
    const other = started(account(3), desk(), lost);
    expect(await other.keeper.claim("pia")).toEqual({ ok: false, reason: "unavailable" });
    expect([other.keeper.getAddress(), other.words()]).toEqual([null, WORDS.saved]);
  });

  test("whether the work open is one the account keeps, for the row: a page on a ready-made scene as it ships", () => {
    const own = { scene: { ...clone(DESK_SCENE), license: "private" as const }, page: clone(PIA_PAGE) };
    // taken to be, until the studio has opened and said otherwise, which the row hears
    const first = new AccountAutosave(account(3), fakeBrowser(() => okAnswer(4)).browser, EMAIL);
    let heard = 0;
    first.subscribe(() => { heard++; });
    expect(first.getKept()).toBe(true);
    first.open(fakeStudio(own).control);
    expect([first.getKept(), heard > 0]).toEqual([false, true]);
    const { keeper, words } = started(account(3), desk(), fakeBrowser(() => okAnswer(4)));
    expect(keeper.getKept()).toBe(true);
    keeper.changed(own);
    expect(keeper.getKept()).toBe(false);
    // the row is told even when the indicator's words stay as they are: behind, back on a ready-made scene
    keeper.heard({ pageId: PAGE, revision: 5, address: null });
    expect(words()).toBe(WORDS.behind);
    let told = 0;
    keeper.subscribe(() => { told++; });
    keeper.changed(desk());
    expect([keeper.getKept(), words(), told]).toEqual([true, WORDS.behind, 1]);
  });
});

// What is published of the page (docs/adr/0011-page-revisions.md): the tab compares the work open
// with it at each change, takes it in from every answer, and goes back to it on "Revert to last
// published". The server's side is test/publishing.test.ts's; the browser's, tools/publish-checks.ts's.
describe("what is published, in the autosave (AccountAutosave)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const LIVE = "11111111-0000-4000-8000-000000000003", BEFORE = "11111111-0000-4000-8000-000000000002";
  const PUBLISHED_AT = Date.UTC(2026, 10, 24, 13, 2), BEFORE_AT = Date.UTC(2026, 10, 20, 8, 15);
  /** The desk as it ships, published, with the version before it; the live one's page is `page`. */
  const live = (page: PageDocument = clone(PIA_PAGE), revision = LIVE): Published => ({ status: "published", revision, at: PUBLISHED_AT, page, before: { revision: BEFORE, at: BEFORE_AT } });
  /** What the tab says of what is published, and how often it told its listeners. */
  function watch(keeper: AccountAutosave) {
    let told = 0;
    keeper.subscribe(() => { told++; });
    return { told: () => told, now: () => ({ published: keeper.getPublished(), differs: keeper.getDiffers() }) };
  }

  test("the work open is compared with the page live at its address at each change, asking nothing: it differs once edited, and is the same again when typed back", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, null, live()));
    const { keeper, studio } = started(account(3, clone(PIA_PAGE), "pia", live()), desk(), b);
    const w = watch(keeper);
    expect(w.now()).toEqual({ published: live(), differs: false });
    const title = PIA_PAGE.links.newsletter!.title;
    keeper.changed({ ...studio.now(), page: edited("Typed") });
    expect(keeper.getDiffers()).toBe(true);
    // each key after the first changes nothing the strip reads (nor the indicator, which says Saving…): no word to the listeners
    const told = w.told();
    for (const t of ["Typed a", "Typed ab", "Typed abc"]) keeper.changed({ ...studio.now(), page: edited(t) });
    expect(w.told()).toBe(told);
    keeper.changed({ ...studio.now(), page: edited(title) });
    expect([keeper.getDiffers(), w.told()]).toEqual([false, told + 1]);
    // and none of it asked the server anything
    expect([b.sent, b.looked]).toEqual([[], []]);
  });

  test("the address is the account's, and no change of the person's: work that differs from what is live by its handle alone is the same", () => {
    const { keeper } = started(account(3, { ...clone(PIA_PAGE), handle: "pia-m" }, "pia-m", live({ ...clone(PIA_PAGE), handle: "pia" })), desk({ ...clone(PIA_PAGE), handle: "pia-m" }), fakeBrowser(() => okAnswer(4)));
    expect(keeper.getDiffers()).toBe(false);
    keeper.changed(desk({ ...clone(PIA_PAGE), handle: "your-name" }));
    expect(keeper.getDiffers()).toBe(false);
  });

  test("the badge is the plan's, put on every page the account publishes, and no change of the person's: work with it off is the same as the live page with it, the strip does not come, and Publish is Published", async () => {
    const badged = (page: PageDocument): PageDocument => ({ ...page, badge: true });
    // a tab whose work has it off (every page the studio makes, a visitor's brought in, one from before), the page live with it
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", live(badged(clone(PIA_PAGE)))));
    const { keeper, studio } = started(account(3, clone(PIA_PAGE), "pia", live(badged(clone(PIA_PAGE)))), desk(), b);
    const w = watch(keeper);
    expect(w.now()).toMatchObject({ differs: false });
    // typed away and back: the same again
    await edit(keeper, studio, "Typed");
    expect(keeper.getDiffers()).toBe(true);
    await edit(keeper, studio, PIA_PAGE.links.newsletter!.title);
    expect(keeper.getDiffers()).toBe(false);
    // work with it on (another device's Revert, or a page the account opened) against a page published with it off (before the rule) is no change either
    const old = started(account(3, badged(clone(PIA_PAGE)), "pia", live()), desk(badged(clone(PIA_PAGE))), fakeBrowser(() => okAnswer(4)));
    expect(old.keeper.getDiffers()).toBe(false);
  });

  test("item 21: \"Made with Scena\" switched off (the page's hideBadge) is the person's work: a change from the live page, the strip comes, and switched on again it goes; the live page's badge stays no part of it", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", live({ ...clone(PIA_PAGE), badge: true })));
    const { keeper } = started(account(3, clone(PIA_PAGE), "pia", live({ ...clone(PIA_PAGE), badge: true })), desk(), b);
    expect(keeper.getDiffers()).toBe(false);
    keeper.changed(desk({ ...clone(PIA_PAGE), hideBadge: true }));
    expect(keeper.getDiffers()).toBe(true);
    keeper.changed(desk(clone(PIA_PAGE)));
    expect(keeper.getDiffers()).toBe(false);
    // published with it off, on Pro (its badge off): the work with it off is that page; and, Pro ended, the line put back (badge on), still the same work
    for (const badge of [false, true]) {
      const off = started(account(3, { ...clone(PIA_PAGE), hideBadge: true }, "pia", live({ ...clone(PIA_PAGE), hideBadge: true, badge })), desk({ ...clone(PIA_PAGE), hideBadge: true }), fakeBrowser(() => okAnswer(4)));
      expect(off.keeper.getDiffers(), String(badge)).toBe(false);
    }
    // on Pro, the page live as a Publish on Pro would leave it: with the line off as chosen, the same; with the line put back when Pro
    // ended and its owner on Pro again, a change, until the next Publish ("the line goes again with the next Publish", sheet AE);
    // switched on in the studio then, the same; and Revert opens the live page as it is, with the line
    const proOff = started(account(3, { ...clone(PIA_PAGE), hideBadge: true }, "pia", live({ ...clone(PIA_PAGE), hideBadge: true, badge: false })), desk({ ...clone(PIA_PAGE), hideBadge: true }), fakeBrowser(() => okAnswer(4)), "opened", true);
    expect(proOff.keeper.getDiffers()).toBe(false);
    const back = fakeBrowser(() => okAnswer(4));
    back.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live({ ...clone(PIA_PAGE), hideBadge: true, badge: true }) });
    const proBack = started(account(3, { ...clone(PIA_PAGE), hideBadge: true }, "pia", live({ ...clone(PIA_PAGE), hideBadge: true, badge: true })), desk({ ...clone(PIA_PAGE), hideBadge: true }), back, "opened", true);
    expect(proBack.keeper.getDiffers()).toBe(true);
    expect(await proBack.keeper.revert(LIVE)).toBe("reverted");
    expect(proBack.studio.replaced.map((r) => r.work.page.hideBadge)).toEqual([undefined]);
    expect(proBack.keeper.getDiffers()).toBe(false);
  });

  test("Revert to last published opens the live page with the work's own badge: the live page's is the plan's, and no part of the work, nor of its export", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", live({ ...clone(PIA_PAGE), badge: true })));
    b.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live({ ...clone(PIA_PAGE), badge: true }) });
    const { keeper, studio } = started(account(3, edited("Typed since"), "pia", live({ ...clone(PIA_PAGE), badge: true })), desk(edited("Typed since")), b);
    expect(keeper.getDiffers()).toBe(true);
    expect(await keeper.revert(LIVE)).toBe("reverted");
    expect(studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.work.page.badge])).toEqual([[PIA_PAGE.links.newsletter!.title, false]]);
    expect(keeper.getDiffers()).toBe(false);
    // over work that is the live page but for the badge, there is nothing to go back to
    const same = fakeBrowser(() => okAnswer(4));
    same.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live({ ...clone(PIA_PAGE), badge: true }) });
    const s = started(account(3, clone(PIA_PAGE), "pia", live({ ...clone(PIA_PAGE), badge: true })), desk(), same);
    expect([await s.keeper.revert(LIVE), s.studio.replaced]).toEqual(["same", []]);
  });

  test("nothing differs from a page never published or taken down, nor on drawings of one's own, which are not the account's page", () => {
    for (const published of [DRAFT, { status: "unpublished" } as const]) {
      const { keeper } = started(account(3, clone(PIA_PAGE), "pia", published), desk(edited("Typed")), fakeBrowser(() => okAnswer(4)), "opened");
      keeper.changed(desk(edited("Typed more")));
      expect([keeper.getPublished(), keeper.getDiffers()]).toEqual([published, false]);
    }
    const { keeper } = started(account(3, clone(PIA_PAGE), "pia", live()), desk(), fakeBrowser(() => okAnswer(4)));
    keeper.changed({ scene: { ...clone(DESK_SCENE), license: "private" as const }, page: edited("On my drawings") });
    expect(keeper.getDiffers()).toBe(false);
  });

  test("a take-down is news of what is published, heard from the server's next answer though the status is the same: the check's, then the admin's for a reason, then none once allowed again; nothing differs meanwhile", async () => {
    const b = fakeBrowser(() => okAnswer(4, false, "pia", { status: "unpublished" }));
    const { keeper } = started(account(3, clone(PIA_PAGE), "pia", { status: "unpublished" }), desk(), b);
    const w = watch(keeper);
    const checked: Published = { status: "unpublished", down: { by: "check", at: PUBLISHED_AT, links: [{ slot: "shop", name: "Shop", url: "https://shop.example/sale" }] } };
    const held: Published = { status: "unpublished", down: { by: "admin", at: PUBLISHED_AT, reason: "phishing" } };
    for (const published of [checked, held, { status: "unpublished" } as const]) {
      const told = w.told();
      b.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published });
      await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
      await keeper.looked();
      expect([keeper.getPublished(), keeper.getDiffers(), w.told() > told], JSON.stringify(published)).toEqual([published, false, true]);
      // heard again, the same: no word to the listeners
      const once = w.told();
      await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
      await keeper.looked();
      expect(w.told()).toBe(once);
    }
  });

  test("a tab that has stopped saving to the account says nothing differs: the work open there is not the account's page; one from before a deploy still holds it", async () => {
    // The account's page is published, and this browser keeps a copy aside already: the account's
    // page does not open over the other work here, and saving stops ("held-aside").
    const held = started(account(3, clone(PIA_PAGE), "pia", live()), desk(edited("Other work here")), fakeBrowser(() => okAnswer(4)), "refused");
    expect(held.words()).toBe(WORDS["held-aside"]);
    held.keeper.changed(desk(edited("Other work here, and a letter")));
    expect(held.keeper.getDiffers()).toBe(false);
    // a tab from before the app was deployed again cannot save until it is reloaded, and what is open is the account's page
    const old = fakeBrowser(() => Promise.reject(new Error("the server does not know this action")));
    old.failAs("outdated");
    const o = started(account(3, clone(PIA_PAGE), "pia", live()), desk(), old);
    await edit(o.keeper, o.studio, "Typed before the reload");
    await vi.advanceTimersByTimeAsync(1650);
    expect([o.words(), o.keeper.getDiffers()]).toEqual([WORDS.outdated, true]);
    // signed out in place: it stops, and nothing differs any more
    o.keeper.stop();
    expect(o.keeper.getDiffers()).toBe(false);
  });

  test("what is published is taken in from every answer: a save's, a look's, a claim's; one heard writes nothing in this browser", async () => {
    const storage = new Map<string, string>();
    const b = fakeBrowser(() => okAnswer(4, false, "pia", live()), storage);
    b.claimWith(() => ({ ok: true, address: "pia", revision: 5, held: null, published: { status: "unpublished" } }));
    const { keeper, studio } = started(account(3, clone(PIA_PAGE), "pia", DRAFT), desk(), b);
    await edit(keeper, studio, "Typed");
    await vi.advanceTimersByTimeAsync(1650);
    expect([keeper.getPublished(), keeper.getDiffers()]).toEqual([live(), true]);
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    // another device points the page back: the tab hears it when it is looked at again, and writes
    // nothing over the record another tab of this browser has written since
    const record = JSON.stringify({ ...JSON.parse(storage.get(RECORD_KEY)!), local: canonical(edited("Typed in another tab")) });
    storage.set(RECORD_KEY, record);
    b.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: "pia", published: live(clone(PIA_PAGE), BEFORE) });
    await keeper.looked();
    expect(keeper.getPublished()).toEqual(live(clone(PIA_PAGE), BEFORE));
    expect(storage.get(RECORD_KEY)).toBe(record);
    await keeper.claim("pia-n");
    expect(keeper.getPublished()).toEqual({ status: "unpublished" });
    expect(keeper.getDiffers()).toBe(false);
  });

  test("unpublishing and pointing back take in what is published now, and move nothing of the autosave: an answer that changed nothing is no news of the draft", async () => {
    const storage = new Map<string, string>();
    const b = fakeBrowser(() => okAnswer(5, true, "pia", { status: "unpublished" }), storage);
    const { keeper, studio, words } = started(account(3, clone(PIA_PAGE), "pia", live()), desk(), b);
    const record = storage.get(RECORD_KEY);
    // another device unpublished already, and saved: this tab's Unpublish changes nothing
    b.publishWith(() => ({ ok: true, changed: false, published: { status: "unpublished" } }));
    expect(await keeper.unpublish()).toEqual({ ok: true, changed: false, published: { status: "unpublished" } });
    expect([keeper.getPublished(), words(), storage.get(RECORD_KEY)]).toEqual([{ status: "unpublished" }, WORDS.saved, record]);
    // typed after it: made from the revision this tab had, and said to replace the other device's save
    await edit(keeper, studio, "Typed after");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((s) => s.draft.base)).toEqual([3]);
    expect(studio.said.at(-1)).toEqual([NOTICES.replaced, ""]);
    // the version before, refused as moved: what is live now comes with it
    b.publishWith(() => ({ ok: false, reason: "moved", published: live(clone(PIA_PAGE), BEFORE) }));
    expect(await keeper.publishBefore(LIVE)).toMatchObject({ ok: false, reason: "moved" });
    expect(b.publishing).toEqual(["unpublish", `before ${LIVE}`]);
    expect(keeper.getPublished()).toEqual(live(clone(PIA_PAGE), BEFORE));
    // no answer at all may or may not have gone through, and changes nothing here; an answer that was an error is could not just now
    b.publishWith(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await keeper.unpublish()).toEqual({ ok: false, reason: "offline" });
    b.failAs("error");
    expect(await keeper.unpublish()).toEqual({ ok: false, reason: "unavailable" });
    expect(keeper.getPublished()).toEqual(live(clone(PIA_PAGE), BEFORE));
    // the session over: saving stops, as at a save
    b.publishWith(() => ({ ok: false, reason: "signed-out" }));
    await keeper.unpublish();
    expect(words()).toBe(WORDS["signed-out"]);
  });

  test("Publish: the work open goes to the account first, then the publish, with the revision the account took; the answer moves nothing of the autosave", async () => {
    const storage = new Map<string, string>();
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", DRAFT), storage);
    const { keeper, studio, words } = started(account(3, clone(PIA_PAGE), "pia", DRAFT), desk(), b);
    await edit(keeper, studio, "Typed just before Publish");
    // pressed inside the two seconds: the save goes now, and the publish is of what it saved
    b.publishWith(() => ({ ok: true, changed: true, published: live(edited("Typed just before Publish")) }));
    const answer = await keeper.publish();
    expect([answer.ok, b.sent.map((s) => s.draft.page.links.newsletter!.title), b.publishing]).toEqual([true, ["Typed just before Publish"], ["publish 4"]]);
    const record = storage.get(RECORD_KEY);
    expect([keeper.getPublished(), keeper.getDiffers(), words()]).toEqual([live(edited("Typed just before Publish")), false, WORDS.saved]);
    // a publish that changed nothing (another device published it a moment before, and has saved
    // since): the answer carries no draft revision, so the tab takes none, and its next save is
    // said to replace the other device's version
    b.publishWith(() => ({ ok: true, changed: false, published: live(edited("Typed just before Publish")) }));
    expect(await keeper.publish()).toMatchObject({ ok: true, changed: false });
    expect([b.publishing, storage.get(RECORD_KEY)]).toEqual([["publish 4", "publish 4"], record]);
    await edit(keeper, studio, "Typed after");
    await vi.advanceTimersByTimeAsync(1650);
    expect(b.sent.map((s) => s.draft.base)).toEqual([3, 4]);
  });

  test("Publish with work the account has not taken: no connection, or a draft refused, publishes nothing and says why; a draft saved elsewhere since is the server's moved", async () => {
    const b = fakeBrowser(() => Promise.reject(new TypeError("Failed to fetch")));
    const { keeper, studio } = started(account(3, clone(PIA_PAGE), "pia", DRAFT), desk(), b);
    await edit(keeper, studio, "Typed offline");
    expect(await keeper.publish()).toEqual({ ok: false, reason: "offline" });
    expect(b.publishing).toEqual([]);
    const refused = fakeBrowser(() => ({ ok: false, reason: "invalid", problems: ["links[\"newsletter\"].title: 61 characters, the limit is 60"] }));
    const r = started(account(3, clone(PIA_PAGE), "pia", DRAFT), desk(), refused);
    await edit(r.keeper, r.studio, "Typed and refused");
    expect(await r.keeper.publish()).toEqual({ ok: false, reason: "unsaved" });
    expect(refused.publishing).toEqual([]);
    const moved = fakeBrowser(() => okAnswer(4));
    moved.publishWith(() => ({ ok: false, reason: "moved", published: DRAFT }));
    const m = started(account(3, clone(PIA_PAGE), "pia", DRAFT), desk(), moved);
    expect(await m.keeper.publish()).toEqual({ ok: false, reason: "moved", published: DRAFT });
    expect(moved.publishing).toEqual(["publish 3"]);
  });

  test("Revert to last published asks the server what is live first, then opens it in place of the work, which is set aside; the autosave sends it", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", live()));
    b.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live() });
    const { keeper, studio, words } = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), b);
    expect(keeper.getDiffers()).toBe(true);
    expect(await keeper.revert(LIVE)).toBe("reverted");
    expect(b.looked).toHaveLength(1);
    expect(studio.replaced.map((r) => [r.work.page.links.newsletter!.title, r.why])).toEqual([[PIA_PAGE.links.newsletter!.title, REVERTED_ASIDE]]);
    expect(studio.aside()?.work.page.links.newsletter!.title).toBe("Typed since");
    expect(keeper.getDiffers()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.sent.map((s) => [s.draft.base, s.draft.page.links.newsletter!.title])).toEqual([[3, PIA_PAGE.links.newsletter!.title]]);
    expect(words()).toBe(WORDS.saved);
  });

  test("Revert to last published goes back only to the revision the person was shown, and over nothing that is that already", async () => {
    // published again from another device: the work stays, and the tab shows what is live now
    const again = fakeBrowser(() => okAnswer(4));
    again.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live(edited("Published elsewhere"), "11111111-0000-4000-8000-000000000004") });
    const a = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), again);
    expect(await a.keeper.revert(LIVE)).toBe("moved");
    expect([a.studio.replaced, a.keeper.getPublished()]).toEqual([[], live(edited("Published elsewhere"), "11111111-0000-4000-8000-000000000004")]);
    // the app rendered the page again since, in the night: another revision of the work the person was shown, and it goes back to it
    const night = fakeBrowser(() => okAnswer(4));
    night.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live(undefined, "11111111-0000-4000-8000-000000000004") });
    const n = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), night);
    expect([await n.keeper.revert(LIVE), n.studio.replaced.map((r) => r.work.page.links.newsletter!.title)]).toEqual(["reverted", [PIA_PAGE.links.newsletter!.title]]);
    // taken down from another device
    const down = fakeBrowser(() => okAnswer(4));
    down.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: { status: "unpublished" } });
    const d = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), down);
    expect([await d.keeper.revert(LIVE), d.studio.replaced]).toEqual(["not-published", []]);
    // another device published this very work: nothing to go back to, nothing set aside
    const same = fakeBrowser(() => okAnswer(4));
    same.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: "pia", published: live(edited("Typed since"), "11111111-0000-4000-8000-000000000004") });
    const s = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), same);
    expect([await s.keeper.revert("11111111-0000-4000-8000-000000000004"), s.studio.replaced, s.keeper.getDiffers()]).toEqual(["same", [], false]);
    // and that device's save is news, as when the tab is looked at again
    expect(s.words()).toBe(WORDS.behind);
    // no answer, or the session over: nothing opens
    const lost = fakeBrowser(() => okAnswer(4));
    lost.browser.revision = () => Promise.reject(new TypeError("Failed to fetch"));
    const l = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), lost);
    expect([await l.keeper.revert(LIVE), l.studio.replaced]).toEqual(["unavailable", []]);
    const out = fakeBrowser(() => okAnswer(4));
    out.answerRevision({ ok: false, reason: "signed-out" });
    const o = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), out);
    expect([await o.keeper.revert(LIVE), o.studio.replaced, o.words()]).toEqual(["signed-out", [], WORDS["signed-out"]]);
  });

  test("Revert to last published loses nothing: with a copy already kept aside the studio refuses, the work stays and the answer says why; a published page that would not open is not opened", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    b.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live() });
    const kept = started(account(3, edited("Typed since"), "pia", live()), desk(edited("Typed since")), b, "refused");
    expect(await kept.keeper.revert(LIVE)).toBe("refused");
    expect([kept.studio.now().page.links.newsletter!.title, kept.keeper.getDiffers()]).toEqual(["Typed since", true]);
    const broken = clone(PIA_PAGE) as any;
    broken.theme.palette = "no-such-palette";
    const odd = fakeBrowser(() => okAnswer(4));
    odd.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live(broken) });
    const u = started(account(3, edited("Typed since"), "pia", live(broken)), desk(edited("Typed since")), odd);
    expect([await u.keeper.revert(LIVE), u.studio.replaced]).toEqual(["unopenable", []]);
  });

  test("Revert to last published waits for a save on its way: its answer, and the server's after it, say what is live", async () => {
    let release: (a: SaveAnswer) => void = () => {};
    const b = fakeBrowser((_, n) => (n === 1 ? new Promise<SaveAnswer>((r) => { release = r; }) : okAnswer(5, false, "pia", live())));
    b.answerRevision({ ok: true, pageId: PAGE, revision: 4, address: "pia", published: live() });
    const { keeper, studio } = started(account(3, clone(PIA_PAGE), "pia", live()), desk(), b);
    await edit(keeper, studio, "On its way");
    await vi.advanceTimersByTimeAsync(1650);
    const reverting = keeper.revert(LIVE);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.looked).toEqual([]);
    release(okAnswer(4, false, "pia", live()));
    expect(await reverting).toBe("reverted");
    expect(b.looked).toHaveLength(1);
  });
});

describe("a newer version of the page's ready-made scene, in the autosave (docs/adr/0025-scene-versions.md)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const LIVE = "11111111-0000-4000-8000-000000000003";
  /** The page `page` live, as published on the desk's 1.0.0. */
  const live = (page: PageDocument = on("1.0.0")): Published => ({ status: "published", revision: LIVE, at: SAVED_AT, page: { ...page, badge: true }, before: null });
  /** This browser's record from before the change: the account took the work here, nothing unsent. */
  const tookBefore = (page: PageDocument = on("1.0.0")) => new Map([[RECORD_KEY, JSON.stringify({ pageId: PAGE, base: 3, local: canonical(page), sent: null, unsent: false })]]);

  test("the issue's case: work saved here before the change, moved onto the new version as the studio opened it, is the account's: Saved, nothing sent for the version alone, nothing asked, no strip; its next edit goes on the new version", async () => {
    const b = fakeBrowser((_, n) => okAnswer(3 + n, false, "pia", live()), tookBefore());
    const { keeper, studio, words } = started(account(3, on("1.0.0"), "pia", live()), desk(on(NOW)), b);
    await vi.advanceTimersByTimeAsync(5000);
    expect([words(), keeper.getKept(), keeper.getQuestion(), keeper.getDiffers(), b.sent, studio.replaced]).toEqual([WORDS.saved, true, null, false, [], []]);
    expect(b.browser.accountHas).toHaveBeenCalled();
    await edit(keeper, studio, "Biscotto's letters");
    expect(keeper.getDiffers()).toBe(true); // a change of the person's is one
    await vi.advanceTimersByTimeAsync(2000);
    expect(b.sent.map((s) => [s.draft.page.scene, s.draft.page.links.newsletter!.title, s.draft.base])).toEqual([[{ id: "desk", version: NOW }, "Biscotto's letters", 3]]);
    expect(words()).toBe(WORDS.saved);
  });

  test("the account's page saved before the change opens on a browser with nothing of the person's on the version this build ships, pinned to it: Saved, nothing sent", async () => {
    const b = fakeBrowser(() => okAnswer(4));
    const { keeper, studio, words } = started(account(3, on("1.0.0", edited("From the account"))), desk(edited("Nothing of the person's")), b, "opened");
    await vi.advanceTimersByTimeAsync(5000);
    expect(studio.replaced.map((r) => [r.work.page.scene, r.work.page.links.newsletter!.title])).toEqual([[{ id: "desk", version: NOW }, "From the account"]]);
    expect([words(), keeper.getQuestion(), b.sent]).toEqual([WORDS.saved, null, []]);
  });

  test("Revert to last published over work that is the live page but for the version: nothing to go back to; and the live page from before, opened, is pinned to the version this build ships", async () => {
    const same = fakeBrowser(() => okAnswer(4));
    same.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live() });
    const s = started(account(3, on(NOW), "pia", live()), desk(on(NOW)), same);
    expect([await s.keeper.revert(LIVE), s.studio.replaced]).toEqual(["same", []]);
    const typed = fakeBrowser(() => okAnswer(4, false, "pia", live()));
    typed.answerRevision({ ok: true, pageId: PAGE, revision: 3, address: "pia", published: live() });
    const t = started(account(3, on(NOW, edited("Typed since")), "pia", live()), desk(on(NOW, edited("Typed since"))), typed);
    expect(await t.keeper.revert(LIVE)).toBe("reverted");
    expect(t.studio.replaced.map((r) => [r.work.page.scene, r.work.page.links.newsletter!.title])).toEqual([[{ id: "desk", version: NOW }, PIA_PAGE.links.newsletter!.title]]);
  });
});

describe("the indicator's words", () => {
  test("only Saved says the work is in the account; every other state says where it is", () => {
    const all: SaveWords[] = [...Object.values(WORDS), { state: "refused", tone: "warn", short: "Not saved", tip: REFUSED_LEAD }];
    for (const w of all) {
      const claims = /^saved\b/i.test(w.short) && !/browser/i.test(w.short) || /saved to your account\.?$/i.test(w.tip) && !/not saved/i.test(w.tip);
      expect(claims, w.state).toBe(w.state === "saved");
      if (w.state !== "saved" && w.state !== "saving") expect(w.tip, w.state).toMatch(/browser|reload/i);
    }
    expect(WORDS.offline.short).toBe("Offline, retrying");
    expect(WORDS.saving.short).toBe("Saving…");
    expect(WORDS.saved.short).toBe("Saved");
  });
});
