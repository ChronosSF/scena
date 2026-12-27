// The Worker's handler (src/worker.ts) against stand-ins for KV, R2 and the edge cache, which
// count what is read and hold to what Cloudflare's own hold to, and for Analytics Engine, which
// keeps what it is given; the contract (src/contract.ts); and its two pages (src/pages.ts).
// tools/verify-edge.ts runs the Worker itself, in workerd, and opens what it serves in Chrome.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { RESERVED_HANDLES } from "@scena/db";
import { RUNTIME_SHA256 } from "@scena/renderer";
import { HANDLE_PATTERN, TYPEFACES, fontFile, isHandle } from "@scena/scene";
import { BEACON_BYTES, CLICK_PATH, HOST_MAX, TIMES_PATH, VIEW_PATH, VIEWPORTS } from "@scena/scene/beacon";
import { cardFace, cardFile } from "@scena/scene/card";
import { BLOBS, CARD_HEADERS, DATASET, DOUBLES, FONT_FILES, FONT_HEADERS, OBJECT_CACHE, SCRIPT_SHA256, SPEED_DATASET, TIME_MAX, blobColumn, cardKey, cardOf, cardPath, doubleColumn, fontKey, handleKey, hostKey, pageKey, readPointer } from "../src/contract.ts";
import { noticePage } from "../src/pages.ts";
import { POINTERS_KEPT, POINTER_LAST_MS, POINTER_MS, makeHandler, pageHeaders, type EdgeCache, type Env } from "../src/worker.ts";

const PAGE = "6f1d2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b", REV1 = "11111111-2222-4333-8444-555555555555", REV2 = "99999999-8888-4777-8666-555555555555";
/** The hash of a runtime other than today's: a page published with an older renderer. */
const OLD_SHA256 = createHash("sha256").update("the runtime of a month ago").digest("base64");
const APP = "https://app.scena.example";

/** A Worker with its own isolate memory, over stand-ins it is given, and what they were asked; `vars` over its configuration. */
function edge(vars: Partial<Env> = {}) {
  const kv = new Map<string, string>(), r2 = new Map<string, { body: string | Uint8Array<ArrayBuffer>; meta?: Record<string, string> }>();
  const kept = new Map<string, Response>(), put: { url: string; headers: Record<string, string> }[] = [];
  const reads = { kv: [] as string[], r2: [] as string[] };
  const waiting: Promise<unknown>[] = [];
  // Analytics Engine's data points, as they were given: the beacons' dataset's, and the times' own
  const points: unknown[] = [], speed: unknown[] = [];
  const env: Env = {
    POINTERS: { get: async (key, type) => { expect(type).toBe("json"); reads.kv.push(key); const v = kv.get(key); return v === undefined ? null : JSON.parse(v); } },
    FILES: { get: async (key) => { reads.r2.push(key); const o = r2.get(key); return o ? { body: new Response(o.body).body!, ...(o.meta ? { customMetadata: o.meta } : {}) } : null; } },
    BEACONS: { writeDataPoint: (point) => void points.push(structuredClone(point)) },
    SPEED: { writeDataPoint: (point) => void speed.push(structuredClone(point)) },
    PUBLIC_HOST: "scena.example",
    APP_ORIGIN: APP,
    ...vars,
  };
  // what Cloudflare's cache refuses, refused: a request other than GET, a part of an answer, an answer with a cookie
  const cache: EdgeCache = {
    match: async (request) => { const r = kept.get(request.url); return r ? new Response(await r.clone().arrayBuffer(), r) : undefined; },
    put: async (request, response) => {
      if (request.method !== "GET") throw new TypeError("Cannot cache a request other than GET");
      if (response.status === 206) throw new TypeError("Cannot cache a partial answer");
      if (response.headers.has("set-cookie")) throw new TypeError("An answer with a cookie is never cached");
      put.push({ url: request.url, headers: Object.fromEntries(response.headers) });
      kept.set(request.url, new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers }));
    },
  };
  const handle = makeHandler();
  /** `cf`: what Cloudflare puts beside a request it hands a Worker (request.cf), which a request here has none of unless given. */
  async function ask(path: string, { host = "scena.example", method = "GET", body, headers, cf }: { host?: string; method?: string; body?: string | ReadableStream<Uint8Array>; headers?: Record<string, string>; cf?: unknown } = {}): Promise<Response> {
    // a stream is sent as it comes (Node asks for that to be said)
    const init = { method, body, headers, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit;
    const request = new Request(`https://${host}${path}`, init);
    if (cf !== undefined) Object.defineProperty(request, "cf", { value: cf });
    const answer = await handle(request, env, { waitUntil: (p) => void waiting.push(p) }, cache);
    await Promise.all(waiting.splice(0));
    // the cookie rule, held for every answer the tests see
    expect(answer.headers.has("set-cookie"), `${method} ${host}${path}`).toBe(false);
    return answer;
  }
  const point = (key: string, pointer: unknown) => kv.set(key, JSON.stringify(pointer));
  const publish = (page: string, rev: string, body: string, sha: string | null = RUNTIME_SHA256) => r2.set(pageKey(page, rev), { body, ...(sha ? { meta: { [SCRIPT_SHA256]: sha } } : {}) });
  return { ask, env, kv, r2, kept, put, reads, points, speed, point, publish };
}

/** The tag an object is served with: its key, weak. */
const tag = (key: string) => `W/"${key}"`;
const policyOf = (r: Response) => r.headers.get("content-security-policy") ?? "";

afterEach(() => { vi.useRealTimers(); });

