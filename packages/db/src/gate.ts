// Gate 1's numbers beyond activation and speed (plan §9.2, item 23b; issue 55): the pages online,
// whether they are still in a bio, who pays, the list of people waiting to publish their own drawings,
// and the one question asked by email 30 days after a page is first published. /admin reads the
// numbers (apps/web/gate/numbers.ts), the studio and the account page write the list
// (apps/web/gate/list.ts), and the nightly job and the question's page write the question
// (apps/web/gate/question.ts). docs/adr/0024-gate-numbers.md
//
// - **Each rule is written once, here**, as SQL the numbers and the question's due list both read:
//   "online for 30 days" (onlineSince), paying now (payingNow, billing.ts's PAID and payingAt), the
//   latest days counted (BIO_DAYS of page_stats_days).
// - **By the database's clock**, as activationFunnel reads its steps: the revisions, the days counted
//   and the subscriptions were written with it.
// - **Nothing here names a person to /admin**: gateNumbers answers counts alone.

import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { PAID } from "./billing.ts";
import { isSha256, isUuid } from "./result.ts";
import { pageRevisions, pageStatsDaily, pageStatsDays, pages, questions, subscriptions, users } from "./schema.ts";

type Reader = Pick<Database, "select" | "execute">;

/** How long a page has been online to count as still online: first published at least this many days ago, by the database's clock, and published now. */
export const ONLINE_DAYS = 30;
/** How many of the latest days the nightly rollup has counted "Still in a bio" looks at. */
export const BIO_DAYS = 7;

/**
 * A page online for ONLINE_DAYS, of the pages row named `p`: published now (a revision live, which
 * neither an unpublished page nor one taken down has: schema.ts, pages_published_rule), and first
 * published ONLINE_DAYS ago or more, "first published" being its first revision's published_at, a
 * row that never changes and goes only with its page (page_revisions).
 */
const onlineSince = sql`p.published_revision_id is not null
  and (select r.published_at from ${pageRevisions} r where r.page_id = p.id and r.number = 1) <= now() - make_interval(days => ${ONLINE_DAYS}::int)`;

/** An account whose Pro is paid for now, of the subscriptions row named `s`: payingAt's rule, a status of PAID and the time paid for not over; the seven days after a failed payment not counted. */
const payingNow = sql`s.plan = 'pro' and s.status::text in ${[...PAID]} and s.current_period_end > now()`;

/** Gate 1's numbers on /admin's "Pages and Pro", in counts alone. */
export interface GateNumbers {
  /** The pages published now. */
  published: number;
  /** The pages online for ONLINE_DAYS, and of them: with a view from one of `bioHosts` in the BIO_DAYS latest days counted; and of an account paying for Pro now. */
  online: number;
  inBio: number;
  onPro: number;
  /** The accounts paying for Pro now. */
  paying: number;
  /** The accounts on the list of people waiting to publish their own drawings. */
  waiting: number;
  /** The question's answers, and of them "very disappointed". */
  answers: number;
  very: number;
}

/**
 * Gate 1's numbers, as one query (docs/adr/0024-gate-numbers.md, Decision 1). `bioHosts`: the
 * referrers' hosts that are Instagram's or TikTok's, as the rollup keeps them (apps/web/stats/view.ts,
 * BIO_HOSTS), compared whole: a view whose site is one of them is a visit from the bio. The days a
 * view is looked for in are the BIO_DAYS latest the rollup has counted (page_stats_days), so that a
 * night the job did not run makes the window no shorter; a day not counted yet is not among them.
 */
export async function gateNumbers(db: Reader, input: { bioHosts: readonly string[] }): Promise<GateNumbers> {
  if (input.bioHosts.length === 0) throw new Error("bioHosts: expected the hosts of Instagram and TikTok");
  const [row] = [...await db.execute(sql`
    with online as (
      select p.id, p.user_id from ${pages} p where ${onlineSince}
    ), counted as (
      select day from ${pageStatsDays} order by day desc limit ${BIO_DAYS}
    ), paying as (
      select s.user_id from ${subscriptions} s join ${users} u on u.id = s.user_id and u.deleted_at is null where ${payingNow}
    )
    select
      (select count(*) from ${pages} p where p.published_revision_id is not null)::int as published,
      (select count(*) from online)::int as online,
      (select count(*) from online o where exists (select 1 from ${pageStatsDaily} d where d.page_id = o.id and d.slot_id = ''
        and d.referrer_host in ${[...input.bioHosts]} and d.day in (select day from counted)))::int as in_bio,
      (select count(*) from online o where o.user_id in (select user_id from paying))::int as on_pro,
      (select count(*) from paying)::int as paying,
      (select count(*) from ${users} u where u.waiting_since is not null and u.deleted_at is null)::int as waiting,
      (select count(*) from ${questions} q where q.answer is not null)::int as answers,
      (select count(*) from ${questions} q where q.answer = 'very')::int as very`)] as { published: number; online: number; in_bio: number; on_pro: number; paying: number; waiting: number; answers: number; very: number }[];
  const r = row!;
  return { published: r.published, online: r.online, inBio: r.in_bio, onPro: r.on_pro, paying: r.paying, waiting: r.waiting, answers: r.answers, very: r.very };
}

