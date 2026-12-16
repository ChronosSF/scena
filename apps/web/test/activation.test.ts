// The activation steps (docs/adr/0010-try-before-sign-up.md): what the server actions decide
// (activation/note.ts), the browser's part (activation/visitor.ts), and what /admin's funnel says
// (activation/funnel.ts), each with stand-ins for the session, the database and the browser. The
// real ones meet in tools/try-checks.ts, and the queries in packages/db/test.
import { afterEach, describe, expect, test, vi } from "vitest";
import { noteStep, type Activation, type Database, type Result } from "@scena/db";
import type { StepAnswer } from "../activation/answer.ts";
import { GATE, RANGES, WORDS, duration, funnelView, pc, percent, rangeOf, reaches } from "../activation/funnel.ts";
import { signInStep, visitStep, type StepQueries } from "../activation/note.ts";
import { CHANGED_KEY, HIDDEN_KEY, VISITOR_KEY, Visitor, type VisitorBrowser } from "../activation/visitor.ts";
import { OTHER, USER, signedIn, untouchable } from "./stand-ins.ts";

const BROWSER = "6f9619ff-8b86-4d01-b42d-00c04fc964ff";

/** Queries that record what they were asked, and answer as told. */
function queries(over: Partial<StepQueries> = {}) {
  const asked: string[] = [];
  const q: StepQueries = {
    who: async () => signedIn,
    note: async (input) => { asked.push(`${input.visitor} ${input.step} ${input.userId}`); return { ok: true, noted: true }; },
    ...over,
  };
  return { q, asked };
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("what the server decides (activation/note.ts)", () => {
  test("the first two steps, and an arrival by a page's badge, are anyone's: no session is read, and the row names no account", async () => {
    const { q, asked } = queries({ who: async () => { throw new Error("the session was read"); } });
    for (const step of ["opened", "changed", "arrived"] as const) expect(await visitStep(q, { visitor: BROWSER, step, userId: OTHER })).toEqual({ ok: true });
    expect(asked).toEqual([`${BROWSER} opened null`, `${BROWSER} changed null`, `${BROWSER} arrived null`]);
  });

  test("anything else sent for them is refused before the database is asked: a sign-in, a publish, another step, or no id", async () => {
    const q = { note: async (): Promise<never> => { throw new Error("the database was asked"); } };
    for (const sent of [{ visitor: BROWSER, step: "signed-in" }, { visitor: BROWSER, step: "published" }, { visitor: BROWSER, step: "Opened" }, { visitor: 7, step: "opened" }, { step: "opened" }, null, "opened", [BROWSER, "opened"]]) {
      expect(await visitStep(q, sent), JSON.stringify(sent)).toEqual({ ok: false, reason: "invalid" });
    }
    // and an id that is not one is the database package's to refuse, before it asks the database
    const db = untouchable<Database>("the database");
    expect(await visitStep({ note: (input) => noteStep(db, input) }, { visitor: "not-a-uuid", step: "opened" })).toEqual({ ok: false, reason: "invalid" });
  });

  test("a sign-in reads the session first: without one nothing sent is read and nothing written; with one, the row names the session's account and no other", async () => {
    const sent = untouchable<object>("what was sent");
    for (const reason of ["signed-out", "unavailable"] as const) {
      expect(await signInStep({ who: async () => ({ ok: false, reason }), note: async () => { throw new Error("written"); } }, sent)).toEqual({ ok: false, reason });
    }
    const { q, asked } = queries();
    expect(await signInStep(q, { visitor: BROWSER, userId: OTHER, step: "published" })).toEqual({ ok: true });
    expect(asked).toEqual([`${BROWSER} signed-in ${USER}`]);
  });

  test("a step the browser had already is recorded as far as it knows; a database that fails, or an account gone, is could-not-just-now, logged without what was sent", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await visitStep({ note: async () => ({ ok: true, noted: false }) }, { visitor: BROWSER, step: "opened" })).toEqual({ ok: true });
    const failed = Object.assign(new Error(`Failed query: insert into "activation_steps"\nparams: ${BROWSER},opened`), { name: "DrizzleQueryError", cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    expect(await visitStep({ note: async () => { throw failed; } }, { visitor: BROWSER, step: "opened" })).toEqual({ ok: false, reason: "unavailable" });
    const gone = queries({ note: async (): Promise<Result<{ noted: boolean }>> => ({ ok: false, reason: "not-found", problems: ["There is no such account."] }) }).q;
    expect(await signInStep(gone, { visitor: BROWSER })).toEqual({ ok: false, reason: "unavailable" });
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines).toEqual([expect.stringContaining("ECONNREFUSED"), expect.stringContaining("not-found")]);
    expect(lines[0]).not.toContain(BROWSER);
  });
});

