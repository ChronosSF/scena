"use client";
// The one question's form (sheet AG): its three buttons, one under another, each a submit of the
// form with its answer, which posts to the answerTheQuestion server action with JavaScript or
// without; then "Thank you." and the answer given, or, for a link that does not work, the sheet's one
// page for that (Gone). The key goes with the press, as the page's address had it, held to its shape
// by the page before it is written here, and again by the action (gate/question.ts). Pressed again
// from the link opened again, the answer changes. docs/adr/0024-gate-numbers.md, Decision 5
import { useActionState, useEffect, useRef } from "react";
import type { Answer } from "@scena/db";
import { answerTheQuestion } from "../../../gate/actions.ts";
import { ASKED } from "../../../gate/answer.ts";
import { QUESTION } from "../../../gate/messages.ts";
import { Message } from "../../_ui/Shell.tsx";
import styles from "../../_ui/shell.module.css";

const ANSWERS = Object.keys(QUESTION.answers) as Answer[];

/** A link that does not work any more, whatever the reason (sheet AG): the page as it opens and a press's answer alike. */
export function Gone({ focus }: { focus?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) title.current?.focus(); }, [focus]);
  return (
    <>
      <h1 className={styles.title} ref={title} tabIndex={-1} data-ui="question-gone">{QUESTION.gone}</h1>
      <p className={styles.lead}>{QUESTION.goneText}</p>
    </>
  );
}

export function QuestionForm({ questionKey }: { questionKey: string }) {
  const [state, action, pending] = useActionState(answerTheQuestion, ASKED);
  const thanks = useRef<HTMLHeadingElement>(null);
  // the button pressed has gone with the question: the focus goes to what took its place
  useEffect(() => { if (state.kind === "answered") thanks.current?.focus(); }, [state]);

  if (state.kind === "gone") return <Gone focus />;
  if (state.kind === "answered") {
    return (
      <>
        <h1 className={styles.title} ref={thanks} tabIndex={-1} data-ui="question-thanks">{QUESTION.thanks}</h1>
        <p className={styles.lead} data-ui="question-answered">{QUESTION.answered(state.answer)}</p>
      </>
    );
  }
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
