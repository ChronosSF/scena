"use server";
// The server actions of publishing a signed-in person's page: publish, unpublish, and point it back
// at the version before. Each is a POST to the studio's own page, which Next.js accepts only from
// this origin, and each takes what it is sent as if anyone had sent it: who is asking comes from
// the session, and their page from that, never from the request. The decisions, and the publish
// pipeline, are in decide.ts; this file gives them the session, the database and the world
// outside as this server has it set up (queries.ts). docs/adr/0011-page-revisions.md,
// docs/adr/0014-publish-pipeline.md
//
// And those of abuse: a visitor's report of a published page, posted to the report page, which
// anyone may send; and /admin's three buttons, which ask first that who pressed is the admin. Each
// answers as its page does where there is nothing for whoever asked: the app's "Page not found".
// Both work without JavaScript, as forms that post. The decisions are in reports.ts.
// docs/adr/0016-abuse-controls.md

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { recordsSteps } from "../auth/env.ts";
import type { AdminState, PublishingAnswer, ReportState } from "./answer.ts";
import { publishFor, unpublishFor, versionBeforeFor } from "./decide.ts";
import { adminQueries, publishingQueries, reportQueries } from "./queries.ts";
import { adminFor, reportFor } from "./reports.ts";

/** Publishes the signed-in person's page from the draft revision they were looking at (`{ revision }`). */
export async function publishPage(sent: unknown): Promise<PublishingAnswer> {
  return publishFor(publishingQueries(), sent);
}

/** Takes the signed-in person's page down. */
export async function unpublishPage(): Promise<PublishingAnswer> {
  return unpublishFor(publishingQueries());
}

/** Points the signed-in person's page back at the revision before the one they saw live (`{ from }`). */
export async function publishVersionBefore(sent: unknown): Promise<PublishingAnswer> {
  return versionBeforeFor(publishingQueries(), sent);
}

/** The report page's form: a page reported, or why not; no page live at the address (or no database on this server) is "Page not found". */
export async function reportPage(_: ReportState, form: FormData): Promise<ReportState> {
  const answer = recordsSteps() ? await reportFor(reportQueries(), form) : "gone";
  if (answer === "gone") notFound();
  return answer;
}

/** One of /admin's buttons: done, and /admin read again; or why not. Anyone but the admin gets "Page not found", as at /admin. */
export async function actAsAdmin(_: AdminState, form: FormData): Promise<AdminState> {
  const answer = await adminFor(adminQueries(), form);
  if (answer === "not-admin") notFound();
  if (answer.problem === null) refresh();
  return answer;
}
