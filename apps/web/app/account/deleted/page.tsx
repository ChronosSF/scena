// The page after a deletion (sheet U, "After deleting"): the account is gone, its page offline and
// its work removed, and the person signed out. The deletion sends the browser here with the id of
// the page it deleted (?page); for a page that is gone indeed, the work the studio kept in this
// browser for it is removed, with JavaScript, and the page loaded afresh, saying so (?here)
// (ForgetHere.tsx). An id of a page that is still there removes nothing. Without JavaScript nothing
// in the browser's storage can be removed, and the page says the first sentence alone. The way back
// is to the home page; someone signed in has an account, whose page is the account page.
// docs/adr/0017-legal-and-privacy.md
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPageById } from "@scena/db";
import { ACCOUNT_PATH } from "../../../account/answer.ts";
import { DELETED } from "../../../account/messages.ts";
import { database } from "../../../auth/db.ts";
import { recordsSteps } from "../../../auth/env.ts";
import { firstOf } from "../../../auth/return-to.ts";
import { currentAccount } from "../../../auth/server.ts";
import { Shell } from "../../_ui/Shell.tsx";
import styles from "../../_ui/shell.module.css";
import { ForgetHere } from "./ForgetHere.tsx";

export const metadata: Metadata = { title: `${DELETED.title} · Scena`, robots: { index: false } };

export default async function DeletedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await currentAccount()) redirect(ACCOUNT_PATH);
  const search = await searchParams;
  const asked = firstOf(search.page);
  // only for a page that is gone: getPageById answers nothing for an id that is not one
  const forget = asked && recordsSteps() && !(await getPageById(database(), asked)) ? asked : null;
  return (
    <Shell back={{ href: "/", words: DELETED.back }}>
      <h1 className={styles.title} data-ui="deleted-title">{DELETED.title}</h1>
      <p className={styles.lead} data-ui="deleted-text">{search.here !== undefined ? `${DELETED.text} ${DELETED.here}` : DELETED.text}</p>
      {forget ? <ForgetHere pageId={forget} /> : null}
    </Shell>
  );
}
