// The stats page's chart (sheets Y, Z and AA): views and clicks by day, an SVG the server draws from
// stats/chart.ts, in the theme's two inks and never the accent (clicks in the text's colour, views in
// the quiet grey with a faint wash under them), each line named at its end, today's point hollow and
// its stretch dotted. Drawn at the wide card's width and at a phone's, the one that fits shown
// (stats.module.css), each in the readout's frame (Readout.tsx), which the pointer and the arrow keys
// use once JavaScript has run. Nothing here is a stranger's: the words are the app's and the numbers
// the counts.
import { plot, WIDTHS, type Series } from "../../stats/chart.ts";
import { STATS, n, readoutDay, readoutSaid, tickLabel, word } from "../../stats/messages.ts";
import type { Counts } from "../../stats/read.ts";
import type { Range } from "../../activation/funnel.ts";
import { Readout } from "./Readout.tsx";
import styles from "./stats.module.css";

const NAME: Record<Series, string> = { views: STATS.views, clicks: STATS.clicks };

export function Chart({ counts, range }: { counts: Counts; range: Range }) {
  const { days, today } = counts;
  return (
    <>
      {(Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((width) => {
        const p = plot(days, width, (i) => tickLabel(days[i]!.day, today, range), n);
        return (
          <Readout key={width} className={styles[width]!} w={p.w} h={p.h} top={p.top} base={p.base} name={STATS.chart}
            days={days.map((d, i) => ({ x: p.at[i]!.x, views: p.at[i]!.views, clicks: p.at[i]!.clicks, day: readoutDay(d.day, today, range),
              viewsCount: n(d.views), viewsWord: word(d.views, "view"), clicksCount: n(d.clicks), clicksWord: word(d.clicks, "click"), said: readoutSaid(d.day, today, d.views, d.clicks) }))}>
            <svg className={styles.plot} viewBox={`0 0 ${p.w} ${p.h}`} width={p.w} height={p.h} aria-hidden="true" focusable="false">
              {p.grid.map((g) => (
                <g key={g.y}>
                  <line className={styles.grid} x1={p.left} x2={p.right} y1={g.y} y2={g.y} />
                  <text className={styles.tick} x={p.left - 8} y={g.y + 4} textAnchor="end">{g.label}</text>
                </g>
              ))}
              {p.ticks.map((t) => <text key={t.x} className={styles.tick} x={t.x} y={p.h - 8} textAnchor="middle">{t.label}</text>)}
              {p.wash ? <polygon className={styles.wash} points={p.wash} /> : null}
              {p.lines.map((l) => (
                <g key={l.series}>
                  {l.solid ? <polyline className={`${styles.line} ${styles[l.series]}`} points={l.solid} /> : null}
                  {l.open ? <polyline className={`${styles.line} ${styles[l.series]} ${styles.open}`} points={l.open} /> : null}
                  {l.dots.map((d) => <circle key={d.x} className={`${styles.dot} ${styles[l.series]}${d.today ? ` ${styles.today}` : ""}`} cx={d.x} cy={d.y} r={d.today ? 4.5 : 5} />)}
                  {l.name ? <text className={styles.name} x={l.name.x} y={l.name.y}>{NAME[l.series]}</text> : null}
                </g>
              ))}
            </svg>
          </Readout>
        );
      })}
    </>
  );
}
