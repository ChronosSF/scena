"use client";
// The two dialogs of a publish (the upper row of sheet I of the approved design,
// docs/adr/0014-publish-pipeline.md), in the studio's dialog style: its Dialog and Button, as
// PublishingDialog.tsx and AddressDialog.tsx are; the words are publishing/messages.ts's.
//
// - "Your page is live", after a publish and from the Publish button's "Published" face: the
//   page's public address, Copy (which says "Copied" in its place for a moment), the two steps
//   for a bio, Done, and View page, which opens the address in a new tab.
// - "This page cannot be published yet", for everything that stops a publish: each cause a row
//   that names the link, which closes the dialog and brings that link up in the studio
//   (StudioControl.select); or, for what is not about a link (too many publishes, no connection),
//   a sentence and no rows.
//
// The heading takes the focus as it opens, as the scene picker's does. What a person typed (a
// link's title, its address) is written in as text, which React escapes; the public address is
// made from the account's checked handle (publicUrl), never from anything sent. While the page's own
// domain is live, as the server last heard from Cloudflare (Published's `domain`; sheet AF), the
// address handed over is the domain's: the field holds it, Copy copies it and View page opens it.
import { useEffect, useId, useRef, type RefObject } from "react";
import { ChevronRight, CircleAlert, ExternalLink } from "lucide-react";
import { ADDRESS_PREFIX } from "@scena/scene";
import { Button, Dialog } from "@scena/studio";
import { publicUrl } from "../../address/messages.ts";
import type { PublishingAnswer } from "../../publishing/answer.ts";
import { LIVE, STOPPED, said } from "../../publishing/messages.ts";
import { CopyButton } from "../_ui/CopyButton.tsx";
import controls from "../_ui/controls.module.css";
import styles from "./publish.module.css";

/** What the dialog shows: the page live at its address, and its domain while that is live too; or what stopped a publish. */
export type PublishShown =
  | { kind: "live"; address: string; domain: string | null }
  | { kind: "stopped"; answer: Extract<PublishingAnswer, { ok: false }>; address: string | null };

/**
 * Open while there is something to show. `onRow` is told the slot of a row that was pressed (the
 * dialog closes first, and the caller brings the link up once it has); `onClose` is told it closed.
 */
export function PublishDialog({ shown, onRow, onClose }: { shown: PublishShown | null; onRow: (slot: string) => void; onClose: () => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const open = !!shown;
  // after the Dialog's own effect, which shows it
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  return (
    <Dialog open={open} onClose={onClose} labelledBy={`${id}-h`}>
      {shown?.kind === "live" ? <Live address={shown.address} domain={shown.domain} id={id} heading={heading} onClose={onClose} /> : null}
      {shown?.kind === "stopped" ? <Stopped answer={shown.answer} address={shown.address} id={id} heading={heading} onRow={onRow} onClose={onClose} /> : null}
    </Dialog>
  );
}

type Part = { id: string; heading: RefObject<HTMLHeadingElement | null>; onClose: () => void };

function Live({ address, domain, id, heading, onClose }: Part & { address: string; domain: string | null }) {
  const field = useRef<HTMLInputElement>(null);
  // the domain's own address, made from what the server said of the account's page, never from anything typed here
  const url = domain ? `https://${domain}` : publicUrl(address);
  return (
    <div data-ui="live-dialog" className={styles.live}>
      <div className="dlg-body">
        <h2 className="dlg-title" id={`${id}-h`} tabIndex={-1} ref={heading}>{LIVE.title}</h2>
        <p className="dlg-text">{LIVE.text}</p>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-a`}>{LIVE.label}</label>
          <div className={controls.beside}>
            <div className="input">
              {domain ? null : <span aria-hidden="true">{ADDRESS_PREFIX}</span>}
              <input ref={field} id={`${id}-a`} readOnly value={domain ?? address} data-ui="live-address" onFocus={(e) => e.currentTarget.select()} />
            </div>
            {/* a browser that keeps the clipboard to itself: the address is selected, for the person to copy */}
            <CopyButton text={url} select={() => field.current?.select()} ui="live-copy" />
          </div>
        </div>
        <div className={styles.steps}>
          <h3>{LIVE.bio}</h3>
          {LIVE.steps.map((s) => <p key={s.where}><b>{s.where}</b> {s.how}</p>)}
        </div>
      </div>
      <div className="dlg-foot">
        <Button onClick={onClose} data-ui="live-done">{LIVE.done}</Button>
        <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer" data-ui="live-view">
          <ExternalLink aria-hidden="true" strokeWidth={1.75} />{LIVE.view}
        </a>
      </div>
    </div>
  );
}

function Stopped({ answer, address, id, heading, onRow, onClose }: Part & { answer: Extract<PublishingAnswer, { ok: false }>; address: string | null; onRow: (slot: string) => void }) {
  const stops = answer.reason === "stopped" ? answer.stops : [];
  return (
    <div data-ui="stopped-dialog" data-reason={answer.reason}>
      <div className="dlg-body">
        <h2 className="dlg-title" id={`${id}-h`} tabIndex={-1} ref={heading}>{STOPPED.title}</h2>
        <p className="dlg-text">{said("publish", answer, address ?? "", Date.now())}</p>
        {stops.length ? (
          <ul className={styles.stops}>
            {stops.map((stop, i) => {
              const { name, text } = STOPPED.row(stop);
              const what = <span className={styles.what}>{name ? <b>{name}</b> : null}{text}</span>;
              return (
                <li key={`${stop.kind}-${stop.slot}-${i}`}>
                  {stop.slot ? (
                    <button type="button" className={styles.stop} data-ui="stop" data-kind={stop.kind} data-slot={stop.slot} onClick={() => onRow(stop.slot!)}>
                      <CircleAlert aria-hidden="true" strokeWidth={1.75} />{what}<ChevronRight aria-hidden="true" strokeWidth={1.75} />
                    </button>
                  ) : (
                    <div className={styles.stop} data-ui="stop" data-kind={stop.kind}><CircleAlert aria-hidden="true" strokeWidth={1.75} />{what}<span /></div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        {/* Google's advisory, once, under the rows, when one of them is a link on its list: text of the dialog's own, read with the rest of it */}
        {STOPPED.advised(stops) ? <p className={styles.advisory} data-ui="advisory">{STOPPED.advisory}</p> : null}
      </div>
      <div className="dlg-foot">
        <Button onClick={onClose} data-ui="stopped-close">{STOPPED.close}</Button>
      </div>
    </div>
  );
}
