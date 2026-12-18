// What the browser gets of the web app. Every client component ("use client"), and everything it
// imports, ends up in the browser's bundle. None of it may reach the database package, a
// Supabase client, Next.js's request-only modules or the environment: the session is kept on
// the server, and a key a client module read would be written into a public file. A server
// action module ("use server") is where the walk stops: a client gets a reference to its
// functions, not their code.
//
// The walk follows the imports as they are written, into the workspace's packages as well, so
// that a package the studio pulls in later is held to the same rule.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const ROOT = resolve(WEB, "..", "..");
const rel = (file: string) => relative(ROOT, file).replace(/\\/g, "/");

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (["node_modules", ".next", "test"].includes(e.name) ? [] : sources(join(dir, e.name)))
      : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : []);

/** The directive a module starts with, after its comments. */
function directive(text: string): "use client" | "use server" | null {
  const code = text.replace(/^(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*/, "");
  const m = /^["'](use client|use server)["']/.exec(code);
  return m ? (m[1] as "use client" | "use server") : null;
}

/** What a module imports, as written: import … from, export … from, import "…", import("…"). */
function importsOf(text: string): { spec: string; typeOnly: boolean }[] {
  const found: { spec: string; typeOnly: boolean }[] = [];
  for (const m of text.matchAll(/^\s*(import|export)\s+(type\s+)?(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)) found.push({ spec: m[3]!, typeOnly: !!m[2] });
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.push({ spec: m[1]!, typeOnly: false });
  return found;
}

/** A workspace package's file for an import such as "@scena/studio/fonts", or null for anything else. */
function workspaceFile(spec: string): string | null {
  const m = /^@scena\/([a-z-]+)(\/.*)?$/.exec(spec);
  if (!m) return null;
  const dir = join(ROOT, "packages", m[1]!);
  if (!existsSync(join(dir, "package.json"))) return null;
  const exports = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).exports as Record<string, string>;
  const target = exports[`.${m[2] ?? ""}`];
  return target && /\.(ts|tsx)$/.test(target) ? join(dir, target) : null;
}

// What no module in the browser may import.
const REFUSED_PACKAGES = [/^@scena\/db$/, /^@supabase\//, /^next\/headers$/, /^server-only$/, /^postgres$/, /^drizzle-orm/, /^aws4fetch$/, /^@resvg\//];
// The server modules of sign-in, of publishing, of the account, of the counts and of billing: they
// hold the keys, the tokens and the session (Stripe's secret key is read by billing/config.ts, from
// billing/queries.ts, and sent by billing/stripe.ts; its endpoint's signing secret, read with it, checks
// a signature in billing/webhook.ts alone); and the plan, which is the server's to say.
const REFUSED_FILES = ["apps/web/auth/env.ts", "apps/web/auth/db.ts", "apps/web/auth/supabase.ts", "apps/web/auth/server.ts", "apps/web/auth/session.ts", "apps/web/auth/config.ts",
  "apps/web/publishing/env.ts", "apps/web/publishing/config.ts", "apps/web/publishing/outside.ts", "apps/web/publishing/job.ts", "apps/web/account/queries.ts", "apps/web/stats/queries.ts",
  "apps/web/account/plan.ts", "apps/web/billing/config.ts", "apps/web/billing/queries.ts", "apps/web/billing/stripe.ts", "apps/web/billing/pro.ts",
  "apps/web/billing/webhook.ts", "apps/web/billing/nightly.ts", "apps/web/domains/queries.ts", "apps/web/domains/cloudflare.ts", "apps/web/domains/domains.ts",
  // item 23b: the list's and the question's queries, and the question's nightly part; item 25: the keys of the links
  // in our emails, and the onboarding emails' queries and sending
  "apps/web/gate/queries.ts", "apps/web/gate/question.ts", "apps/web/link-key.ts", "apps/web/onboard/queries.ts", "apps/web/onboard/emails.ts"];

const onDisk = (file: string) => readFileSync(file, "utf8");

/** What a walk refuses: packages by their import, the app's files by their path, and whether reading the environment is one. */
interface Refused { packages: readonly RegExp[]; files: readonly string[]; env: boolean }
const IN_THE_BROWSER: Refused = { packages: REFUSED_PACKAGES, files: REFUSED_FILES, env: true };

/**
 * Every module a client component brings into the browser, and why each refused one was reached;
 * with `refused` of its own, the modules a page of the server reaches (the landing page's, below).
 */
function browserGraph(entries: string[], read = onDisk, exists: (file: string) => boolean = existsSync, refused = IN_THE_BROWSER) {
  const seen = new Set<string>(), problems: string[] = [];
  const walk = (file: string, via: string[]) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = read(file);
    const here = rel(file);
    // reaching one is the mistake; what it imports in turn says nothing more
    if (refused.files.includes(here)) { problems.push(`${[...via, here].join(" -> ")}`); return; }
    // the environment: NODE_ENV is the one value a bundler writes in, and it is not a secret
    if (refused.env) for (const m of text.matchAll(/process\.env\.?([A-Z_]*)/g)) if (m[1] !== "NODE_ENV") problems.push(`${[...via, here].join(" -> ")} reads process.env${m[1] ? `.${m[1]}` : ""}`);
    if (refused.env && /NEXT_PUBLIC_/.test(text)) problems.push(`${here} names a NEXT_PUBLIC_ variable, which Next.js writes into the browser's files`);
    for (const { spec, typeOnly } of importsOf(text)) {
      if (typeOnly) continue; // erased: nothing of it reaches the bundle
      if (refused.packages.some((r) => r.test(spec))) { problems.push(`${[...via, here].join(" -> ")} imports ${spec}`); continue; }
      const next = spec.startsWith(".") ? resolve(dirname(file), spec) : workspaceFile(spec);
      if (!next || !/\.(ts|tsx)$/.test(next) || !exists(next)) continue;
      // a server action module: the browser gets references to its functions, not its imports
      if (directive(read(next)) === "use server") continue;
      walk(next, [...via, here]);
    }
  };
  for (const entry of entries) walk(entry, []);
  return { modules: [...seen].map(rel), problems };
}

const all = [...sources(join(WEB, "app")), ...sources(join(WEB, "auth")), ...sources(join(WEB, "drafts")), ...sources(join(WEB, "address")), ...sources(join(WEB, "activation")), ...sources(join(WEB, "publishing")), ...sources(join(WEB, "account")), ...sources(join(WEB, "stats")),
  ...sources(join(WEB, "billing")), ...sources(join(WEB, "domains")), ...sources(join(WEB, "onboard")), ...sources(join(WEB, "landing"))];
const clientEntries = all.filter((f) => directive(readFileSync(f, "utf8")) === "use client");

describe("what the browser gets of the web app", () => {
  test("no client component reaches the database, a Supabase client, the session's modules or the environment", () => {
    const { modules, problems } = browserGraph(clientEntries);
    // the walk did see the app's client components and the studio behind them
    expect(clientEntries.map(rel).sort()).toEqual(expect.arrayContaining(["apps/web/app/sign-in/SignInForm.tsx", "apps/web/app/studio/AccountSlot.tsx", "apps/web/app/studio/MountedStudio.tsx", "apps/web/app/studio/AddressDialog.tsx",
      "apps/web/app/studio/KeepDialog.tsx", "apps/web/app/studio/PublishingDialog.tsx", "apps/web/app/report/[handle]/ReportForm.tsx", "apps/web/app/admin/CaseActions.tsx"]));
    expect(modules).toEqual(expect.arrayContaining(["packages/studio/src/index.ts", "packages/studio/src/store.ts", "apps/web/auth/sign-in-state.ts", "apps/web/drafts/autosave.ts", "apps/web/drafts/messages.ts",
      "apps/web/address/picker.ts", "apps/web/address/messages.ts", "apps/web/activation/visitor.ts", "apps/web/publishing/messages.ts"]));
    // the server actions that keep the draft, give the page its address, record the activation
    // steps, publish the page, keep a report and press /admin's buttons are a reference in the
    // browser: the walk stops there
    for (const server of ["apps/web/drafts/save.ts", "apps/web/address/choose.ts", "apps/web/activation/note.ts", "apps/web/publishing/decide.ts", "apps/web/publishing/card.ts", "apps/web/publishing/reports.ts", "apps/web/publishing/takedown.ts"]) expect(modules).not.toContain(server);
    expect(problems).toEqual([]);
  });

  test("the walk finds each kind of mistake, through a module in between and past a type import", () => {
    // client components that are not on disk: the walk reads them from here, and the real files for the rest
    const fake: Record<string, string> = {
      [join(WEB, "app", "probe", "Direct.tsx")]: `"use client";\nimport { currentAccount } from "../../auth/server.ts";\n`,
      [join(WEB, "app", "probe", "Between.tsx")]: `"use client";\nimport { helper } from "./helper.ts";\nimport type { User } from "@scena/db";\n`,
      [join(WEB, "app", "probe", "helper.ts")]: `import "@supabase/ssr";\nexport const key = process.env.SUPABASE_PUBLISHABLE_KEY;\n`,
      [join(WEB, "app", "probe", "Action.tsx")]: `"use client";\nimport { signIn } from "../../auth/actions.ts";\n`,
    };
    const read = (f: string) => fake[f] ?? onDisk(f);
    const exists = (f: string) => f in fake || existsSync(f);
    const entries = Object.keys(fake).filter((f) => directive(read(f)) === "use client");
    expect(entries).toHaveLength(3);
    expect(browserGraph(entries, read, exists).problems.sort()).toEqual([
      "apps/web/app/probe/Between.tsx -> apps/web/app/probe/helper.ts imports @supabase/ssr",
      "apps/web/app/probe/Between.tsx -> apps/web/app/probe/helper.ts reads process.env.SUPABASE_PUBLISHABLE_KEY",
      "apps/web/app/probe/Direct.tsx -> apps/web/auth/server.ts",
    ]);
    // a server action is a reference in the browser: Action.tsx brought nothing of actions.ts's imports
    expect(browserGraph([entries[2]!], read, exists).modules).toEqual(["apps/web/app/probe/Action.tsx"]);
    expect(directive(`// a comment\n/* and another */\n"use server";\nexport async function x() {}`)).toBe("use server");
  });

  test("the server action modules are marked as such, and the session's modules cannot be bundled for a browser", () => {
    expect(directive(readFileSync(join(WEB, "auth", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "drafts", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "address", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "activation", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "publishing", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "account", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "billing", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "domains", "actions.ts"), "utf8"))).toBe("use server");
    expect(directive(readFileSync(join(WEB, "onboard", "actions.ts"), "utf8"))).toBe("use server");
    // Next.js fails a build in which a client module imports one of these
    for (const f of ["auth/server.ts", "auth/db.ts", "publishing/env.ts", "account/queries.ts", "stats/queries.ts", "billing/queries.ts", "domains/queries.ts", "onboard/queries.ts"]) expect(readFileSync(join(WEB, f), "utf8"), f).toMatch(/^import "server-only";$/m);
  });

  test("the publishable key is the Supabase key every request's client is made with; the secret key is read by the configuration alone, only on the server, for removing a deleted account's sign-in", () => {
    const named = all.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => `${rel(f)}: ${m[1]}`));
    expect(named.filter((n) => !/: NODE_ENV$/.test(n))).toEqual(["apps/web/auth/db.ts: DATABASE_URL"]);
    // config.ts is given process.env (env.ts) and reads these names from it
    const config = readFileSync(join(WEB, "auth", "config.ts"), "utf8");
    expect([...config.matchAll(/env\.([A-Z_]+)/g)].map((m) => m[1]).sort()).toEqual(["DATABASE_URL", "SCENA_GOOGLE_SIGN_IN", "SCENA_SITE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_URL"]);
    expect(all.filter((f) => /SERVICE_ROLE|SUPABASE_SECRET|sb_secret_[A-Za-z0-9]/.test(readFileSync(f, "utf8"))).map(rel)).toEqual(["apps/web/auth/config.ts"]);
    // it reaches one call, through the server's own modules: env.ts reads it, account/queries.ts hands it to supabase.ts
    expect(readFileSync(join(WEB, "auth", "env.ts"), "utf8")).toMatch(/readSecretKey\(process\.env\)/);
    expect(all.filter((f) => /\bsecretKey\(\)/.test(readFileSync(f, "utf8"))).map(rel).sort()).toEqual(["apps/web/account/queries.ts", "apps/web/auth/env.ts"]);
  });

  test("publishing's keys and token, email's key, counting's token and the nightly job's secret are read by its configuration alone, from the environment the server gives it (publishing/env.ts)", () => {
    const config = readFileSync(join(WEB, "publishing", "config.ts"), "utf8");
    const named = new Set([...config.matchAll(/"(SCENA_[A-Z0-9_]+)"/g)].map((m) => m[1]));
    expect([...named].sort()).toEqual(["SCENA_ANALYTICS_API_TOKEN", "SCENA_CLOUDFLARE_ACCOUNT_ID", "SCENA_CLOUDFLARE_API_URL", "SCENA_CLOUDFLARE_ZONE_ID", "SCENA_DOMAINS_API_TOKEN", "SCENA_DOMAINS_TARGET", "SCENA_EMAIL_FROM", "SCENA_EMAIL_REPLY_TO", "SCENA_KV_API_TOKEN", "SCENA_KV_NAMESPACE_ID", "SCENA_R2_ACCESS_KEY_ID", "SCENA_R2_BUCKET",
      "SCENA_R2_SECRET_ACCESS_KEY", "SCENA_R2_URL", "SCENA_RESEND_API_KEY", "SCENA_RESEND_URL", "SCENA_WEB_RISK_KEY", "SCENA_WEB_RISK_URL"]);
    expect(config).toMatch(/env\.CRON_SECRET\b/);
    // no other module of the app names one of them
    expect(all.filter((f) => rel(f) !== "apps/web/publishing/config.ts" && /SCENA_(R2|KV|WEB_RISK|CLOUDFLARE|RESEND|EMAIL|ANALYTICS|DOMAINS)_|CRON_SECRET/.test(readFileSync(f, "utf8"))).map(rel)).toEqual([]);
    const env = readFileSync(join(WEB, "publishing", "env.ts"), "utf8");
    for (const read of [/readPublishConfig\(process\.env\)/, /readEmailConfig\(process\.env\)/, /readCountingConfig\(process\.env\)/, /readDomainsConfig\(process\.env\)/]) expect(env).toMatch(read);
    expect(readFileSync(join(WEB, "publishing", "job.ts"), "utf8")).toMatch(/nightlySecret\(process\.env\)/);
  });

  test("Stripe's secret key and its endpoint's signing secret are read by billing's configuration alone, from the environment its server module gives it; the key is sent by its client alone, the signing secret checks a signature in billing/webhook.ts alone; the proxy reads where Stripe's pages are, and nothing a browser loads reaches any of them", () => {
    const config = readFileSync(join(WEB, "billing", "config.ts"), "utf8");
    expect([...new Set([...config.matchAll(/"(SCENA_STRIPE_[A-Z_]+)"/g)].map((m) => m[1]))].sort()).toEqual(["SCENA_STRIPE_PRICE_MONTH", "SCENA_STRIPE_PRICE_YEAR", "SCENA_STRIPE_SECRET_KEY", "SCENA_STRIPE_URL", "SCENA_STRIPE_WEBHOOK_SECRET"]);
    expect(all.filter((f) => rel(f) !== "apps/web/billing/config.ts" && /SCENA_STRIPE_|sk_(?:test|live)_[A-Za-z0-9]|whsec_[A-Za-z0-9]/.test(readFileSync(f, "utf8"))).map(rel)).toEqual([]);
    expect(all.filter((f) => /readBillingConfig\(process\.env\)/.test(readFileSync(f, "utf8"))).map(rel)).toEqual(["apps/web/billing/queries.ts"]);
    expect(readFileSync(join(WEB, "proxy.ts"), "utf8")).toMatch(/paymentPages\(process\.env\)/);
    // the key goes into a request's Authorization header, in the client alone
    expect(all.filter((f) => rel(f).startsWith("apps/web/billing/") && /\.key\b/.test(readFileSync(f, "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""))).map(rel)).toEqual(["apps/web/billing/stripe.ts"]);
    // the signing secret: into the signature's HMAC, in webhook.ts alone, from the configuration billing/queries.ts reads
    const code = (f: string) => readFileSync(f, "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    expect(all.filter((f) => /\.signing\b|\bsigning\.secret\b/.test(code(f))).map(rel).sort()).toEqual(["apps/web/billing/queries.ts", "apps/web/billing/webhook.ts"]);
    expect(all.filter((f) => /createHmac\(/.test(code(f))).map(rel)).toEqual(["apps/web/billing/webhook.ts"]);
    // and the walk refuses each of billing's server modules to a client component
    const { problems } = browserGraph([join(WEB, "app", "probe", "Pay.tsx")], (f) => (f.endsWith("Pay.tsx") ? `"use client";\nimport { billingQueries } from "../../billing/queries.ts";\nimport { stripeOf } from "../../billing/stripe.ts";\nimport { received } from "../../billing/webhook.ts";\n` : onDisk(f)), (f) => f.endsWith("Pay.tsx") || existsSync(f));
    expect(problems.sort()).toEqual(["apps/web/app/probe/Pay.tsx -> apps/web/billing/queries.ts", "apps/web/app/probe/Pay.tsx -> apps/web/billing/stripe.ts", "apps/web/app/probe/Pay.tsx -> apps/web/billing/webhook.ts"]);
  });

  test("the domains' token (item 22) is read by publishing's configuration alone, from the environment its server module gives it, and sent by Cloudflare's client alone, in a request's Authorization header; the account page's parts that run in the browser reach none of the domains' server modules, nor anything that reads it", () => {
    const code = (f: string) => readFileSync(f, "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    expect(all.filter((f) => /readDomainsConfig\(process\.env\)/.test(readFileSync(f, "utf8"))).map(rel)).toEqual(["apps/web/publishing/env.ts"]);
    // the token: out of the configuration into the client, and from there into the header alone
    expect(all.filter((f) => /\.token\b/.test(code(f)) && rel(f).startsWith("apps/web/domains/")).map(rel)).toEqual(["apps/web/domains/cloudflare.ts"]);
    expect(code(join(WEB, "domains", "cloudflare.ts"))).toMatch(/Authorization: `Bearer \$\{config\.token\}`/);
    // the section's parts that run in the browser are walked with the rest; the walk refuses each of the domains' server modules to one
    expect(clientEntries.map(rel)).toEqual(expect.arrayContaining(["apps/web/app/account/DomainParts.tsx", "apps/web/app/_ui/CopyButton.tsx"]));
    const { problems } = browserGraph([join(WEB, "app", "probe", "Own.tsx")], (f) => (f.endsWith("Own.tsx") ? `"use client";\nimport { domainQueries } from "../../domains/queries.ts";\nimport { customHostnamesOf } from "../../domains/cloudflare.ts";\nimport { connectFor } from "../../domains/domains.ts";\n` : onDisk(f)), (f) => f.endsWith("Own.tsx") || existsSync(f));
    expect(problems.sort()).toEqual(["apps/web/app/probe/Own.tsx -> apps/web/domains/cloudflare.ts", "apps/web/app/probe/Own.tsx -> apps/web/domains/domains.ts", "apps/web/app/probe/Own.tsx -> apps/web/domains/queries.ts"]);
  });
});

describe("the landing page (item 26)", () => {
  // The studio's code (its package's index: the editor, whatever of it a bundler keeps), Supabase
  // Auth's client and the session's modules, and the database: none is reached from the landing
  // page's own module, on the server or in the browser. Who is there is the session's cookie alone
  // (landing/landing.ts). The arrival's server action (activation/actions.ts) is a request of its own,
  // which the browser makes after the page has loaded, and the walk stops there as for a browser.
  const LANDING: Refused = {
    packages: [/^@scena\/studio$/, /^@scena\/db$/, /^@supabase\//, /^postgres$/, /^drizzle-orm/],
    files: ["packages/studio/src/index.ts", "apps/web/auth/server.ts", "apps/web/auth/supabase.ts", "apps/web/auth/session.ts", "apps/web/auth/db.ts"],
    env: false,
  };
  const PAGE = join(WEB, "app", "page.tsx");

  test("its modules reach neither the studio's code, nor Supabase Auth or the session's modules, nor the database", () => {
    const { modules, problems } = browserGraph([PAGE], onDisk, existsSync, LANDING);
    // the walk did see the page's own parts: the cookie's rule, the live page's renderer, the arrival
    expect(modules).toEqual(expect.arrayContaining(["apps/web/app/page.tsx", "apps/web/landing/landing.ts", "apps/web/landing/desk.ts", "apps/web/landing/messages.ts", "apps/web/auth/cookie.ts",
      "apps/web/auth/env.ts", "apps/web/app/Arrival.tsx", "apps/web/app/_ui/Shell.tsx", "packages/renderer/src/index.ts", "packages/scenes/src/index.ts"]));
    expect(problems).toEqual([]);
  });

  test("the walk finds the studio's code, and Supabase Auth asked who is there, reached from it", () => {
    const read = (f: string) => (f === PAGE ? `import { Studio } from "@scena/studio";\nimport { currentAccount } from "../auth/server.ts";\nimport { BUILT_IN_SCENES } from "@scena/scenes";\n` : onDisk(f));
    expect(browserGraph([PAGE], read, existsSync, LANDING).problems.sort()).toEqual(["apps/web/app/page.tsx -> apps/web/auth/server.ts", "apps/web/app/page.tsx imports @scena/studio"]);
  });
});
