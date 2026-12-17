// The account page's "Your own domain" (sheet AF, approved by the founder on 15 December 2026), between
// "Your page" and "Your plan": on Pro, and for an account whose Pro has ended while its domain is in
// its 14 days or held after them (domains/shown.ts says which state, from what Cloudflare last said).
// The section's own pieces are the account page's: .head and .tally, .acts, Message, the domain as
// a link as "Your page" has its address, and the live domain with the small Copy beside it while the
// page is published, as "Your page" has it (sheet AH); the field with its button beside it is the dialog's; "Copy"
// is the one control (CopyButton.tsx); the record (.rec) and the two lines of progress (.steps) are
// the sheet's, in the theme's tokens. "Remove domain" asks once more in the section's place
// (?remove-domain), as "Delete my account…" does, so that it works without JavaScript; so do Connect
// and "Check now", each a form that posts. The words are domains/messages.ts's. Rendered on the
// server; docs/adr/0023-domains.md.
import Link from "next/link";
import type { ReactNode } from "react";
import { at } from "../../address/messages.ts";
import { openBilling } from "../../billing/actions.ts";
import { PLAN } from "../../billing/messages.ts";
import { checkMyDomain } from "../../domains/actions.ts";
import { REMOVE_DOMAIN } from "../../domains/answer.ts";
import { DOMAIN } from "../../domains/messages.ts";
import { partsOf } from "../../domains/name.ts";
import type { DomainShown, DomainState } from "../../domains/shown.ts";
import { dayOf } from "../../drafts/messages.ts";
import { CopyBeside } from "../_ui/CopyButton.tsx";
import { AddressOut, Message } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { ConnectAgain, ConnectForm, DomainRecord, DomainSteps, DomainWatch, RemoveForm } from "./DomainParts.tsx";

/** The section's heading, with the tally beside it when there is one. */
const Head = ({ tally }: { tally: string | null }) => (
  <div className={styles.head}>
    <h2 className={styles.heading} id="domain-h">{DOMAIN.title}</h2>
    {tally ? <span className={styles.tally} data-ui="domain-tally">{tally}</span> : null}
  </div>
);

/** "Remove domain", a link to the question (?remove-domain): the quiet one beside another button, or a button of its own. */
const RemoveLink = ({ ghost }: { ghost: boolean }) => <Link className={ghost ? "btn btn-ghost" : "btn"} href={REMOVE_DOMAIN} prefetch={false} scroll={false} data-ui="domain-remove">{DOMAIN.remove}</Link>;

/** "Check now", a form that posts, with "Remove domain" beside it. */
const CheckAndRemove = () => (
  <form action={checkMyDomain} className={styles.acts}>
    <button type="submit" className="btn" data-ui="domain-check">{DOMAIN.check}</button>
    <RemoveLink ghost />
  </form>
);

/** The way back to Pro, as "Your plan" has it: "Update your card" (Stripe's billing page) while a payment is still open, "See Pro" otherwise; and what comes after it. */
function BackToPro({ owing, children }: { owing: boolean; children?: ReactNode }) {
  return owing
    ? <form action={openBilling} className={styles.acts}><button type="submit" className="btn" data-ui="domain-update">{PLAN.update}</button>{children}</form>
    : <div className={styles.acts}><Link className="btn" href="/pro" prefetch={false} data-ui="domain-see">{PLAN.see}</Link>{children}</div>;
}

/**
 * The live domain's address, a link that opens it, with the small Copy beside it while the page is
 * published (sheet AH's note: Copy beside the address it copies, the domain while one is live); an
 * address that shows nothing is not handed over.
 */
function DomainOut({ hostname, live }: { hostname: string; live: boolean }) {
  const out = <AddressOut href={`https://${hostname}`} words={hostname} ui="domain-address" />;
  return live ? <CopyBeside text={`https://${hostname}`} ui="domain-copy">{out}</CopyBeside> : out;
}

