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
//   same way, which takes the key's object out of `store.files` and answers 204, there or not;
//   ListObjectsV2 on the bucket (list-type=2), its query signed too, which answers the keys under
//   `prefix` in their order, a thousand at most, and whether there are more (IsTruncated); and
//   GetObject, signed the same way, which answers the object's bytes (as octet-stream, never
//   sniffed), or 404 with NoSuchKey.
// - Cloudflare's REST API, Write key-value pair and Delete key-value pair: the bearer token, the
//   account and the namespace are checked, and the value goes into `store.pointers`, or out of it.
//   Asked to (`fail`), it holds to KV's one write a second for a key, or is held back whole as the
//   API is past its limit for an account, each a 429 (Cloudflare's pages, read on 27 December 2026).
// - Web Risk's Lookup API, uris.search: a GET with no body, the key in its header, one address
//   and the threat types in the query, each checked; an address in `unsafe` is answered with the
//   list it is on, when that list was asked about, and anything else with {}, as the API answers
//   no match.
// - Resend's API, Send email: a POST to /emails with the key as a bearer token and a JSON body of
//   `from`, `to` (one address), `reply_to`, `subject` and `text`, each checked, and no HTML; and,
//   when an email has any, `headers`, an object of names and values (item 25's reminders, read on 17
//   December 2026); what it was sent goes into `mail`, and it answers with the email's id.
//   GET /mail, no service's, shows a person that mail as plain text.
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
// - Stripe's API (apps/web/billing/stripe.ts), under /stripe, as its reference says it (read on 12
//   December 2026), with what the app sends and nothing more: the secret key as a bearer token, the
//   pinned Stripe-Version, a POST's body form-encoded with an Idempotency-Key (the same key and body:
//   the first answer again; the same key and another body: an idempotency_error), each parameter
//   checked and any other refused, errors in Stripe's shape ({ error: { type, code, message, param } }).
//   POST /v1/checkout/sessions (a subscription, one of its two prices once, the app's ways back, the
//   account's id as the reference, a customer or an address and not both, automatic_tax[enabled]=true),
//   whose `url` is its own payment page; GET /v1/checkout/sessions/{id} (expand[]=subscription),
//   /v1/subscriptions/{id} and /v1/prices/{id}; POST /v1/billing_portal/sessions, whose `url` is its own
//   billing page; DELETE /v1/customers/{id}, which cancels the customer's subscriptions at once.
//   Its two pages are plain HTML that say what they are, with buttons and no field to type into: the
//   payment page's pay (a customer and an active subscription whose first item ends a month or a year
//   on), pay with the payment not yet confirmed, and leave; the billing page's cancel at the period's
//   end, take that back, pay what is open (for a subscription whose payment failed), and go back. A
//   browser is sent back only to the app's own ways back, made from `app` (the app's origin, given at
//   the start) and never from what a request carried. What it was sent is kept in `seen` without the
//   key; the key is made up at each start, as the others are.
//   And its events (item 21, docs/adr/0022-webhooks.md), as Stripe's pages on webhooks say them: a
//   POST of the event as JSON, written as Stripe writes it (two spaces, its own order of keys, not
//   what JSON.stringify gives a parsed copy), to the app's route (WEBHOOK_PATH on `app`), signed with
//   a signing secret of its own made up at each start (whsec_…): Stripe-Signature's t, the Unix
//   seconds, and v1, the HMAC-SHA256 in hex of t, "." and the body, with a v0 beside it that the app
//   must leave alone. Sent for what happens on its pages (paid: checkout.session.completed and
//   invoice.paid; cancelled, or taken back: customer.subscription.updated; what was open paid:
//   invoice.paid and customer.subscription.updated) and on a customer's deletion
//   (customer.subscription.deleted), and on a check's say-so (StripeHere: a renewal that goes through
//   or fails, a failed payment tried again, the open invoice paid, the tries run out, an end, a first
//   payment confirmed; an event sent again, held and let go in another order, or sent with a wrong
//   signature, an old timestamp or as of the other mode). GET /v1/invoices/{id} reads an invoice back,
//   its subscription at parent.subscription_details.subscription as version 2025-03-31 on has it.
//   Each event and the app's answer to it is kept in `events`. With no app given, an event is kept and
//   sent nowhere.
//
// - Cloudflare for SaaS's custom hostnames (item 22, apps/web/domains/cloudflare.ts), as its public
//   pages say them (read on 15 December 2026; tools/out/handouts/item-22-cloudflare-notes.md): under
//   /client/v4/zones/<zone>/custom_hostnames, a zone id and a token of their own made up at each start,
//   the token as a bearer token, answers in Cloudflare's envelope (`success`, `errors`, `result`).
//   POST makes one of a `hostname` with `ssl` { method: "http", type: "dv" } and nothing else, `pending`
//   with its certificate `pending_validation`; one of that name already is 409 with 1406, past the
//   zone's quota (`quota`, 100 as the plans include) 403 with 1404, a name with a letter that is not
//   ASCII 400 with 1408, and a name the pages say Cloudflare refuses (an IP address, a reserved ending,
//   example.com and its kind, the zone's own) 400. GET by `hostname` lists it, GET by id reads it,
//   PATCH by id with the same `ssl` asks again (`again` counts it), DELETE by id removes it; an id it
//   has not, 404. What happens to a hostname is the checks' to say (DomainsHere.say): its record found
//   (`active`), its certificate issued (`ssl` `active`), its record gone (`moved`), blocked. What it was
//   sent is kept in `seen` without the token.
//
// `store` is the local Worker's own KV and R2 (apps/edge/local.ts), so that a page the pipeline
// publishes is then served by the Worker at its address; or maps of a test's own (memoryStore).
// Each request is kept in `seen`, as the wire carried it, and `fail` makes a service fail as a
// check asks: a status in place of its answer, the answer withheld until `close`, or (for KV)
// the write done and then a 500, as a request whose answer was lost, and its two limits.

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { LocalBindings } from "../apps/edge/local.ts";
import { DATASET, SPEED_DATASET } from "../apps/edge/src/contract.ts";
import { BACK, PRICES, proPath, WEBHOOK_PATH, type Every } from "../apps/web/billing/messages.ts";
import { publicUrl } from "@scena/scene";

/** The version of Stripe's API the stand-in answers as (its reference's current one on 12 December 2026): a request that pins another is refused, and the stand-in taught the new one's shapes first. */
const STRIPE_VERSION = "2026-11-18.endive";

