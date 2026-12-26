// What passes between the studio in the browser and the server about what is published of a
// signed-in person's page: plain data, shared by both sides. The route hands it to the studio
// (drafts/answer.ts, AccountPage), every answer that says the page's address says it too (a save,
// the question of a tab looked at again, a claim of an address), and so does each answer of the
// operations here (actions.ts). Nothing here names an account: the server finds the person from
// the session, and their page from that. docs/adr/0011-page-revisions.md
//
// And what the report page's form and /admin's buttons are answered (reports.ts), which their
// forms show. docs/adr/0016-abuse-controls.md

import type { Publication, TakenDownAt } from "@scena/db";
import type { PageDocument } from "@scena/scene";
import type { Stop } from "./rules.ts";

/** A published revision as the studio knows it: its id, and when it was published, in milliseconds. */
export interface RevisionSeen {
  revision: string;
  at: number;
}

/**
 * A page taken down for abuse, as the studio says it (packages/db, TakenDown): when, in
 * milliseconds, and by the nightly check, with the links Google listed, or by the admin, for a
 * reason, which holds publishing until the admin allows it again. docs/adr/0016-abuse-controls.md
 */
export type Down = TakenDownAt<number>;

/**
 * What is published of the account's page: never yet, or not now, with why when it was taken down
 * for abuse (`down`); or a revision live at its address, with its page document (which the studio
 * compares its work with, and goes back to) and what "the version before" goes to, if there is
 * one: the work published before it (packages/db, Publication). `at` is when the person published
 * the work shown. `domain`, the page's own domain while Cloudflare was last heard to say it is live
 * there too (item 22): what the dialog after Publish hands over in place of the address. `card`, the
 * revision whose link preview image the page names, when it is not its own (packages/db, Revision.card).
 */
export type Published =
  | { status: "draft" | "unpublished"; down?: Down }
  | ({ status: "published"; page: PageDocument; before: RevisionSeen | null; domain?: string; card?: string } & RevisionSeen);

/**
 * Where this app serves the link preview image of the signed-in account's live revision, for "Your
 * page is live" (app/studio/card/[revision]/route.ts): by the revision whose image it is, so that each
 * publish is a new address and the browser may keep the file. docs/adr/0015-link-preview-image.md
 */
export const liveCardPath = (revision: string): string => `/studio/card/${revision}`;

/** What is published, as the server reads it (packages/db, getPublication), told to the browser; a page that is not there has published nothing. */
export function publishedOf(p: Publication | null): Published {
  if (!p?.live) {
    const status = p?.status === "unpublished" ? "unpublished" : "draft", down = p?.takenDown;
    return down ? { status, down: { ...down, at: down.at.getTime() } } : { status };
  }
  return {
    status: "published", revision: p.live.id, at: p.live.publishedAt.getTime(), page: p.live.document, before: p.before && { revision: p.before.id, at: p.before.publishedAt.getTime() },
    ...(p.domain ? { domain: p.domain } : {}), ...(p.live.card === p.live.id ? {} : { card: p.live.card }),
  };
}

/**
 * Why the server did nothing: no one is signed in, or it could not say just now. And the
 * browser's own two (drafts/autosave.ts): the request got no answer at all (`offline`), so it may
 * or may not have gone through; or, to publish, the work open has not reached the account yet
 * (`unsaved`), so nothing was asked.
 */
export type NoAnswer = "signed-out" | "unavailable" | "offline" | "unsaved";

/**
 * Why an operation changed nothing, other than NoAnswer: the page is not as the person saw it
 * (`moved`: its draft was saved since, or another revision is live), it has no address
 * (`no-address`), no revision before the live one (`no-earlier`), or the account has no page
 * (`no-page`); publishing is not set up on this server (`not-set-up`); or, to publish, the
 * person's email address is not confirmed (`unverified`), they have published too often in a
 * short time (`limited`, packages/db, PUBLISH_LIMIT), or Web Risk could not be asked
 * (`unchecked`), and nothing is published unchecked; or the admin took the page down, and it is
 * held until they allow it again (`held`). docs/adr/0014-publish-pipeline.md
 */
export type NotDone = "moved" | "no-address" | "no-earlier" | "held" | "no-page" | "unverified" | "not-set-up" | "limited" | "unchecked";

export type PublishingAnswer =
  /** Done, or nothing to do (`changed` false): the page was as asked already. What is published now. */
  | { ok: true; changed: boolean; published: Published }
  /** What is published now comes with a refusal that says the page is not as the person saw it, or that it is held. */
  | { ok: false; reason: "moved" | "no-earlier" | "held"; published: Published }
  /** A publish the page itself stops, each thing that stops it a row of the dialog (publishing/rules.ts). */
  | { ok: false; reason: "stopped"; stops: Stop[] }
  | { ok: false; reason: Exclude<NotDone, "moved" | "no-earlier" | "held"> | NoAnswer };

/**
 * What the report page's form is answered: sent; or not, with the problem, the field it is about,
 * and what was sent, which the form shows again (with JavaScript or without).
 */
export interface ReportState {
  sent: boolean;
  problem: string | null;
  field: "reason" | "text" | "email" | null;
  reason: string;
  text: string;
  email: string;
}
export const UNSENT: ReportState = { sent: false, problem: null, field: null, reason: "", text: "", email: "" };

/**
 * What one of /admin's buttons is answered: done (`problem` null), or why not, and the field it is
 * about; and the take-down's reason as it was sent ("" for none), which the row's choice shows again
 * (null before any press).
 */
export interface AdminState {
  problem: string | null;
  field: "reason" | null;
  reason: string | null;
}
export const UNPRESSED: AdminState = { problem: null, field: null, reason: null };
