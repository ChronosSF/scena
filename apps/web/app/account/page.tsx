// The account page (sheet U, approved by the founder on 8 December 2026): /account, one of the app's
// own pages in the shell's wide card, for whoever is signed in; anyone else is sent to sign in and
// back here (auth/return-to.ts). Who is signed in, with Sign out; their page's address, a link to it
// while it is published and since when, and the way to the studio; "Download my data", a form that
// posts to the export's route; and "Delete your account", whose "Delete my account…" opens, in the
// section's place, the form that asks once more (DeleteForm.tsx; ?delete in the address, so that it
// opens without JavaScript too). The sections are /admin's own pieces, from the shell. Its moments
// are written on the server, in its time zone, as /admin's are. docs/adr/0017-legal-and-privacy.md
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPageByUser } from "@scena/db";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../../account/answer.ts";
import { ACCOUNT } from "../../account/messages.ts";
import { firstOf } from "../../auth/return-to.ts";
import { database } from "../../auth/db.ts";
import { currentAccount } from "../../auth/server.ts";
import { publishedPage } from "../../publishing/decide.ts";
import { Message, PageAddress, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { SignOutButton } from "../sign-in/SignOutButton.tsx";
import { DeleteForm } from "./DeleteForm.tsx";

export const metadata: Metadata = { title: `${ACCOUNT.title} · Scena`, robots: { index: false } };

/**
 * How long a request to this route may run where it is hosted, in seconds: its server action is the
 * deletion, which asks KV, R2 (a page's files eight at a time), the database and Supabase Auth in
 * turn, each given a few seconds at most (publishing/outside.ts, WAIT_MS; auth/supabase.ts), as the
 * studio's route gives its publish (app/studio/page.tsx). A deletion cut off is one stopped, which is
 * asked for again (account/delete.ts).
 */
export const maxDuration = 60;

/** What the page asks after a press: the deletion's form open (?delete), or the export that could not be made (?notice=export). */
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AccountPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect(ACCOUNT_SIGN_IN);
  const search = await searchParams;
  const asking = search.delete !== undefined;
  const page = await getPageByUser(database(), account.id);
  const published = page ? await publishedPage(database(), page) : null;
  const now = Date.now();
  return (
    <Shell wide back={{ href: "/studio", words: ACCOUNT.back }}>
      <h1 className={styles.title} data-ui="account-title">{ACCOUNT.title}</h1>
      <div className={styles.apart}>
        <p className={styles.lead}>{ACCOUNT.signedIn} <span className={styles.who} data-ui="account-email">{account.email}</span>.</p>
        <div className={styles.tool}><SignOutButton from={ACCOUNT_PATH} className="btn btn-ghost" /></div>
      </div>
      <Message text={firstOf(search.notice) === "export" ? ACCOUNT.exportFailed : null} />
      <section className={styles.section} aria-labelledby="page-h" data-ui="account-page">
        <h2 className={styles.heading} id="page-h">{ACCOUNT.page}</h2>
        {page?.handle ? (
          <div className={styles.apart}>
            <PageAddress handle={page.handle} live={published?.status === "published"} ui="page-address" />
            <span className={styles.note} data-ui="page-state">{published?.status === "published" ? ACCOUNT.published(published.at, now) : ACCOUNT.notPublished}</span>
          </div>
        ) : <p className={styles.lead} data-ui="page-state">{ACCOUNT.noAddress}</p>}
        <div className={styles.acts}><Link className="btn" href="/studio" prefetch={false} data-ui="open-studio">{ACCOUNT.studio}</Link></div>
      </section>
      <section className={styles.section} aria-labelledby="data-h" data-ui="account-data">
        <h2 className={styles.heading} id="data-h">{ACCOUNT.data}</h2>
        <p className={styles.lead}>{ACCOUNT.dataText}</p>
        {/* a form that posts: the file comes back to this page as a download, with JavaScript or without */}
        <form method="post" action="/account/export" className={styles.acts}>
          <button type="submit" className="btn" data-ui="download">{ACCOUNT.download}</button>
        </form>
      </section>
      <section className={styles.section} aria-labelledby="delete-h" data-ui="account-delete">
        <h2 className={styles.heading} id="delete-h">{ACCOUNT.remove}</h2>
        <p className={styles.lead}>{ACCOUNT.removeText(page?.handle ?? null)}</p>
        {asking
          ? <DeleteForm />
          : <div className={styles.acts}><Link className="btn btn-danger" href={`${ACCOUNT_PATH}?delete`} prefetch={false} scroll={false} data-ui="delete-open">{ACCOUNT.removeOpen}</Link></div>}
      </section>
    </Shell>
  );
}
