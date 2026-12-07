// Publishing as this server process has it set up. Server code only: the server actions of
// publishing and of the address picker, and the nightly job's route. Nothing a browser loads may
// import this file, or anything that does (test/boundary.test.ts holds the app to that): the keys,
// the token and email's key are here.

import "server-only";
import { readEmailConfig, readPublishConfig } from "./config.ts";
import { mailerOf, outsideOf, type Mailer, type Outside } from "./outside.ts";

let outside: Outside | null | undefined;
let mailer: Mailer | undefined;

/**
 * Storage, the pointers and Web Risk as the environment sets them up, or null when it does
 * not. A configuration that is half there, or wrong, is said once in the server's log, by the
 * variables' names, and is no configuration: nothing is published, and nothing pretends to be.
 */
export function publishingOutside(): Outside | null {
  if (outside === undefined) {
    const setup = readPublishConfig(process.env);
    if (setup && !setup.ok) console.error(`publishing: not set up on this server: ${setup.problems.join("; ")}`);
    outside = setup?.ok ? outsideOf(setup.config) : null;
  }
  return outside;
}

/**
 * Email as the environment sets it up; with none, or a wrong one (said once in the server's log, by
 * the variables' names), what sends nothing and says so in the log.
 */
export function emailing(): Mailer {
  if (mailer === undefined) {
    const setup = readEmailConfig(process.env);
    if (setup && !setup.ok) console.error(`email: not set up on this server: ${setup.problems.join("; ")}`);
    mailer = mailerOf(setup?.ok ? setup.config : null);
  }
  return mailer;
}
