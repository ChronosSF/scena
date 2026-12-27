// The database schema: the four tables of the plan's data model that milestone M1 needs
// (docs/development-plan.md §5), the activation steps Gate 1 is measured by (§9.2), a page's
// published revisions (docs/adr/0011-page-revisions.md), an account's recent publishes, changes of
// address and address checks, for their limits (docs/adr/0014-publish-pipeline.md,
// docs/adr/0008-handles.md), the files to remove of pages rendered again (0014), the
// reports of published pages
// (docs/adr/0016-abuse-controls.md), the addresses a deleted account's page held
// (docs/adr/0017-legal-and-privacy.md), each day's counts of a page
// (docs/adr/0018-nightly-rollup.md), an account's subscription at Stripe
// (docs/adr/0021-pro.md), a page's own domain (docs/adr/0023-domains.md), and Gate 1's list of
// people waiting to publish their own drawings and its one question (docs/adr/0024-gate-numbers.md),
// and the emails of an account's first days (docs/adr/0026-onboarding-emails.md), in plain
// Postgres. drizzle-kit writes migrations/ from this file (`pnpm db:generate`), and `pnpm db:check`
// fails when the two disagree. Why each column is the way it is: docs/adr/0005-database-package.md.
//
// Every table has row-level security switched on and no policy. On Supabase, the public key
// reaches any table in the public schema through the Data API unless row-level security stops
// it; the app reaches Postgres through its own server-side connection, as the tables' owner,
// which row-level security does not limit.
//
// This file is the schema and nothing else: it is not exported from the package, so code
// outside it cannot write a table directly, around the checks in the queries.

import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid, type AnyPgColumn, type PgTableExtraConfigValue } from "drizzle-orm/pg-core";
import { HANDLE_PATTERN } from "@scena/scene";
import type { CheckedDraft } from "./draft.ts";
import type { StoredTakeDown } from "./pages.ts";

if (HANDLE_PATTERN.includes("'")) throw new Error("The handle pattern has a quote in it, so it cannot be written into the constraint as it is.");

/** Text compared without regard to case (the citext extension): "Pia" and "pia" are one email, one handle. */
const citext = customType<{ data: string }>({ dataType: () => "citext" });

/** A moment, always with its time zone. */
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** A person's profile. Their identity, and how they sign in, live with the auth provider. */
export const users = pgTable("users", {
  // The auth provider's id for the person (Supabase Auth's user id), so it has no default:
  // the profile is made from a signed-in session, which brings the id.
  id: uuid("id").primaryKey(),
  email: citext("email").notNull(),
  displayName: text("display_name"),
  locale: text("locale").notNull().default("en"),
  // Whoever may open /admin in the web app (plan §7.1). It is set by hand, in SQL, and nothing
  // in this package or the app writes it: no query here names it outside the read of a
  // profile. docs/adr/0006-sign-in.md
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: at("created_at").notNull().defaultNow(),
  deletedAt: at("deleted_at"),
  // When the person was last seen: the studio opened for them, signed in, written at most once
  // a day (users.ts, noteSeen). An address of theirs nobody used is released only once neither
  // their page nor they have been seen for a while (handles.ts). Null until they first are, and
  // the release then goes by the page alone, as it did before this was kept. docs/adr/0008-handles.md
  lastSeenAt: at("last_seen_at"),
  // Since when the account is on the list of people waiting to publish their own drawings (item
  // 23b, gate.ts), or null: one fact of the account's own and when, written by its own press alone
  // (the studio's strip, the account page) and cleared by "Leave the list" and by the deletion.
  // docs/adr/0024-gate-numbers.md
  waitingSince: at("waiting_since"),
  // When the account stopped the reminders to publish, and with them the one question (item 25,
  // onboard.ts), by a reminder's link: a press on its page, or a mail app's own "Unsubscribe"; null
  // while it has not. Never cleared but by the deletion. docs/adr/0026-onboarding-emails.md
  emailsStoppedAt: at("emails_stopped_at"),
}, (t) => [
  // One live account per address. An account marked deleted lets go of its address, so the
  // person can sign up again while the deletion is carried out.
  uniqueIndex("users_email_live").on(t.email).where(sql`${t.deletedAt} is null`),
]).enableRLS();

export const pageStatus = pgEnum("page_status", ["draft", "published", "unpublished"]);

