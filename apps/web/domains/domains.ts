// A domain of the owner's own for their page (item 22, issue 38; sheet AF): connecting it, reading
// what Cloudflare says of it, letting it go, and the 14 days after Pro. This file is given who is
// asking, the queries of @scena/db, the edge's pointers and Cloudflare's custom hostnames rather than
// a session, a database and the network, so that each rule, and each place it can stop, is tested
// without them (test/domains.test.ts), as publishing/decide.ts is. docs/adr/0023-domains.md has the
// decisions; in short:
//
// - **Connecting** is the signed-in account's alone, for its page, which has an address, on Pro as
//   the server reads it (auth/db.ts, planNow; nothing a browser sends says so). What was typed is
//   held to a domain name first (name.ts); a name another page has, or held, is refused before
//   Cloudflare is asked; then a publish turn (packages/db, takePublishTurn: every request that makes
//   a hostname at Cloudflare counts); then Cloudflare, asked first for a hostname of that name (a
//   create whose answer was lost, pressed again, makes no second one) and asked to make one only when
//   it has none; then the database's transaction, which writes the row and points the page at it and
//   tells the edge, the domain's pointer among the page's (publishing/edge.ts, pointersOf).
// - **What the section shows** is what Cloudflare last said (shown.ts), read again as the account
//   page renders and every WATCH_MS while it is open (a live domain only once LIVE_READ_MS have
//   passed since it was read), by "Check now" (a PATCH, which asks Cloudflare to validate at once),
//   and by the nightly job; never twice for a row within CHECKED_WITHIN_MS, however often it is
//   asked, so that no account can spend the API's allowance by reloading.
// - **Letting go** (letGo), by "Remove domain", by the nightly job 14 days after Pro ended, and (its
//   last step) by the account's deletion: the row held and the page's pointer at it forgotten, in one
//   transaction; then the hostname deleted at Cloudflare and its id forgotten. Each step can be asked
//   for again; a deletion at Cloudflare that fails is the nightly job's (dropAtCloudflare).
// - **When Pro ends** (domainFollows), the day the domain is disconnected is set once, KEPT_DAYS
//   after Pro ended (the seven days' end when they ran out by the clock, the day "Your plan" names;
//   otherwise the moment of the write: account/plan.ts, proEndedAt), by whichever finds the account
//   Free first (Stripe's event, billing/webhook.ts, or the nightly job through the door that reads
//   Stripe again, billing/nightly.ts), the email sent by the write that set it, for a domain live; and
//   cleared once the account is on Pro again.

import type { AtTheEdge, Domain, Page, Result, TellEdge } from "@scena/db";
import { explained, seenAs } from "@scena/db";
import { hostKey } from "@scena/edge/contract";
import type { Plan } from "../account/plan.ts";
import { field } from "../auth/sign-in-state.ts";
import { domainEndsEmail } from "../billing/messages.ts";
import { whatFailed, type Asking } from "../drafts/save.ts";
import { told } from "../publishing/edge.ts";
import type { Mailer, Outside } from "../publishing/outside.ts";
import { DAY_MS } from "../stats/analytics.ts";
import { TYPED_MAX, type ConnectState, type RemoveState } from "./answer.ts";
import type { CustomHostname, CustomHostnames } from "./cloudflare.ts";
import { DOMAIN, KEPT_DAYS } from "./messages.ts";
import { domainIn } from "./name.ts";
import { domainShown, type DomainShown } from "./shown.ts";

/** How recently a row may have been read for no request to go to Cloudflare for it: a reload, two tabs or a pressed button within it show what was last seen. */
export const CHECKED_WITHIN_MS = 5000;
/** How long a live domain is shown as last read when the account page renders, before Cloudflare is asked again (domainFor); "Check now" and the nightly job ask whenever they come. */
export const LIVE_READ_MS = 3_600_000;

