"use client";
// The one question's form (sheet AG): its three buttons, one under another, each a submit of the
// form with its answer, which posts to the answerTheQuestion server action with JavaScript or
// without; then "Thank you." and the answer given, or, for a link that does not work, the sheet's one
// page for that (Gone). The key goes with the press, as the page's address had it, held to its shape
// by the page before it is written here, and again by the action (gate/question.ts). Pressed again
// from the link opened again, the answer changes. docs/adr/0024-gate-numbers.md, Decision 5
import { useActionState } from "react";
import type { Answer } from "@scena/db";
import { answerTheQuestion } from "../../../gate/actions.ts";
import { ASKED } from "../../../gate/answer.ts";
import { QUESTION } from "../../../gate/messages.ts";
import { Said } from "../../_ui/Said.tsx";
import { Message } from "../../_ui/Shell.tsx";
import styles from "../../_ui/shell.module.css";

const ANSWERS = Object.keys(QUESTION.answers) as Answer[];

/** A link that does not work any more, whatever the reason (sheet AG): the page as it opens and a press's answer alike. */
export function Gone({ focus }: { focus?: boolean }) {
  return <Said title={QUESTION.gone} lead={QUESTION.goneText} ui="question-gone" focus={focus} />;
}

export function QuestionForm({ questionKey }: { questionKey: string }) {
  const [state, action, pending] = useActionState(answerTheQuestion, ASKED);

  if (state.kind === "gone") return <Gone focus />;
  // the button pressed has gone with the question: the focus goes to what took its place
  if (state.kind === "answered") return <Said title={QUESTION.thanks} lead={QUESTION.answered(state.answer)} ui="question-thanks" leadUi="question-answered" focus />;
  return (
    <>
      <h1 className={styles.title} data-ui="question-title">{QUESTION.title}</h1>
      <Message text={state.problem} />
      <form action={action} className={styles.answers} data-ui="question-form">
        <input type="hidden" name="key" value={questionKey} />
        {ANSWERS.map((a) => <button key={a} type="submit" name="answer" value={a} className="btn" disabled={pending} data-ui={`answer-${a}`}>{QUESTION.answers[a]}</button>)}
      </form>
    </>
  );
}