/** A person's page: its address, and the draft the studio edits (a PageDocument). */
export const pages = pgTable("pages", {
  // Made here, and random: a page's id goes into the public file names of its published
  // revisions (plan §6.1), where a counter would tell how many pages there are.
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // The page's address, or null until the person has chosen one (the handle picker, issue 17):
  // a signed-in person's draft is saved before it has an address, and nothing is public before
  // publishing exists. Unique among the pages that have one; Postgres lets any number of rows
  // have none, and the handle rule below holds for every one that has. docs/adr/0007-server-autosave.md
  handle: citext("handle"),
  previousHandle: citext("previous_handle"),
  handleChangedAt: at("handle_changed_at"),
  // Only a document the scene package's validators passed: see draft.ts.
  draft: jsonb("draft").$type<CheckedDraft>().notNull(),
  // Counts the changes of the draft: 1 when the page is made, one more with each save and each
  // change of address. A tab sends the one it last had with each save, which is how a save that
  // replaces a version that tab never saw is known (two tabs, two devices).
  draftRevision: integer("draft_revision").notNull().default(1),
  // 'published' while a revision is live at the page's address, 'unpublished' once it was taken
  // down, 'draft' until the first publish. A page that was published once never goes back to
  // 'draft', which is what keeps its address from being released (handles.ts).
  status: pageStatus("status").notNull().default("draft"),
  // The revision live at the page's address, or null while none is (never published, or taken
  // down). Only one of this page's own revisions: the foreign key below names the page as well.
  publishedRevisionId: uuid("published_revision_id"),
  // Why the page is not live, when it was taken down for abuse (revisions.ts, takePageDown): by the
  // nightly check, with the links Google's Web Risk listed; or by the admin, for one of four
  // reasons, which holds publishing until the admin allows it again. Null otherwise, and always
  // while a revision is live (the check below). Beside the status, which is 'unpublished' as after
  // the owner's own unpublish, rather than a status of its own: what reads the status (the edge's
  // pointers, the release of an address, the studio) needs nothing new. docs/adr/0016-abuse-controls.md
  takenDown: jsonb("taken_down").$type<StoredTakeDown>(),
  // The number of the page's newest revision when it was last taken down for abuse, set by the
  // take-down and cleared by nothing: "the version before" goes back to no work published up to it
  // (revisions.ts, workBefore), so that what was taken down, and what was published before it,
  // usually with the same links, never comes back unasked. Null for a page never taken down.
  closedThrough: integer("closed_through"),
  // When the nightly check last asked Web Risk about the live revision's links: it takes the pages
  // asked about longest ago first, and the ones never asked about first of all, so that every page
  // is reached however many there are. Null until it first is. Written without stamping updated_at:
  // a check is no change of the page.
  linksCheckedAt: at("links_checked_at"),
  // The page's own domain while it is connected (item 22, domains.ts), or null: one a page. Kept on
  // the page's row, beside its addresses, because the edge's pointers are written from this row by
  // every operation that locks it (pages.ts, AtTheEdge): a domain's pointer then follows a publish,
  // an unpublish and a take-down as the address's does, in the same transaction. Its row in
  // `domains` (the foreign key below) keeps the rest. docs/adr/0023-domains.md
  domain: text("domain"),
  createdAt: at("created_at").notNull().defaultNow(),
  // Every update made through Drizzle stamps it, with the database's clock like created_at.
  updatedAt: at("updated_at").notNull().defaultNow().$onUpdate(() => sql`now()`),
  // typed by hand: the table and page_revisions name each other, which TypeScript cannot infer
}, (t): PgTableExtraConfigValue[] => [
  unique("pages_handle_unique").on(t.handle),
  // Every claim of a handle, and every check of one, looks for the pages that left it, which
  // hold it for a while: docs/adr/0008-handles.md
  index("pages_previous_handle").on(t.previousHandle),
  // One page per person in phase 1 (plan §5); a later migration drops this to allow more.
  unique("pages_user_id_unique").on(t.userId),
  // The handle rule, which the database holds too: a row written around the package cannot then
  // carry a handle the rest of the system takes to be impossible. The pattern is the scene
  // package's own (HANDLE_PATTERN), written into the constraint as it is: a constraint takes
  // no parameter, and the pattern is a constant of this repository with no quote in it. As
  // text, because citext would match it whatever the case of the letters. A change to the
  // rule shows up in `pnpm db:check` as a migration that is missing.
  check("pages_handle_rule", sql`${t.handle}::text ~ ${sql.raw(`'${HANDLE_PATTERN}'`)}`),
  // The page and the revision together, so that a page can point at no other page's revision.
  // With no revision (null) there is nothing to check.
  foreignKey({ name: "pages_published_revision_fk", columns: [t.id, t.publishedRevisionId], foreignColumns: [pageRevisions.pageId, pageRevisions.id] }),
  // A page is 'published' exactly while a revision is live at its address.
  check("pages_published_rule", sql`(${t.status} = 'published') = (${t.publishedRevisionId} is not null)`),
  // A page taken down is not live, and says by which of the two: a publish that goes through has
  // to clear the check's record, and nothing points a held page at a revision.
  check("pages_taken_down_rule", sql`${t.takenDown} is null or (${t.publishedRevisionId} is null and ${t.takenDown}->>'by' in ('check', 'admin'))`),
  // the nightly check's turn: the live pages, the ones asked about longest ago first
  index("pages_links_checked_at").on(t.linksCheckedAt.asc().nullsFirst(), t.id).where(sql`${t.publishedRevisionId} is not null`),
  // The page's domain is a row of `domains` that names this page: no page can point at a name
  // another page has, or at none. With no domain (null) there is nothing to check.
  foreignKey({ name: "pages_domain_fk", columns: [t.id, t.domain], foreignColumns: [domains.pageId, domains.hostname] }),
]).enableRLS();

