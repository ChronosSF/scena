"use client";
// "Copy", one control wherever the app hands over something to paste elsewhere (sheet I's, in the
// dialog after Publish, PublishDialog.tsx; sheet AF's record of a domain, the account page; and
// sheet AH's, beside the account page's addresses, CopyBeside): it copies `text`, says "Copied" in
// its place for a moment, with the check in the theme's ok colour, and says so to a screen reader in
// a live region of its own (a dialog is modal, out of any page region's reach); the two words are
// laid over each other, so that the button keeps its width. The write is asked in the press's own
// turn, before anything is awaited, as WebKit's page on the clipboard asks of a write (only in a
// user gesture's handler). Where the browser keeps the clipboard to itself (it refuses, or has none,
// as on an address that is not https), `select` selects what it shows, for the person to copy.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, Copy } from "lucide-react";
import { LIVE } from "../../publishing/messages.ts";
import styles from "./controls.module.css";

/** How long "Copied" stays in Copy's place. */
const COPIED_MS = 2000;

/**
 * `describedBy`: what it copies, by its name, where more than one Copy is together (the record's Name
 * and Target). `small`: at the size of the text it stands beside (sheet AH, the account page).
 */
export function CopyButton({ text, select, ui, describedBy, small = false }: { text: string; select: () => void; ui: string; describedBy?: string; small?: boolean }) {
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
      <button type="button" className={small ? `btn ${styles.small}` : "btn"} onClick={() => void copy()} data-ui={ui} data-copied={copied || undefined} aria-describedby={describedBy}>
        <span className={styles.faces}>
          <span className={copied ? `${styles.face} ${styles.room}` : styles.face}><Copy aria-hidden="true" strokeWidth={1.75} />{LIVE.copy}</span>
          <span className={copied ? styles.face : `${styles.face} ${styles.room}`}><Check className={styles.ok} aria-hidden="true" strokeWidth={1.75} />{LIVE.copied}</span>
        </span>
      </button>
      <span className="sr-only" aria-live="polite" data-ui={`${ui}-said`}>{copied ? LIVE.copied : ""}</span>
    </>
  );
}

/** What an element shows, selected, for the person to copy where the browser keeps the clipboard to itself: where there is no field to select (the domain's record, the account page's addresses). */
export const selectIn = (el: RefObject<HTMLElement | null>) => () => { const s = getSelection(); if (el.current && s) s.selectAllChildren(el.current); };

/**
 * An address with the small Copy beside it (sheet AH: the account page's "Your page", and its live
 * domain), on one line where they fit and Copy under the address where they do not (a phone): Copy
 * copies `text`, the address as a browser opens it, and
 * where the browser refuses, the address as `children` shows it is selected. Copy is described by
 * the address it copies, so that two of them on a page are told apart ("Copy", then the address).
 */
export function CopyBeside({ text, ui, children }: { text: string; ui: string; children: ReactNode }) {
  const shown = useRef<HTMLSpanElement>(null), id = useId();
  return (
    <span className={styles.with}>
      <span ref={shown} id={id}>{children}</span>
      <CopyButton text={text} select={selectIn(shown)} ui={ui} describedBy={id} small />
    </span>
  );
}
