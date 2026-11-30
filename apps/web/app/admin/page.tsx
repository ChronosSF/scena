// /admin, for whoever has is_admin on their profile (set by hand in SQL; docs/adr/0006-sign-in.md).
// Everyone else, signed in or not, gets the same 404 as for a page that does not exist, so the
// route does not say that it is there. It holds the activation funnel for Gate 1 (plan §9.2,
// docs/adr/0010-try-before-sign-up.md): the four steps from a visit to a publish over the range
// chosen, and the two facts Gate 1 asks about. What else it will hold (unpublishing reported
// pages, reviewing scenes) arrives with the work that needs it.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, TriangleAlert } from "lucide-react";
import { activationFunnel, type Activation } from "@scena/db";
import { RANGES, WORDS, funnelView, rangeOf, type Fact } from "../../activation/funnel.ts";
import { database } from "../../auth/db.ts";
import { currentAccount } from "../../auth/server.ts";
import { whatFailed } from "../../drafts/save.ts";
import { Message, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { SignOutButton } from "../sign-in/SignOutButton.tsx";
import own from "./admin.module.css";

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

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await admin();
  const days = rangeOf((await searchParams).days);
  let numbers: Activation | null = null;
  try {
    numbers = await activationFunnel(database(), { days });
  } catch (e) {
    console.error(`admin: the activation numbers could not be read: ${whatFailed(e)}`);
  }
  const view = numbers ? funnelView(numbers) : null;
  return (
    <Shell wide>
      <h1 className={styles.title} data-ui="admin">Admin</h1>
      <p className={styles.lead}>Signed in as <span className={styles.who}>{account.email}</span>.</p>
      <section className={own.section} aria-labelledby="activation-h" data-ui="activation">
        <div className={own.head}>
          <h2 className={own.heading} id="activation-h">{WORDS.title}</h2>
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