/**
 * What a page showed each time it was published (plan §5): the page document as it was, and the
 * scene it is on, pinned. Publishing adds a row; pages.published_revision_id says which is live.
 * A row is never changed, and is removed only with its page: the database refuses anything else,
 * the owner's connection included (migrations/0009_revisions_immutable.sql). The file the publish
 * pipeline uploads for it is named by the two ids (p/<page>/<revision>.html), and its hash is
 * written with the row: a row cannot be filled in later. docs/adr/0011-page-revisions.md,
 * docs/adr/0014-publish-pipeline.md
 */
export const pageRevisions = pgTable("page_revisions", {
  // Random, as the page's: it goes into the public file names of the published page (plan §6.1).
  id: uuid("id").primaryKey().defaultRandom(),
  // A revision goes with its page, and so with the account (account deletion, issue 27).
  pageId: uuid("page_id").notNull().references((): AnyPgColumn => pages.id, { onDelete: "cascade" }),
  // 1 for the page's first revision, one more with each. A counter, not published_at, which two
  // writes in one moment, or a clock that moves back, could make lie.
  number: integer("number").notNull(),
  // Which of the person's publishes this revision's work is, the order "the version before" goes
  // by: its own number for a publish; for the page's live work rendered again at a new address, or
  // published again as the same work (only its address differs), the number of that work's
  // publish, so that neither is a step of "the version before" (revisions.ts). Null only for a
  // row written before the column, every one of them a publish of its own: it is read as its own
  // number, and no row can be filled in later (migrations/0012).
  work: integer("work"),
  // The scene the page is on, as its document pins it (PageDocument.scene).
  sceneId: text("scene_id").notNull(),
  sceneVersion: text("scene_version").notNull(),
  // The page's draft as the account had it when it was published, checked when it was written.
  document: jsonb("document").$type<CheckedDraft>().notNull(),
  publishedAt: at("published_at").notNull().defaultNow(),
  // Who published it. No foreign key: a row that may not change could not be set to null when the
  // account goes, and the publisher is the page's owner, whose page and revisions go with them.
  publishedBy: uuid("published_by").notNull(),
  // The SHA-256, in hex, of the page as the pipeline rendered and uploaded it: what is at its
  // address, as bytes. Every row written since the pipeline has it (the check below); the column
  // is nullable only for rows a development machine wrote before, which the check leaves as they
  // are (migrations/0010), since no row can be filled in later. Production has none of those.
  // It is also what says whether the live page is the one the app would make of the row today
  // (apps/web/publishing/again.ts): the renderer is a pure function of what the row keeps.
  htmlSha256: text("html_sha256"),
  // The revision whose link preview image this one's page names, when it is not its own: a page
  // rendered again whose image came out the same keeps the one it had, at the address it had. Null,
  // its own, for every publish. docs/adr/0015-link-preview-image.md
  card: uuid("card"),
}, (t): PgTableExtraConfigValue[] => [
  // the order of a page's revisions, and the lookup of the one before
  unique("page_revisions_page_number").on(t.pageId, t.number),
  // what pages_published_revision_fk points at
  unique("page_revisions_page_id").on(t.pageId, t.id),
  check("page_revisions_number_rule", sql`${t.number} >= 1`),
  check("page_revisions_html_rule", sql`${t.htmlSha256} is not null and ${t.htmlSha256} ~ '^[0-9a-f]{64}$'`),
  // a work is a publish of this revision's or of an earlier one's
  check("page_revisions_work_rule", sql`${t.work} is not null and ${t.work} between 1 and ${t.number}`),
  // an image of this page's own, as pages_published_revision_fk holds the live revision to be
  foreignKey({ name: "page_revisions_card_fk", columns: [t.pageId, t.card], foreignColumns: [t.pageId, t.id] }),
]).enableRLS();

