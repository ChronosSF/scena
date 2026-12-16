// Item 23b's queries as this server has them: the session, the database's (packages/db, gate.ts),
// the email service and the app's origin. Server code only (test/boundary.test.ts).
// docs/adr/0024-gate-numbers.md

import "server-only";
import { answerQuestion, claimQuestion, dueForQuestion, joinList, leaveList, questionByKey, questionSent, unclaimQuestion } from "@scena/db";
import { appOrigin, database } from "../auth/db.ts";
import { whoIsAsking } from "../auth/server.ts";
import { emailingForReal } from "../publishing/env.ts";
import type { ListQueries } from "./list.ts";
import { newKey, type AnswerQueries, type AskQueries } from "./question.ts";

export const listQueries = (): ListQueries => ({ who: whoIsAsking, join: (userId) => joinList(database(), userId), leave: (userId) => leaveList(database(), userId) });

export const answerQueries = (): AnswerQueries => ({ find: (keySha256) => questionByKey(database(), keySha256), answer: (input) => answerQuestion(database(), input) });

/**
 * The nightly part's; or, on a server with no email service or no origin of its own for the link,
 * why nobody can be asked there (nobody is, rather than an account marked asked with nothing sent).
 */
export function askQueries(): { q: AskQueries } | { why: string } {
  const mail = emailingForReal(), site = appOrigin();
  if (!mail) return { why: "email is not set up on this server" };
  if (!site) return { why: "this server has no address of its own for the link (sign-in is not set up)" };
  return { q: {
    due: (limit) => dueForQuestion(database(), limit),
    claim: (input) => claimQuestion(database(), input),
    sent: (input) => questionSent(database(), input),
    unclaim: (input) => unclaimQuestion(database(), input),
    mail, site, newKey,
  } };
}
