// What publishing asks of the world outside, on the wire, from a Node function: Cloudflare R2
// through its S3-compatible API (PutObject, signed with AWS Signature Version 4 by aws4fetch; and
// DeleteObject, for the files of a revision that was not written and a deleted account's, and
// ListObjectsV2, for the files under a deleted account's page, and GetObject, for the live page's
// link preview image in its owner's "Your page is live"), Cloudflare KV through Cloudflare's REST API (Write
// key-value pair; Delete key-value pair, to mend an edge told something its operation then undid,
// and for a deleted account's page), and Google Web Risk's Lookup API (uris.search); to tell a
// page's owner it was taken down, or an account's owner it was deleted, and every other email of
// ours (the one question, the emails of an account's first days), Resend's API (Send email);
// and, for the nightly job's counts, Cloudflare's Analytics Engine SQL API (analyticsOf).
// Nothing else is sent anywhere. What the requests are, and the pages of the services'
// documentation they follow, are in docs/adr/0014-publish-pipeline.md,
// docs/adr/0016-abuse-controls.md, docs/adr/0017-legal-and-privacy.md and
// docs/adr/0018-nightly-rollup.md; the checks send them to local stand-ins that answer as the
// services are documented to (tools/outside.ts).
//
// An error says which service failed and how (its status, or that it did not answer), and never
// the address asked, which for Web Risk carries the person's link, nor anything sent. No key or
// token is ever in an address: each goes in a header (Web Risk's in x-goog-api-key, as Google's
// page on using API keys asks, since a key in the query is exposed to URL scans).

import { setTimeout as sleep } from "node:timers/promises";
import { AwsClient } from "aws4fetch";
import { OBJECT_CACHE, type Pointer } from "@scena/edge/contract";
import type { CountingConfig, EmailConfig, PublishConfig } from "./config.ts";
import { oneLine } from "./messages.ts";

/**
 * How long each service is given. Together they stay well inside the function's own limit
 * (app/studio/page.tsx, maxDuration). Stripe's (billing/stripe.ts) is given to each request: a page
 * that reads Stripe as it renders (the account page, on the way back from Stripe) is never held
 * longer than that, and is drawn as it would be without the answer. Cloudflare's custom hostnames
 * (domains/cloudflare.ts) likewise, which the account page reads as it renders a domain.
 */
export const WAIT_MS = { r2: 5000, kv: 5000, webRisk: 4000, email: 5000, analytics: 10_000, stripe: 5000, cloudflare: 5000 } as const;

/**
 * KV takes one write a second for a key and refuses another with 429 (Cloudflare's page on writing
 * pairs, read on 27 December 2026): how long a write so refused waits before it is sent once more, a
 * little over that second, from the refusal, so that it is over whatever the wire took.
 */
const KV_AGAIN_MS = 1100;
/**
 * Whether an answer of KV's is that refusal, and not Cloudflare's API holding the whole account back,
 * which is a 429 too, for up to five minutes, and says in Retry-After how many seconds are left: more than
 * the wait. What the refusal's body says is not documented, so its status is what it is known by.
 */
const tooSoon = (res: Response): boolean => res.status === 429 && !(Number(res.headers.get("Retry-After")) * 1000 > KV_AGAIN_MS);

/** One email, plain text, to one address; and, for the reminders alone (onboard/emails.ts), headers of their own: a mail app's own "Unsubscribe". */
export interface Email {
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}

/**
 * What sends email: Resend's API (Send email), with the settings of the server's environment
 * (config.ts, EmailConfig); or, with none, nothing, and one line in the server's log naming to whom
 * and with what subject, so that a server with no email service tells nobody and fails nothing.
 */
export interface Mailer {
  /** Sends `email`. Throws when the service did not take it. */
  send(email: Email): Promise<void>;
}

