// End-to-end check of the web app (apps/web) in headless Chrome: the studio inside Next.js,
// under the app's Content Security Policy, through real browser input, and sign-in against the
// local Supabase stack.
//   node tools/verify-web.ts                         the production build (run pnpm build:web first);
//                                                    this starts its server and stops it again
//   node tools/verify-web.ts http://localhost:3100   a server that is already running (the dev server)
//   node tools/verify-web.ts pro events              some of its groups alone, by their names (NAMES, below)
// The checks are in groups that run side by side (tools/side-by-side.ts), each with a server, a
// database, an edge Worker, stand-ins and a Chrome of its own; on a server that was given, which is one
// for all of them, they run one after another.
// The studio itself is checked end to end in the single-file build (tools/verify-studio.ts).
// This check is about what the web app adds: the server, the policy, loading the studio in the
// browser only, sign-in (tools/sign-in-checks.ts), a signed-in person's draft saved to their
// account (tools/autosave-checks.ts), their page's address (tools/address-checks.ts), trying
// the studio before signing up, with the activation funnel (tools/try-checks.ts), what follows
// from their page being published (tools/publish-checks.ts), work saved on an earlier version of a
// ready-made scene and a page published on it (tools/scene-version-checks.ts), a live page rendered again when
// the renderer has changed (tools/again-checks.ts), and publishing it from the editor,
// to the edge Worker run locally with stand-ins for R2, KV and Web Risk
// (tools/pipeline-checks.ts); a page taken down for abuse, by the nightly job and by the admin,
// with a stand-in for Resend, and the job's counts of a day, with a stand-in for Analytics Engine's
// SQL API (tools/takedown-checks.ts), and from there the stats page (tools/stats-checks.ts), /admin's speed for
// visitors (tools/speed-checks.ts), and its two lists with its answer to anyone but the admin (tools/admin-list-checks.ts); the Privacy and Terms pages with the
// links to them (tools/legal-checks.ts); the landing page, with the desk live in its hero
// (tools/landing-checks.ts); the account page, its export and its deletion
// (tools/account-checks.ts); Pro, paid for at a stand-in for Stripe's pages (tools/pro-checks.ts), and
// what follows the payment, from Stripe's events (tools/webhook-checks.ts); a domain of one's own,
// against a stand-in for Cloudflare's custom hostnames (tools/domain-checks.ts); Gate 1's numbers, the
// list offered in the studio and the one question, on a server and a database of their own
// (tools/gate-checks.ts); the emails of an account's first days and the page that stops the
// reminders, on another of their own (tools/onboard-checks.ts); and the accessibility pass: axe on the app's pages and the studio as
// mounted, each form by the keyboard alone (tools/a11y-web-checks.ts, docs/research/a11y-m2.md).
// Screenshots go to tools/out/.
//
// Sign-in needs the local stack (pnpm stack:start), with the app's migrations applied to its
// database (stack:start applies them; after a new one, pnpm db:migrate with the stack's
// DATABASE_URL). Without it, each group that signs someone in is reported as skipped, with the
// reason, and the rest run against a server that has no sign-in; on CI a missing stack fails the run
// instead, since CI starts one. The pipeline's checks need the server this starts, which it gives the
// stand-ins' addresses: with a server that was given they are skipped.

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TYPEFACES, fontFile } from "@scena/scene";
import { FACES, THEME_FACE, THEME_LATIN } from "@scena/studio/fonts";
import { isDataBlock, scriptElements } from "@scena/studio/policy";
import { RUNTIME_SHA256, fontFaces } from "@scena/renderer";
import { START_PATH } from "../apps/web/landing/start.ts";
import { launch, repoRoot, sleep } from "./cdp.ts";
import { createTestDatabase } from "../packages/db/test/database.ts";
import { migrate } from "../packages/db/src/migrate.ts";
import { drawingInFrame, facesOf, input, isFace, originOf, settled } from "./checks.ts";
import { a11yWebChecks } from "./a11y-web-checks.ts";
import { accountChecks } from "./account-checks.ts";
import { addressChecks } from "./address-checks.ts";
import { againChecks } from "./again-checks.ts";
import { autosaveChecks } from "./autosave-checks.ts";
import { landingChecks } from "./landing-checks.ts";
import { legalChecks } from "./legal-checks.ts";
import { pipelineChecks, type PipelineRun } from "./pipeline-checks.ts";
import { proChecks } from "./pro-checks.ts";
import { publishChecks } from "./publish-checks.ts";
import { sceneVersionChecks } from "./scene-version-checks.ts";
import { givenAddress, sideBySide } from "./side-by-side.ts";
import { signInChecks } from "./sign-in-checks.ts";
import { appEnv, stackStatus, type Stack } from "./stack.ts";
import { startPublishing, type PublishingHere } from "./stand-ins.ts";
import { takeDownChecks } from "./takedown-checks.ts";
import { themeFaceChecks } from "./theme-face-checks.ts";
import { tryChecks, twinChecks } from "./try-checks.ts";
import { webhookChecks } from "./webhook-checks.ts";
import { domainChecks } from "./domain-checks.ts";
import { gateChecks } from "./gate-checks.ts";
import { onboardChecks } from "./onboard-checks.ts";
import { TWO_FRAMES } from "./typeface-checks.ts";
import { NO_SIGN_IN, answers, serveWeb } from "./web-server.ts";

const out = join(repoRoot, "tools", "out");
mkdirSync(out, { recursive: true });

const given = givenAddress();

// ── the groups ──────────────────────────────────────────────────────────────────────────
interface Run extends PipelineRun { google: boolean; secret: string }
/**
 * The groups that sign someone in, by name. `publishing`: it needs the server this starts, with the
 * stand-ins' addresses. `stackDatabase`: it reads Supabase Auth's own tables, and so runs on the
 * stack's own database, where they are; every other has a database of its own, so that no group's
 * nightly job, count or funnel meets another's rows.
 */
