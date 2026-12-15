// /pro (sheet AD, approved by the founder on 12 December 2026; issue 36): one of the app's own pages in
// the shell's wide card, for whoever is signed in and on Free; anyone else is sent to sign in and back
// here (auth/return-to.ts), and an account on Pro to its account page. What Pro adds (the table of
// the two plans, a row only once what it names is built), what is free for everyone, and "Get Pro". An
// account whose subscription is alive at Stripe and not paid for is sent to its account page too,
// where it pays what is open: never a second subscription beside it (docs/adr/0022-webhooks.md):
// the choice of Yearly (first) or Monthly, links that work without JavaScript as the stats page's
// ranges do (/pro and /pro?monthly), the price with its line, and "Continue to payment", a form that
// posts (billing/actions.ts, startPro) with this page's press id, so that pressing it again asks
// Stripe for the same payment page. ?failed: Stripe could not be reached. docs/adr/0021-pro.md
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { ACCOUNT_PATH } from "../../account/answer.ts";
import { offersPro } from "../../account/plan.ts";
import { currentAccount } from "../../auth/server.ts";
import { startPro } from "../../billing/actions.ts";
import { PRO, PRO_SIGN_IN, proPath, type Every } from "../../billing/messages.ts";
import { billingQueries } from "../../billing/queries.ts";
import { Message, NumbersTable, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";

export const metadata: Metadata = { title: PRO.tab, robots: { index: false } };

type Search = Promise<Record<string, string | string[] | undefined>>;
const CHOICES: readonly Every[] = ["year", "month"];

export default async function ProPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect(PRO_SIGN_IN);
  if (!offersPro(await billingQueries().plan(account.id), Date.now())) redirect(ACCOUNT_PATH);
  const search = await searchParams;
  const every: Every = search.monthly !== undefined ? "month" : "year";
  return (
    <Shell wide back={{ href: ACCOUNT_PATH, words: PRO.back }}>
      <h1 className={styles.title} data-ui="pro-title">{PRO.title}</h1>
      <p className={styles.lead}>{PRO.lead}</p>
      {/* where the account page says its news and problems: under the page's first line */}
      <Message text={search.failed !== undefined ? PRO.unreached : null} />
      <NumbersTable head={PRO.head} rows={PRO.rows} words ui="pro-plans" />
      <p className={styles.about} data-ui="pro-free">{PRO.free}</p>
      <section className={styles.section} aria-labelledby="get-h" data-ui="pro-get">
        <div className={styles.head}>
          <h2 className={styles.heading} id="get-h">{PRO.get}</h2>
          <nav className="seg" aria-label={PRO.everyLabel} data-ui="pro-every">
            {CHOICES.map((e) => <Link key={e} href={proPath(e)} prefetch={false} scroll={false} aria-current={e === every ? "true" : undefined} data-ui={`every-${e}`}>{PRO.every[e]}</Link>)}
          </nav>
        </div>
        <div className={styles.price}>
          <p className={styles.value} data-ui="pro-price">{PRO.price[every]}</p>
          <p className={styles.about} data-ui="pro-price-line">{PRO.priceLine[every]}</p>
        </div>
        <form action={startPro} className={styles.acts}>
          <input type="hidden" name="every" value={every} />
          <input type="hidden" name="press" value={randomUUID()} />
          <button type="submit" className="btn btn-primary" data-ui="pro-go">{PRO.go}</button>
        </form>
        <p className={styles.note}>{PRO.note}</p>
      </section>
    </Shell>
  );
}
