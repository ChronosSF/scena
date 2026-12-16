// A domain of the owner's own (item 22, sheet AF; docs/adr/0023-domains.md): the name's rule, without
// a database; the states the account page shows, from what Cloudflare last said; connecting, checking,
// removing and the 14 days after Pro, each decision of domains/domains.ts against the local stand-in
// for Cloudflare's custom hostnames and KV (tools/outside.ts), on the client the server uses
// (domains/cloudflare.ts), with a page and its domains' rows kept as packages/db keeps them, by its
// rules, on a clock the test moves (packages/db/test/domains.test.ts holds the database to the same
// rules); the configuration; the emails to the letter.
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { seenAs, type AtTheEdge, type Domain, type Page, type Subscription, type TellEdge } from "@scena/db";
import { hostKey } from "@scena/edge/contract";
import { HANDLE_HOLD_DAYS } from "@scena/scene";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { planOf, planShown, proEndedAt, type Plan } from "../account/plan.ts";
import { domainEndsEmail, paymentFailedEmail, PLAN } from "../billing/messages.ts";
import { customHostnamesOf, type CustomHostnames } from "../domains/cloudflare.ts";
import { checkFor, connectFor, domainFollows, domainFor, domainsNightly, letGo, removeFor, seenNow, CHECKED_WITHIN_MS, LIVE_READ_MS, type DomainQueries, type NightlyQueries } from "../domains/domains.ts";
import { dayOf } from "../drafts/messages.ts";
import { DOMAIN, KEPT_DAYS, NOT_FOUND_DAYS } from "../domains/messages.ts";
import { domainIn, labelsOf, partsOf } from "../domains/name.ts";
import { domainShown, stateOf } from "../domains/shown.ts";
import { readDomainsConfig, readPublishConfig } from "../publishing/config.ts";
import { pointersOf } from "../publishing/edge.ts";
import { outsideOf, type Email, type Outside } from "../publishing/outside.ts";
import { PAGE, USER, OTHER, pageRow } from "./stand-ins.ts";

const DAY = 86_400_000;
/** The day the tests' Pro ends, 19 December 2026 at 10:00 UTC, as sheet AF writes it. */
const T0 = Date.UTC(2026, 11, 19, 10);
const OWN = ["scena.example", "app.scena.example", "domains.scena.example"];
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => { vi.restoreAllMocks(); });

let stand: StandIns, mem: ReturnType<typeof memoryStore>, outside: Outside, api: CustomHostnames;
beforeAll(async () => {
  mem = memoryStore();
  stand = await startOutside(mem.store);
  const p = readPublishConfig(stand.env), d = readDomainsConfig(stand.env);
  if (!p?.ok || !d?.ok) throw new Error("the stand-ins' configuration is not one");
  outside = outsideOf(p.config);
  api = customHostnamesOf(d.config);
});
afterAll(async () => { await stand.close(); });
/** Every stand-in well again: its `fail` is the server's own, so emptied, not replaced. */
const heal = () => { for (const k of Object.keys(stand.fail) as (keyof StandIns["fail"])[]) delete stand.fail[k]; };
afterEach(heal);

describe("the name's rule (domains/name.ts), without a database", () => {
  const read = (typed: string) => domainIn(typed, OWN);
  test("a domain name: trimmed and lowercased, letters, digits and hyphens in labels between dots, two at least", () => {
    expect(read("  Links.YourName.com ")).toEqual({ ok: true, hostname: "links.yourname.com" });
    expect(read("yourname.com")).toEqual({ ok: true, hostname: "yourname.com" });
    expect(read("www.your-name.co.uk")).toEqual({ ok: true, hostname: "www.your-name.co.uk" });
    expect(read(`${"a".repeat(63)}.com`)).toEqual({ ok: true, hostname: `${"a".repeat(63)}.com` });
  });
  test("refused, each with the sheet's sentence: a scheme, a path, a port, an address in brackets, an IP address, a wildcard, one label alone, a label too long, a name too long, anything but letters, digits and hyphens, a hyphen at a label's edge, an empty label, an ending nobody can register", () => {
    const refused = ["https://links.yourname.com", "links.yourname.com/", "links.yourname.com/pia", "links.yourname.com:443", "[::1]", "[2001:db8::1]", "127.0.0.1", "10.0.0.256", "1.2.3",
      "*.yourname.com", "localhost", "links", "", "   ", `${"a".repeat(64)}.com`, `${"a.".repeat(127)}com`, "links_.yourname.com", "_dmarc.yourname.com", "links yourname.com", "pia@yourname.com",
      "-links.yourname.com", "links-.yourname.com", "links..yourname.com", ".yourname.com", "links.yourname.com.", "pia.test", "pia.example", "x.invalid", "a.localhost",
      "pia.example.com", "example.net", "www.example.org", "links.yourname.c%6fm", "links.yourname.com?x", "links.yourname.com#x", "links\\yourname.com", "links.yourname.com\u0000"];
    for (const typed of refused) expect(read(typed), typed).toEqual({ ok: false, why: "invalid" });
    expect(DOMAIN.invalid).toBe("That is not a domain name. One looks like links.yourname.com.");
  });
  test("a name with a letter that is not ASCII is taken as its punycode form, as DNS and a URL's hostname have it; one with none is refused", () => {
    expect(read("links.café.com")).toEqual({ ok: true, hostname: "links.xn--caf-dma.com" });
    expect(read("ПИЯ.рф")).toEqual({ ok: true, hostname: "xn--h1an3c.xn--p1ai" });
    // a look-alike is its punycode, never the name it looks like
    expect(read("links.yоurname.com")).toEqual({ ok: true, hostname: "links.xn--yurname-9ig.com" });
    // a letter that maps to a URL's own sign, or a name that is an address once mapped, is none
    for (const typed of ["links／yourname.com", "１２７.０.０.１", "links.yourname.com​/", "­"]) expect(read(typed), typed).toEqual({ ok: false, why: "invalid" });
  });
  test("Scena's own names, and anything under one, label by label: \"That is one of Scena's own addresses.\"; a name that only ends in the same letters is not", () => {
    const own = ["scena.app", "app.scena.app", "domains.scena.app"];
    for (const typed of ["scena.app", "SCENA.app", "www.scena.app", "app.scena.app", "x.domains.scena.app"]) expect(domainIn(typed, own), typed).toEqual({ ok: false, why: "ours" });
    expect(domainIn("myscena.app", own)).toEqual({ ok: true, hostname: "myscena.app" });
    expect(DOMAIN.ours).toBe("That is one of Scena's own addresses.");
  });
  test("read a character at a time: a long run of what an expression could take two ways is refused at once", () => {
    for (const long of ["a.".repeat(500_000), "-".repeat(1_000_000), `${"a".repeat(1_000_000)}!`]) {
      const from = performance.now();
      expect(domainIn(long, OWN)).toEqual({ ok: false, why: "invalid" });
      expect(labelsOf(long)).toBeNull();
      expect(performance.now() - from).toBeLessThan(200);
    }
  });
  test("the record's note, from the name alone: its first part, the bare domain and its www. name; a bare domain has no first part", () => {
    expect(partsOf("links.yourname.com")).toEqual({ first: "links", bare: "yourname.com", www: "www.yourname.com" });
    expect(DOMAIN.note(partsOf("links.yourname.com"))).toBe("Some providers ask for the name without your domain: links. A bare domain (yourname.com) works only where the provider can point it at a name; if yours cannot, connect www.yourname.com.");
    expect(DOMAIN.note(partsOf("yourname.com"))).toBe("A bare domain (yourname.com) works only where the provider can point it at a name; if yours cannot, connect www.yourname.com.");
  });
});

