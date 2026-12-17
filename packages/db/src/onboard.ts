// The emails of an account's first days (item 25, sheet AI, approved by the founder on 17 December
// 2026; issue 49): a welcome when the account is made; two reminders to publish, to an account whose
// page is saved and has never been published, a day on and three days on; and "Your page is live" at
// its first publish. And the stop a reminder's link records. The web app words and sends them
// (apps/web/onboard/emails.ts), when a sign-in makes an account, when a publish makes a page's first
// revision and when the nightly job runs; this file keeps what was sent and holds who is due, as SQL
// written once, by the database's clock. docs/adr/0026-onboarding-emails.md
//
// - **One row an account and email, written before the email goes** (claimEmail), in a transaction
//   that holds the account's row: of two sign-ins, two publishes or two runs at once, only the one
//   whose write it was sends; the claim asks the rule again as it writes, so a reminder is never
//   claimed for an account that published, stopped them or was deleted since the list was read.
// - **Who is due a reminder** (byAge, remindable), read by the nightly job's list and by the claim
//   alike: an account made since this shipped (it has the welcome's row, which is written as the
//   account is made), a day old and not past REMINDER_DAYS.last, with a page saved to it that has no
//   revision at all, live, not stopped; the second from three days, the first between one and three;
//   each once, never two within REMINDERS_APART_HOURS, and so never a third.
// - **The stop is the account's** (users.emails_stopped_at): either reminder's key stops it, before
//   and after, and opening its link reads it alone (emailsByKey).

import { and, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { isSha256, isUuid } from "./result.ts";
import { onboardingEmails, pageRevisions, pages, users } from "./schema.ts";

type Reader = Pick<Database, "execute">;

/** The four emails, by the row each keeps: the welcome, the first reminder, the second, and "Your page is live". */
export type EmailKind = (typeof onboardingEmails.$inferSelect)["kind"];
export const EMAIL_KINDS: readonly EmailKind[] = onboardingEmails.kind.enumValues;
/** Whether the email is a reminder: the two that carry a stop link, and the only rows with a key. */
export const isReminder = (kind: EmailKind): boolean => kind === "reminder-1" || kind === "reminder-2";

/**
 * The account's age in days from which each reminder is due, the sheet's one day and three, and the
 * age past which neither is any more: a job that did not run for days sends nothing stale.
 */
export const REMINDER_DAYS = { first: 1, second: 3, last: 7 } as const;
/** How long after a reminder was claimed another may be: never two in one night, however often the job is asked. */
export const REMINDERS_APART_HOURS = 20;
/**
 * A welcome the email service did not take is sent again by the nightly job, once: within the
 * account's first WELCOME_AGAIN_DAYS, and not before WELCOME_AGAIN_MINUTES after it was claimed, past
 * any send still on its way (the service is given 5 s).
 */
export const WELCOME_AGAIN_DAYS = 1;
export const WELCOME_AGAIN_MINUTES = 10;

const ago = (days: number) => sql`now() - make_interval(days => ${days}::int)`;

/** The reminder the account's age makes due, of the users row named `u`: the second from REMINDER_DAYS.second, the first from .first; null before. */
const byAge = sql`(case when u.created_at <= ${ago(REMINDER_DAYS.second)} then 'reminder-2' when u.created_at <= ${ago(REMINDER_DAYS.first)} then 'reminder-1' end)`;

/**
 * Whether the account, the users row named `u`, may be sent the reminder its age makes due (byAge):
 * live, not stopped, made since this shipped (the welcome's row) and not more than REMINDER_DAYS.last
 * days ago; a page saved to it that has never been published (no revision at all); and that reminder
 * not claimed before, nor any within REMINDERS_APART_HOURS.
 */
const remindable = sql`u.deleted_at is null and u.emails_stopped_at is null and u.created_at > ${ago(REMINDER_DAYS.last)}
  and exists (select 1 from ${onboardingEmails} w where w.user_id = u.id and w.kind = 'welcome')
  and exists (select 1 from ${pages} p where p.user_id = u.id and not exists (select 1 from ${pageRevisions} r where r.page_id = p.id))
  and not exists (select 1 from ${onboardingEmails} e where e.user_id = u.id and e.kind in ('reminder-1', 'reminder-2')
    and (e.kind::text = ${byAge} or e.claimed_at > now() - make_interval(hours => ${REMINDERS_APART_HOURS}::int)))`;

/** A welcome to send again, of the users row `u` and its welcome's row `w`: not sent, claimed long enough ago, the account live and in its first day. */
const welcomeAgain = sql`u.deleted_at is null and u.created_at > ${ago(WELCOME_AGAIN_DAYS)} and w.sent_at is null
  and w.claimed_at <= now() - make_interval(mins => ${WELCOME_AGAIN_MINUTES}::int)`;

/** One email due to one account, as the nightly job sends it: whose, its own address, and which ("Your page is live" never: a publish sends it). */
export interface Due { userId: string; email: string; kind: Exclude<EmailKind, "live"> }

/**
 * What the nightly job sends, `limit` at most: the welcomes to send again first (their day is
 * short), then the reminders due, the accounts made longest ago first; each with the account's own
 * address.
 */
export async function dueEmails(db: Reader, limit: number): Promise<Due[]> {
  if (!Number.isSafeInteger(limit) || limit < 1) return [];
  const rows = await db.execute(sql`
    select user_id, email, kind from (
      select u.id::text as user_id, u.email::text as email, 'welcome' as kind, 0 as o, u.created_at
        from ${users} u join ${onboardingEmails} w on w.user_id = u.id and w.kind = 'welcome' where ${welcomeAgain}
      union all
      select u.id::text, u.email::text, ${byAge}, 1, u.created_at from ${users} u where ${byAge} is not null and ${remindable}
    ) d order by o, created_at, user_id
    limit ${limit}`);
  return [...rows].map((r) => { const d = r as { user_id: string; email: string; kind: Due["kind"] }; return { userId: d.user_id, email: d.email, kind: d.kind }; });
}

/** An email's row: the account's, which email, and for a reminder the SHA-256 of its stop link's key (null for the others). */
export interface EmailRow { userId: string; kind: EmailKind; keySha256: string | null }
const wellFormed = (r: EmailRow) => isUuid(r.userId) && EMAIL_KINDS.includes(r.kind) && (isReminder(r.kind) ? isSha256(r.keySha256) : r.keySha256 === null);

/**
 * Writes the email's row before it goes, with the account's row held until the write is done, so
 * that claims for one account take turns: whether this write made it (and this caller is to send).
 * For a live account alone; a reminder only while its rule holds now (remindable), so that one
 * claimed in the same moment as another, or after a publish, a stop or the deletion, is not; a welcome
 * only in the account's first day, and again (its row's time claimed moved on) when it was not sent
 * and was claimed long enough ago (welcomeAgain); "Your page is live" once, whatever came before.
 */
export async function claimEmail(db: Database, row: EmailRow): Promise<boolean> {
  if (!wellFormed(row)) return false;
  return db.transaction(async (tx) => {
    const [held] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, row.userId), isNull(users.deletedAt))).for("no key update");
    if (!held) return false;
    // read in a statement of its own, once the row is held: it sees what a claim before it wrote
    const rule = row.kind === "welcome" ? sql`u.created_at > ${ago(WELCOME_AGAIN_DAYS)}` : isReminder(row.kind) ? sql`${byAge} = ${row.kind} and ${remindable}` : sql`true`;
    const conflict = row.kind === "welcome"
      ? sql`on conflict (user_id, kind) do update set claimed_at = now() where e.sent_at is null and e.claimed_at <= now() - make_interval(mins => ${WELCOME_AGAIN_MINUTES}::int)`
      : sql`on conflict do nothing`;
    const written = await tx.execute(sql`insert into ${onboardingEmails} as e (user_id, kind, key_sha256)
      select u.id, ${row.kind}::onboarding_email, ${row.keySha256}::text from ${users} u where u.id = ${row.userId} and ${rule}
      ${conflict} returning e.user_id`);
    return [...written].length === 1;
  });
}