const SIGNED_IN: Record<string, { run: (r: Run) => Promise<void>; publishing?: true; stackDatabase?: true }> = {
  address: { run: addressChecks },
  try: { run: tryChecks },
  twins: { run: twinChecks },
  autosave: { run: autosaveChecks },
  "sign-in": { run: signInChecks, stackDatabase: true },
  pipeline: { run: pipelineChecks, publishing: true },
  takedown: { run: takeDownChecks, publishing: true },
  domains: { run: domainChecks, publishing: true },
  published: { run: (r) => publishChecks({ ...r, outside: r.here.outside }), publishing: true },
  events: { run: webhookChecks, publishing: true },
  pro: { run: proChecks, publishing: true },
  gate: { run: gateChecks, publishing: true },
  emails: { run: onboardChecks, publishing: true },
  versions: { run: async (r) => { await againChecks(r); await sceneVersionChecks(r); }, publishing: true },
  a11y: { run: a11yWebChecks, publishing: true },
  account: { run: accountChecks, publishing: true, stackDatabase: true },
};
/**
 * Every group, the longest first: beside those above, "app" (what the server sends, and the studio in
 * the browser, below), "landing" (the landing page) and "pages" (the theme's face, the Privacy and
 * Terms pages). "twins" runs alone: tools/try-checks.ts says why.
 */
const NAMES = ["pipeline", "try", "takedown", "address", "autosave", "domains", "published", "events", "a11y", "sign-in", "pro", "landing", "gate", "pages", "emails", "account", "app", "versions", "twins"];

/** The local stack, or why there is none, and whether Google is switched on in it (supabase/config.toml): the app is started to match. */
async function theStack(): Promise<{ stack: Stack | null; why: string; google: boolean }> {
  const found = stackStatus();
  if ("why" in found) return { stack: null, why: found.why, google: false };
  const { stack } = found;
  let google = false;
  try {
    const settings = await (await fetch(`${stack.apiUrl}/auth/v1/settings`, { headers: { apikey: stack.publishableKey }, signal: AbortSignal.timeout(5000) })).json();
    google = settings?.external?.google === true;
  } catch { /* asked again by the checks, which then fail with the reason */ }
  console.log(`NOTE  sign-in against the local stack at ${stack.apiUrl}, Google ${google ? "on" : "off"}`);
  return { stack, why: "", google };
}

/** What a group gives at its end, of the server it started with the stand-ins: its log, and the keys that must be nowhere in it. */
interface Said { log: string; keys: { stripe: string; signing: string; domains: string } }
/** The servers' own logs, all the groups' together: what they say of a payment that failed, of Stripe's events and of domains, and that they hold no key. */
function ofTheLogs(gave: Record<string, unknown>, check: Run["check"]): void {
  const servers = Object.values(gave).filter((s): s is Said => s !== null);
  if (!servers.length) return; // a server that was given keeps its own log, and one with no sign-in has no billing
  const said = servers.map((s) => s.log).join("\n"), holds = (key: keyof Said["keys"]) => servers.some((s) => s.log.includes(s.keys[key]));
  // why a payment failed (billing/pro.ts): read, and holding no key
  check("the server's log says why Stripe failed in Pro's checks, and holds Stripe's key nowhere",
    said.includes("billing: no payment was started: Stripe answered 503 (api_error)") && said.includes("billing: no payment was started: Stripe did not answer (TimeoutError)") && !holds("stripe"),
    said.split("\n").filter((l) => l.startsWith("billing:")).slice(0, 6));
  // what the events' route said: the three the checks provoked (two signatures that do not hold, one event of the other mode), and no event it could not handle
  const events = said.split("\n").filter((l) => /^billing: (a request to the events' route|an event|Stripe's event)/.test(l)).sort();
  check("the server's log says of Stripe's events only what the checks provoked, an event it could not handle never among them, and holds the signing secret nowhere",
    JSON.stringify(events) === JSON.stringify(["billing: a request to the events' route was refused: its signature does not hold", "billing: a request to the events' route was refused: its signature does not hold",
      "billing: an event of live mode was not handled, the key being of test mode"]) && !holds("signing"), events);
  // what it said of domains: the two the checks provoked (Cloudflare not answering a connect, a connect on Free), and the token nowhere
  const domains = said.split("\n").filter((l) => /^domains: /.test(l)).sort();
  check("the server's log says of domains only what the checks provoked, and holds the domains' token nowhere",
    JSON.stringify(domains) === JSON.stringify(["domains: a domain was asked for by an account that is not on Pro, and refused", "domains: the domain was not connected: Cloudflare answered 503 (10503)"])
    && !holds("domains"), domains);
}

// The first process goes no further than this call; from here on, this is one group's.
const { group, given: { stack: found, why, google }, check, end } = await sideBySide(NAMES, { given: theStack, atOnce: given ? 1 : undefined, alone: ["twins"], after: ofTheLogs });
const mine = SIGNED_IN[group];
if (mine && !found) {
  if (process.env.CI) check(`sign-in needs the local stack, which CI starts: ${why}`, false);
  else console.log(`SKIP  these checks sign someone in: ${why}`);
  await end();
}

// ── the group's own server ──────────────────────────────────────────────────────────────
// Three ports for each group, from 3200 on, below those Linux takes for outgoing connections: this
// server's, and the two after it for the servers a group starts besides (tools/try-checks.ts, tools/gate-checks.ts).
const origin = (given || `http://localhost:${3200 + NAMES.indexOf(group) * 3}`).replace(/\/+$/, "");
/** Whether this server has sign-in; a server that was given has whatever it was started with. */
const signsIn = async () => (await (await fetch(`${origin}/sign-in`)).text()).includes('data-ui="email-form"');
// the nightly job's secret, made here for the server this starts, as the deploy sets one
const secret = randomBytes(24).toString("hex");
const database = found && !given && !mine?.stackDatabase ? await createTestDatabase(found.dbUrl) : null;
if (database) await migrate(database.db);
const stack: Stack | null = found && { ...found, dbUrl: database?.url ?? found.dbUrl };
// the edge Worker, its KV and R2 filled by the stand-ins the server publishes to, for a server of this check's own with sign-in
const here: PublishingHere | null = stack && !given ? await startPublishing(origin) : null;
if (given) {
  // a server that was given has no word to wait for: it is there once it answers
  if (!(await settled(() => answers(origin), (up) => up, 30_000))) throw new Error(`The web app is not being served at ${origin}: nothing is listening there.`);
}
// Sign-in on, against the stack, or off: whatever the shell has set is replaced, so the server
// is never half set up by a variable left over from something else. here.env names every stand-in,
// Stripe's among them: nothing this server asks reaches a real service.
const server = given ? null : await serveWeb(Number(new URL(origin).port), { ...(stack ? { ...appEnv(stack, origin), SCENA_GOOGLE_SIGN_IN: google ? "on" : "off" } : NO_SIGN_IN), ...here?.env, CRON_SECRET: secret });
const chrome = await launch({ fileAccess: false });
/** Everything this group started, closed, and its process ended. */
const finish = async () => {
  await chrome.close();
  server?.stop();
  await here?.close();
  await database?.drop();
  await end(server && here && { log: server.said(), keys: { stripe: here.env.SCENA_STRIPE_SECRET_KEY!, signing: here.env.SCENA_STRIPE_WEBHOOK_SECRET!, domains: here.env.SCENA_DOMAINS_API_TOKEN! } } satisfies Said);
};

