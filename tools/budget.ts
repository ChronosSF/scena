// The plan's performance budget (development plan §8.1; issue 26), measured on the pages a visitor
// gets. Four pages are rendered as a publish renders them (apps/web/publishing/decide.ts, upload:
// their typefaces at /fonts/, their link preview image named, the ids their beacons send) and served
// by the edge Worker, run in workerd with its own R2 and KV (apps/edge/local.ts), the typefaces'
// files beside them:
//   1. Pia's desk, the page demo-desk.html shows;
//   2. the desk with the steaming mug, three frames (demo-frames.html);
//   3. the desk with a paper-texture background and her lettered name, made in the built studio as
//      a person makes it (deskWithBoard): the plan's page "exported from the studio";
//   4. Pia's page with a Polish name and a Bulgarian bio, in the default face: the most font files
//      a page loads.
// Lighthouse, its Node module (docs/adr/0001-tech-stack.md), loads each RUNS times in Chrome
// (tools/cdp.ts) with its mobile preset: slow 4G and a slower CPU, simulated, not applied; the
// performance category alone. The medians are held to the budget, and so are the sizes: the HTML,
// what each page transfers, the two demo files as built (which link their typeface from Google, so
// only what needs no network is measured of them), the runtime, by its build's own budget
// (RUNTIME_BUDGET), and each typeface's files. Then the landing page (item 26), served by the web
// app's build with no sign-in, measured the same way and held to the plan's timings and to limits of
// its own (LANDING); its line goes into the run's tables, not into README.md, whose sizes are the
// published pages' to the byte (a page of the app has a nonce of its own at each request).
//
// The edge compresses what a Worker sends, for a browser that takes it: Cloudflare with Brotli or
// gzip, workerd here with gzip at a level of its own. So the Worker is asked for its answers plain,
// and compressing() compresses them by one known measure: text and script gzipped at level 9, the
// README's since its first table (Brotli would be smaller); a woff2 file, compressed already, as it is.
// "Gzipped" and "transfers" are what it sent. The web app's build is asked the same way.
//
// Nothing leaves the machine: Chrome is started `local` (tools/cdp.ts), with no requests of its own
// and no host but this machine's; every request of a page must be to its own origin, or the run
// fails with the address; the Worker asks nothing of anything but its bindings; Lighthouse's error
// reporting belongs to its command line, and its Node module, used here, never starts it; nothing
// is uploaded.
//   pnpm budget           (after pnpm build) a line for each number against its budget, and one for
//                         README.md's sizes, which must be this run's; fails on any that is not
//   pnpm budget --write   the same, and writes README.md's two tables from the run
// Lighthouse's reports go to tools/out/budget/. On CI the run's own tables go into the job's summary.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import lighthouse from "lighthouse";
import { RUNTIME_JS, RUNTIME_SHA256 } from "@scena/renderer";
import { RUNTIME_BUDGET } from "@scena/renderer/build-runtime";
import { DEFAULT_TYPEFACE, TYPEFACES, fontFile, type PageDocument, type SceneDocument, type Subset } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE, framesDemo } from "@scena/scenes";
import { isDataBlock, isExternal, scriptElements } from "@scena/studio/policy";
import { startEdge } from "../apps/edge/local.ts";
import { FONT_FILES, SCRIPT_SHA256, fontKey, handleKey, pageKey } from "../apps/edge/src/contract.ts";
import { renderPublished } from "../apps/web/publishing/decide.ts";
import { asPublished } from "../apps/web/publishing/rules.ts";
import { launch, repoRoot } from "./cdp.ts";
import { BUDGET, checks, deskWithBoard, originOf } from "./checks.ts";
import { NO_SIGN_IN, serveWeb } from "./web-server.ts";
import { LETTERED } from "./typeface-checks.ts";
import { FONTS_DIR } from "./typefaces.ts";