export interface Store {
  files: {
    put(key: string, value: Uint8Array, options: { customMetadata: Record<string, string>; httpMetadata: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
    head(key: string): Promise<unknown | null>;
    /** The object's bytes, or null when the key has none. */
    get(key: string): Promise<Uint8Array | null>;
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
    get: async (key) => { const o = await b.FILES.get(key); return o ? new Uint8Array(await o.arrayBuffer()) : null; },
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
      get: async (key) => { const f = files.get(key); return f ? new Uint8Array(f.body) : null; },
      list: async (prefix, limit) => { const under = [...files.keys()].filter((k) => k.startsWith(prefix)).sort(); return { keys: under.slice(0, limit), truncated: under.length > limit }; },
    },
    pointers: { put: async (key, value) => { pointers.set(key, value); }, delete: async (key) => { pointers.delete(key); } },
  };
  return { store, files, pointers };
}

/** How a service fails, when a check asks it to: a status in place of its answer, no answer until the server closes, or (KV, KvFailing) the write done and then a 500. */
export type Failing = number | "hang" | "after";
/** KV's two limits besides: a key written, or deleted, within the last second refused, as KV refuses a second write; or every request refused with the seconds that are left, as the API holds back an account past 1,200 in five minutes. */
export type KvFailing = Failing | "a-second" | "held-back";
/** A request as it came (Stripe's and the domains' without their Authorization header: the key and the token are kept nowhere here). */
export interface Seen { service: "r2" | "kv" | "web-risk" | "email" | "analytics" | "stripe" | "domains"; method: string; path: string; query: string; headers: Record<string, string>; body: string }

/** A custom hostname as the stand-in keeps it and answers it: its id, its name, its two words, and when it was made. */
export interface CustomHostnameHere { id: string; hostname: string; status: string; ssl: string; created: string }

/** What the stand-in for Cloudflare's custom hostnames holds, for the checks to read and to change. */
export interface DomainsHere {
  /** The hostnames, by id. */
  hostnames: Map<string, CustomHostnameHere>;
  /** The hostname of a name, or undefined. */
  named(hostname: string): CustomHostnameHere | undefined;
  /** What happens to the hostname of a name, as Cloudflare would see it: its status (`active`, the record found; `moved`, gone; `blocked`), its certificate's. */
  say(hostname: string, change: { status?: string; ssl?: string }): void;
  /** How many hostnames the zone may have: 100, as Cloudflare's plans include. */
  quota: number;
  /** How many times a hostname was asked again (PATCH). */
  again: number;
}
/** An email the Resend stand-in took; with its own headers, as it was sent them, when it had any (item 25's reminders). */
export interface Mail { from: string; to: string; replyTo: string; subject: string; text: string; headers?: Record<string, string> }
/**
 * A data point as the stand-in for Analytics Engine keeps it: its index and blobs as the Worker wrote
 * them (the line it logs of each), when it was written, and how many beacons it stands for: 1 unless
 * a check says otherwise, as Analytics Engine's sampling keeps one point for many.
 */
export interface Point { at: Date; indexes: string[]; blobs: string[]; sampleInterval?: number }
/** A load's times as the stand-in keeps them, in their own dataset: as a Point, with the doubles the Worker wrote in place of blobs. */
export interface Timing { at: Date; indexes: string[]; doubles: number[]; sampleInterval?: number }
type Stored = Point | Timing;

/** A Stripe object as the stand-in keeps it and answers it: the reference's fields, as JSON. */
type StripeObject = Record<string, unknown> & { id: string };

/** An event as the stand-in sent it, and what the app answered: its status, or "sending", "held" (until `release`), "nowhere" (no app given) or "failed" (no answer). */
export interface Sent { id: string; type: string; object: string; answer: number | "sending" | "held" | "nowhere" | "failed" }
/** How an event is sent, on a check's say-so: with a wrong signature, a timestamp this many seconds old (or ahead, below 0), as of live mode. */
export interface Forged { wrongSignature?: boolean; age?: number; live?: boolean }

/** What the stand-in for Stripe holds, by id, for the checks to read and (a price, to try the price's rule) to change. */
export interface StripeHere {
  prices: Map<string, StripeObject>;
  customers: Map<string, StripeObject>;
  subscriptions: Map<string, StripeObject>;
  sessions: Map<string, StripeObject>;
  invoices: Map<string, StripeObject>;
  /** The events, in the order they were made, each with the app's answer. */
  events: Sent[];
  /** What the payment page's buttons do: paid (`pay`), paid with the payment not yet confirmed (`later`), or left (`leave`); and the events, sent. */
  settle(session: string, how: "pay" | "later" | "leave"): Promise<void>;
  /** What the billing page's buttons do to the customer's subscription: cancelled at its period's end, that taken back, or what is open paid; and the events, sent. */
  bill(portal: string, how: "cancel" | "resume" | "pay"): Promise<void>;
  /** A renewal: the period moved on, its invoice paid (`ok`) or its payment failed, the subscription `past_due`. */
  renew(subscription: string, ok: boolean): Promise<void>;
  /** The open invoice's payment tried again, and failed again. */
  retry(subscription: string): Promise<void>;
  /** The tries run out: the subscription cancelled, or left `unpaid`, as the account's setting says. */
  giveUp(subscription: string, to: "canceled" | "unpaid"): Promise<void>;
  /** The subscription ended now (a cancellation's period over, or ended by hand at Stripe). */
  end(subscription: string): Promise<void>;
  /** A first payment that was not yet confirmed (`later`), confirmed: the subscription active, its invoice paid. */
  confirm(session: string): Promise<void>;
  /** An event made again of `type` about `object`, as it is now, and sent, as a check says (forged, or not). */
  send(type: string, object: string, forged?: Forged): Promise<Sent>;
  /** An event sent again, the same id and body, signed anew, as Stripe sends a retry. */
  resend(event: string): Promise<Sent>;
  /** While true, events are made and held, not sent; `release` sends the held ones, in the order given ("made" or "reversed"), each after the one before it was answered: all of them, or the first `count` in that order, the rest held. */
  hold: boolean;
  release(order: "made" | "reversed", count?: number): Promise<void>;
}

export interface StandIns {
  origin: string;
  /** The pipeline's configuration, email's, counting's and billing's, for these stand-ins (apps/web/publishing/config.ts, apps/web/billing/config.ts). */
  env: Record<string, string>;
  /** The addresses Web Risk lists, each with the list it is on (a ThreatType). */
  unsafe: Map<string, string>;
  fail: { r2?: Failing; kv?: KvFailing; webRisk?: Failing; email?: Failing; analytics?: Failing; stripe?: Failing; domains?: Failing };
  stripe: StripeHere;
  domains: DomainsHere;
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

/** An answer of Stripe's: a status, and its object or its error, as the reference shapes one. Its words are the stand-in's own; nothing a request carried is written into one. */
type StripeAnswer = { status: number; value: unknown };
const stripeError = (status: number, type: string, message: string, more: { code?: string; param?: string } = {}): StripeAnswer => ({ status, value: { error: { type, message, ...more } } });
const refusedParam = (param: string, message: string, code?: string) => stripeError(400, "invalid_request_error", message, { param, ...(code ? { code } : {}) });
const missing = (param?: string) => stripeError(404, "invalid_request_error", "No such object.", { code: "resource_missing", ...(param ? { param } : {}) });

/** A page of the stand-in's own, for a browser: what it is, a line or two, and buttons that post `do` back to it. Every word and id in it is the stand-in's. */
const standInPage = (title: string, lines: readonly string[], action: string, buttons: readonly [string, string][]) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>${title}</title></head><body><main><h1>${title}</h1>`
  + `${lines.map((l) => `<p>${l}</p>`).join("")}<form method="post" action="${action}">${buttons.map(([value, words]) => `<button type="submit" name="do" value="${value}">${words}</button>`).join(" ")}</form></main></body></html>`;

/**
 * The stand-in for Stripe (the header has what it answers): its objects, the API's answers and its
 * two pages. `app`, the app's origin, is where a browser is sent back to, by the app's own ways back
 * (BACK, proPath) made from it; without one, the ways back are still held to those paths, and its
 * pages send nobody anywhere.
 */
function stripeStandIn(made: (bytes: number) => string, origin: () => string, app: string | undefined, signing: string) {
  const id = (prefix: string) => `${prefix}${made(12)}`;
  const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
  const price = (every: Every): StripeObject => ({ id: id("price_"), object: "price", active: true, currency: "eur", unit_amount: PRICES[every], tax_behavior: "inclusive", type: "recurring", recurring: { interval: every, interval_count: 1 } });
  const byEvery: Record<Every, StripeObject> = { year: price("year"), month: price("month") };
  const prices = new Map(Object.values(byEvery).map((p) => [p.id, p]));
  const customers = new Map<string, StripeObject>(), subscriptions = new Map<string, StripeObject>(), sessions = new Map<string, StripeObject>(), portals = new Map<string, StripeObject>();
  const invoices = new Map<string, StripeObject>();
  /** Idempotency-Key: the request it came with and the answer it was given. */
  const kept = new Map<string, { request: string; answer: StripeAnswer }>();

  // ── its events ──
  const events: Sent[] = [];
  /** Each event's body as it was first sent, by its id, for a retry of it. */
  const bodies = new Map<string, { body: string; type: string; object: string }>();
  const held: string[] = [];
  /** An event as Stripe writes one: its keys in Stripe's order, two spaces, the object as it is now. */
  const eventOf = (type: string, object: StripeObject, live: boolean) => {
    const e = { id: id("evt_"), object: "event", api_version: STRIPE_VERSION, created: seconds(new Date()), data: { object }, livemode: live, pending_webhooks: 1, request: { id: null, idempotency_key: null }, type };
    return { id: e.id, body: JSON.stringify(e, null, 2) };
  };
  /** Stripe-Signature for `body` at `t`: v1, the HMAC-SHA256 of "t.body" under the signing secret, and a v0 the app must leave alone. */
  const signature = (body: string, t: number, wrong = false) => `t=${t},v1=${createHmac("sha256", wrong ? `${signing}x` : signing).update(`${t}.${body}`).digest("hex")},v0=${made(32)}`;
  async function deliver(sent: Sent, body: string, forged: Forged = {}): Promise<Sent> {
    if (!app) { sent.answer = "nowhere"; return sent; }
    sent.answer = "sending";
    try {
      const res = await fetch(`${app}${WEBHOOK_PATH}`, {
        method: "POST", body, signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json; charset=utf-8", "Stripe-Signature": signature(body, seconds(new Date()) - (forged.age ?? 0), forged.wrongSignature), "User-Agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)" },
      });
      await res.body?.cancel();
      sent.answer = res.status;
    } catch {
      sent.answer = "failed";
    }
    return sent;
  }
  /** An event of `type` about `object` as it is now, made, kept and sent (or held). */
  function emit(type: string, object: StripeObject, forged: Forged = {}): Promise<Sent> {
    const e = eventOf(type, structuredClone(object), forged.live === true);
    const sent: Sent = { id: e.id, type, object: object.id, answer: "held" };
    events.push(sent);
    bodies.set(e.id, { body: e.body, type, object: object.id });
    if (here.hold) { held.push(e.id); return Promise.resolve(sent); }
    return deliver(sent, e.body, forged);
  }
  /** A subscription's invoice, as the reference shapes one (version 2025-03-31 on): why it was made, whether it is paid, how often it was tried. */
  function invoiceFor(sub: StripeObject, reason: "subscription_create" | "subscription_cycle", paid: boolean): StripeObject {
    const i: StripeObject = {
      id: id("in_"), object: "invoice", customer: sub.customer, status: paid ? "paid" : "open", billing_reason: reason, attempt_count: paid ? 1 : 0, attempted: paid,
      next_payment_attempt: null, created: seconds(new Date()), parent: { type: "subscription_details", subscription_details: { subscription: sub.id } },
    };
    invoices.set(i.id, i);
    sub.latest_invoice = i.id;
    return i;
  }
  const openInvoice = (sub: StripeObject) => invoices.get(String(sub.latest_invoice)) ?? null;
  /** Not ended: an ended subscription (canceled, or incomplete_expired, whose open invoice Stripe voids) is past paying, cancelling or deleting, and its billing page shows nothing of it. */
  const alive = (sub: StripeObject) => sub.status !== "canceled" && sub.status !== "incomplete_expired";
  const subscriptionNamed = (subId: string) => { const s = subscriptions.get(subId); if (!s) throw new Error("the stand-in has no subscription by that id"); return s; };

  /** The app's ways back on `base`, by equality: the account page with the placeholder, /pro as it was, the account page from the billing page. */
  const ways = (base: string) => ({ paid: [`${base}${BACK.paid}`], cancel: [proPath("year"), proPath("month")].map((p) => `${base}${p}`), billing: [`${base}${BACK.billing}`] });
  /** Which of the app's ways back was sent (on `app`, or on its own origin without one), or -1 for none: kept by its place, never as it was sent. */
  const wayBack = (sent: string | null, which: keyof ReturnType<typeof ways>): number => {
    let u: URL;
    try { u = new URL(sent ?? ""); } catch { return -1; }
    return ways(app ?? u.origin)[which].indexOf(sent!);
  };
  /** What a payment page keeps beside what it answers: the address it was made for, and which way back /pro was (Yearly's or Monthly's). */
  const beside = new Map<string, { email: string | null; cancel: number }>();
  const live = (customer: string | null) => !!customer && customers.has(customer) && customers.get(customer)!.deleted !== true;
  const end = (sub: StripeObject) => ((sub.items as { data: { current_period_end: number }[] }).data[0]!.current_period_end);

  /** Form-encoded parameters, each once, every one of `allowed`; or the refusal. */
  function params(body: string, allowed: readonly string[]): URLSearchParams | StripeAnswer {
    const p = new URLSearchParams(body);
    for (const k of p.keys()) {
      if (!allowed.includes(k)) return stripeError(400, "invalid_request_error", "Received an unknown parameter.", { code: "parameter_unknown" });
      if (p.getAll(k).length > 1) return stripeError(400, "invalid_request_error", "Received a parameter more than once.");
    }
    return p;
  }

  function checkout(body: string): StripeAnswer {
    const p = params(body, ["mode", "line_items[0][price]", "line_items[0][quantity]", "success_url", "cancel_url", "client_reference_id", "customer", "customer_email", "customer_update[address]", "automatic_tax[enabled]"]);
    if (!(p instanceof URLSearchParams)) return p;
    if (p.get("mode") !== "subscription") return refusedParam("mode", "The stand-in makes payment pages for a subscription alone.");
    const priced = prices.get(p.get("line_items[0][price]") ?? "");
    if (!priced || priced.active !== true) return missing("line_items[0][price]");
    if (p.get("line_items[0][quantity]") !== "1") return refusedParam("line_items[0][quantity]", "One of the price, once.");
    if (wayBack(p.get("success_url"), "paid") < 0) return refusedParam("success_url", "The app's way back, with {CHECKOUT_SESSION_ID} in it.");
    const cancel = wayBack(p.get("cancel_url"), "cancel");
    if (cancel < 0) return refusedParam("cancel_url", "The app's way back to /pro as it was.");
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(p.get("client_reference_id") ?? "")) return refusedParam("client_reference_id", "The caller's reference, 200 characters at most.");
    const customer = p.get("customer"), email = p.get("customer_email");
    if ((customer === null) === (email === null)) return refusedParam(customer === null ? "customer" : "customer_email", "A customer or an email address, and not both.");
    if (customer !== null && !live(customer)) return missing("customer");
    // automatic tax needs the customer's address, which the page saves to an existing customer only when asked
    if ((customer !== null) !== (p.get("customer_update[address]") === "auto")) return refusedParam("customer_update[address]", "An existing customer's address saved from the page (auto), and only for one.");
    if (email !== null && !/^[^\s@]+@[^\s@]+$/.test(email)) return refusedParam("customer_email", "An email address.");
    if (p.get("automatic_tax[enabled]") !== "true") return refusedParam("automatic_tax[enabled]", "The stand-in, as Pro's prices, asks for Stripe Tax: automatic_tax[enabled]=true.");
    // Answered as the reference shapes a session, with what the app reads of one: its reference, which
    // the way back holds to the account's, is the one thing of the request in it; the ways back and
    // the address are kept beside it, and the customer is the stand-in's own record's id.
    const s: StripeObject = {
      id: id("cs_test_"), object: "checkout.session", mode: "subscription", status: "open", payment_status: "unpaid", client_reference_id: p.get("client_reference_id"),
      customer: customer === null ? null : customers.get(customer)!.id, subscription: null, automatic_tax: { enabled: true },
      expires_at: seconds(new Date(Date.now() + 86_400_000)), price: priced.id,
    };
    s.url = `${origin()}/stripe/pay/${s.id}`;
    sessions.set(s.id, s);
    beside.set(s.id, { email, cancel });
    return { status: 200, value: s };
  }

  function portal(body: string): StripeAnswer {
    const p = params(body, ["customer", "return_url"]);
    if (!(p instanceof URLSearchParams)) return p;
    if (!live(p.get("customer"))) return missing("customer");
    if (wayBack(p.get("return_url"), "billing") < 0) return refusedParam("return_url", "The app's way back from the billing page.");
    const b: StripeObject = { id: id("bps_"), object: "billing_portal.session", customer: customers.get(p.get("customer")!)!.id };
    b.url = `${origin()}/stripe/billing/${b.id}`;
    portals.set(b.id, b);
    return { status: 200, value: b };
  }

  /** An API request (path under /stripe/v1), its key and version checked by the caller. */
  function api(method: string, path: string, query: URLSearchParams, body: string): StripeAnswer {
    const one = (pattern: RegExp) => pattern.exec(path)?.[1];
    if (method === "POST" && path === "/stripe/v1/checkout/sessions") return checkout(body);
    if (method === "POST" && path === "/stripe/v1/billing_portal/sessions") return portal(body);
    if (body) return stripeError(400, "invalid_request_error", "A GET or a DELETE has no body.");
    const sessionId = one(/^\/stripe\/v1\/checkout\/sessions\/([^/]+)$/);
    if (method === "GET" && sessionId !== undefined) {
      const expand = [...query];
      if (expand.length > 1 || (expand.length === 1 && (expand[0]![0] !== "expand[]" || expand[0]![1] !== "subscription"))) return stripeError(400, "invalid_request_error", "Received an unknown parameter.", { code: "parameter_unknown" });
      const s = sessions.get(sessionId);
      if (!s) return missing();
      const sub = typeof s.subscription === "string" && expand.length ? subscriptions.get(s.subscription) ?? null : s.subscription;
      const { price: _, ...shown } = s;
      return { status: 200, value: { ...shown, subscription: sub } };
    }
    if (query.size) return stripeError(400, "invalid_request_error", "Received an unknown parameter.", { code: "parameter_unknown" });
    const subId = one(/^\/stripe\/v1\/subscriptions\/([^/]+)$/), priceId = one(/^\/stripe\/v1\/prices\/([^/]+)$/), customerId = one(/^\/stripe\/v1\/customers\/([^/]+)$/);
    const invoiceId = one(/^\/stripe\/v1\/invoices\/([^/]+)$/);
    if (method === "GET" && subId !== undefined) return subscriptions.has(subId) ? { status: 200, value: subscriptions.get(subId) } : missing();
    if (method === "GET" && priceId !== undefined) return prices.has(priceId) ? { status: 200, value: prices.get(priceId) } : missing();
    if (method === "GET" && invoiceId !== undefined) return invoices.has(invoiceId) ? { status: 200, value: invoices.get(invoiceId) } : missing();
    if (method === "DELETE" && customerId !== undefined) {
      if (!live(customerId)) return missing();
      const c = customers.get(customerId)!;
      // cancels the customer's subscriptions at once (the reference), each said by its event
      for (const sub of subscriptions.values()) {
        if (sub.customer !== c.id || !alive(sub)) continue;
        Object.assign(sub, { status: "canceled", canceled_at: seconds(new Date()), cancel_at_period_end: false });
        void emit("customer.subscription.deleted", sub);
      }
      c.deleted = true;
      return { status: 200, value: { id: c.id, object: "customer", deleted: true } };
    }
    return stripeError(404, "invalid_request_error", "Unrecognized request URL.");
  }

  /** The period of `sub` moved on by its price's interval, from `from` (seconds). */
  const nextPeriod = (sub: StripeObject, from: number) => {
    const item = (sub.items as { data: Record<string, unknown>[] }).data[0]!, every = ((item.price as StripeObject).recurring as { interval: Every }).interval;
    const ends = new Date(from * 1000);
    if (every === "year") ends.setUTCFullYear(ends.getUTCFullYear() + 1); else ends.setUTCMonth(ends.getUTCMonth() + 1);
    Object.assign(item, { current_period_start: from, current_period_end: seconds(ends) });
  };
  /** What was open paid: the invoice, and the subscription active again. */
  const payOpen = async (sub: StripeObject) => {
    const open = openInvoice(sub);
    if (!open || open.status !== "open") throw new Error("the stand-in's subscription has nothing open to pay");
    Object.assign(open, { status: "paid", attempt_count: Number(open.attempt_count) + 1, attempted: true });
    sub.status = "active";
    await Promise.all([emit("invoice.paid", open), emit("customer.subscription.updated", sub)]);
  };
  const here: StripeHere = {
    prices, customers, subscriptions, sessions, invoices, events, hold: false,
    async settle(sessionId, how) {
      const s = sessions.get(sessionId);
      if (!s || s.status !== "open") throw new Error("the stand-in has no open payment page by that id");
      if (how === "leave") return;
      const customer = typeof s.customer === "string" ? s.customer : id("cus_");
      if (!customers.has(customer)) customers.set(customer, { id: customer, object: "customer", email: beside.get(s.id)?.email ?? null });
      const priced = prices.get(s.price as string)!;
      const sub: StripeObject = {
        id: id("sub_"), object: "subscription", customer, status: how === "pay" ? "active" : "incomplete", cancel_at_period_end: false, cancel_at: null, canceled_at: null,
        items: { object: "list", data: [{ id: id("si_"), object: "subscription_item", quantity: 1, price: priced }] },
      };
      nextPeriod(sub, seconds(new Date()));
      subscriptions.set(sub.id, sub);
      const invoice = invoiceFor(sub, "subscription_create", how === "pay");
      Object.assign(s, { status: "complete", payment_status: how === "pay" ? "paid" : "unpaid", customer, subscription: sub.id, url: null });
      // as Stripe sends them: the page completed, and its first invoice paid
      const { price: _, ...session } = s;
      await Promise.all([emit("checkout.session.completed", session as StripeObject), ...(how === "pay" ? [emit("invoice.paid", invoice)] : [])]);
    },
    async bill(portalId, how) {
      const b = portals.get(portalId);
      if (!b) throw new Error("the stand-in has no billing page by that id");
      for (const sub of subscriptions.values()) {
        if (sub.customer !== b.customer || !alive(sub)) continue;
        if (how === "pay") { if (openInvoice(sub)?.status === "open") await payOpen(sub); continue; }
        Object.assign(sub, how === "cancel" ? { cancel_at_period_end: true, cancel_at: end(sub) } : { cancel_at_period_end: false, cancel_at: null });
        await emit("customer.subscription.updated", sub);
      }
    },
    async renew(subId, ok) {
      const sub = subscriptionNamed(subId);
      nextPeriod(sub, end(sub));
      const invoice = invoiceFor(sub, "subscription_cycle", ok);
      if (ok) { sub.status = "active"; await Promise.all([emit("invoice.paid", invoice), emit("customer.subscription.updated", sub)]); return; }
      Object.assign(invoice, { attempt_count: 1, attempted: true, next_payment_attempt: seconds(new Date(Date.now() + 3 * 86_400_000)) });
      sub.status = "past_due";
      await Promise.all([emit("invoice.payment_failed", invoice), emit("customer.subscription.updated", sub)]);
    },
    async retry(subId) {
      const open = openInvoice(subscriptionNamed(subId));
      if (!open || open.status !== "open") throw new Error("the stand-in's subscription has nothing open to try again");
      open.attempt_count = Number(open.attempt_count) + 1;
      await emit("invoice.payment_failed", open);
    },
    async giveUp(subId, to) {
      const sub = subscriptionNamed(subId);
      if (to === "canceled") Object.assign(sub, { status: "canceled", canceled_at: seconds(new Date()) });
      else sub.status = "unpaid";
      await emit(to === "canceled" ? "customer.subscription.deleted" : "customer.subscription.updated", sub);
    },
    async end(subId) {
      const sub = subscriptionNamed(subId);
      Object.assign(sub, { status: "canceled", canceled_at: seconds(new Date()), cancel_at_period_end: false });
      await emit("customer.subscription.deleted", sub);
    },
    async confirm(sessionId) {
      const s = sessions.get(sessionId), sub = s && subscriptions.get(String(s.subscription));
      if (!s || !sub || sub.status !== "incomplete") throw new Error("the stand-in has no payment page by that id waiting for its payment");
      s.payment_status = "paid";
      sub.status = "active";
      const invoice = openInvoice(sub)!;
      Object.assign(invoice, { status: "paid", attempt_count: 1, attempted: true });
      await Promise.all([emit("customer.subscription.updated", sub), emit("invoice.paid", invoice)]);
    },
    send(type, objectId, forged) {
      const object = subscriptions.get(objectId) ?? invoices.get(objectId) ?? sessions.get(objectId);
      if (!object) throw new Error("the stand-in has no object by that id");
      const { price: _, ...shown } = object;
      return emit(type, (object.object === "checkout.session" ? shown : object) as StripeObject, forged);
    },
    resend(eventId) {
      const was = bodies.get(eventId);
      if (!was) throw new Error("the stand-in made no event by that id");
      const sent: Sent = { id: eventId, type: was.type, object: was.object, answer: "sending" };
      events.push(sent);
      return deliver(sent, was.body);
    },
    async release(order, count = held.length) {
      const ids = (order === "made" ? [...held] : [...held].reverse()).slice(0, count);
      for (const e of ids) {
        held.splice(held.indexOf(e), 1);
        await deliver(events.find((s) => s.id === e && s.answer === "held")!, bodies.get(e)!.body);
      }
    },
  };

  /** A request of a browser to one of the two pages; false for any other path. */
  function page(req: IncomingMessage, res: ServerResponse, path: string, body: string): boolean {
    const pay = /^\/stripe\/pay\/([^/]+)$/.exec(path)?.[1], bill = /^\/stripe\/billing\/([^/]+)$/.exec(path)?.[1];
    const s = pay === undefined ? undefined : sessions.get(pay), b = bill === undefined ? undefined : portals.get(bill);
    if (!s && !b) return false;
    const html = (text: string) => res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(text);
    // back to the app by one of its own ways back, made from `app`; without an app, nowhere
    const back = (to: string | undefined) => (app && to ? res.writeHead(303, { Location: to }).end() : html(standInPage("Done", [], "", [])));
    const asked = new URLSearchParams(body).get("do");
    if (s) {
      if (req.method === "POST" && s.status === "open" && (asked === "pay" || asked === "later" || asked === "leave")) {
        // the page is settled at once; its events go to the app on their own, as Stripe's do, whatever the browser does next
        void here.settle(s.id, asked).catch(() => {});
        const to = app ? ways(app) : null;
        return back(asked === "leave" ? to?.cancel[beside.get(s.id)!.cancel] : to?.paid[0]!.replace("{CHECKOUT_SESSION_ID}", s.id)), true;
      }
      html(s.status === "open"
        ? standInPage("A stand-in for Stripe's payment page, for local checks", [`Pro, ${(prices.get(s.price as string)!.recurring as { interval: string }).interval === "year" ? "yearly" : "monthly"}. Nothing is charged: no Stripe account is asked.`],
          `/stripe/pay/${s.id}`, [["pay", "Pay"], ["later", "Pay, the payment not yet confirmed"], ["leave", "Leave without paying"]])
        : standInPage("A stand-in for Stripe's payment page, for local checks", ["This payment page is closed."], `/stripe/pay/${s.id}`, []));
      return true;
    }
    const subs = [...subscriptions.values()].filter((x) => x.customer === b!.customer && alive(x));
    if (req.method === "POST" && (asked === "cancel" || asked === "resume" || asked === "pay" || asked === "back")) {
      if (asked !== "back") { void here.bill(b!.id, asked).catch(() => {}); res.writeHead(303, { Location: `/stripe/billing/${b!.id}` }).end(); return true; }
      return back(app ? ways(app).billing[0] : undefined), true;
    }
    const cancelling = subs.some((x) => x.cancel_at_period_end === true), owing = subs.some((x) => openInvoice(x)?.status === "open");
    html(standInPage("A stand-in for Stripe's billing page, for local checks",
      [subs.length ? (owing ? "A payment of Pro did not go through." : cancelling ? "Pro is cancelled at the end of its period." : "Pro renews at the end of its period.") : "No subscription."],
      `/stripe/billing/${b!.id}`, [...(owing ? [["pay", "Pay what is open"]] as [string, string][] : []), ...(subs.length && !cancelling ? [["cancel", "Cancel at the end of the period"]] as [string, string][] : []),
        ...(cancelling ? [["resume", "Take the cancellation back"]] as [string, string][] : []), ["back", "Back to the app"]]));
    return true;
  }

  /** The API's answer to one request, the key, the version and the Idempotency-Key held first; a POST's answer kept by its key. */
  function answerApi(req: IncomingMessage, url: URL, body: string, key: string): StripeAnswer {
    if (req.headers.authorization !== `Bearer ${key}`) return stripeError(401, "invalid_request_error", "Invalid API Key provided.");
    if (req.headers["stripe-version"] !== STRIPE_VERSION) return stripeError(400, "invalid_request_error", "The stand-in answers as Stripe's API of 2026-11-18.endive alone.");
    const idempotency = req.headers["idempotency-key"];
    if (req.method !== "POST") return idempotency === undefined ? api(req.method ?? "", url.pathname, url.searchParams, body) : stripeError(400, "invalid_request_error", "An Idempotency-Key is for a POST.");
    if (typeof idempotency !== "string" || !idempotency) return stripeError(400, "invalid_request_error", "The stand-in asks for an Idempotency-Key on every POST.");
    if (!String(req.headers["content-type"]).startsWith("application/x-www-form-urlencoded")) return stripeError(400, "invalid_request_error", "A POST's body is form-encoded.");
    const request = `${url.pathname} ${body}`, before = kept.get(idempotency);
    if (before) return before.request === request ? before.answer : stripeError(400, "idempotency_error", "Keys for idempotent requests can only be used with the same parameters they were first used with.");
    const answer = api("POST", url.pathname, url.searchParams, body);
    kept.set(idempotency, { request, answer });
    return answer;
  }

  return { here, byEvery, page, answerApi };
}

/** Where the stand-ins' server shows the mail it took, to a person with a browser (pnpm dev:stand-ins). */
export const MAIL_PATH = "/mail";
/** The mail, the newest first: each one's to, subject, own headers when it has any, and text, as the app sent them. */
const mailRead = (mail: readonly Mail[]) => mail.length === 0 ? "No mail yet. Reload this page after the app has sent some.\n"
  : mail.map((m) => [`To: ${m.to}`, `Subject: ${m.subject}`, ...Object.entries(m.headers ?? {}).map(([name, value]) => `${name}: ${value}`), "", m.text, ""].join("\n")).reverse().join(`\n${"-".repeat(72)}\n\n`);

/** Cloudflare's envelope, as its API answers: success and the result, or the errors, each a code and words of the stand-in's own. */
type CloudflareAnswer = { status: number; value: unknown };
const cloudflareError = (status: number, code: number, message: string): CloudflareAnswer => ({ status, value: { success: false, errors: [{ code, message }], messages: [], result: null } });
const cloudflareResult = (status: number, result: unknown): CloudflareAnswer => ({ status, value: { success: true, errors: [], messages: [], result } });

/**
 * The stand-in for Cloudflare's custom hostnames (the header has what it answers), on the zone `zone`
 * whose own name is `own`: its hostnames, the API's answers, and what the checks make happen to them.
 */
function domainsStandIn(own: string) {
  const hostnames = new Map<string, CustomHostnameHere>();
  const here: DomainsHere = {
    hostnames, quota: 100, again: 0,
    named: (hostname) => [...hostnames.values()].find((h) => h.hostname === hostname),
    say(hostname, change) {
      const h = here.named(hostname);
      if (!h) throw new Error("the stand-in has no hostname of that name");
      Object.assign(h, change.status ? { status: change.status } : {}, change.ssl ? { ssl: change.ssl } : {});
    },
  };
  /** A hostname as the API's reference shapes one, with what the app reads of it and a little more. */
  const shown = (h: CustomHostnameHere) => ({
    id: h.id, hostname: h.hostname, status: h.status, ssl: { status: h.ssl, method: "http", type: "dv", validation_records: [] }, created_at: h.created,
    ownership_verification: { type: "txt", name: `_cf-custom-hostname.${h.hostname}`, value: h.id },
  });
  /** Why Cloudflare's pages say it refuses a name, or null: not ASCII (1408), and an IP address, a reserved ending, example.com and its kind, or the zone's own (400). */
  function refused(hostname: string): CloudflareAnswer | null {
    for (let i = 0; i < hostname.length; i++) if (hostname.charCodeAt(i) >= 0x80) return cloudflareError(400, 1408, "Hostname must be ASCII: send it in punycode.");
    const labels = hostname.split(".");
    const ending = (tail: string) => { const t = tail.split("."); return t.length <= labels.length && t.every((l, i) => labels[labels.length - t.length + i] === l); };
    if (labels.length < 2 || labels.some((l) => !/^[a-z0-9-]{1,63}$/.test(l)) || /^[0-9]+$/.test(labels.at(-1)!)) return cloudflareError(400, 1400, "Invalid custom hostname.");
    if (["test", "example", "invalid", "localhost", "example.com", "example.net", "example.org", own].some(ending)) return cloudflareError(400, 1400, "This hostname is not allowed.");
    return null;
  }
  /** One request of the API under the zone's custom_hostnames (`rest`: "" or "/<id>"), the token and the zone held by the caller. */
  function api(method: string, rest: string, query: URLSearchParams, body: string): CloudflareAnswer {
    const id = rest.slice(1), h = id ? hostnames.get(id) : undefined;
    // what the app sends, and nothing else: ssl validated over http by the CNAME, a DV certificate
    const sslHolds = (ssl: unknown) => JSON.stringify(ssl) === JSON.stringify({ method: "http", type: "dv" });
    let sent: Record<string, unknown> = {};
    if (body) { try { sent = JSON.parse(body) as Record<string, unknown>; } catch { return cloudflareError(400, 1000, "The body is not JSON."); } }
    if (method === "POST" && !id) {
      if (query.size) return cloudflareError(400, 1000, "A create takes no query.");
      const keys = Object.keys(sent).sort();
      if (JSON.stringify(keys) !== JSON.stringify(["hostname", "ssl"]) || typeof sent.hostname !== "string" || !sslHolds(sent.ssl)) return cloudflareError(400, 1000, "The stand-in takes hostname and ssl { method: \"http\", type: \"dv\" }, as the app sends them, and nothing else.");
      const hostname = sent.hostname;
      const no = refused(hostname);
      if (no) return no;
      if (here.named(hostname)) return cloudflareError(409, 1406, "Duplicate custom hostname found.");
      if (hostnames.size >= here.quota) return cloudflareError(403, 1404, "The zone's custom hostnames are all used.");
      const made: CustomHostnameHere = { id: randomUUID(), hostname, status: "pending", ssl: "pending_validation", created: new Date().toISOString() };
      hostnames.set(made.id, made);
      return cloudflareResult(201, shown(made));
    }
    if (method === "GET" && !id) {
      const names = [...query.keys()];
      if (names.some((n) => n !== "hostname") || query.getAll("hostname").length !== 1) return cloudflareError(400, 1000, "The stand-in lists by hostname alone.");
      const found = here.named(query.get("hostname")!);
      return { status: 200, value: { success: true, errors: [], messages: [], result: found ? [shown(found)] : [], result_info: { page: 1, per_page: 20, count: found ? 1 : 0, total_count: found ? 1 : 0 } } };
    }
    if (!id || query.size) return cloudflareError(404, 7003, "Could not route to the path.");
    if (!h) return cloudflareError(404, 1436, "The custom hostname was not found.");
    if (method === "GET" && !body) return cloudflareResult(200, shown(h));
    if (method === "PATCH") {
      if (JSON.stringify(Object.keys(sent)) !== JSON.stringify(["ssl"]) || !sslHolds(sent.ssl)) return cloudflareError(400, 1000, "The stand-in is asked again with the same ssl, as the app sends it.");
      here.again++;
      return cloudflareResult(200, shown(h));
    }
    if (method === "DELETE" && !body) { hostnames.delete(h.id); return cloudflareResult(200, { id: h.id }); }
    return cloudflareError(405, 10405, "Method not allowed.");
  }
  return { here, api };
}

/** Starts them on `port`, or on one the system chooses; `app` is the app's origin, which Stripe's stand-in sends a browser and its events to. */
export async function startOutside(store: Store, app?: string, port = 0): Promise<StandIns> {
  const made = (bytes: number) => randomBytes(bytes).toString("hex");
  const secrets = {
    account: made(16), bucket: "scena-files", keyId: made(16), secret: made(32), namespace: made(16), token: made(20), webRiskKey: `AIza${made(16)}`, resendKey: `re_${made(16)}`, analyticsToken: made(20),
    stripeKey: `sk_test_${made(16)}`, stripeSigning: `whsec_${made(16)}`, zone: made(16), domainsToken: made(20),
  };
  const unsafe = new Map<string, string>(), seen: Seen[] = [], fail: StandIns["fail"] = {}, mail: Mail[] = [], points: Point[] = [], speed: Timing[] = [];
  const hanging = new Set<ServerResponse>();
  /** When each key of KV was last written or deleted, on this process's clock. */
  const taken = new Map<string, number>();
  let origin = "";
  const stripe = stripeStandIn(made, () => origin, app, secrets.stripeSigning);
  const domains = domainsStandIn(new URL(publicUrl("x")).hostname);

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void answer(req, res, Buffer.concat(chunks)).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
    });
  });

  async function answer(req: IncomingMessage, res: ServerResponse, body: Buffer) {
    const url = new URL(req.url ?? "/", "http://stand-in");
    // a person's, not a service's: the mail read by hand, as plain text, which it is
    if (req.method === "GET" && url.pathname === MAIL_PATH) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).end(mailRead(mail));
      return;
    }
    const service = url.pathname.startsWith("/r2/") ? "r2" : url.pathname.endsWith("/analytics_engine/sql") ? "analytics" : url.pathname.startsWith("/client/v4/zones/") ? "domains" : url.pathname.startsWith("/client/v4/") ? "kv"
      : url.pathname === "/v1/uris:search" ? "web-risk" : url.pathname === "/emails" ? "email" : url.pathname.startsWith("/stripe/") ? "stripe" : null;
    if (!service) return json(res, 404, { error: "no such service here" });
    // Stripe's key and the domains' token are kept nowhere here: their header is left out of what was seen
    seen.push({ service, method: req.method ?? "", path: url.pathname, query: url.search, body: body.toString("utf8"),
      headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => (service !== "stripe" && service !== "domains") || k !== "authorization").map(([k, v]) => [k, String(v)])) });
    // a browser on one of Stripe's two pages; anything else under /stripe is its API
    if (service === "stripe" && !url.pathname.startsWith("/stripe/v1/")) {
      if (!stripe.page(req, res, url.pathname, body.toString("utf8"))) res.writeHead(404, { "Content-Type": "text/plain" }).end("No such page here.");
      return;
    }
    const failing = fail[service === "web-risk" ? "webRisk" : service];
    if (failing === "hang") { hanging.add(res); return; }
    if (service === "stripe") {
      if (typeof failing === "number") return json(res, failing, { error: { type: "api_error", message: "The stand-in was asked to fail." } });
      const { status, value } = stripe.answerApi(req, url, body.toString("utf8"), secrets.stripeKey);
      return json(res, status, value);
    }
    if (service === "domains") {
      // the zone's own address, the token as a bearer token; asked to fail, Cloudflare's envelope with the status
      const m = /^\/client\/v4\/zones\/([^/]+)\/custom_hostnames(\/[^/]+)?$/.exec(url.pathname);
      if (typeof failing === "number") return json(res, failing, { success: false, errors: [{ code: 10000 + failing, message: "The stand-in was asked to fail." }], messages: [], result: null });
      if (req.headers.authorization !== `Bearer ${secrets.domainsToken}`) return json(res, 403, { success: false, errors: [{ code: 10000, message: "Authentication error" }], messages: [], result: null });
      if (!m || m[1] !== secrets.zone) return json(res, 404, { success: false, errors: [{ code: 7003, message: "Could not route to the path" }], messages: [], result: null });
      if ((req.method === "POST" || req.method === "PATCH") && !String(req.headers["content-type"]).startsWith("application/json")) return json(res, 400, { success: false, errors: [{ code: 1000, message: "The body must be JSON." }], messages: [], result: null });
      const { status, value } = domains.api(req.method ?? "", m[2] ?? "", url.searchParams, body.toString("utf8"));
      return json(res, status, value);
    }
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
      // an email's own headers, when it has any: an object of names and values, each value a string on one line, as Send email takes them
      const headers = sent.headers;
      if (headers !== undefined && (typeof headers !== "object" || headers === null || Array.isArray(headers) || Object.values(headers).some((v) => typeof v !== "string" || /[\r\n]/.test(v)))) {
        return refused(422, "validation_error", "headers is an object of names and values, each value one line");
      }
      mail.push({ from: text("from")!, to, replyTo: text("reply_to")!, subject: text("subject")!, text: text("text")!, ...(headers ? { headers: headers as Record<string, string> } : {}) });
      return json(res, 200, { id: randomUUID() });
    }

    if (service === "r2") {
      // path-style: /r2/<bucket>/<key>, or /r2/<bucket> for the bucket's listing
      const [, , bucket, ...key] = url.pathname.split("/");
      const listing = req.method === "GET" && key.length === 0;
      if (req.method !== "PUT" && req.method !== "DELETE" && req.method !== "GET") return xml(res, 405, "MethodNotAllowed");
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
      // GetObject: the object's bytes, or 404 with NoSuchKey for a key that has none, as S3's page
      // says and R2 answers. R2 would answer the type it was put with; the stand-in answers bytes
      // alone, never sniffed, and no type a request chose: the app takes none from R2 (it serves a
      // link preview image with its own headers, publishing/decide.ts)
      if (req.method === "GET") {
        const bytes = await store.files.get(name);
        if (!bytes) return xml(res, 404, "NoSuchKey");
        res.writeHead(200, { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", ETag: `"${createHash("md5").update(bytes).digest("hex")}"` }).end(bytes);
        return;
      }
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
      // the pages give the refusal its status and the binding's words for it, and say nothing of its body
      const tooMany = { success: false, errors: [{ code: 10429, message: "Too Many Requests" }], messages: [], result: null };
      if (failing === "held-back") { res.setHeader("Retry-After", "290"); return json(res, 429, tooMany); }
      if (failing === "a-second" && performance.now() - (taken.get(key) ?? -Infinity) < 1000) return json(res, 429, tooMany);
      taken.set(key, performance.now());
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

  await new Promise<void>((done, fail) => { server.once("error", fail).listen(port, "127.0.0.1", done); });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
      SCENA_STRIPE_SECRET_KEY: secrets.stripeKey, SCENA_STRIPE_PRICE_YEAR: stripe.byEvery.year.id, SCENA_STRIPE_PRICE_MONTH: stripe.byEvery.month.id, SCENA_STRIPE_URL: `${origin}/stripe`,
      SCENA_STRIPE_WEBHOOK_SECRET: secrets.stripeSigning,
      SCENA_CLOUDFLARE_ZONE_ID: secrets.zone, SCENA_DOMAINS_API_TOKEN: secrets.domainsToken, SCENA_DOMAINS_TARGET: `domains.${new URL(publicUrl("x")).hostname}`,
    },
    unsafe, fail, seen, mail, points, speed, stripe: stripe.here, domains: domains.here,
    close: async () => {
      for (const res of hanging) res.destroy();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
