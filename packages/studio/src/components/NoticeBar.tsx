// The host's strip under the top bar (StudioProps.notice, host.ts): its icon, its words, its
// control and an X where the host gives one, in the bar's own panel colour and hairline. It takes
// a row of the layout, so what is under it moves down as it comes and back up as it goes: it comes
// and goes at a moment the person is not in the middle of something, never under a pointer that
// is down or while they type, and it takes no focus. docs/adr/0010-try-before-sign-up.md
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { safeHref } from "@scena/scene";
import type { StudioNotice } from "../host.ts";
import { announce } from "../ui.ts";
import { IconButton, focusMoreButton } from "./ui.tsx";

/** The inputs that take text: a phone raises its keyboard for these, and the person is typing in them. */
const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);
const takesText = (el: Element | null): boolean =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TEXT.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/**
 * The host's notice as it is shown: at once when it is there as the studio opens, and otherwise
 * from the first moment no pointer is down and the focus is not in a field that takes text; and
 * taken away at such a moment too, as the host takes it away, since its going moves the page as
 * much as its coming. Until then the host's last notice stays. The pointers are followed from the
 * start, since one may be down (a drag on the canvas) when the change that brings the notice, or
 * takes it away, is made.
 */
export function useShownQuietly(notice: StudioNotice | undefined): StudioNotice | undefined {
  const wanted = !!notice;
  const [shown, setShown] = useState(wanted);
  const want = useRef(wanted);
  // the host's latest notice, for the moments it is still shown after the host took it away
  const last = useRef(notice);
  if (notice) last.current = notice;
  const settle = useRef(() => {});
  useEffect(() => {
    const down = new Set<number>();
    settle.current = () => { if (down.size === 0 && !takesText(document.activeElement)) setShown(want.current); };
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
    settle.current();
  }, [wanted]);
  return shown ? notice ?? last.current : undefined;
}

/** `text`, with the part of it that is `link`'s words drawn as a link that opens a new tab; `text` alone without one. */
function Linked({ text, link }: Pick<StudioNotice, "text" | "link">) {
  const href = safeHref(link?.href), at = link && href ? text.indexOf(link.words) : -1;
  if (!link || at < 0 || !link.words) return <>{text}</>;
  return <>{text.slice(0, at)}<a href={href} target="_blank" rel="noopener noreferrer" data-ui="notice-link">{link.words}</a>{text.slice(at + link.words.length)}</>;
}

/**
 * The strip, while it is shown. Said once, politely, in the studio's live region, as it appears;
 * App.tsx draws a strip of other news (another first sentence) as a new one, which is said too. A
 * region of its own, named by its first sentence, as everything else in the studio is in a landmark
 * (item 23b: axe found it outside one, with the list's strip, and the others' with it).
 */
export function NoticeBar({ notice }: { notice: StudioNotice }) {
  const { icon: Icon, tone, lead, text, link, short, action, onHide } = notice;
  const leadId = useId();
  useEffect(() => { announce(`${lead} ${text}`); }, []);
  // The focus may be in the strip as it goes (its X, pressed by the keyboard): before the strip
  // leaves the page, it goes to the More button, not to the top of the page.
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => () => { if (bar.current?.contains(document.activeElement)) focusMoreButton(); }, []);
  // A strip whose words wrap is as tall as they are: what is placed under the bar and the strip
  // (the Preview's frame, the toast) is told its height (--ui-h-strip, studio.css).
  const wraps = short === undefined;
  useLayoutEffect(() => {
    const el = bar.current, root = document.documentElement.style;
    if (!wraps || !el) return;
    const fit = () => root.setProperty("--ui-h-strip", `${el.offsetHeight}px`);
    const resized = new ResizeObserver(fit);
    resized.observe(el);
    fit();
    return () => { resized.disconnect(); root.removeProperty("--ui-h-strip"); };
  }, [wraps]);
  return (
    <section className="notice-bar" data-ui="notice" data-tone={tone} data-wrap={wraps || undefined} ref={bar} aria-labelledby={leadId}>
      <Icon aria-hidden="true" strokeWidth={1.75} />
      {/* both sentences on one line from 900 px, where the layout is a desktop's; a phone has the few words; news with no few words wraps */}
      {wraps ? (
        <span className="notice-words"><b id={leadId}>{lead}</b> <Linked text={text} link={link} /></span>
      ) : (
        <span className="notice-words">
          <b className="hide-narrow" id={leadId}>{lead}</b><span className="hide-narrow"> <Linked text={text} link={link} /></span>
          <b className="show-narrow">{short}</b>
        </span>
      )}
      {action}
      {onHide ? <IconButton icon={X} label="Hide" onClick={onHide} data-ui="notice-hide" /> : null}
    </section>
  );
}