/**
 * The faces over BUDGET.font for what a Latin page loads, by family, each held at exactly its size
 * on the day it was accepted: it cannot grow, its number cannot be raised, and no other face joins
 * it unseen. The founder accepted both for now on 30 November 2026 (issue 26, from the typefaces'
 * pull request, #95), to look again once real pages were measured, and held them as exceptions on
 * 10 December 2026, with these pages measured ("Hold as exceptions"; a subsetting tool was the
 * other choice, and was not taken). A face that changes its files comes back here, to a person.
 */
const FONT_EXCEPTIONS: Readonly<Record<string, { bytes: number; why: string }>> = {
  "Shantell Sans": { bytes: 79_292, why: "the default face, one variable file for weights 400 to 800, Google Fonts' Latin subset as it comes" },
  Caveat: { bytes: 74_932, why: "one variable file for weights 400 to 700, Google Fonts' Latin subset as it comes" },
};

/**
 * The pages over BUDGET.transfer, by handle, each held at exactly the bytes of the font files it
 * loads, which are what make it heavy (its HTML has a budget of its own, and a change to the
 * renderer moves it without coming here): they cannot grow, and no other page joins them unseen. A
 * page named here that comes under its budget comes out.
 */
const PAGE_EXCEPTIONS: Readonly<Record<string, { fonts: number; why: string }>> = {
  zofia: { fonts: 175_160, why: "needs all three of Shantell Sans's files; its weight is accepted with the two faces, by the founder's decision of 10 December 2026 (issue 26), taken with these pages measured: \"Hold as exceptions\"" },
};

/**
 * The landing page (item 26; docs/adr/0027-landing-page.md, Decision 8), as the web app's build serves
 * it to a visitor on a server with no sign-in: held to the plan's three timings as the pages are, and
 * to what it transfers and what of that is script, each at what it measured when it was built with a
 * margin. The plan's 150 KB is a published page's (§8.1): every page of the app carries Next.js's
 * framework and Inter, and this one the desk's page in its frame and its typeface too. Agreed on 17
 * December 2026 (issue 48); measured on 18 December 2026 at 281.5 KB, of it 137.5 KB of script (the
 * HTML with the frame's page 13.1, styles 6.1, Inter 47.1, Shantell Sans 77.4, the icon 0.2).
 */
const LANDING = { transfer: 300 * 1024, script: 150 * 1024 } as const;
/** What the landing page transfers, by part: each request's path says which it is. */
const LANDING_PARTS: Readonly<Record<string, (path: string) => boolean>> = {
  "the HTML, with the frame's page": (p) => p === "/",
  script: (p) => p.endsWith(".js"),
  styles: (p) => p.endsWith(".css"),
  Inter: (p) => p.startsWith("/fonts/inter-"),
  "Shantell Sans": (p) => p.startsWith("/fonts/shantell-sans-"),
  "the icon": (p) => p === "/icon.svg",
};
/** Where the web app's build is served for it, below the ports of pnpm verify:web's groups (from 3200). */
const WEB_PORT = 3194;

/**
 * How many times Lighthouse loads each page, the median of them held to the budget: five, as
 * Lighthouse's own guidance takes, which it finds twice as steady as one. With its throttling
 * simulated, a page's Largest Contentful Paints here were a few per cent apart; its Total Blocking
 * Times were not. In about one load in four, of any of the pages, Lighthouse's own DevTools session
 * attaching to the page's renderer as it commits the navigation (Agent::AttachDevToolsSession, 20
 * to 50 ms here) is a task its simulation cannot give to the page and places by the first paint,
 * scaled by four: up to 150 ms of blocking that no visitor has.
 */
const RUNS = 5;
/** Chrome's debugging port, which Lighthouse is given too: below the range a system takes ports from for outgoing connections, as the other checks' are. */
const PORT = 9339;

const README = join(repoRoot, "README.md");
/** Where README.md's two tables are, each between its two lines: the sizes, held to the run, and the timings, only written. */
const SIZES = ["<!-- pnpm budget: sizes -->", "<!-- pnpm budget: end of sizes -->"] as const;
const TIMINGS = ["<!-- pnpm budget: timings -->", "<!-- pnpm budget: end of timings -->"] as const;

