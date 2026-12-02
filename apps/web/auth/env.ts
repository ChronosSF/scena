// The sign-in configuration, as this server process has it. Server code only: proxy.ts, pages,
// route handlers and server actions. Nothing a browser loads may import this file, or anything
// that does (test/boundary.test.ts holds the app to that).

import { readAuthConfig, type AuthConfig } from "./config.ts";

let config: AuthConfig | null | undefined;

/** Sign-in as the environment sets it up, or null when it is not set up. Throws on a wrong configuration. */
export function authConfig(): AuthConfig | null {
  if (config === undefined) config = readAuthConfig(process.env);
  return config;
}

/**
 * Whether this server has sign-in, and so a database to record a browser's steps in: one with none,
 * or one set up wrongly, records nothing, and its pages make no id for a browser (docs/adr/0010-try-before-sign-up.md).
 */
export function recordsSteps(): boolean {
  try { return !!authConfig(); } catch { return false; }
}
