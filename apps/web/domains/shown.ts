// Which of sheet AF's states the account page's "Your own domain" is in (item 22; docs/adr/0023-domains.md,
// Decision 5): the one mapping, from the page's rows as Cloudflare was last heard (packages/db,
// seenAs), its account's plan and the clock, tested without a database (test/domains.test.ts).
//
// - On Pro, nothing connected: the field (`empty`).
// - Connected: what Cloudflare last said. Its record not yet found, `waiting`, and `notFound` once
//   NOT_FOUND_DAYS have passed since it was connected (no end: the record added later still brings it
//   live); found and its certificate not yet, `almost`; both, `live`; it was live and is not
//   (moved, or the hostname gone at Cloudflare), `gone`; blocked, `refused`.
// - Pro has ended and the day it is disconnected is set (the 14 days): `ending`, with the state its
//   domain is in; on Pro again, the day is no more than a row not yet written, and the state is as on Pro.
// - Disconnected by the nightly job, while the name is held: `disconnected`, "Connect again" on Pro.
// - Otherwise nothing: on Free, or a domain removed by its owner, whose hold the section does not say.

import { seenAs, type Domain } from "@scena/db";
import { DAY_MS } from "../stats/analytics.ts";
import { KEPT_DAYS, NOT_FOUND_DAYS } from "./messages.ts";
import { HANDLE_HOLD_DAYS } from "@scena/scene";

/** A connected domain's state, by what Cloudflare last said. */
export type DomainState = "waiting" | "notFound" | "almost" | "live" | "gone" | "refused";

/** What the section shows. `owing`: a payment is still open, and the way back to Pro is "Update your card" (account/plan.ts, unsettled). */
export type DomainShown =
  | { kind: "empty" }
  | { kind: "connected"; state: DomainState; domain: Domain }
  | { kind: "ending"; state: DomainState; domain: Domain; ended: Date; until: Date; owing: boolean }
  | { kind: "disconnected"; domain: Domain; on: Date; until: Date; again: boolean; owing: boolean };

/** A connected domain's state at `now`. */
export function stateOf(row: Pick<Domain, "status" | "sslStatus" | "liveSince" | "connectedAt">, now: number): DomainState {
  const seen = seenAs(row.status, row.sslStatus);
  if (seen === "live") return "live";
  if (seen === "found") return "almost";
  if (seen === "refused") return "refused";
  if (row.liveSince !== null) return "gone";
  return now - row.connectedAt.getTime() >= NOT_FOUND_DAYS * DAY_MS ? "notFound" : "waiting";
}

/** The section for a page whose rows are `rows` (packages/db, domainsOf), its account on Pro or not, at `now`; null for no section. */
export function domainShown(rows: readonly Domain[], plan: { pro: boolean; owing: boolean }, now: number): DomainShown | null {
  const connected = rows.find((r) => r.heldUntil === null);
  if (connected) {
    const state = stateOf(connected, now);
    if (!plan.pro && connected.disconnectAt) {
      return { kind: "ending", state, domain: connected, ended: new Date(connected.disconnectAt.getTime() - KEPT_DAYS * DAY_MS), until: connected.disconnectAt, owing: plan.owing };
    }
    return { kind: "connected", state, domain: connected };
  }
  // the job's disconnection keeps the day it was due; an owner's removal clears it (packages/db, releaseDomain)
  const disconnected = rows.find((r) => r.heldUntil !== null && r.disconnectAt !== null && r.heldUntil.getTime() > now);
  if (disconnected) {
    const until = disconnected.heldUntil!;
    return { kind: "disconnected", domain: disconnected, on: new Date(until.getTime() - HANDLE_HOLD_DAYS * DAY_MS), until, again: plan.pro, owing: plan.owing };
  }
  return plan.pro ? { kind: "empty" } : null;
}