describe("a published page", () => {
  test("is the stored file, with the policy as a header, the frame, referrer and type headers, its tag, and a minute in the browser", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<!DOCTYPE html><p>Pia</p>");
    const r = await e.ask("/pia");
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("<!DOCTYPE html><p>Pia</p>");
    expect(Object.fromEntries(r.headers)).toEqual({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60, stale-while-revalidate=600",
      "content-security-policy": `default-src 'none'; script-src 'sha256-${RUNTIME_SHA256}'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
      etag: tag(pageKey(PAGE, REV1)),
    });
  });

  test("names the script of the page as it was stored, not today's renderer's: a page published with an older runtime keeps it", async () => {
    const e = edge();
    e.point(handleKey("old"), { pageId: PAGE, revisionId: REV1 });
    e.point(handleKey("new"), { pageId: PAGE, revisionId: REV2 });
    e.publish(PAGE, REV1, "old", OLD_SHA256);
    e.publish(PAGE, REV2, "new", RUNTIME_SHA256);
    expect(OLD_SHA256).not.toBe(RUNTIME_SHA256);
    expect(policyOf(await e.ask("/old"))).toContain(`script-src 'sha256-${OLD_SHA256}';`);
    expect(policyOf(await e.ask("/new"))).toContain(`script-src 'sha256-${RUNTIME_SHA256}';`);
    // and from the edge cache, the second time, the same
    expect(policyOf(await e.ask("/old"))).toContain(`script-src 'sha256-${OLD_SHA256}';`);
    expect(e.reads.r2).toEqual([pageKey(PAGE, REV1), pageKey(PAGE, REV2)]);
  });

  test("allows no script when the stored hash is missing or is anything but a SHA-256 in base64", async () => {
    const e = edge();
    const hashes = [null, "", "abc", `${RUNTIME_SHA256}' 'unsafe-inline`, `${RUNTIME_SHA256}; script-src *`, `${RUNTIME_SHA256}\r\nSet-Cookie: a=b`, RUNTIME_SHA256.slice(0, -1) + "*"];
    for (const [i, sha] of hashes.entries()) {
      const rev = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      e.point(handleKey(`p${i}`), { pageId: PAGE, revisionId: rev });
      e.publish(PAGE, rev, "page", sha);
      const policy = policyOf(await e.ask(`/p${i}`));
      expect(policy, JSON.stringify(sha)).toContain("script-src 'none';");
      expect(policy, JSON.stringify(sha)).toBe(pageHeaders(null)["Content-Security-Policy"]);
    }
  });

  test("a HEAD has the same status and headers, and no body", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    const head = await e.ask("/pia", { method: "HEAD" }), get = await e.ask("/pia");
    expect(head.status).toBe(200);
    expect(Object.fromEntries(head.headers)).toEqual(Object.fromEntries(get.headers));
    expect(await head.text()).toBe("");
    // the HEAD filled the edge cache with the whole object: the GET read nothing from R2
    expect(e.reads.r2).toEqual([pageKey(PAGE, REV1)]);
    expect(await get.text()).toBe("<p>Pia</p>");
  });
});

describe("the edge cache", () => {
  test("the second request for a page reads R2 no more; what the cache keeps is the object for a year, never the visitor's minute or headers", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    await e.ask("/pia");
    e.r2.clear();
    const again = await e.ask("/pia");
    expect(again.status).toBe(200);
    expect(await again.text()).toBe("<p>Pia</p>");
    expect(e.reads.r2).toEqual([pageKey(PAGE, REV1)]);
    expect(e.put).toEqual([{ url: `https://scena.example/${pageKey(PAGE, REV1)}`, headers: { "cache-control": "public, max-age=31536000, immutable", [SCRIPT_SHA256]: RUNTIME_SHA256 } }]);
  });

  test("is keyed by the object, not the address: two handles and a custom hostname that lead to one revision share one copy", async () => {
    const e = edge();
    for (const key of [handleKey("pia"), handleKey("pia-draws"), hostKey("links.piamorandi.it")]) e.point(key, { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    for (const [path, host] of [["/pia", "scena.example"], ["/pia-draws", "scena.example"], ["/", "links.piamorandi.it"]] as const) {
      expect(await (await e.ask(path, { host })).text()).toBe("<p>Pia</p>");
    }
    expect(e.reads.r2).toEqual([pageKey(PAGE, REV1)]);
    expect(e.kept.size).toBe(1);
  });

  test("a stored answer with a cookie or headers of its own gives the visitor none of them", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    const font = fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!);
    // as if something else had written these copies: they carry a cookie and headers of their own
    for (const key of [pageKey(PAGE, REV1), fontKey(font)]) {
      e.kept.set(`https://scena.example/${key}`, new Response("stored", { headers: { "Set-Cookie": "session=1", "Access-Control-Allow-Credentials": "true", "Content-Type": "text/javascript", [SCRIPT_SHA256]: RUNTIME_SHA256 } }));
    }
    const page = await e.ask("/pia"), file = await e.ask(`/fonts/${font}`);
    expect(Object.keys(Object.fromEntries(page.headers)).sort()).toEqual(["cache-control", "content-security-policy", "content-type", "etag", "referrer-policy", "x-content-type-options", "x-frame-options"]);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(Object.fromEntries(file.headers)).toEqual({ ...Object.fromEntries(new Headers(FONT_HEADERS)), etag: tag(fontKey(font)) });
    // and a copy whose hash is not one: the header allows no script, whatever the cache holds
    e.point(handleKey("other"), { pageId: PAGE, revisionId: REV2 });
    e.kept.set(`https://scena.example/${pageKey(PAGE, REV2)}`, new Response("stored", { headers: { [SCRIPT_SHA256]: `${RUNTIME_SHA256}' 'unsafe-inline` } }));
    expect(policyOf(await e.ask("/other"))).toBe(pageHeaders(null)["Content-Security-Policy"]);
  });
});

describe("what the asker has already (ETag, If-None-Match)", () => {
  const FONT = fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!);
  /** Pia's page at REV1, at her handle and her hostname, its image beside it, and a typeface's file. */
  const published = () => {
    const e = edge();
    for (const key of [handleKey("pia"), hostKey("links.piamorandi.it")]) e.point(key, { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>", OLD_SHA256);
    e.r2.set(cardKey(PAGE, REV1), { body: "PNG" });
    e.r2.set(fontKey(FONT), { body: "font" });
    return e;
  };
  const having = (key: string) => ({ headers: { "If-None-Match": tag(key) } });

  test("a page, its image and a typeface's file that the asker has are a 304 with no body, a GET's and a HEAD's, on a custom hostname too, with every header of the 200 but the type, which is a body's: the page's own policy, its minute and its tag among them; from a cold edge cache, which it fills, and from a warm one", async () => {
    for (const [path, key, host] of [["/pia", pageKey(PAGE, REV1)], ["/", pageKey(PAGE, REV1), "links.piamorandi.it"], [cardPath("pia", REV1), cardKey(PAGE, REV1)], [`/fonts/${FONT}`, fontKey(FONT)]] as const) {
      const e = published();
      for (const cache of ["cold", "warm"]) for (const method of ["GET", "HEAD"]) {
        const had = await e.ask(path, { host, method, ...having(key) });
        const { "content-type": type, ...rest } = Object.fromEntries((await e.ask(path, { host, method })).headers);
        expect([had.status, Object.fromEntries(had.headers), await had.text()], `${path} ${method} ${cache}`).toEqual([304, rest, ""]);
        expect([typeof type, rest.etag, typeof rest["cache-control"]], path).toEqual(["string", tag(key), "string"]);
        if (key === pageKey(PAGE, REV1)) expect(policyOf(had)).toContain(`script-src 'sha256-${OLD_SHA256}';`);
      }
      // the 304 was the first to ask, and what it read filled the edge cache whole
      expect(e.reads.r2, path).toEqual([key]);
      expect(await (await e.ask(path, { host })).text(), path).toBe(e.r2.get(key)!.body);
    }
  });

  test("a tag is taken as the rules write one: strong or weak, one of a list, or \"*\"; anything else, another version's, a part of it, or none, is the whole answer", async () => {
    const e = published(), key = pageKey(PAGE, REV1);
    for (const value of [tag(key), `"${key}"`, `"x", ${tag(key)}`, `W/"a",W/"${key}" , "b"`, "*"]) expect((await e.ask("/pia", { headers: { "If-None-Match": value } })).status, value).toBe(304);
    for (const value of ["", tag(pageKey(PAGE, REV2)), key, `W/${key}`, `"${key}`, `w/"${key}"`, `"${key}x"`, `""`, "W/", ",", "**"]) {
      const r = await e.ask("/pia", { headers: { "If-None-Match": value } });
      expect([r.status, await r.text()], value).toEqual([200, "<p>Pia</p>"]);
    }
  });

  test("an address that holds something else by now is never said to be what it was: a republish is the new page whole, and taken down, moved, released or with its file gone, it answers as it does to anyone, though the asker names the tag it was given there, or \"*\"", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T12:00:00Z") });
    for (const [what, after, status] of [["a republish", { pageId: PAGE, revisionId: REV2 }, 200], ["taken down", { pageId: PAGE, revisionId: null }, 404], ["moved", { movedTo: "pia-new", until: "2027-01-01T00:00:00Z" }, 302],
      ["a hold that has ended", { movedTo: "pia-new", until: "2026-12-27T12:00:30Z" }, 404], ["released", null, 404], ["its file gone", { pageId: PAGE, revisionId: "33333333-2222-4333-8444-555555555555" }, 503]] as const) {
      const e = published();
      e.publish(PAGE, REV2, "<p>Pia, again</p>");
      for (const path of ["/pia", cardPath("pia", REV1)]) expect((await e.ask(path, having(path === "/pia" ? pageKey(PAGE, REV1) : cardKey(PAGE, REV1)))).status, what).toBe(304);
      if (after) e.point(handleKey("pia"), after); else e.kv.delete(handleKey("pia"));
      vi.advanceTimersByTime(POINTER_MS);
      for (const value of [tag(pageKey(PAGE, REV1)), ...(status === 200 ? [] : ["*"])]) {
        const r = await e.ask("/pia", { headers: { "If-None-Match": value } }), plainly = await e.ask("/pia");
        expect([r.status, Object.fromEntries(r.headers), await r.text()], `${what}, ${value}`).toEqual([status, Object.fromEntries(plainly.headers), await plainly.text()]);
        expect(r.headers.get("etag"), what).toBe(status === 200 ? tag(pageKey(PAGE, REV2)) : null);
      }
      // the image of the version before is there while its page is live, and goes, or is sent on, with it
      if ("pageId" in (after ?? {}) && status !== 404) continue;
      expect((await e.ask(cardPath("pia", REV1), having(cardKey(PAGE, REV1)))).status, what).toBe(status);
    }
  });
});

describe("when KV or R2 cannot be read", () => {
  const start = new Date("2026-12-27T12:00:00Z");
  const FAILED = "KV GET failed: 500 Internal Server Error";
  const failing = async (): Promise<never> => { throw new Error(FAILED); };
  /** What the Worker logs as errors, and nothing on any other level, while `fn` runs. */
  async function logged(fn: () => Promise<void>): Promise<unknown[]> {
    const error = vi.spyOn(console, "error").mockImplementation(() => {}), log = vi.spyOn(console, "log").mockImplementation(() => {});
    try { await fn(); expect(log).not.toHaveBeenCalled(); return error.mock.calls.map((c) => JSON.parse(String(c[0]))); } finally { error.mockRestore(); log.mockRestore(); }
  }
  const unread = (key: string, instead: number | null, why = FAILED) => ({ unread: key, why, instead });
  /** The Worker's own answer when it has nothing to go by. */
  async function isOwn503(r: Response, what: string) {
    expect([r.status, Object.fromEntries(r.headers), await r.text()], what).toEqual([503, { ...Object.fromEntries(new Headers(pageHeaders(null))), "cache-control": "no-store" }, noticePage("not-published", APP)]);
  }

  test("KV failing: an address is answered by the pointer the isolate read last, to be asked about again before it is shown again, for eleven minutes from that read and not a moment more; each time is said in the log, with the pointer's age; KV is asked again each time, and its next answer is gone by at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const e = edge(), { get } = e.env.POINTERS;
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    const lines = await logged(async () => {
      await e.ask("/pia");
      e.env.POINTERS.get = failing;
      vi.setSystemTime(start.getTime() + POINTER_MS - 1);
      // within the minute KV is not asked, and nothing is said
      expect((await e.ask("/pia")).headers.get("cache-control")).toBe("public, max-age=60, stale-while-revalidate=600");
      for (const at of [POINTER_MS, 75_900, POINTER_LAST_MS - 1]) {
        vi.setSystemTime(start.getTime() + at);
        const r = await e.ask("/pia"), had = await e.ask("/pia", { headers: { "If-None-Match": tag(pageKey(PAGE, REV1)) } });
        expect([r.status, r.headers.get("cache-control"), await r.text()], `${at}`).toEqual([200, "no-cache", "<p>Pia</p>"]);
        expect([had.status, had.headers.get("cache-control")], `${at}`).toEqual([304, "no-cache"]);
      }
      vi.setSystemTime(start.getTime() + POINTER_LAST_MS);
      await isOwn503(await e.ask("/pia"), "past eleven minutes");
      // KV answers again: what it says now, as ever
      e.env.POINTERS.get = get;
      e.point(handleKey("pia"), { pageId: PAGE, revisionId: null });
      const back = await e.ask("/pia");
      expect([back.status, back.headers.get("cache-control")]).toEqual([404, "public, max-age=300"]);
    });
    expect(lines).toEqual([60, 60, 75, 75, 659, 659, null].map((s) => unread("h:pia", s)));
    // the minute and the ten a browser may show a page it keeps
    expect(POINTER_LAST_MS).toBe(11 * 60_000);
  });

  test("whatever the pointer read last was, it is gone by: nothing at the address, a page taken down, a hostname's page, an image, an address left, whose hold still ends to the millisecond, and whose redirect is still kept by nothing", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const e = edge(), until = new Date(start.getTime() + 90_000);
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.point(hostKey("links.piamorandi.it"), { pageId: PAGE, revisionId: REV1 });
    e.point(handleKey("down"), { pageId: PAGE, revisionId: null });
    e.point(handleKey("pia-old"), { movedTo: "pia", until: until.toISOString() });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    e.r2.set(cardKey(PAGE, REV1), { body: "PNG" });
    const asked = [["/nobody"], ["/down"], ["/pia"], ["/", "links.piamorandi.it"], [cardPath("pia", REV1)], ["/pia-old"]] as const;
    const answers = async () => Promise.all(asked.map(async ([path, host]) => { const r = await e.ask(path, { host }); return [r.status, r.headers.get("cache-control"), await r.text()]; }));
    const before = await answers();
    e.env.POINTERS.get = failing;
    const lines = await logged(async () => {
      vi.setSystemTime(until.getTime() - 1);
      const late = await answers();
      expect(late.map(([status, , body]) => [status, body])).toEqual(before.map(([status, , body]) => [status, body]));
      expect(late.map(([status, cache]) => [status, cache])).toEqual([[404, "no-cache"], [404, "no-cache"], [200, "no-cache"], [200, "no-cache"], [200, "no-cache"], [302, "no-store"]]);
      vi.setSystemTime(until);
      expect((await e.ask("/pia-old")).status).toBe(404);
    });
    expect(lines).toHaveLength(asked.length + 1);
  });

  test("KV failing with no pointer read, or with one the isolate has let go: the Worker's own page, a 503 kept by nothing, at an address, a hostname and an image's, a GET's and a HEAD's; said in the log; nothing of the failure in the answer, and nothing remembered of it", async () => {
    const e = edge(), { get } = e.env.POINTERS;
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    e.env.POINTERS.get = failing;
    const lines = await logged(async () => {
      await isOwn503(await e.ask("/pia"), "a handle");
      await isOwn503(await e.ask("/", { host: "links.piamorandi.it" }), "a hostname");
      await isOwn503(await e.ask(cardPath("pia", REV1)), "an image");
      await isOwn503(await e.ask("/pia", { headers: { "If-None-Match": "*" } }), "with a tag");
      const head = await e.ask("/pia", { method: "HEAD" });
      expect([head.status, head.headers.get("cache-control"), await head.text()]).toEqual([503, "no-store", ""]);
    });
    expect(lines).toEqual(["h:pia", "d:links.piamorandi.it", "h:pia", "h:pia", "h:pia"].map((key) => unread(key, null)));
    // KV answers again, and so does the address, at once
    e.env.POINTERS.get = get;
    expect((await e.ask("/pia")).status).toBe(200);
  });

  test("R2 failing: a page, an image and a typeface's file the edge cache has are served from it as ever, R2 not asked; one it does not have is the Worker's own 503, never another version of the page; said in the log", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const e = edge(), font = fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!);
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    await e.ask("/pia");
    const why = "get: We encountered an internal error. Please try again. (10001)";
    e.env.FILES.get = async () => { throw new Error(why); };
    const lines = await logged(async () => {
      expect([(await e.ask("/pia")).status, await (await e.ask("/pia")).text()]).toEqual([200, "<p>Pia</p>"]);
      await isOwn503(await e.ask(cardPath("pia", REV1)), "an image");
      await isOwn503(await e.ask(`/fonts/${font}`), "a typeface's file");
      // the page published again: its new file cannot be read, and the one before is not what its owner shows now
      e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV2 });
      vi.advanceTimersByTime(POINTER_MS);
      await isOwn503(await e.ask("/pia", { headers: { "If-None-Match": tag(pageKey(PAGE, REV1)) } }), "a republish");
    });
    expect(lines).toEqual([cardKey(PAGE, REV1), fontKey(font), pageKey(PAGE, REV2)].map((key) => unread(key, null, why)));
    expect(e.put).toHaveLength(1);
  });

  test("a line of the log is one line whatever the failure says, and holds nothing of the visitor's: not their address, their user agent or their cookie, nor what they asked with", async () => {
    const e = edge(), error = vi.spyOn(console, "error").mockImplementation(() => {});
    e.env.POINTERS.get = async () => { throw new Error("KV GET failed:\n500"); };
    await e.ask("/pia?from=203.0.113.7", { headers: { "CF-Connecting-IP": "203.0.113.7", "User-Agent": "Mozilla/5.0 (iPhone)", Cookie: "seen=1", "If-None-Match": '"seen"' } });
    const lines = error.mock.calls.map((c) => c.map(String).join(" "));
    error.mockRestore();
    expect(lines).toEqual(['{"unread":"h:pia","why":"KV GET failed:\\n500","instead":null}']);
  });
});

