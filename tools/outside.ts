// Local stand-ins for the three services the publish pipeline asks (apps/web/publishing/outside.ts),
// answering as each is documented to, on one HTTP server on this machine; nothing here reaches
// Cloudflare or Google. The pipeline is pointed at them by the addresses its configuration takes
// (SCENA_R2_URL, SCENA_CLOUDFLARE_API_URL, SCENA_SAFE_BROWSING_URL: `env`), and reaches them by
// the same code that reaches the real ones.
//
// - R2's S3-compatible API, PutObject: the request's AWS Signature Version 4 is worked out again
//   here, from the request as it arrived and the secret, by code of this file's own (not the
//   pipeline's library), and its payload hash from the body; If-None-Match: * is answered 412 when
//   the key has an object, as R2 answers it. The object goes into `store.files` with its custom
//   metadata (x-amz-meta-*) and its Content-Type and Cache-Control.
// - Cloudflare's REST API, Write key-value pair and Delete key-value pair: the bearer token, the
//   account and the namespace are checked, and the value goes into `store.pointers`, or out of it.
// - Safe Browsing's Lookup API, threatMatches.find: the key and the request's shape are checked,
//   and the addresses in `unsafe` are answered as matches, the rest not at all ({} when none is).
//
// `store` is the local Worker's own KV and R2 (apps/edge/local.ts), so that a page the pipeline
// publishes is then served by the Worker at its address; or maps of a test's own (memoryStore).
// Each request is kept in `seen`, as the wire carried it, and `fail` makes a service fail as a
// check asks: a status in place of its answer, the answer withheld until `close`, or (for KV)
// the write done and then a 500, as a request whose answer was lost.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { LocalBindings } from "../apps/edge/local.ts";

