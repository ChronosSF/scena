// A list of the stats page (page.tsx; sheets Y and Z): its heading and tally, and its rows as /admin
// draws them (the shell's CountRows), each count with its thousands; with no row, the one line it
// says in the tally's style when it has one to say, and nothing in the rows' place otherwise, never
// an empty element. docs/adr/0019-stats-page.md
import { n } from "../../stats/messages.ts";
import type { Row } from "../../stats/view.ts";
import { CountRows } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";

export function List({ id, title, tally, rows, none }: { id: string; title: string; tally?: string; rows: Row[] | null; none?: string }) {
  return (
    <section className={styles.section} aria-labelledby={`${id}-h`} data-ui={`stats-${id}`}>
      <div className={styles.head}><h2 className={styles.heading} id={`${id}-h`}>{title}</h2>{tally ? <span className={styles.tally}>{tally}</span> : null}</div>
      {rows?.length ? <CountRows rows={rows.map((r) => ({ ...r, count: n(r.count) }))} ui={`stats-${id}-row`} />
        : none ? <p className={styles.tally} data-ui="stats-none">{none}</p> : null}
    </section>
  );
}
