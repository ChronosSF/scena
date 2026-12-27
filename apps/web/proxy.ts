// Runs in front of every page: makes a nonce for the request and sends the Content Security
// Policy that names it (csp.ts). Next.js reads the nonce from the policy on the request and
// puts it on the scripts it renders, which is why every page is rendered for its request
// (app/layout.tsx).
//
// It also renews a signed-in person's session once its access token has run out
// (auth/session.ts), before the page renders: the renewed cookie goes into the request the page
// renders with and into the response. A visitor with no session cookie costs nothing here, and
// no response of this app sets a cookie for them.
//
// And two addresses are not for everyone: the nightly job's is its scheduler's alone
// (publishing/job.ts), and /admin the admin's (docs/adr/0006-sign-in.md). Any other request there is
// answered as at an address with nothing at it, whole, so that neither says it is there: said here
// by a header on the request, and done by nothing-here.ts (docs/adr/0016-abuse-controls.md). Each
// asks again itself, whatever is in front of it.
import { NextResponse, type NextRequest } from "next/server";
// the generated module alone: this file runs in front of every request, and needs one constant of the renderer
import { RUNTIME_SHA256 } from "@scena/renderer/runtime";
import { renewSession } from "./auth/session.ts";
import type { CookieJar } from "./auth/supabase.ts";
import { paymentPages } from "./billing/config.ts";
import { newNonce, policyFor } from "./csp.ts";
import { NOT_FOR_THEM } from "./nothing-here.ts";
import { JOB_PATH, mayRun } from "./publishing/job.ts";

// where a form may lead besides this origin: Stripe's pages, where this server has billing
const payments = paymentPages(process.env);

/** Whether the address has something that is not for whoever asks. */
async function notForThem(request: NextRequest): Promise<boolean> {
  const { pathname } = request.nextUrl;
  if (pathname === JOB_PATH) return !mayRun(request);
  if (pathname !== "/admin") return false;
  // loaded here, for this address alone: no other request needs the database in front of it. One
  // that could not be told (the reason in the server's log) is not the admin.
  const { whoIsAsking } = await import("./auth/server.ts");
  const asking = await whoIsAsking();
  return !(asking.ok && asking.account.profile.isAdmin);
}

export async function proxy(request: NextRequest) {
  const policy = policyFor({
    nonce: newNonce(),
    pageRuntimeSha256: RUNTIME_SHA256,
    dev: process.env.NODE_ENV === "development",
    payments,
  });

  // First, so that the request's cookies are the renewed ones when its headers are copied below.
  // A renewal that fails leaves the request as it came: the page then asks Supabase Auth itself
  // and finds no one signed in, rather than the whole app failing with it.
  let renewal: CookieJar | null = null;
  try {
    renewal = await renewSession(request);
  } catch (e) {
    console.error(`proxy: the session could not be renewed: ${(e as Error).message}`);
  }

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  // this file's word alone: one a request arrives with is taken off
  headers.delete(NOT_FOR_THEM);
  if (await notForThem(request)) headers.set(NOT_FOR_THEM, "1");
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  renewal?.applyTo(response);
  return response;
}

export const config = {
  // Everything but what is never answered with a document: the paths under _next/static/, where
  // Next.js itself answers with the file or a plain-text 404; its address for resized images; the
  // icon, at /icon.svg and at /favicon.ico (nothing-here.ts); and the typefaces' files. A typeface's
  // file is /fonts/ and one name after it, every such path the route answers itself
  // (app/fonts/[file]/route.ts), with the file or a plain-text 404. Each is written to its end: an
  // address that only begins as one of these does, or goes deeper, is the app's own 404 page, a
  // document, and gets the policy. No request is let through on what its headers say it is: one that
  // calls itself a prefetch is still answered with a document, and a document without the policy can
  // be shown. The files left out never get a cookie: a renewal happens on a document, never on a file.
  matcher: ["/((?!_next/static/|_next/image$|icon\\.svg$|favicon\\.ico$|fonts/[^/]+$).*)"],
};