export interface Store {
  files: {
    put(key: string, value: Uint8Array, options: { customMetadata: Record<string, string>; httpMetadata: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
    head(key: string): Promise<unknown | null>;
  };
  pointers: { put(key: string, value: string): Promise<void>; delete(key: string): Promise<void> };
}

/** The local Worker's own KV and R2 (apps/edge/local.ts), as a stand-in writes into them. */
export const workerStore = (b: LocalBindings): Store => ({
  files: { put: (key, value, options) => b.FILES.put(key, value, options), head: (key) => b.FILES.head(key) },
  pointers: { put: (key, value) => b.POINTERS.put(key, value), delete: (key) => b.POINTERS.delete(key) },
});

/** A store of a test's own: what was put, by key. */
export function memoryStore() {
  const files = new Map<string, { body: Buffer; customMetadata: Record<string, string>; httpMetadata: { contentType?: string; cacheControl?: string } }>();
  const pointers = new Map<string, string>();
  const store: Store = {
    files: { put: async (key, value, options) => { files.set(key, { body: Buffer.from(value), ...options }); }, head: async (key) => files.get(key) ?? null },
    pointers: { put: async (key, value) => { pointers.set(key, value); }, delete: async (key) => { pointers.delete(key); } },
  };
  return { store, files, pointers };
}

/** How a service fails, when a check asks it to: a status in place of its answer, no answer until the server closes, or (KV) the write done and then a 500. */
export type Failing = number | "hang" | "after";
export interface Seen { service: "r2" | "kv" | "safe-browsing"; method: string; path: string; query: string; headers: Record<string, string>; body: string }

export interface StandIns {
  origin: string;
  /** The pipeline's configuration for these stand-ins (apps/web/publishing/config.ts). */
  env: Record<string, string>;
  /** The addresses Safe Browsing lists. */
  unsafe: Set<string>;
  fail: { r2?: Failing; kv?: Failing; safeBrowsing?: Failing };
  seen: Seen[];
  close(): Promise<void>;
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (key: Buffer | string, text: string) => createHmac("sha256", key).update(text).digest();
// RFC 3986's unreserved characters stay; encodeURIComponent leaves five more, which SigV4 escapes
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Whether an S3 request carries a valid Signature Version 4 for this key, worked out as AWS
 * documents it ("Create a signed AWS API request"): the canonical request from the method, the
 * path, the query, the signed headers and the payload's hash; the string to sign with the date
 * and the scope; and the signature, an HMAC chain from the secret through the date, the region,
 * the service and "aws4_request".
 */
function signedBy(req: IncomingMessage, path: string, body: Buffer, keyId: string, secret: string): string | null {
  const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/([^/]+)\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
  if (!auth) return "no signature of version 4";
  const [, id, date, region, service, signed, signature] = auth as unknown as string[];
  if (id !== keyId) return "another access key";
  if (region !== "auto" || service !== "s3") return `the scope ${region}/${service}, not auto/s3`;
  const amzDate = String(req.headers["x-amz-date"] ?? "");
  if (!amzDate.startsWith(date!)) return "a date that is not the scope's";
  const payload = String(req.headers["x-amz-content-sha256"] ?? "");
  if (payload !== sha256(body)) return "a payload hash that is not the body's";
  const names = signed!.split(";");
  if (!names.includes("host") || !names.includes("x-amz-date") || !names.includes("x-amz-content-sha256")) return "the host, the date or the payload hash left unsigned";
  const canonical = [
    req.method,
    path.split("/").map((s) => rfc3986(decodeURIComponent(s))).join("/"),
    "",
    ...names.map((n) => `${n}:${String(req.headers[n] ?? "").trim().replace(/\s+/g, " ")}`),
    "",
    signed,
    payload,
  ].join("\n");
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = ["aws4_request"].reduce((k, part) => hmac(k, part), hmac(hmac(hmac(`AWS4${secret}`, date!), region!), service!));
  return createHmac("sha256", key).update(toSign).digest("hex") === signature ? null : "a signature that does not match";
}

const xml = (res: ServerResponse, status: number, code: string) => {
  res.writeHead(status, { "Content-Type": "application/xml" }).end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
};
const json = (res: ServerResponse, status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value)); };

export async function startOutside(store: Store): Promise<StandIns> {
  const made = (bytes: number) => randomBytes(bytes).toString("hex");
  const secrets = { account: made(16), bucket: "scena-files", keyId: made(16), secret: made(32), namespace: made(16), token: made(20), sbKey: `AIza${made(16)}` };
  const unsafe = new Set<string>(), seen: Seen[] = [], fail: StandIns["fail"] = {};
  const hanging = new Set<ServerResponse>();

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void answer(req, res, Buffer.concat(chunks)).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
    });
  });

  async function answer(req: IncomingMessage, res: ServerResponse, body: Buffer) {
    const url = new URL(req.url ?? "/", "http://stand-in");
    const service = url.pathname.startsWith("/r2/") ? "r2" : url.pathname.startsWith("/client/v4/") ? "kv" : url.pathname === "/v4/threatMatches:find" ? "safe-browsing" : null;
    if (!service) return json(res, 404, { error: "no such service here" });
    seen.push({ service, method: req.method ?? "", path: url.pathname, query: url.search, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: body.toString("utf8") });
    const failing = fail[service === "safe-browsing" ? "safeBrowsing" : service];
    if (failing === "hang") { hanging.add(res); return; }
    if (typeof failing === "number") return service === "r2" ? xml(res, failing, "InternalError") : json(res, failing, { success: false, errors: [{ code: 10000 + failing }] });

    if (service === "r2") {
      // path-style: /r2/<bucket>/<key>
      const [, , bucket, ...key] = url.pathname.split("/");
      if (req.method !== "PUT") return xml(res, 405, "MethodNotAllowed");
      const wrong = signedBy(req, url.pathname, body, secrets.keyId, secrets.secret);
      if (wrong) return xml(res, 403, "SignatureDoesNotMatch");
      if (bucket !== secrets.bucket) return xml(res, 404, "NoSuchBucket");
      const name = key.map(decodeURIComponent).join("/");
      if (req.headers["if-none-match"] === "*" && (await store.files.head(name))) return xml(res, 412, "PreconditionFailed");
      const customMetadata = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-amz-meta-")).map(([k, v]) => [k.slice("x-amz-meta-".length), String(v)]));
      await store.files.put(name, new Uint8Array(body), { customMetadata, httpMetadata: { contentType: req.headers["content-type"], cacheControl: req.headers["cache-control"] } });
      res.writeHead(200, { ETag: `"${createHash("md5").update(body).digest("hex")}"` }).end();
      return;
    }

    if (service === "kv") {
      const m = /^\/client\/v4\/accounts\/([^/]+)\/storage\/kv\/namespaces\/([^/]+)\/values\/([^/]+)$/.exec(url.pathname);
      if (!m || (req.method !== "PUT" && req.method !== "DELETE")) return json(res, 404, { success: false, errors: [{ code: 7003, message: "Could not route to the path" }] });
      if (req.headers.authorization !== `Bearer ${secrets.token}`) return json(res, 403, { success: false, errors: [{ code: 10000, message: "Authentication error" }] });
      if (m[1] !== secrets.account || m[2] !== secrets.namespace) return json(res, 404, { success: false, errors: [{ code: 10013, message: "namespace not found" }] });
      const key = decodeURIComponent(m[3]!);
      // a key that is not there is deleted all the same, as the Worker binding's delete does (the API's page does not say)
      await (req.method === "PUT" ? store.pointers.put(key, body.toString("utf8")) : store.pointers.delete(key));
      if (failing === "after") return json(res, 500, { success: false, errors: [{ code: 10001 }] });
      return json(res, 200, { success: true, errors: [], messages: [], result: {} });
    }

    // Safe Browsing: the key in the query, a JSON body of the documented shape
    if (req.method !== "POST") return json(res, 405, { error: { code: 405 } });
    if (url.searchParams.get("key") !== secrets.sbKey) return json(res, 400, { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } });
    let asked: { client?: { clientId?: unknown }; threatInfo?: { threatTypes?: unknown; platformTypes?: unknown; threatEntryTypes?: unknown; threatEntries?: { url?: unknown }[] } };
    try { asked = JSON.parse(body.toString("utf8")); } catch { return json(res, 400, { error: { code: 400, status: "INVALID_ARGUMENT" } }); }
    const info = asked.threatInfo;
    if (typeof asked.client?.clientId !== "string" || !Array.isArray(info?.threatTypes) || !Array.isArray(info?.platformTypes) || JSON.stringify(info?.threatEntryTypes) !== '["URL"]' || !Array.isArray(info?.threatEntries) || info.threatEntries.length > 500) {
      return json(res, 400, { error: { code: 400, status: "INVALID_ARGUMENT" } });
    }
    const matches = info.threatEntries.map((e) => e.url).filter((u): u is string => typeof u === "string" && unsafe.has(u))
      .map((u) => ({ threatType: "SOCIAL_ENGINEERING", platformType: "ANY_PLATFORM", threatEntryType: "URL", threat: { url: u }, cacheDuration: "300s" }));
    return json(res, 200, matches.length ? { matches } : {});
  }

  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    env: {
      SCENA_CLOUDFLARE_ACCOUNT_ID: secrets.account,
      SCENA_R2_BUCKET: secrets.bucket, SCENA_R2_ACCESS_KEY_ID: secrets.keyId, SCENA_R2_SECRET_ACCESS_KEY: secrets.secret,
      SCENA_KV_NAMESPACE_ID: secrets.namespace, SCENA_KV_API_TOKEN: secrets.token,
      SCENA_SAFE_BROWSING_KEY: secrets.sbKey,
      SCENA_R2_URL: `${origin}/r2`, SCENA_CLOUDFLARE_API_URL: `${origin}/client/v4`, SCENA_SAFE_BROWSING_URL: origin,
    },
    unsafe, fail, seen,
    close: async () => {
      for (const res of hanging) res.destroy();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
