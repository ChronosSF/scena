// What publishing needs from the environment, checked once, with nothing of Next.js or Node in it
// so that it can be tested (test/pipeline.test.ts). env.ts reads process.env through it.
//
// Publishing is set up when all of it is: R2 for the pages (Cloudflare's S3-compatible API), KV
// for the pointers (Cloudflare's REST API) and Google Web Risk for the links. None of it set:
// not set up, and a publish is refused with a sentence that says so, here and in production
// alike; nothing is ever published without the check, and nothing pretends to be. Some of it set,
// or an address that is not https: a wrong configuration, refused the same way, and the server's
// log names what is wrong (the variables' names, never their values). The three addresses have
// the services' own by default; a developer's machine and the checks point them at local stand-ins
// (tools/outside.ts), which only plain http on this machine can be. docs/adr/0014-publish-pipeline.md
//
// Email, which tells a page's owner that it was taken down and the founder that a page was
// reported, is set up on its own (readEmailConfig): Resend's key, the address emails come from and
// the one replies go to, the founder's, which reports go to as well. Without it nothing is
// sent, and the server's log says what would have been. The nightly job's secret (nightlySecret)
// is read here too: without it the job's route answers no one. docs/adr/0016-abuse-controls.md
//
// Counting, the nightly job's counts of each day from Analytics Engine, is set up on its own too
// (readCountingConfig): its token, on publishing's account. docs/adr/0018-nightly-rollup.md
//
// Domains, an owner's own name for their page through Cloudflare for SaaS, are set up on their own
// too (readDomainsConfig): the zone's id, a token of their own and the record's target.
// docs/adr/0023-domains.md

import { isLoopback, type Env } from "../auth/config.ts";
import { labelsOf } from "../domains/name.ts";

export interface PublishConfig {
  /** R2's S3-compatible API: https://<account>.r2.cloudflarestorage.com/<bucket>, signed with the key's two halves. */
  r2: { url: string; accessKeyId: string; secretAccessKey: string };
  /** The KV namespace's values in Cloudflare's API: https://api.cloudflare.com/client/v4/accounts/<account>/storage/kv/namespaces/<namespace>/values, with a token that may write it. */
  kv: { url: string; token: string };
  /** Web Risk's Lookup API: https://webrisk.googleapis.com, with a key of the project's restricted to it. */
  webRisk: { url: string; key: string };
}

/** The variables that must all be set for publishing to be set up. */
export const PUBLISH_VARIABLES = [
  "SCENA_CLOUDFLARE_ACCOUNT_ID",
  "SCENA_R2_BUCKET", "SCENA_R2_ACCESS_KEY_ID", "SCENA_R2_SECRET_ACCESS_KEY",
  "SCENA_KV_NAMESPACE_ID", "SCENA_KV_API_TOKEN",
  "SCENA_WEB_RISK_KEY",
] as const;

/** Set up; or not, with what is missing or wrong (by name), or nothing when none of it is set. */
export type PublishSetup = { ok: true; config: PublishConfig } | { ok: false; problems: string[] };

/** The address of a service: https, or plain http on this machine alone (billing/config.ts's too). */
export function address(name: string, value: string, problems: string[]): string {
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
  const webRisk = address("SCENA_WEB_RISK_URL", value("SCENA_WEB_RISK_URL") || "https://webrisk.googleapis.com", problems);
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    config: {
      r2: { url: `${r2}/${value("SCENA_R2_BUCKET")}`, accessKeyId: value("SCENA_R2_ACCESS_KEY_ID"), secretAccessKey: value("SCENA_R2_SECRET_ACCESS_KEY") },
      kv: { url: `${api}/accounts/${account}/storage/kv/namespaces/${value("SCENA_KV_NAMESPACE_ID")}/values`, token: value("SCENA_KV_API_TOKEN") },
      webRisk: { url: webRisk, key: value("SCENA_WEB_RISK_KEY") },
    },
  };
}

/** Resend's API (https://api.resend.com), with a key; who emails come from ("Scena <…>"), and where replies go. */
export interface EmailConfig {
  url: string;
  key: string;
  from: string;
  replyTo: string;
}

/** The variables that must all be set for email to be set up. */
export const EMAIL_VARIABLES = ["SCENA_RESEND_API_KEY", "SCENA_EMAIL_FROM", "SCENA_EMAIL_REPLY_TO"] as const;

// Who an email comes from goes into a header as it is: one line, nothing that ends it. Where
// replies go is an address alone.
const SENDER = /^[^\u0000-\u001f\u007f]+$/;
const ADDRESS = /^[^\s@<>",;]+@[^\s@<>",;]+$/;

