// Local stand-ins for the three services the publish pipeline asks (apps/web/publishing/outside.ts),
// and for the one that sends a taken-down page's owner email, answering as each is documented to,
// on one HTTP server on this machine; nothing here reaches Cloudflare, Google or Resend. The
// pipeline is pointed at them by the addresses its configuration takes (SCENA_R2_URL,
// SCENA_CLOUDFLARE_API_URL, SCENA_WEB_RISK_URL, SCENA_RESEND_URL: `env`), and reaches them by
// the same code that reaches the real ones.
//
// - R2's S3-compatible API, PutObject: the request's AWS Signature Version 4 is worked out again
//   here, from the request as it arrived and the secret, by code of this file's own (not the
//   pipeline's library), and its payload hash from the body; If-None-Match: * is answered 412 when
//   the key has an object, as R2 answers it. The object goes into `store.files` with its custom
//   metadata (x-amz-meta-*) and its Content-Type and Cache-Control. And DeleteObject, signed the
//   same way, which takes the key's object out of `store.files` and answers 204, there or not; and
//   ListObjectsV2 on the bucket (list-type=2), its query signed too, which answers the keys under
//   `prefix` in their order, a thousand at most, and whether there are more (IsTruncated).
// - Cloudflare's REST API, Write key-value pair and Delete key-value pair: the bearer token, the
//   account and the namespace are checked, and the value goes into `store.pointers`, or out of it.
// - Web Risk's Lookup API, uris.search: a GET with no body, the key in its header, one address
//   and the threat types in the query, each checked; an address in `unsafe` is answered with the
//   list it is on, when that list was asked about, and anything else with {}, as the API answers
//   no match.
// - Resend's API, Send email: a POST to /emails with the key as a bearer token and a JSON body of
//   `from`, `to` (one address), `reply_to`, `subject` and `text`, each checked, and no HTML; what it
//   was sent goes into `mail`, and it answers with the email's id.
//
// `store` is the local Worker's own KV and R2 (apps/edge/local.ts), so that a page the pipeline
// publishes is then served by the Worker at its address; or maps of a test's own (memoryStore).
// Each request is kept in `seen`, as the wire carried it, and `fail` makes a service fail as a
// check asks: a status in place of its answer, the answer withheld until `close`, or (for KV)
// the write done and then a 500, as a request whose answer was lost.

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { LocalBindings } from "../apps/edge/local.ts";

