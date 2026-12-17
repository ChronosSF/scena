"use client";
// A card's words alone, on the app's own pages (Shell.tsx): its title and its lead, as a page says
// what came of a press or of the link that opened it: the one question's "Thank you." and a link that
// does not work (item 23b), the stop page's "You will get no more of these emails." and its own link
// that does not work (item 25). When it comes in place of what was pressed (`focus`), the title takes
// the focus, the button having gone with the form.
import { useEffect, useRef } from "react";
import styles from "./shell.module.css";

export function Said({ title, lead, ui, leadUi, focus = false }: { title: string; lead: string; ui: string; leadUi?: string; focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus]);
  return (
    <>
      <h1 className={styles.title} ref={heading} tabIndex={-1} data-ui={ui}>{title}</h1>
      <p className={styles.lead} data-ui={leadUi}>{lead}</p>
    </>
  );
}
