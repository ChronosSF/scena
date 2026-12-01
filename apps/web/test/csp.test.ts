// The web app's Content Security Policy (csp.ts): what it lets run and load. The single-file
// build's policy (apps/studio/csp.ts) is held to the same list of sources by its own test, so
// the two allow the same things, but for Google Fonts, which that build alone names, without
// either app's test reading the other app. The policy as a browser enforces it is checked by
// tools/verify-web.ts.
import { describe, expect, test } from "vitest";
import { RUNTIME_SHA256 } from "@scena/renderer";
import { STUDIO_SOURCES } from "@scena/studio/policy";
import { newNonce, policyFor } from "../csp.ts";

const NONCE = "MDEyMzQ1Njc4OWFiY2RlZg==";
const directives = (policy: string) => Object.fromEntries(policy.split("; ").map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

describe("the policy", () => {
  const policy = policyFor({ nonce: NONCE, pageRuntimeSha256: RUNTIME_SHA256 });
  const d = directives(policy);

  test("names the scripts of a request by its nonce, the page runtime by hash, and allows nothing inline or evaluated", () => {
    expect(d["default-src"]).toEqual(["'none'"]);
    // this origin's script files, and nothing a running script adds from elsewhere or inline: no 'strict-dynamic'
    expect(d["script-src"]).toEqual([`'nonce-${NONCE}'`, "'self'", `'sha256-${RUNTIME_SHA256}'`]);
    expect(d["base-uri"]).toEqual(["'none'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    // 'unsafe-inline' is for styles only; nothing is evaluated, and no host is named at all
    expect(policy.match(/'unsafe-inline'/g)).toHaveLength(1);
    expect(d["style-src"]).toContain("'unsafe-inline'");
    expect(policy).not.toMatch(/strict-dynamic|unsafe-eval|unsafe-hashes|\*|https?:|google|gstatic/);
  });

  test("takes every typeface and stylesheet from this origin alone: Inter is this app's own file, as the curated faces are", () => {
    expect(d["font-src"]).toEqual(["'self'"]);
    expect(d["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  });

  test("lets a form post to this origin and nowhere else, Google and Supabase Auth included", () => {
    // sign-in's forms post here; the way to Google is a link, so no host of theirs is named
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(policy).not.toMatch(/supabase|google\.com|accounts\./);
  });

  test("only the dev server may evaluate, and nothing else changes there", () => {
    const dev = policyFor({ nonce: NONCE, pageRuntimeSha256: RUNTIME_SHA256, dev: true });
    expect(directives(dev)["script-src"]).toEqual([...d["script-src"]!, "'unsafe-eval'"]);
    expect(dev.replace(" 'unsafe-eval'", "")).toBe(policy);
  });

  test("loads what the studio needs, and this origin's own files, and no more", () => {
    for (const [name, sources] of Object.entries(STUDIO_SOURCES)) expect(d[name], name).toEqual(["'self'", ...sources]);
    // frame-ancestors is the one directive the single-file build's <meta> cannot carry
    expect(Object.keys(d)).toEqual(["default-src", "script-src", ...Object.keys(STUDIO_SOURCES), "base-uri", "form-action", "frame-ancestors"]);
  });

  test("refuses a nonce or a hash that could end the quotes it is written in", () => {
    for (const nonce of ["", "short", "abc' 'unsafe-inline", `${NONCE}; script-src *`, "has space in it at all ok"]) {
      expect(() => policyFor({ nonce, pageRuntimeSha256: RUNTIME_SHA256 }), nonce).toThrow(/nonce/);
    }
    expect(() => policyFor({ nonce: NONCE, pageRuntimeSha256: "x' *" })).toThrow(/hash/);
  });
});

describe("the nonce", () => {
  test("is 128 random bits in base64, new each time, and the policy accepts it", () => {
    const made = Array.from({ length: 200 }, newNonce);
    for (const n of made) {
      expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      expect(atob(n)).toHaveLength(16);
    }
    expect(new Set(made).size).toBe(made.length);
    expect(() => policyFor({ nonce: made[0]!, pageRuntimeSha256: RUNTIME_SHA256 })).not.toThrow();
  });
});
