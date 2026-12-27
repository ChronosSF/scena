// @scena/db: the database, for server code only (Node, no DOM). Nothing that runs in a browser
// imports it: not the studio, not the renderer.
//
// The tables are not exported. Every write goes through a query here, and the queries that
// write a page's draft run the scene package's validators on it first; an invalid draft writes
// nothing and comes back with their messages. Decisions: docs/adr/0005-database-package.md.

export { connect, disconnect, type ConnectOptions, type Database } from "./client.ts";
export { createUser, getUser, noteSeen, type NewUser, type User } from "./users.ts";
export { changeHandle, createPage, getPageByHandle, getPageById, getPageByUser, handleAvailability, saveDraft, type AtTheEdge, type ListedLink, type Page, type PageStatus, type TakeDownReason, type TakenDownAt, type TellEdge } from "./pages.ts";
export { allowPublishing, filesToRemove, followAddress, followPlan, followRenderer, livePages, liveRevisions, notARevision, noteFileRemoved, noteLinksChecked, pagesAstray, pagesTakenDown, pagesToCheck, pagesWithoutBadge, publicationOf, publishPage, publishVersionBefore, takePageDown, unpublishPage, REPLACED_KEPT_MINUTES, type LiveRevision, type Made, type Publication, type Published, type Rendered, type Revision, type TakeDown } from "./revisions.ts";
export { dismissReports, fileReport, openReports, REPORT_TEXT_MAX, type ReportReason, type Reported } from "./reports.ts";
export type { Latest } from "./latest.ts";
export { ADDRESS_LIMIT, forgetTurns, PUBLISH_LIMIT, REPORT_LIMIT, takeCheckTurn, takePublishTurn } from "./limits.ts";
export { writeAudit, type AuditEntry } from "./audit.ts";
export { accountExport, accountsBeingDeleted, accountToDelete, deleteAccount, endHolds, forgetAccount, type AccountExport, type Deleted, type ToDelete } from "./account.ts";
export { ANSWERS, answerQuestion, BIO_DAYS, claimQuestion, dueForQuestion, gateNumbers, joinList, leaveList, ONLINE_DAYS, questionByKey, questionSent, unclaimQuestion, type Answer, type GateNumbers } from "./gate.ts";
export { claimEmail, dueEmails, EMAIL_KINDS, emailSent, emailsByKey, isReminder, REMINDER_DAYS, REMINDERS_APART_HOURS, stopEmails, unclaimEmail, WELCOME_AGAIN_DAYS, WELCOME_AGAIN_MINUTES, type Due, type EmailKind, type EmailRow } from "./onboard.ts";
export { accountOfSubscription, ended, eventHandled, EVENTS_KEPT_DAYS, forgetEvents, forgetSubscription, graceAfter, noteSubscription, paidFor, payingAt, recordLapses, subscriptionOf, SUBSCRIPTION_STATUSES, thank, type Noted, type Subscription, type SubscriptionStatus } from "./billing.ts";
export { countsBy, countsByDay, daysCounted, hasCounts, noteDayCounted, OTHERS, pagesCounted, setDayCounts, type CountedBy, type DayCount } from "./stats.ts";
export { activationFunnel, notePublished, noteStep, type Activation, type BrowserStep } from "./activation.ts";
export { clearDisconnectDay, connectDomain, connectedDomains, domainNamed, domainsOf, domainsToForget, endDomainHolds, explained, forgotAtCloudflare, noteDomainSeen, releaseDomain, seenAs, setDisconnectDay, type AtCloudflare, type Domain, type Seen } from "./domains.ts";
export { handleProblem, heldHandle, type HandleAvailability } from "./handles.ts";
export { RESERVED_HANDLES } from "./reserved.ts";
export { DRAFT_MAX_BYTES } from "./draft.ts";
export type { Limited, Refusal, RefusalReason, Result } from "./result.ts";
