// What the web app publishes to, emails with and is paid through, on this machine: the edge Worker run
// in workerd (apps/edge/local.ts), and the stand-ins for R2, KV, Web Risk, Resend, Stripe and
// Cloudflare (tools/outside.ts), whose files and pointers go into the Worker's own R2 and KV.
// startPublishing starts them: for each group of the checks (tools/verify-web.ts), and for a person when
// this file is run (docs/adr/0030-stand-ins-by-hand.md):
//
//   pnpm dev:stand-ins   keeps them up until it is stopped (Ctrl+C), and lends `pnpm dev:web` their variables
//     http://127.0.0.1:3101/<address>   a page published from there, as the Worker serves it
//     http://127.0.0.1:3102/mail        the mail the app has sent
//
// The variables are a block of their own at the end of apps/web/.env.local, which Next.js reads again
// whenever that file changes. The rest of the file is never touched, and the block is taken out however
// this process ends, but by kill -9 or a power cut: it then stays, with nothing at its addresses, until
// the next run replaces it, and takes it out as it stops. The values are made at each start, are no
// service's, and are never printed. What the stand-ins hold is in memory and goes with them.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { ADDRESS_PREFIX, publicUrl } from "@scena/scene";
import { startEdge, type LocalWorker } from "../apps/edge/local.ts";
import { readPublishConfig } from "../apps/web/publishing/config.ts";
import { outsideOf, type Outside } from "../apps/web/publishing/outside.ts";
import { MAIL_PATH, startOutside, workerStore, type StandIns } from "./outside.ts";
import { DEV_WEB, ENV_FILE } from "./stack.ts";
import { uploadFonts } from "./upload-fonts.ts";

/** The public host, as the studio writes its addresses (ADDRESS_PREFIX): the checks' Worker is given it, and Chrome is answered there. */
export const PUBLIC_HOST = new URL(publicUrl("x")).host;
/**
 * How long the local Worker keeps a pointer here, in milliseconds: the minute it ships with made short,
 * by the one setting that can (SHORTER_POINTER_MS, apps/edge/src/worker.ts), so that the checks that
 * wait for a new answer at an address wait seconds, and a person does too. That it is a minute as shipped,
 * not a moment less, is pnpm verify:edge's to see, and apps/edge/test/worker.test.ts's.
 */
export const POINTER_KEPT = 2000;

export interface Answer { status: number; headers: Record<string, string>; body: Buffer }

/** The edge as the checks have it: the Worker in workerd, the stand-ins writing into its KV and R2, and the pipeline's configuration for them. */
export interface PublishingHere {
  env: Record<string, string>;
  stand: StandIns;
  edge: LocalWorker;
  outside: Outside;
  /** The production tool's two runs, the second over what the first put. */
  fonts: { written: string[]; there: string[] }[];
  /** What the Worker asked of anything but its bindings. */
  outbound: string[];
  /** A request of the Worker, as curl sends one, to the public host by default, with the headers and the body given and nothing else. */
  ask(path: string, options?: { method?: string; host?: string; headers?: Record<string, string>; body?: string }): Promise<Answer>;
  close(): Promise<void>;
}

/**
 * Starts the Worker (its landing page at `app`), the stand-ins, and puts the typefaces' files into its
 * R2 by the production tool, twice. A page is at its handle on `host`; the stand-ins are on `port`, or on
 * one the system chooses.
 */
export async function startPublishing(app: string, { host: publicHost = PUBLIC_HOST, port: standIns = 0 } = {}): Promise<PublishingHere> {
  const outbound: string[] = [];
  const edge = await startEdge({ PUBLIC_HOST: publicHost, APP_ORIGIN: app, SHORTER_POINTER_MS: String(POINTER_KEPT) }, (u) => outbound.push(u));
  // the app's origin too: where the stand-in for Stripe sends a browser back to
  const stand = await startOutside(workerStore(edge.bindings), app, standIns).catch(async (e) => { await edge.close(); throw e; });
  const setup = readPublishConfig(stand.env);
  if (!setup?.ok) throw new Error("the stand-ins' configuration is not one");
  const outside = outsideOf(setup.config);
  const fonts = [await uploadFonts(outside), await uploadFonts(outside)];
  const port = Number(new URL(edge.origin).port);
  const ask: PublishingHere["ask"] = (path, { method = "GET", host = publicHost, headers = {}, body } = {}) => new Promise<Answer>((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { ...headers, host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode!, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])), body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end(body);
  });
  return { env: stand.env, stand, edge, outside, fonts, outbound, ask, close: async () => { await stand.close(); await edge.close(); } };
}

// ── kept up for pnpm dev:web ──────────────────────────────────────────────────────────────

/** Beside dev:web's 3100, below the ports the tools take (3193, 3194, and 3200 on). */
const PAGES_PORT = 3101, STAND_INS_PORT = 3102;
/**
 * The host a published page is opened at: this machine by its number, where the app is at
 * "localhost". A cookie is a host's, whatever the port, so a page here is never sent the app's.
 */