/** A browser: storage that can refuse, a session, a lock that makes callers take turns, and the server's two actions. */
function fakeBrowser(over: Partial<VisitorBrowser> = {}, local = new Map<string, string>(), session = new Map<string, string>()) {
  const sent: string[] = [];
  let ids = 0, held: Promise<unknown> = Promise.resolve(), locked = false;
  let answer: StepAnswer | "throw" = { ok: true };
  const reply = async (what: string): Promise<StepAnswer> => {
    sent.push(what);
    if (answer === "throw") throw new TypeError("Failed to fetch");
    return answer;
  };
  const browser: VisitorBrowser = {
    storage: { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => { local.set(k, v); }, removeItem: (k) => { local.delete(k); } },
    session: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => { session.set(k, v); } },
    // Tabs are processes of their own: between one tab's read and its write another may read, and
    // only the browser's lock keeps that out. This one takes turns, and an id made outside it fails.
    alone: <T>(fn: () => T): Promise<T> => { const run = held.then(() => { locked = true; try { return fn(); } finally { locked = false; } }); held = run.catch(() => {}); return run; },
    newId: () => { if (!locked) throw new Error("an id made outside the browser's lock"); return `00000000-0000-4000-8000-00000000000${++ids}`; },
    now: () => 1_795_900_000_000,
    visit: (s) => reply(`${s.visitor} ${s.step}`),
    signedIn: (s) => reply(`${s.visitor} signed-in`),
    ...over,
  };
  return { browser, sent, local, session, answerWith: (a: StepAnswer | "throw") => { answer = a; } };
}
const ID1 = "00000000-0000-4000-8000-000000000001";

