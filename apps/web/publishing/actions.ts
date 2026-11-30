"use server";
// The server actions of publishing a signed-in person's page: publish, unpublish, and point it back
// at the version before. Each is a POST to the studio's own page, which Next.js accepts only from
// this origin, and each takes what it is sent as if anyone had sent it: who is asking comes from
// the session, and their page from that, never from the request. The decisions are in decide.ts;
// this file gives them the session and the database.
//
// Nothing in the studio calls publishPage yet: the Publish button and the pipeline that renders
// and uploads the page are milestone M2's item 10, which calls it. docs/adr/0011-page-revisions.md

import { getPageByUser, notePublished, publishPage as publish, publishVersionBefore as before, unpublishPage as unpublish } from "@scena/db";
import { database } from "../auth/db.ts";
import { whoIsAsking } from "../auth/server.ts";
import type { PublishingAnswer } from "./answer.ts";
import { publishedPage, publishFor, unpublishFor, versionBeforeFor, type PublishingQueries } from "./decide.ts";

const queries = (): PublishingQueries => ({
  who: whoIsAsking,
  pageOf: (userId) => getPageByUser(database(), userId),
  published: (page) => publishedPage(database(), page),
  publish: (input) => publish(database(), input),
  unpublish: (input) => unpublish(database(), input),
  before: (input) => before(database(), input),
  notePublished: (userId) => notePublished(database(), userId),
});

/** Publishes the signed-in person's page from the draft revision they were looking at (`{ revision }`). */
export async function publishPage(sent: unknown): Promise<PublishingAnswer> {
  return publishFor(queries(), sent);
}

/** Takes the signed-in person's page down. */
export async function unpublishPage(): Promise<PublishingAnswer> {
  return unpublishFor(queries());
}

/** Points the signed-in person's page back at the revision before the one they saw live (`{ from }`). */
export async function publishVersionBefore(sent: unknown): Promise<PublishingAnswer> {
  return versionBeforeFor(queries(), sent);
}