if (mine) {
  if (given && mine.publishing) console.log("SKIP  these checks need the server this starts, with the stand-ins' addresses");
  // a server that was given is checked only when it has the stack's sign-in (SCENA_SITE_URL set to its own address)
  else if (given && !(await signsIn())) console.log(`SKIP  these checks sign someone in: ${origin} has no sign-in set up for the local stack (pnpm stack:env)`);
  else await mine.run({ chrome, origin, stack: stack!, google, check, out, here: here!, secret });
  await finish();
}
if (group === "pages") {
  // The theme's typeface on the app's own pages, each opened cold with Inter's file held back and
  // then let go (tools/theme-face-checks.ts); the sign-in page where this server has sign-in.
  await themeFaceChecks({ chrome, origin, signIn: await signsIn(), check });
  // The Privacy and Terms pages, the footer under every app page, and sign-in's agreement (tools/legal-checks.ts)
  await legalChecks({ chrome, origin, signIn: await signsIn(), check, out });
  await finish();
}
if (group === "landing") {
  // The landing page itself (tools/landing-checks.ts), and someone signed in there where this server has sign-in
  await landingChecks({ chrome, origin, stack: (await signsIn()) ? stack : null, check, out });
  await finish();
}

// From here on, the group "app".

// ── what the server sends ───────────────────────────────────────────────────────────────
const get = async (path: string, headers: Record<string, string> = {}) => {
  const r = await fetch(origin + path, { headers });
  return { status: r.status, policy: r.headers.get("content-security-policy") || "", powered: r.headers.get("x-powered-by"), html: await r.text() };
};
const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1] || "";
const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `)) || "";

const first = await get("/studio"), again = await get("/studio");
const scriptSrc = directive(first.policy, "script-src");
// A dev server may evaluate (React rebuilds server error stacks that way). The build this
// check starts may not. A server that was given is one or the other, and the log says which.
const evaluates = /'unsafe-eval'/.test(scriptSrc);
if (given) console.log(`NOTE  ${origin} ${evaluates ? "may evaluate code, as a dev server does" : "may not evaluate code, as a production build"}`);
check("the studio route answers under a policy that names its scripts by a nonce and the page runtime by hash",
  first.status === 200 && directive(first.policy, "default-src") === "default-src 'none'" && /^script-src 'nonce-[A-Za-z0-9+/=]{22,}' 'self' /.test(scriptSrc)
  && scriptSrc.includes(`'sha256-${RUNTIME_SHA256}'`) && !/'unsafe-inline'|'strict-dynamic'|\*|https?:/.test(scriptSrc) && (!!given || !evaluates)
  && directive(first.policy, "frame-ancestors") === "frame-ancestors 'none'" && first.powered === null,
  { status: first.status, policy: first.policy.replace(nonceOf(first.policy), "…").slice(0, 200) });
check("every request gets a nonce of its own", nonceOf(first.policy).length >= 22 && nonceOf(again.policy).length >= 22 && nonceOf(first.policy) !== nonceOf(again.policy));
// Every typeface is this app's own file, Inter's included: the policy names no host at all, only
// keywords, a nonce, a hash and the data: and blob: schemes. Google's two hosts are the single-file
// build's alone (apps/studio/csp.ts).
// But one: a form may lead to Stripe's pages (csp.ts), here the stand-in's, where the server has billing (here.env)
const sources = first.policy.split("; ").filter((d) => !d.startsWith("form-action ")).flatMap((d) => d.split(" ").slice(1));
const formAction = `form-action 'self'${here ? ` ${here.stand.origin}` : ""}`;
check("the policy names no host, Google's two included: fonts and styles come from this origin alone; a form leads here, and to Stripe's pages (the stand-in's) alone",
  sources.length > 0 && sources.every((s) => /^'[a-z0-9+/=-]+'$|^(data|blob):$/i.test(s)) && directive(first.policy, "font-src") === "font-src 'self'"
  && directive(first.policy, "style-src") === "style-src 'self' 'unsafe-inline'" && (!!given || directive(first.policy, "form-action") === formAction),
  { hosts: sources.filter((s) => !/^'|^(data|blob):$/.test(s)), formAction: directive(first.policy, "form-action") });

/** The scripts of a document the server sent, and the ones that do not carry the nonce of its policy. */
const scriptsOf = (r: { html: string; policy: string }) => {
  const all = scriptElements(r.html).filter((s) => !isDataBlock(s));
  return { all, unnamed: all.filter((s) => !nonceOf(r.policy) || !s.attrs.includes(`nonce="${nonceOf(r.policy)}"`)) };
};
const scripts = scriptsOf(first);
check("every script the server sends carries the nonce of its request", scripts.all.length > 0 && scripts.unnamed.length === 0,
  { scripts: scripts.all.length, without: scripts.unnamed.map((s) => (s.attrs + s.body).slice(0, 80)) });
// What a request says about itself changes nothing. One that calls itself a prefetch is still
// answered with the document, and a browser may go on to show that document.
const saysPrefetch: Record<string, string>[] = [{ purpose: "prefetch" }, { "sec-purpose": "prefetch;prerender" }, { "next-router-prefetch": "1" }];
const marked = await Promise.all(saysPrefetch.map(async (headers) => {
  const r = await get("/studio", headers);
  return { sent: Object.keys(headers)[0], status: r.status, policy: nonceOf(r.policy).length >= 22, scripts: scriptsOf(r).all.length, unnamed: scriptsOf(r).unnamed.length };
}));
check("a request that calls itself a prefetch is answered under the policy like any other",
  marked.every((r) => r.status === 200 && r.policy && r.scripts > 0 && r.unnamed === 0), marked);
check("the server sends none of the studio: it is loaded in the browser",
  first.html.includes("Opening the studio") && !/data-ui="more"|id="stage"|id="panel-layers"/.test(first.html) && first.html.includes('id="root"'));
// The theme's typeface, Inter, is this app's own files (app/layout.tsx): its rules, with each
// subset's range and its fallback face, once in the head, and its Latin file preloaded, once. The
// document links nothing on another origin and preconnects to none.
const themeFace = `<style data-precedence="default" data-href="theme-face">${fontFaces(THEME_FACE, "/fonts/")}</style>`;
const latinPreload = `<link rel="preload" href="/fonts/${THEME_LATIN}" as="font" type="font/woff2" crossorigin="anonymous"/>`;
const documents = await Promise.all(["/studio", "/", "/sign-in", "/no-such-page"].map(async (path) => {
  const { html } = await get(path), head = /<head>[\s\S]*?<\/head>/.exec(html)?.[0] ?? "";
  // every <link> of the document, by where it points, parsed against this origin
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => /\bhref="([^"]*)"/.exec(m[0])?.[1] ?? "").map((href) => originOf(new URL(href.replace(/&amp;/g, "&"), origin).href));
  return { path, style: head.split(themeFace).length - 1, preload: head.split(latinPreload).length - 1, links: links.filter((o) => o !== origin), preconnect: /rel="preconnect"/.test(html), google: /googleapis|gstatic/.test(html) };
}));
check("each page writes Inter's rules, from this app's files, and preloads its Latin file, once, in its head, and links nothing on another origin: no Google stylesheet and no preconnect",
  documents.every((d) => d.style === 1 && d.preload === 1 && d.links.length === 0 && !d.preconnect && !d.google), documents);

// ── the typefaces' files (app/fonts, docs/adr/0012-self-hosted-typefaces.md) ──────────────
const served = await Promise.all(FACES.flatMap((face) => face.files.map(async (file) => {
  const r = await fetch(`${origin}/fonts/${fontFile(face, file)}`);
  const hash = createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex");
  return { name: fontFile(face, file), status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), cors: r.headers.get("access-control-allow-origin"),
    cookie: r.headers.has("set-cookie"), policy: r.headers.has("content-security-policy"), bytes: hash === file.sha256 };
})));
check("/fonts/ serves each of the table's files as it is hashed, Inter's included: font/woff2, immutable for a year, to any origin, with no cookie and no policy",
  served.every((f) => f.status === 200 && f.type === "font/woff2" && f.cache === "public, max-age=31536000, immutable" && f.cors === "*" && !f.cookie && !f.policy && f.bytes),
  served.filter((f) => !(f.status === 200 && f.bytes)).length ? served : served[0]);
const shantell = TYPEFACES[0]!;
const unknown = await Promise.all([fontFile(shantell, { ...shantell.files[0]!, sha256: "0".repeat(64) }), "shantell-sans-latin.woff2", "README.md", "shantell-sans-OFL.txt"]
  .map(async (name) => ({ name, status: (await fetch(`${origin}/fonts/${name}`)).status })));
check("/fonts/ answers 404 for a name the table does not give, the folder's other files included", unknown.every((u) => u.status === 404), unknown);

const home = await get("/");
check("the landing page answers under the same policy and links to the studio, asking for its scene picker",
  home.status === 200 && directive(home.policy, "default-src") === "default-src 'none'" && nonceOf(home.policy).length >= 22 && home.html.includes(`href="${START_PATH}"`), { status: home.status });
// the app's own page for it (app/not-found.tsx), in the shell at the page scale, out of search
// indexes; also for a path deeper than a typeface's file, which the route does not answer, and for
// one that only begins as the build's files' or Next.js's address for images does (proxy.ts)
const missing = await Promise.all(["/no-such-page", "/fonts/a/b", "/fonts/a/b.woff2", "/_next/static", "/_next/staticx", "/_next/image/x"].map(async (path) => {
  const r = await get(path);
  return { path, status: r.status, policy: nonceOf(r.policy).length >= 22, shell: (/<main class="([^"]*)"/.exec(r.html)?.[1] ?? "").split(" ").includes("page-scale"),
    title: /<h1[^>]*>Page not found<\/h1>/.test(r.html), noindex: r.html.includes('<meta name="robots" content="noindex"/>') };
}));
// where the proxy does not run, a missing file of the build's is no document
const noFile = await get("/_next/static/no-such.js");
check("a page that does not exist is a 404 under the policy too, on the app's own page in the shell, kept out of search indexes; below /fonts/ and beside the build's files as well, and a missing file among those is no page",
  missing.every((m) => m.status === 404 && m.policy && m.shell && m.title && m.noindex) && noFile.status === 404 && !/<html/i.test(noFile.html), { missing, noFile: { status: noFile.status, body: noFile.html.slice(0, 80) } });

// ── the studio, in a browser ────────────────────────────────────────────────────────────
const page = await chrome.newPage();
await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });

const { clickOn, typeInto } = input(page);
/** The studio is there once its module has loaded and its top bar is on screen. */
async function studioLoaded(): Promise<boolean> {
  for (let i = 0; i < 150; i++) {
    if (await page.eval<boolean>(`typeof window.sceneStudio === "object" && !!document.querySelector('[data-ui="more"]')`)) return true;
    await sleep(100);
  }
  return false;
}
const errorsSince = (from: number) => page.logs.slice(from).filter((l) => /^(error|exception|console\.error)/i.test(l));

await page.send("Network.enable"); // page.requests: what the studio's document asks of whom
await page.goto(`${origin}/studio`);
const loaded = await studioLoaded();
const shell = await page.eval<any>(`({
  title: document.title,
  root: getComputedStyle(document.getElementById("root")).display,
  opening: document.body.textContent.includes("Opening the studio"),
  sheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href),
  more: (document.getElementById("more-faces") || {}).href || "",
  empty: !!document.querySelector('[data-ui="empty"]'),
  work: localStorage.getItem("scene-studio/v1"),
})`);
check("the studio loads in the web app, with its stylesheets from this origin alone, on an empty canvas",
  loaded && shell.title === "Scena Studio" && shell.root === "contents" && shell.opening === false
  && shell.sheets.length > 0 && shell.sheets.every((u: string) => originOf(u) === origin) && shell.more === "" && shell.empty === true && shell.work === null,
  { loaded, title: shell.title, root: shell.root, opening: shell.opening, sheets: shell.sheets, empty: shell.empty });

// The Typeface cards, in the page settings of the empty canvas, each show the name in its face,
// from this app's files: the studio writes their @font-face rules, and a face is fetched once a
// card sets text in it. Nothing comes from Google Fonts, the theme's typeface included.
const families = TYPEFACES.map((f) => f.family);
await settled(() => page.call<boolean>(`(families) => families.every((family) => [...document.fonts].some((f) => f.family === family && f.status === "loaded"))`, families), (all) => all, 15_000);
// one at a time: each asks for the document again, which renumbers its nodes
const cardFaces: { family: string; drawn: string[] }[] = [];
for (const [i, family] of families.entries()) cardFaces.push({ family, drawn: await facesOf(page.send, `.faces .face:nth-of-type(${i + 1}) .face-sample`) });
// every font the document asked for, as the browser sent it (Network.enable was sent before it loaded)
const fontsAsked = page.requests.filter((u) => /\.woff2$/.test(new URL(u).pathname));
const ownFiles = FACES.flatMap((face) => face.files.map((f) => `/fonts/${fontFile(face, f)}`));
// by origin, not by how an address begins
const fromHere = fontsAsked.filter((u) => originOf(u) === origin).map((u) => new URL(u).pathname);
const fromElsewhere = fontsAsked.filter((u) => originOf(u) !== origin);
// a card sets the name at its face's display weight, so Kalam's regular file is not asked for;
// the interface's own text asks for Inter's Latin file
check("the Typeface cards show each of the six faces, from this app's own files, as Inter is, and no font comes from elsewhere",
  cardFaces.every((c) => c.drawn.some((n) => isFace(n, c.family))) && fromHere.length > families.length && fromHere.every((f) => ownFiles.includes(f))
  && fromHere.includes(`/fonts/${THEME_LATIN}`) && fromElsewhere.length === 0,
  { cards: cardFaces, fromHere, fromElsewhere });

// A name with Latin Extended letters, typed in a browser of its own (this one's canvas stays
// untouched for the scene picker below): each Typeface card draws it in its own face alone, the
// faces' Latin Extended files fetched from this app.
const lettered = "Łukasz Šimek";
const ownBrowser = await chrome.newContext();
const other = await chrome.newPage(ownBrowser);
await other.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await other.send("Network.enable");
await other.goto(`${origin}/studio`);
await settled(() => other.eval<boolean>(`!!document.querySelector('#inspector [name="display-name"]')`), (there) => there, 15_000);
await input(other).typeInto('#inspector [name="display-name"]', lettered);
// the name reaches the cards, and every face they need has come
await settled(() => other.call<boolean>(`(name) => document.fonts.status === "loaded" && [...document.querySelectorAll(".faces .face-sample")].every((s) => s.textContent === name)`, lettered), (ready) => ready, 15_000);
const letteredCards: { family: string; drawn: string[] }[] = [];
for (const [i, family] of families.entries()) letteredCards.push({ family, drawn: await facesOf(other.send, `.faces .face:nth-of-type(${i + 1}) .face-sample`) });
const extAsked = other.requests.filter((u) => originOf(u) === origin && /-latin-ext-/.test(new URL(u).pathname)).map((u) => new URL(u).pathname);
check("a name with Latin Extended letters shows in each Typeface card in that face alone, its Latin Extended files from this app",
  letteredCards.every((c) => c.drawn.length > 0 && c.drawn.every((n) => isFace(n, c.family))) && extAsked.length >= families.length && extAsked.every((f) => ownFiles.includes(f)),
  { cards: letteredCards, extAsked });
// The field it was typed into draws it in Inter alone, and a Bulgarian name too: Inter's Latin
// Extended and Cyrillic files, from this app, have their letters. A Greek name, which no file of
// Inter has, goes past Inter's fallback face (which holds the place of Inter's own letters alone)
// to the system's face after it in the stack.
const nameField = '#inspector [name="display-name"]';
const typedIn = async (name: string) => {
  await input(other).typeInto(nameField, name);
  // (the field and the name reach the page as values, never written into code that runs there)
  await settled(() => other.call<boolean>(`(field, name) => document.fonts.status === "loaded" && document.querySelector(field).value === name`, nameField, name), (ready) => ready, 15_000);
  await other.call(TWO_FRAMES);
  return facesOf(other.send, nameField);
};
const drawn = { polish: await facesOf(other.send, nameField), bulgarian: await typedIn("Мария Иванова"), greek: await typedIn("Ελένη Παππά") };
const interAsked = other.requests.filter((u) => originOf(u) === origin && new URL(u).pathname.startsWith("/fonts/inter-")).map((u) => new URL(u).pathname);
await chrome.closeContext(ownBrowser);
check("a Polish name and a Bulgarian one, typed into the Name field, are drawn in Inter alone, from this app's Latin Extended and Cyrillic files of it; a Greek one goes on to the system's face, not to Inter's fallback face",
  [drawn.polish, drawn.bulgarian].every((f) => f.length > 0 && f.every((n) => isFace(n, THEME_FACE.family)))
  && THEME_FACE.files.every((f) => interAsked.includes(`/fonts/${fontFile(THEME_FACE, f)}`))
  && drawn.greek.some((n) => !isFace(n, THEME_FACE.family)) && !drawn.greek.some((n) => isFace(n, THEME_FACE.fallbackFace.local)), { ...drawn, interAsked });

// the scene picker, from the empty canvas: each card is the published page in a frame, and
// that page's script is the one script here that carries no nonce
await clickOn('[data-ui="empty-scenes"]');
// Waited for, not slept through: this is the first thing the studio does after a server and a
// browser have just started, and on a busy machine the cards took longer than any fixed pause.
const { cards, inCard } = await settled(async () => ({
  cards: await page.eval<string[]>(`[...document.querySelectorAll("dialog.picker[open] [data-scene]")].map((c) => c.dataset.scene)`),
  inCard: page.frameCount()
    ? await page.frameEval<any>(`({ boil: document.documentElement.dataset.boil || "", drawings: document.querySelectorAll(".obj[data-k]").length })`).catch(() => null)
    : null,
}), (p) => p.cards.includes("desk") && !!p.inCard && p.inCard.boil !== "" && p.inCard.drawings > 0, 15_000);
check("the scene picker opens, and the page in a card runs its runtime under the policy",
  cards.includes("desk") && !!inCard && inCard.boil !== "" && inCard.drawings > 0, { cards, inCard });
// a card's page is in a sandboxed frame, with no origin of its own: its typeface comes from this app, by address
const cardFonts = await settled(() => page.frameCall<{ name: string[]; fetched: string[]; policy: string }>(undefined, `async () => ({ name: [], fetched: performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.endsWith(".woff2")),
  policy: document.querySelector('meta[http-equiv="Content-Security-Policy"]').content })`), (c) => c.fetched.length > 0, 10_000);
cardFonts.name = await facesOf((m, p) => page.frameSend(m, p), "h1.name");
check("the page in a card shows its name in its own face, from this app's files, under a policy that names this app for fonts and nothing else",
  cardFonts.name.some((n) => isFace(n, "Shantell Sans")) && cardFonts.fetched.length > 0 && cardFonts.fetched.every((u) => originOf(u) === origin && ownFiles.includes(new URL(u).pathname))
  && directive(cardFonts.policy, "font-src") === `font-src ${origin}` && directive(cardFonts.policy, "style-src") === "style-src 'unsafe-inline'", cardFonts);
// the dialog has finished opening before a card in it is clicked
await sleep(600);

await clickOn('dialog.picker [data-scene="desk"] [data-ui="scene-use"]');
await sleep(400);
const chosen = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return {
  scene: s.scene.id, license: s.scene.license, picker: !!document.querySelector("dialog.picker[open]"),
  rows: [...document.querySelectorAll("[data-link-row]")].map((r) => r.getAttribute("data-link-row")),
  titles: Object.values(s.page.links).every((l) => l.title.length > 0), errs: [...sceneStudio.validateScene(s.scene), ...sceneStudio.validatePage(s.page, s.scene)] }; })()`);
