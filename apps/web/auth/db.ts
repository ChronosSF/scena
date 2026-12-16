// The database, for the profile a sign-in makes and the pages that read it. Server code only,
// and not proxy.ts, which runs in front of every request and needs no database.

import "server-only";
import { connect, createUser, getPageByUser, getUser, subscriptionOf, type Database } from "@scena/db";
import { planOf, type Plan } from "../account/plan.ts";
import { authConfig } from "./env.ts";
import type { ProfileQueries } from "./profile.ts";

// Kept on globalThis and not in a variable of this module: the dev server loads the module
// again whenever server code changes, and each copy would open a pool and leave the last open.
const held = globalThis as typeof globalThis & { scenaDatabase?: Database };

/**
 * One small pool per server process, opened when it is first needed. Sign-in is set up only
 * with DATABASE_URL (config.ts), so it is there whenever this is called.
 */
export function database(): Database {
  held.scenaDatabase ??= connect(process.env.DATABASE_URL, { max: 5 });
  return held.scenaDatabase;
}

/**
 * The plan the account is on now, from its row alone (account/plan.ts, planOf): the one place it is
 * read so, here where the session (auth/server.ts, the studio's) and billing (billing/queries.ts)
 * both import it; the stats page's, the studio's and a publish's, which read nothing else of billing.
 */
export const planNow = async (userId: string): Promise<Plan> => planOf(await subscriptionOf(database(), userId), Date.now());

// What an email to an account's owner is made of, read one way for every email the app sends them
// (a take-down's, a failed payment's, a domain's 14 days'): publishing/, billing/ and domains/ queries.

/** The account's own address, the one it signs in with, or null when it has none any more. */
export const emailOf = async (userId: string): Promise<string | null> => (await getUser(database(), userId))?.email ?? null;

/** The account's page's address while the page is published, or null. */
export const liveAt = async (userId: string): Promise<string | null> => {
  const page = await getPageByUser(database(), userId);
  return page?.status === "published" ? page.handle : null;
};

/** The app's own origin, or null without sign-in (a configuration that is wrong is said where sign-in reads it, auth/server.ts). */
export function appOrigin(): string | null {
  try { return authConfig()?.siteOrigin ?? null; } catch { return null; }
}

/** The two queries a sign-in needs, on this server's database. */
export const profileQueries = (): ProfileQueries => {
  const on = database();
  return { getUser: (id) => getUser(on, id), createUser: (input) => createUser(on, input) };
};
