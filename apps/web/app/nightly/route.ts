// GET /nightly: the nightly job (publishing/takedown.ts), which Vercel's Cron asks for once a night
// with the project's cron secret as a bearer token (publishing/job.ts; the deploy sets both up,
// docs/adr/0016-abuse-controls.md). Anyone else, and any other method, gets what an address with
// nothing at it gets: the proxy sends them to the app's own page for one (proxy.ts), and this asks
// again, first, whatever is in front of it. First, Pro's ends that only the clock brings
// (billing/nightly.ts; docs/adr/0022-webhooks.md): recorded, a page's "Made with Scena" given back
// where its account is no longer on Pro, Stripe read again first for a row that may only be late
// (where publishing is set up), and the ids of Stripe's events
// handled long ago removed, within the links' share of the run; then the owners' own domains
// (domains/domains.ts, domainsNightly; docs/adr/0023-domains.md): the hostnames let go deleted at
// Cloudflare where a request could not, each connected domain's 14 days begun, cleared or over (the
// plan read through the same door), what Cloudflare says of it read, and the holds over removed, in
// that share too. A run that comes twice, or sooner
// than a day after the last, does nothing twice: the links it asks about are only the pages due (packages/db,
// pagesToCheck). After the links and the addresses, with the time they leave, the deletions that
// stopped after their transaction are finished, and the holds of deleted accounts' addresses that
// are over and the turns that count no more for a limit (packages/db, limits.ts) are removed
// (account/delete.ts, finishDeletions; docs/adr/0017-legal-and-privacy.md),
// whatever came of the links: on a server with no publishing too, and after a links' part that
// stopped, since neither needs publishing. Third, with the time left and whatever came of the other
// two, each day's counts not yet kept are read from Analytics Engine into the database
// (stats/rollup.ts, countDays; docs/adr/0018-nightly-rollup.md), which a day counted again leaves as
// they were. The links' part starts pages only during its share of the run (NIGHTLY.linksMs, 150 s),
// since every live page is due each night and it would otherwise take the whole run once there are
// more than one run reaches; the deletions and the counts start work until the run's own mark
// (NIGHTLY.startMs, 270 s). Then, with what time the others leave, the emails of an account's first
// days: a welcome the email service did not take, sent again in the account's first day, and the two
// reminders to publish, SENT_A_NIGHT at most (onboard/emails.ts, remind;
// docs/adr/0026-onboarding-emails.md). Last, Gate 1's one question, asked by
// email of each account whose page has been online for 30 days, once, ASKED_A_NIGHT at most
// (gate/question.ts, askQuestions; docs/adr/0024-gate-numbers.md). Neither, on a server with no email
// service or no address of its own for the link, which the log says, and why. And after them all, the live
// pages this server would render otherwise than they are, rendered again, and the files of those rendered
// again before removed (publishing/again.ts; docs/adr/0014-publish-pipeline.md): last, since a page of an
// older render is a good page still, and nothing else has to wait for it. What any part could
// not reach waits, said as `waiting` in the answer and the log. Its answer is the run's numbers, which go to the server's log too; it names no page,
// link, address or account. A part that could not run or stopped makes it answer an error (503 for
// no publishing or no counting, 500 for a stop), after the others have run.
//
// With `?day=YYYY-MM-DD`, from the same scheduler with the same secret (the founder by hand, say),
// it counts that day alone, again whether or not it was, and answers its numbers: a day that has
// been over for two hours and is among those a run may count (stats/rollup.ts, dayNamed); any other
// is a 400. With `?render`, likewise, it renders the live pages again and does nothing else, with the
// whole run's time: for a change that cannot wait for the night, asked again, five minutes after the
// last, until nothing waits.

