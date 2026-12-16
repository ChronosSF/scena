"use client";
// The parts of the account page's "Your own domain" (sheet AF) that run in the browser: the field and
// Connect, "Connect again", the question "Remove domain" asks once more, the record with its two
// Copy buttons, and the page asking again while it waits for Cloudflare. Each form posts to its server
// action (domains/actions.ts), with JavaScript or without, and shows what it answers: a problem under
// the field, in the warning colour with its triangle as the sheet draws it, said to assistive
// technology too, and what was typed shown again. Checked on the server alone (noValidate), so that
// every answer is said the one way. DomainSection.tsx lays them out.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock } from "lucide-react";
import { useActionState, useEffect, useRef, type RefObject } from "react";
import { ACCOUNT_PATH } from "../../account/answer.ts";
import { connectMyDomain, removeMyDomain } from "../../domains/actions.ts";
import { TYPED_MAX, UNCONNECTED, UNREMOVED } from "../../domains/answer.ts";
import { DOMAIN, WATCH_MS } from "../../domains/messages.ts";
import { CopyButton } from "../_ui/CopyButton.tsx";
import { FieldProblem, Message } from "../_ui/Shell.tsx";
import controls from "../_ui/controls.module.css";
import styles from "../_ui/shell.module.css";

const MESSAGE_ID = "domain-message", HINT_ID = "domain-hint";
/** How long the page goes on asking while it is open: an hour, past which "Check now" and a reload ask. */
const WATCH_FOR_MS = 60 * 60_000;

/** On Pro, nothing connected: "Domain", the field and Connect beside it, and the hint, or the problem in its place. */
export function ConnectForm() {
  const [state, action, pending] = useActionState(connectMyDomain, UNCONNECTED);
  const field = useRef<HTMLInputElement>(null);
  // the focus goes back to the field a problem is about
  useEffect(() => { if (state.problem) field.current?.focus(); }, [state]);
  return (
    <form action={action} className={styles.form} noValidate data-ui="domain-form">
      <Message id={MESSAGE_ID} text={state.problem} atField />
      <div className="field">
        <label className="field-label" htmlFor="domain-name">{DOMAIN.label}</label>
        <div className={controls.beside}>
          {/* After an answer React puts the form back to the fields' defaults: what was sent is the default, so it is what the field shows */}
          <input ref={field} id="domain-name" name="domain" className="input" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={TYPED_MAX}
            placeholder={DOMAIN.placeholder} defaultValue={state.typed} aria-invalid={!!state.problem} aria-describedby={state.problem ? MESSAGE_ID : HINT_ID} data-ui="domain-field" />
          <button type="submit" className="btn" disabled={pending} data-ui="domain-connect">{DOMAIN.connect}</button>
        </div>
        {state.problem ? <FieldProblem text={state.problem} warn /> : <p className="field-hint" id={HINT_ID}>{DOMAIN.hint}</p>}
      </div>
    </form>
  );
}

/** Disconnected and held, back on Pro: "Connect again", which connects the same name, its problem said under it. */
export function ConnectAgain({ hostname }: { hostname: string }) {
  const [state, action, pending] = useActionState(connectMyDomain, UNCONNECTED);
  return (
    <form action={action} className={styles.form} data-ui="domain-again-form">
      <input type="hidden" name="domain" value={hostname} />
      <Message text={state.problem} />
      <div className={styles.acts}><button type="submit" className="btn" disabled={pending} data-ui="domain-again">{DOMAIN.again}</button></div>
    </form>
  );
}

/** "Remove domain" pressed: the question's two buttons, in the section's place (?remove-domain), the problem above them when it could not be done. */
export function RemoveForm() {
  const [state, action, pending] = useActionState(removeMyDomain, UNREMOVED);
  return (
    <form action={action} className={styles.form} data-ui="domain-remove-form">
      <Message text={state.problem} />
      <div className={styles.acts}>
        <button type="submit" className="btn btn-danger" disabled={pending} data-ui="domain-remove-go">{DOMAIN.remove}</button>
        <Link className="btn" href={ACCOUNT_PATH} prefetch={false} scroll={false} data-ui="domain-keep">{DOMAIN.keep}</Link>
      </div>
    </form>
  );
}

/** What a span shows, selected, for the person to copy where the browser keeps the clipboard to itself. */
const selectIn = (el: RefObject<HTMLSpanElement | null>) => () => { const s = getSelection(); if (el.current && s) s.selectAllChildren(el.current); };

/** The one record to add (sheet AF): its type, its name with Copy, its target with Copy; each Copy described by what it copies. */
export function DomainRecord({ hostname, target }: { hostname: string; target: string }) {
  const name = useRef<HTMLSpanElement>(null), to = useRef<HTMLSpanElement>(null);
  return (
    <div className={styles.rec} data-ui="domain-record">
      <div><span className={styles.k}>{DOMAIN.record.type}</span><span className={styles.v} data-ui="record-type">{DOMAIN.record.cname}</span></div>
      <div>
        <span className={styles.k} id="record-name">{DOMAIN.record.name}</span><span className={styles.v} ref={name} data-ui="record-name">{hostname}</span>
        <CopyButton text={hostname} select={selectIn(name)} ui="record-name-copy" describedBy="record-name" />
      </div>
      <div>
        <span className={styles.k} id="record-target">{DOMAIN.record.target}</span><span className={styles.v} ref={to} data-ui="record-target">{target}</span>
        <CopyButton text={target} select={selectIn(to)} ui="record-target-copy" describedBy="record-target" />
      </div>
    </div>
  );
}

/** The two things a domain waits for (sheet AF), a line each: the record, done or not, and the secure connection. */
export function DomainSteps({ found, hostname }: { found: boolean; hostname: string }) {
  return (
    <div className={styles.steps} data-ui="domain-steps">
      {found ? <p className={styles.done}><Check aria-hidden="true" strokeWidth={1.75} /><span>{DOMAIN.found(hostname)}</span></p> : <p><Clock aria-hidden="true" strokeWidth={1.75} /><span>{DOMAIN.waiting}</span></p>}
      <p><Clock aria-hidden="true" strokeWidth={1.75} /><span>{found ? DOMAIN.setting : DOMAIN.https}</span></p>
    </div>
  );
}

/**
 * While a domain is not live, the page asks the server again every WATCH_MS, while it is shown and for
 * WATCH_FOR_MS at most: the server reads Cloudflare as it draws the page (domains/domains.ts, seenNow).
 * Nothing on the screen changes but what Cloudflare says.
 */
export function DomainWatch() {
  const router = useRouter();
  useEffect(() => {
    const from = Date.now();
    const t = setInterval(() => { if (document.visibilityState === "visible" && Date.now() - from < WATCH_FOR_MS) router.refresh(); }, WATCH_MS);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
