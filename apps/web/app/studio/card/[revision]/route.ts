// GET /studio/card/<revision>: the picture in "Your page is live" (sheet AH, item 24), the link
// preview image of the signed-in account's own page as a publish drew it and R2 keeps it, byte for
// byte, from this origin, so that the app's policy names no other one for images. Only the
// session's own page's live revision; anything else, nobody signed in included, is the app's
// ordinary "nothing here", the same for every reason (publishing/decide.ts, liveCardFor). The
// proxy runs in front of it as in front of any request that needs the session, and may renew it.
// docs/adr/0015-link-preview-image.md
import { notFound } from "next/navigation";
import { LIVE_CARD_HEADERS, liveCardFor } from "../../../../publishing/decide.ts";
import { publishingQueries } from "../../../../publishing/queries.ts";

export async function GET(_request: Request, { params }: { params: Promise<{ revision: string }> }): Promise<Response> {
  const png = await liveCardFor(publishingQueries(), (await params).revision);
  if (!png) notFound();
  return new Response(png, { headers: LIVE_CARD_HEADERS });
}