/** What publishing asks of the world outside. */
export interface Outside {
  /**
   * Puts an object in R2 under `key`, with the immutable cache header and `metadata` as its custom
   * metadata, never replacing one that is there: "written", or "there" when the key has an object
   * already. Throws when R2 does neither.
   */
  put(key: string, body: string | Uint8Array<ArrayBuffer>, contentType: string, metadata?: Record<string, string>): Promise<"written" | "there">;
  /**
   * The bytes of the object under `key` in R2, or null when R2 says the key has none (NoSuchKey):
   * a live page's link preview image, for its owner's "Your page is live" (decide.ts, liveCardFor).
   * Throws when R2 does neither.
   */
  get(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Deletes the object under `key` from R2, if there is one: a revision's that was not written (decide.ts), a deleted account's (account/delete.ts). Throws when R2 does not say it did. */
  remove(key: string): Promise<void>;
  /** The keys of the first objects under `prefix` in R2, as many as one answer holds (a thousand), in the order of their keys; none when there are none. Throws when R2 does not answer with a listing. */
  list(prefix: string): Promise<string[]>;
  /** Writes a pointer into KV under `key`, a second time when the key was written within the second. Throws when KV does not take it. */
  point(key: string, pointer: Pointer): Promise<void>;
  /** Deletes the pointer under `key` from KV, if there is one. Throws when KV does not do it. */
  forget(key: string): Promise<void>;
  /** Of these addresses, the ones Web Risk lists, each with the threats it is listed for. Throws when it cannot say of every one. */
  unsafe(urls: string[]): Promise<Map<string, string[]>>;
}

/**
 * The lists a page's links are checked against: malware, social engineering (phishing and
 * deceptive sites) and unwanted software, each "targeting any platform". Not the fourth the API
 * has, SOCIAL_ENGINEERING_EXTENDED_COVERAGE: Google's page on it says it finds up to 90% more
 * phishing and deceptive sites in some cases, with its matches held at "slightly lower confidence",
 * under 10% of them potential false positives, and browsers may show no warning for them. A match
 * here refuses a person's publish. docs/adr/0014-publish-pipeline.md
 */
export const THREATS = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"] as const;

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (body: string | Uint8Array<ArrayBuffer>): Promise<string> =>
  hex(await crypto.subtle.digest("SHA-256", typeof body === "string" ? new TextEncoder().encode(body) : body));

/** A request that got no answer (or an answer's body that did not come whole), as an error that names the service and the error's kind alone (billing/stripe.ts asks Stripe through it too). */
export async function asked<T>(what: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (e) {
    throw new Error(`${what} did not answer (${e instanceof Error ? e.name : "an error"})`);
  }
}

/**
 * Email through Resend's API: one POST to /emails, the key in its Authorization header, a JSON body
 * of the sender, the one address it goes to, where replies go, the subject and the text, and no
 * HTML; and an email's own headers, when it has any, as Send email's `headers` (an object of names
 * and values; read on 17 December 2026, docs/adr/0026-onboarding-emails.md). Any status but 2xx is a
 * failure, said by its status alone. The subject is kept on one line, whatever it was given.
 * docs/adr/0016-abuse-controls.md
 */
export function mailerOf(config: EmailConfig | null): Mailer {
  if (!config) return { send: async ({ to, subject }) => { console.warn(`email: not set up on this server, so nothing was sent to ${to}: "${oneLine(subject)}"`); } };
  return {
    async send({ to, subject, text, headers }) {
      const res = await asked("Resend", () => fetch(`${config.url}/emails`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: config.from, to: [to], reply_to: config.replyTo, subject: oneLine(subject), text, ...(headers ? { headers } : {}) }),
        signal: AbortSignal.timeout(WAIT_MS.email),
      }));
      await res.body?.cancel();
      if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    },
  };
}

/** A query of Analytics Engine's SQL API, and the rows it answers, each by the names the query gave its columns. Throws when the API does not answer with rows. */
export type AskAnalytics = (query: string) => Promise<Record<string, unknown>[]>;

/**
 * Analytics Engine's SQL API, as Cloudflare's pages on it say (read on 11 December 2026): one POST
 * to the account's analytics_engine/sql, the query itself as the body, the token as a bearer token;
 * the answer, in the JSON format the query asks for, an object whose `data` is the rows (beside
 * `meta`, the columns' names and types, and `rows`, how many). Any status but 200, or an answer
 * without rows, is a failure said by its status alone; the query is in no error, as it names pages.
 */
export function analyticsOf(config: CountingConfig): AskAnalytics {
  return async (query) => {
    const res = await asked("Analytics Engine", () => fetch(config.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "text/plain; charset=utf-8" },
      body: query,
      signal: AbortSignal.timeout(WAIT_MS.analytics),
    }));
    if (res.status !== 200) { await res.body?.cancel(); throw new Error(`Analytics Engine answered ${res.status}`); }
    const answer = (await res.json().catch(() => null)) as { data?: unknown } | null;
    if (!Array.isArray(answer?.data) || !answer.data.every((r) => typeof r === "object" && r !== null && !Array.isArray(r))) throw new Error("Analytics Engine answered with something that is not rows");
    return answer.data as Record<string, unknown>[];
  };
}

