// /admin, for whoever has is_admin on their profile (set by hand in SQL; docs/adr/0006-sign-in.md).
// Everyone else, signed in or not, gets the same 404 as for a page that does not exist, so the
// route does not say that it is there. It holds, first, the pages reported and the pages taken
// down for abuse (sheet R, docs/adr/0016-abuse-controls.md), with the admin's buttons
// (CaseActions.tsx), whose action asks again who pressed; then the activation funnel for Gate 1
// (plan §9.2, docs/adr/0010-try-before-sign-up.md): the four steps from a visit to a publish over
// the range chosen, and the two facts Gate 1 asks about. What else it will hold (reviewing scenes)
// arrives with the work that needs it. Its moments are written on the server, in its time zone.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ExternalLink, TriangleAlert } from "lucide-react";
import { activationFunnel, openReports, pagesTakenDown, type Activation, type Reported } from "@scena/db";
import { RANGES, WORDS, funnelView, rangeOf, type Fact } from "../../activation/funnel.ts";
import { at, publicUrl } from "../../address/messages.ts";
import { database } from "../../auth/db.ts";
import { currentAccount } from "../../auth/server.ts";
import { whatFailed } from "../../drafts/save.ts";
import type { Down } from "../../publishing/answer.ts";
import { ADMIN } from "../../publishing/messages.ts";
import { Message, Shell } from "../_ui/Shell.tsx";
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
function Target({ fact }: { fact: Fact }) {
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

/** A section's heading, with how many pages it lists when it lists any. */
function Head({ id, title, count }: { id: string; title: string; count: number }) {
  return <div className={own.head}><h2 className={styles.heading} id={id}>{title}</h2>{count ? <span className={own.tally} data-ui="tally">{ADMIN.pages(count)}</span> : null}</div>;
}

/** A page's address: a link that opens the page in a new tab while it is live, and its words alone otherwise. */
function Address({ handle, live }: { handle: string; live: boolean }) {
  return live
    ? <a className={own.addr} href={publicUrl(handle)} target="_blank" rel="noopener noreferrer" data-ui="case-address">{at(handle)}<ExternalLink aria-hidden="true" strokeWidth={1.75} /></a>
    : <span className={own.addr} data-ui="case-address">{at(handle)}</span>;
}

/** A page reported: its address, how many reports and when the latest came, what the latest said (as text, whoever wrote it), and the buttons. */
function ReportedCase({ r, now }: { r: Reported; now: number }) {
  const { latest } = r;
  return (
    <li className={own.case} data-ui="reported" data-page={r.pageId}>
      <div className={own.top}><Address handle={r.handle} live={r.live} /><span className={own.when} data-ui="case-when">{ADMIN.reported(r.open, latest.at.getTime(), now)}</span></div>
      <p className={own.said} data-ui="case-said"><b>{ADMIN.reason(latest.reason)}</b>{latest.text ? ` ${ADMIN.quoted(latest.text)}` : ""}{latest.email ? ` ${ADMIN.from(latest.email)}` : ""}</p>
      <ReportedActions pageId={r.pageId} through={latest.id} chosen={latest.reason === "phishing" ? "phishing" : ""} />
    </li>
  );
}

/** A page taken down: its address, when and by which of the two, why, and for the admin's own, "Allow publishing again". */
function DownCase({ pageId, handle, down, now }: { pageId: string; handle: string; down: Down; now: number }) {
  return (
    <li className={own.case} data-ui="down" data-page={pageId}>
      <div className={own.top}><Address handle={handle} live={false} /><span className={own.when} data-ui="case-when">{ADMIN.when(down, now)}</span></div>
      <p className={own.said} data-ui="case-said"><b>{ADMIN.because(down)}</b> {ADMIN.after(down)}</p>
      {down.by === "admin" ? <AllowAction pageId={pageId} /> : null}
    </li>
  );
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await admin();
  const days = rangeOf((await searchParams).days);
  const [reported, down, numbers] = await Promise.all([
    read("the reports", () => openReports(database())),
    read("the pages taken down", () => pagesTakenDown(database())),
    read<Activation>("the activation numbers", () => activationFunnel(database(), { days })),
  ]);
  const view = numbers ? funnelView(numbers) : null;
  const now = Date.now();
  return (
    <Shell wide>
      <h1 className={styles.title} data-ui="admin">Admin</h1>
      <p className={styles.lead}>Signed in as <span className={styles.who}>{account.email}</span>.</p>
      <section className={own.section} aria-labelledby="reports-h" data-ui="reports">
        <Head id="reports-h" title={ADMIN.reports} count={reported?.length ?? 0} />
        {!reported ? <Message text={ADMIN.unreadReports} />
          : reported.length ? <ul className={own.cases}>{reported.map((r) => <ReportedCase key={r.pageId} r={r} now={now} />)}</ul>
          : <p className={own.tally} data-ui="none">{ADMIN.noReports}</p>}
      </section>
      <section className={own.section} aria-labelledby="down-h" data-ui="taken-down">
        <Head id="down-h" title={ADMIN.takenDown} count={down?.length ?? 0} />
        {!down ? <Message text={ADMIN.unreadDown} />
          : down.length ? (
            <ul className={own.cases}>
              {down.map((d) => <DownCase key={d.pageId} pageId={d.pageId} handle={d.handle} down={{ ...d.takenDown, at: d.takenDown.at.getTime() }} now={now} />)}
            </ul>
          ) : <p className={own.tally} data-ui="none">{ADMIN.noneDown}</p>}
      </section>
      <section className={own.section} aria-labelledby="activation-h" data-ui="activation">
        <div className={own.head}>
          <h2 className={styles.heading} id="activation-h">{WORDS.title}</h2>
          <nav className="seg" aria-label={WORDS.rangeLabel}>
            {RANGES.map((d) => (
              <Link key={d} href={`/admin?days=${d}`} prefetch={false} aria-current={d === days ? "true" : undefined} data-ui={`range-${d}`}>{WORDS.range(d)}</Link>
            ))}
          </nav>
        </div>
        {view ? (
          <>
            <ol className={own.funnel}>
              {view.rows.map((row) => (
                <li key={row.label} className={own.step} data-ui="step">
                  <span className={own.label}>{row.label}</span>
                  {/* neutral, never the accent: blue stays for focus and selection */}
                  <span className={own.track} aria-hidden="true"><span className={own.bar} style={{ width: `${row.width}%` }} /></span>
                  <span className={own.count}>{row.count}</span>
                  <span className={own.of}>{row.share ?? ""}</span>
                </li>
              ))}
            </ol>
            <div className={own.facts}>
              {view.facts.map((fact) => (
                <div key={fact.title} className={own.fact} data-ui="fact">
                  <p className={own.factTitle}>{fact.title}</p>
                  <p className={own.value}>{fact.value}</p>
                  <Target fact={fact} />
                </div>
              ))}
            </div>
          </>
        ) : <Message text={WORDS.failed} />}
      </section>
      <div><SignOutButton from="/admin" className="btn" /></div>
    </Shell>
  );
}