describe("the browser's part (Visitor)", () => {
  test("the studio's first opening is sent with an id made here and kept; opened again, nothing is sent", async () => {
    const b = fakeBrowser();
    await new Visitor(b.browser).opened(false);
    expect(b.sent).toEqual([`${ID1} opened`]);
    expect(JSON.parse(b.local.get(VISITOR_KEY)!)).toEqual({ id: ID1, noted: ["opened"] });
    await new Visitor(b.browser).opened(false);
    expect(b.sent).toHaveLength(1);
  });

  test("an arrival by a page's badge is sent once for the browser, with the id the studio goes on to use; arrived again, or in another tab, nothing is sent", async () => {
    const b = fakeBrowser();
    await new Visitor(b.browser).arrived();
    await new Visitor(b.browser).arrived();
    await new Visitor(b.browser).opened(false);
    expect(b.sent).toEqual([`${ID1} arrived`, `${ID1} opened`]);
    expect(JSON.parse(b.local.get(VISITOR_KEY)!)).toEqual({ id: ID1, noted: ["arrived", "opened"] });
    // one with no answer goes again at the next arrival
    const lost = fakeBrowser();
    lost.answerWith("throw");
    await new Visitor(lost.browser).arrived();
    lost.answerWith({ ok: true });
    await new Visitor(lost.browser).arrived();
    expect(lost.sent).toEqual([`${ID1} arrived`, `${ID1} arrived`]);
    expect(JSON.parse(lost.local.get(VISITOR_KEY)!).noted).toEqual(["arrived"]);
  });

  test("two tabs opened at once make one id between them, and the server is asked twice at most for one step, which it records once", async () => {
    const b = fakeBrowser();
    await Promise.all([new Visitor(b.browser).opened(false), new Visitor(b.browser).opened(false)]);
    expect(new Set(b.sent)).toEqual(new Set([`${ID1} opened`]));
    expect(JSON.parse(b.local.get(VISITOR_KEY)!).id).toBe(ID1);
  });

  test("a browser that keeps nothing (storage refused) sends nothing and fails nothing: an id it could not keep would be a new visit at every load", async () => {
    const refuse = () => { throw new Error("SecurityError"); };
    const refusing = { getItem: refuse, setItem: refuse, removeItem: refuse };
    for (const storage of [null, refusing]) {
      const b = fakeBrowser({ storage, session: storage });
      const v = new Visitor(b.browser);
      await v.opened(true);
      v.changed();
      await vi.waitFor(() => expect(v.getChanged()).toBe(true));
      expect(b.sent).toEqual([]);
      // the bar still comes after the change, and the X still hides it, for this page
      v.hide();
      expect(v.getHidden()).toBe(true);
    }
  });

  test("the first change is sent once; each change notes when the work here last changed; the bar is due from the first, and hidden for this visit by the X", async () => {
    let now = 1000;
    const b = fakeBrowser({ now: () => now });
    const v = new Visitor(b.browser);
    let told = 0;
    v.subscribe(() => { told++; });
    expect([v.getChanged(), v.changedHere()]).toEqual([false, null]);
    v.changed();
    now = 2000;
    v.changed();
    await vi.waitFor(() => expect(b.sent).toEqual([`${ID1} changed`]));
    expect([v.getChanged(), v.changedHere(), b.local.get(CHANGED_KEY), told]).toEqual([true, 2000, "2000", 1]);
    v.hide();
    expect([v.getHidden(), b.session.get(HIDDEN_KEY), told]).toEqual([true, "1", 2]);
    // the next page of this visit: still hidden; the next visit (a new session): due again
    expect(new Visitor(b.browser).getHidden()).toBe(true);
    expect(new Visitor(fakeBrowser({}, b.local).browser).getHidden()).toBe(false);
    expect(new Visitor(fakeBrowser({}, b.local).browser).getChanged()).toBe(true);
  });

  test("once the account has the work here, the change time goes and the strip is not due, signed out in this tab or a later one, until the next change, whose time the question then has", async () => {
    let now = 1000;
    const b = fakeBrowser({ now: () => now });
    const v = new Visitor(b.browser);
    let told = 0;
    v.subscribe(() => { told++; });
    v.changed();
    expect([v.getChanged(), told]).toEqual([true, 1]);
    v.accountHas();
    expect([v.getChanged(), v.changedHere(), b.local.has(CHANGED_KEY), told]).toEqual([false, null, false, 2]);
    v.accountHas(); // nothing to say twice
    expect(told).toBe(2);
    // a later visit to the same browser, signed out, with the work the account has: no strip
    const later = new Visitor(fakeBrowser({}, b.local).browser);
    expect(later.getChanged()).toBe(false);
    // and the next change, signed out, is due again with its own time
    now = 5000;
    later.changed();
    expect([later.getChanged(), later.changedHere(), b.local.get(CHANGED_KEY)]).toEqual([true, 1795900000000, "1795900000000"]);
  });

  test("a step with no answer, or refused for now, goes again at the next opening, the first change with it; the sign-in when someone is signed in", async () => {
    const local = new Map<string, string>();
    const first = fakeBrowser({}, local);
    first.answerWith("throw");
    const v = new Visitor(first.browser);
    await v.opened(false);
    v.changed();
    await vi.waitFor(() => expect(first.sent).toHaveLength(2));
    // a step sent once per page: no answer is not asked again at every change
    v.changed();
    expect(first.sent).toHaveLength(2);
    const next = fakeBrowser({}, local);
    next.answerWith({ ok: false, reason: "signed-out" });
    await new Visitor(next.browser).opened(true);
    expect(next.sent).toEqual([`${ID1} opened`, `${ID1} changed`, `${ID1} signed-in`]);
    const third = fakeBrowser({}, local);
    await new Visitor(third.browser).opened(true);
    await new Visitor(third.browser).opened(true);
    expect(third.sent).toEqual([`${ID1} opened`, `${ID1} changed`, `${ID1} signed-in`]);
    expect(JSON.parse(local.get(VISITOR_KEY)!).noted).toEqual(["opened", "changed", "signed-in"]);
  });

  test("a kept record that is not one reads as none: a new id is made and kept", async () => {
    const b = fakeBrowser({}, new Map([[VISITOR_KEY, JSON.stringify({ id: "not-a-uuid", noted: ["opened"] })]]));
    await new Visitor(b.browser).opened(false);
    expect(b.sent).toEqual([`${ID1} opened`]);
  });
});