const KB = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
/** A budget, as the plan writes it: 60 KB. */
const whole = (bytes: number) => `${bytes / 1024} KB`;
const bytes = (text: string) => Buffer.byteLength(text);
const gzipped = (text: string) => gzipSync(text, { level: 9 }).length;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const files = (n: number) => `${n} font file${n === 1 ? "" : "s"}`;

/** The scripts of a page that run, beside its data block, each as its source or its hash: the runtime's hash alone, when nothing else runs and nothing is fetched to run. */
const scriptsOf = (html: string) => scriptElements(html).filter((s) => !isDataBlock(s))
  .map((s) => (isExternal(s) ? s.attrs.trim() : `sha256-${createHash("sha256").update(s.body).digest("base64")}`));
const onlyTheRuntime = (html: string) => scriptsOf(html).join() === `sha256-${RUNTIME_SHA256}`;

/** A page's id and its revision's, made from its handle: UUIDs as the database writes them, the same at every run, so that the page's size is too. */
function idsOf(handle: string): { page: string; revision: string } {
  const uuid = (seed: string) => { const h = createHash("sha256").update(seed).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
  return { page: uuid(`page ${handle}`), revision: uuid(`revision ${handle}`) };
}

/**
 * The edge's compression, in front of the Worker at `worker`, which is asked for its answers plain:
 * text gzipped for a browser that takes it, anything else as it came. Each answer goes whole, with
 * its length, and `sent` keeps the body each path was answered with, as it went. A page's transfer
 * is the sum of its requests' bodies from there, the same bytes on any machine: what a browser says
 * it received is not, where something on the way decodes an answer first (as a security product's
 * web filter does on the machine this was written on, even between two processes of its own).
 */
async function compressing(worker: string): Promise<{ origin: string; sent: Map<string, number>; close: () => Promise<void> }> {
  const port = Number(new URL(worker).port);
  const sent = new Map<string, number>();
  const server = createServer((req, res) => {
    const { "accept-encoding": takes = "", ...asking } = req.headers;
    const asked = request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: asking }, async (answer) => {
      const chunks: Buffer[] = [];
      for await (const c of answer) chunks.push(c as Buffer);
      let body = Buffer.concat(chunks);
      const { "transfer-encoding": _, connection: __, "keep-alive": ___, ...headers } = answer.headers;
      if (body.length && /^(text\/|application\/javascript)/.test(String(headers["content-type"])) && /\bgzip\b/.test(String(takes))) {
        body = gzipSync(body, { level: 9 });
        headers["content-encoding"] = "gzip";
      }
      sent.set(new URL(req.url ?? "/", "http://edge").pathname, body.length);
      res.writeHead(answer.statusCode!, { ...headers, "content-length": String(body.length) }).end(body);
    });
    asked.on("error", () => res.writeHead(502).end());
    req.pipe(asked);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sent,
    close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }),
  };
}

/** Each typeface's files, and what a Latin page, and a page with Latin Extended and Cyrillic letters, loads of them. */
const FACES = TYPEFACES.map((face) => {
  const all = face.files.map((f) => ({ subset: f.subset, weight: f.weight, bytes: readFileSync(join(FONTS_DIR, fontFile(face, f))).length }));
  const of = (subsets: Subset[]) => all.filter((f) => subsets.includes(f.subset)).reduce((sum, f) => sum + f.bytes, 0);
  return { family: face.family, all, latin: of(["latin"]), lettered: of(["latin", "latin-ext", "cyrillic"]), cyrillic: all.some((f) => f.subset === "cyrillic") };
});

/** A page as it is measured: its handle, its name in the tables (long and short), and its HTML as a publish renders it. */
interface Measured { handle: string; name: string; short: string; html: string }
/** One Lighthouse run of a page: its three timings, the addresses it asked for, and its LCP element as Lighthouse names it. */
interface Run { lcp: number; cls: number; tbt: number; urls: string[]; element: string }

const { check, failed } = checks();
const write = process.argv.includes("--write");
const out = join(repoRoot, "tools", "out", "budget");
mkdirSync(out, { recursive: true });
const demos = ["demo-desk.html", "demo-frames.html"].map((name) => {
  try { return { name, html: readFileSync(join(repoRoot, "apps", "studio", "dist", name), "utf8") }; } catch { throw new Error(`apps/studio/dist/${name} is not there: run pnpm build first`); }
});

