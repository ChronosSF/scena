// The publish pipeline (docs/adr/0014-publish-pipeline.md): its configuration (publishing/config.ts),
// the requests it sends to R2, KV and Web Risk (publishing/outside.ts) as local stand-ins that
// answer as the services are documented to receive them (tools/outside.ts), what stops a publish
// (publishing/rules.ts), the pointers it writes (publishing/edge.ts), and the pipeline itself
// (publishing/decide.ts), at each place it can stop: with an account of the test's own whose
// operations keep to @scena/db's (telling the edge inside, a throw undoing them), and, with
// DATABASE_URL, with @scena/db's own on Postgres. The HTML it uploads is held to a stored snapshot,
// as the renderer's pages are. The studio's part is in tools/pipeline-checks.ts.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { changeHandle, createPage, createUser, followAddress, followPlan, getPageByUser, heldHandle, noteSubscription, publicationOf, publishPage, publishVersionBefore, saveDraft, takePublishTurn, unpublishPage, ADDRESS_LIMIT, PUBLISH_LIMIT, subscriptionOf, type AtTheEdge, type Database, type Made, type Page, type TellEdge } from "@scena/db";
import { planOf } from "../account/plan.ts";
import { CARD_HEADERS, OBJECT_CACHE, SCRIPT_SHA256, cardKey, handleKey, pageFiles, pageKey, readPointer } from "@scena/edge/contract";
import { RUNTIME_SHA256, cardAlt, esc, pageWords, renderPage } from "@scena/renderer";
import { ADDRESS_PREFIX, HANDLE_HOLD_DAYS, LIMITS } from "@scena/scene";
import { DESK_SCENE, PIA_PAGE } from "@scena/scenes";
import { piaWithMore } from "@scena/scenes/testing";
import { migrate } from "../../../packages/db/src/migrate.ts";
import { createTestDatabase, DATABASE_URL, type TestDatabase } from "../../../packages/db/test/database.ts";
import { stored } from "../../../packages/renderer/test/stored.ts";
import { dataBlock, idsIn } from "../../../tools/checks.ts";
import { memoryStore, startOutside, type StandIns } from "../../../tools/outside.ts";
import { FONTS_DIR } from "../../../tools/typefaces.ts";
import { publishedOf } from "../publishing/answer.ts";
import { drawCard } from "../publishing/card.ts";
import { PUBLISH_VARIABLES, readPublishConfig } from "../publishing/config.ts";
import { LIVE_CARD_HEADERS, followAddressFor, followPlanFor, liveCardFor, publishFor, unpublishFor, versionBeforeFor, type PublishingQueries } from "../publishing/decide.ts";
import { addressClaim, type AddressQueries } from "../address/choose.ts";
import { publicUrl } from "../address/messages.ts";
import { pointersOf, teller } from "../publishing/edge.ts";
import { THREATS, WAIT_MS, outsideOf, type Outside } from "../publishing/outside.ts";
import { STOPPED, said } from "../publishing/messages.ts";
import { addressesToCheck, sceneOf, stopsOf } from "../publishing/rules.ts";
import { USER, clone } from "./stand-ins.ts";

const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const config = (env: Record<string, string>) => { const s = readPublishConfig(env); if (!s?.ok) throw new Error(JSON.stringify(s)); return s.config; };

let stand: StandIns, mem: ReturnType<typeof memoryStore>, outside: Outside;
beforeAll(async () => { mem = memoryStore(); stand = await startOutside(mem.store); outside = outsideOf(config(stand.env)); });
afterAll(async () => { await stand.close(); });
afterEach(() => {
  vi.restoreAllMocks();
  stand.fail.r2 = stand.fail.kv = stand.fail.webRisk = undefined;
  stand.unsafe.clear();
});
/** What KV was sent from the `from`th request on: each its method and its key. */
const toKv = (from: number) => stand.seen.slice(from).filter((s) => s.service === "kv").map((s) => `${s.method} ${decodeURIComponent(s.path.split("/").at(-1)!)}`);

describe("the configuration (publishing/config.ts)", () => {
  const all = Object.fromEntries(PUBLISH_VARIABLES.map((n) => [n, n === "SCENA_R2_BUCKET" ? "scena-files" : `${n.toLowerCase().replace(/_/g, "")}`]));
  test("none of it set: not set up; all of it: the services' own addresses, https", () => {
    expect(readPublishConfig({})).toBeNull();
    expect(readPublishConfig({ SCENA_R2_URL: "http://127.0.0.1:1" })).toBeNull();
    const c = config(all);
    expect([c.r2.url, c.kv.url, c.webRisk.url]).toEqual([
      `https://${all.SCENA_CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com/scena-files`,
      `https://api.cloudflare.com/client/v4/accounts/${all.SCENA_CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${all.SCENA_KV_NAMESPACE_ID}/values`,
      "https://webrisk.googleapis.com",
    ]);
  });
  test("half of it, an address that is not https off this machine, or an id with other characters: not set up, saying what is wrong by name and never a value", () => {
    const half = readPublishConfig({ SCENA_WEB_RISK_KEY: "AIza-secret" });
    expect(half).toEqual({ ok: false, problems: PUBLISH_VARIABLES.filter((n) => n !== "SCENA_WEB_RISK_KEY").map((n) => `${n} is not set`) });
    expect(readPublishConfig({ ...all, SCENA_R2_URL: "http://r2.example" })).toEqual({ ok: false, problems: ["SCENA_R2_URL must use https (plain http is accepted for this machine alone)"] });
    expect(readPublishConfig({ ...all, SCENA_WEB_RISK_URL: "https://user:pw@webrisk.example" })).toMatchObject({ ok: false });
    expect(readPublishConfig({ ...all, SCENA_CLOUDFLARE_ACCOUNT_ID: "a/../b" })).toEqual({ ok: false, problems: ["SCENA_CLOUDFLARE_ACCOUNT_ID has characters an id or a bucket name does not"] });
    expect(JSON.stringify(half)).not.toContain("AIza-secret");
    // this machine's stand-ins, by plain http
    expect(readPublishConfig({ ...all, SCENA_R2_URL: "http://127.0.0.1:4000/r2", SCENA_CLOUDFLARE_API_URL: "http://localhost:4000/client/v4" })).toMatchObject({ ok: true });
  });
});

