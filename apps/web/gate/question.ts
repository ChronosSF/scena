// Gate 1's one question (sheet AG, approved by the founder on 16 December 2026; plan §9.2; issue
// 55): "How would you feel if you could no longer use Scena?", asked once by email of each account
// whose page has been online for 30 days, and answered by a press on the page its link opens
// (app/question/[key]). This file is given the database's queries and a mailer rather than a database
// and the network, so that each rule is tested without them (test/gate.test.ts), as
// publishing/takedown.ts is. docs/adr/0024-gate-numbers.md
//
// - **Who, and when** (askQuestions): the nightly job's last part (app/nightly/route.ts), within the
//   time the others leave, ASKED_A_NIGHT accounts at most, those due longest first (@scena/db,
//   dueForQuestion: online for 30 days, never asked).
// - **Asked once, never skipped for good by the email service.** The account's one row is written
//   first, with the SHA-256 of a new random key and no time sent: of two runs at once only the one
//   whose write it was sends. Then the email; taken, the time it went is written; not taken (Resend
//   answered an error, or nothing in time), the row is taken back and the account is due again the
//   next night. What each failure leaves is in the ADR, Decision 4.
// - **The key** is 128 random bits, 32 lowercase hex digits in the link, kept nowhere but in the
//   email: the database keeps its SHA-256 alone. What a request carries is held to that shape before
//   anything is asked or written.
// - **An answer is recorded by a press alone** (answerFor, a form posted): opening the link reads, and
//   never writes. Every key that does not work (not one, no row, an account gone) is answered the same.

import { createHash, randomBytes } from "node:crypto";
import { ANSWERS, ONLINE_DAYS, type Answer } from "@scena/db";
import { field } from "../auth/sign-in-state.ts";
import { whatFailed } from "../drafts/save.ts";
import type { Mailer } from "../publishing/outside.ts";
import { ASKED, GONE, type QuestionState } from "./answer.ts";
import { QUESTION } from "./messages.ts";

/** How many accounts one night asks at most, so that the first night after this ships sends no more than this, however many are due (Decision 4). */
export const ASKED_A_NIGHT = 25;

/** The question's page on the app's origin: /question/<key>. */
export const QUESTION_PATH = "/question";

const KEY = /^[0-9a-f]{32}$/;
/** Whether `v` is a key as a link carries one: 32 lowercase hex digits, one way to match, a fixed length. */
export const isKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);
/** A new key: 128 random bits from the platform's generator. */
export const newKey = (): string => randomBytes(16).toString("hex");
/** What the database keeps of a key: its SHA-256, in hex. */
export const keyHashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
const isAnswer = (v: string): v is Answer => (ANSWERS as readonly string[]).includes(v);

/**
 * The email (sheet AG), plain text, paragraphs apart by an empty line, as the others are: the question
 * and the link to its page on the app's own origin, with the key.
 */
export function questionEmail(link: string): { subject: string; text: string } {
  return {
    subject: QUESTION.subject,
    text: [
      "Hello,",
      `Your page has been online for ${ONLINE_DAYS} days. May we ask you one question?`,
      QUESTION.title,
      `You answer with one press here:\n${link}`,
      "Your answer helps decide what we build next. We will not ask again.",
      "Scena",
    ].join("\n\n"),
  };
}

/** What the nightly part needs: the database's queries, the email service and the app's origin, and the key's maker. */
export interface AskQueries {
  /** The accounts due, `limit` at most (packages/db, dueForQuestion). */
  due(limit: number): Promise<{ userId: string; email: string }[]>;
  /** The row, written once (packages/db, claimQuestion): whether this write made it. */
  claim(input: { userId: string; keySha256: string }): Promise<boolean>;
  /** The email went (packages/db, questionSent). */
  sent(input: { userId: string; keySha256: string }): Promise<void>;
  /** The email was not taken: this run's row taken back (packages/db, unclaimQuestion). */
  unclaim(input: { userId: string; keySha256: string }): Promise<boolean>;
  mail: Mailer;
  /** The app's own origin, where the question's page is. */
  site: string;
  newKey(): string;
}

/** What the part did: accounts asked; accounts whose email was not taken, due again; accounts due and not reached in time. */
export interface AskedRun { asked: number; failed: number; waiting: number }

/** The nightly job's part: each account due, while there is time, asked once (the header says how). Its log names no account and no address. */
export async function askQuestions(q: AskQueries, inTime: () => boolean): Promise<AskedRun> {
  const run: AskedRun = { asked: 0, failed: 0, waiting: 0 };
  const due = await q.due(ASKED_A_NIGHT);
  for (const [i, account] of due.entries()) {
    if (!inTime()) { run.waiting += due.length - i; break; }
    const key = q.newKey(), mine = { userId: account.userId, keySha256: keyHashOf(key) };
    // another run's write found the account first: that run asks it
    if (!(await q.claim(mine))) continue;
    try {
      await q.mail.send({ to: account.email, ...questionEmail(`${q.site}${QUESTION_PATH}/${key}`) });
    } catch (e) {
      run.failed++;
      console.error(`nightly: an account was not asked the question, and is due again the next night: ${whatFailed(e)}`);
      await q.unclaim(mine).catch((u: unknown) => console.error(`nightly: an account's question could not be taken back, so it is not asked again: ${whatFailed(u)}`));
      continue;
    }
    run.asked++;
    await q.sent(mine).catch((e: unknown) => console.error(`nightly: an account was asked the question, and when was not written: ${whatFailed(e)}`));
  }
  return run;
}

/** What the page needs: the row a key names, and the write of an answer (packages/db, questionByKey, answerQuestion). */
export interface AnswerQueries {
  find(keySha256: string): Promise<{ found: false } | { found: true; answer: Answer | null }>;
  answer(input: { keySha256: string; answer: Answer }): Promise<boolean>;
}

/** Whether a key, as the page's address carried it, names a row of a live account: what the page reads as it opens, writing nothing. */
export async function questionAsked(q: Pick<AnswerQueries, "find">, key: unknown): Promise<boolean> {
  return isKey(key) && (await q.find(keyHashOf(key))).found;
}

/**
 * A press, as the form posts it: the key and one of the three answers, held to their shapes, then
 * recorded (or changed) for the row the key names. A key that does not work, of whatever kind, is the
 * one "gone"; an answer that is not one of the three changes nothing, and the question is asked again.
 */
export async function answerFor(q: Pick<AnswerQueries, "answer">, form: FormData): Promise<QuestionState> {
  const key = field(form, "key"), answer = field(form, "answer");
  if (!isKey(key)) return GONE;
  if (!isAnswer(answer)) return ASKED;
  try {
    return (await q.answer({ keySha256: keyHashOf(key), answer })) ? { kind: "answered", answer } : GONE;
  } catch (e) {
    console.error(`question: an answer could not be recorded: ${whatFailed(e)}`);
    return { kind: "asked", problem: QUESTION.failed };
  }
}
