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
// - Cloudflare's Analytics Engine SQL API, for the nightly rollup (apps/web/stats/rollup.ts), the
//   stats page (apps/web/stats/read.ts) and /admin's speed for visitors (apps/web/stats/speed.ts): a
//   POST to the account's analytics_engine/sql with its own token as a bearer token and the query as
//   the body, answered from `points` (the data points a check gives it, as the local Worker logged
//   them, each with when it was written and how many beacons it stands for), or from `speed` (a load's
//   times, in their own dataset), in the API's JSON format: `meta`, `data` and `rows`, a sum as its
//   digits, as a 64-bit count is written there, a percentile as a number. It reads the query itself,
//   and only as much SQL as those queries are made of (answerQuery): columns by their names,
//   SUM(_sample_interval) and count() with their meanings, a point's day as formatDateTime(timestamp,
//   '%Y-%m-%d', 'Etc/UTC') gives it and its week as toStartOfWeek(timestamp) does, a double's
//   percentile weighted by _sample_interval as quantileExactWeighted gives it, a span of days, a list
//   of indexes, a column equal to a string and a double above a number, GROUP BY, ORDER BY and LIMIT;
//   anything else it refuses, saying what, so that a query built otherwise fails rather than being
//   answered as it was hoped to mean.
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
import { DATASET, SPEED_DATASET } from "../apps/edge/src/contract.ts";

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
export interface Seen { service: "r2" | "kv" | "web-risk" | "email" | "analytics"; method: string; path: string; query: string; headers: Record<string, string>; body: string }
/** An email the Resend stand-in took. */
export interface Mail { from: string; to: string; replyTo: string; subject: string; text: string }
/**
 * A data point as the stand-in for Analytics Engine keeps it: its index and blobs as the Worker wrote
 * them (the line it logs of each), when it was written, and how many beacons it stands for: 1 unless
 * a check says otherwise, as Analytics Engine's sampling keeps one point for many.
 */
export interface Point { at: Date; indexes: string[]; blobs: string[]; sampleInterval?: number }
/** A load's times as the stand-in keeps them, in their own dataset: as a Point, with the doubles the Worker wrote in place of blobs. */
export interface Timing { at: Date; indexes: string[]; doubles: number[]; sampleInterval?: number }
type Stored = Point | Timing;

export interface StandIns {
  origin: string;
  /** The pipeline's configuration, email's and counting's, for these stand-ins (apps/web/publishing/config.ts). */
  env: Record<string, string>;
  /** The addresses Web Risk lists, each with the list it is on (a ThreatType). */
  unsafe: Map<string, string>;
  fail: { r2?: Failing; kv?: Failing; webRisk?: Failing; email?: Failing; analytics?: Failing };
  seen: Seen[];
  /** The emails sent, in order. */
  mail: Mail[];
  /** The data points Analytics Engine has, which its SQL API answers from: the beacons' dataset's (DATASET), and the times' own (SPEED_DATASET). */
  points: Point[];
  speed: Timing[];
  close(): Promise<void>;
}

/**
 * A query of the SQL API, answered from a dataset's points as Analytics Engine's documentation says
 * it would be (its SQL reference's SELECT statement, aggregate and date-time functions, read on 11
 * December 2026), in the JSON format; or, for SQL beyond what the rollup, the stats page and /admin
 * send, what this does not take. One table, one of `datasets` by its name; columns `index1`, `blob1`
 * to `blob20` (a blob a point does not have is ""), compared in WHERE with `timestamp` (as
 * toDateTime('YYYY-MM-DD hh:mm:ss', 'Etc/UTC') gives it), `IN (...)` and `= '...'`, and `double1`
 * to `double20` compared with `> <number>` (a double the point does not have is refused, its value
 * not being said); SUM(_sample_interval) and count(), with their meanings; a point's day in UTC
 * (formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC'), the documented function, in that format alone);
 * its week (toStartOfWeek(timestamp): the Monday it falls in, in UTC, written as the reference's
 * examples write its time, "2025-10-27 00:00:00"); a double's percentile, each point weighted by its
 * sample interval (quantileExactWeighted(q)(doubleN, _sample_interval), as ClickHouse, which the
 * reference names, works it out: the values in order, the first whose weights so far reach q of
 * them all, rounded up), and no other quantile; each column AS one of their names (ALIASES); every
 * other column in GROUP BY; ORDER BY names, DESC or ASC; LIMIT; FORMAT JSON, the default.
 */
