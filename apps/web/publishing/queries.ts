// The publishing queries as this server has them: the session, the database's operations
// (packages/db) and the world outside as it is set up (env.ts). Here, and not in actions.ts, which
// as a "use server" file may export only actions, because the address picker's claim needs them
// too: a change of address makes the live page live at its new address (decide.ts,
// followAddressFor). docs/adr/0014-publish-pipeline.md

import { followAddress, getPageByUser, notePublished, publishPage, publishVersionBefore, takePublishTurn, unpublishPage } from "@scena/db";
import { database } from "../auth/db.ts";
import { whoIsAsking } from "../auth/server.ts";
import { FONTS_DIR } from "../typefaces.ts";
import { drawCard } from "./card.ts";
import { publishedPage, type PublishingQueries } from "./decide.ts";
import { publishingOutside } from "./env.ts";

export const publishingQueries = (): PublishingQueries => ({
  who: whoIsAsking,
  pageOf: (userId) => getPageByUser(database(), userId),
  published: (page) => publishedPage(database(), page),
  publish: (input, tell) => publishPage(database(), input, tell),
  unpublish: (input, tell) => unpublishPage(database(), input, tell),
  before: (input, tell) => publishVersionBefore(database(), input, tell),
  follow: (input, tell) => followAddress(database(), input, tell),
  notePublished: (userId) => notePublished(database(), userId),
  turn: (userId) => takePublishTurn(database(), userId),
  outside: publishingOutside(),
  card: (scene, page) => drawCard(scene, page, FONTS_DIR),
});
