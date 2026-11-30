"use client";
// The three confirmations of the ways back from a published page (docs/adr/0011-page-revisions.md):
// "Revert to last published" from the strip, "Publish the version before…" and "Unpublish…" from
// the More menu. A dialog over the studio in its own style: the studio's Dialog and Button, as
// KeepDialog.tsx and AddressDialog.tsx are. What each names (the revision live, the one before,
// the address) is what the person was shown as they asked, kept as it was while the dialog is
// open; the words are publishing/messages.ts's.
//
// The heading takes the focus as it opens, as the scene picker's does, so that a key held on the
// way in cannot confirm.
import { useEffect, useId, useRef } from "react";
import { Button, Dialog } from "@scena/studio";
import type { RevisionSeen } from "../../publishing/answer.ts";
import { CONFIRM } from "../../publishing/messages.ts";

/** What is to be confirmed, with what the person was shown. */
export type Confirming =
  | { kind: "revert"; live: RevisionSeen }
  | { kind: "before"; live: RevisionSeen; before: RevisionSeen; address: string }
  | { kind: "unpublish"; address: string };

function words(c: Confirming, now: number): { title: string; text: string; go: string } {
  switch (c.kind) {
    case "revert": return { ...CONFIRM.revert, text: CONFIRM.revert.text(c.live.at, now) };
    case "before": return { ...CONFIRM.before, text: CONFIRM.before.text(c.address, c.before.at, c.live.at, now) };
    case "unpublish": return { ...CONFIRM.unpublish, text: CONFIRM.unpublish.text(c.address) };
  }
}

/**
 * Open while there is something to confirm. `busy` while the answer is awaited: the button that
 * confirms does nothing then, so that a second press sends nothing more.
 */
export function PublishingDialog({ asking, busy, onGo, onClose }: { asking: Confirming | null; busy: boolean; onGo: () => void; onClose: () => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const open = !!asking;
  // after the Dialog's own effect, which shows it
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  const w = asking ? words(asking, Date.now()) : null;
  return (
    <Dialog open={open} onClose={onClose} labelledBy={`${id}-h`}>
      {asking && w ? (
        <div data-ui="publishing-dialog" data-kind={asking.kind}>
          <div className="dlg-body">
            <h2 className="dlg-title" id={`${id}-h`} tabIndex={-1} ref={heading}>{w.title}</h2>
            <p className="dlg-text">{w.text}</p>
          </div>
          <div className="dlg-foot">
            <Button onClick={onClose} data-ui="confirm-cancel">{CONFIRM.cancel}</Button>
            {/* the danger colour on the word only, as on "Start over" */}
            <Button variant={asking.kind === "unpublish" ? "danger" : "primary"} onClick={onGo} disabled={busy} data-ui="confirm-go">{w.go}</Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
