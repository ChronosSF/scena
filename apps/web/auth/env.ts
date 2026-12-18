// The sign-in configuration, as this server process has it. Server code only: proxy.ts, pages,
// route handlers and server actions. Nothing a browser loads may import this file, or anything
// that does (test/boundary.test.ts holds the app to that).

import { readAuthConfig, readSecretKey, type AuthConfig } from "./config.ts";

let config: AuthConfig | null | undefined;
let secret: string | null | undefined;

/** Sign-in as the environment sets it up, or null when it is not set up. Throws on a wrong configuration. */
export function authConfig(): AuthConfig | null {
  if (config === undefined) config = readAuthConfig(process.env);
  return config;
}

/**
 * The secret key for Supabase Auth's admin API (config.ts, readSecretKey), or null when it is not
 * set, or not a secret key: said once in the server's log, by the variable's name, and no key.
 */
export function secretKey(): string | null {
  if (secret === undefined) {
    try { secret = readSecretKey(process.env); } catch (e) {
      console.error(`account: deleting an account is not set up on this server: ${(e as Error).message}`);
      secret = null;
    }
  }
  return secret;
}

/**
 * The app's own origin (SCENA_SITE_URL), or null without sign-in: a configuration that is wrong is
 * said where sign-in reads it (auth/server.ts). For the emails' links, Stripe's ways back, the
 * domains' records, and the landing page's tags and frame (landing/landing.ts).
 */
export function appOrigin(): string | null {
  try { return authConfig()?.siteOrigin ?? null; } catch { return null; }
}

/**
 * Whether this server has sign-in, and so a database to record a browser's steps in: one with none,
 * or one set up wrongly, records nothing, and its pages make no id for a browser (docs/adr/0010-try-before-sign-up.md).
 */
export function recordsSteps(): boolean {
  try { return !!authConfig(); } catch { return false; }
}
