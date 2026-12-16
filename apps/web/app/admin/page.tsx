// /admin, for whoever has is_admin on their profile (set by hand in SQL; docs/adr/0006-sign-in.md).
// Everyone else, signed in or not, gets the same 404 as for a page that does not exist, so the
// route does not say that it is there. It holds, first, the pages reported and the pages taken
// down for abuse (sheet R, docs/adr/0016-abuse-controls.md), with the admin's buttons
// (CaseActions.tsx), whose action asks again who pressed; then the activation funnel for Gate 1
// (plan §9.2, docs/adr/0010-try-before-sign-up.md): the four steps from a visit to a publish over
// the range chosen, and the two facts Gate 1 asks about; then Gate 1's six facts of the pages that
// are online, of who pays and of what people say, today (sheet AG, gate/numbers.ts,
// docs/adr/0024-gate-numbers.md); and last, the speed of published pages for
// their visitors by the week, with Gate 1's two targets for it (sheet AC, stats/speed.ts,
// docs/adr/0020-speed-for-visitors.md). What else it will hold (reviewing scenes) arrives with the
// work that needs it. Its moments are written on the server, in its time zone.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, TriangleAlert } from "lucide-react";
import { activationFunnel, gateNumbers, openReports, pagesTakenDown, type Activation, type Reported } from "@scena/db";
import { RANGES, WORDS, funnelView, rangeOf, type Fact as GateFact } from "../../activation/funnel.ts";
import { database } from "../../auth/db.ts";
import { PAGES, pagesView } from "../../gate/numbers.ts";
import { BIO_HOSTS } from "../../stats/view.ts";
import { currentAccount } from "../../auth/server.ts";
import { whatFailed } from "../../drafts/save.ts";
import type { Down } from "../../publishing/answer.ts";
import { counting } from "../../publishing/env.ts";
import { ADMIN } from "../../publishing/messages.ts";
import { SPEED, speedOf, speedView, type SpeedView } from "../../stats/speed.ts";
import { CountRows, Fact, Message, NumbersTable, PageAddress, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { SignOutButton } from "../sign-in/SignOutButton.tsx";
import own from "./admin.module.css";
import { AllowAction, ReportedActions } from "./CaseActions.tsx";

const admin = async () => {
  const account = await currentAccount();
  if (!account?.profile.isAdmin) notFound();
  return account;
};

// asked here too, so that not even the page's title is this route's for anyone else
export async function generateMetadata(): Promise<Metadata> {
  await admin();
  return { title: "Admin · Scena", robots: { index: false } };
}

/** A fact's target, with an icon as well as colour where it is met or not (the theme's field messages), and quietly where there is nothing to go by. */
function Target({ fact }: { fact: GateFact }) {
  if (fact.met === null) return <p className="field-hint">{fact.target}</p>;
  return fact.met
    ? <p className="field-msg ok"><Check aria-hidden="true" strokeWidth={1.75} />{fact.target}</p>
    : <p className="field-msg warn"><TriangleAlert aria-hidden="true" strokeWidth={1.75} />{fact.target}</p>;
}

/** What a query reads, or null when it could not be read: the reason goes to the server's log, and the section says so. */
async function read<T>(what: string, query: () => Promise<T>): Promise<T | null> {
  try {
    return await query();
  } catch (e) {
    console.error(`admin: ${what} could not be read: ${whatFailed(e)}`);
    return null;
  }
}

/** Speed for visitors (sheet AC): the last full week's two facts, the eight weeks as the stats page's table, and the closing note; or the one line for nothing measured. */
function Speed({ view }: { view: Exclude<SpeedView, { kind: "nothing" }> }) {
  return (
    <>
      <p className={styles.about} data-ui="speed-about">{SPEED.about}</p>
      <div className={`${styles.facts} ${styles.stack}`}>
        {view.facts.map((fact) => <Fact key={fact.title} title={fact.title} value={fact.value} ui="speed-fact"><Target fact={fact} /></Fact>)}
      </div>
      <NumbersTable head={[SPEED.table.week, SPEED.table.loads, SPEED.table.lcp, SPEED.table.inp]} rows={view.rows.map((r) => [r.week, r.loads, r.lcp, r.inp])} ui="speed-table" />
      <p className={styles.note} data-ui="speed-closing">{SPEED.closing}</p>
    </>
  );
}

/** A section's heading, with how many pages it lists when it lists any. */
function Head({ id, title, count }: { id: string; title: string; count: number }) {
  return <div className={styles.head}><h2 className={styles.heading} id={id}>{title}</h2>{count ? <span className={styles.tally} data-ui="tally">{ADMIN.pages(count)}</span> : null}</div>;
}

/** A page reported: its address, how many reports and when the latest came, what the latest said (as text, whoever wrote it), and the buttons. */
function ReportedCase({ r, now }: { r: Reported; now: number }) {
  const { latest } = r;
  return (
    <li className={own.case} data-ui="reported" data-page={r.pageId}>
      <div className={styles.apart}><PageAddress handle={r.handle} live={r.live} ui="case-address" /><span className={own.when} data-ui="case-when">{ADMIN.reported(r.open, latest.at.getTime(), now)}</span></div>
      <p className={own.said} data-ui="case-said"><b>{ADMIN.reason(latest.reason)}</b>{latest.text ? ` ${ADMIN.quoted(latest.text)}` : ""}{latest.email ? ` ${ADMIN.from(latest.email)}` : ""}</p>
      <ReportedActions pageId={r.pageId} through={latest.id} chosen={latest.reason === "phishing" ? "phishing" : ""} />
    </li>
  );
}

/** A page taken down: its address, when and by which of the two, why, and for the admin's own, "Allow publishing again". */
function DownCase({ pageId, handle, down, now }: { pageId: string; handle: string; down: Down; now: number }) {
  return (
    <li className={own.case} data-ui="down" data-page={pageId}>
      <div className={styles.apart}><PageAddress handle={handle} live={false} ui="case-address" /><span className={own.when} data-ui="case-when">{ADMIN.when(down, now)}</span></div>
      <p className={own.said} data-ui="case-said"><b>{ADMIN.because(down)}</b> {ADMIN.after(down)}</p>
      {down.by === "admin" ? <AllowAction pageId={pageId} /> : null}
    </li>
  );
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await admin();
  const days = rangeOf((await searchParams).days);
  // the SQL API, asked afresh at each visit (the admin's alone); none where counting is not set up, which reads as not read
  const ask = counting(), now = Date.now();
  const [reported, down, numbers, gate, weeks] = await Promise.all([
    read("the reports", () => openReports(database())),
    read("the pages taken down", () => pagesTakenDown(database())),
    read<Activation>("the activation numbers", () => activationFunnel(database(), { days })),
    read("the pages and Pro numbers", () => gateNumbers(database(), { bioHosts: BIO_HOSTS })),
    ask ? read("the speed for visitors", () => speedOf(ask, now)) : null,
  ]);
  const view = numbers ? funnelView(numbers) : null, pages = gate ? pagesView(gate) : null, speed = weeks ? speedView(weeks) : null;
  return (
    <Shell wide>
      <h1 className={styles.title} data-ui="admin">Admin</h1>
      <p className={styles.lead}>Signed in as <span className={styles.who}>{account.email}</span>.</p>
      <section className={styles.section} aria-labelledby="reports-h" data-ui="reports">
        <Head id="reports-h" title={ADMIN.reports} count={reported?.length ?? 0} />
        {!reported ? <Message text={ADMIN.unreadReports} />
          : reported.length ? <ul className={own.cases}>{reported.map((r) => <ReportedCase key={r.pageId} r={r} now={now} />)}</ul>
          : <p className={styles.tally} data-ui="none">{ADMIN.noReports}</p>}
      </section>
      <section className={styles.section} aria-labelledby="down-h" data-ui="taken-down">
        <Head id="down-h" title={ADMIN.takenDown} count={down?.length ?? 0} />
        {!down ? <Message text={ADMIN.unreadDown} />
          : down.length ? (
            <ul className={own.cases}>
              {down.map((d) => <DownCase key={d.pageId} pageId={d.pageId} handle={d.handle} down={{ ...d.takenDown, at: d.takenDown.at.getTime() }} now={now} />)}
            </ul>
          ) : <p className={styles.tally} data-ui="none">{ADMIN.noneDown}</p>}
      </section>
      <section className={styles.section} aria-labelledby="activation-h" data-ui="activation">
        <div className={styles.head}>
          <h2 className={styles.heading} id="activation-h">{WORDS.title}</h2>
          <nav className="seg" aria-label={WORDS.rangeLabel}>
            {RANGES.map((d) => (
              <Link key={d} href={`/admin?days=${d}`} prefetch={false} aria-current={d === days ? "true" : undefined} data-ui={`range-${d}`}>{WORDS.range(d)}</Link>
            ))}
          </nav>
        </div>
        {view ? (
          <>
            <CountRows rows={view.rows.map((row) => ({ ...row, count: String(row.count) }))} ui="step" ordered />
            <div className={`${styles.facts} ${styles.stack}`}>
              {view.facts.map((fact) => <Fact key={fact.title} title={fact.title} value={fact.value} ui="fact"><Target fact={fact} /></Fact>)}
            </div>
          </>
        ) : <Message text={WORDS.failed} />}
      </section>
      <section className={styles.section} aria-labelledby="pages-h" data-ui="pages-pro">
        <div className={styles.head}>
          <h2 className={styles.heading} id="pages-h">{PAGES.title}</h2>
          {pages ? <span className={styles.tally} data-ui="tally">{PAGES.tally}</span> : null}
        </div>
        {pages ? (
          <>
            <p className={styles.about} data-ui="pages-about">{PAGES.about}</p>
            <div className={`${styles.facts} ${styles.stack}`}>
              {pages.map((fact) => <Fact key={fact.title} title={fact.title} value={fact.value} of={fact.of} ui="pages-fact"><Target fact={fact} /></Fact>)}
            </div>
            <p className={styles.note} data-ui="pages-note">{PAGES.note}</p>
          </>
        ) : <Message text={PAGES.unread} />}
      </section>
      <section className={styles.section} aria-labelledby="speed-h" data-ui="speed">
        <div className={styles.head}>
          <h2 className={styles.heading} id="speed-h">{SPEED.title}</h2>
          {speed?.kind === "weeks" ? <span className={styles.tally} data-ui="tally">{speed.week}</span> : null}
        </div>
        {!speed ? <Message text={SPEED.unread} />
          : speed.kind === "nothing" ? <p className={styles.tally} data-ui="none">{SPEED.nothing}</p>
          : <Speed view={speed} />}
      </section>
      <div><SignOutButton from="/admin" className="btn" /></div>
    </Shell>
  );
}