/**
 * The revisions whose page's file is to be removed from storage: each was live, and the same work was
 * rendered again at the same address in its place (revisions.ts, showWork), so that nothing points at
 * it again. Written with the revision that took its place, and gone once the file is: the nightly
 * job removes it (apps/web/publishing/again.ts), and not before the edge has let go of the pointer it
 * was served by (REPLACED_KEPT_MINUTES). docs/adr/0014-publish-pipeline.md
 */
export const replacedFiles = pgTable("replaced_files", {
  revisionId: uuid("revision_id").primaryKey().references(() => pageRevisions.id, { onDelete: "cascade" }),
  replacedAt: at("replaced_at").notNull().defaultNow(),
}).enableRLS();

/** What an account has a limited number of turns for (limits.ts). */
export const turnKind = pgEnum("turn_kind", ["publish", "address-change", "address-check"]);

/**
 * What an account has done lately of the things it may do only so often, one row each, for the
 * limits that count them (limits.ts): the publishes it set going, each that got as far as asking
 * Google and Cloudflare, whatever came of it; the changes of its page's address; and the addresses
 * the picker asked about, of each when and not which. Rows older than their limit's window are
 * removed as the next of the kind is noted, and an account's last ones by the nightly job.
 * docs/adr/0014-publish-pipeline.md, docs/adr/0008-handles.md
 */
export const turns = pgTable("turns", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  // an account that goes takes its turns with it: they count for nothing else
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: turnKind("kind").notNull(),
  at: at("taken_at").notNull().defaultNow(),
}, (t) => [
  index("turns_user_id_kind_at").on(t.userId, t.kind, t.at),
]).enableRLS();

export const reportReason = pgEnum("report_reason", ["phishing", "impersonation", "illegal", "other"]);
export const reportClosing = pgEnum("report_closing", ["taken-down", "dismissed"]);

/**
 * What visitors said is wrong with a published page, one row a report, from the web app's report
 * page (reports.ts, fileReport): the page, which of four things, their own words, and the email
 * address they gave, if any; when; and, once the admin has acted, when and how it was closed (the
 * page taken down, or the reports dismissed). Nothing else of a reporter is kept: no address of
 * their computer, no browser. Their email address only while the report is open: closing a report
 * takes it out of the row (the check below), and the reason and the words stay. A report goes
 * with its page. docs/adr/0016-abuse-controls.md
 */
export const reports = pgTable("reports", {
  // A counter: reports are never shown outside, and they are taken one at a time (reports.ts), so
  // a higher one came later, which is how a dismissal closes only what the admin saw.
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  reason: reportReason("reason").notNull(),
  // what the visitor typed, "" for nothing; REPORT_TEXT_MAX (reports.ts), which the check below holds too
  text: text("text").notNull(),
  email: text("email"),
  reportedAt: at("reported_at").notNull().defaultNow(),
  closedAt: at("closed_at"),
  closedAs: reportClosing("closed_as"),
}, (t) => [
  // a page's open reports, which /admin lists and the limit counts
  index("reports_open").on(t.pageId).where(sql`${t.closedAt} is null`),
  // the reports of the last day, which the other limit counts
  index("reports_reported_at").on(t.reportedAt),
  check("reports_text_rule", sql`char_length(${t.text}) <= 1000`),
  check("reports_email_rule", sql`${t.email} is null or char_length(${t.email}) between 3 and 254`),
  // closed with when and how together, and with no email address left
  check("reports_closed_rule", sql`(${t.closedAt} is null) = (${t.closedAs} is null) and (${t.closedAt} is null or ${t.email} is null)`),
]).enableRLS();

