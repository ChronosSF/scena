// The plan an account is on (plan §10): what it may see of its page's counts (stats/read.ts,
// docs/adr/0019-stats-page.md). The one place that says it: until billing is built (items 20 to 23)
// every account is on Free, and billing changes this function, and nothing else, to read the
// account's subscription.
//
// Pro is built and tested now, so the checks and the screenshots need an account on it: the
// server's SCENA_PRO_ACCOUNTS names theirs, by email address, as tools/verify-web.ts and
// tools/design-shots.ts start the server they sign in to. Nothing a browser sends can name one (no
// query parameter, cookie or header is read here), and a deploy leaves the variable unset: the
// environment is the server's alone. Server code only (test/boundary.test.ts).

export type Plan = "free" | "pro";

/** The plan of the account signed in as `email`: Free, but for an address SCENA_PRO_ACCOUNTS names (comma-separated, whatever their case). */
export function planOf(account: { email: string }, env: Record<string, string | undefined> = process.env): Plan {
  const named = (env.SCENA_PRO_ACCOUNTS ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  return named.includes(account.email.toLowerCase()) ? "pro" : "free";
}