check("choosing the desk opens it to be filled in, with its own default texts",
  chosen.scene === "desk" && chosen.license === "builtin" && chosen.picker === false && chosen.rows.length === 5 && chosen.titles === true && chosen.errs.length === 0, chosen);
await page.call(`() => document.fonts.ready`);
const onCanvas = await facesOf(page.send, "#stage h1.name");
check("the canvas shows the page's name in its own face, from this app's files", onCanvas.some((n) => isFace(n, "Shantell Sans")), onCanvas);
// The canvas's CSS changes with the motion switch (shown while the system asks for reduced
// motion). The faces' rules are kept apart from it, so the document's faces are not made again:
// four changes, and not one font starts loading.
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
await settled(() => page.eval<boolean>(`!!document.querySelector('.motion-chip [role="switch"]')`), (shown) => shown);
await page.call(`() => { window.__fontLoads = 0; document.fonts.addEventListener("loading", () => { window.__fontLoads++; }); }`);
const stageCss = () => page.eval<string>(`[...document.querySelectorAll("style")].map((s) => s.textContent).find((t) => t.includes(".stage{color-scheme")) || ""`);
const cssChanges: boolean[] = [];
for (let i = 0; i < 4; i++) {
  const before = await stageCss();
  await clickOn('.motion-chip [role="switch"]');
  cssChanges.push((await settled(stageCss, (now) => now !== before)) !== before);
  await page.call(`async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); }`);
}
const fontLoads = await page.eval<number>(`window.__fontLoads`);
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
check("changing the canvas's CSS (the motion switch, four times) loads no typeface again", cssChanges.length === 4 && cssChanges.every(Boolean) && fontLoads === 0, { cssChanges, fontLoads });