import { notFound } from "next/navigation";
import { finishDeletions, type Finished } from "../../account/delete.ts";
import { finishingQueries } from "../../account/queries.ts";
import { planReadWithEnd, plansNightly, type PlansRun } from "../../billing/nightly.ts";
import { plansQueries } from "../../billing/queries.ts";
import { domainsNightly, type DomainsRun } from "../../domains/domains.ts";
import { domainsNightlyQueries } from "../../domains/queries.ts";
import { whatFailed } from "../../drafts/save.ts";
import { askQueries } from "../../gate/queries.ts";
import { askQuestions, type AskedRun } from "../../gate/question.ts";
import { remind, type RemindedRun } from "../../onboard/emails.ts";
import { remindQueries } from "../../onboard/queries.ts";
import { renderAgain, type AgainRun } from "../../publishing/again.ts";
import { followPlanFor } from "../../publishing/decide.ts";
import { mayRun } from "../../publishing/job.ts";
import type { Outside } from "../../publishing/outside.ts";
import { againQueries, takeDownQueries } from "../../publishing/queries.ts";
import { NIGHTLY, nightly, type NightlyRun } from "../../publishing/takedown.ts";
import { countQueries } from "../../stats/queries.ts";
import { countDays, dayNamed, type Counted } from "../../stats/rollup.ts";

/** The run's limit, in seconds: takedown.ts, NIGHTLY.seconds, which a test holds this to (Next.js reads it as written). */
export const maxDuration = 300;

const NO_COUNTING = "nightly: counting is not set up on this server, so no day was counted";
const countsSaid = (c: Counted) => `days counted ${c.days}, still waiting ${c.waiting}`;
const NO_PUBLISHING = "nightly: publishing is not set up on this server, so no link was checked and no page followed";
const againSaid = (r: AgainRun) => `pages rendered again ${r.rendered}, could not be ${r.failed}, still waiting ${r.waiting}, replaced files removed ${r.removed}`;
/** The live pages this server would render otherwise, rendered again; null when that stopped, the reason in the log. */
const rendersAgain = (outside: Outside, inTime: () => boolean): Promise<AgainRun | null> => renderAgain(againQueries(), outside, inTime).catch((e: unknown) => {
  console.error(`nightly: the live pages could not be rendered again: ${whatFailed(e)}`);
  return null;
});