const PAGES_HOST = "127.0.0.1";

/** What the web app is given: the stand-ins' variables, and a secret for the nightly job, which the checks give their own. */
export const devEnv = (stand: Pick<StandIns, "env">): Record<string, string> => ({ ...stand.env, CRON_SECRET: randomBytes(24).toString("hex") });

const OPENS = "# >>> pnpm dev:stand-ins", CLOSES = "# <<< pnpm dev:stand-ins";
const BLOCK = new RegExp(`\\r?\\n?${OPENS}[^]*?${CLOSES}(?:\\r?\\n)?`);
/** The env file without this script's block: to the byte what it was before withBlock, whatever it ended with. */
export const withoutBlock = (file: string): string => file.replace(BLOCK, "");
/** The env file with the block at its end, in place of any that an earlier run left. */
export const withBlock = (file: string, vars: Record<string, string>): string => [
  withoutBlock(file),
  `${OPENS}: made-up values of no real service, here only while it runs.`,
  "# It takes these lines out as it stops. If it was killed, start it again and stop it, or delete them.",
  ...Object.entries(vars).map(([name, value]) => `${name}=${value}`),
  CLOSES,
  "",
].join("\n");

/** Which of `names` each place already gives a value: a person's own, which the stand-ins never stand over. By name, never by value. */
export const inTheWay = (names: readonly string[], places: Record<string, Record<string, string | undefined>>): string[] =>
  Object.entries(places).flatMap(([place, env]) => {
    const set = names.filter((name) => env[name]?.trim());
    return set.length ? [`${place} sets ${set.join(", ")}`] : [];
  });

// Read and written as latin1, a character for each byte, so that whatever a person's lines hold comes back as it was.
const readEnvFile = (path: string): string => existsSync(path) ? readFileSync(path, "latin1") : "";

/** Answers on `port` as the Worker does at `to`: Wrangler's harness, which runs it, takes no port of one's choosing. */
const passOn = (port: number, to: string) => new Promise<void>((done, refused) => {
  createServer((visitor) => {
    const worker = connect(Number(new URL(to).port), "127.0.0.1");
    for (const [one, other] of [[visitor, worker], [worker, visitor]] as const) one.on("error", () => other.destroy()).pipe(other);
  }).once("error", refused).listen(port, "127.0.0.1", done);
});

async function main(): Promise<void> {
  let here: PublishingHere | undefined, vars: Record<string, string>;
  try {
    if (process.env.NODE_ENV === "production") throw new Error("NODE_ENV is production, and these are for a developer's machine alone. Nothing was started.");
    here = await startPublishing(DEV_WEB, { host: PAGES_HOST, port: STAND_INS_PORT });
    vars = devEnv(here.stand);
    // Everywhere `pnpm dev:web` takes a variable from, the shell first (Next.js's order): a value there would
    // win over the stand-ins', or lose to them, and half a real configuration is worse than none.
    const web = join(ENV_FILE, "..");
    const found = inTheWay(Object.keys(vars), {
      "this shell": process.env,
      ...Object.fromEntries([".env.development.local", ".env.local", ".env.development", ".env"].map((name) => [`apps/web/${name}`, parseEnv(withoutBlock(readEnvFile(join(web, name))))])),
    });
    if (found.length) throw new Error(`${found.join("; and ")}. The stand-ins stand over no value of yours: take those out, then start this again. No file was changed.`);
    await passOn(PAGES_PORT, here.edge.origin);
  } catch (e) {
    // refused: said, and what was started by then closed, the Worker's processes among it (3101 comes last, so it never is)
    const { code, port, message } = e as NodeJS.ErrnoException & { port?: number };
    console.error(`stand-ins: ${code === "EADDRINUSE" ? `port ${port} is taken on this machine, by another pnpm dev:stand-ins or by something else. Stop that, then start this again.` : message}`);
    await here?.close();
    process.exit(1);
  }

  // an env file that then holds nothing was made here, and goes
  process.on("exit", () => {
    const rest = withoutBlock(readEnvFile(ENV_FILE));
    if (rest) writeFileSync(ENV_FILE, rest, "latin1"); else rmSync(ENV_FILE, { force: true });
    console.log("\nstand-ins: stopped, and their variables are out of apps/web/.env.local");
  });
  // before Miniflare's own handlers, which would call being stopped a failure
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.prependListener(signal, () => process.exit(0));
  writeFileSync(ENV_FILE, withBlock(readEnvFile(ENV_FILE), vars), "latin1");

  console.log([
    "The stand-ins are up, on this machine alone, until you stop this (Ctrl+C):",
    `  a published page  http://${PAGES_HOST}:${PAGES_PORT}/<address>, where the app says ${ADDRESS_PREFIX}<address>`,
    `  the app's mail    ${here.stand.origin}${MAIL_PATH}`,
    `pnpm dev:web (${DEV_WEB}) has their addresses from apps/web/.env.local while this runs.`,
  ].join("\n"));
}

// run as a script; tools/verify-web.ts imports startPublishing from here
if (import.meta.main) await main();
