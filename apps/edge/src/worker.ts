// The Worker that serves published pages (docs/development-plan.md §6.2, docs/adr/0013-edge-worker.md).
// A handle on the public host, or the "/" of a custom hostname, is a pointer in KV, which the
// isolate keeps for a minute; a published pointer names a page in R2, which the edge cache keeps
// as long as it likes, since a revision never changes. The typefaces' files come the same way, and
// so does a page's link preview image, under the page's address and only while it shows the page
// or sends it on. A browser that has the very file its address leads to is told so, with no body.
// When KV cannot be read, an address is answered by the pointer the isolate read last, for a while;
// with none, or when R2 cannot be read, by a 503 of the Worker's own; and the log says so.
// Every answer is made here, with headers from this file and the contract alone: nothing read
// from storage reaches a header but a checked hash, nothing in a header comes from the request
// unchecked, and no answer sets a cookie. Nothing is asked of anything but the bindings, so the
// pages keep serving whatever state the app is in. A page's beacons (plan §6.4) are taken on
// every host and answered alike whatever they carry; a browser's is written to Analytics Engine,
// one data point of its checked values and the country Cloudflare gives, and logged as that point;
// a load's two times (plan §9.2) likewise, to a dataset of their own, with nothing beside them.
import { isHandle, isSafeId } from "@scena/scene";
import { BEACON_BYTES, CLICK_PATH, TIMES_PATH, VIEW_PATH, VIEWPORTS } from "@scena/scene/beacon";
import { BLOBS, CARD_HEADERS, DOUBLES, FONT_FILES, FONT_HEADERS, OBJECT_CACHE, SCRIPT_SHA256, cardKey, cardOf, cardPath, fontKey, handleKey, hostKey, isHost, isId, isTime, pageKey, readPointer, type Pointer } from "./contract.ts";
import { noticePage, type NoticeName } from "./pages.ts";

/** What the Worker is given (wrangler.jsonc), and only what it uses of KV, R2 and Analytics Engine. */
export interface Env {
  /** KV: the pointers, by handleKey and hostKey (contract.ts) */
  POINTERS: { get(key: string, type: "json"): Promise<unknown> };
  /** R2: the pages and the typefaces' files, by pageKey and fontKey */
  FILES: { get(key: string): Promise<{ body: ReadableStream; customMetadata?: Record<string, string> } | null> };
  /** Analytics Engine: a data point for each beacon taken, its blobs in the order of BLOBS; the runtime writes it after the answer */
  BEACONS: { writeDataPoint(point: { indexes: string[]; blobs: string[] }): void };
  /** Analytics Engine, the times' own dataset (SPEED_DATASET): a data point for each load's times taken, its doubles in the order of DOUBLES */
  SPEED: { writeDataPoint(point: { indexes: string[]; doubles: number[] }): void };
  /** The public host, where pages are at their handles: scena.example */
  PUBLIC_HOST: string;
  /** The web app's origin, where the landing page is: https://app.scena.example */
  APP_ORIGIN: string;
  /**
   * For whoever waits for a pointer to be read again on this machine (tools/stand-ins.ts): how long the
   * isolate keeps one, in milliseconds, when that is less than POINTER_MS. Nothing makes it more, and
   * wrangler.jsonc does not name it: a deployed Worker keeps a pointer for the minute.
   */
  SHORTER_POINTER_MS?: string;
}

/** The edge cache (the Cache API), as far as the Worker uses it. */
export interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

/** What the runtime gives a request to finish after its answer. */
export interface Waits {
  waitUntil(promise: Promise<unknown>): void;
}

/** How long the isolate keeps a pointer, found or not: a republish shows within the minute (plan §6.2). */
export const POINTER_MS = 60_000;
const keptFor = (env: Env): number => { const ms = Number(env.SHORTER_POINTER_MS); return ms > 0 && ms < POINTER_MS ? ms : POINTER_MS; };
/** How many pointers it keeps at most: past that, the one read longest ago goes. */
export const POINTERS_KEPT = 1000;

