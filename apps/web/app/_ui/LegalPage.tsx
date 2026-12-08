// The one piece that draws a legal page, the Privacy page or the Terms (sheet V, approved by the
// founder on 8 December 2026): in the shell's wide card, the title, when the text was last updated,
// "In short" in its box, then the sections under headings at the weight of /admin's, their text at
// the page's 15 / 22 in the second text colour. The words are legal/texts.ts's; the operator's
// details are said as texts.ts says them, the address to write to as a link once it is given.
// Rendered on the server, open to anyone: no sign-in, no cookie, nothing asked of the database.
// docs/adr/0017-legal-and-privacy.md
import { Fragment, type ReactNode } from "react";
import { OPERATOR } from "../../legal/operator.ts";
import { detailWords, type Block, type LegalText, type Words } from "../../legal/texts.ts";
import { Shell } from "./Shell.tsx";
import styles from "./shell.module.css";

/** A paragraph's or an item's words, the operator's details in their places. */
function words(w: Words): ReactNode {
  if (typeof w === "string") return w;
  return w.map((part, i) => {
    if (typeof part === "string") return part;
    const said = detailWords(part.detail), email = OPERATOR.privacyEmail.trim();
    return part.detail === "writeTo" && email ? <a key={i} href={`mailto:${email}`}>{said}</a> : said;
  });
}

const block = (b: Block, i: number) => (typeof b === "object" && "list" in b
  ? <ul key={i}>{b.list.map((item, j) => <li key={j}>{words(item)}</li>)}</ul>
  : <p key={i}>{words(b)}</p>);

export function LegalPage({ text }: { text: LegalText }) {
  return (
    <Shell wide>
      <h1 className={styles.title}>{text.title}</h1>
      <p className={styles.note}>Last updated on {text.updated}.</p>
      <div className={styles.summary}>
        <h2>In short</h2>
        <ul>{text.short.map((s, i) => <li key={i}>{s}</li>)}</ul>
      </div>
      <div className={styles.prose}>
        {text.sections.map((s) => (
          <Fragment key={s.heading}>
            <h2 className={styles.heading}>{s.heading}</h2>
            {s.body.map(block)}
          </Fragment>
        ))}
      </div>
    </Shell>
  );
}