/** A connected domain's state, below its heading: what it is waiting for, the record to add, or the domain live. */
function Connected({ state, hostname, target, since, address, live, now }: { state: DomainState; hostname: string; target: string; since: Date | null; address: string; live: boolean; now: number }) {
  if (state === "live") {
    return (
      <>
        <div className={styles.apart}>
          <DomainOut hostname={hostname} live={live} />
          {since ? <span className={styles.note} data-ui="domain-since">{DOMAIN.since(dayOf(since.getTime(), now))}</span> : null}
        </div>
        <p className={styles.lead}>{DOMAIN.both(hostname, address)}</p>
        <div className={styles.acts}><RemoveLink ghost={false} /></div>
      </>
    );
  }
  if (state === "refused") return <><Message text={DOMAIN.refused(hostname)} /><div className={styles.acts}><RemoveLink ghost={false} /></div></>;
  return (
    <>
      {state === "waiting" ? <p className={styles.lead}><span className={styles.who}>{hostname}</span>{DOMAIN.needs}</p> : null}
      {state === "notFound" ? <Message text={DOMAIN.notFound(hostname)} /> : state === "gone" ? <Message text={DOMAIN.gone(hostname)} /> : null}
      {state === "almost" ? null : <DomainRecord hostname={hostname} target={target} />}
      {state === "waiting" ? <p className={styles.note} data-ui="domain-note">{DOMAIN.note(partsOf(hostname))}</p> : null}
      {state === "waiting" || state === "almost" ? <DomainSteps found={state === "almost"} hostname={hostname} /> : null}
      <CheckAndRemove />
      <DomainWatch />
    </>
  );
}

/** The section, for `shown` (domains/shown.ts); `asking`, "Remove domain" pressed (?remove-domain); `address`, the page's own (its handle), `live` while it is published; `target`, the record's. */
export function DomainSection({ shown, asking, address, live, target, now }: { shown: DomainShown; asking: boolean; address: string; live: boolean; target: string; now: number }) {
  const scena = at(address), day = (d: Date) => dayOf(d.getTime(), now);
  const removable = shown.kind === "connected" || shown.kind === "ending";
  return (
    <section className={styles.section} aria-labelledby="domain-h" data-ui="account-domain" data-state={shown.kind === "connected" || shown.kind === "ending" ? shown.state : shown.kind}>
      {asking && removable ? (
        <>
          <h2 className={styles.heading} id="domain-h" data-ui="domain-ask">{DOMAIN.ask(shown.domain.hostname)}</h2>
          <p className={styles.lead}>{DOMAIN.askText(scena)}</p>
          <RemoveForm />
        </>
      ) : shown.kind === "empty" ? (
        <>
          <Head tally={null} />
          <p className={styles.lead}>{DOMAIN.lead}</p>
          <ConnectForm />
        </>
      ) : shown.kind === "connected" ? (
        <>
          <Head tally={DOMAIN.tally[shown.state]} />
          <Connected state={shown.state} hostname={shown.domain.hostname} target={target} since={shown.domain.liveSince} address={scena} live={live} now={now} />
        </>
      ) : shown.kind === "ending" ? (
        <>
          <Head tally={shown.state === "live" ? DOMAIN.liveUntil(day(shown.until)) : DOMAIN.tally[shown.state]} />
          {shown.state === "live" ? <div className={styles.apart}><DomainOut hostname={shown.domain.hostname} live={live} /></div> : null}
          <Message text={DOMAIN.ended(day(shown.ended), day(shown.until))} />
          <BackToPro owing={shown.owing}><RemoveLink ghost /></BackToPro>
        </>
      ) : (
        <>
          <Head tally={DOMAIN.tally.disconnected} />
          <p className={styles.lead}>{DOMAIN.disconnected(shown.domain.hostname, day(shown.on), scena, day(shown.until))}</p>
          {shown.again ? <ConnectAgain hostname={shown.domain.hostname} /> : <BackToPro owing={shown.owing} />}
        </>
      )}
    </section>
  );
}