describe("the wire (publishing/outside.ts), against stand-ins that answer as the services are documented to", () => {
  test("R2: a signed PutObject with the payload's hash, the immutable cache header, the type and the custom metadata; a key that has an object is never replaced", async () => {
    const key = `p/${randomUUID()}/${randomUUID()}.html`;
    expect(await outside.put(key, "<!DOCTYPE html><title>A</title>", "text/html; charset=utf-8", { [SCRIPT_SHA256]: RUNTIME_SHA256 })).toBe("written");
    const sent = stand.seen.at(-1)!;
    expect([sent.method, sent.path, sent.headers["if-none-match"], sent.headers["cache-control"], sent.headers["x-amz-content-sha256"], sent.headers[`x-amz-meta-${SCRIPT_SHA256}`]])
      .toEqual(["PUT", `/r2/scena-files/${key}`, "*", OBJECT_CACHE, sha256("<!DOCTYPE html><title>A</title>"), RUNTIME_SHA256]);
    expect(sent.headers.authorization).toMatch(new RegExp(`^AWS4-HMAC-SHA256 Credential=${stand.env.SCENA_R2_ACCESS_KEY_ID}/\\d{8}/auto/s3/aws4_request, SignedHeaders=[a-z0-9;-]*if-none-match[a-z0-9;-]*, Signature=[0-9a-f]{64}$`));
    expect(mem.files.get(key)).toMatchObject({ customMetadata: { [SCRIPT_SHA256]: RUNTIME_SHA256 }, httpMetadata: { contentType: "text/html; charset=utf-8", cacheControl: OBJECT_CACHE } });
    // again, with other bytes: R2 answers 412, and the object is as it was
    expect(await outside.put(key, "<!DOCTYPE html><title>B</title>", "text/html; charset=utf-8")).toBe("there");
    expect(mem.files.get(key)!.body.toString()).toBe("<!DOCTYPE html><title>A</title>");
  });

  test("R2: a request signed with another secret is refused, as is one that fails; neither error says the key, the secret or the address", async () => {
    const wrong = outsideOf(config({ ...stand.env, SCENA_R2_SECRET_ACCESS_KEY: "not-the-secret" }));
    const log: string[] = [];
    await wrong.put("p/x/y.html", "x", "text/html").catch((e: Error) => log.push(e.message));
    stand.fail.r2 = 503;
    await outside.put("p/x/z.html", "x", "text/html").catch((e: Error) => log.push(e.message));
    const closed = outsideOf(config({ ...stand.env, SCENA_R2_URL: "http://127.0.0.1:9/r2" }));
    await closed.put("p/x/z.html", "x", "text/html").catch((e: Error) => log.push(e.message));
    expect(log).toEqual(["R2 answered 403", "R2 answered 503", "R2 did not answer (TypeError)"]);
    for (const secret of [stand.env.SCENA_R2_SECRET_ACCESS_KEY, stand.env.SCENA_R2_ACCESS_KEY_ID, stand.origin]) expect(log.join(" ")).not.toContain(secret);
  });

  test("R2: a signed DeleteObject, done whether or not the key had an object; a signed ListObjectsV2 of a prefix, a thousand keys at most an answer, in their order; a failure, or an answer that is not a listing, throws", async () => {
    const page = randomUUID(), keys = Array.from({ length: 1002 }, (_, i) => `${pageFiles(page)}${String(i).padStart(4, "0")}.html`);
    for (const key of [...keys, pageKey(randomUUID(), randomUUID())]) mem.files.set(key, { body: Buffer.from("x"), customMetadata: {}, httpMetadata: {} });
    const listed = await outside.list(pageFiles(page));
    const sent = stand.seen.at(-1)!;
    expect([sent.method, sent.path, Object.fromEntries(new URLSearchParams(sent.query)), sent.headers["x-amz-content-sha256"]]).toEqual(["GET", "/r2/scena-files", { "list-type": "2", prefix: pageFiles(page) }, sha256("")]);
    expect(listed).toEqual(keys.slice(0, 1000));
    await outside.remove(keys[0]!);
    await outside.remove(keys[0]!);
    expect([stand.seen.at(-1)!.method, stand.seen.at(-1)!.path, mem.files.has(keys[0]!)]).toEqual(["DELETE", `/r2/scena-files/${keys[0]}`, false]);
    expect(await outside.list(`${pageFiles(page)}1`)).toEqual(keys.slice(1000));
    expect(await outside.list(pageFiles(randomUUID()))).toEqual([]);
    const log: string[] = [];
    await outsideOf(config({ ...stand.env, SCENA_R2_SECRET_ACCESS_KEY: "not-the-secret" })).list(pageFiles(page)).catch((e: Error) => log.push(e.message));
    stand.fail.r2 = 503;
    await outside.list(pageFiles(page)).catch((e: Error) => log.push(e.message));
    await outside.remove(keys[1]!).catch((e: Error) => log.push(e.message));
    stand.fail.r2 = undefined;
    // keys from another server are keys only under the prefix asked for; a 200 that is no listing is no answer
    const { createServer } = await import("node:http");
    const answers = [`<?xml version="1.0"?><ListBucketResult><Contents><Key>${pageFiles(page)}a.html</Key></Contents><Contents><Key>p/other/b.html</Key></Contents><Contents><Key>../${pageFiles(page)}c</Key></Contents></ListBucketResult>`, "<html>a sign-in page</html>"];
    const odd = createServer((_req, res) => { res.writeHead(200, { "Content-Type": "application/xml" }).end(answers.shift()); });
    await new Promise<void>((r) => odd.listen(0, "127.0.0.1", r));
    try {
      const there = outsideOf(config({ ...stand.env, SCENA_R2_URL: `http://127.0.0.1:${(odd.address() as { port: number }).port}/r2` }));
      expect(await there.list(pageFiles(page))).toEqual([`${pageFiles(page)}a.html`]);
      await there.list(pageFiles(page)).catch((e: Error) => log.push(e.message));
    } finally {
      odd.close();
    }
    expect(log).toEqual(["R2 answered 403", "R2 answered 503", "R2 answered 503", "R2 answered 200 with something that is not a listing"]);
    for (const key of keys) mem.files.delete(key);
  });

  test("R2: a signed GetObject (item 24): the object's bytes; a key with none, null, as R2 answers NoSuchKey; a failure, a wrong secret, a 404 that is not NoSuchKey, or no answer within R2's few seconds (WAIT_MS) throws, saying neither the key, the secret nor the address", async () => {
    const key = cardKey(randomUUID(), randomUUID()), bytes = Buffer.from(await drawCard(DESK_SCENE, PIA_PAGE, FONTS_DIR));
    mem.files.set(key, { body: bytes, customMetadata: {}, httpMetadata: { contentType: "image/png", cacheControl: OBJECT_CACHE } });
    const got = await outside.get(key);
    const sent = stand.seen.at(-1)!;
    expect([sent.method, sent.path, sent.query, sent.body, sent.headers["x-amz-content-sha256"]]).toEqual(["GET", `/r2/scena-files/${key}`, "", "", sha256("")]);
    expect(sent.headers.authorization).toMatch(new RegExp(`^AWS4-HMAC-SHA256 Credential=${stand.env.SCENA_R2_ACCESS_KEY_ID}/\\d{8}/auto/s3/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$`));
    expect(!!got && Buffer.from(got).equals(bytes)).toBe(true);
    expect(await outside.get(cardKey(randomUUID(), randomUUID()))).toBeNull();
    const log: string[] = [];
    const fails = (o: Outside, k = key) => o.get(k).then(() => log.push("answered"), (e: Error) => log.push(e.message));
    await fails(outsideOf(config({ ...stand.env, SCENA_R2_SECRET_ACCESS_KEY: "not-the-secret" })));
    await fails(outsideOf(config({ ...stand.env, SCENA_R2_BUCKET: "another-bucket" })));
    stand.fail.r2 = 503;
    await fails(outside);
    // no answer: given up on after R2's own few seconds, as every request to it is (here a twentieth of a second, for the test's sake)
    stand.fail.r2 = "hang";
    const timeout = AbortSignal.timeout.bind(AbortSignal), waits: number[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { waits.push(ms); return timeout(50); });
    await fails(outside);
    expect(waits).toEqual([WAIT_MS.r2]);
    expect(log).toEqual(["R2 answered 403", "R2 answered 404", "R2 answered 503", "R2 did not answer (TimeoutError)"]);
    for (const secret of [stand.env.SCENA_R2_SECRET_ACCESS_KEY, stand.env.SCENA_R2_ACCESS_KEY_ID, stand.origin, key]) expect(log.join(" ")).not.toContain(secret);
    mem.files.delete(key);
  });

  test("KV: a PUT of the pointer's JSON under its key, with the token; a wrong token, or a failure, throws without saying it", async () => {
    await outside.point(handleKey("pia"), { pageId: randomUUID(), revisionId: null });
    const sent = stand.seen.at(-1)!;
    expect([sent.method, sent.path, sent.headers.authorization, sent.headers["content-type"]]).toEqual(["PUT",
      `/client/v4/accounts/${stand.env.SCENA_CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${stand.env.SCENA_KV_NAMESPACE_ID}/values/h%3Apia`, `Bearer ${stand.env.SCENA_KV_API_TOKEN}`, "application/octet-stream"]);
    expect(readPointer(JSON.parse(mem.pointers.get("h:pia")!))).toEqual(JSON.parse(sent.body));
    const log: string[] = [];
    await outsideOf(config({ ...stand.env, SCENA_KV_API_TOKEN: "not-the-token" })).point("h:pia", { movedTo: "pia", until: new Date().toISOString() }).catch((e: Error) => log.push(e.message));
    stand.fail.kv = 500;
    await outside.point("h:pia", { movedTo: "pia", until: new Date().toISOString() }).catch((e: Error) => log.push(e.message));
    expect(log).toEqual(["KV answered 403", "KV answered 500"]);
    expect(log.join(" ")).not.toContain(stand.env.SCENA_KV_API_TOKEN);
  });

  test("KV's one write a second for a key: a write, or a deletion, of a key written within the last second is refused, and goes through at the one time more it is sent, over a second later; another key waits for nothing", async () => {
    stand.fail.kv = "a-second";
    const [key, other] = [`h:${randomUUID()}`, `h:${randomUUID()}`], down = { pageId: randomUUID(), revisionId: null }, live = { ...down, revisionId: randomUUID() };
    const seen = stand.seen.length, timed = async (write: () => Promise<void>) => { const from = performance.now(); await write(); return performance.now() - from; };
    const first = await timed(() => outside.point(key, live)), another = await timed(() => outside.point(other, live));
    const again = await timed(() => outside.point(key, down));
    expect(JSON.parse(mem.pointers.get(key)!)).toEqual(down);
    const gone = await timed(() => outside.forget(key));
    expect(mem.pointers.has(key)).toBe(false);
    expect(toKv(seen)).toEqual([`PUT ${key}`, `PUT ${other}`, `PUT ${key}`, `PUT ${key}`, `DELETE ${key}`, `DELETE ${key}`]);
    // the stand-in takes a second by its own clock, so a wait any shorter is refused again
    expect([first < 1000, another < 1000, again > 1000 && again < 3000, gone > 1000 && gone < 3000], [first, another, again, gone].join()).toEqual([true, true, true, true]);
  }, 15_000);

  test("KV's refusal is tried again once, and no more; what is not that refusal, not at all: the account held back by the API, which says how long (Retry-After), and any other failure, each told as it was", async () => {
    const down = { pageId: randomUUID(), revisionId: null };
    for (const [failing, sent, says] of [[429, 2, "KV answered 429"], ["held-back", 1, "KV answered 429"], [500, 1, "KV answered 500"], [503, 1, "KV answered 503"], [403, 1, "KV answered 403"], ["after", 1, "KV answered 500"]] as const) {
      stand.fail.kv = failing;
      const seen = stand.seen.length;
      await expect(outside.point("h:pia", down), String(failing)).rejects.toThrow(says);
      expect(toKv(seen), String(failing)).toEqual(Array(sent).fill("PUT h:pia"));
    }
  }, 15_000);

  test("the wait and the second time are inside the time KV is given for one write, so that what waits on it (the page's row) waits no longer than before: refused, and then not answered, it gives up when that is over", async () => {
    stand.fail.kv = 429;
    const seen = stand.seen.length, from = performance.now(), write = outside.point("h:pia", { pageId: randomUUID(), revisionId: null });
    write.catch(() => {});
    while (toKv(seen).length < 1) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 200));
    stand.fail.kv = "hang";
    await expect(write).rejects.toThrow("KV did not answer (TimeoutError)");
    expect([toKv(seen).length, performance.now() - from < WAIT_MS.kv + 500]).toEqual([2, true]);
  }, 15_000);

  test("Web Risk: one GET to uris.search for each address, with no body, the key in its header and, in the query, the three lists and the address alone; a listed address comes back with its list, the rest with nothing", async () => {
    stand.unsafe.set("https://cheap-prints.example/win", "SOCIAL_ENGINEERING");
    stand.unsafe.set("https://free-fonts.example/setup.exe", "MALWARE");
    stand.unsafe.set("https://toolbar.example/", "UNWANTED_SOFTWARE");
    const asked = ["https://piamorandi.shop/prints?size=a4&frame=oak", "https://cheap-prints.example/win", "https://free-fonts.example/setup.exe", "https://toolbar.example/"];
    const before = stand.seen.length;
    expect(await outside.unsafe(asked)).toEqual(new Map([["https://cheap-prints.example/win", ["SOCIAL_ENGINEERING"]], ["https://free-fonts.example/setup.exe", ["MALWARE"]], ["https://toolbar.example/", ["UNWANTED_SOFTWARE"]]]));
    // exactly what is sent to Google, for each address: the lists and the address, encoded, in the query, and the key in its header; nothing of the person's
    const lists = "threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&threatTypes=UNWANTED_SOFTWARE";
    expect(stand.seen.slice(before).map((s) => [s.method, s.path, s.query, s.body, s.headers["x-goog-api-key"]]).sort()).toEqual([
      "https%3A%2F%2Fpiamorandi.shop%2Fprints%3Fsize%3Da4%26frame%3Doak", "https%3A%2F%2Fcheap-prints.example%2Fwin", "https%3A%2F%2Ffree-fonts.example%2Fsetup.exe", "https%3A%2F%2Ftoolbar.example%2F",
    ].map((uri) => ["GET", "/v1/uris:search", `?${lists}&uri=${uri}`, "", stand.env.SCENA_WEB_RISK_KEY]).sort());
    // the key is in no address
    expect(stand.seen.slice(before).some((s) => s.query.includes(stand.env.SCENA_WEB_RISK_KEY!))).toBe(false);
    expect(THREATS).toEqual(["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"]);
    const none = stand.seen.length;
    expect(await outside.unsafe([])).toEqual(new Map());
    expect(stand.seen.length).toBe(none);
  });

  test("Web Risk: a wrong key, a failure, an address it refuses among others, or no answer throws, and the error says neither the key nor the address", async () => {
    const log: string[] = [];
    await outsideOf(config({ ...stand.env, SCENA_WEB_RISK_KEY: "AIza-wrong" })).unsafe(["https://a.example"]).catch((e: Error) => log.push(e.message));
    // one of the page's addresses failing fails the check, the others answered or not
    await outside.unsafe(["https://a.example", ""]).catch((e: Error) => log.push(e.message));
    await outsideOf(config({ ...stand.env, SCENA_WEB_RISK_URL: "http://127.0.0.1:9" })).unsafe(["https://a.example"]).catch((e: Error) => log.push(e.message));
    stand.fail.webRisk = 503;
    await outside.unsafe(["https://a.example", "https://b.example"]).catch((e: Error) => log.push(e.message));
    expect(log).toEqual(["Web Risk answered 400", "Web Risk answered 400", "Web Risk did not answer (TypeError)", "Web Risk answered 503"]);
    expect(log.join(" ")).not.toMatch(/AIza|key=|a\.example|127\.0\.0\.1/);
  });
});