/**
 * Handles no page may take. The public part of the list is in reserved.ts and is written here
 * each time the migrations run; anything else added to this table is refused as well.
 */
export const handlesReserved = pgTable("handles_reserved", {
  handle: citext("handle").primaryKey(),
}).enableRLS();

/**
 * The addresses a deleted account's page had, held after it as an address a page leaves is held
 * (HANDLE_HOLD_DAYS from the deletion; the address it had left, until that one's own hold ends), so
 * that nobody else takes one at once. The page's row is gone with the account, so the hold has a row
 * of its own: the address and until when, and nothing of whose it was. Until then a claim of it
 * answers as taken (pages.ts); after it, it is free, and the nightly job removes the row
 * (account.ts, endHolds). docs/adr/0017-legal-and-privacy.md
 */
export const handlesHeld = pgTable("handles_held", {
  handle: citext("handle").primaryKey(),
  heldUntil: at("held_until").notNull(),
}).enableRLS();

/**
 * A domain of an owner's own (item 22): its name, the page it shows or showed, and what Cloudflare
 * for SaaS last said of it. One row a name, a held one included (the primary key), so that a name
 * is one page's at most; connected while its page names it (pages.domain), and otherwise held, until
 * `held_until`, for that page alone to connect again, after a removal, the 14 days after Pro, or the
 * account's deletion (domains.ts). docs/adr/0023-domains.md
 */
export const domains = pgTable("domains", {
  // lowercase ASCII, punycode for a name that is not, as Cloudflare and a URL's hostname have it (the web app's rule, domains/name.ts)
  hostname: text("hostname").primaryKey(),
  // whose it is or was: null once its account is deleted, the hold then nobody's
  pageId: uuid("page_id").references((): AnyPgColumn => pages.id, { onDelete: "set null" }),
  // Cloudflare's id for the custom hostname: null once it is deleted there (a row held with one is
  // one the nightly job has still to delete there)
  cloudflareId: text("cloudflare_id"),
  // Cloudflare's `status` and `ssl.status` as last read, and when; null before the first read
  status: text("status"),
  sslStatus: text("ssl_status"),
  checkedAt: at("checked_at"),
  // when it was connected ("Not found" two days on), and when it last went live ("Since …")
  connectedAt: at("connected_at").notNull().defaultNow(),
  liveSince: at("live_since"),
  // the day it is disconnected, 14 days after its account stopped being on Pro; null while on Pro
  disconnectAt: at("disconnect_at"),
  // removed or disconnected: nobody else may connect it until then
  heldUntil: at("held_until"),
}, (t) => [
  // what pages_domain_fk points at; and a page's rows, found by its index
  unique("domains_page_hostname").on(t.pageId, t.hostname),
  check("domains_hostname_rule", sql`${t.hostname} ~ '^[a-z0-9][a-z0-9.-]{0,252}$'`),
  // connected, a page's and Cloudflare's; let go, held
  check("domains_held_rule", sql`${t.heldUntil} is not null or (${t.pageId} is not null and ${t.cloudflareId} is not null)`),
]).enableRLS();

/**
 * Each day's counts of a page, kept after Analytics Engine has let its data points go (three
 * months): the nightly rollup (apps/web/stats/rollup.ts) groups a day's points by page, link, device
 * and referrer's host and writes the totals here, a page's rows for the day replaced whole each time
 * the day is counted (stats.ts). "" where a count has none of a dimension, as the data point has it,
 * since a primary key holds no null: a view has no slot (a click has one), a click no device and no
 * referrer. OTHERS ("*", stats.ts) in place of a referrer or a slot is the rest of the day's views or
 * clicks beyond the largest that are kept, so that what a stranger posts cannot make a page's day
 * any number of rows. No country, the plan's five dimensions alone. The rows go with their page.
 * docs/adr/0018-nightly-rollup.md
 */