/** The names a column of an answer may be given (AS): the rollup's own, the stats page's (apps/web/stats/read.ts), and /admin's speed for visitors' (apps/web/stats/speed.ts). */
const ALIASES = ["page", "kind", "slot", "referrer", "device", "total", "day", "country", "week", "loads", "lcp", "inp"] as const;

/** A day's Monday in UTC, as toStartOfWeek writes it. */
const weekOf = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - ((at.getUTCDay() + 6) % 7))).toISOString().slice(0, 10) + " 00:00:00";

/** quantileExactWeighted(q)(value, weight): the values in order, the first at which the weights so far reach q of their whole, rounded up (ClickHouse's QuantileExactWeighted). */
function quantileWeighted(q: number, values: readonly { value: number; weight: number }[]): number {
  const sorted = [...values].sort((a, b) => a.value - b.value), whole = sorted.reduce((s, v) => s + v.weight, 0), threshold = Math.ceil(whole * q);
  let reached = 0;
  for (const v of sorted) if ((reached += v.weight) >= threshold) return v.value;
  return sorted.at(-1)!.value;
}

function answerQuery(sql: string, datasets: ReadonlyMap<string, readonly Stored[]>): { meta: { name: string; type: string }[]; data: Record<string, string | number>[]; rows: number } | { refused: string } {
  // the words, a character at a time: names, numbers (a fraction too), quoted strings (no quote inside one), and the few signs SQL here uses
  const t: string[] = [];
  for (let i = 0; i < sql.length;) {
    const c = sql[i]!;
    if (c === " " || c === "\n" || c === "\r" || c === "\t") { i++; continue; }
    if (c === "'") {
      const end = sql.indexOf("'", i + 1);
      if (end < 0) return { refused: "a string that does not end" };
      t.push(sql.slice(i, end + 1));
      i = end + 1;
    } else if ((c === ">" || c === "<") && sql[i + 1] === "=") { t.push(`${c}=`); i += 2; }
    else if ("(),=<>*".includes(c)) { t.push(c); i++; }
    else {
      let j = i;
      const number = c >= "0" && c <= "9";
      while (j < sql.length && (/[A-Za-z0-9_]/.test(sql[j]!) || (number && sql[j] === "."))) j++;
      if (j === i) return { refused: "a sign SQL here does not use" };
      t.push(sql.slice(i, j));
      i = j;
    }
  }
  // What it says it does not take is its own words, and the names it answers with are its own
  // (ALIASES), never what the query sent: nothing of a request is written into an answer.
  let at = 0;
  const word = () => t[at]?.toUpperCase();
  const take = (w: string) => { if (word() !== w) throw new Error(`${w} expected`); at++; };
  const name = () => { const n = t[at++]; if (!n || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) throw new Error("a name expected"); return n; };
  const alias = () => { const n = t[at++], own = ALIASES.find((a) => a === n); if (!own) throw new Error(`a name for a column, one of ${ALIASES.join(", ")}`); return own; };
  const text = () => { const s = t[at++]; if (!s?.startsWith("'")) throw new Error("a string expected"); return s.slice(1, -1); };
  const column = (n: string): ((p: Stored) => string) => {
    if (n === "index1") return (p) => p.indexes[0] ?? "";
    const blob = /^blob([1-9][0-9]?)$/.exec(n);
    if (blob && Number(blob[1]) <= 20) return (p) => ("blobs" in p ? p.blobs[Number(blob[1]) - 1] : undefined) ?? "";
    throw new Error("a column that is not index1 or blob1 to blob20");
  };
  /** A double's column: double1 to double20, its value as the point has it, or a refusal where it has none. */
  const double = (n: string): ((p: Stored) => number) => {
    const d = /^double([1-9][0-9]?)$/.exec(n);
    if (!d || Number(d[1]) > 20) throw new Error("a column that is not double1 to double20");
    return (p) => { const v = "doubles" in p ? p.doubles[Number(d[1]) - 1] : undefined; if (v === undefined) throw new Error("a double the point does not have"); return v; };
  };
  const number = () => { const s = t[at++] ?? ""; if (!/^[0-9]+(\.[0-9]+)?$/.test(s)) throw new Error("a number expected"); return Number(s); };
  type Item = { as: string; sum?: true; count?: true; quantile?: { q: number; of: (p: Stored) => number }; of?: (p: Stored) => string; column?: string };
  try {
    take("SELECT");
    const items: Item[] = [];
    do {
      let item: Omit<Item, "as">;
      if (word() === "SUM") { at++; take("("); take("_SAMPLE_INTERVAL"); take(")"); item = { sum: true }; }
      else if (word() === "COUNT") { at++; take("("); take(")"); item = { count: true }; }
      else if (word() === "QUANTILEEXACTWEIGHTED") {
        // a double's percentile, each point weighted by its sample interval: no other weight, and no quantile unweighted
        at++; take("("); const q = number(); take(")");
        if (!(q > 0 && q < 1)) throw new Error("a quantile between 0 and 1");
        take("("); const of = double(name()); take(","); take("_SAMPLE_INTERVAL"); take(")");
        item = { quantile: { q, of } };
      }
      else if (word() === "TOSTARTOFWEEK") {
        // a point's week, its Monday in UTC: toStartOfWeek(timestamp), as the reference writes it
        at++; take("("); take("TIMESTAMP"); take(")");
        item = { of: (p) => weekOf(p.at), column: "toStartOfWeek" };
      }
      else if (word() === "FORMATDATETIME") {
        // a point's day in UTC, as the stats page groups its days: formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC'), that format and that zone alone
        at++; take("("); take("TIMESTAMP"); take(",");
        if (text() !== "%Y-%m-%d") throw new Error("a format but %Y-%m-%d");
        take(","); if (text() !== "Etc/UTC") throw new Error("a time zone but UTC"); take(")");
        item = { of: (p) => p.at.toISOString().slice(0, 10), column: "formatDateTime" };
      }
      else { const n = name(); item = { of: column(n), column: n }; }
      take("AS");
      items.push({ ...item, as: alias() });
    } while (t[at] === "," && ++at);
    take("FROM");
    const points = datasets.get(name());
    if (!points) throw new Error("a table that is not a dataset");
    const where: ((p: Stored) => boolean)[] = [];
    if (word() === "WHERE") {
      at++;
      do {
        const n = name();
        if (n === "timestamp") {
          const op = t[at++];
          take("TODATETIME"); take("(");
          const when = text();
          take(","); if (text() !== "Etc/UTC") throw new Error("a time zone but UTC"); take(")");
          if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(when)) throw new Error("a time written YYYY-MM-DD hh:mm:ss");
          const ms = Date.parse(`${when.replace(" ", "T")}Z`);
          if (op === ">=") where.push((p) => p.at.getTime() >= ms);
          else if (op === "<") where.push((p) => p.at.getTime() < ms);
          else throw new Error("a comparison of a time but >= or <");
        } else if (t[at] === "=") {
          // a column equal to a string (the stats page's kind of point)
          at++;
          const of = column(n), value = text();
          where.push((p) => of(p) === value);
        } else if (t[at] === ">") {
          // a double above a number (/admin's loads that had a tap or a key: an INP above nothing)
          at++;
          const of = double(n), value = number();
          where.push((p) => of(p) > value);
        } else {
          const of = column(n), list: string[] = [];
          take("IN"); take("(");
          do list.push(text()); while (t[at] === "," && ++at);
          take(")");
          where.push((p) => list.includes(of(p)));
        }
      } while (word() === "AND" && ++at);
    }
    take("GROUP"); take("BY");
    const groupBy: string[] = [];
    do groupBy.push(name()); while (t[at] === "," && ++at);
    const itemOf = (n: string) => items.find((i) => i.as === n || i.column === n);
    for (const n of groupBy) if (!itemOf(n)?.of) throw new Error("GROUP BY a name that is no column selected");
    for (const i of items) if (i.of && !groupBy.some((n) => itemOf(n) === i)) throw new Error("a column neither grouped by nor summed");
    const order: { item: Item; down: boolean }[] = [];
    if (word() === "ORDER") {
      at++; take("BY");
      do {
        const item = itemOf(name());
        if (!item) throw new Error("ORDER BY a name not selected");
        const down = word() === "DESC";
        if (down || word() === "ASC") at++;
        order.push({ item, down });
      } while (t[at] === "," && ++at);
    }
    let limit = Infinity;
    if (word() === "LIMIT") { at++; const n = t[at++] ?? ""; if (!/^[0-9]+$/.test(n)) throw new Error("LIMIT and a number"); limit = Number(n); }
    if (word() === "FORMAT") { at++; if (name() !== "JSON") throw new Error("a format but JSON"); }
    if (at !== t.length) throw new Error("more after the query");

    const groups = new Map<string, Stored[]>();
    for (const p of points.filter((p) => where.every((w) => w(p)))) {
      const key = JSON.stringify(groupBy.map((n) => itemOf(n)!.of!(p)));
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const data = [...groups.values()].map((ps) => Object.fromEntries(items.map((i): [string, string | number] => [i.as,
      i.sum ? String(ps.reduce((n, p) => n + (p.sampleInterval ?? 1), 0)) : i.count ? String(ps.length)
        : i.quantile ? quantileWeighted(i.quantile.q, ps.map((p) => ({ value: i.quantile!.of(p), weight: p.sampleInterval ?? 1 }))) : i.of!(ps[0]!)])));
    data.sort((a, b) => {
      for (const { item, down } of order) {
        const [x, y] = [a[item.as]!, b[item.as]!];
        const by = item.of ? (x < y ? -1 : x > y ? 1 : 0) : Number(x) - Number(y);
        if (by) return down ? -by : by;
      }
      return 0;
    });
    const rows = data.slice(0, limit);
    return { meta: items.map((i) => ({ name: i.as, type: i.column === "toStartOfWeek" ? "DateTime" : i.of ? "String" : i.quantile ? "Float64" : "UInt64" })), data: rows, rows: rows.length };
  } catch (e) {
    return { refused: (e as Error).message };
  }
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
  const secrets = { account: made(16), bucket: "scena-files", keyId: made(16), secret: made(32), namespace: made(16), token: made(20), webRiskKey: `AIza${made(16)}`, resendKey: `re_${made(16)}`, analyticsToken: made(20) };
  const unsafe = new Map<string, string>(), seen: Seen[] = [], fail: StandIns["fail"] = {}, mail: Mail[] = [], points: Point[] = [], speed: Timing[] = [];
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
    const service = url.pathname.startsWith("/r2/") ? "r2" : url.pathname.endsWith("/analytics_engine/sql") ? "analytics" : url.pathname.startsWith("/client/v4/") ? "kv"
      : url.pathname === "/v1/uris:search" ? "web-risk" : url.pathname === "/emails" ? "email" : null;
    if (!service) return json(res, 404, { error: "no such service here" });
    seen.push({ service, method: req.method ?? "", path: url.pathname, query: url.search, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: body.toString("utf8") });
    const failing = fail[service === "web-risk" ? "webRisk" : service];
    if (failing === "hang") { hanging.add(res); return; }
    if (typeof failing === "number") {
      return service === "r2" ? xml(res, failing, "InternalError") : service === "kv" || service === "analytics" ? json(res, failing, { success: false, errors: [{ code: 10000 + failing }] })
        : service === "email" ? json(res, failing, { statusCode: failing, name: "application_error", message: "the stand-in was asked to fail" }) : json(res, failing, { error: { code: failing } });
    }

    if (service === "analytics") {
      // the account's own address, a POST, the token as a bearer token, the query as the body
      if (url.pathname !== `/client/v4/accounts/${secrets.account}/analytics_engine/sql`) return json(res, 404, { success: false, errors: [{ code: 7003, message: "Could not route to the path" }] });
      if (req.method !== "POST") return json(res, 405, { success: false, errors: [{ code: 10405, message: "Method not allowed" }] });
      if (req.headers.authorization !== `Bearer ${secrets.analyticsToken}`) return json(res, 403, { success: false, errors: [{ code: 10000, message: "Authentication error" }] });
      const answer = answerQuery(body.toString("utf8"), new Map<string, readonly Stored[]>([[DATASET, points], [SPEED_DATASET, speed]]));
      if ("refused" in answer) { res.writeHead(400, { "Content-Type": "text/plain" }).end(`the stand-in does not take this query: ${answer.refused}`); return; }
      return json(res, 200, answer);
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
      SCENA_ANALYTICS_API_TOKEN: secrets.analyticsToken,
    },
    unsafe, fail, seen, mail, points, speed,
    close: async () => {
      for (const res of hanging) res.destroy();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
