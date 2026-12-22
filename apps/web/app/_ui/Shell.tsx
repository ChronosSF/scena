// The frame of the app's own pages (sign-in, the confirm page, /admin, the report page, the page
// for an address with nothing at it, the Privacy and Terms pages, the account page and the page
// after a deletion, the stats page and /pro): the
// product mark, one card on the workspace, and under it the way back where a page has one and the
// footer's links to the Terms and Privacy pages, at the theme's page scale
// (docs/design/app-pages.md). Rendered on the server. The landing page, which is no card, takes
// the mark and the footer's links from here (Brand, LegalLinks).
import Link from "next/link";
import { CircleAlert, ExternalLink, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { at, publicUrl } from "../../address/messages.ts";
import { MARK, NAME } from "./mark.ts";
import styles from "./shell.module.css";

/** Where the link under the card leads, and what it says after its arrow. */
interface WayBack {
  href: string;
  words: string;
}

/** `wide`: a card with room for a table of numbers (/admin's) or a page of text (Privacy, Terms), where a form's would be cramped. */
export function Shell({ children, back, wide = false }: { children: ReactNode; back?: WayBack | undefined; wide?: boolean }) {
  return (
    <main className={`${styles.page} page-scale`}>
      <Brand />
      <div className={wide ? `${styles.card} ${styles.wide}` : styles.card}>{children}</div>
      {/* after the card in the tab order too, as they are seen: the way back, then the footer
          (sheet W), the same under every page. The pages are app/terms and app/privacy. */}
      <div className={styles.below}>
        {back ? <Link className={styles.back} href={back.href} prefetch={false}>← {back.words}</Link> : null}
        <LegalLinks />
      </div>
    </main>
  );
}

/** The product mark and its name (mark.ts), as the studio's top bar draws them: above the card, and in the landing page's bar and footer (`className` sets its size there). */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={className ? `${styles.brand} ${className}` : styles.brand}>
      <svg className={styles.mark} viewBox={MARK.viewBox} aria-hidden="true">
        <circle cx={MARK.fill.cx} cy={MARK.fill.cy} r={MARK.fill.r} fill="var(--ui-accent)" />
        <circle cx={MARK.line.cx} cy={MARK.line.cy} r={MARK.line.r} fill="none" stroke="currentColor" strokeWidth={MARK.line.width} />
      </svg>
      {NAME}
    </span>
  );
}

/** The footer's links to the Terms and Privacy pages (sheet W), the same under every page. */
export function LegalLinks() {
  return (
    <p className={styles.legal} data-ui="legal-links">
      <Link href="/terms" prefetch={false}>Terms</Link>
      <Link href="/privacy" prefetch={false}>Privacy</Link>
    </p>
  );
}

/**
 * A page's address (/admin's rows, the account page): a link that opens the page in a new tab while
 * it is live, with the icon that says so, and its words alone otherwise. `ui` names it for the checks.
 */
export function PageAddress({ handle, live, ui }: { handle: string; live: boolean; ui: string }) {
  return live ? <AddressOut href={publicUrl(handle)} words={at(handle)} ui={ui} /> : <span className={styles.addr} data-ui={ui}>{at(handle)}</span>;
}

/** An address that opens in a new tab, with the icon that says so: a page's while it is live (PageAddress), and its own domain's (the account page, sheet AF). */
export function AddressOut({ href, words, ui }: { href: string; words: string; ui: string }) {
  return <a className={styles.addr} href={href} target="_blank" rel="noopener noreferrer" data-ui={ui}>{words}<ExternalLink aria-hidden="true" strokeWidth={1.75} /></a>;
}

/** A row of counts: its name (quieter for a name the app gives a row that is no one thing), its count as written, its share ("" or null for none), and how wide its bar is, in percent of its track. */
interface CountRow { label: string; quiet?: boolean; count: string; share: string | null; width: number }