/** A published page: a visitor's browser asks again after a minute, the address may point elsewhere by then. */
const PAGE_CACHE = "public, max-age=60, stale-while-revalidate=600";
/** The Worker's own answers, its two pages among them. */
const OWN_CACHE = "public, max-age=300";
/**
 * How long after it was read a pointer is still gone by when KV cannot be read again, its minute among
 * them: as long as a browser may show a page it has kept (PAGE_CACHE, a minute and ten more). What is
 * answered by it past its minute is for a browser to ask about before it shows it again (ASK_FIRST), so
 * that a page taken down is on nobody's screen later than it could be with KV answering
 * (docs/adr/0013-edge-worker.md, "What issue 117 adds").
 */
export const POINTER_LAST_MS = 660_000;
const ASK_FIRST = "no-cache";

// A base64 SHA-256: the only thing read from storage that is written into a header.
const SHA256 = /^[A-Za-z0-9+/]{43}=$/;

/** The headers of every page the Worker serves, its own included; the script allowed is the page's own, by hash, or none. */
export function pageHeaders(scriptSha256: string | null): Record<string, string> {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": [
      "default-src 'none'",
      `script-src ${scriptSha256 !== null && SHA256.test(scriptSha256) ? `'sha256-${scriptSha256}'` : "'none'"}`,
      "style-src 'unsafe-inline'", "font-src 'self'", "img-src 'self' data:", "connect-src 'self'",
      "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join("; "),
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
  };
}

const plain = (status: number, text: string, more: Record<string, string> = {}) =>
  new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": OWN_CACHE, "X-Content-Type-Options": "nosniff", ...more } });

/**
 * The tag an object is served with (ETag): its key, since what is under a key never changes, so that
 * nothing is hashed or kept for it, and it is one for every visitor. A weak one: Cloudflare may
 * compress a page on its way, and would then make a strong tag weak, or take it off.
 */
