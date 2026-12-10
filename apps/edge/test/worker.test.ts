// The Worker's handler (src/worker.ts) against stand-ins for KV, R2 and the edge cache, which
// count what is read and hold to what Cloudflare's own hold to; the contract (src/contract.ts);
// and its two pages (src/pages.ts). tools/verify-edge.ts runs the Worker itself, in workerd, and
// opens what it serves in Chrome.
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { RESERVED_HANDLES } from "@scena/db";
import { RUNTIME_SHA256 } from "@scena/renderer";
import { HANDLE_PATTERN, TYPEFACES, fontFile, isHandle } from "@scena/scene";
import { BEACON_BYTES, CLICK_PATH, HOST_MAX, VIEW_PATH, VIEWPORTS } from "@scena/scene/beacon";
import { cardFace, cardFile } from "@scena/scene/card";
import { CARD_HEADERS, FONT_FILES, FONT_HEADERS, OBJECT_CACHE, SCRIPT_SHA256, cardKey, cardOf, cardPath, fontKey, handleKey, hostKey, pageKey, readPointer } from "../src/contract.ts";
import { noticePage } from "../src/pages.ts";
import { POINTERS_KEPT, POINTER_MS, makeHandler, pageHeaders, type EdgeCache, type Env } from "../src/worker.ts";

const PAGE = "6f1d2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b", REV1 = "11111111-2222-4333-8444-555555555555", REV2 = "99999999-8888-4777-8666-555555555555";
/** The hash of a runtime other than today's: a page published with an older renderer. */
const OLD_SHA256 = createHash("sha256").update("the runtime of a month ago").digest("base64");
const APP = "https://app.scena.example";