export function outsideOf(config: PublishConfig): Outside {
  // R2 asks for "auto" as the region; a 5xx is tried again twice, which If-None-Match keeps from writing twice
  const r2 = new AwsClient({ accessKeyId: config.r2.accessKeyId, secretAccessKey: config.r2.secretAccessKey, service: "s3", region: "auto", retries: 2 });
  /** A write or a deletion of one key of the namespace, which KV answers with `success`: sent once more when the key was written within the second (tooSoon), all in the time KV is given. */
  const kv = async (key: string, init: RequestInit) => {
    const res = await asked("KV", async () => {
      const signal = AbortSignal.timeout(WAIT_MS.kv), send = () => fetch(`${config.kv.url}/${encodeURIComponent(key)}`, { ...init, signal });
      const first = await send();
      if (!tooSoon(first)) return first;
      await first.body?.cancel();
      await sleep(KV_AGAIN_MS, undefined, { signal });
      return send();
    });
    const answer = (await res.json().catch(() => null)) as { success?: unknown } | null;
    if (!res.ok || answer?.success !== true) throw new Error(`KV answered ${res.status}`);
  };
  /** An object's address in the bucket, path-style, each part of the key encoded. */
  const object = (key: string) => `${config.r2.url}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return {
    async put(key, body, contentType, metadata = {}) {
      const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
      const res = await asked("R2", async () => r2.fetch(object(key), {
        method: "PUT",
        body: bytes,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": OBJECT_CACHE,
          // only if the key has no object: R2 evaluates it atomically, and answers 412 otherwise
          "If-None-Match": "*",
          // the payload is signed too, rather than sent as UNSIGNED-PAYLOAD
          "X-Amz-Content-Sha256": await sha256Hex(bytes),
          ...Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`x-amz-meta-${k}`, v])),
        },
        signal: AbortSignal.timeout(WAIT_MS.r2),
      }));
      await res.body?.cancel();
      if (res.status === 200) return "written";
      if (res.status === 412) return "there";
      throw new Error(`R2 answered ${res.status}`);
    },

    async get(key) {
      // GetObject, its empty payload signed as DeleteObject's is: 200 with the bytes, or 404 with
      // NoSuchKey for a key that has no object; any other answer (another 404 included) throws
      const res = await asked("R2", async () => r2.fetch(object(key), {
        headers: { "X-Amz-Content-Sha256": await sha256Hex(new Uint8Array(0)) },
        signal: AbortSignal.timeout(WAIT_MS.r2),
      }));
      // its bytes read in the same few seconds: an object cut off is an answer that did not come
      if (res.status === 200) return new Uint8Array(await asked("R2", () => res.arrayBuffer()));
      const error = await res.text().catch(() => "");
      if (res.status === 404 && error.includes("<Code>NoSuchKey</Code>")) return null;
      throw new Error(`R2 answered ${res.status}`);
    },

    async remove(key) {
      // DeleteObject: 204 whether or not the key had an object, so a deletion asked for again goes
      // through; its empty payload signed, as PutObject's is
      const res = await asked("R2", async () => r2.fetch(object(key), {
        method: "DELETE",
        headers: { "X-Amz-Content-Sha256": await sha256Hex(new Uint8Array(0)) },
        signal: AbortSignal.timeout(WAIT_MS.r2),
      }));
      await res.body?.cancel();
      if (res.status !== 204 && res.status !== 200) throw new Error(`R2 answered ${res.status}`);
    },

    async list(prefix) {
      // ListObjectsV2, path-style on the bucket, its empty payload signed as DeleteObject's is; the
      // first thousand keys, which is all one answer holds: the caller removes them and asks again
      const query = new URLSearchParams({ "list-type": "2", prefix });
      const res = await asked("R2", async () => r2.fetch(`${config.r2.url}?${query}`, {
        headers: { "X-Amz-Content-Sha256": await sha256Hex(new Uint8Array(0)) },
        signal: AbortSignal.timeout(WAIT_MS.r2),
      }));
      const xml = await res.text().catch(() => "");
      if (res.status !== 200 || !xml.includes("<ListBucketResult")) throw new Error(`R2 answered ${res.status}${res.status === 200 ? " with something that is not a listing" : ""}`);
      // Keys from another server, taken as keys only when they are under the prefix asked for. Ours
      // are ids and dots alone, which XML writes as they are.
      return [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]!).filter((key) => key.startsWith(prefix));
    },

    point: (key, pointer) => kv(key, {
      method: "PUT",
      headers: { Authorization: `Bearer ${config.kv.token}`, "Content-Type": "application/octet-stream" },
      body: JSON.stringify(pointer),
    }),

    forget: (key) => kv(key, { method: "DELETE", headers: { Authorization: `Bearer ${config.kv.token}` } }),

    async unsafe(urls) {
      // The Lookup API takes one address a request, so a page's (eight at most) are asked at once,
      // each with its own time; every one is waited for, and any that fails fails the check.
      const answers = await Promise.allSettled(urls.map(async (url): Promise<[string, string[]]> => {
        // a GET with no body: the lists and the address, encoded as the query's values; the key in its header
        const query = new URLSearchParams([...THREATS.map((t) => ["threatTypes", t]), ["uri", url]]);
        const res = await asked("Web Risk", () => fetch(`${config.webRisk.url}/v1/uris:search?${query}`, {
          headers: { "x-goog-api-key": config.webRisk.key },
          signal: AbortSignal.timeout(WAIT_MS.webRisk),
        }));
        if (!res.ok) { await res.body?.cancel(); throw new Error(`Web Risk answered ${res.status}`); }
        // {} when the address is on none of the lists asked about; otherwise the lists it is on
        const answer = (await res.json().catch(() => { throw new Error("Web Risk answered with something that is not JSON"); })) as { threat?: { threatTypes?: unknown } };
        const on = answer.threat?.threatTypes;
        return [url, Array.isArray(on) ? on.map(String) : []];
      }));
      const failed = answers.find((a) => a.status === "rejected");
      if (failed) throw failed.reason;
      return new Map(answers.flatMap((a) => (a.status === "fulfilled" && a.value[1].length ? [a.value] : [])));
    },
  };
}
