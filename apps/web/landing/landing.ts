// What the landing page (app/page.tsx) asks of its request, and the tags it names itself with,
// asking Supabase Auth and the database nothing (test/boundary.test.ts holds the page's modules to
// that). Server code. docs/adr/0027-landing-page.md

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CARD } from "@scena/renderer";
import { holdsSession } from "../auth/cookie.ts";
import { authConfig } from "../auth/env.ts";
import { CARD_WORDS, LANDING } from "./messages.ts";

/**
 * Whether the request carries a session's cookie, and nothing more: the landing page asks no one
 * who is there. A cookie that has gone stale reads as signed in, and its "Open the studio" then
 * leads to a studio that offers to sign in. A server with no sign-in, or with sign-in set up
 * wrongly (said where sign-in reads it), has no one signed in.
 */
export async function cookieSaysSignedIn(): Promise<boolean> {
  let config;
  try { config = authConfig(); } catch { return false; }
  return !!config && holdsSession((await cookies()).getAll(), config.cookie);
}

/**
 * The page's tags: its name and description, and, on the app's own origin, its address, its own
 * link preview image (`image`, the file's path on that origin), Open Graph's and X's large card,
 * with the words for whoever cannot see it. The address is its canonical one too: every published
 * page's badge leads here with an address of its own (/?from=<handle>), the same page at each, and a
 * search engine is told which to keep. On a server that does not know its origin (one with no
 * sign-in, on this machine alone) there is no address to name, and those are left out. Nothing tells
 * a search engine to keep the page out: it may be indexed.
 */
export function landingMetadata(origin: string | null, image: string): Metadata {
  const words = { title: LANDING.tab, description: LANDING.description };
  if (!origin) return words;
  const url = origin + image, home = `${origin}/`;
  return {
    ...words,
    alternates: { canonical: home },
    openGraph: { ...words, type: "website", url: home, images: [{ url, type: CARD.type, width: CARD.width, height: CARD.height, alt: CARD_WORDS.alt }] },
    twitter: { card: "summary_large_image", images: [{ url, alt: CARD_WORDS.alt }] },
  };
}