export const pageStatsDaily = pgTable("page_stats_daily", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  // the day in UTC, as Analytics Engine stamps its points
  day: date("day", { mode: "string" }).notNull(),
  slotId: text("slot_id").notNull(),
  device: text("device").notNull(),
  referrerHost: text("referrer_host").notNull(),
  // Analytics Engine's SUM(_sample_interval): the beacons a day's points stand for
  count: bigint("count", { mode: "number" }).notNull(),
}, (t) => [
  primaryKey({ name: "page_stats_daily_pkey", columns: [t.pageId, t.day, t.slotId, t.device, t.referrerHost] }),
  check("page_stats_daily_count_rule", sql`${t.count} >= 1`),
  // a click carries neither a device nor a referrer
  check("page_stats_daily_click_rule", sql`${t.slotId} = '' or (${t.device} = '' and ${t.referrerHost} = '')`),
]).enableRLS();

/**
 * The days the nightly rollup has counted for every page that could have counts: each is counted
 * once, once it has been over long enough for Analytics Engine to have every point of it, and a run
 * counts each day not here, back as far as the points are kept (apps/web/stats/rollup.ts). Nobody's.
 */
export const pageStatsDays = pgTable("page_stats_days", {
  day: date("day", { mode: "string" }).primaryKey(),
  countedAt: at("counted_at").notNull().defaultNow(),
}).enableRLS();

export const plan = pgEnum("plan", ["pro"]);
export const planEvery = pgEnum("plan_every", ["month", "year"]);
/** A subscription's status, Stripe's word for it: every value its API reference names. */
export const subscriptionStatus = pgEnum("subscription_status", ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "unpaid", "canceled", "paused"]);

/**
 * An account's subscription at Stripe, one row an account (plan §5 and §7.2): Stripe's references
 * for the account and for its subscription, the plan it is for and how often it is paid, Stripe's
 * status for it, the end of the time paid for, whether it ends then, and (item 21) a failed
 * payment's grace. Written from what Stripe answered (billing.ts), never from what a browser sent;
 * which plan the account is on is worked out from it in code (apps/web/account/plan.ts). Free is no
 * row, or a row that is not Pro: an account that has paid once keeps its row, and its Stripe
 * customer, for the next time. The row goes with the account, and before it, with the account's
 * Stripe customer, when the account is deleted (apps/web/account/delete.ts). docs/adr/0021-pro.md
 */
export const subscriptions = pgTable("subscriptions", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  // cus_…: the account's customer at Stripe, reused by every payment the account starts
  stripeCustomerId: text("stripe_customer_id").notNull(),
  // sub_…: its subscription, the one the account page reads again on the way back from Stripe
  stripeSubscriptionId: text("stripe_subscription_id").notNull(),
  plan: plan("plan").notNull(),
  every: planEvery("every").notNull(),
  status: subscriptionStatus("status").notNull(),
  // the end of the time paid for: the subscription's first item's current_period_end at Stripe
  currentPeriodEnd: at("current_period_end").notNull(),
  // cancelled at that end, and nothing more charged; taken back, false again
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  // until when a subscription whose renewal failed stays Pro: set once, seven days after this server
  // first heard of the failure, and gone once it is paid for or has ended (item 21; billing.ts)
  graceUntil: at("grace_until"),
  // whether the way back from its payment page has said "You are on Pro. Thank you." yet: once, by
  // whichever write came first, Stripe's event or the way back (item 21); false for a new subscription
  thanked: boolean("thanked").notNull().default(false),
}, (t) => [
  unique("subscriptions_customer_unique").on(t.stripeCustomerId),
  unique("subscriptions_subscription_unique").on(t.stripeSubscriptionId),
]).enableRLS();

/**
 * Stripe's events this server has handled, by their id (evt_…), each written in the transaction of
 * what it changed (billing.ts, noteSubscription), so that an event Stripe sends again changes nothing
 * and one whose work failed is handled when it comes again. Nobody's: an id and when, nothing of an
 * account. Kept 30 days, longer than Stripe tries to deliver one (three days), and then removed by the
 * nightly job (forgetEvents): every event is read again from Stripe as it is handled, so one that
 * comes after that changes nothing either. docs/adr/0022-webhooks.md
 */
export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  handledAt: at("handled_at").notNull().defaultNow(),
}).enableRLS();

export const questionAnswer = pgEnum("question_answer", ["very", "somewhat", "not"]);

