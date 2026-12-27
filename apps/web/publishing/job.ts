// Who may run the nightly job (app/nightly/route.ts, publishing/takedown.ts): its scheduler alone,
// Vercel's Cron (the founder's choice, 7 December 2026), which asks with a GET and the project's
// cron secret (config.ts, nightlySecret) as a bearer token. Asked twice: by the proxy (proxy.ts), which has anyone else, and
// any other method, answered as at an address with nothing at it (nothing-here.ts), so that the route
// does not say it is there, as at /admin for everyone but the admin; and by the route itself, first,
// whatever is in front of it. Server code only: the secret is read here, and nothing a browser loads
// may import this (test/boundary.test.ts). Not "server-only", which only Next.js's bundler resolves:
// the proxy imports this, and its tests import the proxy. docs/adr/0016-abuse-controls.md

import { createHash, timingSafeEqual } from "node:crypto";
import { nightlySecret } from "./config.ts";

/** The job's address on the app. */
export const JOB_PATH = "/nightly";

/** Whether a request's Authorization header is `secret` as a bearer token: compared in constant time, by their hashes, so that neither its length nor where it differs shows in the time; no secret, no one. */
export function allowedToRun(authorization: string | null, secret: string | null): boolean {
  if (!secret) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(authorization ?? ""), digest(`Bearer ${secret}`));
}

/** Whether `request` may run the job: a GET, as Vercel's Cron sends it, with the secret this server has (config.ts, nightlySecret). */
export const mayRun = (request: Pick<Request, "method" | "headers">): boolean => request.method === "GET" && allowedToRun(request.headers.get("authorization"), nightlySecret(process.env));