/**
 * Rows of counts (/admin's Activation, the stats page's lists): each a name, a neutral bar on its
 * track, the count and its share. The bar is drawn alone, for the eye: the count and the share say
 * it in words. `ui` names each row for the checks; `ordered` for steps that follow one another.
 */
export function CountRows({ rows, ui, ordered = false }: { rows: readonly CountRow[]; ui: string; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List className={styles.rows}>
      {rows.map((row, i) => (
        <li key={i} className={styles.countRow} data-ui={ui}>
          <span className={row.quiet ? `${styles.label} ${styles.quiet}` : styles.label}>{row.label}</span>
          {/* neutral, never the accent: blue stays for focus and selection */}
          <span className={styles.track} aria-hidden="true"><span className={styles.bar} style={{ width: `${row.width}%` }} /></span>
          <span className={styles.count}>{row.count}</span>
          <span className={styles.of}>{row.share ?? ""}</span>
        </li>
      ))}
    </List>
  );
}

/**
 * A fact (/admin's Gate 1, the stats page's views and clicks): its name, its value, and the line under
 * it; for a share, what it is a share of (`of`), quietly, between the two (/admin's "Pages and Pro",
 * sheet AG's `.of`: the note's colour and size).
 */
export function Fact({ title, value, of, children, ui }: { title: string; value: string; of?: string | undefined; children: ReactNode; ui: string }) {
  return (
    <div className={styles.fact} data-ui={ui}>
      <p className={styles.factTitle}>{title}</p>
      <p className={styles.value}>{value}</p>
      {of ? <p className={styles.note} data-ui="fact-of">{of}</p> : null}
      {children}
    </div>
  );
}

/**
 * A table of numbers by day or by week (the stats page's days, /admin's weeks of speed): its head's
 * words, each a column's ("" for the corner over the rows' names, which names no column), then a row
 * for each, its first cell the row's name; the shell's `.days`. `words`: words in its cells (/pro's
 * two plans), set left and from the top. `ui` names it for the checks.
 */
export function NumbersTable({ head, rows, ui, words = false }: { head: readonly string[]; rows: readonly (readonly string[])[]; ui: string; words?: boolean }) {
  return (
    <table className={words ? `${styles.days} ${styles.words}` : styles.days} data-ui={ui}>
      <thead><tr>{head.map((h) => (h ? <th key={h} scope="col">{h}</th> : <td key="" />))}</tr></thead>
      <tbody>{rows.map(([name, ...cells]) => <tr key={name}><th scope="row">{name}</th>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

/**
 * Where problems and news are said. The live region is there whether or not it has anything
 * to say, so that a screen reader is listening when something is put into it. A problem with
 * one field is shown under that field (FieldProblem); it is still said here, unseen.
 */
export function Message({ id, text, kind = "problem", atField = false }: { id?: string; text: string | null; kind?: "problem" | "news"; atField?: boolean }) {
  return (
    <div className={styles.live} aria-live="polite" aria-atomic="true" data-ui="message">
      {!text ? null : atField ? <p id={id} className="sr-only">{text}</p> : (
        <p id={id} className="message" data-kind={kind}>
          {kind === "news" ? <Info aria-hidden="true" strokeWidth={1.75} /> : <CircleAlert aria-hidden="true" strokeWidth={1.75} />}{text}
        </p>
      )}
    </div>
  );
}

/**
 * A problem with one field, under it, in the studio's field-message style. Message says it. A
 * warning (`warn`): something left to choose, as the report page and /admin draw it (sheets Q and
 * R), in the warning colour with the studio's warning triangle.
 */
export function FieldProblem({ text, warn = false }: { text: string; warn?: boolean }) {
  const Icon = warn ? TriangleAlert : CircleAlert;
  return <p className={`field-msg ${warn ? "warn" : "error"}`} aria-hidden="true"><Icon aria-hidden="true" strokeWidth={1.75} />{text}</p>;
}