const tagOf = (key: string): string => `W/"${key}"`;
/** Whether the asker has what `tag` names already, by its If-None-Match: a list of tags, weak or strong alike, or "*", whatever there is. */
const hasIt = (request: Request, tag: string | null): boolean =>
  tag !== null && (request.headers.get("if-none-match") ?? "").split(",").map((t) => t.trim()).some((t) => t === "*" || t.replace(/^W\//, "") === tag.slice(2));

/** KV or R2 could not be read, and there is nothing to answer with in its place: a 503 (handle), once the log has it (unread). */
class Unread extends Error {}
/**
 * A read of KV or R2 that failed, in the Worker's log: one line, as a data point's is, of the key asked
 * for (an address's or a file's, nothing of the visitor's), what the failure said, and how old, in
 * seconds, the pointer gone by in its place is: null for none, and a 503.
 */
function unread(key: string, e: unknown, instead: number | null = null): Unread {
  console.error(JSON.stringify({ unread: key, why: e instanceof Error ? e.message : String(e), instead }));
  return new Unread(key);
}

const redirect = (status: 301 | 302, location: string, cache: string) =>
  new Response(null, { status, headers: { Location: location, "Cache-Control": cache } });

/** The app's origin, from configuration; a value that is not an http(s) address stops the Worker, rather than leading anywhere. */
function appOrigin(env: Env): string {
  const app = new URL(env.APP_ORIGIN);
  if (app.protocol !== "https:" && app.protocol !== "http:") throw new Error("APP_ORIGIN must be an http(s) origin");
  return app.origin;
}

const notice = (env: Env, name: NoticeName, status = 404, cache = OWN_CACHE) =>
  new Response(noticePage(name, appOrigin(env)), { status, headers: { ...pageHeaders(null), "Cache-Control": cache } });

type Kind = "view" | "click" | "times";
/**
 * A beacon as the Worker takes it, by the names of its data point's blobs (BLOBS): the values of its
 * body that passed their rules, "" for those its kind has none of, and the country; nothing else of
 * the request.
 */
type Beacon = Record<(typeof BLOBS)[number], string>;
/**
 * A load's times as the Worker takes them, by the names of their data point's doubles (DOUBLES), 0
 * for an INP the load has none of, and the page they are of: nothing else of the body, and nothing
 * of the request, the country included.
 */
type Times = Record<(typeof DOUBLES)[number], number> & { page: string };

/**
 * What the agent of a bot that wears a browser's says of it, in lowercase: crawlers' renderers,
 * link previews, performance monitors, headless browsers. Ours, and short: plain words, not
 * patterns, so that nothing can take long; and none that the fields an app's own browser adds could
 * hold (Instagram's names the phone's brand, model, codename and chipset, and Facebook's its maker:
 * "CUBOT/CUBOT; CUBOT X19;", "Xiaomi/Redmi; 22101316G; ruby;"), which is why there is no "bot/" or
 * "curl" here. Every other client (curl, wget, Python, Go, Node, Java and the rest) is a bot by its
 * agent's first word (isBot). A bot that says it is a browser is not caught here.
 */
const BOTS = [
  // what crawlers and their renderers say of themselves: "(compatible; Googlebot/2.1;", a page about them ("+http://…/bot.html")
  "compatible;", "+http",
  // link previews in a browser's agent: iMessage's (Facebook's name), Skype's, Snapchat's ("Snap URL Preview Service")
  "facebookexternalhit", "skypeuripreview", "url preview",
  // performance and uptime monitors in a browser's agent: PageSpeed Insights ("Chrome-Lighthouse"), GTmetrix, WebPageTest, StatusCake
  "chrome-lighthouse", "gtmetrix", "ptst/", "statuscake",
  // headless browsers and automation
  "headless", "phantomjs", "jsdom", "cypress/",
];
/** How much of a user agent is looked at: a browser's says what it is within a few hundred characters. */
const AGENT_MAX = 512;

/**
 * Whether a request is a bot's: it has no user agent, or one that does not begin "Mozilla/", as every
 * browser's does but Opera Mini's (a beacon is sent by a page's script alone), or one that says it
 * is a bot (BOTS).
 * Only its first AGENT_MAX characters are looked at, however long it is; it is read here and kept
 * nowhere.
 */
function isBot(agent: string | null): boolean {
  if (!agent?.startsWith("Mozilla/")) return true;
  const said = agent.slice(0, AGENT_MAX).toLowerCase();
  return BOTS.some((word) => said.includes(word));
}

/**
 * The country Cloudflare gives a request (`request.cf.country`, which it works out from the
 * connection's address; the Worker never reads the address), when it is a country: two capital
 * letters, but "XX", Cloudflare's own for not known. Anything else is "": no `cf` at all, a `cf`
 * without a country, and "T1", Cloudflare's mark for Tor, which is no country and would say how the
 * visitor connects. Nothing else of `cf` is read.
 */
function countryOf(request: Request): string {
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "";
}

/**
 * A body as text, read no further than BEACON_BYTES: null once it would take more, the rest not
 * read. Whatever the request says of its length, only what arrives is counted.
 */
async function shortBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const kept = new Uint8Array(BEACON_BYTES);
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return new TextDecoder().decode(kept.subarray(0, size));
    if (size + value.byteLength > BEACON_BYTES) {
      await reader.cancel();
      return null;
    }
    kept.set(value, size);
    size += value.byteLength;
  }
}

/**
 * The beacon of `kind` a request to its path (VIEW_PATH, CLICK_PATH or TIMES_PATH) carries, or null
 * for anything that is not one: a request from a bot (isBot), a body longer than a beacon can be, one
 * that is not JSON, or a value that fails its rule (a page's or a revision's id is the database's
 * UUID, a slot's id the scene package's rule for one, the referrer a host once lowercased, the
 * viewport one of VIEWPORTS, a time whole milliseconds above nothing and under TIME_MAX, and a load's
 * INP that or not there at all). Those values are taken, all but the revision, which is held to its
 * rule and kept nowhere, since nothing reads it; with a view's or a click's the country (countryOf),
 * and with a load's times nothing: not the country, nor anything else of the request. The
 * viewport's class is the plan's device. Nothing else of the request (its address, its user agent,
 * its other headers, the rest of its body) is in what this gives. It is the one place a request
 * becomes a beacon.
 */
