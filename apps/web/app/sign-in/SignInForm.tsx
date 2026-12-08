"use client";
// The sign-in form, in two steps: the email address, then the code from the email. Both post to
// the signIn server action (auth/actions.ts), which answers with what to show next; no Supabase
// client and no session are ever in this file. The code step names the address the person
// typed, so they can see where the email went, and offers a new email or another address.
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { signIn } from "../../auth/actions.ts";
import type { ReturnPath } from "../../auth/return-to.ts";
import { EMAIL_MAX, START } from "../../auth/sign-in-state.ts";
import { FieldProblem, Message } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";

const MESSAGE_ID = "sign-in-message";

export function SignInForm({ next, google, notice, noticeKind }: { next: ReturnPath; google: boolean; notice: string | null; noticeKind: "problem" | "news" }) {
  const [state, action, pending] = useActionState(signIn, START);
  // "Use another address" goes back a step without asking the server; its next answer decides again
  const [another, setAnother] = useState(false);
  useEffect(() => setAnother(false), [state]);
  const step = another ? "email" : state.step;

  const email = useRef<HTMLInputElement>(null), code = useRef<HTMLInputElement>(null);
  // the focus goes where the person has to act: the code once it is asked for, a field that has a problem
  useEffect(() => {
    if (step === "code") { code.current?.focus(); if (state.field === "code") code.current?.select(); }
    else if (another || state.field === "email") email.current?.focus();
  }, [step, state, another]);

  const answered = state !== START;
  // nothing from the code step is said once the person has stepped back from it
  const said = another ? null : !answered ? notice
    : state.problem ??(step === "code" ? `${state.sent > 1 ? "A new email is on its way. " : ""}Check your email: open the link in it, on this device or any other, or type its code here.` : null);
  const kind = !answered ? noticeKind : state.problem ? "problem" : "news";
  // a problem with this step's field is shown under the field
  const fieldProblem = answered && state.field === step ? state.problem : null;

  if (step === "code") {
    return (
      <>
        <Message id={MESSAGE_ID} text={said} kind={kind} atField={!!fieldProblem} />
        <p className={styles.lead}>We sent a sign-in email to <span className={styles.who} data-ui="sent-to">{state.email}</span>.</p>
        <form action={action} className={styles.form} data-ui="code-form">
          <input type="hidden" name="email" value={state.email} />
          <input type="hidden" name="next" value={next} />
          <label className="field-label" htmlFor="code">Code from the email</label>
          <input ref={code} id="code" name="code" className={`input ${styles.code}`} inputMode="numeric" autoComplete="one-time-code"
            maxLength={12} required aria-invalid={state.field === "code"} aria-describedby={state.field === "code" ? MESSAGE_ID : undefined} />
          {fieldProblem ? <FieldProblem text={fieldProblem} /> : null}
          <button type="submit" name="intent" value="verify" className="btn btn-primary" disabled={pending}>{pending ? "Checking…" : "Sign in"}</button>
          <div className={styles.row}>
            <button type="submit" name="intent" value="send" formNoValidate className="btn" disabled={pending}>Send a new email</button>
            <button type="button" className="btn" onClick={() => setAnother(true)}>Use another address</button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <Message id={MESSAGE_ID} text={said} kind={kind} atField={!!fieldProblem} />
      <form action={action} className={styles.form} data-ui="email-form">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="intent" value="send" />
        <label className="field-label" htmlFor="email">Email address</label>
        <input ref={email} id="email" name="email" type="email" className="input" autoComplete="email" required maxLength={EMAIL_MAX}
          defaultValue={state.email} aria-invalid={state.field === "email"} aria-describedby={state.field === "email" ? MESSAGE_ID : undefined} />
        {fieldProblem ? <FieldProblem text={fieldProblem} /> : null}
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Sending…" : "Email me a link and a code"}</button>
        {/* sheet W: under the button, for whichever way in the person takes, Google's included */}
        <p className={`${styles.note} ${styles.agree}`} data-ui="agree">
          By signing in you agree to the <Link href="/terms" prefetch={false}>Terms</Link> and the <Link href="/privacy" prefetch={false}>Privacy</Link> page.
        </p>
      </form>
      {google ? (
        <>
          <p className={styles.or}>or</p>
          {/* a link, not a form: the way to Google leads through two other hosts (app/auth/google/route.ts) */}
          <a className="btn" href={`/auth/google?${new URLSearchParams({ next })}`} data-ui="google">Continue with Google</a>
        </>
      ) : null}
    </>
  );
}