/** A Worker with its own isolate memory, over stand-ins it is given, and what they were asked. */
function edge() {
  const kv = new Map<string, string>(), r2 = new Map<string, { body: string | Uint8Array<ArrayBuffer>; meta?: Record<string, string> }>();
  const kept = new Map<string, Response>(), put: { url: string; headers: Record<string, string> }[] = [];
  const reads = { kv: [] as string[], r2: [] as string[] };
  const waiting: Promise<unknown>[] = [];
  const env: Env = {
    POINTERS: { get: async (key, type) => { expect(type).toBe("json"); reads.kv.push(key); const v = kv.get(key); return v === undefined ? null : JSON.parse(v); } },
    FILES: { get: async (key) => { reads.r2.push(key); const o = r2.get(key); return o ? { body: new Response(o.body).body!, ...(o.meta ? { customMetadata: o.meta } : {}) } : null; } },
    PUBLIC_HOST: "scena.example",
    APP_ORIGIN: APP,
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
  async function ask(path: string, { host = "scena.example", method = "GET", body, headers }: { host?: string; method?: string; body?: string | ReadableStream<Uint8Array>; headers?: Record<string, string> } = {}): Promise<Response> {
    // a stream is sent as it comes (Node asks for that to be said)
    const init = { method, body, headers, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit;
    const answer = await handle(new Request(`https://${host}${path}`, init), env, { waitUntil: (p) => void waiting.push(p) }, cache);
    await Promise.all(waiting.splice(0));
    // the cookie rule, held for every answer the tests see
    expect(answer.headers.has("set-cookie"), `${method} ${host}${path}`).toBe(false);
    return answer;
  }
  const point = (key: string, pointer: unknown) => kv.set(key, JSON.stringify(pointer));
  const publish = (page: string, rev: string, body: string, sha: string | null = RUNTIME_SHA256) => r2.set(pageKey(page, rev), { body, ...(sha ? { meta: { [SCRIPT_SHA256]: sha } } : {}) });
  return { ask, env, kv, r2, kept, put, reads, point, publish };
}

const policyOf = (r: Response) => r.headers.get("content-security-policy") ?? "";

afterEach(() => { vi.useRealTimers(); });

describe("a published page", () => {
  test("is the stored file, with the policy as a header, the frame, referrer and type headers, and a minute in the browser", async () => {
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
    expect(Object.keys(Object.fromEntries(page.headers)).sort()).toEqual(["cache-control", "content-security-policy", "content-type", "referrer-policy", "x-content-type-options", "x-frame-options"]);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(Object.fromEntries(file.headers)).toEqual(Object.fromEntries(new Headers(FONT_HEADERS)));
    // and a copy whose hash is not one: the header allows no script, whatever the cache holds
    e.point(handleKey("other"), { pageId: PAGE, revisionId: REV2 });
    e.kept.set(`https://scena.example/${pageKey(PAGE, REV2)}`, new Response("stored", { headers: { [SCRIPT_SHA256]: `${RUNTIME_SHA256}' 'unsafe-inline` } }));
    expect(policyOf(await e.ask("/other"))).toBe(pageHeaders(null)["Content-Security-Policy"]);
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
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) for (const path of ["/_/v", "/_/c", "/pia", "/", "/_/v/", "/_/V", "/_/x"]) {
      if (method === "POST" && (path === "/_/v" || path === "/_/c")) continue;
      const r = await e.ask(path, { method });
      expect([r.status, r.headers.get("allow")], `${method} ${path}`).toEqual([405, "GET, HEAD"]);
    }
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("no handle can be one of the Worker's own paths: the handle rule refuses a leading _, and fonts is reserved", () => {
    expect(HANDLE_PATTERN.startsWith("^[a-z0-9]")).toBe(true);
    for (const h of ["_", "_v", "_c", "__"]) expect(isHandle(h)).toBe(false);
    expect(RESERVED_HANDLES).toContain("fonts");
    expect(RESERVED_HANDLES).toContain("_");
  });
});

describe("a page's beacons (plan §6.4), POST /_/v and /_/c", () => {
  const VIEW = { p: PAGE, r: REV1, ref: "l.instagram.com", w: "phone" }, CLICK = { p: PAGE, s: "shop" };
  /** A visitor's request as a browser sends it, with what it carries beside the body: none of it may reach the log. */
  const VISITOR = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Instagram 360.0", Cookie: "seen=1", "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "203.0.113.7", "Content-Type": "text/plain;charset=UTF-8", Referer: "https://scena.example/pia" };
  /** What the Worker logs while `fn` runs, a line for each call. */
  async function logged(fn: () => Promise<void>): Promise<string[]> {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try { await fn(); return log.mock.calls.map((c) => c.map(String).join(" ")); } finally { log.mockRestore(); }
  }
  const answered = async (r: Response) => [r.status, Object.fromEntries(r.headers), await r.text()];
  const NOTHING = [204, { "cache-control": "no-store" }, ""];

  test("a view and a click, on the public host and on a custom hostname, are answered 204 with no body and kept by nothing, and each is logged as one line of its checked values, the kind first; nothing of the request's address, headers or cookie is in it, and KV and R2 are not asked", async () => {
    const e = edge(), answers: unknown[] = [];
    const lines = await logged(async () => {
      for (const host of ["scena.example", "links.piamorandi.it"]) {
        answers.push(await answered(await e.ask(VIEW_PATH, { host, method: "POST", body: JSON.stringify(VIEW), headers: VISITOR })));
        answers.push(await answered(await e.ask(CLICK_PATH, { host, method: "POST", body: JSON.stringify(CLICK), headers: VISITOR })));
      }
    });
    expect(answers).toEqual([NOTHING, NOTHING, NOTHING, NOTHING]);
    const view = `{"kind":"view","p":"${PAGE}","r":"${REV1}","ref":"l.instagram.com","w":"phone"}`, click = `{"kind":"click","p":"${PAGE}","s":"shop"}`;
    expect(lines).toEqual([view, click, view, click]);
    for (const line of lines) for (const value of [...Object.values(VISITOR), "scena.example", "links.piamorandi.it", "/pia"]) expect(line, value).not.toContain(value);
    expect(e.reads).toEqual({ kv: [], r2: [] });
  });

  test("only the values it knows are taken, the class as the list spells it, the host in lowercase: another key in the body is not in the line; no referrer, each class, a host as long as one may be, a host with capitals (an Android app's, as Chrome names it) or with \"_\"", async () => {
    const e = edge();
    const longest = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(HOST_MAX - 3 * 64)}`;
    expect(longest).toHaveLength(HOST_MAX);
    // as a URL's hostname gives them: an app's keeps its capitals, a web host's may hold "_"
    expect([new URL("android-app://com.Slack/").hostname, new URL("https://My_Shop.Example.com/").hostname]).toEqual(["com.Slack", "my_shop.example.com"]);
    const hosts = [["L.Instagram.com", "l.instagram.com"], ["com.Slack", "com.slack"], ["com.UCMobile.intl", "com.ucmobile.intl"], ["my_shop.example.com", "my_shop.example.com"]];
    const bodies = [{ ...VIEW, x: "extra", ip: "203.0.113.7", kind: "click" }, { ...VIEW, ref: "" }, ...VIEWPORTS.map(([w]) => ({ ...VIEW, w })), { ...VIEW, ref: longest }, ...hosts.map(([ref]) => ({ ...VIEW, ref })), { ...CLICK, p: PAGE, r: REV1, extra: [1] }];
    const lines = await logged(async () => { for (const [i, b] of bodies.entries()) expect(await answered(await e.ask(i === bodies.length - 1 ? CLICK_PATH : VIEW_PATH, { method: "POST", body: JSON.stringify(b) }))).toEqual(NOTHING); });
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { kind: "view", ...VIEW }, { kind: "view", ...VIEW, ref: "" }, ...VIEWPORTS.map(([w]) => ({ kind: "view", ...VIEW, w })), { kind: "view", ...VIEW, ref: longest },
      ...hosts.map(([, ref]) => ({ kind: "view", ...VIEW, ref })), { kind: "click", ...CLICK },
    ]);
    expect(VIEWPORTS.map(([w]) => w)).toEqual(["phone", "tablet", "wider"]);
    // the longest view there can be is under the most of a body that is read
    expect(JSON.stringify({ ...VIEW, ref: longest, w: "tablet" }).length).toBeLessThanOrEqual(BEACON_BYTES);
  });

  test("anything that is not a beacon is answered the same, 204, and logs nothing: no body, not JSON, not an object, an id that is not the database's, a referrer that is not a host (a space, a line break, a port, a path, an empty label, a trailing \".\", an IPv6 address, too long), a class not in the list, a slot that is not one, a value missing or of another kind, a click's values at the view's path, or a body longer than a beacon can be", async () => {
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
      for (const b of views) expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: JSON.stringify(b) })), JSON.stringify(b)).toEqual(NOTHING);
      for (const b of clicks) expect(await answered(await e.ask(CLICK_PATH, { method: "POST", body: JSON.stringify(b) })), JSON.stringify(b)).toEqual(NOTHING);
      for (const body of raw) for (const path of [VIEW_PATH, CLICK_PATH]) expect(await answered(await e.ask(path, { method: "POST", body })), `${path} ${body.slice(0, 40)}`).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST" }))).toEqual(NOTHING);
    });
    expect(lines).toEqual([]);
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
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: endless }))).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: exactly }))).toEqual(NOTHING);
      expect(await answered(await e.ask(VIEW_PATH, { method: "POST", body: ` ${exactly}` }))).toEqual(NOTHING);
    });
    expect([cancelled, given <= BEACON_BYTES + 100]).toEqual([true, true]);
    expect(lines).toEqual([JSON.stringify({ kind: "view", ...VIEW })]);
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
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" });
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
      expect(Object.fromEntries(r.headers)).toEqual({ "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, immutable" });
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