const chrome = await launch({ port: PORT, fileAccess: false, local: true, motion: true });
const asked: string[] = [];
const edge = await startEdge({ PUBLIC_HOST: "127.0.0.1", APP_ORIGIN: "https://app.scena.invalid" }, (u) => asked.push(u));
const front = await compressing(edge.origin);
const measured: { m: Measured; runs: Run[]; transfer: number; fonts: number }[] = [];
let where = "", landing = "";
try {
  // the studio's page, made in the built studio as a person makes it
  const studio = await chrome.newPage();
  await studio.goto(pathToFileURL(join(repoRoot, "apps", "studio", "dist", "index.html")).href, 1500);
  await deskWithBoard(studio);
  const board = await studio.eval<{ scene: SceneDocument; page: PageDocument }>(`(() => { const s = sceneStudio.store.getSnapshot(); return { scene: s.scene, page: s.page }; })()`);
  await studio.close();

  // each rendered as a publish renders a page (renderPublished, which upload calls), at its handle, and put where the Worker reads it
  const published = (handle: string, short: string, name: string, scene: SceneDocument, page: PageDocument): Measured =>
    ({ handle, short, name, html: renderPublished(scene, asPublished(page, handle), idsOf(handle)) });
  const frames = framesDemo();
  const pages = [
    published("pia", "Pia's desk", "Pia's desk (the page `demo-desk.html` shows)", DESK_SCENE, PIA_PAGE),
    published("pia-frames", "The desk with the steaming mug", "The desk with the steaming mug, three frames (`demo-frames.html`)", frames.scene, frames.page),
    published("pia-board", "The desk on paper, lettered", "The desk with a paper-texture background and her lettered name, made in the studio", board.scene, board.page),
    published("zofia", "A Polish name, a Bulgarian bio", `Pia's page with a Polish name and a Bulgarian bio, in ${DEFAULT_TYPEFACE.family}`, DESK_SCENE, LETTERED),
  ];
  if (!pages[2]!.html.includes("data:image/webp") || !pages[2]!.html.includes('class="name lettered"')) throw new Error("The studio did not make the desk with its paper background in WebP and her lettered name");
  for (const name of FONT_FILES) await edge.bindings.FILES.put(fontKey(name), readFileSync(join(FONTS_DIR, name)));
  for (const p of pages) {
    writeFileSync(join(out, `${p.handle}.html`), p.html);
    const ids = idsOf(p.handle);
    await edge.bindings.FILES.put(pageKey(ids.page, ids.revision), p.html, { customMetadata: { [SCRIPT_SHA256]: RUNTIME_SHA256 } });
    await edge.bindings.POINTERS.put(handleKey(p.handle), JSON.stringify({ pageId: ids.page, revisionId: ids.revision }));
  }

  // Lighthouse emulates no media: its pages see what this browser does, which is started to ask for
  // no reduced motion, as a visitor's has it by default; a page then boils as it does for them
  const probe = await chrome.newPage();
  await probe.goto(`${front.origin}/${pages[0]!.handle}`, 2000);
  const motion = await probe.eval<{ reduce: boolean; boil: string }>(`({ reduce: matchMedia("(prefers-reduced-motion: reduce)").matches, boil: document.documentElement.dataset.boil || "" })`);
  await probe.close();
  check(`the pages are measured with no reduced motion asked for, as a visitor's browser has it by default (the desk's boil, two seconds in: ${motion.boil})`, !motion.reduce);

  let version = "", chromeVersion = "", benchmark = 0;
  const warnings = new Set<string>();
  /** One Lighthouse run of the page at `url`, its report kept as `name`-`i`.json. */
  const lighthouseRun = async (url: string, name: string, i: number): Promise<Run> => {
    const result = await lighthouse(url, { port: PORT, hostname: "127.0.0.1", output: "json", logLevel: "error", onlyCategories: ["performance"] });
    const lhr = result?.lhr;
    if (!lhr || lhr.runtimeError) throw new Error(`Lighthouse could not measure ${name}: ${lhr?.runtimeError?.message ?? "no result"}`);
    writeFileSync(join(out, `${name}-${i}.json`), String(result.report));
    version = lhr.lighthouseVersion;
    chromeVersion = /Chrome\/(\d+)/.exec(lhr.environment.hostUserAgent)?.[1] ?? "?";
    benchmark = lhr.environment.benchmarkIndex;
    lhr.runWarnings.forEach((w) => warnings.add(w));
    const value = (id: string) => lhr.audits[id]!.numericValue!;
    const urls = (lhr.audits["network-requests"]!.details as { items: { url: string }[] }).items.map((r) => r.url).filter((u) => new URL(u).protocol !== "data:");
    // the LCP element as the LCP insight names it: the selector's last step (with the one before, for a bare tag), and its text
    const node = ((lhr.audits["lcp-breakdown-insight"]?.details as { items?: { type: string; selector?: string; nodeLabel?: string }[] })?.items ?? []).find((x) => x.type === "node");
    const steps = node?.selector?.split(" > ") ?? [];
    const element = !node ? "none" : `\`${steps.slice(/^[a-z]+$/.test(steps.at(-1) ?? "") ? -2 : -1).join(" > ")}\`${node.nodeLabel && !node.nodeLabel.includes(" > ") ? `, "${node.nodeLabel}"` : ""}`;
    const run = { lcp: value("largest-contentful-paint"), cls: value("cumulative-layout-shift"), tbt: value("total-blocking-time"), urls, element };
    console.log(`      ${name}, run ${i}: LCP ${Math.round(run.lcp)} ms, CLS ${run.cls.toFixed(4)}, TBT ${Math.round(run.tbt)} ms, ${urls.length} requests`);
    return run;
  };
  const own = (u: string) => originOf(u) === front.origin;
  for (const m of pages) {
    const runs: Run[] = [];
    for (let i = 1; i <= RUNS; i++) runs.push(await lighthouseRun(`${front.origin}/${m.handle}`, m.handle, i));
    // each request's body as the edge sent it, in the run that asked for most; and of them, the font files'
    const sum = (urls: string[]) => urls.reduce((total, u) => total + (front.sent.get(new URL(u).pathname) ?? 0), 0);
    const fontsOf = (r: Run) => r.urls.filter((u) => own(u) && new URL(u).pathname.startsWith("/fonts/"));
    const transfer = Math.max(...runs.map((r) => sum(r.urls.filter(own))));
    const fonts = Math.max(...runs.map((r) => fontsOf(r).length)), fontBytes = Math.max(...runs.map((r) => sum(fontsOf(r))));
    measured.push({ m, runs, transfer, fonts });

    const gz = gzipped(m.html), elsewhere = [...new Set(runs.flatMap((r) => r.urls.filter((u) => !own(u))))];
    const lcp = median(runs.map((r) => r.lcp)), cls = median(runs.map((r) => r.cls)), tbt = median(runs.map((r) => r.tbt));
    const of = (k: "lcp" | "cls" | "tbt", shown: (v: number) => string) => `the median of ${runs.map((r) => shown(r[k])).join(", ")}`;
    const toSpare = (v: number, budget: number) => (v < budget ? `, ${Math.round((1 - v / budget) * 100)}% to spare` : "");
    check(`${m.short}: its HTML gzipped is at or under ${whole(BUDGET.html)}: ${KB(gz)} (${KB(bytes(m.html))} as it is)`, gz <= BUDGET.html);
    const over = PAGE_EXCEPTIONS[m.handle];
    if (!over) check(`${m.short}: it transfers at or under ${whole(BUDGET.transfer)}: ${KB(transfer)}, the page and ${files(fonts)}`, transfer <= BUDGET.transfer);
    else check(`${m.short}, held over the transfer budget at exactly the bytes of the font files it loads, ${over.fonts} B: it loads ${fontBytes} B of them (${files(fonts)}), and transfers ${KB(transfer)}`, fontBytes === over.fonts);
    check(`${m.short}: Largest Contentful Paint under ${BUDGET.lcp / 1000} s: ${(lcp / 1000).toFixed(2)} s, ${of("lcp", (v) => (v / 1000).toFixed(2))}${toSpare(lcp, BUDGET.lcp)}`, lcp < BUDGET.lcp);
    check(`${m.short}: Cumulative Layout Shift under ${BUDGET.cls}: ${cls.toFixed(3)}, ${of("cls", (v) => v.toFixed(3))}`, cls < BUDGET.cls);
    check(`${m.short}: Total Blocking Time under ${BUDGET.tbt} ms: ${Math.round(tbt)} ms, ${of("tbt", (v) => String(Math.round(v)))}${toSpare(tbt, BUDGET.tbt)}`, tbt < BUDGET.tbt);
    check(`${m.short}: it asks nothing of any origin but its own`, elsewhere.length === 0, elsewhere.length ? elsewhere : "");
    check(`${m.short}: its one script is the runtime, by its hash`, onlyTheRuntime(m.html), onlyTheRuntime(m.html) ? "" : scriptsOf(m.html));
  }
  for (const d of demos) {
    check(`${d.name} as built: its HTML gzipped is at or under ${whole(BUDGET.html)}: ${KB(gzipped(d.html))} (${KB(bytes(d.html))} as it is)`, gzipped(d.html) <= BUDGET.html);
    check(`${d.name} as built: its one script is the runtime, by its hash`, onlyTheRuntime(d.html), onlyTheRuntime(d.html) ? "" : scriptsOf(d.html));
  }
  check(`the page runtime is at or under its build's budget, ${RUNTIME_BUDGET} B minified: ${RUNTIME_JS.length} B`, RUNTIME_JS.length <= RUNTIME_BUDGET);

  // the landing page, from the web app's build, as a visitor first gets it, through the same compression
  const web = await serveWeb(WEB_PORT, NO_SIGN_IN);
  const app = await compressing(web.origin);
  try {
    const runs: Run[] = [];
    for (let i = 1; i <= RUNS; i++) runs.push(await lighthouseRun(`${app.origin}/`, "landing", i));
    const ownHere = (u: string) => originOf(u) === app.origin;
    // Everything the page asked of its origin, the frame's page's typeface with it, as the compression
    // in front sent it: Lighthouse lists what the page asked itself, and not what a frame in a
    // process of its own did. Each run asks for the same, from a cold cache.
    const bodies = (part: (path: string) => boolean) => [...app.sent].filter(([path]) => part(path)).reduce((total, [, bytes]) => total + bytes, 0);
    const parts = Object.fromEntries(Object.entries(LANDING_PARTS).map(([name, part]) => [name, bodies(part)]));
    const transfer = bodies(() => true), script = parts.script!;
    const lcp = median(runs.map((r) => r.lcp)), cls = median(runs.map((r) => r.cls)), tbt = median(runs.map((r) => r.tbt));
    const of = (k: "lcp" | "cls" | "tbt", shown: (v: number) => string) => `the median of ${runs.map((r) => shown(r[k])).join(", ")}`;
    const elsewhere = [...new Set(runs.flatMap((r) => r.urls.filter((u) => !ownHere(u))))];
    check(`The landing page: Largest Contentful Paint under ${BUDGET.lcp / 1000} s: ${(lcp / 1000).toFixed(2)} s, ${of("lcp", (v) => (v / 1000).toFixed(2))}`, lcp < BUDGET.lcp);
    check(`The landing page: Cumulative Layout Shift under ${BUDGET.cls}: ${cls.toFixed(3)}, ${of("cls", (v) => v.toFixed(3))}`, cls < BUDGET.cls);
    check(`The landing page: Total Blocking Time under ${BUDGET.tbt} ms: ${Math.round(tbt)} ms, ${of("tbt", (v) => String(Math.round(v)))}`, tbt < BUDGET.tbt);
    const named = Object.values(parts).reduce((a, b) => a + b, 0);
    check(`The landing page: it transfers at or under ${whole(LANDING.transfer)}: ${KB(transfer)} (${Object.entries(parts).map(([name, bytes]) => `${name} ${KB(bytes)}`).join(", ")}${named === transfer ? "" : `, and ${KB(transfer - named)} of nothing named`})`, transfer <= LANDING.transfer);
    check(`The landing page: its script, Next.js's framework and the page's own, is at or under ${whole(LANDING.script)}: ${KB(script)}`, script <= LANDING.script);
    check("The landing page: the desk's page in its frame and its typeface are measured with it, everything it asked is one of its parts, and it asks nothing of any origin but its own",
      parts["Shantell Sans"]! > 0 && parts["the HTML, with the frame's page"]! > 0 && named === transfer && elsewhere.length === 0, elsewhere.length ? elsewhere : [...app.sent.keys()]);
    landing = [`The landing page, from the web app's build on a server with no sign-in: transfers ${KB(transfer)} (budget ${whole(LANDING.transfer)}): ${Object.entries(parts).map(([name, bytes]) => `${name} ${KB(bytes)}`).join(", ")}.`,
      `Largest Contentful Paint ${(lcp / 1000).toFixed(2)} s (${runs[0]!.element}), Cumulative Layout Shift ${cls.toFixed(3)}, Total Blocking Time ${Math.round(tbt)} ms, the median of ${RUNS} runs.`].join(" ");
  } finally {
    await app.close();
    web.stop();
  }
  for (const f of FACES) {
    const held = FONT_EXCEPTIONS[f.family];
    if (held) check(`${f.family}, over the font's budget, is held at exactly the size it was accepted at, ${held.bytes} B: a Latin page loads ${f.latin} B of it`, f.latin === held.bytes);
    else check(`${f.family}: a Latin page loads at most ${BUDGET.font} B of it: ${f.latin} B`, f.latin <= BUDGET.font);
  }
  const stray = Object.keys(FONT_EXCEPTIONS).filter((family) => !FACES.some((f) => f.family === family && f.latin > BUDGET.font));
  check("each face held over the font's budget is a typeface, and over it (one that is not comes out of FONT_EXCEPTIONS)", stray.length === 0, stray.length ? stray : "");
  const strayPages = Object.keys(PAGE_EXCEPTIONS).filter((handle) => !measured.some(({ m, transfer }) => m.handle === handle && transfer > BUDGET.transfer));
  check("each page held over the transfer budget is one measured here, and over it (one that is not comes out of PAGE_EXCEPTIONS)", strayPages.length === 0, strayPages.length ? strayPages : "");
  check("the Worker asked nothing of the network", asked.length === 0, asked.length ? asked : "");
  for (const w of warnings) console.log(`NOTE  Lighthouse: ${w}`);

  const os = process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux";
  const when = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  where = `Lighthouse ${version}, its mobile preset (a Moto G Power's screen on slow 4G, 150 ms and 1.6 Mbit/s, its CPU four times slower: simulated), the median of ${RUNS} runs a page, in headless Chrome ${chromeVersion} on ${os} (Lighthouse's CPU benchmark there: ${Math.round(benchmark)}), ${when}.`;
} finally {
  await front.close();
  await edge.close();
  await chrome.close();
}