// one link, filled in by typing
await clickOn('[data-link-row="newsletter"] .layer-main');
await typeInto('#inspector [name="link-title"]', "Letters from my desk");
await typeInto('#inspector [name="url"]', "example.com/letter");
const typed = await page.eval<any>(`(() => { const l = sceneStudio.store.getSnapshot().page.links.newsletter; return {
  title: l.title, url: l.url, list: (document.querySelector('#stage .st-list a[data-k="newsletter"]') || {}).textContent || "",
  note: [...document.querySelectorAll("#inspector .field-msg")].map((m) => m.textContent).filter(Boolean).join(" | ") }; })()`);
check("typing a link's title and address fills the page",
  typed.title === "Letters from my desk" && typed.url === "example.com/letter" && typed.list.includes("Letters from my desk") && /Will open https:\/\/example\.com\/letter/.test(typed.note), typed);

// the preview is the exported page in a sandboxed frame: a real tap inside it
await clickOn('[data-ui="view-preview"]');
await sleep(1500);
// the tap waits for the page's runtime and its typeface (drawingInFrame): a fixed wait was once too short
const at = await drawingInFrame(page, "newsletter", { scroll: false });
const frame = await page.eval<[number, number]>(`(() => { const r = document.getElementById("preview").getBoundingClientRect(); return [r.x, r.y]; })()`);
if (at) await page.click(frame[0] + at[0], frame[1] + at[1]);
await sleep(600);
const tapped = await page.frameEval<any>(`({ title: (document.getElementById("tt") || {}).textContent || "", pressed: (document.querySelector('.obj[data-k="newsletter"]') || { getAttribute: () => "" }).getAttribute("aria-pressed"),
  boil: document.documentElement.dataset.boil || "", own: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') })`);
