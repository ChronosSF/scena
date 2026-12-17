// /emails/<key>/stop: the address a reminder's List-Unsubscribe header names (item 25, sheet AI;
// RFC 8058), under the stop page, since a page and a route cannot share an address.
//
// - POST, from a mail provider's server when its "Unsubscribe" is pressed: no session, no cookie, no
//   Origin of ours. It stops the emails as the page's press does, by the key alone, and does nothing
//   else (onboard/emails.ts, oneClick): 200 and nothing in it for every key, whether it works or not,
//   and never a redirect; 503 when the stop could not be recorded. The body is not read.
// - GET, from a mail program that opens the address as a link: the stop page for that key, which
//   reads and writes nothing; a path that is not a key, the app's "Page not found".
// The proxy in front (proxy.ts) lets both through as it does every request, and sets no cookie for a
// request that brings none. docs/adr/0026-onboarding-emails.md
import { notFound } from "next/navigation";
import { recordsSteps } from "../../../../auth/env.ts";
import { isKey } from "../../../../link-key.ts";
import { oneClick, STOP_PATH } from "../../../../onboard/emails.ts";
import { stopQueries } from "../../../../onboard/queries.ts";

type Asked = { params: Promise<{ key: string }> };

export async function POST(_: Request, { params }: Asked): Promise<Response> {
  const { key } = await params;
  // no database on this server: no key works here, and each is answered as one that does not
  return new Response(null, { status: recordsSteps() ? await oneClick(stopQueries(), key) : 200 });
}

export async function GET(_: Request, { params }: Asked): Promise<Response> {
  const { key } = await params;
  // held to the key's shape before it goes into an address
  if (!isKey(key)) notFound();
  return new Response(null, { status: 303, headers: { Location: `${STOP_PATH}/${key}` } });
}