/** What the decisions need. */
export interface DomainQueries {
  /** Who is asking, from the session (auth/server.ts, whoIsAsking). */
  who(): Promise<Asking>;
  /** The account's plan now (auth/db.ts, planNow). */
  plan(userId: string): Promise<Plan>;
  /** The person's page (packages/db, getPageByUser). */
  pageOf(userId: string): Promise<Page | null>;
  /** A page by its id, whoever's (packages/db, getPageById): the nightly job's. */
  pageById(pageId: string): Promise<AtTheEdge | null>;
  /** A name's row (packages/db, domainNamed). */
  named(hostname: string): Promise<Domain | null>;
  /** The page's rows (packages/db, domainsOf). */
  rows(pageId: string): Promise<Domain[]>;
  connect(input: { pageId: string; userId: string; hostname: string; at: { cloudflareId: string; status: string | null; sslStatus: string | null } }, tell: TellEdge): Promise<Result<{ domain: Domain }>>;
  /** What Cloudflare said, kept (packages/db, noteDomainSeen); `renewed`, the id of the hostname made or found in place of one gone. */
  seen(seen: { hostname: string; cloudflareId: string; status: string | null; sslStatus: string | null; renewed?: string }): Promise<Domain | null>;
  release(input: { pageId: string; userId: string | null; hostname: string }, tell: TellEdge): Promise<Result<{ changed: boolean }>>;
  /** The hostname deleted at Cloudflare: its id off the held row (packages/db, forgotAtCloudflare). */
  forgot(hostname: string, cloudflareId: string): Promise<void>;
  /** A publish turn (packages/db, takePublishTurn). */
  turn(userId: string): Promise<boolean>;
  /** The edge's pointers (publishing/outside.ts), or null where publishing is not set up. */
  outside: Pick<Outside, "point" | "forget"> | null;
  /** Cloudflare's custom hostnames (cloudflare.ts), or null where domains are not set up (publishing/config.ts, readDomainsConfig). */
  cloudflare: CustomHostnames | null;
  /** Scena's own names, none of which, nor anything under one, an owner may connect: the public host, the app's host, the record's target. */
  own: readonly string[];
  now(): number;
}

/** Whether a row was read so lately that Cloudflare is not asked again for it. */
const fresh = (row: Domain, now: number) => row.checkedAt !== null && now - row.checkedAt.getTime() < CHECKED_WITHIN_MS;

/** A word of Cloudflare's no reading names (packages/db, explained), said in the log: it is taken as waiting. */
function sayUnexplained(h: CustomHostname): void {
  if (h.status !== null && !explained(h.status)) console.error(`domains: Cloudflare said "${h.status}" of a hostname, a word its pages do not explain, which is read as waiting`);
}

/**
 * "Connect" (the section's form): the domain connected, or the field's problem. "signed-out" for no
 * one; "done" when it is connected, or nothing is to be done (a request on Free, which has no field,
 * or for a page that has a domain): the account page shows what is so.
 */
export async function connectFor(q: DomainQueries, form: FormData): Promise<"done" | "signed-out" | ConnectState> {
  const asking = await q.who();
  const typed = field(form, "domain").slice(0, TYPED_MAX);
  const problem = (text: string): ConnectState => ({ problem: text, typed });
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : problem(DOMAIN.failed);
  const userId = asking.account.id;
  // the name first: nothing is asked of anyone about something that is no domain name
  const read = domainIn(typed, q.own);
  if (!read.ok) return problem(read.why === "ours" ? DOMAIN.ours : DOMAIN.invalid);
  const hostname = read.hostname, outside = q.outside, cloudflare = q.cloudflare;
  if (!outside || !cloudflare) { console.error("domains: a domain was asked for, and domains are not set up on this server"); return problem(DOMAIN.failed); }
  try {
    if ((await q.plan(userId)) !== "pro") { console.error("domains: a domain was asked for by an account that is not on Pro, and refused"); return "done"; }
    const page = await q.pageOf(userId);
    if (!page?.handle || page.domain !== null) return "done";
    const had = await q.named(hostname);
    if (had && had.pageId !== page.id && (had.heldUntil === null || had.heldUntil.getTime() > q.now())) return problem(DOMAIN.taken);
    if (!(await q.turn(userId))) { console.error("domains: a domain was asked for by an account with no publish turn left"); return problem(DOMAIN.failed); }
    // one of that name already, made by a press whose answer was lost: that one; otherwise a new one
    let at = await cloudflare.find(hostname);
    if (!at) {
      const made = await cloudflare.create(hostname);
      if (!made.ok) {
        if (made.why === "taken") return problem(DOMAIN.taken);
        if (made.why === "refused") { console.error(`domains: Cloudflare refused a name the rule took: ${made.said}`); return problem(DOMAIN.invalid); }
        console.error(`domains: the domain was not connected: ${made.why === "quota" ? "the zone's custom hostnames are all used: " : ""}${made.said}`);
        return problem(DOMAIN.failed);
      }
      at = made.made;
    }
    sayUnexplained(at);
    const done = await told(q.pageOf, userId, outside, (tell) => q.connect({ pageId: page.id, userId, hostname, at: { cloudflareId: at.id, status: at.status, sslStatus: at.ssl } }, tell));
    if (done.ok || done.reason === "exists") return "done";
    if (done.reason === "taken") return problem(DOMAIN.taken);
    console.error(`domains: the domain was not connected (${done.reason}): ${done.problems.join("; ")}`);
    return problem(DOMAIN.failed);
  } catch (e) {
    console.error(`domains: the domain was not connected: ${whatFailed(e)}`);
    return problem(DOMAIN.failed);
  }
}

