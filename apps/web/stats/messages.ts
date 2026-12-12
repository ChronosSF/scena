// What the stats page says (sheets Y, Z, AA and AB, approved by the founder on 11 December 2026):
// sentences from fixed lists, as in account/messages.ts, each drawn word to the letter of
// tools/out/approved-design/mock-stats.body.html. A number is written with its thousands as the
// sheets have them ("1,284"), a share as /admin writes one (activation/funnel.ts, percent), and a
// day in UTC, the day of the counts. The words the sheets do not draw are marked "not drawn": each is
// put together from drawn words and the app's own, and the founder approved them on 11 December 2026
// ("Approve"; docs/adr/0019-stats-page.md, Decision 10, lists them). The checks in tools/ read these too.

import { WORDS, percent, type Range } from "../activation/funnel.ts";

/** A count, with its thousands: "1,284". */
export const n = (v: number): string => v.toLocaleString("en-GB");
/** The word of a count of views or clicks: "view" for one (which the sheets do not draw), "views" for any other. */
export const word = (v: number, kind: "view" | "click"): string => (v === 1 ? kind : `${kind}s`);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
/** A day, YYYY-MM-DD, as its midnight in UTC. */
export const date = (day: string) => new Date(`${day}T00:00:00Z`);
/** A day as the sheets write it under a month's chart and in /admin's weeks (stats/speed.ts): "12 Nov". */
export const shortDay = (day: string): string => `${date(day).getUTCDate()} ${MONTHS[date(day).getUTCMonth()]}`;

export const STATS = {
  title: "Stats",
  /** not drawn: the browser's tab, as the other app pages' ("Your account · Scena") */
  tab: "Stats · Scena",
  published: "Published",
  /** The range, /admin's words and its name for assistive technology (WORDS.rangeLabel). */
  range: WORDS.range,
  rangeLabel: WORDS.rangeLabel,
  /** not drawn: a range Free does not have, to a screen reader, after its words (the lock is drawn) */
  locked: ", with Pro",
  views: "Views",
  clicks: "Clicks",
  today: (v: string) => `Today so far: ${v}`,
  clickThrough: (v: string) => `Click-through: ${v}`,
  /** not drawn: a number there is nothing to go by for (today's views not read; a click-through of no views), /admin's (WORDS.none) */
  none: WORDS.none,
  under: "Counts come from the page itself, without cookies. Expect them to be 5 to 10 percent lower than Instagram's own link clicks.",
  showTable: "Show the days as a table",
  showChart: "Show the chart",
  /** not drawn: the chart's name, as sheet Y's markup has it, and what the arrow keys do there */
  chart: "Views and clicks by day. The arrow keys read one day at a time.",
  links: "Links",
  sites: "Where visitors came from",
  screens: "Screens",
  countries: "Countries",
  /** A section's tally, and the readout's line for a series ("1 click" for one, which the sheets do not draw). */
  clicksTally: (v: number) => `${n(v)} ${word(v, "click")}`,
  viewsTally: (v: number) => `${n(v)} ${word(v, "view")}`,
  /** A row's share of the range's clicks, or of its views. */
  share: (part: number, whole: number, of: "clicks" | "views") => `${percent(part, whole)} of ${of}`,
  removed: "A link no longer on the page",
  /** not drawn: more than one link no longer on the page, counted together */
  removedMany: "Links no longer on the page",
  otherLinks: "Other links",
  direct: "Direct or unknown",
  otherSites: "Other sites",
  otherCountries: "Other countries",
  /** The three sizes of screen a view notes (@scena/scene/beacon, VIEWPORTS), in their order. */
  screen: { phone: "Phone", tablet: "Tablet", wider: "Larger" } as Record<string, string>,
  /** not drawn: a list with nothing in it over the range */
  noneInRange: "None in these days.",
  /** not drawn: the countries, which the SQL API alone has, could not be read */
  countriesUnread: "The countries could not be read just now.",
  pro: "With Pro:",
  proText: " 30 and 90 days, where your visitors come from, their screens and their countries.",
  closing: "A day runs from midnight to midnight, UTC. Today's counts can be five minutes behind.",
  back: "Back to the studio",
  /** Sheet AA: published, and no view counted yet. */
  noViews: "No views yet",
  noViewsText: "Your page counts a view each time someone opens it, and a click each time they follow one of its links. It sets no cookies, and bots are not counted. A view shows here within five minutes.",
  openPage: "Open your page",
  /** Sheet AA: a page that is not published. */
  notPublished: "Your page is not published yet. Once it is, its views and clicks show here.",
  openStudio: "Open the studio",
  /** Sheet AA: the SQL API could not be read (or this server has no token for it). */
  unread: "Today's counts could not be read just now. The days before are as they were counted.",
  /** The days as a table (sheet AA). */
  table: { day: "Day", views: "Views", clicks: "Clicks", today: "Today, so far" },
  /** The top bar's way here (sheet AB): its words, and its name where they give way to the icon. */
  bar: "Stats",
} as const;

/**
 * A share of the range's clicks or views, or "" for a row with none (no bar and no share, sheet
 * AA). The part is held to the whole: a list asked of the SQL API apart from the days it is a share
 * of (the countries, over the range) can hold a point or two the days do not, and never reads above 100%.
 */
export const shareOf = (part: number, whole: number, of: "clicks" | "views"): string => (part > 0 && whole > 0 ? STATS.share(Math.min(part, whole), whole, of) : "");

/** A day under the chart: "Sat 5" on a week, "12 Nov" on a longer range; today is "Today". */
export function tickLabel(day: string, today: string, range: Range): string {
  if (day === today) return "Today";
  const d = date(day);
  return range === 7 ? `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}` : shortDay(day);
}

/** A day in the table: "Sat 5 Dec", and today "Today, so far". */
export function tableDay(day: string, today: string): string {
  if (day === today) return STATS.table.today;
  const d = date(day);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The readout's day (sheet AA, "Tue 8"): as under the chart on a week; not drawn on a longer range, with its month ("Tue 8 Dec"), since few days are named under it. */
export const readoutDay = (day: string, today: string, range: Range): string => (range === 7 || day === today ? tickLabel(day, today, range) : tableDay(day, today));

/** not drawn: the readout said to a screen reader as the arrow keys reach a day: "Tuesday 8 December: 236 views, 66 clicks". */
export function readoutSaid(day: string, today: string, views: number, clicks: number): string {
  const when = day === today ? STATS.table.today : new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(date(day)).replace(",", "");
  return `${when}: ${STATS.viewsTally(views)}, ${STATS.clicksTally(clicks)}`;
}
