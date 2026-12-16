// What the stats page shows of its numbers (read.ts), as sheets Y, Z and AA draw it: the two
// facts, the days as a table, and each list as /admin's Activation rows (a name, a bar as wide as its
// count is of the largest, the count, and its share of the range's clicks or views). Plain
// TypeScript, so that every number is tested without a page (test/stats-page.test.ts): no division
// by nothing, no "NaN", no bar wider than its track, and a share above nothing never 0%.
// docs/adr/0019-stats-page.md
//
// What strangers wrote (a referrer's host, a link's slot) reaches a row only as its words, which the
// page writes as text: a slot never at all (a link is named by the page's own words, and one no
// longer on the page by the app's), a host as it is.

import { OTHERS } from "@scena/db";
import { percent } from "../activation/funnel.ts";
import { STATS, n, shareOf, tableDay } from "./messages.ts";
import type { Counts } from "./read.ts";

export interface Row { label: string; quiet: boolean; count: number; share: string; width: number }

/** Rows of `items`, as /admin's: each bar as wide as its count is of the largest's (a sliver at least for a count above nothing, none for nothing), each share of `whole`. */
export function rowsOf(items: readonly { label: string; quiet?: boolean; count: number }[], whole: number, of: "clicks" | "views"): Row[] {
  const most = Math.max(0, ...items.map((i) => i.count));
  return items.map((i) => ({ label: i.label, quiet: !!i.quiet, count: i.count, share: shareOf(i.count, whole, of), width: i.count > 0 ? Math.max(1, Math.min(100, (i.count / most) * 100)) : 0 }));
}

const total = (items: readonly { count: number }[]) => items.reduce((s, i) => s + i.count, 0);
/** The largest first; of two alike, the one met first (Array.prototype.sort keeps their order). */
const larger = (a: { count: number }, b: { count: number }) => b.count - a.count;

/**
 * The links (sheets Y and AA): each link on the page as it is live, by its own name, the busiest
 * first; a link no longer on the page, said without a name, by its clicks among them (more than one
 * counted together); "Other links", what the nightly count keeps together past a day's hundred
 * largest and what an answer held beyond its own, after them; then the links nobody followed, in the
 * page's order, with no bar and no share.
 */
export function linkRows(onPage: readonly { slot: string; name: string }[], clicks: ReadonlyMap<string, number>, whole: number): Row[] {
  const own = new Set(onPage.map((l) => l.slot));
  const page = onPage.map((l) => ({ label: l.name, count: clicks.get(l.slot) ?? 0 }));
  const gone = [...clicks].filter(([slot, c]) => slot !== OTHERS && !own.has(slot) && c > 0);
  const removed = gone.length ? [{ label: gone.length === 1 ? STATS.removed : STATS.removedMany, quiet: true, count: total(gone.map(([, count]) => ({ count }))) }] : [];
  const followed = [...page.filter((l) => l.count > 0), ...removed].sort(larger);
  const rest = Math.max(0, whole - total(followed));
  return rowsOf([...followed, ...(rest ? [{ label: STATS.otherLinks, quiet: true, count: rest }] : []), ...page.filter((l) => l.count === 0)], whole, "clicks");
}

/**
 * The sites shown by name (Decision 6 of the ADR), each with the hosts it stands for: a web host as a
 * browser names it, or an app as Chrome on Android names the one a page was opened from
 * (android-app://com.instagram.android/). Any other host is shown as its address.
 */
const INSTAGRAM = { name: "Instagram", hosts: ["instagram.com", "www.instagram.com", "l.instagram.com", "com.instagram.android"] } as const;
const TIKTOK = { name: "TikTok", hosts: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "com.zhiliaoapp.musically"] } as const;
/**
 * Instagram's and TikTok's hosts, the one list of them: a view whose referrer's host is one of these,
 * compared whole, is a visit from a bio, for Gate 1's "Still in a bio" (gate/numbers.ts, item 23b),
 * and the rollup keeps their views by name whatever else a day holds (rollup.ts).
 * docs/adr/0024-gate-numbers.md, Decision 1
 */
