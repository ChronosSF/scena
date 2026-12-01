// What publishing asks of the world outside, on the wire, from a Node function: Cloudflare R2
// through its S3-compatible API (PutObject, signed with AWS Signature Version 4 by aws4fetch),
// Cloudflare KV through Cloudflare's REST API (Write key-value pair; Delete key-value pair, to
// mend an edge told something its operation then undid), and Google Safe Browsing's
// Lookup API (threatMatches.find). Nothing else is sent anywhere. What the requests are, and the
// pages of the services' documentation they follow, are in docs/adr/0014-publish-pipeline.md;
// the checks send them to local stand-ins that answer as the services are documented to
// (tools/outside.ts).
//
// An error says which service failed and how (its status, or that it did not answer), and never
// the address asked, which for Safe Browsing carries the key, nor anything sent.

import { AwsClient } from "aws4fetch";
import { OBJECT_CACHE, type Pointer } from "@scena/edge/contract";
import type { PublishConfig } from "./config.ts";

/** How long each service is given. Together they stay well inside the function's own limit (app/studio/page.tsx, maxDuration). */
export const WAIT_MS = { r2: 5000, kv: 5000, safeBrowsing: 4000 } as const;

/** What publishing asks of the world outside. */
export interface Outside {
  /**
   * Puts an object in R2 under `key`, with the immutable cache header and `metadata` as its custom
   * metadata, never replacing one that is there: "written", or "there" when the key has an object
   * already. Throws when R2 does neither.
   */
  put(key: string, body: string | Uint8Array<ArrayBuffer>, contentType: string, metadata?: Record<string, string>): Promise<"written" | "there">;
  /** Writes a pointer into KV under `key`. Throws when KV does not take it. */
  point(key: string, pointer: Pointer): Promise<void>;
  /** Deletes the pointer under `key` from KV, if there is one. Throws when KV does not do it. */
  forget(key: string): Promise<void>;
  /** Of these addresses, the ones Safe Browsing lists, each with the threats it is listed for. Throws when it does not answer. */
  unsafe(urls: string[]): Promise<Map<string, string[]>>;
}

/** The threats a page's links are checked for: all four the Lookup API has, on any platform. */
export const THREATS = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"] as const;

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (body: string | Uint8Array<ArrayBuffer>): Promise<string> =>
  hex(await crypto.subtle.digest("SHA-256", typeof body === "string" ? new TextEncoder().encode(body) : body));

/** A request that got no answer, as an error that names the service and the error's kind alone. */
async function asked(what: string, request: () => Promise<Response>): Promise<Response> {
  try {
    return await request();
  } catch (e) {
    throw new Error(`${what} did not answer (${e instanceof Error ? e.name : "an error"})`);
  }
}

export function outsideOf(config: PublishConfig): Outside {
  // R2 asks for "auto" as the region; a 5xx is tried again twice, which If-None-Match keeps from writing twice
  const r2 = new AwsClient({ accessKeyId: config.r2.accessKeyId, secretAccessKey: config.r2.secretAccessKey, service: "s3", region: "auto", retries: 2 });
  /** A request about one key of the namespace, which KV answers with `success`. */
  const kv = async (key: string, init: RequestInit) => {
    const res = await asked("KV", () => fetch(`${config.kv.url}/${encodeURIComponent(key)}`, { ...init, signal: AbortSignal.timeout(WAIT_MS.kv) }));
    const answer = (await res.json().catch(() => null)) as { success?: unknown } | null;
    if (!res.ok || answer?.success !== true) throw new Error(`KV answered ${res.status}`);
  };
  return {
    async put(key, body, contentType, metadata = {}) {
      const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
      const res = await asked("R2", async () => r2.fetch(`${config.r2.url}/${key.split("/").map(encodeURIComponent).join("/")}`, {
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

    point: (key, pointer) => kv(key, {
      method: "PUT",
      headers: { Authorization: `Bearer ${config.kv.token}`, "Content-Type": "application/octet-stream" },
      body: JSON.stringify(pointer),
    }),

    forget: (key) => kv(key, { method: "DELETE", headers: { Authorization: `Bearer ${config.kv.token}` } }),

    async unsafe(urls) {
      const listed = new Map<string, string[]>();
      // a page has eight links at most; the API takes 500 a request
      if (urls.length === 0) return listed;
      const res = await asked("Safe Browsing", () => fetch(`${config.safeBrowsing.url}/v4/threatMatches:find?key=${encodeURIComponent(config.safeBrowsing.key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // the client, not a person: the API logs and counts by it
          client: { clientId: "scena", clientVersion: "1" },
          threatInfo: { threatTypes: THREATS, platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: urls.map((url) => ({ url })) },
        }),
        signal: AbortSignal.timeout(WAIT_MS.safeBrowsing),
      }));
      if (!res.ok) throw new Error(`Safe Browsing answered ${res.status}`);
      // {} when nothing matches; each match names one of the addresses as it was sent
      const answer = (await res.json().catch(() => { throw new Error("Safe Browsing answered with something that is not JSON"); })) as { matches?: { threatType?: unknown; threat?: { url?: unknown } }[] };
      for (const m of answer.matches ?? []) {
        const url = m.threat?.url;
        if (typeof url !== "string" || !urls.includes(url)) continue;
        listed.set(url, [...(listed.get(url) ?? []), String(m.threatType)]);
      }
      return listed;
    },
  };
}
