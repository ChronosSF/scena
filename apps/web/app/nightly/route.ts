// GET /nightly: the nightly job (publishing/takedown.ts), which Vercel's Cron asks for once a night
// with the project's cron secret as a bearer token (publishing/job.ts; the deploy sets both up,
// docs/adr/0016-abuse-controls.md). Anyone else, and any other method, gets what an address with
// nothing at it gets: the proxy sends them to the app's own page for one (proxy.ts), and this asks
// again, first, whatever is in front of it. A run that comes twice, or sooner than a day after the
// last, does nothing twice: the links it asks about are only the pages due (packages/db,
// pagesToCheck). Its answer is the run's numbers, which go to the server's log too; it names no
// page, link or address.

import { notFound } from "next/navigation";
import { whatFailed } from "../../drafts/save.ts";
import { mayRun } from "../../publishing/job.ts";
import { takeDownQueries } from "../../publishing/queries.ts";
import { nightly } from "../../publishing/takedown.ts";

/** The run's limit, in seconds: takedown.ts, NIGHTLY.seconds, which a test holds this to (Next.js reads it as written). */
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  // first, and before anything else is read or asked
  if (!mayRun(request)) notFound();
  const q = takeDownQueries();
  if (!q.outside) {
    console.error("nightly: publishing is not set up on this server, so no link was checked and no page followed");
    return new Response(null, { status: 503 });
  }
  const started = Date.now();
  try {
    const run = await nightly(q, q.outside);
    console.log(`nightly: checked ${run.checked}, taken down ${run.takenDown}, could not be checked ${run.unchecked}, followed ${run.followed}, still waiting ${run.waiting}, in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    return Response.json(run);
  } catch (e) {
    console.error(`nightly: the run stopped: ${whatFailed(e)}`);
    return new Response(null, { status: 500 });
  }
}

/** Every other method: nothing here. */
function nothingHere(): never {
  notFound();
}
export { nothingHere as DELETE, nothingHere as HEAD, nothingHere as OPTIONS, nothingHere as PATCH, nothingHere as POST, nothingHere as PUT };
