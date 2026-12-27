// The edge Worker (apps/edge, docs/adr/0013-edge-worker.md) run in workerd through Wrangler's
// Miniflare, its KV and R2 filled the way the publish pipeline will fill them (pages rendered with
// their typefaces at /fonts/, the files of fonts/, the pointers), and asked over HTTP, as curl asks,
// and opened in headless Chrome. The issue's three lines: a published handle is its file with the
// headers, its script running under the header's policy, its drawing tapped, its typeface from
// /fonts/, nothing asked of another origin, no cookie; an unknown handle is the styled 404, light and
// dark, at a phone's width and a laptop's (the pictures go to tools/out/), with its layout shift;
// and the pages keep serving with the app pointed at nothing: the Worker asks nothing of anything
// but its bindings, which a control Worker shows would be seen. Then a custom hostname (and what its
// page names: the same file, its addresses the public host's, item 22), the
// address a page left, a page not published, a republish within the minute and not before the
// pointer changes, a page served twice from one read of R2, a HEAD, the fonts, a page's link
// preview image beside it, and the isolate's memory of pointers staying bounded. What the asker has
// already is a 304 with no body, and never where the address holds something else by now; a read of KV
// or R2 that fails is answered by the pointer read last, or by the Worker's own 503, and is in its log;
// and what Chrome asks for on a first visit, and on coming back, as the wire has it. A page's two
// beacons (plan §6.4), as curl sends them and as Chrome does under the page's policies, each
// answered 204: a browser's written as one data point of its checked values and its country, which
// the check sees in the Worker's log, where the Worker logs each point it writes, since the local
// Analytics Engine keeps none; what is not one, and a bot's (curl itself, Chrome headless as it
// is), written not at all. A load's two times (plan §9.2) the same way, each one data point of the
// page and the two times in a dataset of their own, with nothing of the request. axe runs on a published page as the Worker serves it and on the two pages
// (docs/research/a11y-m2.md).
//   pnpm verify:edge
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { RUNTIME_JS, RUNTIME_SHA256 } from "@scena/renderer";
import { DEFAULT_TYPEFACE, TYPEFACES, fontFile, publicUrl } from "@scena/scene";
import { BEACON_BYTES, CLICK_PATH, TIMES_PATH, VIEW_PATH } from "@scena/scene/beacon";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { CARD_HEADERS, FONT_FILES, FONT_HEADERS, SCRIPT_SHA256, cardKey, cardPath, fontKey, handleKey, hostKey, pageKey, type Pointer } from "../apps/edge/src/contract.ts";
import { POINTERS_KEPT } from "../apps/edge/src/worker.ts";
import { startAsker, startEdge, startEdgeWithoutFiles, type LocalWorker } from "../apps/edge/local.ts";
import { drawCard } from "../apps/web/publishing/card.ts";
import { renderPublished } from "../apps/web/publishing/decide.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { LOOKS, axe, look, type AxeFinding } from "./a11y.ts";
import { launch, repoRoot, type Browser, type Page } from "./cdp.ts";
import { BUDGET, answerAway, changeDocument, checks, facesOf, hide, isFace, originOf, pointsLogged, settled } from "./checks.ts";
import { SHIFTS, TWO_FRAMES, fits, heldOver, noSystemFace, systemFace, widthHeld } from "./typeface-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";

const out = join(repoRoot, "tools", "out");
mkdirSync(out, { recursive: true });
const { check, failed } = checks();

/** The app's origin, pointed at nothing: .invalid never resolves. */
const APP = "https://app.scena.invalid";
/** How a page says it has no icon, as the renderer writes it. */
const NO_ICON = `<link rel="icon" href="data:,">\n`;
/** How long the isolate keeps a pointer, as the issue says it: the check's own number, not the Worker's. */
const MINUTE = 60_000;
/** The tag an object of R2's is served with: its key, weak. */
const tagOf = (key: string) => `W/"${key}"`;
/** What a Worker logged of the reads of KV and R2 that failed, a line of JSON each. */
const unreadOf = (worker: LocalWorker) => worker.logs().filter((l) => l.level === "error").flatMap((l) => { try { const line = JSON.parse(l.message); return typeof line.unread === "string" ? [line as { unread: string; why: string; instead: number | null }] : []; } catch { return []; } });

// ── the control: a Worker that asks the network is seen doing it ──────────────────────────
const asked: string[] = [];
const asker = await startAsker(`${APP}/ping`, (u) => asked.push(u));
try {
  await (await fetch(`${asker.origin}/`)).text();
} finally {
  await asker.close();
}
check("the control: a Worker run here that asks the network for an address is seen asking it, and refused", asked.join() === `${APP}/ping`, asked);

// ── a Worker that cannot read R2: its own page, and its log ───────────────────────────────
const outbound: string[] = [];
const noFiles = await startEdgeWithoutFiles({ PUBLIC_HOST: "127.0.0.1", APP_ORIGIN: APP }, (u) => outbound.push(u));
try {
  const at = { pageId: randomUUID(), revisionId: randomUUID() }, font = [...FONT_FILES][0]!;
  await noFiles.bindings.POINTERS.put(handleKey("pia"), JSON.stringify(at));
  const answers = await Promise.all(["/pia", cardPath("pia", at.revisionId), `/fonts/${font}`].map(async (path) => {
    const r = await fetch(`${noFiles.origin}${path}`);
    return { path, status: r.status, cache: r.headers.get("cache-control"), policy: r.headers.get("content-security-policy") ?? "", tag: r.headers.get("etag"), html: await r.text() };
  }));
  const unread = await settled(() => Promise.resolve(unreadOf(noFiles)), (l) => l.length >= 3, 5000), other = noFiles.logs().filter((l) => l.level === "error").length - unread.length;
  check("R2 that cannot be read, for a page, its image or a typeface's file the edge cache does not have: the Worker's own page, a 503 kept by nothing, and a line of its log for each, naming the file; nothing uncaught",
    answers.every((a) => a.status === 503 && a.cache === "no-store" && a.policy.includes("script-src 'none'") && a.tag === null && a.html.includes(`<h1 class="name">Nothing here yet</h1>`))
    && unread.map((l) => l.unread).sort().join() === [pageKey(at.pageId, at.revisionId), cardKey(at.pageId, at.revisionId), fontKey(font)].sort().join() && unread.every((l) => l.why !== "" && l.instead === null) && other === 0,
    { answers: answers.map(({ path, status, cache }) => ({ path, status, cache })), unread, other });
} finally {
  await noFiles.close();
}

// ── the edge, its public host "localhost", a custom hostname "127.0.0.1" ─────────────────────
const edge: LocalWorker = await startEdge({ PUBLIC_HOST: "localhost", APP_ORIGIN: APP }, (u) => outbound.push(u));
const port = new URL(edge.origin).port;
const PUBLIC = `http://localhost:${port}`, CUSTOM = `http://127.0.0.1:${port}`;
const chrome: Browser = await launch({ fileAccess: false });

interface Answer { status: number; headers: Record<string, string>; body: Buffer }
/** A request as curl sends one: to the Worker's port, with the Host header given, and the headers and the body given, nothing else. */
function ask(path: string, { host = `localhost:${port}`, method = "GET", headers = {}, body }: { host?: string; method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { ...headers, host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode!, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])), body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end(body);
  });
}
/** The data points the Worker has written since its `from`th line of log: the lines that are one, as they were written. */
const pointLines = (from: number) => pointsLogged(edge.logs().slice(from));
/** A data point's line, as the plan has it: index the page, then the six blobs in the plan's order. */
const pointLine = (page: string, kind: string, slot: string, referrer: string, device: string, country: string) => JSON.stringify({ indexes: [page], blobs: [page, kind, slot, referrer, device, country] });
/** An answer's own headers: without those that only carry it (length, chunks, the connection, the date). */
const own = (a: Answer) => Object.fromEntries(Object.entries(a.headers).filter(([k]) => !/^(content-length|transfer-encoding|connection|keep-alive|date)$/.test(k)));
/**
 * What a browser asks the Worker for, as the wire has it: a server of its own origin in front of it that
 * hands on each request and its answer as they come, and keeps the path, the tag the browser says it has,
 * and the answer's status and the bytes of its body. Chrome's protocol does not tell of its ask for an icon.
 */
