"use client";
// /admin's buttons (sheet R): "Take down", with its reason, and "Dismiss", for a page reported;
// "Allow publishing again", for a page the admin took down. Each is a form that posts to the
// actAsAdmin server action, with JavaScript or without, which asks first that who pressed is the
// admin (publishing/reports.ts). One press, no confirmation; once done, /admin is read again. A
// problem (no reason chosen, or it could not be done just now) is said under the buttons, and to
// assistive technology, as the sign-in form says its own, and the take-down's choice shows the reason
// that was sent.
import { useActionState, useId } from "react";
import { ChevronDown } from "lucide-react";
import type { TakeDownReason } from "@scena/db";
import { actAsAdmin } from "../../publishing/actions.ts";
import { UNPRESSED } from "../../publishing/answer.ts";
import { ADMIN, REASONS } from "../../publishing/messages.ts";
import { FieldProblem, Message } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import own from "./admin.module.css";

/** A page reported: the take-down's reason (`chosen` already for a report of phishing), "Take down" and "Dismiss", up to the latest report shown (`through`). */
export function ReportedActions({ pageId, through, chosen }: { pageId: string; through: number; chosen: TakeDownReason | "" }) {
  const [state, action, pending] = useActionState(actAsAdmin, UNPRESSED);
  const said = useId();
  // After an answer React puts the form back as it was first drawn, and a choice's default is taken
  // when it is first drawn alone: keyed by what it shows, it is drawn again with the reason sent.
  const reason = state.reason ?? chosen;
  return (
    <form action={action} className={own.act} data-ui="report-acts">
      <input type="hidden" name="page" value={pageId} />
      <input type="hidden" name="through" value={through} />
      <div className={`${own.acts} ${styles.tool}`}>
        <span className="select-wrap">
          <select key={reason} name="reason" className="select" defaultValue={reason} aria-label={ADMIN.chooseWhy}
            aria-invalid={state.field === "reason" || undefined} aria-describedby={state.problem ? said : undefined}>
            <option value="">{ADMIN.chooseWhy}</option>
            {Object.entries(REASONS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
          </select>
          <ChevronDown aria-hidden="true" strokeWidth={1.75} />
        </span>
        <button type="submit" name="intent" value="take-down" className={`btn btn-danger ${own.down}`} disabled={pending} data-ui="take-down">{ADMIN.takeDown}</button>
        <button type="submit" name="intent" value="dismiss" className="btn btn-ghost" disabled={pending} data-ui="dismiss">{ADMIN.dismiss}</button>
      </div>
      <Message id={said} text={state.problem} atField={state.field !== null} />
      {state.field && state.problem ? <FieldProblem text={state.problem} warn /> : null}
    </form>
  );
}

/** A page the admin took down: "Allow publishing again". */
export function AllowAction({ pageId }: { pageId: string }) {
  const [state, action, pending] = useActionState(actAsAdmin, UNPRESSED);
  return (
    <form action={action} className={own.act} data-ui="allow-acts">
      <input type="hidden" name="page" value={pageId} />
      <div className={`${own.acts} ${styles.tool}`}>
        <button type="submit" name="intent" value="allow" className="btn" disabled={pending} data-ui="allow">{ADMIN.allow}</button>
      </div>
      <Message text={state.problem} />
    </form>
  );
}
