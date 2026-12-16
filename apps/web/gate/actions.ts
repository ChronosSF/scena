"use server";
// Item 23b's server actions, each a POST to the page it is on, which Next.js accepts only from this
// origin: the list's two presses, from the studio's strip and the account page, which take no
// argument, the account being the session's; and a press on the question's page, which needs no
// session, its key being what it names. The decisions are in list.ts and question.ts; this file gives
// them the session and the database (queries.ts). docs/adr/0024-gate-numbers.md

import { redirect } from "next/navigation";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../account/answer.ts";
import type { ListAnswer, QuestionState } from "./answer.ts";
import { listFor } from "./list.ts";
import { answerQueries, listQueries } from "./queries.ts";
import { answerFor } from "./question.ts";

/** "Tell me when it can", in the studio's strip. */
export async function joinTheList(): Promise<ListAnswer> {
  return listFor(listQueries(), true);
}

/** "Leave the list", in the studio's strip. */
export async function leaveTheList(): Promise<ListAnswer> {
  return listFor(listQueries(), false);
}

/** "Leave the list" on the account page (not drawn, approved on 16 December 2026: docs/adr/0024-gate-numbers.md), a form that posts with JavaScript or without: back to the account page, or to sign in. */
export async function leaveTheListHere(): Promise<void> {
  const left = await listFor(listQueries(), false);
  redirect(!left.ok && left.reason === "signed-out" ? ACCOUNT_SIGN_IN : left.ok ? ACCOUNT_PATH : `${ACCOUNT_PATH}?notice=list`);
}

/** A press of one of the question's three buttons. */
export async function answerTheQuestion(_: QuestionState, form: FormData): Promise<QuestionState> {
  return answerFor(answerQueries(), form);
}
