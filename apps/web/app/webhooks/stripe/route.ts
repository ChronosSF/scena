// POST /webhooks/stripe: Stripe's events (billing/webhook.ts, which has the order of what is checked
// and answered; docs/adr/0022-webhooks.md). No session guards it and no browser uses it: anyone may
// ask, and only a request Stripe signed does anything. The body is read here as bytes, at most
// BODY_MAX of them, before anything parses it, since the signature is of the bytes as Stripe sent
// them; a longer one is refused unread (413). What waits until the answer has gone (the email when a
// renewal's payment fails, a page's "Made with Scena" put back when Pro ends) is run by `after`. Every
// other method is Next.js's 405. The proxy in front (proxy.ts) sets no cookie for it, there being none
// to renew, and its policy's header is nothing to a request no browser makes.

import { after } from "next/server";
import { eventQueries } from "../../../billing/queries.ts";
import { BODY_MAX, received } from "../../../billing/webhook.ts";
import { followPlanFor } from "../../../publishing/decide.ts";
import { publishingQueries } from "../../../publishing/queries.ts";

/** How long a request may run where it is hosted, in seconds: Stripe asked a few times, each in a few seconds (publishing/outside.ts, WAIT_MS), then, after the answer, an email or a page rendered and uploaded. */
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const body = await bytesOf(request);
  if (!body) return new Response(null, { status: 413 });
  const p = publishingQueries();
  const lineBack = async (userId: string) => { const page = await p.pageOf(userId); if (page) await followPlanFor(p, userId, page.id); };
  const answered = await received(eventQueries(lineBack), request.headers.get("stripe-signature"), body);
  if (answered.after) after(answered.after);
  return new Response(null, { status: answered.status });
}

/** The body as received, BODY_MAX bytes at most; null for a longer one, read no further than that. */
async function bytesOf(request: Request): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.byteLength;
    if (size > BODY_MAX) { await reader.cancel(); return null; }
    parts.push(value);
  }
}
