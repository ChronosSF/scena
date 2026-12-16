// Cloudflare for SaaS's custom hostnames, on the wire, from a Node function (item 22): what its public
// pages say of the API, read on 15 December 2026 (tools/out/handouts/item-22-cloudflare-notes.md;
// docs/adr/0023-domains.md). No Cloudflare account exists: the checks send these to the local
// stand-in (tools/outside.ts), which answers as the pages say, and nothing has reached Cloudflare.
//
// Each request is under the zone's custom_hostnames, the token in its Authorization header and never
// in an address, a JSON body where there is one, given WAIT_MS.cloudflare; each answer is Cloudflare's
// envelope (`success`, `errors` of `{ code, message }`, `result`), and what is read of a hostname is
// held to its shape (an id that may go into a path, two words) before anything uses it. An error
// says that Cloudflare failed and how, by its status and its errors' codes alone: never the token,
// nor the name asked about.
//
// - Create: POST, `hostname` and `ssl` { method: "http", type: "dv" }, so that the one CNAME
//   validates the hostname and its certificate both; 200 or 201. 409 with 1406 is a name Cloudflare
//   has already (`taken`); 403 with 1404 or 1405 the zone's quota (`quota`); any other 400 or 422 a
//   name it refuses (`refused`); anything else, or no answer, `failed`.
// - Find: GET with `hostname`, the list's one of that name, so that a create whose answer was lost
//   is found before another is made.
// - Read: GET by id; 404, a hostname Cloudflare no longer has.
// - Again: PATCH by id with the same `ssl`, which asks Cloudflare to validate at once.
// - Remove: DELETE by id, which removes it for good and revokes its certificate; 404 is done too.

import type { DomainsConfig } from "../publishing/config.ts";
import { asked, WAIT_MS } from "../publishing/outside.ts";

/** A custom hostname as Cloudflare answers one, as far as it is read: its id, its name, and its two words (`status`, `ssl.status`). */
export interface CustomHostname { id: string; hostname: string; status: string | null; ssl: string | null }

/** What a create came to: the hostname made, or why not, with what Cloudflare said, for the log. */
export type Made = { ok: true; made: CustomHostname } | { ok: false; why: "taken" | "quota" | "refused" | "failed"; said: string };

export interface CustomHostnames {
  /** The hostname of that name, or null for none. Throws when Cloudflare does not answer with a list. */
  find(hostname: string): Promise<CustomHostname | null>;
  create(hostname: string): Promise<Made>;
  /** The hostname, or null when Cloudflare has none of that id (404). Throws when Cloudflare does not answer with one. */
  read(id: string): Promise<CustomHostname | null>;
  /** Validation asked for again at once; the hostname as Cloudflare answers, or null for none of that id. Throws as read does. */
  again(id: string): Promise<CustomHostname | null>;
  /** Removed, or none of that id. Throws otherwise. */
  remove(id: string): Promise<void>;
}

/** The ssl settings every hostname is made with, and asked again with: validated over http by the CNAME alone, a DV certificate. */
const SSL = { method: "http", type: "dv" } as const;

// Cloudflare's ids are hex or UUIDs, and one goes into a path; its words are lowercase and underscores
const ID = /^[A-Za-z0-9-]{1,64}$/, WORD = /^[a-z_]{1,48}$/;

/** A hostname read from an answer, or null for anything that is not one. */
function hostnameOf(value: unknown): CustomHostname | null {
  const v = value as { id?: unknown; hostname?: unknown; status?: unknown; ssl?: { status?: unknown } | null } | null;
  if (typeof v?.id !== "string" || !ID.test(v.id) || typeof v.hostname !== "string") return null;
  const word = (w: unknown) => (typeof w === "string" && WORD.test(w) ? w : null);
  return { id: v.id, hostname: v.hostname, status: word(v.status), ssl: word(v.ssl?.status) };
}

/** Cloudflare's errors' codes, for the log: numbers alone. */
const codesOf = (body: unknown): number[] => {
  const errors = (body as { errors?: unknown } | null)?.errors;
  return Array.isArray(errors) ? errors.map((e) => (e as { code?: unknown } | null)?.code).filter((c): c is number => Number.isSafeInteger(c)) : [];
};
const saidOf = (status: number, body: unknown) => { const codes = codesOf(body); return `Cloudflare answered ${status}${codes.length ? ` (${codes.join(", ")})` : ""}`; };

export function customHostnamesOf(config: DomainsConfig): CustomHostnames {
  const ask = async (path: string, method: string, body?: unknown) => {
    const res = await asked("Cloudflare", () => fetch(`${config.url}${path}`, {
      method,
      headers: { Authorization: `Bearer ${config.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(WAIT_MS.cloudflare),
    }));
    return { status: res.status, body: (await res.json().catch(() => null)) as { success?: unknown; result?: unknown } | null };
  };
  /** One hostname by its id, read, asked again or removed: null for 404. */
  const byId = async (id: string, method: string, body?: unknown) => {
    if (!ID.test(id)) throw new Error("Cloudflare's id for the hostname is not one");
    const a = await ask(`/${id}`, method, body);
    if (a.status === 404) return null;
    const read = a.body?.success === true ? hostnameOf(a.body.result) : null;
    if (a.status !== 200 || !read) throw new Error(saidOf(a.status, a.body));
    return read;
  };
  return {
    async find(hostname) {
      const a = await ask(`?${new URLSearchParams({ hostname })}`, "GET");
      const list = a.body?.success === true && Array.isArray(a.body.result) ? a.body.result.map(hostnameOf) : null;
      if (a.status !== 200 || !list || list.includes(null)) throw new Error(saidOf(a.status, a.body));
      return list.find((h) => h!.hostname === hostname) ?? null;
    },
    async create(hostname) {
      let a: Awaited<ReturnType<typeof ask>>;
      try { a = await ask("", "POST", { hostname, ssl: SSL }); } catch (e) { return { ok: false, why: "failed", said: e instanceof Error ? e.message : "Cloudflare did not answer" }; }
      const made = a.body?.success === true ? hostnameOf(a.body.result) : null;
      if ((a.status === 200 || a.status === 201) && made) return { ok: true, made };
      const codes = codesOf(a.body), said = saidOf(a.status, a.body);
      if (a.status === 409 && codes.includes(1406)) return { ok: false, why: "taken", said };
      if (a.status === 403 && (codes.includes(1404) || codes.includes(1405))) return { ok: false, why: "quota", said };
      if (a.status === 400 || a.status === 422) return { ok: false, why: "refused", said };
      return { ok: false, why: "failed", said };
    },
    read: (id) => byId(id, "GET"),
    again: (id) => byId(id, "PATCH", { ssl: SSL }),
    async remove(id) {
      if (!ID.test(id)) throw new Error("Cloudflare's id for the hostname is not one");
      const a = await ask(`/${id}`, "DELETE");
      if (a.status !== 404 && !(a.status === 200 && a.body?.success === true)) throw new Error(saidOf(a.status, a.body));
    },
  };
}
