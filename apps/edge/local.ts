// The Worker run locally in workerd, through Wrangler's Miniflare, with KV and R2 of its own in
// memory, and Analytics Engine as Miniflare has it, which takes a data point and keeps none, for
// the checks that drive it (tools/verify-edge.ts). Nothing here reaches Cloudflare: the bindings
// are local, Wrangler's reports are off, and so is Miniflare's fetch of what Cloudflare would put
// in `request.cf` (below). Wrangler's harness hands every request a Worker makes of anything but
// its bindings to Node's fetch; while a Worker runs here, that fetch tells `outbound` of each one
// and refuses it, and a look-up of any name but this machine's in this process (Miniflare's own
// requests, which do not go through that fetch, among them) is told of and refused the same way,
// before anything leaves the machine.
import dns from "node:dns";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestHarness, unstable_getDevCompatibilityDate } from "wrangler";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The bindings, as the checks fill them the way the publish pipeline does, and as the stand-ins
 * for Cloudflare's APIs write into them (tools/outside.ts), which read them back too.
 */
export interface LocalBindings {
  POINTERS: {
    put(key: string, value: string): Promise<void>;
    get(key: string): Promise<string | null>;
    delete(key: string): Promise<void>;
  };
  FILES: {
    put(key: string, value: string | Uint8Array, options?: { customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
    head(key: string): Promise<{ customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string; cacheControl?: string } } | null>;
    get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
    delete(key: string): Promise<void>;
    list(options: { prefix: string; limit: number }): Promise<{ objects: { key: string }[]; truncated: boolean }>;
  };
}

export interface LocalWorker {
  /** Where it listens: http://127.0.0.1:<port> */
  origin: string;
  bindings: LocalBindings;
  /** What the runtime logged: the Worker's console and its uncaught errors. */
  logs: () => { level: string; message: string }[];
  close: () => Promise<void>;
}

type Input = Parameters<typeof createTestHarness>[0] extends infer O ? O extends { workers: (infer W)[] } ? W : never : never;

/** The names of this machine, which the Worker and the checks are reached at. */
const HERE = new Set(["localhost", "127.0.0.1", "::1"]);

/** `outbound` is told of each request a Worker asks of the network, by its URL, and of each name anything here looks up that is not this machine's. */
async function run(worker: Input, outbound: (asked: string) => void): Promise<LocalWorker> {
  // Miniflare fills each request's `cf` from Cloudflare's own description of this machine's
  // connection (workers.cloudflare.com/cf.json: its country, city, postcode, coordinates and
  // network), which it asks for, with its own fetch, whenever its copy under node_modules/.mf is
  // missing or a month old: on a fresh install, as in each run on CI. Switched off, `cf` is
  // Miniflare's fixed stand-in (a country, "US", and a city, a postcode, coordinates and the rest
  // beside it); a request that brings its own in Miniflare's "MF-CF-Blob" header has that instead,
  // as a check gives a request a country. Were it switched on again, the look-up below would refuse
  // the fetch and tell `outbound` of it.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  const own = globalThis.fetch, ownLookup = dns.lookup;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    // the harness hands a Worker's request over as (its URL, the request itself)
    if (typeof input === "string" && (init as { url?: unknown } | undefined)?.url === input) {
      outbound(input);
      return Promise.reject(new Error("a Worker run here may ask nothing of the network"));
    }
    return own(input, init);
  }) as typeof fetch;
  // every connection Node makes by a name looks it up here first, whoever makes it
  dns.lookup = ((host: string, ...rest: unknown[]) => {
    if (HERE.has(host)) return (ownLookup as (...a: unknown[]) => void)(host, ...rest);
    outbound(host);
    const done = rest.at(-1) as (e: Error) => void;
    process.nextTick(() => done(Object.assign(new Error(`while a Worker runs here, nothing but this machine is looked up: ${host}`), { code: "ENOTFOUND" })));
  }) as typeof dns.lookup;
  const server = createTestHarness({ workers: [worker] });
  const close = async () => { try { await server.close(); } finally { globalThis.fetch = own; dns.lookup = ownLookup; } };
  try {
    const { url } = await server.listen();
    return {
      origin: url.origin,
      bindings: await server.getWorker<LocalBindings>().getEnv(),
      logs: () => server.getLogs().map((l) => ({ level: l.level, message: l.message })),
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}

/** The edge Worker (wrangler.jsonc), with `vars` over its configuration's, and the shorter life of a pointer for a check that would wait out the minute. */
export const startEdge = (vars: { PUBLIC_HOST: string; APP_ORIGIN: string; SHORTER_POINTER_MS?: string }, outbound: (asked: string) => void) =>
  run({ configPath: join(here, "wrangler.jsonc"), vars }, outbound);

/**
 * The edge Worker with no bucket, so that every read of R2 fails: Miniflare's own cannot be asked to.
 * (A read of KV fails here, as it stands, on a value that is not JSON.)
 */
export const startEdgeWithoutFiles = (vars: { PUBLIC_HOST: string; APP_ORIGIN: string }, outbound: (asked: string) => void) =>
  run({ config: { name: "edge-without-files", main: join(here, "src", "index.ts"), compatibility_date: unstable_getDevCompatibilityDate(), send_metrics: false, vars, kv_namespaces: [{ binding: "POINTERS" }] } }, outbound);

/** The control: a Worker that asks the network for `target` at each request (test/asks-the-network.ts). */
export const startAsker = (target: string, outbound: (asked: string) => void) =>
  run({ config: { name: "asks-the-network", main: join(here, "test", "asks-the-network.ts"), compatibility_date: unstable_getDevCompatibilityDate(), send_metrics: false, vars: { TARGET: target } } }, outbound);