check("the preview runs the page under the policy: a tap on a drawing opens its panel, with what was typed",
  tapped.pressed === "true" && tapped.title === "Letters from my desk" && tapped.boil !== "" && tapped.own === true, tapped);
// The Preview is a sandboxed frame made from markup: no origin of its own, and no base address. Its
// page takes its typeface from this app by address, under its own policy and this app's.
const previewFonts = await page.frameCall<{ fetched: string[]; policy: string; preload: string[] }>(undefined, `async () => { await document.fonts.ready; return {
  fetched: performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.endsWith(".woff2")),
  policy: document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
  preload: [...document.querySelectorAll('link[rel="preload"]')].map((l) => l.href) }; }`);
const previewName = await facesOf((m, p) => page.frameSend(m, p), "h1.name");
check("the Preview's page shows its name in its own face, from this app's files, preloaded, under a policy that names this app for fonts and nothing else",
  previewName.some((n) => isFace(n, "Shantell Sans")) && previewFonts.fetched.length > 0 && previewFonts.fetched.every((u) => originOf(u) === origin && ownFiles.includes(new URL(u).pathname))
  && previewFonts.preload.every((u) => previewFonts.fetched.includes(u)) && previewFonts.preload.length === 1
  && directive(previewFonts.policy, "font-src") === `font-src ${origin}` && directive(previewFonts.policy, "style-src") === "style-src 'unsafe-inline'", { name: previewName, ...previewFonts });