describe("what stops a publish (publishing/rules.ts)", () => {
  const page = () => clone(PIA_PAGE);
  test("every link the page shows has a title and an address; a link turned off needs neither; the rows name the link as the person knows it", () => {
    expect(stopsOf(page())).toEqual([]);
    const p = page();
    p.links.shop!.url = "";
    p.links.portfolio!.title = " ";
    p.links.newsletter = { ...p.links.newsletter!, enabled: false, url: "", title: "" };
    expect(stopsOf(p)).toEqual([
      { kind: "no-title", slot: "portfolio", name: "Sketchbook" },
      { kind: "no-address", slot: "shop", name: "Framed print" },
    ]);
    // a slot the page has no link for yet shows the slot's own wording, and has no address
    delete p.links.social;
    expect(stopsOf(p)).toContainEqual({ kind: "no-address", slot: "social", name: "Pencil cup" });
  });
  test("a link not placed (docs/adr/0028-switching-scene.md) is held to all of it, as a link a visitor can follow: its rows name it, by the id its own form opens by; one that is off, or with the plain list off, stops nothing", () => {
    const p = piaWithMore();
    expect(stopsOf(p)).toEqual([]);
    expect(addressesToCheck(p).slice(-2)).toEqual(["https://zines.example/pia", "https://murals.example/pia"]);
    p.notPlaced![0]!.url = p.notPlaced![2]!.url = "";
    p.notPlaced![1]!.description = "x".repeat(LIMITS.description + 1);
    const stops = stopsOf(p);
    expect(stops).toEqual([{ kind: "no-address", slot: "shop-2", name: "Zines" },
      { kind: "rule", slot: "murals", name: "Murals", problem: `notPlaced[1].description: ${LIMITS.description + 1} characters, the limit is ${LIMITS.description}` }]);
    expect(stops.map(STOPPED.row)).toEqual([{ name: "Zines", text: " has no address to open." }, { name: "Murals", text: ` description: ${LIMITS.description + 1} characters, the limit is ${LIMITS.description}.` }]);
    p.notPlaced![1]!.description = "";
    p.fallbackList.show = false;
    expect(stopsOf(p)).toEqual([]);
    // a rule broken by one the page does not show (the list off, or the link off) names it as the studio does too: its title, or what it is for, never its id
    p.notPlaced![0]!.description = p.notPlaced![2]!.description = "x".repeat(LIMITS.description + 1);
    p.notPlaced![2]!.title = "";
    expect(stopsOf(p).map((s) => [s.slot, s.name])).toEqual([["shop-2", "Zines"], ["talks", "Contact"]]);
    p.fallbackList.show = true;
    p.notPlaced![0]!.title = " ";
    expect(stopsOf(p).map((s) => [s.kind, s.name])).toEqual([["no-title", "Shop"], ["no-address", "Shop"], ["rule", "Shop"], ["rule", "Contact"]]);
  });
  test("texts are held to the limits the scene package has: a rule broken names the link it is about, in the validator's words", () => {
    const p = page();
    p.links.shop!.description = "x".repeat(LIMITS.description + 1);
    p.profile.bio = "y".repeat(LIMITS.bio + 1);
    expect(stopsOf(p)).toEqual([
      { kind: "rule", slot: null, name: null, problem: `profile.bio: ${LIMITS.bio + 1} characters, the limit is ${LIMITS.bio}` },
      { kind: "rule", slot: "shop", name: "Framed print", problem: `links["shop"].description: ${LIMITS.description + 1} characters, the limit is ${LIMITS.description}` },
    ]);
    expect(STOPPED.row(stopsOf(p)[1]!)).toEqual({ name: "Framed print", text: ` description: ${LIMITS.description + 1} characters, the limit is ${LIMITS.description}.` });
  });
  test("Web Risk is asked about the web addresses the page's links open, each once: not an email address, nor a link turned off", () => {
    const p = page();
    p.links.social!.url = p.links.portfolio!.url;
    p.links.shop = { ...p.links.shop!, enabled: false };
    expect(addressesToCheck(p)).toEqual(["https://www.behance.net/piamorandi", "https://piamorandi.substack.com"]);
  });
  test("the addresses asked about are the web addresses the published page opens: its anchors and the links its script opens", () => {
    const changes: ((p: ReturnType<typeof page>) => void)[] = [
      () => {},
      (p) => { p.links.shop!.enabled = false; },
      (p) => { p.links.shop!.url = "http://plain.example/shop"; },
      (p) => { p.links.shop!.url = "  HTTPS://CAPS.example/a?b=1&c=2  "; },
      (p) => { delete p.links.social; },
      (p) => { p.links.ghost = { ...p.links.shop!, url: "https://ghost.example/" }; },
      // links not placed: asked about while the plain list shows them, and only then; one that is off, not
      (p) => { p.notPlaced = piaWithMore().notPlaced; },
      (p) => { p.notPlaced = piaWithMore().notPlaced; p.fallbackList.show = false; },
    ];
    for (const change of changes) {
      // the badge's link is Scena's own
      const p = page(); p.badge = false; change(p);
      const html = renderPage(DESK_SCENE, p, { fonts: "/fonts/" }).html;
      const opened = new Set([...html.matchAll(/\bhref="(https?:[^"]*)"/gi)].map((m) => m[1]!.replaceAll("&amp;", "&")));
      const data = JSON.parse(dataBlock(html)) as { links: Record<string, { u: string }> };
      for (const l of Object.values(data.links)) if (/^https?:/i.test(l.u)) opened.add(l.u);
      expect(addressesToCheck(p).toSorted()).toEqual([...opened].toSorted());
    }
  });
  test("the dialog's words: how many links, and whether it is Google's list", () => {
    const shop = { kind: "no-address", slot: "shop", name: "Shop" } as const, third = { kind: "no-title", slot: "x", name: "The third drawing" } as const;
    const unsafe = { kind: "unsafe", slot: "shop", name: "Shop", url: "https://cheap-prints.example/win" } as const;
    expect([STOPPED.lead([shop, third]), STOPPED.lead([unsafe]), STOPPED.lead([shop])]).toEqual(["Two links need something first. Nothing was published.",
      "One link leads somewhere Google lists as unsafe. Nothing was published.", "One link needs something first. Nothing was published."]);
    expect([STOPPED.row(shop), STOPPED.row(third), STOPPED.row(unsafe)]).toEqual([{ name: "Shop", text: " has no address to open." }, { name: "The third drawing", text: " has no title." },
      { name: "Shop", text: " opens cheap-prints.example/win, which Google lists as unsafe. Change or remove it." }]);
  });
  test("Google's advisory: its words, to the letter, said under the rows when one of them is a link on Google's list, and not otherwise", () => {
    expect(STOPPED.advisory).toBe("Google cannot guarantee that its list is complete and free of errors: some risky sites may not be on it, and some safe sites may be listed in error.");
    const shop = { kind: "no-address", slot: "shop", name: "Shop" } as const, untitled = { kind: "no-title", slot: "x", name: "The third drawing" } as const;
    const rule = { kind: "rule", slot: null, name: null, problem: "profile.bio: 161 characters, the limit is 160" } as const;
    const unsafe = { kind: "unsafe", slot: "shop", name: "Shop", url: "https://cheap-prints.example/win" } as const;
    const other = { ...unsafe, slot: "portfolio", name: "Portfolio", url: "https://free-fonts.example/setup.exe" };
    expect([[unsafe], [unsafe, other], [shop, unsafe], [shop], [untitled], [rule], [shop, untitled, rule], []].map((stops) => STOPPED.advised(stops))).toEqual([true, true, true, false, false, false, false, false]);
  });
});

describe("the pointers (publishing/edge.ts)", () => {
  const page = (over: Partial<AtTheEdge>): AtTheEdge => ({ id: randomUUID(), handle: "pia", previousHandle: null, handleChangedAt: null, domain: null, status: "published", publishedRevisionId: null, ...over });
  test("a page's own domain (item 22): from the moment it is connected, the same pointer as its address, published, unpublished or taken down (unpublished with why), the version before; none once it is let go, nor for a page never published", () => {
    const rev = randomUUID(), before = randomUUID();
    const p = page({ publishedRevisionId: rev, domain: "links.piamorandi.it" });
    expect(pointersOf(p, new Date())).toEqual([["h:pia", { pageId: p.id, revisionId: rev }], ["d:links.piamorandi.it", { pageId: p.id, revisionId: rev }]]);
    expect(pointersOf({ ...p, publishedRevisionId: before }, new Date())).toEqual([["h:pia", { pageId: p.id, revisionId: before }], ["d:links.piamorandi.it", { pageId: p.id, revisionId: before }]]);
    // unpublished, or taken down (the row as revisions.ts writes it then): the domain says what the address says, "Nothing here yet"
    expect(pointersOf({ ...p, status: "unpublished", publishedRevisionId: null }, new Date())).toEqual([["h:pia", { pageId: p.id, revisionId: null }], ["d:links.piamorandi.it", { pageId: p.id, revisionId: null }]]);
    // with an address it left, the domain still shows the page, never the way on
    const moved = pointersOf({ ...p, previousHandle: "pia-old", handleChangedAt: new Date() }, new Date());
    expect(moved.map(([key]) => key)).toEqual(["h:pia", "h:pia-old", "d:links.piamorandi.it"]);
    expect(moved.find(([key]) => key === "d:links.piamorandi.it")?.[1]).toEqual({ pageId: p.id, revisionId: rev });
    // let go: no pointer of it (whatever let it go forgets the one there was); never published: none at all
    expect(pointersOf({ ...p, domain: null }, new Date()).map(([key]) => key)).toEqual(["h:pia"]);
    expect(pointersOf({ ...p, status: "draft", publishedRevisionId: null }, new Date())).toEqual([]);
    for (const [, pointer] of pointersOf(p, new Date())) expect(readPointer(pointer)).toEqual(pointer);
  });
  test("published, taken down, a page that left an address, one never published, and one with no address", () => {
    const rev = randomUUID(), changed = new Date(), until = new Date(changed.getTime() + HANDLE_HOLD_DAYS * 86_400_000);
    const p = page({ publishedRevisionId: rev, previousHandle: "pia-old", handleChangedAt: changed });
    expect(pointersOf(p, new Date())).toEqual([["h:pia", { pageId: p.id, revisionId: rev }], ["h:pia-old", { movedTo: "pia", until: until.toISOString() }]]);
    expect(pointersOf(page({ id: p.id, status: "unpublished" }), new Date())).toEqual([["h:pia", { pageId: p.id, revisionId: null }]]);
    // never published: no pointer, for its address nor for the one it left
    expect(pointersOf({ ...p, status: "draft", publishedRevisionId: null }, new Date())).toEqual([]);
    // the hold over, the address it left is no longer its to point
    expect(pointersOf(p, new Date(until.getTime() + 1))).toHaveLength(1);
    expect(pointersOf(page({ handle: null }), new Date())).toEqual([]);
    // each is a pointer the Worker reads as one
    for (const [, pointer] of pointersOf(p, new Date())) expect(readPointer(pointer)).toEqual(pointer);
    expect(heldHandle(p, new Date())?.until).toEqual(until);
  });
  test("a page never published: telling the edge asks nothing of KV, so that KV failing fails nothing", async () => {
    stand.fail.kv = 500;
    const seen = stand.seen.length;
    await teller(outside)(page({ status: "draft", previousHandle: "pia-old", handleChangedAt: new Date() }));
    expect(stand.seen.length).toBe(seen);
    await expect(teller(outside)(page({ status: "unpublished" }))).rejects.toThrow("KV answered 500");
  });
  test("the Worker answers at the host of the addresses the app gives: its configuration's PUBLIC_HOST is publicUrl's (ADDRESS_PREFIX)", () => {
    // wrangler.jsonc: JSON with comments on lines of their own
    const text = readFileSync(new URL("../../edge/wrangler.jsonc", import.meta.url), "utf8");
    const worker = JSON.parse(text.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")) as { vars: { PUBLIC_HOST: string } };
    expect(publicUrl("pia")).toBe(`https://${worker.vars.PUBLIC_HOST}/pia`);
  });
});

/**
 * An account of the test's own, with one page, whose operations keep to @scena/db's: a refusal
 * when the draft moved on or the page has no address; nothing written, the edge told again, when
 * the draft at the page's own address with the badge it is given is live; a revision written whole
 * from `made`, as that document; the edge told inside, before the change counts, so that a throw
 * from it undoes the change. One at a time, as the page's lock.
 */
let accounts = 0;
function account(start: Partial<Page> = {}) {
  // an address of its own, as the edge's pointers are by address, which its draft carries, as the database writes it into every draft it keeps
  const handle = start.handle === undefined ? `pia-${++accounts}` : start.handle;
  const page: Page = { id: randomUUID(), userId: USER, handle, previousHandle: null, handleChangedAt: null, draft: { ...clone(PIA_PAGE), handle: handle ?? PIA_PAGE.handle }, draftRevision: 3,
    status: "draft", publishedRevisionId: null, takenDown: null, domain: null, createdAt: new Date(0), updatedAt: new Date(0), ...start };
  const revisions: { id: string; number: number; document: Page["draft"]; htmlSha256: string; at: Date }[] = [];
  const asked: string[] = [];
  let lock = Promise.resolve();
  const alone = <T>(fn: () => Promise<T>): Promise<T> => { const run = lock.then(fn); lock = run.then(() => {}, () => {}); return run; };
  const publication = () => {
    const i = revisions.findIndex((r) => r.id === page.publishedRevisionId), live = revisions[i];
    return { status: page.status, live: live ? { id: live.id, number: live.number, work: live.number, sceneId: "desk", sceneVersion: "1.0.0", document: live.document, publishedAt: live.at, publishedBy: USER, htmlSha256: live.htmlSha256, card: live.id } : null,
      before: i > 0 ? { id: revisions[i - 1]!.id, number: revisions[i - 1]!.number, publishedAt: revisions[i - 1]!.at } : null, takenDown: null, domain: null };
  };
  const ok = (changed: boolean) => ({ ok: true as const, changed, publication: publication() });
  /** The change happens on a copy, and counts once the edge has been told. */
  const commit = async (change: Partial<Page>, tell: TellEdge) => { await tell({ ...page, ...change }); Object.assign(page, change); };
  const q: PublishingQueries = {
    who: async () => ({ ok: true, account: { id: USER, emailVerified: true } }),
    pageOf: async () => ({ ...page }),
    published: async () => publishedOf(publication()),
    publish: (input, tell) => alone(async () => {
      asked.push("publish");
      if (input.revision !== page.draftRevision) return { ok: false, reason: "moved", problems: ["moved"] };
      if (page.handle === null) return { ok: false, reason: "no-address", problems: ["no address"] };
      const live = revisions.find((r) => r.id === page.publishedRevisionId), document = { ...page.draft, handle: page.handle, badge: input.badge };
      if (live && JSON.stringify(live.document) === JSON.stringify(document)) { await tell(page); return ok(false); }
      if (!input.made) throw new Error("no revision of it was made ready");
      const made: Made = input.made;
      await commit({ publishedRevisionId: made.id, status: "published" }, tell);
      revisions.push({ id: made.id, number: revisions.length + 1, document: clone(document), htmlSha256: made.htmlSha256, at: new Date() });
      return ok(true);
    }),
    unpublish: (_input, tell) => alone(async () => {
      if (page.publishedRevisionId === null) { await tell(page); return ok(false); }
      await commit({ publishedRevisionId: null, status: "unpublished" }, tell);
      return ok(true);
    }),
    before: (input, tell) => alone(async () => {
      const i = revisions.findIndex((r) => r.id === page.publishedRevisionId);
      if (page.publishedRevisionId !== input.from) return { ok: false, reason: "moved", problems: ["moved"] };
      if (i < 1) return { ok: false, reason: "no-earlier", problems: ["no earlier"] };
      await commit({ publishedRevisionId: revisions[i - 1]!.id }, tell);
      return ok(true);
    }),
    // its page never changes address, so it is always live at it: nothing to render, the edge told again
    follow: (_input, tell) => alone(async () => { await tell(page); return ok(false); }),
    followPlan: async () => { throw new Error("the badge was given back, which nothing here does"); },
    plan: async () => "free",
    notePublished: async () => { asked.push("notePublished"); return 1; },
    firstPublished: () => {},
    turn: async () => { asked.push("turn"); return true; },
    outside,
    card: async (scene, document) => { asked.push("card"); return drawCard(scene, document, FONTS_DIR); },
  };
  /** The pointer the edge has for the page's address now. */
  const pointer = () => { const v = mem.pointers.get(handleKey(page.handle!)); return v ? JSON.parse(v) : null; };
  return { page, revisions, asked, q, pointer };
}

describe("the publish pipeline (publishing/decide.ts), at each place it can stop", () => {
  const sent = (a: ReturnType<typeof account>) => ({ revision: a.page.draftRevision });
  const keysFor = (a: ReturnType<typeof account>) => [...mem.files.keys()].filter((k) => k.startsWith(`p/${a.page.id}/`));
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

  // The time is the pipeline's own with local stand-ins (rendering, drawing, hashing, the requests and
  // the account), held to three seconds as the best of three whole publishes, each the first of an
  // account of its own, start to end: a run slowed by other work beside it (the rest of the suite, a
  // CI runner's neighbours) does not decide it, and a pipeline that is slow every time still fails.
  test("a publish: checked, its links asked about, rendered with the typefaces at /fonts/, its link preview image named and the ids of the page and the new revision for its beacons, the image drawn, both uploaded under that revision, the page with its script's hash, written whole, and the pointer told; within three seconds, the best of three accounts' publishes", async () => {
    const timed = async (x: ReturnType<typeof account>) => {
      const started = performance.now();
      const answer = await publishFor(x.q, sent(x));
      return { answer, took: performance.now() - started };
    };
    const a = account();
    const { answer, took } = await timed(a);
    expect(answer).toMatchObject({ ok: true, changed: true, published: { status: "published" } });
    const [rev] = a.revisions;
    const key = pageKey(a.page.id, rev!.id), image = cardKey(a.page.id, rev!.id);
    expect(keysFor(a).toSorted()).toEqual([key, image].toSorted());
    const html = mem.files.get(key)!.body.toString(), published = { ...PIA_PAGE, handle: a.page.handle!, badge: true };
    // the image's address: the page's own on the public host, by the revision
    const address = `https://${ADDRESS_PREFIX}${a.page.handle}/${rev!.id}.png`;
    expect(html).toBe(renderPage(DESK_SCENE, published, { fonts: "/fonts/", card: address, ids: { page: a.page.id, revision: rev!.id } }).html);
    expect(html).toContain(`<meta property="og:image" content="${address}">`);
    // the ids its beacons carry: the page's, and the revision's it is stored under, which the pointer names
    expect(idsIn(html)).toEqual([a.page.id, rev!.id]);
    expect(rev!.htmlSha256).toBe(sha256(html));
    expect(mem.files.get(key)!.customMetadata).toEqual({ [SCRIPT_SHA256]: RUNTIME_SHA256 });
    // the image: the page as published drawn, stored as a PNG and kept a year, as every object is
    const png = mem.files.get(image)!;
    expect(png.body.equals(Buffer.from(await drawCard(DESK_SCENE, published, FONTS_DIR)))).toBe(true);
    expect([png.httpMetadata, png.customMetadata]).toEqual([{ contentType: CARD_HEADERS["Content-Type"], cacheControl: OBJECT_CACHE }, {}]);
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: rev!.id });
    expect(a.asked).toEqual(["turn", "card", "publish", "notePublished"]);
    // the order on the wire: Web Risk, once for each web address its links open, then R2, the image and the page at once, then KV
    const addresses = addressesToCheck(PIA_PAGE);
    expect(stand.seen.slice(-addresses.length - 3).map((s) => s.service)).toEqual([...addresses.map(() => "web-risk"), "r2", "r2", "kv"]);
    const times = [took];
    for (const other of [account(), account()]) {
      const next = await timed(other);
      expect(next.answer).toMatchObject({ ok: true, changed: true, published: { status: "published" } });
      times.push(next.took);
    }
    expect(Math.min(...times), times.map((t) => Math.round(t)).join(", ")).toBeLessThan(3000);
  }, 30_000);

  test("a publish whose link preview image cannot be made is not published: nothing uploaded, nothing written, no pointer; the next publish goes through", async () => {
    const log = quiet();
    const a = account();
    expect(await publishFor({ ...a.q, card: async () => { throw new Error("resvg could not parse the SVG"); } }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect([keysFor(a), a.revisions.length, a.pointer()]).toEqual([[], 0, null]);
    expect(String(log.mock.calls[0]?.[0])).toBe("publishing: the page could not be published: the link preview image could not be made: resvg could not parse the SVG");
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
  });

  test("the image's upload fails while the page's goes, or the other way: not published, nothing written, no pointer, and what went up removed again; the next publish goes through", async () => {
    const log = quiet();
    for (const failing of [".png", ".html"]) {
      const a = account();
      const half: Outside = { ...outside, put: async (k, ...rest) => { if (k.endsWith(failing)) throw new Error("R2 answered 503"); return outside.put(k, ...rest); } };
      const seen = stand.seen.length;
      expect(await publishFor({ ...a.q, outside: half }, sent(a)), failing).toEqual({ ok: false, reason: "unavailable" });
      expect([a.revisions.length, a.pointer(), keysFor(a).length], failing).toEqual([0, null, 0]);
      expect(stand.seen.slice(seen).filter((s) => s.service === "r2").map((s) => s.method).sort(), failing).toEqual(["DELETE", "DELETE", "PUT"]);
      expect(await publishFor(a.q, sent(a)), failing).toMatchObject({ ok: true, changed: true });
      expect(keysFor(a).filter((k) => k.includes(a.revisions[0]!.id)), failing).toHaveLength(2);
    }
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the page could not be published: R2 answered 503", "publishing: the page could not be published: R2 answered 503"]);
  });

  test("a Free page is published with the badge whatever its draft says, the badge off, left out or not true or false, and whatever the request sends: the HTML uploaded links to the landing page with the page's address, the revision written carries it, the draft keeps its own; published again, nothing changes", async () => {
    const drafts: [string, (d: Page["draft"]) => void][] = [
      ["off", (d) => { d.badge = false; }],
      ["left out", (d) => { delete (d as Partial<Page["draft"]>).badge; }],
      ["not true or false", (d) => { (d as { badge: unknown }).badge = "no"; }],
      ["on", (d) => { d.badge = true; }],
    ];
    for (const [what, set] of drafts) {
      const a = account();
      set(a.page.draft);
      const kept = clone(a.page.draft);
      expect(await publishFor(a.q, { ...sent(a), badge: false, page: { badge: false } }), what).toMatchObject({ ok: true, changed: true });
      const [rev] = a.revisions;
      const html = mem.files.get(pageKey(a.page.id, rev!.id))!.body.toString();
      expect(/<p class="foot">.*<\/p>/.exec(html)?.[0], what).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${a.page.handle}">Made with Scena</a> · <a href="https://${ADDRESS_PREFIX}report/${a.page.handle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a></p>`);
      expect([rev!.document.badge, a.page.draft], what).toEqual([true, kept]);
      // published again: found live as it would be published, so nothing is asked of Google or R2
      const seen = stand.seen.length;
      const answer = await publishFor(a.q, sent(a));
      expect([answer.ok && answer.changed, a.revisions.length, stand.seen.slice(seen).map((s) => s.service)], what).toEqual([false, 1, ["kv"]]);
      // and what the tab is told is published carries it
      expect(answer.ok && answer.published.status === "published" && answer.published.page.badge, what).toBe(true);
    }
  });

  test("the badge's link carries the page's address as the server has it, not the handle its draft says; the revision written has that address too, and published again nothing is asked or uploaded", async () => {
    const a = account();
    a.page.draft.handle = "someone-else";
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
    const html = mem.files.get(pageKey(a.page.id, a.revisions[0]!.id))!.body.toString();
    expect([html.includes(`?from=${a.page.handle}"`), html.includes("someone-else"), a.revisions[0]!.document.handle]).toEqual([true, false, a.page.handle]);
    const seen = stand.seen.length;
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: false });
    expect([stand.seen.slice(seen).map((s) => s.service), a.revisions.length]).toEqual([["kv"], 1]);
  });

  test("snapshot: the HTML the publish function uploads, as stored, apart from the runtime and the random ids of the page and the revision", async () => {
    // the sample page's own address, so that the snapshot does not depend on the accounts made before it
    const a = account({ handle: PIA_PAGE.handle });
    await publishFor(a.q, sent(a));
    const id = a.revisions[0]!.id, html = stored(mem.files.get(pageKey(a.page.id, id))!.body.toString());
    // the revision's in its link preview image's address and in its runtime's data, the page's in its data alone
    expect([html.split(id).length, html.split(a.page.id).length]).toEqual([3, 2]);
    await expect(html.replaceAll(id, "<revision>").replace(a.page.id, "<page>")).toMatchFileSnapshot("./__snapshots__/published-pia.html");
  });

  test("not set up, signed out, not verified, the draft moved on, no address: refused before anything is asked outside or noted", async () => {
    for (const [over, page, reason] of [
      [{ outside: null }, {}, "not-set-up"],
      [{ who: async () => ({ ok: false, reason: "signed-out" }) }, {}, "signed-out"],
      [{ who: async () => ({ ok: true, account: { id: USER, emailVerified: false } }) }, {}, "unverified"],
      [{}, { draftRevision: 4 }, "moved"],
      [{}, { handle: null }, "no-address"],
    ] as const) {
      const a = account(page as Partial<Page>), seen = stand.seen.length;
      const answer = await publishFor({ ...a.q, ...(over as Partial<PublishingQueries>) }, { revision: 3 });
      expect(answer.ok || answer.reason).toBe(reason);
      expect([stand.seen.length - seen, a.asked, a.revisions.length]).toEqual([0, [], 0]);
    }
  });

  test("the page's own rules stop it: the rows, and nothing asked outside, nothing noted against the limit", async () => {
    const a = account();
    a.page.draft.links.shop!.url = "";
    const seen = stand.seen.length;
    expect(await publishFor(a.q, sent(a))).toEqual({ ok: false, reason: "stopped", stops: [{ kind: "no-address", slot: "shop", name: "Framed print" }] });
    expect([stand.seen.length - seen, a.asked]).toEqual([0, []]);
  });

  test("too many publishes in a short time: refused before anything is asked outside", async () => {
    const a = account(), seen = stand.seen.length;
    expect(await publishFor({ ...a.q, turn: async () => false }, sent(a))).toEqual({ ok: false, reason: "limited" });
    expect([stand.seen.length - seen, a.revisions.length, keysFor(a)]).toEqual([0, 0, []]);
  });

  test("a link on Google's unsafe list: refused with the link and its address named; nothing uploaded, nothing written, no pointer", async () => {
    const a = account();
    a.page.draft.links.shop!.url = "https://cheap-prints.example/win";
    stand.unsafe.set("https://cheap-prints.example/win", "SOCIAL_ENGINEERING");
    const answer = await publishFor(a.q, sent(a));
    expect(answer).toEqual({ ok: false, reason: "stopped", stops: [{ kind: "unsafe", slot: "shop", name: "Framed print", url: "https://cheap-prints.example/win" }] });
    expect(said("publish", answer, "pia", Date.now())).toBe("One link leads somewhere Google lists as unsafe. Nothing was published.");
    expect([keysFor(a), a.revisions.length, a.pointer()]).toEqual([[], 0, null]);
  });

  test("a link not placed goes through the same check: asked about, listed on the page and in its data for its clicks; and one Google lists stops the publish, named", async () => {
    const a = account(), draft = { ...piaWithMore(), handle: a.page.handle! } as Page["draft"];
    a.page.draft = draft;
    const from = stand.seen.length;
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
    // the order on the wire: every address its links open, the two not placed last, then the uploads and the pointer
    expect(stand.seen.slice(from).map((s) => s.service)).toEqual([...addressesToCheck(draft).map(() => "web-risk"), "r2", "r2", "kv"]);
    const html = mem.files.get(pageKey(a.page.id, a.revisions[0]!.id))!.body.toString();
    expect(html).toContain('<li><a href="https://zines.example/pia" data-k="shop-2">Zines</a></li>');
    expect(JSON.parse(dataBlock(html)).links["shop-2"].u).toBe("https://zines.example/pia");
    expect(html).not.toContain("talks.example");
    expect(a.revisions[0]!.document.notPlaced).toEqual(draft.notPlaced); // the revision has the document whole

    stand.unsafe.set("https://zines.example/pia", "SOCIAL_ENGINEERING");
    const b = account();
    b.page.draft = { ...piaWithMore(), handle: b.page.handle! } as Page["draft"];
    expect(await publishFor(b.q, sent(b))).toEqual({ ok: false, reason: "stopped", stops: [{ kind: "unsafe", slot: "shop-2", name: "Zines", url: "https://zines.example/pia" }] });
    expect([b.revisions, keysFor(b), b.pointer()]).toEqual([[], [], null]);
  });
  test("Web Risk does not answer, or answers with an error: nothing is published unchecked", async () => {
    const log = quiet();
    for (const failing of [503, 400] as const) {
      const a = account();
      stand.fail.webRisk = failing;
      expect(await publishFor(a.q, sent(a))).toEqual({ ok: false, reason: "unchecked" });
      expect([keysFor(a), a.revisions.length, a.pointer()]).toEqual([[], 0, null]);
    }
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the links could not be checked: Web Risk answered 503", "publishing: the links could not be checked: Web Risk answered 400"]);
  });

  test("R2 fails: nothing is written and no pointer told; the next publish goes through", async () => {
    const log = quiet();
    const a = account();
    stand.fail.r2 = 500;
    expect(await publishFor(a.q, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect([a.revisions.length, a.pointer(), a.asked]).toEqual([0, null, ["turn", "card"]]);
    // what may have gone up is asked to be removed too, which R2 refuses as well: said, and the publish's own failure after it
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the files of a revision that was not written could not be removed: R2 answered 500", "publishing: the page could not be published: R2 answered 500"]);
    stand.fail.r2 = undefined;
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: a.revisions[0]!.id });
  });

  test("KV fails: the publish is undone, the page as it was; KV took the pointer and lost its answer: the edge is told again what the database says", async () => {
    const log = quiet();
    const a = account();
    await publishFor(a.q, sent(a));
    const first = a.revisions[0]!.id;
    a.page.draft.links.newsletter!.title = "Letters";
    a.page.draftRevision = 4;
    // KV refuses: nothing changes anywhere
    stand.fail.kv = 500;
    expect(await publishFor(a.q, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect([a.page.publishedRevisionId, a.revisions.length, a.pointer()]).toEqual([first, 1, { pageId: a.page.id, revisionId: first }]);
    // KV writes, and its answer is lost: the publish is undone, and the pointer put back
    stand.fail.kv = "after";
    const point = outside.point;
    let calls = 0;
    const once: Outside = { ...outside, point: async (k, p) => { calls++; if (calls > 1) stand.fail.kv = undefined; return point(k, p); } };
    expect(await publishFor({ ...a.q, outside: once }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect([a.page.publishedRevisionId, a.revisions.length, a.pointer()]).toEqual([first, 1, { pageId: a.page.id, revisionId: first }]);
    expect(calls).toBe(2);
    // the objects uploaded for the publishes that were undone, a page and its image each, removed again: the first publish's two alone are there
    expect(keysFor(a).sort()).toEqual([cardKey(a.page.id, first), pageKey(a.page.id, first)].sort());
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the edge could not be told again what the page shows: KV answered 500", "publishing: the page could not be published: KV answered 500", "publishing: the page could not be published: KV answered 500"]);
    // and the next publish goes through
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: a.revisions[1]!.id });
  });

  test("KV takes one write a second for a key: a page unpublished the moment it was published, and published again, each goes through, its pointer sent a second time; and a publish undone after KV took its pointer is mended, within that second too", async () => {
    const log = quiet();
    const a = account();
    stand.fail.kv = "a-second";
    const seen = stand.seen.length, writes = () => toKv(seen).length;
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: true });
    expect(writes()).toBe(1);
    expect(await unpublishFor(a.q)).toMatchObject({ ok: true, changed: true });
    expect([writes(), a.pointer()]).toEqual([3, { pageId: a.page.id, revisionId: null }]);
    // the database fails once the edge was told: told again what it says, within the second, and so refused once
    const lost: PublishingQueries["publish"] = async (input, tell) => { await tell({ ...a.page, publishedRevisionId: input.made!.id, status: "published" }); throw new Error("connection lost"); };
    expect(await publishFor({ ...a.q, publish: lost }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: null });
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the page could not be published: connection lost"]);
  }, 20_000);

  test("the database fails after the pointer was told: the edge is told again what the database says, and a first publish's pointers are deleted", async () => {
    const log = quiet();
    const a = account({ previousHandle: "pia-left", handleChangedAt: new Date() });
    const lost: PublishingQueries["publish"] = async (input, tell) => { await tell({ ...a.page, publishedRevisionId: input.made!.id, status: "published" }); throw new Error("connection lost"); };
    expect(await publishFor({ ...a.q, publish: lost }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    // never published, as the database says: no pointer, for its address nor the one it left; and, the page read again showing none, its files removed
    expect([a.pointer(), mem.pointers.has(handleKey("pia-left")), keysFor(a)]).toEqual([null, false, []]);
    expect(stand.seen.slice(-4).map((s) => `${s.service} ${s.method}`)).toEqual(["kv DELETE", "kv DELETE", "r2 DELETE", "r2 DELETE"]);
    expect(String(log.mock.calls[0]?.[0])).toBe("publishing: the page could not be published: connection lost");
    // published once, it fails again: the edge is told the revision live, and nothing is deleted
    await publishFor(a.q, sent(a));
    const first = a.revisions[0]!.id;
    a.page.draft.links.newsletter!.title = "Letters";
    a.page.draftRevision = 4;
    const seen = stand.seen.length;
    expect(await publishFor({ ...a.q, publish: lost }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: first });
    expect(stand.seen.slice(seen).filter((s) => s.service === "kv").map((s) => s.method)).toEqual(["PUT", "PUT", "PUT", "PUT"]);
    // a commit whose answer was lost: the page, read again, shows the revision, and its files stay
    a.page.draft.links.newsletter!.title = "Letters again";
    a.page.draftRevision = 5;
    const committed: PublishingQueries["publish"] = async (input, tell) => { await a.q.publish(input, tell); throw new Error("connection lost"); };
    expect(await publishFor({ ...a.q, publish: committed }, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    const kept = a.revisions.at(-1)!.id;
    expect([a.page.publishedRevisionId, keysFor(a).filter((k) => k.includes(kept)).length]).toEqual([kept, 2]);
  });

  test("the write throws and the page cannot then be read: what was uploaded stays, since its commit may have gone through", async () => {
    const log = quiet();
    const a = account();
    let down = false;
    const q: PublishingQueries = {
      ...a.q,
      pageOf: async (userId) => { if (down) throw new Error("connection refused"); return a.q.pageOf(userId); },
      publish: async () => { down = true; throw new Error("connection lost"); },
    };
    const seen = stand.seen.length;
    expect(await publishFor(q, sent(a))).toEqual({ ok: false, reason: "unavailable" });
    expect([a.revisions.length, keysFor(a).length, stand.seen.slice(seen).filter((s) => s.service === "r2").map((s) => s.method)]).toEqual([0, 2, ["PUT", "PUT"]]);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the edge could not be told again what the page shows: connection refused", "publishing: the page could not be published: connection lost"]);
  });

  test("the transaction refuses (the draft moved on while the page was drawn), or finds the work live already (two tabs at once): what was uploaded for it is removed again", async () => {
    const log = quiet();
    const a = account();
    const moving = { ...a.q, card: async (...args: Parameters<PublishingQueries["card"]>) => { a.page.draftRevision++; return a.q.card(...args); } };
    expect(await publishFor(moving, sent(a))).toMatchObject({ ok: false, reason: "moved" });
    expect([a.revisions.length, keysFor(a)]).toEqual([0, []]);
    const b = account();
    const both = await Promise.all([publishFor(b.q, sent(b)), publishFor(b.q, sent(b))]);
    expect(both.map((r) => r.ok && r.changed).sort()).toEqual([false, true]);
    expect(keysFor(b).sort()).toEqual([cardKey(b.page.id, b.revisions[0]!.id), pageKey(b.page.id, b.revisions[0]!.id)].sort());
    expect(log).not.toHaveBeenCalled();
  });

  test("a publish naming no draft revision is refused as the database would refuse it, before anything is asked outside or noted", async () => {
    const log = quiet();
    for (const sentNow of [{}, { revision: "3" }, { revision: 2.5 }, { revision: 0 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, null]) {
      const a = account(), seen = stand.seen.length;
      expect(await publishFor(a.q, sentNow)).toEqual({ ok: false, reason: "unavailable" });
      expect([stand.seen.length - seen, a.asked, a.revisions.length]).toEqual([0, [], 0]);
    }
    expect(String(log.mock.calls[0]?.[0])).toBe("publishing: the page was not published (invalid): revision: the draft revision the person was looking at, a whole number");
  });

  test("the same publish sent twice: the second finds it live, asks Google nothing, draws and uploads nothing, and tells the edge again; two at once, one revision", async () => {
    const a = account();
    await publishFor(a.q, sent(a));
    mem.pointers.delete(handleKey(a.page.handle!)); // an edge that was not told
    const seen = stand.seen.length;
    expect(await publishFor(a.q, sent(a))).toMatchObject({ ok: true, changed: false });
    expect(stand.seen.slice(seen).map((s) => s.service)).toEqual(["kv"]);
    expect(a.asked.filter((s) => s === "card")).toHaveLength(1);
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: a.revisions[0]!.id });
    expect(said("publish", { ok: true, changed: false, published: { status: "draft" } }, "pia", 0)).toBe("Your page is published as it is already: nothing has changed since.");
    const b = account();
    const both = await Promise.all([publishFor(b.q, sent(b)), publishFor(b.q, sent(b))]);
    expect(both.map((r) => r.ok && r.changed).sort()).toEqual([false, true]);
    expect(b.revisions).toHaveLength(1);
    expect(b.pointer()).toEqual({ pageId: b.page.id, revisionId: b.revisions[0]!.id });
  });

  test("unpublish tells the edge the page is there and not published; the version before, the revision before; each again tells it again", async () => {
    const a = account();
    await publishFor(a.q, sent(a));
    a.page.draft.links.newsletter!.title = "Second";
    a.page.draftRevision = 4;
    await publishFor(a.q, sent(a));
    const [r1, r2] = a.revisions;
    const puts = stand.seen.filter((s) => s.service === "r2").length;
    expect(await versionBeforeFor(a.q, { from: r2!.id })).toMatchObject({ ok: true, changed: true });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: r1!.id });
    // the version before is that revision's own page and image, as uploaded then: nothing drawn or uploaded
    expect([a.asked.filter((s) => s === "card").length, stand.seen.filter((s) => s.service === "r2").length]).toEqual([2, puts]);
    // so the page live carries its own revision's id, as each did from its publish
    expect([r1, r2].map((r) => idsIn(mem.files.get(pageKey(a.page.id, r!.id))!.body.toString()))).toEqual([[a.page.id, r1!.id], [a.page.id, r2!.id]]);
    expect(await unpublishFor(a.q)).toMatchObject({ ok: true, changed: true });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: null });
    mem.pointers.set(handleKey(a.page.handle!), JSON.stringify({ pageId: a.page.id, revisionId: r1!.id }));
    expect(await unpublishFor(a.q)).toMatchObject({ ok: true, changed: false });
    expect(a.pointer()).toEqual({ pageId: a.page.id, revisionId: null });
    // without publishing set up, neither is done
    expect(await unpublishFor({ ...a.q, outside: null })).toEqual({ ok: false, reason: "not-set-up" });
    expect(await versionBeforeFor({ ...a.q, outside: null }, { from: r1!.id })).toEqual({ ok: false, reason: "not-set-up" });
  });

  test("nothing secret reaches an answer or a log line", async () => {
    const log = quiet();
    const a = account();
    stand.fail.r2 = 500;
    const answers = [await publishFor(a.q, sent(a))];
    stand.fail.r2 = undefined;
    answers.push(await publishFor(a.q, sent(a)));
    const said = JSON.stringify([answers, log.mock.calls]);
    for (const name of ["SCENA_R2_SECRET_ACCESS_KEY", "SCENA_R2_ACCESS_KEY_ID", "SCENA_KV_API_TOKEN", "SCENA_WEB_RISK_KEY"]) expect(said).not.toContain(stand.env[name]);
  });
});

