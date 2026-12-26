// What `pnpm dev:stand-ins` gives `pnpm dev:web` (tools/stand-ins.ts, docs/adr/0030-stand-ins-by-hand.md):
// every variable the app reads for what the stand-ins stand in for, in a block of the env file that
// comes out again to the byte, never over a value of a person's; the mail as a person reads it; and a
// port that is taken said so. The Worker beside them, and a publish to it, are tools/verify-web.ts's.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { appEnv, envFileWith } from "../../../tools/stack.ts";
import { devEnv, inTheWay, withBlock, withoutBlock } from "../../../tools/stand-ins.ts";
import type { Env } from "../auth/config.ts";
import { readBillingConfig } from "../billing/config.ts";
import { nightlySecret, readCountingConfig, readDomainsConfig, readEmailConfig, readPublishConfig } from "../publishing/config.ts";
import { mailerOf } from "../publishing/outside.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
let stand: StandIns, vars: Record<string, string>;
beforeAll(async () => { stand = await startOutside(memoryStore().store); vars = devEnv(stand); });
afterAll(() => stand.close());

describe("the variables", () => {
  test("are every one that publishing, email, counting, domains, billing and the nightly job read, and set each of them up", () => {
    const read = new Set<string>();
    const env = new Proxy(vars, { get: (all, name) => { read.add(String(name)); return all[String(name)]; } }) as Env;
    for (const setUp of [readPublishConfig, readEmailConfig, readCountingConfig, readDomainsConfig, readBillingConfig]) expect(setUp(env), setUp.name).toMatchObject({ ok: true });
    expect(nightlySecret(env)!.length).toBeGreaterThanOrEqual(16);
    expect([...read].sort()).toEqual(Object.keys(vars).sort());
  });

  test("with the local stack's are every one .env.example has for the web app but Google's switch: a new one there is given here too, or this fails", () => {
    const stack = appEnv({ apiUrl: "", publishableKey: "", secretKey: "", dbUrl: "", mailUrl: "" });
    const documented = [...readFileSync(join(ROOT, ".env.example"), "utf8").matchAll(/^(?:# )?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]!).filter((name) => !name.startsWith("SUPABASE_AUTH_EXTERNAL_"));
    expect(documented.sort()).toEqual([...Object.keys(vars), ...Object.keys(stack), "SCENA_GOOGLE_SIGN_IN"].sort());
  });

  test("lead to this machine alone, and are no live key's", () => {
    for (const [name, value] of Object.entries(vars)) if (/^https?:/.test(value)) expect(new URL(value).hostname, name).toBe("127.0.0.1");
    expect(Object.keys(vars).filter((name) => name.endsWith("_URL"))).toHaveLength(5);
    expect(readBillingConfig(vars)).toMatchObject({ config: { live: false } });
  });
});

describe("the block in apps/web/.env.local", () => {
  // no file, an empty line, no line end at the end, Windows line ends, a byte that is not UTF-8 (as latin1 reads one), and the stack's own
  const FILES = ["", "\n", "A=1", "A=1\n", "# mine\r\nA=1\r\n", "A=\u00ff\n\n\n", envFileWith("MINE=kept\n", { SUPABASE_URL: "http://127.0.0.1:54421" })];

  test("is read as the variables, beside the file's own lines, and comes out again to the byte", () => {
    for (const file of FILES) {
      const during = withBlock(file, vars);
      expect(during.startsWith(file)).toBe(true);
      expect(parseEnv(during)).toEqual({ ...parseEnv(file), ...vars });
      expect(withoutBlock(during)).toBe(file);
      expect(withoutBlock(file)).toBe(file);
    }
  });

  test("takes the place of one a killed run left, and is still found once the stack's variables were written, or an editor changed the line ends", () => {
    for (const file of FILES) expect(withBlock(withBlock(file, { ...vars, CRON_SECRET: "of the run before" }), vars)).toBe(withBlock(file, vars));
    const stack = { SUPABASE_URL: "http://127.0.0.1:54421" };
    expect(withoutBlock(envFileWith(withBlock("MINE=kept\n", vars), stack))).toBe(envFileWith("MINE=kept\n", stack));
    expect(withoutBlock(withBlock("A=1\n", vars).replace(/\n/g, "\r\n"))).toBe("A=1\r\n");
  });

  test("is not written where a person has a value of their own: said by name and place, never by value; an empty one, as .env.example has them, is not in the way", () => {
    const names = Object.keys(vars);
    expect(inTheWay(names, { "this shell": { PATH: "/usr/bin" }, "the file": parseEnv(readFileSync(join(ROOT, ".env.example"), "utf8")) })).toEqual([]);
    const said = inTheWay(names, { "this shell": { SCENA_R2_BUCKET: "a-real-one", SCENA_SITE_URL: "https://app.example.com" }, "the file": parseEnv('export SCENA_RESEND_API_KEY="a real key"\nCRON_SECRET=another\nSCENA_KV_API_TOKEN=""\n') });
    expect(said).toEqual(["this shell sets SCENA_R2_BUCKET", "the file sets SCENA_RESEND_API_KEY, CRON_SECRET"]);
  });
});

describe("the stand-ins' server", () => {
  test("shows a person the mail, the newest first, as plain text whatever is in it, and counts that as no request of the app's", async () => {
    const read = async () => { const r = await fetch(`${stand.origin}/mail`); return { type: r.headers.get("content-type"), sniff: r.headers.get("x-content-type-options"), text: await r.text() }; };
    expect((await read()).text).toMatch(/^No mail yet/);
    const setup = readEmailConfig(vars);
    if (!setup?.ok) throw new Error("no email");
    const mailer = mailerOf(setup.config);
    await mailer.send({ to: "pia@example.com", subject: "The first", text: "Hello,\n\n<b>Pia</b>" });
    await mailer.send({ to: "ben@example.com", subject: "The second", text: "Hello again", headers: { "List-Unsubscribe": "<https://app.example.com/stop>" } });
    const seen = stand.seen.length, page = await read();
    expect(page).toEqual({
      type: "text/plain; charset=utf-8", sniff: "nosniff",
      text: `To: ben@example.com\nSubject: The second\nList-Unsubscribe: <https://app.example.com/stop>\n\nHello again\n\n${"-".repeat(72)}\n\nTo: pia@example.com\nSubject: The first\n\nHello,\n\n<b>Pia</b>\n`,
    });
    expect(stand.seen).toHaveLength(seen);
  });

  test("asked for a port that is taken, says so and starts nothing", async () => {
    const port = Number(new URL(stand.origin).port);
    await expect(startOutside(memoryStore().store, undefined, port)).rejects.toMatchObject({ code: "EADDRINUSE", port });
  });
});
