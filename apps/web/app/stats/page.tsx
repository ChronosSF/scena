// The stats page (sheets Y, Z, AA and AB, approved by the founder on 11 December 2026; plan §2.6,
// issue 33): /stats, one of the app's own pages in the shell's wide card, for whoever is signed in;
// anyone else is sent to sign in and back here. Their own published page's views and clicks over the
// range (seven days on Free; 30 and 90 too on Pro), the two facts, the chart by day or the days as a
// table (?table in the address, so that it works without JavaScript too, as the account page's
// ?delete does), each link's clicks with its share, and on Pro where visitors came from, their
// screens and their countries. The numbers are stats/read.ts's, the words stats/messages.ts's, and
// the pieces /admin's, from the shell. docs/adr/0019-stats-page.md
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, Lock, TriangleAlert } from "lucide-react";
import { planOf } from "../../account/plan.ts";
import { publicUrl } from "../../address/messages.ts";
import { firstOf } from "../../auth/return-to.ts";
import { currentAccount } from "../../auth/server.ts";
import { linksShown, sceneOf } from "../../publishing/rules.ts";
import { RANGES } from "../../activation/funnel.ts";
import { STATS } from "../../stats/messages.ts";
import { statsQueries } from "../../stats/queries.ts";
import { statsOf, type Counts } from "../../stats/read.ts";
import { countryRows, factsOf, linkRows, screenRows, siteRows, tableOf } from "../../stats/view.ts";
import { Fact, PageAddress, Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { Chart } from "./Chart.tsx";
import { List } from "./List.tsx";
import own from "./stats.module.css";

export const metadata: Metadata = { title: STATS.tab, robots: { index: false } };

/** Where a person not signed in is sent, and brought back here from (auth/return-to.ts). */
const SIGN_IN = "/sign-in?next=%2Fstats";

type Search = Promise<Record<string, string | string[] | undefined>>;
const BACK = { href: "/studio", words: STATS.back };

/** The days as a table (sheet AA), in the chart's place. */
function Days({ counts }: { counts: Counts }) {
  return (
    <table className={own.days} data-ui="stats-table">
      <thead><tr><th scope="col">{STATS.table.day}</th><th scope="col">{STATS.table.views}</th><th scope="col">{STATS.table.clicks}</th></tr></thead>
      <tbody>{tableOf(counts).map((d) => <tr key={d.day}><th scope="row">{d.day}</th><td>{d.views}</td><td>{d.clicks}</td></tr>)}</tbody>
    </table>
  );
}

export default async function StatsPage({ searchParams }: { searchParams: Search }) {
  const account = await currentAccount();
  if (!account) redirect(SIGN_IN);
  const search = await searchParams;
  const plan = planOf(account);
  const view = await statsOf(statsQueries(), account, plan, firstOf(search.days));

  if (view.kind === "not-published") {
    return (
      <Shell wide back={BACK}>
        <h1 className={styles.title} data-ui="stats-title">{STATS.title}</h1>
        <p className={styles.lead} data-ui="stats-not-published">{STATS.notPublished}</p>
        <div className={styles.acts}><Link className="btn btn-primary" href="/studio" prefetch={false} data-ui="stats-open-studio">{STATS.openStudio}</Link></div>
      </Shell>
    );
  }

  const where = (
    <span className={own.where}>
      <PageAddress handle={view.handle} live ui="stats-address" />
      <span className={styles.note} data-ui="stats-state">{STATS.published}</span>
    </span>
  );
  if (view.kind === "no-views") {
    return (
      <Shell wide back={BACK}>
        <h1 className={styles.title} data-ui="stats-title">{STATS.title}</h1>
        <div className={own.kv}>{where}</div>
        <div className={own.empty} data-ui="stats-no-views">
          <h2 className={styles.heading}>{STATS.noViews}</h2>
          <p>{STATS.noViewsText}</p>
          <a className="btn" href={publicUrl(view.handle)} target="_blank" rel="noopener noreferrer" data-ui="stats-open-page">{STATS.openPage}<ExternalLink aria-hidden="true" strokeWidth={1.75} /></a>
        </div>
      </Shell>
    );
  }

  const { counts, range } = view, pro = view.plan === "pro", table = search.table !== undefined;
  const facts = factsOf(counts);
  const scene = sceneOf(view.page);
  const lists = counts.lists;
  const at = (days: number, asTable = table) => `/stats?days=${days}${asTable ? "&table" : ""}`;
  return (
    <Shell wide back={BACK}>
      <h1 className={styles.title} data-ui="stats-title">{STATS.title}</h1>
      <div className={own.kv}>
        {where}
        <nav className="seg" aria-label={STATS.rangeLabel} data-ui="stats-range">
          {RANGES.map((d) => (d === 7 || pro
            ? <Link key={d} href={at(d)} prefetch={false} aria-current={d === range ? "true" : undefined} data-ui={`range-${d}`}>{STATS.range(d)}</Link>
            : <span key={d} className={own.locked} data-ui={`range-${d}`}><Lock aria-hidden="true" strokeWidth={1.75} />{STATS.range(d)}<span className="sr-only">{STATS.locked}</span></span>))}
        </nav>
      </div>
      {counts.live ? null : <p className="field-msg warn" data-ui="stats-unread"><TriangleAlert aria-hidden="true" strokeWidth={1.75} />{STATS.unread}</p>}
      <div className={styles.facts}>
        <Fact title={STATS.views} value={facts.views} ui="stats-views"><p className={styles.of}>{STATS.today(facts.today)}</p></Fact>
        <Fact title={STATS.clicks} value={facts.clicks} ui="stats-clicks"><p className={styles.of}>{STATS.clickThrough(facts.clickThrough)}</p></Fact>
      </div>
      <div className={own.figure}>
        {table ? <Days counts={counts} /> : <Chart counts={counts} range={range} />}
        <div className={own.under}>
          <p>{STATS.under}</p>
          {/* one link, in place both ways, so that the focus stays on it */}
          <Link className={own.switch} href={at(range, !table)} prefetch={false} scroll={false} data-ui="stats-switch">{table ? STATS.showChart : STATS.showTable}</Link>
        </div>
      </div>
      <List id="links" title={STATS.links} tally={STATS.clicksTally(counts.clicks)} rows={linkRows(scene ? linksShown(scene, view.page) : [], lists.links ?? new Map(), counts.clicks)} none={STATS.noneInRange} />
      {pro ? (
        <>
          <List id="sites" title={STATS.sites} tally={STATS.viewsTally(counts.views)} rows={siteRows(lists.sites ?? new Map(), counts.views)} none={STATS.noneInRange} />
          <List id="screens" title={STATS.screens} rows={screenRows(lists.screens ?? new Map(), counts.views)} />
          <List id="countries" title={STATS.countries} rows={lists.countries ? countryRows(lists.countries, counts.views) : null} none={lists.countries ? STATS.noneInRange : STATS.countriesUnread} />
        </>
      ) : (
        <p className={own.pro} data-ui="stats-pro"><Lock aria-hidden="true" strokeWidth={1.75} /><span><b>{STATS.pro}</b>{STATS.proText}</span></p>
      )}
      <p className={styles.note} data-ui="stats-closing">{STATS.closing}</p>
    </Shell>
  );
}