describe("the picture in \"Your page is live\" and its three lines (item 24, sheet AH; publishing/decide.ts, liveCardFor)", () => {
  const sent = (a: ReturnType<typeof account>) => ({ revision: a.page.draftRevision });

  test("the studio's route answers the session's own page's live revision, byte for byte the file the publish stored, as a PNG never sniffed and kept by that browser alone; everything else is nothing here, the same for each, R2 not even asked for another id", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = account(), b = account();
    await publishFor(a.q, sent(a));
    a.page.draft.links.newsletter!.title = "Second";
    a.page.draftRevision = 4;
    await publishFor(a.q, sent(a));
    await publishFor(b.q, sent(b));
    const [earlier, live] = a.revisions, other = b.revisions[0]!, key = cardKey(a.page.id, live!.id);
    const png = await liveCardFor(a.q, live!.id);
    expect(!!png && Buffer.from(png).equals(mem.files.get(key)!.body)).toBe(true);
    expect(LIVE_CARD_HEADERS).toEqual({ "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" });
    // a made-up id, another account's live revision, an earlier revision of one's own, and what is not an id: nothing, and nothing asked of R2
    const seen = stand.seen.length;
    for (const asked of [randomUUID(), other.id, earlier!.id, live!.id.toUpperCase(), `${live!.id}.png`, `../${live!.id}`, `${live!.id}\n`, ""]) expect(await liveCardFor(a.q, asked), JSON.stringify(asked)).toBeNull();
    expect(stand.seen.length).toBe(seen);
    // nobody signed in, or nobody Supabase Auth can say: the database and R2 not asked at all
    let read = 0;
    for (const reason of ["signed-out", "unavailable"] as const) {
      expect(await liveCardFor({ who: async () => ({ ok: false, reason }), pageOf: async () => { read++; return null; }, published: async () => { read++; return { status: "draft" }; }, outside }, live!.id)).toBeNull();
    }
    expect([read, stand.seen.length]).toEqual([0, seen]);
    // no page, publishing not set up on this server
    expect(await liveCardFor({ ...a.q, pageOf: async () => null }, live!.id)).toBeNull();
    expect(await liveCardFor({ ...a.q, outside: null }, live!.id)).toBeNull();
    expect(log).not.toHaveBeenCalled();
    // R2 failing, or the file not there: nothing here, and said once in the server's log
    stand.fail.r2 = 503;
    expect(await liveCardFor(a.q, live!.id)).toBeNull();
    stand.fail.r2 = undefined;
    const file = mem.files.get(key)!;
    mem.files.delete(key);
    expect(await liveCardFor(a.q, live!.id)).toBeNull();
    mem.files.set(key, file);
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual(["publishing: the live page's link preview image could not be read: R2 answered 503", "publishing: the live page's link preview image is not in R2"]);
    // unpublished, and taken down: the page has no live revision, and its last one is nothing here
    await unpublishFor(a.q);
    expect(await liveCardFor(a.q, live!.id)).toBeNull();
    Object.assign(a.page, { status: "unpublished", publishedRevisionId: null, takenDown: { by: "admin", at: new Date(), reason: "spam" } });
    expect(await liveCardFor(a.q, live!.id)).toBeNull();
    // the other account's own is still its own
    expect(!!(await liveCardFor(b.q, other.id))).toBe(true);
  });

  test("its two lines are the published page's own og:title and og:description, by the renderer's one rule (pageWords), from what is published: a page with its own title and description, one with a bio alone, one with neither; the picture's words for a screen reader are its og:image:alt (cardAlt)", async () => {
    const tag = (html: string, property: string) => new RegExp(`<meta property="${property}" content="([^"]*)">`).exec(html)?.[1];
    const cases: [string, (d: Page["draft"]) => void][] = [
      ["its own title and description", (d) => { d.seo = { title: "Pia's prints & picture books", description: "Prints, picture books and a cat, from Turin." }; }],
      ["a bio alone", (d) => { d.seo = {}; }],
      ["neither", (d) => { d.seo = {}; d.profile.bio = ""; }],
    ];
    const shown: string[][] = [];
    for (const [what, set] of cases) {
      const a = account();
      set(a.page.draft);
      const answer = await publishFor(a.q, sent(a));
      if (!answer.ok || answer.published.status !== "published") throw new Error(`${what}: not published`);
      const { page, revision } = answer.published, scene = sceneOf(page)!;
      const html = mem.files.get(pageKey(a.page.id, revision))!.body.toString();
      const words = pageWords(scene, page, true), alt = cardAlt(scene, page);
      expect([esc(words.title), esc(words.description), esc(alt)], what).toEqual([tag(html, "og:title"), tag(html, "og:description"), tag(html, "og:image:alt")]);
      shown.push([words.title, words.description]);
    }
    expect(shown).toEqual([["Pia's prints & picture books", "Prints, picture books and a cat, from Turin."], [PIA_PAGE.profile.displayName, PIA_PAGE.profile.bio], [PIA_PAGE.profile.displayName, "An illustrated page of links."]]);
  });
});