// README.md's tables: the sizes, which must be this run's, and the timings, with where and when
const SUBSET = { latin: "Latin", "latin-ext": "Latin Extended", cyrillic: "Cyrillic" } as const;
const sizes = [
  `| Page, as a publish renders it and the edge serves it | HTML | Gzipped (budget ${whole(BUDGET.html)}) | Transfer, first view (budget ${whole(BUDGET.transfer)}) |`,
  "|---|---|---|---|",
  ...measured.map(({ m, transfer, fonts }) => `| ${m.name} | ${KB(bytes(m.html))} | ${KB(gzipped(m.html))} | ${KB(transfer)}: the page and ${files(fonts)}${PAGE_EXCEPTIONS[m.handle] ? `: over, held at ${PAGE_EXCEPTIONS[m.handle]!.fonts.toLocaleString("en-GB")} B of font files` : ""} |`),
  ...demos.map((d) => `| \`${d.name}\` as built (its typeface from Google Fonts, not measured) | ${KB(bytes(d.html))} | ${KB(gzipped(d.html))} | not measured |`),
  "",
  ...Object.entries(PAGE_EXCEPTIONS).map(([handle, e]) => `Held over the transfer budget, at exactly the bytes of its font files: ${measured.find(({ m }) => m.handle === handle)?.m.name ?? handle}, which ${e.why}.`),
  "",
  `The page runtime: ${RUNTIME_JS.length.toLocaleString("en-GB")} B minified, ${KB(gzipped(RUNTIME_JS))} gzipped (budget ${RUNTIME_BUDGET.toLocaleString("en-GB")} B minified, its build's \`RUNTIME_BUDGET\`).`,
  "",
  `| Typeface | Its files | A Latin page loads (budget ${whole(BUDGET.font)}) | A page with Latin Extended and Cyrillic letters loads |`,
  "|---|---|---|---|",
  ...FACES.map((f) => {
    const held = FONT_EXCEPTIONS[f.family];
    const list = f.all.map((x) => `${SUBSET[x.subset]}${f.all.filter((y) => y.subset === x.subset).length > 1 ? ` ${x.weight}` : ""} ${KB(x.bytes)}`).join(", ");
    return `| ${f.family} | ${list} | ${KB(f.latin)}${held ? `: over, held at ${held.bytes.toLocaleString("en-GB")} B` : ""} | ${KB(f.lettered)}${f.cyrillic ? "" : " (it has no Cyrillic)"} |`;
  }),
  "",
  `Held over the font's budget at exactly their size, by the founder's decision of 10 December 2026 (issue 26), taken with these pages measured ("Hold as exceptions"): ${Object.entries(FONT_EXCEPTIONS).map(([family, e]) => `${family} (${e.why})`).join(" and ")}.`,
].join("\n");
const timings = [
  where,
  "",
  `| Page | Largest Contentful Paint (budget: under ${BUDGET.lcp / 1000} s) | Its element | Cumulative Layout Shift (under ${BUDGET.cls}) | Total Blocking Time (under ${BUDGET.tbt} ms) |`,
  "|---|---|---|---|---|",
  ...measured.map(({ m, runs }) => `| ${m.short} | ${(median(runs.map((r) => r.lcp)) / 1000).toFixed(2)} s | ${runs[0]!.element} | ${median(runs.map((r) => r.cls)).toFixed(3)} | ${Math.round(median(runs.map((r) => r.tbt)))} ms |`),
].join("\n");
writeFileSync(join(out, "tables.md"), `${sizes}\n\n${timings}\n\n${landing}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## pnpm budget, on this runner\n\n${sizes}\n\n${timings}\n\n${landing}\n`);

