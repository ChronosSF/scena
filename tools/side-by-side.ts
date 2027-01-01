// Runs a verify script's groups of checks side by side (docs/adr/0029-checks-side-by-side.md). Each
// group is the script run again in a process of its own, so it shares no browser, server, port,
// database or module with another, and the checks in it run in order, as they are written.
//
// A script calls sideBySide with its groups' names, the longest first, before it starts anything. In
// the process a person started, the call starts the groups, as many at once as the machine carries,
// passes on each line they write as it comes, with the group's name in it, says what came of them all
// and ends the process: it never returns there. In a group's process it returns which group it is.
//   node tools/verify-web.ts                   every group
//   node tools/verify-web.ts pipeline domains  those two, side by side
import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { createInterface } from "node:readline";
import { checks } from "./checks.ts";

type Check = ReturnType<typeof checks>["check"];

interface Options<Given> {
  /** What every group is given, found once, by the first process: it reaches a group as JSON, and is in no environment and no log. */
  given?: () => Promise<Given>;
  /** How many groups run at once: AT_ONCE, but where the script says fewer. */
  atOnce?: number;
  /** The groups, of the names given, whose answer turns on how busy the machine is: each runs when no other does, after the rest. */
  alone?: readonly string[];
  /** The checks about all the groups together, once they have ended, of what each gave at its end; left out when only some were asked for, or one did not reach its end. */
  after?: (gave: Record<string, unknown>, check: Check) => void;
}

interface Mine<Given> {
  group: string;
  given: Given;
  check: Check;
  /** Ends this group's process, with what `after` is to be given of it. */
  end: (gave?: unknown) => Promise<never>;
}

/**
 * A group waits far more than it works: for a save two seconds after the last key, for an email, for
 * what should not come. On Linux one keeps about a third of a processor busy, so two more of them than
 * there are processors run at once and leave half of each free, which keeps them steady.
 *
 * On Windows one keeps about one and a quarter busy, with what the system, the antivirus and Docker's
 * virtual machine do for it, and takes about a gigabyte: the same half left free is a third as many
 * groups as processors. On twelve, six at once left a page without a frame for longer than a check
 * allows, about once a run; four did not (docs/adr/0029-checks-side-by-side.md, "What a Windows machine showed").
 *
 * Ten at most on either, for the local stack's Postgres takes a hundred connections and each group of
 * the web checks uses about seven.
 *
 * SCENA_CHECKS_AT_ONCE sets the number for one run, over ten too; anything but a whole number from 1 on sets nothing.
 */
const set = Number(process.env.SCENA_CHECKS_AT_ONCE ?? "");
export const AT_ONCE = Number.isInteger(set) && set > 0 ? set
  : Math.min(10, process.platform === "win32" ? Math.max(1, Math.floor(availableParallelism() / 3)) : availableParallelism() + 2);

const GROUP = "SCENA_CHECKS_GROUP";

/** The address a script was given to check, if it was: the words that are none are groups' names. */
export const givenAddress = (): string | undefined => process.argv.slice(2).find((a) => /^(https?|file):/.test(a));

export async function sideBySide<Given = null>(names: readonly string[], { given, atOnce = AT_ONCE, alone = [], after }: Options<Given> = {}): Promise<Mine<Given>> {
  const mine = process.env[GROUP];
  if (mine !== undefined && process.send) {
    // the first process gone, however it went: this one goes too, and what it started with it
    process.on("disconnect", () => process.exit(1));
    const had = await new Promise<Given>((take) => process.once("message", (m) => take((m as { given: Given }).given)));
    const { check, failed } = checks();
    const end = (gave: unknown = null) => new Promise<never>(() => { process.send!({ gave }, () => process.exit(failed() ? 1 : 0)); });
    return { group: mine, given: had, check, end };
  }

  const address = givenAddress(), asked = process.argv.slice(2).filter((a) => a !== address), unknown = asked.filter((a) => !names.includes(a));
  if (unknown.length) {
    console.error(`There is no group of checks called ${unknown.join(", ")}. They are: ${names.join(", ")}.`);
    process.exit(1);
  }
  const chosen = names.filter((n) => !asked.length || asked.includes(n));
  const handed = { given: given ? await given() : null };

  const counts = { PASS: 0, FAIL: 0, SKIP: 0, NOTE: 0 }, failures: string[] = [];
  /** A line of a group's, passed on with its name after the word it begins with, and counted by it. */
  const say = (name: string, line: string) => {
    const [, word, rest] = /^(PASS|FAIL|SKIP|NOTE) {2}(.*)$/.exec(line) ?? [];
    const as = word ? `${word}  [${name}] ${rest}` : line.trim() ? `      [${name}] ${line}` : "";
    if (as) console.log(as);
    if (!word) return;
    counts[word as keyof typeof counts]++;
    if (word === "FAIL") failures.push(as);
  };

  const gave: Record<string, unknown> = {}, took: { name: string; seconds: number; checks: number }[] = [];
  const run = (name: string) => new Promise<void>((done) => {
    const from = Date.now();
    let checked = 0, failed = 0;
    const child = fork(process.argv[1]!, address ? [address] : [], { env: { ...process.env, [GROUP]: name }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    for (const stream of [child.stdout!, child.stderr!]) {
      createInterface({ input: stream }).on("line", (line) => {
        if (/^(PASS|FAIL) {2}/.test(line)) checked++;
        if (line.startsWith("FAIL  ")) failed++;
        say(name, line);
      });
    }
    child.on("message", (m) => { gave[name] = (m as { gave: unknown }).gave; });
    child.send(handed);
    // "close", not "exit": it comes once its last words have been read as well
    child.on("close", (code, signal) => {
      // a group that threw, or was stopped, has checks that never ran, whatever those before them said
      if (!(name in gave)) say(name, `FAIL  this group did not reach its end: its process ${signal ? `was stopped by ${signal}` : `exited with code ${code}`}`);
      else if (code !== 0 && !failed) say(name, `FAIL  this group's process exited with code ${code}, and no check of its said why`);
      took.push({ name, seconds: Math.round((Date.now() - from) / 1000), checks: checked });
      done();
    });
  });

  const started = Date.now(), together = chosen.filter((n) => !alone.includes(n)), lanes = Math.min(atOnce, together.length), next = together.values();
  await Promise.all(Array.from({ length: lanes }, async () => { for (const name of next) await run(name); }));
  for (const name of chosen.filter((n) => alone.includes(n))) await run(name);
  if (after && chosen.length === names.length && names.every((n) => n in gave)) {
    after(gave, (label, ok, detail = "") => say("all", `${ok ? "PASS" : "FAIL"}  ${label}${detail !== "" ? `  ${JSON.stringify(detail)}` : ""}`));
  }

  console.log(`\n${chosen.length} group(s), ${Math.max(1, lanes)} at once, in ${Math.round((Date.now() - started) / 1000)} s: ${counts.PASS} check(s) passed, ${counts.FAIL} failed, ${counts.SKIP} skipped`);
  console.log(took.sort((a, b) => b.seconds - a.seconds).map((t) => `  ${t.name} ${t.seconds} s, ${t.checks} check(s)`).join("\n"));
  // said again, so that the end of a long log says what failed
  console.log(counts.FAIL ? `\n${counts.FAIL} check(s) failed:\n${failures.join("\n")}` : `\nall checks passed${counts.SKIP ? `, but for ${counts.SKIP} skipped` : ""}`);
  process.exit(counts.FAIL ? 1 : 0);
}