// ── the list ──────────────────────────────────────────────────────────────────────────────────

/**
 * Puts the live account on the list, once: the moment it first joined is kept when it joins again.
 * Answers since when it is on it, or null for no such live account.
 */
export async function joinList(db: Database, userId: string): Promise<Date | null> {
  if (!isUuid(userId)) return null;
  const [row] = await db.update(users).set({ waitingSince: sql`coalesce(${users.waitingSince}, now())` })
    .where(and(eq(users.id, userId), isNull(users.deletedAt))).returning({ since: users.waitingSince });
  return row?.since ?? null;
}

/** Takes the account off the list. Answers whether it was on it. */
export async function leaveList(db: Database, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const left = await db.update(users).set({ waitingSince: null }).where(and(eq(users.id, userId), isNotNull(users.waitingSince))).returning({ id: users.id });
  return left.length > 0;
}

// ── the question ──────────────────────────────────────────────────────────────────────────────

export type Answer = (typeof questions.$inferSelect)["answer"] & string;
/** The three answers, in the page's order: "Very disappointed", "Somewhat disappointed", "Not disappointed". */
export const ANSWERS: readonly Answer[] = ["very", "somewhat", "not"];

/**
 * The live accounts due the question, `limit` at most: whose page is online for ONLINE_DAYS and that
 * have no row (asked, or on its way), the page first published longest ago first; each with its own
 * address. An account that publishes later is due ONLINE_DAYS after that first publish. Since item 25
 * (sheet AI, decision 4), never an account that stopped the reminders (onboard.ts, stopEmails).
 */
export async function dueForQuestion(db: Reader, limit: number): Promise<{ userId: string; email: string }[]> {
  if (!Number.isSafeInteger(limit) || limit < 1) return [];
  const rows = await db.execute(sql`
    select u.id::text as user_id, u.email::text as email from ${users} u join ${pages} p on p.user_id = u.id
    where u.deleted_at is null and u.emails_stopped_at is null and ${onlineSince} and not exists (select 1 from ${questions} q where q.user_id = u.id)
    order by (select r.published_at from ${pageRevisions} r where r.page_id = p.id and r.number = 1), u.id
    limit ${limit}`);
  return [...rows].map((r) => ({ userId: (r as { user_id: string }).user_id, email: (r as { email: string }).email }));
}

/**
 * Writes the account's row before its email goes, with the SHA-256 of the link's key and no time
 * sent: the one row an account has, so that of two runs at once only the one whose write this was
 * sends. Answers whether it was written; false for an account that has a row, or is not live.
 */
export async function claimQuestion(db: Database, input: { userId: string; keySha256: string }): Promise<boolean> {
  if (!isUuid(input.userId) || !isSha256(input.keySha256)) return false;
  const rows = await db.execute(sql`insert into ${questions} (user_id, key_sha256)
    select u.id, ${input.keySha256} from ${users} u where u.id = ${input.userId} and u.deleted_at is null
    on conflict do nothing returning user_id`);
  return [...rows].length === 1;
}

/** The email went: when, on the row this run wrote (its key's). */
export async function questionSent(db: Database, input: { userId: string; keySha256: string }): Promise<void> {
  if (!isUuid(input.userId)) return;
  await db.update(questions).set({ sentAt: sql`now()` }).where(and(eq(questions.userId, input.userId), eq(questions.keySha256, input.keySha256), isNull(questions.sentAt)));
}

/** The email service did not take it: the row this run wrote goes, and the account is due again the next night. Answers whether it went. */
export async function unclaimQuestion(db: Database, input: { userId: string; keySha256: string }): Promise<boolean> {
  if (!isUuid(input.userId)) return false;
  const gone = await db.delete(questions).where(and(eq(questions.userId, input.userId), eq(questions.keySha256, input.keySha256), isNull(questions.sentAt))).returning({ userId: questions.userId });
  return gone.length > 0;
}

/** The row a key's SHA-256 names, of a live account: its answer, or null while there is none; `found` false for no such row. Nothing is written. */
export async function questionByKey(db: Pick<Database, "select">, keySha256: string): Promise<{ found: false } | { found: true; answer: Answer | null }> {
  if (!isSha256(keySha256)) return { found: false };
  const [row] = await db.select({ answer: questions.answer }).from(questions).innerJoin(users, eq(users.id, questions.userId))
    .where(and(eq(questions.keySha256, keySha256), isNull(users.deletedAt)));
  return row ? { found: true, answer: row.answer } : { found: false };
}

/** Records, or changes, the answer of the row a key's SHA-256 names, of a live account, and when. Answers whether there was such a row. */
export async function answerQuestion(db: Database, input: { keySha256: string; answer: Answer }): Promise<boolean> {
  if (!isSha256(input.keySha256) || !ANSWERS.includes(input.answer)) return false;
  const done = await db.update(questions).set({ answer: input.answer, answeredAt: sql`now()` })
    .where(and(eq(questions.keySha256, input.keySha256), sql`exists (select 1 from ${users} u where u.id = ${questions.userId} and u.deleted_at is null)`))
    .returning({ userId: questions.userId });
  return done.length > 0;
}