describe("the configuration (publishing/config.ts, readDomainsConfig)", () => {
  test("none of the three: no domains; some, or a wrong one: what is wrong, by its name and never its value; all three: the zone's custom hostnames at Cloudflare's API, with the token and the target", () => {
    expect(readDomainsConfig({})).toBeNull();
    const half = readDomainsConfig({ SCENA_DOMAINS_API_TOKEN: "made-up-1" });
    expect(half).toEqual({ ok: false, problems: ["SCENA_CLOUDFLARE_ZONE_ID is not set", "SCENA_DOMAINS_TARGET is not set"] });
    const wrong = readDomainsConfig({ SCENA_CLOUDFLARE_ZONE_ID: "zone/1", SCENA_DOMAINS_API_TOKEN: "made-up-1", SCENA_DOMAINS_TARGET: "https://domains.scena.example" });
    expect(wrong).toEqual({ ok: false, problems: ["SCENA_CLOUDFLARE_ZONE_ID has characters an id or a bucket name does not", "SCENA_DOMAINS_TARGET must be a hostname, such as domains.scena.example"] });
    expect(JSON.stringify(wrong)).not.toContain("made-up-1");
    expect(readDomainsConfig({ SCENA_CLOUDFLARE_ZONE_ID: "zone1", SCENA_DOMAINS_API_TOKEN: "made-up-1", SCENA_DOMAINS_TARGET: "Domains.Scena.example" }))
      .toEqual({ ok: true, config: { url: "https://api.cloudflare.com/client/v4/zones/zone1/custom_hostnames", token: "made-up-1", target: "domains.scena.example" } });
  });
});

/** A domain's row as packages/db keeps it. */
const row = (over: Partial<Domain> = {}): Domain => ({
  hostname: "links.yourname.com", pageId: PAGE, cloudflareId: "cf-1", status: "pending", sslStatus: "pending_validation", checkedAt: new Date(T0), connectedAt: new Date(T0),
  liveSince: null, disconnectAt: null, heldUntil: null, ...over,
});

describe("the states (domains/shown.ts): what Cloudflare last said, the plan and the clock", () => {
  const PRO = { pro: true, owing: false }, FREE = { pro: false, owing: false };
  test("Cloudflare's two words, one reading (packages/db, seenAs): both active, live; the name found and the certificate not, found; moved or deleted, gone; blocked, refused; any other, waiting", () => {
    expect([["active", "active"], ["active_redeploying", "active"], ["active", "pending_validation"], ["active", "validation_timed_out"], ["moved", "active"], ["deleted", null], ["pending_deletion", "active"],
      ["blocked", "active"], ["pending_blocked", null], ["pending", "pending_validation"], ["test_pending", null], ["something new", "active"], [null, null]].map(([s, ssl]) => seenAs(s ?? null, ssl ?? null)))
      .toEqual(["live", "live", "found", "found", "gone", "gone", "gone", "refused", "refused", "waiting", "waiting", "waiting", "waiting"]);
  });
  test("connected: waiting for the record, not found once two days have passed (and live when the record comes later), almost ready, live, not connected once it was live and is not, refused", () => {
    const at = (over: Partial<Domain>, now = T0) => stateOf(row(over), now);
    expect(at({})).toBe("waiting");
    expect(at({}, T0 + NOT_FOUND_DAYS * DAY - 1)).toBe("waiting");
    expect(at({}, T0 + NOT_FOUND_DAYS * DAY)).toBe("notFound");
    expect(at({ status: "active", sslStatus: "active" }, T0 + 5 * DAY)).toBe("live");
    expect(at({ status: "active" })).toBe("almost");
    expect(at({ status: "moved", sslStatus: "active", liveSince: new Date(T0) })).toBe("gone");
    expect(at({ status: "pending", liveSince: new Date(T0) })).toBe("gone");
    expect(at({ status: "moved" })).toBe("waiting");
    expect(at({ status: "blocked" })).toBe("refused");
  });
  test("the section: on Pro the field, or the domain's state; Pro ended, its 14 days, with the way back to Pro; disconnected and held, \"Connect again\" on Pro; nothing on Free, nor for a domain its owner removed", () => {
    expect(domainShown([], PRO, T0)).toEqual({ kind: "empty" });
    expect(domainShown([], FREE, T0)).toBeNull();
    const live = row({ status: "active", sslStatus: "active", liveSince: new Date(T0) });
    expect(domainShown([live], PRO, T0)).toEqual({ kind: "connected", state: "live", domain: live });
    // Pro ended: the day set, 14 days on
    const ending = { ...live, disconnectAt: new Date(T0 + KEPT_DAYS * DAY) };
    expect(domainShown([ending], FREE, T0 + DAY)).toEqual({ kind: "ending", state: "live", domain: ending, ended: new Date(T0), until: new Date(T0 + KEPT_DAYS * DAY), owing: false });
    expect(domainShown([ending], { pro: false, owing: true }, T0 + DAY)).toMatchObject({ kind: "ending", owing: true });
    // on Pro again, a day not yet cleared says nothing
    expect(domainShown([ending], PRO, T0 + DAY)).toEqual({ kind: "connected", state: "live", domain: ending });
    // disconnected by the job (its day kept), held 30 days from then
    const off = { ...ending, heldUntil: new Date(T0 + (KEPT_DAYS + HANDLE_HOLD_DAYS) * DAY) };
    expect(domainShown([off], FREE, T0 + (KEPT_DAYS + 1) * DAY)).toEqual({ kind: "disconnected", domain: off, on: new Date(T0 + KEPT_DAYS * DAY), until: off.heldUntil, again: false, owing: false });
    expect(domainShown([off], PRO, T0 + (KEPT_DAYS + 1) * DAY)).toMatchObject({ kind: "disconnected", again: true });
    // the hold over, or removed by its owner (no day): the field on Pro, nothing on Free
    expect(domainShown([off], PRO, off.heldUntil!.getTime())).toEqual({ kind: "empty" });
    const removed = { ...live, heldUntil: new Date(T0 + HANDLE_HOLD_DAYS * DAY) };
    expect([domainShown([removed], PRO, T0 + DAY), domainShown([removed], FREE, T0 + DAY)]).toEqual([{ kind: "empty" }, null]);
    // connected beside one it holds: the connected one
    expect(domainShown([removed, row({ hostname: "www.yourname.com" })], PRO, T0)).toMatchObject({ kind: "connected", domain: { hostname: "www.yourname.com" } });
  });
});