export async function GET(request: Request): Promise<Response> {
  // first, and before anything else is read or asked
  if (!mayRun(request)) notFound();
  // one clock for the run: the links' part starts pages until its share is up, the others until the run's time is
  const started = Date.now(), inTime = () => Date.now() - started < NIGHTLY.startMs, linksInTime = () => Date.now() - started < NIGHTLY.linksMs;
  const took = () => `in ${((Date.now() - started) / 1000).toFixed(1)} s`;
  const params = new URL(request.url).searchParams, asked = params.get("day");
  const c = countQueries();
  if (asked !== null) {
    if (!c.ask) { console.error(NO_COUNTING); return new Response(null, { status: 503 }); }
    // the run's own string for the day, never the request's, in the query and the log
    const day = dayNamed(asked, c.now());
    if (day === null) { console.error("nightly: the day named is not one that can be counted"); return new Response(null, { status: 400 }); }
    try {
      const counts = await countDays(c, c.ask, inTime, day);
      console.log(`nightly: the day named, ${day}: ${countsSaid(counts)}; ${took()}`);
      return Response.json({ counts });
    } catch (e) {
      console.error(`nightly: the counts could not be made: ${whatFailed(e)}`);
      return new Response(null, { status: 500 });
    }
  }

  const q = takeDownQueries();
  if (params.has("render")) {
    if (!q.outside) { console.error(NO_PUBLISHING); return new Response(null, { status: 503 }); }
    const renders = await rendersAgain(q.outside, inTime);
    if (!renders) return new Response(null, { status: 500 });
    console.log(`nightly: the live pages alone: ${againSaid(renders)}; ${took()}`);
    return Response.json({ renders });
  }
  let plans: PlansRun | null = null;
  const pq = plansQueries(q.outside ? (userId, pageId) => followPlanFor(q, userId, pageId) : null);
  try {
    plans = await plansNightly(pq, linksInTime);
  } catch (e) {
    console.error(`nightly: Pro's ends could not be gone through: ${whatFailed(e)}`);
  }
  // the domains, after Pro's ends and through the same door to Stripe, with when Pro ended (billing/nightly.ts, planReadWithEnd)
  let domains: DomainsRun | null = null;
  try {
    domains = await domainsNightly(domainsNightlyQueries((userId) => planReadWithEnd(pq, userId)), linksInTime);
  } catch (e) {
    console.error(`nightly: the domains could not be gone through: ${whatFailed(e)}`);
  }
  let run: NightlyRun | null = null;
  if (!q.outside) console.error(NO_PUBLISHING);
  else {
    try {
      run = await nightly(q, q.outside, linksInTime);
    } catch (e) {
      console.error(`nightly: the run stopped: ${whatFailed(e)}`);
    }
  }
  let deletions: Finished | null = null;
  try {
    deletions = await finishDeletions(finishingQueries(), inTime);
  } catch (e) {
    console.error(`nightly: the deletions could not be finished: ${whatFailed(e)}`);
  }
  let counts: Counted | null = null;
  if (!c.ask) console.error(NO_COUNTING);
  else {
    try {
      counts = await countDays(c, c.ask, inTime);
    } catch (e) {
      console.error(`nightly: the counts could not be made: ${whatFailed(e)}`);
    }
  }
  // the emails of an account's first days: a welcome the service did not take, and the reminders, with
  // the time the others leave (its own SENT_A_NIGHT at most); what it does not reach waits for the next night
  let emails: RemindedRun | null = null;
  const rq = remindQueries();
  if ("why" in rq) console.warn(`nightly: ${rq.why}, so no reminder was sent`);
  else {
    try {
      emails = await remind(rq.q, inTime);
    } catch (e) {
      console.error(`nightly: no reminder could be sent: ${whatFailed(e)}`);
    }
  }
  // the one question, last: what it does not reach in time waits for the next night
  let questions: AskedRun | null = null;
  const aq = askQueries();
  if ("why" in aq) console.warn(`nightly: ${aq.why}, so nobody was asked the question`);
  else {
    try {
      questions = await askQuestions(aq.q, inTime);
    } catch (e) {
      console.error(`nightly: nobody could be asked the question: ${whatFailed(e)}`);
    }
  }
  // the live pages rendered again, after everything else
  const renders = q.outside && await rendersAgain(q.outside, inTime);
  const said = [
    plans && `Pro ended by the clock ${plans.lapsed}, lines given back ${plans.lines}, still waiting ${plans.waiting}, events forgotten ${plans.forgotten}`,
    domains && `domains read ${domains.read}, 14 days begun ${domains.ending}, kept ${domains.kept}, disconnected ${domains.disconnected}, deleted at Cloudflare ${domains.dropped}, holds ended ${domains.holdsEnded}, still waiting ${domains.waiting}`,
    run && `checked ${run.checked}, taken down ${run.takenDown}, could not be checked ${run.unchecked}, followed ${run.followed}, still waiting ${run.waiting}`,
    deletions && `deletions finished ${deletions.finished}, still waiting ${deletions.waiting}, holds ended ${deletions.holdsEnded}`,
    counts && countsSaid(counts),
    emails && `welcomes sent again ${emails.welcomed}, reminders sent ${emails.reminded}, not taken by the email service ${emails.failed}, still waiting ${emails.waiting}`,
    questions && `asked the question ${questions.asked}, not taken by the email service ${questions.failed}, still waiting ${questions.waiting}`,
    renders && againSaid(renders),
  ].filter(Boolean);
  if (said.length) console.log(`nightly: ${said.join("; ")}; ${took()}`);
  if (!q.outside || !c.ask) return new Response(null, { status: 503 });
  if (!plans || !domains || !run || !deletions || !counts || !renders || ("q" in rq && !emails) || ("q" in aq && !questions)) return new Response(null, { status: 500 });
  return Response.json({ ...run, plans, domains, deletions, counts, emails, questions, renders });
}

/** Every other method: nothing here. */
function nothingHere(): never {
  notFound();
}
export { nothingHere as DELETE, nothingHere as HEAD, nothingHere as OPTIONS, nothingHere as PATCH, nothingHere as POST, nothingHere as PUT };
