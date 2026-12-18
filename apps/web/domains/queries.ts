// A domain's queries as this server has them: the session, the database's own (packages/db,
// domains.ts), the edge's pointers and email as publishing has them set up, Cloudflare's custom
// hostnames as domains are (publishing/env.ts), and Scena's own names. Here, and not in actions.ts,
// which as a "use server" file may export only actions, because the account page, Stripe's events and
// the nightly job need them too. Server code only (test/boundary.test.ts): the token is behind them.
// docs/adr/0023-domains.md

import "server-only";
import { clearDisconnectDay, connectDomain, connectedDomains, domainNamed, domainsOf, domainsToForget, endDomainHolds, forgotAtCloudflare, getPageById, getPageByUser, noteDomainSeen, releaseDomain, setDisconnectDay, takePublishTurn } from "@scena/db";
import { publicUrl } from "@scena/scene";
import { database, emailOf, liveAt, planNow } from "../auth/db.ts";
import { appOrigin } from "../auth/env.ts";
import { whoIsAsking } from "../auth/server.ts";
import { emailing, domainsSetUp, publishingOutside } from "../publishing/env.ts";
import type { DomainQueries, FollowQueries, NightlyQueries } from "./domains.ts";

/** Scena's own names: the public host pages are at (ADDRESS_PREFIX's), the app's host, and the record's target. */
function ownNames(target: string | null): string[] {
  const app = appOrigin();
  return [new URL(publicUrl("x")).hostname, ...(app ? [new URL(app).hostname] : []), ...(target ? [target] : [])];
}

export const domainQueries = (): DomainQueries => {
  const db = database(), setUp = domainsSetUp();
  return {
    who: whoIsAsking,
    plan: planNow,
    pageOf: (id) => getPageByUser(db, id),
    pageById: (id) => getPageById(db, id),
    named: (hostname) => domainNamed(db, hostname),
    rows: (pageId) => domainsOf(db, pageId),
    connect: (input, tell) => connectDomain(db, input, tell),
    seen: (seen) => noteDomainSeen(db, seen),
    release: (input, tell) => releaseDomain(db, input, tell),
    forgot: (hostname, id) => forgotAtCloudflare(db, hostname, id),
    turn: (id) => takePublishTurn(db, id),
    outside: publishingOutside(),
    cloudflare: setUp?.api ?? null,
    own: ownNames(setUp?.target ?? null),
    now: () => Date.now(),
  };
};

/** For what follows the plan for a domain (Stripe's events, the nightly job): the day's two writes, and the email's makings. */
export const followQueries = (): FollowQueries => {
  const db = database();
  return {
    ends: (userId, at) => setDisconnectDay(db, userId, at),
    keeps: (userId) => clearDisconnectDay(db, userId),
    emailOf,
    liveAt,
    mail: emailing(),
    site: appOrigin(),
    now: () => Date.now(),
  };
};

/** For the nightly job's part: the domain's queries, what follows the plan, and the plan read through Pro's own door, with when Pro ended (`planReadWithEnd`, billing/nightly.ts). */
export const domainsNightlyQueries = (planRead: NightlyQueries["planRead"]): NightlyQueries => {
  const db = database();
  return {
    ...domainQueries(),
    ...followQueries(),
    connected: () => connectedDomains(db),
    toForget: () => domainsToForget(db),
    endHolds: () => endDomainHolds(db),
    planRead,
  };
};
