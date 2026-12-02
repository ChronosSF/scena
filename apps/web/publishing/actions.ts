"use server";
// The server actions of publishing a signed-in person's page: publish, unpublish, and point it back
// at the version before. Each is a POST to the studio's own page, which Next.js accepts only from
// this origin, and each takes what it is sent as if anyone had sent it: who is asking comes from
// the session, and their page from that, never from the request. The decisions, and the publish
// pipeline, are in decide.ts; this file gives them the session, the database and the world
// outside as this server has it set up (env.ts). docs/adr/0011-page-revisions.md,
// docs/adr/0014-publish-pipeline.md

import { getPageByUser, notePublished, publishPage as publish, publishVersionBefore as before, takePublishTurn, unpublishPage as unpublish } from "@scena/db";
import { database } from "../auth/db.ts";
import { whoIsAsking } from "../auth/server.ts";
import { FONTS_DIR } from "../typefaces.ts";
import type { PublishingAnswer } from "./answer.ts";
import { drawCard } from "./card.ts";
import { publishedPage, publishFor, unpublishFor, versionBeforeFor, type PublishingQueries } from "./decide.ts";
import { publishingOutside } from "./env.ts";

const queries = (): PublishingQueries => ({
  who: whoIsAsking,
  pageOf: (userId) => getPageByUser(database(), userId),
  published: (page) => publishedPage(database(), page),
  publish: (input, tell) => publish(database(), input, tell),
  unpublish: (input, tell) => unpublish(database(), input, tell),
  before: (input, tell) => before(database(), input, tell),
  notePublished: (userId) => notePublished(database(), userId),
  turn: (userId) => takePublishTurn(database(), userId),
  outside: publishingOutside(),
  card: (scene, page) => drawCard(scene, page, FONTS_DIR),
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