/**
 * A world of one page, Pia's (and Bob's beside it), its domains' rows kept as packages/db keeps them,
 * by its rules (connectDomain, noteDomainSeen, releaseDomain, setDisconnectDay, clearDisconnectDay,
 * endDomainHolds), each "transaction" undone when what it tells the edge throws; the stand-ins'
 * Cloudflare and KV; a clock the test moves; and the plan, the mail and the log.
 */
function world(start = T0) {
  let now = start, plan: Plan | null = "pro", turns = 10;
  const pages = new Map<string, Page>([[PAGE, pageRow({ handle: "pia", status: "published", publishedRevisionId: "22222222-0000-4000-8000-000000000003" })], [OTHER, pageRow({ id: OTHER, userId: OTHER, handle: "bob" })]]);
  const rows = new Map<string, Domain>(), audit: string[] = [], mail: Email[] = [];
  const pageOfUser = (userId: string) => [...pages.values()].find((p) => p.userId === userId) ?? null;
  const asEdge = (p: Page): AtTheEdge => ({ id: p.id, handle: p.handle, previousHandle: p.previousHandle, handleChangedAt: p.handleChangedAt, domain: p.domain, status: p.status, publishedRevisionId: p.publishedRevisionId });
  /** One transaction: its writes, undone when it throws. */
  const tx = async <T>(work: () => Promise<T>): Promise<T> => {
    const before = { pages: new Map([...pages].map(([k, v]) => [k, { ...v }])), rows: new Map([...rows].map(([k, v]) => [k, { ...v }])), audit: audit.length };
    try { return await work(); } catch (e) {
      pages.clear(); for (const [k, v] of before.pages) pages.set(k, v);
      rows.clear(); for (const [k, v] of before.rows) rows.set(k, v);
      audit.length = before.audit;
      throw e;
    }
  };
  const q: NightlyQueries & DomainQueries = {
    who: async () => ({ ok: true, account: { id: USER } }),
    plan: async () => plan ?? "free",
    pageOf: async (userId) => { const p = pageOfUser(userId); return p && { ...p }; },
    pageById: async (id) => { const p = pages.get(id); return p ? asEdge(p) : null; },
    named: async (hostname) => (rows.get(hostname) ? { ...rows.get(hostname)! } : null),
    rows: async (pageId) => [...rows.values()].filter((r) => r.pageId === pageId).map((r) => ({ ...r })),
    connect: (input, tell) => tx(async () => {
      const page = pages.get(input.pageId)!;
      if (page.domain !== null) return { ok: false, reason: "exists", problems: ["exists"] };
      const had = rows.get(input.hostname);
      if (had && had.pageId !== page.id && (had.heldUntil === null || had.heldUntil.getTime() > now)) return { ok: false, reason: "taken", problems: ["taken"] };
      const r: Domain = { hostname: input.hostname, pageId: page.id, ...input.at, checkedAt: new Date(now), connectedAt: new Date(now), liveSince: null, disconnectAt: null, heldUntil: null };
      rows.set(input.hostname, r);
      page.domain = input.hostname;
      audit.push("domain.connect");
      await tell(asEdge(page));
      return { ok: true, domain: { ...r } };
    }),
    seen: async (seen) => {
      const r = rows.get(seen.hostname);
      if (!r || r.cloudflareId !== seen.cloudflareId || r.heldUntil !== null) return null;
      const wentLive = seenAs(seen.status, seen.sslStatus) === "live" && seenAs(r.status, r.sslStatus) !== "live";
      Object.assign(r, { status: seen.status, sslStatus: seen.sslStatus, checkedAt: new Date(now) }, seen.renewed ? { cloudflareId: seen.renewed } : {}, wentLive ? { liveSince: new Date(now) } : {});
      if (wentLive) audit.push("domain.live");
      return { ...r };
    },
    release: (input, tell: TellEdge) => tx(async () => {
      const page = pages.get(input.pageId);
      if (!page || (input.userId !== null && page.userId !== input.userId)) return { ok: false, reason: "not-found", problems: ["no page"] };
      const r = page.domain === input.hostname ? rows.get(input.hostname) : undefined;
      if (!r || (input.userId === null && !(r.disconnectAt && r.disconnectAt.getTime() <= now))) { await tell(asEdge(page)); return { ok: true, changed: false }; }
      page.domain = null;
      Object.assign(r, { heldUntil: new Date(now + HANDLE_HOLD_DAYS * DAY) }, input.userId === null ? {} : { disconnectAt: null });
      audit.push(input.userId === null ? "domain.disconnect" : "domain.remove");
      await tell(asEdge(page));
      return { ok: true, changed: true };
    }),
    forgot: async (hostname, id) => { const r = rows.get(hostname); if (r && r.cloudflareId === id && r.heldUntil) r.cloudflareId = null; },
    turn: async () => turns-- > 0,
    outside, cloudflare: api, own: OWN, now: () => now,
    // the nightly job's and what follows the plan
    connected: async () => [...rows.values()].filter((r) => r.heldUntil === null).map((r) => ({ ...r, userId: pages.get(r.pageId!)!.userId })),
    toForget: async () => [...rows.values()].filter((r) => r.heldUntil && r.cloudflareId).map((r) => ({ hostname: r.hostname, cloudflareId: r.cloudflareId! })),
    endHolds: async () => { let n = 0; for (const r of [...rows.values()]) if (r.heldUntil && r.heldUntil.getTime() <= now && !r.cloudflareId) { rows.delete(r.hostname); n++; } return n; },
    // Pro's door: the plan, and for Free when Pro ended (account/plan.ts, proEndedAt): the moment of the read here
    planRead: async () => (plan === null ? null : { plan, ended: now }),
    ends: async (userId, at) => { const p = pageOfUser(userId), r = p?.domain ? rows.get(p.domain) : undefined; if (!r || r.disconnectAt) return null; r.disconnectAt = at; return { ...r }; },
    keeps: async (userId) => { const p = pageOfUser(userId), r = p?.domain ? rows.get(p.domain) : undefined; if (!r?.disconnectAt) return false; r.disconnectAt = null; return true; },
    emailOf: async (id) => (id === USER ? "pia@example.com" : null),
    liveAt: async (id) => { const p = pageOfUser(id); return p?.status === "published" ? p.handle : null; },
    mail: { send: async (e) => { mail.push(e); } },
    site: "https://app.scena.example",
  };
  const form = (domain: string) => { const f = new FormData(); f.set("domain", domain); return f; };
  return {
    q, pages, rows, audit, mail, form,
    at: (t: number) => { now = t; }, get now() { return now; }, onPlan: (p: Plan | null) => { plan = p; }, noTurns: () => { turns = 0; },
    page: () => pages.get(PAGE)!, pointer: (hostname: string) => mem.pointers.get(hostKey(hostname)) ?? null,
  };
}
type World = ReturnType<typeof world>;
/** A name of the test's own, so that the stand-in's hostnames of one test are not another's. */
let named = 0;
const fresh = (first = "links") => `${first}.pia${++named}-${Date.now().toString(36)}.com`;
/** Pia's page connected to `hostname`, its row as written. */
async function connected(w: World, hostname = fresh()) {
  expect(await connectFor(w.q, w.form(hostname))).toBe("done");
  return w.rows.get(hostname)!;
}

