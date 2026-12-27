// /admin to anyone but the admin, and how much of its two lists it shows (docs/adr/0016-abuse-controls.md,
// "What issue 116 adds"): the proxy's word on a request for an address that is not for whoever asks,
// the nightly job's among them, and the rewrites that word leads to (nothing-here.ts); how many of a
// list the address asks for, and the address that shows that many (app/admin/lists.ts). The two
// responses beside one another, whole, and the lists in a browser: tools/admin-list-checks.ts.
import { existsSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MOST, STEP, adminAt, shownOf } from "../app/admin/lists.ts";
import { NOT_FOR_THEM, rewrites } from "../nothing-here.ts";
import { proxy } from "../proxy.ts";

const who = vi.hoisted(() => ({ asked: 0, answer: {} as unknown }));
vi.mock("../auth/server.ts", () => ({ whoIsAsking: async () => { who.asked++; return who.answer; } }));
afterEach(() => { vi.unstubAllEnvs(); who.asked = 0; });

describe("an address that is not for whoever asks (proxy.ts, nothing-here.ts)", () => {
  /** What the proxy says of a request, as Next.js hands it on: its word on the address, and where it sends the request itself, which the response would name. */
  async function said(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
    const { headers } = await proxy(new NextRequest(`http://localhost:3100${path}`, init));
    return { word: headers.get(`x-middleware-request-${NOT_FOR_THEM}`), rewrite: headers.get("x-middleware-rewrite") };
  }
  const NOT_THEIRS = { word: "1", rewrite: null }, THEIRS = { word: null, rewrite: null };
  const account = (isAdmin: boolean) => ({ ok: true, account: { id: "x", profile: { isAdmin } } });

  test("/admin is the admin's alone: not signed out, not without the flag, not when it could not be told, whatever the method and the query", async () => {
    for (const answer of [{ ok: false, reason: "signed-out" }, { ok: false, reason: "unavailable" }, account(false)]) {
      who.answer = answer;
      for (const path of ["/admin", "/admin?days=7&down=40"]) for (const method of ["GET", "HEAD", "POST"]) expect(await said(path, { method }), `${JSON.stringify(answer)} ${method} ${path}`).toEqual(NOT_THEIRS);
    }
    who.answer = account(true);
    for (const method of ["GET", "POST"]) expect(await said("/admin", { method })).toEqual(THEIRS);
  });

  test("the nightly job's is its scheduler's alone, and asks nothing of the session", async () => {
    vi.stubEnv("CRON_SECRET", "made-up");
    expect(await said("/nightly")).toEqual(NOT_THEIRS);
    expect(await said("/nightly", { headers: { authorization: "Bearer other" } })).toEqual(NOT_THEIRS);
    expect(await said("/nightly", { method: "POST", headers: { authorization: "Bearer made-up" } })).toEqual(NOT_THEIRS);
    expect(await said("/nightly", { headers: { authorization: "Bearer made-up" } })).toEqual(THEIRS);
    expect(who.asked).toBe(0);
  });

  test("every other address is anyone's, and who asks is not asked", async () => {
    who.answer = { ok: false, reason: "signed-out" };
    for (const path of ["/", "/studio", "/account", "/admin/x", "/administer", "/no-such-page"]) expect(await said(path), path).toEqual(THEIRS);
    expect(who.asked).toBe(0);
  });

  test("the word is the proxy's alone: one a request arrives with is taken off, at an ordinary address and at the two for whom they are, and is no use to anyone else", async () => {
    vi.stubEnv("CRON_SECRET", "made-up");
    const theirs = { [NOT_FOR_THEM]: "1" };
    for (const path of ["/", "/studio", "/no-such-page"]) expect(await said(path, { headers: theirs }), path).toEqual(THEIRS);
    expect(await said("/nightly", { headers: { ...theirs, authorization: "Bearer made-up" } })).toEqual(THEIRS);
    who.answer = account(true);
    expect(await said("/admin", { headers: theirs })).toEqual(THEIRS);
    who.answer = account(false);
    expect(await said("/admin", { headers: { [NOT_FOR_THEM]: "0" } })).toEqual(NOT_THEIRS);
  });

  test("the word leads where an address no route answers leads: one address, none of the app's, with nothing of the way there in it; the build's files stay as they are", async () => {
    const { beforeFiles: [marked, ...others], fallback: [missing, ...more] } = await rewrites();
    expect([others, more]).toEqual([[], []]);
    expect(marked!.destination).toBe(missing!.destination);
    expect(existsSync(new URL(`../app${missing!.destination}`, import.meta.url))).toBe(false);
    expect(marked!.has).toEqual([{ type: "header", key: NOT_FOR_THEM, value: "1" }]);
    // a named parameter of a source would be in the page's data, and tell the two apart
    for (const { source } of [marked!, missing!]) expect(source).not.toMatch(/:/);
    const matches = (rule: { source: string }, path: string) => new RegExp(`^${rule.source}$`).test(path);
    expect(["/admin", "/", "/a/b", "/_next/static/x.js"].map((p) => matches(missing!, p))).toEqual([true, true, true, false]);
    // the word counts at the two addresses it is for alone: the proxy is not in front of every file
    expect(["/admin", "/nightly", "/", "/studio", "/admin/x", "/icon.svg", "/fonts/x.woff2"].map((p) => matches(marked!, p))).toEqual([true, true, false, false, false, false, false]);
  });

  test("/favicon.ico is the app's icon, by its own route, whoever asks: one rewrite with no condition, before the one to where nothing is; the drawing is in one file", async () => {
    const { beforeFiles, afterFiles } = await rewrites();
    expect(afterFiles).toEqual([{ source: "/favicon.ico", destination: "/icon.svg" }]);
    expect(beforeFiles.some(({ source }) => new RegExp(`^${source}$`).test("/favicon.ico"))).toBe(false);
    // a favicon.ico in app/ would answer first, and Next.js would name it in every page beside icon.svg
    expect(["icon.svg", "favicon.ico"].map((file) => existsSync(new URL(`../app/${file}`, import.meta.url)))).toEqual([true, false]);
  });
});

describe("how much of its lists /admin shows (app/admin/lists.ts)", () => {
  test("the number in the address: 20, 40, 60 and so on, and the nearest of them for any other; 20 for what is no number, the most there is for a huge one", () => {
    expect([STEP, MOST]).toEqual([20, 1000]);
    expect([undefined, "", "x", "NaN", "-40", "-1e99", "0", "9", "20", ["40", "60"], "20 rows"].map(shownOf)).toEqual(Array(11).fill(20));
    expect(["40", "60", "980", "1000"].map(shownOf)).toEqual([40, 60, 980, 1000]);
    expect(["29", "31", "49.9", "50", "990"].map(shownOf)).toEqual([20, 40, 40, 60, 1000]);
    expect(["1001", "1020", "99999999999999999999999", "1e308", "1e309", "Infinity"].map(shownOf)).toEqual(Array(6).fill(1000));
  });

  test("the address that shows that much: the range always, and a list only past its first twenty", () => {
    expect(adminAt({ days: 30, reports: 20, down: 20 })).toBe("/admin?days=30");
    expect(adminAt({ days: 7, reports: 20, down: 40 })).toBe("/admin?days=7&down=40");
    expect(adminAt({ days: 90, reports: 60, down: 40 })).toBe("/admin?days=90&reports=60&down=40");
  });
});