describe("the pointer, kept in the isolate", () => {
  test("is read from KV once a minute: a republish shows within the minute, and not before the pointer changes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "first");
    // the pipeline writes the new revision's file first: it changes nothing until the pointer does
    e.publish(PAGE, REV2, "second");
    expect(await (await e.ask("/pia")).text()).toBe("first");
    vi.advanceTimersByTime(30_000);
    expect(await (await e.ask("/pia")).text()).toBe("first");
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV2 });
    vi.advanceTimersByTime(POINTER_MS - 30_000 - 1);
    expect(await (await e.ask("/pia")).text()).toBe("first");
    expect(e.reads.kv).toEqual([handleKey("pia")]);
    vi.advanceTimersByTime(1);
    expect(await (await e.ask("/pia")).text()).toBe("second");
    expect(e.reads.kv).toEqual([handleKey("pia"), handleKey("pia")]);
    expect(POINTER_MS).toBe(60_000);
  });

  test("an address with nothing at it is remembered as well, for the same minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    const e = edge();
    for (let i = 0; i < 1000; i++) expect((await e.ask("/nobody")).status).toBe(404);
    expect(e.reads.kv).toEqual([handleKey("nobody")]);
    e.point(handleKey("nobody"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "here now");
    vi.advanceTimersByTime(POINTER_MS);
    expect(await (await e.ask("/nobody")).text()).toBe("here now");
  });

  test("the checks' shorter life of a pointer is only ever shorter, and no deployed configuration has one: more than the minute, nothing, or what is no number is the minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    for (const [given, life] of [["2000", 2000], ["60001", POINTER_MS], ["0", POINTER_MS], ["-5", POINTER_MS], ["soon", POINTER_MS], ["", POINTER_MS], [undefined, POINTER_MS]] as const) {
      const e = edge({ SHORTER_POINTER_MS: given });
      await e.ask("/nobody");
      vi.advanceTimersByTime(life - 1);
      await e.ask("/nobody");
      expect(e.reads.kv, `${given}`).toHaveLength(1);
      vi.advanceTimersByTime(1);
      await e.ask("/nobody");
      expect(e.reads.kv, `${given}`).toHaveLength(2);
    }
    expect(readFileSync(fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), "utf8")).not.toContain("SHORTER_POINTER_MS");
  });

  test("keeps a bounded number of pointers: past them, the one read longest ago goes, and is read again when asked for", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    const e = edge();
    await e.ask("/first");
    for (let i = 0; i < POINTERS_KEPT - 1; i++) await e.ask(`/filler-${i}`);
    // all of them still kept: none is read again
    await e.ask("/first");
    await e.ask(`/filler-${POINTERS_KEPT - 2}`);
    expect(e.reads.kv).toHaveLength(POINTERS_KEPT);
    // one more: /first, the oldest, goes; the newest stay
    await e.ask("/one-more");
    await e.ask(`/filler-${POINTERS_KEPT - 2}`);
    expect(e.reads.kv).toHaveLength(POINTERS_KEPT + 1);
    await e.ask("/first");
    expect(e.reads.kv.at(-1)).toBe(handleKey("first"));
    expect(e.reads.kv).toHaveLength(POINTERS_KEPT + 2);
  });

  test("anything in KV that is not a pointer points nowhere", async () => {
    const e = edge();
    const values = [1, "text", [], { pageId: PAGE }, { pageId: "../../x", revisionId: REV1 }, { pageId: PAGE, revisionId: "rev" }, { pageId: PAGE.toUpperCase(), revisionId: REV1 },
      { movedTo: "Pia", until: "2099-01-01T00:00:00Z" }, { movedTo: "//elsewhere.example", until: "2099-01-01T00:00:00Z" }, { movedTo: "https://elsewhere.example/", until: "2099-01-01T00:00:00Z" },
      { movedTo: "pia", until: "soon" }, { movedTo: "pia" }];
    for (const [i, value] of values.entries()) {
      e.point(handleKey(`bad-${i}`), value);
      const r = await e.ask(`/bad-${i}`);
      expect([r.status, r.headers.get("location")], JSON.stringify(value)).toEqual([404, null]);
    }
    expect(readPointer({ pageId: PAGE, revisionId: null })).toEqual({ pageId: PAGE, revisionId: null });
    expect(readPointer({ movedTo: "pia", until: "2026-12-31T00:00:00.000Z", extra: 1 })).toEqual({ movedTo: "pia", until: "2026-12-31T00:00:00.000Z" });
  });
});

describe("the address a page left", () => {
  test("leads to the page's handle until the hold ends, by a redirect nothing keeps; then nothing lives there", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    const e = edge();
    const until = new Date("2026-12-01T12:00:30Z");
    e.point(handleKey("pia-old"), { movedTo: "pia", until: until.toISOString() });
    const moved = await e.ask("/pia-old");
    expect(moved.status).toBe(302);
    expect(Object.fromEntries(moved.headers)).toEqual({ location: "/pia", "cache-control": "no-store" });
    // the pointer is still the isolate's when the hold ends: the end is read at each request, to the millisecond
    vi.setSystemTime(until.getTime() - 1);
    expect((await e.ask("/pia-old")).status).toBe(302);
    vi.setSystemTime(until);
    const after = await e.ask("/pia-old");
    expect([after.status, after.headers.get("location")]).toEqual([404, null]);
    expect(await after.text()).toContain("No page here");
    expect(e.reads.kv).toEqual([handleKey("pia-old")]);
  });

  test("is a handle's alone: on a custom hostname such a pointer leads nowhere", async () => {
    const e = edge();
    e.point(hostKey("links.piamorandi.it"), { movedTo: "pia", until: "2099-01-01T00:00:00Z" });
    const r = await e.ask("/", { host: "links.piamorandi.it" });
    expect([r.status, r.headers.get("location")]).toEqual([404, null]);
  });
});

