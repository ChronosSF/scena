// The page the one question's link opens (sheet AG, approved by the founder on 16 December 2026):
// /question/<key>, one of the app's own pages in the shell's card, open to anyone with the link: it
// asks no one to sign in, reads no session, sets no cookie, and is kept out of search indexes. It
// opens on the question and its three buttons, and opening it records nothing (a mail program that
// opens links by itself answers nothing): only a press, a form posted, does (QuestionForm.tsx). A key
// that does not work, of whatever kind (not of the right shape, no row, an account gone), and every
// key on a server with no database, is the one card for that (Gone), drawn by the server, the same
// for every one. Not Next.js's 404: a page's notFound() is answered with an error document that only
// JavaScript draws, and this card is drawn without it too. docs/adr/0024-gate-numbers.md, Decision 5
import type { Metadata } from "next";
import { recordsSteps } from "../../../auth/env.ts";
import { QUESTION } from "../../../gate/messages.ts";
import { answerQueries } from "../../../gate/queries.ts";
import { questionAsked } from "../../../gate/question.ts";
import { Shell } from "../../_ui/Shell.tsx";
import { Gone, QuestionForm } from "./QuestionForm.tsx";

export const metadata: Metadata = { title: QUESTION.subject, robots: { index: false } };

export default async function QuestionPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  // held to its shape before anything is asked or written: questionAsked asks nothing of any other
  const asked = recordsSteps() && (await questionAsked(answerQueries(), key));
  return <Shell>{asked ? <QuestionForm questionKey={key} /> : <Gone />}</Shell>;
}
