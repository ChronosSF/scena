"use client";
// The readout of the stats page's chart (sheet AA): under the pointer, or with the arrow keys once the
// chart has the focus, a hairline finds the day, its two points grow, and one readout says the day,
// its views and its clicks, each number with a short stroke of its line. Everything it says is in the
// table too ("Show the days as a table"). The chart is the server's (Chart.tsx), drawn without
// JavaScript; this is the one piece that needs it, so the chart takes the focus only once it has run.
// Given each day's place and words by the server: it computes nothing of the counts.
import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import styles from "./stats.module.css";

/** A day the readout can show: where it is across the chart and its two points (null where it is not known), and its words. */
export interface ReadoutDay { x: number; views: number | null; clicks: number | null; day: string; viewsCount: string; viewsWord: string; clicksCount: string; clicksWord: string; said: string }

export function Readout({ w, h, top, base, days, name, className, children }: { w: number; h: number; top: number; base: number; days: readonly ReadoutDay[]; name: string; className: string; children: ReactNode }) {
  const known = days.flatMap((d, i) => (d.views !== null ? [i] : []));
  const [ready, setReady] = useState(false);
  const [kept, setAt] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => setReady(known.length > 0), [known.length]);
  const show = (i: number | null, keys = false) => { setAt(i); if (keys) setSaid(i === null ? "" : days[i]!.said); };
  // The router keeps this state when only the address's query changes (another range, Back): the day
  // kept is shown only while the days given now hold it as a known day, and is none otherwise.
  const at = kept !== null && known.includes(kept) ? kept : null;

  const nearest = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * w;
    return known.reduce((best, i) => (Math.abs(days[i]!.x - x) < Math.abs(days[best]!.x - x) ? i : best), known[0]!);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = known.indexOf(at ?? known.at(-1)!);
    const to = e.key === "ArrowLeft" ? known[Math.max(0, k - 1)] : e.key === "ArrowRight" ? known[Math.min(known.length - 1, k + 1)]
      : e.key === "Home" ? known[0] : e.key === "End" ? known.at(-1) : e.key === "Escape" ? null : undefined;
    if (to === undefined) return;
    e.preventDefault();
    show(to, true);
  };

  const d = at === null ? null : days[at]!;
  // the readout beside the hairline, on the side with room for it
  const right = d !== null && d.x > w / 2;
  return (
    <>
      <div className={`${styles.chart} ${className}`} role="img" aria-label={name} tabIndex={ready ? 0 : undefined} data-ui="stats-chart"
        onPointerMove={ready ? (e) => show(nearest(e)) : undefined} onPointerLeave={() => show(null)}
        onFocus={() => show(known.at(-1)!, true)} onBlur={() => show(null, true)} onKeyDown={ready ? onKey : undefined}>
        {children}
        {d ? (
          <>
            <svg className={styles.over} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
              <line className={styles.cross} x1={d.x} x2={d.x} y1={top} y2={base} />
              <circle className={`${styles.dot} ${styles.views}`} cx={d.x} cy={d.views!} r={6} />
              <circle className={`${styles.dot} ${styles.clicks}`} cx={d.x} cy={d.clicks!} r={6} />
            </svg>
            <div className={styles.tip} data-ui="stats-readout" aria-hidden="true"
              style={right ? { right: `calc(${((w - d.x) / w) * 100}% + 12px)`, top: `${((top + 4) / h) * 100}%` } : { left: `calc(${(d.x / w) * 100}% + 12px)`, top: `${((top + 4) / h) * 100}%` }}>
              <span className={styles.tipDay}>{d.day}</span>
              {(["views", "clicks"] as const).map((s) => (
                <span key={s} className={styles.tipLine}>
                  <svg className={styles.key} viewBox="0 0 12 2" aria-hidden="true" focusable="false"><line className={`${styles.line} ${styles[s]}`} x1={1} x2={11} y1={1} y2={1} /></svg>
                  <span><b>{s === "views" ? d.viewsCount : d.clicksCount}</b> {s === "views" ? d.viewsWord : d.clicksWord}</span>
                </span>
              ))}
            </div>
          </>
        ) : null}
      </div>
      {/* what the arrow keys reach, said: the readout is drawn for the eye alone */}
      <p className="sr-only" aria-live="polite" data-ui="stats-said">{said}</p>
    </>
  );
}
