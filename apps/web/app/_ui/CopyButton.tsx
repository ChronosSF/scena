"use client";
// "Copy", one control wherever the app hands over something to paste elsewhere (sheet I's, in the
// dialog after Publish, PublishDialog.tsx; sheet AF's record of a domain, the account page): it copies
// `text`, says "Copied" in its place for a moment, with the check in the theme's ok colour, and says
// so to a screen reader in a live region of its own (a dialog is modal, out of any page region's
// reach); the two words are laid over each other, so that the button keeps its width. Where the
// browser keeps the clipboard to itself, `select` selects what it shows, for the person to copy.
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { LIVE } from "../../publishing/messages.ts";
import styles from "./controls.module.css";

/** How long "Copied" stays in Copy's place. */
const COPIED_MS = 2000;

/** `describedBy`: what it copies, by its name, where more than one Copy is together (the record's Name and Target). */
export function CopyButton({ text, select, ui, describedBy }: { text: string; select: () => void; ui: string; describedBy?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      select();
    }
  };
  return (
    <>
      <button type="button" className="btn" onClick={() => void copy()} data-ui={ui} data-copied={copied || undefined} aria-describedby={describedBy}>
        <span className={styles.faces}>
          <span className={copied ? `${styles.face} ${styles.room}` : styles.face}><Copy aria-hidden="true" strokeWidth={1.75} />{LIVE.copy}</span>
          <span className={copied ? styles.face : `${styles.face} ${styles.room}`}><Check className={styles.ok} aria-hidden="true" strokeWidth={1.75} />{LIVE.copied}</span>
        </span>
      </button>
      <span className="sr-only" aria-live="polite" data-ui={`${ui}-said`}>{copied ? LIVE.copied : ""}</span>
    </>
  );
}
