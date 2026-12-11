// The counts' queries as this server has them: the database's own (packages/db, stats.ts) and
// Analytics Engine's SQL API as counting is set up (publishing/env.ts), for the nightly job's third
// part (app/nightly/route.ts, stats/rollup.ts). Server code only. docs/adr/0018-nightly-rollup.md

import "server-only";
import { daysCounted, noteDayCounted, pagesCounted, setDayCounts } from "@scena/db";
import { database } from "../auth/db.ts";
import { counting } from "../publishing/env.ts";
import type { CountQueries } from "./rollup.ts";

export const countQueries = (): CountQueries => ({
  pages: () => pagesCounted(database()),
  counted: (first, last) => daysCounted(database(), first, last),
  set: (input) => setDayCounts(database(), input),
  done: (day) => noteDayCounted(database(), day),
  ask: counting(),
  now: () => Date.now(),
});
