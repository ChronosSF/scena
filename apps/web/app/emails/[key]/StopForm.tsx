"use client";
// The stop page's form (sheet AI): "Stop these emails?", its sentence and its one button, the theme's
// button at the card's width as the question's answers are (.answers), a submit of a form that posts
// to the stopTheEmails server action, with JavaScript or without; then "You will get no more of these
// emails." in its place, or, for a link that does not work, its card. The key goes with the press as
// the page's address had it, held to its shape by the page before it is written here, and again by
// the action (onboard/emails.ts). docs/adr/0026-onboarding-emails.md
import { useActionState } from "react";
import { stopTheEmails } from "../../../onboard/actions.ts";
import type { StopState } from "../../../onboard/answer.ts";
import { STOP } from "../../../onboard/messages.ts";
import { Said } from "../../_ui/Said.tsx";
import { Message } from "../../_ui/Shell.tsx";
import styles from "../../_ui/shell.module.css";

/** `opened`: what the page found as it opened (onboard/emails.ts, stopAsked); `stopKey`, the key its address carried, for the question alone. */
export function StopForm({ stopKey, opened }: { stopKey: string; opened: StopState }) {
  const [state, action, pending] = useActionState(stopTheEmails, opened);
  // an answer to a press, not the page as it opened: the button has gone, and the focus goes to what took its place
  const pressed = state !== opened;
  if (state.kind === "gone") return <Said title={STOP.gone} lead={STOP.goneText} ui="stop-gone" focus={pressed} />;
  if (state.kind === "stopped") return <Said title={STOP.stopped} lead={STOP.stoppedText} ui="stop-done" focus={pressed} />;
  return (
    <>
      <h1 className={styles.title} data-ui="stop-title">{STOP.title}</h1>
      <p className={styles.lead}>{STOP.text}</p>
      <Message text={state.problem} />
      <form action={action} className={styles.answers} data-ui="stop-form">
        <input type="hidden" name="key" value={stopKey} />
        <button type="submit" className="btn" disabled={pending} data-ui="stop-press">{STOP.stop}</button>
      </form>
    </>
  );
}