describe("connecting (domains/domains.ts, connectFor)", () => {
  test("on Pro, for the account's page: the name held to the rule first; a hostname made at Cloudflare as its pages say, its id kept; the row written and the page pointing at it; the domain's pointer written at once, the page's own; one entry", async () => {
    const w = world(), hostname = fresh();
    expect(await connectFor(w.q, w.form(` ${hostname.toUpperCase()} `))).toBe("done");
    const r = w.rows.get(hostname)!;
    const made = stand.domains.named(hostname)!;
    expect([r.cloudflareId, r.status, r.sslStatus, w.page().domain, w.audit]).toEqual([made.id, "pending", "pending_validation", hostname, ["domain.connect"]]);
    const asked = stand.seen.filter((s) => s.service === "domains" && s.body.includes(hostname));
    expect(asked.map((s) => [s.method, JSON.parse(s.body)])).toEqual([["POST", { hostname, ssl: { method: "http", type: "dv" } }]]);
    expect(asked.every((s) => !("authorization" in s.headers))).toBe(true);
    // the pointer is the page's, as its address's: what pointersOf says of the page as written
    expect(JSON.parse(w.pointer(hostname)!)).toEqual({ pageId: PAGE, revisionId: w.page().publishedRevisionId });
    expect(pointersOf(w.page(), new Date())).toContainEqual([hostKey(hostname), JSON.parse(w.pointer(hostname)!)]);
  });

  test("on Free, nothing: a request to connect is refused whatever the browser sends, nothing asked of Cloudflare or written; nor for a page that has a domain already (one a page), or no address", async () => {
    const w = world(), log = quiet(), asked = stand.seen.length;
    w.onPlan("free");
    expect(await connectFor(w.q, w.form(fresh()))).toBe("done");
    expect([stand.seen.length, w.rows.size, w.page().domain]).toEqual([asked, 0, null]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["domains: a domain was asked for by an account that is not on Pro, and refused"]);
    w.onPlan("pro");
    const first = await connected(w);
    const second = fresh(), before = stand.seen.length;
    expect(await connectFor(w.q, w.form(second))).toBe("done");
    expect([stand.seen.length, w.page().domain, w.rows.has(second)]).toEqual([before, first.hostname, false]);
    w.page().domain = null; w.page().handle = null;
    expect(await connectFor(w.q, w.form(second))).toBe("done");
    expect(w.rows.has(second)).toBe(false);
  });

  test("refused before anything is asked: not a domain name, one of Scena's own; another page's name, connected or held while its hold lasts, a deleted account's held; the sheet's sentences", async () => {
    const w = world(), asked = stand.seen.length;
    expect(await connectFor(w.q, w.form("links.yourname.com/pia"))).toEqual({ problem: DOMAIN.invalid, typed: "links.yourname.com/pia" });
    expect(await connectFor(w.q, w.form("pia.scena.example"))).toEqual({ problem: DOMAIN.ours, typed: "pia.scena.example" });
    const bobs = fresh(), held = fresh(), nobodys = fresh();
    w.rows.set(bobs, row({ hostname: bobs, pageId: OTHER }));
    w.rows.set(held, row({ hostname: held, pageId: OTHER, cloudflareId: null, heldUntil: new Date(T0 + DAY) }));
    w.rows.set(nobodys, row({ hostname: nobodys, pageId: null, cloudflareId: null, heldUntil: new Date(T0 + DAY) }));
    for (const taken of [bobs, held, nobodys]) expect(await connectFor(w.q, w.form(taken)), taken).toEqual({ problem: DOMAIN.taken, typed: taken });
    expect(stand.seen.length).toBe(asked);
    expect(DOMAIN.taken).toBe("That domain is connected to another page, or was until recently.");
    // the hold over: anyone's
    w.at(T0 + DAY);
    expect(await connectFor(w.q, w.form(held))).toBe("done");
    expect(w.rows.get(held)).toMatchObject({ pageId: PAGE, heldUntil: null });
  });

  test("a name this page holds is connected again at once; Cloudflare's duplicate and its refusal each the sheet's sentence; its quota, no answer and no publish turn left, \"could not be connected just now\", the reason in the log", async () => {
    const w = world(), log = quiet();
    const mine = fresh();
    w.rows.set(mine, row({ hostname: mine, cloudflareId: null, heldUntil: new Date(T0 + 20 * DAY) }));
    expect(await connectFor(w.q, w.form(mine))).toBe("done");
    expect(w.rows.get(mine)).toMatchObject({ heldUntil: null, disconnectAt: null, liveSince: null, cloudflareId: stand.domains.named(mine)!.id });
    w.page().domain = null;
    // Cloudflare refuses: it has the name (another provider's, say: the stand-in's own list), or it will not take it
    const elsewhere = fresh();
    const failed = (typed: string) => ({ problem: DOMAIN.failed, typed });
    await api.create(elsewhere);
    vi.spyOn(api, "find").mockResolvedValueOnce(null);
    expect(await connectFor(w.q, w.form(elsewhere))).toEqual({ problem: DOMAIN.taken, typed: elsewhere });
    vi.spyOn(api, "create").mockResolvedValueOnce({ ok: false, why: "refused", said: "Cloudflare answered 400 (1400)" });
    const refusedName = fresh();
    expect(await connectFor(w.q, w.form(refusedName))).toEqual({ problem: DOMAIN.invalid, typed: refusedName });
    // the zone's quota
    const quota = stand.domains.quota;
    stand.domains.quota = stand.domains.hostnames.size;
    const over = fresh();
    expect(await connectFor(w.q, w.form(over))).toEqual(failed(over));
    stand.domains.quota = quota;
    // Cloudflare not answering, and no publish turn left
    stand.fail.domains = 503;
    expect(await connectFor(w.q, w.form(over))).toEqual(failed(over));
    heal();
    w.noTurns();
    expect(await connectFor(w.q, w.form(over))).toEqual(failed(over));
    expect(w.rows.has(over)).toBe(false);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([
      "domains: Cloudflare refused a name the rule took: Cloudflare answered 400 (1400)",
      "domains: the domain was not connected: the zone's custom hostnames are all used: Cloudflare answered 403 (1404)",
      "domains: the domain was not connected: Cloudflare answered 503 (10503)",
      "domains: a domain was asked for by an account with no publish turn left",
    ]);
    expect(DOMAIN.failed).toBe("The domain could not be connected just now. Try again in a moment.");
  });

  test("a create whose answer was lost, pressed again: the hostname Cloudflare made is found by its name, and no second one is made", async () => {
    const w = world(), log = quiet(), hostname = fresh(), create = api.create;
    // Cloudflare makes it, and its answer never comes back
    const lost = vi.spyOn(api, "create").mockImplementationOnce(async (h) => { await create(h); return { ok: false, why: "failed", said: "Cloudflare did not answer (TimeoutError)" }; });
    expect(await connectFor(w.q, w.form(hostname))).toEqual({ problem: DOMAIN.failed, typed: hostname });
    expect([lost.mock.calls.length, [...stand.domains.hostnames.values()].filter((h) => h.hostname === hostname).length, w.rows.has(hostname)]).toEqual([1, 1, false]);
    lost.mockRestore();
    expect(await connectFor(w.q, w.form(hostname))).toBe("done");
    expect([[...stand.domains.hostnames.values()].filter((h) => h.hostname === hostname).length, w.rows.get(hostname)!.cloudflareId]).toEqual([1, stand.domains.named(hostname)!.id]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["domains: the domain was not connected: Cloudflare did not answer (TimeoutError)"]);
  });

  test("the edge not told (KV failing): nothing written, the pointer forgotten again, the sentence for it; pressed again, the hostname found and connected", async () => {
    const w = world(), log = quiet(), hostname = fresh();
    stand.fail.kv = 500;
    expect(await connectFor(w.q, w.form(hostname))).toEqual({ problem: DOMAIN.failed, typed: hostname });
    expect([w.rows.has(hostname), w.page().domain, w.pointer(hostname)]).toEqual([false, null, null]);
    heal();
    expect(await connectFor(w.q, w.form(hostname))).toBe("done");
    expect([w.page().domain, !!w.pointer(hostname), [...stand.domains.hostnames.values()].filter((h) => h.hostname === hostname).length]).toEqual([hostname, true, 1]);
    expect(log.mock.calls.length).toBeGreaterThan(0);
  });
});

