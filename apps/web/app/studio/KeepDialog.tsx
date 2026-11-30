"use client";
// Which version to keep (docs/adr/0010-try-before-sign-up.md): after sign-in, or at any opening,
// when the account has a page and this browser other work on it. A dialog over the studio in its
// own style: the studio's Dialog and Button, and the export dialog's choice rows. The account's
// page is open behind it and the work that was here set aside (drafts/autosave.ts), so "Decide
// later", Escape and a press outside leave things as they are. The words are drafts/messages.ts's.
//
// The heading takes the focus as it opens, as the scene picker's does, so that a key held on the
// way in cannot choose.
import { useEffect, useId, useRef } from "react";
import { ChevronRight, Cloud, Laptop } from "lucide-react";
import { Button, Dialog } from "@scena/studio";
import type { Keep, Question } from "../../drafts/autosave.ts";
import { KEEP, versionLine } from "../../drafts/messages.ts";
import styles from "./keep-dialog.module.css";

export function KeepDialog({ question, onKeep }: { question: Question | null; onKeep: (choice: Keep) => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const open = !!question;
  // after the Dialog's own effect, which shows it
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  const now = Date.now();
  return (
    <Dialog open={open} onClose={() => onKeep("later")} labelledBy={`${id}-h`}>
      {question ? (
        <div data-ui="keep-dialog">
          <div className="dlg-body">
            <h2 className="dlg-title" id={`${id}-h`} tabIndex={-1} ref={heading}>{KEEP.title}</h2>
            <p className="dlg-text">{KEEP.text}</p>
            <div className="dl-list">
              <button type="button" className="dl-item" onClick={() => onKeep("account")} data-ui="keep-account">
                <span className="dl-icon"><Cloud aria-hidden="true" strokeWidth={1.75} /></span>
                <span><span className="dl-title">{KEEP.account}</span><br /><span className="dl-sub">{versionLine(question.account, "saved", now)}</span></span>
                <ChevronRight aria-hidden="true" strokeWidth={1.75} />
              </button>
              <button type="button" className="dl-item" onClick={() => onKeep("here")} data-ui="keep-here">
                <span className="dl-icon"><Laptop aria-hidden="true" strokeWidth={1.75} /></span>
                <span><span className="dl-title">{KEEP.here}</span><br /><span className="dl-sub">{versionLine(question.here, "changed", now)}</span></span>
                <ChevronRight aria-hidden="true" strokeWidth={1.75} />
              </button>
            </div>
            <p className={`field-hint ${styles.note}`}>{KEEP.note}</p>
          </div>
          <div className="dlg-foot">
            <Button onClick={() => onKeep("later")} data-ui="keep-later">{KEEP.later}</Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