const numbers = (over: Partial<Activation> = {}): Activation => ({ visits: { opened: 0, changed: 0, signedIn: 0, published: 0 }, signUps: 0, published: 0, medianToPublish: null, ...over });

describe("what /admin's funnel says (activation/funnel.ts)", () => {
  test("with nothing recorded, and with nothing published: counts of 0, no share of nothing, no NaN, empty bars, and facts that say there is nothing to go by", () => {
    const empty = funnelView(numbers());
    expect(empty.rows).toEqual(WORDS.steps.map((label) => ({ label, count: 0, share: null, width: 0 })));
    expect(empty.facts.map((f) => [f.value, f.target, f.met])).toEqual([[WORDS.none, WORDS.shareNone, null], [WORDS.none, WORDS.timeNone, null]]);
    // as until publishing is built: sign-ups and no publish
    const unpublished = funnelView(numbers({ visits: { opened: 12, changed: 9, signedIn: 4, published: 0 }, signUps: 4 }));
    expect(unpublished.rows.map((r) => [r.count, r.share, Math.round(r.width)])).toEqual([[12, null, 100], [9, "75% of visits", 75], [4, "44% of drafts", 33], [0, "0% of sign-ins", 0]]);
    expect(unpublished.facts.map((f) => [f.value, f.met])).toEqual([["0%", false], [WORDS.none, null]]);
    expect(JSON.stringify([empty, unpublished])).not.toMatch(/NaN|Infinity/);
  });

  test("the design's numbers, with each share of the step before, and the facts against Gate 1's targets", () => {
    const v = funnelView(numbers({ visits: { opened: 412, changed: 268, signedIn: 121, published: 74 }, signUps: 121, published: 74, medianToPublish: 17 * 60 }));
    expect(v.rows.map((r) => [r.label, r.count, r.share, Math.round(r.width)])).toEqual([
      ["Opened the studio", 412, null, 100], ["Changed something", 268, "65% of visits", 65], ["Signed in", 121, "45% of drafts", 29], ["Published", 74, "61% of sign-ins", 18]]);
    expect(v.facts).toEqual([
      { title: "Sign-ups that publish", value: "61%", target: "Gate 1 asks for 60% or more", met: true },
      { title: "Median time, first visit to publish", value: "17 min", target: "Gate 1 asks for under 15 minutes", met: false }]);
    expect([GATE.share, GATE.minutes]).toEqual([0.6, 15]);
  });

  test("the share is judged as it is shown, as every share on /admin is (reaches): 179 of 300 (59.67%) shows \"60%\" and is met; 177 of 300 shows \"59%\" and is missed; its target written as \"Pages and Pro\" writes theirs (pc)", () => {
    const at = (published: number) => funnelView(numbers({ signUps: 300, published })).facts[0];
    expect([at(179), at(177), at(180)].map((f) => [f.value, f.met])).toEqual([["60%", true], ["59%", false], ["60%", true]]);
    expect([reaches(179, 300, GATE.share), reaches(118, 300, 0.4), reaches(119, 300, 0.4)]).toEqual([true, false, true]);
    expect([pc(GATE.share), pc(0.05), WORDS.shareTarget]).toEqual(["60%", "5%", "Gate 1 asks for 60% or more"]);
  });

  test("a bar is never wider than its track, and a share above nothing never reads as 0", () => {
    const odd = funnelView(numbers({ visits: { opened: 3, changed: 5, signedIn: 1, published: 1 } }));
    expect(odd.rows.every((r) => r.width >= 0 && r.width <= 100)).toBe(true);
    expect([percent(1, 300), percent(0, 300), percent(1, 2), percent(2, 3)]).toEqual(["<1%", "0%", "50%", "67%"]);
  });

  test("a time to publish in plain words, and the range from the address by equality, 30 days otherwise", () => {
    expect([20, 59 * 60, 61 * 60, 125 * 60, 47 * 3600, 3 * 86_400].map(duration)).toEqual(["under a minute", "59 min", "1 h 1 min", "2 h 5 min", "47 h", "3 days"]);
    expect(RANGES.map((d) => rangeOf(String(d)))).toEqual([7, 30, 90]);
    for (const asked of [undefined, "", "365", "7 ", " 7", "07", ["7"], "7.0", "-7"]) expect(rangeOf(asked), JSON.stringify(asked)).toBe(30);
  });
});