export const BIO_HOSTS: readonly string[] = [...INSTAGRAM.hosts, ...TIKTOK.hosts];
export const SITES: readonly { name: string; hosts: readonly string[] }[] = [
  INSTAGRAM,
  TIKTOK,
  { name: "Facebook", hosts: ["facebook.com", "www.facebook.com", "m.facebook.com", "l.facebook.com", "lm.facebook.com", "com.facebook.katana"] },
  { name: "Threads", hosts: ["threads.net", "www.threads.net", "l.threads.net", "threads.com", "www.threads.com", "l.threads.com", "com.instagram.barcelona"] },
  { name: "YouTube", hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "com.google.android.youtube"] },
];
const SITE_OF = new Map(SITES.flatMap((s) => s.hosts.map((h) => [h, s.name] as const)));

/** A referrer's host as a person reads it: the site's name, "Direct or unknown" for none, or the address, without its "www.". */
export function siteOf(host: string): { label: string; quiet: boolean } {
  if (host === "") return { label: STATS.direct, quiet: true };
  return { label: SITE_OF.get(host) ?? (host.startsWith("www.") ? host.slice(4) : host), quiet: false };
}

/** How many of the sites, and of the countries, are named: the rest is counted together, last (sheet Z). */
const NAMED = { sites: 6, countries: 5 } as const;

/** `keep` of the largest by name (`name` gives each key's words; keys with one name are counted as one), then the rest of `whole` together, last; `rest` keys are always the rest. */
function largest(counts: ReadonlyMap<string, number>, whole: number, keep: number, name: (key: string) => { label: string; quiet: boolean } | null, rest: string, of: "views"): Row[] {
  const by = new Map<string, { label: string; quiet: boolean; count: number }>();
  for (const [key, count] of counts) {
    const named = key === OTHERS ? null : name(key);
    if (!named || count <= 0) continue;
    const had = by.get(named.label);
    by.set(named.label, { ...named, count: (had?.count ?? 0) + count });
  }
  const shown = [...by.values()].sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)).slice(0, keep);
  const left = Math.max(0, whole - total(shown));
  return rowsOf([...shown, ...(left ? [{ label: rest, quiet: true, count: left }] : [])], whole, of);
}

/** Where visitors came from (sheet Z): the six largest sites, "Direct or unknown" among them, then "Other sites". */
export const siteRows = (views: ReadonlyMap<string, number>, whole: number): Row[] => largest(views, whole, NAMED.sites, siteOf, STATS.otherSites, "views");

/** Screens (sheet Z): the three the page notes, in their order, each with its views, none left out. */
export const screenRows = (views: ReadonlyMap<string, number>, whole: number): Row[] =>
  rowsOf(Object.entries(STATS.screen).map(([device, label]) => ({ label, count: views.get(device) ?? 0 })), whole, "views");

const REGIONS = new Intl.DisplayNames(["en"], { type: "region" });
/** A country's name in English, from the platform: "IT" is "Italy". A view with no country is counted with "Other countries". */
const countryOf = (code: string): { label: string; quiet: boolean } | null => (code === "" ? null : { label: REGIONS.of(code) ?? code, quiet: false });

/** Countries (sheet Z): the five largest, then "Other countries", a view with no country among them. */
export const countryRows = (views: ReadonlyMap<string, number>, whole: number): Row[] => largest(views, whole, NAMED.countries, countryOf, STATS.otherCountries, "views");

/**
 * The two facts (sheet Y): views, with today's so far; clicks, with the click-through. A number there
 * is nothing to go by for is "–": today's while it is not known, the click-through with no view, and
 * both counts when no day of the range is known (the SQL API not read, and no day counted yet).
 */
export function factsOf(c: Counts): { views: string; today: string; clicks: string; clickThrough: string } {
  const today = c.days.at(-1)!, any = c.days.some((d) => d.known);
  return {
    views: any ? n(c.views) : STATS.none,
    today: today.known ? n(today.views) : STATS.none,
    clicks: any ? n(c.clicks) : STATS.none,
    clickThrough: c.views > 0 ? percent(c.clicks, c.views) : STATS.none,
  };
}

/** The days as a table (sheet AA): each day's words, its views and its clicks; "–" for a day that could not be read. */
export const tableOf = (c: Counts): { day: string; views: string; clicks: string }[] =>
  c.days.map((d) => ({ day: tableDay(d.day, c.today), views: d.known ? n(d.views) : STATS.none, clicks: d.known ? n(d.clicks) : STATS.none }));