describe("addresses that are not a page", () => {
  test("an unknown handle is the styled 404, kept five minutes", async () => {
    const e = edge();
    const r = await e.ask("/nobody-here");
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(Object.fromEntries(r.headers)).toEqual({ ...Object.fromEntries(new Headers(pageHeaders(null))), "cache-control": "public, max-age=300" });
    expect(policyOf(r)).toContain("script-src 'none';");
    const html = await r.text();
    expect(html).toBe(noticePage("no-page", APP));
    expect(html).not.toContain("nobody-here");
  });

  test("a page that is not published at the moment is \"Nothing here yet\": a 404, so no search engine keeps it, kept five minutes", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: null });
    const r = await e.ask("/pia");
    expect([r.status, r.headers.get("cache-control")]).toEqual([404, "public, max-age=300"]);
    expect(await r.text()).toBe(noticePage("not-published", APP));
    expect(e.reads.r2).toEqual([]);
  });

  test("a pointer to a file R2 does not have is ours to mend: a 503, \"Nothing here yet\", kept nowhere", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    const r = await e.ask("/pia");
    expect([r.status, r.headers.get("cache-control")]).toEqual([503, "no-store"]);
    expect(await r.text()).toBe(noticePage("not-published", APP));
    expect(e.put).toEqual([]);
  });

  test("/Pia and /pia/ lead to /pia, and /pia?x=1 is /pia; deeper paths, files and other words ask nothing of KV", async () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    for (const [path, to] of [["/Pia", "/pia"], ["/pia/", "/pia"], ["/PIA/", "/pia"], ["/Pia?utm_source=ig", "/pia"]]) {
      const r = await e.ask(path!);
      expect([r.status, r.headers.get("location"), r.headers.get("cache-control")], path).toEqual([301, to, "public, max-age=300"]);
    }
    expect(e.reads.kv).toEqual([]);
    expect(await (await e.ask("/pia?x=1")).text()).toBe("<p>Pia</p>");
    expect(await (await e.ask("/pia?utm_source=ig&fbclid=abc")).text()).toBe("<p>Pia</p>");
    expect(e.reads.kv).toEqual([handleKey("pia")]);
    for (const path of ["/pia/more", "/pia//", "//pia", "/favicon.ico", "/robots.txt", "/apple-touch-icon.png", "/_", "/_/v", "/_/c", "/p", "/-pia", "/pi%61", "/" + "a".repeat(31), "/fonts", "/fonts/"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location")], path).toEqual([404, null]);
    }
    // "fonts" follows the handle rule and is reserved, so the one read is for a key no page can have
    expect(e.reads.kv).toEqual([handleKey("pia"), handleKey("fonts")]);
  });

  test("the public host's own / leads to the landing page in the app, with the badge's ?from= when it is a handle", async () => {
    const e = edge();
    for (const [path, to] of [["/", `${APP}/`], ["/?from=pia", `${APP}/?from=pia`], ["/?from=https://elsewhere.example", `${APP}/`], ["/?from=Pia%0d%0aX", `${APP}/`], ["/?x=1", `${APP}/`]]) {
      const r = await e.ask(path!);
      expect([r.status, r.headers.get("location"), r.headers.get("cache-control")], path).toEqual([302, to, "public, max-age=300"]);
    }
    expect(e.reads.kv).toEqual([]);
  });

  test("\"Report this page\" (/report/<handle>) leads to the app's report page for that handle, built from the checked handle; anything else under /report/ is \"No page here\"; neither asks KV, and a custom hostname has none", async () => {
    const e = edge();
    for (const path of ["/report/pia", "/report/pia?x=1", "/report/a-handle-as-long-as-one-can-be"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location"), r.headers.get("cache-control")], path).toEqual([302, `${APP}${new URL(path, "https://x.example").pathname}`, "public, max-age=300"]);
    }
    for (const path of ["/report/", "/report/Pia", "/report/pia/", "/report/pia/more", "/report//elsewhere.example", "/report/https:%2F%2Felsewhere.example", "/report/pi%61", "/report/-pia", "/report/p", "/report/pia%2Fx"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location"), (await r.text()).includes("No page here")], path).toEqual([404, null, true]);
    }
    expect(e.reads.kv).toEqual([]);
    expect((await e.ask("/report/pia", { host: "links.piamorandi.it" })).status).toBe(404);
    expect(e.reads.kv).toEqual([]);
  });

  test("\"Privacy\" (/privacy) leads to the app's Privacy page, kept five minutes, asking KV nothing; /Privacy and /privacy/ lead to /privacy as any handle-shaped word does; nothing below it, nor /terms, nor a custom hostname's /privacy, leads anywhere", async () => {
    const e = edge();
    for (const path of ["/privacy", "/privacy?x=1"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location"), r.headers.get("cache-control")], path).toEqual([302, `${APP}/privacy`, "public, max-age=300"]);
    }
    for (const path of ["/Privacy", "/privacy/"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location")], path).toEqual([301, "/privacy"]);
    }
    expect(e.reads.kv).toEqual([]);
    for (const path of ["/privacy/more", "/privacy//", "/privacy.html", "/privacy%2F", "/privac%79"]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("location"), (await r.text()).includes("No page here")], path).toEqual([404, null, true]);
    }
    expect(e.reads.kv).toEqual([]);
    // the Terms page is linked from no published page: its word is a handle's like any other, reserved, and no page has it
    const terms = await e.ask("/terms");
    expect([terms.status, terms.headers.get("location")]).toEqual([404, null]);
    expect(e.reads.kv).toEqual([handleKey("terms")]);
    expect((await e.ask("/privacy", { host: "links.piamorandi.it" })).status).toBe(404);
    expect(RESERVED_HANDLES).toEqual(expect.arrayContaining(["privacy", "terms"]));
  });

  test("a custom hostname serves its page at / alone, and nothing else asks KV", async () => {
    const e = edge();
    e.point(hostKey("links.piamorandi.it"), { pageId: PAGE, revisionId: REV1 });
    e.publish(PAGE, REV1, "<p>Pia</p>");
    expect(await (await e.ask("/?utm_source=ig", { host: "links.piamorandi.it" })).text()).toBe("<p>Pia</p>");
    for (const path of ["/pia", "/favicon.ico", "/a/b"]) expect((await e.ask(path, { host: "links.piamorandi.it" })).status).toBe(404);
    expect((await e.ask("/", { host: "unknown.example" })).status).toBe(404);
    expect(e.reads.kv).toEqual([hostKey("links.piamorandi.it"), hostKey("unknown.example")]);
  });

  test("only GET and HEAD, and the beacons' POST: anything else, a POST to any other path or another method at the beacons' paths, is a 405", async () => {
    const e = edge();
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) for (const path of ["/_/v", "/_/c", "/_/t", "/pia", "/", "/_/v/", "/_/V", "/_/T", "/_/t/", "/_/x"]) {
      if (method === "POST" && (path === "/_/v" || path === "/_/c" || path === "/_/t")) continue;
      const r = await e.ask(path, { method });
      expect([r.status, r.headers.get("allow")], `${method} ${path}`).toEqual([405, "GET, HEAD"]);
    }
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("no handle can be one of the Worker's own paths: the handle rule refuses a leading _, and fonts is reserved", () => {
    expect(HANDLE_PATTERN.startsWith("^[a-z0-9]")).toBe(true);
    for (const h of ["_", "_v", "_c", "_t", "__"]) expect(isHandle(h)).toBe(false);
    expect(RESERVED_HANDLES).toContain("fonts");
    expect(RESERVED_HANDLES).toContain("_");
  });
});

describe("a page's beacons (plan §6.4), POST /_/v and /_/c", () => {
  const VIEW = { p: PAGE, r: REV1, ref: "l.instagram.com", w: "phone" }, CLICK = { p: PAGE, s: "shop" };
  /** A browser's user agent: Instagram's own, on an iPhone. */
  const INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.109 (iPhone15,3; iOS 18_1; en_GB; en-GB; scale=3.00; 1290x2796; 668144564)";
  /** A visitor's request as a browser sends it, with what it carries beside the body: none of it may reach the data point or the log. */
  const VISITOR = { "User-Agent": INSTAGRAM, Cookie: "seen=1", "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "203.0.113.7", "Content-Type": "text/plain;charset=UTF-8", Referer: "https://scena.example/pia" };
  /** What Cloudflare gives a Worker beside a request from Milan (request.cf): the country, and the rest, which the Worker must not read. */
  const MILAN = { country: "IT", city: "Milan", region: "Lombardy", regionCode: "25", postalCode: "20121", metroCode: "0", latitude: "45.46420", longitude: "9.18998", timezone: "Europe/Rome",
    continent: "EU", isEUCountry: "1", asn: 3269, asOrganization: "Telecom Italia", colo: "MXP", clientTcpRtt: 23, httpProtocol: "HTTP/2", tlsVersion: "TLSv1.3", botManagement: { score: 99 }, clientIp: "203.0.113.7" };
  /** What the Worker logs while `fn` runs, a line for each call. */
  async function logged(fn: () => Promise<void>): Promise<string[]> {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try { await fn(); return log.mock.calls.map((c) => c.map(String).join(" ")); } finally { log.mockRestore(); }
  }
  const answered = async (r: Response) => [r.status, Object.fromEntries(r.headers), await r.text()];
  const NOTHING = [204, { "cache-control": "no-store" }, ""];
  /** A view's data point and a click's, the plan's six blobs in its order: the page, the kind, the slot, the referrer's host, the device, the country. */
  const asView = (v: { p: string; ref: string; w: string }, country = "") => ({ indexes: [v.p], blobs: [v.p, "view", "", v.ref, v.w, country] });
  const asClick = (c: { p: string; s: string }, country = "") => ({ indexes: [c.p], blobs: [c.p, "click", c.s, "", "", country] });

  test("a view and a click from a browser, on the public host and on a custom hostname, are answered 204 with no body and kept by nothing; each is one data point, indexed by its page, its blobs the plan's six in the plan's order, a view's without a slot and a click's without a referrer or a device, the revision in neither; each is logged as that point, one line; nothing of the request's address, user agent, headers or cookie is in either, and KV and R2 are not asked", async () => {
    const e = edge(), answers: unknown[] = [];
    const lines = await logged(async () => {
      for (const host of ["scena.example", "links.piamorandi.it"]) {
        answers.push(await answered(await e.ask(VIEW_PATH, { host, method: "POST", body: JSON.stringify(VIEW), headers: VISITOR, cf: MILAN })));
        answers.push(await answered(await e.ask(CLICK_PATH, { host, method: "POST", body: JSON.stringify(CLICK), headers: VISITOR, cf: MILAN })));
      }
    });
    expect(answers).toEqual([NOTHING, NOTHING, NOTHING, NOTHING]);
    const view = { indexes: [PAGE], blobs: [PAGE, "view", "", "l.instagram.com", "phone", "IT"] }, click = { indexes: [PAGE], blobs: [PAGE, "click", "shop", "", "", "IT"] };
    expect(e.points).toEqual([view, click, view, click]);
    expect(lines).toEqual(e.points.map((p) => JSON.stringify(p)));
    // the names a reader of the dataset takes the places from, and the columns they are in
    expect(BLOBS).toEqual(["page", "kind", "slot", "referrer", "device", "country"]);
    expect(BLOBS.map(blobColumn)).toEqual(["blob1", "blob2", "blob3", "blob4", "blob5", "blob6"]);
    for (const line of lines) for (const value of [...Object.values(VISITOR), "Instagram", "iPhone", REV1, "scena.example", "links.piamorandi.it", "/pia"]) expect(line, value).not.toContain(value);
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("the datasets the bindings write to are the ones the readers ask for: wrangler.jsonc's two Analytics Engine datasets are DATASET and SPEED_DATASET, the contract's, plain SQL names, and two, so that no reader of one meets the other's points", () => {
    // wrangler.jsonc: JSON with comments on lines of their own
    const text = readFileSync(fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), "utf8");
    const worker = JSON.parse(text.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")) as { analytics_engine_datasets: { binding: string; dataset: string }[] };
    expect(worker.analytics_engine_datasets).toEqual([{ binding: "BEACONS", dataset: DATASET }, { binding: "SPEED", dataset: SPEED_DATASET }]);
    for (const name of [DATASET, SPEED_DATASET]) expect(name).toMatch(/^[a-z_]+$/);
    expect(SPEED_DATASET).not.toBe(DATASET);
  });

  test("only the values it knows are taken, the class as the list spells it, the host in lowercase: another key in the body is not in the point; no referrer, each class, a host as long as one may be, a host with capitals (an Android app's, as Chrome names it) or with \"_\"", async () => {
    const e = edge();
    const longest = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(HOST_MAX - 3 * 64)}`;
    expect(longest).toHaveLength(HOST_MAX);
    // as a URL's hostname gives them: an app's keeps its capitals, a web host's may hold "_"
    expect([new URL("android-app://com.Slack/").hostname, new URL("https://My_Shop.Example.com/").hostname]).toEqual(["com.Slack", "my_shop.example.com"]);
    const hosts = [["L.Instagram.com", "l.instagram.com"], ["com.Slack", "com.slack"], ["com.UCMobile.intl", "com.ucmobile.intl"], ["my_shop.example.com", "my_shop.example.com"]];
    const bodies = [{ ...VIEW, x: "extra", ip: "203.0.113.7", kind: "click", country: "FR" }, { ...VIEW, ref: "" }, ...VIEWPORTS.map(([w]) => ({ ...VIEW, w })), { ...VIEW, ref: longest }, ...hosts.map(([ref]) => ({ ...VIEW, ref })), { ...CLICK, p: PAGE, r: REV1, ref: "l.instagram.com", w: "phone", extra: [1] }];
    const lines = await logged(async () => { for (const [i, b] of bodies.entries()) expect(await answered(await e.ask(i === bodies.length - 1 ? CLICK_PATH : VIEW_PATH, { method: "POST", body: JSON.stringify(b), headers: VISITOR }))).toEqual(NOTHING); });
    expect(e.points).toEqual([
      asView(VIEW), asView({ ...VIEW, ref: "" }), ...VIEWPORTS.map(([w]) => asView({ ...VIEW, w })), asView({ ...VIEW, ref: longest }),
      ...hosts.map(([, ref]) => asView({ ...VIEW, ref: ref! })), asClick(CLICK),
    ]);
    expect(lines).toEqual(e.points.map((p) => JSON.stringify(p)));
    expect(VIEWPORTS.map(([w]) => w)).toEqual(["phone", "tablet", "wider"]);
    // the longest view there can be is under the most of a body that is read
    expect(JSON.stringify({ ...VIEW, ref: longest, w: "tablet" }).length).toBeLessThanOrEqual(BEACON_BYTES);
  });

  test("anything that is not a beacon, from a browser, is answered the same, 204, and writes and logs nothing: no body, not JSON, not an object, an id that is not the database's, a referrer that is not a host (a space, a line break, a port, a path, an empty label, a trailing \".\", an IPv6 address, too long), a class not in the list, a slot that is not one, a value missing or of another kind, a click's values at the view's path, or a body longer than a beacon can be", async () => {
    const e = edge();
    const views: unknown[] = [
      { ...VIEW, p: PAGE.toUpperCase() }, { ...VIEW, p: "6f1d2a3b4c5d4e6f8a9b0c1d2e3f4a5b" }, { ...VIEW, p: `${PAGE}\n` }, { ...VIEW, r: "rev" }, { ...VIEW, r: undefined }, { ...VIEW, p: 1 },
      { ...VIEW, ref: "a b.example" }, { ...VIEW, ref: "a.example\nforged line" }, { ...VIEW, ref: "a.example\r\n{\"kind\":\"view\"}" }, { ...VIEW, ref: "localhost:8080" },
      { ...VIEW, ref: "l.instagram.com/p/x?y=1" }, { ...VIEW, ref: "https://l.instagram.com/" }, { ...VIEW, ref: ".example" }, { ...VIEW, ref: "a..example" }, { ...VIEW, ref: "a.example." }, { ...VIEW, ref: "[::1]" },
      { ...VIEW, ref: "a".repeat(HOST_MAX + 1) }, { ...VIEW, ref: null }, { ...VIEW, ref: 1 }, { ...VIEW, w: "desktop" }, { ...VIEW, w: "PHONE" }, { ...VIEW, w: "toString" }, { ...VIEW, w: ["phone"] }, { ...VIEW, w: undefined },
      { ...CLICK },
    ];
    const clicks: unknown[] = [{ ...CLICK, s: "a b" }, { ...CLICK, s: "-shop" }, { ...CLICK, s: "x".repeat(65) }, { ...CLICK, s: "../x" }, { ...CLICK, s: "shop\n" }, { ...CLICK, s: undefined }, { ...CLICK, p: "pia" }, { s: "shop" }];
    const raw = ["", "not json", "{", "null", "[]", "1", "\"view\"", JSON.stringify([VIEW]), JSON.stringify(VIEW) + " ".repeat(BEACON_BYTES)];
    const lines = await logged(async () => {
      const as = { method: "POST", headers: VISITOR, cf: MILAN };
      for (const b of views) expect(await answered(await e.ask(VIEW_PATH, { ...as, body: JSON.stringify(b) })), JSON.stringify(b)).toEqual(NOTHING);
      for (const b of clicks) expect(await answered(await e.ask(CLICK_PATH, { ...as, body: JSON.stringify(b) })), JSON.stringify(b)).toEqual(NOTHING);
      for (const body of raw) for (const path of [VIEW_PATH, CLICK_PATH]) expect(await answered(await e.ask(path, { ...as, body })), `${path} ${body.slice(0, 40)}`).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, as))).toEqual(NOTHING);
    });
    expect([lines, e.points]).toEqual([[], []]);
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("a body is read no further than a beacon can be: one that goes on and on is let go once it passes BEACON_BYTES, the rest never asked for; one of BEACON_BYTES exactly is read whole", async () => {
    const e = edge();
    let given = 0, cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) { given += 100; c.enqueue(new TextEncoder().encode(" ".repeat(100))); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const json = JSON.stringify(VIEW), exactly = " ".repeat(BEACON_BYTES - json.length) + json;
    const lines = await logged(async () => {
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: endless, headers: VISITOR }))).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: exactly, headers: VISITOR }))).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: ` ${exactly}`, headers: VISITOR }))).toEqual(NOTHING);
    });
    expect([cancelled, given <= BEACON_BYTES + 100]).toEqual([true, true]);
    expect(e.points).toEqual([asView(VIEW)]);
    expect(lines).toEqual([JSON.stringify(asView(VIEW))]);
  });

  // Each as it says what it is, one or more of each family that fetches a page and may run its
  // script or post to its paths
  const BOTS: Record<string, string[]> = {
    "a search engine's crawler or renderer": [
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
      "Mozilla/5.0 (compatible; GoogleOther)",
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Google-InspectionTool/1.0;)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
      "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
      "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
      "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
      "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "Sogou web spider/4.0(+http://www.sogou.com/docs/help/webmasters.htm#07)",
      "ia_archiver (+http://www.alexa.com/site/help/webmasters; crawler@alexa.com)",
    ],
    "a link preview, fetching a page for its card": [
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
      "Twitterbot/1.0",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "TelegramBot (like TwitterBot)",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "Pinterest/0.2 (+https://www.pinterest.com/bot.html)",
      "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/101.0.4951.54 Safari/537.36; Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots",
      "Mozilla/5.0 (compatible; redditbot/1.0; +http://www.reddit.com/feedback)",
    ],
    "an uptime or performance monitor": [
      "Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
      "Pingdom.com_bot_version_1.4_(http://www.pingdom.com/)",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 StatusCake",
      "Site24x7",
      "Datadog/Synthetics",
      "NewRelicPinger/1.0 (1234567)",
      "Checkly/1.0 (https://www.checklyhq.com)",
      "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 GTmetrix",
      "Mozilla/5.0 (Linux; Android 8.1.0; Moto G (4)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 PTST/241205.142400",
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/41.0.2272.96 Mobile Safari/537.36 (compatible; Google Page Speed Insights)",
    ],
    "a headless browser, or automation": [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Unknown; Linux x86_64) AppleWebKit/538.1 (KHTML, like Gecko) PhantomJS/2.1.1 Safari/538.1",
      "Mozilla/5.0 (win32) AppleWebKit/537.36 (KHTML, like Gecko) jsdom/24.0.0",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Cypress/13.6.0 Chrome/118.0.5993.159 Electron/27.1.3 Safari/537.36",
      "HtmlUnit/4.4.0",
    ],
    "a command-line or library client": [
      "curl/8.11.1", "Wget/1.24.5", "python-requests/2.32.3", "Python-urllib/3.12", "Go-http-client/2.0", "node", "node-fetch/1.0 (+https://github.com/bitinn/node-fetch)", "undici",
      "axios/1.7.9", "okhttp/4.12.0", "Java/21.0.5", "Apache-HttpClient/4.5.14 (Java/17.0.9)", "libwww-perl/6.77", "Ruby", "GuzzleHttp/7", "PostmanRuntime/7.43.0", "HTTPie/3.2.4", "Deno/2.1.4", "Bun/1.1.42",
    ],
    // a browser all the same, and a cost of the rule (ADR 0013, Costs and risks)
    "Opera Mini, whose agent begins as no other browser's": ["Opera/9.80 (Android; Opera Mini/79.0.2254/191.320; U; en) Presto/2.12.423 Version/12.16"],
  };

  test("a request from a known bot, of each family, with an agent that does not begin Mozilla/ as a browser's does, or with no user agent at all, writes and logs nothing and is answered as any other: the same 204, a view and a click alike", async () => {
    const e = edge();
    const asked: [string, unknown][] = [];
    const lines = await logged(async () => {
      for (const [family, agents] of Object.entries(BOTS)) for (const agent of agents) for (const [path, body] of [[VIEW_PATH, VIEW], [CLICK_PATH, CLICK]] as const) {
        asked.push([`${family}: ${agent}`, await answered(await e.ask(path, { method: "POST", body: JSON.stringify(body), headers: { ...VISITOR, "User-Agent": agent }, cf: MILAN }))]);
      }
      const { "User-Agent": _, ...noAgent } = VISITOR;
      for (const [what, headers] of [["no user agent", noAgent], ["an empty one", { ...noAgent, "User-Agent": "" }]] as const) asked.push([what, await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers, cf: MILAN }))]);
    });
    for (const [what, answer] of asked) expect(answer, what).toEqual(NOTHING);
    expect([lines, e.points]).toEqual([[], []]);
    // and the same view from a browser, after them all, is written
    await logged(async () => { await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: VISITOR, cf: MILAN }); });
    expect(e.points).toEqual([asView(VIEW, "IT")]);
  });

  test("a browser's own user agent is counted, an app's own browser's among them (Instagram's, Facebook's, TikTok's, Snapchat's, LinkedIn's, Pinterest's, WeChat's, Telegram's), whatever its fields name of the phone (a maker whose name ends in \"bot\", a codename \"ruby\"); so is Lighthouse's phone, which says nothing of what it is (pnpm budget's loads); and the user agent is in no data point and no line", async () => {
    const browsers = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 YaBrowser/24.10.0.0 Safari/537.36",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.103 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
      "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 11; CUBOT P50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 9; CUBOT X19 Build/PPR1.180610.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36",
      INSTAGRAM,
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.6613.127 Mobile Safari/537.36 Instagram 350.0.0.40.92 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_GB; 645313126)",
      // Instagram's own browser on Android names the phone: its maker and brand, model, codename, chipset
      "Mozilla/5.0 (Linux; Android 9; X19 Build/PPR1.180610.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 360.0.0.52.192 Android (28/9; 480dpi; 1080x2160; CUBOT/CUBOT; CUBOT X19; X19; mt6763; en_GB; 677436157)",
      "Mozilla/5.0 (Linux; Android 14; 22101316G Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 360.0.0.52.192 Android (34/14; 440dpi; 1080x2400; Xiaomi/Redmi; 22101316G; ruby; mt6877; en_GB; 677436157)",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.6613.127 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/481.0.0.48.109;]",
      // Facebook's, in its older form, which names the phone's maker and brand
      "Mozilla/5.0 (Linux; Android 9; X19 Build/PPR1.180610.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0.0.31.105;FBBV/593946734;FBDM/{density=3.0,width=1080,height=2160};FBLC/en_GB;FBRV/0;FBCR/;FBMF/CUBOT;FBBD/CUBOT;FBPN/com.facebook.katana;FBDV/X19;FBSV/9;FBOP/1;FBCA/arm64-v8a:;]",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.37.108;FBBV/635014543;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_GB;FBOP/5;FBRV/0;IABMV/1]",
      "Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 trill_360104 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/36.1.4 ByteLocale/en ByteFullLocale/en Region/GB isDarkMode/0 Spark/1.5.9.2-bugfix AppVersion/36.1.4 BytedanceWebview/d8a21c6",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.3.0.39 (like Safari/8618.2.12.10.7, panda)",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30.1",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [Pinterest/iOS]",
      "Mozilla/5.0 (Linux; Android 12; SM-G991B Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.6045.193 Mobile Safari/537.36 XWEB/1190079 MMWEBSDK/20240301 MMWEBID/1234 MicroMessenger/8.0.47.2560(0x28002F35) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64",
      "Mozilla/5.0 (Linux; Android 13; SM-A515F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Telegram-Android/11.2.3 (Samsung SM-A515F; Android 13; SDK 33; AVERAGE)",
      // Lighthouse's own, as pnpm budget's loads send it (lighthouse/core/config/constants.js, its milestone this Chrome's)
      "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
    ];
    for (const agent of browsers) {
      const e = edge();
      const lines = await logged(async () => {
        expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: { ...VISITOR, "User-Agent": agent } })), agent).toEqual(NOTHING);
        expect(await answered(await e.ask(CLICK_PATH, { method: "POST", body: JSON.stringify(CLICK), headers: { ...VISITOR, "User-Agent": agent } })), agent).toEqual(NOTHING);
      });
      // the points to the letter, and the lines the points: nothing of the agent is in either
      expect(e.points, agent).toEqual([asView(VIEW), asClick(CLICK)]);
      expect(lines, agent).toEqual(e.points.map((p) => JSON.stringify(p)));
    }
  });

  test("a user agent is looked at in its first 512 characters alone, however long it is: one of a million characters is answered and counted as any other, and a bot's word past them is not seen (a bot that hides what it is, as one that says it is a browser, is not caught here)", async () => {
    const start = "Mozilla/5.0 (X11; Linux x86_64) ", e = edge(), long = `${start}${"a".repeat(1_000_000)}`;
    const lines = await logged(async () => {
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: { ...VISITOR, "User-Agent": long } }))).toEqual(NOTHING);
      // "Headless" as the 505th to the 512th character, and then one further on
      for (const pad of [504 - start.length, 505 - start.length]) {
        expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: { ...VISITOR, "User-Agent": `${start}${"a".repeat(pad)}HeadlessChrome/143.0.0.0` } }))).toEqual(NOTHING);
      }
    });
    // the first, and the last, whose "headless" ends past the 512th character
    expect(e.points).toEqual([asView(VIEW), asView(VIEW)]);
    expect(lines).toEqual(e.points.map((p) => JSON.stringify(p)));
  });

  test("the country is Cloudflare's (request.cf.country), when it is one: two capital letters, but XX, Cloudflare's for not known; no cf at all, a cf without one, T1 (Tor), lowercase, three letters, one, a number, a list, a line break or a space beside it, all write the point with none, and are answered the same", async () => {
    const e = edge();
    const given: [unknown, string][] = [
      [undefined, ""], [{}, ""], [{ country: null }, ""], [{ country: "" }, ""], [{ country: "XX" }, ""], [{ country: "T1" }, ""], [{ country: "A1" }, ""], [{ country: "it" }, ""], [{ country: "It" }, ""],
      [{ country: "ITA" }, ""], [{ country: "I" }, ""], [{ country: 39 }, ""], [{ country: ["IT"] }, ""], [{ country: "IT\n" }, ""], [{ country: " IT" }, ""], [{ country: "ÎT" }, ""],
      [{ country: "IT" }, "IT"], [{ country: "BG" }, "BG"], [{ country: "XK" }, "XK"], [{ ...MILAN, country: "GB" }, "GB"],
    ];
    await logged(async () => {
      for (const [cf] of given) for (const [path, body] of [[VIEW_PATH, VIEW], [CLICK_PATH, CLICK]] as const) {
        expect(await answered(await e.ask(path, { method: "POST", body: JSON.stringify(body), headers: VISITOR, cf })), JSON.stringify(cf)).toEqual(NOTHING);
      }
    });
    expect(e.points).toEqual(given.flatMap(([, country]) => [asView(VIEW, country), asClick(CLICK, country)]));
  });

  test("of request.cf, the country alone is read: a request carrying all else Cloudflare gives (the city, the region, the postcode, the coordinates, the network, the data centre, an address) writes a data point with the country alone, and logs nothing more", async () => {
    const e = edge(), read: string[] = [];
    // what is asked of it, each time
    const cf = new Proxy(MILAN, { get: (target, key) => { read.push(String(key)); return Reflect.get(target, key); } });
    const lines = await logged(async () => {
      await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: VISITOR, cf });
      await e.ask(CLICK_PATH, { method: "POST", body: JSON.stringify(CLICK), headers: VISITOR, cf });
    });
    expect(read).toEqual(["country", "country"]);
    // the points to the letter, and the lines the points: nothing else is in either
    expect(e.points).toEqual([asView(VIEW, "IT"), asClick(CLICK, "IT")]);
    expect(lines).toEqual(e.points.map((p) => JSON.stringify(p)));
  });

  test("the answer does not wait for the write, and a write that throws, or no binding at all, changes nothing of it: the same 204; a point the binding did not take is not logged", async () => {
    const e = edge();
    // a write that never ends: the answer is there all the same
    e.env.BEACONS = { writeDataPoint: () => new Promise<never>(() => {}) as unknown as void };
    const waited = new Promise((done) => setTimeout(() => done("waited a second"), 1000));
    const lines = await logged(async () => {
      expect(await Promise.race([e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: VISITOR }).then(answered), waited])).toEqual(NOTHING);
      e.env.BEACONS = { writeDataPoint: () => { throw new Error("Analytics Engine is not there"); } };
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(VIEW), headers: VISITOR }))).toEqual(NOTHING);
      delete (e.env as Partial<Env>).BEACONS;
      expect(await answered(await e.ask(CLICK_PATH, { method: "POST", body: JSON.stringify(CLICK), headers: VISITOR }))).toEqual(NOTHING);
    });
    // the first alone, which the binding took
    expect(lines).toEqual([JSON.stringify(asView(VIEW))]);
  });

  // ── a load's two times (plan §9.2, Gate 1), POST /_/t: docs/adr/0020-speed-for-visitors.md ──
  const TIMES = { p: PAGE, l: 1790, i: 120 };
  /** A load's data point: the page its one index, the two times its doubles in the order of DOUBLES, 0 for no INP; no blob. */
  const asTimes = (t: { p: string; l: number; i?: number }) => ({ indexes: [t.p], doubles: [t.l, t.i ?? 0] });

  test("a load's times from a browser in Milan, on the public host and on a custom hostname, are answered 204 with no body and kept by nothing; each is one data point in the times' own dataset, indexed by its page, its doubles the LCP and the INP (0 for a load with none) and no blob; none in the beacons' dataset; logged as that point; and nothing of the request is in either: not the country, nor anything else Cloudflare gives (none of it is read), the referrer, the device, the user agent, the address or the cookie, nor another key of the body", async () => {
    const e = edge(), read: string[] = [];
    const cf = new Proxy(MILAN, { get: (target, key) => { read.push(String(key)); return Reflect.get(target, key); } });
    const answers: unknown[] = [];
    const lines = await logged(async () => {
      for (const host of ["scena.example", "links.piamorandi.it"]) {
        answers.push(await answered(await e.ask(TIMES_PATH, { host, method: "POST", body: JSON.stringify({ ...TIMES, r: REV1, ref: "l.instagram.com", w: "phone", s: "shop", country: "IT" }), headers: VISITOR, cf })));
        answers.push(await answered(await e.ask(TIMES_PATH, { host, method: "POST", body: JSON.stringify({ p: PAGE, l: 2460 }), headers: VISITOR, cf })));
      }
    });
    expect(answers).toEqual([NOTHING, NOTHING, NOTHING, NOTHING]);
    const loaded = { indexes: [PAGE], doubles: [1790, 120] }, untouched = { indexes: [PAGE], doubles: [2460, 0] };
    expect([e.speed, e.points]).toEqual([[loaded, untouched, loaded, untouched], []]);
    expect(lines).toEqual(e.speed.map((p) => JSON.stringify(p)));
    expect(read).toEqual([]);
    for (const line of lines) for (const value of [...Object.values(VISITOR), "Instagram", "iPhone", REV1, "IT", "Milan", "l.instagram.com", "phone", "shop", "blobs", "scena.example", "links.piamorandi.it", "/pia"]) expect(line, value).not.toContain(value);
    // the names a reader of the times takes the places from, and the columns they are in
    expect(DOUBLES).toEqual(["lcp", "inp"]);
    expect(DOUBLES.map(doubleColumn)).toEqual(["double1", "double2"]);
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("a time is kept only as whole milliseconds above nothing and under a minute (TIME_MAX), the INP that or not there at all: anything else, from a browser, is answered the same 204 and writes and logs nothing, the load's LCP with it", async () => {
    const e = edge();
    expect(TIME_MAX).toBe(60_000);
    const kept = [{ p: PAGE, l: 1, i: 1 }, { p: PAGE, l: TIME_MAX - 1, i: TIME_MAX - 1 }, { p: PAGE, l: 1800 }];
    const refused: unknown[] = [
      { p: PAGE, l: 0 }, { p: PAGE, l: -1 }, { p: PAGE, l: 1.5 }, { p: PAGE, l: TIME_MAX }, { p: PAGE, l: TIME_MAX + 1 }, { p: PAGE, l: 1e21 }, { p: PAGE, l: "1800" }, { p: PAGE, l: null }, { p: PAGE, l: [1800] }, { p: PAGE },
      { p: PAGE, l: 1800, i: 0 }, { p: PAGE, l: 1800, i: -8 }, { p: PAGE, l: 1800, i: 120.5 }, { p: PAGE, l: 1800, i: TIME_MAX }, { p: PAGE, l: 1800, i: "120" }, { p: PAGE, l: 1800, i: null }, { p: PAGE, l: 1800, i: true },
      { p: PAGE.toUpperCase(), l: 1800 }, { p: "pia", l: 1800 }, { l: 1800, i: 120 }, [PAGE, 1800, 120],
    ];
    const lines = await logged(async () => {
      for (const b of [...refused, ...kept]) expect(await answered(await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(b), headers: VISITOR, cf: MILAN })), JSON.stringify(b)).toEqual(NOTHING);
      for (const body of ["", "not json", "{", "null", "1800", JSON.stringify(TIMES) + " ".repeat(BEACON_BYTES)]) expect(await answered(await e.ask(TIMES_PATH, { method: "POST", body, headers: VISITOR, cf: MILAN })), body.slice(0, 40)).toEqual(NOTHING);
      // a view's and a click's bodies at the times' path, and the times' at theirs: none of them is the other
      for (const [path, body] of [[TIMES_PATH, VIEW], [TIMES_PATH, CLICK], [VIEW_PATH, TIMES], [CLICK_PATH, TIMES]] as const) expect(await answered(await e.ask(path, { method: "POST", body: JSON.stringify(body), headers: VISITOR, cf: MILAN }))).toEqual(NOTHING);
    });
    expect([e.speed, e.points]).toEqual([kept.map(asTimes), []]);
    expect(lines).toEqual(e.speed.map((p) => JSON.stringify(p)));
    // the longest a load's times can be is under the most of a body that is read
    expect(JSON.stringify({ p: PAGE, l: TIME_MAX - 1, i: TIME_MAX - 1 }).length).toBeLessThanOrEqual(BEACON_BYTES);
  });

  test("a load's times from a bot, of each family, with an agent that does not begin Mozilla/, or with none, write and log nothing and are answered the same 204; a browser's after them all is written", async () => {
    const e = edge(), asked: [string, unknown][] = [];
    const lines = await logged(async () => {
      for (const [family, agents] of Object.entries(BOTS)) for (const agent of agents) asked.push([`${family}: ${agent}`, await answered(await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: { ...VISITOR, "User-Agent": agent } }))]);
      const { "User-Agent": _, ...noAgent } = VISITOR;
      asked.push(["no user agent", await answered(await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: noAgent }))]);
    });
    for (const [what, answer] of asked) expect(answer, what).toEqual(NOTHING);
    expect([lines, e.speed]).toEqual([[], []]);
    await logged(async () => { await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: VISITOR }); });
    expect(e.speed).toEqual([asTimes(TIMES)]);
  });

  test("a load's times are not waited for either: a write to the times' dataset that never ends, that throws, or no binding for it at all, changes nothing of the answer; a point the binding did not take is not logged, and the beacons' dataset is not written instead", async () => {
    const e = edge();
    e.env.SPEED = { writeDataPoint: () => new Promise<never>(() => {}) as unknown as void };
    const waited = new Promise((done) => setTimeout(() => done("waited a second"), 1000));
    const lines = await logged(async () => {
      expect(await Promise.race([e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: VISITOR }).then(answered), waited])).toEqual(NOTHING);
      e.env.SPEED = { writeDataPoint: () => { throw new Error("Analytics Engine is not there"); } };
      expect(await answered(await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: VISITOR }))).toEqual(NOTHING);
      delete (e.env as Partial<Env>).SPEED;
      expect(await answered(await e.ask(TIMES_PATH, { method: "POST", body: JSON.stringify(TIMES), headers: VISITOR }))).toEqual(NOTHING);
    });
    expect([lines, e.points]).toEqual([[JSON.stringify(asTimes(TIMES))], []]);
  });
});

describe("/fonts/<name>", () => {
  const faceFiles = TYPEFACES.flatMap((face) => face.files.map((file) => fontFile(face, file)));
  // the files in fonts/ that are no curated face's: Inter's, the studio's own
  const otherFiles = readdirSync(fileURLToPath(new URL("../../../fonts", import.meta.url))).filter((n) => n.endsWith(".woff2") && !faceFiles.includes(n));
  const cardFiles = TYPEFACES.flatMap((face) => cardFace(face).files.map((file) => cardFile(face, file)));

  test("serves exactly the names fontFile gives for the curated faces, sixteen, never Inter's, nor the link preview image's files, which are the publish function's alone", () => {
    expect([...FONT_FILES]).toEqual(faceFiles);
    expect(FONT_FILES.size).toBe(16);
    expect(otherFiles.length).toBeGreaterThan(0);
    for (const name of otherFiles) expect(name.startsWith("inter-") && !FONT_FILES.has(name), name).toBe(true);
    expect(cardFiles).toHaveLength(13);
    for (const name of cardFiles) expect(FONT_FILES.has(name), name).toBe(false);
  });

  test("each file from R2, its bytes unchanged, with the headers the web app serves it with, on every host; and from the edge cache after", async () => {
    const e = edge();
    for (const name of [...faceFiles, ...otherFiles]) e.r2.set(fontKey(name), { body: new TextEncoder().encode(`bytes of ${name}`) });
    for (const host of ["scena.example", "links.piamorandi.it"]) for (const name of faceFiles) {
      const r = await e.ask(`/fonts/${name}`, { host });
      expect(r.status).toBe(200);
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*", etag: tag(fontKey(name)) });
      expect(await r.text()).toBe(`bytes of ${name}`);
    }
    expect(e.reads.r2).toEqual(faceFiles.map(fontKey));
    expect(e.reads.kv).toEqual([]);
  });

  test("a plain 404, kept five minutes, for any other name, Inter's included, asking R2 nothing; and for a name R2 does not have", async () => {
    const e = edge();
    for (const name of [...otherFiles, ...cardFiles]) e.r2.set(fontKey(name), { body: "not served" });
    const shantell = TYPEFACES[0]!;
    for (const name of [...otherFiles, ...cardFiles, fontFile(shantell, { ...shantell.files[0]!, sha256: "0".repeat(64) }), "shantell-sans-latin.woff2", "", "a/b.woff2", `${faceFiles[0]}/`, `x/${faceFiles[0]}`]) {
      const r = await e.ask(`/fonts/${name}`);
      expect([r.status, r.headers.get("content-type"), r.headers.get("cache-control")], name).toEqual([404, "text/plain; charset=utf-8", "public, max-age=300"]);
    }
    expect(e.reads.r2).toEqual([]);
    expect((await e.ask(`/fonts/${faceFiles[0]}`)).status).toBe(404);
    expect(e.reads.r2).toEqual([fontKey(faceFiles[0]!)]);
  });
});

describe("a page's link preview image", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  /** Pia's page published at REV2, with REV1 published before it: each revision's image beside its page. */
  const published = () => {
    const e = edge();
    e.point(handleKey("pia"), { pageId: PAGE, revisionId: REV2 });
    for (const rev of [REV1, REV2]) { e.publish(PAGE, rev, `<p>${rev}</p>`); e.r2.set(cardKey(PAGE, rev), { body: new Uint8Array([...PNG, rev.charCodeAt(0)]) }); }
    return e;
  };

  test("is under the page's address by its revision: the image of the revision live, and of one before while the page is published; a PNG, never sniffed, kept a year; a HEAD the same with no body; from the edge cache after", async () => {
    const e = published();
    for (const rev of [REV2, REV1]) {
      const r = await e.ask(cardPath("pia", rev));
      expect(r.status).toBe(200);
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, immutable", etag: tag(cardKey(PAGE, rev)) });
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([...PNG, rev.charCodeAt(0)]));
    }
    const head = await e.ask(cardPath("pia", REV2), { method: "HEAD" });
    expect([head.status, head.headers.get("content-type"), await head.text()]).toEqual([200, "image/png", ""]);
    expect(CARD_HEADERS).toEqual({ "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": OBJECT_CACHE });
    // one read of the pointer for all of it, and each image read from R2 once
    expect(e.reads).toEqual({ kv: [handleKey("pia")], r2: [cardKey(PAGE, REV2), cardKey(PAGE, REV1)] });
  });

  test("goes when the page does, within the isolate's minute: taken down, or the address released with nothing at it, is a plain 404, and R2 is not asked", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    for (const after of [{ pageId: PAGE, revisionId: null }, null]) {
      const e = published();
      expect((await e.ask(cardPath("pia", REV2))).status).toBe(200);
      if (after) e.point(handleKey("pia"), after); else e.kv.delete(handleKey("pia"));
      vi.advanceTimersByTime(POINTER_MS - 1);
      expect((await e.ask(cardPath("pia", REV2))).status, JSON.stringify(after)).toBe(200);
      vi.advanceTimersByTime(1);
      const r = await e.ask(cardPath("pia", REV2));
      expect([r.status, r.headers.get("content-type"), r.headers.get("location")], JSON.stringify(after)).toEqual([404, "text/plain; charset=utf-8", null]);
      expect(e.reads.r2, JSON.stringify(after)).toEqual([cardKey(PAGE, REV2)]);
    }
  });

  test("follows the page when its address changes: while the address it left is held, an image there is sent on to the same revision's at the new address, as the page is, by a redirect nothing keeps, and that image answers; once the hold has ended, the address answers an image as it answers the page", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T12:00:00Z") });
    const e = published(), until = new Date("2026-12-01T12:00:30Z");
    // Pia's page moved to pia-new without a publish: its live page's tags still name /pia/<REV2>.png
    e.point(handleKey("pia-new"), { pageId: PAGE, revisionId: REV2 });
    e.point(handleKey("pia"), { movedTo: "pia-new", until: until.toISOString() });
    for (const rev of [REV2, REV1]) {
      const image = await e.ask(cardPath("pia", rev)), page = await e.ask("/pia");
      expect([image.status, Object.fromEntries(image.headers)], rev).toEqual([page.status, { location: cardPath("pia-new", rev), "cache-control": page.headers.get("cache-control") }]);
      expect([page.status, page.headers.get("location"), page.headers.get("cache-control")]).toEqual([302, "/pia-new", "no-store"]);
      const there = await e.ask(image.headers.get("location")!);
      expect([there.status, there.headers.get("content-type")], rev).toEqual([200, "image/png"]);
      expect(new Uint8Array(await there.arrayBuffer()), rev).toEqual(new Uint8Array([...PNG, rev.charCodeAt(0)]));
    }
    // the end of the hold is read at each request, to the millisecond, as the page's is
    vi.setSystemTime(until.getTime() - 1);
    expect((await e.ask(cardPath("pia", REV2))).status).toBe(302);
    vi.setSystemTime(until);
    const image = await e.ask(cardPath("pia", REV2)), page = await e.ask("/pia");
    expect([image.status, image.headers.get("location"), image.headers.get("content-type"), image.headers.get("cache-control"), await image.text()])
      .toEqual([404, null, page.headers.get("content-type"), page.headers.get("cache-control"), await page.text()]);
    // R2 was asked for the images at the new address alone
    expect(e.reads.r2).toEqual([cardKey(PAGE, REV2), cardKey(PAGE, REV1)]);
  });

  test("is only ever the pointer's page's own: a revision of another page is nothing at this address, and a path that is not a handle and a revision's id to the letter asks nothing of KV or R2", async () => {
    const e = published();
    const OTHER = "6f1d2a3b-4c5d-4e6f-8a9b-000000000000", THEIRS = "33333333-2222-4333-8444-555555555555";
    e.point(handleKey("kim"), { pageId: OTHER, revisionId: THEIRS });
    e.r2.set(cardKey(OTHER, THEIRS), { body: PNG });
    // Kim's revision under Pia's address is a key of Pia's page, which R2 does not have
    expect((await e.ask(cardPath("pia", THEIRS))).status).toBe(404);
    expect(e.reads.r2).toEqual([cardKey(PAGE, THEIRS)]);
    const reads = { kv: e.reads.kv.length, r2: e.reads.r2.length };
    const lettered = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    for (const path of [`/Pia/${REV2}.png`, `/pia/${lettered.toUpperCase()}.png`, `/pia/${REV2}.PNG`, `/pia/${REV2}.png/`, `/pia/${REV2}`, `/pia/${REV2}.html`, `/pia/${REV2}.png.png`,
      `//pia/${REV2}.png`, `/pia//${REV2}.png`, `/pia/x/${REV2}.png`, `/pia/../${REV2}.png`, `/pia/%2e%2e%2f${REV2}.png`, `/pia/rev.png`, `/p/${REV2}.png`, `/_/${REV2}.png`, `/${"a".repeat(31)}/${REV2}.png`, `/pia/.png`]) {
      const r = await e.ask(path);
      expect([r.status, r.headers.get("content-type")], path).toEqual([404, "text/html; charset=utf-8"]);
    }
    expect({ kv: e.reads.kv.length, r2: e.reads.r2.length }).toEqual(reads);
    // on a custom hostname, which has its page at "/" alone, there is none
    e.point(hostKey("links.piamorandi.it"), { pageId: PAGE, revisionId: REV2 });
    expect((await e.ask(cardPath("pia", REV2), { host: "links.piamorandi.it" })).status).toBe(404);
    expect(e.reads.kv).not.toContain(hostKey("links.piamorandi.it"));
  });

  test("its key and its address are the contract's: the key is the page's beside its page's, and the path is read back to the handle and the revision it was made from, and from nothing else", () => {
    expect(cardKey(PAGE, REV1)).toBe(pageKey(PAGE, REV1).replace(/\.html$/, ".png"));
    expect(cardOf(cardPath("pia", REV1))).toEqual({ handle: "pia", revisionId: REV1 });
    expect(cardOf(cardPath("a-handle-as-long-as-one-can-b", REV2))).toEqual({ handle: "a-handle-as-long-as-one-can-b", revisionId: REV2 });
    for (const path of ["/pia", "/pia/", `/pia/${REV1}`, `pia/${REV1}.png`, `/pia/${REV1}.png?x`, `/pia/${REV1}.png#x`]) expect(cardOf(path), path).toBeNull();
  });
});

describe("the two pages", () => {
  test("say the approved words, lead to the landing page, take their typeface from /fonts/ and ask nothing of any other origin", () => {
    for (const [name, heading, text] of [["no-page", "No page here", "Nothing lives at this address. Check the link for a slip of the finger, or ask whoever sent it."],
      ["not-published", "Nothing here yet", "This page is not published at the moment. Come back in a while."]] as const) {
      const html = noticePage(name, APP);
      expect(html).toContain(`<title>${heading}</title>`);
      expect(html).toContain(`<h1 class="name">${heading}</h1>`);
      expect(html).toContain(`<p class="bio">${text}</p>`);
      expect(html).toContain(`<a class="btn" href="${APP}/">Make a page of your own</a>`);
      expect(html).toContain(`<p class="foot">Scena. An illustrated page for your links.</p>`);
      expect(html).toContain(`<link rel="preload" href="/fonts/${fontFile(TYPEFACES[0]!, TYPEFACES[0]!.files[0]!)}"`);
      expect(html).not.toContain("<script");
      // the button's is the one address in the page
      expect(html.match(/https?:\/\/[^\s"')]+/g)).toEqual([`${APP}/`]);
    }
  });

  test("are made for the app's origin, which comes from configuration and must be an http(s) address", async () => {
    expect(noticePage("no-page", "https://other.example")).toContain(`href="https://other.example/"`);
    const e = edge();
    for (const bad of ["javascript:alert(1)", "not a url", "ftp://app.scena.example"]) {
      e.env.APP_ORIGIN = bad;
      await expect(e.ask("/nobody"), bad).rejects.toThrow();
    }
    // an address with a path leads to its origin
    e.env.APP_ORIGIN = "https://app.scena.example/some/path?q=1";
    expect((await e.ask("/")).headers.get("location")).toBe(`${APP}/`);
  });
});