/** README.md's text between a pair of marker lines; null when it has not got them. */
const between = (text: string, [start, end]: readonly [string, string]) => {
  const at = text.indexOf(`\n${start}\n`), from = at + start.length + 2, to = text.indexOf(`\n${end}\n`, from - 1);
  return at < 0 || to < 0 ? null : { from, to };
};
let readme = readFileSync(README, "utf8");
const [s, t] = [between(readme, SIZES), between(readme, TIMINGS)];
if (!s || !t || t.from < s.to) throw new Error(`README.md has not got the lines its tables go between, in this order: ${[...SIZES, ...TIMINGS].join(", ")}`);
if (write) {
  readme = readme.slice(0, s.from) + sizes + readme.slice(s.to, t.from) + timings + readme.slice(t.to);
  writeFileSync(README, readme);
  console.log("WROTE README.md's two tables, from this run");
} else {
  const had = readme.slice(s.from, s.to).split("\n"), now = sizes.split("\n");
  const differ = now.flatMap((line, i) => (line === had[i] ? [] : [`run:    ${line}`, `README: ${had[i] ?? "(nothing)"}`])).concat(had.slice(now.length).map((line) => `README: ${line}`));
  check("README.md's sizes are this run's (pnpm budget --write writes them)", differ.length === 0, differ.length ? differ : "");
}
process.exit(failed() ? 1 : 0);
