// The Worker run locally in workerd, through Wrangler's Miniflare, with KV and R2 of its own in
// memory, for the checks that drive it (tools/verify-edge.ts). Nothing here reaches Cloudflare:
// the bindings are local, and Wrangler's reports are off. Wrangler's harness hands every request
// a Worker makes of anything but its bindings to Node's fetch; while a Worker runs here, that
// fetch tells `outbound` of each one and refuses it.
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

async function run(worker: Input, outbound: (url: string) => void): Promise<LocalWorker> {
  const own = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    // the harness hands a Worker's request over as (its URL, the request itself)
    if (typeof input === "string" && (init as { url?: unknown } | undefined)?.url === input) {
      outbound(input);
      return Promise.reject(new Error("a Worker run here may ask nothing of the network"));
    }
    return own(input, init);
  }) as typeof fetch;
  const server = createTestHarness({ workers: [worker] });
  const close = async () => { try { await server.close(); } finally { globalThis.fetch = own; } };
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

/** The edge Worker (wrangler.jsonc), with `vars` over its configuration's. */
export const startEdge = (vars: { PUBLIC_HOST: string; APP_ORIGIN: string }, outbound: (url: string) => void) =>
  run({ configPath: join(here, "wrangler.jsonc"), vars }, outbound);

/** The control: a Worker that asks the network for `target` at each request (test/asks-the-network.ts). */
export const startAsker = (target: string, outbound: (url: string) => void) =>
  run({ config: { name: "asks-the-network", main: join(here, "test", "asks-the-network.ts"), compatibility_date: unstable_getDevCompatibilityDate(), send_metrics: false, vars: { TARGET: target } } }, outbound);