/**
 * What Cloudflare says of a connected domain now, kept, and the row as it is after: asked by the
 * account page as it renders and while it is open, and by the nightly job; `again`, "Check now", a
 * PATCH that asks Cloudflare to validate at once, and for a hostname Cloudflare no longer has (a name
 * moved away for a week, Cloudflare's pages say, is deleted there) one made or found again. Not asked
 * within CHECKED_WITHIN_MS of the last read, unless `soon` (a "Check now" that paid for it with a
 * publish turn, checkFor). Cloudflare not answering: the row as it was, the reason in the log.
 */
export async function seenNow(q: Pick<DomainQueries, "cloudflare" | "seen" | "now">, row: Domain, again = false, soon = false): Promise<Domain> {
  const cloudflare = q.cloudflare;
  if (!cloudflare || row.heldUntil !== null || row.cloudflareId === null || (!soon && fresh(row, q.now()))) return row;
  try {
    let h = again ? await cloudflare.again(row.cloudflareId) : await cloudflare.read(row.cloudflareId);
    // none of that id: deleted at Cloudflare; "Check now" finds or makes one again, as a connect does
    if (!h && again) h = (await cloudflare.find(row.hostname)) ?? (await cloudflare.create(row.hostname).then((m) => (m.ok ? m.made : null)));
    if (h) sayUnexplained(h);
    const said = h ?? { id: row.cloudflareId, status: "deleted", ssl: null };
    return (await q.seen({ hostname: row.hostname, cloudflareId: row.cloudflareId, status: said.status, sslStatus: said.ssl, ...(said.id !== row.cloudflareId ? { renewed: said.id } : {}) })) ?? row;
  } catch (e) {
    console.error(`domains: Cloudflare could not be asked about a domain, which shows what it last said: ${whatFailed(e)}`);
    return row;
  }
}

/**
 * The account page's section for the page (shown.ts), its connected domain read again from Cloudflare
 * first (seenNow) while it is not live; a live one only once LIVE_READ_MS have passed since it was
 * last read, nothing on the page changing while it stays live, and the nightly job reading it too.
 */
export async function domainFor(q: Pick<DomainQueries, "rows" | "cloudflare" | "seen" | "now">, pageId: string, plan: { pro: boolean; owing: boolean }): Promise<DomainShown | null> {
  const now = q.now();
  const liveLately = (r: Domain) => seenAs(r.status, r.sslStatus) === "live" && r.checkedAt !== null && now - r.checkedAt.getTime() < LIVE_READ_MS;
  const rows = await Promise.all((await q.rows(pageId)).map((r) => (r.heldUntil === null && !liveLately(r) ? seenNow(q, r) : r)));
  return domainShown(rows, plan, q.now());
}

/** The connected domain of the asking account's page, and the page: null for no one, no page or no domain. */
async function theirs(q: DomainQueries): Promise<{ userId: string; page: Page; row: Domain } | "signed-out" | null> {
  const asking = await q.who();
  if (!asking.ok) return asking.reason === "signed-out" ? "signed-out" : null;
  const page = await q.pageOf(asking.account.id);
  const row = page?.domain ? await q.named(page.domain) : null;
  return page && row && row.pageId === page.id && row.heldUntil === null ? { userId: asking.account.id, page, row } : null;
}

/**
 * "Check now": Cloudflare asked to validate the asking account's domain at once, and what it says
 * kept. A press within CHECKED_WITHIN_MS of the last read (the page's own, or another press) asks
 * Cloudflare all the same, at the price of a publish turn, so that a person who presses as the page
 * has just looked is answered, and a script that presses on and on is held to publishing's limit.
 * Whatever comes of it, the account page shows what is so.
 */
export async function checkFor(q: DomainQueries): Promise<"done" | "signed-out"> {
  try {
    const t = await theirs(q);
    if (t === "signed-out") return t;
    if (t) await seenNow(q, t.row, true, fresh(t.row, q.now()) && (await q.turn(t.userId)));
  } catch (e) {
    console.error(`domains: the domain could not be checked: ${whatFailed(e)}`);
  }
  return "done";
}

