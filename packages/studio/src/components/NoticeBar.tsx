// The host's strip under the top bar (StudioProps.notice, host.ts): its icon, its words, its
// control and an X, in the bar's own panel colour and hairline. It takes a row of the layout, so
// what is under it moves down as it comes and back up as it goes: it comes at a moment the person
// is not in the middle of something, never under a pointer that is down or while they type, and
// it takes no focus. docs/adr/0010-try-before-sign-up.md
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { StudioNotice } from "../host.ts";
import { announce } from "../ui.ts";
import { IconButton } from "./ui.tsx";

/** The inputs that take text: a phone raises its keyboard for these, and the person is typing in them. */
const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);
const takesText = (el: Element | null): boolean =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TEXT.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/**
 * Whether a notice the host gives may be shown: at once when it is there as the studio opens, and
 * otherwise from the first moment no pointer is down and the focus is not in a field that takes
 * text. The pointers are followed from the start, since one may be down (a drag on the canvas)
 * when the change that brings the notice is made.
 */
export function useShownQuietly(wanted: boolean): boolean {
  const [shown, setShown] = useState(wanted);
  const want = useRef(wanted);
  const settle = useRef(() => {});
  useEffect(() => {
    const down = new Set<number>();
    settle.current = () => { if (want.current && down.size === 0 && !takesText(document.activeElement)) setShown(true); };
    const press = (e: PointerEvent) => { down.add(e.pointerId); };
    const release = (e: PointerEvent) => { down.delete(e.pointerId); settle.current(); };
    // a press held as the window loses the focus ends without a release this window hears
    const away = () => { down.clear(); };
    // the focus lands somewhere after it leaves a field, or nowhere
    const left = () => { setTimeout(() => settle.current(), 0); };
    addEventListener("pointerdown", press, true);
    addEventListener("pointerup", release, true);
    addEventListener("pointercancel", release, true);
    addEventListener("blur", away);
    document.addEventListener("focusout", left);
    return () => {
      removeEventListener("pointerdown", press, true);
      removeEventListener("pointerup", release, true);
      removeEventListener("pointercancel", release, true);
      removeEventListener("blur", away);
      document.removeEventListener("focusout", left);
    };
  }, []);
  useEffect(() => {
    want.current = wanted;
    if (wanted) settle.current(); else setShown(false);
  }, [wanted]);
  return wanted && shown;
}

/** The strip, while it is shown. Said once, politely, in the studio's live region, as it appears. */
export function NoticeBar({ notice }: { notice: StudioNotice }) {
  const { icon: Icon, lead, text, short, action, onHide } = notice;
  useEffect(() => { announce(`${lead} ${text}`); }, []);
  return (
    <div className="notice-bar" data-ui="notice">
      <Icon aria-hidden="true" strokeWidth={1.75} />
      {/* both sentences on one line from 900 px, where the layout is a desktop's; a phone has the few words */}
      <span className="notice-words">
        <b className="hide-narrow">{lead}</b><span className="hide-narrow"> {text}</span>
        <b className="show-narrow">{short}</b>
      </span>
      {action}
      <IconButton icon={X} label="Hide" onClick={onHide} data-ui="notice-hide" />
    </div>
  );
}
