// What publishing needs from the environment, checked once, with nothing of Next.js or Node in it
// so that it can be tested (test/pipeline.test.ts). env.ts reads process.env through it.
//
// Publishing is set up when all of it is: R2 for the pages (Cloudflare's S3-compatible API), KV
// for the pointers (Cloudflare's REST API) and Google Safe Browsing for the links. None of it set:
// not set up, and a publish is refused with a sentence that says so, here and in production
// alike; nothing is ever published without the check, and nothing pretends to be. Some of it set,
// or an address that is not https: a wrong configuration, refused the same way, and the server's
// log names what is wrong (the variables' names, never their values). The three addresses have
// the services' own by default; a developer's machine and the checks point them at local stand-ins
// (tools/outside.ts), which only plain http on this machine can be. docs/adr/0014-publish-pipeline.md

import { isLoopback, type Env } from "../auth/config.ts";

export interface PublishConfig {
  /** R2's S3-compatible API: https://<account>.r2.cloudflarestorage.com/<bucket>, signed with the key's two halves. */
  r2: { url: string; accessKeyId: string; secretAccessKey: string };
  /** The KV namespace's values in Cloudflare's API: https://api.cloudflare.com/client/v4/accounts/<account>/storage/kv/namespaces/<namespace>/values, with a token that may write it. */
  kv: { url: string; token: string };
  /** Safe Browsing's Lookup API: https://safebrowsing.googleapis.com, with the project's key. */
  safeBrowsing: { url: string; key: string };
}

/** The variables that must all be set for publishing to be set up. */
export const PUBLISH_VARIABLES = [
  "SCENA_CLOUDFLARE_ACCOUNT_ID",
  "SCENA_R2_BUCKET", "SCENA_R2_ACCESS_KEY_ID", "SCENA_R2_SECRET_ACCESS_KEY",
  "SCENA_KV_NAMESPACE_ID", "SCENA_KV_API_TOKEN",
  "SCENA_SAFE_BROWSING_KEY",
] as const;

/** Set up; or not, with what is missing or wrong (by name), or nothing when none of it is set. */
export type PublishSetup = { ok: true; config: PublishConfig } | { ok: false; problems: string[] };

/** The address of a service: https, or plain http on this machine alone. */
function address(name: string, value: string, problems: string[]): string {
  let url: URL;
  try { url = new URL(value); } catch { problems.push(`${name} is not an address`); return ""; }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url))) problems.push(`${name} must use https (plain http is accepted for this machine alone)`);
  if (url.username || url.password || url.search || url.hash) problems.push(`${name} must be an address with no user, password, query or fragment`);
  return url.href.replace(/\/+$/, "");
}

// An id or a name that goes into an address: what Cloudflare's ids and bucket names are made of.
const PART = /^[A-Za-z0-9._-]{1,128}$/;

/** Publishing as the environment sets it up, or null when none of it is set. */
export function readPublishConfig(env: Env): PublishSetup | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  const given = PUBLISH_VARIABLES.filter((name) => value(name) !== "");
  if (given.length === 0) return null;
  const problems = PUBLISH_VARIABLES.filter((name) => value(name) === "").map((name) => `${name} is not set`);
  for (const name of ["SCENA_CLOUDFLARE_ACCOUNT_ID", "SCENA_R2_BUCKET", "SCENA_KV_NAMESPACE_ID"] as const) {
    if (value(name) && !PART.test(value(name))) problems.push(`${name} has characters an id or a bucket name does not`);
  }
  const account = value("SCENA_CLOUDFLARE_ACCOUNT_ID");
  const r2 = address("SCENA_R2_URL", value("SCENA_R2_URL") || `https://${account}.r2.cloudflarestorage.com`, problems);
  const api = address("SCENA_CLOUDFLARE_API_URL", value("SCENA_CLOUDFLARE_API_URL") || "https://api.cloudflare.com/client/v4", problems);
  const sb = address("SCENA_SAFE_BROWSING_URL", value("SCENA_SAFE_BROWSING_URL") || "https://safebrowsing.googleapis.com", problems);
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    config: {
      r2: { url: `${r2}/${value("SCENA_R2_BUCKET")}`, accessKeyId: value("SCENA_R2_ACCESS_KEY_ID"), secretAccessKey: value("SCENA_R2_SECRET_ACCESS_KEY") },
      kv: { url: `${api}/accounts/${account}/storage/kv/namespaces/${value("SCENA_KV_NAMESPACE_ID")}/values`, token: value("SCENA_KV_API_TOKEN") },
      safeBrowsing: { url: sb, key: value("SCENA_SAFE_BROWSING_KEY") },
    },
  };
}
