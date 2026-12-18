// Publishing as this server process has it set up, with email, counting and domains. Server code
// only: the server actions of publishing, of the address picker, of a report, of /admin and of a
// domain, the account page, the nightly job's route, and the emails a sign-in, a publish and the job
// send (gate/queries.ts, onboard/queries.ts). Nothing a browser loads may import this file,
// or anything that does (test/boundary.test.ts holds the app to that): the keys, the tokens and
// email's key are here.

import "server-only";
import { appOrigin } from "../auth/env.ts";
import { customHostnamesOf, type CustomHostnames } from "../domains/cloudflare.ts";
import { readCountingConfig, readDomainsConfig, readEmailConfig, readPublishConfig } from "./config.ts";
import { analyticsOf, mailerOf, outsideOf, type AskAnalytics, type Mailer, type Outside } from "./outside.ts";

let outside: Outside | null | undefined;
let email: { mailer: Mailer; founder: string | null; on: boolean } | undefined;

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
 * the variables' names), what sends nothing and says so in the log. And the founder's own address,
 * where replies go (config.ts, EmailConfig.replyTo), which a report is emailed to (reports.ts), or
 * null where email is not set up.
 */
function emailSetup(): { mailer: Mailer; founder: string | null; on: boolean } {
  if (email === undefined) {
    const setup = readEmailConfig(process.env);
    if (setup && !setup.ok) console.error(`email: not set up on this server: ${setup.problems.join("; ")}`);
    const config = setup?.ok ? setup.config : null;
    email = { mailer: mailerOf(config), founder: config?.replyTo ?? null, on: !!config };
  }
  return email;
}

export const emailing = (): Mailer => emailSetup().mailer;
export const founder = (): string | null => emailSetup().founder;

/**
 * The email service where it is set up, and the app's own origin, which an email's links lead back
 * to: for the emails that write that they went and carry such a link (the one question,
 * gate/question.ts; the emails of an account's first days, onboard/emails.ts), which must not write it
 * of an email that went nowhere. Without either, why not: none of them is sent, nor written as sent.
 */
export function emailingWithLinks(): { mail: Mailer; site: string } | { why: string } {
  const site = appOrigin();
  if (!emailSetup().on) return { why: "email is not set up on this server" };
  if (!site) return { why: "this server has no address of its own for the link (sign-in is not set up)" };
  return { mail: emailSetup().mailer, site };
}

let analytics: AskAnalytics | null | undefined;

/**
 * Analytics Engine's SQL API as the environment sets it up, for the nightly job's counts
 * (stats/rollup.ts), or null when it does not: a server that does not count. A configuration that is
 * wrong is said once in the server's log, by the variables' names, and counts nothing.
 */
export function counting(): AskAnalytics | null {
  if (analytics === undefined) {
    const setup = readCountingConfig(process.env);
    if (setup && !setup.ok) console.error(`counting: not set up on this server: ${setup.problems.join("; ")}`);
    analytics = setup?.ok ? analyticsOf(setup.config) : null;
  }
  return analytics;
}

let domains: { api: CustomHostnames; target: string } | null | undefined;

/**
 * Cloudflare's custom hostnames as the environment sets them up, with the name owners point their
 * record at (docs/adr/0023-domains.md, Decision 13), or null when it does not: a server where no
 * domain is connected, whose account page has no section for one. A configuration that is wrong is
 * said once in the server's log, by the variables' names, and is none.
 */
export function domainsSetUp(): { api: CustomHostnames; target: string } | null {
  if (domains === undefined) {
    const setup = readDomainsConfig(process.env);
    if (setup && !setup.ok) console.error(`domains: not set up on this server: ${setup.problems.join("; ")}`);
    domains = setup?.ok ? { api: customHostnamesOf(setup.config), target: setup.config.target } : null;
  }
  return domains;
}