/**
 * Lets a page's domain go (letGo's two steps): first the row held and the page's pointer at the
 * domain forgotten, in the transaction that locks the page (packages/db, releaseDomain), the edge told
 * again what the database says if it throws (publishing/edge.ts, told); then the hostname deleted at
 * Cloudflare (dropAtCloudflare), which the nightly job does where it fails. By its owner (`userId`), or
 * by the nightly job (`userId` null), which the database lets go only once its day has come. Answers
 * whether the database let it go (false: let go already, or its day not come).
 */
export async function letGo(q: Pick<DomainQueries, "release" | "pageOf" | "pageById" | "outside" | "cloudflare" | "forgot">, input: { pageId: string; userId: string | null; hostname: string; cloudflareId: string | null }): Promise<boolean> {
  const outside = q.outside;
  if (!outside) throw new Error("publishing is not set up on this server, so the domain's pointer cannot be forgotten");
  const findAgain = input.userId === null ? q.pageById : q.pageOf;
  const done = await told(findAgain, input.userId ?? input.pageId, outside, (tell) => q.release(input, async (page) => {
    // the domain's pointer, whenever the page as written does not point at it: asked again, again
    if (page.domain !== input.hostname) await outside.forget(hostKey(input.hostname));
    await tell(page);
  }));
  if (!done.ok) throw new Error(`the domain was not let go (${done.reason}): ${done.problems.join("; ")}`);
  if (done.changed && input.cloudflareId) await dropAtCloudflare(q, [{ hostname: input.hostname, cloudflareId: input.cloudflareId }]);
  return done.changed;
}

/**
 * Each hostname deleted at Cloudflare and its id forgotten, a failure logged and left for the nightly
 * job: answers how many are left. Within `inTime` (the nightly job's share of its run, each request
 * waiting up to WAIT_MS.cloudflare): those not asked once it is over are left too.
 */
export async function dropAtCloudflare(q: Pick<DomainQueries, "cloudflare" | "forgot">, rows: readonly { hostname: string; cloudflareId: string }[], inTime: () => boolean = () => true): Promise<number> {
  let left = 0;
  for (const [i, row] of rows.entries()) {
    if (!inTime()) return left + rows.length - i;
    try {
      if (!q.cloudflare) throw new Error("domains are not set up on this server");
      await q.cloudflare.remove(row.cloudflareId);
      await q.forgot(row.hostname, row.cloudflareId);
    } catch (e) {
      left++;
      console.error(`domains: a hostname let go is still at Cloudflare, and the nightly job deletes it: ${whatFailed(e)}`);
    }
  }
  return left;
}

/** "Remove domain", asked once more and pressed: the domain let go (letGo), or the problem. Nothing sent names the domain: it is the page's. */
export async function removeFor(q: DomainQueries): Promise<"done" | "signed-out" | RemoveState> {
  try {
    const t = await theirs(q);
    if (t === "signed-out") return t;
    if (t) await letGo(q, { pageId: t.page.id, userId: t.userId, hostname: t.row.hostname, cloudflareId: t.row.cloudflareId });
    return "done";
  } catch (e) {
    console.error(`domains: the domain was not removed: ${whatFailed(e)}`);
    return { problem: DOMAIN.removeFailed };
  }
}

/** What the 14 days need beyond the database's two writes: the email's makings. */
export interface FollowQueries {
  /** Sets the day once (packages/db, setDisconnectDay): the row when this write set it. */
  ends(userId: string, at: Date): Promise<Domain | null>;
  /** Clears the day (packages/db, clearDisconnectDay). */
  keeps(userId: string): Promise<boolean>;
  /** The account's own address, or null when it has none any more. */
  emailOf(userId: string): Promise<string | null>;
  /** The account's page's address while the page is published, or null. */
  liveAt(userId: string): Promise<string | null>;
  mail: Mailer;
  /** The app's own origin, where /pro is, or null without sign-in. */
  site: string | null;
  now(): number;
}

/**
 * What follows the account's plan for its domain, asked by whoever found the plan (Stripe's event,
 * the nightly job), with when Pro ended (`ended`: account/plan.ts, proEndedAt): on Free, the day it is
 * disconnected set KEPT_DAYS from then, once, and by the write that set it the email
 * (billing/messages.ts, domainEndsEmail) to the account's own address, for a domain live as last
 * seen, best effort and logged without the address; on Pro, the day cleared. A day that would be gone
 * already (no write found the account Free for KEPT_DAYS) is counted from now instead, so that the
 * email never names a day past.
 */