/**
 * The one question of Gate 1 (plan §9.2, item 23b; gate.ts), one row an account and for good, so that
 * an account is asked once: the SHA-256 of the random key its email's link carries (the key itself is
 * kept nowhere, so that the table does not hold the links that answer it), when the email went (null
 * while it is on its way, or was left so by a run that stopped between the two writes, and then never
 * sent again), and the answer and when, which the page the link opens records and changes. No entry
 * in audit_log. The row goes with its account, and before it, at the deletion's mark
 * (account.ts, deleteAccount). docs/adr/0024-gate-numbers.md
 */
export const questions = pgTable("questions", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  keySha256: text("key_sha256").notNull(),
  sentAt: at("sent_at"),
  answer: questionAnswer("answer"),
  answeredAt: at("answered_at"),
}, (t) => [
  unique("questions_key_unique").on(t.keySha256),
  check("questions_key_rule", sql`${t.keySha256} ~ '^[0-9a-f]{64}$'`),
  // an answer comes with when it was given
  check("questions_answer_rule", sql`(${t.answer} is null) = (${t.answeredAt} is null)`),
]).enableRLS();

export const onboardingEmail = pgEnum("onboarding_email", ["welcome", "reminder-1", "reminder-2", "live"]);

/**
 * The emails of item 25 (onboard.ts): the welcome, the two reminders to publish and "Your page is
 * live", one row an account and email, for good, so that each goes once. Written before its email
 * goes (`claimed_at`), when it went written after (null while on its way, or for a welcome the email
 * service did not take, which the nightly job sends again within the account's first day). A
 * reminder's row keeps the SHA-256 of its stop link's random key (the key itself is in the email
 * alone), and no other row has one. No entry in audit_log. The rows go with their account, and before
 * it, at the deletion's mark (account.ts, deleteAccount). docs/adr/0026-onboarding-emails.md
 */
export const onboardingEmails = pgTable("onboarding_emails", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: onboardingEmail("kind").notNull(),
  keySha256: text("key_sha256"),
  claimedAt: at("claimed_at").notNull().defaultNow(),
  sentAt: at("sent_at"),
}, (t) => [
  primaryKey({ columns: [t.userId, t.kind] }),
  unique("onboarding_emails_key_unique").on(t.keySha256),
  // a reminder's key, of a key's hash's shape, and nobody else's
  check("onboarding_emails_key_rule", sql`(${t.keySha256} is not null and ${t.keySha256} ~ '^[0-9a-f]{64}$') = (${t.kind} in ('reminder-1', 'reminder-2'))`),
]).enableRLS();

/** What was done, by whom, to what: publishes, domain changes, plan changes (plan §5). */
export const auditLog = pgTable("audit_log", {
  // A counter: entries are never shown outside, and it keeps them in the order they were written.
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  // The record of what happened outlives the account it names.
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  target: text("target").notNull(),
  // Once the account or its page is deleted, nothing here names the page's addresses or its links
  // (account.ts, deleteAccount): the record stays, without saying whose page it was.
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  // Lookups by person, and a deleted account's entries are found without reading the table.
  index("audit_log_user_id").on(t.userId),
]).enableRLS();

export const activationStep = pgEnum("activation_step", ["opened", "changed", "signed-in", "published", "arrived"]);

/**
 * The steps from a first visit to a publish, for the founder's funnel (plan §9.2, Gate 1):
 * activation.ts writes and reads them. `visitor` is a random id a browser made and keeps in its
 * own storage on the app's origin, never a cookie, and nothing else of the browser is kept: no
 * address, no user agent. Only a step taken signed in names the account. docs/adr/0010-try-before-sign-up.md
 *
 * `arrived` is not a step of the funnel: the browser came to the app by a published page's badge
 * (plan §2.5, the landing page's `?from=<handle>`), counted so that badge-driven arrivals, and
 * the sign-ups among them, can be measured (milestone M6). Which page it came from is not kept.
 * docs/adr/0014-publish-pipeline.md, Decision 12
 */
export const activationSteps = pgTable("activation_steps", {
  visitor: uuid("visitor").notNull(),
  step: activationStep("step").notNull(),
  // The record of a step outlives the account it names, as the audit log's does.
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  // One row per browser and step at most: asking twice records once.
  primaryKey({ name: "activation_steps_pkey", columns: [t.visitor, t.step] }),
  // the visits of a range, and an account's sign-ins and publishes
  index("activation_steps_step_created_at").on(t.step, t.createdAt),
  index("activation_steps_user_id").on(t.userId),
]).enableRLS();