async function beaconOf(request: Request, kind: Kind): Promise<Beacon | Times | null> {
  if (isBot(request.headers.get("user-agent"))) return null;
  const text = await shortBody(request);
  if (text === null) return null;
  let body: unknown;
  try { body = JSON.parse(text); } catch { return null; }
  if (typeof body !== "object" || body === null) return null;
  const { p, r, ref, w, s, l, i } = body as Record<string, unknown>;
  if (!isId(p)) return null;
  if (kind === "times") return isTime(l) && (i === undefined || isTime(i)) ? { page: p, lcp: l, inp: i ?? 0 } : null;
  const country = countryOf(request);
  if (kind === "click") return isSafeId(s) ? { page: p, kind, slot: s, referrer: "", device: "", country } : null;
  // the class as the list has it, not as the body spelt it; the host in lowercase, as a host is one name in any case
  const device = VIEWPORTS.find(([name]) => name === w)?.[0], host = typeof ref === "string" ? ref.toLowerCase() : null;
  return isId(r) && host !== null && isHost(host) && device ? { page: p, kind, slot: "", referrer: host, device, country } : null;
}

/**
 * The beacons' answer, the same whatever was sent, so that it says nothing to whoever sends it:
 * no body, kept by nothing. A beacon is one data point, given to Analytics Engine and not waited
 * for, a view or a click to BEACONS and a load's times to SPEED, each dataset's readers meeting
 * only their own: where there is no binding, or it fails, the count is lost and the answer is the same. A
 * point the binding took is logged, one line of the values it holds, which hold no line break: the
 * one place the local checks can see it (Wrangler's local binding keeps nothing), and so a binding
 * that is not there shows; in production a line seen only while someone tails the Worker, its logs
 * being off. Anything else writes and logs nothing.
 */
