// The publishing queries as this server has them: the session, the database's operations
// (packages/db) and the world outside as it is set up (env.ts). Here, and not in actions.ts, which
// as a "use server" file may export only actions, because the address picker's claim needs them
// too: a change of address makes the live page live at its new address (decide.ts,
// followAddressFor); and so does the nightly job, with the take-downs' own (takedown.ts), and
// /admin's buttons, with the admin's (reports.ts); and a visitor's report.
// docs/adr/0014-publish-pipeline.md, docs/adr/0016-abuse-controls.md

import { after } from "next/server";
import { allowPublishing, dismissReports, fileReport, followAddress, followPlan, getPageById, getPageByUser, notePublished, noteLinksChecked, pagesAstray, pagesToCheck, publishPage, publishVersionBefore, takePageDown, takePublishTurn, unpublishPage } from "@scena/db";
import { database, emailOf, planNow } from "../auth/db.ts";
import { authConfig } from "../auth/env.ts";
import { currentAccount, whoIsAsking } from "../auth/server.ts";
import { pageIsLive } from "../onboard/emails.ts";
import { sendQueries } from "../onboard/queries.ts";
import { FONTS_DIR } from "../typefaces.ts";
import { drawCard } from "./card.ts";
import { publishedPage, type PublishingQueries } from "./decide.ts";
import { emailing, founder, publishingOutside } from "./env.ts";
import type { AdminQueries, ReportQueries } from "./reports.ts";
import type { TakeDownQueries } from "./takedown.ts";

export const publishingQueries = (): PublishingQueries => ({
  who: whoIsAsking,
  pageOf: (userId) => getPageByUser(database(), userId),
  published: (page) => publishedPage(database(), page),
  publish: (input, tell) => publishPage(database(), input, tell),
  unpublish: (input, tell) => unpublishPage(database(), input, tell),
  before: (input, tell) => publishVersionBefore(database(), input, tell),
  follow: (input, tell) => followAddress(database(), input, tell),
  followPlan: (input, tell) => followPlan(database(), input, tell),
  plan: planNow,
  notePublished: (userId) => notePublished(database(), userId),
  // after the publish's answer has gone (item 25)
  firstPublished: (userId, live) => after(() => pageIsLive(sendQueries(), userId, live)),
  turn: (userId) => takePublishTurn(database(), userId),
  outside: publishingOutside(),
  card: (scene, page) => drawCard(scene, page, FONTS_DIR),
});

export const takeDownQueries = (): TakeDownQueries => ({
  ...publishingQueries(),
  pageById: (pageId) => getPageById(database(), pageId),
  takeDown: (input, tell) => takePageDown(database(), input, tell),
  toCheck: () => pagesToCheck(database()),
  checked: (pageId) => noteLinksChecked(database(), pageId),
  astray: () => pagesAstray(database()),
  emailOf,
  mail: emailing(),
});

/** For a server with sign-in, and so a database (the report page answers nothing elsewhere). */
export const reportQueries = (): ReportQueries => ({
  file: (input) => fileReport(database(), input),
  mail: emailing(),
  founder: founder(),
  admin: `${authConfig()!.siteOrigin}/admin`,
});

export const adminQueries = (): AdminQueries => ({
  ...takeDownQueries(),
  // as /admin asks (app/admin/page.tsx)
  admin: async () => { const account = await currentAccount(); return account?.profile.isAdmin ? account.id : null; },
  dismiss: (input) => dismissReports(database(), input),
  allow: (input) => allowPublishing(database(), input),
});
