// The account page (sheet U, approved by the founder on 8 December 2026; "Your plan", sheet AD, on
// 12 December 2026): /account, one of the app's own pages in the shell's wide card, for whoever is
// signed in; anyone else is sent to sign in and back here (auth/return-to.ts). Who is signed in,
// with Sign out; their page's address, a link to it while it is published, with Copy beside it
// (sheet AH, item 24), and since when, and the
// way to the studio; their own domain, on Pro, as Cloudflare says now (sheet AF, item 22:
// DomainSection.tsx, domains/); their plan (account/plan.ts, planShown): Free with the way to /pro, Pro with its
// price, when it renews and the way to Stripe's billing page, or Pro until the day a cancellation
// takes effect; after a renewal's payment failed, the problem and "Update your card" alone, Pro for
// seven days and Free after them (sheet AE: never a second subscription beside an unpaid one); the
// first payment not yet confirmed, said as on the way back (sheet AD); "Download my
// data", a form that posts to the export's route, and for someone on the list of people waiting to
// publish their own drawings, the way off it (item 23b, not drawn, approved by the founder on 16
// December 2026: docs/adr/0024-gate-numbers.md); and "Delete your account", whose "Delete my
// account…" opens, in the section's place, the form that asks once more (DeleteForm.tsx; ?delete in
// the address, so that it opens without JavaScript too). Back from Stripe's pages it reads Stripe
// first (?checkout, ?billing; billing/pro.ts), each request given a few seconds at most, and is
// drawn as it would be without the answer when Stripe does not give one. The sections are /admin's
// own pieces, from the shell. Its moments are written on the server, in its time zone, as /admin's
// are. docs/adr/0017-legal-and-privacy.md, docs/adr/0021-pro.md
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPageByUser } from "@scena/db";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../../account/answer.ts";
import { ACCOUNT } from "../../account/messages.ts";
import { planOf, planShown, unsettled } from "../../account/plan.ts";
import { day, publicUrl } from "../../address/messages.ts";
import { dayOf } from "../../drafts/messages.ts";
import { firstOf } from "../../auth/return-to.ts";
import { database } from "../../auth/db.ts";
import { currentAccount } from "../../auth/server.ts";
import { openBilling } from "../../billing/actions.ts";
import { PLAN, PRO } from "../../billing/messages.ts";
import { readAgain, returnFrom } from "../../billing/pro.ts";
import { billingQueries } from "../../billing/queries.ts";
import { domainFor } from "../../domains/domains.ts";
import { domainQueries } from "../../domains/queries.ts";
import { leaveTheListHere } from "../../gate/actions.ts";
import { LIST } from "../../gate/messages.ts";
import { publishedPage } from "../../publishing/decide.ts";
import { domainsSetUp } from "../../publishing/env.ts";
import { CopyBeside } from "../_ui/CopyButton.tsx";
import { Message, PageAddress, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { SignOutButton } from "../sign-in/SignOutButton.tsx";
import { DeleteForm } from "./DeleteForm.tsx";
import { DomainSection } from "./DomainSection.tsx";

export const metadata: Metadata = { title: `${ACCOUNT.title} · Scena`, robots: { index: false } };

/**
 * How long a request to this route may run where it is hosted, in seconds: its server action is the
 * deletion, which asks KV, R2 (a page's files eight at a time), Stripe, the database and Supabase
 * Auth in turn, each given a few seconds at most (publishing/outside.ts, WAIT_MS; auth/supabase.ts),
 * as the studio's route gives its publish (app/studio/page.tsx). A deletion cut off is one stopped,
 * which is asked for again (account/delete.ts).
 */
export const maxDuration = 60;

/**
 * What the page asks: the deletion's form open (?delete), the export that could not be made
 * (?notice=export), Stripe's billing page that could not be opened (?notice=billing) or the list
 * that could not be left (?notice=list), and the
 * ways back from Stripe's payment page (?checkout=<its id>) and its billing page (?billing).
 */
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AccountPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect(ACCOUNT_SIGN_IN);
  const search = await searchParams;
  const asking = search.delete !== undefined;
  const billing = billingQueries();
  // back from Stripe: read before the plan is, so that what was done there shows at once
  const returned = search.checkout !== undefined ? await returnFrom(billing, account, firstOf(search.checkout)) : null;
  if (search.billing !== undefined) await readAgain(billing, account);
  const [page, sub] = await Promise.all([getPageByUser(database(), account.id), billing.plan(account.id)]);
  const now = Date.now(), pro = planOf(sub, now) === "pro", shown = planShown(sub, now);
  // the page's own domain, as Cloudflare says now (read here, a few seconds at most, and drawn as it
  // last said where it does not answer), where domains are set up and the page has an address
  const domains = domainsSetUp(), domain = page?.handle && domains ? await domainFor(domainQueries(), page.id, { pro, owing: unsettled(sub) }) : null;
  const published = page ? await publishedPage(database(), page) : null, live = published?.status === "published";
  const notice = firstOf(search.notice);
  // the first payment not yet confirmed is said as the way back says it, on every load until it is
  const message = returned === "pro" ? { text: PLAN.thanks, kind: "news" as const } : returned === "confirming" || shown.kind === "confirming" ? { text: PLAN.confirming, kind: "news" as const }
    : notice === "export" ? { text: ACCOUNT.exportFailed, kind: "problem" as const } : notice === "billing" ? { text: PLAN.billingUnreached, kind: "problem" as const }
    : notice === "list" ? { text: LIST.leaveFailed, kind: "problem" as const } : null;
  // a form that posts: Stripe's billing page, with JavaScript or without; "Update your card" opens the same
  const toBilling = (words: string = PLAN.billing, ui = "plan-billing") => <form action={openBilling} className={styles.acts}><button type="submit" className="btn" data-ui={ui}>{words}</button></form>;
  return (
    <Shell wide back={{ href: "/studio", words: ACCOUNT.back }}>
      <h1 className={styles.title} data-ui="account-title">{ACCOUNT.title}</h1>
      <div className={styles.apart}>
        <p className={styles.lead}>{ACCOUNT.signedIn} <span className={styles.who} data-ui="account-email">{account.email}</span>.</p>
        <div className={styles.tool}><SignOutButton from={ACCOUNT_PATH} className="btn btn-ghost" /></div>
      </div>
      <Message text={message?.text ?? null} kind={message?.kind} />
      <section className={styles.section} aria-labelledby="page-h" data-ui="account-page">
        <h2 className={styles.heading} id="page-h">{ACCOUNT.page}</h2>
        {page?.handle ? (
          <div className={styles.apart}>
            {/* Copy beside the address while it shows the page (sheet AH): an address that shows nothing is not handed over */}
            {live ? <CopyBeside text={publicUrl(page.handle)} ui="page-copy"><PageAddress handle={page.handle} live ui="page-address" /></CopyBeside> : <PageAddress handle={page.handle} live={false} ui="page-address" />}
            <span className={styles.note} data-ui="page-state">{published?.status === "published" ? ACCOUNT.published(published.at, now) : ACCOUNT.notPublished}</span>
          </div>
        ) : <p className={styles.lead} data-ui="page-state">{ACCOUNT.noAddress}</p>}
        <div className={styles.acts}><Link className="btn" href="/studio" prefetch={false} data-ui="open-studio">{ACCOUNT.studio}</Link></div>
      </section>
      {domain && page?.handle && domains ? <DomainSection shown={domain} asking={search["remove-domain"] !== undefined} address={page.handle} live={live} target={domains.target} now={now} /> : null}
      <section className={styles.section} aria-labelledby="plan-h" data-ui="account-plan">
        <div className={styles.head}>
          <h2 className={styles.heading} id="plan-h">{PLAN.title}</h2>
          <span className={styles.tally} data-ui="plan-tally">{shown.kind === "cancelling" ? PLAN.until(day(shown.until)) : pro ? PLAN.pro : PLAN.free}</span>
        </div>
        {shown.kind === "free" ? (
          <>
            <p className={styles.lead}>{PLAN.freeText}</p>
            <div className={styles.acts}><Link className="btn" href="/pro" prefetch={false} data-ui="plan-see">{PLAN.see}</Link></div>
          </>
        ) : shown.kind === "cancelling" ? (
          <>
            <p className={styles.lead}>{PLAN.cancelled(day(shown.until))}</p>
            {toBilling()}
          </>
        ) : shown.kind === "pro" ? (
          <>
            <div className={styles.apart}>
              <span className={styles.who} data-ui="plan-price">{PRO.price[shown.every]}</span>
              <span className={styles.note} data-ui="plan-renews">{PLAN.renews(day(shown.renews))}</span>
            </div>
            {toBilling()}
            <p className={styles.note}>{PLAN.billingNote}</p>
          </>
        ) : shown.kind === "grace" || shown.kind === "lapsed" || shown.kind === "owing" ? (
          // a payment failed (sheets AD and AE): the problem where the sheet puts it, and the card's update alone
          <>
            {shown.kind === "owing" ? null : <Message text={shown.kind === "grace" ? PLAN.failed(dayOf(shown.failed.getTime(), now), dayOf(shown.until.getTime(), now)) : PLAN.lapsed(dayOf(shown.failed.getTime(), now), dayOf(shown.ended.getTime(), now))} />}
            {toBilling(PLAN.update, "plan-update")}
          </>
        ) : shown.kind === "paused" ? (
          <>
            {toBilling()}
            <p className={styles.note}>{PLAN.billingNote}</p>
          </>
        ) : null}
      </section>
      <section className={styles.section} aria-labelledby="data-h" data-ui="account-data">
        <h2 className={styles.heading} id="data-h">{ACCOUNT.data}</h2>
        <p className={styles.lead}>{ACCOUNT.dataText}</p>
        {/* a form that posts: the file comes back to this page as a download, with JavaScript or without */}
        <form method="post" action="/account/export" className={styles.acts}>
          <button type="submit" className="btn" data-ui="download">{ACCOUNT.download}</button>
        </form>
        {/* not drawn (item 23b, approved on 16 December 2026): for someone on the list, the strip's words and the way off it, wherever the strip was closed */}
        {account.profile.waitingSince ? (
          <div className={styles.apart} data-ui="account-list">
            <p className={styles.lead}>{LIST.joined} {LIST.joinedText(account.email)}</p>
            <form action={leaveTheListHere} className={styles.tool}><button type="submit" className="btn btn-ghost" data-ui="list-leave-here">{LIST.leave}</button></form>
          </div>
        ) : null}
      </section>
      <section className={styles.section} aria-labelledby="delete-h" data-ui="account-delete">
        <h2 className={styles.heading} id="delete-h">{ACCOUNT.remove}</h2>
        <p className={styles.lead}>{ACCOUNT.removeText(page?.handle ?? null, pro, page?.domain ?? null)}</p>
        {asking
          ? <DeleteForm />
          : <div className={styles.acts}><Link className="btn btn-danger" href={`${ACCOUNT_PATH}?delete`} prefetch={false} scroll={false} data-ui="delete-open">{ACCOUNT.removeOpen}</Link></div>}
      </section>
    </Shell>
  );
}
