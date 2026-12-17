// Item 23b's queries as this server has them: the session, the database's (packages/db, gate.ts),
// the email service and the app's origin. Server code only (test/boundary.test.ts).
// docs/adr/0024-gate-numbers.md

import "server-only";
import { answerQuestion, claimQuestion, dueForQuestion, joinList, leaveList, questionByKey, questionSent, unclaimQuestion } from "@scena/db";
import { database } from "../auth/db.ts";
import { whoIsAsking } from "../auth/server.ts";
import { newKey } from "../link-key.ts";
import { emailingWithLinks } from "../publishing/env.ts";
import type { ListQueries } from "./list.ts";
import type { AnswerQueries, AskQueries } from "./question.ts";

export const listQueries = (): ListQueries => ({ who: whoIsAsking, join: (userId) => joinList(database(), userId), leave: (userId) => leaveList(database(), userId) });

export const answerQueries = (): AnswerQueries => ({ find: (keySha256) => questionByKey(database(), keySha256), answer: (input) => answerQuestion(database(), input) });

/**
 * The nightly part's; or, on a server with no email service or no origin of its own for the link,
 * why nobody can be asked there (nobody is, rather than an account marked asked with nothing sent).
 */
export function askQueries(): { q: AskQueries } | { why: string } {
  const ready = emailingWithLinks();
  if ("why" in ready) return ready;
  return { q: {
    due: (limit) => dueForQuestion(database(), limit),
    claim: (input) => claimQuestion(database(), input),
    sent: (input) => questionSent(database(), input),
    unclaim: (input) => unclaimQuestion(database(), input),
    ...ready, newKey,
  } };
}
