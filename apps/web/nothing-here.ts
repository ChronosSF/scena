// An address that has something, but not for whoever asks, answered as an address with nothing at it
// is, whole: /admin to anyone but the admin, and the nightly job's to anyone but its scheduler. The
// proxy says which requests those are (proxy.ts), by a header on the request; the rewrites here, which
// Next.js applies after the proxy (next.config.ts), send them where nothing is. The proxy does not
// send them there itself: a rewrite of its own is named in the response (x-middleware-rewrite).
// docs/adr/0016-abuse-controls.md, "What issue 116 adds"

import type { NextConfig } from "next";

/** The proxy's word on a request, and no one else's: the address has nothing for whoever asks. */
export const NOT_FOR_THEM = "x-scena-not-for-them";

/** An address none of the app's routes answers. */
const NOTHING = "/nothing-here";

export const rewrites = async () => ({
  // before the app's routes are looked at, and at those two addresses alone: the proxy, which takes the
  // header off a request that arrives with it, is not in front of the typefaces' files or the icon.
  // The sources name no parameter, which would be in the page.
  beforeFiles: [{ source: "/(admin|nightly)", has: [{ type: "header", key: NOT_FOR_THEM, value: "1" }], destination: NOTHING }],
  // the app's icon, for who asks without a page's <link>, which names icon.svg: that file's own route
  // answers, with its type and its caching. Next.js tries this before the fallback, which would send
  // the address where nothing is.
  afterFiles: [{ source: "/favicon.ico", destination: "/icon.svg" }],
  // and every address no route answers, the build's files apart: a request for a page's data (RSC) is
  // told in a header where it was rewritten to, so those not for whoever asks are told what these are
  fallback: [{ source: "/((?!_next/).*)", destination: NOTHING }],
}) satisfies Awaited<ReturnType<NonNullable<NextConfig["rewrites"]>>>;
