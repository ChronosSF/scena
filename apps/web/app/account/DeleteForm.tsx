"use client";
// "Delete my account…" pressed: the section asks once more (sheet U): the account's address to type,
// "Delete my account for good" and "Keep my account". It posts to the deleteMyAccount server action,
// with JavaScript or without, as the sign-in form does, and shows what the action answers: anything
// typed that is not the account's address is said under the field, an error with the field
// outlined, and to assistive technology too; what was typed is shown again. The field is checked on
// the server alone (noValidate), so that every answer is said the one way. Once the account is
// deleted, the action sends the browser to the page after it.
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { deleteMyAccount } from "../../account/actions.ts";
import { ACCOUNT_PATH, UNASKED } from "../../account/answer.ts";
import { DELETE } from "../../account/messages.ts";
import { EMAIL_MAX } from "../../auth/sign-in-state.ts";
import { FieldProblem, Message } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";

const MESSAGE_ID = "delete-message";

export function DeleteForm() {
  const [state, action, pending] = useActionState(deleteMyAccount, UNASKED);
  const email = useRef<HTMLInputElement>(null);
  // the focus goes back to the field a problem is about
  useEffect(() => { if (state.field === "email") email.current?.focus(); }, [state]);

  return (
    <form action={action} className={styles.form} noValidate data-ui="delete-form">
      <Message id={MESSAGE_ID} text={state.problem} atField={state.field !== null} />
      <div className="field">
        <label className="field-label" htmlFor="delete-email">{DELETE.label}</label>
        {/* After an answer React puts the form back to the fields' defaults: what was sent is the default, so it is what the field shows */}
        <input ref={email} id="delete-email" name="email" type="email" className="input" autoComplete="off" spellCheck={false} maxLength={EMAIL_MAX}
          autoFocus defaultValue={state.typed} aria-invalid={state.field === "email"} aria-describedby={state.field === "email" ? MESSAGE_ID : undefined} />
        {state.field === "email" && state.problem ? <FieldProblem text={state.problem} /> : null}
      </div>
      <div className={styles.acts}>
        <button type="submit" className="btn btn-danger" disabled={pending} data-ui="delete-go">{pending ? DELETE.going : DELETE.go}</button>
        <Link className="btn btn-ghost" href={ACCOUNT_PATH} prefetch={false} scroll={false} data-ui="delete-keep">{DELETE.keep}</Link>
      </div>
    </form>
  );
}
