"use client";
// The Publish button in the studio's top bar (StudioProps.publish; sheet G of the approved design,
// docs/adr/0014-publish-pipeline.md): one button in one slot of one width, with three faces, so
// that nothing in the bar moves as it changes. "Publish", the bar's one primary, while the page
// is not published or the work has changed since; "Publishing…", the same, dimmed, while the
// pipeline runs, and pressing it then does nothing; "Published", an outline button with a check,
// while the work is what is live, which opens "Your page is live". Each face is its icon and its
// words; all three are laid over each other, the two not shown keeping their room, so the button
// is as wide as the widest. On a phone the icons go and the words stay, and the middle face keeps
// the first's word, "Publish", dimmed: the bar there has room for a button as wide as "Published"
// and no wider, beside Undo and Redo.
//
// Dimmed by aria-disabled rather than disabled: a disabled button gives up the keyboard's focus,
// and the person who pressed Publish with a key would find the focus at the top of the page.
//
// `off`: the admin took the page down and holds it (sheet S, docs/adr/0016-abuse-controls.md). The
// first face, dimmed as the middle one is, pressing it does nothing; the strip says why.
import { Check, Globe, type LucideIcon } from "lucide-react";
import { BUTTON, type Face } from "../../publishing/messages.ts";
import faces from "../_ui/controls.module.css";
import styles from "./publish.module.css";

const FACES: { face: Face; Icon: LucideIcon }[] = [{ face: "publish", Icon: Globe }, { face: "publishing", Icon: Globe }, { face: "published", Icon: Check }];

export function PublishButton({ face, off, onPress }: { face: Face; off: boolean; onPress: () => void }) {
  const idle = face === "publishing" || off;
  return (
    <button type="button" className={`btn${face === "published" ? "" : " btn-primary"} ${styles.publish}`} aria-disabled={idle || undefined} aria-busy={face === "publishing" || undefined}
      data-ui="publish" data-face={face} data-off={off || undefined} onClick={() => { if (!idle) onPress(); }}>
      <span className={faces.faces}>
        {FACES.map(({ face: f, Icon }) => (
          <span key={f} className={f === face ? faces.face : `${faces.face} ${faces.room}`}>
            <Icon className={`hide-narrow${f === "published" ? ` ${faces.ok}` : ""}`} aria-hidden="true" strokeWidth={1.75} />
            {/* a phone's bar has room for Publish and Published: there the middle face keeps the first's word, dimmed */}
            {f === "publishing" ? <><span className="hide-narrow">{BUTTON.publishing}</span><span className="show-narrow">{BUTTON.publish}</span></> : BUTTON[f]}
          </span>
        ))}
      </span>
    </button>
  );
}