describe("what Cloudflare says (seenNow, checkFor)", () => {
  test("read as the page renders: the record found, then the certificate, then live with \"Since\" and one entry; the record gone: not connected; never twice within CHECKED_WITHIN_MS; Cloudflare not answering: what it last said", async () => {
    const w = world();
    const r = await connected(w);
    w.at(T0 + 60_000);
    stand.domains.say(r.hostname, { status: "active" });
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("almost");
    w.at(T0 + 120_000);
    stand.domains.say(r.hostname, { ssl: "active" });
    const live = await seenNow(w.q, w.rows.get(r.hostname)!);
    expect([stateOf(live, w.now), live.liveSince, w.audit]).toEqual(["live", new Date(T0 + 120_000), ["domain.connect", "domain.live"]]);
    // within the window: Cloudflare is not asked again
    const asked = stand.seen.length;
    w.at(T0 + 120_000 + CHECKED_WITHIN_MS - 1);
    stand.domains.say(r.hostname, { status: "moved" });
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("live");
    expect(stand.seen.length).toBe(asked);
    w.at(T0 + 180_000);
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("gone");
    // Cloudflare down: what it last said, the reason in the log
    const log = quiet();
    stand.fail.domains = 500;
    w.at(T0 + 240_000);
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("gone");
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["domains: Cloudflare could not be asked about a domain, which shows what it last said: Cloudflare answered 500 (10500)"]);
  });

  test("a word Cloudflare's pages do not explain: waiting, said in the log; \"Check now\": a PATCH with the same values, and what it answers kept; a hostname Cloudflare no longer has, made again by it", async () => {
    const w = world(), log = quiet();
    const r = await connected(w);
    stand.domains.say(r.hostname, { status: "test_pending" });
    w.at(T0 + 60_000);
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("waiting");
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(['domains: Cloudflare said "test_pending" of a hostname, a word its pages do not explain, which is read as waiting']);
    const again = stand.domains.again;
    stand.domains.say(r.hostname, { status: "active", ssl: "active" });
    w.at(T0 + 120_000);
    expect(await checkFor(w.q)).toBe("done");
    expect([stand.domains.again, stateOf(w.rows.get(r.hostname)!, w.now)]).toEqual([again + 1, "live"]);
    // deleted at Cloudflare (a name moved away for a week): read, gone; "Check now", one made again, its id kept
    stand.domains.hostnames.delete(r.cloudflareId!);
    w.at(T0 + 180_000);
    expect(stateOf(await seenNow(w.q, w.rows.get(r.hostname)!), w.now)).toBe("gone");
    w.at(T0 + 240_000);
    await checkFor(w.q);
    expect(w.rows.get(r.hostname)!.cloudflareId).toBe(stand.domains.named(r.hostname)!.id);
  });
});

describe("\"Check now\" pressed as the page has just looked", () => {
  test("asks Cloudflare all the same, for a publish turn; with none left, shows what was last seen, nothing asked", async () => {
    const w = world();
    const r = await connected(w);
    stand.domains.say(r.hostname, { status: "active" });
    const again = stand.domains.again;
    // the row was read (written) a moment ago: a press now is "soon"
    await checkFor(w.q);
    expect([stand.domains.again, stateOf(w.rows.get(r.hostname)!, w.now)]).toEqual([again + 1, "almost"]);
    w.noTurns();
    stand.domains.say(r.hostname, { ssl: "active" });
    await checkFor(w.q);
    expect([stand.domains.again, stateOf(w.rows.get(r.hostname)!, w.now)]).toEqual([again + 1, "almost"]);
    // later, no turn needed
    w.at(T0 + CHECKED_WITHIN_MS);
    await checkFor(w.q);
    expect([stand.domains.again, stateOf(w.rows.get(r.hostname)!, w.now)]).toEqual([again + 2, "live"]);
  });
});

