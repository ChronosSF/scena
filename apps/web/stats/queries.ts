// The counts' queries as this server has them: the database's own (packages/db, stats.ts) and
// Analytics Engine's SQL API as counting is set up (publishing/env.ts), for the nightly job's third
// part (app/nightly/route.ts, stats/rollup.ts) and for the stats page (app/stats/page.tsx,
// stats/read.ts), whose answers of the SQL API this process keeps five minutes (remembering).
// Server code only. docs/adr/0018-nightly-rollup.md, docs/adr/0019-stats-page.md

import "server-only";
import { countsBy, countsByDay, daysCounted, getPageByUser, hasCounts, noteDayCounted, pagesCounted, setDayCounts } from "@scena/db";
import { database } from "../auth/db.ts";
import { counting } from "../publishing/env.ts";
import { publishedPage } from "../publishing/decide.ts";
import type { AskAnalytics } from "../publishing/outside.ts";
import { remembering, type StatsQueries } from "./read.ts";
import type { CountQueries } from "./rollup.ts";

export const countQueries = (): CountQueries => ({
  pages: () => pagesCounted(database()),
  counted: (first, last) => daysCounted(database(), first, last),
  set: (input) => setDayCounts(database(), input),
  done: (day) => noteDayCounted(database(), day),
  ask: counting(),
  now: () => Date.now(),
});

// the stats page's SQL API, its answers kept in this process for five minutes, made once
let remembered: AskAnalytics | null | undefined;

export const statsQueries = (): StatsQueries => {
  if (remembered === undefined) { const ask = counting(); remembered = ask && remembering(ask, Date.now); }
  return {
    page: async (userId) => {
      const page = await getPageByUser(database(), userId);
      if (!page) return null;
      const published = await publishedPage(database(), page);
      return { id: page.id, handle: page.handle, live: published.status === "published" ? published.page : null };
    },
    counted: (first, last) => daysCounted(database(), first, last),
    byDay: (pageId, from, to) => countsByDay(database(), pageId, from, to),
    by: (pageId, from, to, by, limit) => countsBy(database(), pageId, from, to, by, limit),
    ever: (pageId) => hasCounts(database(), pageId),
    ask: remembered,
    now: () => Date.now(),
  };
};
