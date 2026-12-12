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
// And the nightly job's address is its scheduler's alone (publishing/job.ts): any other request
// there is answered as at an address with nothing at it, the app's own page for one, so that the
// route does not say it is there (docs/adr/0016-abuse-controls.md).
import { NextResponse, type NextRequest } from "next/server";
// the generated module alone: this file runs in front of every request, and needs one constant of the renderer
import { RUNTIME_SHA256 } from "@scena/renderer/runtime";
import { renewSession } from "./auth/session.ts";
import type { CookieJar } from "./auth/supabase.ts";
import { paymentPages } from "./billing/config.ts";
import { newNonce, policyFor } from "./csp.ts";
import { JOB_PATH, mayRun } from "./publishing/job.ts";

// where a form may lead besides this origin: Stripe's pages, where this server has billing
const payments = paymentPages(process.env);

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
  // an address under the job's that no route answers: the app's page for nothing here
  const response = request.nextUrl.pathname === JOB_PATH && !mayRun(request)
    ? NextResponse.rewrite(new URL(`${JOB_PATH}/nothing-here`, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  renewal?.applyTo(response);
  return response;
}

export const config = {
  // Everything but the files under _next/static, the icon and the typefaces' files, which are not
  // documents. A typeface's file is /fonts/ and one name after it, every such path the route
  // answers itself (app/fonts/[file]/route.ts), with the file or a plain-text 404; a deeper one is
  // the app's own 404 page, a document, and gets the policy. No request is let through on what
  // its headers say it is: one that calls itself a prefetch is still answered with a document,
  // and a document without the policy can be shown. The files left out never get a cookie: a
  // renewal happens on a document, never on a file.
  matcher: ["/((?!_next/static|_next/image|icon\\.svg|fonts/[^/]+$).*)"],
};