describe("removing (letGo, removeFor)", () => {
  test("\"Remove domain\": the row held 30 days and the page's pointer at it forgotten, in one transaction; then the hostname deleted at Cloudflare and its id off the row; one entry; the page at its address as before", async () => {
    const w = world();
    const r = await connected(w);
    expect(await removeFor(w.q)).toBe("done");
    expect([w.page().domain, w.pointer(r.hostname), stand.domains.named(r.hostname), w.rows.get(r.hostname)]).toEqual([null, null, undefined,
      { ...r, cloudflareId: null, heldUntil: new Date(T0 + HANDLE_HOLD_DAYS * DAY) }]);
    expect(w.audit).toEqual(["domain.connect", "domain.remove"]);
    expect(JSON.parse(mem.pointers.get("h:pia")!)).toEqual({ pageId: PAGE, revisionId: w.page().publishedRevisionId });
    // asked again: nothing more
    expect(await removeFor(w.q)).toBe("done");
    expect(w.audit).toEqual(["domain.connect", "domain.remove"]);
  });

  test("each step failing in turn, and done again: KV (nothing written, the pointer there, the sentence); the database (the same); Cloudflare (removed, its id kept for the nightly job, which deletes it)", async () => {
    const w = world(), log = quiet();
    const r = await connected(w);
    stand.fail.kv = 500;
    expect(await removeFor(w.q)).toEqual({ problem: DOMAIN.removeFailed });
    expect([w.page().domain, !!w.pointer(r.hostname), w.rows.get(r.hostname)!.heldUntil]).toEqual([r.hostname, true, null]);
    heal();
    const release = w.q.release;
    w.q.release = async () => { throw new Error("connection refused"); };
    expect(await removeFor(w.q)).toEqual({ problem: DOMAIN.removeFailed });
    expect([w.page().domain, !!w.pointer(r.hostname)]).toEqual([r.hostname, true]);
    w.q.release = release;
    stand.fail.domains = 500;
    expect(await removeFor(w.q)).toBe("done");
    expect([w.page().domain, w.pointer(r.hostname), w.rows.get(r.hostname)!.cloudflareId, !!stand.domains.named(r.hostname)]).toEqual([null, null, r.cloudflareId, true]);
    heal();
    const run = await domainsNightly(w.q, () => true);
    expect([run.dropped, stand.domains.named(r.hostname), w.rows.get(r.hostname)!.cloudflareId]).toEqual([1, undefined, null]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([
      // KV down: the edge cannot be told again what the database says either (it says what it said)
      "publishing: the edge could not be told again what the page shows: KV answered 500",
      "domains: the domain was not removed: KV answered 500",
      "domains: the domain was not removed: connection refused",
      "domains: a hostname let go is still at Cloudflare, and the nightly job deletes it: Cloudflare answered 500 (10500)",
    ]);
    expect(DOMAIN.removeFailed).toBe("The domain could not be removed just now. Try again in a moment.");
  });

  test("the name held: another account cannot connect it for 30 days; the same one can, at once; once the hold is over and its hostname gone, the nightly job removes the row", async () => {
    const w = world();
    const r = await connected(w);
    await removeFor(w.q);
    // held for another page: refused
    w.rows.get(r.hostname)!.pageId = OTHER;
    expect(await connectFor(w.q, w.form(r.hostname))).toEqual({ problem: DOMAIN.taken, typed: r.hostname });
    // its own page's: connected again at once
    w.rows.get(r.hostname)!.pageId = PAGE;
    expect(await connectFor(w.q, w.form(r.hostname))).toBe("done");
    expect(w.rows.get(r.hostname)!.heldUntil).toBeNull();
    await removeFor(w.q);
    w.at(T0 + HANDLE_HOLD_DAYS * DAY);
    expect((await domainsNightly(w.q, () => true)).holdsEnded).toBe(1);
    expect(w.rows.has(r.hostname)).toBe(false);
  });
});

describe("when Pro ends: the 14 days, on a clock the test moves (domainFollows, domainsNightly)", () => {
  /** Pia on Pro with a live domain, then Pro ending at T0 (Stripe's event, or the nightly job), followed twice. */
  async function ending() {
    const w = world(T0 - 3 * DAY);
    const r = await connected(w);
    stand.domains.say(r.hostname, { status: "active", ssl: "active" });
    w.at(T0 - 2 * DAY);
    await seenNow(w.q, w.rows.get(r.hostname)!);
    w.at(T0);
    w.onPlan("free");
    await domainFollows(w.q, USER, "free", w.now);
    await domainFollows(w.q, USER, "free", w.now);
    return { w, r };
  }

  test("day 0: the day set 14 days on, once, and one email to the letter of sheet AF, in UTC, to the account's own address; another event or a night after it, nothing more", async () => {
    const { w, r } = await ending();
    expect(w.rows.get(r.hostname)!.disconnectAt).toEqual(new Date(T0 + KEPT_DAYS * DAY));
    expect(w.mail).toEqual([{ to: "pia@example.com", ...domainEndsEmail({ domain: r.hostname, ended: new Date(T0), until: new Date(T0 + KEPT_DAYS * DAY), pro: "https://app.scena.example/pro", page: "pia", now: T0 }) }]);
    w.at(T0 + DAY / 2);
    await domainsNightly(w.q, () => true);
    expect([w.mail.length, w.rows.get(r.hostname)!.disconnectAt]).toEqual([1, new Date(T0 + KEPT_DAYS * DAY)]);
    expect(domainShown([w.rows.get(r.hostname)!], { pro: false, owing: false }, w.now)).toMatchObject({ kind: "ending", state: "live", ended: new Date(T0), until: new Date(T0 + KEPT_DAYS * DAY) });
  });

  test("day 13: still connected and live, the page shown there, the database not even asked to let it go; day 14 and a night: disconnected by the job, held 30 days, the pointer gone, the hostname deleted at Cloudflare, one entry by nobody; day 44 and a night: the row gone", async () => {
    const { w, r } = await ending();
    // the job's own check, before the database's (which refuses the job before the day as well)
    const release = w.q.release;
    let asked = 0;
    w.q.release = (input, tell) => { asked++; return release(input, tell); };
    w.at(T0 + 13 * DAY + 3_600_000);
    expect((await domainsNightly(w.q, () => true)).disconnected).toBe(0);
    expect([w.page().domain, !!w.pointer(r.hostname), asked]).toEqual([r.hostname, true, 0]);
    w.at(T0 + KEPT_DAYS * DAY + 3_600_000);
    const run = await domainsNightly(w.q, () => true);
    expect([run.disconnected, w.page().domain, w.pointer(r.hostname), stand.domains.named(r.hostname), w.audit.at(-1), asked]).toEqual([1, null, null, undefined, "domain.disconnect", 1]);
    const held = w.rows.get(r.hostname)!;
    expect([held.heldUntil, held.disconnectAt, held.cloudflareId]).toEqual([new Date(w.now + HANDLE_HOLD_DAYS * DAY), new Date(T0 + KEPT_DAYS * DAY), null]);
    expect(domainShown([held], { pro: false, owing: false }, w.now)).toMatchObject({ kind: "disconnected", on: new Date(w.now), until: held.heldUntil, again: false });
    // back on Pro within the 30 days: "Connect again", which connects it at once
    w.onPlan("pro");
    expect(domainShown([held], { pro: true, owing: false }, w.now)).toMatchObject({ kind: "disconnected", again: true });
    w.at(T0 + (KEPT_DAYS + HANDLE_HOLD_DAYS) * DAY + 2 * 3_600_000);
    w.onPlan("free");
    expect((await domainsNightly(w.q, () => true)).holdsEnded).toBe(1);
    expect(w.rows.has(r.hostname)).toBe(false);
  });

  test("Pro back on day 5: the day cleared (by the event's write, and by the nightly job where that was lost); day 14 and a night: still connected; Pro ending again later begins 14 days anew, with one email more", async () => {
    const { w, r } = await ending();
    w.at(T0 + 5 * DAY);
    w.onPlan("pro");
    await domainFollows(w.q, USER, "pro", w.now);
    expect(w.rows.get(r.hostname)!.disconnectAt).toBeNull();
    // lost: the nightly job reads the plan through Pro's door and clears it
    w.rows.get(r.hostname)!.disconnectAt = new Date(T0 + KEPT_DAYS * DAY);
    expect((await domainsNightly(w.q, () => true)).kept).toBe(1);
    w.at(T0 + KEPT_DAYS * DAY + 3_600_000);
    expect((await domainsNightly(w.q, () => true)).disconnected).toBe(0);
    expect(w.page().domain).toBe(r.hostname);
    w.onPlan("free");
    await domainFollows(w.q, USER, "free", w.now);
    expect([w.rows.get(r.hostname)!.disconnectAt, w.mail.length]).toEqual([new Date(w.now + KEPT_DAYS * DAY), 2]);
  });

  test("never disconnected on a plan that could not be read (Stripe not answering: it waits), nor on one Stripe says is Pro (the row was late: the day cleared); the nightly job begins the 14 days where no event did; within its share alone", async () => {
    const { w, r } = await ending();
    w.at(T0 + KEPT_DAYS * DAY + 3_600_000);
    w.onPlan(null);
    const waiting = await domainsNightly(w.q, () => true);
    expect([waiting.disconnected, waiting.waiting, w.page().domain]).toEqual([0, 1, r.hostname]);
    w.onPlan("pro");
    expect((await domainsNightly(w.q, () => true)).kept).toBe(1);
    expect([w.rows.get(r.hostname)!.disconnectAt, w.page().domain]).toEqual([null, r.hostname]);
    // the event's work lost: the nightly job finds the account Free and begins them, the email with them
    w.onPlan("free");
    expect((await domainsNightly(w.q, () => true)).ending).toBe(1);
    expect([w.rows.get(r.hostname)!.disconnectAt, w.mail.length]).toEqual([new Date(w.now + KEPT_DAYS * DAY), 2]);
    // out of time: the domain waits for the next run
    expect(await domainsNightly(w.q, () => false)).toMatchObject({ read: 0, waiting: 1 });
  });

  test("a domain not live when Pro ends: its 14 days all the same, and no email (sheet AF: \"for an account with a live domain\")", async () => {
    const w = world();
    const r = await connected(w);
    w.onPlan("free");
    await domainFollows(w.q, USER, "free", w.now);
    expect([w.rows.get(r.hostname)!.disconnectAt, w.mail]).toEqual([new Date(T0 + KEPT_DAYS * DAY), []]);
  });

  /** Pia on Pro with a domain live since the day after `start`. */
  async function live(start = T0 - 9 * DAY) {
    const w = world(start);
    const r = await connected(w);
    stand.domains.say(r.hostname, { status: "active", ssl: "active" });
    w.at(start + DAY);
    await seenNow(w.q, w.rows.get(r.hostname)!);
    return { w, r };
  }

  test("the seven days run out by the clock on 19 December and the job finds it the next night: the day 14 days after the seven days' end; the section's \"Pro ended on\" and \"Live until\", and the email, naming the day \"Your plan\" names; an end Stripe tells of, and a row found late, from the moment of the write", async () => {
    const { w, r } = await live();
    // the renewal failed on 12 December at 10:00, the seven days ended at T0; the row still past_due
    const sub: Subscription = { customer: "cus_Pia1", subscription: "sub_Pia1", plan: "pro", every: "year", status: "past_due", paidUntil: new Date(T0 - 7 * DAY), cancelling: false, graceUntil: new Date(T0) };
    w.q.planRead = async () => ({ plan: planOf(sub, w.now), ended: proEndedAt(sub, w.now) });
    w.at(T0 + 17 * 3_600_000);
    expect((await domainsNightly(w.q, () => true)).ending).toBe(1);
    const set = w.rows.get(r.hostname)!, plan = planShown(sub, w.now), shown = domainShown([set], { pro: false, owing: true }, w.now);
    expect(set.disconnectAt).toEqual(new Date(T0 + KEPT_DAYS * DAY));
    if (plan.kind !== "lapsed" || shown?.kind !== "ending") throw new Error(`not the states of Pro ended: ${plan.kind}, ${shown?.kind}`);
    const day = (d: Date) => dayOf(d.getTime(), w.now);
    expect([PLAN.lapsed(day(plan.failed), day(plan.ended)), DOMAIN.liveUntil(day(shown.until)), DOMAIN.ended(day(shown.ended), day(shown.until))]).toEqual([
      "Your payment on 12 December did not go through, and Pro ended on 19 December. Update your card to get it back.",
      "Live until 2 January 2027",
      "Pro ended on 19 December. Your domain keeps working until 2 January 2027; get Pro back before then to keep it.",
    ]);
    expect(w.mail).toEqual([{ to: "pia@example.com", ...domainEndsEmail({ domain: r.hostname, ended: new Date(T0), until: new Date(T0 + KEPT_DAYS * DAY), pro: "https://app.scena.example/pro", page: "pia", now: w.now }) }]);
    expect(w.mail[0]!.text.split("\n\n")[1]).toBe("Pro ended on your account on 19 December.");
    // an end Stripe tells of (the subscription deleted, the seven days gone with it), or a row "active"
    // past its period's end: from the moment of the write that finds it, as Stripe's event brings it at once
    const at = T0 + 3 * DAY;
    expect([proEndedAt({ ...sub, status: "canceled", graceUntil: null }, at), proEndedAt({ ...sub, status: "active", graceUntil: null }, at), proEndedAt(sub, T0 - 1), proEndedAt(null, at)]).toEqual([at, at, T0 - 1, at]);
  });

  test("found Free only after its 14 days would have ended (a job that could not run): counted from now, the email naming no day gone; found 13 days late, from when Pro ended, a day left", async () => {
    const late = await live();
    late.w.onPlan("free");
    late.w.at(T0 + (KEPT_DAYS + 1) * DAY);
    await domainFollows(late.w.q, USER, "free", T0);
    expect(late.w.rows.get(late.r.hostname)!.disconnectAt).toEqual(new Date(late.w.now + KEPT_DAYS * DAY));
    expect(late.w.mail).toEqual([{ to: "pia@example.com", ...domainEndsEmail({ domain: late.r.hostname, ended: new Date(late.w.now), until: new Date(late.w.now + KEPT_DAYS * DAY), pro: "https://app.scena.example/pro", page: "pia", now: late.w.now }) }]);
    const lateish = await live();
    lateish.w.onPlan("free");
    lateish.w.at(T0 + 13 * DAY);
    await domainFollows(lateish.w.q, USER, "free", T0);
    expect(lateish.w.rows.get(lateish.r.hostname)!.disconnectAt).toEqual(new Date(T0 + KEPT_DAYS * DAY));
  });
});

describe("the nightly job's share of its run, and the account page's reads", () => {
  test("hostnames let go, Cloudflare answering none of them: asked only while the share lasts, the rest left for the next run and counted as waiting; the connected ones not reached either", async () => {
    const w = world(), log = quiet();
    const r = await connected(w);
    // three let go whose deletion at Cloudflare is left for the job
    const gone = [fresh(), fresh(), fresh()];
    for (const hostname of gone) w.rows.set(hostname, row({ hostname, pageId: OTHER, cloudflareId: `cf-${hostname.length}`, heldUntil: new Date(T0 + HANDLE_HOLD_DAYS * DAY) }));
    stand.fail.domains = 500;
    const asked = stand.seen.length;
    let left = 2;
    const run = await domainsNightly(w.q, () => left-- > 0);
    expect([run.dropped, run.waiting, run.read, stand.seen.length - asked]).toEqual([0, 4, 0, 2]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(Array(2).fill("domains: a hostname let go is still at Cloudflare, and the nightly job deletes it: Cloudflare answered 500 (10500)"));
    expect(w.page().domain).toBe(r.hostname);
  });

  test("the account page: a domain not yet live read again as it renders (past CHECKED_WITHIN_MS); a live one only once LIVE_READ_MS have passed since its last read", async () => {
    const w = world();
    const r = await connected(w);
    const asks = () => stand.seen.filter((s) => s.service === "domains" && s.method === "GET" && s.path.endsWith(`/${r.cloudflareId}`)).length;
    let before = asks();
    w.at(T0 + CHECKED_WITHIN_MS);
    await domainFor(w.q, PAGE, { pro: true, owing: false });
    expect(asks()).toBe(before + 1);
    stand.domains.say(r.hostname, { status: "active", ssl: "active" });
    w.at(T0 + 2 * CHECKED_WITHIN_MS);
    expect(await domainFor(w.q, PAGE, { pro: true, owing: false })).toMatchObject({ kind: "connected", state: "live" });
    before = asks();
    // live: the page shows what was last read, for an hour, whatever Cloudflare says meanwhile
    stand.domains.say(r.hostname, { status: "moved" });
    w.at(T0 + 2 * CHECKED_WITHIN_MS + LIVE_READ_MS - 1);
    expect(await domainFor(w.q, PAGE, { pro: true, owing: false })).toMatchObject({ kind: "connected", state: "live" });
    expect(asks()).toBe(before);
    w.at(T0 + 2 * CHECKED_WITHIN_MS + LIVE_READ_MS);
    expect(await domainFor(w.q, PAGE, { pro: true, owing: false })).toMatchObject({ kind: "connected", state: "gone" });
    expect(asks()).toBe(before + 1);
  });
});

describe("letGo by the nightly job checks its day itself", () => {
  test("a domain whose day has not come is not let go, whoever asks", async () => {
    const w = world();
    const r = await connected(w);
    w.rows.get(r.hostname)!.disconnectAt = new Date(T0 + DAY);
    expect(await letGo(w.q, { pageId: PAGE, userId: null, hostname: r.hostname, cloudflareId: r.cloudflareId })).toBe(false);
    expect([w.page().domain, !!w.pointer(r.hostname)]).toEqual([r.hostname, true]);
  });
});

describe("the token (domains/cloudflare.ts)", () => {
  test("goes to Cloudflare in the Authorization header alone, and is in no address, no error and no line of the log, whatever fails", async () => {
    const token = stand.env.SCENA_DOMAINS_API_TOKEN!, log = quiet(), w = world(), errors: string[] = [];
    const from = stand.seen.length;
    const r = await connected(w);
    for (const failing of [500, 403, 404]) {
      stand.fail.domains = failing;
      for (const ask of [() => api.read(r.cloudflareId!), () => api.find(r.hostname), () => api.remove(r.cloudflareId!), () => api.again(r.cloudflareId!)]) await ask().catch((e: Error) => errors.push(e.message));
      errors.push(JSON.stringify(await api.create(fresh())));
      heal();
    }
    w.at(T0 + 60_000);
    stand.fail.domains = 500;
    await seenNow(w.q, w.rows.get(r.hostname)!);
    await connectFor(w.q, w.form(fresh()));
    heal();
    const said = [...errors, ...log.mock.calls.map((c) => String(c[0]))];
    expect(errors.length).toBeGreaterThan(10);
    expect(said.some((s) => s.includes(token))).toBe(false);
    expect(stand.seen.slice(from).filter((s) => s.service === "domains").every((s) => !s.path.includes(token) && !s.query.includes(token) && !s.body.includes(token))).toBe(true);
  });
});

describe("the emails, to the letter (billing/messages.ts)", () => {
  test("when Pro ends for an account with a live domain (sheet AF): its subject and every line, the days in UTC; without a page published, the paragraph's last sentence the failed payment's", () => {
    const now = Date.UTC(2026, 11, 19, 10), until = new Date(Date.UTC(2027, 0, 2, 10));
    expect(domainEndsEmail({ domain: "links.yourname.com", ended: new Date(now), until, pro: "https://app.scena.example/pro", page: "pia", now: Date.UTC(2026, 11, 1) })).toEqual({
      subject: "Your domain links.yourname.com works until 2 January 2027",
      text: ["Hello,", "Pro ended on your account on 19 December.",
        "Your page is still shown at links.yourname.com until 2 January 2027. To keep your domain, get Pro back before then:\nhttps://app.scena.example/pro",
        "After 2 January 2027 your domain is disconnected. Your page stays online at scena.example/pia, and nothing in your studio changes.",
        "If you have a question, reply to this email.", "Scena"].join("\n\n"),
    });
    // the sheet's days, in a year where both are this year's
    expect(domainEndsEmail({ domain: "links.yourname.com", ended: new Date(Date.UTC(2027, 0, 19)), until: new Date(Date.UTC(2027, 1, 2)), pro: "https://app.scena.example/pro", page: null, now: Date.UTC(2027, 0, 19) }).text.split("\n\n").slice(1, 4))
      .toEqual(["Pro ended on your account on 19 January.", "Your page is still shown at links.yourname.com until 2 February. To keep your domain, get Pro back before then:\nhttps://app.scena.example/pro",
        "After 2 February your domain is disconnected. Nothing in your studio changes."]);
  });
  test("the failed payment's (sheet AE), for an account with a domain connected: the sheet's one sentence more", () => {
    const p = { failed: new Date(Date.UTC(2026, 11, 12, 10)), until: new Date(Date.UTC(2026, 11, 19, 10)), account: "https://app.scena.example/account", page: "pia", now: Date.UTC(2026, 11, 12, 10) };
    expect(paymentFailedEmail({ ...p, domain: true }).text.split("\n\n")[3]).toBe("If nothing is paid by then, your account goes back to Free: \"Made with Scena\" returns to the foot of your page, and your stats go back to the last 7 days. Your domain keeps working for 14 days after that. Your page stays online at scena.example/pia, and nothing in your studio changes.");
    expect(paymentFailedEmail({ ...p, domain: false }).text).not.toContain("domain");
  });
});
