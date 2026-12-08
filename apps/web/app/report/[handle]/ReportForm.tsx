"use client";
// The report page's form (sheet Q): what is wrong (one of four, none chosen at first), what to look
// at, an email address, and "Send report"; once sent, "Thank you" and the way back to the page. It
// posts to the reportPage server action, with JavaScript or without, as the sign-in form does, and
// shows what the action answers: a problem under the field it is about, said to assistive technology
// too, with what was typed kept. With JavaScript the counter counts. The address goes with it, and
// is checked again there (publishing/reports.ts).
import { useActionState, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { at, publicUrl } from "../../../address/messages.ts";
import { EMAIL_MAX } from "../../../auth/sign-in-state.ts";
import { reportPage } from "../../../publishing/actions.ts";
import { UNSENT, type ReportState } from "../../../publishing/answer.ts";
import { REPORT, REPORTED } from "../../../publishing/messages.ts";
import { FieldProblem, Message } from "../../_ui/Shell.tsx";
import styles from "../../_ui/shell.module.css";

const MESSAGE_ID = "report-message";

export function ReportForm({ handle, max }: { handle: string; max: number }) {
  const [state, action, pending] = useActionState(reportPage, UNSENT);
  const [typed, setTyped] = useState(state.text.length);
  const reason = useRef<HTMLSelectElement>(null), text = useRef<HTMLTextAreaElement>(null), email = useRef<HTMLInputElement>(null);
  // the counter follows what the answer kept; the focus goes to the field a problem is about
  useEffect(() => {
    setTyped(state.text.length);
    if (state.field) ({ reason, text, email })[state.field].current?.focus();
  }, [state]);

  if (state.sent) {
    return (
      <>
        <h1 className={styles.title} data-ui="report-thanks">{REPORT.thanks}</h1>
        <p className={styles.lead}>{REPORT.thanksText}</p>
        {/* the page's own address, from the handle the server found live: nothing sent decides it */}
        <a className={styles.back} href={publicUrl(handle)} data-ui="report-back">{REPORT.back(handle)}</a>
      </>
    );
  }
  /**
   * What a field with the problem carries: said to be wrong, and where the sentence is; and the
   * sentence under it: a warning for something left to choose (sheet Q), an error for a field as
   * sign-in says its own.
   */
  const about = (field: ReportState["field"]) => (state.field === field ? { "aria-invalid": true, "aria-describedby": MESSAGE_ID } : {});
  const problem = (field: ReportState["field"]) => (state.field === field && state.problem ? <FieldProblem text={state.problem} warn={field === "reason"} /> : null);
  return (
    <>
      <h1 className={styles.title} data-ui="report-title">{REPORT.title}</h1>
      <p className={styles.lead}>{REPORT.lead} <span className={styles.who}>{at(handle)}</span>.</p>
      <Message id={MESSAGE_ID} text={state.problem} atField={state.field !== null} />
      <form action={action} className={styles.form} data-ui="report-form">
        <input type="hidden" name="handle" value={handle} />
        {/* the fields keep the theme's 12 px apart; the form's gap is between them and the button */}
        <div>
          <div className="field">
            <label className="field-label" htmlFor="reason">{REPORT.what}</label>
            <span className="select-wrap">
              {/* After an answer React puts the form back as it was first drawn, and a choice's default is
                  taken when it is first drawn alone: keyed by what was sent, it is drawn again with it. */}
              <select key={state.reason} ref={reason} id="reason" name="reason" className="select" defaultValue={state.reason} {...about("reason")}>
                <option value="">{REPORT.choose}</option>
                {Object.entries(REPORTED).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
              </select>
              <ChevronDown aria-hidden="true" strokeWidth={1.75} />
            </span>
            {problem("reason")}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="text">
              <span>{REPORT.look}</span>
              <span className={`count${typed > max * 0.85 ? " near" : ""}`} aria-hidden="true" data-ui="report-count">{REPORT.count(typed, max)}</span>
            </label>
            <textarea ref={text} id="text" name="text" className="textarea" rows={3} maxLength={max} placeholder={REPORT.lookPlaceholder}
              defaultValue={state.text} onChange={(e) => setTyped(e.target.value.length)} {...about("text")} />
            {problem("text")}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="email">{REPORT.email}</label>
            <input ref={email} id="email" name="email" type="email" className="input" autoComplete="email" maxLength={EMAIL_MAX} placeholder={REPORT.emailPlaceholder}
              defaultValue={state.email} {...about("email")} aria-describedby={state.field === "email" ? `${MESSAGE_ID} report-email-hint` : "report-email-hint"} />
            <p className="field-hint" id="report-email-hint">{REPORT.emailHint}</p>
            {problem("email")}
          </div>
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={pending} data-ui="report-send">{pending ? REPORT.sending : REPORT.send}</button>
      </form>
    </>
  );
}