async function onTheWire() {
  const seen: { path: string; had: string | null; status: number; bytes: number }[] = [];
  const server = createServer((req, res) => {
    req.pipe(request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: req.headers }, async (answer) => {
      res.writeHead(answer.statusCode!, answer.headers);
      let bytes = 0;
      for await (const chunk of answer) { bytes += (chunk as Buffer).length; res.write(chunk); }
      res.end();
      seen.push({ path: req.url!, had: req.headers["if-none-match"] ?? null, status: answer.statusCode!, bytes });
    }).on("error", () => res.destroy()));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { origin: `http://localhost:${(server.address() as AddressInfo).port}`, seen, close: () => { server.close(); server.closeAllConnections(); } };
}
const sha256 = (b: Buffer | string, as: "hex" | "base64") => createHash("sha256").update(b).digest(as);

try {
  // ── filled as the pipeline will: the files of fonts/, the pages, then the pointers ─────────
  for (const name of readdirSync(FONTS_DIR).filter((n) => n.endsWith(".woff2"))) await edge.bindings.FILES.put(fontKey(name), readFileSync(join(FONTS_DIR, name)));
  const page = (html: string, sha: string, ids = { page: randomUUID(), revision: randomUUID() }) => ({ html, sha, id: ids.page, rev: ids.revision });
  const upload = async (p: ReturnType<typeof page>) => { await edge.bindings.FILES.put(pageKey(p.id, p.rev), p.html, { customMetadata: { [SCRIPT_SHA256]: p.sha } }); };
  const point = (key: string, pointer: Pointer) => edge.bindings.POINTERS.put(key, JSON.stringify(pointer));
  const published = (p: ReturnType<typeof page>): Pointer => ({ pageId: p.id, revisionId: p.rev });

  // as a publish renders it (renderPublished): its link preview image named, the badge on, so its foot has its three links, and the ids it is stored under for its beacons
  const piaIds = { page: randomUUID(), revision: randomUUID() };
  const PIA = page(renderPublished(DESK_SCENE, asPublished(PIA_PAGE, "pia"), piaIds), RUNTIME_SHA256, piaIds);
  // A page rendered last month: its runtime is not today's (other bytes, the same behaviour), and
  // its own policy and its object's metadata name that runtime's hash, as they did when it was made.
  const OLD_JS = `${RUNTIME_JS}/* the runtime of an older renderer */`, OLD_SHA = sha256(OLD_JS, "base64");
  const OLD = page(PIA.html.replace(RUNTIME_JS, () => OLD_JS).replace(`'sha256-${RUNTIME_SHA256}'`, () => `'sha256-${OLD_SHA}'`), OLD_SHA);
  // the control: the same file, served with today's hash, as a Worker that named the renderer's would serve it
  const OLD_AS_TODAY = page(OLD.html, RUNTIME_SHA256);
  const CACHED = page(PIA.html.replace("<title>Pia Morandi</title>", "<title>Pia Morandi, once</title>"), RUNTIME_SHA256);
  // the control: the page saying nothing of an icon, and its own policy letting it have its host's, which it
  // otherwise refuses it (Chrome holds an icon to img-src)
  const SILENT = page(PIA.html.replace(NO_ICON, "").replace("img-src data:;", "img-src 'self' data:;"), RUNTIME_SHA256);
  for (const p of [PIA, OLD, OLD_AS_TODAY, CACHED, SILENT]) await upload(p);
  const now = Date.now();
  await point(handleKey("pia"), published(PIA));
  await point(handleKey("old-runtime"), published(OLD));
  await point(handleKey("old-runtime-today"), published(OLD_AS_TODAY));
  await point(handleKey("cached"), published(CACHED));
  await point(handleKey("silent"), published(SILENT));
  await point(handleKey("not-yet"), { pageId: randomUUID(), revisionId: null });
  await point(handleKey("broken"), { pageId: randomUUID(), revisionId: randomUUID() });
  await point(handleKey("pia-old"), { movedTo: "pia", until: new Date(now + 3_600_000).toISOString() });
  await point(handleKey("pia-older"), { movedTo: "pia", until: new Date(now - 1000).toISOString() });
  await point(hostKey("127.0.0.1"), published(PIA));

  // ── as curl asks ─────────────────────────────────────────────────────────────────────────
  const pageHeaders = (sha: string | null, cache: string) => ({
    "content-type": "text/html; charset=utf-8", "cache-control": cache,
    "content-security-policy": `default-src 'none'; script-src ${sha ? `'sha256-${sha}'` : "'none'"}; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin", "x-content-type-options": "nosniff",
  });
  const same = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const PAGE_CACHE = "public, max-age=60, stale-while-revalidate=600", OWN_CACHE = "public, max-age=300";
  const piaKey = pageKey(PIA.id, PIA.rev);
  /** An object's headers as the Worker sends them: `headers`, by their names in lowercase, and its tag. */
  const tagged = (headers: Record<string, string>, key: string) => ({ ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), etag: tagOf(key) });

  const pia = await ask("/pia");
  check("curl of a published handle returns the file, byte for byte, with the policy (its script by the page's hash), the frame, referrer and type headers, a minute's cache, its tag, and no cookie",
    pia.status === 200 && pia.body.equals(Buffer.from(PIA.html)) && same(own(pia), tagged(pageHeaders(RUNTIME_SHA256, PAGE_CACHE), piaKey)), { status: pia.status, headers: own(pia) });
  const head = await ask("/pia", { method: "HEAD" });
  check("a HEAD of it: the same status and headers, and no body", head.status === 200 && same(own(head), own(pia)) && head.body.length === 0, { status: head.status, bytes: head.body.length });
  const old = await ask("/old-runtime");
  check("a page published with an older runtime is sent with its own script's hash, not today's", old.status === 200 && old.headers["content-security-policy"]?.includes(`'sha256-${OLD_SHA}'`) && OLD_SHA !== RUNTIME_SHA256, old.headers["content-security-policy"]);

  const nobody = await ask("/nobody"), someone = await ask("/someone-else");
  const noPage = nobody.body.toString();
  check("an unknown handle is the styled 404, \"No page here\", kept five minutes, under a policy that allows no script; one file for every address, which says none of them",
    nobody.status === 404 && same(own(nobody), pageHeaders(null, OWN_CACHE)) && noPage.includes(`<h1 class="name">No page here</h1>`) && someone.body.equals(nobody.body) && !noPage.includes("nobody") && !noPage.includes("someone"),
    { status: nobody.status, headers: own(nobody), bytes: nobody.body.length });
  const notYet = await ask("/not-yet");
  check("a page not published at the moment is \"Nothing here yet\", a 404 kept five minutes", notYet.status === 404 && same(own(notYet), pageHeaders(null, OWN_CACHE)) && notYet.body.toString().includes(`<h1 class="name">Nothing here yet</h1>`), { status: notYet.status });
  const broken = await ask("/broken");
  check("a pointer to a file R2 does not have: \"Nothing here yet\" as a 503, kept nowhere", broken.status === 503 && broken.headers["cache-control"] === "no-store" && broken.body.toString().includes("Nothing here yet"), { status: broken.status, cache: broken.headers["cache-control"] });

  await edge.bindings.POINTERS.put(handleKey("unread"), "{");
  const unread = await ask("/unread");
  check("KV that cannot be read, for an address the isolate has no pointer for: the Worker's own page, a 503 kept by nothing", unread.status === 503 && same(own(unread), pageHeaders(null, "no-store")) && unread.body.equals(broken.body), { status: unread.status, headers: own(unread) });

  const custom = await ask("/", { host: `127.0.0.1:${port}` }), customElse = await ask("/pia", { host: `127.0.0.1:${port}` }), unknownHost = await ask("/", { host: `links.example.com:${port}` });
  check("a custom hostname serves its page at its own /, the same file with the same headers; nothing else there, and an unknown hostname is no page",
    custom.status === 200 && custom.body.equals(Buffer.from(PIA.html)) && same(own(custom), own(pia)) && customElse.status === 404 && unknownHost.status === 404 && unknownHost.body.toString().includes("No page here"),
    { custom: custom.status, deeper: customElse.status, unknown: unknownHost.status });

  const moved = await ask("/pia-old"), expired = await ask("/pia-older");
  check("the address a page left leads to its handle while the hold lasts, by a redirect nothing keeps; once it has ended, no page",
    moved.status === 302 && same(own(moved), { location: "/pia", "cache-control": "no-store" }) && expired.status === 404 && !("location" in expired.headers),
    { during: { status: moved.status, headers: own(moved) }, after: expired.status });

  const paths: Record<string, Answer> = {};
  for (const path of ["/Pia", "/pia/", "/pia?x=1", "/pia/more", "/favicon.ico", "/robots.txt", "/", "/?from=pia", VIEW_PATH, CLICK_PATH]) paths[path] = await ask(path);
  const posts = await Promise.all(["/pia", "/", "/_/x", `${VIEW_PATH}/`].map((p) => ask(p, { method: "POST" })));
  check("/Pia and /pia/ lead to /pia; /pia?x=1 is the page; /pia/more, /favicon.ico and /robots.txt are no page, nor is a GET of the beacons' paths; the public host's / leads to the landing page, ?from= with it; a POST anywhere but the beacons' paths is a 405",
    paths["/Pia"]!.status === 301 && paths["/Pia"]!.headers.location === "/pia" && paths["/pia/"]!.status === 301 && paths["/pia/"]!.headers.location === "/pia"
    && paths["/pia?x=1"]!.body.equals(Buffer.from(PIA.html)) && ["/pia/more", "/favicon.ico", "/robots.txt", VIEW_PATH, CLICK_PATH].every((p) => paths[p]!.status === 404 && paths[p]!.body.equals(nobody.body))
    && paths["/"]!.status === 302 && paths["/"]!.headers.location === `${APP}/` && paths["/?from=pia"]!.headers.location === `${APP}/?from=pia`
    && posts.every((r) => r.status === 405 && r.headers.allow === "GET, HEAD"),
    Object.fromEntries([...Object.entries(paths).map(([p, r]) => [p, `${r.status} ${r.headers.location ?? ""}`.trim()]), ["POST", posts.map((r) => r.status)]]));

  // ── a page's beacons, as curl sends them (plan §6.4) ────────────────────────────────────
  // A visitor's request, with what a browser and Cloudflare put beside the body, and a key the
  // body should not have; and what Cloudflare gives a Worker beside a request (request.cf), here
  // in Miniflare's own header for it (apps/edge/local.ts): a country, and much else the Worker must
  // not read. The point written is the checked values and the country, and none of the rest. A
  // request without that header has Miniflare's stand-in, whose country is "US".
  const VISITOR = { "user-agent": "Mozilla/5.0 (Linux; Android 15) Instagram 360.0", "x-forwarded-for": "203.0.113.7", "cf-connecting-ip": "203.0.113.7", cookie: "seen=1", "content-type": "text/plain;charset=UTF-8" };
  const MILAN = { country: "IT", city: "Milan", region: "Lombardy", postalCode: "20121", latitude: "45.46420", longitude: "9.18998", asn: 3269, asOrganization: "Telecom Italia", colo: "MXP", timezone: "Europe/Rome" };
  const asView = { p: PIA.id, r: PIA.rev, ref: "l.instagram.com", w: "phone" }, asClick = { p: PIA.id, s: "shop" };
  const curlFrom = edge.logs().length;
  // with the encodings the client takes, none, as Miniflare's own carries them: without it, workerd encodes even an empty answer
  const fromMilan = { ...VISITOR, "mf-cf-blob": JSON.stringify({ ...MILAN, clientAcceptEncoding: "" }) };
  const beacons = [await ask(VIEW_PATH, { method: "POST", headers: fromMilan, body: JSON.stringify({ ...asView, x: "from the body" }) }), await ask(CLICK_PATH, { method: "POST", host: `127.0.0.1:${port}`, headers: fromMilan, body: JSON.stringify(asClick) })];
  const curlLines = await settled(() => Promise.resolve(pointLines(curlFrom)), (l) => l.length >= 2, 5000);
  check("a view on the public host and a click on a custom hostname, from a browser in Milan: each a 204 with no body, kept by nothing and setting no cookie; each one data point, indexed by its page, its blobs the page, the kind, the slot, the referrer's host, the device and the country, the plan's six in its order, the country alone of all Cloudflare gives; the revision in neither, nor the request's address, its user agent, its cookie or what else its body held",
    beacons.every((r) => r.status === 204 && r.body.length === 0 && same(own(r), { "cache-control": "no-store" }))
    && JSON.stringify(curlLines) === JSON.stringify([pointLine(PIA.id, "view", "", "l.instagram.com", "phone", "IT"), pointLine(PIA.id, "click", "shop", "", "", "IT")])
    && curlLines.every((l) => ![...Object.values(VISITOR), "from the body", "127.0.0.1", PIA.rev].some((v) => l.includes(v))), { answers: beacons.map((r) => `${r.status} ${JSON.stringify(own(r))}`), lines: curlLines });
  // what is not a beacon: answered the same, and nothing written. A last view, good, is the next point: nothing came before it.
  const bad: Record<string, string> = {
    "not JSON": "not json", "too long": JSON.stringify(asView) + " ".repeat(BEACON_BYTES), "a wrong id": JSON.stringify({ ...asView, p: PIA.id.toUpperCase() }), "a revision that is not an id": JSON.stringify({ ...asView, r: "latest" }),
    "a host with a space": JSON.stringify({ ...asView, ref: "l.instagram .com" }), "a host with a line break": JSON.stringify({ ...asView, ref: "l.instagram.com\n{\"blobs\":[]}" }), "a host with its path": JSON.stringify({ ...asView, ref: "l.instagram.com/p/1" }),
    "a class not in the list": JSON.stringify({ ...asView, w: "desktop" }), "a slot that is not one": JSON.stringify({ ...asClick, s: "shop\nforged" }),
  };
  const badFrom = edge.logs().length;
  const badAnswers = Object.fromEntries(await Promise.all(Object.entries(bad).map(async ([what, body]) => [what, await ask(what === "a slot that is not one" ? CLICK_PATH : VIEW_PATH, { method: "POST", headers: VISITOR, body })] as const)));
  await ask(VIEW_PATH, { method: "POST", headers: VISITOR, body: JSON.stringify(asView) });
  const badLines = await settled(() => Promise.resolve(pointLines(badFrom)), (l) => l.length >= 1, 5000);
  check("a body from a browser that is not a beacon (not JSON, too long, a wrong id, a revision that is not one, a referrer's host with a space, a line break or its path in it, a class not in the list, a slot that is not one) is answered the same 204 and writes nothing: the next point logged is the good view sent after them, with Miniflare's country",
    Object.values(badAnswers).every((r) => r.status === 204 && r.body.length === 0 && same(own(r), { "cache-control": "no-store" })) && JSON.stringify(badLines) === JSON.stringify([pointLine(PIA.id, "view", "", "l.instagram.com", "phone", "US")]),
    { answers: Object.fromEntries(Object.entries(badAnswers).map(([k, r]) => [k, r.status])), lines: badLines });
  // the same beacons from what is no browser: curl itself, as it is installed here, which says
  // what it is, and a request with no user agent at all (Node's own, as `ask` sends it)
  // ten seconds for curl's answer, and fifteen for curl itself, so that a Worker that stops answering fails this check, not the run
  const curl = (path: string, body: string) => execFileSync("curl", ["--silent", "--max-time", "10", "--noproxy", "*", "--write-out", "%{http_code}", "--header", "Content-Type: text/plain;charset=UTF-8", "--data-raw", body, `${PUBLIC}${path}`], { encoding: "utf8", timeout: 15_000 });
  const botFrom = edge.logs().length;
  const curled = [curl(VIEW_PATH, JSON.stringify(asView)), curl(CLICK_PATH, JSON.stringify(asClick))];
  const { "user-agent": _, ...noAgent } = VISITOR;
  const unnamed = [await ask(VIEW_PATH, { method: "POST", headers: noAgent, body: JSON.stringify(asView) }), await ask(CLICK_PATH, { method: "POST", headers: noAgent, body: JSON.stringify(asClick) })];
  await ask(VIEW_PATH, { method: "POST", headers: VISITOR, body: JSON.stringify({ ...asView, w: "tablet" }) });
  const botLines = await settled(() => Promise.resolve(pointLines(botFrom)), (l) => l.length >= 1, 5000);
  const curlVersion = execFileSync("curl", ["--version"], { encoding: "utf8", timeout: 15_000 }).split("\n").find((l) => l.startsWith("curl "))?.split(" ").slice(0, 2).join(" ");
  check("the same view and click made by curl itself, which names itself in its user agent, and with no user agent at all: each answered the same 204, and none written: the next point logged is a browser's view sent after them",
    curled.join() === "204,204" && unnamed.every((r) => r.status === 204 && r.body.length === 0 && same(own(r), { "cache-control": "no-store" }))
    && JSON.stringify(botLines) === JSON.stringify([pointLine(PIA.id, "view", "", "l.instagram.com", "tablet", "US")]),
    { curl: curlVersion, answers: { curl: curled, none: unnamed.map((r) => r.status) }, lines: botLines });

  // ── a load's two times (plan §9.2), as curl sends them: docs/adr/0020-speed-for-visitors.md ─
  // From a browser in Milan, with keys the body should not have: one data point in the times' own
  // dataset, the page and the two times, nothing of the request, not even the country it gives.
  const timesFrom = edge.logs().length, timesLines = (from: number) => pointsLogged(edge.logs().slice(from), "doubles");
  const timed = [
    await ask(TIMES_PATH, { method: "POST", headers: fromMilan, body: JSON.stringify({ p: PIA.id, l: 1790, i: 120, r: PIA.rev, ref: "l.instagram.com", w: "phone", s: "shop", x: "from the body" }) }),
    await ask(TIMES_PATH, { method: "POST", host: `127.0.0.1:${port}`, headers: fromMilan, body: JSON.stringify({ p: PIA.id, l: 2460 }) }),
  ];
  const timedLines = await settled(() => Promise.resolve(timesLines(timesFrom)), (l) => l.length >= 2, 5000);
  check("a load's times on the public host and on a custom hostname, from a browser in Milan: each a 204 with no body, kept by nothing; each one data point of the times' own, indexed by its page, its doubles the LCP and the INP (0 for a load with none), and nothing else: no country, no referrer, no device, no user agent, no address, nothing else of the body; and no view or click written",
    timed.every((r) => r.status === 204 && r.body.length === 0 && same(own(r), { "cache-control": "no-store" }))
    && JSON.stringify(timedLines) === JSON.stringify([JSON.stringify({ indexes: [PIA.id], doubles: [1790, 120] }), JSON.stringify({ indexes: [PIA.id], doubles: [2460, 0] })])
    && pointLines(timesFrom).length === 0 && timedLines.every((l) => ![...Object.values(VISITOR), "IT", "Milan", "l.instagram.com", "phone", "shop", "from the body", "127.0.0.1", PIA.rev, "blobs"].some((v) => l.includes(v))),
    { answers: timed.map((r) => `${r.status} ${JSON.stringify(own(r))}`), lines: timedLines });
  // what is not a load's times, from a browser, and the times of what is no browser: answered the same, and nothing written
  const badTimes: Record<string, string> = {
    "an LCP of nothing": JSON.stringify({ p: PIA.id, l: 0 }), "an LCP of a minute": JSON.stringify({ p: PIA.id, l: 60_000 }), "an LCP not whole": JSON.stringify({ p: PIA.id, l: 1790.5 }),
    "an LCP as text": JSON.stringify({ p: PIA.id, l: "1790" }), "no LCP": JSON.stringify({ p: PIA.id, i: 120 }), "an INP of nothing": JSON.stringify({ p: PIA.id, l: 1790, i: 0 }),
    "an INP of a minute": JSON.stringify({ p: PIA.id, l: 1790, i: 60_000 }), "a wrong id": JSON.stringify({ p: PIA.id.toUpperCase(), l: 1790 }), "too long": JSON.stringify({ p: PIA.id, l: 1790 }) + " ".repeat(BEACON_BYTES),
  };
  const badTimesFrom = edge.logs().length;
  const badTimesAnswers = Object.fromEntries(await Promise.all(Object.entries(badTimes).map(async ([what, body]) => [what, (await ask(TIMES_PATH, { method: "POST", headers: VISITOR, body })).status] as const)));
  const curledTimes = curl(TIMES_PATH, JSON.stringify({ p: PIA.id, l: 1790, i: 120 }));
  const unnamedTimes = (await ask(TIMES_PATH, { method: "POST", headers: noAgent, body: JSON.stringify({ p: PIA.id, l: 1790, i: 120 }) })).status;
  await ask(TIMES_PATH, { method: "POST", headers: VISITOR, body: JSON.stringify({ p: PIA.id, l: 999 }) });
  const badTimesLines = await settled(() => Promise.resolve(timesLines(badTimesFrom)), (l) => l.length >= 1, 5000);
  check("a load's times that are not times (an LCP of nothing, of a minute, not whole, as text, or none; an INP of nothing or of a minute; a wrong id; a body too long), and the same times from curl itself and with no user agent: each answered the same 204, and none written; the next point logged is a browser's sent after them",
    [...Object.values(badTimesAnswers), Number(curledTimes), unnamedTimes].every((s) => s === 204) && JSON.stringify(badTimesLines) === JSON.stringify([JSON.stringify({ indexes: [PIA.id], doubles: [999, 0] })]),
    { answers: { ...badTimesAnswers, curl: curledTimes, none: unnamedTimes }, lines: badTimesLines });

  // "Report this page", at the foot of a published page (docs/adr/0016-abuse-controls.md)
  const reportsAsked = await Promise.all(["/report/pia", "/report/Pia", "/report/pia/more", "/report/"].map(async (path) => ({ path, r: await ask(path) })));
  const [toReport, ...noReport] = reportsAsked;
  check("/report/<handle> leads to the app's report page for that handle, kept five minutes; /report/ with anything that is not a handle is no page",
    toReport!.r.status === 302 && toReport!.r.headers.location === `${APP}/report/pia` && toReport!.r.headers["cache-control"] === "public, max-age=300"
    && noReport.every(({ r }) => r.status === 404 && r.body.equals(nobody.body) && !("location" in r.headers)),
    reportsAsked.map(({ path, r }) => `${path} ${r.status} ${r.headers.location ?? ""}`.trim()));
  // "Privacy", at the foot of a published page (docs/adr/0017-legal-and-privacy.md)
  const privacyAsked = await Promise.all(["/privacy", "/privacy/more", "/terms"].map(async (path) => ({ path, r: await ask(path) })));
  const [toPrivacy, ...noPrivacy] = privacyAsked;
  check("/privacy leads to the app's Privacy page, kept five minutes; nothing below it leads anywhere, nor does /terms, which no page links to",
    toPrivacy!.r.status === 302 && toPrivacy!.r.headers.location === `${APP}/privacy` && toPrivacy!.r.headers["cache-control"] === "public, max-age=300"
    && noPrivacy.every(({ r }) => r.status === 404 && r.body.equals(nobody.body) && !("location" in r.headers)),
    privacyAsked.map(({ path, r }) => `${path} ${r.status} ${r.headers.location ?? ""}`.trim()));

  const fonts = await Promise.all([...FONT_FILES].map(async (name) => ({ name, r: await ask(`/fonts/${name}`) })));
  const tableHash = (name: string) => TYPEFACES.flatMap((face) => face.files.filter((f) => fontFile(face, f) === name)).map((f) => f.sha256)[0];
  const others = readdirSync(FONTS_DIR).filter((n) => n.endsWith(".woff2") && !FONT_FILES.has(n));
  const refused = await Promise.all([...others, "shantell-sans-latin.woff2", "README.md"].map(async (name) => ({ name, r: await ask(`/fonts/${name}`) })));
  const onCustom = await ask(`/fonts/${[...FONT_FILES][0]}`, { host: `127.0.0.1:${port}` });
  check(`the ${FONT_FILES.size} typefaces' files from R2, their bytes as the table hashes them, with the headers the web app sends; on the custom hostname too; Inter's, though in R2, and any other name a plain 404`,
    fonts.length === 16 && fonts.every(({ name, r }) => r.status === 200 && sha256(r.body, "hex") === tableHash(name) && same(own(r), tagged(FONT_HEADERS, fontKey(name))))
    && onCustom.status === 200 && others.length > 0 && refused.every(({ r }) => r.status === 404 && r.headers["content-type"] === "text/plain; charset=utf-8"),
    { served: fonts.filter(({ r }) => r.status === 200).length, refused: refused.map(({ name, r }) => `${name} ${r.status}`) });

  // ── a page's link preview image, beside its page (docs/adr/0015-link-preview-image.md) ──
  const png = Buffer.from(await drawCard(DESK_SCENE, { ...PIA_PAGE, handle: "pia" }, FONTS_DIR));
  await edge.bindings.FILES.put(cardKey(PIA.id, PIA.rev), png, { httpMetadata: { contentType: CARD_HEADERS["Content-Type"] } });
  const image = await ask(cardPath("pia", PIA.rev)), imageHead = await ask(cardPath("pia", PIA.rev), { method: "HEAD" });
  const notServed = { "not published": await ask(cardPath("not-yet", PIA.rev)), "an address left whose hold has ended": await ask(cardPath("pia-older", PIA.rev)), "no page": await ask(cardPath("nobody", PIA.rev)),
    "another revision": await ask(cardPath("pia", randomUUID())), "not to the letter": await ask(`/pia/${PIA.rev}.PNG`), "a custom hostname": await ask(cardPath("pia", PIA.rev), { host: `127.0.0.1:${port}` }) };
  check("a page's link preview image at its address, by its revision: the PNG R2 has, with image/png, nosniff and a year's cache, and no cookie; a HEAD the same with no body; nothing for a page not published, an address left whose hold has ended (what the page is there), no page, another revision, a path not to the letter, or on a custom hostname",
    image.status === 200 && image.body.equals(png) && same(own(image), tagged(CARD_HEADERS, cardKey(PIA.id, PIA.rev)))
    && imageHead.status === 200 && imageHead.body.length === 0 && same(own(imageHead), own(image)) && Object.values(notServed).every((r) => r.status === 404 && r.headers["content-type"] !== "image/png")
    && notServed["an address left whose hold has ended"].body.equals(expired.body),
    { status: image.status, headers: own(image), notServed: Object.fromEntries(Object.entries(notServed).map(([k, r]) => [k, `${r.status} ${r.headers["content-type"]}`])) });
  const leftImage = await ask(cardPath("pia-old", PIA.rev)), followed = leftImage.headers.location ? await ask(leftImage.headers.location) : null;
  check("at the address a page left, while the hold lasts, its link preview image is sent on to the same revision's at the page's address, as the page is, by a redirect nothing keeps; that is the PNG",
    leftImage.status === moved.status && same(own(leftImage), { location: cardPath("pia", PIA.rev), "cache-control": "no-store" }) && followed?.status === 200 && followed.body.equals(png),
    { status: leftImage.status, headers: own(leftImage), followed: followed?.status });

  // ── what the asker has already (docs/adr/0013-edge-worker.md, "What issue 117 adds") ───────
  const font = [...FONT_FILES][0]!, having = (key: string, more: { method?: string; host?: string } = {}) => ({ ...more, headers: { "if-none-match": tagOf(key) } });
  const had = [
    [await ask("/pia", having(piaKey)), pia], [await ask("/pia", having(piaKey, { method: "HEAD" })), pia], [await ask("/", having(piaKey, { host: `127.0.0.1:${port}` })), custom],
    [await ask("/old-runtime", having(pageKey(OLD.id, OLD.rev))), old], [await ask(cardPath("pia", PIA.rev), having(cardKey(PIA.id, PIA.rev))), image], [await ask(`/fonts/${font}`, having(fontKey(font))), fonts[0]!.r],
  ] as const;
  check("a page, on its address and on its custom hostname, one with an older runtime, its image and a typeface's file, asked for by a browser that has them (If-None-Match, the tag each was served with): a 304 with no body, with every header of the 200 but the type, a body's: its cache, its tag and the page's own policy among them",
    had.every(([now, whole]) => { const { "content-type": type, ...rest } = own(whole); return now.status === 304 && now.body.length === 0 && type !== undefined && same(own(now), rest); }), had.map(([now]) => ({ status: now.status, bytes: now.body.length, headers: own(now) })));
  const elsewhere = Object.fromEntries(await Promise.all(Object.entries({ "/not-yet": notYet, "/pia-old": moved, "/pia-older": expired, "/nobody": nobody, "/broken": broken, "/unread": unread, "/old-runtime": old }).map(async ([path, plainly]) => {
    const r = await ask(path, having(piaKey));
    return [path, { status: r.status, same: r.status === plainly.status && r.body.equals(plainly.body) && same(own(r), own(plainly)) }] as const;
  })));
  check("the same tag at an address that holds something else (a page taken down, an address left during its hold and after it, no page, a file that is gone, KV unreadable, another page) changes nothing of its answer: never a 304", Object.values(elsewhere).every((r) => r.same), elsewhere);

  // What the page at a custom hostname names (item 22; docs/adr/0023-domains.md, Decision 11): the
  // same file as at its address, so every address in it is the public host's (its link preview's
  // address and image, "Made with Scena", "Report this page", "Privacy"), which serves each, and the
  // typefaces' files are its own origin's, which the custom hostname serves as it takes the beacons;
  // the image is not served at the custom hostname, and nothing in the page points there.
  const customHtml = custom.body.toString(), publicHost = new URL(publicUrl("x")).hostname;
  // the page's own addresses: its tags' and its foot's (its links are the person's)
  const named = [...customHtml.matchAll(/<meta [^>]*content="(https?:\/\/[^"]+)"/g), ...(/<p class="foot">.*?<\/p>/.exec(customHtml)?.[0] ?? "").matchAll(/href="(https?:\/\/[^"]+)"/g)];
  const absolute = named.map((m) => new URL(m[1]!.replace(/&amp;/g, "&")));
  const relative = [...customHtml.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]!);
  const imageAt = new URL(/<meta property="og:image" content="([^"]+)">/.exec(customHtml)?.[1] ?? "https://nowhere.invalid/");
  const [imagePublic, imageCustom] = [await ask(imageAt.pathname), await ask(imageAt.pathname, { host: `127.0.0.1:${port}` })];
  const fontsCustom = await Promise.all(relative.filter((p) => p.startsWith("/fonts/")).map((p) => ask(p, { host: `127.0.0.1:${port}` })));
  check("a custom hostname's page names what its address's does: its link preview's address and image, \"Made with Scena\", \"Report this page\" and \"Privacy\" on the public host, which serves the image, the custom hostname not; its typefaces at its own origin, which serves them",
    absolute.length === 5 && absolute.every((u) => u.protocol === "https:" && u.hostname === publicHost) && relative.length > 0 && relative.every((p) => p.startsWith("/fonts/"))
    && imagePublic.status === 200 && imagePublic.body.equals(png) && imageCustom.status === 404 && fontsCustom.every((f) => f.status === 200),
    { absolute: absolute.map((u) => u.href), relative, image: [imagePublic.status, imageCustom.status], fonts: fontsCustom.map((f) => f.status) });

  // ── the second request for a page reads R2 no more ──────────────────────────────────────
  const first = await ask("/cached");
  await edge.bindings.FILES.delete(pageKey(CACHED.id, CACHED.rev));
  // the edge cache is filled after the first answer has gone: wait for it, and R2 no longer has the file to give
  const second = await settled(() => ask("/cached"), (r) => r.status === 200, 5000);
  check("the second request for a page reads R2 no more: with its file gone from R2, the page is still served, from the edge cache", first.status === 200 && second.status === 200 && second.body.equals(Buffer.from(CACHED.html)), { first: first.status, second: second.status });

  // ── the isolate's memory of pointers is bounded ─────────────────────────────────────────
  const early = page("<!DOCTYPE html><title>Early</title>", RUNTIME_SHA256);
  await upload(early);
  const keptSince = Date.now();
  const before = await ask("/early");
  await point(handleKey("early"), published(early));
  // as many other addresses, 25 at a time, so that all of them are asked well within the minute however slow the machine
  for (let i = 0; i < POINTERS_KEPT; i += 25) await Promise.all(Array.from({ length: Math.min(25, POINTERS_KEPT - i) }, (_, j) => ask(`/filler-${i + j}`)));
  const after = await ask("/early"), within = Date.now() - keptSince;
  check(`the isolate keeps ${POINTERS_KEPT} pointers at most: after as many others, an address remembered as having no page is read again at once, its new page served within the minute`,
    before.status === 404 && after.status === 200 && after.body.toString() === early.html && within < MINUTE, { before: before.status, after: after.status, seconds: within / 1000 });

  // ── a republish within the minute, and not before the pointer changes (watched while Chrome works) ──
  const A = page("<!DOCTYPE html><title>A</title>", RUNTIME_SHA256), B = page("<!DOCTYPE html><title>B</title>", RUNTIME_SHA256);
  await upload(A);
  await upload(B); // the pipeline writes the new revision's file first
  await point(handleKey("republished"), published(A));
  /** How long a watch asks before it gives up on the new answer: the minute, and half a minute for a slow machine. */
  const WATCHED = MINUTE + 30_000;
  const watch = async (path: string, change: () => Promise<void>, isNew: (a: Answer) => boolean, headers: Record<string, string> = {}) => {
    const asked = Date.now();
    const once = async () => { const sent = Date.now() - asked, a = await ask(path, { headers }); return { sent, answered: Date.now() - asked, fresh: isNew(a), status: a.status }; };
    const seen = [await once(), await once()];
    const changed = Date.now() - asked;
    await change();
    // asked again and again until the new one shows, or the watch gives up
    while (!seen.at(-1)!.fresh && Date.now() - asked < WATCHED) {
      seen.push(await once());
      await new Promise((r) => setTimeout(r, 250));
    }
    const first = seen.find((s) => s.fresh);
    return { changed, switched: first?.answered ?? null, sent: first?.sent ?? null, beforeChange: !seen[0]!.fresh && !seen[1]!.fresh, asks: seen.length, statuses: [...new Set(seen.map((s) => s.status))].join() };
  };
  const republish = watch("/republished", () => point(handleKey("republished"), published(B)), (a) => a.body.toString() === B.html);
  const newcomerPage = page("<!DOCTYPE html><title>Newcomer</title>", RUNTIME_SHA256);
  await upload(newcomerPage);
  const newcomer = watch("/newcomer", () => point(handleKey("newcomer"), published(newcomerPage)), (a) => a.status === 200);
  // taken down, and asked for by a browser that has it: told so until the minute is up, and then the page taken down, whole
  const GOING = page("<!DOCTYPE html><title>Going</title>", RUNTIME_SHA256), KEPT = page("<!DOCTYPE html><title>Kept</title>", RUNTIME_SHA256);
  await upload(GOING);
  await point(handleKey("going"), published(GOING));
  const going = watch("/going", () => point(handleKey("going"), { pageId: GOING.id, revisionId: null }), (a) => a.status === 404 && a.body.equals(notYet.body) && same(own(a), own(notYet)), { "if-none-match": tagOf(pageKey(GOING.id, GOING.rev)) });
  // KV no longer to be read for an address the isolate has a pointer for: gone by past its minute, each answer to be asked about again
  await upload(KEPT);
  await point(handleKey("kept"), published(KEPT));
  const kept = watch("/kept", () => edge.bindings.POINTERS.put(handleKey("kept"), "{"), (a) => a.status === 200 && a.body.toString() === KEPT.html && same(own(a), tagged(pageHeaders(RUNTIME_SHA256, "no-cache"), pageKey(KEPT.id, KEPT.rev))));

  // ── in Chrome ───────────────────────────────────────────────────────────────────────────
  await chromeChecks(PUBLIC, CUSTOM, piaIds);

  for (const [what, w, statuses] of [["a republish", await republish, "200"], ["a page published at an address remembered as having none", await newcomer, "404,200"],
    ["a page taken down, asked for by a browser that has it (304, then \"Nothing here yet\" whole)", await going, "304,404"], ["a page whose pointer KV can no longer give (the page all the same, by the pointer read last, for a browser to ask about before it shows it again)", await kept, "200"]] as const) {
    // The pointer was read at the first ask or after it, so no answer can be the new one until the
    // minute from that ask is up, however slow the machine: the first new answer arrives after it.
    // When it arrives after that depends on the machine, so the watch's own limit bounds it; a
    // pointer kept much longer than the minute leaves the watch without the new answer.
    check(`${what}: the old answer until the pointer changes and until the minute the isolate keeps it is up, not a moment sooner; then the new one (within ${WATCHED / 1000} s of the first ask)`,
      w.beforeChange && w.switched !== null && w.switched > w.changed && w.switched >= MINUTE && w.statuses === statuses,
      { statuses: w.statuses, pointerChangedAt: w.changed / 1000, newAnswered: w.switched === null ? null : w.switched / 1000, newAskSent: w.sent === null ? null : w.sent / 1000, asks: w.asks });
  }

  // ── nothing but the bindings ────────────────────────────────────────────────────────────
  const errors = edge.logs().filter((l) => l.level === "error"), failed = unreadOf(edge);
  check("each read of KV that failed is a line of the Worker's log: the address's key, what the failure said, and how old the pointer gone by in its place was, over the minute it is kept, or none",
    ["h:kept", "h:unread"].every((key) => failed.some((l) => l.unread === key)) && failed.every((l) => l.why !== "" && (l.unread === "h:kept" ? l.instead !== null && l.instead >= MINUTE / 1000 : l.unread === "h:unread" && l.instead === null)), failed);
  check("pages keep serving with the app pointed at nothing (.invalid): the Worker asked nothing of the network in all of this, nor did Miniflare running it (no name but this machine's looked up), and it logged no other error", outbound.length === 0 && errors.length === failed.length, { outbound, errors });
} finally {
  await chrome.close();
  await edge.close();
}

process.exit(failed() ? 1 : 0);

// ── the checks in Chrome ────────────────────────────────────────────────────────────────────
/** The checks in Chrome, of the Worker serving PUBLIC and CUSTOM, its page "pia" published with the ids `pia`. */
async function chromeChecks(PUBLIC: string, CUSTOM: string, pia: { page: string; revision: string }) {
  // the system face the 404's text is held in here: its fallback face's own, or what stands in for that
  const local = await systemFace(chrome, DEFAULT_TYPEFACE);
  const latin = fontFile(DEFAULT_TYPEFACE, DEFAULT_TYPEFACE.files.find((f) => f.subset === "latin")!);

  /**
   * A page opened cold in a browser of its own, at a phone's width or a laptop's, light or dark; `hold` keeps /fonts/ back until it
   * has painted, its fallback face over the system face this machine has (`local`); `referrer`, the address it was opened from, given whole; `away`, a link followed from it arriving with nothing
   * gone out (answerAway); `asBrowser`, sending this Chrome's user agent as it says it with a window, a visitor's, where headless
   * it names itself HeadlessChrome, which the Worker does not count. `viewAnswers` are the statuses its views were answered with,
   * `timesAnswers` its load's times'.
   */
  async function open(url: string, { width = 375, dark = false, hold = false, referrer = "", away = false, asBrowser = false } = {}) {
    const context = await chrome.newContext();
    const page: Page = await chrome.newPage(context);
    const phone = width < 768;
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: phone ? 812 : 800, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    if (asBrowser) await page.send("Emulation.setUserAgentOverride", { userAgent: (await page.call<string>(`() => navigator.userAgent`)).replace("HeadlessChrome/", "Chrome/") });
    await page.send("Network.enable");
    const viewAnswers: number[] = [], timesAnswers: number[] = [];
    page.on("Network.responseReceived", (r: { response: { url: string; status: number } }) => {
      const path = new URL(r.response.url).pathname;
      if (path === VIEW_PATH) viewAnswers.push(r.response.status); else if (path === TIMES_PATH) timesAnswers.push(r.response.status);
    });
    const held: string[] = [];
    let release = async () => {};
    if (hold) {
      const off = page.on("Fetch.requestPaused", (p) => {
        // (the page may have gone; a document left unanswered fails the check by itself)
        if (p.responseStatusCode !== undefined) void changeDocument(page, p, (html) => heldOver(html, DEFAULT_TYPEFACE, local!)).catch(() => {}); else held.push(p.requestId);
      });
      await page.send("Fetch.enable", { patterns: [{ urlPattern: `${originOf(url)}/fonts/*`, requestStage: "Request" }, ...(local ? [{ urlPattern: url, resourceType: "Document", requestStage: "Response" }] : [])] });
      release = async () => { off(); for (const id of held.splice(0)) await page.send("Fetch.continueRequest", { requestId: id }); await page.send("Fetch.disable"); };
    } else if (away) await answerAway(page);
    await page.send("Page.navigate", { url, ...(referrer ? { referrer, referrerPolicy: "unsafeUrl" } : {}) });
    if (hold) await settled(() => Promise.resolve(held.length > 0), (any) => any, 15_000);
    await settled(() => page.call<boolean>(`(href) => location.href === href && document.readyState !== "loading" && performance.getEntriesByType("paint").some((e) => e.name === "first-contentful-paint")`, url).catch(() => false), (painted) => painted, 15_000);
    await page.call(TWO_FRAMES);
    const heldFaces = hold ? await facesOf(page.send, "h1") : [];
    const from = await page.call<number>(`() => performance.now()`);
    await release();
    // every file the text needs has come, and the face is there (the family reaches the page as a value)
    await settled(() => page.call<boolean>(`(family) => document.fonts.status === "loaded" && [...document.fonts].some((f) => f.family === family && f.status === "loaded")`, DEFAULT_TYPEFACE.family).catch(() => false), (done) => done, 15_000);
    await page.call(TWO_FRAMES);
    const origin = originOf(url);
    const result = {
      page, context, heldFaces, from, viewAnswers, timesAnswers,
      faces: await facesOf(page.send, "h1"),
      elsewhere: () => page.requests.filter((u) => new URL(u).protocol !== "data:" && originOf(u) !== origin),
      fonts: () => [...new Set(page.requests.filter((u) => originOf(u) === origin && new URL(u).pathname.startsWith("/fonts/")).map((u) => new URL(u).pathname.slice(7)))],
      errors: () => page.logs.filter((l) => /^(error|exception)/i.test(l)),
      cookies: async () => [...(await chrome.cookies(context)).map((c) => c.name), ...((await page.call<string>(`() => document.cookie`)) ? ["document.cookie"] : [])],
      close: () => chrome.closeContext(context),
    };
    return result;
  }

  /** Taps the drawing of a slot, as a finger would, and says what the panel shows. */
  async function tap(page: Page, slot: string) {
    const at = await page.call<[number, number] | null>(`(slot) => { const o = [...document.querySelectorAll(".obj")].find((x) => x.getAttribute("data-k") === slot); if (!o) return null; o.scrollIntoView({ block: "center" }); const r = o.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }`, slot);
    if (!at) return null;
    await page.click(at[0], at[1]);
    return settled(() => page.call<{ open: boolean; title: string }>(`() => ({ open: !document.getElementById("tb").hidden, title: document.getElementById("tt").textContent })`), (s) => s.open, 5000);
  }

  /** What a published page's runtime and policies allow: its script ran, a data: image loads, and its own policy is still in it. */
  const ran = (page: Page) => page.call<{ boil: string | undefined; meta: boolean; image: boolean }>(`async () => {
    const img = new Image();
    img.src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    let image = false;
    try { await img.decode(); image = true; } catch {}
    return { boil: document.documentElement.dataset.boil, meta: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'), image };
  }`);

  for (const [what, url] of [["a published handle", `${PUBLIC}/pia`], ["a page published with an older runtime", `${PUBLIC}/old-runtime`], ["a custom hostname's page", `${CUSTOM}/`]] as const) {
    const o = await open(url);
    const state = await ran(o.page);
    const tapped = await tap(o.page, "commissions");
    const r = { ...state, tapped, faces: o.faces, fonts: o.fonts(), elsewhere: o.elsewhere(), errors: o.errors(), cookies: await o.cookies() };
    check(`${what} in Chrome: its script runs under the header's policy and its own, its drawing opens its panel when tapped, a data: image loads, its name is in its typeface from /fonts/ (the Latin file alone), nothing is asked of another origin, no console error, no cookie`,
      !!r.boil && r.meta && r.image && r.tapped?.open === true && r.tapped.title !== "" && r.faces.some((n) => isFace(n, DEFAULT_TYPEFACE.family)) && r.fonts.join() === latin
      && r.elsewhere.length === 0 && r.errors.length === 0 && r.cookies.length === 0, r);
    await o.close();
  }
  // What Chrome asks the Worker for, on the wire (docs/adr/0013-edge-worker.md, "What issue 117 adds"): a
  // first visit to a page, then to the control in a browser of its own, and origin, whose ask for an icon
  // is waited for, so that the page's would have come by then; and the first page again
  const wire = await onTheWire(), controlWire = await onTheWire();
  try {
    const visit = await open(`${wire.origin}/pia`);
    await settled(() => Promise.resolve([...visit.viewAnswers]), (a) => a.length > 0, 10_000);
    const silent = await open(`${controlWire.origin}/silent`);
    const icons = await settled(() => Promise.resolve(controlWire.seen.filter((s) => s.path === "/favicon.ico")), (l) => l.length > 0, 15_000);
    const askedFor = wire.seen.splice(0);
    check("a first visit to a page in Chrome asks the Worker for the page, its typeface's file and its view's beacon, and for nothing else; the control, the same page saying nothing of an icon under a policy that would let it have one, asks for /favicon.ico as well",
      askedFor.map((s) => s.path).sort().join() === ["/pia", `/fonts/${latin}`, VIEW_PATH].sort().join() && icons.length === 1 && icons[0]!.status === 404, { page: askedFor.map((s) => `${s.path} ${s.status} ${s.bytes} B`), control: controlWire.seen.map((s) => `${s.path} ${s.status} ${s.bytes} B`) });
    await silent.close();
    await visit.page.send("Page.reload");
    await settled(() => Promise.resolve([...visit.viewAnswers]), (a) => a.length > 1, 10_000);
    const back = wire.seen.filter((s) => s.path === "/pia"), again = await ran(visit.page);
    check("the same visitor, asking for the page again: Chrome says which one it has, and is answered 304, not a byte of the page sent; it shows the one it has, its script running under the policy the 304 brought, no error",
      back.length === 1 && back[0]!.had === tagOf(pageKey(pia.page, pia.revision)) && back[0]!.status === 304 && back[0]!.bytes === 0 && !!again.boil && again.meta && visit.errors().length === 0, { asked: wire.seen, ...again, errors: visit.errors() });
    await visit.close();
  } finally {
    wire.close();
    controlWire.close();
  }

  // A published page's beacons (plan §6.4), as Chrome sends them under the header's policy and the
  // page's own with a visitor's user agent, and as the Worker writes them: a phone from another site,
  // its referrer given whole, a drawing tapped and its panel's button followed; then a custom
  // hostname's page, at a laptop's width. Each request has Miniflare's stand-in for what Cloudflare
  // gives (apps/edge/local.ts), a country, "US", a city, a postcode and the rest.
  const beaconsFrom = edge.logs().length, instagram = "https://l.instagram.com/?u=https%3A%2F%2Flocalhost%2Fpia&e=AT0x";
  const visitor = await open(`${PUBLIC}/pia`, { referrer: instagram, away: true, asBrowser: true });
  const ua = await visitor.page.call<string>(`() => navigator.userAgent`);
  await settled(() => Promise.resolve(pointLines(beaconsFrom)), (l) => l.length > 0, 10_000);
  const panel = await tap(visitor.page, "portfolio");
  // hidden and shown again, as a tab put behind another and brought back: its load's times go then,
  // while the page is there to send them with the visitor's agent, and not again as it is left. (Sent
  // as the page goes, they would carry headless Chrome's own agent, DevTools' being the page's, and be
  // dropped as a bot's: docs/adr/0020-speed-for-visitors.md; pnpm verify:runtime sees that case.)
  for (const hidden of [true, false]) await hide(visitor.page, hidden);
  const timedHere = await settled(() => Promise.resolve(pointsLogged(edge.logs().slice(beaconsFrom), "doubles")), (l) => l.length > 0, 10_000);
  // and answered before the page is left: the Worker logs the point before its answer is here, and a page that has gone hears of none
  await settled(() => Promise.resolve([...visitor.timesAnswers]), (a) => a.length > 0, 10_000);
  const to = await visitor.page.call<{ at: [number, number]; href: string }>(`() => { const b = document.getElementById("tbtn"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { at: [r.x + r.width / 2, r.y + r.height / 2], href: b.href }; }`);
  await visitor.page.click(to.at[0], to.at[1]);
  const arrived = await settled(() => visitor.page.call<string>(`() => location.href`).catch(() => ""), (u) => u === to.href, 10_000);
  const sentHere = await settled(() => Promise.resolve(pointLines(beaconsFrom)), (l) => l.length > 1, 10_000);
  const timesSent = [...visitor.timesAnswers], timedLeft = pointsLogged(edge.logs().slice(beaconsFrom), "doubles"), visitorErrors = visitor.errors();
  await visitor.close();
  const customFrom = edge.logs().length;
  const onCustom = await open(`${CUSTOM}/`, { width: 1440, away: true, asBrowser: true });
  const sentThere = await settled(() => Promise.resolve(pointLines(customFrom)), (l) => l.length > 0, 10_000);
  // hidden before it is closed, and its times answered, so that nothing of it comes after
  await hide(onCustom.page, true);
  await settled(() => Promise.resolve([...onCustom.timesAnswers]), (a) => a.length > 0, 10_000);
  await onCustom.close();
  check("a published page in Chrome, with a visitor's user agent, sends its view and its click to the Worker under both policies, and each is one data point, the plan's six blobs and the country alone of what Cloudflare gives: from another site at a phone's width, the referrer's host alone and \"phone\"; its panel's button followed, the link's slot, the browser arriving where the link leads; a custom hostname's page at a laptop's width, opened from nowhere, \"wider\" and no host; no line has the user agent or the address the request came from; no error",
    JSON.stringify(sentHere) === JSON.stringify([pointLine(pia.page, "view", "", "l.instagram.com", "phone", "US"), pointLine(pia.page, "click", "portfolio", "", "", "US")])
    && JSON.stringify(sentThere) === JSON.stringify([pointLine(pia.page, "view", "", "", "wider", "US")]) && panel?.open === true && arrived === to.href && new URL(to.href).protocol === "https:"
    && !ua.includes("Headless") && [...sentHere, ...sentThere].every((l) => !l.includes(ua) && !l.includes("127.0.0.1")) && visitorErrors.length === 0,
    { ua, sentHere, sentThere, arrived, errors: visitorErrors });
  const visitorTimes = timedHere.map((l) => JSON.parse(l) as { indexes: string[]; doubles: number[] });
  check("that page, hidden after its drawing was tapped, sends its load's times once, under both policies, answered 204, and not again as it is left; the Worker writes them as one data point of the times' own: the page its index, the LCP and the INP its two doubles, whole milliseconds, and nothing else",
    timedHere.length === 1 && timedLeft.length === 1 && timesSent.join() === "204" && Object.keys(visitorTimes[0]!).join() === "indexes,doubles" && JSON.stringify(visitorTimes[0]!.indexes) === JSON.stringify([pia.page]) && visitorTimes[0]!.doubles.length === 2
    && Number.isInteger(visitorTimes[0]!.doubles[0]) && visitorTimes[0]!.doubles[0]! > 0 && Number.isInteger(visitorTimes[0]!.doubles[1]) && visitorTimes[0]!.doubles[1]! >= 0, { lines: timedHere, answers: timesSent });
  // the same page in this Chrome as it is, headless and saying so: its view is sent and answered as
  // any other, and nothing is written; a browser's view after it is the next point
  const headlessFrom = edge.logs().length;
  const headless = await open(`${PUBLIC}/pia`, { referrer: instagram });
  const headlessUa = await headless.page.call<string>(`() => navigator.userAgent`);
  const headlessAnswers = await settled(() => Promise.resolve([...headless.viewAnswers]), (a) => a.length > 0, 10_000);
  // hidden, as a tab put behind another: its load's times go, and are answered as any other
  await hide(headless.page, true);
  const headlessTimed = await settled(() => Promise.resolve([...headless.timesAnswers]), (a) => a.length > 0, 10_000);
  await headless.close();
  await ask(VIEW_PATH, { method: "POST", headers: { "user-agent": ua, "content-type": "text/plain;charset=UTF-8" }, body: JSON.stringify({ p: pia.page, r: pia.revision, ref: "", w: "tablet" }) });
  await ask(TIMES_PATH, { method: "POST", headers: { "user-agent": ua, "content-type": "text/plain;charset=UTF-8" }, body: JSON.stringify({ p: pia.page, l: 777 }) });
  const afterHeadless = await settled(() => Promise.resolve(pointLines(headlessFrom)), (l) => l.length > 0, 5000);
  const timesAfterHeadless = await settled(() => Promise.resolve(pointsLogged(edge.logs().slice(headlessFrom), "doubles")), (l) => l.length > 0, 5000);
  check("the same page in headless Chrome as it is, its user agent saying HeadlessChrome: its view, and its load's times as it is hidden, are sent and answered 204 as any other, and write nothing: the next points logged are a browser's view and times sent after them",
    headlessUa.includes("HeadlessChrome/") && headlessAnswers.join() === "204" && headlessTimed.join() === "204" && JSON.stringify(afterHeadless) === JSON.stringify([pointLine(pia.page, "view", "", "", "tablet", "US")])
    && JSON.stringify(timesAfterHeadless) === JSON.stringify([JSON.stringify({ indexes: [pia.page], doubles: [777, 0] })]),
    { ua: headlessUa, answers: headlessAnswers, times: headlessTimed, lines: afterHeadless, timesLines: timesAfterHeadless });

  // the control: the same file under a header that names today's runtime, not its own
  const control = await open(`${PUBLIC}/old-runtime-today`);
  const blocked = { ...(await ran(control.page)), errors: control.errors() };
  check("the control: that page sent with today's runtime's hash in the header has its script refused (the policy in the header is what decides)",
    blocked.boil === undefined && blocked.errors.some((l) => /Content Security Policy/i.test(l)), blocked);
  await control.close();

  // axe on a published page as the Worker serves it (docs/research/a11y-m2.md), at a laptop's width and a phone's, light and dark, its panel closed and then opened
  const served = await open(`${PUBLIC}/pia`);
  const foundServed: Record<string, AxeFinding[]> = {};
  for (const panel of ["closed", "open"]) {
    if (panel === "open") await tap(served.page, "commissions");
    for (const l of LOOKS) {
      await look(served.page, l);
      const where = `edge pia ${l.width} ${l.dark ? "dark" : "light"} ${panel}`;
      const v = await axe(served.page, where);
      if (v.length) foundServed[where] = v;
    }
  }
  check("axe finds nothing on a published page as the Worker serves it (the desk, its foot's three links), at 1440 and 375 px, light and dark, its panel closed and open", Object.keys(foundServed).length === 0, foundServed);
  await served.close();

  // the two pages, light and dark, at a phone's width and two laptops': the pictures are kept to compare with the approved design, and axe runs on each
  const LIGHT = { paper: "rgb(241, 243, 240)", line: "rgb(43, 63, 134)" }, DARK = { paper: "rgb(25, 28, 46)", line: "rgb(180, 195, 245)" };
  for (const [name, path, heading] of [["no-page", "/nobody", "No page here"], ["not-published", "/not-yet", "Nothing here yet"]] as const) {
    const found: Record<string, AxeFinding[]> = {};
    for (const width of [375, 1280, 1440]) for (const dark of [false, true]) {
      const o = await open(`${PUBLIC}${path}`, { width, dark });
      const v = await axe(o.page, `edge ${name} ${width} ${dark ? "dark" : "light"}`);
      if (v.length) found[`${width} ${dark ? "dark" : "light"}`] = v;
      const look = await o.page.call<{ h1: string; text: string; href: string; foot: string; bg: string; ink: string; button: string; size: string; drawing: number; overflow: boolean }>(`() => {
        const s = (el) => getComputedStyle(el);
        const h1 = document.querySelector("h1"), btn = document.querySelector("a.btn");
        return { h1: h1.textContent, text: document.querySelector("p.bio").textContent, href: btn.getAttribute("href"), foot: document.querySelector("p.foot").textContent,
          bg: s(document.body).backgroundColor, ink: s(h1).color, button: s(btn).backgroundColor, size: s(h1).fontSize,
          drawing: Math.round(document.querySelector(".lone").getBoundingClientRect().width), overflow: document.documentElement.scrollWidth > innerWidth };
      }`);
      const colours = dark ? DARK : LIGHT;
      const picture = join(out, `edge-${name}-${width}-${dark ? "dark" : "light"}.png`);
      writeFileSync(picture, await o.page.screenshot());
      // Chrome logs the page's own 404, and its ask for /favicon.ico, as errors: no others
      const r = { ...look, faces: o.faces, fonts: o.fonts(), elsewhere: o.elsewhere(), errors: o.errors().filter((l) => !/^error: Failed to load resource: the server responded with a status of 404 \(Not Found\) /.test(l)), cookies: await o.cookies() };
      check(`"${heading}" at ${width} px, ${dark ? "dark" : "light"}: the words, the button to the landing page and the foot line; the page's paper and ink and its lettering in its typeface from /fonts/; the cat 13rem wide; no sideways scroll, no other origin, no error, no cookie (${picture.slice(repoRoot.length + 1)})`,
        r.h1 === heading && r.href === `${APP}/` && r.foot === "Scena. An illustrated page for your links." && r.bg === colours.paper && r.ink === colours.line && r.button === colours.line
        && r.size === "41.6px" && r.drawing === 208 && !r.overflow && r.faces.some((n) => isFace(n, DEFAULT_TYPEFACE.family)) && r.fonts.join() === latin
        && r.elsewhere.length === 0 && r.errors.length === 0 && r.cookies.length === 0, r);
      await o.close();
    }
    check(`axe finds nothing on "${heading}", at 375, 1280 and 1440 px, light and dark`, Object.keys(found).length === 0, found);
  }

  // the 404's layout shift, its typeface held back until it has painted and then let go
  const held = await open(`${PUBLIC}/nobody`, { hold: true });
  const shift = await held.page.call<{ cls: number; shifts: unknown[] }>(SHIFTS);
  const measured = { cls: +shift.cls.toFixed(4), width: await widthHeld(held.page, DEFAULT_TYPEFACE), held: held.heldFaces, arrived: held.faces, shifts: shift.shifts };
  if (!local) noSystemFace(check, "the 404", DEFAULT_TYPEFACE, measured);
  else check(`the 404 with its typeface held back until it has painted, then let go: the heading in the fallback face (${local}), as wide as its own within half a percent, then in its own, and the layout shift under ${BUDGET.cls}`,
    held.heldFaces.some((n) => isFace(n, local)) && held.faces.some((n) => isFace(n, DEFAULT_TYPEFACE.family)) && fits(measured.width) && shift.cls < BUDGET.cls, measured);
  await held.close();
}