export async function domainFollows(q: FollowQueries, userId: string, plan: Plan, ended: number): Promise<void> {
  if (plan === "pro") { await q.keeps(userId); return; }
  const now = q.now(), from = ended + KEPT_DAYS * DAY_MS > now ? ended : now;
  const set = await q.ends(userId, new Date(from + KEPT_DAYS * DAY_MS));
  if (!set || seenAs(set.status, set.sslStatus) !== "live") return;
  try {
    const to = await q.emailOf(userId);
    if (to === null) { console.error("domains: the account has no address any more, so nobody was emailed of its domain's 14 days"); return; }
    if (!q.site) throw new Error("this server has no address of its own to send the account to");
    await q.mail.send({ to, ...domainEndsEmail({ domain: set.hostname, ended: new Date(from), until: set.disconnectAt!, pro: `${q.site}/pro`, page: await q.liveAt(userId), now }) });
  } catch (e) {
    console.error(`domains: the account was not emailed of its domain's 14 days: ${whatFailed(e)}`);
  }
}

/** What the nightly job's part needs. */
export interface NightlyQueries extends Pick<DomainQueries, "release" | "pageOf" | "pageById" | "outside" | "cloudflare" | "forgot" | "seen" | "now">, FollowQueries {
  /** Every connected domain with its account (packages/db, connectedDomains). */
  connected(): Promise<(Domain & { userId: string })[]>;
  /** The held rows still at Cloudflare (packages/db, domainsToForget). */
  toForget(): Promise<{ hostname: string; cloudflareId: string }[]>;
  /** Removes the rows whose hold is over (packages/db, endDomainHolds): how many. */
  endHolds(): Promise<number>;
  /** The account's plan, through Pro's own door (billing/nightly.ts, planReadWithEnd): Stripe read again where the row may only be late; with when Pro ended, for an account on Free (account/plan.ts, proEndedAt); null when it could not be read. */
  planRead(userId: string): Promise<{ plan: Plan; ended: number } | null>;
}

/** What the part did: domains read, days set and cleared, domains disconnected, hostnames deleted at Cloudflare, holds ended, and what waits for the next run. */
export interface DomainsRun { read: number; ending: number; kept: number; disconnected: number; dropped: number; holdsEnded: number; waiting: number }

/**
 * The nightly job's part (app/nightly/route.ts), within the share of the run it is given (`inTime`):
 * the hostnames let go and still at Cloudflare deleted there; then each connected domain, the one read
 * longest ago first: its account's plan through Pro's own door, which reads Stripe again before a
 * row that only looks Free is taken for one (so that nothing is disconnected on a row that was late):
 * on Pro, the day cleared; on Free, the day set (with the email), or, once it has come, the domain
 * disconnected, as "Remove domain" lets it go, by nobody; then, for one still connected, what
 * Cloudflare says, so that "Not connected" is found without anyone looking; and last the holds that
 * are over, removed. A plan that could not be read leaves its domain for the next run.
 */
export async function domainsNightly(q: NightlyQueries, inTime: () => boolean): Promise<DomainsRun> {
  const run: DomainsRun = { read: 0, ending: 0, kept: 0, disconnected: 0, dropped: 0, holdsEnded: 0, waiting: 0 };
  const left = await q.toForget();
  const still = await dropAtCloudflare(q, left, inTime);
  run.dropped = left.length - still;
  run.waiting += still;
  const rows = await q.connected();
  for (const [i, row] of rows.entries()) {
    if (!inTime()) { run.waiting += rows.length - i; break; }
    try {
      const read = await q.planRead(row.userId);
      if (read === null) { run.waiting++; continue; }
      const plan = read.plan;
      if (plan === "pro") { if (row.disconnectAt && (await q.keeps(row.userId))) run.kept++; }
      else if (!row.disconnectAt) { await domainFollows(q, row.userId, plan, read.ended); run.ending++; }
      else if (row.disconnectAt.getTime() <= q.now()) {
        if (await letGo(q, { pageId: row.pageId!, userId: null, hostname: row.hostname, cloudflareId: row.cloudflareId })) { run.disconnected++; continue; }
      }
      await seenNow(q, row);
      run.read++;
    } catch (e) {
      run.waiting++;
      console.error(`nightly: a domain could not be gone through, and waits for the next run: ${whatFailed(e)}`);
    }
  }
  run.holdsEnded = await q.endHolds();
  return run;
}