if (!DATABASE_URL) process.stderr.write("apps/web/test/pipeline.test.ts: the pipeline's tests on Postgres are skipped, because DATABASE_URL is not set (see .env.example)\n");

describe.skipIf(!DATABASE_URL)("the publish pipeline with @scena/db's own operations, on Postgres (needs DATABASE_URL)", () => {
  let t: TestDatabase, db: Database;
  beforeAll(async () => { t = await createTestDatabase(); db = t.db; await migrate(db); }, 60_000);
  afterAll(async () => { await t?.drop(); }, 60_000);

  /** The publishing queries of @scena/db, for the account `userId`. */
  const queriesOf = (userId: string, verified = true): PublishingQueries => ({
    who: async () => ({ ok: true, account: { id: userId, emailVerified: verified } }),
    pageOf: (u) => getPageByUser(db, u),
    published: async (p) => publishedOf(await publicationOf(db, p)),
    publish: (input, tell) => publishPage(db, input, tell),
    unpublish: (input, tell) => unpublishPage(db, input, tell),
    before: (input, tell) => publishVersionBefore(db, input, tell),
    follow: (input, tell) => followAddress(db, input, tell),
    followPlan: (input, tell) => followPlan(db, input, tell),
    plan: async (u) => planOf(await subscriptionOf(db, u), Date.now()),
    notePublished: async () => 0,
    firstPublished: () => {},
    turn: (u) => takePublishTurn(db, u),
    outside,
    card: (scene, page) => drawCard(scene, page, FONTS_DIR),
  });

  /** The address picker's claim as the app makes it (address/choose.ts, address/actions.ts), for the account `userId`, publishing through `q`. */
  const claimsOf = (userId: string, q: PublishingQueries = queriesOf(userId)): AddressQueries => ({
    who: async () => ({ ok: true, account: { id: userId } }), pageOf: (u) => getPageByUser(db, u), published: async (p) => publishedOf(await publicationOf(db, p)),
    turn: async () => true, availability: async () => ({ ok: true, state: "free" }), change: (input, tell) => changeHandle(db, input, tell), edge: q.outside,
    follow: (u, pageId) => followAddressFor(q, u, pageId),
  });

  /** An account with a page on Pia's draft, `handle` not yet claimed. */
  async function unclaimed(handle: string) {
    const made = await createUser(db, { id: randomUUID(), email: `${handle}@example.com` });
    if (!made.ok) throw new Error(made.problems.join("; "));
    const page = await createPage(db, { userId: made.user.id, draft: { ...clone(PIA_PAGE), handle } });
    if (!page.ok) throw new Error(page.problems.join("; "));
    return { userId: made.user.id, pageId: page.page.id };
  }

  async function someone(handle: string, verified = true) {
    const { userId, pageId } = await unclaimed(handle);
    const claim = await changeHandle(db, { pageId, userId, handle }, teller(outside));
    if (!claim.ok) throw new Error(claim.problems.join("; "));
    return { userId, pageId, q: queriesOf(userId, verified), revision: async () => (await getPageByUser(db, userId))!.draftRevision };
  }

  test("a claimed address of a page never published has no pointer; a publish writes the revision whole and points at it; the database says what the edge says", async () => {
    const pia = await someone(`pg-pia-${Date.now().toString(36)}`);
    const page = await getPageByUser(db, pia.userId);
    expect(mem.pointers.has(handleKey(page!.handle!))).toBe(false);
    const answer = await publishFor(pia.q, { revision: await pia.revision() });
    expect(answer).toMatchObject({ ok: true, changed: true });
    const now = await getPageByUser(db, pia.userId);
    expect(JSON.parse(mem.pointers.get(handleKey(now!.handle!))!)).toEqual({ pageId: pia.pageId, revisionId: now!.publishedRevisionId });
    const html = mem.files.get(pageKey(pia.pageId, now!.publishedRevisionId!))!.body.toString();
    const [row] = [...await db.$client<{ html_sha256: string }[]>`select html_sha256 from page_revisions where id = ${now!.publishedRevisionId}`];
    expect(row!.html_sha256).toBe(sha256(html));
    expect(idsIn(html)).toEqual([pia.pageId, now!.publishedRevisionId]);
  });

  test("a Free page on Postgres: a draft saved with the badge off and another handle, as a request could send it, is published with the badge and the page's own address; the revision carries the badge, the draft keeps its own; published again, nothing is checked, uploaded or written; a draft stored before with the badge left out is published with it too", async () => {
    const handle = `pg-badge-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    const page = (await getPageByUser(db, pia.userId))!;
    const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(page.draft), handle: "someone-else", badge: false } });
    if (!saved.ok) throw new Error(saved.problems.join("; "));
    expect([saved.page.draft.handle, saved.page.draft.badge]).toEqual([handle, false]);
    expect(await publishFor(pia.q, { revision: saved.page.draftRevision, badge: false })).toMatchObject({ ok: true, changed: true });
    const live = (await getPageByUser(db, pia.userId))!;
    const html = mem.files.get(pageKey(pia.pageId, live.publishedRevisionId!))!.body.toString();
    expect(/<p class="foot">.*<\/p>/.exec(html)?.[0]).toBe(`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${handle}">Made with Scena</a> · <a href="https://${ADDRESS_PREFIX}report/${handle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a></p>`);
    expect(html).not.toContain("someone-else");
    const publication = await publicationOf(db, live);
    expect([publication.live!.document.badge, live.draft.badge]).toEqual([true, false]);
    const seen = stand.seen.length;
    expect(await publishFor(pia.q, { revision: live.draftRevision })).toMatchObject({ ok: true, changed: false });
    expect([stand.seen.slice(seen).map((s) => s.service), (await publicationOf(db, (await getPageByUser(db, pia.userId))!)).live!.id]).toEqual([["kv"], publication.live!.id]);
    // a draft an older build stored with no badge at all, which today's validators refuse to save
    const older = await someone(`${handle}-o`);
    await db.$client`update pages set draft = draft - 'badge' where id = ${older.pageId}`;
    expect(await publishFor(older.q, { revision: await older.revision() })).toMatchObject({ ok: true, changed: true });
    const olderLive = (await getPageByUser(db, older.userId))!;
    expect([(await publicationOf(db, olderLive)).live!.document.badge, "badge" in olderLive.draft]).toEqual([true, false]);
    expect(mem.files.get(pageKey(older.pageId, olderLive.publishedRevisionId!))!.body.toString()).toContain(`?from=${handle}-o"`);
    expect(await publishFor(older.q, { revision: olderLive.draftRevision })).toMatchObject({ ok: true, changed: false });
  });

  test("item 21 on Postgres: on Pro, \"Made with Scena\" switched off is published without the line, \"Report this page\" and \"Privacy\" kept; on Free, with it whatever the draft or the request says; Pro ended, the line put back by itself: the same work at the address with the badge alone changed, the draft and its choice untouched, recorded; once more, nothing", async () => {
    const handle = `pg-line-${Date.now().toString(36)}`;
    const foot = (pageId: string, revision: string) => /<p class="foot">.*<\/p>/.exec(mem.files.get(pageKey(pageId, revision))!.body.toString())?.[0];
    const report = `<a href="https://${ADDRESS_PREFIX}report/${handle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a>`;
    const pia = await someone(handle);
    const pro = (status: "active" | "canceled") => noteSubscription(db, pia.userId, { customer: `cus_${handle.replace(/-/g, "")}`, subscription: `sub_${handle.replace(/-/g, "")}`, plan: "pro", every: "year", status, paidUntil: new Date(Date.now() + 86_400_000), cancelling: false });
    await pro("active");
    // published first with the line, then switched off and published: a new work, without it
    expect(await publishFor(pia.q, { revision: await pia.revision() })).toMatchObject({ ok: true, changed: true });
    const first = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    const page = (await getPageByUser(db, pia.userId))!;
    const off = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(page.draft), hideBadge: true } });
    if (!off.ok) throw new Error(off.problems.join("; "));
    expect(await publishFor(pia.q, { revision: off.page.draftRevision })).toMatchObject({ ok: true, changed: true });
    const second = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    expect([foot(pia.pageId, first), foot(pia.pageId, second)]).toEqual([`<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${handle}">Made with Scena</a> · ${report}</p>`, `<p class="foot">${report}</p>`]);
    // Pro ends at Stripe: the line put back by itself, the same work, with no turn and nothing asked of Web Risk
    await pro("canceled");
    const seen = stand.seen.length;
    expect(await followPlanFor(pia.q, pia.userId, pia.pageId)).toBe(true);
    const after = (await getPageByUser(db, pia.userId))!, live = (await publicationOf(db, after)).live!;
    expect([live.id === second, live.document.badge, live.document.hideBadge, after.draft.hideBadge, after.draftRevision, foot(pia.pageId, live.id)])
      .toEqual([false, true, true, true, off.page.draftRevision, `<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${handle}">Made with Scena</a> · ${report}</p>`]);
    const [entry] = [...await db.$client<{ action: string; meta: { from: string; to: string } }[]>`select action, meta from audit_log where user_id = ${pia.userId} and action like 'page.%' order by id desc limit 1`];
    expect(entry).toEqual({ action: "page.follow-plan", meta: { from: second, to: live.id } });
    expect(stand.seen.slice(seen).map((s) => s.service).sort()).toEqual(["kv", "r2", "r2"]);
    // the same work: the version before is still the first publish, and once more changes nothing
    expect((await publicationOf(db, after)).before?.id).toBe(first);
    const told = stand.seen.length;
    expect(await followPlanFor(pia.q, pia.userId, pia.pageId)).toBe(true);
    expect([(await getPageByUser(db, pia.userId))!.publishedRevisionId, stand.seen.length - told]).toEqual([live.id, 0]);
    // on Free, a publish with the request saying otherwise carries the line: the same as live, nothing written
    expect(await publishFor(pia.q, { revision: after.draftRevision, badge: false, hideBadge: false })).toMatchObject({ ok: true, changed: false });
  });

  test("item 21 on Postgres: the version before, on Free, is never a revision without the line: the work before is rendered with it at the address; on Pro, the revision as it is is pointed at", async () => {
    const handle = `pg-before-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    const sub = { customer: `cus_${handle.replace(/-/g, "")}`, subscription: `sub_${handle.replace(/-/g, "")}`, plan: "pro" as const, every: "year" as const, paidUntil: new Date(Date.now() + 86_400_000), cancelling: false };
    await noteSubscription(db, pia.userId, { ...sub, status: "active" });
    // on Pro, two works published with the line off
    const publish = async (bio: string) => {
      const page = (await getPageByUser(db, pia.userId))!;
      const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(page.draft), hideBadge: true, profile: { ...page.draft.profile, bio } } });
      if (!saved.ok) throw new Error(saved.problems.join("; "));
      expect(await publishFor(pia.q, { revision: saved.page.draftRevision })).toMatchObject({ ok: true, changed: true });
      return (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    };
    const one = await publish("First"), two = await publish("Second");
    // on Pro, the version before points at the first as it is
    expect(await versionBeforeFor(pia.q, { from: two })).toMatchObject({ ok: true, changed: true });
    expect((await getPageByUser(db, pia.userId))!.publishedRevisionId).toBe(one);
    await db.$client`update pages set published_revision_id = ${two} where id = ${pia.pageId}`;
    // Pro ended, before the line was put back: the version before renders the first work with the line, never the first as it is
    await noteSubscription(db, pia.userId, { ...sub, status: "canceled" });
    expect(await versionBeforeFor(pia.q, { from: two })).toMatchObject({ ok: true, changed: true });
    const back = (await publicationOf(db, (await getPageByUser(db, pia.userId))!)).live!;
    expect([back.id === one, back.work, back.document.badge, back.document.profile.bio]).toEqual([false, 1, true, "First"]);
    expect(mem.files.get(pageKey(pia.pageId, back.id))!.body.toString()).toContain(`?from=${handle}">Made with Scena</a>`);
  });

  test("on Postgres, a stored draft whose handle is not the page's (changed by hand, as no write of the app leaves it) is published at the page's own address: the page uploaded links it and the revision written has it; published again, nothing is checked, uploaded or written", async () => {
    const handle = `pg-own-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await db.$client`update pages set draft = jsonb_set(draft, '{handle}', '"someone-else"') where id = ${pia.pageId}`;
    expect((await getPageByUser(db, pia.userId))!.draft.handle).toBe("someone-else");
    expect(await publishFor(pia.q, { revision: await pia.revision() })).toMatchObject({ ok: true, changed: true });
    const live = (await getPageByUser(db, pia.userId))!;
    const html = mem.files.get(pageKey(pia.pageId, live.publishedRevisionId!))!.body.toString();
    const revision = (await publicationOf(db, live)).live!;
    expect([html.includes(`?from=${handle}"`), html.includes("someone-else"), revision.document.handle, revision.document.badge]).toEqual([true, false, handle, true]);
    const seen = stand.seen.length;
    expect(await publishFor(pia.q, { revision: live.draftRevision })).toMatchObject({ ok: true, changed: false });
    expect([stand.seen.slice(seen).map((s) => s.service), (await publicationOf(db, (await getPageByUser(db, pia.userId))!)).live!.id]).toEqual([["kv"], revision.id]);
  });

  test("KV refuses inside the transaction: Postgres writes nothing, and the edge keeps what the database says", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const pia = await someone(`pg-kv-${Date.now().toString(36)}`);
    const before = await getPageByUser(db, pia.userId);
    stand.fail.kv = 500;
    expect(await publishFor(pia.q, { revision: await pia.revision() })).toEqual({ ok: false, reason: "unavailable" });
    stand.fail.kv = undefined;
    const after = await getPageByUser(db, pia.userId);
    expect([after!.status, after!.publishedRevisionId, after!.updatedAt]).toEqual([before!.status, null, before!.updatedAt]);
    expect([...await db.$client`select 1 from page_revisions where page_id = ${pia.pageId}`]).toHaveLength(0);
    // never published, as the database says: no pointer
    expect(mem.pointers.has(handleKey(after!.handle!))).toBe(false);
    log.mockRestore();
  });

  test("KV holding to one write a second for a key: a change of address of a published page, whose addresses are told twice within it, by the claim and by the page rendered again there, is live at the new address all the same; the page's row is held the while, as across any write of KV's, and the person's own save waits its turn and is kept", async () => {
    const handle = `pg-sec-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    expect(await publishFor(pia.q, { revision: await pia.revision() })).toMatchObject({ ok: true, changed: true });
    stand.fail.kv = "a-second";
    // past the second of the publish's own write, so that what waits below is the render's
    await new Promise((r) => setTimeout(r, 1000));
    const seen = stand.seen.length, claimed = addressClaim(claimsOf(pia.userId), { address: `${handle}-m` });
    // the claim told KV of the two addresses; a third write is the render's, inside its transaction, which has the page's row until KV has taken it
    while (toKv(seen).length < 3) await new Promise((r) => setTimeout(r, 5));
    const draft = clone((await getPageByUser(db, pia.userId))!.draft);
    const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...draft, profile: { ...draft.profile, bio: "Saved meanwhile." } } });
    const now = (await getPageByUser(db, pia.userId))!;
    expect([saved.ok, now.draft.profile.bio]).toEqual([true, "Saved meanwhile."]);
    expect(await claimed).toMatchObject({ ok: true, address: `${handle}-m`, published: { status: "published" } });
    expect(await liveHtml(pia.userId)).toContain(`<meta property="og:url" content="https://${ADDRESS_PREFIX}${handle}-m">`);
    expect([JSON.parse(mem.pointers.get(handleKey(`${handle}-m`))!), JSON.parse(mem.pointers.get(handleKey(handle))!).movedTo]).toEqual([{ pageId: pia.pageId, revisionId: now.publishedRevisionId }, `${handle}-m`]);
  }, 20_000);

  test("a page never published: its claim and its change of address ask nothing of KV, failing or not; its first publish points the address and the one it left; unpublish leaves the address with no revision", async () => {
    const handle = `pg-first-${Date.now().toString(36)}`;
    const { userId, pageId } = await unclaimed(handle);
    // the address picker's claim as the app makes it (address/choose.ts), with KV failing throughout
    const claims = claimsOf(userId);
    stand.fail.kv = 500;
    const seen = stand.seen.length;
    expect(await addressClaim(claims, { address: handle })).toMatchObject({ ok: true, address: handle });
    expect(await addressClaim(claims, { address: `${handle}-2` })).toMatchObject({ ok: true, address: `${handle}-2`, held: { address: handle } });
    expect(stand.seen.length).toBe(seen);
    stand.fail.kv = undefined;
    expect([mem.pointers.has(handleKey(handle)), mem.pointers.has(handleKey(`${handle}-2`))]).toEqual([false, false]);
    // the first publish: the address, and the one it left while the page holds it
    const q = queriesOf(userId);
    expect(await publishFor(q, { revision: (await getPageByUser(db, userId))!.draftRevision })).toMatchObject({ ok: true, changed: true });
    const live = await getPageByUser(db, userId);
    expect(JSON.parse(mem.pointers.get(handleKey(`${handle}-2`))!)).toEqual({ pageId, revisionId: live!.publishedRevisionId });
    expect(JSON.parse(mem.pointers.get(handleKey(handle))!)).toEqual({ movedTo: `${handle}-2`, until: heldHandle(live!, new Date())!.until.toISOString() });
    // taken down: the address is still the page's, with no revision ("Nothing here yet")
    expect(await unpublishFor(q)).toMatchObject({ ok: true, changed: true });
    expect(JSON.parse(mem.pointers.get(handleKey(`${handle}-2`))!)).toEqual({ pageId, revisionId: null });
  });

  /** How many publish turns the account has taken (packages/db, takePublishTurn). */
  const turnsOf = async (userId: string) => (await db.$client<{ n: number }[]>`select count(*)::int as n from turns where kind = 'publish' and user_id = ${userId}`)[0]!.n;
  /** The page's HTML live at its address, as R2 has it. */
  const liveHtml = async (userId: string) => { const p = (await getPageByUser(db, userId))!; return mem.files.get(pageKey(p.id, p.publishedRevisionId!))!.body.toString(); };
  /** The ids the page live at its address sends with its beacons, beside its own and its live revision's, which they are to be. */
  const carried = async (userId: string) => { const p = (await getPageByUser(db, userId))!; return [idsIn(await liveHtml(userId)), [p.id, p.publishedRevisionId]]; };

  test("a claim of a new address for a published page renders the live work there, uploaded with a publish turn: the page at the new address names it in og:url, og:image and the badge's link, its image beside it; nothing is asked of Web Risk, no step is recorded, the draft is the claim's; the claim answers what is published after it", async () => {
    const handle = `pg-fol-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    let noted = 0;
    const q = { ...pia.q, notePublished: async () => ++noted };
    expect(await publishFor(q, { revision: await pia.revision() })).toMatchObject({ ok: true, changed: true });
    const was = (await getPageByUser(db, pia.userId))!;
    const [turns, seen] = [await turnsOf(pia.userId), stand.seen.length];
    const answer = await addressClaim(claimsOf(pia.userId, q), { address: `${handle}-m` });
    const now = (await getPageByUser(db, pia.userId))!;
    expect(now.publishedRevisionId).not.toBe(was.publishedRevisionId);
    expect(answer).toEqual({ ok: true, address: `${handle}-m`, revision: was.draftRevision + 1, held: { address: handle, until: heldHandle(now, new Date())!.until }, published: publishedOf(await publicationOf(db, now)) });
    expect([await turnsOf(pia.userId), noted, now.draftRevision, now.draft]).toEqual([turns + 1, 1, was.draftRevision + 1, { ...was.draft, handle: `${handle}-m` }]);
    // the claim's two pointers, the image and the page, and the new revision's two pointers: no Web Risk
    expect(stand.seen.slice(seen).map((s) => s.service)).toEqual(["kv", "kv", "r2", "r2", "kv", "kv"]);
    const html = await liveHtml(pia.userId), image = `https://${ADDRESS_PREFIX}${handle}-m/${now.publishedRevisionId}.png`;
    expect(html).toContain(`<meta property="og:url" content="https://${ADDRESS_PREFIX}${handle}-m">`);
    expect(html).toContain(`<meta property="og:image" content="${image}">`);
    expect(html).toContain(`<a href="https://${ADDRESS_PREFIX}?from=${handle}-m">Made with Scena</a> · <a href="https://${ADDRESS_PREFIX}report/${handle}-m" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a>`);
    expect(html).not.toContain(`${ADDRESS_PREFIX}${handle}"`);
    expect(html).not.toContain(`report/${handle}"`);
    expect(mem.files.get(cardKey(pia.pageId, now.publishedRevisionId!))!.body.subarray(1, 4).toString()).toBe("PNG");
    expect(JSON.parse(mem.pointers.get(handleKey(`${handle}-m`))!)).toEqual({ pageId: pia.pageId, revisionId: now.publishedRevisionId });
    expect(JSON.parse(mem.pointers.get(handleKey(handle))!)).toMatchObject({ movedTo: `${handle}-m` });
    // its beacons carry the new revision's id, the one live
    const [carries, live] = await carried(pia.userId);
    expect(carries).toEqual(live);
    // the work is the one that was live, at the new address: the tab hears the same work, and its comparison says nothing
    const [then, after] = [(await publicationOf(db, was)).live!, (await publicationOf(db, now)).live!];
    expect([after.document, after.work, after.publishedAt]).toEqual([{ ...then.document, handle: `${handle}-m` }, then.work, then.publishedAt]);
  });

  test("the draft is not what is rendered: a page with changes not yet published changes address, and the live work is rendered there, the changes staying a draft that differs from it, as the strip says", async () => {
    const handle = `pg-draft-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const live = (await getPageByUser(db, pia.userId))!;
    const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone(live.draft), profile: { ...live.draft.profile, bio: "Not published yet." } } });
    if (!saved.ok) throw new Error("not saved");
    const answer = await addressClaim(claimsOf(pia.userId), { address: `${handle}-m` });
    const now = (await getPageByUser(db, pia.userId))!, html = await liveHtml(pia.userId);
    expect([html.includes("Not published yet."), html.includes(`?from=${handle}-m"`), now.draft.profile.bio, now.publishedRevisionId === live.publishedRevisionId]).toEqual([false, true, "Not published yet.", false]);
    expect(answer.ok && answer.published.status === "published" && answer.published.page.profile.bio).toBe(live.draft.profile.bio);
  });

  test("the turn is taken only when something is rendered: back to an address the page holds, the work's revision there is pointed at, with no turn; a page never published, or taken down, renders nothing; a claim of the address the page has renders it there when the render failed before, and otherwise does nothing", async () => {
    const handle = `pg-turn-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const first = (await getPageByUser(db, pia.userId))!.publishedRevisionId;
    const claims = claimsOf(pia.userId);
    await addressClaim(claims, { address: `${handle}-m` });
    let turns = await turnsOf(pia.userId);
    expect(await addressClaim(claims, { address: handle })).toMatchObject({ ok: true, address: handle, published: { revision: first } });
    expect(await turnsOf(pia.userId)).toBe(turns);
    // the revision pointed at carries its own id, from its publish
    const [carries, live] = await carried(pia.userId);
    expect([carries, live[1]]).toEqual([live, first]);
    // the claim of the address it has: live there already, nothing
    expect(await addressClaim(claims, { address: handle })).toMatchObject({ ok: true, published: { revision: first } });
    expect(await turnsOf(pia.userId)).toBe(turns);
    // a render that failed (the image could not be drawn): the same claim again renders it, as it mends the edge
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = claimsOf(pia.userId, { ...queriesOf(pia.userId), card: async () => { throw new Error("no drawing"); } });
    expect(await addressClaim(failing, { address: `${handle}-n` })).toMatchObject({ ok: true, address: `${handle}-n`, published: { revision: first } });
    turns = await turnsOf(pia.userId);
    expect(await addressClaim(claims, { address: `${handle}-n` })).toMatchObject({ ok: true, address: `${handle}-n` });
    const mended = (await getPageByUser(db, pia.userId))!;
    expect([mended.publishedRevisionId === first, (await publicationOf(db, mended)).live!.document.handle, await turnsOf(pia.userId)]).toEqual([false, `${handle}-n`, turns + 1]);
    log.mockRestore();
    // taken down: nothing to render, no turn
    await unpublishFor(pia.q);
    turns = await turnsOf(pia.userId);
    expect(await addressClaim(claims, { address: `${handle}-o` })).toMatchObject({ ok: true, published: { status: "unpublished" } });
    expect(await turnsOf(pia.userId)).toBe(turns);
  });

  test("each way a render can fail leaves the claim done and the page live as it was, the reason in the server's log with no secret in it: no turn left, an image that cannot be drawn, an upload that fails, a scene this server does not have, publishing not set up", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = `pg-fail-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const live = (await getPageByUser(db, pia.userId))!.publishedRevisionId;
    const stays = async (address: string, q: PublishingQueries, also?: () => void) => {
      also?.();
      const answer = await addressClaim(claimsOf(pia.userId, q), { address });
      stand.fail.r2 = undefined;
      const now = (await getPageByUser(db, pia.userId))!;
      expect([answer.ok && answer.address, answer.ok && answer.published.status === "published" && answer.published.revision, now.handle, now.publishedRevisionId], address).toEqual([address, live, address, live]);
    };
    // no turn left: the account's turns taken by publishes elsewhere
    for (let i = await turnsOf(pia.userId); i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, pia.userId);
    await stays(`${handle}-a`, pia.q);
    await db.$client`delete from turns where kind = 'publish' and user_id = ${pia.userId}`;
    await stays(`${handle}-b`, { ...pia.q, card: async () => { throw new Error("resvg could not parse the SVG"); } });
    await stays(`${handle}-c`, pia.q, () => { stand.fail.r2 = 500; });
    await stays(`${handle}-d`, { ...pia.q, outside: null });
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines.slice(0, 4)).toEqual([
      "publishing: the page was not rendered again at its address (limited)",
      "publishing: the page was not rendered again at its address: the link preview image could not be made: resvg could not parse the SVG",
      // what may have gone up is asked to be removed, which R2 refuses as well
      "publishing: the files of a revision that was not written could not be removed: R2 answered 500",
      expect.stringContaining("publishing: the page was not rendered again at its address: "),
    ]);
    for (const secret of [stand.env.SCENA_R2_SECRET_ACCESS_KEY!, stand.env.SCENA_KV_API_TOKEN!]) for (const line of lines) expect(line).not.toContain(secret);
    // a scene this server does not have: a revision written by hand (no write of the app leaves one so)
    const gone = randomUUID();
    await db.$client`insert into page_revisions (id, page_id, number, work, scene_id, scene_version, document, published_by, html_sha256)
      select ${gone}, page_id, 99, 99, 'gone', '1', jsonb_set(document, '{scene,id}', '"gone"'), published_by, html_sha256 from page_revisions where id = ${live}`;
    await db.$client`update pages set published_revision_id = ${gone} where id = ${pia.pageId}`;
    const answer = await addressClaim(claimsOf(pia.userId), { address: `${handle}-e` });
    expect([answer.ok, (await getPageByUser(db, pia.userId))!.publishedRevisionId]).toEqual([true, gone]);
    expect(String(log.mock.calls.at(-1)![0])).toBe("publishing: the page was not rendered again at its address: the page is on a scene this server does not have");
    log.mockRestore();
  });

  test("another claim that gets in while the render is drawn: the render's transaction writes nothing, and what it uploaded is removed again; the claim stands, and its answer says what is live now, read again, not what was read before it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = `pg-race-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const live = (await getPageByUser(db, pia.userId))!.publishedRevisionId;
    let meanwhile = false;
    const q: PublishingQueries = { ...pia.q, card: async (scene, page) => {
      if (!meanwhile) {
        meanwhile = true;
        const r = await changeHandle(db, { pageId: pia.pageId, userId: pia.userId, handle: `${handle}-n` }, teller(outside));
        if (!r.ok) throw new Error("not claimed meanwhile");
      }
      return drawCard(scene, page, FONTS_DIR);
    } };
    const answer = await addressClaim(claimsOf(pia.userId, q), { address: `${handle}-m` });
    const now = (await getPageByUser(db, pia.userId))!;
    expect([meanwhile, answer.ok && answer.address, now.handle, now.publishedRevisionId]).toEqual([true, `${handle}-m`, `${handle}-n`, live]);
    expect([...await db.$client`select 1 from page_revisions where page_id = ${pia.pageId}`]).toHaveLength(1);
    expect([...mem.files.keys()].filter((k) => k.startsWith(pageFiles(pia.pageId))).sort()).toEqual([cardKey(pia.pageId, live!), pageKey(pia.pageId, live!)].sort());
    expect(answer.ok && answer.published).toEqual(publishedOf(await publicationOf(db, now)));
    expect(answer.ok && answer.published.status).toBe("published");
    expect(String(log.mock.calls.at(-1)![0])).toMatch(/^publishing: the page was not rendered again at its address \(moved\): /);
    log.mockRestore();
  });

  test("the version before after a change of address is the earlier work, rendered at the page's address with a publish turn; with none left it is limited and nothing changes; a step that only moves the pointer takes no turn, and is not limited", async () => {
    const handle = `pg-step-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const a = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    const saved = await saveDraft(db, { pageId: pia.pageId, userId: pia.userId, draft: { ...clone((await getPageByUser(db, pia.userId))!.draft), profile: { ...PIA_PAGE.profile, bio: "Second." } } });
    if (!saved.ok) throw new Error("not saved");
    await publishFor(pia.q, { revision: saved.page.draftRevision });
    await addressClaim(claimsOf(pia.userId), { address: `${handle}-m` });
    const b = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    // no turn left: limited, and nothing changes
    for (let i = await turnsOf(pia.userId); i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, pia.userId);
    const was = await publicationOf(db, (await getPageByUser(db, pia.userId))!);
    expect(await versionBeforeFor(pia.q, { from: b })).toEqual({ ok: false, reason: "limited" });
    expect(await publicationOf(db, (await getPageByUser(db, pia.userId))!)).toEqual(was);
    // its words true of this too: the page, with each change of address, has been published again
    expect(said("before", { ok: false, reason: "limited" }, `${handle}-m`, Date.now())).toBe("Your page has been published many times in a short while, so nothing was published. Try again in a few minutes.");
    // a turn again: A, rendered at the new address
    await db.$client`delete from turns where kind = 'publish' and user_id = ${pia.userId}`;
    const back = await versionBeforeFor(pia.q, { from: b });
    const now = (await getPageByUser(db, pia.userId))!;
    expect([back.ok && back.changed, now.publishedRevisionId === a, await turnsOf(pia.userId)]).toEqual([true, false, 1]);
    const html = await liveHtml(pia.userId);
    expect([html.includes(`content="https://${ADDRESS_PREFIX}${handle}-m"`), html.includes(`?from=${handle}-m"`), html.includes("Second.")]).toEqual([true, true, false]);
    // rendered again: its beacons carry the new revision's id, not A's
    expect(idsIn(html)).toEqual([pia.pageId, now.publishedRevisionId]);
    expect(await versionBeforeFor(pia.q, { from: now.publishedRevisionId })).toMatchObject({ ok: false, reason: "no-earlier" });
    // forward by a publish (B's work again), then back to A at this address: the pointer alone, with no turn, at the limit too
    await publishFor(pia.q, { revision: now.draftRevision });
    for (let i = await turnsOf(pia.userId); i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, pia.userId);
    const forward = (await getPageByUser(db, pia.userId))!.publishedRevisionId!;
    expect(await versionBeforeFor(pia.q, { from: forward })).toMatchObject({ ok: true, changed: true, published: { revision: b } });
    // the pointer alone: the page live is B's, carrying B's id
    const [carries, live] = await carried(pia.userId);
    expect([carries, live[1]]).toEqual([live, b]);
    expect(await versionBeforeFor(pia.q, { from: b })).toMatchObject({ ok: true, changed: true, published: { revision: now.publishedRevisionId } });
    await db.$client`delete from turns where kind = 'publish' and user_id = ${pia.userId}`;
  });

  test("a change of address past its limit, of a live page: refused with when the page has one again, nothing told to the edge or uploaded, no publish turn taken, the page live as it was; with a change left and no publish turn, the change goes through and the page stays live as it was", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = `pg-often-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    // four changes of thirty days ago to the hour, but for a day: the first of them leaves the days tomorrow
    await db.$client`insert into turns (user_id, kind, taken_at) select ${pia.userId}, 'address-change', now() - interval '696 hours' + n * interval '1 hour' from generate_series(0, ${ADDRESS_LIMIT.changes - 2}) n`;
    for (let i = await turnsOf(pia.userId); i < PUBLISH_LIMIT.publishes; i++) await takePublishTurn(db, pia.userId);
    const live = (await getPageByUser(db, pia.userId))!.publishedRevisionId;
    expect(await addressClaim(claimsOf(pia.userId), { address: `${handle}-m` })).toMatchObject({ ok: true, address: `${handle}-m`, published: { status: "published", revision: live } });
    await db.$client`delete from turns where kind = 'publish' and user_id = ${pia.userId}`;
    const [was, seen] = [await getPageByUser(db, pia.userId), stand.seen.length];
    const refused = await addressClaim(claimsOf(pia.userId), { address: `${handle}-n` });
    expect(refused).toEqual({ ok: false, reason: "limited", again: expect.any(Date) });
    const inHours = ((refused as { again: Date }).again.getTime() - Date.now()) / 3_600_000;
    expect(inHours > 23.9 && inHours <= 24, `${inHours} hours`).toBe(true);
    expect([await getPageByUser(db, pia.userId), stand.seen.length, await turnsOf(pia.userId)]).toEqual([was, seen, 0]);
    log.mockRestore();
  });

  test("a change of address points the new address at the page and the old one at the new, until the hold's end", async () => {
    const handle = `pg-move-${Date.now().toString(36)}`;
    const pia = await someone(handle);
    await publishFor(pia.q, { revision: await pia.revision() });
    const moved = await changeHandle(db, { pageId: pia.pageId, userId: pia.userId, handle: `${handle}-m` }, teller(outside));
    if (!moved.ok) throw new Error("not moved");
    expect(JSON.parse(mem.pointers.get(handleKey(`${handle}-m`))!)).toEqual({ pageId: pia.pageId, revisionId: moved.page.publishedRevisionId });
    expect(JSON.parse(mem.pointers.get(handleKey(handle))!)).toEqual({ movedTo: `${handle}-m`, until: heldHandle(moved.page, new Date())!.until.toISOString() });
  });
});
