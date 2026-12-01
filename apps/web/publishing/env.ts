// Publishing as this server process has it set up. Server code only: the server actions of
// publishing and of the address picker. Nothing a browser loads may import this file, or anything
// that does (test/boundary.test.ts holds the app to that): the keys and the token are here.

import "server-only";
import { readPublishConfig } from "./config.ts";
import { outsideOf, type Outside } from "./outside.ts";

let outside: Outside | null | undefined;

/**
 * Storage, the pointers and Safe Browsing as the environment sets them up, or null when it does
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
