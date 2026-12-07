"use server";
// The server actions of publishing a signed-in person's page: publish, unpublish, and point it back
// at the version before. Each is a POST to the studio's own page, which Next.js accepts only from
// this origin, and each takes what it is sent as if anyone had sent it: who is asking comes from
// the session, and their page from that, never from the request. The decisions, and the publish
// pipeline, are in decide.ts; this file gives them the session, the database and the world
// outside as this server has it set up (queries.ts). docs/adr/0011-page-revisions.md,
// docs/adr/0014-publish-pipeline.md

import type { PublishingAnswer } from "./answer.ts";
import { publishFor, unpublishFor, versionBeforeFor } from "./decide.ts";
import { publishingQueries } from "./queries.ts";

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
