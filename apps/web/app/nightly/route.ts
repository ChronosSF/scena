// GET /nightly: the nightly job (publishing/takedown.ts), which Vercel's Cron asks for once a night
// with the project's cron secret as a bearer token (publishing/job.ts; the deploy sets both up,
// docs/adr/0016-abuse-controls.md). Anyone else, and any other method, gets what an address with
// nothing at it gets: the proxy sends them to the app's own page for one (proxy.ts), and this asks
// again, first, whatever is in front of it. A run that comes twice, or sooner than a day after the
// last, does nothing twice: the links it asks about are only the pages due (packages/db,
// pagesToCheck). After the links and the addresses, with the time they leave, the deletions that
// stopped after their transaction are finished, and the holds of deleted accounts' addresses that
// are over are removed (account/delete.ts, finishDeletions; docs/adr/0017-legal-and-privacy.md),
// whatever came of the links: on a server with no publishing too, and after a links' part that
// stopped, since neither needs publishing. Its answer is the run's numbers, which go to the server's
// log too; it names no page, link, address or account. A part that could not run or stopped makes it
// answer an error (503 for no publishing, 500 for a stop), after the other part has run.

import { notFound } from "next/navigation";
import { finishDeletions, type Finished } from "../../account/delete.ts";
import { finishingQueries } from "../../account/queries.ts";
import { whatFailed } from "../../drafts/save.ts";
import { mayRun } from "../../publishing/job.ts";
import { takeDownQueries } from "../../publishing/queries.ts";
import { NIGHTLY, nightly, type NightlyRun } from "../../publishing/takedown.ts";

/** The run's limit, in seconds: takedown.ts, NIGHTLY.seconds, which a test holds this to (Next.js reads it as written). */
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  // first, and before anything else is read or asked
  if (!mayRun(request)) notFound();
  const started = Date.now();
  const q = takeDownQueries();
  let run: NightlyRun | null = null;
  if (!q.outside) console.error("nightly: publishing is not set up on this server, so no link was checked and no page followed");
  else {
    try {
      run = await nightly(q, q.outside);
    } catch (e) {
      console.error(`nightly: the run stopped: ${whatFailed(e)}`);
    }
  }
  let deletions: Finished | null = null;
  try {
    deletions = await finishDeletions(finishingQueries(), () => Date.now() - started < NIGHTLY.startMs);
  } catch (e) {
    console.error(`nightly: the deletions could not be finished: ${whatFailed(e)}`);
  }
  const said = [
    run && `checked ${run.checked}, taken down ${run.takenDown}, could not be checked ${run.unchecked}, followed ${run.followed}, still waiting ${run.waiting}`,
    deletions && `deletions finished ${deletions.finished}, still waiting ${deletions.waiting}, holds ended ${deletions.holdsEnded}`,
  ].filter(Boolean);
  if (said.length) console.log(`nightly: ${said.join("; ")}; in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (!q.outside) return new Response(null, { status: 503 });
  if (!run || !deletions) return new Response(null, { status: 500 });
  return Response.json({ ...run, deletions });
}

/** Every other method: nothing here. */
function nothingHere(): never {
  notFound();
}
export { nothingHere as DELETE, nothingHere as HEAD, nothingHere as OPTIONS, nothingHere as PATCH, nothingHere as POST, nothingHere as PUT };