export interface Store {
  files: {
    put(key: string, value: Uint8Array, options: { customMetadata: Record<string, string>; httpMetadata: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
    head(key: string): Promise<unknown | null>;
    delete(key: string): Promise<void>;
    /** The first `limit` keys under `prefix`, in their order, and whether there are more. */
    list(prefix: string, limit: number): Promise<{ keys: string[]; truncated: boolean }>;
  };
  pointers: { put(key: string, value: string): Promise<void>; delete(key: string): Promise<void> };
}

/** The local Worker's own KV and R2 (apps/edge/local.ts), as a stand-in writes into them. */
export const workerStore = (b: LocalBindings): Store => ({
  files: {
    put: (key, value, options) => b.FILES.put(key, value, options), head: (key) => b.FILES.head(key), delete: (key) => b.FILES.delete(key),
    list: async (prefix, limit) => { const l = await b.FILES.list({ prefix, limit }); return { keys: l.objects.map((o) => o.key), truncated: l.truncated }; },
  },
  pointers: { put: (key, value) => b.POINTERS.put(key, value), delete: (key) => b.POINTERS.delete(key) },
});

/** A store of a test's own: what was put, by key. */
export function memoryStore() {
  const files = new Map<string, { body: Buffer; customMetadata: Record<string, string>; httpMetadata: { contentType?: string; cacheControl?: string } }>();
  const pointers = new Map<string, string>();
  const store: Store = {
    files: {
      put: async (key, value, options) => { files.set(key, { body: Buffer.from(value), ...options }); }, head: async (key) => files.get(key) ?? null, delete: async (key) => { files.delete(key); },
      list: async (prefix, limit) => { const under = [...files.keys()].filter((k) => k.startsWith(prefix)).sort(); return { keys: under.slice(0, limit), truncated: under.length > limit }; },
    },
    pointers: { put: async (key, value) => { pointers.set(key, value); }, delete: async (key) => { pointers.delete(key); } },
  };
  return { store, files, pointers };
}

/** How a service fails, when a check asks it to: a status in place of its answer, no answer until the server closes, or (KV) the write done and then a 500. */
export type Failing = number | "hang" | "after";
export interface Seen { service: "r2" | "kv" | "web-risk" | "email"; method: string; path: string; query: string; headers: Record<string, string>; body: string }
/** An email the Resend stand-in took. */
export interface Mail { from: string; to: string; replyTo: string; subject: string; text: string }

export interface StandIns {
  origin: string;
  /** The pipeline's configuration, and email's, for these stand-ins (apps/web/publishing/config.ts). */
  env: Record<string, string>;
  /** The addresses Web Risk lists, each with the list it is on (a ThreatType). */
  unsafe: Map<string, string>;
  fail: { r2?: Failing; kv?: Failing; webRisk?: Failing; email?: Failing };
  seen: Seen[];
  /** The emails sent, in order. */
  mail: Mail[];
  close(): Promise<void>;
}

/** Web Risk's ThreatType values a request may name (THREAT_TYPE_UNSPECIFIED matches nothing). */
const THREAT_TYPES = new Set(["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "SOCIAL_ENGINEERING_EXTENDED_COVERAGE"]);

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (key: Buffer | string, text: string) => createHmac("sha256", key).update(text).digest();
// RFC 3986's unreserved characters stay; encodeURIComponent leaves five more, which SigV4 escapes
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Whether an S3 request carries a valid Signature Version 4 for this key, worked out as AWS
 * documents it ("Create a signed AWS API request"): the canonical request from the method, the
 * path, the query (each name and value encoded, in the order of the names), the signed headers and
 * the payload's hash; the string to sign with the date and the scope; and the signature, an HMAC
 * chain from the secret through the date, the region, the service and "aws4_request".
 */
function signedBy(req: IncomingMessage, path: string, query: URLSearchParams, body: Buffer, keyId: string, secret: string): string | null {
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
    [...query].map(([k, v]): [string, string] => [rfc3986(k), rfc3986(v)]).sort(([a, x], [b, y]) => (a !== b ? (a < b ? -1 : 1) : x < y ? -1 : x > y ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&"),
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
  const secrets = { account: made(16), bucket: "scena-files", keyId: made(16), secret: made(32), namespace: made(16), token: made(20), webRiskKey: `AIza${made(16)}`, resendKey: `re_${made(16)}` };
  const unsafe = new Map<string, string>(), seen: Seen[] = [], fail: StandIns["fail"] = {}, mail: Mail[] = [];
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
    const service = url.pathname.startsWith("/r2/") ? "r2" : url.pathname.startsWith("/client/v4/") ? "kv" : url.pathname === "/v1/uris:search" ? "web-risk" : url.pathname === "/emails" ? "email" : null;
    if (!service) return json(res, 404, { error: "no such service here" });
    seen.push({ service, method: req.method ?? "", path: url.pathname, query: url.search, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: body.toString("utf8") });
    const failing = fail[service === "web-risk" ? "webRisk" : service];
    if (failing === "hang") { hanging.add(res); return; }
    if (typeof failing === "number") {
      return service === "r2" ? xml(res, failing, "InternalError") : service === "kv" ? json(res, failing, { success: false, errors: [{ code: 10000 + failing }] })
        : service === "email" ? json(res, failing, { statusCode: failing, name: "application_error", message: "the stand-in was asked to fail" }) : json(res, failing, { error: { code: failing } });
    }

    if (service === "email") {
      // Resend's Send email: its errors are { statusCode, name, message }; a missing key is 401, a wrong one 403
      const refused = (status: number, name: string, message: string) => json(res, status, { statusCode: status, name, message });
      if (req.method !== "POST") return refused(405, "method_not_allowed", "Method not allowed");
      if (!req.headers.authorization) return refused(401, "missing_api_key", "Missing API key in the authorization header");
      if (req.headers.authorization !== `Bearer ${secrets.resendKey}`) return refused(403, "validation_error", "API key is invalid");
      if (!String(req.headers["content-type"]).startsWith("application/json")) return refused(422, "validation_error", "the body must be JSON");
      let sent: Record<string, unknown>;
      try { sent = JSON.parse(body.toString("utf8")) as Record<string, unknown>; } catch { return refused(422, "validation_error", "the body is not JSON"); }
      const text = (k: string) => (typeof sent[k] === "string" ? (sent[k] as string) : null);
      const to = Array.isArray(sent.to) && sent.to.length === 1 && typeof sent.to[0] === "string" ? sent.to[0] : null;
      // what the app must send: one address, a subject on one line, plain text and no HTML, and where replies go
      if (text("from") !== "Scena <scena@stand-in.example>" || !to || !text("reply_to") || !text("subject") || /[\r\n]/.test(text("subject")!) || text("text") === null || "html" in sent) {
        return refused(422, "validation_error", "from, to (one address), reply_to, subject (one line) and text are required, and html is not sent");
      }
      mail.push({ from: text("from")!, to, replyTo: text("reply_to")!, subject: text("subject")!, text: text("text")! });
      return json(res, 200, { id: randomUUID() });
    }

    if (service === "r2") {
      // path-style: /r2/<bucket>/<key>, or /r2/<bucket> for the bucket's listing
      const [, , bucket, ...key] = url.pathname.split("/");
      const listing = req.method === "GET" && key.length === 0;
      if (req.method !== "PUT" && req.method !== "DELETE" && !listing) return xml(res, 405, "MethodNotAllowed");
      const wrong = signedBy(req, url.pathname, url.searchParams, body, secrets.keyId, secrets.secret);
      if (wrong) return xml(res, 403, "SignatureDoesNotMatch");
      if (bucket !== secrets.bucket) return xml(res, 404, "NoSuchBucket");
      if (listing) {
        // ListObjectsV2: version 2 asked for, a thousand keys at most an answer (MaxKeys), as S3's page says
        if (url.searchParams.get("list-type") !== "2") return xml(res, 400, "InvalidArgument");
        const prefix = url.searchParams.get("prefix") ?? "";
        const { keys, truncated } = await store.files.list(prefix, 1000);
        const text = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        res.writeHead(200, { "Content-Type": "application/xml" }).end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${bucket}</Name><Prefix>${text(prefix)}</Prefix><KeyCount>${keys.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>${truncated}</IsTruncated>${keys.map((k) => `<Contents><Key>${text(k)}</Key></Contents>`).join("")}</ListBucketResult>`);
        return;
      }
      const name = key.map(decodeURIComponent).join("/");
      // DeleteObject: 204 No Content, whether or not the key had an object, as S3 answers it
      if (req.method === "DELETE") {
        await store.files.delete(name);
        res.writeHead(204).end();
        return;
      }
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

    // Web Risk, uris.search: a GET whose body is empty, the key in the x-goog-api-key header, one
    // address (`uri`, required) and the lists to search (`threatTypes`, required, repeated), errors
    // in Google's own shape (AIP-193). Google also takes the key as `key=` in the query, which puts
    // it in the address where URL scans take it; the pipeline must never send it so, and a key in
    // the address is refused here, loudly, whatever the header says.
    const invalid = (message: string) => json(res, 400, { error: { code: 400, message, status: "INVALID_ARGUMENT" } });
    if (req.method !== "GET") return json(res, 404, { error: { code: 404, status: "NOT_FOUND" } });
    if (url.searchParams.has("key")) return invalid("the stand-in refuses a key in the address: send it in x-goog-api-key");
    if (req.headers["x-goog-api-key"] !== secrets.webRiskKey) return invalid("API key not valid. Please pass a valid API key.");
    if (body.length > 0) return invalid("The request body must be empty.");
    const uris = url.searchParams.getAll("uri"), types = url.searchParams.getAll("threatTypes");
    if (uris.length !== 1 || !uris[0]) return invalid("uri: exactly one is required");
    if (types.length === 0 || types.some((t) => !THREAT_TYPES.has(t))) return invalid("threatTypes: one or more of the ThreatType values is required");
    const on = unsafe.get(uris[0]);
    return json(res, 200, on && types.includes(on) ? { threat: { threatTypes: [on], expireTime: new Date(Date.now() + 300_000).toISOString() } } : {});
  }

  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    env: {
      SCENA_CLOUDFLARE_ACCOUNT_ID: secrets.account,
      SCENA_R2_BUCKET: secrets.bucket, SCENA_R2_ACCESS_KEY_ID: secrets.keyId, SCENA_R2_SECRET_ACCESS_KEY: secrets.secret,
      SCENA_KV_NAMESPACE_ID: secrets.namespace, SCENA_KV_API_TOKEN: secrets.token,
      SCENA_WEB_RISK_KEY: secrets.webRiskKey,
      SCENA_R2_URL: `${origin}/r2`, SCENA_CLOUDFLARE_API_URL: `${origin}/client/v4`, SCENA_WEB_RISK_URL: origin,
      SCENA_RESEND_API_KEY: secrets.resendKey, SCENA_EMAIL_FROM: "Scena <scena@stand-in.example>", SCENA_EMAIL_REPLY_TO: "replies@stand-in.example", SCENA_RESEND_URL: origin,
    },
    unsafe, fail, seen, mail,
    close: async () => {
      for (const res of hanging) res.destroy();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