/** This claim's row, not sent: the account's, of that email, with that key (or none). */
const unsentRow = (row: EmailRow) => and(eq(onboardingEmails.userId, row.userId), eq(onboardingEmails.kind, row.kind), isNull(onboardingEmails.sentAt),
  sql`${onboardingEmails.keySha256} is not distinct from ${row.keySha256}`);

/** The email went: when, on the row this claim wrote. */
export async function emailSent(db: Database, row: EmailRow): Promise<void> {
  if (!wellFormed(row)) return;
  await db.update(onboardingEmails).set({ sentAt: sql`now()` }).where(unsentRow(row));
}

/** The email service did not take it: the row this claim wrote goes, still unsent, and the email is due again as its rule says. Answers whether it went. */
export async function unclaimEmail(db: Database, row: EmailRow): Promise<boolean> {
  if (!wellFormed(row)) return false;
  return (await db.delete(onboardingEmails).where(unsentRow(row)).returning({ userId: onboardingEmails.userId })).length > 0;
}

/** Whether a stop link's key (its SHA-256) is a reminder's of a live account, and whether that account has stopped the emails. Nothing is written. */
export async function emailsByKey(db: Reader, keySha256: string): Promise<{ found: false } | { found: true; stopped: boolean }> {
  if (!isSha256(keySha256)) return { found: false };
  const [row] = [...await db.execute(sql`select u.emails_stopped_at is not null as stopped from ${onboardingEmails} e join ${users} u on u.id = e.user_id
    where e.key_sha256 = ${keySha256} and u.deleted_at is null`)] as { stopped: boolean }[];
  return row ? { found: true, stopped: row.stopped } : { found: false };
}

/**
 * Stops the reminders and the one question of the live account whose reminder carried this key (its
 * SHA-256), the first moment kept when it is stopped again. Answers whether there was such an account.
 */
export async function stopEmails(db: Database, keySha256: string): Promise<boolean> {
  if (!isSha256(keySha256)) return false;
  const stopped = await db.update(users).set({ emailsStoppedAt: sql`coalesce(${users.emailsStoppedAt}, now())` })
    .where(and(isNull(users.deletedAt), sql`${users.id} = (select e.user_id from ${onboardingEmails} e where e.key_sha256 = ${keySha256})`)).returning({ id: users.id });
  return stopped.length > 0;
}