// tap to focus (issue 14): the page's message reaches the studio under this policy, and a tap on
// the envelope brings up the commissions link beside the preview, with the focus in its title
const envelope = await drawingInFrame(page, "commissions");
if (envelope) await page.click(frame[0] + envelope[0], frame[1] + envelope[1]);
// asked until the focus has arrived: the message, the selection and the focus each take a moment
const focused = await settled(() => page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(), a = document.activeElement;
  return { sel: s.sel, field: a.closest && a.closest("#inspector") ? a.getAttribute("name") : a.id || a.tagName, value: "value" in a ? a.value : null, title: s.page.links.commissions.title }; })()`),
  (f) => f.sel === "envelope" && f.field === "link-title");
check("a tap on a drawing in the preview brings up its link beside it, with the focus in its Title field",
  !!envelope && focused.sel === "envelope" && focused.field === "link-title" && focused.value === focused.title, focused);
writeFileSync(join(out, "web-studio-preview.png"), await page.screenshot());
await clickOn('[data-ui="view-edit"]');
await sleep(700); // autosave waits a moment after the last change

// the work is kept in this browser, for this origin
await page.goto(`${origin}/studio`);
const reloaded = await studioLoaded();
const kept = await page.eval<any>(`(() => { const s = sceneStudio.store.getSnapshot(); return { scene: s.scene.id, license: s.scene.license, url: s.page.links.newsletter && s.page.links.newsletter.url, save: s.saveStatus }; })()`);
check("a reload brings the work back from this browser's storage", reloaded && kept.scene === "desk" && kept.license === "builtin" && kept.url === "example.com/letter", kept);
writeFileSync(join(out, "web-studio.png"), await page.screenshot());

check("the console stayed clean: no error, and nothing the policy had to refuse", errorsSince(0).length === 0, errorsSince(0).join(" | ").slice(0, 600));

// The policy is the layer behind the sanitisers: markup that reaches the studio's DOM must not
// be able to run script. Nothing above was refused; this injects a handler on purpose.
const probe = await page.eval<{ ran: boolean; blocked: string }>(`new Promise((done) => {
  let blocked = "";
  document.addEventListener("securitypolicyviolation", (e) => { blocked = e.violatedDirective; }, { once: true });
  const d = document.createElement("div");
  d.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="window.__cspProbe=1" onerror="window.__cspProbe=1">';
  document.body.append(d);
  setTimeout(() => { d.remove(); done({ ran: !!window.__cspProbe, blocked }); }, 500);
})`);
check("markup injected into the studio cannot run script", probe.ran === false && probe.blocked.startsWith("script-src"), probe);
// The studio shows pages in frames made from markup (the preview, the picker's cards), and such
// a frame runs under this policy. A script in that markup runs only if the policy names it:
// here one frame's script carries the request's nonce and one carries none. The first shows
// that a script in such a frame can run and be heard, so the silence of the second means
// something.
const framed = await page.eval<{ named: boolean; unnamed: boolean }>(`new Promise((done) => {
  const heard = new Set();
  const listen = (e) => { if (typeof e.data === "string" && e.data.startsWith("csp-probe:")) heard.add(e.data); };
  addEventListener("message", listen);
  const nonce = (document.querySelector("script[nonce]") || {}).nonce || "";
  const frames = [["named", ' nonce="' + nonce + '"'], ["unnamed", ""]].map(([name, attr]) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.srcdoc = "<!DOCTYPE html><script" + attr + ">parent.postMessage('csp-probe:" + name + "', '*')</" + "script>";
    document.body.append(f);
    return f;
  });
  setTimeout(() => { removeEventListener("message", listen); frames.forEach((f) => f.remove()); done({ named: heard.has("csp-probe:named"), unnamed: heard.has("csp-probe:unnamed") }); }, 1000);
})`);
check("in a frame made from markup, a script the policy does not name does not run", framed.named === true && framed.unnamed === false, framed);
// A script that running code adds through the DOM gets nothing for that: its inline text does
// not run without the nonce, and a file on another host is refused before it is asked for. The
// single-file build's policy allows neither, and the app's own files load from this origin.
const added = await page.eval<{ inline: boolean; refused: string[] }>(`new Promise((done) => {
  const refused = [];
  const listen = (e) => { refused.push(e.blockedURI); };
  document.addEventListener("securitypolicyviolation", listen);
  const inline = document.createElement("script");
  inline.textContent = "window.__cspInline = 1";
  const away = document.createElement("script");
  away.src = "https://scripts.example/probe.js";
  document.body.append(inline, away);
  setTimeout(() => { document.removeEventListener("securitypolicyviolation", listen); inline.remove(); away.remove(); done({ inline: !!window.__cspInline, refused }); }, 500);
})`);
check("a script added through the DOM runs only from this origin: not inline, and not from another host",
  added.inline === false && added.refused.includes("inline") && added.refused.some((u) => originOf(u) === "https://scripts.example"), added);

// The landing page, fresh, on the theme: its parts where they are, its type and its colours. The
// studio's stylesheet is global and stays loaded after a visit, so it is measured again then. (It
// scrolls, as a page of its own length; nothing runs off the side: tools/landing-checks.ts.)
const HOME = `(() => { const bar = document.querySelector('[data-ui="landing-bar"]'); if (!bar) return null; const m = bar.parentElement, s = getComputedStyle(m);
  return { wide: document.documentElement.scrollWidth > innerWidth, font: s.fontFamily, features: s.fontFeatureSettings, smoothing: s.webkitFontSmoothing, color: s.color, background: getComputedStyle(document.body).backgroundColor,
    // where each part is on the page, whatever it is scrolled to (Back brings the scroll back)
    inside: [...m.querySelectorAll('[data-ui^="landing-"]')].map((c) => { const b = c.getBoundingClientRect(); return c.dataset.ui + " " + [b.x, b.y + scrollY, b.width, b.height].map(Math.round).join(":"); }).join(" ") }; })()`;
const homeFrom = page.logs.length;
await page.goto(`${origin}/`);
await page.call(`() => document.fonts.ready`);
const homeFresh = await page.eval<any>(HOME);

// The app's own pages are on the theme the root layout loads (docs/design/app-pages.md): the
// studio's typeface, asked for no features (Google's files of Inter have none of the ones the
// theme once asked for), the workspace behind a panel-coloured card, an ink primary button 40 px
// high (the page scale), and the dark values when the OS is dark. The values are theme.css's.
const THEME = `(() => { const bar = document.querySelector('[data-ui="landing-bar"]'), m = bar && bar.parentElement, card = document.querySelector('div:has(> [data-ui="landing-plans"])'), go = document.querySelector('[data-ui="landing-go"]'); if (!m || !card || !go) return null;
  const s = getComputedStyle(m), g = getComputedStyle(go);
  return { font: s.fontFamily.split(",")[0], features: s.fontFeatureSettings, type: s.fontSize, page: getComputedStyle(document.body).backgroundColor,
    card: getComputedStyle(card).backgroundColor, primary: g.backgroundColor + " " + g.color, high: Math.round(go.getBoundingClientRect().height) }; })()`;
const themed = { light: await page.eval<any>(THEME), dark: null as any };
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "dark" }] });
// a button's colours change with a transition: read once they have stopped changing
themed.dark = await settled(() => page.eval<any>(THEME), (now, before) => JSON.stringify(now) === JSON.stringify(before));
await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-color-scheme", value: "light" }] });
const onTheme = (t: any, page: string, card: string, primary: string) => !!t && t.font.replace(/"/g, "") === "Inter" && t.features === "normal" && t.type === "15px"
  && t.page === page && t.card === card && t.primary === primary && t.high === 40;
check("the landing page is on the studio's theme at the page scale, and dark when the OS is",
  onTheme(themed.light, "rgb(241, 241, 242)", "rgb(255, 255, 255)", "rgb(24, 24, 27) rgb(255, 255, 255)")
  && onTheme(themed.dark, "rgb(14, 14, 16)", "rgb(24, 24, 27)", "rgb(244, 244, 245) rgb(24, 24, 27)"), themed);

// from the landing page, by "Start with a scene": the studio arrives without a new document, with the
// work this browser keeps (the desk, chosen above), and so without its scene picker, the word out of the address
await page.eval(`window.__sameDocument = true`);
await clickOn('[data-ui="landing-go"]');
const arrived = await studioLoaded();
// Inter's rules, its preload and its faces, as the document has them: once, however it got there
const ONCE = `(family) => ({ styles: document.querySelectorAll('style[data-href="theme-face"]').length, preloads: document.querySelectorAll('link[rel="preload"][as="font"]').length,
  faces: [...document.fonts].filter((f) => f.family === family || f.family === family + " Fallback").length })`;
const onceInStudio = await page.call<{ styles: number; preloads: number; faces: number }>(ONCE, THEME_FACE.family);
const after = await settled(() => page.eval<any>(`({ path: location.pathname + location.search, same: window.__sameDocument === true, root: getComputedStyle(document.getElementById("root")).display,
  scene: sceneStudio.store.getSnapshot().scene.id, title: document.title, picker: !!document.querySelector("dialog.picker[open]") })`), (a) => a.path === "/studio");
check("the landing page's \"Start with a scene\" opens the studio in place, with the saved work, and no scene picker over it",
  arrived && after.path === "/studio" && after.same === true && after.root === "contents" && after.scene === "desk" && after.title === "Scena Studio" && after.picker === false && errorsSince(homeFrom).length === 0,
  { ...after, errors: errorsSince(homeFrom).join(" | ").slice(0, 300) });

// and back, still in the same document, with the studio's stylesheet now loaded
await page.eval(`history.back()`);
let homeAgain: any = null;
for (let i = 0; i < 50 && !homeAgain; i++) { await sleep(100); homeAgain = await page.eval<any>(HOME); }
await page.call(`() => document.fonts.ready`);
homeAgain = await settled(() => page.eval<any>(HOME), (now, before) => JSON.stringify(now) === JSON.stringify(before));
// the studio's own stylesheet is the one with its root's rule; the theme is in every page's
const studioSheet = `[...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.selectorText === "#root"); } catch { return false; } })`;
const stillSame = await page.eval<boolean>(`window.__sameDocument === true && ${studioSheet}`);
check("the landing page looks the same after a visit to the studio, nothing running off the side", stillSame && !!homeFresh && !homeFresh.wide && JSON.stringify(homeAgain) === JSON.stringify(homeFresh), { fresh: homeFresh, again: homeAgain });
const onceAtHome = await page.call<{ styles: number; preloads: number; faces: number }>(ONCE, THEME_FACE.family);
check("from the landing page to the studio and back, in one document, Inter's rules and its preload are there once, and its faces are not made again",
  [onceInStudio, onceAtHome].every((o) => o.styles === 1 && o.preloads === 1 && o.faces === THEME_FACE.files.length + 1), { studio: onceInStudio, home: onceAtHome });

// a phone
await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await page.goto(`${origin}/studio`);
const onPhone = await studioLoaded();
const phone = await page.eval<any>(`({ wide: document.documentElement.scrollWidth, more: !!document.querySelector('[data-ui="more"]'), rows: document.querySelectorAll("[data-link-row]").length })`);
check("at 375 px the studio fits the screen", onPhone && phone.wide <= 375 && phone.more === true, phone);
writeFileSync(join(out, "web-studio-375.png"), await page.screenshot());

await finish();