async function beacon(request: Request, env: Env, kind: Kind): Promise<Response> {
  const taken = await beaconOf(request, kind);
  if (taken) {
    const write = <P>(dataset: { writeDataPoint(point: P): void }, point: P) => {
      dataset.writeDataPoint(point);
      console.log(JSON.stringify(point));
    };
    try {
      if ("lcp" in taken) write(env.SPEED, { indexes: [taken.page], doubles: DOUBLES.map((name) => taken[name]) });
      else write(env.BEACONS, { indexes: [taken.page], blobs: BLOBS.map((name) => taken[name]) });
    } catch { /* lost, as above */ }
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

/**
 * An address a page left: what was asked of it is sent on to `to`, the same thing at the page's
 * handle now, for the hold alone, and kept by nothing past it: the address may be someone else's
 * afterwards. The page and its link preview image are both sent on by this, so the image follows
 * the page.
 */
const left = (env: Env, pointer: { movedTo: string; until: string }, onPublicHost: boolean, to: string) =>
  onPublicHost && Date.now() < Date.parse(pointer.until) ? redirect(302, to, "no-store") : notice(env, "no-page");

/** One isolate's handler, with its own memory of pointers. */
export function makeHandler() {
  const kept = new Map<string, { at: number; pointer: Pointer | null }>();

  /** An address's pointer; `late`, when KV could not be read and it is the last one read, past its minute (POINTER_LAST_MS). */
  async function pointerAt(env: Env, key: string): Promise<{ pointer: Pointer | null; late?: true }> {
    const now = Date.now(), had = kept.get(key);
    if (had && now - had.at < keptFor(env)) return { pointer: had.pointer };
    let pointer: Pointer | null;
    try {
      pointer = readPointer(await env.POINTERS.get(key, "json"));
    } catch (e) {
      if (!had || now - had.at >= POINTER_LAST_MS) throw unread(key, e);
      unread(key, e, Math.floor((now - had.at) / 1000));
      return { pointer: had.pointer, late: true };
    }
    kept.delete(key); // to the end of the order, as the newest
    kept.set(key, { at: now, pointer });
    if (kept.size > POINTERS_KEPT) kept.delete(kept.keys().next().value!);
    return { pointer };
  }

  // An object, from the edge cache or else from R2 into it, keyed by the object and not by the
  // address asked for, so every address that leads to it shares one copy. What the cache keeps is
  // the object's body, an immutable lifetime and its script's hash; never a visitor's headers. The
  // cache is what there is of a body when R2 cannot be read, and it is asked first; the isolate keeps none.
  async function stored(env: Env, cache: EdgeCache, ctx: Waits, key: string): Promise<Response | null> {
    const id = new Request(`https://${env.PUBLIC_HOST}/${key}`);
    const hit = await cache.match(id);
    if (hit) return hit;
    let object: Awaited<ReturnType<Env["FILES"]["get"]>>;
    try { object = await env.FILES.get(key); } catch (e) { throw unread(key, e); }
    if (!object) return null;
    const hash = object.customMetadata?.[SCRIPT_SHA256];
    const fresh = new Response(object.body, { headers: { "Cache-Control": OBJECT_CACHE, ...(hash !== undefined && SHA256.test(hash) ? { [SCRIPT_SHA256]: hash } : {}) } });
    ctx.waitUntil(cache.put(id, fresh.clone()));
    return fresh;
  }

  // What an address's pointer leads to, as `lead` answers it: by a pointer past its minute, one a
  // browser asks about before it shows it again, unless nothing may keep it at all (a redirect).
  async function byPointer(env: Env, key: string, lead: (pointer: Pointer | null) => Response | Promise<Response>): Promise<Response> {
    const { pointer, late } = await pointerAt(env, key), answer = await lead(pointer);
    if (late && answer.headers.get("Cache-Control") !== "no-store") answer.headers.set("Cache-Control", ASK_FIRST);
    return answer;
  }

  async function page(env: Env, cache: EdgeCache, ctx: Waits, pointer: Pointer | null, onPublicHost: boolean): Promise<Response> {
    if (!pointer) return notice(env, "no-page");
    if ("movedTo" in pointer) return left(env, pointer, onPublicHost, `/${pointer.movedTo}`);
    if (pointer.revisionId === null) return notice(env, "not-published");
    const key = pageKey(pointer.pageId, pointer.revisionId), html = await stored(env, cache, ctx, key);
    // a pointer to a page R2 does not have: ours to mend, so not kept anywhere meanwhile
    if (!html) return notice(env, "not-published", 503, "no-store");
    return new Response(html.body, { headers: { ...pageHeaders(html.headers.get(SCRIPT_SHA256)), "Cache-Control": PAGE_CACHE, ETag: tagOf(key) } });
  }

  // A page's link preview image, served while its address shows the page: the handle's pointer is
  // asked as the page's is, so the image goes when the page does (taken down or released), within
  // the same minute, and follows it when it moves: at an address the page left, the same revision's
  // image at its new one, as the page is sent on (the live page's tags still name the image at the
  // address it was published at). Its key is the pointer's page with the revision the path names:
  // that page's own image of a revision, the live one or one before, or nothing.
  async function card(env: Env, cache: EdgeCache, ctx: Waits, pointer: Pointer | null, revisionId: string): Promise<Response> {
    if (pointer && "movedTo" in pointer) return left(env, pointer, true, cardPath(pointer.movedTo, revisionId));
    if (!pointer || pointer.revisionId === null) return plain(404, "Not found");
    return file(env, cache, ctx, cardKey(pointer.pageId, revisionId), CARD_HEADERS);
  }

  /** A file of R2's as it is, with `headers` and its tag, or a plain 404 when there is none. */
  async function file(env: Env, cache: EdgeCache, ctx: Waits, key: string, headers: Record<string, string>): Promise<Response> {
    const object = await stored(env, cache, ctx, key);
    return object ? new Response(object.body, { headers: { ...headers, ETag: tagOf(key) } }) : plain(404, "Not found");
  }

  async function route(request: Request, env: Env, cache: EdgeCache, ctx: Waits): Promise<Response> {
    const url = new URL(request.url), path = url.pathname;
    // the typefaces' files, on every host: a page asks its own origin for them
    if (path.startsWith("/fonts/")) {
      const name = path.slice("/fonts/".length);
      return FONT_FILES.has(name) ? file(env, cache, ctx, fontKey(name), FONT_HEADERS) : plain(404, "Not found");
    }
    if (url.hostname !== env.PUBLIC_HOST) {
      // a custom hostname has its page at "/" and nothing else
      return path === "/" ? byPointer(env, hostKey(url.hostname), (pointer) => page(env, cache, ctx, pointer, false)) : notice(env, "no-page");
    }
    if (path === "/") {
      // the public host's own "/" is the landing page, in the app; the badge's ?from= goes with it when it is a handle
      const from = url.searchParams.get("from");
      return redirect(302, `${appOrigin(env)}/${from !== null && isHandle(from) ? `?from=${from}` : ""}`, OWN_CACHE);
    }
    // "Report this page", at the foot of a published page: the app's report page for that address,
    // built from the checked handle; anything else under /report/ leads nowhere. Nothing is asked
    // of KV: whether a page is live there is the app's to say.
    if (path.startsWith("/report/")) {
      const handle = path.slice("/report/".length);
      return isHandle(handle) ? redirect(302, `${appOrigin(env)}/report/${handle}`, OWN_CACHE) : notice(env, "no-page");
    }
    // "Privacy", at the foot of a published page: the app's Privacy page, as "Report this page" is
    // sent on; the path to the letter, and nothing below it. "privacy" is a reserved handle, so no
    // page is at this address.
    if (path === "/privacy") return redirect(302, `${appOrigin(env)}/privacy`, OWN_CACHE);
    // a handle's link preview image: exactly a handle and a revision's id, or nothing of the kind
    const image = cardOf(path);
    if (image) return byPointer(env, handleKey(image.handle), (pointer) => card(env, cache, ctx, pointer, image.revisionId));
    // one segment, perhaps with a slash after it; anything deeper, or not a handle in any case, asks nothing of KV
    const asked = /^\/([^/]+)\/?$/.exec(path)?.[1];
    const handle = asked?.toLowerCase();
    if (!handle || !isHandle(handle)) return notice(env, "no-page");
    // a handle is lowercase, and has no slash after it: /Pia and /pia/ are /pia, built from the checked handle
    if (handle !== asked || path.endsWith("/")) return redirect(301, `/${handle}`, OWN_CACHE);
    return byPointer(env, handleKey(handle), (pointer) => page(env, cache, ctx, pointer, true));
  }

  return async function handle(request: Request, env: Env, ctx: Waits, cache: EdgeCache): Promise<Response> {
    // a page's beacons, on every host it can be served on; any other POST, as any other method, is refused
    if (request.method === "POST") {
      const path = new URL(request.url).pathname;
      const kind = path === VIEW_PATH ? "view" : path === CLICK_PATH ? "click" : path === TIMES_PATH ? "times" : null;
      if (kind) return beacon(request, env, kind);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed", { Allow: "GET, HEAD" });
    const answer = await route(request, env, cache, ctx).catch((e: unknown) => {
      // storage could not be read, and nothing stands in for it: "Nothing here yet", as for a page whose file is not there
      if (e instanceof Unread) return notice(env, "not-published", 503, "no-store");
      throw e;
    });
    // What the asker has already, 304: asked once the address has led to it, so that only what is there
    // now is ever said to be; with the headers of the 200, but for the type, which is of a body
    const had = hasIt(request, answer.headers.get("ETag"));
    if (request.method === "GET" && !had) return answer;
    await answer.body?.cancel();
    if (had) answer.headers.delete("Content-Type");
    return new Response(null, { status: had ? 304 : answer.status, headers: answer.headers });
  };
}