/** Email as the environment sets it up, as publishing's is: null when none of it is set, and what is wrong by name when some of it is. */
export function readEmailConfig(env: Env): { ok: true; config: EmailConfig } | { ok: false; problems: string[] } | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  if (EMAIL_VARIABLES.every((name) => value(name) === "")) return null;
  const problems = EMAIL_VARIABLES.filter((name) => value(name) === "").map((name) => `${name} is not set`);
  if (value("SCENA_EMAIL_FROM") && !SENDER.test(value("SCENA_EMAIL_FROM"))) problems.push("SCENA_EMAIL_FROM must be one line");
  if (value("SCENA_EMAIL_REPLY_TO") && !ADDRESS.test(value("SCENA_EMAIL_REPLY_TO"))) problems.push("SCENA_EMAIL_REPLY_TO must be an email address");
  const url = address("SCENA_RESEND_URL", value("SCENA_RESEND_URL") || "https://api.resend.com", problems);
  if (problems.length) return { ok: false, problems };
  return { ok: true, config: { url, key: value("SCENA_RESEND_API_KEY"), from: value("SCENA_EMAIL_FROM"), replyTo: value("SCENA_EMAIL_REPLY_TO") } };
}

/** Analytics Engine's SQL API: https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql, with a token that may read the account's analytics. */
export interface CountingConfig {
  url: string;
  token: string;
}

/**
 * Counting as the environment sets it up: the nightly job's counts of each day (stats/rollup.ts),
 * read from Analytics Engine's SQL API with a token of its own (Account Analytics: Read), on the
 * account publishing names (SCENA_CLOUDFLARE_ACCOUNT_ID), at Cloudflare's API where publishing has
 * it (SCENA_CLOUDFLARE_API_URL, which the stand-in takes). Null when the token is not set: a server
 * that does not count; with the token and no account, or a wrong address, what is wrong by name.
 */
export function readCountingConfig(env: Env): { ok: true; config: CountingConfig } | { ok: false; problems: string[] } | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  if (value("SCENA_ANALYTICS_API_TOKEN") === "") return null;
  const problems: string[] = [];
  const account = value("SCENA_CLOUDFLARE_ACCOUNT_ID");
  if (!account) problems.push("SCENA_CLOUDFLARE_ACCOUNT_ID is not set");
  else if (!PART.test(account)) problems.push("SCENA_CLOUDFLARE_ACCOUNT_ID has characters an id or a bucket name does not");
  const api = address("SCENA_CLOUDFLARE_API_URL", value("SCENA_CLOUDFLARE_API_URL") || "https://api.cloudflare.com/client/v4", problems);
  if (problems.length) return { ok: false, problems };
  return { ok: true, config: { url: `${api}/accounts/${account}/analytics_engine/sql`, token: value("SCENA_ANALYTICS_API_TOKEN") } };
}

/**
 * Cloudflare for SaaS's custom hostnames on the zone pages are served from (item 22): the API's
 * https://api.cloudflare.com/client/v4/zones/<zone>/custom_hostnames, with a token of its own that
 * may do nothing but custom hostnames ("SSL and Certificates: Edit" on that zone alone), and the name
 * owners point their record at (the CNAME target, which the account page's record shows).
 */
export interface DomainsConfig {
  url: string;
  token: string;
  target: string;
}

/** The variables that must all be set for domains to be set up. */
export const DOMAINS_VARIABLES = ["SCENA_CLOUDFLARE_ZONE_ID", "SCENA_DOMAINS_API_TOKEN", "SCENA_DOMAINS_TARGET"] as const;

/**
 * Domains as the environment sets them up (docs/adr/0023-domains.md, Decision 13): null when none of
 * the three is set, a server where owners connect no domain (the account page shows no section for
 * it); some of them set, or one wrong, what is wrong by name and never by value, and no domains. At
 * Cloudflare's API where publishing has it (SCENA_CLOUDFLARE_API_URL), which the stand-in takes.
 */
export function readDomainsConfig(env: Env): { ok: true; config: DomainsConfig } | { ok: false; problems: string[] } | null {
  const value = (name: string) => env[name]?.trim() ?? "";
  if (DOMAINS_VARIABLES.every((name) => value(name) === "")) return null;
  const problems = DOMAINS_VARIABLES.filter((name) => value(name) === "").map((name) => `${name} is not set`);
  const zone = value("SCENA_CLOUDFLARE_ZONE_ID"), target = value("SCENA_DOMAINS_TARGET").toLowerCase();
  if (zone && !PART.test(zone)) problems.push("SCENA_CLOUDFLARE_ZONE_ID has characters an id or a bucket name does not");
  // a hostname, as the domains' own rule reads one
  if (target && !labelsOf(target)) problems.push("SCENA_DOMAINS_TARGET must be a hostname, such as domains.scena.example");
  const api = address("SCENA_CLOUDFLARE_API_URL", value("SCENA_CLOUDFLARE_API_URL") || "https://api.cloudflare.com/client/v4", problems);
  if (problems.length) return { ok: false, problems };
  return { ok: true, config: { url: `${api}/zones/${zone}/custom_hostnames`, token: value("SCENA_DOMAINS_API_TOKEN"), target } };
}

/**
 * The secret the nightly job's scheduler sends (app/nightly/route.ts, job.ts), or null when there is
 * none: the route then answers no one. Vercel's Cron sends the project's CRON_SECRET, a name Vercel
 * fixes, as a bearer token.
 */
export const nightlySecret = (env: Env): string | null => env.CRON_SECRET?.trim() || null;
